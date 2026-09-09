/**
 * How a failure is spoken and how one is deliberately ignored.
 *
 * Every context and every lib module used to spell `error instanceof Error ?
 * error.message : String(error)` for itself — forty-odd copies. The sentence
 * a refusal prints is one decision, so it lives here once.
 */

/** The sentence an unknown failure carries: an Error's message, else its
 *  string form. */
export const messageOf = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);

/** Await a step whose failure is nobody's business — a best-effort draw, a
 *  courtesy release — and answer `undefined` instead of throwing. Reads at
 *  the call site as what it is, and greps once. */
export const quietly = <T>(promise: Promise<T>): Promise<T | undefined> =>
	promise.catch(() => undefined);
