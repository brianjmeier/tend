
export const messageOf = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);

export const quietly = <T>(promise: Promise<T>): Promise<T | undefined> =>
	promise.catch(() => undefined);

const GITHUB_STATUS = /non-200 OK status code:\s*(5\d\d)/i;
const HTML_PAGE = /<(?:!doctype\s+)?html\b/i;

/** A GitHub server error said in one line ("GitHub answered 502; retrying"), or null when the text is not one. */
export const githubOutageOf = (text: string): string | null => {
	const status = GITHUB_STATUS.exec(text)?.[1] ?? (HTML_PAGE.test(text) ? (/\b(5\d\d)\b/.exec(text)?.[1] ?? "an error page") : null);
	return status === null ? null : `GitHub answered ${status}; retrying`;
};

/** Whether the text is a GitHub server error, raw or already said in one line: retried every pass, never a strike. */
export const isGithubOutage = (text: string): boolean => githubOutageOf(text) !== null || /GitHub answered (?:\d{3}|an error page); retrying/.test(text);

const CAUSES_FOLLOWED = 4;

/** Whether the error, or one of its causes, is a loop pass's handle refusing calls after the pass was stopped. */
export const isStoppedPass = (error: unknown): boolean => {
	let current = error;
	for (let depth = 0; depth <= CAUSES_FOLLOWED && current instanceof Error; depth += 1) {
		if (current.name === "StoppedPassError") return true;
		if (current instanceof AggregateError && current.errors.some(isStoppedPass)) return true;
		current = current.cause;
	}
	return false;
};
