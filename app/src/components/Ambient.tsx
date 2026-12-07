/** Glowing white background, moving in mirror symmetry (see .ambient in globals.css). */
export function Ambient({ quiet = false }: { quiet?: boolean }) {
  return (
    <div className={`ambient ${quiet ? "quiet" : ""}`} aria-hidden>
      <span className="orb tl" />
      <span className="orb tr" />
      <span className="orb bl" />
      <span className="orb br" />
      <span className="halo" />
      <span className="fan" />
      <span className="rings" />
      <span className="dots" />
    </div>
  );
}
