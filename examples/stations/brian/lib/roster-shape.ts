import { exactKeys, isRecord, opt, renamedKey } from "./decode";
import type { ManagedRepositories } from "./managed-workspaces";
import type {
	CleanupIntent,
	RosterEntry,
	WorkerLaunch,
	WorkerLaunchLink,
	WorkerLaunchRef,
	WorkerLaunchWorkflow,
	WorkerLaunchWorkspace,
	WorkerOrigin,
	WorkerRole,
	WorkerWorkspace,
} from "./roster-entry";
import type { WorkerResult } from "./worker-diagnostics";

/**
 * What a roster file must say to be read as one. Every reader refuses with
 * the one sentence below: a key the roster never knew, a field of the wrong
 * kind, a status outside the four — the whole file is refused, never a line
 * of it guessed at. The retired wake stamps are the one exception, read past.
 */

export const ROSTER_SHAPE_ERROR = "The Workers roster file is not valid Workers state.";

const shape = (): never => {
	throw new Error(ROSTER_SHAPE_ERROR);
};

const text = (value: unknown): string =>
	typeof value !== "string" || value.length === 0 ? shape() : value;

const count = (value: unknown): number =>
	typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 ? shape() : value;

const flag = (value: unknown): boolean => (typeof value !== "boolean" ? shape() : value);

const exactly = (
	value: unknown,
	required: readonly string[],
	optional: readonly string[] = [],
): Record<string, unknown> => (isRecord(value) && exactKeys(value, required, optional) ? value : shape());

/** One optional field, read only when the record carries it. */
const optional = <K extends string, V>(
	record: Record<string, unknown>,
	key: K,
	read: (value: unknown) => V,
): { [P in K]?: V } => opt(key, record[key] === undefined ? undefined : read(record[key]));

/** The optional fields of one kind, each read only when the record carries it. */
const fields = <K extends string, V>(
	record: Record<string, unknown>,
	keys: readonly K[],
	read: (value: unknown) => V,
): { [P in K]?: V } =>
	keys.reduce((all, key) => ({ ...all, ...optional(record, key, read) }), {} as { [P in K]?: V });

/* A roster written before the station rename spells a station origin
   `{ kind: "context", contextId }` and a desk target `{ context, desk }`;
   it reads as the same station, and the next write says station. */
const stationOrigin = (value: unknown): unknown =>
	isRecord(value) && value.kind === "context" ? renamedKey({ ...value, kind: "station" }, "contextId", "stationId") : value;

const exactOrigin = (raw: unknown): WorkerOrigin => {
	const value = stationOrigin(raw);
	const record = exactly(value, ["kind"], ["sessionId", "stationId", "goal"]);
	if (record.kind === "user") {
		exactly(value, ["kind"]);
		return { kind: "user" };
	}
	if (record.kind === "session") {
		exactly(value, ["kind", "sessionId"]);
		return { kind: "session", sessionId: text(record.sessionId) };
	}
	if (record.kind === "station") {
		exactly(value, ["kind", "stationId", "goal"]);
		return {
			kind: "station",
			stationId: text(record.stationId),
			goal: text(record.goal),
		};
	}
	return shape();
};

const exactWorkspace = (value: unknown): WorkerWorkspace => {
	const record = exactly(value, ["mode"], ["cwd", "repository", "branch", "clone"]);
	if (record.mode === "conversation") {
		exactly(value, ["mode"]);
		return { mode: "conversation" };
	}
	if (record.mode === "foreign") {
		exactly(value, ["mode"]);
		return { mode: "foreign" };
	}
	if (record.mode === "shared") {
		exactly(value, ["mode", "cwd"]);
		return { mode: "shared", cwd: text(record.cwd) };
	}
	if (record.mode === "inherited") {
		exactly(value, ["mode", "cwd", "repository", "branch", "clone"]);
		const clone = exactly(record.clone, ["namespace", "slot"]);
		return {
			mode: "inherited",
			cwd: text(record.cwd),
			repository: text(record.repository),
			branch: text(record.branch),
			clone: { namespace: text(clone.namespace), slot: text(clone.slot) },
		};
	}
	if (record.mode === "isolated") {
		exactly(value, ["mode", "cwd", "repository", "branch"]);
		return {
			mode: "isolated",
			cwd: text(record.cwd),
			repository: text(record.repository),
			branch: text(record.branch),
		};
	}
	return shape();
};

