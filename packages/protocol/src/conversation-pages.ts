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

export const HELD_BATCH_HEADER = "[tend held]"

export type HeaderSender = Presser | { readonly kind: "station"; readonly stationId: string }

/** The station a message went through, and the action it was pressed on.
 *  An action read from a header written before presses were stamped names
 *  no presser. */
export type MailVia =
  | { readonly kind: "station"; readonly stationId: string }
  | { readonly kind: "action"; readonly stationId: string; readonly action: string }
  | { readonly kind: "press"; readonly stationId: string; readonly action: string; readonly pressedBy: Presser }

export type MailHeader = {
  readonly from: HeaderSender
  readonly via: MailVia | null
  readonly tags: readonly string[]
  readonly revision: number
}

const partyLine = (party: HeaderSender): string => {
  switch (party.kind) {
    case "user": return "the user"
    case "session": return `session ${party.name}`
    case "station": return `station ${party.stationId}`
  }
}

const viaLine = (via: MailVia): string => via.kind === "station" ? via.stationId : `${via.stationId}/${via.action}`

export const mailHeaderLine = (header: MailHeader): string =>
  [
    `from ${partyLine(header.from)}`,
    ...(header.via === null ? [] : [`via ${viaLine(header.via)}`]),
    ...(header.via?.kind === "press" ? [`pressed by ${partyLine(header.via.pressedBy)}`] : []),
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

const MAIL_HEADER_LINE = /^from (?:session (\S+)|station (\S+)|the user)(?: · via ([^\s/]+)(?:\/(\S+))?)?(?: · pressed by (session (\S+)|the user))?(?: · tags (\S+(?: \S+)*))? · message (\d+)$/

const presserNamed = (session: string | undefined): Presser =>
  session === undefined ? { kind: "user" } : { kind: "session", name: session }

const viaNamed = (stationId: string, action: string | undefined, pressedBy: Presser | null): MailVia => {
  if (action === undefined) return { kind: "station", stationId }
  return pressedBy === null ? { kind: "action", stationId, action } : { kind: "press", stationId, action, pressedBy }
}

const parsedHeader = (line: string): MailHeader | null => {
  const match = MAIL_HEADER_LINE.exec(line)
  if (match === null) return null
  const [, session, station, viaStation, action, pressed, presserSession, tags, revision] = match
  return {
    from: station === undefined ? presserNamed(session) : { kind: "station", stationId: station },
    via: viaStation === undefined ? null : viaNamed(viaStation, action, pressed === undefined ? null : presserNamed(presserSession)),
    tags: tags === undefined ? [] : tags.split(" "),
    revision: Number(revision),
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
export type Presser = Extract<Speaker, { readonly kind: "user" | "session" }>

/** The press a letter was sent on: the action's title and who pressed it. */
export type MailPress = { readonly action: string; readonly by: Presser }

export type StationOnPress = { readonly kind: "press"; readonly stationId: string; readonly title: string } & MailPress

/** Who a letter reads as from: whoever sent it, or the station on the
 *  press its own mail was sent on. */
export type LetterSender = Speaker | StationOnPress

/** How a letter came as mail: the station action it went through when its
 *  sender does not already say so, its tags and its number in the mailbox. */
export type MailStamp = {
  readonly via: string | null
  readonly tags: readonly string[]
  readonly revision: number
}

export type LetterContent = { readonly kind: "words"; readonly body: string } | CommentLetter

/** One thing somebody other than the person said into a conversation. */
export type Letter = {
  readonly from: LetterSender
  readonly mail: MailStamp | null
  readonly content: LetterContent
}

export const stampedLetter = (from: LetterSender, press: MailPress | null, stamp: MailStamp, content: LetterContent): Letter =>
  from.kind === "station" && press !== null
    ? { from: { kind: "press", stationId: from.stationId, title: from.title, ...press }, mail: { ...stamp, via: null }, content }
    : { from, mail: stamp, content }

/** Who said a turn the person did not type, stamped by the daemon: one
 *  letter per message, in order. A row without it is the person's own. */
export type Said = { readonly letters: readonly Letter[] }

/** The speakers whose prompts Tend records as it sends them, a station by
 *  its id; mail and the person's own words are known another way. */
export type Prompter = { readonly kind: "station"; readonly stationId: string } | { readonly kind: "tend" }

const speakerOf = (by: Prompter, titles: StationTitles): Speaker =>
  by.kind === "station" ? { kind: "station", stationId: by.stationId, title: titles.station(by.stationId) } : by

const senderOf = (from: HeaderSender, titles: StationTitles): Speaker =>
  from.kind === "station" ? speakerOf(from, titles) : from

const pressOf = (via: MailVia | null, titles: StationTitles): MailPress | null =>
  via?.kind === "press" ? { action: titles.action(via.stationId, via.action), by: via.pressedBy } : null

export const contentOf = (body: string): LetterContent => readCommentLetter(body) ?? { kind: "words", body }

const letterOf = ({ header, body }: DeliveredMessage, titles: StationTitles): Letter => header === null
  ? { from: { kind: "tend" }, mail: null, content: contentOf(body) }
  : stampedLetter(
    senderOf(header.from, titles),
    pressOf(header.via, titles),
    { via: header.via === null ? null : viaLine(header.via), tags: header.tags, revision: header.revision },
    contentOf(body),
  )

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

/** One message that waited for a turn to end: the person's words, a prompt a
 *  station or Tend spoke, or mail already framed as `[tend mail]`. */
export type HeldMessage =
  | { readonly kind: "person"; readonly words: string }
  | { readonly kind: "spoken"; readonly by: Prompter; readonly words: string }
  | { readonly kind: "mail"; readonly text: string }

const HELD_LEAD = `${HELD_BATCH_HEADER} Messages that waited for your turn to end, in the order they were sent.`

const heldTextOf = (message: HeldMessage): string => message.kind === "mail" ? message.text : message.words

const heldAuthorOf = (message: HeldMessage): string => {
  if (message.kind === "mail") return "mail"
  if (message.kind === "person") return "from the user"
  return message.by.kind === "station" ? `from station ${message.by.stationId}` : "from tend"
}

const pointsOf = (text: string): number => Array.from(text).length

const leadingPoints = (text: string, count: number): string => Array.from(text).slice(0, count).join("")

const heldBlockOf = (message: HeldMessage): string => {
  const text = heldTextOf(message)
  return `${heldAuthorOf(message)} \u00b7 ${String(pointsOf(text))} characters\n${text}`
}

/** The one turn Tend hands a program for everything that waited: the lone
 *  message as it is, several under one frame whose line for each names its
 *  author and its length, so a message can quote any line it likes;
 *  `readHeld` reads it back. */
export const heldBatchText = (messages: readonly HeldMessage[]): string => {
  const spoken = messages.filter((message) => heldTextOf(message) !== "")
  return spoken.length <= 1 ? spoken.map(heldTextOf).join("") : [HELD_LEAD, ...spoken.map(heldBlockOf)].join("\n\n")
}

const HELD_BLOCK_HEADER = /^(mail|from the user|from tend|from station (\S+)) \u00b7 (\d+) characters\n/

const lettersOfHeld = (author: string, station: string | undefined, text: string, titles: StationTitles): readonly Letter[] => {
  if (author === "mail") return readMail(text, titles)?.letters ?? []
  if (author === "from the user") return [{ from: { kind: "user" }, mail: null, content: contentOf(text) }]
  if (author === "from tend") return spokenBy({ kind: "tend" }, text, titles).letters
  return spokenBy({ kind: "station", stationId: station! }, text, titles).letters
}

/** The daemon's reading of a turn it framed as held messages; undefined for
 *  any other turn. */
export const readHeld = (text: string, titles: StationTitles): Said | undefined => {
  if (!text.startsWith(`${HELD_LEAD}\n\n`)) return undefined
  const letters: Letter[] = []
  let rest = text.slice(HELD_LEAD.length + 2)
  for (;;) {
    const header = HELD_BLOCK_HEADER.exec(rest)
    if (header === null) return letters.length > 0 && rest.startsWith(`${ATTACHMENT_MANIFEST_HEADER}\n`) ? { letters } : undefined
    const bodyAt = header[0].length
    const body = leadingPoints(rest.slice(bodyAt), Number(header[3]))
    if (pointsOf(body) !== Number(header[3])) return undefined
    letters.push(...lettersOfHeld(header[1]!, header[2], body, titles))
    rest = rest.slice(bodyAt + body.length)
    if (!rest.startsWith("\n\n")) return { letters }
    rest = rest.slice(2)
  }
}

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

const OPEN_QUESTIONS_LEAD = "\n\n[tend] Your open questions: "

export const withOpenQuestions = (message: string, named: string): string =>
  `${message}${OPEN_QUESTIONS_LEAD}${named}. If this answers it, close it with sessions.withdrawAsk({ ask, why, answeredElsewhere }).`

const withoutOpenQuestions = (text: string): string => {
  const at = text.lastIndexOf(OPEN_QUESTIONS_LEAD)
  if (at < 0) return text
  const end = text.indexOf("\n", at + OPEN_QUESTIONS_LEAD.length)
  if (end < 0) return text.slice(0, at)
  return text.startsWith("\n\n", end) ? `${text.slice(0, at)}${text.slice(end)}` : text
}

export const submittedWords = (text: string): string | undefined => {
  const manifest = manifestAt(text)
  return manifest === undefined ? undefined : withoutOpenQuestions(manifest.words)
}

export const spokenFingerprint = (text: string): string => textFingerprint(withoutOpenQuestions(text))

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

export const recordedTurnKey = (text: string): string => spokenFingerprint(submittedWords(text) ?? text)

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
    const read = blocksOf(withoutOpenQuestions(text))
    return turnOf(read.words, read.blocks, [])
  }
  const read = blocksOf(withoutLegacyBoardSentence(withoutOpenQuestions(manifest.words)))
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
