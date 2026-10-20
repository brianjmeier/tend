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

type HeldWords = { readonly attachments: readonly { readonly mimeType: string }[] }

const fits = <Held extends HeldWords>(turn: readonly Held[], limits: PromptLimits, joined: (turn: readonly Held[]) => string): boolean => {
  const attachments = turn.flatMap(words => words.attachments)
  const images = attachments.filter(file => file.mimeType.startsWith("image/")).length
  return attachments.length <= limits.attachments && images <= limits.images && !isLongMessage(joined(turn))
}

/** How many of the held messages, in order, the next turn carries: as many
 *  as fit the program's limits and stay inline once joined, and always at
 *  least one. */
export const firstTurnOf = <Held extends HeldWords>(held: readonly Held[], limits: PromptLimits, joined: (turn: readonly Held[]) => string): number => {
  let count = 1
  while (count < held.length && fits(held.slice(0, count + 1), limits, joined)) count += 1
  return count
}
