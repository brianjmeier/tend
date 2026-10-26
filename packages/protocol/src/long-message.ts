import type { TendMachineFileUpload } from "./client"
import { CONVERSATION_DRAFT_MAX_BYTES } from "./wire-vocabulary"

const NOTICE_HEAD = "My message is attached as "

export const LONG_FIELD_CHARS = 2000
export const LONG_PREVIEW_CHARS = 600

const encoder = new TextEncoder()

/** Whether words are too long to send inline and go as a text file
 *  instead: past the draft bound once escaped for the wire. */
export const isLongMessage = (message: string): boolean =>
  encoder.encode(JSON.stringify(message)).byteLength > CONVERSATION_DRAFT_MAX_BYTES

/** Whether one field of a page, such as a question's consequence, is too
 *  long to show whole and is kept as a preview and a text file instead. */
export const isLongField = (text: string): boolean => text.length > LONG_FIELD_CHARS

/** The opening of long words, shown where the whole of them is attached. */
export const longPreviewOf = (text: string): string =>
  text.length <= LONG_PREVIEW_CHARS ? text : `${text.slice(0, LONG_PREVIEW_CHARS - 1)}…`

/** The sentence a message sent as a file says in its place. */
export const isLongMessageNotice = (text: string): boolean => text.startsWith(NOTICE_HEAD)

export type LongMessageFile = {
  readonly upload: TendMachineFileUpload
  readonly message: string
}

/** Long words as the text file named `name` they are kept in. */
export const longTextUpload = (text: string, name: string): TendMachineFileUpload =>
  ({ name, mimeType: "text/plain", content: new Blob([text]), note: null })

/** A long message as the text file it is sent as, named by `id`, and the
 *  sentence sent in its place with the message's opening. */
export const longMessageFile = (message: string, id: string): LongMessageFile => {
  const name = `message-${id}.txt`
  return {
    upload: longTextUpload(message, name),
    message: `${NOTICE_HEAD}${name}. Read the complete file and respond to it. It begins:\n\n${longPreviewOf(message)}`,
  }
}
