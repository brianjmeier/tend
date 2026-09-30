/**
 * The start protocol. A delegation is accepted durably before any clone,
 * remote command or process is touched; the launch then provisions the
 * workspace, spawns the conversation and adopts the session under its
 * `worker:<slot>` join key. An accepted recipe a crash interrupted resumes
 * on the next activation; a session that arrived here on its own is
 * adopted as a frontline Worker of the user's.
 */
import { messageOf, quietly } from "./errors";
import { boundedDisplayName } from "./display-name";
import { deterministicSlot, managedDefaultBranch, type ManagedRepository, type ManagedWorkspaces } from "./managed-workspaces";
import { parseModelRoute } from "./model-route";
import { goalTitle } from "./text";
import {
	admittedRepositoryOf,
	boundedText,
	validGoal,
	validLink,
	validOrigin,
	validRefs,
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
import { slotFromDisplayName, workerIdentity, type RosterEntry, type WorkerLaunch, type WorkerRoster, type WorkerWorkspace } from "./worker-roster";
import type { WorkersProjection } from "./worker-projection";
import type { WorkerStation, WorkerSession, WorkerTend } from "./worker-tend";

/** The isolated managed root: one private shallow clone per worker slot. */
export const ISOLATED_NAMESPACE = "workers";
/** Shared checkouts live apart so worker reclamation can never reach them. */
export const SHARED_NAMESPACE = "workers-shared";

/** One deterministic slot per shared checkout, so shared workers reuse it. */
const sharedSlot = (repository: ManagedRepository, branch: string): string =>
	deterministicSlot(`tend-workers-shared\n${repository}\n${branch}`);

/** The live replacement already standing for a retried slot, if any: not
 *  retired, not failed, and either still launching or not yet at rest. */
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

/** The tether on the wire (ledger 18 a / 57): a background Worker's parent
 *  is its supervisor when that supervisor is a rostered, present session of
 *  this station — a lane elsewhere delegates a peer. */
const parentOf = (
	supervisor: string | null,
	entries: readonly RosterEntry[],
	sessions: readonly WorkerSession[],
): string | undefined => {
	if (supervisor === null) return undefined;
	const rostered = entries.some((entry) => entry.sessionId === supervisor && !isRetired(entry));
	const present = sessions.some((session) => session.id === supervisor);
	return rostered && present ? supervisor : undefined;
};

/** An accepted recipe whose spawn has not happened yet, and may. */
const isAwaitingLaunch = (entry: RosterEntry): boolean =>
	entry.sessionId === undefined &&
	entry.launch !== undefined &&
	entry.launchFailure === undefined &&
	entry.archived !== true;

export type Launched = { sessionId: string; slot: string };
export type LandedHandler = (tend: WorkerTend, ctx: WorkerStation, launched: Launched) => Promise<unknown>;

export const createWorkerLaunches = ({
	roster,
	now,
	createSlot,
	admission: { policy, resolveModel, assertAllowedRepository },
	catalog: { validateModel },
	workspacesFor,
	depthLimit,
	thinkingLevel,
	reconcile,
}: {
	roster: WorkerRoster;
	now: () => string;
	createSlot: () => string;
	admission: WorkerAdmission;
	catalog: ModelCatalog;
	workspacesFor(tend: WorkerTend, namespace: string): ManagedWorkspaces;
	depthLimit: number | undefined;
	thinkingLevel: string | undefined;
	/** A launch that failed reconciles at once, so a visible supervisor gets its envelope without waiting for the loop. */
	reconcile(tend: WorkerTend, ctx: WorkerStation): Promise<WorkersProjection>;
}) => {
	/** A profile's implicit model belongs to its declared program. A Worker
	 * started on another program takes that program's own default instead. */
	const modelFor = (program: string, requested: string | undefined): string | undefined => {
		const admitted = resolveModel(requested, program);
		return requested === undefined && program !== policy.defaultProgram
			? undefined
			: admitted;
	};
	/** An old recipe had no program field because its machine supplied one.
	 *  On replay, the current declared default is the only program we can
	 *  verify; both it and an explicit choice pass the same offer check. */
	const programFor = (selected: string | undefined): string => {
		const program = selected ?? policy.defaultProgram;
		if (program === undefined) throw new Error("Workers offers no conversation program.");
		if (!policy.offeredPrograms.includes(program)) {
			throw new Error(`Workers does not offer the program "${program}". Choose one of: ${policy.offeredPrograms.join(", ")}.`);
		}
		return program;
	};
	type SelectionInput = Pick<DelegateWorkerInput, "program" | "model" | "thinkingLevel">;
	type ValidatedSelection = { readonly program: string; readonly model: string | undefined; readonly thinkingLevel: string | undefined };
	const validatedSelections = new WeakSet<ValidatedSelection>();
	/** The same program, policy and live catalog judgment used at admission. */
	const validateSelection = async (tend: WorkerTend, ctx: WorkerStation, input: SelectionInput): Promise<ValidatedSelection> => {
		const program = programFor(input.program);
		modelFor(program, input.model);
		await validateModel(tend, ctx, program, input.model, input.thinkingLevel);
		const selected = { program, model: input.model, thinkingLevel: input.thinkingLevel };
		validatedSelections.add(selected);
		return selected;
	};
	/**
	 * Resume every accepted recipe without awaiting its hardware-bound work.
	 * One activation coalesces by slot; a replacement activation either sees
	 * the stable session identity or continues the still-durable recipe.
	 */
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

	type AcceptedLaunch = { slot: string };
	const accept = async (
		ctx: WorkerStation,
		input: DelegateWorkerInput,
		program: string,
		retryOf?: string,
	): Promise<AcceptedLaunch> => {
		if (input.role !== "frontline" && input.role !== "background") {
			throw new Error("The worker role must be frontline or background.");
		}
		if (input.interactive !== undefined && typeof input.interactive !== "boolean") {
			throw new Error("The worker interactive flag must be boolean.");
		}
		const goal = validGoal(input.goal);
		const origin = validOrigin(input.origin);
		const model = modelFor(program, input.model);
		const laneThinkingLevel =
			input.thinkingLevel === undefined
				? thinkingLevel
				: boundedText(input.thinkingLevel, "worker thinking level", 80);
		// A repository-free profile starts a conversation; existing shared
		// recipes still revive below, but no new delegation may create one.
		const requestedWorkspace = validWorkspaceChoice(input.workspace ?? {
			mode: policy.allowedRepositories.length === 0 ? "conversation" : "isolated",
		}, policy.catalog);
		if (requestedWorkspace.mode === "shared") {
			throw new Error("New Workers require a private isolated clone.");
		}
		// Resolve the default when accepting the goal. A profile change before
		// provisioning must not move an already accepted goal to another repo.
		const choice: WorkspaceChoice =
			requestedWorkspace.mode === "attached" || requestedWorkspace.mode === "conversation"
				? requestedWorkspace
				: {
						...requestedWorkspace,
						repository: admittedRepositoryOf(requestedWorkspace, policy),
					};
		assertAllowedRepository(choice);
		const entries = reconciledEntries(await roster.entries(), ctx.sessions);
		const supervisor =
			input.role === "background" && origin.kind === "session" ? origin.sessionId : null;
		const supervising =
			supervisor === null ? undefined : entries.find((entry) => entry.sessionId === supervisor);
		// Refuse before accepting, so invalid lineage cannot leave a durable job.
		if (supervising !== undefined && depthLimit !== undefined) {
			const bySession = bySessionId(entries);
			if (depthOf(supervising, bySession) + 1 > depthLimit) {
				throw new Error(`The worker delegation depth limit of ${depthLimit} has been reached.`);
			}
		}
		const requestId = input.requestId === undefined ? undefined : boundedText(input.requestId, "delegate request id", 128);
		const slot = createSlot();
		const root = supervising?.root ?? slot;
		const launch: WorkerLaunch = {
			workspace: choice,
			program,
			...(model === undefined ? {} : { model }),
			...(laneThinkingLevel === undefined ? {} : { thinkingLevel: laneThinkingLevel }),
			...(input.interactive === undefined ? {} : { interactive: input.interactive }),
			...(input.link === undefined ? {} : { link: validLink(input.link) }),
			...(input.refs === undefined || input.refs.length === 0 ? {} : { refs: validRefs(input.refs) }),
			...(input.workflow === undefined ? {} : { workflow: validWorkflow(input.workflow) }),
		};
		// This atomic write is the acknowledgement boundary. No clone, remote
		// command, or session process is touched before the recipe is durable.
		return roster.mutate((current) => {
			const requested = requestId === undefined ? undefined : current.find((entry) => entry.requestId === requestId);
			if (requested !== undefined) return { entries: current, result: { slot: requested.slot } };
			// A repeated recovery call must not race into two live replacements.
			const existing = retryOf === undefined ? undefined : activeReplacementOf(current, retryOf, ctx.sessions);
			if (existing) {
				const activeRecipe = existing.launch ?? existing.recipe;
				if (
					activeRecipe?.model !== launch.model ||
					activeRecipe?.program !== launch.program ||
					activeRecipe?.thinkingLevel !== launch.thinkingLevel
				)
					throw new Error(
						`Worker already has an active replacement: ${existing.slot}. Cancel it before changing the retry configuration.`,
					);
				return { entries: current, result: { slot: existing.slot } };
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
						launch,
						createdAt: now(),
						...(retryOf ? { retryOf } : {}),
						...(requestId === undefined ? {} : { requestId }),
						...(input.provisional === true ? { provisional: true } : {}),
					},
				],
				result: { slot },
			};
		});
	};

	/** A launch the catalog and the policy admit, then accepted durably. */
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
		return accept(ctx, input, program, retryOf);
	};

	type LaunchControl = { retired(): boolean };
	const launchAttempts = new Map<string, Promise<Launched | undefined>>();
	const landedHandlers = new Set<LandedHandler>();
	/** Told the moment a launch lands a fresh session, before the launch
	 *  answers; a handler's failure is its own, never the launch's. */
	const onLanded = (handler: LandedHandler): (() => void) => {
		landedHandlers.add(handler);
		return () => {
			landedHandlers.delete(handler);
		};
	};

	/** The accepted entry a launch works from — or, when a `worker:<slot>`
	 *  session already stands for it, that session adopted: the spawn won
	 *  before a crash took the record. */
	const standingOf = async (
		ctx: WorkerStation,
		slot: string,
	): Promise<{ adopted: Launched } | { accepted: RosterEntry & { launch: WorkerLaunch } }> => {
		const entry = (await roster.entries()).find((candidate) => candidate.slot === slot);
		if (entry === undefined) throw new Error(`No accepted Worker holds the slot ${slot}.`);
		const repaired = reconciledEntries([entry], ctx.sessions)[0]!;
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

	/** How far a launch got, read by its failure: a clone it created is
	 *  reclaimed, a session it spawned is kept whatever failed after. */
	type Progress = { provisioned?: Provisioned; sessionId?: string };

	const runLaunch = async (
		tend: WorkerTend,
		ctx: WorkerStation,
		slot: string,
		control: LaunchControl,
	): Promise<Launched | undefined> => {
		const standing = await standingOf(ctx, slot);
		if ("adopted" in standing) return standing.adopted;
		if (control.retired()) return undefined;
		const progress: Progress = {};
		try {
			return await launched(tend, ctx, standing.accepted, control, progress);
		} catch (error) {
			if (progress.sessionId !== undefined) return { sessionId: progress.sessionId, slot };
			if (control.retired()) return undefined;
			throw await recordedFailure(tend, slot, error, progress.provisioned);
		}
	};

	/** Provision, spawn, adopt. A persisted recipe is input too: a profile may
	 *  have changed while this accepted launch waited for a replacement
	 *  activation, so it is re-admitted before a clone or a process is touched
	 *  and replay cannot bypass policy. */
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
		// A legacy recipe has no recorded program, so check its stored model
		// against the current default's live catalog when one is available.
		// Explicit recipes already passed that catalog at acceptance; a second
		// read could revoke an accepted launch between admission and spawn.
		if (launch.program === undefined) {
			await validateModel(tend, ctx, program, launch.model, launch.thinkingLevel);
		}
		const provisioned = await provision(tend, slot, workspace);
		progress.provisioned = provisioned;
		if (control.retired()) return undefined;
		await roster.patch(slot, (candidate) =>
			candidate.sessionId === undefined && candidate.launchFailure === undefined
				? { ...candidate, workspace: provisioned.workspace }
				: candidate,
		);
		if (control.retired()) return undefined;
		const entries = await roster.entries();
		const entry = entries.find((candidate) => candidate.slot === slot);
		if (entry?.sessionId !== undefined) return { sessionId: entry.sessionId, slot };
		if (entry?.launchFailure !== undefined) throw new Error(entry.launchFailure.message);
		if (entry?.launch === undefined) throw new Error(`Worker ${slot} is no longer accepted.`);
		/* A foreign workspace belongs to an adopted session, never a launch. */
		if (provisioned.workspace.mode === "foreign") {
			throw new Error(`Worker ${slot} has no managed checkout to launch in.`);
		}
		const parent = parentOf(entry.supervisor, entries, ctx.sessions);
		const session = await tend.sessions.spawn({
			displayName: boundedDisplayName(workerIdentity(slot), goalTitle(entry.goal)),
			subtitle: entry.goal,
			conversation: conversationOf(entry, launch, program, "cwd" in provisioned.workspace ? provisioned.workspace.cwd : undefined, modelRoute),
			...(launch.link === undefined ? {} : { link: launch.link }),
			...(launch.refs === undefined ? {} : { refs: launch.refs }),
			...(parent === undefined ? {} : { parent }),
			...(entry.provisional === true ? { unlisted: true } : {}),
		});
		progress.sessionId = session.id;
		const isAdopted = await roster.mutate((current) => ({
			entries: current.map((candidate) =>
				candidate.slot === slot ? withAdoptedSession({ ...candidate, workspace: provisioned.workspace }, session.id) : candidate,
			),
			result: current.some((candidate) => candidate.slot === slot),
		}));
		/* A draft let go while its session was spawning: nobody holds the session. */
		if (!isAdopted && entry.provisional === true) {
			await quietly((async () => {
				await tend.sessions.archive(session.id);
				await tend.sessions.delete(session.id);
			})());
			return undefined;
		}
		// Drawing is presentation, not launch authority. A later arrival or loop
		// redraw repairs a transient refusal without turning a live Worker into
		// a false startup failure.
		await quietly(
			tend.sessions.draw(session.id, workerCard({ role: entry.role, workspace: provisioned.workspace })),
		);
		for (const handler of landedHandlers) await quietly(handler(tend, ctx, { sessionId: session.id, slot }));
		return { sessionId: session.id, slot };
	};

	/** The conversation a lane opens with: its checkout, its delegator's goal
	 *  word for word unless it is interactive, and the route and level the
	 *  recipe carries. */
	const conversationOf = (
		entry: RosterEntry,
		launch: WorkerLaunch,
		program: string,
		cwd: string | undefined,
		modelRoute: string | undefined,
	): Parameters<WorkerTend["sessions"]["spawn"]>[0]["conversation"] => ({
		...(cwd === undefined ? {} : { cwd }),
		program,
		...(launch.interactive === true
			? {}
			: { prompt: entry.goal }),
		...(modelRoute === undefined ? {} : { model: parseModelRoute(modelRoute) ?? { provider: "", modelId: modelRoute } }),
		...(launch.thinkingLevel === undefined ? {} : { thinkingLevel: launch.thinkingLevel }),
	});

	/** A launch that failed before it had a session: the clone it created is
	 *  removed, the failure is made durable, and the launch throws its words. */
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

	/**
	 * Adopt a session that arrived here on its own — dragged in from another
	 * station — as an ordinary frontline Worker: the user's, no supervisor, its
	 * display name for a goal, and a `foreign` workspace because it keeps
	 * working wherever it already was (Tend provisioned nothing there, so
	 * nothing is ever reclaimed or restored). The record joins on the session
	 * id, not the `worker:<slot>` name: the name it arrived with is a real
	 * name, and renaming it would throw that away. Idempotent — a session the
	 * roster already knows (by id or by join key) is left alone, and so is a
	 * migrated conversation.
	 */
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

	/** Admit hardware-bound launch work to the activation's managed scope, then
	 * deliberately forget its result. Retirement marks this attempt before the
	 * replacement activation starts; the durable recipe remains the handoff. */
	const scheduleLaunch = (tend: WorkerTend, ctx: WorkerStation, slot: string): void => {
		if (launchAttempts.has(slot)) return;
		let retired = false;
		const managed = tend.manage(() => ({
			result: launchSlot(tend, ctx, slot, { retired: () => retired }).catch(async (error) => {
				// Failure is already durable. Reconcile immediately so a visible
				// supervisor gets its terminal envelope without waiting for the loop.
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
	): Promise<{ status: "accepted"; slot: string; workerId: string }> => {
		const accepted = await admitted(tend, ctx, input, undefined, prevalidated);
		scheduleLaunch(tend, ctx, accepted.slot);
		return { status: "accepted", slot: accepted.slot, workerId: accepted.slot };
	};


	return { delegate, enqueue, adopt, onLanded, resumeLaunches, admitted, scheduleLaunch, validateSelection };
};

export type WorkerLaunches = ReturnType<typeof createWorkerLaunches>;
