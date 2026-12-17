import { useLayoutEffect, useRef, useState, type AnimationEvent, type CSSProperties } from "react"

import type { Palette } from "../../../../packages/view/src/index"
import { cx, Icon } from "./icons"
import { imageSetOf } from "./loader"
import { NAV_GLYPH } from "./primitives"

export type Look = "waits" | "working" | "stuck" | "resting"

const SAGE = [new URL("./assets/worn-sage@1x.png", import.meta.url).href, new URL("./assets/worn-sage@2x.png", import.meta.url).href, new URL("./assets/worn-sage@3x.png", import.meta.url).href] as const

const WORN: Readonly<Record<Palette, { readonly sheets: readonly string[]; readonly look: string }>> = {
  "role-1": { sheets: SAGE, look: "" },
  "role-2": { sheets: [new URL("./assets/worn-lavender@1x.png", import.meta.url).href, new URL("./assets/worn-lavender@2x.png", import.meta.url).href, new URL("./assets/worn-lavender@3x.png", import.meta.url).href], look: "" },
  "role-3": { sheets: [new URL("./assets/worn-ochre@1x.png", import.meta.url).href, new URL("./assets/worn-ochre@2x.png", import.meta.url).href, new URL("./assets/worn-ochre@3x.png", import.meta.url).href], look: "" },
  "role-4": { sheets: [new URL("./assets/worn-rose@1x.png", import.meta.url).href, new URL("./assets/worn-rose@2x.png", import.meta.url).href, new URL("./assets/worn-rose@3x.png", import.meta.url).href], look: "" },
  "role-5": { sheets: [new URL("./assets/worn-teal@1x.png", import.meta.url).href, new URL("./assets/worn-teal@2x.png", import.meta.url).href, new URL("./assets/worn-teal@3x.png", import.meta.url).href], look: "" },
  "role-6": { sheets: [new URL("./assets/worn-indigo@1x.png", import.meta.url).href, new URL("./assets/worn-indigo@2x.png", import.meta.url).href, new URL("./assets/worn-indigo@3x.png", import.meta.url).href], look: "" },
  home: { sheets: [new URL("./assets/worn-blue@1x.png", import.meta.url).href, new URL("./assets/worn-blue@2x.png", import.meta.url).href, new URL("./assets/worn-blue@3x.png", import.meta.url).href], look: "" },
  unlisted: { sheets: SAGE, look: "grayscale" },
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

export function Leaf({ glyph, look, palette, ink }: LeafProps) {
  const [gusting, setGusting] = useState(false)
  if (gusting && look === "waits") setGusting(false)
  const sways = glyph === "sprout" && look === "working"
  const swaying = sways || (gusting && look !== "waits")
  const drawn = useRef<HTMLSpanElement | null>(null)
  useLayoutEffect(() => {
    if (swaying && drawn.current !== null) breezesIn(drawn.current)
  }, [swaying])
  const began = (event: AnimationEvent<HTMLSpanElement>): void => {
    breezesIn(event.currentTarget)
    setGusting(sways)
  }
  const settled = (): void => {
    if (!sways) setGusting(false)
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
        <span data-part="sprout" className={WORN[palette].look} style={{ "--sheet": imageSetOf(WORN[palette].sheets) } as CSSProperties} />
      )}
    </span>
  )
}
