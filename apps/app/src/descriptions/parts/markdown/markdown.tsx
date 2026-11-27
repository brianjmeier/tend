import { useContext } from "react"

import { Markdown } from "../../../../../../packages/kit/src/parts/markdown/markdown"
import { Markdown as Shown, WordsContext, type Words } from "../../../transcript/markdown"
import { NO_TENDY_REFS } from "../../../transcript/tendy-refs"
import { drawn } from "../drawing"

const NOTHING_HANDED_IN = "Nothing outside the page is handed in here."

const WORDS_HERE: Words = {
  open: () => {},
  copy: () => Promise.reject(new Error(NOTHING_HANDED_IN)),
  file: async () => ({ kind: "refused", why: NOTHING_HANDED_IN }),
  notice: () => {},
  tendies: NO_TENDY_REFS,
  machine: null,
}

function Read({ text }: { readonly text: string }) {
  const words = useContext(WordsContext)
  return (
    <WordsContext.Provider value={words ?? WORDS_HERE}>
      <Shown text={text} drawnIn="page" />
    </WordsContext.Provider>
  )
}

export const DrawnMarkdown = drawn(Markdown, ({ props }) => <Read text={props.text} />)
