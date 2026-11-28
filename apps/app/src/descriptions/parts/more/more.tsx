import { useState, type ReactNode } from "react"

import { Holds } from "../../../../../../packages/kit/src/parts/holds/holds"
import { Listed } from "../../../../../../packages/kit/src/parts/listed/listed"
import { More } from "../../../../../../packages/kit/src/parts/more/more"
import type { Glyph } from "../../../../../../packages/kit/src/parts/press/press"
import { useOffered } from "../../../kit/offered"
import { useLive, waitsBehind } from "../../live"
import { COUNT_VOICE } from "../../region-kinds/regions"
import { Hides } from "../overlay/covering"
import { drawn, Nothing, type Acting } from "../drawing"
import { PressButton } from "../press/press"
import { Sheeted } from "../sheet/sheet"

const OWN_HIDING = { hidden: false, hide: () => {} }

type Pressing = (open: () => void) => ReactNode

function Opening({ word, press, held }: { readonly word: string; readonly press: Pressing; readonly held: (putAway: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false)
  const close: Acting = { word: "Close", sentence: `Close ${word} and go back to the garden.`, act: () => setOpen(false) }
  return (
    <>
      {press(() => setOpen(true))}
      {open ? (
        <Hides.Provider value={OWN_HIDING}>
          <Sheeted name={word} close={close} held={held(close.act)} />
        </Hides.Provider>
      ) : null}
    </>
  )
}

export function Opens({ word, glyph, held }: { readonly word: string; readonly glyph: Glyph; readonly held: (putAway: () => void) => ReactNode }) {
  return <Opening word={word} press={(open) => <PressButton look="ghost" glyph={glyph} word={word} onPress={open} />} held={held} />
}

export const DrawnMore = drawn(More, ({ props, held, kept }) => {
  const waits = waitsBehind(
    useLive(),
    useOffered(),
    kept(props.children, Holds).length > 0,
    kept(props.children, Listed).map((listed) => listed.props.region),
  )
  const press: Pressing = (open) => (
    <PressButton look="ghost" glyph={props.glyph} word={props.word} aria-label={waits === 0 ? undefined : `${props.word}, ${waits} waiting on you`} onPress={open}>
      {waits === 0 ? null : (
        <span data-waits="" className={COUNT_VOICE.loud}>
          {waits}
        </span>
      )}
    </PressButton>
  )
  return <Opening word={props.word} press={press} held={() => held(props.children) ?? <Nothing />} />
})
