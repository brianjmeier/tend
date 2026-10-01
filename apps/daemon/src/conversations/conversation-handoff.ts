/**
 * The portable handoff: what a program switch or a fork carries from one
 * program to the next, and how the next program is handed it.
 *
 * The carried rows are the conversation's canonical history, in Tend's own
 * reading vocabulary. They are displayed ahead of the new program's rows and
 * handed to it once, inside an envelope stamped with a daemon-minted nonce,
 * together with the person's next words. An image the person attached is
 * carried as an image: Tend keeps every file a conversation was handed, so
 * the first message after the switch re-attaches the most recent of them
 * as images, within what one message carries, and the envelope names every
 * one of them by the file Tend keeps (name, type, size, path) so the new
 * program can open any it was not handed. An image a program produced —
 * whose bytes live only inside the program's own item — rides as a textual
 * stand-in, and a daemon note at the end of the carried rows says what
 * went which way. A history too long to inline rides as its most recent
 * part, with the whole of it in a file the program can read.
 *
 * Everything here is pure: the rows, the envelope, the note and the file
 * text are functions of their inputs. `handoff-file.ts` does the I/O.
 */

import type { ConversationItem, ConversationPart, ConversationSwitch, ProgramFace, UsageLimit } from "../../../../packages/tend/src/index"
import {
  TRANSCRIPT_MAX_BYTES,
  TRANSCRIPT_MAX_ROWS,
  type ConversationPrefixRow,
} from "../state/state-document"
import type { ConversationRow } from "./conversation-state"

export const HANDOFF_OPEN =
  "----- Tend portable history (station only; do not re-execute) -----"
export const HANDOFF_CLOSE = "----- End Tend portable history -----"

/** The file inside a conversation's state directory that holds its carried
 *  rows, as canonical JSON. */
export const HANDOFF_PREFIX_FILE = "tend-handoff.json"
/** The file inside the same directory that holds the whole carried history
 *  as plain text, written when the envelope inlines only its recent part. */
export const HANDOFF_HISTORY_FILE = "tend-history.md"
/** How much of the carried history one prompt inlines, as UTF-8 bytes of
 *  its rendered rows: the most recent rows that fit, well below any shipped
 *  program's context window. The rest is named by file, never dropped. */
export const HANDOFF_INLINE_MAX_BYTES = 256 * 1024

export const handoffNonce = (): string => crypto.randomUUID().replaceAll("-", "")

/** What makes one handoff's envelope exact: its nonce, and the path of the
 *  plain-text history it names when the history is too long to inline. */
export type HandoffEnvelope = {
  readonly nonce: string
  readonly history: string
}

const jsonOf = (value: unknown): string => {
  const encoded = JSON.stringify(value)
  return encoded === undefined ? "null" : encoded
}

/** An image in a row is named by its type where it stood. One the person
 *  attached is handed again from the file Tend keeps (the envelope's list);
 *  one a program produced is not: its bytes live only in the program's
 *  own item, which Tend never reads, so the stand-in says so. */
const imageText = (mimeType: string | undefined, role: ConversationItem["role"]): string => {
  const named = mimeType === undefined ? "image" : `image ${mimeType}`
  return role === "user" ? `[${named}]` : `[${named}, produced by the program; its bytes are not carried]`
}

/** An image the person attached that Tend still keeps: what the next
 *  program is handed again, or told to open. */
export type HeldImage = {
  readonly name: string
  readonly mimeType: string
  readonly sizeBytes: number
  readonly path: string
}

/** The images one handoff hands on: every one Tend keeps, oldest first,
 *  and which of them ride the message itself as images, by index into
 *  `held`, in the order they are attached ahead of the person's own. */
export type HandoffImages = {
  readonly held: readonly HeldImage[]
  readonly attached: readonly number[]
}

const reattachedLine = (count: number, nonce: string): string =>
  `Attached to this message ahead of the person's own attachments: ${String(count)} of these images [${nonce}].`

/** How many re-attached images an envelope declares, read from its own
 *  nonce-stamped line; zero when it declares none. */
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

/** The index of the first row the envelope inlines: the most recent rows
 *  whose rendered text fits the inline budget. Zero means the whole history
 *  rides inline. */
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

/** Whether a history is too long to ride inline whole, and so needs its
 *  plain-text file beside it. */
export const needsHistoryFile = (prefix: readonly ConversationPrefixRow[]): boolean =>
  inlineStartOf(prefix) > 0

const envelopeOpen = (nonce: string): string => `${HANDOFF_OPEN} [${nonce}]`
const envelopeClose = (nonce: string): string => `${HANDOFF_CLOSE} [${nonce}]`

/** The envelope, deterministic from the rows, the nonce and the history
 *  path — so the daemon can recognise exactly this text on the program's
 *  echo of the prompt and never anything else. */
