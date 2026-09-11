import { isRecord } from "../lib/decode";
import type { CheckSummary } from "../lib/github";
import { runChecked, type ManagedCommandRunner } from "../lib/managed-command";
import type { DigestPr } from "./review-digest";

/**
 * The detail tier: the per-pull-request facts the market tier does not put on
 * a row — per-check CI, conflicts, approvals at head, the merge queue entry,
 * and the branch names.
 *
 * These were once read from GitHub one pull request at a time. The market
 * read (`market-feed.ts`) now carries every one of them on the row, so the
 * reads are gone and this tier is a projection of the row. What was a
 * fallback had become dead weight that was also WRONG: its
 * `changesRequestedAtHead` ignored the head and counted bots, despite the name,
 * and the board uses that field as a readiness gate.
 *
 * A missing field is therefore a real failure, not a cue to go and read
 * GitHub again. It fails loudly and names the field: the row regressed, and a
 * board quietly filling in its own answers is how that goes unnoticed for a
 * week.
 */

export type PrDetail = {
	/** Per-check CI — the rolled-up state plus the names of the failing gates.
	 *  The row judges only the checks GitHub REQUIRES, so a failing advisory
	 *  check is not failing here. */
	checks: CheckSummary;
	hasConflict: boolean;
	/** Distinct reviewers whose newest review is an approval at this head. */
	approvalsAtHead: number;
	/** Reviewers whose newest review requests changes at this head, bots
	 *  excluded. */
	changesRequestedAtHead: string[];
	mergeQueueEntry: { position: number | null } | null;
	headRefName: string;
	baseRefName: string;
	isCrossRepository: boolean;
	/** The head these facts were read at — a push past it invalidates them. */
	headSha: string;
};

type PrDetailReader = {
	/** The detail facts for one pull request, from its market row. */
	read(pr: DigestPr): Promise<PrDetail>;
};

const missing = (pr: number, field: string): never => {
	throw new Error(
		`The market row carried no ${field} for pull request #${pr}. The detail tier reads the row and nothing else; a field this tier needs going missing means the market read regressed.`,
	);
};

/* The row's ciStatus, mapped onto the CheckSummary vocabulary. The market read
   emits exactly three. */
const checksFromFeed = (pr: DigestPr): CheckSummary | undefined => {
	if (pr.ciStatus === undefined) return undefined;
	const status = pr.ciStatus.toLowerCase();
	if (status === "green" || status === "passing" || status === "success") {
		return { state: "passing", failing: [] };
	}
	if (status === "failing" || status === "failure") {
		return { state: "failing", failing: pr.ciFailures ?? [] };
	}
	if (status === "pending" || status === "running") return { state: "running", failing: [] };
	return undefined;
};

/** One pull request's detail facts, projected from its market row. Pure. */
export const detailFromDigest = (pr: DigestPr): PrDetail => ({
	checks: checksFromFeed(pr) ?? missing(pr.pr, `recognised ciStatus (saw ${JSON.stringify(pr.ciStatus)})`),
	hasConflict: pr.hasConflict ?? missing(pr.pr, "hasConflict"),
	approvalsAtHead: pr.totalApprovalsAtHead ?? missing(pr.pr, "totalApprovalsAtHead"),
	changesRequestedAtHead: pr.changesRequestedAtHead ?? missing(pr.pr, "changesRequestedAtHead"),
	/* Absent and null are different answers: null is "not queued", absent is a
	   read that stopped saying. */
	mergeQueueEntry: pr.mergeQueue === undefined ? missing(pr.pr, "mergeQueue") : pr.mergeQueue,
	headRefName: pr.headRefName ?? missing(pr.pr, "headRefName"),
	baseRefName: pr.baseRefName ?? missing(pr.pr, "baseRefName"),
	isCrossRepository: pr.isCrossRepository ?? missing(pr.pr, "isCrossRepository"),
	headSha: pr.headSha,
});

/** Kept as a reader so the controller's seam and its freshness window are
 *  unchanged; there is simply nothing left to read from. */
