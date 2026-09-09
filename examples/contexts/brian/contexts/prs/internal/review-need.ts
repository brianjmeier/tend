import { isRecord } from "../lib/durable-file";
import type { ManagedCommandRunner } from "../lib/managed-command";
import type { ReviewType } from "./review-ledger";

export type LiveReviewState = {
	state: string;
	merged: boolean;
	isDraft: boolean;
	headSha: string;
	inMergeQueue: boolean;
	reviews: { login: string; state: string; headSha?: string }[];
};

export type ReviewNeed = { needs: boolean; reason: string };

/** GitHub is the live authority after the queue has proposed a start. */
export const stillNeedsReview = (
	pr: LiveReviewState | null,
	requiredApprovals: number,
	type: ReviewType,
): ReviewNeed => {
	if (pr === null) return { needs: false, reason: "PR not found" };
	if (pr.state !== "OPEN" || pr.merged) return { needs: false, reason: "closed or merged" };
	if (pr.isDraft) return { needs: false, reason: "draft" };
	if (pr.inMergeQueue) return { needs: false, reason: "in merge queue" };
	const latest = new Map<string, { state: string; headSha?: string }>();
	for (const review of pr.reviews) {
		latest.set(review.login.toLowerCase(), { state: review.state, headSha: review.headSha });
	}
	const approvalsAtHead = [...latest.values()].filter(
		(review) => review.state === "APPROVED" && review.headSha === pr.headSha,
	).length;
	if (type === "review" && approvalsAtHead >= requiredApprovals) {
		return {
			needs: false,
			reason: `approval bar met (${approvalsAtHead}/${requiredApprovals} at head)`,
		};
	}
	return { needs: true, reason: "" };
};

const QUERY = `query TendReviewNeed($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) { pullRequest(number: $number) {
    state merged isDraft headRefOid
    mergeQueueEntry { id }
    reviews(last: 100) { nodes { author { login } state commit { oid } } }
  } }
}`;

const invalid = (): never => {
	throw new Error("GitHub returned an invalid review state.");
};

export const readReviewNeed = async (
	runner: ManagedCommandRunner,
	repository: string,
	pr: number,
	type: ReviewType,
	requiredApprovals = 2,
): Promise<ReviewNeed> => {
	const [owner, name, extra] = repository.split("/");
	if (owner === undefined || name === undefined || extra !== undefined) invalid();
	const result = await runner.run([
		"gh", "api", "graphql",
		"--field", `owner=${owner}`,
		"--field", `name=${name}`,
		"--field", `number=${pr}`,
		"--raw-field", `query=${QUERY}`,
	], { source: "prs.review-need" });
	if (result.exitCode !== 0) {
		throw new Error(result.stderr.trim() || `gh exited with status ${result.exitCode}`);
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(result.stdout) as unknown;
	} catch {
		return invalid();
	}
	if (!isRecord(parsed) || Object.hasOwn(parsed, "errors") || !isRecord(parsed.data) ||
		!isRecord(parsed.data.repository)) return invalid();
	const raw = parsed.data.repository.pullRequest;
	if (raw === null) return stillNeedsReview(null, requiredApprovals, type);
	if (!isRecord(raw) || typeof raw.state !== "string" || typeof raw.merged !== "boolean" ||
		typeof raw.isDraft !== "boolean" || typeof raw.headRefOid !== "string" ||
		!isRecord(raw.reviews) || !Array.isArray(raw.reviews.nodes)) return invalid();
	const reviews = raw.reviews.nodes.map((review): LiveReviewState["reviews"][number] => {
		if (!isRecord(review) || typeof review.state !== "string" || !isRecord(review.author) ||
			typeof review.author.login !== "string") return invalid();
		const commit = isRecord(review.commit) && typeof review.commit.oid === "string"
			? { headSha: review.commit.oid }
			: {};
		return { login: review.author.login, state: review.state, ...commit };
	});
	return stillNeedsReview({
		state: raw.state,
		merged: raw.merged,
		isDraft: raw.isDraft,
		headSha: raw.headRefOid,
		inMergeQueue: raw.mergeQueueEntry !== null,
		reviews,
	}, requiredApprovals, type);
};
