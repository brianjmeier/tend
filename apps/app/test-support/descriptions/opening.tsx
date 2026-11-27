import { useState } from "react"

import { Description, type Pressed } from "../../src/descriptions/description"
import { IN_THE_WINDOW, OverlaysIn } from "../../src/descriptions/place"
import { OwnFrame } from "../../src/descriptions/frame-state"

export function Opening({ shut, open, onDo }: { readonly shut: string; readonly open: string; readonly onDo: (pressed: Pressed) => void }) {
  const [text, setText] = useState(shut)
  return (
    <OverlaysIn place={IN_THE_WINDOW}>
      <OwnFrame>
      <Description
        text={text}
        onDo={(pressed) => {
          onDo(pressed)
          setText(pressed.what === "open" ? open : shut)
        }}
      />
      </OwnFrame>
    </OverlaysIn>
  )
}
