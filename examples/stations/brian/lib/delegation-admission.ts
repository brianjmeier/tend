/**
 * What a delegation admits. The input a station hands `delegate` is born
 * valid here or refuses to be born in its own sentence — the goal, the
 * origin, the link and refs, the workspace choice — and the profile's
 * policy is the door a model route and a repository pass through.
 */
import { CONTROLS } from "./decode";
import { isManagedRepository, type ManagedRepositories, type ManagedRepository } from "./managed-workspaces";
import { validModelRoute } from "./model-route";
import { goalTitle } from "./text";
import { REPOSITORY_NOT_CONFIGURED } from "./workflow-settings";
import type { WorkerLaunchLink, WorkerLaunchRef, WorkerLaunchWorkflow, WorkerOrigin, WorkerRole } from "./worker-roster";

export type WorkspaceChoice =
	/** A conversation with no checkout or repository. */
	| { mode: "conversation" }
	| { mode: "shared"; repository?: ManagedRepository; branch?: string }
	| { mode: "isolated"; repository?: ManagedRepository; branch?: string }
	/** A checkout the delegating station already prepared and still owns — the
	 *  per-pull-request review clone. It is recorded as shared, so nothing
	 *  here ever provisions or reclaims it: the owning station decides when
	 *  the last session is out. Never offered on an action's wire input. */
	| { mode: "attached"; cwd: string };

export type DelegateWorkerInput = {
	role: WorkerRole;
	goal: string;
	origin: WorkerOrigin;
	/** Exact offered program, selected by the caller or the user's start intake. */
	program?: string;
	workspace?: WorkspaceChoice;
	/** An exact model choice for this Worker's program, e.g. `provider/model`
	 * or a bare alias that program lists and the profile admits.
	 *  Absent means the launching model profile's own main model. */
	model?: string;
	/** Per-lane Pi reasoning level. A caller override wins over the factory
	 * default and is carried by the durable launch recipe. */
	thinkingLevel?: string;
	/** An interactive Worker gets no brief: Pi opens waiting, and whoever sits
	 *  at the terminal speaks the goal themselves. Everything else — clone,
	 *  roster, lifecycle — is the ordinary delegation. */
	interactive?: boolean;
	/** Delegate from a shape (h4): the shape links at spawn — it rides the
	 *  durable launch so a resumed launch still links. */
	link?: WorkerLaunchLink;
	/** What the Worker is on — the ticket it builds — worn from spawn as the
	 *  session's refs; rides the durable launch like the link. At most eight. */
	refs?: WorkerLaunchRef[];
	/** The workflow node the landed session goes into; rides the durable launch like the link. */
	workflow?: WorkerLaunchWorkflow;
	/** The durable request another station asked for this Worker by (lib/delegate-requests): admission is idempotent on it, so a replay answers with the slot it already started. */
	requestId?: string;
	/** A New worker draft (lib/worker-drafts): spawned unlisted, locked by its first word. */
	provisional?: boolean;
};

/** The same rule for prose, minus the two characters prose is made of. */
const PROSE_CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029]/;
/** Pi's reasoning levels, as a lane may be asked to wear one. */
export const THINKING_LEVELS: readonly string[] = ["off", "minimal", "low", "medium", "high", "xhigh"];

export const boundedText = (value: string, noun: string, maximum: number): string => {
	const trimmed = value.trim();
	if (trimmed.length === 0 || trimmed.length > maximum || CONTROLS.test(trimmed)) {
		throw new Error(`The ${noun} must be between 1 and ${maximum} characters.`);
	}
	return trimmed;
};

/**
 * A worker goal, which is prose.
 *
 * A goal is a label in the roster AND, for a station that says so with its own
 * `brief`, the whole brief the collaborator is launched with — the fix
 * folds send a multi-line one. So line breaks and tabs are content here, and
 * every other control character is still refused. Line endings are normalised
 * so text pasted from anywhere cannot refuse a launch over its newlines.
 */
