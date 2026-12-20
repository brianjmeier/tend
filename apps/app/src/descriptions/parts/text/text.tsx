import { Text } from "../../../../../../packages/kit/src/parts/text/text";
import { useWords } from "../../../transcript/markdown";
import { LiveText } from "../../../transcript/live-words";
import { drawn } from "../drawing";

function Paragraph({ words }: { readonly words: string }) {
  return (
    <p className="m-0 text-prose text-ink">
      <LiveText
        garden={null}
        text={words}
        keyPrefix="text"
        tendies={useWords().tendies}
      />
    </p>
  );
}

export const DrawnText = drawn(Text, ({ props }) => (
  <Paragraph words={props.words} />
));
