//! ript_vault: collateral custody for Ript, private perps on Solana.
//!
//! What lives on-chain is public by design: the vault, each pseudonymous trading
//! account's net collateral, batch commitments (hash of order ciphertexts, clearing
//! price, volume) and liquidation records (account id + batch id only).
//! Orders, positions and PnL never touch the chain: they live as secret shares on
//! three off-chain nodes.
//!
//! Hackathon simplification: the sequencer holds the settlement-authority key. It
//! signs a withdrawal only after all 3 nodes have signed matching equity shares.
//! Withdrawals verify that signature on-chain via the Ed25519 precompile.

use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

declare_id!("AoE2yVweGZVrtsruwwYERS1hQscBsRCD7ZbMGAA121m4");

pub const CONFIG_SEED: &[u8] = b"config";
pub const VAULT_SEED: &[u8] = b"vault";
pub const TRADER_SEED: &[u8] = b"trader";
pub const BATCH_SEED: &[u8] = b"batch";
pub const LIQUIDATION_SEED: &[u8] = b"liq";

/// Domain tag for the withdrawal message signed by the settlement authority.
pub const WITHDRAW_DOMAIN: &[u8; 16] = b"RIPT_WITHDRAW_V1";
/// domain (16) || program id (32) || trader account (32) || amount u64 LE (8) || nonce u64 LE (8)
pub const WITHDRAW_MESSAGE_LEN: usize = 16 + 32 + 32 + 8 + 8;

/// Upper bound on batches covered by one commitment (the sequencer commits every 10).
pub const MAX_BATCHES_PER_COMMIT: u64 = 1_000;

#[program]
pub mod ript_vault {
    use super::*;

    /// One-time setup: config PDA and the vault token account it controls.
    pub fn initialize(
        ctx: Context<Initialize>,
        settlement_authority: Pubkey,
        node_sign_keys: [Pubkey; 3],
        node_box_keys: [[u8; 32]; 3],
    ) -> Result<()> {
        let config = &mut ctx.accounts.config;
        config.admin = ctx.accounts.admin.key();
        config.mint = ctx.accounts.mint.key();
        config.settlement_authority = settlement_authority;
        config.node_sign_keys = node_sign_keys;
        config.node_box_keys = node_box_keys;
        config.next_batch_id = 0;
        config.bump = ctx.bumps.config;
        config.vault_bump = ctx.bumps.vault;
        Ok(())
    }

