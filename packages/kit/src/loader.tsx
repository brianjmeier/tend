/**
 * What the app wears while it waits (UX-10, the LoaderMotion study of the
 * 2026-09-05 design audit): ONE wind-blown leaf for every generic wait.
 *
 * `Loader` — the brand leaf drawn as two parts, a stem and a blade, so the
 * blade can lag the stem the way a real one does. Three cycles that never
 * phase-lock (design-system.css, from packages/kit/motion/leaf-loader.ts):
 * the stem's gust (5.2 s: one large, one small, rests between), the blade's
 * bend three frames behind it, and a 9 s drift of the whole leaf. Never a
 * pendulum, never a spin. Reduced motion: the leaf breathes in place.
 *
 * `useWait` — the wait's visual life beside the operation's truth: the leaf
 * appears only once a wait has lasted 300 ms (no flash on a quick answer),
 * stays at least 600 ms once shown, and when the wait ends it SETTLES —
 * 900 ms of decaying overshoot from whatever pose it is in — before it
 * goes. None of that touches the operation: the caller's `busy` is the
 * truth, its controls enable the instant the work is done, and a settling
 * leaf is paint only (no live region, aria-hidden). Words beside the leaf
 * belong to the caller and follow `busy`, never the phase.
 *
 * `Wait` — `useWait` and `Loader` in one: the ordinary `{busy ? … : null}`
 * site becomes `<Wait busy={busy} label="Waking…" />`.
 *
 * Sizes are fixed boxes so a leaf never shifts its row: XS 14 (a switch
 * track, a press's icon slot, a sidebar row), S 20, M 30, L 44 (the
 * full-page wait). The colour is `currentColor`, so a leaf inside an amber
 * word or a primary press wears the word's ink.
 */

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"

import { cx } from "./cx"
import { useTimers } from "./clock"
import { REST, SETTLE_MS, SETTLE_OVERSHOOT } from "../motion/leaf-loader"
import { reducedMotionIsRequested, subscribeReducedMotion } from "./screen"

export type LoaderSize = "xs" | "sm" | "md" | "lg"

/** waiting — in the wind; settling — coming to rest after the work is done
 *  (paint only); still — at rest, no motion (the static fallback). */
export type LoaderPhase = "waiting" | "settling" | "still"

/** The box and the leaf inside it, px. */
export const LOADER_SIZES: Readonly<Record<LoaderSize, { readonly box: number; readonly leaf: number }>> = {
  xs: { box: 14, leaf: 9 },
  sm: { box: 20, leaf: 13 },
  md: { box: 30, leaf: 15 },
  lg: { box: 44, leaf: 24 },
}

/* The glyph: lucide's leaf (ISC), 24-unit box, split in two so the blade
   can bend on its own. The stem turns about 25% 90% of the box; the blade
   hangs from 20% 100% of it. */
const BLADE = "M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"
const STEM = "M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"

/* The wind leans the leaf right — the big gust's 14° and the drift's
   +1.6 units — so the glyph sits left of centre by half that lean, a tenth
   of its size, and its whole sweep stays inside the box. */
const sweepCentring = (leaf: number): string => `translateX(${-leaf / 10}px)`

const STEM_ORIGIN = "25% 90%"
const BLADE_ORIGIN = "20% 100%"

/** The rotation, skew and translation a computed `transform` matrix holds —
 *  enough to continue the leaf from wherever the wind left it. */
const poseOf = (element: Element | null): { readonly rotate: number; readonly skew: number; readonly scaleX: number; readonly x: number; readonly y: number } => {
  const rest = { rotate: 0, skew: 0, scaleX: 1, x: 0, y: 0 }
  if (element === null || typeof getComputedStyle !== "function") return rest
  const matrix = getComputedStyle(element).transform.match(/^matrix\(([^)]+)\)$/)
  if (matrix === null) return rest
  const [a, b, c, d, e, f] = matrix[1]!.split(",").map(Number) as [number, number, number, number, number, number]
  /* skewX(θ) scaleX(s) is [s, 0, tan θ, 1]; a rotated stem has no skew. */
  const sheared = b === 0 && d === 1
  return {
    rotate: (Math.atan2(b, a) * 180) / Math.PI,
    skew: sheared ? (Math.atan(c) * 180) / Math.PI : 0,
    scaleX: sheared ? a : 1,
    x: e,
    y: f,
  }
}

/** Where one value stands between its rest and the pose the wind left it
 *  in: `past` 1 is that pose, 0 is rest, −0.18 is past rest. */
const between = (from: number, rest: number) => (past: number): number => rest + (from - rest) * past

/** The settle's keyframes for one part: its pose, then past rest and back
 *  by the study's decaying overshoot. `pose` prints the part at a `past`. */
const settleFrames = (pose: (past: number) => string): Keyframe[] => [
  { transform: pose(1), offset: 0 },
  ...SETTLE_OVERSHOOT.map(({ at, past }) => ({ transform: pose(past), offset: at })),
]

