import Link from "next/link";
import { Logo } from "@/components/Logo";
import { Ambient } from "@/components/Ambient";
import { PrivacyPreview } from "@/components/landing/PrivacyPreview";
import { Carousel } from "@/components/landing/Carousel";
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

type Status = "live" | "next";

function StatusTag({ s, children }: { s: Status; children: React.ReactNode }) {
  return (
    <span className={`chip ${s === "live" ? "border-[var(--color-long)]/40 text-[var(--color-long)]" : "text-[var(--color-warn)] border-[var(--color-warn)]/40"}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${s === "live" ? "pulse bg-[var(--color-long)]" : "bg-[var(--color-warn)]"}`} />
      {children}
    </span>
  );
}

/** The three layers, each with the tool built for it. */
const LAYERS: { n: string; layer: string; tool: string; hides: string; how: string; status: Status; now: string }[] = [
  {
    n: "1",
    layer: "Money in and out",
    tool: "Helius Privacy Rings",
    hides: "The link between your wallet and your trading account.",
    how: "You deposit into a ring and withdraw to a fresh trading key. On chain, nobody can tell which wallet funds which account.",
    status: "next",
    now: "Vault deposits and withdrawals are live on devnet. Ring routing plugs in at the deposit step.",
  },
  {
    n: "2",
    layer: "Orders and positions",
    tool: "Split-order nodes in TEEs",
    hides: "Side, size, limit price, entry, PnL.",
    how: "Your browser splits each order into three random shares and encrypts one to each node. Each node only ever holds noise. Matching is a batch auction that needs nothing but addition, so the nodes never combine their shares. Each node runs inside a TEE on a separate operator, so the people running the machines can't read their memory either.",
    status: "live",
    now: "Split-order matching runs on devnet now, three nodes, one price per second. TEE hosting (Phala, Intel TDX) is next.",
  },
  {
    n: "3",
    layer: "Liquidations",
    tool: "Arcium MPC",
    hides: "Your liquidation price.",
    how: "The margin check runs as a multi-party computation over the same shares. It returns one bit per account: liquidate or not. The position is taken over at the mark without anyone seeing its size.",
    status: "next",
    now: "Liquidations run on devnet now and answer with one bit per account. The Arcium circuit takes over the check.",
  },
];

