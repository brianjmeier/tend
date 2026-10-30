/** A paged conversation read whose cursor or content went stale because the conversation moved mid-read: a reason to read again, not a failure. */
export const FRESH_READ_TRIES = 3;
export const CONVERSATION_MOVED = "Safety couldn't read your conversation with Brian just now (it changed while reading)";

const STALE = new Set(["stale-cursor", "stale-content"]);

export const isStaleRead = (error: unknown): boolean => typeof error === "object" && error !== null && "code" in error && STALE.has(String(error.code));

/** Runs a whole read from its first page, again on a stale one, up to FRESH_READ_TRIES times. */
export const readFresh = async <T>(read: () => Promise<T>): Promise<T> => {
	for (let tries = 1; ; tries++) {
		try {
			return await read();
		} catch (error) {
			if (!isStaleRead(error) || tries >= FRESH_READ_TRIES) throw error;
		}
	}
};
