import type { Glyph } from "../../../../../../packages/kit/src/parts/press/press"
import { Wordmark } from "../../../../../../packages/kit/src/parts/wordmark/wordmark"
import { Icon } from "../../../kit/icons"
import { drawn } from "../drawing"

type Placed = { readonly words: string; readonly glyph: Glyph }

const FACE = "type-wordmark min-w-0 leading-none [overflow-wrap:anywhere]"

const LETTERED: ReadonlyMap<Glyph, string> = new Map([["sprout", "M25 74Q29 42 33 20M33 20C25 10 14.3 7.8 3 14 11 24 21.7 26.2 33 20zM33 21C39.7 8.8 50.8 4.5 64 9 57.3 21.2 46.2 25.5 33 21z"]])

function Initial({ glyph }: { readonly glyph: Glyph }) {
  const lettered = LETTERED.get(glyph)
  if (lettered === undefined) {
    return (
      <span className="inline-block align-[-0.04em]">
        <Icon name={glyph} size={14} />
      </span>
    )
  }
  return (
    <svg viewBox="0 0 50 76" fill="none" stroke="currentColor" strokeWidth={7.5} strokeLinecap="round" strokeLinejoin="round" className="inline-block h-[0.76em] w-[0.5em] overflow-visible align-[-0.04em]">
      <path d={lettered} />
    </svg>
  )
}

function Beside({ words, glyph }: Placed) {
  return (
    <>
      <span aria-hidden="true" className="flex flex-none">
        <Icon name={glyph} size={18} />
      </span>
      <span className={FACE}>{words}</span>
    </>
  )
}

function AsInitial({ words, glyph }: Placed) {
  return (
    <>
      <span className="sr-only">{words}</span>
      <span aria-hidden="true" className={FACE}>
        <Initial glyph={glyph} />
        {Array.from(words).slice(1).join("")}
      </span>
    </>
  )
}

const PLACED = { beside: Beside, initial: AsInitial } as const

export const DrawnWordmark = drawn(Wordmark, ({ props }) => {
  const Placed = PLACED[props.glyphAt]
  return (
    <div data-wordmark="" data-glyph-at={props.glyphAt} className="flex min-w-0 items-center gap-2 px-2 py-1">
      <Placed words={props.words} glyph={props.glyph} />
    </div>
  )
})
