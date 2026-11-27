import { Markdown } from "../../../../../../packages/kit/src/parts/markdown/markdown"
import { Markdown as Shown } from "../../../transcript/markdown"
import { drawn } from "../drawing"

export const DrawnMarkdown = drawn(Markdown, ({ props }) => <Shown text={props.text} drawnIn="page" />)