export const createPrDetailReader = (): PrDetailReader => ({
	read: async (pr) => detailFromDigest(pr),
});

/**
 * The size tier: how much a pull request is — files changed, lines added and
 * removed, commits — for the market desk's facts line under the ledger
 * ("N files · +A −D · C commits", PRs-reimagined build brief 14).
 *
 * The market read does not carry these (the GraphQL fragment would pay for
 * them on every row of every tick), and the desk is the only place that
 * prints them, so they are the ONE point read the redesign adds: on desk
 * open of a market PR, through the shared budgeted runner, once per head.
 * Never on the poll, never for the whole board.
 */

export type PrSize = {
	files: number;
	additions: number;
	deletions: number;
	commits: number;
};

const SIZE_FIELDS = "changedFiles,additions,deletions,commits";

const count = (value: unknown): number | undefined =>
	typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;

/** `gh pr view --json changedFiles,additions,deletions,commits`, decoded;
 *  undefined when the answer is not the shape asked for. Pure. */
export const decodePrSize = (value: unknown): PrSize | undefined => {
	if (!isRecord(value)) return undefined;
	const files = count(value.changedFiles);
	const additions = count(value.additions);
	const deletions = count(value.deletions);
	/* gh lists the commits rather than counting them. */
	const commits = Array.isArray(value.commits) ? value.commits.length : undefined;
	if (files === undefined || additions === undefined || deletions === undefined || commits === undefined) {
		return undefined;
	}
	return { files, additions, deletions, commits };
};

/** One pull request's size, read now through the runner handed in — the
 *  BUDGETED one, so a resting budget is a thrown clock and never a spawned
 *  gh. Throws on every failure; the cache below decides what a failure means. */
export const readPrSize = async (
	runner: ManagedCommandRunner,
	repository: string,
	pr: number,
): Promise<PrSize> => {
	const stdout = await runChecked(
		runner,
		["gh", "pr", "view", String(pr), "--repo", repository, "--json", SIZE_FIELDS],
		{ source: "prs.desk.size" },
	);
	let parsed: unknown;
	try {
		parsed = JSON.parse(stdout);
	} catch {
		throw new Error(`gh pr view #${pr} returned an invalid response.`);
	}
	const size = decodePrSize(parsed);
	if (size === undefined) throw new Error(`gh pr view #${pr} returned an invalid response.`);
	return size;
};

export type PrSizeCache = {
	/** The size read at this head, when the desk has read it. */
	cached(headSha: string): PrSize | undefined;
	/** Read the size at the row's head unless it is already held: one read
	 *  per head, none on a re-open at the same head. A refused or failed
	 *  read leaves the head unread — the next open asks again — and is
	 *  swallowed here: the facts line is colour, and a `refresh` that threw
	 *  would land a failed launch on the Inbox for a fact Brian did not ask
	 *  for. A resting budget is already on the frame as the tick's note. */
	ensure(pr: { headSha: string }, read: () => Promise<PrSize>): Promise<PrSize | undefined>;
	/** Drop the heads no longer on the market so the map tracks the board. */
	prune(liveHeads: Iterable<string>): void;
};

export const createPrSizeCache = (): PrSizeCache => {
	const sizes = new Map<string, PrSize>();
	const inFlight = new Map<string, Promise<PrSize | undefined>>();
	return {
		cached: (headSha) => sizes.get(headSha),
		ensure: (pr, read) => {
			const held = sizes.get(pr.headSha);
			if (held !== undefined) return Promise.resolve(held);
			/* Two desks opening on the same head share the one read. */
			const standing = inFlight.get(pr.headSha);
			if (standing !== undefined) return standing;
			const reading = Promise.resolve()
				.then(read)
				.then((size) => {
					sizes.set(pr.headSha, size);
					return size;
				})
				.catch(() => undefined)
				.finally(() => inFlight.delete(pr.headSha));
			inFlight.set(pr.headSha, reading);
			return reading;
		},
		prune: (liveHeads) => {
			const live = new Set(liveHeads);
			for (const head of sizes.keys()) if (!live.has(head)) sizes.delete(head);
		},
	};
};
