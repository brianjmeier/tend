const RETRY_FIRST_MS = 60_000;
const RETRY_LONGEST_MS = 60 * 60_000;

export type Backoff = { readonly failures: number; readonly notBefore: number };

/** The wait after one more failure: a minute, doubling, at most an hour. */
export const backoffAfter = (standing: Backoff | undefined, at: number): Backoff => {
	const failures = (standing?.failures ?? 0) + 1;
	return { failures, notBefore: at + Math.min(RETRY_FIRST_MS * 2 ** (failures - 1), RETRY_LONGEST_MS) };
};
