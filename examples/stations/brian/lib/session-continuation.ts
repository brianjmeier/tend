type SessionReviver = { revive(id: string, options: { then: "words" }): Promise<unknown> };

type Continuation = { id: string };

export const sendSessionContinuation = async (
	sessions: { send(input: { id: string; body: string; delivery: "queue"; when: "now"; requestId: string; tags?: string[] }): Promise<unknown> },
	input: Continuation & { body: string; tags: string[]; requestId: string },
): Promise<void> => {
	await sessions.send({ id: input.id, body: input.body, delivery: "queue", when: "now", requestId: input.requestId, ...(input.tags.length === 0 ? {} : { tags: input.tags }) });
};

export type MessageDelivery = "queue" | "steer";

export const promptSessionContinuation = async (
	sessions: SessionReviver & {
		prompt(input: { id: string; message: string; delivery: MessageDelivery; recall: string | null; requestId: string }): Promise<unknown>;
	},
	input: Continuation & { revive: boolean; message: string; delivery: MessageDelivery; recall: string | null; requestId: string },
): Promise<void> => {
	if (input.revive) await sessions.revive(input.id, { then: "words" });
	await sessions.prompt({ id: input.id, message: input.message, delivery: input.delivery, recall: input.recall, requestId: input.requestId });
};
