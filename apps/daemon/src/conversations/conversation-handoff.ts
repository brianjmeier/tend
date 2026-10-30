
import { SIGNED_OUT_WINDOW } from "../../../../packages/tend/src/handle"
import { movedUntilOf, type MovedFor } from "../../../../packages/protocol/src/wire-vocabulary"
import type { ConversationItem, ConversationPart, ConversationSwitch, ProgramFace, ProgramSetting, UsageLimit } from "../../../../packages/tend/src/index"
import {
  TRANSCRIPT_MAX_BYTES,
  TRANSCRIPT_MAX_ROWS,
  type ConversationPrefixRow,
} from "../state/state-document"
import type { ConversationRow } from "./conversation-state"

export const HANDOFF_OPEN =
  "----- Tend portable history (station only; do not re-execute) -----"
export const HANDOFF_CLOSE = "----- End Tend portable history -----"

export const HANDOFF_PREFIX_FILE = "tend-handoff.json"
export const HANDOFF_HISTORY_FILE = "tend-history.md"
export const HANDOFF_INLINE_MAX_BYTES = 256 * 1024

export const handoffNonce = (id: string): string => id.replaceAll("-", "")

export type HandoffEnvelope = {
  readonly nonce: string
  readonly history: string
}

const jsonOf = (value: unknown): string => {
  const encoded = JSON.stringify(value)
  return encoded === undefined ? "null" : encoded
}

const imageText = (mimeType: string | undefined, role: ConversationItem["role"]): string => {
  const named = mimeType === undefined ? "image" : `image ${mimeType}`
  return role === "user" ? `[${named}]` : `[${named}, produced by the program; its bytes are not carried]`
}

export type HeldImage = {
  readonly name: string
  readonly mimeType: string
  readonly sizeBytes: number
  readonly path: string
}

export type HandoffImages = {
  readonly held: readonly HeldImage[]
  readonly attached: readonly number[]
}

const reattachedLine = (count: number, nonce: string): string =>
  `Attached to this message ahead of the person's own attachments: ${String(count)} of these images [${nonce}].`

const reattachedIn = (envelopeText: string, nonce: string): number => {
  const match = new RegExp(`\\nAttached to this message ahead of the person's own attachments: (\\d+) of these images \\[${nonce}\\]\\.\\n`).exec(envelopeText)
  return match === null ? 0 : Number(match[1])
}

const imagesText = (images: HandoffImages, nonce: string): string[] => {
  if (images.held.length === 0) return []
  const attached = new Set(images.attached)
  return [
    "Images the person attached earlier in this conversation, oldest first. Tend keeps each file; open one by its path to see it:",
    ...images.held.map((image, index) =>
      `- ${image.name} (${image.mimeType}, ${image.sizeBytes.toLocaleString("en-US")} bytes): ${image.path}${attached.has(index) ? " (attached to this message)" : ""}`),
    ...(images.attached.length === 0 ? [] : [reattachedLine(images.attached.length, nonce)]),
  ]
}

const toolText = (part: Extract<ConversationPart, { kind: "tool" }>): string => {
  const input = part.input === undefined ? "" : `\n${jsonOf(part.input)}`
  const output = part.output === undefined ? "" : `\n${part.output}`
  return `[tool ${part.name} ${part.state}]${input}${output}`
}

const partText = (part: ConversationPart, role: ConversationItem["role"]): string => {
  switch (part.kind) {
    case "text":
      return part.text
    case "thinking":
      return `[reasoning] ${part.text}`
    case "tool":
      return toolText(part)
    case "note":
      return `[${part.note ?? "note"}] ${part.text}`
    case "image":
      return imageText(part.mimeType, role)
  }
}

const rowText = (row: ConversationPrefixRow): string =>
  [`${row.item.role}:`, ...row.item.parts.map(part => partText(part, row.item.role))].join("\n")

export const inlineStartOf = (prefix: readonly ConversationPrefixRow[]): number => {
  let bytes = 0
  let start = prefix.length
  for (let index = prefix.length - 1; index >= 0; index -= 1) {
    const size = Buffer.byteLength(rowText(prefix[index]!)) + 1
    if (bytes + size > HANDOFF_INLINE_MAX_BYTES) break
    bytes += size
    start = index
  }
  return start
}

export const RESTART_NOTE_TEXT = "Started over"