const exactLaunchWorkspace = (value: unknown): WorkerLaunchWorkspace => {
	const record = exactly(value, ["mode"], ["repository", "branch", "cwd"]);
	if (record.mode === "conversation") {
		exactly(value, ["mode"]);
		return { mode: "conversation" };
	}
	if (record.mode === "attached") {
		exactly(value, ["mode", "cwd"]);
		return { mode: "attached", cwd: text(record.cwd) };
	}
	if (record.mode !== "shared" && record.mode !== "isolated") return shape();
	exactly(value, ["mode"], ["repository", "branch"]);
	return {
		mode: record.mode,
		/* A saved recipe is history. Current settings govern new launches, but
		   removing a repository must not make the entire roster unreadable. */
		...optional(record, "repository", text),
		...optional(record, "branch", text),
	};
};

const exactLaunchLink = (value: unknown): WorkerLaunchLink => {
	const record = exactly(value, ["board", "shape"], ["session"]);
	return {
		...optional(record, "session", text),
		board: text(record.board),
		shape: text(record.shape),
	};
};

const exactTarget = (value: unknown): NonNullable<WorkerLaunchRef["target"]> => {
	const target = exactly(renamedKey(value, "context", "station"), ["station", "desk"]);
	return { station: text(target.station), desk: text(target.desk) };
};

const exactLaunchRef = (value: unknown): WorkerLaunchRef => {
	const record = exactly(value, ["kind", "id"], ["url", "target"]);
	return {
		kind: text(record.kind),
		id: text(record.id),
		...optional(record, "url", text),
		...optional(record, "target", exactTarget),
	};
};

const exactLaunchRefs = (value: unknown): WorkerLaunchRef[] => (Array.isArray(value) ? value.map(exactLaunchRef) : shape());

const exactLaunchWorkflow = (value: unknown): WorkerLaunchWorkflow => {
	const record = exactly(value, ["owner", "node"], ["from", "handoff"]);
	return { owner: text(record.owner), node: text(record.node), ...optional(record, "from", text), ...optional(record, "handoff", text) };
};

/* Keys launches carried before 2026-09-30, when a workflow node rode the
   launch as `node` and `handoff`: read and dropped, so a roster written then
   still loads; the next write leaves them out. */
const RETIRED_LAUNCH_KEYS = ["node", "handoff"] as const;

const exactLaunch = (value: unknown): WorkerLaunch => {
	const record = exactly(value, ["workspace"], ["program", "model", "thinkingLevel", "interactive", "link", "refs", "workflow", ...RETIRED_LAUNCH_KEYS]);
	return {
		workspace: exactLaunchWorkspace(record.workspace),
		...optional(record, "program", text),
		...optional(record, "model", text),
		...optional(record, "thinkingLevel", text),
		...optional(record, "interactive", flag),
		...optional(record, "link", exactLaunchLink),
		...optional(record, "refs", exactLaunchRefs),
		...optional(record, "workflow", exactLaunchWorkflow),
	};
};

const exactLaunchFailure = (value: unknown): NonNullable<RosterEntry["launchFailure"]> => {
	const failure = exactly(value, ["at", "message"]);
	return { at: text(failure.at), message: text(failure.message) };
};

const exactOutcome = (value: unknown): NonNullable<RosterEntry["outcome"]> => {
	const outcome = exactly(value, ["at", "summary"]);
	return { at: text(outcome.at), summary: text(outcome.summary) };
};

const RESULT_STATUSES: readonly unknown[] = ["succeeded", "failed", "cancelled", "unknown"];
const isResultStatus = (value: unknown): value is WorkerResult["status"] => RESULT_STATUSES.includes(value);

const exactResultError = (value: unknown): NonNullable<WorkerResult["error"]> => {
	const error = exactly(value, ["category", "message", "retryable"], ["httpStatus"]);
	return {
		category: text(error.category),
		message: text(error.message),
		retryable: flag(error.retryable),
		...optional(error, "httpStatus", count),
	};
};

const exactResult = (value: unknown): WorkerResult => {
	const result = exactly(value, ["status", "at", "summary"], ["error", "model", "thinkingLevel", "revision"]);
	if (!isResultStatus(result.status)) return shape();
	return {
		status: result.status,
		at: text(result.at),
		summary: text(result.summary),
		...optional(result, "model", text),
		...optional(result, "thinkingLevel", text),
		...optional(result, "revision", count),
		...optional(result, "error", exactResultError),
	};
};

