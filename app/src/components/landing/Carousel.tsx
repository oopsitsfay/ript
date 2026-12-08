"use client";

import { Children, useEffect, useRef, useState, type ReactNode } from "react";

/** Horizontal, swipeable row of cards with snap points, dots and arrow buttons. */
export function Carousel({ children, label }: { children: ReactNode; label: string }) {
  const track = useRef<HTMLDivElement>(null);
  const slides = Children.toArray(children);
  const [at, setAt] = useState(0);

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const onScroll = () => {
      const w = (el.firstElementChild as HTMLElement | null)?.offsetWidth ?? el.clientWidth;
      setAt(Math.round(el.scrollLeft / (w + 16)));
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  const go = (i: number) => {
    const el = track.current;
    const card = el?.children[Math.max(0, Math.min(slides.length - 1, i))] as HTMLElement | undefined;
    if (el && card) el.scrollTo({ left: card.offsetLeft - el.offsetLeft, behavior: "smooth" });
  };

  return (
    <div aria-roledescription="carousel" aria-label={label}>
      <div ref={track} className="carousel-track -mx-5 flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-px-5 px-5 pb-2">
        {slides.map((s, i) => (
          <div key={i} className="w-[88%] shrink-0 snap-start md:w-[78%]" aria-roledescription="slide" aria-label={`${i + 1} of ${slides.length}`}>
            {s}
          </div>
        ))}
      </div>
      <div className="mt-5 flex items-center justify-between">
        <div className="flex gap-2">
          {slides.map((_, i) => (
            <button
              key={i}
              aria-label={`Go to slide ${i + 1}`}
              onClick={() => go(i)}
              className={`h-2 rounded-full transition-all ${i === at ? "w-7 bg-[var(--color-text)]" : "w-2 bg-[var(--color-line-2)]"}`}
            />
          ))}
        </div>
        <div className="flex gap-2">
          <button aria-label="Previous" onClick={() => go(at - 1)} disabled={at === 0} className="btn btn-pill h-10 w-10 justify-center p-0 disabled:opacity-30">
            ←
          </button>
          <button aria-label="Next" onClick={() => go(at + 1)} disabled={at >= slides.length - 1} className="btn btn-pill h-10 w-10 justify-center p-0 disabled:opacity-30">
            →
          </button>
        </div>
      </div>
    </div>
  );
}