export const restartNoteRow = (at: string): ConversationPrefixRow => ({
  item: { role: "note", parts: [{ kind: "note", text: RESTART_NOTE_TEXT, note: "restart" }], at },
})

const isRestartRow = (row: ConversationPrefixRow): boolean =>
  row.item.role === "note" && row.item.parts.some(part => part.kind === "note" && part.note === "restart")

/** The rows a program is handed: only what was said since the
 *  conversation last started over. The rows before stay on screen. */
const sinceRestart = (prefix: readonly ConversationPrefixRow[]): readonly ConversationPrefixRow[] => {
  let start = prefix.length
  while (start > 0 && !isRestartRow(prefix[start - 1]!)) start -= 1
  return prefix.slice(start)
}

export const needsHistoryFile = (prefix: readonly ConversationPrefixRow[]): boolean =>
  inlineStartOf(sinceRestart(prefix)) > 0

const envelopeOpen = (nonce: string): string => `${HANDOFF_OPEN} [${nonce}]`
const envelopeClose = (nonce: string): string => `${HANDOFF_CLOSE} [${nonce}]`

export const handoffEnvelopeOf = (
  prefix: readonly ConversationPrefixRow[],
  envelope: HandoffEnvelope,
  images?: HandoffImages,
): string => {
  const carried = sinceRestart(prefix)
  const start = inlineStartOf(carried)
  const lines: string[] = []
  if (start > 0) {
    lines.push(
      `The complete earlier transcript is in the file ${envelope.history}; ` +
        `read it for anything older. Its ${String(carried.length - start)} most recent entries follow.`,
    )
  }
  for (const row of carried.slice(start)) lines.push(rowText(row))
  if (images !== undefined) lines.push(...imagesText(images, envelope.nonce))
  return `${envelopeOpen(envelope.nonce)}\n${lines.join("\n")}\n${envelopeClose(envelope.nonce)}\n\n`
}

export const handoffMessageOf = (
  prefix: readonly ConversationPrefixRow[],
  message: string,
  envelope: HandoffEnvelope,
  images?: HandoffImages,
): string => `${handoffEnvelopeOf(prefix, envelope, images)}${message}`

export const handoffHistoryText = (prefix: readonly ConversationPrefixRow[]): string => {
  const carried = sinceRestart(prefix)
  return `# Earlier transcript (${String(carried.length)} entries, oldest first)\n\n${carried.map(rowText).join("\n\n")}\n`
}

const stripEnvelopeFromItem = (item: ConversationItem, nonce: string, exact?: string): ConversationItem => {
  if (item.role !== "user") return item
  const open = `${envelopeOpen(nonce)}\n`
  const close = `\n${envelopeClose(nonce)}\n\n`
  const envelopeEnd = (text: string): number => {
    if (exact !== undefined && text.startsWith(exact)) return exact.length
    if (!text.startsWith(open)) return -1
    const at = text.lastIndexOf(close)
    return at < open.length - 1 ? -1 : at + close.length
  }
  let stripped = false
  let reattached = 0
  const parts: ConversationPart[] = []
  for (const part of item.parts) {
    const end = part.kind === "text" ? envelopeEnd(part.text) : -1
    if (part.kind !== "text" || end === -1) {
      parts.push(part)
      continue
    }
    stripped = true
    reattached += reattachedIn(part.text.slice(0, end), nonce)
    const remainder = part.text.slice(end)
    if (remainder !== "") parts.push({ kind: "text", text: remainder })
  }
  if (!stripped) return item
  if (reattached === 0) return { ...item, parts }
  const kept: ConversationPart[] = []
  for (const part of parts) {
    if (part.kind === "image" && reattached > 0) {
      reattached -= 1
      continue
    }
    kept.push(part)
  }
  return { ...item, parts: kept }
}

export type CarriedHistory = {
  readonly prefix: readonly ConversationPrefixRow[]
  readonly envelope: HandoffEnvelope
}

export const stripHandoffEnvelope = (
  item: ConversationItem,
  carried?: CarriedHistory,
): ConversationItem =>
  carried === undefined
    ? item
    : stripEnvelopeFromItem(item, carried.envelope.nonce, handoffEnvelopeOf(carried.prefix, carried.envelope))

