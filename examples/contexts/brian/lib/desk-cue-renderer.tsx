import { createContext, useContext, type ComponentType } from "react"
import { Press, type ConversationToolBodyProps } from "tend/kit"
import type { FileCueReceipt } from "./desk-types"

export type FileCueBodyProps = ConversationToolBodyProps & {
  readonly Next?: ComponentType<ConversationToolBodyProps>
  readonly onReveal?: (receipt: FileCueReceipt) => void
}
export const DeskCueContext = createContext<Pick<FileCueBodyProps, "Next" | "onReveal">>({})
export function DeskCueToolBody(props: ConversationToolBodyProps) {
  return <FileCueBody {...props} {...useContext(DeskCueContext)} />
}
const record = (value: unknown): Record<string, unknown> | null => typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null
const text = (value: unknown, max: number): value is string => typeof value === "string" && value.length > 0 && value.length <= max
const digest = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value)
const position = (value: unknown) => {
  const point = record(value)
  return point !== null && Number.isSafeInteger(point.line) && Number(point.line) >= 1 && Number.isSafeInteger(point.column) && Number(point.column) >= 0
}

/** Only the selected authored convention knows this schema. */
export function fileCueReceipt(value: unknown): FileCueReceipt | null {
  const receipt = record(value)
  const target = record(receipt?.target)
  if (!receipt || receipt.kind !== "file-cue" || receipt.version !== 1 || !text(receipt.sessionId, 128)
    || !text(receipt.at, 64) || !Number.isFinite(Date.parse(receipt.at)) || !digest(receipt.observedRevision)
    || (receipt.revision !== undefined && !digest(receipt.revision))
    || (receipt.note !== undefined && (typeof receipt.note !== "string" || receipt.note.length > 2048))
    || !target || !text(target.machine, 256) || !text(target.root, 64) || !text(target.rootPath, 4096)
    || !target.rootPath.startsWith("/") || target.rootPath.split("/").some(part => part === "." || part === "..")
    || !text(target.path, 1024) || target.path.split("/").some(part => part === "" || part === "." || part === "..")
    || target.path.includes("\\") || target.path.includes("\0") || target.rootPath.includes("\0")) return null
  if (target.range !== undefined) {
    const range = record(target.range)
    if (!range || !position(range.start) || !position(range.end)) return null
    const start = range.start as { line: number; column: number }
    const end = range.end as { line: number; column: number }
    if (end.line < start.line || (end.line === start.line && end.column < start.column)) return null
  }
  return value as FileCueReceipt
}

const fromResult = (result: NonNullable<ConversationToolBodyProps["tool"]["result"]>) => {
  if (result.details !== null && result.details !== undefined) return fileCueReceipt(result.details)
  if (!Array.isArray(result.content) || result.content.length !== 1) return null
  const block = record(result.content[0])
  if (block?.type !== "text" || typeof block.text !== "string") return null
  try { return fileCueReceipt(JSON.parse(block.text)) } catch { return null }
}

export function FileCueBody({ Next, onReveal, ...props }: FileCueBodyProps) {
  const { tool } = props
  const receipt = tool.phase === "completed" && tool.result?.completeness === "complete" && tool.result.isError === false
    ? fromResult(tool.result) : null
  if (receipt === null || receipt.sessionId !== tool.sessionId) return Next ? <Next {...props} /> : props.fallback
  const { target } = receipt
  return <div className="grid gap-1 text-fact [overflow-wrap:anywhere]">
    <p className="m-0">Pointed to {target.path}{target.range ? ` · lines ${target.range.start.line}–${target.range.end.line}` : ""}</p>
    <p className="m-0 text-meta text-muted">{target.machine} · {target.rootPath} · {receipt.at}</p>
    <p className="m-0 text-meta text-muted">Observed revision {receipt.observedRevision}</p>
    {receipt.revision === undefined ? null : <p className="m-0 text-meta text-muted">Agent supplied revision {receipt.revision}</p>}
    {receipt.note === undefined ? null : <p className="m-0 whitespace-pre-wrap">{receipt.note}</p>}
    {onReveal === undefined ? null : <div><Press size="sm" kind="ghost" onClick={() => onReveal(receipt)}>Reveal file</Press></div>}
  </div>
}
