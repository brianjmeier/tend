import { useState } from "react"

import { Description } from "../../description"

export function Opening({ shut, open, onDo }: { readonly shut: string; readonly open: string; readonly onDo: (what: string) => void }) {
  const [text, setText] = useState(shut)
  return (
    <Description
      text={text}
      onDo={(what) => {
        onDo(what)
        setText(what === "open" ? open : shut)
      }}
    />
  )
}
