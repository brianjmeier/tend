import { isRecord } from "../lib/durable-file";
import type { ManagedCommandRunner } from "../lib/managed-command";

const REREVIEW_RE = /\bre-?review\b|\brereview\b|\banother round\b|\breview again\b/i;

type ReReviewAcknowledgment = {
	surface: "issue" | "review";
	commentId: number;
};

export type FreshReReview = {
	at: string;
	acknowledgment?: ReReviewAcknowledgment;
};

export const isReReviewComment = (body: string, devLogin: string): boolean => {
	const escaped = devLogin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return new RegExp(`@${escaped}\\b`, "i").test(body) && REREVIEW_RE.test(body);
};

const readJson = async (runner: ManagedCommandRunner, path: string): Promise<unknown[]> => {
	const result = await runner.run(["gh", "api", path], {
		source: "prs.re-review-signals.read",
	});
	if (result.exitCode !== 0) throw new Error(result.stderr.trim() || `gh exited with status ${result.exitCode}`);
	const parsed: unknown = JSON.parse(result.stdout);
	if (!Array.isArray(parsed)) throw new Error("GitHub returned invalid re-review activity.");
	return parsed;
};

const later = (left: FreshReReview | null, right: FreshReReview | null): FreshReReview | null => {
	if (left === null) return right;
	if (right === null) return left;
	return Date.parse(right.at) > Date.parse(left.at) ? right : left;
};

export const readFreshReReview = async (
	runner: ManagedCommandRunner,
	input: {
		repository: string;
		pr: number;
		author: string;
		devLogin: string;
		requestedReviewers: readonly string[];
		since: string;
		after: string;
	},
): Promise<FreshReReview | null> => {
	const after = Date.parse(input.after);
	let latest: FreshReReview | null = null;
	if (input.requestedReviewers.some((login) => login.toLowerCase() === input.devLogin.toLowerCase())) {
		const timeline = await readJson(
			runner,
			`repos/${input.repository}/issues/${input.pr}/timeline?per_page=100`,
		);
		for (const event of timeline) {
			if (!isRecord(event) || event.event !== "review_requested" || typeof event.created_at !== "string" ||
				!isRecord(event.requested_reviewer) || typeof event.requested_reviewer.login !== "string" ||
				event.requested_reviewer.login.toLowerCase() !== input.devLogin.toLowerCase() ||
				Date.parse(event.created_at) <= after) continue;
			latest = later(latest, { at: event.created_at });
		}
	}

	const allowed = new Set([input.author.toLowerCase(), input.devLogin.toLowerCase()]);
	for (const surface of ["issue", "review"] as const) {
		const path = surface === "issue"
			? `repos/${input.repository}/issues/${input.pr}/comments?per_page=100&since=${encodeURIComponent(input.since)}`
			: `repos/${input.repository}/pulls/${input.pr}/comments?per_page=100&since=${encodeURIComponent(input.since)}`;
		for (const comment of await readJson(runner, path)) {
			if (!isRecord(comment) || typeof comment.id !== "number" || typeof comment.body !== "string" ||
				typeof comment.created_at !== "string" || !isRecord(comment.user) ||
				typeof comment.user.login !== "string" || !allowed.has(comment.user.login.toLowerCase()) ||
				Date.parse(comment.created_at) <= after || !isReReviewComment(comment.body, input.devLogin)) continue;
			latest = later(latest, {
				at: comment.created_at,
				acknowledgment: { surface, commentId: comment.id },
			});
		}
	}
	return latest;
};

export const acknowledgeReReview = async (
	runner: ManagedCommandRunner,
	repository: string,
	acknowledgment: ReReviewAcknowledgment,
): Promise<void> => {
	const path = acknowledgment.surface === "issue"
		? `repos/${repository}/issues/comments/${acknowledgment.commentId}/reactions`
		: `repos/${repository}/pulls/comments/${acknowledgment.commentId}/reactions`;
	const result = await runner.run(
		["gh", "api", "-X", "POST", path, "-f", "content=eyes"],
		{ source: "prs.re-review-signals.acknowledge" },
	);
	if (result.exitCode !== 0) throw new Error(result.stderr.trim() || `gh exited with status ${result.exitCode}`);
};
