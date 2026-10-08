import { isLongMessage } from "../../../../packages/protocol/src/long-message"
import type { MessageDelivery, PromptLimits } from "../../../../packages/tend/src/index"

export type DeliveryPlan =
  | { readonly kind: "send"; readonly delivery: "start" | MessageDelivery }
  | { readonly kind: "hold" }

/** How words reach a conversation: a steer goes to a program that takes
 *  one mid-turn; everything else Tend holds until the turn ends. */
export const deliveryPlanOf = (
  asked: MessageDelivery,
  native: readonly MessageDelivery[],
  turnRuns: boolean,
): DeliveryPlan => {
  if (!turnRuns) return { kind: "send", delivery: "start" }
  if (asked === "steer" && native.includes("steer")) return { kind: "send", delivery: "steer" }
  return { kind: "hold" }
}

export const HELD_SEPARATOR = "\n\n"

type HeldWords = { readonly message: string; readonly attachments: readonly { readonly mimeType: string }[] }

const fits = (turn: readonly HeldWords[], limits: PromptLimits): boolean => {
  const attachments = turn.flatMap(words => words.attachments)
  const images = attachments.filter(file => file.mimeType.startsWith("image/")).length
  const joined = turn.map(words => words.message).join(HELD_SEPARATOR)
  return attachments.length + (isLongMessage(joined) ? 1 : 0) <= limits.attachments && images <= limits.images
}

/** How many of the held messages, in order, the next turn carries: as many
 *  as fit the program's limits once joined, and always at least one. */
export const firstTurnOf = (held: readonly HeldWords[], limits: PromptLimits): number => {
  let count = 1
  while (count < held.length && fits(held.slice(0, count + 1), limits)) count += 1
  return count
}
