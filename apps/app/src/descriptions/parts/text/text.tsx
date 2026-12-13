import { Text } from "../../../../../../packages/kit/src/parts/text/text"
import { useWords } from "../../../transcript/markdown"
import { withTendyChips } from "../../../transcript/tendy-refs"
import { drawn } from "../drawing"

function Paragraph({ words }: { readonly words: string }) {
  return <p className="m-0 text-prose text-ink">{withTendyChips(words, "text", useWords().tendies)}</p>
}

export const DrawnText = drawn(Text, ({ props }) => <Paragraph words={props.words} />)
