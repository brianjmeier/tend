import type { WorkerResult } from "./worker-diagnostics";
import { join } from "node:path";

import { isManagedRepository, type ManagedRepository } from "./managed-workspaces";
import {
	ensurePrivateDirectory,
	readPrivateJson,
	stateRoot,
	writePrivateJson,
} from "./private-state";

/**
 * The Workers roster: private, atomic, validated userland state.
 *
 * It is the durable replacement for the old in-memory live-worker counter.
 * Delegation writes an intent here before it spawns anything, so a crash
 * between intent and spawn reconciles instead of double-spawning, and every
 * live count is derived from this file joined with the context's sessions.
 */

export type WorkerRole = "frontline" | "background";

export type WorkerOrigin =
	| { kind: "user" }
	| { kind: "session"; sessionId: string }
	| { kind: "context"; contextId: string; goal: string };

export type WorkerWorkspace =
	| { mode: "shared"; cwd: string }
	| { mode: "isolated"; cwd: string; repository: string; branch: string }
	/** A session adopted from elsewhere (dragged in): it works in a checkout
	 *  of its own that Tend never provisioned, never reclaims, never restores. */
	| { mode: "foreign" };

/** The durable recipe written before provisioning starts. Resolved checkout
 * paths belong in `workspace`; this shape contains only caller intent, so an
 * accepted delegation can survive a reload while cloning is still underway. */
export type WorkerLaunchWorkspace =
	| {
			mode: "shared" | "isolated";
			repository?: ManagedRepository;
			branch?: string;
	  }
	| { mode: "attached"; cwd: string };

/** A shape to link at spawn (the daemon's SpawnLink): delegate from a shape. */
export type WorkerLaunchLink = { session?: string; board: string; shape: string };

/** What the Worker is on — a ticket, a PR — as its session wears it from spawn (the daemon's SessionRef): the chip prints the id, `url` is where it lives outside Tend, `target` the desk inside Tend that stands for it. */
export type WorkerLaunchRef = { kind: string; id: string; url?: string; target?: { context: string; desk: string } };

export type WorkerLaunch = {
	workspace: WorkerLaunchWorkspace;
	model?: string;
	thinkingLevel?: string;
	interactive?: boolean;
	link?: WorkerLaunchLink;
	refs?: WorkerLaunchRef[];
	/** The workflow node the Worker is entered into once its session lands (lib/workflow-actions). */
	node?: string;
	/** The stored handoff it carries into that node, delivered before it enters. */
	handoff?: string;
};

export type RosterEntry = {
	slot: string;
	role: WorkerRole;
	origin: WorkerOrigin;
	supervisor: string | null;
	root: string;
	goal: string;
	/** Absent only while an accepted launch has not finished provisioning. */
	workspace?: WorkerWorkspace;
	/** Present from durable acceptance until a session is adopted. */
	launch?: WorkerLaunch;
	/** A terminal startup failure. The launch recipe remains for audit and
	 * explicit archive, but reconciliation will not retry it. */
	launchFailure?: { at: string; message: string };
	/** The terminal failure envelope reached the supervisor's mailbox. */
	launchFailureMailedAt?: string;
	sessionId?: string;
	/**
	 * When the delegation intent was written. Optional so a roster file from
	 * before this field stays valid; it is the only recency fact the roster
	 * has (slots are random, not time-ordered) and it exists to order the
	 * region, never to be displayed as a date.
	 */
	createdAt?: string;
	outcome?: { at: string; summary: string };
	result?: WorkerResult;
	recipe?: WorkerLaunch;
	retryOf?: string;
	cancelRequestedAt?: string;
	/** The last naming pass: the conversation revision and item count it saw,
	 *  and the title it settled on (absent when the model gave none or the
	 *  call failed — the stamp still stands, so a broken namer is asked again
	 *  only when the conversation has moved on). `policy` is absent on legacy
	 *  names and lets a newer naming policy correct them once. */
	named?: { revision: number; items: number; at: string; title?: string; policy?: number };
	/** The current rest transition was claimed for supervisor notification. */
	restNotifiedAt?: string;
	/** Highest supervisor-mailbox revision durably claimed for a rest
	 *  notification. Kept across revives so an old report cannot cross cycles. */
	restNotifiedRevision?: number;
	/** Whether the claimed mailbox slice contained a report from this Worker.
	 *  Kept with the claim so a crash recovery sends the identical body. */
	completionReported?: boolean;
	/** The claimed completion mail was delivered to the supervisor. */
	completionMailedAt?: string;
	departed?: boolean;
	/** The record left the canvas; cloneRetention records any preserved files. The recipe stays so
	 *  `restore` can reprovision the same managed path before a revive. */
	archived?: boolean;
	/** Session removed, but its clone is retained until safe cleanup succeeds:
	 *  the controller's sentence, and since R7 the fragment a row prints. */
	cloneRetention?: { at: string; reason: string; fragment?: string };
	/** Clean up said so: when this record is removed, its clone goes with it,
	 *  local work included — unless a session still works in it. Written
	 *  before the archive, so the hook that removes the record reads it. */
	discardClone?: boolean;
	/** The Worker's own word that its work is finished — on GitHub as `pr`
	 *  when there is one — and that what becomes of it is Brian's call. */
	done?: { at: string; summary: string; pr: number | null };
};

