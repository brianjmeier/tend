import { useState, type ReactNode } from "react"

import { More } from "../../../../../../packages/kit/src/parts/more/more"
import type { Glyph } from "../../../../../../packages/kit/src/parts/press/press"
import { Hides } from "../overlay/covering"
import { drawn, Nothing, type Acting } from "../drawing"
import { PressButton } from "../press/press"
import { Sheeted } from "../sheet/sheet"

const OWN_HIDING = { hidden: false, hide: () => {} }

export function Opens({ word, glyph, held }: { readonly word: string; readonly glyph: Glyph; readonly held: (putAway: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false)
  const close: Acting = { word: "Close", sentence: `Close ${word} and go back to the garden.`, act: () => setOpen(false) }
  return (
    <>
      <PressButton look="ghost" glyph={glyph} word={word} onPress={() => setOpen(true)} />
      {open ? (
        <Hides.Provider value={OWN_HIDING}>
          <Sheeted name={word} close={close} held={held(close.act)} />
        </Hides.Provider>
      ) : null}
    </>
  )
}

export const DrawnMore = drawn(More, ({ props, held }) => <Opens word={props.word} glyph={props.glyph} held={() => held(props.children) ?? <Nothing />} />)