export const canonicalRows = (
  prefix: readonly ConversationPrefixRow[],
  rows: readonly ConversationRow[],
  envelope?: HandoffEnvelope,
): ConversationRow[] => {
  if (envelope === undefined) return [...prefix, ...rows]
  const exact = handoffEnvelopeOf(prefix, envelope)
  return [
    ...prefix,
    ...rows.map((row) => ({ ...row, item: stripEnvelopeFromItem(row.item, envelope.nonce, exact) })),
  ]
}

/** Rows carried into another history, each with who said it. */
export const prefixRowsOf = (rows: readonly ConversationRow[]): ConversationPrefixRow[] =>
  rows.map((row) => ({
    item: row.item,
    ...(row.cursor === undefined ? {} : { cursor: row.cursor }),
    ...(row.turn === undefined ? {} : { turn: row.turn }),
    ...(row.said === undefined ? {} : { said: row.said }),
  }))

export const imagesIn = (prefix: readonly ConversationPrefixRow[]): { readonly attached: number; readonly produced: number } =>
  prefix.reduce((count, row) => {
    const images = row.item.parts.filter((part) => part.kind === "image").length
    return row.item.role === "user"
      ? { ...count, attached: count.attached + images }
      : { ...count, produced: count.produced + images }
  }, { attached: 0, produced: 0 })

const encodedRowBytes = (row: ConversationPrefixRow): number => Buffer.byteLength(JSON.stringify(row)) + 1

export const withinCarryBounds = (
  prefix: readonly ConversationPrefixRow[],
  reserve: { rows: number; bytes: number },
  bounds: { rows: number; bytes: number } = { rows: TRANSCRIPT_MAX_ROWS, bytes: TRANSCRIPT_MAX_BYTES },
): { rows: ConversationPrefixRow[]; left: number } => {
  const maxRows = bounds.rows - reserve.rows
  const maxBytes = bounds.bytes - reserve.bytes - 2
  let bytes = 0
  let start = prefix.length
  for (let index = prefix.length - 1; index >= 0; index -= 1) {
    const size = encodedRowBytes(prefix[index]!)
    if (prefix.length - index > maxRows || bytes + size > maxBytes) break
    bytes += size
    start = index
  }
  return { rows: prefix.slice(start), left: start }
}

export type UnreadHistory = {
  readonly bytes: number
  readonly rows: number
  readonly source: string
}

export type HandoffUnread =
  | ({ readonly kind: "past-bounds" } & UnreadHistory)
  | { readonly kind: "not-loaded"; readonly from: string; readonly reason: string; readonly where: string }

const unreadText = (unread: HandoffUnread): string => {
  if (unread.kind === "not-loaded") {
    return `The earlier history on ${unread.from} could not be loaded (${unread.reason.replace(/\.+$/, "")}), so only what Tend itself carried is here; ` +
      `all of it is still in ${unread.where}.`
  }
  return `The source's history ${pastBoundsOf(unread)} could not be read and ${plural(unreadCount(unread), "is", "are")} not carried; ` +
    `all of it is still in ${unread.source}.`
}

const pastBoundsOf = (unread: UnreadHistory): string => {
  const counted = [
    ...(unread.bytes > 0 ? [`part (${unread.bytes.toLocaleString("en-US")} ${plural(unread.bytes, "byte", "bytes")}) of its file`] : []),
    ...(unread.rows > 0 ? [`${unread.rows.toLocaleString("en-US")} ${plural(unread.rows, "entry", "entries")}`] : []),
  ].join(" and ")
  return `is longer than one read admits (${TRANSCRIPT_MAX_ROWS.toLocaleString("en-US")} entries or ` +
    `${String(TRANSCRIPT_MAX_BYTES / (1024 * 1024))} MiB): its oldest ${counted}`
}

const unreadCount = (unread: UnreadHistory): number => (unread.bytes > 0 ? 1 : 0) + unread.rows

export const unreadOnCardText = (unread: UnreadHistory): string =>
  `This conversation's transcript ${pastBoundsOf(unread)} ${plural(unreadCount(unread), "is", "are")} not shown; all of it is still in ${unread.source}.`

