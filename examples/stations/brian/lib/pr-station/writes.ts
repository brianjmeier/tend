import { createHash } from "node:crypto";
import { extname, isAbsolute, join, normalize } from "node:path";

import type { DroppedBy } from "./auto-merge-drops";
import type { ManagedCommandRunner } from "../managed-command";
import { decisionNaming, type SavedDecision } from "../reviewer-decisions";
import { sourceNaming, sourceWords, wordsSourceOf, type ReviewerSource } from "../reviewer-requests";
import { isResolveAsk } from "./facts";
import { BODY_FOLDER, type BodyFiles } from "./pr-body-files";
import { shellCommandRefusal } from "../shell-command-text";
import { count, field, githubCalls, graphqlArgv, isUnanswered, list, Refused, text, type Repository } from "./github-calls";

const SOURCE = "prs.writes";
const THREAD_PAGE = 100;

export const WRITE_ACTIONS = ["edit", "openBody", "saveBody", "reply", "resolve", "reviewPr", "comment", "merge", "closePr", "reopen", "requestReview", "dismiss", "attach", "resolveCodeRabbit"] as const;
export const VERDICTS = ["approve", "comment", "request-changes"] as const;
export const PENDING_MOVES = ["submit", "discard"] as const;
export const MERGE_METHODS = ["squash", "merge", "rebase"] as const;
export const ATTACH_TO = ["comment", "body"] as const;
const IMAGES = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"] as const;
const VIDEOS = [".mp4", ".mov", ".webm"] as const;
const kindOf = (file: string): "image" | "video" | null => {
	const extension = extname(file).toLowerCase();
	if ((IMAGES as readonly string[]).includes(extension)) return "image";
	if ((VIDEOS as readonly string[]).includes(extension)) return "video";
	return null;
};

type Verdict = (typeof VERDICTS)[number];
type MergeMethod = (typeof MERGE_METHODS)[number];
type Target = { repo?: string; pr: number };

export type BodyInput = Target;
export type EditInput = Target & { title?: string; body?: string; base?: string; draft?: boolean };
export type ReplyItem = { threadId?: string; commentId?: number; body: string; resolve?: boolean };
export type ReplyInput = Target & { replies: readonly ReplyItem[] };
export type ResolveInput = Target & { threads: readonly string[]; resolved?: boolean };
export type ReviewInput = Target & { verdict?: string; body?: string; comments?: readonly { path: string; line: number; body: string }[]; pending?: string };
export type CommentInput = Target & { body: string };
export type MergeInput = Target & { method?: string; auto?: boolean };
export type CloseInput = Target & { comment?: string };
export type RequestReviewInput = Target & { reviewers: readonly string[] };
export type DismissInput = Target & { reviewId: number; message: string };
export type AttachInput = Target & { files: readonly string[]; to: string; caption?: string };

const EVENT: Readonly<Record<Verdict, string>> = { approve: "APPROVE", comment: "COMMENT", "request-changes": "REQUEST_CHANGES" };
const VERDICT_WORD: Readonly<Record<Verdict, string>> = { approve: "approved", comment: "commented", "request-changes": "requested changes" };
const PENDING_BLOCKS = /pending review/i;

const FACTS = `query PrFacts($owner: String!, $name: String!, $number: Int!) { viewer { login } repository(owner: $owner, name: $name) { pullRequest(number: $number) {
	id number title body state isDraft url baseRefName headRefName headRefOid author { login } autoMergeRequest { enabledAt mergeMethod } reviewDecision
	reviews(states: [PENDING], first: 20) { nodes { databaseId author { login } } }
} } }`;

const THREADS = `query PrThreads($owner: String!, $name: String!, $number: Int!, $after: String) { repository(owner: $owner, name: $name) { pullRequest(number: $number) {
	reviewThreads(first: ${THREAD_PAGE}, after: $after) { pageInfo { hasNextPage endCursor } nodes { id isResolved comments(first: ${THREAD_PAGE}) { nodes { databaseId } } } }
} } }`;

const LAST_REPLY = "query LastReply($thread: ID!) { node(id: $thread) { ... on PullRequestReviewThread { comments(last: 1) { nodes { url viewerDidAuthor body } } } } }";
const REPLY_ATTEMPTS = 3;
export const RESOLVE_CODERABBIT = "@coderabbitai resolve";
const RESOLVE_ASKS = `query ResolveAsks($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { pullRequest(number: $number) {
	headRefOid comments(last: 100) { nodes { body createdAt viewerDidAuthor url } }
} } }`;
const sameText = (a: string, b: string) => a.replace(/\r\n/g, "\n").trim() === b.replace(/\r\n/g, "\n").trim();
const RESOLVE = "mutation ResolveThread($thread: ID!) { resolveReviewThread(input: { threadId: $thread }) { thread { id isResolved } } }";
const UNRESOLVE = "mutation UnresolveThread($thread: ID!) { unresolveReviewThread(input: { threadId: $thread }) { thread { id isResolved } } }";