const exactCloneRetention = (value: unknown): NonNullable<RosterEntry["cloneRetention"]> => {
	const retained = exactly(value, ["at", "reason"], ["fragment"]);
	return { at: text(retained.at), reason: text(retained.reason), ...optional(retained, "fragment", text) };
};

const isPrNumber = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;

const exactDone = (value: unknown): NonNullable<RosterEntry["done"]> => {
	const done = exactly(value, ["at", "summary", "pr"]);
	const pr = done.pr;
	if (pr !== null && !isPrNumber(pr)) return shape();
	return { at: text(done.at), summary: text(done.summary), pr };
};

const exactNamed = (value: unknown): NonNullable<RosterEntry["named"]> => {
	const named = exactly(value, ["revision", "items", "at"], ["title", "policy"]);
	return {
		revision: count(named.revision),
		items: count(named.items),
		at: text(named.at),
		...optional(named, "title", text),
		...optional(named, "policy", count),
	};
};

/* The entry's optional fields by kind, so the decoder is a table rather than
   eighteen `if` blocks that must agree with the optional-keys list. */
const TEXT_FIELDS = [
	"launchFailureMailedAt",
	"sessionId",
	"createdAt",
	"retryOf",
	"requestId",
	"cancelRequestedAt",
	"restNotifiedAt",
	"completionMailedAt",
] as const;
/* Wake stamps from the builds where the delegating lane woke its own
   supervisor, and the report stamp from the builds where a Worker's mail was
   signed by the station. The daemon delivers mail and signs it with its
   sender now, so nothing writes these — but a roster written before that
   still carries them, and a decoder that refuses unknown keys would refuse
   the whole file. Accepted here and dropped. */
const RETIRED_FIELDS = [
	"launchFailureWakeFailedAt",
	"launchFailureWakeCompletedAt",
	"wakeFailedAt",
	"discardClone",
	"reportedToSupervisorAt",
] as const;
const COUNT_FIELDS = ["restNotifiedRevision"] as const;
const FLAG_FIELDS = ["completionReported", "departed", "archived", "provisional"] as const;
const NESTED_FIELDS = [
	"workspace",
	"launch",
	"launchFailure",
	"outcome",
	"named",
	"result",
	"recipe",
	"cloneRetention",
	"serviceData",
	"done",
] as const;

const isRole = (value: unknown): value is WorkerRole => value === "frontline" || value === "background";

export const exactEntry = (value: unknown, catalog: ManagedRepositories): RosterEntry => {
	const record = exactly(
		value,
		["slot", "role", "origin", "supervisor", "root", "goal"],
		[...NESTED_FIELDS, ...TEXT_FIELDS, ...COUNT_FIELDS, ...FLAG_FIELDS, ...RETIRED_FIELDS],
	);
	if (!isRole(record.role)) return shape();
	if (record.workspace === undefined && record.launch === undefined) return shape();
	return {
		slot: text(record.slot),
		role: record.role,
		origin: exactOrigin(record.origin),
		supervisor: record.supervisor === null ? null : text(record.supervisor),
		root: text(record.root),
		goal: text(record.goal),
		...fields(record, TEXT_FIELDS, text),
		...fields(record, COUNT_FIELDS, count),
		...fields(record, FLAG_FIELDS, flag),
		...optional(record, "workspace", exactWorkspace),
		...optional(record, "launch", exactLaunch),
		...optional(record, "launchFailure", exactLaunchFailure),
		...optional(record, "recipe", exactLaunch),
		...optional(record, "result", exactResult),
		...optional(record, "outcome", exactOutcome),
		...optional(record, "cloneRetention", exactCloneRetention),
		...optional(record, "serviceData", (projects) => (Array.isArray(projects) ? projects.map(text) : shape())),
		...optional(record, "done", exactDone),
		...optional(record, "named", exactNamed),
	};
};

/* `kill` was a removal until the verb went (2026-09-30); its intents still
   on disk resume as the archive they now are. */
const isCleanupReason = (value: unknown): boolean => value === "archive" || value === "kill";

export const exactIntent = (value: unknown): CleanupIntent => {
	const record = exactly(value, ["slot", "reason", "cwd", "at"], ["sessionId"]);
	if (!isCleanupReason(record.reason)) return shape();
	return {
		slot: text(record.slot),
		reason: "archive",
		cwd: text(record.cwd),
		at: text(record.at),
		...optional(record, "sessionId", text),
	};
};
