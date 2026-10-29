
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import type { SessionAwaitInput, StationProps, StationRequest, StationRequestOutcome, Tend } from "tend";
import type { TicketRequest, TicketRequestOutcome } from "./filings";

import { hasMetCheckerOutage } from "./lib/worker-diagnostics";
import { appendLedger, ledgerPath } from "./lib/ledger";
import { agentConfigurationOf } from "./lib/agent-configuration";
import { REVISE, REVISE_UNMOVED, revisionRequestOf } from "./lib/revise-requests";
import { FILE_AND_SPEC, fileAndSpecOf, readBacklogItems } from "./lib/published-items";
import type { Mailbox } from "./lib/lanes/mailbox";
import { budgetedRunner, type RateLimitGate } from "./lib/github-budget";
import { findOrCreateSession, isNotArchived, SessionGone } from "./lib/find-or-create-session";
import { BY_TICKET_REF, stampFailuresTraced, stampTickets } from "./lib/projects/stamp";
import { compactIfWorthIt } from "./lib/cold-compaction";
import { continueSession, relaySaid, sessionOfProvided } from "./lib/lane-session";
import { messageOf } from "./lib/errors";
import { drawUnlessGone } from "./lib/session-gone";
import type { CheapModel } from "./lib/cheap-model";
import { pushPrepared } from "./push";
import { squashBranch } from "./squash";
import { runChecked, type ManagedCommandHost, type ManagedCommandRunner } from "./lib/managed-command";
import { workerCard, type WorkerCard, type WorkerDelegation, type WorkerSummary, type WorkerTend } from "./lib/worker-delegation";
import { heldByChildren } from "./lib/worker-projection";
import { databaseRestoreChips, type DatabaseWritesReader } from "./lib/database-writes";
import { isCheckerAnswered, isLeaseAnswered } from "./lib/lanes/parking";
import type { Io, Settings } from "./lanes";
import type { Report } from "./memory";
import { GitHubRateLimited } from "./store";
import { Refused } from "./github-calls";
import type { PrsDraw } from "./view";
import type { LeaseIo } from "./leases";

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
const isGone = (state: WorkerSummary["state"]) => state === "archived" || state === "departed";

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
	readonly now: () => number;
	readonly pause: (ms: number, signal: AbortSignal) => Promise<void>;
	readonly environment: Readonly<Record<string, string | undefined>>;
	readonly gate: RateLimitGate;
	readonly githubRunnerOf: (activation: Activation) => ManagedCommandRunner;
	readonly databaseWrites: DatabaseWritesReader;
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
};

const SQUASH_TIMEOUT_MS = 120_000;

const answerOf = (outcome: StationRequestOutcome): TicketRequestOutcome => (outcome.state === "refused" ? { state: "refused", refusal: outcome.refusal } : { state: outcome.state });
const ticketRequestOf = (request: StationRequest): TicketRequest => ({ id: request.id, outcome: answerOf(request.outcome) });