export const validGoal = (value: string, noun = "worker goal"): string => {
	const normalized = value.replace(/\r\n?/g, "\n").trim();
	if (normalized.length === 0 || PROSE_CONTROL.test(normalized)) {
		throw new Error(`The ${noun} must be nonempty text without control characters other than line breaks and tabs.`);
	}
	return normalized;
};

/** A link names a board and a shape; the session is the caller's when absent. */
export const validLink = (link: WorkerLaunchLink): WorkerLaunchLink => {
	const board = boundedText(link.board, "link board", 200);
	const shape = boundedText(link.shape, "link shape", 200);
	return {
		...(link.session === undefined
			? {}
			: { session: boundedText(link.session, "link session", 200) }),
		board,
		shape,
	};
};

/** The daemon bounds a ref at the verb; the same bounds here, so a bad ref refuses the launch before anything durable is written. */
const REFS_AT_MOST = 8;
const REF_KIND = /^[a-z][a-z0-9-]{0,39}$/;
const validRef = (ref: WorkerLaunchRef): WorkerLaunchRef => {
	if (!REF_KIND.test(ref.kind)) throw new Error(`The ref kind "${ref.kind}" is not a lowercase word.`);
	const id = boundedText(ref.id, "ref id", 200);
	const url = ref.url === undefined ? undefined : boundedText(ref.url, "ref url", 2048);
	if (url !== undefined && !/^https?:\/\/\S+$/.test(url)) throw new Error("The ref url must be an http(s) URL.");
	const target = ref.target === undefined ? undefined : { station: boundedText(ref.target.station, "ref target station", 80), desk: boundedText(ref.target.desk, "ref target desk", 200) };
	return { kind: ref.kind, id, ...(url === undefined ? {} : { url }), ...(target === undefined ? {} : { target }) };
};
/** A workflow destination as the launch keeps it: bounded ids, nothing read. */
export const validWorkflow = (workflow: WorkerLaunchWorkflow): WorkerLaunchWorkflow => ({
	owner: boundedText(workflow.owner, "workflow owner", 200),
	node: boundedText(workflow.node, "workflow node", 40),
	...(workflow.from === undefined ? {} : { from: boundedText(workflow.from, "workflow from", 40) }),
	...(workflow.handoff === undefined ? {} : { handoff: boundedText(workflow.handoff, "workflow handoff", 80) }),
});

export const validRefs = (refs: WorkerLaunchRef[]): WorkerLaunchRef[] => {
	if (refs.length > REFS_AT_MOST) throw new Error(`A Worker wears at most ${REFS_AT_MOST} refs.`);
	return refs.map(validRef);
};

/**
 * A Tend session id, as the wire stamped it.
 *
 * This is a different namespace from a Pi conversation id: Tend mints
 * `sess-<short>`, Pi mints a UUID, and only the latter is a UUID. An origin's
 * session id is never user input — it comes from the authenticated caller —
 * so what is checked is that it is a bounded, printable, single-token id fit
 * to live in the roster, not that it wears Pi's shape.
 */
const validTendSessionId = (value: string): string => {
	if (value.length === 0 || value.length > 200 || /[^\x21-\x7e]/.test(value)) {
		throw new Error("The Tend session id is invalid.");
	}
	return value;
};

export const validOrigin = (origin: WorkerOrigin): WorkerOrigin => {
	if (origin.kind === "user") return { kind: "user" };
	if (origin.kind === "session") {
		return { kind: "session", sessionId: validTendSessionId(origin.sessionId) };
	}
	if (origin.kind === "station") {
		return {
			kind: "station",
			stationId: boundedText(origin.stationId, "delegating station id", 80),
			goal: validGoal(origin.goal, "delegating station goal"),
		};
	}
	throw new Error("The delegation origin is invalid.");
};

