// context.ts — the only file that knows Tend. Builds Io from Tend's seams and declares the context.
//
//   facts ← memory ← rules ← lanes ← view ← store ← context
//   (each file imports only from the ones to its left)

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import { defineContext, type ActionProps, type ContextProps, type InferActionInput, type Tend } from "tend";

import { callerOf } from "./lib/caller";
import { budgetedRunner, sharedRateLimitGate } from "./lib/github-budget";
import { boardActions } from "./lib/board-actions";
import { findOrCreateSession } from "./lib/find-or-create-session";
import { createManagedCommandRunner, runChecked, type ManagedCommandHost, type ManagedCommandRunner } from "./lib/managed-command";
import { createProfileWorkers } from "./lib/profile-workers";
import { promptSessionContinuation, sendSessionContinuation } from "./lib/session-continuation";
import type { WorkerCard, WorkerSummary, WorkerTend } from "./lib/worker-delegation";
import type { WorkflowProfile } from "./lib/workflow-profile";
import { babysittingOf, requestWorkerPrBabysitting } from "./babysit";
import { managedRepositoryOf, settingsOf } from "./settings";
import type { Io, Settings } from "./lanes";
import type { Mode, Report, Switches, Verdict, Watch } from "./memory";
import { GitHubRateLimited, makeStore, type Store } from "./store";
import { isWaitingOnBrian, type Row } from "./view";

export type { Row } from "./view";

export type PrsDraw = {
	rows: Row[];
	switches: Switches;
	repository: string;
	/** How old the GitHub read is, in ms; null before the first. */
	readAge: number | null;
	/** GitHub asked us to rest until then. */
	restingUntil: number | null;
	inbox: { id: string; kind: "pr"; title: string; what: string; at: string; unresolved: true; target: { kind: "desk"; key: string } }[];
};

type PrsTend = Tend<PrsDraw, WorkerCard> & WorkerTend & ManagedCommandHost;

const isWorking = (state: WorkerSummary["state"]) => state === "running" || state === "pending";
const isGone = (state: WorkerSummary["state"]) => state === "archived" || state === "departed";

/** The reports workers filed, waiting for the tick that settles them. */
const mailbox = new Map<string, Report[]>();
const file = (sessionId: string, report: Report) => { mailbox.set(sessionId, [...(mailbox.get(sessionId) ?? []), report]); };
const take = (sessionId: string): Report | null => mailbox.get(sessionId)?.shift() ?? null;

const reportInput = {
	kind: { type: "string", enum: ["pushed", "reviewed", "question", "nothing", "failed"], description: "pushed (a fix landed on the branch), reviewed (a verdict with findings), question (only Brian can decide), nothing (nothing to do at this head), failed." },
	head: { type: "string", optional: true, description: "The full 40-hex SHA you pushed or reviewed. Required for pushed and reviewed." },
	summary: { type: "string", optional: true, description: "What you did, or the review body." },
	verdict: { type: "string", enum: ["APPROVE", "REQUEST_CHANGES", "COMMENT"], optional: true, description: "Required for reviewed." },
	findings: { type: "array", items: "string", optional: true, description: "One line per finding; [] when none. Reviewed only." },
	needsBrian: { type: "boolean", optional: true, description: "Reviewed only: true when Brian should look before it is posted." },
	question: { type: "string", optional: true, description: "Required for question: one concrete question for Brian." },
	reason: { type: "string", optional: true, description: "Required for nothing and failed." },
} as const;

const required = (value: string | undefined, field: string): string => {
	if (value === undefined || value === "") throw new Error(`The report needs \`${field}\`.`);
	return value;
};

export const reportOf = (input: InferActionInput<typeof reportInput>): Report => {
	switch (input.kind) {
		case "pushed": return { kind: "pushed", head: required(input.head, "head"), summary: input.summary ?? "" };
		case "reviewed": return { kind: "reviewed", head: required(input.head, "head"), summary: input.summary ?? "", verdict: required(input.verdict, "verdict") as Verdict, findings: input.findings ?? [], needsBrian: input.needsBrian ?? false };
		case "question": return { kind: "question", question: required(input.question, "question") };
		case "nothing": return { kind: "nothing", reason: input.reason ?? "" };
		case "failed": return { kind: "failed", reason: input.reason ?? "" };
	}
};

