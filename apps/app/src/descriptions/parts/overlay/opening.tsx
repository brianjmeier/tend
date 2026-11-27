import { useState } from "react"

import { Description } from "../../description"
import { IN_THE_WINDOW, OverlaysIn } from "../../place"

export function Opening({ shut, open, onDo }: { readonly shut: string; readonly open: string; readonly onDo: (what: string) => void }) {
  const [text, setText] = useState(shut)
  return (
    <OverlaysIn place={IN_THE_WINDOW}>
      <Description
        text={text}
        onDo={(what) => {
          onDo(what)
          setText(what === "open" ? open : shut)
        }}
      />
    </OverlaysIn>
  )
}
