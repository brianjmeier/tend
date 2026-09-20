// context.ts — the only file that knows Tend. Builds Io from Tend's seams and declares the context.
//
//   facts ← memory ← rules ← lanes ← view ← store ← context
//   (each file imports only from the ones to its left)

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { defineContext, type ActionProps, type ContextProps, type InferActionInput, type Tend } from "tend";

import { callerOf } from "./lib/caller";
import { quietly } from "./lib/errors";
import { appendLedger, ledgerPath } from "./lib/ledger";
import { budgetedRunner, sharedRateLimitGate } from "./lib/github-budget";
import { boardActions } from "./lib/board-actions";
import { findOrCreateSession } from "./lib/find-or-create-session";
import { createManagedCommandRunner, runChecked, type ManagedCommandHost, type ManagedCommandRunner } from "./lib/managed-command";
import { createProfileWorkers } from "./lib/profile-workers";
import { promptSessionContinuation, sendSessionContinuation } from "./lib/session-continuation";
import type { WorkerCard, WorkerSummary, WorkerTend } from "./lib/worker-delegation";
import type { WorkflowProfile } from "./lib/workflow-profile";
import { babysittingOf, registerBabysitter } from "./lib/prs-babysit";
import { managedRepositoryOf, settingsOf } from "./lib/prs-settings";
import type { Io, Settings } from "./lanes";
import type { Mode, Report, Switches, Verdict } from "./memory";
import { GitHubRateLimited, makeStore, type Store } from "./store";
import { inboxOf, type InboxRow, type Row } from "./view";

export type { Row } from "./view";

export type PrsDraw = {
	rows: Row[];
	switches: Switches;
	repository: string;
	/** How old the GitHub read is, in ms; null before the first. */
	readAge: number | null;
	/** GitHub asked us to rest until then. */
	restingUntil: number | null;
	inbox: InboxRow[];
};

type PrsTend = Tend<PrsDraw, WorkerCard> & WorkerTend & ManagedCommandHost;

const isWorking = (state: WorkerSummary["state"]) => state === "running" || state === "pending";
const isGone = (state: WorkerSummary["state"]) => state === "archived" || state === "departed";

type Filed = { session: string; report: Report };
/** The reports workers filed, kept on disk beside the state until the tick that settles them, so a reload of the context loses none; one at a time, so a filing and a taking never read the same page. */
export const mailboxOf = (path: string) => {
	let chain: Promise<unknown> = Promise.resolve();
	const serially = <T>(work: () => Promise<T>): Promise<T> => {
		const next = chain.then(work, work);
		chain = next;
		return next;
	};
	const readAll = async (): Promise<Filed[]> => {
		try { return JSON.parse(await readFile(path, "utf8")) as Filed[]; } catch { return []; }
	};
	const writeAll = async (filed: Filed[]) => {
		await mkdir(dirname(path), { recursive: true });
		await writeFile(path, JSON.stringify(filed, null, 2));
	};
	return {
		file: (session: string, report: Report) => serially(async () => { await writeAll([...(await readAll()), { session, report }]); }),
		take: (session: string) => serially(async (): Promise<Report | null> => {
			const filed = await readAll();
			const index = filed.findIndex((entry) => entry.session === session);
			if (index === -1) return null;
			await writeAll(filed.filter((_, at) => at !== index));
			return filed[index]!.report;
		}),
	};
};

export const reportInput = {
	kind: { type: "string", enum: ["pushed", "ready", "reviewed", "question", "nothing", "failed"], description: "pushed (the fix is pushed; head, summary, why), ready (the fix is committed and held for a person's eyes, not pushed; summary, why), reviewed (a verdict with findings; land says whether it is posted as filed or held as a draft, why says why), question (only a person can decide), nothing (nothing to do at this head), failed." },
	head: { type: "string", optional: true, description: "The full 40-hex SHA you pushed or reviewed. Required for pushed and reviewed." },
	summary: { type: "string", optional: true, description: "What you did, or the review body." },
	verdict: { type: "string", enum: ["APPROVE", "REQUEST_CHANGES"], optional: true, description: "Required for reviewed." },
	findings: { type: "array", items: "string", optional: true, description: "One line per finding; [] when none. Reviewed only." },
	land: { type: "boolean", optional: true, description: "Reviewed only: true posts the review as filed; false holds it as a draft for a person to post. Required for reviewed." },
	why: { type: "string", optional: true, description: "One specific sentence on why the work landed or held — the fact, not the category. Required for pushed, ready and reviewed." },
	question: { type: "string", optional: true, description: "Required for question: one concrete question." },
	reason: { type: "string", optional: true, description: "Required for nothing and failed." },
} as const;

