type SessionReviver = { revive(id: string): Promise<unknown> };

type Continuation = { id: string };

export const sendSessionContinuation = async (
	sessions: { send(input: { id: string; body: string; delivery: "queue"; tags?: string[] }): Promise<unknown> },
	input: Continuation & { body: string; tags: string[] },
): Promise<void> => {
	await sessions.send({ id: input.id, body: input.body, delivery: "queue", ...(input.tags.length === 0 ? {} : { tags: input.tags }) });
};

export type PromptMode = "steer" | "followUp";

export const promptSessionContinuation = async (
	sessions: SessionReviver & {
		prompt(input: { id: string; message: string; mode: PromptMode; recall: string | null }): Promise<unknown>;
	},
	input: Continuation & { revive: boolean; message: string; mode: PromptMode; recall: string | null },
): Promise<void> => {
	if (input.revive) await sessions.revive(input.id);
	await sessions.prompt({ id: input.id, message: input.message, mode: input.mode, recall: input.recall });
};
