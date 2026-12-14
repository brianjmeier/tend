import type { Glyph } from "../../../../packages/kit/src/parts/press/press"
import { Icon } from "./icons"

type Placed = { readonly words: string; readonly glyph: Glyph }

const FACE = "type-wordmark min-w-0 leading-none [overflow-wrap:anywhere]"

function Initial({ glyph }: { readonly glyph: Glyph }) {
  if (glyph !== "sprout") {
    return (
      <span className="inline-block align-[-0.04em]">
        <Icon name={glyph} size={14} />
      </span>
    )
  }
  return (
    <svg viewBox="416 46 644 855" fill="currentColor" className="inline-block h-[0.85em] w-[0.64em] overflow-visible align-[-0.04em]">
      <path d="M750 385 C753 341 741 336 700 332 C600 328 500 303 445 215 C394 132 463 47 580 53 C693 59 807 145 804 283 C860 139 1040 112 1140 208 C1248 312 1148 395 1019 397 C934 399 898 361 853 360 C832 360 826 374 822 398 Q785 396 750 385Z" />
      <path d="M750 369 Q755 413 667 832 C653 906 730 927 742 850 Q812 513 823 391 Z" />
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

export function Mark(props: Placed & { readonly glyphAt: keyof typeof PLACED }) {
  const Placed = PLACED[props.glyphAt]
  return (
    <div data-wordmark="" data-glyph-at={props.glyphAt} className="flex min-w-0 items-center gap-2 px-2 py-1">
      <Placed words={props.words} glyph={props.glyph} />
    </div>
  )
}

export const TendMark = () => <Mark words="Tend" glyph="sprout" glyphAt="initial" />
