/** Ript mark: three offset shards, one order split three ways. */
export function Logo({ size = 22, withText = true }: { size?: number; withText?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
        <path d="M6 26 13 6h3.6L9.6 26z" fill="var(--color-accent)" />
        <path d="M12.6 26 19.6 6h3.6l-7 20z" fill="var(--color-accent-2)" opacity=".85" />
        <path d="M19.2 26l3.4-9.6h3.6L22.8 26z" fill="var(--color-text)" opacity=".9" />
      </svg>
      {withText && <span className="display text-[1.35rem] leading-none font-bold">ript</span>}
    </span>
  );
}
