
/**
 * How often a watching context actually asks GitHub.
 *
 * The loop host owns the tick: it calls a context every `every`, and there is
 * no second timer a context could set for itself. So a context that wants to
 * ask less often asks on fewer of its own ticks, and the cadence below is the
 * gate a tick passes through on its way to `gh`.
 *
 * What decides the wait is whether the last answer said anything new. A pile
 * that changed is worth watching closely, so the next question follows on the
 * next tick. A pile that has answered the same thing several times running is
 * not, and the questions spread out toward four minutes. Anything that moves
 * — a pull request arriving or leaving, a check that turned, or Brian pressing
 * Babysit — puts the cadence straight back to the top.
 *
 * The waits are whole numbers of the host's thirty-second tick on purpose.
 */

/* The host ticks every thirty seconds. A changing market is checked on the
 * next tick; a quiet one settles at four minutes. Even the stable rate is a
 * tiny fraction of GitHub's hourly GraphQL budget, while avoiding the old
 * ten-minute blind spot. */
const STEPS_MS = [30_000, 60_000, 2 * 60_000, 4 * 60_000];

export type PollCadence = {
	/** Whether this tick is one of the ones that asks. */
	due(): boolean;
	/** What the tick drew — the fact that decides how long the next wait is. */
	saw(fingerprint: string): void;
	/** Brian acted on this pile: ask again on the very next tick. */
	quicken(): void;
};

export const createPollCadence = (
	options: { now?: () => number } = {},
): PollCadence => {
	const now = options.now ?? (() => Date.now());
	let dueAt = 0;
	let step = 0;
	let seen: string | undefined;
	return {
		due: () => now() >= dueAt,
		saw: (fingerprint) => {
			step = fingerprint === seen ? Math.min(step + 1, STEPS_MS.length - 1) : 0;
			seen = fingerprint;
			dueAt = now() + STEPS_MS[step]!;
		},
		quicken: () => {
			step = 0;
			dueAt = 0;
		},
	};
};
