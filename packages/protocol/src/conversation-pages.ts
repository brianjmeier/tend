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

/** What the daemon prefixes to mail it delivers into a conversation
 *  (`mail-delivery.ts`). Mail is agent-to-agent coordination, not the
 *  person speaking: the sentinel is what lets the agent read it as mail
 *  and the transcript print it as mail, on both sides of one definition. */
export const MAIL_DELIVERY_HEADER = "[tend mail]"

export const deliveredMail = (text: string): string | undefined => {
  if (!text.startsWith(MAIL_DELIVERY_HEADER)) return undefined
  const at = text.indexOf("\n")
  return at < 0 ? "" : text.slice(at + 1).replace(/^\n+/, "")
}

export type MailHeader = {
  readonly from: string
  readonly via: string | null
  readonly tags: readonly string[]
  readonly revision: number
}

export const mailHeaderLine = (header: MailHeader): string =>
  [
    `from ${header.from}`,
    ...(header.via === null ? [] : [`via ${header.via}`]),
    ...(header.tags.length === 0 ? [] : [`tags ${header.tags.join(" ")}`]),
    `message ${header.revision}`,
  ].join(" · ")

const MAIL_HEADER_LINE = /^from (session \S+|station \S+|the user)(?: · via (\S+))?(?: · tags (\S+(?: \S+)*))? · message (\d+)$/

const parsedHeader = (line: string): MailHeader | null => {
  const match = MAIL_HEADER_LINE.exec(line)
  if (match === null) return null
  return {
    from: match[1]!,
    via: match[2] ?? null,
    tags: match[3] === undefined ? [] : match[3].split(" "),
    revision: Number(match[4]),
  }
}

export type DeliveredMessage = { readonly header: MailHeader | null; readonly body: string }

export const deliveredMessages = (mail: string): readonly DeliveredMessage[] => {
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

export const submittedWords = (text: string): string | undefined => {
  if (text.startsWith(`${ATTACHMENT_MANIFEST_HEADER}\n`)) return ""
  const at = text.indexOf(`\n\n${ATTACHMENT_MANIFEST_HEADER}\n`)
  return at < 0 ? undefined : text.slice(0, at)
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
