// station.ts — the station: the store's one activation, the loop, the actions, and the reports' way in. Imports everything to its left.
//
//   facts ← memory ← rules ← briefs ← lanes ← view ← landing ← store ← published ← report ← io ← checks ← station
//   (each file imports only from the ones to its left)

import { dirname, join } from "node:path";

import { type ActionProps, type StationProps, type InferActionInput, type Tend } from "tend";

import { callerOf, handOf } from "./lib/caller";
import { createClaudeCodeAction } from "./lib/claude-code-action";
import { quietly } from "./lib/errors";
import { subWorkerActions } from "./lib/sub-worker-actions";
import { boardActions } from "tend/kit";
import { createProfileWorkers, defineWorkerStation, type ProfileWorkersOptions } from "./lib/profile-workers";
import { databaseWritesOf, putClonesBack, type DatabaseWritesReader } from "./lib/database-writes";
import type { WorkerCard } from "./lib/worker-delegation";
import type { WorkflowProfile } from "./lib/workflow-profile";
import { BABYSIT_KINDS, babysittingOf, registerBabysitter } from "./lib/babysit";
import { legacyQueue, legacyRequestsRoot } from "./lib/legacy-requests";
import { isStillPending, refuseUnread, settleOnce, type RequestPass } from "./lib/request-pass";
import { answerClearLand, answerLand, CLEAR_LAND, LAND } from "./lib/land-requests";
import { PR_ITEMS_FILE, publishPrItems } from "./lib/pr-items";
import { answerGitHubRequests, GITHUB_REQUEST } from "./lib/github-requests";
import { activationOf } from "./lib/lane-session";
import { githubRunnersOf, tendIoOf, type Activation, type PrsTend } from "./io";
import { createRateLimitGate } from "./lib/github-budget";
import { runChecked } from "./lib/managed-command";
import { CHECKS_FIELDS, prMonitor, tickStation } from "./checks";
import type { Settings } from "./lanes";
import { mailboxOf } from "./lib/lanes/mailbox";
import type { Mode, Report } from "./memory";
import { reportInput, reportOnto } from "./report";
import { prItemsOf } from "./published";
import { makeStore, type Store } from "./store";
import type { PrsDraw } from "./view";
import type { ActionEffect } from "tend";
import { titled } from "./lib/action-titles";

/** What acts outside Tend or deletes something (DAY-05 answer 3), by this station's own word. */
const PRS_EFFECTS: Readonly<Record<string, ActionEffect>> = {
	push: "outside",
	post: "outside",
	"set-draft": "outside",
	"auto-merge": "outside",
	close: "outside",
	"cancel-land": "outside",
};

/** Every agent-callable action's title (DAY-05 answer 5), applied by lib/action-titles. */
const PRS_TITLES: Readonly<Record<string, string>> = {
	fix: "Fix a pull request",
	review: "Review a pull request",
	send: "Send words to the PR worker",
	answer: "Answer the PR worker's question",
	stop: "Stop the PR worker",
	mute: "Mute a pull request",
	unmute: "Unmute a pull request",
	push: "Push a held fix",
	post: "Post the drafted review",
	"send-review": "Send the review to its worker",
	discard: "Discard the review on the desk",
	"set-draft": "Draft or ready a pull request",
	"auto-merge": "Switch auto merge",
	close: "Close a pull request",
	"cancel-land": "Cancel a land",
	"clear-land": "Clear an ended land",
	fixing: "Set the Fixing switch",
	reviewing: "Set the Reviewing switch",
	models: "List the model choices",
};

export type { PrsDraw, Row } from "./view";

/** What PRs reads from outside itself, bound by `tend.station.ts`; a test also stands in for the lanes' workspaces. */
export type PrsSeams = Pick<ProfileWorkersOptions, "workspacesFor"> & {
	/** The instant, in epoch milliseconds. */
	readonly now: () => number;
	/** Where the state roots are read from. */
	readonly environment: Readonly<Record<string, string | undefined>>;
	/** The pause between `gh` retries. */
	readonly sleep: (ms: number) => Promise<void>;
	/** A draw in [0, 1): how late past a GitHub reset the budget wakes. */
	readonly random: () => number;
};

