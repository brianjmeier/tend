import { useLayoutEffect, useRef, useState, type AnimationEvent } from "react"

import type { Palette } from "../../../../packages/view/src/index"
import { cx, Icon, LEFT_LEAF, RIGHT_LEAF, STEM } from "./icons"
import { NAV_GLYPH } from "./primitives"

export type Look = "waits" | "working" | "stuck" | "resting"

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

const onTheGrid = (animation: Animation): void => {
  const period = Number(animation.effect?.getComputedTiming().duration)
  const now = animation.timeline?.currentTime
  if (!(period > 0) || now === null || now === undefined) return
  const start = animation.startTime === null ? null : Number(animation.startTime)
  if (start === null || start % period !== 0) animation.startTime = Math.ceil(Number(now) / period) * period
}

const breezesIn = (leaf: Element): void =>
  leaf.querySelectorAll(":scope > [data-part]").forEach((part) =>
    part.getAnimations().forEach((animation) => {
      if ("animationName" in animation) onTheGrid(animation)
    }),
  )

const leftOf = (event: AnimationEvent<HTMLSpanElement>): boolean => (event.target as HTMLElement).dataset.part === "left"

export function Leaf({ glyph, look, palette, ink }: LeafProps) {
  const [gusting, setGusting] = useState(false)
  const sways = glyph === "sprout" && look === "working"
  const swaying = sways || gusting
  const drawn = useRef<HTMLSpanElement | null>(null)
  useLayoutEffect(() => {
    if (swaying && drawn.current !== null) breezesIn(drawn.current)
  }, [swaying])
  const began = (event: AnimationEvent<HTMLSpanElement>): void => {
    breezesIn(event.currentTarget)
    if (leftOf(event)) setGusting(sways)
  }
  const settled = (event: AnimationEvent<HTMLSpanElement>): void => {
    if (!sways && leftOf(event)) setGusting(false)
  }
  return (
    <span
      ref={drawn}
      aria-hidden="true"
      data-leaf={glyph}
      data-look={look}
      data-palette={palette}
      data-swaying={swaying ? "" : undefined}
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
