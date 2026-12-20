import { Markdown } from "../../../../../../packages/kit/src/parts/markdown/markdown";
import { Markdown as Shown } from "../../../transcript/markdown";
import { drawn, useDrawnIn } from "../drawing";

function Placed({ text }: { readonly text: string }) {
  return <Shown text={text} drawnIn={useDrawnIn()} />;
}

export const DrawnMarkdown = drawn(Markdown, ({ props }) => (
  <Placed text={props.text} />
));