export const tendIoOf = (settings: Settings, delegation: WorkerDelegation, mailbox: Mailbox<Report>, current: () => Activation, world: PrsWorld): Io => {
	const repository = `${settings.owner}/${settings.repo}`;
	const gh = (activation: Activation, args: string[]) => {
		return runChecked(world.githubRunnerOf(activation), ["gh", ...args], { source: "prs" });
	};
	const refusedOn = (verb: string, number: number, error: unknown) => new Error(`${verb} on ${repository}#${number} refused: ${messageOf(error)}`, { cause: error });
	let squashing: Promise<unknown> = Promise.resolve();
	const sentAway = new Set<string>();
	const traceStamps = stampFailuresTraced((line) => console.error(`[prs] ${line}`));
	const restoreForWork = async (tend: PrsTend, id: string): Promise<"restored" | "gone"> => {
		try { await tend.sessions.restore(id); return "restored"; }
		catch (first) { if (isNotArchived(first)) return "gone"; }
		try { await tend.sessions.restore(id); return "restored"; }
		catch (second) { throw new Error(`Could not bring back the worker ${id}, twice: ${messageOf(second).replace(/\.$/, "")}. It stays in the archive; it is safe to retry.`); }
	};
	const restoreOrGone = async (tend: PrsTend, id: string): Promise<void> => {
		if (await restoreForWork(tend, id) === "gone") throw new SessionGone(id);
	};
	const onceReady = async (tend: PrsTend, id: string, deliver: () => Promise<void>): Promise<void> => {
		const pending = delegation.preparing(tend, id);
		if (pending === undefined) return deliver();
		const delivered = pending.then(deliver).catch((error: unknown) => console.warn(`[prs] Words for the worker ${id} were not delivered after its clone came back: ${messageOf(error)}`));
		void Promise.resolve(tend.manage(() => ({ result: delivered, teardown: () => {} }))).catch(() => undefined);
	};
	return {
		settings,
		now: world.now,
		pause: world.pause,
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
		isLeaseReady: (requestId) => isLeaseAnswered(current().tend.requests, requestId),
		isCheckerAnswering: () => isCheckerAnswered(current().tend.permissions),
		lead: { mail: (body, requestId) => world.leadMail(current(), body, requestId) },
		leases: world.leases,
		sessions: {
			list: async () => current().ctx.sessions,
			stamp: (onBoard, index, ticketOf) => stampTickets(current().tend.sessions, onBoard, index, world.backlogStationId, { ticketOf, parentOf: BY_TICKET_REF.parentOf }).then(traceStamps),
		},
		file: {
			read: async (path) => {
				try { return await readFile(path, "utf8"); } catch { return null; }
			},
			write: writePrsFile,
			exists: world.checkoutExists,
		},
		github: {
			graphql: async (query, variables) => {
				const args = Object.entries(variables).flatMap(([key, value]) => ["-F", `${key}=${value ?? ""}`]);
				try {
					return (JSON.parse(await gh(current(), ["api", "graphql", "-f", `query=${query}`, ...args])) as { data?: unknown }).data;
				} catch (error) {
					const resting = world.gate.restingUntil();
					if (resting !== undefined) throw new GitHubRateLimited(resting);
					throw error;
				}
			},
			head: async (number) => {
				const result = JSON.parse(await gh(current(), ["pr", "view", String(number), "--repo", repository, "--json", "headRefOid,isDraft,baseRefName"])) as { headRefOid?: unknown; isDraft?: unknown; baseRefName?: unknown };
				if (typeof result.headRefOid !== "string" || !/^[a-f0-9]{40}$/.test(result.headRefOid) || typeof result.isDraft !== "boolean" || typeof result.baseRefName !== "string" || result.baseRefName === "") throw new Error(`Pull request #${number} returned no current head, draft status or base.`);
				return { head: result.headRefOid, isDraft: result.isDraft, baseRef: result.baseRefName };
			},
			compare: async (base, head) => {
				const status = (await gh(current(), ["api", `repos/${repository}/compare/${base}...${head}`, "--jq", ".status"])).trim();
				if (status !== "ahead" && status !== "behind" && status !== "diverged" && status !== "identical") throw new Error(`GitHub compared ${base}...${head} as "${status}".`);
				return status;
			},
			hasComment: async (number, marker) => {
				const listed = await gh(current(), ["api", "--paginate", `repos/${repository}/issues/${number}/comments`, "--jq", ".[] | .body | @json"]);
				return listed.split("\n").filter((line) => line !== "").some((line) => (JSON.parse(line) as string).includes(marker));
			},
			post: async (number, review, at, verdict) => {
				const body = [review.summary, ...review.findings.map((finding) => `- ${finding}`)].join("\n\n");
				try { await gh(current(), ["api", "-X", "POST", `repos/${repository}/pulls/${number}/reviews`, "-f", `body=${body}`, "-f", `event=${verdict}`, "-f", `commit_id=${at}`]); }
				catch (error) {
					const refused = refusedOn("review", number, error);
					if (CLIENT_REFUSAL.test(refused.message)) throw new Refused(refused.message, { cause: error });
					throw refused;
				}
			},
			body: {
				read: async (number) => (await gh(current(), ["api", `repos/${repository}/pulls/${number}`, "--jq", ".body"])).replace(/\n$/, ""),
				set: async (number, body) => { await gh(current(), ["api", "-X", "PATCH", `repos/${repository}/pulls/${number}`, "-f", `body=${body}`]); },
			},
			setDraft: async (number, draft) => { await gh(current(), ["pr", "ready", String(number), "--repo", repository, ...(draft ? ["--undo"] : [])]); },
			autoMerge: async (number, on, method) => {
				try { await gh(current(), ["pr", "merge", String(number), "--repo", repository, on ? "--auto" : "--disable-auto", ...(on && method !== null ? [`--${method}`] : [])]); }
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
			comment: async (number, body) => { await gh(current(), ["pr", "comment", String(number), "--repo", repository, "--body", body]); },
			postComment: async (number, body) => {
				const id = Number((await gh(current(), ["api", "-X", "POST", `repos/${repository}/issues/${number}/comments`, "-f", `body=${body}`, "--jq", ".id"])).trim());
				if (!Number.isSafeInteger(id) || id <= 0) throw new Error(`GitHub answered no id for the comment posted on #${number}.`);
				return id;
			},
			editComment: async (id, body) => {
				try { await gh(current(), ["api", "-X", "PATCH", `repos/${repository}/issues/comments/${id}`, "-f", `body=${body}`]); }
				catch (error) {
					if (/\b404\b|Not Found/i.test(messageOf(error))) return "gone";
					throw error;
				}
				return "edited";
			},
			dismissReview: async (_number, reviewId, message) => {
				await gh(current(), ["api", "graphql", "-f", "query=mutation($id: ID!, $message: String!) { dismissPullRequestReview(input: { pullRequestReviewId: $id, message: $message }) { pullRequestReview { id } } }", "-f", `id=${reviewId}`, "-f", `message=${message}`]);
			},
			requestReview: async (number, reviewers) => { await gh(current(), ["api", "-X", "POST", `repos/${repository}/pulls/${number}/requested_reviewers`, ...reviewers.flatMap((reviewer) => (reviewer.includes("/") ? ["-f", `team_reviewers[]=${reviewer.split("/")[1]}`] : ["-f", `reviewers[]=${reviewer}`]))]); },
		},
		git: {
			pushPrepared: (prepared) => pushPrepared((argv) => runChecked(world.githubRunnerOf(current()), [...argv], { source: "prs.push" }), prepared),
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
		roster: async () => {
			const { tend: reconciling, ctx } = current();
			const projection = await delegation.reconcile(reconciling, ctx);
			const warnings = databaseRestoreChips(await world.databaseWrites.list());
			const { tend } = current();
			const listed = new Set(ctx.sessions.map((session) => session.id));
			for (const id of sentAway) if (!listed.has(id)) sentAway.delete(id);
			const onBoard = new Set([...listed].filter((id) => !sentAway.has(id)));
			const refusedCards = new Map<string, string>();
			for (const worker of projection.workers) {
				if (worker.sessionId !== null && onBoard.has(worker.sessionId)) {
					const sessionId = worker.sessionId;
					const card = workerCard(worker);
					const warning = warnings.get(sessionId);
					const drawn = await drawUnlessGone(tend.sessions.await, sessionId, () => tend.sessions.draw(sessionId, { ...card, chips: [...(card.chips ?? []), ...(warning === undefined ? [] : [warning])] }));
					if (drawn.kind === "refused") refusedCards.set(sessionId, drawn.words);
				}
			}
			const sessionsById = new Map(ctx.sessions.map((session) => [session.id, session]));
			const held = heldByChildren(projection.workers, (id) => {
				const at = sessionsById.get(id)?.lastActiveAt;
				return at === undefined ? undefined : Date.parse(at);
			});
			return projection.workers.flatMap((worker) => {
				if (worker.sessionId === null || isGone(worker.state)) return [];
				const startedAt = worker.createdAt === undefined ? 0 : Date.parse(worker.createdAt);
				const checkout = worker.workspace !== undefined && "cwd" in worker.workspace ? worker.workspace.cwd : "";
				const live = sessionsById.get(worker.sessionId);
				const heldBy = held.get(worker.sessionId);
				return [{ id: worker.sessionId, running: isWorking(worker.state) || heldBy !== undefined, heldBy: heldBy ?? null, checkout, startedAt, lastActiveAt: live?.lastActiveAt === undefined ? startedAt : Date.parse(live.lastActiveAt), ...(live?.inputRevision === undefined ? {} : { inputRevision: live.inputRevision }), ...(live?.lastPromptAt === undefined ? {} : { lastPromptAt: Date.parse(live.lastPromptAt) }), ...(worker.lastError === undefined ? {} : { error: worker.lastError }), ...(refusedCards.has(worker.sessionId) ? { cardRefused: refusedCards.get(worker.sessionId) } : {}), ...(live?.conversation?.turnEnd === undefined ? {} : { turnEnd: live.conversation.turnEnd }), ...(live?.conversation?.waitingForAgent === undefined ? {} : { waitingForAgent: true }), ...(live?.conversation?.waitingForMemory === undefined ? {} : { waitingForMemory: true }) }];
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
				await onceReady(tend, session.id, () => continueSession(tend.sessions, session, body, tags, `prs-${requestId}`));
			},
			relay: async (session, said) => {
				const { tend, ctx } = current();
				if (session.offBoard === true) await restoreOrGone(tend, session.id);
				const isAlive = session.offBoard !== true && ctx.sessions.some((entry) => entry.id === session.id && entry.alive);
				const requestId = `prs-${world.newId()}`;
				await onceReady(tend, session.id, () => relaySaid(tend.sessions, { id: session.id, isAlive }, said, requestId));
			},
			stop: (session) => current().tend.sessions.archive(session.id),
			abort: (session) => current().tend.sessions.abort(session.id),
			compact: (session) => {
				const { tend, ctx } = current();
				return compactIfWorthIt(tend.sessions, session.id, ctx.sessions.find((entry) => entry.id === session.id), ctx.fallback);
			},
			retire: (session) => current().tend.sessions.archive(session.id),
		},
		reports: { take: (session) => mailbox.take(session.id), peek: (session) => mailbox.peek(session.id), ack: (id) => mailbox.ack(id) },
		ledger: { append: (record) => appendLedger(ledgerPath(world.environment, "prs"), record) },
		configuration: () => agentConfigurationOf(current().ctx),
		warn: (line) => console.warn(`[prs] ${line}`),
	};
};
