import { isRecord } from "../lib/decode";
import { runChecked, type ManagedCommandRunner } from "../lib/managed-command";
import { exactHeadPushAt } from "./pull-request-diagnosis";
import type { PrWorkAction } from "./pr-work-rules";

type PrWorkActionInput = {
	repository: string;
	pr: number;
	headSha: string;
	action: PrWorkAction;
};

const parsed = (text: string, what: string): unknown => {
	try {
		return JSON.parse(text) as unknown;
	} catch {
		throw new Error(`GitHub returned invalid ${what}.`);
	}
};

const currentHead = async (
	runner: ManagedCommandRunner,
	input: Pick<PrWorkActionInput, "repository" | "pr">,
): Promise<string> => {
	const value = parsed(
		await runChecked(runner, [
			"gh",
			"pr",
			"view",
			String(input.pr),
			"--repo",
			input.repository,
			"--json",
			"headRefOid",
		]),
		"pull request head",
	);
	if (!isRecord(value) || typeof value.headRefOid !== "string") {
		throw new Error("GitHub returned invalid pull request head.");
	}
	return value.headRefOid;
};

const flattenedPages = (value: unknown, what: string): unknown[] => {
	if (!Array.isArray(value)) throw new Error(`GitHub returned invalid ${what}.`);
	return value.flatMap((page) => (Array.isArray(page) ? page : []));
};

const commentAlreadyExists = async (
	runner: ManagedCommandRunner,
	input: PrWorkActionInput & { action: Extract<PrWorkAction, { kind: "comment" }> },
): Promise<boolean> => {
	const pushedAt = await exactHeadPushAt(runner, input.repository, input.pr, input.headSha);
	if (pushedAt === undefined) {
		throw new Error(`GitHub did not expose an exact push event for PR #${input.pr} at ${input.headSha}.`);
	}
	const value = parsed(
		await runChecked(runner, [
			"gh",
			"api",
			"--paginate",
			"--slurp",
			`repos/${input.repository}/issues/${input.pr}/comments?per_page=100`,
		]),
		"pull request comments",
	);
	return flattenedPages(value, "pull request comments").some(
		(comment) =>
			isRecord(comment) &&
			typeof comment.body === "string" &&
			comment.body.trim() === input.action.body &&
			typeof comment.created_at === "string" &&
			Date.parse(comment.created_at) >= Date.parse(pushedAt),
	);
};

const outstandingReviewers = async (
	runner: ManagedCommandRunner,
	input: PrWorkActionInput & { action: Extract<PrWorkAction, { kind: "request-review" }> },
): Promise<string[]> => {
	const value = parsed(
		await runChecked(runner, [
			"gh",
			"api",
			`repos/${input.repository}/pulls/${input.pr}/requested_reviewers`,
		]),
		"requested reviewers",
	);
	if (!isRecord(value) || !Array.isArray(value.users)) {
		throw new Error("GitHub returned invalid requested reviewers.");
	}
	const requested = new Set(
		value.users.flatMap((user) =>
			isRecord(user) && typeof user.login === "string" ? [user.login.toLowerCase()] : [],
		),
	);
	return input.action.reviewers.filter((reviewer) => !requested.has(reviewer.toLowerCase()));
};

/** Execute one fixed GitHub mutation with a current-head guard and a
 * read-before-write idempotency check. */
export const performPrWorkAction = async (
	runner: ManagedCommandRunner,
	input: PrWorkActionInput,
): Promise<void> => {
	const head = await currentHead(runner, input);
	if (head.toLowerCase() !== input.headSha.toLowerCase()) {
		throw new Error(`PR #${input.pr} moved from ${input.headSha} to ${head}; refusing a stale action.`);
	}
	if (input.action.kind === "comment") {
		if (await commentAlreadyExists(runner, { ...input, action: input.action })) return;
		await runChecked(runner, [
			"gh",
			"api",
			"--method",
			"POST",
			`repos/${input.repository}/issues/${input.pr}/comments`,
			"--raw-field",
			`body=${input.action.body}`,
		]);
		return;
	}
	const reviewers = await outstandingReviewers(runner, { ...input, action: input.action });
	if (reviewers.length === 0) return;
	await runChecked(runner, [
		"gh",
		"api",
		"--method",
		"POST",
		`repos/${input.repository}/pulls/${input.pr}/requested_reviewers`,
		...reviewers.flatMap((reviewer) => ["--raw-field", `reviewers[]=${reviewer}`]),
	]);
};
