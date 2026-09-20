// io.ts — Io from Tend's seams: `gh` under the shared budget, the worker delegation, the sessions API, the mailbox and the ledger. Every activation brings a fresh `ctx`, so the Io reads the latest through `current`, never the one it was built with. Imports lanes, view, mailbox, store.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import type { ContextProps, Tend } from "tend";

import { appendLedger, ledgerPath } from "./lib/ledger";
import { budgetedRunner, sharedRateLimitGate } from "./lib/github-budget";
import { findOrCreateSession } from "./lib/find-or-create-session";
import { createManagedCommandRunner, runChecked, type ManagedCommandHost, type ManagedCommandRunner } from "./lib/managed-command";
import { promptSessionContinuation, sendSessionContinuation } from "./lib/session-continuation";
import type { WorkerCard, WorkerDelegation, WorkerSummary, WorkerTend } from "./lib/worker-delegation";
import { managedRepositoryOf } from "./lib/prs-settings";
import type { Io, Settings } from "./lanes";
import type { Mailbox } from "./mailbox";
import { GitHubRateLimited } from "./store";
import type { PrsDraw } from "./view";

export type PrsTend = Tend<PrsDraw, WorkerCard> & WorkerTend & ManagedCommandHost;
/** The activation the Io reads through: the daemon's `tend` and the sessions as of now. */
export type Activation = { tend: PrsTend; ctx: ContextProps };

const isWorking = (state: WorkerSummary["state"]) => state === "running" || state === "pending";
const isGone = (state: WorkerSummary["state"]) => state === "archived" || state === "departed";

/** The daemon's sessions as the delegation reads them. */
export const workerContext = (ctx: ContextProps) => ({ sessions: ctx.sessions.map((session) => ({ id: session.id, displayName: session.displayName, alive: session.alive, ...(session.conversation === undefined ? {} : { conversation: session.conversation }) })) });

export const tendIoOf = (settings: Settings, delegation: WorkerDelegation, mailbox: Mailbox, current: () => Activation): Io => {
	const repository = `${settings.owner}/${settings.repo}`;
	const runners = new WeakMap<object, ManagedCommandRunner>();
	const gh = (tend: PrsTend, args: string[]) => {
		const runner = runners.get(tend) ?? budgetedRunner(createManagedCommandRunner(tend));
		runners.set(tend, runner);
		return runChecked(runner, ["gh", ...args], { source: "prs" });
	};
	return {
		settings,
		now: () => Date.now(),
		file: {
			read: async (path) => {
				try { return await readFile(path, "utf8"); } catch { return null; }
			},
			write: async (path, text) => {
				await mkdir(dirname(path), { recursive: true });
				await writeFile(path, text);
			},
		},
		github: {
			graphql: async (query, variables) => {
				const args = Object.entries(variables).flatMap(([key, value]) => ["-F", `${key}=${value ?? ""}`]);
				try {
					return (JSON.parse(await gh(current().tend, ["api", "graphql", "-f", `query=${query}`, ...args])) as { data?: unknown }).data;
				} catch (error) {
					const resting = sharedRateLimitGate().restingUntil();
					if (resting !== undefined) throw new GitHubRateLimited(resting);
					throw error;
				}
			},
			post: async (number, review, at, verdict) => {
				const body = [review.summary, ...review.findings.map((finding) => `- ${finding}`)].join("\n\n");
				await gh(current().tend, ["api", "-X", "POST", `repos/${repository}/pulls/${number}/reviews`, "-f", `body=${body}`, "-f", `event=${verdict}`, "-f", `commit_id=${at}`]);
			},
			// No merge-method flag: with a merge queue the queue decides, and `--rebase --auto` is refused.
			setDraft: async (number, draft) => { await gh(current().tend, ["pr", "ready", String(number), "--repo", repository, ...(draft ? ["--undo"] : [])]); },
			autoMerge: async (number, on) => { await gh(current().tend, ["pr", "merge", String(number), "--repo", repository, on ? "--auto" : "--disable-auto"]); },
			comment: async (number, body) => { await gh(current().tend, ["pr", "comment", String(number), "--repo", repository, "--body", body]); },
		},
		roster: async () => {
			const { tend, ctx } = current();
			const projection = await delegation.reconcile(tend, workerContext(ctx));
			const activeAt = new Map(ctx.sessions.map((session) => [session.id, session.lastActiveAt === undefined ? undefined : Date.parse(session.lastActiveAt)]));
			return projection.workers.flatMap((worker) => {
				if (worker.sessionId === null || isGone(worker.state)) return [];
				const startedAt = worker.createdAt === undefined ? 0 : Date.parse(worker.createdAt);
				const checkout = worker.workspace === undefined || worker.workspace.mode === "foreign" ? "" : worker.workspace.cwd;
				return [{ id: worker.sessionId, running: isWorking(worker.state), checkout, startedAt, lastActiveAt: activeAt.get(worker.sessionId) ?? startedAt, ...(worker.lastError === undefined ? {} : { error: worker.lastError }) }];
			});
		},
		workers: {
			findOrCreate: async (remembered, { goal, branch, refs = [], model, thinkingLevel }) => {
				const { tend, ctx } = current();
				const delegate = async () => {
					const worker = await delegation.delegate(tend, workerContext(ctx), {
						role: "background",
						goal,
						origin: { kind: "context", contextId: "prs", goal: goal.split("\n")[0] ?? goal },
						workspace: { mode: "isolated", repository: managedRepositoryOf(settings.workspaceRepo), branch },
						...(refs.length === 0 ? {} : { refs }),
						...(model === undefined ? {} : { model }),
						...(thinkingLevel === undefined ? {} : { thinkingLevel }),
					});
					return { id: worker.sessionId };
				};
				const provided = await findOrCreateSession(tend.sessions, remembered?.id ?? null, delegate);
				const now = Date.now();
				if (provided.how === "found") return { session: remembered!, isNew: false };
				if (provided.how === "restored") return { session: { ...remembered!, running: false }, isNew: false };
				return { session: { id: provided.id, running: true, checkout: "", startedAt: now, lastActiveAt: now }, isNew: true };
			},
			send: (session, body) =>
				session.running
					? promptSessionContinuation(current().tend.sessions, { id: session.id, message: body, revive: false, mode: "followUp" })
					: sendSessionContinuation(current().tend.sessions, { id: session.id, body, revive: true }),
			stop: (session) => current().tend.sessions.archive(session.id),
			/* A merged PR's worker leaves with its clone: the work is on GitHub, and a clone nobody can reach is only weight. */
			retire: async (session) => {
				const { tend, ctx } = current();
				await delegation.cleanUp(tend, workerContext(ctx), { sessionId: session.id });
			},
		},
		reports: { take: (session) => mailbox.take(session.id) },
		ledger: { append: (record) => appendLedger(ledgerPath(process.env, "prs"), record) },
	};
};
