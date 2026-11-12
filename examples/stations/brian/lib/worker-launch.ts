import { modelValueOf, type Skills } from "tend";

import { isStoppedPass, messageOf, quietly } from "./errors";
import { boundedDisplayName } from "./display-name";
import { deterministicSlot, managedDefaultBranch, type ManagedRepository, type ManagedWorkspaces } from "./managed-workspaces";
import { parseModelRoute } from "./model-route";
import { goalTitle, summaryLineOf } from "./text";
import {
	admittedRepositoryOf,
	boundedText,
	validGoal,
	validLink,
	validOrigin,
	validWornRefs,
	validWorkflow,
	validWorkspaceChoice,
	type DelegateWorkerInput,
	type WorkerAdmission,
	type WorkspaceChoice,
} from "./delegation-admission";
import type { ModelCatalog } from "./model-catalog";
import { isRetired } from "./worker-lifecycle";
import {
	bySessionId,
	depthOf,
	isMigrated,
	laneAtRest,
	reconciledEntries,
	withAdoptedSession,
	workerCard,
} from "./worker-projection";
import { slotFromDisplayName, workerIdentity, type FellBack, type RosterEntry, type WorkerLaunch, type WorkerLaunchRef, type WorkerRoster, type WorkerWorkspace } from "./worker-roster";
import { projectOfSession, wearingProject } from "./projects";
import { ticketsOfRefs, toldAtLaunch } from "./worker-batches";
import type { WorkersProjection } from "./worker-projection";
import type { Caveman } from "./caveman";
import type { WorkerSkippedRung, WorkerStation, WorkerSession, WorkerTend } from "./worker-tend";

const NONE_AWAY: ReadonlySet<string> = new Set();

const utcWordsOf = (iso: string): string => {
	const at = new Date(iso).toISOString();
	return `${at.slice(0, 10)} ${at.slice(11, 16)} UTC`;
};

const skipWordsOf = (rung: WorkerSkippedRung): string => {
	if (rung.window === "signed_out") return `${rung.program} ${rung.account} (signed out)`;
	const spent = rung.until === null ? "spent" : `spent until ${utcWordsOf(rung.until)}`;
	return `${rung.program} ${rung.account} (${spent}, ${rung.window})`;
};

const skippedWordsOf = (from: { resetsAt: string; skipped?: readonly WorkerSkippedRung[] }): string => {
	if (from.skipped === undefined || from.skipped.length === 0) return `that account is spent until ${from.resetsAt}`;
	const words = from.skipped.map(skipWordsOf);
	const listed = words.length === 1 ? words[0] : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
	return `skipped ${listed}`;
};

const fallbackWordsOf = (from: { resetsAt: string; skipped?: readonly WorkerSkippedRung[]; modelChanged?: string }): string =>
	from.modelChanged === undefined ? skippedWordsOf(from) : `${skippedWordsOf(from)}; ${from.modelChanged}`;

export const ISOLATED_NAMESPACE = "workers";
export const SHARED_NAMESPACE = "workers-shared";

const sharedSlot = (repository: ManagedRepository, branch: string): string =>
	deterministicSlot(`tend-workers-shared\n${repository}\n${branch}`);

const activeReplacementOf = (
	entries: readonly RosterEntry[],
	retryOf: string,
	sessions: readonly WorkerSession[],
): RosterEntry | undefined =>
	entries.find(
		(entry) =>
			entry.retryOf === retryOf &&
			!isRetired(entry) &&
			!entry.launchFailure &&
			(entry.sessionId === undefined ||
				!laneAtRest(sessions.find((session) => session.id === entry.sessionId))),
	);

const parentOf = (
	supervisor: string | null,
	entries: readonly RosterEntry[],
	sessions: readonly WorkerSession[],
): string | undefined => {
	if (supervisor === null) return undefined;
	const rostered = entries.some((entry) => entry.sessionId === supervisor && !isRetired(entry));
	const own = sessions.some((session) => session.id === supervisor && session.hostedIn === undefined);
	return rostered && own ? supervisor : undefined;
};