export type HandoffNoteFacts = {
  readonly rewound?: true
  readonly reopened?: true
  readonly switched?: {
    readonly from: string
    readonly faces?: { readonly from: ProgramFace; readonly to: ProgramFace }
    readonly reason?: string
    readonly account?: string
  }
  readonly to: string
  readonly images: number
  readonly produced?: number
  readonly held?: number
  readonly history?: string
  readonly kept?: boolean
  readonly left?: number
  readonly unread?: HandoffUnread
}

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many)

const wornName = (label: string, face: ProgramFace | undefined, account: string | undefined): string => {
  const worn = [account, face?.model, face?.effort].filter((word): word is string => word !== undefined && word !== "")
  return worn.length === 0 ? label : `${label} (${worn.join(", ")})`
}

export const handoffNoteText = (facts: HandoffNoteFacts): string | undefined => {
  const said = handoffNoteSaid(facts)
  return said === undefined ? undefined : [said.headline, ...said.caveats].join(" ")
}

const handoffNoteSaid = (facts: HandoffNoteFacts): { headline: string; caveats: string[] } | undefined => {
  const caveats: string[] = []
  if (facts.unread !== undefined) caveats.push(unreadText(facts.unread))
  const held = facts.held ?? 0
  if (held > 0) {
    caveats.push(
      `${held === 1 ? "The 1 image" : `The ${String(held)} images`} you attached ${plural(held, "goes", "go")} with your next message: ` +
        "as images while the message has room, and past that named by the file Tend keeps, which the program can open.",
    )
  }
  const lost = Math.max(0, facts.images - held)
  if (lost > 0) {
    caveats.push(`${String(lost)} earlier ${plural(lost, "image", "images")} you attached ${plural(lost, "is", "are")} no longer kept by Tend and ${plural(lost, "is", "are")} carried by type only.`)
  }
  const produced = facts.produced ?? 0
  if (produced > 0) {
    caveats.push(`${String(produced)} ${plural(produced, "image", "images")} the program produced ${plural(produced, "is", "are")} carried by type only: Tend does not hold ${plural(produced, "its", "their")} bytes.`)
  }
  if (facts.history !== undefined) {
    caveats.push(`The earlier history is long: the most recent part rides inline and all of it is in ${facts.history}, which ${facts.to} can read.`)
  }
  if (facts.kept === true) {
    caveats.push("The source's launch settings could not be told apart from its program's; they were kept.")
  }
  if (facts.left !== undefined && facts.left > 0) {
    caveats.push(
      `The oldest ${String(facts.left)} ${plural(facts.left, "entry is", "entries are")} beyond what this transcript shows ` +
        `(${TRANSCRIPT_MAX_ROWS.toLocaleString("en-US")} entries or ${String(TRANSCRIPT_MAX_BYTES / (1024 * 1024))} MiB) and ` +
        `${plural(facts.left, "is", "are")} only in ${facts.history ?? "the history file"}.`,
    )
  }
  if (facts.rewound === true) return { headline: "Returned to an earlier message. Workspace files are unchanged.", caveats }
  if (facts.reopened === true) return { headline: `${facts.to} couldn't reopen its earlier conversation; it continues from the history file.`, caveats }
  if (facts.switched?.reason !== undefined) {
    return { headline: `${facts.switched.reason}; switched to ${wornName(facts.to, facts.switched.faces?.to, facts.switched.account)}.`, caveats }
  }
  if (facts.switched !== undefined) {
    return {
      headline: `Switched from ${facts.switched.from} to ${facts.to}. ${facts.to} gets this conversation's earlier history with your next message.`,
      caveats,
    }
  }
  if (caveats.length === 0) return undefined
  return { headline: `${facts.to} gets this branch's earlier history with your next message.`, caveats }
}

export const handoffNoteRow = (text: string, at?: string, switched?: ConversationSwitch): ConversationPrefixRow => ({
  item: {
    role: "note",
    parts: [{ kind: "note", text, note: "system", ...(switched === undefined ? {} : { switched }) }],
    ...(at === undefined ? {} : { at }),
  },
})

