import { useContext } from "react"

import { CodeLine } from "../../../../../../packages/kit/src/parts/codeline/codeline"
import { CodeLine as Line } from "../../../kit/code-line"
import { WordsContext } from "../../../transcript/markdown"
import { drawn } from "../drawing"

const NO_CLIPBOARD = (): Promise<void> => Promise.reject(new Error("No clipboard is handed in here."))

function Copied({ code, word }: { readonly code: string; readonly word: string }) {
  const words = useContext(WordsContext)
  return <Line code={code} word={word} copy={words === null ? NO_CLIPBOARD : words.copy} />
}

export const DrawnCodeLine = drawn(CodeLine, ({ props }) => <Copied code={props.code} word={props.word} />)
