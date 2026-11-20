
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, open, readFile, rename, stat, unlink } from "node:fs/promises";
import { whenMissing } from "../private-state";
import { basename, dirname, join } from "node:path";

import type { SessionAwaitInput, StationProps, StationRequest, StationRequestOutcome, Tend } from "tend";
import type { TicketRequest, TicketRequestOutcome } from "./filings";

import { hasMetCheckerOutage } from "../worker-diagnostics";
import { appendLedger, ledgerPath } from "../ledger";
import { agentConfigurationOf } from "../agent-configuration";
import { REVISE, REVISE_UNMOVED, revisionRequestOf } from "../revise-requests";
import { FILE_AND_SPEC, fileAndSpecOf, readBacklogItems } from "../published-items";
import type { Mailbox } from "../lanes/mailbox";
import { budgetedRunner, type RateLimitGate } from "../github-budget";
import type { GitHubLine } from "../github-service";
import { findOrCreateSession, isNotArchived, SessionGone } from "../find-or-create-session";
import { BY_TICKET_REF, stampFailuresTraced, stampTickets } from "../projects/stamp";
import { renameSession } from "../session-identity";
import { compactIfWorthIt } from "../cold-compaction";
import { continueSession, relaySaid, sessionOfProvided } from "../lane-session";
import { messageOf } from "../errors";
import { isRecord } from "../decode";
import { causeOf } from "../text";
import { COMMIT_SHA, pullAlias } from "./facts";
import type { HeadChecks } from "./head-checks";
import { answeredGone, drawUnlessGone } from "../session-gone";
import type { CheapModel } from "../cheap-model";
import { pushPrepared } from "./push";
import { squashBranch } from "./squash";
import { DEFAULT_TIMEOUT_MS, runChecked, type ManagedCommandHost, type ManagedCommandRunner } from "../managed-command";
import { workerCard, type WorkerCard, type WorkerDelegation, type WorkerSummary, type WorkerTend } from "../worker-delegation";
import { heldByChildren } from "../worker-projection";
import { databaseRestoreChips, type DatabaseWritesReader } from "../database-writes";
import { isCheckerAnswered, isLeaseAnswered } from "../lanes/parking";
import { READ_DECISIONS_ACTION } from "../decisions-guidance";
import { savedDecisionsIn } from "../reviewer-decisions";
import type { Io, Settings } from "./lanes";
import type { SideName } from "./side";
import type { Report } from "./memory";
import { waitingOf, type Session } from "../lanes/memory";
import { GitHubRateLimited, isGitHubTimeout } from "./store";
import { Refused } from "./github-calls";
import type { PrsDraw } from "./view";
import type { LeaseIo } from "./leases";
import type { PushedChanges } from "./push-notice";
import type { ReplyItem } from "./writes";
import { releaseLeaseOperation, releaseLeasesOf } from "../lease-release";

const CLIENT_REFUSAL = /\(HTTP 4(?!01|03|29)\d\d\)/;

export type PrsTend = Tend<PrsDraw, WorkerCard> & WorkerTend & ManagedCommandHost;
export type Activation = { tend: PrsTend; ctx: StationProps };

export const githubRunnersOf = (budget: { gate: RateLimitGate; now: () => number; warn: (line: string) => void; sleep: (ms: number, signal: AbortSignal | undefined) => Promise<void>; runnerFor: (tend: PrsTend) => ManagedCommandRunner }) => {
	const runners = new WeakMap<object, ManagedCommandRunner>();
	return ({ tend, ctx }: Activation): ManagedCommandRunner => {
		const runner = runners.get(tend) ?? budgetedRunner(budget.runnerFor(tend), budget);
		runners.set(tend, runner);
		return {
			run: (argv, options) => runner.run(argv, {
				...options,
				signal: options?.signal === undefined ? ctx.signal : AbortSignal.any([ctx.signal, options.signal]),
			}),
		};
	};
};

const isWorking = (state: WorkerSummary["state"]) => state === "running" || state === "pending";
type LiveSession = StationProps["sessions"][number];
const isTurnUnended = (live: LiveSession | undefined) =>
	live !== undefined && live.alive && live.conversation !== undefined && live.conversation.turnEnd === undefined &&
	live.conversation.status !== "exited" && live.conversation.status !== "failed";