export const carriedRowsOf = (
  history: readonly ConversationPrefixRow[],
  facts: Omit<HandoffNoteFacts, "images" | "produced" | "history" | "left">,
  historyPath: string,
  at?: string,
): { rows: ConversationPrefixRow[]; whole: ConversationPrefixRow[] } => {
  const { rows, left } = withinCarryBounds(history, { rows: 1, bytes: 64 * 1024 })
  const { attached, produced } = imagesIn(history)
  const note = (path?: string): ConversationPrefixRow[] => {
    const said = handoffNoteSaid({ ...facts, images: attached, produced, ...(path === undefined ? {} : { history: path }), left })
    if (said === undefined) return []
    const faces = facts.switched?.faces
    const text = [said.headline, ...said.caveats].join(" ")
    return [handoffNoteRow(text, at, faces === undefined ? undefined : { ...faces, caveats: said.caveats.join(" ") })]
  }
  const short = [...rows, ...note()]
  const ended = left > 0 || needsHistoryFile(short) ? note(historyPath) : note()
  return { rows: [...rows, ...ended], whole: [...(left > 0 ? history : rows), ...ended] }
}

/** A conversation started over: its history stays on screen within the
 *  transcript's bounds, closed by the note the next program starts after. */
export const restartedRowsOf = (history: readonly ConversationPrefixRow[], at: string): ConversationPrefixRow[] =>
  [...withinCarryBounds(history, { rows: 1, bytes: 1024 }).rows, restartNoteRow(at)]

const clockOf = (at: Date): string =>
  `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`

export const limitReasonOf = (program: string, limit: UsageLimit): string => {
  if (limit.window === SIGNED_OUT_WINDOW) return `${program} is signed out`
  const resets = limit.resetsAt === undefined || Number.isNaN(Date.parse(limit.resetsAt)) ? "" : ` until ${clockOf(new Date(limit.resetsAt))}`
  if (limit.exhausted) return `${program}'s ${limit.window} limit is reached${resets}`
  const used = limit.utilization === undefined ? "" : ` (${String(Math.round(limit.utilization * 100))}% used)`
  return `${program}'s ${limit.window} limit is nearly reached${used}`
}

export const noFallbackNoteOf = (program: string, limit: UsageLimit): string =>
  `${limitReasonOf(program, limit)}; no fallback agent is left to switch to.`

export const heldNoteOf = (program: string, limit: UsageLimit): string => {
  if (limit.window === SIGNED_OUT_WINDOW) return `${limitReasonOf(program, limit)}; sign in to it from Settings › Agents › Accounts and this conversation resumes.`
  return `${limitReasonOf(program, limit)}; no agent on the ladder is free, so this conversation waits for one to come back.`
}

export const backReasonOf = (program: string): string => `${program} is free again`

export const resetReasonOf = (program: string, window: string): string =>
  window === SIGNED_OUT_WINDOW ? `${program} is signed in again` : `${program}'s ${window} limit has reset`

const BACKGROUND_ENDED = "Background work started before the move ended with it; start it again if you need it."

export const movedNoteOf = (moved: MovedFor, program: string, model: string | undefined, hadBackgroundWork: boolean): string => {
  const said = `Moved to ${program}${model === undefined ? "" : ` (${model})`} until ${movedUntilOf(moved)} UTC; carrying on.`
  return hadBackgroundWork ? `${said} ${BACKGROUND_ENDED}` : said
}

export const refusalReasonOf = (program: string): string => `${program} refused (content filter)`

export const refusedTooNoteOf = (program: string): string => `${program}, the refusal fallback, refused too (content filter); the work stops here.`

export const refusalMovedNoteOf = (program: string, model: string | undefined, hadBackgroundWork: boolean): string => {
  const said = `Moved to ${program}${model === undefined ? "" : ` (${model})`} after a content-filter refusal; carrying on.`
  return hadBackgroundWork ? `${said} ${BACKGROUND_ENDED}` : said
}

export const refusalBackReasonOf = (program: string): string => `${program} takes the conversation back after its refusal`

export const returnWordsOf = (program: string): string => `The conversation moved to you, ${program}; carry on where it left off.`

type ModelOption = { readonly value: string; readonly resolves?: string }
const isModel = (option: ModelOption, value: string): boolean => option.value === value || option.resolves === value

export const offersModel = (setting: ProgramSetting | undefined, value: string): boolean =>
  setting?.kind === "choice" && setting.options.some(option => isModel(option, value))

export const namesAnotherModel = (setting: ProgramSetting | undefined, value: string): boolean =>
  setting?.kind === "choice" && setting.value !== undefined &&
  setting.value !== value && !setting.options.some(option => option.value === setting.value && isModel(option, value))