export const validWorkspaceChoice = (
	choice: WorkspaceChoice,
	catalog: ManagedRepositories,
): WorkspaceChoice => {
	if (choice.mode === "attached") {
		return {
			mode: "attached",
			cwd: boundedText(choice.cwd, "attached workspace path", 1_000),
		};
	}
	if (choice.mode === "conversation") {
		if ("repository" in choice || "branch" in choice || "cwd" in choice) {
			throw new Error("A conversation-only Worker cannot name a repository, branch, or workspace path.");
		}
		return { mode: "conversation" };
	}
	if (choice.mode !== "shared" && choice.mode !== "isolated") {
		throw new Error("The worker workspace mode must be conversation, shared, or isolated.");
	}
	if (choice.repository !== undefined && !isManagedRepository(choice.repository, catalog)) {
		throw new Error("The managed workspace repository is invalid.");
	}
	return {
		mode: choice.mode,
		...(choice.repository === undefined ? {} : { repository: choice.repository }),
		...(choice.branch === undefined
			? {}
			: { branch: boundedText(choice.branch, "worker workspace branch", 255) }),
	};
};

/** The profile-specific boundary around every durable Worker launch. */
export type WorkerAdmissionPolicy = {
	/** The declared conversation program when no start selected another. */
	defaultProgram?: string;
	/** Programs this station's machine offers for conversation launches. */
	offeredPrograms: readonly string[];
	defaultRepository?: ManagedRepository;
	allowedRepositories: readonly ManagedRepository[];
	catalog: ManagedRepositories;
	/** Returns an admitted routed model, or refuses the request. */
	resolveModel(requested?: string): string | undefined;
	/** Explicit authored policy for a program's bare model aliases. Absent
	 * keeps them refused; Pi always requires its provider/model route. */
	allowBareModel?(program: string, value: string): boolean;
};

/** An omitted managed repository resolves only when there is exactly one. */
export const admittedRepositoryOf = (
	choice: { repository?: ManagedRepository },
	policy: WorkerAdmissionPolicy,
): ManagedRepository => {
	if (choice.repository !== undefined) return choice.repository;
	if (policy.allowedRepositories.length === 0) throw new Error(REPOSITORY_NOT_CONFIGURED);
	if (policy.allowedRepositories.length > 1) {
		throw new Error("Choose a repository for this Worker; several managed repositories are configured.");
	}
	return policy.allowedRepositories[0]!;
};

/** The policy's door, checked once when the delegation is made: the routes
 *  and repositories a launch may pass with. */
export const admissionOf = (policy: WorkerAdmissionPolicy) => {
	if (policy.defaultRepository !== undefined) {
		if (!isManagedRepository(policy.defaultRepository, policy.catalog)) {
			throw new Error("The worker policy default repository is invalid.");
		}
		if (
			policy.allowedRepositories.some((repository) => !isManagedRepository(repository, policy.catalog)) ||
			!policy.allowedRepositories.includes(policy.defaultRepository)
		) {
			throw new Error("The worker policy repositories are invalid.");
		}
	}

	const resolveModel = (requested: string | undefined, program?: string): string | undefined => {
		if (requested !== undefined && !requested.includes("/")) {
			if (program === undefined || program === "pi" ||
				!policy.allowBareModel?.(program, requested) ||
				requested.length > 200 || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(requested)) {
				throw new Error("The worker model is refused by policy.");
			}
			return requested;
		}
		const resolved = policy.resolveModel(requested);
		if (resolved === undefined) {
			if (requested !== undefined) throw new Error("The worker model is refused by policy.");
			return undefined;
		}
		return validModelRoute(resolved);
	};

	/** A catalog route the policy admits as itself. */
	const isAdmittedRoute = (route: string, program?: string): boolean => {
		try {
			return resolveModel(route, program) === route;
		} catch {
			return false;
		}
	};

	const assertAllowedRepository = (choice: WorkspaceChoice): void => {
		if (choice.mode === "attached" || choice.mode === "conversation") return;
		const repository = admittedRepositoryOf(choice, policy);
		if (!policy.allowedRepositories.includes(repository)) {
			throw new Error("The managed workspace repository is not allowed.");
		}
	};

	return { policy, resolveModel, isAdmittedRoute, assertAllowedRepository };
};

export type WorkerAdmission = ReturnType<typeof admissionOf>;