export const handoffEnvelopeOf = (
  prefix: readonly ConversationPrefixRow[],
  envelope: HandoffEnvelope,
  images?: HandoffImages,
): string => {
  const start = inlineStartOf(prefix)
  const lines: string[] = []
  if (start > 0) {
    lines.push(
      `The complete earlier transcript is in the file ${envelope.history}; ` +
        `read it for anything older. Its ${String(prefix.length - start)} most recent entries follow.`,
    )
  }
  for (const row of prefix.slice(start)) lines.push(rowText(row))
  if (images !== undefined) lines.push(...imagesText(images, envelope.nonce))
  return `${envelopeOpen(envelope.nonce)}\n${lines.join("\n")}\n${envelopeClose(envelope.nonce)}\n\n`
}

export const handoffMessageOf = (
  prefix: readonly ConversationPrefixRow[],
  message: string,
  envelope: HandoffEnvelope,
  images?: HandoffImages,
): string => `${handoffEnvelopeOf(prefix, envelope, images)}${message}`

/** The whole carried history as plain text: what the envelope names when it
 *  inlines only the recent part. */
export const handoffHistoryText = (prefix: readonly ConversationPrefixRow[]): string =>
  `# Earlier transcript (${String(prefix.length)} entries, oldest first)\n\n${prefix.map(rowText).join("\n\n")}\n`

/** Strip the envelope a prompt carried from the program's echo of it. The
 *  exact text the daemon would send today is tried first; failing that, the
 *  envelope is recognised by its nonce-stamped open line and the last close
 *  line of the same nonce. The text names the history file's absolute
 *  path, which a moved state directory changes under it (remote-state
 *  migration), while the daemon-minted nonce — never shown on a transcript
 *  — already makes the markers this handoff's; the last close is the one
 *  the envelope ends on, whatever marker text the carried rows hold. */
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
  /* The images the envelope re-attached ride the same message ahead of the
     person's own, so the program's echo holds them first: they leave with
     the envelope, and the row keeps only what the person attached. */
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

/** A carried history and the envelope it was handed in: what a stripped row
 *  is recognised by. */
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

export const prefixRowsOf = (rows: readonly ConversationRow[]): ConversationPrefixRow[] =>
  rows.map((row) => (row.cursor === undefined ? { item: row.item } : { item: row.item, cursor: row.cursor }))

/** How many image parts the carried rows hold: those the person attached
 *  (user rows), and those a program produced (every other row). */
export const imagesIn = (prefix: readonly ConversationPrefixRow[]): { readonly attached: number; readonly produced: number } =>
  prefix.reduce((count, row) => {
    const images = row.item.parts.filter((part) => part.kind === "image").length
    return row.item.role === "user"
      ? { ...count, attached: count.attached + images }
      : { ...count, produced: count.produced + images }
  }, { attached: 0, produced: 0 })

/** The encoded size a row adds to the prefix file: its JSON and a comma. */
const encodedRowBytes = (row: ConversationPrefixRow): number => Buffer.byteLength(JSON.stringify(row)) + 1

/** The carried rows within the bounds a transcript read admits (rows, and
 *  the encoded bytes of the file that keeps them), leaving `reserve` for the
 *  note that ends them. The most recent rows are kept; `left` counts the
 *  oldest that are not carried, which the note then says. */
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

/** What a tail read could not read: the oldest lines of the program's file
 *  past the byte bound, the oldest rows past the row bound, and where the
 *  whole of it still is (the program's own file or session). */
export type UnreadHistory = {
  readonly lines: number
  readonly rows: number
  readonly source: string
}

/** What a carry could not bring along, said on the note: the oldest part of
 *  a source past what one read admits, or — when the program could not
 *  load a history it keeps only inside itself — all of it but what Tend
 *  itself carried, with the program's own sentence. */
export type HandoffUnread =
  | ({ readonly kind: "past-bounds" } & UnreadHistory)
  | { readonly kind: "not-loaded"; readonly from: string; readonly reason: string; readonly where: string }

const unreadText = (unread: HandoffUnread): string => {
  if (unread.kind === "not-loaded") {
    return `The earlier history on ${unread.from} could not be loaded (${unread.reason.replace(/\.+$/, "")}), so only what Tend itself carried is here; ` +
      `all of it is still in ${unread.where}.`
  }
  const counted = [
    ...(unread.lines > 0 ? [`${unread.lines.toLocaleString("en-US")} ${plural(unread.lines, "line", "lines")} of its file`] : []),
    ...(unread.rows > 0 ? [`${unread.rows.toLocaleString("en-US")} ${plural(unread.rows, "entry", "entries")}`] : []),
  ].join(" and ")
  return `The source's history is longer than one read admits (${TRANSCRIPT_MAX_ROWS.toLocaleString("en-US")} entries or ` +
    `${String(TRANSCRIPT_MAX_BYTES / (1024 * 1024))} MiB): its oldest ${counted} could not be read and ${plural(unread.lines + unread.rows, "is", "are")} not carried; ` +
    `all of it is still in ${unread.source}.`
}