const settle = (element: HTMLElement | SVGElement | null, frames: Keyframe[]): Animation | undefined => {
  if (element === null || typeof element.animate !== "function") return undefined
  return element.animate(frames, { duration: SETTLE_MS, easing: "ease-out", fill: "forwards" })
}

/* Every settle in flight, stopped together the moment the person asks for
   less motion — ONE listener on the preference however many leaves are
   settling (a list of rows completes together), taken up when the first
   settle starts and put down when the last one ends. */
const settling = new Set<() => void>()
let unsubscribeSettles: (() => void) | undefined
const watchSettle = (stop: () => void): (() => void) => {
  settling.add(stop)
  unsubscribeSettles ??= subscribeReducedMotion(() => {
    if (!reducedMotionIsRequested()) return
    for (const each of settling) each()
  })
  return () => {
    settling.delete(stop)
    if (settling.size === 0) {
      unsubscribeSettles?.()
      unsubscribeSettles = undefined
    }
  }
}

/** The live-region attributes of a piece that announces while `announcing`
 *  and is paint only otherwise — the Loader's and the Wait's, one rule. */
const announced = (announcing: boolean, label: string | undefined) => ({
  role: announcing ? "status" : undefined,
  "aria-label": announcing ? label : undefined,
  "aria-hidden": announcing ? undefined : ("true" as const),
})

/** The leaf's place, held while the leaf itself is not yet shown, so a row
 *  never shifts when it appears. */
export function HeldBox({ size }: { readonly size: LoaderSize }) {
  const { box } = LOADER_SIZES[size]
  return <span aria-hidden="true" className="inline-block flex-none" style={{ width: box, height: box }} />
}

export function Loader({
  size = "md",
  label = "Working…",
  quiet = false,
  phase = "waiting",
  className,
}: {
  readonly size?: LoaderSize
  readonly label?: string
  /** Inside something that already announces (a status row, a press):
   *  paint only, no live region of its own. */
  readonly quiet?: boolean
  readonly phase?: LoaderPhase
  readonly className?: string
}) {
  const { box, leaf } = LOADER_SIZES[size]
  const drift = useRef<SVGGElement | null>(null)
  const stem = useRef<SVGGElement | null>(null)
  const blade = useRef<SVGGElement | null>(null)
  /* The settle joins the wind mid-gust: the CSS animations stay on the
     parts through the settling render, so this layout effect can read each
     part's pose while the wind still moves it, then stop the CSS animation
     inline and hand the same pose to a Web Animation that overshoots home.
     Read and hand-off happen before the frame paints, so nothing jumps.
     Reduced motion never moved, so it has nothing to settle — and a
     preference that turns on mid-settle stops the settle where it stands. */
  useLayoutEffect(() => {
    if (phase !== "settling" || reducedMotionIsRequested()) return
    const parts = [drift.current, stem.current, blade.current] as const
    const poses = { drift: poseOf(drift.current), stem: poseOf(stem.current), blade: poseOf(blade.current) }
    for (const part of parts) if (part !== null) part.style.animation = "none"
    const rotate = between(poses.stem.rotate, REST.stem)
    const skew = between(poses.blade.skew, REST.bend.skew)
    const scaleX = between(poses.blade.scaleX, REST.bend.scaleX)
    const x = between(poses.drift.x, REST.drift.x)
    const y = between(poses.drift.y, REST.drift.y)
    const animations = [
      settle(stem.current, settleFrames((past) => `rotate(${rotate(past)}deg)`)),
      settle(blade.current, settleFrames((past) => `skewX(${skew(past)}deg) scaleX(${scaleX(past)})`)),
      settle(drift.current, settleFrames((past) => `translate(${x(past)}px, ${y(past)}px)`)),
    ]
    const stop = () => {
      for (const animation of animations) animation?.cancel()
    }
    const unwatch = watchSettle(stop)
    return () => {
      unwatch()
      stop()
      for (const part of parts) if (part !== null) part.style.animation = ""
    }
  }, [phase])
  const announcing = !quiet && phase === "waiting"
  /* In the wind while waiting, and still wearing the wind's classes while
     settling (the effect above takes over from them); at rest when still. */
  const inWind = phase !== "still"
  return (
    <span
      {...announced(announcing, label)}
      title={announcing ? label : undefined}
      data-loader={size}
      data-phase={phase}
      className={cx("inline-flex flex-none items-center justify-center", className)}
      style={{ width: box, height: box }}
    >
      <span aria-hidden="true" className={cx("inline-flex", phase === "waiting" && "motion-reduce:animate-leaf-breathe")}>
        <svg
          width={leaf}
          height={leaf}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="overflow-visible"
          style={{ transform: sweepCentring(leaf) }}
        >
          <g ref={drift} data-leaf-part="drift" className={cx(inWind && "motion-safe:animate-leaf-drift")}>
            <g
              ref={stem}
              data-leaf-part="stem"
              className={cx(inWind && "motion-safe:animate-leaf-gust")}
              style={{ transformOrigin: STEM_ORIGIN, transformBox: "view-box", transform: inWind ? undefined : `rotate(${REST.stem}deg)` } as CSSProperties}
            >
              <path d={STEM} />
              <g ref={blade} data-leaf-part="blade" className={cx(inWind && "motion-safe:animate-leaf-bend")} style={{ transformOrigin: BLADE_ORIGIN, transformBox: "view-box" } as CSSProperties}>
                <path d={BLADE} />
              </g>
            </g>
          </g>
        </svg>
      </span>
    </span>
  )
}