    /// Move collateral from the trader's token account into the vault and credit
    /// the pseudonymous trading account. Opens the trading account on first deposit.
    pub fn deposit(ctx: Context<Deposit>, amount: u64) -> Result<()> {
        require!(amount > 0, RiptError::ZeroAmount);

        let trader = &mut ctx.accounts.trader_account;
        if trader.owner == Pubkey::default() {
            trader.owner = ctx.accounts.owner.key();
            trader.collateral = 0;
            trader.withdraw_nonce = 0;
            trader.bump = ctx.bumps.trader_account;
        }

        token_interface::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.owner_token.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.owner.to_account_info(),
                },
            ),
            amount,
            ctx.accounts.mint.decimals,
        )?;

        let delta = i64::try_from(amount).map_err(|_| RiptError::MathOverflow)?;
        trader.collateral = trader.collateral.checked_add(delta).ok_or(RiptError::MathOverflow)?;

        emit!(Deposited { trader_account: trader.key(), amount, collateral: trader.collateral });
        Ok(())
    }

    /// Withdraw from the vault. Requires, in the instruction just before this one,
    /// an Ed25519 precompile instruction proving the settlement authority signed
    /// (program id, trader account, amount, nonce). The nonce must equal the
    /// account's current withdraw nonce, so each signature works once.
    pub fn withdraw(ctx: Context<Withdraw>, amount: u64, nonce: u64) -> Result<()> {
        require!(amount > 0, RiptError::ZeroAmount);
        let trader = &mut ctx.accounts.trader_account;
        require!(nonce == trader.withdraw_nonce, RiptError::BadNonce);

        let message = withdraw_message(&crate::ID, &trader.key(), amount, nonce);
        verify_ed25519_precompile(
            &ctx.accounts.instructions.to_account_info(),
            &ctx.accounts.config.settlement_authority,
            &message,
        )?;

        let bump = [ctx.accounts.config.bump];
        let seeds: &[&[u8]] = &[CONFIG_SEED, &bump];
        let signer_seeds = &[seeds];
        token_interface::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.vault.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.destination.to_account_info(),
                    authority: ctx.accounts.config.to_account_info(),
                },
                signer_seeds,
            ),
            amount,
            ctx.accounts.mint.decimals,
        )?;

        // collateral = net deposits; it may go below zero after withdrawing profit.
        let delta = i64::try_from(amount).map_err(|_| RiptError::MathOverflow)?;
        trader.collateral = trader.collateral.checked_sub(delta).ok_or(RiptError::MathOverflow)?;
        trader.withdraw_nonce = trader.withdraw_nonce.checked_add(1).ok_or(RiptError::MathOverflow)?;

        emit!(Withdrew { trader_account: trader.key(), amount, nonce, collateral: trader.collateral });
        Ok(())
    }

    /// Commit a contiguous range of batches [start_batch_id, end_batch_id].
    /// `root` is the sequencer's hash over every batch's order ciphertexts in the range.
    pub fn commit_batch(
        ctx: Context<CommitBatch>,
        start_batch_id: u64,
        end_batch_id: u64,
        root: [u8; 32],
        clearing_price: u64,
        volume: u64,
    ) -> Result<()> {
        let config = &mut ctx.accounts.config;
        require!(start_batch_id == config.next_batch_id, RiptError::BatchOutOfOrder);
        require!(end_batch_id >= start_batch_id, RiptError::BadBatchRange);
        require!(end_batch_id - start_batch_id < MAX_BATCHES_PER_COMMIT, RiptError::BadBatchRange);

        let record = &mut ctx.accounts.batch_record;
        record.start_batch_id = start_batch_id;
        record.end_batch_id = end_batch_id;
        record.root = root;
        record.clearing_price = clearing_price;
        record.volume = volume;
        record.slot = Clock::get()?.slot;
        record.bump = ctx.bumps.batch_record;

        config.next_batch_id = end_batch_id.checked_add(1).ok_or(RiptError::MathOverflow)?;

        emit!(BatchCommitted { start_batch_id, end_batch_id, root, clearing_price, volume });
        Ok(())
    }

    /// Record that an account was liquidated in a batch. Stores only the account id
    /// and the batch id: never the position, size or liquidation price.
    pub fn record_liquidation(ctx: Context<RecordLiquidation>, batch_id: u64) -> Result<()> {
        let record = &mut ctx.accounts.liquidation_record;
        record.trader_account = ctx.accounts.trader_account.key();
        record.batch_id = batch_id;
        record.slot = Clock::get()?.slot;
        record.bump = ctx.bumps.liquidation_record;

        emit!(Liquidated { trader_account: record.trader_account, batch_id });
        Ok(())
    }
}

/* ------------------------------- accounts ------------------------------- */

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [CONFIG_SEED], bump)]
    pub config: Account<'info, Config>,

    pub mint: InterfaceAccount<'info, Mint>,

    #[account(
        init,
        payer = admin,
        seeds = [VAULT_SEED],
        bump,
        token::mint = mint,
        token::authority = config,
        token::token_program = token_program,
    )]
    pub vault: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Deposit<'info> {
    /// The pseudonymous trading key (not the trader's main wallet).
    #[account(mut)]
    pub owner: Signer<'info>,

    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = mint)]
    pub config: Account<'info, Config>,

    pub mint: InterfaceAccount<'info, Mint>,

    #[account(mut, seeds = [VAULT_SEED], bump = config.vault_bump)]
    pub vault: InterfaceAccount<'info, TokenAccount>,

    #[account(
        init_if_needed,
        payer = owner,
        space = 8 + TraderAccount::INIT_SPACE,
        seeds = [TRADER_SEED, owner.key().as_ref()],
        bump,
    )]
    pub trader_account: Account<'info, TraderAccount>,

    #[account(mut, token::mint = mint, token::authority = owner, token::token_program = token_program)]
    pub owner_token: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Withdraw<'info> {
    pub owner: Signer<'info>,

    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = mint)]
    pub config: Account<'info, Config>,

    pub mint: InterfaceAccount<'info, Mint>,

    #[account(mut, seeds = [VAULT_SEED], bump = config.vault_bump)]
    pub vault: InterfaceAccount<'info, TokenAccount>,

    #[account(mut, seeds = [TRADER_SEED, owner.key().as_ref()], bump = trader_account.bump, has_one = owner)]
    pub trader_account: Account<'info, TraderAccount>,

    /// Any token account of the collateral mint; the trader picks it (it can be a fresh address).
    #[account(mut, token::mint = mint, token::token_program = token_program)]
    pub destination: InterfaceAccount<'info, TokenAccount>,

    /// CHECK: the Instructions sysvar, pinned by address; read to find the Ed25519 precompile instruction.
    #[account(address = solana_instructions_sysvar::ID)]
    pub instructions: UncheckedAccount<'info>,

    pub token_program: Interface<'info, TokenInterface>,
}