type Facts = { viewer: string; author: string; body: string; head: string; headSha: string; pending: number[]; autoMergeMethod: MergeMethod | null; now: Now };
type Now = { state: string; draft: boolean; title: string; base: string; autoMerge: string | null; reviewDecision: string; url: string };

const nowOf = (pr: unknown): Now => ({
	state: text(field(pr, "state")) ?? "UNKNOWN",
	draft: field(pr, "isDraft") === true,
	title: text(field(pr, "title")) ?? "",
	base: text(field(pr, "baseRefName")) ?? "",
	autoMerge: field(pr, "autoMergeRequest") === null || field(pr, "autoMergeRequest") === undefined ? null : `on (${(text(field(pr, "autoMergeRequest", "mergeMethod")) ?? "").toLowerCase()})`,
	reviewDecision: (text(field(pr, "reviewDecision")) ?? "none yet").toLowerCase().replace(/_/g, " "),
	url: text(field(pr, "url")) ?? "",
});

const pendingSentence = (pr: number): string =>
	`Your pending review on #${pr} holds this reply back: GitHub takes no single reply while you have a review in progress. Finish it with actions.fixers.reviewPr({ pr: ${pr}, pending: "submit" }), or drop it with pending: "discard", then reply again.`;

const notOnPr = (pr: number, named: string): string =>
	`#${pr} has ${named}. actions.fixers.view({ pr: ${pr}, include: ["threads"] }) lists its threadIds and commentIds.`;

const isOneOf = <T extends string>(values: readonly T[], value: string): value is T => (values as readonly string[]).includes(value);

const oneOf = <T extends string>(values: readonly T[], value: string, name: string): T => {
	if (!isOneOf(values, value)) throw new Refused(`${name} ${JSON.stringify(value)} is not one of: ${values.join(", ")}.`);
	return value;
};

export const TRUNCATION_NOTICE = "[Showing lines";
const BODY_TOOLS = (pr: number) => `actions.fixers.openBody({ pr: ${pr} }) writes the whole description to a file in your checkout; edit that file, then actions.fixers.saveBody({ pr: ${pr} }) writes it back`;
const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");
type OpenedBody = { sha256: string; text: string };
const openedOf = (saved: string | null): OpenedBody | null => {
	if (saved === null) return null;
	const value: unknown = JSON.parse(saved);
	const hash = text(field(value, "sha256"));
	const body = text(field(value, "text"));
	return hash === null || body === null ? null : { sha256: hash, text: body };
};

const blank = (value: string | undefined): boolean => value === undefined || value.trim() === "";

const whole = (value: number | undefined, name: string): void => {
	if (value !== undefined && !(Number.isSafeInteger(value) && value > 0)) throw new Refused(`${name} must be a whole number above 0; ${JSON.stringify(value)} is not.`);
};

/** Called before an edit GitHub answers by turning auto merge off, while it is still on. */
export type DroppingAutoMerge = (repo: string, pr: number, by: DroppedBy, method: MergeMethod) => Promise<void>;

