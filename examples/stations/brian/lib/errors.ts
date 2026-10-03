
export const messageOf = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);

export const quietly = <T>(promise: Promise<T>): Promise<T | undefined> =>
	promise.catch(() => undefined);
