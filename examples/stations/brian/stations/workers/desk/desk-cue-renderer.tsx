import { createContext, useContext, type ComponentType } from "react"
import { Press, type ConversationToolBodyProps } from "tend/kit"
import { isRecord } from "../lib/decode"
import type { DeskPosition, FileCueReceipt } from "../lib/desk-types"

export type FileCueBodyProps = ConversationToolBodyProps & {
  readonly Next?: ComponentType<ConversationToolBodyProps>
  readonly onReveal?: (receipt: FileCueReceipt) => void
}
export const DeskCueContext = createContext<Pick<FileCueBodyProps, "Next" | "onReveal">>({})
export function DeskCueToolBody(props: ConversationToolBodyProps) {
  return <FileCueBody {...props} {...useContext(DeskCueContext)} />
}
const text = (value: unknown, max: number): value is string => typeof value === "string" && value.length > 0 && value.length <= max
const digest = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value)
const isPosition = (value: unknown): value is DeskPosition =>
  isRecord(value) && Number.isSafeInteger(value.line) && Number(value.line) >= 1 && Number.isSafeInteger(value.column) && Number(value.column) >= 0
const isOrderedRange = (value: unknown): boolean => {
  if (!isRecord(value)) return false
  const start = value.start
  const end = value.end
  if (!isPosition(start) || !isPosition(end)) return false
  return end.line > start.line || (end.line === start.line && end.column >= start.column)
}
const isAbsoluteRootPath = (value: unknown): boolean =>
  text(value, 4096) && value.startsWith("/") && !value.includes("\0") && !value.split("/").some((part) => part === "." || part === "..")
const isRelativeFilePath = (value: unknown): boolean =>
  text(value, 1024) && !value.includes("\\") && !value.includes("\0") && !value.split("/").some((part) => part === "" || part === "." || part === "..")
const hasTargetShape = (value: unknown): boolean =>
  isRecord(value) && text(value.machine, 256) && text(value.root, 64) && isAbsoluteRootPath(value.rootPath) && isRelativeFilePath(value.path)
  && (value.range === undefined || isOrderedRange(value.range))
const hasReceiptShape = (value: unknown): boolean =>
  isRecord(value) && value.kind === "file-cue" && value.version === 1 && text(value.sessionId, 128)
  && text(value.at, 64) && Number.isFinite(Date.parse(value.at)) && digest(value.observedRevision)
  && (value.revision === undefined || digest(value.revision))
  && (value.note === undefined || (typeof value.note === "string" && value.note.length <= 2048))
  && hasTargetShape(value.target)

/** Only the selected authored convention knows this schema. */
export const fileCueReceipt = (value: unknown): FileCueReceipt | null => (hasReceiptShape(value) ? value as FileCueReceipt : null)

const fromResult = (result: NonNullable<ConversationToolBodyProps["tool"]["result"]>) => {
  if (result.details !== null && result.details !== undefined) return fileCueReceipt(result.details)
  if (!Array.isArray(result.content) || result.content.length !== 1) return null
  const block = result.content[0]
  if (!isRecord(block) || block.type !== "text" || typeof block.text !== "string") return null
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