/* ——— the wait's life ——— */

export type WaitPhase = "hidden" | "waiting" | "settling"

/** The study's timings, ms: the leaf waits 300 before it shows, stays 600
 *  once it has, and settles for 27 frames after the work is done. */
export const WAIT_DELAY_MS = 300
export const WAIT_MINIMUM_MS = 600

export type WaitOptions = {
  /** Show at once — a full-page wait has nothing behind it to flash over. */
  readonly immediate?: boolean
}

/**
 * The visual phase of a wait whose truth is `busy`. Purely cosmetic: the
 * caller's controls and announcements follow `busy`; the phase only says
 * whether a leaf is on screen and whether it is settling.
 */
export const useWait = (busy: boolean, { immediate = false }: WaitOptions = {}): WaitPhase => {
  const showsAtOnce = busy && immediate
  /* The timers the delay and the stay run on: the window's, or the ones a
     test stands over the tree (clock.ts). */
  const timers = useTimers()
  const [phase, setPhase] = useState<WaitPhase>(showsAtOnce ? "waiting" : "hidden")
  /* When the leaf was first shown: the minimum stay counts from here. An
     immediate wait is shown from its first render, so it is stamped there. */
  const shownAt = useRef<number>(showsAtOnce ? timers.now() : 0)
  useEffect(() => {
    const show = () => {
      shownAt.current = timers.now()
      setPhase("waiting")
    }
    if (busy) {
      if (phase === "waiting") return
      /* A wait that returns while its leaf settles keeps its first showing. */
      if (phase === "settling") {
        setPhase("waiting")
        return
      }
      if (immediate) {
        show()
        return
      }
      const timer = timers.setTimeout(show, WAIT_DELAY_MS)
      return () => timers.clearTimeout(timer)
    }
    if (phase === "hidden") return
    /* Done. In motion the leaf settles (the settle runs at least as long
       as the minimum stay); without motion it never moved, so it simply
       stays still until its minimum is up. Then it leaves. */
    if (phase === "waiting" && !reducedMotionIsRequested()) {
      setPhase("settling")
      return
    }
    const remaining = Math.max(0, WAIT_MINIMUM_MS - (timers.now() - shownAt.current))
    const timer = timers.setTimeout(() => setPhase("hidden"), phase === "settling" ? Math.max(remaining, SETTLE_MS) : remaining)
    return () => timers.clearTimeout(timer)
  }, [busy, immediate, phase, timers])
  return phase
}

/**
 * A wait in one piece: the leaf by its phase, the words by the truth. The
 * words and the one status announcement stand the instant `busy` is true
 * — the leaf's 300 ms delay only keeps a fast wait's leaf invisible, in a
 * box that reserves its place so nothing shifts when it does appear. With
 * no children, `label` is what a screen reader hears while `busy`.
 */
export function Wait({
  busy,
  size = "sm",
  label = "Working…",
  quiet = false,
  immediate,
  className,
  children,
}: {
  readonly busy: boolean
  readonly size?: LoaderSize
  readonly label?: string
  /** The enclosing row announces already. */
  readonly quiet?: boolean
  readonly immediate?: boolean | undefined
  readonly className?: string
  /** The words beside the leaf — shown only while `busy`. */
  readonly children?: ReactNode
}) {
  const phase = useWait(busy, { immediate })
  if (!busy && phase === "hidden") return null
  const announcing = busy && !quiet
  return (
    <span
      {...announced(announcing, children === undefined ? label : undefined)}
      data-wait={phase}
      className={cx("inline-flex items-center gap-2", className)}
    >
      {phase === "hidden" ? <HeldBox size={size} /> : <Loader size={size} quiet phase={phase} />}
      {busy ? children : null}
    </span>
  )
}

/** The one announcement a running verb makes — its word, for a screen
 *  reader only, beside the press that shows the leaf. `aria-busy` on a
 *  button is not spoken; this is. */
export function Announce({ children }: { readonly children: string }) {
  return (
    <span className="sr-only" role="status" aria-label={children}>
      {children}
    </span>
  )
}

/**
 * @deprecated The busy clock is retired (UX-10 / TDA-26): every generic
 * wait is the leaf. Kept so a copied component still importing `ClockBusy`
 * draws the XS leaf in its place — in the wind while busy, still when not.
 */
export function ClockBusy({
  busy = true,
  size = 14,
  className,
}: {
  readonly busy?: boolean
  readonly size?: number
  readonly className?: string
}) {
  return <Loader size={size > 16 ? "sm" : "xs"} quiet phase={busy ? "waiting" : "still"} className={className} />
}
