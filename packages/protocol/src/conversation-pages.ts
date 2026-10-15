import { readCommentLetter, type CommentLetter } from "./board-comment-letters"

export const CONVERSATION_INITIAL_TURNS = 10
export const CONVERSATION_OLDER_TURNS = 20
export const CONVERSATION_PAGE_BYTES = 512 * 1024
export const CONVERSATION_CONTENT_SEGMENT_BYTES = 64 * 1024
export const CONVERSATION_MESSAGE_PREVIEW_BYTES = 8 * 1024
export const CONVERSATION_MESSAGE_PREVIEW_HEAD_BYTES = 4 * 1024
export const CONVERSATION_RENDERER_HISTORY_BYTES = 8 * 1024 * 1024
export const CONVERSATION_RENDERER_DETAIL_BYTES = 8 * 1024 * 1024
export const CONVERSATION_MAX_PARALLEL_READS = 4
export const CONVERSATION_MAX_QUEUED_READS = 32
export const CONVERSATION_PAINT_BYTES = 512 * 1024
export const CONVERSATION_PAINT_MAX_PART_INDEX = 4096
export const CONVERSATION_PAINT_MAX_TOOLS = 128

export const CONVERSATION_WIDGET_KEY_MAX_BYTES = 128
export const CONVERSATION_WIDGET_MAX_COUNT = 64
export const CONVERSATION_WIDGET_LINE_MAX_BYTES = 64 * 1024
export const CONVERSATION_WIDGETS_MAX_BYTES = 1024 * 1024

export type ConversationWidget = {
  key: string
  placement: "aboveEditor" | "belowEditor"
  lines: string[]
}

export const ATTACHMENT_MANIFEST_HEADER = "[tend attachments]"

export const MAIL_DELIVERY_HEADER = "[tend mail]"

export type MailHeader = {
  readonly from: string
  readonly via: string | null
  /** Who pressed the action the mail was sent on — `the user` or
   *  `session <callsign>` — or null when no action sent it. */
  readonly pressedBy: string | null
  readonly tags: readonly string[]
  readonly revision: number
}

export const mailHeaderLine = (header: MailHeader): string =>
  [
    `from ${header.from}`,
    ...(header.via === null ? [] : [`via ${header.via}`]),
    ...(header.pressedBy === null ? [] : [`pressed by ${header.pressedBy}`]),
    ...(header.tags.length === 0 ? [] : [`tags ${header.tags.join(" ")}`]),
    `message ${header.revision}`,
  ].join(" · ")

/** The one turn Tend hands a program for messages waiting in its mailbox;
 *  `readMail` reads it back. */
export const mailDeliveryText = (messages: readonly { readonly header: MailHeader; readonly body: string }[]): string =>
  [
    `${MAIL_DELIVERY_HEADER} Coordination messages delivered to this session — not ordinary human chat in this conversation.`,
    ...messages.map(({ header, body }) => `${mailHeaderLine(header)}\n${body}`),
  ].join("\n\n")

const MAIL_HEADER_LINE = /^from (session \S+|station \S+|the user)(?: · via (\S+))?(?: · pressed by (session \S+|the user))?(?: · tags (\S+(?: \S+)*))? · message (\d+)$/

const parsedHeader = (line: string): MailHeader | null => {
  const match = MAIL_HEADER_LINE.exec(line)
  if (match === null) return null
  return {
    from: match[1]!,
    via: match[2] ?? null,
    pressedBy: match[3] ?? null,
    tags: match[4] === undefined ? [] : match[4].split(" "),
    revision: Number(match[5]),
  }
}

type DeliveredMessage = { readonly header: MailHeader | null; readonly body: string }

const deliveredMessages = (mail: string): readonly DeliveredMessage[] => {
  const messages: { header: MailHeader | null; lines: string[] }[] = []
  let previous = ""
  for (const line of mail.split("\n")) {
    const header = previous === "" ? parsedHeader(line) : null
    if (header !== null) messages.push({ header, lines: [] })
    else if (messages.length === 0) messages.push({ header: null, lines: [line] })
    else messages[messages.length - 1]!.lines.push(line)
    previous = line
  }
  return messages
    .map(({ header, lines }) => ({ header, body: lines.join("\n").replace(/\n+$/, "") }))
    .filter((message) => message.header !== null || message.body.length > 0)
}

/** Who spoke a turn the person did not type: another session, a station,
 *  the person through Tend (their own mail and board comments), or Tend. */
export type Speaker =
  | { readonly kind: "session"; readonly name: string }
  | { readonly kind: "station"; readonly stationId: string; readonly title: string }
  | { readonly kind: "user" }
  | { readonly kind: "tend" }

