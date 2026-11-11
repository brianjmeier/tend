import type { ProviderRetry } from "./provider-retry";
import { decodeLaunchPreview } from "tend";
import { exactKeys, isRecord, opt, renamedKey } from "./decode";
import type { ManagedRepositories } from "./managed-workspaces";
import type {
	CleanupIntent,
	Answering,
	BatchTicket,
	Owed,
	RosterEntry,
	WorkerLaunch,
	WorkerLaunchLink,
	WorkerLaunchRef,
	WorkerLaunchWorkflow,
	WorkerLaunchWorkspace,
	WorkerOrigin,
	WorkerRole,
	WorkerBatch,
	WorkerWorkspace,
} from "./roster-entry";
import type { WorkerResult } from "./worker-diagnostics";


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

const optional = <K extends string, V>(
	record: Record<string, unknown>,
	key: K,
	read: (value: unknown) => V,
): { [P in K]?: V } => opt(key, record[key] === undefined ? undefined : read(record[key]));

const fields = <K extends string, V>(
	record: Record<string, unknown>,
	keys: readonly K[],
	read: (value: unknown) => V,
): { [P in K]?: V } =>
	keys.reduce((all, key) => ({ ...all, ...optional(record, key, read) }), {} as { [P in K]?: V });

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

const RETIRED_LAUNCH_KEYS = ["node", "handoff"] as const;

const exactLaunch = (value: unknown): WorkerLaunch => {
	const record = exactly(value, ["workspace"], ["program", "account", "model", "thinkingLevel", "launchPreview", "interactive", "link", "refs", "workflow", ...RETIRED_LAUNCH_KEYS]);
	return {
		workspace: exactLaunchWorkspace(record.workspace),
		...optional(record, "program", text),
		...optional(record, "account", text),
		...optional(record, "model", text),
		...optional(record, "thinkingLevel", text),
		...optional(record, "launchPreview", (preview) => decodeLaunchPreview(preview, "launch preview", shape)),
		...optional(record, "interactive", flag),
		...optional(record, "link", exactLaunchLink),
		...optional(record, "refs", exactLaunchRefs),
		...optional(record, "workflow", exactLaunchWorkflow),
	};
};

const exactFailureClaim = (value: unknown): { at: string; message: string } => {
	const failure = exactly(value, ["at", "message"]);
	return { at: text(failure.at), message: text(failure.message) };
};

const exactFellBack = (value: unknown): NonNullable<RosterEntry["fellBack"]> => {
	const fellBack = exactly(value, ["runsOn", "because"]);
	return { runsOn: text(fellBack.runsOn), because: text(fellBack.because) };
};

const exactOutcome = (value: unknown): NonNullable<RosterEntry["outcome"]> => {
	const outcome = exactly(value, ["at", "summary"]);
	return { at: text(outcome.at), summary: text(outcome.summary) };
};

const exactRested = (value: unknown): NonNullable<RosterEntry["rested"]> => {
	const rested = exactly(value, ["at", "said"]);
	return { at: text(rested.at), said: rested.said === null ? null : text(rested.said) };
};

const exactRestedWork = (value: unknown): NonNullable<RosterEntry["restedWork"]> => {
	const rested = exactly(value, ["revision", "said", "stage", "dismissed"]);
	if (rested.stage !== "woken" && rested.stage !== "flagged") return shape();
	return { revision: count(rested.revision), said: text(rested.said), stage: rested.stage, dismissed: flag(rested.dismissed) };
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
	const retained = exactly(value, ["at", "reason"], ["fragment", "freedBytes"]);
	return { at: text(retained.at), reason: text(retained.reason), ...optional(retained, "fragment", text), ...optional(retained, "freedBytes", count) };
};

const exactLeavingBy = (value: unknown): Extract<WorkerOrigin, { kind: "user" | "session" }> => {
	const origin = exactOrigin(value);
	if (origin.kind === "station") return shape();
	return origin;
};