export type GateOf = (repo: string, pr: number, head: string) => Promise<string | null>;
/** Records a write that took a PR out of draft, merged it or requested its reviewers, for the feed that names who caused it. */
export type Wrote = (repo: string, pr: number, what: string) => Promise<void>;
/** Brian's standing sources of reviewers on a PR: his ladder answer naming them, and his reviewer rule. */
export type ReviewerSourcesOf = (repo: string, pr: number) => Promise<readonly ReviewerSource[]>;
export type RequestedBy = { kind: "user" } | { kind: "agent"; sessionId: string; callsign: string };
/** The saved Safety decisions the calling session reads through Safety's decisions action. */
export type DecisionsOf = (sessionId: string) => Promise<readonly SavedDecision[]>;
/** The head the station last read for a PR and when it was pushed; null when the station has not read it. */
export type HeadPush = { head: string; pushedAt: number };
export type HeadPushOf = (repo: string, pr: number) => Promise<HeadPush | null>;
export const prWrites = ({ runner, repository, managed, droppingAutoMerge, gateOf, reviewerSourcesOf, headPushOf, decisionsOf, now, bodies, wrote }: { runner: ManagedCommandRunner; repository: string; managed: readonly string[]; droppingAutoMerge: DroppingAutoMerge; gateOf: GateOf; reviewerSourcesOf: ReviewerSourcesOf; headPushOf: HeadPushOf; decisionsOf: DecisionsOf; now: () => number; bodies: BodyFiles; wrote: Wrote }) => {
	const reading = githubCalls({ runner, repository, managed, source: SOURCE, kind: "read" });
	const writing = githubCalls({ runner, repository, managed, source: SOURCE, kind: "write" });
	const { repositoryOf } = writing;
	const about = (repo: Repository, pr: number) => `pull request #${pr} in ${repo.full}`;

	const factsOf = async (repo: Repository, pr: number): Promise<Facts> => {
		const answer = await reading.json(graphqlArgv(FACTS, { owner: repo.owner, name: repo.name }, { number: pr }), about(repo, pr));
		const read = field(answer, "data", "repository", "pullRequest");
		if (read === null || read === undefined) throw reading.plainly(new Error("Could not resolve to a PullRequest"), about(repo, pr));
		const viewer = text(field(answer, "data", "viewer", "login")) ?? "";
		return {
			viewer,
			author: text(field(read, "author", "login")) ?? "",
			body: text(field(read, "body")) ?? "",
			head: text(field(read, "headRefName")) ?? "",
			headSha: text(field(read, "headRefOid")) ?? "",
			pending: list(field(read, "reviews", "nodes")).filter((review) => text(field(review, "author", "login")) === viewer).map((review) => count(field(review, "databaseId"))),
			autoMergeMethod: MERGE_METHODS.find((method) => method === text(field(read, "autoMergeRequest", "mergeMethod"))?.toLowerCase()) ?? null,
			now: nowOf(read),
		};
	};

	const ownOnly = (facts: Facts, pr: number, what: string): void => {
		if (facts.author !== facts.viewer) throw new Refused(`${what} changes only your own PRs: #${pr} is by ${facts.author}, and gh is signed in as ${facts.viewer}. Leave it to its author; actions.fixers.comment says something on it.`);
	};

	const settled = async (repo: Repository, pr: number) => (await factsOf(repo, pr)).now;

	const edit = async (input: EditInput) => {
		const repo = repositoryOf(input.repo);
		const fields = (["title", "body", "base"] as const).filter((name) => input[name] !== undefined);
		if (fields.length === 0 && input.draft === undefined) throw new Refused("edit needs at least one of title, body, base or draft; it was given none.");
		if (input.body?.includes(TRUNCATION_NOTICE) === true) throw new Refused(`edit refused this body: it holds the notice "${TRUNCATION_NOTICE} …" that marks a cut read, so writing it would delete the rest of #${input.pr}'s description. Nothing was changed. To change a description, ${BODY_TOOLS(input.pr)}.`);
		const unexpanded = input.body === undefined ? null : shellCommandRefusal(`edit refused this body for #${input.pr}: it`, input.body);
		if (unexpanded !== null) throw new Refused(`${unexpanded} Nothing was changed.`);
		const facts = await factsOf(repo, input.pr);
		ownOnly(facts, input.pr, "edit");
		const gated = input.draft === false ? await gateOf(repo.full, input.pr, facts.headSha) : null;
		if (gated !== null) throw new Refused(gated);
		const drops: DroppedBy[] = [...(input.draft === true && !facts.now.draft ? ["draft" as const] : []), ...(input.base !== undefined && input.base !== facts.now.base ? ["base" as const] : [])];
		const [by] = drops;
		if (by !== undefined && facts.autoMergeMethod !== null) await droppingAutoMerge(repo.full, input.pr, by, facts.autoMergeMethod);
		if (fields.length > 0) await writing.call(["gh", "api", "-X", "PATCH", `repos/${repo.full}/pulls/${input.pr}`, ...fields.flatMap((name) => ["-f", `${name}=${input[name]}`])], about(repo, input.pr));
		if (input.draft !== undefined) await writing.call(["gh", "pr", "ready", String(input.pr), "--repo", repo.full, ...(input.draft ? ["--undo"] : [])], about(repo, input.pr));
		if (input.draft !== undefined) await wrote(repo.full, input.pr, input.draft ? "draft" : "ready");
		const changed = [...fields, ...(input.draft === undefined ? [] : ["draft"])];
		return { repo: repo.full, pr: input.pr, done: `Changed ${changed.join(", ")} on #${input.pr}.`, changed, now: await settled(repo, input.pr) };
	};

	const bodyPathsOf = (checkout: string | null, repo: Repository, pr: number) => {
		if (checkout === null) throw new Refused(`You stand in no checkout, so there is nowhere to put #${pr}'s description. openBody and saveBody work from a Worker's checkout; to change a title, base or draft, actions.fixers.edit needs none.`);
		const base = join(checkout, BODY_FOLDER, `${repo.owner}-${repo.name}-${pr}`);
		return { body: `${base}.md`, opened: `${base}.opened.json`, mine: `${base}.mine.md`, github: `${base}.github.md` };
	};

	const openBody = async (input: BodyInput, checkout: string | null) => {
		const repo = repositoryOf(input.repo);
		const paths = bodyPathsOf(checkout, repo, input.pr);
		const facts = await factsOf(repo, input.pr);
		ownOnly(facts, input.pr, "openBody");
		await bodies.write(paths.body, facts.body);
		await bodies.write(paths.opened, JSON.stringify({ sha256: sha256(facts.body), text: facts.body } satisfies OpenedBody));
		return { repo: repo.full, pr: input.pr, path: paths.body, bytes: Buffer.byteLength(facts.body), done: `Wrote #${input.pr}'s whole description to ${paths.body}. Edit that file, then call actions.fixers.saveBody({ pr: ${input.pr} }).` };
	};

	const saveBody = async (input: BodyInput, checkout: string | null) => {
		const repo = repositoryOf(input.repo);
		const paths = bodyPathsOf(checkout, repo, input.pr);
		const again = `Call actions.fixers.openBody({ pr: ${input.pr} }) to write GitHub's description to ${paths.body} afresh.`;
		const opened = openedOf(await bodies.read(paths.opened));
		const edited = await bodies.read(paths.body);
		if (opened === null || edited === null) throw new Refused(`saveBody found no description opened for #${input.pr} at ${paths.body}. ${again}`);
		if (edited.trim() === "") throw new Refused(`saveBody refused ${paths.body}: it is empty, and saving it would erase #${input.pr}'s description. Nothing was changed. ${again}`);
		if (edited.includes(TRUNCATION_NOTICE)) throw new Refused(`saveBody refused ${paths.body}: it holds the notice "${TRUNCATION_NOTICE} …" that marks a cut read, so saving it would delete the rest of #${input.pr}'s description. Nothing was changed. ${again}`);
		const unexpanded = shellCommandRefusal(`saveBody refused ${paths.body}: it`, edited);
		if (unexpanded !== null) throw new Refused(`${unexpanded} Nothing was changed.`);
		const facts = await factsOf(repo, input.pr);
		ownOnly(facts, input.pr, "saveBody");
		if (sha256(facts.body) !== opened.sha256) {
			await bodies.write(paths.mine, edited);
			await bodies.write(paths.github, facts.body);
			throw new Refused(`#${input.pr}'s description changed on GitHub since openBody, so saveBody wrote nothing. Your edit is in ${paths.mine}; GitHub's description now is in ${paths.github}. Call actions.fixers.openBody({ pr: ${input.pr} }), carry your changes from ${paths.mine} into ${paths.body}, then call saveBody again.`);
		}
		if (edited !== facts.body) await writing.call(["gh", "api", "-X", "PATCH", `repos/${repo.full}/pulls/${input.pr}`, "-f", `body=${edited}`], about(repo, input.pr));
		await bodies.remove(paths.body);
		await bodies.remove(paths.opened);
		return { repo: repo.full, pr: input.pr, done: edited === facts.body ? `#${input.pr}'s description was unchanged; nothing was written.` : `Saved #${input.pr}'s description from ${paths.body}, ${Buffer.byteLength(edited)} bytes.`, now: await settled(repo, input.pr) };
	};

	const threadsOf = async (repo: Repository, pr: number) => {
		const threads = new Map<string, { firstComment: number }>();
		const comments = new Map<number, string>();
		let after: string | undefined;
		for (;;) {
			const answer = await reading.json(graphqlArgv(THREADS, { owner: repo.owner, name: repo.name, after }, { number: pr }), `the review threads of ${about(repo, pr)}`);
			const connection = field(answer, "data", "repository", "pullRequest", "reviewThreads");
			for (const thread of list(field(connection, "nodes"))) {
				const id = text(field(thread, "id")) ?? "";
				const ids = list(field(thread, "comments", "nodes")).map((comment) => count(field(comment, "databaseId")));
				threads.set(id, { firstComment: ids[0] ?? 0 });
				for (const comment of ids) comments.set(comment, id);
			}
			const cursor = text(field(connection, "pageInfo", "endCursor"));
			if (field(connection, "pageInfo", "hasNextPage") !== true || cursor === null) return { threads, comments };
			after = cursor;
		}
	};

	const setResolved = async (repo: Repository, pr: number, thread: string, resolved: boolean) => {
		await writing.json(graphqlArgv(resolved ? RESOLVE : UNRESOLVE, { thread }, {}), `thread ${thread} on ${about(repo, pr)}`);
	};

	const failure = (error: unknown, what: string): string => writing.plainly(error, what).message;

	const landedReply = async (thread: string, body: string, what: string): Promise<unknown> => {
		const last = list(field(await reading.json(graphqlArgv(LAST_REPLY, { thread }, {}), what), "data", "node", "comments", "nodes")).at(-1);
		return field(last, "viewerDidAuthor") === true && sameText(text(field(last, "body")) ?? "", body) ? { html_url: text(field(last, "url")) ?? "" } : null;
	};

	const replied = async (repo: Repository, pr: number, thread: string, comment: number, body: string, what: string): Promise<unknown> => {
		const refused = (said: string) => (PENDING_BLOCKS.test(said) ? new Refused(pendingSentence(pr)) : writing.plainly(new Error(said), what));
		for (let attempt = 1; ; attempt += 1) {
			const result = await writing.run(["gh", "api", "-X", "POST", `repos/${repo.full}/pulls/${pr}/comments/${comment}/replies`, "-f", `body=${body}`]);
			const said = result instanceof Error ? result.message : result.exitCode === 0 ? null : `${result.stderr}\n${result.stdout}`;
			if (said === null && !(result instanceof Error)) {
				try { return JSON.parse(result.stdout); }
				catch { return {}; }
			}
			if (said === null || !isUnanswered(said)) throw refused(said ?? "");
			const landed = await landedReply(thread, body, what);
			if (landed !== null) return landed;
			if (attempt === REPLY_ATTEMPTS) throw new Refused(`GitHub did not answer ${attempt} times for ${what}, and it is not on the thread, so it is safe to call again.`);
		}
	};

	const reply = async (input: ReplyInput) => {
		const repo = repositoryOf(input.repo);
		if (input.replies.length === 0) throw new Refused("reply needs at least one item in replies.");
		const facts = await factsOf(repo, input.pr);
		if (facts.pending.length > 0) throw new Refused(pendingSentence(input.pr));
		for (const item of input.replies) whole(item.commentId, "commentId");
		const { threads, comments } = await threadsOf(repo, input.pr);
		const results = [];
		for (const item of input.replies) {
			const to = item.threadId === undefined ? { commentId: item.commentId } : { threadId: item.threadId };
			const threadId = item.threadId ?? (item.commentId === undefined ? undefined : comments.get(item.commentId));
			const thread = threadId === undefined ? undefined : threads.get(threadId);
			if (item.threadId === undefined && item.commentId === undefined) {
				results.push({ ...to, ok: false, why: "Each reply needs threadId or commentId; this one has neither." });
				continue;
			}
			if (blank(item.body)) {
				results.push({ ...to, ok: false, why: "This reply's body is empty; nothing was posted." });
				continue;
			}
			if (threadId === undefined || thread === undefined) {
				const named = item.threadId === undefined ? `no review comment ${item.commentId}` : `no review thread ${item.threadId}`;
				results.push({ ...to, ok: false, why: notOnPr(input.pr, named) });
				continue;
			}
			const what = `the reply on ${about(repo, input.pr)}`;
			try {
				const posted = await replied(repo, input.pr, threadId, thread.firstComment, item.body, what);
				if (item.resolve === true) await setResolved(repo, input.pr, threadId, true);
				results.push({ ...to, ...(item.threadId === undefined ? { threadId } : {}), ok: true, posted: text(field(posted, "html_url")) ?? "", ...(item.resolve === true ? { resolved: true } : {}) });
			} catch (error) {
				results.push({ ...to, ok: false, why: failure(error, what) });
			}
		}
		const posted = results.filter((result) => result.ok).length;
		return { repo: repo.full, pr: input.pr, done: `Posted ${posted} of ${results.length} replies on #${input.pr}.`, results, now: facts.now };
	};

	const resolve = async (input: ResolveInput) => {
		const repo = repositoryOf(input.repo);
		if (input.threads.length === 0) throw new Refused("resolve needs at least one threadId in threads.");
		const resolved = input.resolved ?? true;
		const { threads } = await threadsOf(repo, input.pr);
		const results = [];
		for (const thread of input.threads) {
			if (!threads.has(thread)) {
				results.push({ threadId: thread, ok: false, why: notOnPr(input.pr, `no review thread ${thread}`) });
				continue;
			}
			try {
				await setResolved(repo, input.pr, thread, resolved);
				results.push({ threadId: thread, ok: true });
			} catch (error) {
				results.push({ threadId: thread, ok: false, why: failure(error, `thread ${thread} on ${about(repo, input.pr)}`) });
			}
		}
		const done = results.filter((result) => result.ok).length;
		return { repo: repo.full, pr: input.pr, done: `${resolved ? "Resolved" : "Unresolved"} ${done} of ${results.length} threads on #${input.pr}.`, results, now: await settled(repo, input.pr) };
	};

	const refuseSelfVerdict = (facts: Facts, pr: number, verdict: Verdict): void => {
		if (verdict === "comment" || facts.author !== facts.viewer) return;
		throw new Refused(`GitHub does not let you ${verdict === "approve" ? "approve" : "request changes on"} your own pull request, and #${pr} is yours, so you cannot ${verdict === "approve" ? "approve your own pull request" : "request changes on it"}. Use verdict "comment", or ask someone with actions.fixers.requestReview.`);
	};

	const reviewPr = async (input: ReviewInput) => {
		const repo = repositoryOf(input.repo);
		const facts = await factsOf(repo, input.pr);
		const what = `the review on ${about(repo, input.pr)}`;
		if (input.pending !== undefined) {
			const move = oneOf(PENDING_MOVES, input.pending, "pending");
			const id = facts.pending[0];
			if (id === undefined) throw new Refused(`You have no pending review on #${input.pr}, so there is nothing to ${move}.`);
			if (move === "discard") {
				await writing.call(["gh", "api", "-X", "DELETE", `repos/${repo.full}/pulls/${input.pr}/reviews/${id}`], what);
				return { repo: repo.full, pr: input.pr, done: `Your pending review on #${input.pr} is discarded; its comments are gone.`, now: facts.now };
			}
			const verdict = oneOf(VERDICTS, input.verdict ?? "comment", "verdict");
			refuseSelfVerdict(facts, input.pr, verdict);
			await writing.call(["gh", "api", "-X", "POST", `repos/${repo.full}/pulls/${input.pr}/reviews/${id}/events`, "-f", `event=${EVENT[verdict]}`, ...(input.body === undefined ? [] : ["-f", `body=${input.body}`])], what);
			return { repo: repo.full, pr: input.pr, done: `Your pending review on #${input.pr} is submitted: ${VERDICT_WORD[verdict]}.`, now: await settled(repo, input.pr) };
		}
		if (input.verdict === undefined) throw new Refused("reviewPr needs verdict (approve, comment or request-changes), or pending (submit or discard).");
		const verdict = oneOf(VERDICTS, input.verdict, "verdict");
		refuseSelfVerdict(facts, input.pr, verdict);
		const comments = input.comments ?? [];
		for (const comment of comments) whole(comment.line, "line");
		if (verdict !== "approve" && blank(input.body) && comments.length === 0) throw new Refused(`A ${verdict} review needs a body or line comments saying what to change.`);
		await writing.call([
			"gh", "api", "-X", "POST", `repos/${repo.full}/pulls/${input.pr}/reviews`, "-f", `event=${EVENT[verdict]}`,
			...(input.body === undefined ? [] : ["-f", `body=${input.body}`]),
			...comments.flatMap((comment) => ["-f", `comments[][path]=${comment.path}`, "-F", `comments[][line]=${comment.line}`, "-f", `comments[][body]=${comment.body}`]),
		], what);
		return { repo: repo.full, pr: input.pr, done: `Reviewed #${input.pr}: ${VERDICT_WORD[verdict]}${comments.length === 0 ? "" : `, with ${comments.length} line comments`}.`, now: await settled(repo, input.pr) };
	};

	const comment = async (input: CommentInput) => {
		const repo = repositoryOf(input.repo);
		if (blank(input.body)) throw new Refused("comment needs a body; it was empty.");
		const posted = await writing.json(["gh", "api", "-X", "POST", `repos/${repo.full}/issues/${input.pr}/comments`, "-f", `body=${input.body}`], about(repo, input.pr));
		return { repo: repo.full, pr: input.pr, done: `Commented on #${input.pr}.`, posted: text(field(posted, "html_url")) ?? "", now: await settled(repo, input.pr) };
	};

	const resolveAsksOf = async (repo: Repository, pr: number) => {
		const read = field(await reading.json(graphqlArgv(RESOLVE_ASKS, { owner: repo.owner, name: repo.name }, { number: pr }), about(repo, pr)), "data", "repository", "pullRequest");
		const asks = list(field(read, "comments", "nodes")).filter((node) => isResolveAsk(text(field(node, "body")) ?? ""));
		return { head: text(field(read, "headRefOid")) ?? "", asks: asks.map((node) => ({ at: Date.parse(text(field(node, "createdAt")) ?? ""), mine: field(node, "viewerDidAuthor") === true, url: text(field(node, "url")) ?? "" })) };
	};

	const resolveCodeRabbit = async (input: Target) => {
		const repo = repositoryOf(input.repo);
		const what = `the ${RESOLVE_CODERABBIT} comment on ${about(repo, input.pr)}`;
		const before = await resolveAsksOf(repo, input.pr);
		const known = await headPushOf(repo.full, input.pr);
		const short = before.head.slice(0, 7);
		if (known !== null && known.head === before.head && before.asks.some((ask) => ask.at >= known.pushedAt)) {
			return { repo: repo.full, pr: input.pr, done: `#${input.pr}: CodeRabbit was already asked at ${short}; nothing was posted.`, posted: null, now: await settled(repo, input.pr) };
		}
		const asked = `Asked CodeRabbit to resolve its threads on #${input.pr} at ${short}.`;
		const mine = new Set(before.asks.filter((ask) => ask.mine).map((ask) => ask.url));
		for (let attempt = 1; ; attempt += 1) {
			const result = await writing.run(["gh", "api", "-X", "POST", `repos/${repo.full}/issues/${input.pr}/comments`, "-f", `body=${RESOLVE_CODERABBIT}`]);
			const said = result instanceof Error ? result.message : result.exitCode === 0 ? null : `${result.stderr}\n${result.stdout}`;
			if (said === null && !(result instanceof Error)) {
				const posted = writing.parsed(result.stdout, what);
				return { repo: repo.full, pr: input.pr, done: asked, posted: text(field(posted, "html_url")) ?? "", now: await settled(repo, input.pr) };
			}
			if (said === null || !isUnanswered(said)) throw writing.plainly(new Error(said ?? ""), what);
			const landed = (await resolveAsksOf(repo, input.pr)).asks.find((ask) => ask.mine && !mine.has(ask.url));
			if (landed !== undefined) return { repo: repo.full, pr: input.pr, done: asked, posted: landed.url, now: await settled(repo, input.pr) };
			if (attempt === REPLY_ATTEMPTS) throw new Refused(`GitHub did not answer ${attempt} times for ${what}, and it is not on the pull request, so it is safe to call again.`);
		}
	};

	const mergeWhatOf = (auto: boolean | undefined, method: MergeMethod): string => {
		if (auto === undefined) return `merged (${method})`;
		return auto ? `auto-merge on (${method})` : "auto-merge off";
	};
	const merge = async (input: MergeInput) => {
		const repo = repositoryOf(input.repo);
		const method: MergeMethod = oneOf(MERGE_METHODS, input.method ?? "squash", "method");
		const facts = await factsOf(repo, input.pr);
		ownOnly(facts, input.pr, "merge");
		const gated = input.auto === false ? null : await gateOf(repo.full, input.pr, facts.headSha);
		if (gated !== null) throw new Refused(gated);
		const mode = input.auto === undefined ? [] : [input.auto ? "--auto" : "--disable-auto"];
		const argv = input.auto === false ? ["gh", "pr", "merge", String(input.pr), "--repo", repo.full, "--disable-auto"] : ["gh", "pr", "merge", String(input.pr), "--repo", repo.full, `--${method}`, ...mode];
		await writing.call(argv, about(repo, input.pr));
		await wrote(repo.full, input.pr, mergeWhatOf(input.auto, method));
		const done = input.auto === undefined ? `Merged #${input.pr} (${method}).` : input.auto ? `#${input.pr}: auto-merge is on (${method}); GitHub merges it once its checks and reviews pass.` : `#${input.pr}: auto-merge is off.`;
		return { repo: repo.full, pr: input.pr, done, now: await settled(repo, input.pr) };
	};

	const closePr = async (input: CloseInput) => {
		const repo = repositoryOf(input.repo);
		const facts = await factsOf(repo, input.pr);
		ownOnly(facts, input.pr, "closePr");
		await writing.call(["gh", "pr", "close", String(input.pr), "--repo", repo.full, ...(blank(input.comment) ? [] : ["--comment", input.comment!])], about(repo, input.pr));
		return { repo: repo.full, pr: input.pr, done: `Closed #${input.pr} without merging${blank(input.comment) ? "" : ", with your comment"}; actions.fixers.reopen opens it again.`, now: await settled(repo, input.pr) };
	};

	const reopen = async (input: Target) => {
		const repo = repositoryOf(input.repo);
		const facts = await factsOf(repo, input.pr);
		ownOnly(facts, input.pr, "reopen");
		await writing.call(["gh", "pr", "reopen", String(input.pr), "--repo", repo.full], about(repo, input.pr));
		return { repo: repo.full, pr: input.pr, done: `Reopened #${input.pr}.`, now: await settled(repo, input.pr) };
	};

	const sourceOf = async (repo: Repository, pr: number, reviewers: readonly string[], by: RequestedBy, checked: string | null): Promise<ReviewerSource> => {
		if (by.kind === "user") return { kind: "press" };
		return sourceNaming(await reviewerSourcesOf(repo.full, pr), reviewers) ?? wordsSourceOf(checked) ?? decisionNaming(await decisionsOf(by.sessionId), { pr, logins: reviewers, callsign: by.callsign, now: now() }) ?? { kind: "agent", callsign: by.callsign };
	};

	const requestReview = async (input: RequestReviewInput, by: RequestedBy, checked: string | null) => {
		const repo = repositoryOf(input.repo);
		const reviewers = input.reviewers.map((reviewer) => reviewer.trim().replace(/^@/, "")).filter((reviewer) => reviewer !== "");
		if (reviewers.length === 0) throw new Refused("requestReview needs at least one GitHub login in reviewers.");
		const source = await sourceOf(repo, input.pr, reviewers, by, checked);
		const fields = reviewers.flatMap((reviewer) => (reviewer.includes("/") ? ["-f", `team_reviewers[]=${reviewer.split("/")[1]}`] : ["-f", `reviewers[]=${reviewer}`]));
		await writing.call(["gh", "api", "-X", "POST", `repos/${repo.full}/pulls/${input.pr}/requested_reviewers`, ...fields], about(repo, input.pr));
		await wrote(repo.full, input.pr, `review requested from ${reviewers.join(", ")}`);
		return { repo: repo.full, pr: input.pr, done: `Asked ${reviewers.join(", ")} to review #${input.pr}.`, source: sourceWords(source), now: await settled(repo, input.pr) };
	};

	const dismiss = async (input: DismissInput) => {
		whole(input.reviewId, "reviewId");
		if (blank(input.message)) throw new Refused("dismiss needs a message saying why the review is dismissed; GitHub shows it on the pull request.");
		const repo = repositoryOf(input.repo);
		await writing.call(["gh", "api", "-X", "PUT", `repos/${repo.full}/pulls/${input.pr}/reviews/${input.reviewId}/dismissals`, "-f", `message=${input.message}`, "-f", "event=DISMISS"], `review ${input.reviewId} on ${about(repo, input.pr)}`);
		return { repo: repo.full, pr: input.pr, done: `Dismissed review ${input.reviewId} on #${input.pr}.`, now: await settled(repo, input.pr) };
	};

	const attach = async (input: AttachInput, checkout: string | null) => {
		const to = oneOf(ATTACH_TO, input.to, "to");
		if (input.files.length === 0) throw new Refused("attach needs at least one path in files.");
		const outside = input.files.filter((file) => isAbsolute(file) || normalize(file).split(/[\\/]/).includes(".."));
		if (outside.length > 0) throw new Refused(`attach reads files only inside your workspace, given relative to it; ${outside.join(", ")} is not. Pass a path like shots/after.png.`);
		const unknown = input.files.filter((file) => kindOf(file) === null);
		if (unknown.length > 0) throw new Refused(`attach uploads images (${IMAGES.join(", ")}) and videos (${VIDEOS.join(", ")}); ${unknown.join(", ")} is neither. Nothing was uploaded.`);
		if (checkout === null) throw new Refused(`You stand in no checkout, so attach has no workspace to read ${input.files.join(", ")} from. Call it from a Worker's checkout.`);
		const repo = repositoryOf(input.repo);
		await factsOf(repo, input.pr);
		const title = blank(input.caption) ? [] : ["--title", input.caption!];
		const unprintable = input.files.filter((file) => /[\n\r\0]/.test(file));
		if (unprintable.length > 0) throw new Refused("attach takes file names without line breaks or NUL; rename the file and attach it again. Nothing was uploaded.");
		const resolved = await writing.run(["realpath", "--", checkout, ...input.files.map((file) => join(checkout, normalize(file)))]);
		if (resolved instanceof Error || resolved.exitCode !== 0) throw new Refused(`attach could not find ${input.files.join(", ")} in your workspace, so nothing was uploaded.`);
		const lines = resolved.stdout.replace(/\n$/, "").split("\n");
		if (lines.length !== input.files.length + 1) throw new Refused(`attach could not resolve ${input.files.join(", ")} one path each, so nothing was uploaded.`);
		const [root, ...real] = lines;
		const escaped = input.files.filter((_, at) => real[at] === undefined || !real[at]!.startsWith(`${root}/`));
		if (escaped.length > 0) throw new Refused(`attach reads files only inside your workspace; ${escaped.join(", ")} leads outside it, through a link. Copy the file into your workspace and attach the copy.`);
		const argv = ["gh", "attach", "--repo", repo.full, "--json", ...title, String(input.pr), ...real];
		const result = await writing.run(argv);
		if (result instanceof Error) throw writing.plainly(result, about(repo, input.pr));
		if (result.exitCode !== 0) throw new Refused(`gh attach could not upload ${input.files.join(", ")} to #${input.pr}, so nothing was attached: ${(result.stderr.trim() || result.stdout.trim()) || `it exited ${result.exitCode}`}`);
		const urls = list(field(writing.parsed(result.stdout, about(repo, input.pr)), "files")).map((uploaded) => text(field(uploaded, "url")) ?? "");
		if (urls.length !== input.files.length || urls.includes("")) throw new Refused(`gh attach answered ${urls.length} links for ${input.files.length} files on #${input.pr}; read its answer before linking: ${result.stdout.trim()}`);
		const files = input.files.map((file, at) => ({ file, url: urls[at]! }));
		const markdown = files.map(({ file, url }) => `${kindOf(file) === "image" ? "!" : ""}[${blank(input.caption) ? file : input.caption}](${url})`).join("\n");
		const next = to === "comment" ? `post markdown with actions.fixers.comment({ pr: ${input.pr}, body })` : `put markdown in the description: ${BODY_TOOLS(input.pr)}`;
		return { repo: repo.full, pr: input.pr, files, markdown, done: `Uploaded ${input.files.join(", ")} to #${input.pr}; nothing was posted. Now ${next}.` };
	};

	const guarded = <I extends Target, O>(act: (input: I) => Promise<O>) => writing.guarded(async (input: I): Promise<O> => {
		whole(input.pr, "pr");
		return act(input);
	});
	return {
		edit: guarded(edit),
		openBody: (input: BodyInput, checkout: string | null) => guarded((target: BodyInput) => openBody(target, checkout))(input),
		saveBody: (input: BodyInput, checkout: string | null) => guarded((target: BodyInput) => saveBody(target, checkout))(input),
		reply: guarded(reply), resolve: guarded(resolve), reviewPr: guarded(reviewPr), comment: guarded(comment), merge: guarded(merge),
		closePr: guarded(closePr), reopen: guarded(reopen), requestReview: (input: RequestReviewInput, by: RequestedBy, checked: string | null) => guarded((target: RequestReviewInput) => requestReview(target, by, checked))(input), dismiss: guarded(dismiss),
		attach: (input: AttachInput, checkout: string | null) => guarded((target: AttachInput) => attach(target, checkout))(input), resolveCodeRabbit: guarded(resolveCodeRabbit),
	};
};

export type PrWrites = ReturnType<typeof prWrites>;
