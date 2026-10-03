
import type { MessageTag } from "./handle"
import { speakably } from "./refusals"

export const MESSAGE_TAG = /^[a-z][a-z0-9-]{0,31}$/
export const MAIL_MAX_TAGS = 8

/** The tags one send carries: every source joined in order, each once,
 *  refused whole when one is malformed or there are more than eight. */
export const joinMessageTags = (sources: readonly (readonly unknown[])[], where: string): MessageTag[] => {
  const joined: MessageTag[] = []
  for (const tag of sources.flat()) {
    if (typeof tag !== "string" || !MESSAGE_TAG.test(tag)) {
      speakably(`${where}: a message tag is lowercase letters, digits and hyphens, starting with a letter, at most 32 characters — got ${JSON.stringify(tag)}.`)
    }
    if (!joined.includes(tag)) joined.push(tag)
  }
  if (joined.length > MAIL_MAX_TAGS) {
    speakably(`${where}: a message carries at most ${MAIL_MAX_TAGS} tags — got ${joined.length}.`)
  }
  return joined
}