/** A station's title, and the title of one of its actions, as the
 *  daemon's registry names them now. */
export type StationTitles = {
  readonly station: (stationId: string) => string
  readonly action: (stationId: string, action: string) => string
}

/** Who pressed the action a letter was sent on: the person, or a session
 *  by its callsign. */
export type Presser = { readonly kind: "user" } | { readonly kind: "session"; readonly name: string }

/** The press a letter was sent on: the action's title and who pressed it. */
export type MailPress = { readonly action: string; readonly by: Presser }

/** How a letter came as mail: the station action it went through, who
 *  pressed it, its tags and its number in the mailbox. */
export type MailStamp = {
  readonly via: string | null
  readonly press: MailPress | null
  readonly tags: readonly string[]
  readonly revision: number
}

export type LetterContent = { readonly kind: "words"; readonly body: string } | CommentLetter

/** One thing somebody other than the person said into a conversation. */
export type Letter = {
  readonly from: Speaker
  readonly mail: MailStamp | null
  readonly content: LetterContent
}

/** Who said a turn the person did not type, stamped by the daemon: one
 *  letter per message, in order. A row without it is the person's own. */
export type Said = { readonly letters: readonly Letter[] }

/** The speakers whose prompts Tend records as it sends them, a station by
 *  its id; mail and the person's own words are known another way. */
export type Prompter = { readonly kind: "station"; readonly stationId: string } | { readonly kind: "tend" }

const speakerOf = (by: Prompter, titles: StationTitles): Speaker =>
  by.kind === "station" ? { kind: "station", stationId: by.stationId, title: titles.station(by.stationId) } : by

const senderOf = (from: string, titles: StationTitles): Speaker => {
  if (from === "the user") return { kind: "user" }
  if (from.startsWith("station ")) return speakerOf({ kind: "station", stationId: from.slice("station ".length) }, titles)
  return { kind: "session", name: from.slice("session ".length) }
}

const presserOf = (pressedBy: string): Presser =>
  pressedBy === "the user" ? { kind: "user" } : { kind: "session", name: pressedBy.slice("session ".length) }

const pressOf = (header: MailHeader, titles: StationTitles): MailPress | null => {
  const at = header.via?.indexOf("/") ?? -1
  if (header.pressedBy === null || header.via === null || at < 0) return null
  return { action: titles.action(header.via.slice(0, at), header.via.slice(at + 1)), by: presserOf(header.pressedBy) }
}

export const contentOf = (body: string): LetterContent => readCommentLetter(body) ?? { kind: "words", body }

const letterOf = ({ header, body }: DeliveredMessage, titles: StationTitles): Letter => header === null
  ? { from: { kind: "tend" }, mail: null, content: contentOf(body) }
  : { from: senderOf(header.from, titles), mail: { via: header.via, press: pressOf(header, titles), tags: header.tags, revision: header.revision }, content: contentOf(body) }

/** A prompt a station or Tend spoke, as one letter. */
export const spokenBy = (by: Prompter, text: string, titles: StationTitles): Said =>
  ({ letters: [{ from: speakerOf(by, titles), mail: null, content: { kind: "words", body: text } }] })

const deliveriesIn = (text: string): readonly string[] => {
  const lines = text.split("\n")
  const starts = lines.flatMap((line, index) =>
    line.startsWith(MAIL_DELIVERY_HEADER) && (index === 0 || lines[index - 1] === "") ? [index] : [])
  return starts.map((start, at) => lines.slice(start + 1, at + 1 < starts.length ? starts[at + 1] : lines.length).join("\n"))
}

/** The daemon's reading of a turn it framed as mail; undefined for a turn
 *  that does not open with Tend's mail line. Mail held and joined into one
 *  turn reads back as every letter, in order. */
export const readMail = (text: string, titles: StationTitles): Said | undefined => {
  if (!isMail(text)) return undefined
  return { letters: deliveriesIn(text).flatMap((mail) => deliveredMessages(mail.replace(/^\n+/, "")).map((message) => letterOf(message, titles))) }
}

export const isMail = (text: string): boolean => text.startsWith(MAIL_DELIVERY_HEADER)

export type AttachedFile = {
  readonly name: string
  readonly mimeType: string
  readonly sizeBytes: number
  readonly path: string
  readonly note: string | null
}

export const attachedFileLine = (file: AttachedFile): string =>
  `[Attached file "${file.name}" (${file.mimeType}, ${String(file.sizeBytes)} bytes) is saved at: ${file.path}]${file.note === null ? "" : ` ${file.note}`}`

