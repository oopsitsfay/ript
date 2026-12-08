"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { applyTheme, currentTheme, type Theme } from "@/lib/theme";

export type MenuLink = { href: string; label: string; external?: boolean };

/** Three-line menu: section links plus the Dark / Light switch. */
export function SiteMenu({ links, className = "" }: { links: MenuLink[]; className?: string }) {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>("dark");
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => setTheme(currentTheme()), []);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const pick = (t: Theme) => {
    applyTheme(t);
    setTheme(t);
  };

  return (
    <div ref={ref} className={`pointer-events-auto relative shrink-0 ${className}`}>
      <button
        type="button"
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="glass-pill solid r grid h-12 w-12 place-items-center"
      >
        <span className="relative block h-3.5 w-[18px]" aria-hidden>
          <span className={`menu-line top-0 ${open ? "translate-y-[6px] rotate-45" : ""}`} />
          <span className={`menu-line top-[6px] ${open ? "opacity-0" : ""}`} />
          <span className={`menu-line top-3 ${open ? "-translate-y-[6px] -rotate-45" : ""}`} />
        </span>
      </button>

      {open && (
        <div id={id} className="menu-sheet absolute top-[calc(100%+10px)] right-0 w-64 rounded-2xl p-2">
          <nav className="flex flex-col">
            {links.map((l) =>
              l.external ? (
                <a key={l.href} href={l.href} target="_blank" rel="noreferrer" className="menu-item" onClick={() => setOpen(false)}>
                  {l.label} <span aria-hidden>↗</span>
                </a>
              ) : (
                <Link key={l.href} href={l.href} className="menu-item" onClick={() => setOpen(false)}>
                  {l.label}
                </Link>
              ),
            )}
          </nav>
          <div className="mt-2 border-t border-[var(--color-line)] px-2 pt-3 pb-1">
            <div className="label mb-2">Mode</div>
            <div className="seg" role="radiogroup" aria-label="Colour mode">
              {(["dark", "light"] as const).map((t) => (
                <button key={t} role="radio" aria-checked={theme === t} data-on={theme === t} onClick={() => pick(t)}>
                  {t === "dark" ? "☾ Dark" : "☀ Light"}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
