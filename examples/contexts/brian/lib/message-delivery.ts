// message-delivery.ts — the one way a session's words reach another session
// from userland. Two deliveries, chosen by the sender every time (Brian,
// 2026-09-18: "the sender should need to choose which one it wants to do…
// No default, mandatory parameter"): `queue` is mail, `steer` is a follow-up
// prompt into the running conversation. Workers' `message` and the workflow
// kit's `hand` speak the same words.
import { promptSessionContinuation, sendSessionContinuation } from "./session-continuation";

export const DELIVERIES = ["queue", "steer"] as const;
export type Delivery = (typeof DELIVERIES)[number];

export const DELIVERY_DESCRIPTION =
	'Required, no default. "queue": delivered as mail; the recipient reads it at its next turn boundary (or is woken if resting); use for anything that can wait for a natural pause: reports, answers, findings. "steer": enters the recipient\'s running conversation now as a follow-up prompt and redirects the current turn; use only to stop or redirect work in flight.';

export const DELIVERY_REFUSAL =
	'Choose the delivery: "queue" (mail, read at the recipient\'s next turn boundary or on waking — reports, answers, findings) or "steer" (a follow-up prompt into the running conversation now — only to stop or redirect work in flight). There is no default.';

export const deliveryInput = { type: "string", enum: [...DELIVERIES], description: DELIVERY_DESCRIPTION } as const;

/** What a workflow ledger says of a delivery: mail is the queue's word there. */
export const HOW_OF_DELIVERY: Record<Delivery, "mail" | "steer"> = { queue: "mail", steer: "steer" };

export const isDelivery = (value: unknown): value is Delivery => DELIVERIES.includes(value as Delivery);

/** The sender's choice, or the refusal that repeats both. */
export const deliveryOf = (value: unknown): Delivery => {
	if (!isDelivery(value)) throw new Error(DELIVERY_REFUSAL);
	return value;
};

type DeliverySessions = Parameters<typeof sendSessionContinuation>[0] & Parameters<typeof promptSessionContinuation>[0];

export type DeliveryInput = {
	readonly to: string;
	readonly body: string;
	readonly delivery: Delivery;
	/** A resting recipient is revived first; a live one is only delivered to. */
	readonly isAlive: boolean;
};

const DELIVER: Record<Delivery, (sessions: DeliverySessions, input: DeliveryInput) => Promise<void>> = {
	queue: (sessions, input) => sendSessionContinuation(sessions, { id: input.to, body: input.body, revive: !input.isAlive }),
	steer: (sessions, input) => promptSessionContinuation(sessions, { id: input.to, message: input.body, revive: !input.isAlive }),
};

/** Words to a session, the way the sender chose. */
export const deliverMessage = async (sessions: DeliverySessions, input: DeliveryInput): Promise<void> => DELIVER[deliveryOf(input.delivery)](sessions, input);
