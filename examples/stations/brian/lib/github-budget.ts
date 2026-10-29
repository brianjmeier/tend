import { isRecord } from "./decode";
import { isGitHubRead, isRepeatableGitHubWrite } from "./github-service";
import { clockOf } from "./text";
import {
	DEFAULT_TIMEOUT_MS,
	type ManagedCommandResult,
	type ManagedCommandRunner,
} from "./managed-command";


const FIRST_REST_MS = 5 * 60_000;
const LONGEST_REST_MS = 30 * 60_000;

const LONGEST_POSSIBLE_REST_MS = 60 * 60_000;

const SLACK_MS = 30_000;

export type RateLimitGate = {
	restingUntil(): number | undefined;
	refuse(resetAt: number | undefined): number;
	answer(): void;
};

export const createRateLimitGate = ({ now, random }: { now: () => number; random: () => number }): RateLimitGate => {
	const slack = () => random() * SLACK_MS;
	let until = 0;
	let refusals = 0;
	return {
		restingUntil: () => (until > now() ? until : undefined),
		refuse: (resetAt) => {
			refusals += 1;
			const blind = Math.min(FIRST_REST_MS * 2 ** (refusals - 1), LONGEST_REST_MS);
			const asked = Math.min(
				(resetAt ?? now() + blind) + slack(),
				now() + LONGEST_POSSIBLE_REST_MS,
			);
			until = resetAt === undefined ? Math.max(until, asked) : asked;
			return until;
		},
		answer: () => {
			refusals = 0;
			until = 0;
		},
	};
};

const REFUSALS = [
	/api rate limit/i,
	/rate limit exceeded/i,
	/secondary rate limit/i,
	/abuse detection/i,
];

const REFUSAL_LINE_MAX = 200;

const refusalLine = (stderr: string): string => {
	const line = stderr.split("\n").find((each) => REFUSALS.some((refusal) => refusal.test(each))) ?? stderr;
	return line.trim().slice(0, REFUSAL_LINE_MAX);
};

const isRateLimited = (result: ManagedCommandResult): boolean =>
	result.exitCode !== 0 && REFUSALS.some((refusal) => refusal.test(result.stderr));

const RESET_IN = /\[rate reset in ([^\]]{1,40})\]/i;
const RETRY_AFTER = /retry-after:\s*(\d{1,6})\b|retry after (\d{1,6}) (seconds?|minutes?)\b/i;
const DURATION = /^(?:(\d{1,4})h)?\s*(?:(\d{1,4})m)?\s*(?:(\d{1,4})s)?$/i;

const resetFromMessage = (
	message: string,
	now: number,
): number | undefined => {
	const hinted = message.match(RESET_IN)?.[1]?.trim();
	const parts = hinted === undefined ? null : hinted.match(DURATION);
	if (parts !== null) {
		const seconds =
			Number(parts[1] ?? 0) * 3_600 + Number(parts[2] ?? 0) * 60 + Number(parts[3] ?? 0);
		if (seconds > 0) return now + seconds * 1_000;
	}
	const retry = message.match(RETRY_AFTER);
	const seconds = Number(retry?.[1] ?? retry?.[2] ?? 0) * (retry?.[3]?.toLowerCase().startsWith("minute") === true ? 60 : 1);
	return seconds > 0 ? now + seconds * 1_000 : undefined;
};

const SPENDABLE = ["core", "graphql", "search"] as const;

const resetFromGitHub = async (
	runner: ManagedCommandRunner,
): Promise<number | undefined> => {
	let parsed: unknown;
	try {
		const result = await runner.run(["gh", "api", "rate_limit"], {
			source: "github-budget.rate-limit-reset",
		});
		if (result.exitCode !== 0) return undefined;
		parsed = JSON.parse(result.stdout) as unknown;
	} catch {
		return undefined;
	}
	if (!isRecord(parsed)) return undefined;
	const resources = isRecord(parsed.resources) ? parsed.resources : {};
	const resets = [...SPENDABLE.map((name) => resources[name]), parsed.rate]
		.filter(isRecord)
		.filter(
			(resource) =>
				typeof resource.limit === "number" &&
				resource.limit > 0 &&
				typeof resource.remaining === "number" &&
				resource.remaining <= 0,
		)
		.map((resource) => resource.reset)
		.filter(
			(reset): reset is number =>
				typeof reset === "number" && Number.isFinite(reset) && reset > 0,
		);
	return resets.length === 0 ? undefined : Math.max(...resets) * 1_000;
};