/**
 * One durable cleanup intent, written before any side effect of removal.
 *
 * It holds the roster slot and the managed workspace path the hook is about
 * to reclaim, so a daemon that dies mid-cleanup resumes from the queue on the
 * next activation instead of leaking or double-deleting a clone.
 */
export type CleanupIntent = {
	slot: string;
	reason: "archive" | "kill";
	cwd: string;
	at: string;
	/** Absent when the Worker never became a session: a delegation whose
	 *  spawn was lost still prepared a clone, and the slot is its identity. */
	sessionId?: string;
};

export interface WorkerRoster {
	entries(): Promise<RosterEntry[]>;
	/**
	 * Read the file, apply one change, and publish the result atomically.
	 * Mutations are serialized in this process; every one of them re-reads
	 * the durable file first, so a restart or another writer is never lost.
	 */
	mutate<T>(change: (entries: RosterEntry[]) => { entries: RosterEntry[]; result: T }): Promise<T>;
	/** Rewrite one slot's entry in place — the mutation almost every caller
	 *  makes. An unknown slot changes nothing. */
	patch(slot: string, change: (entry: RosterEntry) => RosterEntry): Promise<void>;
}

/** The cleanup queue: the roster's atomic discipline, one file over. */
export interface CleanupQueue {
	intents(): Promise<CleanupIntent[]>;
	mutate<T>(
		change: (intents: CleanupIntent[]) => { intents: CleanupIntent[]; result: T },
	): Promise<T>;
}

const STATE_ERROR = "The Workers roster is not private owned state.";
const SHAPE_ERROR = "The Workers roster file is not valid Workers state.";
const MAX_ROSTER_BYTES = 4 * 1_024 * 1_024;
const ROSTER_FILE = "roster.json";
const CLEANUP_FILE = "cleanup.json";

/* The join key lives in its own node-free module so a view-model can read it
   without pulling the roster's file system in (view bundles forbid `node:`). */
export { slotFromDisplayName, workerIdentity } from "./worker-identity";

const shape = (): never => {
	throw new Error(SHAPE_ERROR);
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
): Record<string, unknown> => {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return shape();
	const record = value as Record<string, unknown>;
	for (const key of Object.keys(record)) {
		if (!required.includes(key) && !optional.includes(key)) return shape();
	}
	for (const key of required) {
		if (!(key in record)) return shape();
	}
	return record;
};

const exactOrigin = (value: unknown): WorkerOrigin => {
	const record = exactly(value, ["kind"], ["sessionId", "contextId", "goal"]);
	if (record.kind === "user") {
		exactly(value, ["kind"]);
		return { kind: "user" };
	}
	if (record.kind === "session") {
		exactly(value, ["kind", "sessionId"]);
		return { kind: "session", sessionId: text(record.sessionId) };
	}
	if (record.kind === "context") {
		exactly(value, ["kind", "contextId", "goal"]);
		return {
			kind: "context",
			contextId: text(record.contextId),
			goal: text(record.goal),
		};
	}
	return shape();
};

