/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/ript_vault.json`.
 */
export type RiptVault = {
  "address": "AoE2yVweGZVrtsruwwYERS1hQscBsRCD7ZbMGAA121m4",
  "metadata": {
    "name": "riptVault",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Ript vault: collateral custody, settlement-authorised withdrawals, batch commitments"
  },
  "instructions": [
    {
      "name": "commitBatch",
      "docs": [
        "Commit a contiguous range of batches [start_batch_id, end_batch_id].",
        "`root` is the sequencer's hash over every batch's order ciphertexts in the range."
      ],
      "discriminator": [
        27,
        234,
        100,
        224,
        134,
        31,
        168,
        142
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "batchRecord",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  116,
                  99,
                  104
                ]
              },
              {
                "kind": "arg",
                "path": "startBatchId"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "startBatchId",
          "type": "u64"
        },
        {
          "name": "endBatchId",
          "type": "u64"
        },
        {
          "name": "root",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        },
        {
          "name": "clearingPrice",
          "type": "u64"
        },
        {
          "name": "volume",
          "type": "u64"
        }
      ]
    },
    {
      "name": "deposit",
      "docs": [
        "Move collateral from the trader's token account into the vault and credit",
        "the pseudonymous trading account. Opens the trading account on first deposit."
      ],
      "discriminator": [
        242,
        35,
        198,
        137,
        82,
        225,
        242,
        182
      ],
      "accounts": [
        {
          "name": "owner",
          "docs": [
            "The pseudonymous trading key (not the trader's main wallet)."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "mint",
          "relations": [
            "config"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "traderAccount",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  114,
                  97,
                  100,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "ownerToken",
          "writable": true
        },
        {
          "name": "tokenProgram"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "initialize",
      "docs": [
        "One-time setup: config PDA and the vault token account it controls."
      ],
      "discriminator": [
        175,
        175,
        109,
        31,
        13,
        152,
        155,
        237
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "mint"
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "tokenProgram"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "settlementAuthority",
          "type": "pubkey"
        },
        {
          "name": "nodeSignKeys",
          "type": {
            "array": [
              "pubkey",
              3
            ]
          }
        },
        {
          "name": "nodeBoxKeys",
          "type": {
            "array": [
              {
                "array": [
                  "u8",
                  32
                ]
              },
              3
            ]
          }
        }
      ]
    },
    {
      "name": "recordLiquidation",
      "docs": [
        "Record that an account was liquidated in a batch. Stores only the account id",
        "and the batch id: never the position, size or liquidation price."
      ],
      "discriminator": [
        194,
        107,
        225,
        118,
        158,
        97,
        179,
        88
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "traderAccount",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  114,
                  97,
                  100,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "traderAccount.owner",
                "account": "traderAccount"
              }
            ]
          }
        },
        {
          "name": "liquidationRecord",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  105,
                  113
                ]
              },
              {
                "kind": "account",
                "path": "traderAccount"
              },
              {
                "kind": "arg",
                "path": "batchId"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "batchId",
          "type": "u64"
        }
      ]
    },
    {
      "name": "withdraw",
      "docs": [
        "Withdraw from the vault. Requires, in the instruction just before this one,",
        "an Ed25519 precompile instruction proving the settlement authority signed",
        "(program id, trader account, amount, nonce). The nonce must equal the",
        "account's current withdraw nonce, so each signature works once."
      ],
      "discriminator": [
        183,
        18,
        70,
        156,
        148,
        109,
        161,
        34
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true,
          "relations": [
            "traderAccount"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "mint",
          "relations": [
            "config"
          ]
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "traderAccount",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  114,
                  97,
                  100,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "destination",
          "docs": [
            "Any token account of the collateral mint; the trader picks it (it can be a fresh address)."
          ],
          "writable": true
        },
        {
          "name": "instructions",
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "tokenProgram"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        },
        {
          "name": "nonce",
          "type": "u64"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "batchRecord",
      "discriminator": [
        237,
        157,
        151,
        81,
        127,
        59,
        13,
        242
      ]
    },
    {
      "name": "config",
      "discriminator": [
        155,
        12,
        170,
        224,
        30,
        250,
        204,
        130
      ]
    },
    {
      "name": "liquidationRecord",
      "discriminator": [
        95,
        116,
        23,
        132,
        89,
        210,
        245,
        162
      ]
    },
    {
      "name": "traderAccount",
      "discriminator": [
        111,
        222,
        42,
        107,
        177,
        76,
        38,
        149
      ]
    }
  ],
  "events": [
    {
      "name": "batchCommitted",
      "discriminator": [
        25,
        162,
        27,
        192,
        130,
        19,
        134,
        247
      ]
    },
    {
      "name": "deposited",
      "discriminator": [
        111,
        141,
        26,
        45,
        161,
        35,
        100,
        57
      ]
    },
    {
      "name": "liquidated",
      "discriminator": [
        231,
        57,
        55,
        75,
        0,
        170,
        246,
        68
      ]
    },
    {
      "name": "withdrew",
      "discriminator": [
        15,
        125,
        249,
        65,
        130,
        86,
        20,
        166
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "zeroAmount",
      "msg": "Amount must be greater than zero"
    },
    {
      "code": 6001,
      "name": "mathOverflow",
      "msg": "Arithmetic overflow"
    },
    {
      "code": 6002,
      "name": "badNonce",
      "msg": "Withdrawal nonce does not match the account's next nonce"
    },
    {
      "code": 6003,
      "name": "missingSignature",
      "msg": "Missing Ed25519 signature instruction before withdraw"
    },
    {
      "code": 6004,
      "name": "malformedSignatureInstruction",
      "msg": "Ed25519 instruction is malformed or not self-contained"
    },
    {
      "code": 6005,
      "name": "wrongSigner",
      "msg": "Withdrawal was not signed by the settlement authority"
    },
    {
      "code": 6006,
      "name": "wrongMessage",
      "msg": "Signed withdrawal message does not match this withdrawal"
    },
    {
      "code": 6007,
      "name": "notSettlementAuthority",
      "msg": "Signer is not the settlement authority"
    },
    {
      "code": 6008,
      "name": "batchOutOfOrder",
      "msg": "Batch commit must start at the next uncommitted batch id"
    },
    {
      "code": 6009,
      "name": "badBatchRange",
      "msg": "Invalid batch range"
    }
  ],
  "types": [
    {
      "name": "batchCommitted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "startBatchId",
            "type": "u64"
          },
          {
            "name": "endBatchId",
            "type": "u64"
          },
          {
            "name": "root",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "clearingPrice",
            "type": "u64"
          },
          {
            "name": "volume",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "batchRecord",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "startBatchId",
            "type": "u64"
          },
          {
            "name": "endBatchId",
            "type": "u64"
          },
          {
            "name": "root",
            "docs": [
              "sequencer hash over all order ciphertexts in the range"
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "clearingPrice",
            "docs": [
              "clearing price of the last batch in the range (micro-USD)"
            ],
            "type": "u64"
          },
          {
            "name": "volume",
            "docs": [
              "total matched volume across the range (lots)"
            ],
            "type": "u64"
          },
          {
            "name": "slot",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "config",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "docs": [
              "collateral mint (mock USDC, 6 decimals)"
            ],
            "type": "pubkey"
          },
          {
            "name": "settlementAuthority",
            "docs": [
              "signs withdrawals, batch commits and liquidation records"
            ],
            "type": "pubkey"
          },
          {
            "name": "nodeSignKeys",
            "docs": [
              "ed25519 keys the 3 nodes sign equity shares with"
            ],
            "type": {
              "array": [
                "pubkey",
                3
              ]
            }
          },
          {
            "name": "nodeBoxKeys",
            "docs": [
              "X25519 keys clients encrypt order shares to. Read from chain, so the",
              "sequencer cannot swap in its own keys and decrypt all three shares."
            ],
            "type": {
              "array": [
                {
                  "array": [
                    "u8",
                    32
                  ]
                },
                3
              ]
            }
          },
          {
            "name": "nextBatchId",
            "docs": [
              "first batch id the next commit must start at"
            ],
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "vaultBump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "deposited",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "traderAccount",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "collateral",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "liquidated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "traderAccount",
            "type": "pubkey"
          },
          {
            "name": "batchId",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "liquidationRecord",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "traderAccount",
            "type": "pubkey"
          },
          {
            "name": "batchId",
            "type": "u64"
          },
          {
            "name": "slot",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "traderAccount",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "owner",
            "docs": [
              "pseudonymous trading key"
            ],
            "type": "pubkey"
          },
          {
            "name": "collateral",
            "docs": [
              "public net collateral in mint base units (deposits − withdrawals); may go negative after withdrawing profit"
            ],
            "type": "i64"
          },
          {
            "name": "withdrawNonce",
            "docs": [
              "next withdrawal nonce; each settlement signature is single-use"
            ],
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "withdrew",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "traderAccount",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "nonce",
            "type": "u64"
          },
          {
            "name": "collateral",
            "type": "i64"
          }
        ]
      }
    }
  ]
};