/** A report filed in a shape the action cannot read: `why` is the row's word for it, the message the worker's. */
export class ReportRefused extends Error {
	constructor(readonly why: string) { super(`The report ${why}.`); }
}
const required = (value: string | undefined, field: string): string => {
	if (value === undefined || value === "") throw new ReportRefused(`needs \`${field}\``);
	return value;
};
const requiredFlag = (value: boolean | undefined, field: string): boolean => {
	if (value === undefined) throw new ReportRefused(`needs \`${field}\``);
	return value;
};

export const reportOf = (input: InferActionInput<typeof reportInput>): Report => {
	switch (input.kind) {
		case "pushed": return { kind: "pushed", head: required(input.head, "head"), summary: input.summary ?? "", why: required(input.why, "why") };
		case "ready": return { kind: "ready", summary: input.summary ?? "", why: required(input.why, "why") };
		case "reviewed": return { kind: "reviewed", head: required(input.head, "head"), summary: input.summary ?? "", verdict: required(input.verdict, "verdict") as Verdict, findings: input.findings ?? [], land: requiredFlag(input.land, "land"), why: required(input.why, "why") };
		case "question": return { kind: "question", question: required(input.question, "question") };
		case "nothing": return { kind: "nothing", reason: input.reason ?? "" };
		case "failed": return { kind: "failed", reason: input.reason ?? "" };
	}
};

/** The report as the lane settles it — or, where its shape cannot be read, the refusal written onto the PR's row before the worker hears it: a `failed` row in a board inbox nobody draws was the only trace, and the worker's word went unread. */
export const reportOnto = async (standing: { actions: Pick<Store["actions"], "refuse"> }, pr: number, input: InferActionInput<typeof reportInput>): Promise<Report> => {
	try { return reportOf(input); }
	catch (error) {
		if (!(error instanceof ReportRefused)) throw error;
		await standing.actions.refuse(pr, error.why);
		throw error;
	}
};