/** Hero visual: the three layers stacked, with what runs today. */
function LayerStack() {
  return (
    <div className="relative rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel)]/80 p-5 shadow-[0_30px_80px_-30px_rgba(12,14,24,0.35)] backdrop-blur-xl">
      <div className="flex items-center justify-between">
        <span className="label">One trade, three layers</span>
        <span className="chip">SOL-PERP</span>
      </div>
      <div className="mt-4 space-y-2.5">
        {LAYERS.map((l) => (
          <div key={l.n} className="rounded-xl border border-[var(--color-line-2)] bg-[var(--color-ink-2)] p-4">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[13px] text-[var(--color-mute)]">
                <span className="num mr-2 text-[var(--color-dim)]">{l.n}</span>
                {l.layer}
              </span>
              <StatusTag s={l.status}>{l.status === "live" ? "live" : "next"}</StatusTag>
            </div>
            <div className="mt-1.5 text-[17px] font-semibold">{l.tool}</div>
            <div className="mt-0.5 text-[12.5px] text-[var(--color-dim)]">Hides: {l.hides}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

const SPECS = [
  ["Market", "SOL-PERP, USDC margin, up to 10x"],
  ["Matching", "1 s batch auction, 41 price ticks"],
  ["Trust", "Private if one of three nodes is honest"],
];

const GAPS = [
  {
    t: "Private deposits only",
    d: "Your wallet is unlinked, but once you trade, your orders, position and liquidation price sit in public like everyone else's.",
  },
  {
    t: "Private order book only",
    d: "Orders are hidden from other traders, but the deposit still ties the account to your wallet, and the risk engine sees every position to check margin.",
  },
  {
    t: "Private liquidations only",
    d: "The check is hidden, but the position it checks was public the moment it was opened.",
  },
];

const FLOW = [
  ["Split", "Your browser turns the order into buy and sell vectors over a 41-tick price grid, then splits every number into three random shares. One share goes to each node, encrypted to that node's key. Even the side is hidden: every order carries both vectors."],
  ["Match", "Once a second, each node adds up its shares of all orders in the batch. Only the combined demand and supply per tick are revealed, and the batch clears at one price for everyone. There is no queue to jump."],
  ["Settle", "Fills update each node's share of your position. A hash of every batch is committed to Solana. Your browser asks the three nodes for their shares, sealed to a one-time key, and rebuilds your entry, PnL and liquidation price on your screen only."],
];

const PUBLIC = [
  ["Clearing price and volume", "one price per batch"],
  ["Total depth per tick", "only for batches with 3 or more orders"],
  ["Deposits and withdrawals", "on chain, until Rings is in"],
  ["Which account was liquidated, and when", "never its size or price"],
];

const STACK = [
  ["Solana and Anchor", "Vault program: holds USDC, checks settlement signatures, records batch commits and liquidations."],
  ["Pyth", "SOL/USD from the on-chain feed. Sets each batch's price grid and the mark."],
  ["Helius", "Privacy Rings for deposits and withdrawals."],
  ["Phala", "Intel TDX enclaves for the share nodes, with attestation."],
  ["Arcium", "MPC for the liquidation and withdrawal margin checks."],
];

export default function Landing() {
  return (
    <div className="relative overflow-x-hidden">
      <Ambient />
      {/* nav */}
      <header className="pointer-events-none absolute top-0 right-0 left-0 z-30 sm:fixed pt-[max(12px,env(safe-area-inset-top))]">
        <nav className="mx-auto flex max-w-6xl items-center gap-3 px-3 md:px-5">
          <Link href="/" aria-label="Ript home" className="glass-pill pointer-events-auto flex h-12 items-center px-4">
            <Logo />
          </Link>
          <div className="glass-pill pointer-events-auto mx-auto hidden h-12 items-center gap-6 px-6 text-sm text-[var(--color-mute)] md:flex">
            <a href="#gap" className="hover:text-[var(--color-text)]">The gap</a>
            <a href="#design" className="hover:text-[var(--color-text)]">Design</a>
            <a href="#flow" className="hover:text-[var(--color-text)]">How a trade works</a>
            <a href="#stack" className="hover:text-[var(--color-text)]">Stack</a>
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
              { href: "#gap", label: "The gap" },
              { href: "#design", label: "Design" },
              { href: "#flow", label: "How a trade works" },
              { href: "#stack", label: "Stack" },
              { href: "/trade/", label: "Trading terminal" },
              ...(REPO ? [{ href: REPO, label: "GitHub", external: true }] : []),
            ]}
          />
        </nav>
      </header>

      {/* hero */}
      <section className="relative pt-16">
        <div className="mx-auto grid max-w-6xl items-center gap-14 px-5 pt-20 pb-16 md:pt-28 lg:grid-cols-[1.1fr_1fr]">
          <div className="rise">
            <h1 className="display text-5xl leading-[1.04] font-bold md:text-[4rem]">
              Private perps.
              <br />
              <span className="gradient-text">Every layer.</span>
            </h1>
            <div className="mt-7 max-w-xl border-l-2 border-[var(--color-line-2)] pl-5">
              <div className="label">What Ript is</div>
              <p className="mt-2 text-[16px] leading-relaxed text-[var(--color-mute)]">
                A perpetual futures exchange for SOL on Solana. Your browser secret-shares every order across three independent nodes, and a one-second
                batch auction matches orders on those shares directly, so no machine ever holds a readable order or position. Around that core, the share
                nodes move into TEEs, margin and liquidation checks move to Arcium MPC and output a single bit, and deposits and withdrawals go through
                Helius Privacy Rings.
              </p>
              <dl className="mt-5 grid gap-3 text-[13px] sm:grid-cols-3">
                {SPECS.map(([k, v]) => (
                  <div key={k}>
                    <dt className="label">{k}</dt>
                    <dd className="mt-1 text-[var(--color-text)]">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/trade/" className="btn btn-primary px-5 py-3 text-[15px]">
                Open the terminal <Arrow />
              </Link>
              <a href="#design" className="btn btn-ghost px-5 py-3 text-[15px]">
                See the design
              </a>
            </div>
          </div>
          <div className="rise [animation-delay:150ms]">
            <LayerStack />
          </div>
        </div>
      </section>

      {/* off-white band: the private trade preview and the live market */}
      <section className="band-light">
        <div className="mx-auto max-w-6xl px-5 pt-16 md:pt-20">
          <div className="label">Private at every step</div>
          <h2 className="display mt-3 text-3xl leading-tight font-bold md:text-[2.6rem]">One trade, from deposit to withdrawal.</h2>
          <p className="mt-4 max-w-2xl leading-relaxed text-[var(--color-mute)]">
            Every step of a trade leaves a public trace. On Ript that trace never carries the parts that matter. Each step shows what anyone watching the
            chain or a server sees, next to what only your browser sees.
          </p>
          <div className="mt-8">
            <PrivacyPreview />
          </div>
        </div>
        <div className="band-market mt-16">
          <div className="mx-auto max-w-6xl px-5 pt-16 pb-16 md:pb-20">
            <div className="label mb-3">The market right now</div>
            <LiveStats />
          </div>
        </div>
      </section>

      {/* gap */}
      <Section
        id="gap"
        eyebrow="The gap"
        title="One private layer is not a private exchange."
        intro="Private perps so far protect one part of the trade and leave the rest on display. But a position leaks through whichever part is still public: the deposit that funded it, the orders that built it, or the margin check that watches it."
      >
        <div className="grid gap-4 md:grid-cols-3">
          {GAPS.map((p) => (
            <div key={p.t} className="panel p-6">
              <h3 className="text-lg font-semibold">{p.t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-[var(--color-mute)]">{p.d}</p>
            </div>
          ))}
        </div>
      </Section>

      {/* design */}
      <Section id="design" eyebrow="The design" title="Three layers, three tools." intro="Each layer uses the privacy tool that fits it, and the three work on the same data: your position never exists in one place.">
        <Carousel label="The three layers">
          {LAYERS.map((l) => (
            <div key={l.n} className="panel grid h-full gap-6 p-6 md:grid-cols-[220px_1fr] md:p-8">
              <div>
                <div className="num text-sm text-[var(--color-dim)]">Layer {l.n}</div>
                <div className="mt-1 text-sm text-[var(--color-mute)]">{l.layer}</div>
                <h3 className="display mt-2 text-2xl font-semibold">{l.tool}</h3>
              </div>
              <div>
                <div className="font-medium">Hides {l.hides.charAt(0).toLowerCase() + l.hides.slice(1)}</div>
                <p className="mt-2 text-sm leading-relaxed text-[var(--color-mute)]">{l.how}</p>
                <div className="mt-4 flex flex-wrap items-start gap-3 border-t border-[var(--color-line)] pt-4">
                  <StatusTag s={l.status}>{l.status === "live" ? "Running" : "In progress"}</StatusTag>
                  <p className="min-w-0 flex-1 text-[13px] leading-relaxed text-[var(--color-dim)]">{l.now}</p>
                </div>
              </div>
            </div>
          ))}
        </Carousel>
      </Section>

      {/* flow */}
      <Section id="flow" eyebrow="A trade, step by step" title="From your browser to Solana." intro="Matching a batch auction needs only addition, and random shares add up exactly. That is what lets three nodes match orders none of them can read.">
        <div className="grid gap-4 lg:grid-cols-3">
          {FLOW.map(([t, d], i) => (
            <div key={t} className="panel relative overflow-hidden p-6">
              <div className="display absolute -top-3 -right-1 text-[5.5rem] leading-none font-bold text-[var(--color-line)]">0{i + 1}</div>
              <h3 className="relative text-xl font-semibold">{t}</h3>
              <p className="relative mt-2 text-sm leading-relaxed text-[var(--color-mute)]">{d}</p>
            </div>
          ))}
        </div>
        <div className="mt-6 grid items-center gap-8 rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel)] p-6 md:grid-cols-2 md:p-8">
          <div>
            <h3 className="display text-2xl font-semibold">Node a, right now</h3>
            <p className="mt-3 text-sm leading-relaxed text-[var(--color-mute)]">
              These are node a&apos;s live shares of recent orders and positions. Random 127-bit numbers: no side, no size, no price. The terminal shows all
              three nodes side by side.
            </p>
            <Link href="/trade/" className="btn mt-5">
              Open the node view <Arrow />
            </Link>
          </div>
          <NoiseWall />
        </div>
      </Section>

      {/* public + stack */}
      <Section id="stack" eyebrow="Built on" title="Solana, Pyth, Helius, Phala, Arcium.">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {STACK.map(([t, d]) => (
            <div key={t} className="panel p-5">
              <div className="font-semibold">{t}</div>
              <p className="mt-2 text-[13px] leading-relaxed text-[var(--color-mute)]">{d}</p>
            </div>
          ))}
        </div>
        <div className="panel mt-6 p-6 md:p-8">
          <div className="label">What stays public</div>
          <ul className="mt-4 grid gap-x-10 divide-y divide-[var(--color-line)] md:grid-cols-2 md:divide-y-0">
            {PUBLIC.map(([a, b]) => (
              <li key={a} className="flex items-baseline justify-between gap-4 py-3">
                <span className="font-medium">{a}</span>
                <span className="text-right text-sm text-[var(--color-mute)]">{b}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[13px] leading-relaxed text-[var(--color-dim)]">
            Privacy holds as long as one of the three nodes is honest. In this devnet build one operator runs all three.
          </p>
        </div>
      </Section>

      {/* cta */}
      <section className="relative mx-auto max-w-6xl px-5 pb-24">
        <div className="glow relative overflow-hidden rounded-3xl border border-[var(--color-line-2)] px-6 py-16 text-center md:py-20">
          <h2 className="display text-4xl font-bold md:text-5xl">Try it on devnet.</h2>
          <p className="mx-auto mt-4 max-w-lg text-[var(--color-mute)]">Connect a wallet, take 1,000 test USDC from the faucet, and place an order. Then open the node view and look for it.</p>
          <Link href="/trade/" className="btn btn-primary mt-8 px-6 py-3 text-[15px]">
            Open the terminal <Arrow />
          </Link>
        </div>
      </section>

      <footer className="border-t border-[var(--color-line)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-5 py-8 text-sm text-[var(--color-dim)]">
          <Logo size={18} />
          <span>Private perps on Solana. Devnet only, test USDC.</span>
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