export const withAttachmentManifest = (words: string, lines: readonly string[]): string =>
  lines.length === 0
    ? words
    : [words, `${ATTACHMENT_MANIFEST_HEADER}\n${lines.join("\n")}`].filter(part => part !== "").join("\n\n")

const manifestAt = (text: string): { readonly words: string; readonly lines: readonly string[] } | undefined => {
  const header = `${ATTACHMENT_MANIFEST_HEADER}\n`
  if (text.startsWith(header)) return { words: "", lines: text.slice(header.length).split("\n") }
  const at = text.indexOf(`\n\n${header}`)
  return at < 0 ? undefined : { words: text.slice(0, at), lines: text.slice(at + 2 + header.length).split("\n") }
}

export const submittedWords = (text: string): string | undefined => manifestAt(text)?.words

/** Who spoke one turn Tend sent. The person's own record stands only where
 *  it replaces a station's record that never became a row. */
export type TurnSpeaker = Prompter | { readonly kind: "person" }

/** Who spoke one turn, kept under its `spokenTurnKey` as it was sent. */
export type SpokenTurn = { readonly by: TurnSpeaker }

/** What Tend kept of the turns it sent: the person's own parts by their
 *  words (the later keep of the same words wins), and who spoke each turn
 *  by the turn. */
export type KeptTurn = SentTurn | SpokenTurn

export const BOARD_FILE_NAME = "tend-board-state.txt"

const BOARD_FILE_ASK = "Read the complete file before acting on the Board."

const boardFileSubject = (snapshot: boolean): string => (snapshot ? "The Board state snapshot" : "The Board changes")

export const boardFileNote = (snapshot: boolean): string => `${boardFileSubject(snapshot)}. ${BOARD_FILE_ASK}`

const LEGACY_BOARD_SENTENCES = [true, false].map((snapshot) => `${boardFileSubject(snapshot)} is attached in ${BOARD_FILE_NAME}. ${BOARD_FILE_ASK}`)

export type SentBlock = { readonly name: string; readonly text: string }

export type SentFile = { readonly name: string }

export type SentBoard = { readonly kind: "inline"; readonly text: string } | { readonly kind: "file" }

export type SentTurn = {
  readonly words: string
  readonly blocks: readonly SentBlock[]
  readonly board: SentBoard | null
  readonly files: readonly SentFile[]
}

const BLOCK_HEADER = /^\[tend ([a-z][a-z-]*)\]$/

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const NAME_MARK = "\u0000name\u0000"
const TYPE_MARK = "\u0000type\u0000"
const PATH_MARK = "\u0000path\u0000"
const SIZE_MARK = Number.MAX_SAFE_INTEGER

const ATTACHED_FILE = (() => {
  const line = attachedFileLine({ name: NAME_MARK, mimeType: TYPE_MARK, sizeBytes: SIZE_MARK, path: PATH_MARK, note: null })
  const head = escaped(line.slice(0, line.indexOf(PATH_MARK)))
    .replace(escaped(NAME_MARK), "(.*?)")
    .replace(escaped(TYPE_MARK), ".*")
    .replace(String(SIZE_MARK), "\\d+")
  return new RegExp(`^${head}`)
})()

const blocksOf = (text: string): { readonly words: string; readonly blocks: readonly SentBlock[] } => {
  const lines = text.split("\n")
  const starts = lines.flatMap((line, index) => BLOCK_HEADER.test(line) && (index === 0 || lines[index - 1] === "") ? [index] : [])
  if (starts.length === 0) return { words: text, blocks: [] }
  const blocks = starts.map((start, at) => {
    const body = lines.slice(start, at + 1 < starts.length ? starts[at + 1]! - 1 : lines.length)
    while (body.length > 0 && body[body.length - 1] === "") body.pop()
    return { name: BLOCK_HEADER.exec(lines[start]!)![1]!, text: body.join("\n") }
  })
  return { words: lines.slice(0, Math.max(0, starts[0]! - 1)).join("\n"), blocks }
}

const boardOf = (inline: SentBlock | undefined, file: SentFile | undefined): SentBoard | null => {
  if (inline !== undefined) return { kind: "inline", text: inline.text }
  if (file !== undefined) return { kind: "file" }
  return null
}

const turnOf = (words: string, blocks: readonly SentBlock[], files: readonly SentFile[]): SentTurn => {
  const inline = blocks.find((block) => block.name === "board")
  const boardFile = files.find((file) => file.name === BOARD_FILE_NAME)
  return {
    words,
    blocks: blocks.filter((block) => block !== inline),
    board: boardOf(inline, boardFile),
    files: files.filter((file) => file !== boardFile),
  }
}

