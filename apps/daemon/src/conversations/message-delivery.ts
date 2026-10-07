import type { MessageDelivery } from "../../../../packages/tend/src/index"

export type DeliveryPlan =
  | { readonly kind: "send"; readonly delivery: "start" | MessageDelivery }
  | { readonly kind: "hold" }

/** How words reach a conversation: `native` is what its program performs
 *  itself while a turn runs; whatever it cannot take now, Tend holds until
 *  the turn ends. */
export const deliveryPlanOf = (
  asked: MessageDelivery,
  native: readonly MessageDelivery[],
  turnRuns: boolean,
): DeliveryPlan => {
  if (!turnRuns) return { kind: "send", delivery: "start" }
  if (native.includes(asked)) return { kind: "send", delivery: asked }
  return { kind: "hold" }
}
