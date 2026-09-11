/**
 * Continue an existing session without changing its identity or ownership.
 *
 * Callers choose an eligible session and durably save its new assignment (or
 * notification claim) before calling. Restoring archived sessions, preparing
 * checkouts, and moving contexts belong to their lifecycle owners.
 *
 * Failures propagate: delivery may already have succeeded, so these helpers
 * never resend a message or launch a replacement session on an uncertain result.
 */
type SessionReviver = { revive(id: string): Promise<unknown> };

type Continuation = {
	id: string;
	/** Whether the caller requires a wake of the saved session. */
	revive: boolean;
};

/** Mail commits before wake so the resumed agent can read its instructions.
 * Explicit revive supports daemon versions where mail alone does not wake a
 * resting recipient. A working recipient only needs delivery. */
export const sendSessionContinuation = async (
	sessions: SessionReviver & { send(input: { id: string; body: string }): Promise<unknown> },
	input: Continuation & { body: string },
): Promise<void> => {
	await sessions.send({ id: input.id, body: input.body });
	if (input.revive) await sessions.revive(input.id);
};

/** Conversation prompts require a live process: revive a stopped session
 * first. followUp also accepts a turn that started since the caller's read,
 * avoiding a failed plain prompt followed by a potentially duplicate retry. */
export const promptSessionContinuation = async (
	sessions: SessionReviver & {
		prompt(input: { id: string; message: string; mode: "followUp" }): Promise<unknown>;
	},
	input: Continuation & { message: string },
): Promise<void> => {
	if (input.revive) await sessions.revive(input.id);
	await sessions.prompt({ id: input.id, message: input.message, mode: "followUp" });
};
