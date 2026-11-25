export const DRAFT_BYTES = 16 * 1024

export const INLINE_BYTES = 16 * 1024

export const LONG_PREVIEW_CHARS = 600

export const SENT_AS_FILE = "This will be sent as an attachment."

const NOTICE_HEAD = "My message is attached as "

const encoder = new TextEncoder()

export const isLongMessage = (message: string): boolean => encoder.encode(JSON.stringify(message)).byteLength > DRAFT_BYTES

export const longPreviewOf = (text: string): string => (text.length <= LONG_PREVIEW_CHARS ? text : `${text.slice(0, LONG_PREVIEW_CHARS - 1)}…`)

export type LongMessageFile = { readonly name: string; readonly mimeType: "text/plain"; readonly bytes: Uint8Array; readonly words: string }

export const longMessageFile = (message: string, id: string): LongMessageFile => {
  const name = `message-${id}.txt`
  return {
    name,
    mimeType: "text/plain",
    bytes: encoder.encode(message),
    words: `${NOTICE_HEAD}${name}. Read the complete file and respond to it. It begins:\n\n${longPreviewOf(message)}`,
  }
}
