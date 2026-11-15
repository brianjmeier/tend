import type { CSSProperties } from "react"

const BOX = 20

const LEAF = 13

const BLADE = "M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"

const STEM = "M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"

const STEM_ORIGIN = "25% 90%"

const BLADE_ORIGIN = "20% 100%"

export function Loader() {
  return (
    <span aria-hidden="true" data-loader="sm" data-phase="waiting" className="inline-flex flex-none items-center justify-center" style={{ width: BOX, height: BOX }}>
      <span aria-hidden="true" className="inline-flex motion-reduce:animate-leaf-breathe">
        <svg
          width={LEAF}
          height={LEAF}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="overflow-visible"
          style={{ transform: `translateX(${-LEAF / 10}px)` }}
        >
          <g data-leaf-part="drift" className="motion-safe:animate-leaf-drift">
            <g data-leaf-part="stem" className="motion-safe:animate-leaf-gust" style={{ transformOrigin: STEM_ORIGIN, transformBox: "view-box" } as CSSProperties}>
              <path d={STEM} />
              <g data-leaf-part="blade" className="motion-safe:animate-leaf-bend" style={{ transformOrigin: BLADE_ORIGIN, transformBox: "view-box" } as CSSProperties}>
                <path d={BLADE} />
              </g>
            </g>
          </g>
        </svg>
      </span>
    </span>
  )
}