export const createPrsContext = (profile: WorkflowProfile, settings: Settings = settingsOf()) => {
	const { delegation, roster } = createProfileWorkers(profile, { namespace: "prs" });
	const contextId = profile.state.contextId("prs");
	const babysitting = babysittingOf(settings, { me: contextId, prs: contextId });
	const repository = `${settings.owner}/${settings.repo}`;
	const mailbox = mailboxOf(join(dirname(settings.statePath), "prs.reports.json"));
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

	/** The PR a reporting session is on: the one whose memory holds it, else the one the ref it wears names when that PR is on the board — adopted under the fix lane, watched from that session on. */
	const subjectOfReporter = async (standing: Store, ctx: ContextProps, sessionId: string): Promise<number | null> => {
		const remembered = standing.subjectOfSession(sessionId);
		if (remembered !== null) return remembered.pr;
		const worn = ctx.sessions.find((session) => session.id === sessionId)?.refs?.find((ref) => ref.kind === "pr");
		const pr = worn === undefined ? null : Number(worn.id.replace(/^#/, ""));
		if (pr === null || !standing.rows().some((row) => row.number === pr)) return null;
		const now = Date.now();
		await standing.actions.adopt(pr, { id: sessionId, running: true, checkout: "", startedAt: now, lastActiveAt: now });
		return pr;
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
			inbox: inboxOf(rows, state.refreshedAt),
		};
	};

	const prInput = { pr: { type: "number", description: "The pull request number." } } as const;
	const wordsInput = { ...prInput, instruction: { type: "string", optional: true, description: "Your words for the worker, from the desk composer." } } as const;
	const textInput = { ...prInput, text: { type: "string", description: "What you typed." } } as const;
	const switchInput = { on: { type: "boolean", description: "true switches it on, false off." } } as const;
	const modeInput = { mode: { type: "string", enum: ["off", "on"], description: "off: nothing starts by itself. on: workers start by themselves, and each decides whether its work lands or holds for your eyes, saying why." } } as const;
	const draftInput = { ...prInput, draft: { type: "boolean", description: "True to convert to draft; false to mark ready for review." } } as const;
	const autoMergeInput = { ...prInput, ...switchInput } as const;

	type Act = (standing: Store) => Promise<unknown>;
	const acting = async (tend: Tend<PrsDraw, WorkerCard>, ctx: ActionProps, act: Act) => {
		const standing = await storeOf(tend as PrsTend, ctx);
		await act(standing);
		await tend.draw(drawOf(standing));
	};

	return defineContext<PrsDraw, WorkerCard>({
		id: contextId,
		title: "Pull Requests",
		icon: "git",
		inbox: (draw) => draw.inbox,
		machine: profile.execution.machine(),
		loop: {
			every: "30s",
			run: async (tend, ctx) => {
				const standing = await storeOf(tend as PrsTend, ctx);
				await babysitting.advance({
					sessions: ctx.sessions,
					move: (sessionId) => tend.sessions.move(sessionId, contextId),
					compact: (sessionId) => tend.sessions.configure({ id: sessionId, compact: true }),
					revive: (sessionId) => tend.sessions.revive(sessionId),
					watch: async (item) => {
						await registerBabysitter(roster, item);
						const now = Date.now();
						await standing.actions.adopt(item.pr, { id: item.sessionId, running: true, checkout: item.checkout, startedAt: now, lastActiveAt: now });
					},
				});
				await standing.tick();
				await tend.draw(drawOf(standing));
				/* Retire takes a worker's clone with its record; this is the backstop for the clones a Stop, a kill, or an older retire kept — there is no fold here for a person to reach them. */
				await quietly(delegation.discardRetired(tend as PrsTend, workerContext(ctx)));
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
			push: {
				description: "Push the fix the worker holds: it is told to push, and files pushed.",
				input: prInput, access: "user",
				run: (tend, input: InferActionInput<typeof prInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.push(input.pr)),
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
				description: "Whether fixing starts on its own for pull requests of mine: off, or on (every one that owes a fix gets a worker, which pushes or holds the fix for my eyes and says why).",
				input: modeInput, access: "user",
				run: (tend, input: InferActionInput<typeof modeInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.setSwitch("fixing", input.mode as Mode)),
			},
			reviewing: {
				description: "Whether reviewing starts on its own: off, or on (every pull request that asks me, or wants an approval with green CI, gets a reviewer, which posts its review or holds it for my eyes and says why).",
				input: modeInput, access: "user",
				run: (tend, input: InferActionInput<typeof modeInput>, ctx) => acting(tend, ctx, (standing) => standing.actions.setSwitch("reviewing", input.mode as Mode)),
			},
			refresh: {
				description: "Read GitHub again now.",
				input: {}, title: "Refresh pull requests", access: "user",
				run: (tend, _input, ctx) => acting(tend, ctx, async (standing) => { standing.quicken(); await standing.tick(); }),
			},
			report: {
				description: "File the outcome of your work on the pull request: pushed, ready, reviewed, question, nothing or failed. The context acts on it on its next tick.",
				input: reportInput,
				run: async (tend, input: InferActionInput<typeof reportInput>, ctx: ActionProps) => {
					const caller = callerOf(ctx.caller);
					if (caller.kind !== "agent") throw new Error("Only a worker files a report.");
					const standing = await storeOf(tend as PrsTend, ctx);
					const pr = await subjectOfReporter(standing, ctx, caller.sessionId);
					if (pr === null) {
						console.warn(`[prs] refused a ${input.kind} report from session ${caller.sessionId}: no pull request remembers it and it wears no pr ref.`);
						throw new Error(`No pull request remembers session ${caller.sessionId}, so this ${input.kind} report has nowhere to settle. Say which PR you are on and ask a person to press Fix or Review on it.`);
					}
					const report = await reportOnto(standing, pr, input).catch(async (error: unknown) => {
						await tend.draw(drawOf(standing));
						throw error;
					});
					await mailbox.file(caller.sessionId, report);
					return { accepted: true, pr };
				},
			},
			babysit: {
				description: "After opening your own PR, compact this calling session after this turn and watch the PR using the same session and checkout. End your turn after acceptance.",
				input: prInput, access: "context",
				run: (tend, input: InferActionInput<typeof prInput>, ctx: ActionProps) => {
					const caller = callerOf(ctx.caller);
					if (caller.kind !== "agent") throw new Error("Babysit requires the calling Worker session.");
					return babysitting.request(tend as PrsTend, ctx, input.pr, caller.sessionId);
				},
			},
			...boardActions,
		},
	});
};
