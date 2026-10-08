import type { MessageDelivery } from "../../../../packages/tend/src/index"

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
