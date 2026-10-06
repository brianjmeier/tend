import type { TendChatPort, TendMachineFilesPort } from "../../../protocol/src/client"
import { REQUEST_BODY_BOUND } from "../../../protocol/src/request-limits"
import { CONVERSATION_DRAFT_MAX_BYTES } from "../../../protocol/src/wire-vocabulary"
import { MAX_ATTACHED_FILES, uploadFromFile } from "./attachments"

export type PromptInput = Parameters<TendChatPort["prompt"]>[1]
const REQUEST_HEADROOM_BYTES = 4096

export const createPromptDelivery = (files: TendMachineFilesPort, machine: string, sessionId: string) =>
  (input: PromptInput): PromptInput | Promise<PromptInput> => {
    const encoder = new TextEncoder()
    const bodyBytes = encoder.encode(JSON.stringify({ id: sessionId, ...input })).byteLength
    if (encoder.encode(input.message).byteLength <= CONVERSATION_DRAFT_MAX_BYTES && bodyBytes <= REQUEST_BODY_BOUND - REQUEST_HEADROOM_BYTES) return input
    return (async () => {
      if ((input.attachments?.length ?? 0) >= MAX_ATTACHED_FILES) {
        throw new Error("This message needs a text attachment, but it already has eight attachments. Remove one before sending again.")
      }
      const name = input.invocationId === undefined ? "message.txt" : `message-${input.invocationId}.txt`
      const read = await uploadFromFile(new File([input.message], name, { type: "text/plain" }))
      if ("refusal" in read) throw new Error(read.refusal)
      const attachment = await files.upload(machine, read.upload)
      const message = `My message is attached as ${name}. Read the complete file and respond to it.`
      return { ...input, message, recall: message, attachments: [...(input.attachments ?? []), attachment] }
    })()
  }