const exactWorkspace = (value: unknown): WorkerWorkspace => {
	const record = exactly(value, ["mode"], ["cwd", "repository", "branch"]);
	if (record.mode === "foreign") {
		exactly(value, ["mode"]);
		return { mode: "foreign" };
	}
	if (record.mode === "shared") {
		exactly(value, ["mode", "cwd"]);
		return { mode: "shared", cwd: text(record.cwd) };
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
	if (record.mode === "attached") {
		exactly(value, ["mode", "cwd"]);
		return { mode: "attached", cwd: text(record.cwd) };
	}
	if (record.mode !== "shared" && record.mode !== "isolated") return shape();
	exactly(value, ["mode"], ["repository", "branch"]);
	const repository = record.repository;
	if (repository !== undefined && !isManagedRepository(repository)) return shape();
	return {
		mode: record.mode,
		...(repository === undefined ? {} : { repository }),
		...(record.branch === undefined ? {} : { branch: text(record.branch) }),
	};
};

const exactLaunchLink = (value: unknown): WorkerLaunchLink => {
	const record = exactly(value, ["board", "shape"], ["session"]);
	return {
		...(record.session === undefined ? {} : { session: text(record.session) }),
		board: text(record.board),
		shape: text(record.shape),
	};
};

const exactLaunchRef = (value: unknown): WorkerLaunchRef => {
	const record = exactly(value, ["kind", "id"], ["url", "target"]);
	const target = record.target === undefined ? undefined : exactly(record.target, ["context", "desk"]);
	return {
		kind: text(record.kind),
		id: text(record.id),
		...(record.url === undefined ? {} : { url: text(record.url) }),
		...(target === undefined ? {} : { target: { context: text(target.context), desk: text(target.desk) } }),
	};
};

const exactLaunchRefs = (value: unknown): WorkerLaunchRef[] => (Array.isArray(value) ? value.map(exactLaunchRef) : shape());

const exactLaunch = (value: unknown): WorkerLaunch => {
	const record = exactly(value, ["workspace"], ["model", "thinkingLevel", "interactive", "link", "refs", "node", "handoff"]);
	return {
		workspace: exactLaunchWorkspace(record.workspace),
		...(record.model === undefined ? {} : { model: text(record.model) }),
		...(record.thinkingLevel === undefined ? {} : { thinkingLevel: text(record.thinkingLevel) }),
		...(record.interactive === undefined ? {} : { interactive: flag(record.interactive) }),
		...(record.link === undefined ? {} : { link: exactLaunchLink(record.link) }),
		...(record.refs === undefined ? {} : { refs: exactLaunchRefs(record.refs) }),
		...(record.node === undefined ? {} : { node: text(record.node) }),
		...(record.handoff === undefined ? {} : { handoff: text(record.handoff) }),
	};
};

/* The entry's optional fields by kind, so the decoder is a table rather than
   eighteen `if` blocks that must agree with the optional-keys list. */
const TEXT_FIELDS = [
	"launchFailureMailedAt",
	"sessionId",
	"createdAt",
	"retryOf",
	"cancelRequestedAt",
	"restNotifiedAt",
	"completionMailedAt",
] as const;
/* Wake stamps from the builds where the delegating lane woke its own
   supervisor. The daemon delivers mail now, so nothing writes these — but a
   roster written before that still carries them, and a decoder that refuses
   unknown keys would refuse the whole file. Accepted here and dropped. */
const RETIRED_FIELDS = [
	"launchFailureWakeFailedAt",
	"launchFailureWakeCompletedAt",
	"wakeFailedAt",
] as const;
const COUNT_FIELDS = ["restNotifiedRevision"] as const;
const FLAG_FIELDS = ["completionReported", "departed", "archived", "discardClone"] as const;
const NESTED_FIELDS = [
	"workspace",
	"launch",
	"launchFailure",
	"outcome",
	"named",
	"result",
	"recipe",
	"cloneRetention",
	"done",
] as const;

const exactEntry = (value: unknown): RosterEntry => {
	const record = exactly(
		value,
		["slot", "role", "origin", "supervisor", "root", "goal"],
		[...NESTED_FIELDS, ...TEXT_FIELDS, ...COUNT_FIELDS, ...FLAG_FIELDS, ...RETIRED_FIELDS],
	);
	if (record.role !== "frontline" && record.role !== "background") return shape();
	if (record.supervisor !== null && typeof record.supervisor !== "string") return shape();
	if (record.workspace === undefined && record.launch === undefined) return shape();
	const entry: RosterEntry = {
		slot: text(record.slot),
		role: record.role,
		origin: exactOrigin(record.origin),
		supervisor: record.supervisor === null ? null : text(record.supervisor),
		root: text(record.root),
		goal: text(record.goal),
	};
	for (const field of TEXT_FIELDS) {
		if (record[field] !== undefined) entry[field] = text(record[field]);
	}
	for (const field of COUNT_FIELDS) {
		if (record[field] !== undefined) entry[field] = count(record[field]);
	}
	for (const field of FLAG_FIELDS) {
		if (record[field] !== undefined) entry[field] = flag(record[field]);
	}
	if (record.workspace !== undefined) entry.workspace = exactWorkspace(record.workspace);
	if (record.launch !== undefined) entry.launch = exactLaunch(record.launch);
	if (record.launchFailure !== undefined) {
		const failure = exactly(record.launchFailure, ["at", "message"]);
		entry.launchFailure = { at: text(failure.at), message: text(failure.message) };
	}
	if (record.recipe !== undefined) entry.recipe = exactLaunch(record.recipe);
	if (record.result !== undefined) {
		const r = exactly(
			record.result,
			["status", "at", "summary"],
			["error", "model", "thinkingLevel", "revision"],
		);
		if (!["succeeded", "failed", "cancelled", "unknown"].includes(String(r.status))) return shape();
		entry.result = {
			status: r.status as WorkerResult["status"],
			at: text(r.at),
			summary: text(r.summary),
		};
		if (r.model !== undefined) entry.result.model = text(r.model);
		if (r.thinkingLevel !== undefined) entry.result.thinkingLevel = text(r.thinkingLevel);
		if (r.revision !== undefined) entry.result.revision = count(r.revision);
		if (r.error !== undefined) {
			const e = exactly(r.error, ["category", "message", "retryable"], ["httpStatus"]);
			entry.result.error = {
				category: text(e.category),
				message: text(e.message),
				retryable: flag(e.retryable),
			};
			if (e.httpStatus !== undefined) entry.result.error.httpStatus = count(e.httpStatus);
		}
	}
	if (record.outcome !== undefined) {
		const outcome = exactly(record.outcome, ["at", "summary"]);
		entry.outcome = { at: text(outcome.at), summary: text(outcome.summary) };
	}
	if (record.cloneRetention !== undefined) {
		const retained = exactly(record.cloneRetention, ["at", "reason"], ["fragment"]);
		entry.cloneRetention = { at: text(retained.at), reason: text(retained.reason), ...(retained.fragment === undefined ? {} : { fragment: text(retained.fragment) }) };
	}
	if (record.done !== undefined) {
		const done = exactly(record.done, ["at", "summary", "pr"]);
		if (done.pr !== null && !(Number.isSafeInteger(done.pr) && (done.pr as number) > 0)) return shape();
		entry.done = { at: text(done.at), summary: text(done.summary), pr: done.pr as number | null };
	}
	if (record.named !== undefined) {
		const named = exactly(record.named, ["revision", "items", "at"], ["title", "policy"]);
		entry.named = {
			revision: count(named.revision),
			items: count(named.items),
			at: text(named.at),
			...(named.title === undefined ? {} : { title: text(named.title) }),
			...(named.policy === undefined ? {} : { policy: count(named.policy) }),
		};
	}
	return entry;
};

const exactIntent = (value: unknown): CleanupIntent => {
	const record = exactly(value, ["slot", "reason", "cwd", "at"], ["sessionId"]);
	if (record.reason !== "archive" && record.reason !== "kill") return shape();
	const intent: CleanupIntent = {
		slot: text(record.slot),
		reason: record.reason,
		cwd: text(record.cwd),
		at: text(record.at),
	};
	if (record.sessionId !== undefined) intent.sessionId = text(record.sessionId);
	return intent;
};

/** One file shape: `{ version: 1, <key>: [...] }` with unique identities. */
const exactList =
	<T>(key: string, item: (value: unknown) => T, identity: (value: T) => string) =>
	(value: unknown): T[] => {
		const record = exactly(value, ["version", key]);
		const list = record[key];
		if (record.version !== 1 || !Array.isArray(list)) return shape();
		const items = list.map(item);
		if (new Set(items.map(identity)).size !== items.length) return shape();
		return items;
	};

const exactRoster = exactList("entries", exactEntry, (entry) => entry.slot);
const exactCleanup = exactList("intents", exactIntent, (intent) => intent.slot);

/** The state root one delegation namespace owns. The Workers context keeps
 *  the historical `workers` name; another context delegating with this same
 *  machinery names its own, so two rosters never read each other's trees. */
export const defaultRosterRoot = (
	environment: Readonly<Record<string, string | undefined>> = process.env,
	namespace = "workers",
): string => stateRoot(environment, namespace);

/** The store a private list hands back: read the whole list, or change it
 *  atomically. */
export type PrivateList<T> = {
	read(): Promise<T[]>;
	mutate<R>(change: (items: T[]) => { items: T[]; result: R }): Promise<R>;
};

/**
 * One private, atomic, validated list file under the Workers state root.
 * The roster, the cleanup queue and the monitors are the same discipline
 * over three names, so a crash can never leave any of them half-written or
 * world-readable. A store with words of its own passes them as the errors.
 */
export const createPrivateList = <T>({
	root,
	name,
	key,
	decode,
	item,
	stateError = STATE_ERROR,
	shapeError = SHAPE_ERROR,
}: {
	root: string;
	name: string;
	key: string;
	decode: (value: unknown) => T[];
	item: (value: unknown) => T;
	stateError?: string;
	shapeError?: string;
}): PrivateList<T> => {
	let queue: Promise<unknown> = Promise.resolve();

	const serialized = <R>(operation: () => Promise<R>): Promise<R> => {
		const next = queue.then(operation, operation);
		queue = next.then(
			() => undefined,
			() => undefined,
		);
		return next;
	};

	const readList = async (directory: string): Promise<T[]> => {
		const parsed = await readPrivateJson(join(directory, name), {
			maxBytes: MAX_ROSTER_BYTES,
			stateError,
			shapeError,
		});
		return parsed === undefined ? [] : decode(parsed);
	};

	return {
		read: (): Promise<T[]> =>
			serialized(async () => readList(await ensurePrivateDirectory(root, stateError))),
		mutate: <R>(change: (items: T[]) => { items: T[]; result: R }): Promise<R> =>
			serialized(async () => {
				const directory = await ensurePrivateDirectory(root, stateError);
				const current = await readList(directory);
				const { items, result } = change(current);
				const published = items.map(item);
				// Reconciliation runs on every activation; an unchanged file
				// must not be rewritten by the pass that just read it.
				if (JSON.stringify(published) !== JSON.stringify(current)) {
					await writePrivateJson(directory, name, { version: 1, [key]: published });
				}
				return result;
			}),
	};
};

export const createWorkerRoster = ({
	root = defaultRosterRoot(),
}: { root?: string } = {}): WorkerRoster => {
	const list = createPrivateList({
		root,
		name: ROSTER_FILE,
		key: "entries",
		decode: exactRoster,
		item: exactEntry,
	});
	const mutate: WorkerRoster["mutate"] = (change) =>
		list.mutate((entries) => {
			const { entries: next, result } = change(entries);
			return { items: next, result };
		});
	return {
		entries: list.read,
		mutate,
		patch: (slot, change) =>
			mutate((entries) => ({
				entries: entries.map((entry) => (entry.slot === slot ? change(entry) : entry)),
				result: undefined,
			})),
	};
};

export const createCleanupQueue = ({
	root = defaultRosterRoot(),
}: { root?: string } = {}): CleanupQueue => {
	const list = createPrivateList({
		root,
		name: CLEANUP_FILE,
		key: "intents",
		decode: exactCleanup,
		item: exactIntent,
	});
	return {
		intents: list.read,
		mutate: (change) =>
			list.mutate((intents) => {
				const { intents: next, result } = change(intents);
				return { items: next, result };
			}),
	};
};
