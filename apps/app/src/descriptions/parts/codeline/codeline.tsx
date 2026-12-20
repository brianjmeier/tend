import { CodeLine } from "../../../../../../packages/kit/src/parts/codeline/codeline";
import { CodeLine as Line } from "../../../kit/code-line";
import { useWords } from "../../../transcript/markdown";
import { drawn } from "../drawing";

function Copied({
  code,
  word,
}: {
  readonly code: string;
  readonly word: string;
}) {
  const words = useWords();
  return <Line code={code} word={word} copy={words.copy} />;
}

export const DrawnCodeLine = drawn(CodeLine, ({ props }) => (
  <Copied code={props.code} word={props.word} />
));
