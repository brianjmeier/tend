import { isRecord } from "./decode";
import { isGitHubRead } from "./github-service";
import {
	DEFAULT_TIMEOUT_MS,
	type ManagedCommandResult,
	type ManagedCommandRunner,
} from "./managed-command";

/**
 * The rest a spent GitHub budget earns.
 *
 * `gh` fails the same way whether the token is unauthenticated, the network is
 * gone, or the hour's budget is spent: a non-zero exit and one sentence on
 * stderr. Only the last of those is worth waiting out. Retrying it costs a
 * request GitHub has already refused, and it puts a sentence on the frame that
 * reads like a break in the tooling when it is really just a clock the user
 * has to wait for.
 *
 * So a refusal is answered with a rest, and the rest is held per credential
 * rather than per context: PR Babysitters and PR Reviewers poll the same
 * token, and one context's refusal is the other's too. Each context is bundled
 * on its own — a module-level variable would give each its own copy — so the
 * shared rest hangs off the daemon process the two of them run inside.
 */

/** The wait a refusal earns when nobody named a reset: long enough that the
 *  next poll is not another refusal, doubling while the refusals continue. */
const FIRST_REST_MS = 5 * 60_000;
const LONGEST_REST_MS = 30 * 60_000;

/** The longest rest any refusal can earn, however it was arrived at. The
 *  budgets these readers spend — core, graphql, search — are hourly buckets,
 *  and the burst guard is counted in minutes: GitHub cannot owe more than the
 *  hour. A longer wait is a parse or an API artifact, and an artifact must not
 *  be allowed to rest the board for an afternoon. */
const LONGEST_POSSIBLE_REST_MS = 60 * 60_000;

/** A little slack past the reset. Two contexts share one rest, and the point
 *  of waking a moment late is not waking on the same second GitHub does. */
const SLACK_MS = 30_000;

export type RateLimitGate = {
	/** When the budget is spent, the moment it is worth asking again. */
	restingUntil(): number | undefined;
	/** Record a refusal, and answer with the moment its rest ends. */
	refuse(resetAt: number | undefined): number;
	/** Record an answer: the budget is spendable, and the doubling starts over. */
	answer(): void;
};

export const createRateLimitGate = (
	options: { now?: () => number; slack?: () => number } = {},
): RateLimitGate => {
	const now = options.now ?? (() => Date.now());
	const slack = options.slack ?? (() => Math.random() * SLACK_MS);
	let until = 0;
	let refusals = 0;
	return {
		restingUntil: () => (until > now() ? until : undefined),
		refuse: (resetAt) => {
			refusals += 1;
			const blind = Math.min(FIRST_REST_MS * 2 ** (refusals - 1), LONGEST_REST_MS);
			/* Whatever the arithmetic says, the wait ends within the hour: the
			   cap is applied here so every path through it — the sentence gh
			   printed, the reset GitHub reported, the blind ladder — is bounded
			   by the same rule. */
			const asked = Math.min(
				(resetAt ?? now() + blind) + slack(),
				now() + LONGEST_POSSIBLE_REST_MS,
			);
			/* A blind guess never talks a rest down: it knows nothing the
			   standing rest does not. A reset GitHub just named does know
			   better, so it replaces the standing rest in either direction —
			   otherwise one overlong guess outlives every correction. */
			until = resetAt === undefined ? Math.max(until, asked) : asked;
			return until;
		},
		answer: () => {
			refusals = 0;
			until = 0;
		},
	};
};

/* The one rest both PR contexts keep, found on the process they share rather
   than in either bundle. The daemon reaches its own SDK across bundles the
   same way. */
const SHARED_GATE = Symbol.for("tend.github-rate-limit");

const isGate = (value: unknown): value is RateLimitGate =>
	isRecord(value) &&
	typeof value.restingUntil === "function" &&
	typeof value.refuse === "function" &&
	typeof value.answer === "function";

export const sharedRateLimitGate = (): RateLimitGate => {
	const standing = Reflect.get(globalThis, SHARED_GATE);
	if (isGate(standing)) return standing;
	const gate = createRateLimitGate();
	Reflect.set(globalThis, SHARED_GATE, gate);
	return gate;
};

/* How GitHub says "no more", in each wording `gh` passes along: the hourly
   budget, the burst guard, and the older name the burst guard answered under.
   Everything else `gh` can fail with is a different problem and keeps its own
   sentence — a rest would only hide it. */
const REFUSALS = [
	/api rate limit/i,
	/rate limit exceeded/i,
	/secondary rate limit/i,
	/abuse detection/i,
];

/** Whether a finished `gh` was refused for budget rather than for cause. */
const isRateLimited = (result: ManagedCommandResult): boolean =>
	result.exitCode !== 0 && REFUSALS.some((refusal) => refusal.test(result.stderr));

/* `gh` appends its own hint when it knows the reset — "[rate reset in 44m28s]"
   — and a burst refusal sometimes asks for a plain number of seconds instead. */
const RESET_IN = /\[rate reset in ([^\]]{1,40})\]/i;
const RETRY_AFTER = /retry after (\d{1,6}) seconds?/i;
const DURATION = /^(?:(\d{1,4})h)?\s*(?:(\d{1,4})m)?\s*(?:(\d{1,4})s)?$/i;

/** The reset a refusal named in its own text, when it named one. */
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
	const after = Number(message.match(RETRY_AFTER)?.[1] ?? 0);
	return after > 0 ? now + after * 1_000 : undefined;
};

/* The budgets these readers can actually spend: the GraphQL list read, the
   REST point reads, and the search behind them. `rate_limit` answers for a
   dozen more — audit logs, SCIM, runner registration — that no reader here
   touches, and a rest taken on one of those is a rest taken for nothing. */
