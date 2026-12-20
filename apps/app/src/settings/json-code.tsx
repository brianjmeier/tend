import {
  unseenEscaped,
  type Json,
} from "../../../../packages/protocol/src/index";
import { CodeLine } from "../kit/code-line";
import { useWords } from "../transcript/markdown";

export function JsonCode({ value }: { readonly value: Json }) {
  const { copy } = useWords();
  return (
    <CodeLine
      code={unseenEscaped(JSON.stringify(value))}
      word="Copy it"
      copy={copy}
    />
  );
}