export const createPrsContext = (profile: WorkflowProfile, settings: Settings = settingsOf()) => {
	const { delegation, roster } = createProfileWorkers(profile, { namespace: "prs" });
	const babysitting = babysittingOf(settings);
	const repository = `${settings.owner}/${settings.repo}`;
	const runners = new WeakMap<object, ManagedCommandRunner>();
	const gh = (tend: PrsTend, args: string[]) => {
		const runner = runners.get(tend) ?? budgetedRunner(createManagedCommandRunner(tend));
		runners.set(tend, runner);
		return runChecked(runner, ["gh", ...args], { source: "prs" });
	};
	const workerContext = (ctx: ContextProps) => ({ sessions: ctx.sessions.map((session) => ({ id: session.id, displayName: session.displayName, alive: session.alive, ...(session.conversation === undefined ? {} : { conversation: session.conversation }) })) });

	/* The store is built once, but every activation brings a fresh `ctx`
	   (the daemon's sessions as of now): the Io reads the latest, never the
	   one it was built with, or every session would soon read as departed. */
	const latest: { tend: PrsTend | null; ctx: ContextProps | null } = { tend: null, ctx: null };
	const current = () => {
		if (latest.tend === null || latest.ctx === null) throw new Error("The PRs store has no activation yet.");
		return { tend: latest.tend, ctx: latest.ctx };
	};

	const ioOf = (): Io => ({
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
				return [{ id: worker.sessionId, running: isWorking(worker.state), checkout, startedAt, lastActiveAt: activeAt.get(worker.sessionId) ?? startedAt }];
			});
		},
		workers: {
			findOrCreate: async (remembered, { goal, branch }) => {
				const { tend, ctx } = current();
				const delegate = async () => {
					const worker = await delegation.delegate(tend, workerContext(ctx), {
						role: "background",
						goal,
						origin: { kind: "context", contextId: "prs", goal: goal.split("\n")[0] ?? goal },
						workspace: { mode: "isolated", repository: managedRepositoryOf(settings.workspaceRepo), branch },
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
					? promptSessionContinuation(current().tend.sessions, { id: session.id, message: body, revive: false })
					: sendSessionContinuation(current().tend.sessions, { id: session.id, body, revive: true }),
			stop: (session) => current().tend.sessions.archive(session.id),
			retire: async (session) => {
				const { tend, ctx } = current();
				await delegation.dismiss(tend, workerContext(ctx), { sessionId: session.id });
			},
		},
		reports: { take: async (session) => take(session.id) },
	});

	let store: Store | null = null;
	const storeOf = async (tend: PrsTend, ctx: ContextProps): Promise<Store> => {
		latest.tend = tend;
		latest.ctx = ctx;
		if (store === null) {
			store = makeStore(ioOf());
			await store.load();
		}
		return store;
	};

	const drawOf = (standing: Store): PrsDraw => {
		const state = standing.read();
		const rows = standing.rows();
		return {
			rows,
			switches: state.switches,
			repository,
			readAge: state.refreshedAt === 0 ? null : Date.now() - state.refreshedAt,
			restingUntil: standing.restingUntil(),
			inbox: rows
				.filter(isWaitingOnBrian)
				.map((row) => ({ id: `pr:${row.number}`, kind: "pr", title: `#${row.number} ${row.title}`, what: row.headline, at: new Date().toISOString(), unresolved: true, target: { kind: "desk", key: String(row.number) } })),
		};
	};

	const prInput = { pr: { type: "number", description: "The pull request number." } } as const;
	const wordsInput = { ...prInput, instruction: { type: "string", optional: true, description: "Brian's words for the worker, from the desk composer." } } as const;
	const textInput = { ...prInput, text: { type: "string", description: "What Brian typed." } } as const;
	const switchInput = { on: { type: "boolean", description: "true switches it on, false off." } } as const;
	const watchInput = { ...prInput, how: { type: "string", enum: ["ask", "auto"], description: "ask: Tend keeps this pull request moving on its own and shows Brian each push or review first. auto: it pushes and posts alone." } } as const;
	const modeInput = { mode: { type: "string", enum: ["off", "ask", "auto"], description: "off: nothing starts by itself. ask: workers start by themselves and always wait for Brian before posting reviews or pushing fixes. auto: they start and finish alone." } } as const;
	const draftInput = { ...prInput, draft: { type: "boolean", description: "True to convert to draft; false to mark ready for review." } } as const;
	const autoMergeInput = { ...prInput, ...switchInput } as const;

	type Act = (standing: Store) => Promise<unknown>;
	const acting = async (tend: Tend<PrsDraw, WorkerCard>, ctx: ActionProps, act: Act) => {
		const standing = await storeOf(tend as PrsTend, ctx);
		await act(standing);
		await tend.draw(drawOf(standing));
	};

	return defineContext<PrsDraw, WorkerCard>({
		id: profile.state.contextId("prs"),
		title: "Pull Requests",
		icon: "git",
		inbox: (draw) => draw.inbox,
		machine: profile.execution.machine(),
		loop: {
			every: "30s",
			run: async (tend, ctx) => {
				const standing = await storeOf(tend as PrsTend, ctx);
				await babysitting.advance({
					contextId: "prs", destination: "prs", sessions: ctx.sessions,
					move: (sessionId) => tend.sessions.move(sessionId, "prs"),
					compact: (sessionId) => tend.sessions.configure({ id: sessionId, compact: true }),
					revive: (sessionId) => tend.sessions.revive(sessionId),
					watch: async (item) => {
						await babysitting.register(roster, item);
						const now = Date.now();
						await standing.actions.adopt(item.pr, { id: item.sessionId, running: true, checkout: item.checkout, startedAt: now, lastActiveAt: now });
					},
				});
				await standing.tick();
				await tend.draw(drawOf(standing));
			},
		},
		sessionLifecycle: {
			remove: (tend, event, ctx) => delegation.remove(tend, event, ctx),
			restore: (tend, session) => delegation.restore(tend, session),
		},
		actions: {
			fix: {
				description: "Fix this pull request of mine: a worker starts on the next tick, or the words reach the worker already on it.",
				input: wordsInput, access: "all",
				run: (tend, input: InferActionInput<typeof wordsInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.fix(input.pr, input.instruction ?? null)),
			},
			review: {
				description: "Review this pull request: a reviewer starts on the next tick, or the words reach the reviewer already on it.",
				input: wordsInput, access: "user",
				run: (tend, input: InferActionInput<typeof wordsInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.review(input.pr, input.instruction ?? null)),
			},
			send: {
				description: "Say something to the worker on this pull request; with none, the words wait for the worker to come.",
				input: textInput, access: "user",
				run: (tend, input: InferActionInput<typeof textInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.send(input.pr, input.text)),
			},
			answer: {
				description: "Answer the worker's question; it resumes with the answer on the next tick.",
				input: textInput, access: "user",
				run: (tend, input: InferActionInput<typeof textInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.answer(input.pr, input.text)),
			},
			stop: {
				description: "Stop the worker on this pull request.",
				input: prInput, access: "user",
				run: (tend, input: InferActionInput<typeof prInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.stop(input.pr)),
			},
			mute: {
				description: "Mute this pull request: theirs until its head moves, mine until Unmute.",
				input: prInput, access: "user",
				run: (tend, input: InferActionInput<typeof prInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.mute(input.pr)),
			},
			unmute: {
				description: "Unmute this pull request.",
				input: prInput, access: "user",
				run: (tend, input: InferActionInput<typeof prInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.unmute(input.pr)),
			},
			watch: {
				description: "Watch this pull request: Tend keeps it moving on its own whatever the lane's switch — fixing mine at every red head, reviewing theirs at every new one — until Unwatch or the merge. `how` is the leash: ask shows Brian each push or review first, auto pushes and posts alone.",
				input: watchInput, access: "user",
				run: (tend, input: InferActionInput<typeof watchInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.watch(input.pr, input.how as Watch)),
			},
			unwatch: {
				description: "Stop watching this pull request; the lane's switch decides again.",
				input: prInput, access: "user",
				run: (tend, input: InferActionInput<typeof prInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.unwatch(input.pr)),
			},
			post: {
				description: "Post the drafted review at the head it reviewed.",
				input: prInput, access: "user",
				run: (tend, input: InferActionInput<typeof prInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.post(input.pr)),
			},
			discard: {
				description: "Discard the drafted review.",
				input: prInput, access: "user",
				run: (tend, input: InferActionInput<typeof prInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.discard(input.pr)),
			},
			"set-draft": {
				description: "Convert your PR to draft or mark it ready for review.", input: draftInput, access: "user",
				run: (tend, input: InferActionInput<typeof draftInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.setDraft(input.pr, input.draft)),
			},
			"auto-merge": {
				description: "Switch GitHub's auto merge on or off for this pull request of mine.",
				input: autoMergeInput, access: "user",
				run: (tend, input: InferActionInput<typeof autoMergeInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.autoMerge(input.pr, input.on)),
			},
			fixing: {
				description: "How far fixing goes on its own for pull requests of mine I have not put a watch on: off, ask (every one that owes a fix gets a worker, which always asks before pushing) or auto (it pushes).",
				input: modeInput, access: "user",
				run: (tend, input: InferActionInput<typeof modeInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.setSwitch("fixing", input.mode as Mode)),
			},
			reviewing: {
				description: "How far reviewing goes on its own for pull requests I have not put a watch on: off, ask (every one that asks me, or wants an approval with green CI, gets a reviewer, whose review always waits for my approval) or auto (reviews are posted as filed).",
				input: modeInput, access: "user",
				run: (tend, input: InferActionInput<typeof modeInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.setSwitch("reviewing", input.mode as Mode)),
			},
			refresh: {
				description: "Read GitHub again now.",
				input: {}, title: "Refresh pull requests", access: "user",
				run: (tend, _input, ctx) => acting(tend, ctx, async (standing) => { standing.quicken(); await standing.tick(); }),
			},
			report: {
				description: "File the outcome of your work on the pull request: pushed, reviewed, question, nothing or failed. The context acts on it on its next tick.",
				input: reportInput,
				run: async (_tend, input: InferActionInput<typeof reportInput>, ctx: ActionProps) => {
					const caller = callerOf(ctx.caller);
					if (caller.kind !== "agent") throw new Error("Only a worker files a report.");
					file(caller.sessionId, reportOf(input));
					return { accepted: true };
				},
			},
			babysit: {
				description: "After opening your own PR, compact this calling session after this turn and watch the PR using the same session and checkout. End your turn after acceptance.",
				input: prInput, access: "context",
				run: (tend, input: InferActionInput<typeof prInput>, ctx: ActionProps) => {
					const caller = callerOf(ctx.caller);
					if (caller.kind !== "agent") throw new Error("Babysit requires the calling Worker session.");
					return requestWorkerPrBabysitting(tend as PrsTend, ctx, input.pr, caller.sessionId, settings, "prs");
				},
			},
			...boardActions,
		},
	});
};