#[derive(Accounts)]
#[instruction(start_batch_id: u64)]
pub struct CommitBatch<'info> {
    #[account(mut, address = config.settlement_authority @ RiptError::NotSettlementAuthority)]
    pub authority: Signer<'info>,

    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,

    #[account(
        init,
        payer = authority,
        space = 8 + BatchRecord::INIT_SPACE,
        seeds = [BATCH_SEED, start_batch_id.to_le_bytes().as_ref()],
        bump,
    )]
    pub batch_record: Account<'info, BatchRecord>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(batch_id: u64)]
pub struct RecordLiquidation<'info> {
    #[account(mut, address = config.settlement_authority @ RiptError::NotSettlementAuthority)]
    pub authority: Signer<'info>,

    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,

    #[account(seeds = [TRADER_SEED, trader_account.owner.as_ref()], bump = trader_account.bump)]
    pub trader_account: Account<'info, TraderAccount>,

    #[account(
        init,
        payer = authority,
        space = 8 + LiquidationRecord::INIT_SPACE,
        seeds = [LIQUIDATION_SEED, trader_account.key().as_ref(), batch_id.to_le_bytes().as_ref()],
        bump,
    )]
    pub liquidation_record: Account<'info, LiquidationRecord>,

    pub system_program: Program<'info, System>,
}