const leavingEnd = (value: unknown): "archive" | "delete" => {
	if (value === undefined) return "archive";
	if (value === "archive" || value === "delete") return value;
	return shape();
};

const exactLeaving = (value: unknown): NonNullable<RosterEntry["leaving"]> => {
	const leaving = exactly(value, ["at", "reach"], ["by", "end"]);
	if (leaving.reach !== "worker" && leaving.reach !== "tree") return shape();
	return { at: text(leaving.at), reach: leaving.reach, end: leavingEnd(leaving.end), ...optional(leaving, "by", exactLeavingBy) };
};

const exactHeard = (value: unknown): NonNullable<RosterEntry["heard"]> => {
	const heard = exactly(value, ["input", "mail"], []);
	return { input: count(heard.input), mail: count(heard.mail) };
};

const exactAnswering = (value: unknown): Answering => {
	const claim = exactly(value, ["from", "mail", "key", "body"], []);
	return { from: text(claim.from), mail: count(claim.mail), key: text(claim.key), body: text(claim.body) };
};

const exactOwed = (value: unknown): Owed => {
	const relay = exactly(value, ["from", "mail", "revision"], ["askerMail", "at"]);
	return { from: text(relay.from), mail: count(relay.mail), revision: count(relay.revision), askerMail: relay.askerMail === undefined || relay.askerMail === null ? null : count(relay.askerMail) };
};

const isPrNumber = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;

const exactDone = (value: unknown): NonNullable<RosterEntry["done"]> => {
	const done = exactly(value, ["at", "summary", "pr"], ["inputRevision"]);
	const pr = done.pr;
	if (pr !== null && !isPrNumber(pr)) return shape();
	const inputRevision = done.inputRevision ?? null;
	if (inputRevision !== null && !(Number.isSafeInteger(inputRevision) && (inputRevision as number) >= 0)) return shape();
	return { at: text(done.at), summary: text(done.summary), pr, inputRevision: inputRevision as number | null };
};

const exactProviderRetry = (value: unknown): ProviderRetry => {
	const retry = exactly(value, ["since", "attempts", "routes", "retryAt", "revision"]);
	return {
		since: text(retry.since),
		attempts: count(retry.attempts),
		routes: Array.isArray(retry.routes) ? retry.routes.map(text) : shape(),
		retryAt: retry.retryAt === null ? null : text(retry.retryAt),
		revision: count(retry.revision),
	};
};

const exactNamed = (value: unknown): NonNullable<RosterEntry["named"]> => {
	const named = exactly(value, ["revision", "items", "at"], ["title", "policy", "ticket", "settled"]);
	return {
		revision: count(named.revision),
		items: count(named.items),
		at: text(named.at),
		...optional(named, "title", text),
		...optional(named, "policy", count),
		...optional(named, "ticket", text),
		...optional(named, "settled", flag),
	};
};

const TEXT_FIELDS = [
	"launchFailureMailedAt",
	"leavingFailureMailedAt",
	"sessionId",
	"createdAt",
	"retryOf",
	"requestId",
	"instruction",
	"cancelRequestedAt",
	"cancelledAt",
	"restNotifiedAt",
	"completionMailedAt",
	"restNotifiedMessage",
	"endedAt",
	"archivedAt",
	"cloneReleasedAt",
] as const;
const RETIRED_FIELDS = [
	"launchFailureWakeFailedAt",
	"launchFailureWakeCompletedAt",
	"wakeFailedAt",
	"discardClone",
	"reportedToSupervisorAt",
	"leadRelayAt",
	"leadRelay",
	"leadCarriedAt",
	"relay",
] as const;
const COUNT_FIELDS = ["restNotifiedRevision", "endedEpoch"] as const;
const FLAG_FIELDS = ["completionReported", "departed", "archived", "provisional"] as const;
const NESTED_FIELDS = [
	"workspace",
	"launch",
	"launchFailure",
	"fellBack",
	"leavingFailure",
	"outcome",
	"named",
	"result",
	"recipe",
	"cloneRetention",
	"serviceData",
	"done",
	"rested",
	"restedWork",
	"providerRetry",
	"leaving",
	"owed",
	"answering",
	"heard",
	"tickets",
	"batch",
] as const;