export type SentAttachment = { readonly name: string; readonly mimeType: string }

const addedTo = (words: string, message: string): string =>
  message.startsWith(words) ? message.slice(words.length).replace(/^\n+/, "") : message

export const sentTurnOf = (words: string, message: string, attachments: readonly SentAttachment[]): SentTurn =>
  turnOf(words, blocksOf(addedTo(words, message)).blocks, attachments.filter((file) => !file.mimeType.startsWith("image/")).map((file) => ({ name: file.name })))

export const sentTurnKey = (message: string): string => textFingerprint(message)

export const recordedTurnKey = (text: string): string => sentTurnKey(submittedWords(text) ?? text)

/** One turn: the `occurrence`-th time (from 0) these words reached this
 *  history of the conversation. Every program's echo keeps the words and
 *  their order, so the key survives it. `history` names the carried history
 *  the program's rows follow, "" for none: a switch or a fork starts anew. */
export const spokenTurnKey = (history: string, text: string, occurrence: number): string =>
  `${history}/${recordedTurnKey(text)}/${String(occurrence)}`

const withoutLegacyBoardSentence = (words: string): string => {
  for (const sentence of LEGACY_BOARD_SENTENCES) {
    if (words === sentence) return ""
    if (words.endsWith(`\n\n${sentence}`)) return words.slice(0, -(sentence.length + 2))
  }
  return words
}

export const recordedTurnOf = (text: string): SentTurn => {
  const manifest = manifestAt(text)
  if (manifest === undefined) {
    const read = blocksOf(text)
    return turnOf(read.words, read.blocks, [])
  }
  const read = blocksOf(withoutLegacyBoardSentence(manifest.words))
  const files = manifest.lines.flatMap((line) => {
    const named = ATTACHED_FILE.exec(line)
    return named === null ? [] : [{ name: named[1]! }]
  })
  return turnOf(read.words, read.blocks, files)
}

export const textFingerprint = (text: string): string => {
  let fnv = 0x811c9dc5
  let djb = 5381
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    fnv = Math.imul(fnv ^ code, 0x01000193) >>> 0
    djb = (Math.imul(djb, 33) ^ code) >>> 0
  }
  return `${text.length.toString(36)}.${fnv.toString(36)}.${djb.toString(36)}`
}

export type ConversationTimeline = {
  sessionId: string
  incarnation: string
  epoch: number
  generation: number
}

export type ConversationContentRef = {
  id: string
  byteLength: number
}

export type ConversationPageEntry = {
  key: string
  entryId: string | null
  order: number
  version: string
  content?: ConversationContentRef
}

export type ConversationPage = {
  timeline: ConversationTimeline
  mode: "recent" | "older" | "newer"
  /** Metadata aligned exactly with the snapshot's messages/read's items. */
  entries: ConversationPageEntry[]
  /** Exclusive stable cursor; null means no further history in that direction. */
  before: string | null
  after: string | null
  /** Half-open coverage in the current timeline, never used as identity. */
  start: number
  end: number
  total: number
  continuedTurn: boolean
  /** Oversized current fields are explicitly available through content reads. */
  details?: Array<{ field: string; content: ConversationContentRef }>
}

export type ConversationRead =
  | { read?: "recent" }
  | { read: "older" | "newer"; cursor: string }
  | { read: "content"; contentId: string; offset?: number }

export type ConversationTranscriptInput = { id: string } & ConversationRead

export type ConversationContentAnswer = {
  kind: "content"
  contentId: string
  /** UTF-8 JSON bytes as base64; boundaries can split a code point. */
  data: string
  offset: number
  nextOffset: number | null
  byteLength: number
}

export type ConversationReadFailureCode =
  | "stale-cursor"
  | "stale-content"
  | "invalid-cursor"
  | "resource-limit"
  | "resource-busy"

export class ConversationReadFailure extends Error {
  constructor(readonly code: ConversationReadFailureCode, message: string) {
    super(message)
    this.name = "ConversationReadFailure"
  }
}

export const sameConversationTimeline = (a: ConversationTimeline, b: ConversationTimeline): boolean =>
  a.sessionId === b.sessionId && a.incarnation === b.incarnation &&
  a.epoch === b.epoch && a.generation === b.generation


export const decodeConversationReadFailure = (code: unknown, message: string): ConversationReadFailure | undefined =>
  code === "stale-cursor" || code === "stale-content" || code === "invalid-cursor" || code === "resource-limit" || code === "resource-busy"
    ? new ConversationReadFailure(code, message) : undefined
