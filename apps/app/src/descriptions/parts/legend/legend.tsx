import { Legend, meaningsOf } from "../../../../../../packages/kit/src/parts/legend/legend"
import { cx } from "../../../kit/icons"
import { TONE_BOX } from "../badge/badge"
import { drawn } from "../drawing"

const WORDS = { named: "What the colours mean" } as const

export const DrawnLegend = drawn(Legend, ({ props }) => {
  const meanings = meaningsOf(props.tones)
  if (meanings.kind === "wrong") return null
  return (
    <ul aria-label={WORDS.named} className="m-0 flex min-w-0 list-none flex-wrap items-center gap-x-4 gap-y-1.5 p-0">
      {meanings.value.map((meaning) => (
        <li key={meaning.tone} className="flex min-w-0 items-center gap-1.5 text-meta text-ink">
          <span data-tone={meaning.tone} aria-hidden="true" className={cx("size-3 shrink-0 rounded-[3px] border", TONE_BOX[meaning.tone])} />
          <span className="min-w-0 [overflow-wrap:anywhere]">{meaning.means}</span>
        </li>
      ))}
    </ul>
  )
})
