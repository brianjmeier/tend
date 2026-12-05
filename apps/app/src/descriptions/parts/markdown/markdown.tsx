import { Markdown } from "../../../../../../packages/kit/src/parts/markdown/markdown"
import { Markdown as Shown } from "../../../transcript/markdown"
import { drawn, useInColumn } from "../drawing"

function Placed({ text }: { readonly text: string }) {
  return <Shown text={text} drawnIn={useInColumn() ? "card" : "page"} />
}

export const DrawnMarkdown = drawn(Markdown, ({ props }) => <Placed text={props.text} />)