const restingNote = (until: number, now: number): string => {
	const minutes = Math.max(1, Math.ceil((until - now) / 60_000));
	return `GitHub rate limit hit — resting ${minutes}m, until ${clockOf(until)}.`;
};

export const budgetedRunner = (
	runner: ManagedCommandRunner,
	{ gate, now, sleep, warn }: {
		gate: RateLimitGate;
		now: () => number;
		warn: (line: string) => void;
		sleep: (ms: number, signal: AbortSignal | undefined) => Promise<void>;
	},
): ManagedCommandRunner => {
	return {
		run: async (argv, commandOptions) => {
			const resting = gate.restingUntil();
			if (resting !== undefined) throw new Error(restingNote(resting, now()));
			const attempts = isGitHubRead(argv) || isRepeatableGitHubWrite(argv) ? RETRY_ATTEMPTS : 1;
			const askedMs = commandOptions?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
			const pauseThen = async (attempt: number): Promise<ManagedCommandResult> => {
				const signal = commandOptions?.signal;
				await sleep(RETRY_PAUSES_MS[attempt - 1] ?? 0, signal);
				if (signal?.aborted) throw new Error(`${argv[0]} was cancelled.`);
				return attemptAt(attempt + 1);
			};
			const attemptAt = async (attempt: number): Promise<ManagedCommandResult> => {
				const paused = gate.restingUntil();
				if (paused !== undefined) throw new Error(restingNote(paused, now()));
				const last = attempt === attempts;
				let result: ManagedCommandResult;
				try {
					result = await runner.run(argv, {
						...commandOptions,
						timeoutMs: askedMs * attempt,
					});
				} catch (error) {
					if (last || !isTimeout(error)) {
						throw last && attempt > 1 ? afterAttempts(error, attempt) : error;
					}
					return pauseThen(attempt);
				}
				if (isRateLimited(result)) {
					const named =
						resetFromMessage(result.stderr, now()) ?? (await resetFromGitHub(runner));
					const until = gate.refuse(named);
					warn(`[github-budget] GitHub refused \`${argv.slice(0, 3).join(" ")}\`: ${refusalLine(result.stderr)}`);
					throw new Error(restingNote(until, now()));
				}
				if (result.exitCode !== 0 && !last && isTransientFailure(result)) return pauseThen(attempt);
				if (result.exitCode === 0 && gate.restingUntil() === undefined) gate.answer();
				return result;
			};
			return attemptAt(1);
		},
	};
};

const RETRY_ATTEMPTS = 3;
const RETRY_PAUSES_MS = [1_000, 3_000];

const isTimeout = (error: unknown): boolean =>
	error instanceof Error && /\btimed out after \d+ms\b/.test(error.message);

const TRANSIENT_STDERR =
	/\b(502|503|504)\b|Bad Gateway|Service Unavailable|Gateway Time-?out|unexpected EOF|unexpected end of JSON input|connection reset|i\/o timeout|TLS handshake timeout|dial tcp|no such host|temporarily unavailable|Something went wrong while executing your query/i;

const isTransientFailure = (result: ManagedCommandResult): boolean =>
	TRANSIENT_STDERR.test(`${result.stderr}\n${result.stdout}`);

const afterAttempts = (error: unknown, attempts: number): Error => {
	if (!(error instanceof Error)) return new Error(`gh failed after ${attempts} attempts.`);
	const timedOut = error.message.match(/^(\S+) timed out after (\d+)ms\.?$/);
	if (timedOut !== null) return new Error(`${timedOut[1]} timed out ${attempts} times, the last after ${timedOut[2]}ms.`, { cause: error });
	return new Error(`${error.message.replace(/\.$/, "")} (${attempts} attempts).`, { cause: error });
};