export const createPrsStation = (profile: WorkflowProfile, settings: Settings, { now, environment, sleep, random, ...seams }: PrsSeams) => {
	const gate = createRateLimitGate({ now, random });
	const githubRunnerOf = githubRunnersOf({ gate, now, sleep, runnerFor: profile.execution.commands });
	const { delegation, roster, cloneNamespace } = createProfileWorkers(profile, { namespace: "prs", environment, now, ...seams });
	const databaseWrites: DatabaseWritesReader = databaseWritesOf(profile, environment);
	const claudeCode = createClaudeCodeAction<PrsDraw, WorkerCard>(roster, { requiresClean: true, onlyIsolated: true, runnerFor: profile.execution.commands, environment });
	const stationId = profile.state.stationId("prs");
	const babysitting = babysittingOf(settings, { me: stationId, prs: stationId }, profile.repositories.catalog, cloneNamespace, environment, profile.execution.commands);
	const repository = `${settings.owner}/${settings.repo}`;
	const mailbox = mailboxOf<Report>(join(dirname(settings.statePath), "prs.reports.json"));
	/* The store is built once, but every activation brings a fresh `ctx`
	   (the daemon's sessions as of now): the Io reads the latest, never the
	   one it was built with, or every session would soon read as departed. */
	const { current, set } = activationOf<Activation>("PRs");
	const monitor = prMonitor(
		{ patch: (input) => current().tend.board.patch(input), read: (input) => current().tend.board.read(input) },
		(pr) => runChecked(githubRunnerOf(current().tend), ["gh", "pr", "view", String(pr), "--repo", repository, "--json", CHECKS_FIELDS], { source: "prs.checks" }),
	);

	let store: Store | null = null;
	const storeOf = async (tend: PrsTend, ctx: StationProps): Promise<Store> => {
		set({ tend, ctx });
		if (store === null) {
			store = makeStore(tendIoOf(settings, delegation, mailbox, current, { now, environment, gate, githubRunnerOf, databaseWrites }));
			await store.load();
		}
		return store;
	};

	/** The PR a reporting session is on: the one whose memory holds it, else the one the ref it wears names when that PR is on the board — adopted under the fix lane, watched from that session on. */
	const subjectOfReporter = async (standing: Store, ctx: StationProps, sessionId: string): Promise<number | null> => {
		const remembered = standing.subjectOfSession(sessionId);
		if (remembered !== null) return remembered.pr;
		const worn = ctx.sessions.find((session) => session.id === sessionId)?.refs?.find((ref) => ref.kind === "pr");
		const pr = worn === undefined ? null : Number(worn.id.replace(/^#/, ""));
		if (pr === null || !standing.listed().some((listed) => listed.gh.number === pr)) return null;
		const at = now();
		await standing.actions.adopt(pr, { id: sessionId, running: true, checkout: "", startedAt: at, lastActiveAt: at });
		return pr;
	};

	const dayId = profile.state.stationId("day");
	const prItemsFile = join(dirname(settings.statePath), PR_ITEMS_FILE);
	/** What PRs holds, published for another station to read — once GitHub has been read, stamped with when. */
	const publish = async (standing: Store) => {
		const { refreshedAt } = standing.read();
		if (refreshedAt === 0) return;
		await publishPrItems(prItemsFile, prItemsOf(standing.listed(), standing.rows(), repository, refreshedAt, standing.lands(), standing.landSessions(), standing.closed()));
	};
	/* Only Day's press asks for a land: no other station, and no agent, merges through PRs. */
	const landPolicy = { asker: dayId, repository };
	/** Each land asked of PRs is recorded, or refused saying why; the land itself goes on over the ticks that follow. A clear Day asks of an ended land is Brian's Clear. */
	const settleLands = async (standing: Store, pass: RequestPass) => {
		for (const request of pass.ctx.requests.filter((candidate) => candidate.kind === LAND)) {
			if (await isStillPending(pass.tend.requests, request.id)) await settleOnce(pass.tend.requests, request.id, await answerLand(request, landPolicy, standing.actions.land));
		}
		for (const request of pass.ctx.requests.filter((candidate) => candidate.kind === CLEAR_LAND)) {
			if (await isStillPending(pass.tend.requests, request.id)) await settleOnce(pass.tend.requests, request.id, await answerClearLand(request, landPolicy, standing.actions.clearLand));
		}
	};

	const drawOf = (standing: Store): PrsDraw => {
		const state = standing.read();
		return {
			rows: standing.rows(),
			readings: monitor.readingsOf(standing.listed()),
			switches: state.switches,
			repository,
			readAge: state.refreshedAt === 0 ? null : now() - state.refreshedAt,
			restingUntil: standing.restingUntil(),
		};
	};

	const prInput = { pr: { type: "number", description: "The pull request number." } } as const;
	const wordsInput = { ...prInput, instruction: { type: "string", optional: true, description: "Your words for the worker, from the desk composer." } } as const;
	const textInput = { ...prInput, text: { type: "string", description: "What you typed." } } as const;
	const switchInput = { on: { type: "boolean", description: "true switches it on, false off." } } as const;
	const modeInput = { mode: { type: "string", enum: ["off", "on"], description: "off: nothing starts by itself. on: workers start by themselves, and each decides whether its work lands or holds for your eyes, saying why." } } as const;
	const draftInput = { ...prInput, draft: { type: "boolean", description: "True to convert to draft; false to mark ready for review." } } as const;
	const autoMergeInput = { ...prInput, ...switchInput } as const;
	const closeInput = { ...prInput, confirmed: { type: "boolean", optional: true, description: "True once the person said to close it: the page asks before it closes, so an agent's call says the same." } } as const;

	/** A press from the page: the store acts on the input, then the page is drawn again. */
	const pressing = <I,>(act: (standing: Store, input: I, ctx: ActionProps) => Promise<unknown>) => async (tend: Tend<PrsDraw, WorkerCard>, input: I, ctx: ActionProps) => {
		const standing = await storeOf(tend as PrsTend, ctx);
		await act(standing, input, ctx);
		await tend.draw(drawOf(standing));
	};

	return defineWorkerStation<PrsDraw, WorkerCard>(delegation, {
		id: stationId,
		title: "Pull Requests",
		icon: "git",
		machine: profile.execution.machine(),
		loop: {
			every: "30s",
			run: async (tend, ctx) => {
				const standing = await storeOf(tend as PrsTend, ctx);
				await answerGitHubRequests(tend.requests, ctx.requests, githubRunnerOf(tend as PrsTend), {
					workers: profile.state.stationId("workers"), repository,
				});
				await babysitting.advance({
					pass: { tend, ctx },
					sessions: ctx.sessions,
					move: (sessionId) => tend.sessions.move(sessionId, stationId),
					compact: (sessionId) => tend.sessions.configure({ id: sessionId, setting: "compact", value: null }),
					revive: (sessionId) => tend.sessions.revive(sessionId),
					watch: async (item) => {
						await registerBabysitter(roster, item);
						const at = now();
						await standing.actions.adopt(item.pr, { id: item.sessionId, running: true, checkout: item.checkout, startedAt: at, lastActiveAt: at });
					},
					legacy: legacyQueue(stationId, legacyRequestsRoot(environment)),
				});
				await quietly(settleLands(standing, { tend, ctx }));
				/* What no protocol here reads is refused, not left to hold PRs' room. */
				await quietly(refuseUnread({ tend, ctx }, [...BABYSIT_KINDS, GITHUB_REQUEST, LAND, CLEAR_LAND], "Pull Requests"));
				const { monitor: reading } = await tickStation(standing, monitor, now());
				await quietly(publish(standing));
				void reading.then(async (failures) => {
					for (const failure of failures) console.warn(`[prs] the old checks card on session ${failure.session} could not be taken off its board: ${failure.why}`);
					await quietly(tend.draw(drawOf(standing)));
				});
				await tend.draw(drawOf(standing));
			},
		},
		sessionLifecycle: {
			remove: async (tend, event, ctx) => {
				await claudeCode.stop(event.session.id, ctx.sessions.find((session) => session.id === event.session.id));
				/* A handoff waiting here for a session that leaves for good is refused, so it holds no PR. */
				await quietly(babysitting.withdraw({ tend, ctx }, event.session.id));
				/* Its clone's env goes back the way Pantry found it before the reclaim reads it; Workers gives the lease back once the lane no longer stands. */
				await quietly(putClonesBack(databaseWrites, event.session.id));
				return delegation.remove(tend, event, ctx);
			},
			restore: async (tend, session) => {
				await delegation.restore(tend, session);
				claudeCode.resume(session.id);
			},
		},
		actions: titled(PRS_TITLES, PRS_EFFECTS, {
			claudeCode: claudeCode.action,
			...subWorkerActions<PrsDraw, WorkerCard>(profile, delegation),
			fix: {
				description: "Fix this pull request of mine: a worker starts on the next tick, or the words reach the worker already on it.",
				input: wordsInput, access: "all",
				run: pressing((standing, input: InferActionInput<typeof wordsInput>, ctx) => standing.actions.fix(input.pr, input.instruction ?? null, ctx.caller.kind)),
			},
			review: {
				description: "Review this pull request: a reviewer starts on the next tick, or the words reach the reviewer already on it.",
				input: wordsInput, access: "user", delegable: true,
				run: pressing((standing, input: InferActionInput<typeof wordsInput>, ctx) => standing.actions.review(input.pr, input.instruction ?? null, ctx.caller.kind)),
			},
			send: {
				description: "Say something to the worker on this pull request; with none, the words wait for the worker to come.",
				input: textInput, access: "user", delegable: true,
				run: pressing((standing, input: InferActionInput<typeof textInput>, ctx) => standing.actions.send(input.pr, input.text, ctx.caller.kind)),
			},
			answer: {
				description: "Answer the worker's question: the worker that asked hears it at once, in your own voice, and resumes.",
				input: textInput, access: "user", delegable: true,
				run: pressing((standing, input: InferActionInput<typeof textInput>, ctx) => standing.actions.answer(input.pr, input.text, ctx.caller.kind)),
			},
			stop: {
				description: "Stop the worker on this pull request.",
				input: prInput, access: "user", delegable: true,
				run: pressing((standing, input: InferActionInput<typeof prInput>) => standing.actions.stop(input.pr)),
			},
			mute: {
				description: "Mute this pull request: theirs until its head moves, mine until Unmute.",
				input: prInput, access: "user", delegable: true,
				run: pressing((standing, input: InferActionInput<typeof prInput>) => standing.actions.mute(input.pr)),
			},
			unmute: {
				description: "Unmute this pull request.",
				input: prInput, access: "user", delegable: true,
				run: pressing((standing, input: InferActionInput<typeof prInput>) => standing.actions.unmute(input.pr)),
			},
			push: {
				description: "Push the fix the worker holds: it is told to push, and files pushed.",
				/* Held by nobody until a station grants it (expose-pass answer 2): a granted agent presses it as the person's hand; PRs' own workers never approve their own fix. */
				input: prInput, access: "user", delegable: true,
				run: pressing((standing, input: InferActionInput<typeof prInput>, ctx) => standing.actions.push(input.pr, handOf(ctx.caller, ctx.sessions).kind)),
			},
			post: {
				description: "Post the drafted review at the head it reviewed.",
				input: prInput, access: "user", delegable: true,
				run: pressing((standing, input: InferActionInput<typeof prInput>) => standing.actions.post(input.pr)),
			},
			"send-review": {
				description: "Send the review on this PR's desk — held or landed — to the PR's authoring worker. Nothing is posted to GitHub.",
				input: prInput, access: "all",
				run: pressing((standing, input: InferActionInput<typeof prInput>) => standing.actions.sendReview(input.pr)),
			},
			discard: {
				description: "Discard the review on the desk.",
				input: prInput, access: "user", delegable: true,
				run: pressing((standing, input: InferActionInput<typeof prInput>) => standing.actions.discard(input.pr)),
			},
			"set-draft": {
				description: "Convert your PR to draft or mark it ready for review.", input: draftInput, access: "user", delegable: true,
				run: pressing((standing, input: InferActionInput<typeof draftInput>) => standing.actions.setDraft(input.pr, input.draft)),
			},
			"auto-merge": {
				description: "Switch GitHub's auto merge on or off for this pull request of mine.",
				input: autoMergeInput, access: "user", delegable: true,
				run: pressing((standing, input: InferActionInput<typeof autoMergeInput>) => standing.actions.autoMerge(input.pr, input.on)),
			},
			close: {
				description: "Close this pull request of mine on GitHub without merging it. Its branch and commits stay; it can be reopened on GitHub.",
				input: closeInput, access: "user", delegable: true, confirm: "confirmed",
				run: pressing((standing, input: InferActionInput<typeof closeInput>) => standing.actions.close(input.pr)),
			},
			"cancel-land": {
				description: "Cancel the land this pull request is in: auto merge goes off on every PR of it not yet merged; a PR it already merged stays listed as Merged until cleared.",
				input: prInput, access: "user", delegable: true,
				run: pressing((standing, input: InferActionInput<typeof prInput>) => standing.actions.cancelLand(input.pr)),
			},
			"clear-land": {
				description: "Clear the ended land this pull request is in: its merged PRs and its end leave the page and what PRs publishes.",
				input: prInput, access: "user", delegable: true,
				run: pressing((standing, input: InferActionInput<typeof prInput>) => standing.actions.clearLand(input.pr)),
			},
			fixing: {
				description: "Whether fixing starts on its own for pull requests of mine: off, or on (every one that owes a fix gets a worker, which pushes or holds the fix for my eyes and says why).",
				input: modeInput, access: "user", delegable: true,
				run: pressing((standing, input: InferActionInput<typeof modeInput>) => standing.actions.setSwitch("fixing", input.mode as Mode)),
			},
			reviewing: {
				description: "Whether reviewing starts on its own: off, or on (every pull request that asks me, or wants an approval with green CI, gets a reviewer, which posts its review or holds it for my eyes and says why).",
				input: modeInput, access: "user", delegable: true,
				run: pressing((standing, input: InferActionInput<typeof modeInput>) => standing.actions.setSwitch("reviewing", input.mode as Mode)),
			},
			refresh: {
				description: "Read GitHub again now.",
				input: {}, title: "Refresh pull requests", access: "user", delegable: true,
				run: pressing(async (standing) => { standing.quicken(); await standing.tick(); }),
			},
			report: {
				description: "File the outcome of your work on the pull request: pushed, ready, reviewed, question, nothing or failed. The station acts on it on its next tick.",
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
					const report = await reportOnto(standing, pr, input, standing.subjectOfSession(caller.sessionId)?.lane === "self-review").catch(async (error: unknown) => {
						await tend.draw(drawOf(standing));
						throw error;
					});
					await mailbox.file(caller.sessionId, report);
					return { accepted: true, pr };
				},
			},
			babysit: {
				description: "After opening your own PR, compact this calling session after this turn and watch the PR using the same session and checkout. End your turn after acceptance.",
				input: prInput, access: "station",
				run: (tend, input: InferActionInput<typeof prInput>, ctx: ActionProps) => {
					const caller = callerOf(ctx.caller);
					if (caller.kind !== "agent") throw new Error("Babysit requires the calling Worker session.");
					return babysitting.request(tend as PrsTend, ctx, input.pr, caller.sessionId);
				},
			},
			...boardActions,
		}),
	});
};
