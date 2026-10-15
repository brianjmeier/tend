import type { ConversationToolBodyProps } from "../../kit/src/conversation"

const textOf = (value: unknown): string | null => typeof value === "string" ? value : null

export function EditToolBody({ tool, fallback, Diff }: ConversationToolBodyProps) {
  const args = tool.call?.arguments as Record<string, unknown> | undefined
  const path = textOf(args?.path)
  const oldText = textOf(args?.oldText)
  const newText = textOf(args?.newText)
  if (tool.toolName !== "edit" || tool.result === null || path === null || oldText === null || newText === null) return <>{fallback}</>
  return <Diff file={path} lines={[
    ...oldText.split("\n").map(text => ({ text: `-${text}`, tone: "removed" as const, anchor: null })),
    ...newText.split("\n").map(text => ({ text: `+${text}`, tone: "added" as const, anchor: null })),
  ]} />
}
