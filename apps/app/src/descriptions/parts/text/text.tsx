import { Text } from "../../../../../../packages/kit/src/parts/text/text";
import { ProseLinks } from "../../../transcript/markdown";
import { drawn } from "../drawing";

function Paragraph({ words }: { readonly words: string }) {
  return (
    <p className="m-0 text-prose text-ink">
      <ProseLinks text={words} />
    </p>
  );
}

export const DrawnText = drawn(Text, ({ props }) => (
  <Paragraph words={props.words} />
));