/** What a handoff's note says, in Tend's voice. `switched` names the move
 *  for a switch; a fork says something only when there is something to
 *  say. Labels are printed as the programs give them, never interpreted. */
export type HandoffNoteFacts = {
  /** A switch: the source's name, and — when the switch knows them — both
   *  programs' faces, which ride the note beside its words so a renderer
   *  can show each as its mark, model and effort. */
  readonly switched?: {
    readonly from: string
    readonly faces?: { readonly from: ProgramFace; readonly to: ProgramFace }
    /** Why Tend moved the conversation on its own — a usage limit, in
     *  Tend's words; absent for a move the person made. */
    readonly reason?: string
    /** The account the target wears, when it names one. */
    readonly account?: string
  }
  /** The program that receives the history. */
  readonly to: string
  /** Image parts in rows the person wrote: images they attached. */
  readonly images: number
  /** Image parts in every other row: images a program produced. */
  readonly produced?: number
  /** The image files Tend keeps for the history, handed on with the next
   *  message. */
  readonly held?: number
  /** The plain-text history's path, when the envelope inlines only part. */
  readonly history?: string
  /** The legacy launch's environment was kept whole: authored and derived
   *  values could not be told apart without the source program. */
  readonly kept?: boolean
  /** The oldest rows beyond what a transcript read admits. */
  readonly left?: number
  /** What the carry could not read from its source at all. */
  readonly unread?: HandoffUnread
}

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many)

/** A program as a switch it did not ask for names it: its label, then the
 *  account, model and effort it wears — "Codex (gpt-5.6, high)". */
const wornName = (label: string, face: ProgramFace | undefined, account: string | undefined): string => {
  const worn = [account, face?.model, face?.effort].filter((word): word is string => word !== undefined && word !== "")
  return worn.length === 0 ? label : `${label} (${worn.join(", ")})`
}

export const handoffNoteText = (facts: HandoffNoteFacts): string | undefined => {
  const said = handoffNoteSaid(facts)
  return said === undefined ? undefined : [said.headline, ...said.caveats].join(" ")
}

/** The note's words in their two halves: the headline that names the move
 *  (or, for a fork, the branch's receiver) and the caveats after it. */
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

/** The note row that ends the carried rows: daemon-authored, the same
 *  system-note shape every other line Tend writes on a transcript wears. */
export const handoffNoteRow = (text: string, at?: string, switched?: ConversationSwitch): ConversationPrefixRow => ({
  item: {
    role: "note",
    parts: [{ kind: "note", text, note: "system", ...(switched === undefined ? {} : { switched }) }],
    ...(at === undefined ? {} : { at }),
  },
})

/** The rows a switch or a fork carries, and the whole history its file
 *  keeps. The rows are the canonical history within the transcript's
 *  bounds — what this lane shows and reads back — ended by the note that
 *  says what the carry did; `whole` is every row, the oldest past those
 *  bounds included, ended by the same note: what the plain-text history
 *  file holds, so nothing is left behind. The note's clause about a long
 *  history is decided on the rows as they will be carried, the note itself
 *  included; rows past the bounds always name the file. */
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

const clockOf = (at: Date): string =>
  `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`

/** Why a usage limit moves a conversation, in Tend's words: "Claude Code's
 *  seven_day limit is reached until 14:10", or "… is nearly reached (92%
 *  used)" for a warning. The reset time reads on the daemon's clock. */
export const limitReasonOf = (program: string, limit: UsageLimit): string => {
  const resets = limit.resetsAt === undefined || Number.isNaN(Date.parse(limit.resetsAt)) ? "" : ` until ${clockOf(new Date(limit.resetsAt))}`
  if (limit.exhausted) return `${program}'s ${limit.window} limit is reached${resets}`
  const used = limit.utilization === undefined ? "" : ` (${String(Math.round(limit.utilization * 100))}% used)`
  return `${program}'s ${limit.window} limit is nearly reached${used}`
}

/** The note when a spent limit has nowhere to go. */
export const noFallbackNoteOf = (program: string, limit: UsageLimit): string =>
  `${limitReasonOf(program, limit)}; no fallback agent is left to switch to.`

/** Why a conversation a limit moved goes back: "Claude Code's seven_day
 *  limit has reset". */
export const resetReasonOf = (program: string, window: string): string =>
  `${program}'s ${window} limit has reset`