/* -------------------------------- state --------------------------------- */

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    /// collateral mint (mock USDC, 6 decimals)
    pub mint: Pubkey,
    /// signs withdrawals, batch commits and liquidation records
    pub settlement_authority: Pubkey,
    /// ed25519 keys the 3 nodes sign equity shares with
    pub node_sign_keys: [Pubkey; 3],
    /// X25519 keys clients encrypt order shares to. Read from chain, so the
    /// sequencer cannot swap in its own keys and decrypt all three shares.
    pub node_box_keys: [[u8; 32]; 3],
    /// first batch id the next commit must start at
    pub next_batch_id: u64,
    pub bump: u8,
    pub vault_bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct TraderAccount {
    /// pseudonymous trading key
    pub owner: Pubkey,
    /// public net collateral in mint base units (deposits − withdrawals); may go negative after withdrawing profit
    pub collateral: i64,
    /// next withdrawal nonce; each settlement signature is single-use
    pub withdraw_nonce: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct BatchRecord {
    pub start_batch_id: u64,
    pub end_batch_id: u64,
    /// sequencer hash over all order ciphertexts in the range
    pub root: [u8; 32],
    /// clearing price of the last batch in the range (micro-USD)
    pub clearing_price: u64,
    /// total matched volume across the range (lots)
    pub volume: u64,
    pub slot: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct LiquidationRecord {
    pub trader_account: Pubkey,
    pub batch_id: u64,
    pub slot: u64,
    pub bump: u8,
}

/* -------------------------------- events -------------------------------- */

#[event]
pub struct Deposited {
    pub trader_account: Pubkey,
    pub amount: u64,
    pub collateral: i64,
}

#[event]
pub struct Withdrew {
    pub trader_account: Pubkey,
    pub amount: u64,
    pub nonce: u64,
    pub collateral: i64,
}

#[event]
pub struct BatchCommitted {
    pub start_batch_id: u64,
    pub end_batch_id: u64,
    pub root: [u8; 32],
    pub clearing_price: u64,
    pub volume: u64,
}

#[event]
pub struct Liquidated {
    pub trader_account: Pubkey,
    pub batch_id: u64,
}

/* -------------------------------- errors -------------------------------- */

#[error_code]
pub enum RiptError {
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Arithmetic overflow")]
    MathOverflow,
    #[msg("Withdrawal nonce does not match the account's next nonce")]
    BadNonce,
    #[msg("Missing Ed25519 signature instruction before withdraw")]
    MissingSignature,
    #[msg("Ed25519 instruction is malformed or not self-contained")]
    MalformedSignatureInstruction,
    #[msg("Withdrawal was not signed by the settlement authority")]
    WrongSigner,
    #[msg("Signed withdrawal message does not match this withdrawal")]
    WrongMessage,
    #[msg("Signer is not the settlement authority")]
    NotSettlementAuthority,
    #[msg("Batch commit must start at the next uncommitted batch id")]
    BatchOutOfOrder,
    #[msg("Invalid batch range")]
    BadBatchRange,
}

/* ------------------------------- helpers -------------------------------- */

/// The exact bytes the settlement authority signs for a withdrawal.
pub fn withdraw_message(program_id: &Pubkey, trader_account: &Pubkey, amount: u64, nonce: u64) -> [u8; WITHDRAW_MESSAGE_LEN] {
    let mut m = [0u8; WITHDRAW_MESSAGE_LEN];
    m[0..16].copy_from_slice(WITHDRAW_DOMAIN);
    m[16..48].copy_from_slice(program_id.as_ref());
    m[48..80].copy_from_slice(trader_account.as_ref());
    m[80..88].copy_from_slice(&amount.to_le_bytes());
    m[88..96].copy_from_slice(&nonce.to_le_bytes());
    m
}

/// Ed25519 precompile data layout (solana-ed25519-program 3.0.0):
///   [0] num_signatures u8, [1] padding u8,
///   [2..16] Ed25519SignatureOffsets, 7 × u16 LE:
///     signature_offset, signature_instruction_index,
///     public_key_offset, public_key_instruction_index,
///     message_data_offset, message_data_size, message_instruction_index
/// An instruction index of u16::MAX means "this instruction's own data".
const ED25519_OFFSETS_START: usize = 2;
const ED25519_OFFSETS_SIZE: usize = 14;
const ED25519_PUBKEY_SIZE: usize = 32;

fn read_u16(data: &[u8], at: usize) -> Result<u16> {
    let bytes = data.get(at..at + 2).ok_or(RiptError::MalformedSignatureInstruction)?;
    Ok(u16::from_le_bytes([bytes[0], bytes[1]]))
}

/// Checks that the instruction immediately before the current one is an Ed25519
/// precompile instruction with exactly one signature, whose public key and message
/// are carried in its own data and equal `expected_signer` and `expected_message`.
/// The runtime has already verified the signature itself, or the transaction would have failed.
fn verify_ed25519_precompile(ix_sysvar: &AccountInfo, expected_signer: &Pubkey, expected_message: &[u8]) -> Result<()> {
    let current = solana_instructions_sysvar::load_current_index_checked(ix_sysvar)?;
    require!(current > 0, RiptError::MissingSignature);
    let ix = solana_instructions_sysvar::load_instruction_at_checked((current - 1) as usize, ix_sysvar)?;
    require_keys_eq!(ix.program_id, solana_sdk_ids::ed25519_program::ID, RiptError::MissingSignature);

    let data = &ix.data;
    require!(data.len() >= ED25519_OFFSETS_START + ED25519_OFFSETS_SIZE, RiptError::MalformedSignatureInstruction);
    require!(data[0] == 1, RiptError::MalformedSignatureInstruction);

    let o = ED25519_OFFSETS_START;
    let sig_ix = read_u16(data, o + 2)?;
    let pk_off = read_u16(data, o + 4)? as usize;
    let pk_ix = read_u16(data, o + 6)?;
    let msg_off = read_u16(data, o + 8)? as usize;
    let msg_len = read_u16(data, o + 10)? as usize;
    let msg_ix = read_u16(data, o + 12)?;
    require!(
        sig_ix == u16::MAX && pk_ix == u16::MAX && msg_ix == u16::MAX,
        RiptError::MalformedSignatureInstruction
    );

    let pk = data.get(pk_off..pk_off + ED25519_PUBKEY_SIZE).ok_or(RiptError::MalformedSignatureInstruction)?;
    require!(pk == expected_signer.as_ref(), RiptError::WrongSigner);

    let msg = data.get(msg_off..msg_off + msg_len).ok_or(RiptError::MalformedSignatureInstruction)?;
    require!(msg == expected_message, RiptError::WrongMessage);
    Ok(())
}
