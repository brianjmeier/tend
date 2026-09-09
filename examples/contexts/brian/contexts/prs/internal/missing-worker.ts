/* The roster projection is rebuilt every activation and can transiently miss a
 * live session, so one blank tick is not proof of a crash. Five minutes gives
 * several activations of slack while staying far below the 20-minute stall
 * bound, so the two policies never interact. */
export const MISSING_WORKER_GRACE_MS = 5 * 60_000;

type MissingWorkerVerdict =
	| { kind: "present" }
	| { kind: "missing"; missingSince: string }
	| { kind: "crashed" };

/** Distinguishes a live worker, a tolerated absence and a crashed attempt. */
export const missingWorkerVerdict = (
	present: boolean,
	missingSince: string | undefined,
	now: number,
): MissingWorkerVerdict => {
	if (present) return { kind: "present" };
	if (missingSince === undefined) {
		return { kind: "missing", missingSince: new Date(now).toISOString() };
	}
	return now - Date.parse(missingSince) >= MISSING_WORKER_GRACE_MS
		? { kind: "crashed" }
		: { kind: "missing", missingSince };
};