export const writePrsFile = async (path: string, text: string): Promise<void> => {
	const dir = dirname(path);
	await mkdir(dir, { recursive: true });
	const staged = join(dir, `.${basename(path)}.${randomUUID()}.tmp`);
	let handle: Awaited<ReturnType<typeof open>> | null = null;
	let published = false;
	try {
		handle = await open(staged, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
		await handle.writeFile(text, "utf8");
		await handle.sync();
		await handle.close();
		handle = null;
		await rename(staged, path);
		published = true;
		const directory = await open(dir, constants.O_RDONLY | constants.O_DIRECTORY);
		try { await directory.sync(); } finally { await directory.close(); }
	} finally {
		if (handle !== null) await handle.close();
		if (!published) {
			try { await unlink(staged); }
			catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
		}
	}
};

export type PrsWorld = {
	readonly headChecks: HeadChecks;
	readonly now: () => number;
	readonly pause: (ms: number, signal: AbortSignal) => Promise<void>;
	readonly githubLine: (since: number) => GitHubLine | null;
	readonly environment: Readonly<Record<string, string | undefined>>;
	readonly gate: RateLimitGate;
	readonly githubRunnerOf: (activation: Activation) => ManagedCommandRunner;
	readonly databaseWrites: DatabaseWritesReader;
	readonly station: SideName;
	readonly stationId: string;
	readonly workersStationId: string;
	readonly backlogStationId: string;
	readonly squashCheckout: () => Promise<string>;
	readonly localRunnerOf: (tend: PrsTend) => ManagedCommandRunner;
	readonly cheapOf: (tend: PrsTend) => CheapModel;
	readonly newId: () => string;
	readonly leadMail: (activation: Activation, body: string, requestId: string) => Promise<void>;
	readonly leases: LeaseIo;
	readonly checkoutExists: (path: string) => Promise<boolean>;
	readonly reply: (pr: number, replies: readonly ReplyItem[]) => Promise<void>;
};

const SQUASH_TIMEOUT_MS = 120_000;
const WRITE_ATTEMPTS = 3;
const WRITE_PAUSES_MS = [1_000, 3_000];

const LANDED_QUERY = `query LandedWrites($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      reviews(last: 20) { nodes { author { login } body } }
      comments(last: 20) { nodes { databaseId author { login } body } }
    }
  }
}`;
type Landed = { reviews: { nodes: { author: { login: string } | null; body: string }[] }; comments: { nodes: { databaseId: number; author: { login: string } | null; body: string }[] } };
const sameText = (a: string, b: string) => a.replace(/\r\n/g, "\n").trim() === b.replace(/\r\n/g, "\n").trim();
const REVIEW_EFFECT = /<!-- [^>]*:review-effect id=[^ ]+ -->/;
const WRITE_BATCH_MS = 50;

type BatchedWrite = { number: number; field: string; input: (id: string) => string; resolve: () => void; reject: (error: unknown) => void };
const aliasOf = (index: number) => `m${index}`;
const errorsByAlias = (answer: unknown): Map<string, string[]> => {
	const errors = isRecord(answer) && Array.isArray(answer.errors) ? answer.errors.filter(isRecord) : [];
	const byAlias = new Map<string, string[]>();
	for (const error of errors) {
		const alias = Array.isArray(error.path) && typeof error.path[0] === "string" ? error.path[0] : "";
		byAlias.set(alias, [...(byAlias.get(alias) ?? []), typeof error.message === "string" ? error.message : "GitHub refused it"]);
	}
	return byAlias;
};

const answerOf = (outcome: StationRequestOutcome): TicketRequestOutcome => (outcome.state === "refused" ? { state: "refused", refusal: outcome.refusal } : { state: outcome.state });
const ticketRequestOf = (request: StationRequest): TicketRequest => ({ id: request.id, outcome: answerOf(request.outcome) });

const CARD_DRAWS_AT_ONCE = 4;

const workerCardDraws = (warn: (line: string) => void) => {
	const lastDrawn = new Map<string, string>();
	const refused = new Map<string, string>();
	let drawing = false;
	const drawOne = async (tend: PrsTend, sessionId: string, card: WorkerCard, text: string) => {
		const drawn = await drawUnlessGone(tend.sessions.await, sessionId, () => tend.sessions.draw(sessionId, card));
		if (drawn.kind === "refused") refused.set(sessionId, drawn.words);
		else refused.delete(sessionId);
		if (drawn.kind === "drawn") lastDrawn.set(sessionId, text);
		else lastDrawn.delete(sessionId);
	};
	const start = (tend: PrsTend, onBoard: ReadonlySet<string>, cards: readonly { sessionId: string; card: WorkerCard }[]) => {
		for (const id of lastDrawn.keys()) if (!onBoard.has(id)) lastDrawn.delete(id);
		for (const id of refused.keys()) if (!onBoard.has(id)) refused.delete(id);
		if (drawing) return;
		const due = cards.map((entry) => ({ ...entry, text: JSON.stringify(entry.card) })).filter((entry) => lastDrawn.get(entry.sessionId) !== entry.text);
		if (due.length === 0) return;
		drawing = true;
		let next = 0;
		const runner = async () => {
			for (let entry = due[next++]; entry !== undefined; entry = due[next++]) await drawOne(tend, entry.sessionId, entry.card, entry.text);
		};
		void Promise.all(Array.from({ length: Math.min(CARD_DRAWS_AT_ONCE, due.length) }, runner))
			.catch((error: unknown) => warn(`the worker card draws stopped: ${messageOf(error)}`))
			.finally(() => { drawing = false; });
	};
	return { refused, start };
};

export const tendIoOf = (settings: Settings, delegation: WorkerDelegation, mailbox: Mailbox<Report>, current: () => Activation, world: PrsWorld): Io => {
	const repository = `${settings.owner}/${settings.repo}`;
	const releaseLeases = releaseLeasesOf({
		book: () => world.leases.book(),
		release: (as, pr) => current().tend.actions.invoke({ as, operation: releaseLeaseOperation(world.stationId), input: { pr } }),
		warn: (line) => console.warn(`[${world.station}] ${line}`),
	});
	const archiveReleasing = async (sessionId: string): Promise<void> => {
		await releaseLeases(sessionId);
		await current().tend.sessions.archive(sessionId);
	};
	const gh = (activation: Activation, args: string[], timeoutMs?: number) => {
		return runChecked(world.githubRunnerOf(activation), ["gh", ...args], { source: world.station, ...(timeoutMs === undefined ? {} : { timeoutMs }) });
	};
	const refusedOn = (verb: string, number: number, error: unknown) => new Error(`${verb} on ${repository}#${number} refused: ${messageOf(error)}`, { cause: error });
	const graphql = async (query: string, variables: Record<string, unknown>): Promise<unknown> => {
		const args = Object.entries(variables).flatMap(([key, value]) => ["-F", `${key}=${value ?? ""}`]);
		try {
			const data = (JSON.parse(await gh(current(), ["api", "graphql", "-f", `query=${query}`, ...args])) as { data?: unknown }).data;
			harvest(data);
			return data;
		} catch (error) {
			const resting = world.gate.restingUntil();
			if (resting !== undefined) throw new GitHubRateLimited(resting);
			throw error;
		}
	};
	const nodeIds = new Map<number, string>();
	const remember = (value: unknown) => {
		if (isRecord(value) && typeof value.number === "number" && typeof value.id === "string") nodeIds.set(value.number, value.id);
	};
	const harvest = (data: unknown) => {
		const read = isRecord(data) && isRecord(data.repository) ? data.repository : {};
		for (const value of Object.values(read)) {
			remember(value);
			if (isRecord(value) && Array.isArray(value.nodes)) value.nodes.forEach(remember);
		}
	};
	const idsOf = async (numbers: readonly number[]): Promise<void> => {
		const missing = [...new Set(numbers)].filter((number) => !nodeIds.has(number));
		if (missing.length === 0) return;
		await graphql(`query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${missing.map((number) => `${pullAlias(number)}: pullRequest(number: ${number}) { number id }`).join(" ")} } }`, { owner: settings.owner, name: settings.repo });
	};
	const sendWrites = async (activation: Activation, batch: readonly BatchedWrite[]): Promise<void> => {
		try { await idsOf(batch.map((write) => write.number)); }
		catch (error) { for (const write of batch) write.reject(error); return; }
		const unknown = batch.filter((write) => !nodeIds.has(write.number));
		for (const write of unknown) write.reject(new Error(`GitHub has no pull request #${write.number} in ${repository}.`));
		const known = batch.filter((write) => nodeIds.has(write.number));
		if (known.length === 0) return;
		const query = `mutation {\n${known.map((write, index) => `  ${aliasOf(index)}: ${write.field}(input: ${write.input(nodeIds.get(write.number)!)}) { clientMutationId }`).join("\n")}\n}`;
		let result: Awaited<ReturnType<ManagedCommandRunner["run"]>>;
		try { result = await world.githubRunnerOf(activation).run(["gh", "api", "graphql", "-f", `query=${query}`], { source: "prs.writes" }); }
		catch (error) { for (const write of known) write.reject(error); return; }
		let answer: unknown = null;
		try { answer = JSON.parse(result.stdout); } catch { answer = null; }
		const refused = errorsByAlias(answer);
		const data = isRecord(answer) && isRecord(answer.data) ? answer.data : null;
		const cause = causeOf(result.stderr);
		const whole = new Error(`gh exited with status ${result.exitCode}.${cause.length === 0 ? "" : ` ${cause}`}`);
		known.forEach((write, index) => {
			const words = refused.get(aliasOf(index));
			if (words !== undefined) write.reject(new Error(`gh exited with status ${result.exitCode}. GraphQL: ${words.join(", ")} (${write.field})`));
			else if (data === null || (result.exitCode !== 0 && data[aliasOf(index)] == null)) write.reject(whole);
			else write.resolve();
		});
	};
	const waiting = new Map<Activation, BatchedWrite[]>();
	const flushSoon = async (activation: Activation): Promise<void> => {
		try { await world.pause(WRITE_BATCH_MS, activation.ctx.signal); }
		finally {
			const batch = waiting.get(activation) ?? [];
			waiting.delete(activation);
			if (activation.ctx.signal.aborted) for (const write of batch) write.reject(new Error("gh was cancelled."));
			else await sendWrites(activation, batch);
		}
	};
	const batched = (number: number, field: string, input: (id: string) => string): Promise<void> => new Promise<void>((resolve, reject) => {
		const activation = current();
		const standing = waiting.get(activation);
		if (standing !== undefined) { standing.push({ number, field, input, resolve, reject }); return; }
		waiting.set(activation, [{ number, field, input, resolve, reject }]);
		void flushSoon(activation).catch(() => {});
	});
	const landedOn = async (number: number): Promise<Landed> =>
		((await graphql(LANDED_QUERY, { owner: settings.owner, name: settings.repo, number })) as { repository: { pullRequest: Landed } }).repository.pullRequest;
	const landedOrAgain = async <T>(number: number, write: (timeoutMs: number) => Promise<T>, landed: (seen: Landed) => T | null): Promise<T> => {
		for (let attempt = 1; ; attempt += 1) {
			const timeoutMs = DEFAULT_TIMEOUT_MS * attempt;
			try { return await write(timeoutMs); }
			catch (error) {
				if (!isGitHubTimeout(error)) throw error;
				let seen: Landed;
				try { seen = await landedOn(number); }
				catch (readError) { throw new Error(`gh timed out, and whether it reached GitHub could not be read: ${messageOf(readError)}`, { cause: error }); }
				const found = landed(seen);
				if (found !== null) return found;
				if (attempt === WRITE_ATTEMPTS) throw new Error(`gh timed out ${attempt} times, the last after ${timeoutMs}ms.`, { cause: error });
				await world.pause(WRITE_PAUSES_MS[attempt - 1] ?? 0, current().ctx.signal);
			}
		}
	};
	const newestOurs = (seen: Landed, body: string) => {
		const ours = seen.comments.nodes.filter((comment) => comment.author?.login === settings.me).at(-1);
		return ours !== undefined && sameText(ours.body, body) ? ours.databaseId : null;
	};
	let squashing: Promise<unknown> = Promise.resolve();
	const sentAway = new Set<string>();
	const cardDraws = workerCardDraws((line) => console.error(`[${world.station}] ${line}`));
	const traceStamps = stampFailuresTraced((line) => console.error(`[${world.station}] ${line}`));
	const isRefusedOwnership = (error: unknown): boolean => messageOf(error).includes(" belongs to \"");
	const restoreForWork = async (tend: PrsTend, id: string): Promise<"restored" | "gone"> => {
		try { await tend.sessions.restore(id); return "restored"; }
		catch (first) {
			if (isNotArchived(first)) return "gone";
			if (isRefusedOwnership(first)) throw new Error(`Could not bring back the worker ${id}: ${messageOf(first)}`);
		}
		try { await tend.sessions.restore(id); return "restored"; }
		catch (second) { throw new Error(`Could not bring back the worker ${id}, twice: ${messageOf(second).replace(/\.$/, "")}. It stays in the archive; it is safe to retry.`); }
	};
	const restoreOrGone = async (tend: PrsTend, id: string): Promise<void> => {
		if (await restoreForWork(tend, id) === "gone") throw new SessionGone(id);
	};
	const inBackground = (tend: PrsTend, id: string, after: string, delivering: Promise<void>): void => {
		const delivered = delivering.catch((error: unknown) => console.warn(`[${world.station}] Words for the worker ${id} were not delivered after ${after}: ${messageOf(error)}`));
		void Promise.resolve(tend.manage(() => ({ result: delivered, teardown: () => {} }))).catch(() => undefined);
	};
	const onceReady = async (tend: PrsTend, session: Session, deliver: () => Promise<void>): Promise<void> => {
		const pending = delegation.preparing(tend, session.id);
		if (pending !== undefined) return inBackground(tend, session.id, "its clone came back", pending.then(deliver));
		if (session.waitingForMemory === true) return inBackground(tend, session.id, "its start was admitted", deliver());
		return deliver();
	};
	return {
		settings,
		now: world.now,
		pause: world.pause,
		githubLine: world.githubLine,
		cheap: { ask: (input) => world.cheapOf(current().tend).ask(input) },
		backlog: () => readBacklogItems(world.environment),
		tickets: {
			fileAndSpec: async (id, request) => { await current().tend.requests.open({ to: world.backlogStationId, kind: FILE_AND_SPEC, input: fileAndSpecOf(request), id }); },
			standing: async () => current().ctx.asked.filter((request) => request.to === world.backlogStationId && request.kind === FILE_AND_SPEC).map(ticketRequestOf),
			forget: async (id) => { await current().tend.requests.forget({ id }); },
		},
		revisions: {
			open: async (id, revision) => { await current().tend.requests.open({ to: world.workersStationId, kind: REVISE, input: revision, id }); },
			unmoved: async (requestId) => {
				const { tend, ctx } = current();
				const id = `unmoved-${requestId}`;
				if (!ctx.asked.some((request) => request.id === id)) await tend.requests.open({ to: world.workersStationId, kind: REVISE_UNMOVED, input: { request: requestId }, id });
			},
			standing: async () => current().ctx.asked.filter((request) => request.to === world.workersStationId && request.kind === REVISE).flatMap((request) => revisionRequestOf(request)),
			forget: async (id) => {
				const { tend } = current();
				await tend.requests.forget({ id });
				await tend.requests.forget({ id: `unmoved-${id}` }).catch(() => {});
			},
		},
		backlogStation: world.backlogStationId,
		station: world.stationId,
		fileStamp: async (path) => {
			const info = await whenMissing(stat(path), null);
			return info === null ? null : `${info.mtimeMs}:${info.size}`;
		},
		isLeaseReady: (requestId) => isLeaseAnswered(current().tend.requests, requestId),
		isCheckerAnswering: () => isCheckerAnswered(current().tend.permissions),
		hasSavedDecisionSince: async (sessionId, since) => savedDecisionsIn(await current().tend.actions.invoke({ as: sessionId, operation: READ_DECISIONS_ACTION, input: {} })).some((decision) => decision.revokedAt === null && decision.savedAt !== null && Date.parse(decision.savedAt) >= since),
		lead: { mail: (body, requestId) => world.leadMail(current(), body, requestId) },
		callers: {
			mail: async (id, body, requestId) => {
				const { tend } = current();
				if (await answeredGone(tend.sessions.await, id)) return;
				await tend.sessions.send({ id, body, delivery: "queue", when: "now", requestId });
			},
		},
		leases: world.leases,
		sessions: {
			list: async () => current().ctx.sessions,
			stamp: (onBoard, index, ticketOf) => stampTickets(current().tend.sessions, onBoard, index, world.backlogStationId, { ticketOf, parentOf: BY_TICKET_REF.parentOf }).then(traceStamps),
			rename: (sessionId, change) => renameSession(current().tend.sessions, sessionId, change),
		},
		file: {
			read: async (path) => {
				try { return await readFile(path, "utf8"); } catch { return null; }
			},
			write: writePrsFile,
			exists: world.checkoutExists,
		},
		github: {
			graphql,
			headChecks: (head, base) => world.headChecks(repository, head, base),
			head: async (number) => {
				const result = JSON.parse(await gh(current(), ["pr", "view", String(number), "--repo", repository, "--json", "headRefOid,isDraft,baseRefName"])) as { headRefOid?: unknown; isDraft?: unknown; baseRefName?: unknown };
				if (typeof result.headRefOid !== "string" || !COMMIT_SHA.test(result.headRefOid) || typeof result.isDraft !== "boolean" || typeof result.baseRefName !== "string" || result.baseRefName === "") throw new Error(`Pull request #${number} returned no current head, draft status or base.`);
				return { head: result.headRefOid, isDraft: result.isDraft, baseRef: result.baseRefName };
			},
			compare: async (base, head) => {
				const status = (await gh(current(), ["api", `repos/${repository}/compare/${base}...${head}`, "--jq", ".status"])).trim();
				if (status !== "ahead" && status !== "behind" && status !== "diverged" && status !== "identical") throw new Error(`GitHub compared ${base}...${head} as "${status}".`);
				return status;
			},
			pushed: async (base, head) => {
				const read = JSON.parse(await gh(current(), ["api", `repos/${repository}/compare/${base}...${head}`, "--jq", "{subjects: [.commits[].commit.message | split(\"\\n\")[0]], files: (.files | length), additions: ([.files[].additions] | add // 0), deletions: ([.files[].deletions] | add // 0)}"])) as Partial<PushedChanges>;
				if (!Array.isArray(read.subjects) || !read.subjects.every((subject) => typeof subject === "string") || typeof read.files !== "number" || typeof read.additions !== "number" || typeof read.deletions !== "number") throw new Error(`GitHub's compare of ${base}...${head} listed no commits and diffstat.`);
				return { subjects: read.subjects, files: read.files, additions: read.additions, deletions: read.deletions };
			},
			hasComment: async (number, marker) => {
				const listed = await gh(current(), ["api", "--paginate", `repos/${repository}/issues/${number}/comments`, "--jq", ".[] | .body | @json"]);
				return listed.split("\n").filter((line) => line !== "").some((line) => (JSON.parse(line) as string).includes(marker));
			},
			post: async (number, review, at, verdict) => {
				const body = [review.summary, ...review.findings.map((finding) => `- ${finding}`)].join("\n\n");
				const marker = body.match(REVIEW_EFFECT)?.[0];
				try {
					await landedOrAgain(number, async (timeoutMs) => { await gh(current(), ["api", "-X", "POST", `repos/${repository}/pulls/${number}/reviews`, "-f", `body=${body}`, "-f", `event=${verdict}`, "-f", `commit_id=${at}`], timeoutMs); }, (seen) => {
						const reviews = seen.reviews.nodes;
						const isThere = marker === undefined
							? reviews.filter((review) => review.author?.login === settings.me).slice(-1).some((review) => sameText(review.body, body))
							: reviews.some((review) => review.body.includes(marker));
						return isThere ? undefined : null;
					});
				}
				catch (error) {
					const refused = refusedOn("review", number, error);
					if (CLIENT_REFUSAL.test(refused.message)) throw new Refused(refused.message, { cause: error });
					throw refused;
				}
			},
			body: {
				read: async (number) => (await gh(current(), ["api", `repos/${repository}/pulls/${number}`, "--jq", ".body"])).replace(/\n$/, ""),
				set: (number, body) => batched(number, "updatePullRequest", (id) => `{ pullRequestId: ${JSON.stringify(id)}, body: ${JSON.stringify(body)} }`),
			},
			setDraft: async (number, draft) => { await gh(current(), ["pr", "ready", String(number), "--repo", repository, ...(draft ? ["--undo"] : [])]); },
			label: async (number, name, on) => { await gh(current(), on ? ["api", "-X", "POST", `repos/${repository}/issues/${number}/labels`, "-f", `labels[]=${name}`] : ["api", "-X", "DELETE", `repos/${repository}/issues/${number}/labels/${encodeURIComponent(name)}`]); },
			autoMerge: async (number, on, method) => {
				try { await batched(number, on ? "enablePullRequestAutoMerge" : "disablePullRequestAutoMerge", (id) => `{ pullRequestId: ${JSON.stringify(id)}${on && method !== null ? `, mergeMethod: ${method.toUpperCase()}` : ""} }`); }
				catch (error) { throw refusedOn("auto-merge", number, error); }
			},
			updateBranch: async (number) => {
				try { await gh(current(), ["pr", "update-branch", String(number), "--repo", repository, "--rebase"]); }
				catch (error) {
					if (/conflict/i.test(messageOf(error))) return { kind: "conflict" };
					throw refusedOn("rebase", number, error);
				}
				return { kind: "rebased" };
			},
			close: async (number) => { await gh(current(), ["pr", "close", String(number), "--repo", repository]); },
			comment: async (number, body) => {
				await landedOrAgain(number, async (timeoutMs) => { await gh(current(), ["pr", "comment", String(number), "--repo", repository, "--body", body], timeoutMs); }, (seen) => (newestOurs(seen, body) === null ? null : undefined));
			},
			reply: (number, replies) => world.reply(number, replies),
			postComment: (number, body) => landedOrAgain(number, async (timeoutMs) => {
				const id = Number((await gh(current(), ["api", "-X", "POST", `repos/${repository}/issues/${number}/comments`, "-f", `body=${body}`, "--jq", ".id"], timeoutMs)).trim());
				if (!Number.isSafeInteger(id) || id <= 0) throw new Error(`GitHub answered no id for the comment posted on #${number}.`);
				return id;
			}, (seen) => newestOurs(seen, body)),
			editComment: async (id, body) => {
				try { await gh(current(), ["api", "-X", "PATCH", `repos/${repository}/issues/comments/${id}`, "-f", `body=${body}`]); }
				catch (error) {
					if (/\b404\b|Not Found/i.test(messageOf(error))) return "gone";
					throw error;
				}
				return "edited";
			},
			deleteComment: async (id) => {
				try { await gh(current(), ["api", "-X", "DELETE", `repos/${repository}/issues/comments/${id}`]); }
				catch (error) {
					if (/\b404\b|Not Found/i.test(messageOf(error))) return "gone";
					throw error;
				}
				return "deleted";
			},
			dismissReview: async (_number, reviewId, message) => {
				await gh(current(), ["api", "graphql", "-f", "query=mutation($id: ID!, $message: String!) { dismissPullRequestReview(input: { pullRequestReviewId: $id, message: $message }) { pullRequestReview { id } } }", "-f", `id=${reviewId}`, "-f", `message=${message}`]);
			},
			requestReview: async (number, reviewers) => { await gh(current(), ["api", "-X", "POST", `repos/${repository}/pulls/${number}/requested_reviewers`, ...reviewers.flatMap((reviewer) => (reviewer.includes("/") ? ["-f", `team_reviewers[]=${reviewer.split("/")[1]}`] : ["-f", `reviewers[]=${reviewer}`]))]); },
		},
		git: {
			pushPrepared: (prepared) => pushPrepared((argv) => runChecked(world.githubRunnerOf(current()), [...argv], { source: "prs.push" }), { ...prepared, remote: `https://github.com/${repository}.git` }),
			squash: (number, target) => {
				const options = { source: "prs.squash", timeoutMs: SQUASH_TIMEOUT_MS, signal: current().ctx.signal };
				const runs = {
					local: (argv: readonly string[]) => runChecked(world.localRunnerOf(current().tend), argv, options),
					remote: (argv: readonly string[]) => runChecked(world.githubRunnerOf(current()), argv, options),
				};
				const task = squashing.then(async () => {
					const body = await gh(current(), ["pr", "view", String(number), "--repo", repository, "--json", "body", "--jq", ".body"]);
					return squashBranch(runs, await world.squashCheckout(), number, { ...target, body });
				});
				squashing = task.catch(() => {});
				return task;
			},
		},
		reviewer: {
			restart: async (session) => {
				const { tend } = current();
				if (session.offBoard === true) await restoreOrGone(tend, session.id);
				await tend.sessions.restart(session.id);
			},
			resetTo: async (checkout, branch, head) => {
				const run = (argv: readonly string[]) => runChecked(world.localRunnerOf(current().tend), argv, { source: "prs.reviewer-reset", cwd: checkout });
				await run(["git", "fetch", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`]);
				await run(["git", "checkout", "--force", "-B", branch, head]);
			},
		},
		fileReport: (session, report) => mailbox.file(session.id, report),
		toWorkers: async (session) => {
			const { tend, ctx } = current();
			const send = async () => {
				await tend.sessions.move(session.id, world.workersStationId);
				sentAway.add(session.id);
				return "sent" as const;
			};
			try { return await send() }
			catch (refusal) {
				if (ctx.sessions.some((entry) => entry.id === session.id)) throw refusal;
				try { if (await restoreForWork(tend, session.id) === "gone") return "gone" as const }
				catch { return "gone" as const }
				await delegation.preparing(tend, session.id);
				return send();
			}
		},
		transcriptOf: async (session) => {
			const { items } = await current().tend.sessions.transcript({ id: session.id });
			return items.flatMap((row) => {
				const words = row.item.parts.flatMap((part) => (part.kind === "text" ? [part.text] : [])).join("\n").trim();
				return words === "" ? [] : [`${row.item.role}: ${words}`];
			}).join("\n\n");
		},
		metCheckerOutage: async (session) => hasMetCheckerOutage(await current().tend.sessions.transcript({ id: session.id })),
		roster: async (step) => {
			const { tend: reconciling, ctx } = current();
			const projection = await step("the worker reconcile", () => delegation.reconcile(reconciling, ctx));
			const warnings = databaseRestoreChips(await step("the database writes read", () => world.databaseWrites.list()));
			const { tend } = current();
			const listed = new Set(ctx.sessions.map((session) => session.id));
			for (const id of sentAway) if (!listed.has(id)) sentAway.delete(id);
			const onBoard = new Set([...listed].filter((id) => !sentAway.has(id)));
			const cards = projection.workers.flatMap((worker) => {
				if (worker.sessionId === null || !onBoard.has(worker.sessionId)) return [];
				const card = workerCard(worker);
				const warning = warnings.get(worker.sessionId);
				return [{ sessionId: worker.sessionId, card: { ...card, chips: [...(card.chips ?? []), ...(warning === undefined ? [] : [warning])] } }];
			});
			const refusedCards = new Map(cardDraws.refused);
			cardDraws.start(tend, onBoard, cards);
			const sessionsById = new Map(ctx.sessions.map((session) => [session.id, session]));
			const held = heldByChildren(projection.workers, (id) => {
				const at = sessionsById.get(id)?.lastActiveAt;
				return at === undefined ? undefined : Date.parse(at);
			});
			return projection.workers.flatMap((worker): Session[] => {
				if (worker.sessionId === null || worker.state === "departed") return [];
				const startedAt = worker.createdAt === undefined ? 0 : Date.parse(worker.createdAt);
				if (worker.state === "archived") return [{ id: worker.sessionId, running: false, alive: false, offBoard: true, heldBy: null, checkout: "", startedAt, lastActiveAt: startedAt }];
				const checkout = worker.workspace !== undefined && "cwd" in worker.workspace ? worker.workspace.cwd : "";
				const live = sessionsById.get(worker.sessionId);
				const heldBy = held.get(worker.sessionId);
				return [{ id: worker.sessionId, running: isWorking(worker.state) || isTurnUnended(live) || heldBy !== undefined, heldBy: heldBy ?? null, checkout, startedAt, lastActiveAt: live?.lastActiveAt === undefined ? startedAt : Date.parse(live.lastActiveAt), ...(live?.inputRevision === undefined ? {} : { inputRevision: live.inputRevision }), ...(live?.lastPromptAt === undefined ? {} : { lastPromptAt: Date.parse(live.lastPromptAt) }), ...(worker.lastError === undefined ? {} : { error: worker.lastError }), ...(refusedCards.has(worker.sessionId) ? { cardRefused: refusedCards.get(worker.sessionId) } : {}), ...(live?.conversation?.turnEnd === undefined ? {} : { turnEnd: live.conversation.turnEnd }), ...(live?.conversation?.waitingForAgent === undefined ? {} : waitingOf(live.alive, live.conversation.waitingForAgent)), ...(live?.conversation?.waitingForMemory === undefined ? {} : { waitingForMemory: true }) }];
			});
		},
		workers: {
			findOrCreate: async (remembered, { goal, branch, refs = [], model, thinkingLevel, checkout }) => {
				const { tend, ctx } = current();
				const delegate = async () => {
					const worker = await delegation.delegate(tend, ctx, {
						role: "background",
						goal,
						origin: { kind: "station", stationId: world.stationId, goal: goal.split("\n")[0] ?? goal },
						workspace: checkout === undefined || checkout === "" ? { mode: "isolated", repository: settings.workspaceRepo, branch } : { mode: "attached", cwd: checkout },
						...(refs.length === 0 ? {} : { refs }),
						...(model === undefined ? {} : { model }),
						...(thinkingLevel === undefined ? {} : { thinkingLevel }),
					});
					return { id: worker.sessionId };
				};
				const sessions = { await: (input: SessionAwaitInput) => tend.sessions.await(input), restore: (id: string) => restoreOrGone(tend, id) };
				const provided = await findOrCreateSession(sessions, remembered?.id ?? null, delegate, { isKept: true });
				return sessionOfProvided(provided, remembered, world.now());
			},
			send: async (session, body, tags, requestId) => {
				const { tend } = current();
				if (session.offBoard === true) await restoreOrGone(tend, session.id);
				await onceReady(tend, session, () => continueSession(tend.sessions, session, body, tags, `${world.station}-${requestId}`));
			},
			relay: async (session, said) => {
				const { tend, ctx } = current();
				if (session.offBoard === true) await restoreOrGone(tend, session.id);
				const isAlive = session.offBoard !== true && ctx.sessions.some((entry) => entry.id === session.id && entry.alive);
				const requestId = `${world.station}-${world.newId()}`;
				await onceReady(tend, session, () => relaySaid(tend.sessions, { id: session.id, isAlive }, said, requestId));
			},
			stop: (session) => archiveReleasing(session.id),
			abort: (session) => current().tend.sessions.abort(session.id),
			compact: (session) => {
				const { tend, ctx } = current();
				return compactIfWorthIt(tend.sessions, session.id, ctx.sessions.find((entry) => entry.id === session.id), ctx.fallback);
			},
			retire: (session) => archiveReleasing(session.id),
		},
		reports: { take: (session) => mailbox.take(session.id), peek: (session) => mailbox.peek(session.id), ack: (id) => mailbox.ack(id) },
		ledger: { append: (record) => appendLedger(ledgerPath(world.environment, world.station), record) },
		configuration: () => agentConfigurationOf(current().ctx),
		warn: (line) => console.warn(`[${world.station}] ${line}`),
		log: (line) => console.log(`[${world.station}] ${line}`),
	};
};
