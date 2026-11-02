import { CONTROLS } from "./decode";
import { isLeadRef } from "./lead-ref";
import type { AgentLaunchPreview } from "tend";
import { isManagedRepository, type ManagedRepositories, type ManagedRepository } from "./managed-workspaces";
import { validModelRoute } from "./model-route";
import { PROJECT_REF_KIND } from "./projects";
import { goalTitle } from "./text";
import { REPOSITORY_NOT_CONFIGURED } from "./workflow-settings";
import type { WorkerBatch, WorkerLaunchLink, WorkerLaunchRef, WorkerLaunchWorkflow, WorkerOrigin, WorkerRole } from "./worker-roster";

export type WorkspaceChoice =
	| { mode: "conversation" }
	| { mode: "shared"; repository?: ManagedRepository; branch?: string }
	| { mode: "isolated"; repository?: ManagedRepository; branch?: string }
	| { mode: "attached"; cwd: string };

export type DelegateWorkerInput = {
	role: WorkerRole;
	goal: string;
	/** The person's own words for the worker, said after the goal as their own turn. */
	instruction?: string;
	origin: WorkerOrigin;
	program?: string;
	account?: string;
	launchPreview?: AgentLaunchPreview;
	workspace?: WorkspaceChoice;
	model?: string;
	thinkingLevel?: string;
	interactive?: boolean;
	link?: WorkerLaunchLink;
	refs?: WorkerLaunchRef[];
	workflow?: WorkerLaunchWorkflow;
	requestId?: string;
	provisional?: boolean;
	batch?: WorkerBatch;
};

const PROSE_CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029]/;
export const THINKING_LEVELS: readonly string[] = ["off", "minimal", "low", "medium", "high", "xhigh"];

export const boundedText = (value: string, noun: string, maximum: number): string => {
	const trimmed = value.trim();
	if (trimmed.length === 0 || trimmed.length > maximum || CONTROLS.test(trimmed)) {
		throw new Error(`The ${noun} must be between 1 and ${maximum} characters.`);
	}
	return trimmed;
};

export const validGoal = (value: string, noun = "worker goal"): string => {
	const normalized = value.replace(/\r\n?/g, "\n").trim();
	if (normalized.length === 0 || PROSE_CONTROL.test(normalized)) {
		throw new Error(`The ${noun} must be nonempty text without control characters other than line breaks and tabs.`);
	}
	return normalized;
};

/** Text a station passes on (a report, a spec) with every character validGoal refuses written out as `\uXXXX`. */
export const speakableGoal = (value: string): string =>
	value.replace(new RegExp(PROSE_CONTROL.source, "g"), (control) => `\\u${control.charCodeAt(0).toString(16).padStart(4, "0")}`);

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
export const validWorkflow = (workflow: WorkerLaunchWorkflow): WorkerLaunchWorkflow => ({
	owner: boundedText(workflow.owner, "workflow owner", 200),
	node: boundedText(workflow.node, "workflow node", 40),
	...(workflow.from === undefined ? {} : { from: boundedText(workflow.from, "workflow from", 40) }),
	...(workflow.handoff === undefined ? {} : { handoff: boundedText(workflow.handoff, "workflow handoff", 80) }),
});

/** The refs a Worker launches wearing: what its caller gave, and the
 *  project a station stamped from its ticket or its parent. */
export const validWornRefs = (refs: WorkerLaunchRef[]): WorkerLaunchRef[] => {
	if (refs.length > REFS_AT_MOST) throw new Error(`A Worker wears at most ${REFS_AT_MOST} refs.`);
	if (refs.some(isLeadRef)) throw new Error("A lead's role is its station's to give: a delegated Worker never wears a lead's ref.");
	return refs.map(validRef);
};

/** The refs a caller gives a Worker: never a lead's, never a project's. */
export const validRefs = (refs: WorkerLaunchRef[]): WorkerLaunchRef[] => {
	if (refs.some((ref) => ref.kind === PROJECT_REF_KIND)) throw new Error("A project follows the ticket: a Worker wears one only as its ticket's or its parent's, stamped by its station.");
	return validWornRefs(refs);
};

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

export type WorkerAdmissionPolicy = {
	offeredPrograms: readonly string[];
	defaultRepository?: ManagedRepository;
	allowedRepositories: readonly ManagedRepository[];
	catalog: ManagedRepositories;
	resolveModel(requested?: string): string | undefined;
	allowBareModel?(program: string, value: string): boolean;
};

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
