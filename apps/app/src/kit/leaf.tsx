import { useLayoutEffect, useState, type AnimationEvent, type CSSProperties } from "react"

import type { Palette } from "../../../../packages/view/src/index"
import { cx, Icon, LEFT_LEAF, RIGHT_LEAF, STEM } from "./icons"
import { NAV_GLYPH } from "./primitives"
import { useTimers } from "./timers"

export type Look = "waits" | "working" | "stuck" | "resting"

export const LEAF_PERIOD_MS = 7000

export const waitFor = (now: number): number => LEAF_PERIOD_MS - (now % LEAF_PERIOD_MS)

type LeafPart = "stem" | "left" | "right"

const PATH: Readonly<Record<LeafPart, string>> = { stem: STEM, left: LEFT_LEAF, right: RIGHT_LEAF }

function Part({ part }: { readonly part: LeafPart }) {
  return (
    <span data-part={part}>
      <svg aria-hidden="true" width={NAV_GLYPH} height={NAV_GLYPH} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" className="block overflow-visible">
        <path d={PATH[part]} />
      </svg>
    </span>
  )
}

export type LeafProps = { readonly glyph: "sprout" | "home"; readonly look: Look; readonly palette: Palette; readonly ink: string }

const leftOf = (event: AnimationEvent<HTMLSpanElement>): boolean => (event.target as HTMLElement).dataset.part === "left"

export function Leaf({ glyph, look, palette, ink }: LeafProps) {
  const timers = useTimers()
  const [wait, setWait] = useState<number | null>(null)
  const [gusting, setGusting] = useState(false)
  const sways = glyph === "sprout" && look === "working"
  useLayoutEffect(() => {
    if (sways && wait === null) setWait(waitFor(timers.now()))
    if (!sways && wait !== null && !gusting) setWait(null)
  }, [sways, wait, gusting, timers])
  const began = (event: AnimationEvent<HTMLSpanElement>): void => {
    if (leftOf(event)) setGusting(true)
  }
  const settled = (event: AnimationEvent<HTMLSpanElement>): void => {
    if (sways || !leftOf(event)) return
    setWait(null)
    setGusting(false)
  }
  return (
    <span
      aria-hidden="true"
      data-leaf={glyph}
      data-look={look}
      data-palette={palette}
      data-swaying={wait === null ? undefined : ""}
      style={wait === null ? undefined : ({ "--leaf-wait": wait } as CSSProperties)}
      className={cx("leaf", ink)}
      onAnimationStart={began}
      onAnimationIteration={settled}
    >
      {glyph === "home" ? (
        <span data-part="house">
          <Icon name="home" size={NAV_GLYPH} />
        </span>
      ) : (
        <>
          <Part part="stem" />
          <Part part="left" />
          <Part part="right" />
        </>
      )}
    </span>
  )
}