const exactBatchTicket = (value: unknown): BatchTicket => {
	const ticket = exactly(value, ["ticket", "requestId", "brief", "told"]);
	return { ticket: text(ticket.ticket), requestId: text(ticket.requestId), brief: text(ticket.brief), told: flag(ticket.told) };
};

const exactBatch = (value: unknown): WorkerBatch => {
	const batch = exactly(value, ["project", "queue"]);
	return { project: text(batch.project), queue: Array.isArray(batch.queue) ? batch.queue.map(exactBatchTicket) : shape() };
};

const isRole = (value: unknown): value is WorkerRole => value === "frontline" || value === "background";

const REQUIRED_FIELDS = ["slot", "role", "origin", "supervisor", "root", "goal"] as const;
const OPTIONAL_FIELDS = [...NESTED_FIELDS, ...TEXT_FIELDS, ...COUNT_FIELDS, ...FLAG_FIELDS, ...RETIRED_FIELDS] as const;
const KNOWN_FIELDS: ReadonlySet<string> = new Set([...REQUIRED_FIELDS, ...OPTIONAL_FIELDS]);

export const exactEntry = (value: unknown, catalog: ManagedRepositories): RosterEntry => {
	const record = exactly(value, REQUIRED_FIELDS, OPTIONAL_FIELDS);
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
		...optional(record, "launchFailure", exactFailureClaim),
		...optional(record, "fellBack", exactFellBack),
		...optional(record, "leavingFailure", exactFailureClaim),
		...optional(record, "recipe", exactLaunch),
		...optional(record, "result", exactResult),
		...optional(record, "outcome", exactOutcome),
		...optional(record, "cloneRetention", exactCloneRetention),
		...optional(record, "serviceData", (projects) => (Array.isArray(projects) ? projects.map(text) : shape())),
		...optional(record, "done", exactDone),
		...optional(record, "rested", exactRested),
		...optional(record, "restedWork", exactRestedWork),
		...optional(record, "providerRetry", exactProviderRetry),
		...optional(record, "leaving", exactLeaving),
		...optional(record, "owed", (value) => (Array.isArray(value) ? value.map(exactOwed) : shape())),
		...optional(record, "answering", (value) => (Array.isArray(value) ? value.map(exactAnswering) : shape())),
		...optional(record, "heard", exactHeard),
		...optional(record, "named", exactNamed),
		...optional(record, "tickets", (value) => (Array.isArray(value) ? value.map(text) : shape())),
		...optional(record, "batch", exactBatch),
	};
};

const unknownFieldsNamed = new Set<string>();

const nameUnknownField = (field: string, warn: (line: string) => void): void => {
	if (unknownFieldsNamed.has(field)) return;
	unknownFieldsNamed.add(field);
	warn(`Another station's roster carries "${field}", a field this copy of the station doesn't know yet; it reads on without it.`);
};

export const foreignEntry = (value: unknown, catalog: ManagedRepositories, warn: (line: string) => void): RosterEntry => {
	if (!isRecord(value)) return shape();
	const present = Object.entries(value);
	for (const [field] of present) if (!KNOWN_FIELDS.has(field)) nameUnknownField(field, warn);
	return exactEntry(Object.fromEntries(present.filter(([field]) => KNOWN_FIELDS.has(field))), catalog);
};

const isCleanupReason = (value: unknown): boolean => value === "archive" || value === "kill" || value === "delete";

export const exactIntent = (value: unknown): CleanupIntent => {
	const record = exactly(value, ["slot", "reason", "cwd", "at"], ["sessionId"]);
	if (!isCleanupReason(record.reason)) return shape();
	return {
		slot: text(record.slot),
		reason: record.reason === "delete" ? "delete" : "archive",
		cwd: text(record.cwd),
		at: text(record.at),
		...optional(record, "sessionId", text),
	};
};
