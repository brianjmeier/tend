import type { CheckSummary } from "../lib/github";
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
