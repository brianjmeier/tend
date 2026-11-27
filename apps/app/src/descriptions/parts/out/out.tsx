import { Out } from "../../../../../../packages/kit/src/parts/out/out"
import type { GardenLine } from "../../../../../../packages/view/src/fill"
import { KeyHint } from "../../../shell/key-hint"
import { linesTo, Reading, stepInto, type Live } from "../../live"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"

const NOT_HERE = { words: "The garden in view is not here.", id: null }

const aroundIn = (live: Live): { readonly around: GardenLine | null } | null => {
  const path = linesTo(live.data, live.here)
  return path.length === 0 ? null : { around: path.at(-2) ?? null }
}

export const DrawnOut = drawn(Out, ({ props }) => {
  return (
    <Reading find={aroundIn} missing={NOT_HERE}>
      {({ around }, live) =>
        around === null ? null : (
          <span className="flex min-w-0">
            <PressButton look="plain" glyph="chevron_l" word={props.word} onPress={() => void stepInto(live, around)}>
              <span className="contents in-[[data-pane]:not([data-pane-focused])]:hidden">
                <KeyHint command="out" />
              </span>
            </PressButton>
          </span>
        )
      }
    </Reading>
  )
})
