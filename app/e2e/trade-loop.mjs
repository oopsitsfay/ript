// Usage (stack + app running, FAUCET=1, market maker optional): node app/e2e/trade-loop.mjs
// Injects a Wallet Standard test wallet into 2 browser contexts; needs Playwright installed globally.
// Browser end-to-end: 2 wallets in 2 browser contexts, full trade loop through the UI.
import { createRequire as cr } from "node:module";
const { chromium } = cr(import.meta.url)("playwright");
import { createRequire } from "node:module";
const require = createRequire("/home/user/ript/app/package.json");
const { Keypair, Transaction, VersionedTransaction } = require("@solana/web3.js");
const nacl = require("tweetnacl");

const URL = process.env.APP_URL ?? "http://localhost:3000";
const OUT = process.env.OUT ?? "/tmp";

const walletInit = ({ address, publicKey }) => {
  const account = { address, publicKey: new Uint8Array(publicKey), chains: ["solana:localnet", "solana:devnet"], features: ["solana:signTransaction", "solana:signMessage"] };
  const wallet = {
    version: "1.0.0",
    name: "Test Wallet",
    icon: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxIDEiLz4=",
    chains: ["solana:localnet", "solana:devnet"],
    accounts: [account],
    features: {
      "standard:connect": { version: "1.0.0", connect: async () => ({ accounts: [account] }) },
      "standard:disconnect": { version: "1.0.0", disconnect: async () => {} },
      "standard:events": { version: "1.0.0", on: () => () => {} },
      "solana:signTransaction": {
        version: "1.0.0",
        supportedTransactionVersions: ["legacy", 0],
        signTransaction: async (...inputs) =>
          Promise.all(inputs.map(async (i) => ({ signedTransaction: new Uint8Array(await window.__sign("tx", Array.from(i.transaction))) }))),
      },
      "solana:signMessage": {
        version: "1.0.0",
        signMessage: async (...inputs) =>
          Promise.all(inputs.map(async (i) => ({ signedMessage: i.message, signature: new Uint8Array(await window.__sign("msg", Array.from(i.message))) }))),
      },
    },
  };
  const register = (api) => api.register(wallet);
  window.addEventListener("wallet-standard:app-ready", (e) => register(e.detail));
  window.dispatchEvent(new CustomEvent("wallet-standard:register-wallet", { detail: register }));
};

async function openTrader(browser, name) {
  const kp = Keypair.generate();
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(`[${name}] pageerror`, e.message));
  page.on("console", (m) => m.type() === "error" && console.log(`[${name}] console`, m.text().slice(0, 300)));
  await page.exposeFunction("__sign", (kind, bytes) => {
    const b = Uint8Array.from(bytes);
    if (kind === "msg") return Array.from(nacl.sign.detached(b, kp.secretKey));
    let tx;
    try {
      tx = Transaction.from(b);
      tx.partialSign(kp);
      return Array.from(tx.serialize({ requireAllSignatures: false, verifySignatures: false }));
    } catch {
      tx = VersionedTransaction.deserialize(b);
      tx.sign([kp]);
      return Array.from(tx.serialize());
    }
  });
  await page.addInitScript(walletInit, { address: kp.publicKey.toBase58(), publicKey: Array.from(kp.publicKey.toBytes()) });
  await page.goto(`${URL.replace(/\/$/, "")}/trade/`);
  await page.getByRole("button", { name: "Connect wallet" }).first().click();
  await page.getByRole("button", { name: /Test Wallet/ }).click();
  await page.getByRole("button", { name: "Create trading key" }).click();
  await page.getByText("Wallet USDC").waitFor();
  console.log(`[${name}] wallet ${kp.publicKey.toBase58()} connected, trading key created`);
  return { page, ctx, name };
}

async function step(t, label, fn) {
  const s = Date.now();
  try {
    await fn();
  } catch (e) {
    await t.page.screenshot({ path: `${OUT}/fail-${t.name}.png`, fullPage: true }).catch(() => {});
    throw e;
  }
  console.log(`[${t.name}] ${label} (${Date.now() - s} ms)`);
}

const browser = await chromium.launch();
try {
  const A = await openTrader(browser, "A");
  const B = await openTrader(browser, "B");
  for (const t of [A, B]) {
    await step(t, "faucet", async () => {
      await t.page.getByRole("button", { name: "Get 1,000 test USDC" }).click();
      await t.page.getByText("1,000 test USDC sent").waitFor({ timeout: 30_000 });
    });
    await step(t, "public deposit 500", async () => {
      await t.page.getByRole("button", { name: "Public deposit" }).click();
      await t.page.getByText("Deposited 500 USDC").waitFor({ timeout: 30_000 });
      await t.page.getByText("500.00", { exact: true }).nth(1).waitFor({ timeout: 15_000 });
    });
  }
  // A long, B short, 100 USDC margin at 5x
  await step(A, "long order", async () => {
    await A.page.getByRole("button", { name: /^Long \d/ }).click();
    await A.page.getByText(/Receipt #\d+ for batch \d+ · signature verified/).waitFor({ timeout: 15_000 });
  });
  await step(B, "short order", async () => {
    await B.page.getByRole("button", { name: "Short", exact: true }).click();
    await B.page.getByRole("button", { name: /^Short \d/ }).click();
    await B.page.getByText(/Receipt #\d+ for batch \d+ · signature verified/).waitFor({ timeout: 15_000 });
  });
  for (const t of [A, B]) {
    await step(t, "batch cleared + position", async () => {
      await t.page.getByText(/batch cleared at|filled [0-9.]+ SOL at/).first().waitFor({ timeout: 30_000 });
      await t.page.locator("section", { hasText: "My position" }).getByText(t.name === "A" ? "long" : "short", { exact: true }).waitFor({ timeout: 20_000 });
    });
  }
  const pos = async (t) => (await t.page.locator("section", { hasText: "My position" }).innerText()).replace(/\s+/g, " ");
  console.log("A:", (await pos(A)).slice(0, 220));
  console.log("B:", (await pos(B)).slice(0, 220));
  await A.page.getByRole("tab", { name: /Orders/ }).click();
  await A.page.getByRole("button", { name: /show what the sequencer received/ }).first().click();
  await A.page.evaluate(() => window.scrollTo(0, 0)); await A.page.screenshot({ path: `${OUT}/ript-app.png` });
  await B.page.screenshot({ path: `${OUT}/app-B.png`, fullPage: true });

  await step(B, "withdraw 50", async () => {
    await B.page.getByRole("button", { name: "Withdraw", exact: true }).click();
    await B.page.getByRole("button", { name: "Withdraw to wallet" }).click();
    await B.page.getByText("Withdrew 50 USDC").waitFor({ timeout: 30_000 });
  });
  await step(A, "withdraw too much refused", async () => {
    await A.page.getByRole("button", { name: "Withdraw", exact: true }).click();
    await A.page.getByLabel("Withdraw amount").fill("499");
    await A.page.getByRole("button", { name: "Withdraw to wallet" }).click();
    await A.page.getByText(/below initial margin/).waitFor({ timeout: 30_000 });
  });
  await B.page.screenshot({ path: `${OUT}/app-B-after.png`, fullPage: true });
  console.log("E2E PASSED");
} finally {
  await browser.close();
}
