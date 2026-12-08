import Link from "next/link";
import { Logo } from "@/components/Logo";
import { Ambient } from "@/components/Ambient";
import { LiveStats, NoiseWall } from "@/components/landing/Live";
import { SiteMenu } from "@/components/SiteMenu";

const REPO = process.env.NEXT_PUBLIC_REPO_URL;

function Arrow() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
      <path d="M3 8h9M8.5 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Section({ id, eyebrow, title, intro, children }: { id?: string; eyebrow: string; title: React.ReactNode; intro?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} className="mx-auto max-w-6xl scroll-mt-20 px-5 py-20 md:py-28">
      <div className="label mb-3 text-[var(--color-accent)]">{eyebrow}</div>
      <h2 className="display max-w-3xl text-3xl font-semibold md:text-[2.6rem] md:leading-[1.1]">{title}</h2>
      {intro && <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[var(--color-mute)]">{intro}</p>}
      <div className="mt-12">{children}</div>
    </section>
  );
}

/** The hero visual: one order leaves the browser as three meaningless shares. */
function SplitVisual() {
  const shares = [
    { n: "a", hex: "5d1c0f9a77e3b2c4…a0f1e98d", c: "#0a0a0c" },
    { n: "b", hex: "1f8e6c2d9b4a7e03…c5d18f2b", c: "#4b505d" },
    { n: "c", hex: "6a3b9e1d4c7f20a5…8e3b1c9d", c: "#9095a3" },
  ];
  return (
    <div className="relative rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel)]/80 p-5 shadow-[0_30px_80px_-30px_rgba(12,14,24,0.35)] backdrop-blur-xl">
      <div className="flex items-center justify-between">
        <span className="label">your browser</span>
        <span className="chip">
          <LockIcon /> never leaves this page
        </span>
      </div>
      <div className="mt-3 rounded-xl border border-[var(--color-line-2)] bg-[var(--color-ink-2)] p-4">
        <div className="flex items-baseline justify-between">
          <span className="text-lg font-semibold text-[var(--color-long)]">Long 4.20 SOL</span>
          <span className="num text-sm text-[var(--color-mute)]">market · 5x</span>
        </div>
        <div className="mt-1 text-xs text-[var(--color-dim)]">liquidation at $128.40 · known only to you</div>
      </div>
      <div className="my-3 flex items-center gap-2 text-[11px] text-[var(--color-mute)]">
        <div className="h-px flex-1 bg-[var(--color-line-2)]" />
        split into 3 random shares, each encrypted to one node
        <div className="h-px flex-1 bg-[var(--color-line-2)]" />
      </div>
      <div className="space-y-2">
        {shares.map((s) => (
          <div key={s.n} className="flex items-center gap-3 rounded-lg border border-[var(--color-line)] bg-[var(--color-ink-2)] px-3 py-2.5">
            <span className="num grid h-7 w-7 shrink-0 place-items-center rounded-md text-xs font-bold text-white" style={{ background: s.c }}>
              {s.n}
            </span>
            <span className="num truncate text-[12.5px] text-[var(--color-mute)]">{s.hex}</span>
            <span className="ml-auto shrink-0 text-[10.5px] text-[var(--color-dim)]">node {s.n}</span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11.5px] leading-snug text-[var(--color-dim)]">
        Any one share is uniformly random. All three together are needed to learn anything, and they are only ever added in your browser.
      </p>
    </div>
  );
}

function LockIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 16 16" aria-hidden>
      <rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

const PROBLEMS = [
  {
    t: "Liquidation hunting",
    d: "On a transparent perp, everyone can read where your position dies. Large players push the price just far enough to trigger it, then buy back cheaper.",
  },
  { t: "Front-running", d: "Orders sit in a public queue before they execute. Bots see your size and direction and trade ahead of you." },
  { t: "Copy and fade", d: "A visible book of positions tells the market who is long, how big and how levered. Your edge leaks with every trade." },
];

const STEPS = [
  {
    n: "01",
    t: "Split in your browser",
    d: "Your order becomes a vector over a 41-tick price grid, split into 3 random additive shares. Each share is encrypted to one node. The sequencer only ever relays ciphertext and gives you a signed receipt.",
    tag: "client-side",
  },
  {
    n: "02",
    t: "One price, every second",
    d: "A frequent batch auction. Each node adds up its shares of all orders; only the combined demand and supply curves are revealed, and everyone fills at one clearing price. No queue to jump.",
    tag: "batch auction",
  },
  {
    n: "03",
    t: "Positions stay in pieces",
    d: "Fills update each node's share of your position. Your browser asks all three for their shares, sealed to a one-time key, and rebuilds entry, PnL and liquidation price on your screen only.",
    tag: "settled on Solana",
  },
];

const PRIVATE = [
  ["Side, size, limit price", "Split into 3 random shares before leaving your browser"],
  ["Position, entry, PnL", "Held only as shares, added up only in your browser"],
  ["Liquidation price", "Never published. Only a yes/no per account leaves the check"],
];

const PUBLIC = [
  ["Clearing price and volume", "One price per batch, for everyone"],
  ["Total depth per tick", "Only once a batch has 3+ orders"],
  ["Collateral per trading key", "Deposits and withdrawals are on-chain"],
  ["Who was liquidated, and when", "Account and batch only: never size or price"],
];

const STACK = [
  ["Solana + Anchor", "Vault program holds USDC, verifies settlement signatures with the Ed25519 precompile, records batch commits and liquidations."],
  ["Pyth", "SOL/USD read straight from the on-chain push feed. Sets each batch's price grid and the mark."],
  ["Helius", "RPC for the backend. Helius anonymous Rings are next for unlinked deposits."],
  ["Arcium", "Next: MPC for the liquidation and withdrawal checks, so no single party ever sees a position."],
];

const HONEST = [
  ["Deposits are public", "Wallet → trading key is visible on chain. Helius's free ring hides amounts, not sender and recipient, so it would not unlink. Anonymous Rings are on the roadmap."],
  ["Liquidation check on one node", "Node a rebuilds positions to answer yes/no. Arcium MPC replaces it."],
  ["Withdrawal check", "The sequencer rebuilds the withdrawing account's position at withdrawal time. Arcium replaces it."],
  ["One operator, three nodes", "Privacy needs 1 of 3 honest. In this demo one operator runs all three."],
];

export default function Landing() {
  return (
    <div className="relative overflow-x-hidden">
      <Ambient />
      {/* nav */}
      <header className="pointer-events-none fixed top-0 right-0 left-0 z-30 pt-[max(12px,env(safe-area-inset-top))]">
        <nav className="mx-auto flex max-w-6xl items-center gap-3 px-3 md:px-5">
          <Link href="/" aria-label="Ript home" className="glass-pill pointer-events-auto flex h-12 items-center px-4">
            <Logo />
          </Link>
          <div className="glass-pill pointer-events-auto mx-auto hidden h-12 items-center gap-6 px-6 text-sm text-[var(--color-mute)] md:flex">
            <a href="#problem" className="hover:text-[var(--color-text)]">Why</a>
            <a href="#how" className="hover:text-[var(--color-text)]">How it works</a>
            <a href="#privacy" className="hover:text-[var(--color-text)]">Privacy</a>
            <a href="#roadmap" className="hover:text-[var(--color-text)]">Roadmap</a>
            {REPO && (
              <a href={REPO} className="hover:text-[var(--color-text)]" target="_blank" rel="noreferrer">
                GitHub
              </a>
            )}
          </div>
          <div className="glass-pill r pointer-events-auto ml-auto flex h-12 items-center p-1.5 md:ml-0">
            <Link href="/trade/" className="btn btn-primary btn-pill h-full px-4">
              Launch app <Arrow />
            </Link>
          </div>
          <SiteMenu
            links={[
              { href: "#problem", label: "Why" },
              { href: "#how", label: "How it works" },
              { href: "#privacy", label: "Privacy" },
              { href: "#roadmap", label: "Roadmap" },
              { href: "/trade/", label: "Trading terminal" },
              ...(REPO ? [{ href: REPO, label: "GitHub", external: true }] : []),
            ]}
          />
        </nav>
      </header>

      {/* hero */}
      <section className="relative pt-16">
        <div className="mx-auto grid max-w-6xl items-center gap-14 px-5 pt-20 pb-16 md:pt-28 lg:grid-cols-[1.15fr_1fr]">
          <div className="rise">
            <span className="chip border-[var(--color-accent)]/40 text-[var(--color-text)]">
              <span className="pulse h-1.5 w-1.5 rounded-full bg-[var(--color-long)]" /> Live on Solana devnet · SOL-PERP
            </span>
            <h1 className="display mt-6 text-5xl leading-[1.02] font-bold md:text-[4.4rem]">
              You can&apos;t hunt
              <br />
              <span className="gradient-text">what you can&apos;t see.</span>
            </h1>
            <p className="mt-6 max-w-xl text-[17px] leading-relaxed text-[var(--color-mute)]">
              Ript is a perpetuals exchange where no server sees your side, size, PnL or liquidation price. Your order is split into three random shares
              in your browser, and one fair price clears every second.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/trade/" className="btn btn-primary px-5 py-3 text-[15px]">
                Start trading <Arrow />
              </Link>
              <a href="#how" className="btn btn-ghost px-5 py-3 text-[15px]">
                How it works
              </a>
            </div>
            <p className="mt-4 text-xs text-[var(--color-dim)]">Devnet with test USDC from the built-in faucet. Any Solana wallet.</p>
          </div>
          <div className="rise [animation-delay:150ms]">
            <SplitVisual />
          </div>
        </div>
        <div className="mx-auto max-w-6xl px-5 pb-8">
          <LiveStats />
        </div>
      </section>

      {/* problem */}
      <Section
        id="problem"
        eyebrow="The problem"
        title="On a transparent exchange, your position is a target."
        intro="On-chain perps publish every order and every position. That is great for auditability and terrible for the person trading."
      >
        <div className="grid gap-4 md:grid-cols-3">
          {PROBLEMS.map((p, i) => (
            <div key={p.t} className="panel p-6">
              <div className="num text-sm text-[var(--color-short)]">0{i + 1}</div>
              <h3 className="mt-3 text-lg font-semibold">{p.t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-[var(--color-mute)]">{p.d}</p>
            </div>
          ))}
        </div>
      </Section>

      {/* how */}
      <Section
        id="how"
        eyebrow="How it works"
        title={
          <>
            Three nodes, each holding <span className="gradient-text">noise</span>.
          </>
        }
        intro="Matching a batch auction only needs addition, and additive shares add up perfectly. So the nodes never talk to each other, and no single machine ever holds a plaintext order."
      >
        <div className="grid gap-4 lg:grid-cols-3">
          {STEPS.map((s) => (
            <div key={s.n} className="panel relative overflow-hidden p-6">
              <div className="display absolute -top-3 -right-1 text-[5.5rem] leading-none font-bold text-[var(--color-line)]">{s.n}</div>
              <span className="chip relative">{s.tag}</span>
              <h3 className="relative mt-4 text-xl font-semibold">{s.t}</h3>
              <p className="relative mt-2 text-sm leading-relaxed text-[var(--color-mute)]">{s.d}</p>
            </div>
          ))}
        </div>
        <div className="mt-6 grid items-center gap-8 rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel)] p-6 md:grid-cols-2 md:p-8">
          <div>
            <h3 className="display text-2xl font-semibold">Don&apos;t trust us. Look.</h3>
            <p className="mt-3 text-sm leading-relaxed text-[var(--color-mute)]">
              This is node a&apos;s memory right now: its shares of recent orders and of every account&apos;s position. 127-bit random numbers, no side,
              no size, no price. The app has a live inspector for all three nodes.
            </p>
            <Link href="/trade/" className="btn mt-5">
              Open the inspector <Arrow />
            </Link>
          </div>
          <NoiseWall />
        </div>
      </Section>

      {/* privacy */}
      <Section id="privacy" eyebrow="Privacy, precisely" title="What's hidden, and what isn't." intro="Ript never claims something is private when it isn't. Here is the full list.">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="panel p-6">
            <div className="flex items-center gap-2 text-[var(--color-long)]">
              <LockIcon /> <span className="label text-[var(--color-long)]">Private</span>
            </div>
            <ul className="mt-4 divide-y divide-[var(--color-line)]">
              {PRIVATE.map(([a, b]) => (
                <li key={a} className="py-3">
                  <div className="font-medium">{a}</div>
                  <div className="mt-0.5 text-sm text-[var(--color-mute)]">{b}</div>
                </li>
              ))}
            </ul>
          </div>
          <div className="panel p-6">
            <div className="label">Public</div>
            <ul className="mt-4 divide-y divide-[var(--color-line)]">
              {PUBLIC.map(([a, b]) => (
                <li key={a} className="py-3">
                  <div className="font-medium">{a}</div>
                  <div className="mt-0.5 text-sm text-[var(--color-mute)]">{b}</div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Section>

      {/* stack + roadmap */}
      <Section id="roadmap" eyebrow="Built with" title="Solana-native, honest about the gaps.">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STACK.map(([t, d]) => (
            <div key={t} className="panel p-5">
              <div className="font-semibold">{t}</div>
              <p className="mt-2 text-[13px] leading-relaxed text-[var(--color-mute)]">{d}</p>
            </div>
          ))}
        </div>
        <div className="mt-10 rounded-2xl border border-[var(--color-warn)]/25 bg-[var(--color-warn)]/[0.04] p-6 md:p-8">
          <div className="label text-[var(--color-warn)]">Hackathon build: what&apos;s not finished</div>
          <div className="mt-5 grid gap-6 md:grid-cols-2">
            {HONEST.map(([t, d]) => (
              <div key={t}>
                <div className="font-medium">{t}</div>
                <p className="mt-1 text-sm leading-relaxed text-[var(--color-mute)]">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </Section>

      {/* cta */}
      <section className="relative mx-auto max-w-6xl px-5 pb-24">
        <div className="glow relative overflow-hidden rounded-3xl border border-[var(--color-line-2)] px-6 py-16 text-center md:py-20">
          <h2 className="display text-4xl font-bold md:text-5xl">Trade without a target on your back.</h2>
          <p className="mx-auto mt-4 max-w-lg text-[var(--color-mute)]">Connect a wallet, grab test USDC from the faucet and place your first private order in under a minute.</p>
          <Link href="/trade/" className="btn btn-primary mt-8 px-6 py-3 text-[15px]">
            Launch app <Arrow />
          </Link>
        </div>
      </section>

      <footer className="border-t border-[var(--color-line)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-5 py-8 text-sm text-[var(--color-dim)]">
          <Logo size={18} />
          <span>Built for the Solana Foundation Perps &amp; Prediction Markets Hackathon. Devnet only, mock USDC.</span>
          {REPO && (
            <a className="ml-auto hover:text-[var(--color-text)]" href={REPO} target="_blank" rel="noreferrer">
              Source
            </a>
          )}
        </div>
      </footer>
    </div>
  );
}