const SPENDABLE = ["core", "graphql", "search"] as const;

/** The reset GitHub itself reports. `rate_limit` is the one read GitHub does
 *  not charge for, so asking it right after a refusal is free — and it names
 *  the second the spent resource is spendable again instead of guessing. */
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
		/* A refusal is already in hand; failing to learn its reset only costs
		   the blind wait, which is why nothing here speaks. */
		return undefined;
	}
	if (!isRecord(parsed)) return undefined;
	const resources = isRecord(parsed.resources) ? parsed.resources : {};
	const resets = [...SPENDABLE.map((name) => resources[name]), parsed.rate]
		.filter(isRecord)
		/* Spent means the bucket was usable and is used up. A resource this
		   token has never touched, or one the plan disables, reports a limit of
		   zero with a remaining of zero and a reset of its own choosing — it is
		   not a budget we spent, and its far clock must not become our rest. */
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
	/* The furthest of the spent resources: the list read and the point read
	   spend different budgets, and the rest has to outlast both. */
	return resets.length === 0 ? undefined : Math.max(...resets) * 1_000;
};

/* The clock face is written in UTC and says so. These contexts are hosted on
   the daemon their machine runs — that machine keeps UTC — while the person
   reads the frame on a laptop three hours behind it. An unlabelled face rendered in the
   writer's zone reads on the reader's as a rest of hours: the seventeen-minute
   wait for the GraphQL hour arrived as "resting until 14:34" on an 11:17
   clock. So the note leads with the wait itself, which every zone agrees on. */
const clockFace = (moment: number): string => {
	const when = new Date(moment);
	const hours = String(when.getUTCHours()).padStart(2, "0");
	return `${hours}:${String(when.getUTCMinutes()).padStart(2, "0")} UTC`;
};

/** What the frame says while the budget is resting: how long the wait still
 *  has to run, and the moment it ends, not a status code the person can do nothing
 *  with. */
const restingNote = (until: number, now: number = Date.now()): string => {
	const minutes = Math.max(1, Math.ceil((until - now) / 60_000));
	return `GitHub rate limit hit — resting ${minutes}m, until ${clockFace(until)}.`;
};

/**
 * A runner that keeps the rest.
 *
 * The GitHub readers are written over this one seam, so the budget lives here
 * rather than inside any of them: while a rest is owed no `gh` is spawned at
 * all, and the refusal that started it is reported as the clock it really is.
 * Every other failure passes through untouched, for the readers to name the
 * way they always have.
 */
export const budgetedRunner = (
	runner: ManagedCommandRunner,
	options: {
		gate?: RateLimitGate;
		now?: () => number;
		/** The pause between attempts; a test hands in one that does not wait. */
		sleep?: (ms: number) => Promise<void>;
	} = {},
): ManagedCommandRunner => {
	const gate = options.gate ?? sharedRateLimitGate();
	const now = options.now ?? (() => Date.now());
	const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
	return {
		run: async (argv, commandOptions) => {
			const resting = gate.restingUntil();
			if (resting !== undefined) throw new Error(restingNote(resting, now()));
			const attempts = isGitHubRead(argv) ? RETRY_ATTEMPTS : 1;
			const askedMs = commandOptions?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
			const pauseThen = async (attempt: number): Promise<ManagedCommandResult> => {
				await sleep(RETRY_PAUSES_MS[attempt - 1] ?? 0);
				return attemptAt(attempt + 1);
			};
			const attemptAt = async (attempt: number): Promise<ManagedCommandResult> => {
				// Another caller may have exhausted the budget during our retry pause.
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
					throw new Error(restingNote(gate.refuse(named), now()));
				}
				if (result.exitCode !== 0 && !last && isTransientFailure(result)) return pauseThen(attempt);
				// A request admitted before a refusal cannot cancel its cooldown.
				if (result.exitCode === 0 && gate.restingUntil() === undefined) gate.answer();
				return result;
			};
			return attemptAt(1);
		},
	};
};

/**
 * Retriability (Brian, 2026-08-27): "gh timed out after 15000ms" failed a
 * finished rebase's verification and then the Fix press that would have
 * re-read it. A read that timed out or met a gateway hiccup is asked again,
 * with a longer patience each time — three attempts, 15s → 30s → 45s by
 * default — because the slow reads are the big ones (a 34-commit PR's
 * diagnosis) and a second try at the same patience only times out again.
 * Writes are never retried here: a merge, a review or a mutation that timed
 * out may well have landed, and landing it twice is the worse failure.
 */
const RETRY_ATTEMPTS = 3;
const RETRY_PAUSES_MS = [1_000, 3_000];

const isTimeout = (error: unknown): boolean =>
	error instanceof Error && /\btimed out after \d+ms\b/.test(error.message);

/* "unexpected end of JSON input" is gh reading an empty body: GitHub gave up
   on a GraphQL read at its own ten-second wall and answered with nothing. */
const TRANSIENT_STDERR =
	/\b(502|503|504)\b|Bad Gateway|Service Unavailable|Gateway Time-?out|unexpected EOF|unexpected end of JSON input|connection reset|i\/o timeout|TLS handshake timeout|dial tcp|no such host|temporarily unavailable|Something went wrong while executing your query/i;

const isTransientFailure = (result: ManagedCommandResult): boolean =>
	TRANSIENT_STDERR.test(`${result.stderr}\n${result.stdout}`);

const afterAttempts = (error: unknown, attempts: number): Error =>
	error instanceof Error
		? new Error(`${error.message.replace(/\.$/, "")} (${attempts} attempts).`)
		: new Error(`gh failed after ${attempts} attempts.`);
