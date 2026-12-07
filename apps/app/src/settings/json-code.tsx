import type { Json } from "../../../../packages/protocol/src/index"
import { CodeLine } from "../kit/code-line"
import { useWords } from "../transcript/markdown"

export function JsonCode({ value }: { readonly value: Json }) {
  const { copy } = useWords()
  return <CodeLine code={JSON.stringify(value)} word="Copy it" copy={copy} />
}
