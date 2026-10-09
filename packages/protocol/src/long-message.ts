import { CONVERSATION_DRAFT_MAX_BYTES } from "./wire-vocabulary"

export const LONG_MESSAGE_FILE_MAX_BYTES = 10 * 1024 * 1024

const NOTICE_HEAD = "My message is attached as "

const encoder = new TextEncoder()

/** Whether words are too long to send inline and go as a text file
 *  instead: past the draft bound once escaped for the wire. */
export const isLongMessage = (message: string): boolean =>
  encoder.encode(JSON.stringify(message)).byteLength > CONVERSATION_DRAFT_MAX_BYTES

/** The sentence a message sent as a file says in its place. */
export const isLongMessageNotice = (text: string): boolean => text.startsWith(NOTICE_HEAD)

const base64Of = (bytes: Uint8Array): string => {
  let binary = ""
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  return btoa(binary)
}

export type LongMessageFile =
  | {
      readonly upload: { readonly name: string; readonly mimeType: "text/plain"; readonly sizeBytes: number; readonly data: string; readonly note: null }
      readonly message: string
    }
  | { readonly refusal: string }

/** A long message as the text file it is sent as, named by `id`, and the
 *  sentence sent in its place. */
export const longMessageFile = (message: string, id: string): LongMessageFile => {
  const name = `message-${id}.txt`
  const bytes = encoder.encode(message)
  if (bytes.byteLength > LONG_MESSAGE_FILE_MAX_BYTES) return { refusal: "This message is longer than 10 MiB, even as an attachment. Shorten it before sending." }
  return {
    upload: { name, mimeType: "text/plain", sizeBytes: bytes.byteLength, data: base64Of(bytes), note: null },
    message: `${NOTICE_HEAD}${name}. Read the complete file and respond to it.`,
  }
}
