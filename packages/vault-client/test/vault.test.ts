import { beforeAll, describe, expect, it } from "vitest";
import nacl from "tweetnacl";
import { AnchorProvider } from "@anchor-lang/core";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  Transaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import { createAssociatedTokenAccount, createMint, getAccount, mintTo, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import {
  batchPda,
  commitBatchIx,
  configPda,
  depositIx,
  getProgram,
  initializeIx,
  KeypairWallet,
  liquidationPda,
  recordLiquidationIx,
  traderPda,
  vaultPda,
  withdrawIxs,
  withdrawMessage,
  type RiptVault,
} from "../src/index.js";
import type { Program } from "@anchor-lang/core";
import { RPC_URL } from "./validator.js";

const USDC = 1_000_000n; // 6 decimals

let conn: Connection;
let program: Program<RiptVault>;
const admin = Keypair.generate();
const authority = Keypair.generate(); // settlement authority (sequencer)
const nodeSign = [Keypair.generate(), Keypair.generate(), Keypair.generate()];
const nodeBox = [nacl.box.keyPair(), nacl.box.keyPair(), nacl.box.keyPair()];
const alice = Keypair.generate(); // pseudonymous trading key
const bob = Keypair.generate();
let mint: PublicKey;
let aliceToken: PublicKey;
let bobToken: PublicKey;

async function airdrop(pk: PublicKey, sol = 10): Promise<void> {
  const sig = await conn.requestAirdrop(pk, sol * LAMPORTS_PER_SOL);
  const bh = await conn.getLatestBlockhash();
  await conn.confirmTransaction({ signature: sig, ...bh }, "confirmed");
}

async function send(ixs: TransactionInstruction[], signers: Keypair[]): Promise<string> {
  const tx = new Transaction().add(...ixs);
  const provider = new AnchorProvider(conn, new KeypairWallet(signers[0]!), { commitment: "confirmed" });
  return provider.sendAndConfirm(tx, signers.slice(1));
}

/** Expect a transaction to fail, with `needle` in its error message or logs. */
async function expectFail(p: Promise<unknown>, needle: string): Promise<void> {
  try {
    await p;
  } catch (e) {
    const err = e as { message?: string; logs?: string[]; transactionLogs?: string[] };
    const text = [err.message ?? "", ...(err.logs ?? []), ...(err.transactionLogs ?? [])].join("\n");
    if (process.env.SHOW_FAIL) {
      const why = text.match(/Error Code: \w+|failed: [^\n]*|custom program error: \w+|already in use|Missing signature[^\n]*|Signature verification failed[^\n]*/g) ?? [];
      console.log(`[expectFail ${needle}] ${why.slice(0, 3).join(" | ")}`);
    }
    expect(text).toContain(needle);
    return;
  }
  throw new Error(`expected failure containing "${needle}", but the transaction succeeded`);
}

const signWithdrawal = (signer: Keypair, owner: PublicKey, amount: bigint, nonce: bigint): Uint8Array =>
  nacl.sign.detached(withdrawMessage(traderPda(owner), amount, nonce), signer.secretKey);

const balance = async (ta: PublicKey): Promise<bigint> => (await getAccount(conn, ta)).amount;

beforeAll(async () => {
  conn = new Connection(RPC_URL, "confirmed");
  await Promise.all([admin, authority, alice, bob].map((k) => airdrop(k.publicKey)));
  program = getProgram(new AnchorProvider(conn, new KeypairWallet(admin), { commitment: "confirmed" }));
  mint = await createMint(conn, admin, admin.publicKey, null, 6);
  aliceToken = await createAssociatedTokenAccount(conn, admin, mint, alice.publicKey);
  bobToken = await createAssociatedTokenAccount(conn, admin, mint, bob.publicKey);
  await mintTo(conn, admin, mint, aliceToken, admin, 1_000n * USDC);
  await mintTo(conn, admin, mint, bobToken, admin, 1_000n * USDC);
});

describe("initialize", () => {
  it("creates the config and a vault controlled by the config PDA", async () => {
    const ix = await initializeIx(program, {
      admin: admin.publicKey,
      mint,
      settlementAuthority: authority.publicKey,
      nodeSignKeys: [nodeSign[0]!.publicKey, nodeSign[1]!.publicKey, nodeSign[2]!.publicKey],
      nodeBoxKeys: [nodeBox[0]!.publicKey, nodeBox[1]!.publicKey, nodeBox[2]!.publicKey],
    });
    await send([ix], [admin]);

    const cfg = await program.account.config.fetch(configPda());
    expect(cfg.admin.equals(admin.publicKey)).toBe(true);
    expect(cfg.mint.equals(mint)).toBe(true);
    expect(cfg.settlementAuthority.equals(authority.publicKey)).toBe(true);
    expect(cfg.nodeSignKeys.map((k) => k.toBase58())).toEqual(nodeSign.map((k) => k.publicKey.toBase58()));
    expect(cfg.nodeBoxKeys.map((k) => Buffer.from(k).toString("hex"))).toEqual(
      nodeBox.map((k) => Buffer.from(k.publicKey).toString("hex")),
    );
    expect(cfg.nextBatchId.toNumber()).toBe(0);

    const vault = await getAccount(conn, vaultPda());
    expect(vault.owner.equals(configPda())).toBe(true);
    expect(vault.mint.equals(mint)).toBe(true);
    expect(vault.amount).toBe(0n);
  });

  it("cannot be initialized twice", async () => {
    const ix = await initializeIx(program, {
      admin: admin.publicKey,
      mint,
      settlementAuthority: admin.publicKey,
      nodeSignKeys: [admin.publicKey, admin.publicKey, admin.publicKey],
      nodeBoxKeys: [new Uint8Array(32), new Uint8Array(32), new Uint8Array(32)],
    });
    await expectFail(send([ix], [admin]), "already in use");
  });
});

describe("deposit", () => {
  it("opens the trading account on first deposit and credits collateral", async () => {
    await send([await depositIx(program, { owner: alice.publicKey, mint, ownerToken: aliceToken, amount: 100n * USDC })], [alice]);
    const acct = await program.account.traderAccount.fetch(traderPda(alice.publicKey));
    expect(acct.owner.equals(alice.publicKey)).toBe(true);
    expect(acct.collateral.toString()).toBe((100n * USDC).toString());
    expect(acct.withdrawNonce.toNumber()).toBe(0);
    expect(await balance(vaultPda())).toBe(100n * USDC);
    expect(await balance(aliceToken)).toBe(900n * USDC);
  });

  it("accumulates on later deposits", async () => {
    await send([await depositIx(program, { owner: alice.publicKey, mint, ownerToken: aliceToken, amount: 50n * USDC })], [alice]);
    const acct = await program.account.traderAccount.fetch(traderPda(alice.publicKey));
    expect(acct.collateral.toString()).toBe((150n * USDC).toString());
  });

  it("rejects a zero deposit", async () => {
    await expectFail(
      send([await depositIx(program, { owner: alice.publicKey, mint, ownerToken: aliceToken, amount: 0n })], [alice]),
      "ZeroAmount",
    );
  });

  it("rejects depositing from someone else's token account", async () => {
    await expectFail(
      send([await depositIx(program, { owner: alice.publicKey, mint, ownerToken: bobToken, amount: 1n })], [alice]),
      "ConstraintTokenOwner",
    );
  });

  it("rejects a token account of another mint", async () => {
    const other = await createMint(conn, admin, admin.publicKey, null, 6);
    const otherAta = await createAssociatedTokenAccount(conn, admin, other, alice.publicKey);
    await mintTo(conn, admin, other, otherAta, admin, 10n * USDC);
    await expectFail(
      send([await depositIx(program, { owner: alice.publicKey, mint: other, ownerToken: otherAta, amount: 1n })], [alice]),
      "ConstraintHasOne",
    );
  });
});

describe("withdraw", () => {
  it("pays out with a valid settlement-authority signature and bumps the nonce", async () => {
    const amount = 40n * USDC;
    const sig = signWithdrawal(authority, alice.publicKey, amount, 0n);
    const ixs = await withdrawIxs(program, {
      owner: alice.publicKey, mint, destination: aliceToken, amount, nonce: 0n,
      settlementAuthority: authority.publicKey, signature: sig,
    });
    await send(ixs, [alice]);
    const acct = await program.account.traderAccount.fetch(traderPda(alice.publicKey));
    expect(acct.collateral.toString()).toBe((110n * USDC).toString());
    expect(acct.withdrawNonce.toNumber()).toBe(1);
    expect(await balance(aliceToken)).toBe(890n * USDC);
    expect(await balance(vaultPda())).toBe(110n * USDC);
  });

  it("rejects replaying a used signature", async () => {
    const amount = 40n * USDC;
    const sig = signWithdrawal(authority, alice.publicKey, amount, 0n);
    const ixs = await withdrawIxs(program, {
      owner: alice.publicKey, mint, destination: aliceToken, amount, nonce: 0n,
      settlementAuthority: authority.publicKey, signature: sig,
    });
    await expectFail(send(ixs, [alice]), "BadNonce");
  });

  it("rejects a signature from any key other than the settlement authority", async () => {
    const amount = 1n * USDC;
    const fake = Keypair.generate();
    const sig = signWithdrawal(fake, alice.publicKey, amount, 1n);
    const ixs = await withdrawIxs(program, {
      owner: alice.publicKey, mint, destination: aliceToken, amount, nonce: 1n,
      settlementAuthority: fake.publicKey, signature: sig,
    });
    await expectFail(send(ixs, [alice]), "WrongSigner");
  });

  it("rejects withdrawing more than was signed", async () => {
    const sig = signWithdrawal(authority, alice.publicKey, 1n * USDC, 1n);
    const ixs = await withdrawIxs(program, {
      owner: alice.publicKey, mint, destination: aliceToken, amount: 50n * USDC, nonce: 1n,
      settlementAuthority: authority.publicKey, signature: sig,
    });
    // withdrawIxs rebuilds the message for 50 USDC, so the Ed25519 precompile (instruction 0)
    // rejects the signature: PrecompileError::InvalidSignature = 0x2
    await expectFail(send(ixs, [alice]), "Instruction 0: custom program error: 0x2");
  });

  it("rejects a valid signed message that is for a different amount", async () => {
    // Hand-build the precompile ix over the 1 USDC message, then ask for 50 USDC.
    const signed = signWithdrawal(authority, alice.publicKey, 1n * USDC, 1n);
    const [goodSigIx] = await withdrawIxs(program, {
      owner: alice.publicKey, mint, destination: aliceToken, amount: 1n * USDC, nonce: 1n,
      settlementAuthority: authority.publicKey, signature: signed,
    });
    const [, bigWithdrawIx] = await withdrawIxs(program, {
      owner: alice.publicKey, mint, destination: aliceToken, amount: 50n * USDC, nonce: 1n,
      settlementAuthority: authority.publicKey, signature: signed,
    });
    await expectFail(send([goodSigIx, bigWithdrawIx], [alice]), "WrongMessage");
  });

  it("rejects using another account's signature", async () => {
    // bob opens an account, then tries to use alice's signed withdrawal against it
    await send([await depositIx(program, { owner: bob.publicKey, mint, ownerToken: bobToken, amount: 10n * USDC })], [bob]);
    const aliceSigned = signWithdrawal(authority, alice.publicKey, 1n * USDC, 0n);
    const [aliceSigIx] = await withdrawIxs(program, {
      owner: alice.publicKey, mint, destination: aliceToken, amount: 1n * USDC, nonce: 0n,
      settlementAuthority: authority.publicKey, signature: aliceSigned,
    });
    const [, bobIx] = await withdrawIxs(program, {
      owner: bob.publicKey, mint, destination: bobToken, amount: 1n * USDC, nonce: 0n,
      settlementAuthority: authority.publicKey, signature: aliceSigned,
    });
    await expectFail(send([aliceSigIx, bobIx], [bob]), "WrongMessage");
  });

  it("rejects a withdrawal with no signature instruction", async () => {
    const [, ix] = await withdrawIxs(program, {
      owner: alice.publicKey, mint, destination: aliceToken, amount: 1n * USDC, nonce: 1n,
      settlementAuthority: authority.publicKey, signature: new Uint8Array(64),
    });
    await expectFail(send([ix], [alice]), "MissingSignature");
  });

  it("rejects a non-owner signing for someone else's account", async () => {
    const sig = signWithdrawal(authority, alice.publicKey, 1n * USDC, 1n);
    const ixs = await withdrawIxs(program, {
      owner: alice.publicKey, mint, destination: bobToken, amount: 1n * USDC, nonce: 1n,
      settlementAuthority: authority.publicKey, signature: sig,
    });
    // bob pays and signs, but the instruction names alice as owner: alice's signature is missing
    await expectFail(send(ixs, [bob]), "Signature verification failed");
  });

  it("lets collateral go negative when withdrawing profit (vault pays from pooled funds)", async () => {
    // alice has 110 collateral; settlement signs 115 (e.g. +5 realised PnL taken from bob's loss)
    const amount = 115n * USDC;
    const sig = signWithdrawal(authority, alice.publicKey, amount, 1n);
    const ixs = await withdrawIxs(program, {
      owner: alice.publicKey, mint, destination: aliceToken, amount, nonce: 1n,
      settlementAuthority: authority.publicKey, signature: sig,
    });
    await send(ixs, [alice]);
    const acct = await program.account.traderAccount.fetch(traderPda(alice.publicKey));
    expect(acct.collateral.toString()).toBe((-5n * USDC).toString());
    expect(acct.withdrawNonce.toNumber()).toBe(2);
    expect(await balance(vaultPda())).toBe(5n * USDC); // 110 + 10 (bob) − 115
  });
});

describe("commit_batch", () => {
  const root = (n: number) => new Uint8Array(32).fill(n);

  it("commits contiguous ranges in order", async () => {
    await send([await commitBatchIx(program, { authority: authority.publicKey, startBatchId: 0, endBatchId: 9, root: root(1), clearingPrice: 100_000_000, volume: 250 })], [authority]);
    await send([await commitBatchIx(program, { authority: authority.publicKey, startBatchId: 10, endBatchId: 19, root: root(2), clearingPrice: 100_100_000, volume: 40 })], [authority]);

    const rec = await program.account.batchRecord.fetch(batchPda(10));
    expect(rec.startBatchId.toNumber()).toBe(10);
    expect(rec.endBatchId.toNumber()).toBe(19);
    expect(Array.from(rec.root)).toEqual(Array.from(root(2)));
    expect(rec.clearingPrice.toNumber()).toBe(100_100_000);
    expect(rec.volume.toNumber()).toBe(40);
    expect((await program.account.config.fetch(configPda())).nextBatchId.toNumber()).toBe(20);
  });

  it("rejects a gap or a re-commit", async () => {
    await expectFail(
      send([await commitBatchIx(program, { authority: authority.publicKey, startBatchId: 25, endBatchId: 30, root: root(3), clearingPrice: 1, volume: 0 })], [authority]),
      "BatchOutOfOrder",
    );
  });

  it("rejects an inverted range", async () => {
    await expectFail(
      send([await commitBatchIx(program, { authority: authority.publicKey, startBatchId: 20, endBatchId: 19, root: root(3), clearingPrice: 1, volume: 0 })], [authority]),
      "BadBatchRange",
    );
  });

  it("rejects commits from anyone but the settlement authority", async () => {
    await expectFail(
      send([await commitBatchIx(program, { authority: admin.publicKey, startBatchId: 20, endBatchId: 29, root: root(3), clearingPrice: 1, volume: 0 })], [admin]),
      "NotSettlementAuthority",
    );
  });
});

describe("record_liquidation", () => {
  it("stores only the account id and batch id", async () => {
    await send([await recordLiquidationIx(program, { authority: authority.publicKey, traderOwner: bob.publicKey, batchId: 42 })], [authority]);
    const traderAccount = traderPda(bob.publicKey);
    const rec = await program.account.liquidationRecord.fetch(liquidationPda(traderAccount, 42));
    expect(rec.traderAccount.equals(traderAccount)).toBe(true);
    expect(rec.batchId.toNumber()).toBe(42);
    expect(Object.keys(rec).sort()).toEqual(["batchId", "bump", "slot", "traderAccount"]);
  });

  it("rejects recording the same liquidation twice", async () => {
    await expectFail(
      send([await recordLiquidationIx(program, { authority: authority.publicKey, traderOwner: bob.publicKey, batchId: 42 })], [authority]),
      "already in use",
    );
  });

  it("rejects anyone but the settlement authority", async () => {
    await expectFail(
      send([await recordLiquidationIx(program, { authority: admin.publicKey, traderOwner: bob.publicKey, batchId: 43 })], [admin]),
      "NotSettlementAuthority",
    );
  });
});
