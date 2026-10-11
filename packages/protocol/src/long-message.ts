import type { TendMachineFileUpload } from "./client"
import { CONVERSATION_DRAFT_MAX_BYTES } from "./wire-vocabulary"

const NOTICE_HEAD = "My message is attached as "

const encoder = new TextEncoder()

/** Whether words are too long to send inline and go as a text file
 *  instead: past the draft bound once escaped for the wire. */
export const isLongMessage = (message: string): boolean =>
  encoder.encode(JSON.stringify(message)).byteLength > CONVERSATION_DRAFT_MAX_BYTES

/** The sentence a message sent as a file says in its place. */
export const isLongMessageNotice = (text: string): boolean => text.startsWith(NOTICE_HEAD)

export type LongMessageFile = {
  readonly upload: TendMachineFileUpload
  readonly message: string
}

/** A long message as the text file it is sent as, named by `id`, and the
 *  sentence sent in its place. */
export const longMessageFile = (message: string, id: string): LongMessageFile => {
  const name = `message-${id}.txt`
  return {
    upload: { name, mimeType: "text/plain", content: new Blob([message]), note: null },
    message: `${NOTICE_HEAD}${name}. Read the complete file and respond to it.`,
  }
}
