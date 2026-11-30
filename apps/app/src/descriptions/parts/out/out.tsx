import { Out } from "../../../../../../packages/kit/src/parts/out/out"
import type { GardenLine } from "../../../../../../packages/view/src/fill"
import { Icon } from "../../../kit/icons"
import { iconButtonClass } from "../../../kit/primitives"
import { printedFor } from "../../../shell/keys"
import { linesTo, Reading, stepInto, type Live } from "../../live"
import { drawn } from "../drawing"

const NOT_HERE = { words: "The garden in view is not here.", id: null }

const OUT_KEY = printedFor("out", "none")

const aroundIn = (live: Live): { readonly around: GardenLine | null } | null => {
  const path = linesTo(live.data, live.here)
  return path.length === 0 ? null : { around: path.at(-2) ?? null }
}

export function OutPress({ word, live }: { readonly word: string; readonly live: Live }) {
  const around = aroundIn(live)?.around ?? null
  if (around === null) return null
  return (
    <button type="button" aria-label={word} title={OUT_KEY === null ? word : `${word} (${OUT_KEY})`} className={iconButtonClass(false, "h-7 w-7")} onClick={() => void stepInto(live, around)}>
      <Icon name="chevron_l" size={16} />
    </button>
  )
}

export const DrawnOut = drawn(Out, ({ props }) => (
  <Reading find={aroundIn} missing={NOT_HERE}>
    {(_, live) => <OutPress word={props.word} live={live} />}
  </Reading>
))