const onSupervisorsBranch = (choice: WorkspaceChoice, supervising: RosterEntry | undefined): WorkspaceChoice => {
	const parent = supervising?.workspace;
	if (choice.mode !== "isolated" || (parent?.mode !== "isolated" && parent?.mode !== "inherited")) return choice;
	if (choice.repository !== undefined && choice.repository !== parent.repository) return choice;
	return { ...choice, repository: parent.repository, branch: choice.branch ?? parent.branch };
};

const isAwaitingLaunch = (entry: RosterEntry): boolean =>
	entry.sessionId === undefined &&
	entry.launch !== undefined &&
	entry.launchFailure === undefined &&
	entry.archived !== true;

export type Launched = { sessionId: string; slot: string };
export type LandedHandler = (tend: WorkerTend, ctx: WorkerStation, launched: Launched) => Promise<unknown>;

const NO_VOICE: Pick<Caveman, "worker" | "subWorker"> = { worker: {}, subWorker: {} };

export const createWorkerLaunches = ({
	roster,
	now,
	createSlot,
	admission: { policy, resolveModel, assertAllowedRepository },
	catalog: { validateModel },
	workspacesFor,
	depthLimit,
	thinkingLevel,
	voice = NO_VOICE,
	reconcile,
	discard,
}: {
	roster: WorkerRoster;
	now: () => string;
	createSlot: () => string;
	admission: WorkerAdmission;
	catalog: ModelCatalog;
	workspacesFor(tend: WorkerTend, namespace: string): ManagedWorkspaces;
	depthLimit: number | undefined;
	thinkingLevel: string | undefined;
	/** The caveman voice a Worker's conversation carries: a sub-Worker's when it has a parent. */
	voice?: Pick<Caveman, "worker" | "subWorker">;
	reconcile(tend: WorkerTend, ctx: WorkerStation): Promise<WorkersProjection>;
	discard(tend: WorkerTend, slot: string): Promise<void>;
}) => {
	const modelFor = (program: string | undefined, requested: string | undefined): string | undefined =>
		requested === undefined ? undefined : resolveModel(requested, program);
	const programFor = (selected: string | undefined): string | undefined => {
		if (selected !== undefined && !policy.offeredPrograms.includes(selected)) {
			throw new Error(`Workers does not offer the program "${selected}". Choose one of: ${policy.offeredPrograms.join(", ")}.`);
		}
		return selected;
	};
	type SelectionInput = Pick<DelegateWorkerInput, "program" | "model" | "thinkingLevel">;
	type ValidatedSelection = { readonly program: string | undefined; readonly model: string | undefined; readonly thinkingLevel: string | undefined; readonly fellBack: FellBack | undefined };
	const validatedSelections = new WeakSet<ValidatedSelection>();
	const fellBackOf = async (tend: WorkerTend, ctx: WorkerStation, program: string | undefined, modelRoute: string | undefined, thinkingLevel: string | undefined): Promise<FellBack | undefined> => {
		if (program === undefined || ctx.id === undefined || typeof tend.sessions.landing !== "function") return undefined;
		const landing = await tend.sessions.landing({
			stationId: ctx.id,
			program,
			...(modelRoute === undefined ? {} : { model: parseModelRoute(modelRoute) ?? { modelId: modelRoute } }),
			...(thinkingLevel === undefined ? {} : { thinkingLevel }),
		});
		if (landing.fallbackFrom === undefined) return undefined;
		const words = (parts: readonly (string | undefined)[]): string => parts.filter((part) => part !== undefined).join(" · ");
		const asked = words([program, modelRoute, thinkingLevel]);
		return {
			runsOn: words([landing.program, landing.model === undefined ? undefined : modelValueOf(landing.model), landing.thinkingLevel]),
			because: `asked for ${asked}; ${fallbackWordsOf(landing.fallbackFrom)}`,
		};
	};
	const validateSelection = async (tend: WorkerTend, ctx: WorkerStation, input: SelectionInput): Promise<ValidatedSelection> => {
		const program = programFor(input.program);
		const modelRoute = modelFor(program, input.model);
		await validateModel(tend, ctx, program, input.model, input.thinkingLevel);
		const fellBack = await fellBackOf(tend, ctx, program, modelRoute, input.thinkingLevel);
		const selected = { program, model: input.model, thinkingLevel: input.thinkingLevel, fellBack };
		validatedSelections.add(selected);
		return selected;
	};
	const policySelection = (input: SelectionInput): ValidatedSelection => {
		const selected = { program: programFor(input.program), model: input.model, thinkingLevel: input.thinkingLevel, fellBack: undefined };
		validatedSelections.add(selected);
		return selected;
	};
	const resumeLaunches = (
		tend: WorkerTend,
		ctx: WorkerStation,
		entries: readonly RosterEntry[],
	): void => {
		for (const entry of entries.filter(isAwaitingLaunch)) scheduleLaunch(tend, ctx, entry.slot);
	};

	type Provisioned = { workspace: WorkerWorkspace; created: boolean; namespace: string; slot: string };
	const provision = async (
		tend: WorkerTend,
		slot: string,
		choice: WorkspaceChoice,
	): Promise<Provisioned> => {
		if (choice.mode === "conversation") {
			return { workspace: { mode: "conversation" }, created: false, namespace: ISOLATED_NAMESPACE, slot };
		}
		if (choice.mode === "attached") {
			return {
				workspace: {
					mode: "shared",
					cwd: boundedText(choice.cwd, "attached workspace path", 1_000),
				},
				created: false,
				namespace: SHARED_NAMESPACE,
				slot,
			};
		}
		const repository = admittedRepositoryOf(choice, policy);
		const namespace = choice.mode === "shared" ? SHARED_NAMESPACE : ISOLATED_NAMESPACE;
		const branch = choice.branch ?? managedDefaultBranch(repository, policy.catalog);
		const workspaceSlot = choice.mode === "shared" ? sharedSlot(repository, branch) : slot;
		const prepared = await workspacesFor(tend, namespace).prepare({
			slot: workspaceSlot,
			repository,
			branch,
			...(namespace === ISOLATED_NAMESPACE ? {} : { warmSpare: false }),
		});
		return {
			workspace:
				choice.mode === "shared"
					? { mode: "shared", cwd: prepared.checkout }
					: {
							mode: "isolated",
							cwd: prepared.checkout,
							repository: prepared.repository,
							branch: prepared.branch,
						},
			created: prepared.created,
			namespace,
			slot: workspaceSlot,
		};
	};

	type AcceptedLaunch = { slot: string; fellBack: FellBack | undefined };
	const accept = async (
		ctx: WorkerStation,
		input: DelegateWorkerInput,
		program: string | undefined,
		fellBack: FellBack | undefined,
		retryOf?: string,
	): Promise<AcceptedLaunch> => {
		if (input.role !== "frontline" && input.role !== "background") {
			throw new Error("The worker role must be frontline or background.");
		}
		if (input.interactive !== undefined && typeof input.interactive !== "boolean") {
			throw new Error("The worker interactive flag must be boolean.");
		}
		const goal = validGoal(input.goal);
		const instruction = input.instruction === undefined ? undefined : validGoal(input.instruction, "worker instruction");
		const origin = validOrigin(input.origin);
		const model = modelFor(program, input.model);
		const laneThinkingLevel =
			input.thinkingLevel === undefined
				? thinkingLevel
				: boundedText(input.thinkingLevel, "worker thinking level", 80);
		const entries = reconciledEntries(await roster.entries(), ctx.sessions, NONE_AWAY);
		const supervisor =
			input.role === "background" && origin.kind === "session" ? origin.sessionId : null;
		const supervising =
			supervisor === null ? undefined : entries.find((entry) => entry.sessionId === supervisor);
		const requestedWorkspace = validWorkspaceChoice(onSupervisorsBranch(input.workspace ?? {
			mode: policy.allowedRepositories.length === 0 ? "conversation" : "isolated",
		}, supervising), policy.catalog);
		if (requestedWorkspace.mode === "shared") {
			throw new Error("New Workers require a private isolated clone.");
		}
		const choice: WorkspaceChoice =
			requestedWorkspace.mode === "attached" || requestedWorkspace.mode === "conversation"
				? requestedWorkspace
				: {
						...requestedWorkspace,
						repository: admittedRepositoryOf(requestedWorkspace, policy),
					};
		assertAllowedRepository(choice);
		if (supervising !== undefined && depthLimit !== undefined) {
			const bySession = bySessionId(entries);
			if (depthOf(supervising, bySession) + 1 > depthLimit) {
				throw new Error(`The worker delegation depth limit of ${depthLimit} has been reached.`);
			}
		}
		const supervisorRefs = (supervising?.launch ?? supervising?.recipe)?.refs ?? [];
		const inherited = input.refs === undefined || input.refs.length === 0 ? supervisorRefs : input.refs;
		const parentRefs = ctx.sessions.find((session) => session.id === supervisor)?.refs ?? supervisorRefs;
		const refs = wearingProject<WorkerLaunchRef>(inherited, projectOfSession(parentRefs));
		const requestId = input.requestId === undefined ? undefined : boundedText(input.requestId, "delegate request id", 128);
		const slot = createSlot();
		const root = supervising?.root ?? slot;
		const tickets = ticketsOfRefs(refs);
		const launch: WorkerLaunch = {
			workspace: choice,
			...(program === undefined ? {} : { program }),
			...(input.account === undefined ? {} : { account: boundedText(input.account, "worker account", 200) }),
			...(input.launchPreview === undefined ? {} : { launchPreview: input.launchPreview }),
			...(model === undefined ? {} : { model }),
			...(laneThinkingLevel === undefined ? {} : { thinkingLevel: laneThinkingLevel }),
			...(input.interactive === undefined ? {} : { interactive: input.interactive }),
			...(input.link === undefined ? {} : { link: validLink(input.link) }),
			...(refs.length === 0 ? {} : { refs: validWornRefs(refs) }),
			...(input.workflow === undefined ? {} : { workflow: validWorkflow(input.workflow) }),
		};
		return roster.mutate((current) => {
			const requested = requestId === undefined ? undefined : current.find((entry) => entry.requestId === requestId);
			if (requested !== undefined) return { entries: current, result: { slot: requested.slot, fellBack: requested.fellBack } };
			const existing = retryOf === undefined ? undefined : activeReplacementOf(current, retryOf, ctx.sessions);
			if (existing) {
				const activeRecipe = existing.launch ?? existing.recipe;
				if (
					activeRecipe?.model !== launch.model ||
					activeRecipe?.program !== launch.program ||
					activeRecipe?.account !== launch.account ||
					activeRecipe?.thinkingLevel !== launch.thinkingLevel
				)
					throw new Error(
						`Worker already has an active replacement: ${existing.slot}. Cancel it before changing the retry configuration.`,
					);
				return { entries: current, result: { slot: existing.slot, fellBack: existing.fellBack } };
			}
			return {
				entries: [
					...current,
					{
						slot,
						role: input.role,
						origin,
						supervisor,
						root,
						goal,
						...(instruction === undefined ? {} : { instruction }),
						launch,
						createdAt: now(),
						heard: { input: 0, mail: 0 },
						...(retryOf ? { retryOf } : {}),
						...(requestId === undefined ? {} : { requestId }),
						...(input.provisional === true ? { provisional: true } : {}),
						...(fellBack === undefined ? {} : { fellBack }),
						...(tickets.length === 0 ? {} : { tickets }),
						...(input.batch === undefined ? {} : { batch: input.batch }),
					},
				],
				result: { slot, fellBack },
			};
		});
	};

	const admitted = async (
		tend: WorkerTend,
		ctx: WorkerStation,
		input: DelegateWorkerInput,
		retryOf?: string,
		prevalidated?: ValidatedSelection,
	): Promise<AcceptedLaunch> => {
		const program = programFor(input.program);
		const selected = prevalidated ?? await validateSelection(tend, ctx, input);
		if (!validatedSelections.delete(selected) || selected.program !== program || selected.model !== input.model || selected.thinkingLevel !== input.thinkingLevel) {
			throw new Error("The worker program and model selection changed after validation.");
		}
		return accept(ctx, input, program, selected.fellBack, retryOf);
	};

	type LaunchControl = { retired(): boolean };
	const launchAttempts = new Map<string, Promise<Launched | undefined>>();
	const stoppedOnce = new Set<string>();
	const retiredSlots = new Set<string>();
	const retireSlot = (slot: string): void => {
		retiredSlots.add(slot);
	};
	const forgetRetired = (slot: string): void => {
		retiredSlots.delete(slot);
	};
	const isSlotRetired = (slot: string, entry: RosterEntry | undefined): boolean => retiredSlots.has(slot) || entry?.archived === true;
	const landedHandlers = new Set<LandedHandler>();
	const onLanded = (handler: LandedHandler): (() => void) => {
		landedHandlers.add(handler);
		return () => {
			landedHandlers.delete(handler);
		};
	};

	const standingOf = async (
		ctx: WorkerStation,
		slot: string,
	): Promise<{ adopted: Launched } | { accepted: RosterEntry & { launch: WorkerLaunch } }> => {
		const entry = (await roster.entries()).find((candidate) => candidate.slot === slot);
		if (entry === undefined) throw new Error(`No accepted Worker holds the slot ${slot}.`);
		const repaired = reconciledEntries([entry], ctx.sessions, NONE_AWAY)[0]!;
		if (repaired.sessionId !== undefined) {
			await roster.patch(slot, (candidate) => withAdoptedSession(candidate, repaired.sessionId!));
			return { adopted: { sessionId: repaired.sessionId, slot } };
		}
		if (entry.launchFailure !== undefined) throw new Error(entry.launchFailure.message);
		if (entry.launch === undefined) {
			throw new Error(`Worker ${slot} has no durable launch recipe.`);
		}
		return { accepted: { ...entry, launch: entry.launch } };
	};

	type Progress = { provisioned?: Provisioned; sessionId?: string };
	type Landing = "adopted" | "retired" | "gone";

	const runLaunch = async (
		tend: WorkerTend,
		ctx: WorkerStation,
		slot: string,
		control: LaunchControl,
	): Promise<Launched | undefined> => {
		const standing = await standingOf(ctx, slot);
		if ("adopted" in standing) return standing.adopted;
		if (control.retired() || isSlotRetired(slot, standing.accepted)) return undefined;
		const progress: Progress = {};
		try {
			const result = await launched(tend, ctx, standing.accepted, control, progress);
			stoppedOnce.delete(slot);
			return result;
		} catch (error) {
			if (progress.sessionId !== undefined) return { sessionId: progress.sessionId, slot };
			if (control.retired() || isSlotRetired(slot, (await roster.entries()).find((candidate) => candidate.slot === slot))) return undefined;
			if (isStoppedPass(error) && !stoppedOnce.has(slot)) {
				stoppedOnce.add(slot);
				throw error;
			}
			stoppedOnce.delete(slot);
			throw await recordedFailure(tend, slot, error, progress.provisioned);
		}
	};

	const launched = async (
		tend: WorkerTend,
		ctx: WorkerStation,
		accepted: RosterEntry & { launch: WorkerLaunch },
		control: LaunchControl,
		progress: Progress,
	): Promise<Launched | undefined> => {
		const { slot, launch } = accepted;
		const program = programFor(launch.program);
		const workspace = validWorkspaceChoice(launch.workspace, policy.catalog);
		assertAllowedRepository(workspace);
		const modelRoute = modelFor(program, launch.model);
		if (launch.program === undefined) {
			await validateModel(tend, ctx, program, launch.model, launch.thinkingLevel);
		}
		const provisioned = await provision(tend, slot, workspace);
		progress.provisioned = provisioned;
		if (control.retired()) return undefined;
		const isRetiredNow = await roster.mutate((current) => ({
			entries: current.map((candidate) =>
				candidate.slot === slot && candidate.sessionId === undefined && candidate.launchFailure === undefined
					? { ...candidate, workspace: provisioned.workspace }
					: candidate,
			),
			result: isSlotRetired(slot, current.find((candidate) => candidate.slot === slot)),
		}));
		if (isRetiredNow) {
			await discard(tend, slot);
			return undefined;
		}
		if (control.retired()) return undefined;
		const entries = await roster.entries();
		const entry = entries.find((candidate) => candidate.slot === slot);
		if (entry?.sessionId !== undefined) return { sessionId: entry.sessionId, slot };
		if (entry?.launchFailure !== undefined) throw new Error(entry.launchFailure.message);
		if (entry?.launch === undefined) throw new Error(`Worker ${slot} is no longer accepted.`);
		if (provisioned.workspace.mode === "foreign") {
			throw new Error(`Worker ${slot} has no managed checkout to launch in.`);
		}
		const parent = parentOf(entry.supervisor, entries, ctx.sessions);
		const session = await tend.sessions.spawn({
			displayName: boundedDisplayName(workerIdentity(slot), goalTitle(entry.goal)),
			subtitle: summaryLineOf(entry.goal),
			conversation: conversationOf(entry, launch, program, "cwd" in provisioned.workspace ? provisioned.workspace.cwd : undefined, modelRoute, parent === undefined ? voice.worker : voice.subWorker),
			...(launch.link === undefined ? {} : { link: launch.link }),
			...(launch.refs === undefined ? {} : { refs: launch.refs }),
			...(parent === undefined ? {} : { parent }),
			...(entry.provisional === true ? { unlisted: true } : {}),
		});
		progress.sessionId = session.id;
		const landing = await roster.mutate((current): { entries: RosterEntry[]; result: Landing } => {
			const candidate = current.find((each) => each.slot === slot);
			if (candidate === undefined) return { entries: current, result: "gone" };
			if (isSlotRetired(slot, candidate)) {
				return { entries: current.map((each) => (each === candidate ? { ...each, workspace: provisioned.workspace } : each)), result: "retired" };
			}
			return { entries: current.map((each) => (each === candidate ? withAdoptedSession(toldAtLaunch({ ...each, workspace: provisioned.workspace }, entry), session.id) : each)), result: "adopted" };
		});
		if (landing === "retired") {
			await tend.sessions.archive(session.id);
			return undefined;
		}
		if (landing === "gone" && entry.provisional === true) {
			await quietly(tend.sessions.delete(session.id));
			return undefined;
		}
		await quietly(
			tend.sessions.draw(session.id, workerCard({ role: entry.role, workspace: provisioned.workspace })),
		);
		if (entry.instruction !== undefined) {
			await tend.sessions.prompt({ id: session.id, message: entry.instruction, delivery: "steer", recall: entry.instruction }).catch((error: unknown) => {
				console.error(`[workers] ${slot}'s instruction did not reach its session ${session.id}: ${messageOf(error)}`);
			});
		}
		for (const handler of landedHandlers) await quietly(handler(tend, ctx, { sessionId: session.id, slot }));
		return { sessionId: session.id, slot };
	};

	const conversationOf = (
		entry: RosterEntry,
		launch: WorkerLaunch,
		program: string | undefined,
		cwd: string | undefined,
		modelRoute: string | undefined,
		skills: Skills,
	): Parameters<WorkerTend["sessions"]["spawn"]>[0]["conversation"] => ({
		...(cwd === undefined ? {} : { cwd }),
		...(program === undefined ? {} : { program }),
		...(launch.account === undefined ? {} : { account: launch.account }),
		...(launch.interactive === true
			? {}
			: { prompt: entry.goal }),
		...(modelRoute === undefined ? {} : { model: parseModelRoute(modelRoute) ?? { modelId: modelRoute } }),
		...(launch.thinkingLevel === undefined ? {} : { thinkingLevel: launch.thinkingLevel }),
		...(Object.keys(skills).length === 0 ? {} : { skills }),
		keepAlive: entry.provisional === true,
	});

	const recordedFailure = async (
		tend: WorkerTend,
		slot: string,
		error: unknown,
		provisioned: Provisioned | undefined,
	): Promise<Error> => {
		let message = messageOf(error);
		if (provisioned?.created === true && provisioned.namespace === ISOLATED_NAMESPACE) {
			try {
				await workspacesFor(tend, provisioned.namespace).remove(provisioned.slot);
			} catch (cleanupError) {
				message = `${message}; clone cleanup failed: ${messageOf(cleanupError)}`;
			}
		}
		const failure = { at: now(), message: message.slice(0, 2_000) };
		await roster.patch(slot, (candidate) =>
			candidate.sessionId === undefined ? { ...candidate, launchFailure: failure } : candidate,
		);
		return new Error(failure.message);
	};

	const launchSlot = (
		tend: WorkerTend,
		ctx: WorkerStation,
		slot: string,
		control: LaunchControl,
	): Promise<Launched | undefined> => {
		const active = launchAttempts.get(slot);
		if (active !== undefined) return active;
		const attempt = runLaunch(tend, ctx, slot, control);
		launchAttempts.set(slot, attempt);
		void attempt
			.finally(() => {
				if (launchAttempts.get(slot) === attempt) launchAttempts.delete(slot);
			})
			.catch(() => undefined);
		return attempt;
	};

	const delegate = async (
		tend: WorkerTend,
		ctx: WorkerStation,
		input: DelegateWorkerInput,
	): Promise<{ sessionId: string; slot: string }> => {
		const accepted = await admitted(tend, ctx, input);
		const launched = await launchSlot(tend, ctx, accepted.slot, { retired: () => false });
		if (launched === undefined) throw new Error("The Worker launch was retired.");
		return launched;
	};

	const adopt = async (session: {
		id: string;
		displayName: string;
		alive: boolean;
	}): Promise<{ slot: string } | undefined> => {
		if (isMigrated(session)) return undefined;
		const named = slotFromDisplayName(session.displayName);
		const goal = session.displayName.trim() === "" ? "moved in" : session.displayName.trim();
		return roster.mutate((entries) => {
			const known = entries.some(
				(entry) => entry.sessionId === session.id || (named !== undefined && entry.slot === named),
			);
			if (known) return { entries, result: undefined };
			const slot = createSlot();
			const entry: RosterEntry = {
				slot,
				role: "frontline",
				origin: { kind: "user" },
				supervisor: null,
				root: slot,
				goal: validGoal(goal),
				workspace: { mode: "foreign" },
				sessionId: session.id,
				createdAt: now(),
			};
			return { entries: [...entries, entry], result: { slot } };
		});
	};

	const scheduleLaunch = (tend: WorkerTend, ctx: WorkerStation, slot: string): void => {
		if (launchAttempts.has(slot)) return;
		let retired = false;
		const managed = tend.manage(() => ({
			result: launchSlot(tend, ctx, slot, { retired: () => retired }).catch(async (error) => {
				if (!retired) await quietly(reconcile(tend, ctx));
				throw error;
			}),
			teardown: () => {
				retired = true;
			},
		}));
		void managed.catch(() => undefined);
	};

	const enqueue = async (
		tend: WorkerTend,
		ctx: WorkerStation,
		input: DelegateWorkerInput,
		prevalidated?: ValidatedSelection,
	): Promise<{ status: "accepted"; slot: string; workerId: string } & Partial<FellBack>> => {
		const accepted = await admitted(tend, ctx, input, undefined, prevalidated);
		scheduleLaunch(tend, ctx, accepted.slot);
		return { status: "accepted", slot: accepted.slot, workerId: accepted.slot, ...accepted.fellBack };
	};


	return { delegate, enqueue, adopt, onLanded, retireSlot, forgetRetired, resumeLaunches, admitted, scheduleLaunch, validateSelection, policySelection };
};

export type WorkerLaunches = ReturnType<typeof createWorkerLaunches>;
