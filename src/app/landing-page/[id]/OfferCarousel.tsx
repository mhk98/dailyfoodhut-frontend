"use client";

import { useEffect, useRef, useState } from "react";

const AUTOPLAY_MS = 4000;
const SWIPE_PX = 40;
// Two images are shown side by side on every screen size.
const PER_PAGE = 2;

// Two-up carousel: each page shows two images side by side, the strip loops endlessly,
// and it auto-advances a page at a time (arrows, dots and swipe also work).
export default function OfferCarousel({
  images,
  accentColor,
}: {
  images: string[];
  accentColor: string;
}) {
  const count = images.length;
  const perPage = Math.min(PER_PAGE, count);
  const pageCount = perPage ? Math.ceil(count / perPage) : 0;
  const [page, setPage] = useState(0);
  const [paused, setPaused] = useState(false);
  const pointerStart = useRef<number | null>(null);

  const go = (index: number) =>
    setPage(((index % pageCount) + pageCount) % pageCount);

  useEffect(() => {
    if (paused || pageCount < 2) return undefined;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return undefined;
    }
    const timer = window.setTimeout(() => go(page + 1), AUTOPLAY_MS);
    return () => window.clearTimeout(timer);
  });

  if (!count) return null;

  // Build pages of `perPage` images; the last page wraps around when the count is odd.
  const pages = Array.from({ length: pageCount }, (_, p) =>
    Array.from({ length: perPage }, (_, k) => (p * perPage + k) % count),
  );

  return (
    <div
      className="offer-carousel relative select-none"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div
        className="relative overflow-hidden rounded-2xl"
        style={{
          background:
            "radial-gradient(ellipse at center, #ffffff 0%, #f1f5f9 70%, #e2e8f0 100%)",
        }}
        onPointerDown={(event) => {
          pointerStart.current = event.clientX;
        }}
        onPointerUp={(event) => {
          if (pointerStart.current === null) return;
          const moved = event.clientX - pointerStart.current;
          pointerStart.current = null;
          if (Math.abs(moved) > SWIPE_PX) go(page + (moved < 0 ? 1 : -1));
        }}
      >
        <div
          className="flex transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ transform: `translateX(-${page * 100}%)` }}
        >
          {pages.map((indexes, p) => (
            <div
              key={p}
              className="grid w-full shrink-0 gap-3 p-3 md:gap-5 md:p-5"
              style={{
                gridTemplateColumns: `repeat(${perPage}, minmax(0, 1fr))`,
              }}
            >
              {indexes.map((imageIndex, k) => (
                <div
                  key={`${p}-${k}`}
                  className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-2xl bg-white"
                  style={{
                    boxShadow:
                      "0 10px 24px -10px rgba(15,23,42,0.25), 0 0 0 1px rgba(15,23,42,0.05)",
                  }}
                >
                  <img
                    src={images[imageIndex]}
                    alt={`Slide ${imageIndex + 1}`}
                    draggable={false}
                    className="h-full w-full object-contain p-2 md:p-3"
                    loading={p === page ? undefined : "lazy"}
                  />
                </div>
              ))}
            </div>
          ))}
        </div>

        {pageCount > 1 ? (
          <>
            <ArrowButton side="left" onClick={() => go(page - 1)} />
            <ArrowButton side="right" onClick={() => go(page + 1)} />
          </>
        ) : null}
      </div>

      {pageCount > 1 ? (
        <div className="mt-5 flex items-center justify-center gap-4">
          <div className="flex items-center gap-1.5">
            {pages.map((_, index) => {
              const current = index === page;
              return (
                <button
                  key={index}
                  type="button"
                  onClick={() => go(index)}
                  aria-label={`Go to slide ${index + 1}`}
                  className="relative h-1.5 overflow-hidden rounded-full bg-slate-200 transition-all duration-300"
                  style={{ width: current ? 36 : 10 }}
                >
                  {current ? (
                    <span
                      key={`${page}-${paused}`}
                      className="absolute inset-y-0 left-0 rounded-full"
                      style={{
                        backgroundColor: accentColor,
                        width: paused ? "100%" : undefined,
                        animation: paused
                          ? undefined
                          : `offer-carousel-progress ${AUTOPLAY_MS}ms linear forwards`,
                      }}
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
          <span className="text-xs font-semibold tabular-nums text-slate-400">
            <span style={{ color: accentColor }}>
              {String(page + 1).padStart(2, "0")}
            </span>{" "}
            / {String(pageCount).padStart(2, "0")}
          </span>
        </div>
      ) : null}

      <style>{`
        @keyframes offer-carousel-progress { from { width: 0% } to { width: 100% } }
      `}</style>
    </div>
  );
}

function ArrowButton({
  side,
  onClick,
}: {
  side: "left" | "right";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={side === "left" ? "Previous slide" : "Next slide"}
      className={`absolute top-1/2 z-20 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-white/70 bg-white/80 text-slate-800 shadow-lg backdrop-blur transition hover:scale-105 hover:bg-white sm:h-10 sm:w-10 md:h-12 md:w-12 ${side === "left" ? "left-1.5 sm:left-3 md:left-5" : "right-1.5 sm:right-3 md:right-5"}`}
    >
      <svg
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        viewBox="0 0 24 24"
        aria-hidden
      >
        <path d={side === "left" ? "M15 18l-6-6 6-6" : "M9 18l6-6-6-6"} />
      </svg>
    </button>
  );
}
