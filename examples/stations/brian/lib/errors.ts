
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
