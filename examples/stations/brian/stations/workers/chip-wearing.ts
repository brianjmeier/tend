export const DRAW_LIMIT_MS = 10_000;
export const DRAW_CONCURRENCY = 8;

export type ChipDrawing = {
	readonly sessionId: string;
	readonly chips: string;
	readonly draw: () => Promise<unknown>;
};

export type ChipWearingIo = {
	readonly wait: (ms: number, signal: AbortSignal) => Promise<void>;
	readonly warn: (line: string) => void;
};

type Drawn = "drawn" | "failed" | "timed out";

/** Redraws Worker cards whose chips changed, a few at a time, each bounded by DRAW_LIMIT_MS.
 *  Chips count as worn only once their draw succeeds, so a failed or hung draw is retried next pass. */
export const createChipWearing = (io: ChipWearingIo) => {
	const worn = new Map<string, string>();
	const hung = new Set<string>();

	const drawWithin = async (drawing: ChipDrawing): Promise<Drawn> => {
		const stop = new AbortController();
		const limit = io.wait(DRAW_LIMIT_MS, stop.signal).then((): Drawn => "timed out", () => new Promise<never>(() => {}));
		const drawn = drawing.draw().then((): Drawn => "drawn", (): Drawn => "failed");
		try { return await Promise.race([drawn, limit]); }
		finally { stop.abort(); }
	};

	const wearOne = async (drawing: ChipDrawing): Promise<void> => {
		const outcome = await drawWithin(drawing);
		if (outcome === "drawn") {
			worn.set(drawing.sessionId, drawing.chips);
			hung.delete(drawing.sessionId);
		} else if (outcome === "timed out" && !hung.has(drawing.sessionId)) {
			hung.add(drawing.sessionId);
			io.warn(`${drawing.sessionId}'s card was not drawn within ${DRAW_LIMIT_MS / 1_000}s; the next pass draws it again.`);
		}
	};

	return {
		wear: async (drawings: readonly ChipDrawing[]): Promise<void> => {
			const queue = drawings.filter((drawing) => worn.get(drawing.sessionId) !== drawing.chips);
			const lane = async (): Promise<void> => {
				for (let next = queue.shift(); next !== undefined; next = queue.shift()) await wearOne(next);
			};
			await Promise.all(Array.from({ length: Math.min(DRAW_CONCURRENCY, queue.length) }, lane));
		},
		forget: (sessionId: string): void => {
			worn.delete(sessionId);
			hung.delete(sessionId);
		},
	};
};
