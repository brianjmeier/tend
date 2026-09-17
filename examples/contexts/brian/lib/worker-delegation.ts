import {
	diagnosticText,
	modelsFromInfo,
	recordOf,
	resultFromTranscript,
	type WorkerResult,
	type WorkerTranscript,
} from "./worker-diagnostics";
import { randomUUID } from "node:crypto";

import { workerInboxRows, type WorkerInboxRow } from "./worker-inbox";
import type { Card } from "./card";
import { CLONE_RETENTION, couldNotVerify, type CloneRetention } from "./clone-retention";
import { createPiNamer, lineOf, type ConversationNamer } from "./conversation-naming";
import { omit } from "./decode";
import { boundedDisplayName, identityFromDisplayName } from "./display-name";
import { messageOf, quietly } from "./errors";
import { createManagedCommandRunner, type ManagedCommandHost } from "./managed-command";
import {
	createManagedWorkspaces,
	deterministicSlot,
	isManagedRepository,
	MANAGED_REPOSITORIES,
	managedDefaultBranch,
	type ManagedRepository,
	type ManagedWorkspaces,
} from "./managed-workspaces";
import { parseModelRoute, validModelRoute } from "./model-route";
import { workerBrief } from "./specialist-prompts";
import {
	cloneInUseOf,
	createWorkerLifecycle,
	isRetired,
	supervisedDescendants,
	type CleanupFailure,
	type LifecycleSession,
} from "./worker-lifecycle";
import {
	createCleanupQueue,
	createWorkerRoster,
	slotFromDisplayName,
	workerIdentity,
	type CleanupQueue,
	type RosterEntry,
	type WorkerLaunch,
	type WorkerLaunchLink,
	type WorkerLaunchRef,
	type WorkerOrigin,
	type WorkerRole,
	type WorkerRoster,
	type WorkerWorkspace,
} from "./worker-roster";

/**
 * The userland Worker delegation controller.
 *
 * Any of Brian's contexts may call `delegate` directly with an explicit
 * context origin; the Workers context additionally projects it as an
 * agent-callable action that stamps origin from the authenticated caller.
 * There is no capacity refusal anywhere: visibility and lineage are the
 * safety mechanisms, and every count is derived from the durable roster.
 */

export type WorkerCard = Card;

export type WorkerSession = LifecycleSession;

export interface WorkerContext {
	sessions: WorkerSession[];
}

/** How mail is stamped on the wire — speech, never authority. */
type MailAuthor =
	{ kind: "user" } | { kind: "agent"; sessionId: string } | { kind: "context"; contextId: string };

export type MailSummary = {
	revision: number;
	count: number;
	last?: { from: MailAuthor; at: string };
};

export interface WorkerTend extends ManagedCommandHost {
	sessions: {
		/** A lane is a conversation (chat-surface law): the daemon derives the
		 *  child from the context's declared agent program, owns its session
		 *  file, and re-wears model/thinkingLevel at every revive. */
		spawn(input: {
			displayName: string;
			subtitle?: string;
			conversation: {
				prompt?: string;
				cwd?: string;
				model?: { provider: string; modelId: string };
				thinkingLevel?: string;
			};
			/** The daemon's SpawnLink: the shape this session stands for. */
			link?: WorkerLaunchLink;
			/** What the session is on, worn as chips from the start. */
			refs?: WorkerLaunchRef[];
		}): Promise<{ id: string }>;
		draw(id: string, card: Card): Promise<unknown>;
		revive(id: string): Promise<unknown>;
		/** Words into a standing conversation. Delegation does not use it —
		 *  mail reaches its recipient on its own — but other contexts do. */
		prompt(input: { id: string; message: string; mode?: "steer" | "followUp" }): Promise<unknown>;
		/** The one archive path: it runs core's verb and this context's
		 *  `sessionLifecycle.remove` hook, never a private cleanup route. */
		archive(id: string): Promise<void>;
		/** The display name, once the conversation has earned a real one. */
		rename(id: string, identity: { displayName: string; subtitle?: string | null }): Promise<unknown>;
		/** The conversation's items, read whole and excerpted here. */
		transcript(input: { id: string }): Promise<WorkerTranscript>;
		abort?(id: string): Promise<void>;
		agentInfo?(input: { id: string }): Promise<{ models: unknown; thinkingLevels: unknown }>;
		await?(input: {
			session: { id: string; until: "resting" };
			timeoutMs?: number;
		}): Promise<unknown>;
		send(input: { id: string; body: string }): Promise<unknown>;
		messages(input: { id?: string; afterRevision?: number; limit?: number }): Promise<{
			messages: Array<{
				id: string;
				revision: number;
				from: MailAuthor;
				body: string;
				createdAt: string;
			}>;
			nextRevision: number;
		}>;
	};
}

export type WorkspaceChoice =
	| { mode: "shared"; repository?: ManagedRepository; branch?: string }
	| { mode: "isolated"; repository?: ManagedRepository; branch?: string }
	/** A checkout the delegating context already prepared and still owns — the
	 *  per-pull-request review clone. It is recorded as shared, so nothing
	 *  here ever provisions or reclaims it: the owning context decides when
	 *  the last session is out. Never offered on an action's wire input. */
	| { mode: "attached"; cwd: string };

export type DelegateWorkerInput = {
	role: WorkerRole;
	goal: string;
	origin: WorkerOrigin;
	workspace?: WorkspaceChoice;
	/** An explicit Pi model route for this Worker, e.g.
	 *  `litellm/openai/us/gpt-5.6-sol` on the devbox.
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
	/** The workflow node the landed session is entered into; rides the durable launch like the link. */
	node?: string;
	/** The stored handoff (lib/workflow-handoff) the session carries into that node; rides the launch too. */
	handoff?: string;
};

/**
 * The lifecycle states the region speaks (§5.4).
 *
 * `returned` is a background Worker that reported and came naturally to rest:
 * still visible, still holding its card, mail, and outcome, waiting for an
 * explicit archive. `resting` is an ordinary frontline pause. `archived` is a
 * Worker whose cleanup completed and whose recipe the roster keeps for restore.
 */
export type WorkerState =
	"running" | "resting" | "returned" | "pending" | "failed" | "departed" | "archived";

export type WorkerSummary = {
	slot: string;
	sessionId: string | null;
	role: WorkerRole;
	origin: WorkerOrigin;
	supervisor: string | null;
	root: string;
	depth: number;
	goal: string;
	state: WorkerState;
	workspace?: WorkerWorkspace;
	failure?: { at: string; message: string };
	/** When this Worker was delegated; absent on entries written before the
	 *  roster carried the fact. The region orders by it. */
	createdAt?: string;
	outcome?: { at: string; summary: string };
	workerId?: string;
	result?: WorkerResult;
	lastError?: WorkerResult["error"];
	retryOf?: string;
	cancelRequestedAt?: string;
	mail?: MailSummary;
	cloneRetention?: { at: string; reason: string; fragment?: string };
	/** A retired Worker whose clone is still somebody's workspace (lifecycle
	 *  `cloneInUseOf`): not retained, not reclaimable, not listed as kept. */
	cloneInUse?: true;
	done?: { at: string; summary: string; pr: number | null };
};

export type WorkerGroupHead =
	| { kind: "frontline"; sessionId: string | null; slot: string; goal: string }
	| { kind: "goal"; label: string };

export type WorkerGroupMember = {
	slot: string;
	sessionId: string | null;
	role: WorkerRole;
	depth: number;
	status: WorkerState;
	goal: string;
};

export type WorkerGroup = { head: WorkerGroupHead; members: WorkerGroupMember[] };

export type WorkersProjection = {
	/** The rows this context publishes to the daemon's inbox feed (h6):
	 *  returned background Workers and failed launches. Absent on a
	 *  projection built by hand. */
	inbox?: WorkerInboxRow[];
	summary: {
		live: number;
		resting: number;
		returned: number;
		pending: number;
		failed: number;
		departed: number;
		archived: number;
		migratedConversations: number;
	};
	groups: WorkerGroup[];
	workers: WorkerSummary[];
	ungrouped: string[];
	/** Reclamation that refused: the Worker stayed visible and it is retried
	 *  on every activation until the clone is really gone. */
	cleanupFailures: CleanupFailure[];
};

/** One managed clone on disk, as the page asks about it: `clean` is the
 *  one word Reclaim acts on; `held` says a session still works in it, so no
 *  verb reaches it; `preserved` keeps it under Delete with its reason. */
export type CloneInventoryRow = { workerId: string; status: "clean" | "preserved" | "missing" | "held"; reason: string; fragment: string; checkout?: string };

/** The isolated managed root: one private shallow clone per worker slot. */
const ISOLATED_NAMESPACE = "workers";
/** Shared checkouts live apart so worker reclamation can never reach them. */
const SHARED_NAMESPACE = "workers-shared";

const MIGRATED_PREFIX = "migrated:";
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
/** The same rule for prose, minus the two characters prose is made of. */
const PROSE_CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029]/;
const MAX_DEPTH = 32;
/** The mailbox's own bounds (<= 1,000 messages, <= 32 per page): reading a
 *  whole mailbox is finite, so a summary is exact rather than truncated. */
const MAIL_PAGE = 32;
const MAX_MAIL_PAGES = 32;
/** When a lane is asked what it is about. Revisions tick per stream event
 *  (a turn is many), items per message; the first name waits for a prompt
 *  and an answer, later ones for a real stretch of new conversation. */
const NAMING = {
	policy: 2,
	firstRevision: 2,
	revisionsBetween: 40,
	itemsBetween: 6,
} as const;

export { workerIdentity } from "./worker-roster";

const boundedText = (value: string, noun: string, maximum: number): string => {
	const trimmed = value.trim();
	if (trimmed.length === 0 || trimmed.length > maximum || CONTROL.test(trimmed)) {
		throw new Error(`The ${noun} must be between 1 and ${maximum} characters.`);
	}
	return trimmed;
};

/**
 * A worker goal, which is prose.
 *
 * A goal is a label in the roster AND, for a context that says so with its own
 * `brief`, the whole brief the collaborator is launched with — the fix
 * folds send a multi-line one. So line breaks and tabs are content here, and
 * every other control character is still refused. Line endings are normalised
 * so text pasted from anywhere cannot refuse a launch over its newlines.
 */
const validGoal = (value: string, noun = "worker goal"): string => {
	const normalized = value.replace(/\r\n?/g, "\n").trim();
	if (normalized.length === 0 || PROSE_CONTROL.test(normalized)) {
		throw new Error(`The ${noun} must be nonempty text without control characters other than line breaks and tabs.`);
	}
	return normalized;
};

/** A display name is a name: it wears the goal's first line and nothing of
 *  the brief that may follow it. */
const goalTitle = (goal: string): string => goal.split("\n", 1)[0]!;

/** A link names a board and a shape; the session is the caller's when absent. */
const validLink = (link: WorkerLaunchLink): WorkerLaunchLink => {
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
	const target = ref.target === undefined ? undefined : { context: boundedText(ref.target.context, "ref target context", 80), desk: boundedText(ref.target.desk, "ref target desk", 200) };
	return { kind: ref.kind, id, ...(url === undefined ? {} : { url }), ...(target === undefined ? {} : { target }) };
};
const validRefs = (refs: WorkerLaunchRef[]): WorkerLaunchRef[] => {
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

/** One deterministic slot per shared checkout, so shared workers reuse it. */
const sharedSlot = (repository: ManagedRepository, branch: string): string =>
	deterministicSlot(`tend-workers-shared\n${repository}\n${branch}`);

const validOrigin = (origin: WorkerOrigin): WorkerOrigin => {
	if (origin.kind === "user") return { kind: "user" };
	if (origin.kind === "session") {
		return { kind: "session", sessionId: validTendSessionId(origin.sessionId) };
	}
	if (origin.kind === "context") {
		return {
			kind: "context",
			contextId: boundedText(origin.contextId, "delegating context id", 80),
			goal: validGoal(origin.goal, "delegating context goal"),
		};
	}
	throw new Error("The delegation origin is invalid.");
};

/** Working, in conversation truth: the lane's turn is running or blocked
 *  on a dialog. A session with no glance keeps the terminal-era meaning —
 *  a live process is a working one. */
const laneWorking = (session: WorkerSession | undefined): boolean =>
	session?.alive === true &&
	(session.conversation === undefined ||
		session.conversation.status === "running" ||
		session.conversation.status === "compacting" ||
		session.conversation.status === "waiting");

/** At rest: the child is gone, or the conversation settled its turn. A
 *  one-shot process used to exit when its pass ended; a conversation
 *  settles to idle and stays alive — both are the same rest. Idle at
 *  revision zero is a lane still standing up (the record publishes before
 *  the first prompt lands) — starting, never settled. */
const laneAtRest = (session: WorkerSession | undefined): boolean =>
	session !== undefined &&
	(!session.alive ||
		(session.conversation !== undefined &&
			(session.conversation.status === "exited" ||
				(session.conversation.status === "idle" && session.conversation.revision > 0))));

/** The card a Worker's session wears — the same words at launch and on
 *  arrival, so a lane that moved back in reads exactly as one that never
 *  left. A session the roster cannot place says so. */
export const workerCard = (worker: Pick<WorkerSummary, "role" | "workspace"> | undefined): Card => {
	if (worker === undefined)
		return { title: "arrived here", chips: ["no roster entry"], tone: "neutral" };
	const workspace = worker.workspace;
	return {
		title: `${worker.role} worker`,
		chips:
			workspace === undefined
				? ["launch pending"]
				: workspace.mode === "foreign"
					? ["own checkout"]
					: workspace.mode === "shared"
						? ["shared workspace", workspace.cwd]
						: [workspace.repository, workspace.branch],
		tone: "active",
	};
};

const isMigrated = (session: WorkerSession): boolean =>
	identityFromDisplayName(session.displayName)?.startsWith(MIGRATED_PREFIX) === true;

/** A stable `worker:<slot>` session is proof that the accepted launch won.
 * Drop every pre-session marker together so a late failure from a retired
 * activation cannot overwrite an already-visible Worker. */
const withAdoptedSession = (entry: RosterEntry, sessionId: string): RosterEntry => ({
	...omit(entry, "launch", "launchFailure", "launchFailureMailedAt"),
	...(entry.launch === undefined ? {} : { recipe: entry.launch }),
	sessionId,
});

/**
 * Repair the roster against the sessions the context can actually see.
 *
 * An intent whose spawn was lost to a crash is re-adopted by its
 * `worker:<slot>` display name instead of being spawned again; a worker that
 * left this context is kept as departed audit; a worker that came back is
 * re-adopted.
 */
const reconciledEntries = (
	entries: readonly RosterEntry[],
	sessions: readonly WorkerSession[],
): RosterEntry[] => {
	const live = new Map(sessions.map((session) => [session.id, session]));
	const bySlot = new Map<string, WorkerSession>();
	for (const session of sessions) {
		const slot = slotFromDisplayName(session.displayName);
		if (slot !== undefined && !bySlot.has(slot)) bySlot.set(slot, session);
	}
	const repairedAll = entries.map((entry): RosterEntry => {
		// An archived Worker is off the canvas by our own hand: its recipe is
		// kept for restore and reconciliation leaves it alone.
		if (entry.archived === true) return entry;
		// `worker:<slot>` is the crash-safe join key, so a session carrying it
		// wins over a recorded id that is no longer on the canvas.
		const adopted = bySlot.get(entry.slot)?.id ?? entry.sessionId;
		if (adopted === undefined) return omit(entry, "departed");
		const repaired = withAdoptedSession(entry, adopted);
		return live.has(adopted) ? omit(repaired, "departed") : { ...repaired, departed: true };
	});
	// A Worker that came back re-adopts its identity, but it may only rejoin
	// supervision if the supervisor it left is still here; otherwise it stops
	// hanging from a stale id. It keeps its tree while that tree's head is
	// still here — losing a supervisor is not losing the goal — and becomes a
	// visible root of its own only when the head has gone too.
	const heads = new Set(
		repairedAll
			.filter(
				(entry) =>
					entry.departed !== true &&
					entry.archived !== true &&
					entry.sessionId !== undefined &&
					live.has(entry.sessionId),
			)
			.map((entry) => entry.slot),
	);
	return repairedAll.map((entry) =>
		entry.supervisor !== null &&
		entry.departed !== true &&
		entry.archived !== true &&
		!live.has(entry.supervisor)
			? {
					...entry,
					supervisor: null,
					root: heads.has(entry.root) ? entry.root : entry.slot,
				}
			: entry,
	);
};

const bySessionId = (entries: readonly RosterEntry[]): Map<string, RosterEntry> => {
	const bySession = new Map<string, RosterEntry>();
	for (const entry of entries) {
		if (entry.sessionId !== undefined) bySession.set(entry.sessionId, entry);
	}
	return bySession;
};

const depthOf = (entry: RosterEntry, bySession: Map<string, RosterEntry>): number => {
	let depth = 0;
	let current = entry;
	const seen = new Set<string>([current.slot]);
	while (current.supervisor !== null && depth < MAX_DEPTH) {
		const parent = bySession.get(current.supervisor);
		if (parent === undefined || seen.has(parent.slot)) break;
		seen.add(parent.slot);
		current = parent;
		depth += 1;
	}
	return depth;
};

/** The visible lane a Worker belongs to: gone-from-here Workers are audit. */
const grouped = (state: WorkerState): boolean => state !== "departed" && state !== "archived";

/** A Worker's own recency: it last said something, or it was delegated. */
const recencyOf = (worker: WorkerSummary): string => worker.outcome?.at ?? worker.createdAt ?? "";

/** Delegation order within a sibling set, with slot as the total tiebreak. */
const byDelegation = (left: WorkerSummary, right: WorkerSummary): number =>
	(left.createdAt ?? "").localeCompare(right.createdAt ?? "") ||
	left.slot.localeCompare(right.slot);

/**
 * One tree's members, depth-first preorder from its head: a child follows the
 * supervisor it hangs from, so a grandchild is never separated from its parent
 * by a sibling branch. The walk is cycle-safe, and any member the walk cannot
 * reach — a supervisor that left, a link the roster repaired — is appended
 * rather than dropped, because this region may not hide a Worker.
 */
const treeOrder = (members: readonly WorkerSummary[], head: WorkerSummary): WorkerSummary[] => {
	const children = new Map<string, WorkerSummary[]>();
	for (const member of members) {
		if (member.supervisor === null) continue;
		const siblings = children.get(member.supervisor);
		if (siblings === undefined) children.set(member.supervisor, [member]);
		else siblings.push(member);
	}
	for (const siblings of children.values()) siblings.sort(byDelegation);
	const ordered: WorkerSummary[] = [];
	const seen = new Set<string>();
	const walk = (worker: WorkerSummary): void => {
		if (seen.has(worker.slot)) return;
		seen.add(worker.slot);
		ordered.push(worker);
		if (worker.sessionId === null) return;
		for (const child of children.get(worker.sessionId) ?? []) walk(child);
	};
	walk(head);
	for (const member of [...members].sort(byDelegation)) walk(member);
	return ordered;
};

/**
 * The region's groups (§5.4, §8).
 *
 * Every tree is keyed by its stable `root`. A tree a frontline Worker owns is
 * headed by that peer; a tree the user or a context started is headed by its
 * goal. Background Workers hang beneath at their supervision depth, so a
 * frontline Worker delegated by another Worker is a top-level peer with only a
 * quiet origin indicator, never a nested child.
 *
 * The order is the contract, not the renderer's whim: `inspect` and the region
 * read the same one. Trees come newest-first by the most recent thing that
 * happened in them; members come in reading order down the tree.
 */
const groupsOf = (workers: readonly WorkerSummary[]): WorkerGroup[] => {
	const byRoot = new Map<string, WorkerSummary[]>();
	for (const worker of workers) {
		if (!grouped(worker.state)) continue;
		const members = byRoot.get(worker.root);
		if (members === undefined) byRoot.set(worker.root, [worker]);
		else members.push(worker);
	}
	const roots = Array.from(byRoot.keys()).sort((left, right) => {
		const recency = (root: string): string =>
			byRoot.get(root)!.reduce((latest, worker) => {
				const candidate = recencyOf(worker);
				return candidate > latest ? candidate : latest;
			}, "");
		return recency(right).localeCompare(recency(left)) || left.localeCompare(right);
	});
	return roots.map((root) => {
		const members = byRoot.get(root)!;
		const head =
			members.find((worker) => worker.slot === root) ?? [...members].sort(byDelegation)[0]!;
		const ordered = treeOrder(members, head);
		return {
			head:
				head.role === "frontline"
					? {
							kind: "frontline" as const,
							sessionId: head.sessionId,
							slot: head.slot,
							goal: head.goal,
						}
					: {
							kind: "goal" as const,
							label: head.origin.kind === "context" ? head.origin.goal : head.goal,
						},
			members: ordered.map(({ slot, sessionId, role, depth, state, goal }): WorkerGroupMember => ({
				slot,
				sessionId,
				role,
				depth,
				status: state,
				goal,
			})),
		};
	});
};

export const projectWorkers = (
	entries: readonly RosterEntry[],
	sessions: readonly WorkerSession[],
	cleanupFailures: readonly CleanupFailure[] = [],
	/** The checkouts other contexts' live sessions work in. */
	held: ReadonlySet<string> = new Set(),
): WorkersProjection => {
	const live = new Map(sessions.map((session) => [session.id, session]));
	const bySession = bySessionId(entries);
	const isInUse = cloneInUseOf(entries, held, new Set(live.keys()));
	const workers = entries.map((entry): WorkerSummary => {
		const session = entry.sessionId === undefined ? undefined : live.get(entry.sessionId);
		const state: WorkerState =
			entry.archived === true
				? "archived"
				: entry.launchFailure !== undefined
					? "failed"
					: entry.sessionId === undefined
						? "pending"
						: entry.departed === true || session === undefined
							? "departed"
							: !laneAtRest(session)
								? "running"
								: // A background Worker at rest has reported and settled; it
									// stays visible with its card and mail until it is archived.
									entry.role === "background"
									? "returned"
									: "resting";
		return {
			slot: entry.slot,
			workerId: entry.slot,
			...(entry.result === undefined
				? {}
				: {
						result: entry.result,
						...(entry.result.error ? { lastError: entry.result.error } : {}),
					}),
			...(entry.retryOf ? { retryOf: entry.retryOf } : {}),
			...(entry.cancelRequestedAt ? { cancelRequestedAt: entry.cancelRequestedAt } : {}),
			sessionId: entry.sessionId ?? null,
			role: entry.role,
			origin: entry.origin,
			supervisor: entry.supervisor,
			root: entry.root,
			depth: depthOf(entry, bySession),
			goal: entry.goal,
			state,
			...(entry.workspace === undefined ? {} : { workspace: entry.workspace }),
			...(entry.launchFailure === undefined ? {} : { failure: entry.launchFailure }),
			...(entry.createdAt === undefined ? {} : { createdAt: entry.createdAt }),
			...(entry.outcome === undefined ? {} : { outcome: entry.outcome }),
			...(entry.cloneRetention === undefined ? {} : { cloneRetention: entry.cloneRetention }),
			...(isRetired(entry) && isInUse(entry) ? { cloneInUse: true as const } : {}),
			...(entry.done === undefined ? {} : { done: entry.done }),
		};
	});
	const rosteredSlots = new Set(entries.map((entry) => entry.slot));
	const ungrouped: string[] = [];
	let migratedConversations = 0;
	for (const session of sessions) {
		if (isMigrated(session)) {
			migratedConversations += 1;
			continue;
		}
		if (bySession.has(session.id)) continue;
		const slot = slotFromDisplayName(session.displayName);
		if (slot !== undefined && rosteredSlots.has(slot)) continue;
		ungrouped.push(session.id);
	}
	const counted = (state: WorkerState): number =>
		workers.filter((worker) => worker.state === state).length;
	return {
		summary: {
			live: counted("running"),
			resting: counted("resting"),
			returned: counted("returned"),
			pending: counted("pending"),
			failed: counted("failed"),
			departed: counted("departed"),
			archived: counted("archived"),
			migratedConversations,
		},
		groups: groupsOf(workers),
		workers,
		ungrouped,
		cleanupFailures: [...cleanupFailures],
		inbox: workerInboxRows(workers, live),
	};
};

type Failure = { slot: string; message: string };

/** One pass's refusals, as the sentence the loop throws. */
const report = (label: string, failures: readonly Failure[]): string[] =>
	failures.length === 0
		? []
		: [`${label}: ${failures.map((failure) => `${failure.slot}: ${failure.message}`).join("; ")}`];

/** The sessions a pass can see, by id. */
type Seen = ReadonlyMap<string, WorkerSession>;

/** The profile-specific boundary around every durable Worker launch. */
export type WorkerAdmissionPolicy = {
	defaultRepository: ManagedRepository;
	allowedRepositories: readonly ManagedRepository[];
	/** Returns the route a Worker may launch with, or refuses the request. */
	resolveModel(requested?: string): string | undefined;
};

const legacyWorkerAdmissionPolicy: WorkerAdmissionPolicy = {
	defaultRepository: "monorepo",
	allowedRepositories: MANAGED_REPOSITORIES,
	resolveModel: (requested) => (requested === undefined ? undefined : validModelRoute(requested)),
};

/**
 * A background lane still under live supervision: this context sees both the
 * lane and the supervisor it hangs from, and neither has left. Every rest and
 * mail rule below starts from this predicate.
 */
const supervisedLane = (
	entry: RosterEntry,
	sessions: Seen,
): entry is RosterEntry & { sessionId: string; supervisor: string } =>
	entry.role === "background" &&
	entry.archived !== true &&
	entry.departed !== true &&
	entry.sessionId !== undefined &&
	sessions.has(entry.sessionId) &&
	entry.supervisor !== null &&
	sessions.has(entry.supervisor);

export const createWorkerDelegation = ({
	roster,
	cleanup,
	workspacesFor,
	createSlot = randomUUID,
	now = () => new Date().toISOString(),
	brief = workerBrief,
	depthLimit,
	thinkingLevel,
	namerFor,
	policy = legacyWorkerAdmissionPolicy,
	heldElsewhere,
}: {
	roster: WorkerRoster;
	cleanup: CleanupQueue;
	workspacesFor(tend: WorkerTend, namespace: string): ManagedWorkspaces;
	/** The checkouts other contexts' live sessions work in (worker-lifecycle.ts). */
	heldElsewhere?: () => Promise<ReadonlySet<string>>;
	createSlot?: () => string;
	now?: () => string;
	/** Names settled conversations from their own words (one lane per
	 *  reconcile, bounded by `NAMING`). Absent, lanes keep the name they were
	 *  spawned with. */
	namerFor?(tend: WorkerTend): ConversationNamer;
	/** The brief a delegated session starts with. Absent means the Worker
	 *  brief; a context reusing this machinery for its own collaborators —
	 *  subreviewers — speaks its own here. */
	brief?(input: { goal: string; supervisor?: string }): string;
	/** The maximum `WorkerSummary.depth` a Worker may reach, not a delegation
	 *  hop count. Omitted is unlimited; zero leaves Workers unable to delegate,
	 *  while one permits specialists but no grandchildren. */
	depthLimit?: number;
	/** Worn by every lane this delegation spawns — the prs review lanes ask
	 *  for xhigh. Absent leaves the agent profile's own level standing. */
	thinkingLevel?: string;
	/** The repositories and model routes this delegation may admit. Omitted
	 *  keeps the historic monorepo and validModelRoute behavior. */
	policy?: WorkerAdmissionPolicy;
}) => {
	if (!isManagedRepository(policy.defaultRepository)) {
		throw new Error("The worker policy default repository is invalid.");
	}
	if (
		policy.allowedRepositories.some((repository) => !isManagedRepository(repository)) ||
		!policy.allowedRepositories.includes(policy.defaultRepository)
	) {
		throw new Error("The worker policy repositories are invalid.");
	}

	const resolveModel = (requested: string | undefined): string | undefined => {
		const resolved = policy.resolveModel(requested);
		if (resolved === undefined) {
			if (requested !== undefined) throw new Error("The worker model is refused by policy.");
			return undefined;
		}
		return validModelRoute(resolved);
	};

	const assertAllowedRepository = (choice: WorkspaceChoice): void => {
		if (choice.mode === "attached") return;
		const repository = choice.repository ?? policy.defaultRepository;
		if (!policy.allowedRepositories.includes(repository)) {
			throw new Error("The managed workspace repository is not allowed.");
		}
	};

	const lifecycle = createWorkerLifecycle<WorkerTend>({
		roster,
		cleanup,
		isolatedWorkspaces: (tend) => workspacesFor(tend, ISOLATED_NAMESPACE),
		...(heldElsewhere === undefined ? {} : { heldElsewhere }),
	});

	/** The lane started working again: its rest cycle is over. The revision
	 *  watermark deliberately stays, so a report mailed in an earlier cycle
	 *  can never pass for the next one's. */
	const withoutRestCycle = (entry: RosterEntry): RosterEntry => {
		const remaining = omit(
			entry,
			"restNotifiedAt",
			"result",
			"completionReported",
			"completionMailedAt",
		);
		if (entry.result?.status === "cancelled") delete remaining.cancelRequestedAt;
		return remaining;
	};

	/**
	 * One naming pass per reconcile: the first settled lane whose conversation
	 * has not yet received a successful automatic name gets its transcript
	 * excerpted and named.
	 * The revision gate is what the glance already carries, so a pass costs
	 * nothing until a lane has actually moved; the item gate, checked after
	 * the read, keeps a chatty stream (many revisions, few messages) from
	 * asking the model again for the same conversation. A successful title is
	 * a stable navigation label and is never replaced by later implementation
	 * chatter. A no-answer or failed attempt is stamped and retried only after
	 * the lane has moved on.
	 */
	const nameOneLane = async (
		tend: WorkerTend,
		sessions: Seen,
		entries: readonly RosterEntry[],
	): Promise<string | undefined> => {
		if (namerFor === undefined) return undefined;
		const candidate = entries.find((entry) => {
			if (entry.archived === true || entry.departed === true || entry.sessionId === undefined) {
				return false;
			}
			const glance = sessions.get(entry.sessionId)?.conversation;
			if (glance === undefined || glance.status !== "idle") return false;
			if (entry.named === undefined) return glance.revision >= NAMING.firstRevision;
			if (entry.named.title !== undefined && entry.named.policy === NAMING.policy) return false;
			if (entry.named.title !== undefined) return true;
			/* Last looked at over silence: the very next movement may be the
			   first words, so it is read again as soon as anything happens. */
			if (entry.named.items === 0) return glance.revision > entry.named.revision;
			return glance.revision >= entry.named.revision + NAMING.revisionsBetween;
		});
		if (candidate === undefined) return undefined;
		const sessionId = candidate.sessionId!;
		const revision = sessions.get(sessionId)!.conversation!.revision;
		let items = candidate.named?.items ?? 0;
		let title = candidate.named?.title;
		let policy = candidate.named?.policy;
		let failure: string | undefined;
		try {
			const transcript = await tend.sessions.transcript({ id: sessionId });
			/* A silent conversation has nothing to be named after: asked about
			   nothing, the model names the asking ("Conversation Title
			   Generation", 2026-08-26). Silence is stamped as items 0, never
			   as a title. */
			const spoken = transcript.items.some((item) => lineOf(item) !== undefined);
			const grown =
				candidate.named === undefined ||
				candidate.named.items === 0 ||
				transcript.items.length >= candidate.named.items + NAMING.itemsBetween;
			const needsPolicyMigration =
				candidate.named?.title !== undefined && candidate.named.policy !== NAMING.policy;
			if (!spoken) {
				items = 0;
			} else if (grown || needsPolicyMigration) {
				items = transcript.items.length;
				const named = await namerFor(tend).name({ goal: candidate.goal, items: transcript.items });
				if (named !== undefined) {
					if (named !== title) await tend.sessions.rename(sessionId, { displayName: named });
					title = named;
					policy = NAMING.policy;
				}
			}
		} catch (error) {
			failure = `Worker naming failed for ${candidate.slot}: ${messageOf(error)}`;
		}
		await roster.patch(candidate.slot, (entry) => ({
			...entry,
			named: {
				revision,
				items,
				at: now(),
				...(title === undefined ? {} : { title }),
				...(policy === undefined ? {} : { policy }),
			},
		}));
		return failure;
	};

	/**
	 * Resume every accepted recipe without awaiting its hardware-bound work.
	 * One activation coalesces by slot; a replacement activation either sees
	 * the stable session identity or continues the still-durable recipe.
	 */
	const resumeLaunches = (
		tend: WorkerTend,
		ctx: WorkerContext,
		entries: readonly RosterEntry[],
	): void => {
		for (const entry of entries) {
			if (
				entry.sessionId === undefined &&
				entry.launch !== undefined &&
				entry.launchFailure === undefined &&
				entry.archived !== true
			) {
				scheduleLaunch(tend, ctx, entry.slot);
			}
		}
	};

	/** A launch that failed before it started: the supervisor is told once by
	 *  mail, and that is the whole of it. Delivery — reviving a stopped
	 *  supervisor, and bringing a standing one to a turn — belongs to the
	 *  daemon that committed the message, not to the lane that sent it. */
	const mailLaunchFailures = async (
		tend: WorkerTend,
		sessions: Seen,
		entries: readonly RosterEntry[],
	): Promise<Failure[]> => {
		const notifications: Failure[] = [];
		for (const failed of entries) {
			if (
				failed.launchFailure === undefined ||
				failed.launchFailureMailedAt !== undefined ||
				failed.supervisor === null ||
				failed.archived === true ||
				failed.departed === true ||
				!sessions.has(failed.supervisor)
			) {
				continue;
			}
			const body = `Worker delegation "${failed.goal}" (${failed.slot}) failed before it started: ${failed.launchFailure.message}. Failure claim ${failed.launchFailure.at}.`;
			try {
				await tend.sessions.send({ id: failed.supervisor, body });
				await roster.patch(failed.slot, (entry) =>
					entry.launchFailure?.at === failed.launchFailure!.at &&
					entry.launchFailureMailedAt === undefined
						? { ...entry, launchFailureMailedAt: now() }
						: entry,
				);
			} catch (error) {
				notifications.push({ slot: failed.slot, message: messageOf(error) });
			}
		}
		return notifications;
	};

	type RestScan = {
		slot: string;
		sessionId: string;
		supervisor: string;
		goal: string;
		previousRevision: number | undefined;
		revision: number;
		reported: boolean;
		result?: WorkerResult;
	};
	type CompletionMail = RestScan & {
		restNotifiedAt: string;
		recovery: boolean;
	};

	/** Mailbox reads come before the durable claim. They have no side effects,
	 *  and produce both facts the claim must publish atomically. */
	const scanRests = async (
		tend: WorkerTend,
		sessions: Seen,
		entries: readonly RosterEntry[],
	): Promise<RestScan[]> => {
		const scans: RestScan[] = [];
		for (const entry of entries) {
			const sessionId = entry.sessionId;
			const session = sessionId === undefined ? undefined : sessions.get(sessionId);
			const supervisor = entry.supervisor;
			if (
				entry.role !== "background" ||
				supervisor === null ||
				entry.archived === true ||
				sessionId === undefined ||
				!laneAtRest(session) ||
				entry.restNotifiedAt !== undefined
			) {
				continue;
			}
			const previousRevision = entry.restNotifiedRevision;
			const fromRevision = previousRevision ?? 0;
			let revision = fromRevision;
			let reported = false;
			for (let page = 0; page < MAX_MAIL_PAGES; page += 1) {
				const answer = await tend.sessions.messages({
					id: supervisor,
					afterRevision: revision,
					limit: MAIL_PAGE,
				});
				reported ||= answer.messages.some(
					(message) =>
						message.revision > fromRevision &&
						message.from.kind === "agent" &&
						message.from.sessionId === sessionId,
				);
				if (answer.messages.length === 0) break;
				const highestRevision = answer.messages.reduce(
					(highest, message) => Math.max(highest, message.revision),
					revision,
				);
				if (highestRevision === revision) break;
				revision = highestRevision;
				if (answer.messages.length < MAIL_PAGE) break;
			}
			let result: WorkerResult;
			try {
				const snapshot = await tend.sessions.transcript({ id: sessionId });
				result = resultFromTranscript(
					{
						...snapshot,
						model: snapshot.model ?? entry.recipe?.model,
						thinkingLevel: snapshot.thinkingLevel ?? entry.recipe?.thinkingLevel,
					},
					now(),
					reported,
				);
			} catch (error) {
				result = {
					status: "unknown",
					at: now(),
					summary: `Worker rested; diagnostics unavailable: ${diagnosticText(messageOf(error))}`,
				};
			}
			if (entry.result?.status === "cancelled" && entry.cancelRequestedAt)
				result = { ...result, status: "cancelled", summary: "Worker stopped after cancellation." };
			scans.push({
				result,
				slot: entry.slot,
				sessionId,
				supervisor,
				goal: entry.goal,
				previousRevision,
				revision,
				reported,
			});
		}
		return scans;
	};

	/** One serialized write claims every rest the scan found and publishes the
	 *  scan's truth; it also answers the crash-recovered mails still owed. */
	const claimRests = (
		ctx: WorkerContext,
		sessions: Seen,
		scans: readonly RestScan[],
	): Promise<CompletionMail[]> => {
		const scansBySlot = new Map(scans.map((scan) => [scan.slot, scan]));
		return roster.mutate((current) => {
			const repaired = reconciledEntries(current, ctx.sessions);
			const mails: CompletionMail[] = [];
			const entries = repaired.map((entry): RosterEntry => {
				const sessionId = entry.sessionId;
				const session = sessionId === undefined ? undefined : sessions.get(sessionId);
				if (entry.restNotifiedAt !== undefined && laneWorking(session)) {
					return withoutRestCycle(entry);
				}
				const scan = scansBySlot.get(entry.slot);
				if (
					scan !== undefined &&
					entry.role === "background" &&
					entry.supervisor === scan.supervisor &&
					entry.archived !== true &&
					sessionId === scan.sessionId &&
					laneAtRest(session) &&
					entry.restNotifiedAt === undefined &&
					(entry.restNotifiedRevision ?? 0) === (scan.previousRevision ?? 0)
				) {
					const restNotifiedAt = now();
					mails.push({ ...scan, restNotifiedAt, recovery: false });
					return {
						...entry,
						restNotifiedAt,
						restNotifiedRevision: scan.revision,
						completionReported: scan.reported,
						...(scan.result ? { result: scan.result } : {}),
					};
				}
				if (
					supervisedLane(entry, sessions) &&
					laneAtRest(session) &&
					entry.restNotifiedAt !== undefined &&
					entry.completionMailedAt === undefined
				) {
					mails.push({
						slot: entry.slot,
						sessionId: entry.sessionId,
						supervisor: entry.supervisor,
						goal: entry.goal,
						previousRevision: undefined,
						revision: entry.restNotifiedRevision ?? 0,
						reported: entry.completionReported ?? false,
						...(entry.result ? { result: entry.result } : {}),
						restNotifiedAt: entry.restNotifiedAt,
						recovery: true,
					});
				}
				return entry;
			});
			return { entries, result: mails };
		});
	};

	/** Every claimed or crash-recovered rest is told to its supervisor exactly
	 *  once; the daemon delivers what is sent. The claim timestamp is the
	 *  stable duplicate identifier. */
	const mailCompletions = async (
		tend: WorkerTend,
		sessions: Seen,
		mails: readonly CompletionMail[],
	): Promise<Failure[]> => {
		const failures: Failure[] = [];
		const stillOwed = (entry: RosterEntry, claim: CompletionMail): boolean =>
			entry.slot === claim.slot &&
			supervisedLane(entry, sessions) &&
			entry.sessionId === claim.sessionId &&
			entry.supervisor === claim.supervisor &&
			entry.restNotifiedAt === claim.restNotifiedAt &&
			entry.restNotifiedRevision === claim.revision &&
			entry.completionMailedAt === undefined;
		for (const claim of mails) {
			const actionable = await roster.mutate((current) => ({
				entries: current,
				result: current.some(
					(entry) =>
						stillOwed(entry, claim) && (entry.completionReported ?? false) === claim.reported,
				),
			}));
			if (!actionable) continue;
			if (
				claim.reported &&
				claim.result?.status !== "failed" &&
				claim.result?.status !== "cancelled"
			) {
				// The Worker's own durable mail is the success envelope — the daemon
				// already delivered it to the supervisor. Recording that observation
				// closes the cycle without sending redundant prose after it.
				try {
					await roster.patch(claim.slot, (entry) =>
						entry.restNotifiedAt === claim.restNotifiedAt &&
						entry.restNotifiedRevision === claim.revision &&
						entry.completionMailedAt === undefined
							? { ...entry, completionMailedAt: now() }
							: entry,
					);
				} catch (error) {
					failures.push({
						slot: claim.slot,
						message: `completion report stamp failed: ${messageOf(error)}`,
					});
				}
				continue;
			}
			const lane = `Worker lane "${claim.goal}" (${claim.slot}; session ${claim.sessionId})`;
			const body = `${lane} ${claim.result?.status === "failed" ? "failed" : claim.result?.status === "cancelled" ? "was cancelled" : "came to rest without reporting"}. Completion claim ${claim.restNotifiedAt}.${claim.result ? "\n" + JSON.stringify({ workerId: claim.slot, sessionId: claim.sessionId, result: claim.result, diagnostics: "actions.workers.logs", recovery: "Inspect the result before retrying; invalid requests require a corrected configuration." }) : ""}`;
			try {
				await tend.sessions.send({ id: claim.supervisor, body });
			} catch (error) {
				let message = messageOf(error);
				if (!claim.recovery) {
					try {
						await roster.patch(claim.slot, (entry) => {
							if (
								entry.restNotifiedAt !== claim.restNotifiedAt ||
								entry.restNotifiedRevision !== claim.revision ||
								entry.completionMailedAt !== undefined
							) {
								return entry;
							}
							const retryable = omit(
								entry,
								"restNotifiedAt",
								"restNotifiedRevision",
								"completionReported",
							);
							return claim.previousRevision === undefined
								? retryable
								: { ...retryable, restNotifiedRevision: claim.previousRevision };
						});
					} catch (rollbackError) {
						message = `${message}; claim rollback failed: ${messageOf(rollbackError)}`;
					}
				}
				failures.push({ slot: claim.slot, message });
				continue;
			}
			const completionMailedAt = now();
			try {
				await roster.patch(claim.slot, (entry) =>
					stillOwed(entry, claim) ? { ...entry, completionMailedAt } : entry,
				);
			} catch (error) {
				failures.push({
					slot: claim.slot,
					message: `completion mail stamp failed: ${messageOf(error)}`,
				});
			}
		}
		return failures;
	};

	/**
	 * Every activation: repair the roster against the sessions this context
	 * can actually see, resume accepted launches, send the mail each rest and
	 * failure owes, drain the cleanup queue, and answer the draw. Nothing here
	 * wakes anybody: a sent message is delivered to its recipient by the
	 * daemon that committed it, which revives a stopped supervisor and brings
	 * a standing one to a turn. The roster is decoded once at the top and once
	 * at the end; the passes between write through the roster's own serialized
	 * mutations.
	 */
	const reconcileOnce = async (
		tend: WorkerTend,
		ctx: WorkerContext,
	): Promise<WorkersProjection> => {
		await workspacesFor(tend, ISOLATED_NAMESPACE).pruneSpares?.(1);
		const held = lifecycle.heldCheckouts();
		await workspacesFor(tend, SHARED_NAMESPACE).pruneSpares?.(0);
		const sessions: Seen = new Map(ctx.sessions.map((session) => [session.id, session]));
		const repairedAtStart = await roster.mutate((current) => {
			const entries = reconciledEntries(current, ctx.sessions);
			return { entries, result: entries };
		});
		resumeLaunches(tend, ctx, repairedAtStart);
		const launchFailures = await mailLaunchFailures(tend, sessions, repairedAtStart);
		const scans = await scanRests(tend, sessions, repairedAtStart);
		const claimed = await claimRests(ctx, sessions, scans);
		const notificationFailures = await mailCompletions(tend, sessions, claimed);
		const entries = await roster.entries();
		const cleanupFailures = await lifecycle.reconcileCleanup(tend, ctx.sessions, entries);
		const namingFailure = await nameOneLane(tend, sessions, entries);
		const projection = projectWorkers(
			namingFailure === undefined && namerFor === undefined ? entries : await roster.entries(),
			ctx.sessions,
			cleanupFailures,
			await held,
		);
		const failures = [
			...(namingFailure === undefined ? [] : [namingFailure]),
			...report("Worker launch failure notifications failed", launchFailures),
			...report("Worker completion notifications failed", notificationFailures),
		];
		if (failures.length > 0) throw new Error(failures.join("; "));
		return projection;
	};

	let reconcileQueue: Promise<void> = Promise.resolve();
	const reconcile = (tend: WorkerTend, ctx: WorkerContext): Promise<WorkersProjection> => {
		const operation = reconcileQueue.then(
			() => reconcileOnce(tend, ctx),
			() => reconcileOnce(tend, ctx),
		);
		reconcileQueue = operation.then(
			() => undefined,
			() => undefined,
		);
		return operation;
	};

	const provision = async (
		tend: WorkerTend,
		slot: string,
		choice: WorkspaceChoice,
	): Promise<{ workspace: WorkerWorkspace; created: boolean; namespace: string; slot: string }> => {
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
		const repository = choice.repository ?? policy.defaultRepository;
		const namespace = choice.mode === "shared" ? SHARED_NAMESPACE : ISOLATED_NAMESPACE;
		const branch = choice.branch ?? managedDefaultBranch(repository);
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

	const validWorkspaceChoice = (choice: WorkspaceChoice): WorkspaceChoice => {
		if (choice.mode === "attached") {
			return {
				mode: "attached",
				cwd: boundedText(choice.cwd, "attached workspace path", 1_000),
			};
		}
		if (choice.mode !== "shared" && choice.mode !== "isolated") {
			throw new Error("The worker workspace mode must be shared or isolated.");
		}
		if (choice.repository !== undefined && !isManagedRepository(choice.repository)) {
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

	type AcceptedLaunch = { slot: string };
	const accept = async (
		ctx: WorkerContext,
		input: DelegateWorkerInput,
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
		const model = resolveModel(input.model);
		const laneThinkingLevel =
			input.thinkingLevel === undefined
				? thinkingLevel
				: boundedText(input.thinkingLevel, "worker thinking level", 80);
		// Frontline Workers are durable isolated peers; background Workers are
		// ephemeral isolated collaborators. Either caller may ask for shared.
		const requestedWorkspace = validWorkspaceChoice(input.workspace ?? { mode: "isolated" });
		// Resolve the default when accepting the goal. A profile change before
		// provisioning must not move an already accepted goal to another repo.
		const choice: WorkspaceChoice =
			requestedWorkspace.mode === "attached"
				? requestedWorkspace
				: {
						...requestedWorkspace,
						repository: requestedWorkspace.repository ?? policy.defaultRepository,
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
		const slot = createSlot();
		const root = supervising?.root ?? slot;
		const launch: WorkerLaunch = {
			workspace: choice,
			...(model === undefined ? {} : { model }),
			...(laneThinkingLevel === undefined ? {} : { thinkingLevel: laneThinkingLevel }),
			...(input.interactive === undefined ? {} : { interactive: input.interactive }),
			...(input.link === undefined ? {} : { link: validLink(input.link) }),
			...(input.refs === undefined || input.refs.length === 0 ? {} : { refs: validRefs(input.refs) }),
			...(input.node === undefined ? {} : { node: boundedText(input.node, "worker node", 40) }),
			...(input.handoff === undefined ? {} : { handoff: boundedText(input.handoff, "worker handoff", 80) }),
		};
		// This atomic write is the acknowledgement boundary. No clone, remote
		// command, or session process is touched before the recipe is durable.
		return roster.mutate((current) => {
			// A repeated recovery call must not race into two live replacements.
			const existing =
				retryOf === undefined
					? undefined
					: current.find(
							(e) =>
								e.retryOf === retryOf &&
								!e.archived &&
								!e.departed &&
								!e.launchFailure &&
								(e.sessionId === undefined ||
									!laneAtRest(ctx.sessions.find((session) => session.id === e.sessionId))),
						);
			if (existing) {
				const activeRecipe = existing.launch ?? existing.recipe;
				if (
					activeRecipe?.model !== launch.model ||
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
					},
				],
				result: { slot },
			};
		});
	};

	type LaunchControl = { retired(): boolean };
	type Launched = { sessionId: string; slot: string };
	type LandedHandler = (tend: WorkerTend, ctx: WorkerContext, launched: Launched) => Promise<unknown>;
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

	const runLaunch = async (
		tend: WorkerTend,
		ctx: WorkerContext,
		slot: string,
		control: LaunchControl,
	): Promise<Launched | undefined> => {
		let entry = (await roster.entries()).find((candidate) => candidate.slot === slot);
		if (entry === undefined) throw new Error(`No accepted Worker holds the slot ${slot}.`);
		const repaired = reconciledEntries([entry], ctx.sessions)[0]!;
		if (repaired.sessionId !== undefined) {
			await roster.patch(slot, (candidate) => withAdoptedSession(candidate, repaired.sessionId!));
			return { sessionId: repaired.sessionId, slot };
		}
		if (entry.launchFailure !== undefined) throw new Error(entry.launchFailure.message);
		if (entry.launch === undefined) {
			throw new Error(`Worker ${slot} has no durable launch recipe.`);
		}
		if (control.retired()) return undefined;

		const launch = entry.launch;
		let workspace: WorkspaceChoice;
		let modelRoute: string | undefined;
		let provisioned:
			{ workspace: WorkerWorkspace; created: boolean; namespace: string; slot: string } | undefined;
		let sessionId: string | undefined;
		try {
			// A persisted recipe is input too: a profile may have changed while this
			// accepted launch was waiting for a replacement activation. Re-admit it
			// before touching a clone or a process, so replay cannot bypass policy.
			workspace = validWorkspaceChoice(launch.workspace);
			assertAllowedRepository(workspace);
			modelRoute = resolveModel(launch.model);
			provisioned = await provision(tend, slot, workspace);
			if (control.retired()) return undefined;
			await roster.patch(slot, (candidate) =>
				candidate.sessionId === undefined && candidate.launchFailure === undefined
					? { ...candidate, workspace: provisioned!.workspace }
					: candidate,
			);
			if (control.retired()) return undefined;
			entry = (await roster.entries()).find((candidate) => candidate.slot === slot);
			if (entry?.sessionId !== undefined) return { sessionId: entry.sessionId, slot };
			if (entry?.launchFailure !== undefined) throw new Error(entry.launchFailure.message);
			if (entry?.launch === undefined) throw new Error(`Worker ${slot} is no longer accepted.`);

			const model = modelRoute === undefined ? undefined : parseModelRoute(modelRoute);
			const supervisor = entry?.supervisor ?? null;
			const parent =
				supervisor !== null &&
				(await roster.entries()).some(
					(candidate) =>
						candidate.sessionId === supervisor &&
						candidate.departed !== true &&
						candidate.archived !== true,
				) &&
				ctx.sessions.some((session) => session.id === supervisor)
					? supervisor
					: undefined;
			/* Provisioning only ever yields a managed checkout; a foreign workspace
			   belongs to an adopted session, which was never launched here. */
			if (provisioned.workspace.mode === "foreign") {
				throw new Error(`Worker ${slot} has no managed checkout to launch in.`);
			}
			const session = await tend.sessions.spawn({
				displayName: boundedDisplayName(workerIdentity(slot), goalTitle(entry.goal)),
				subtitle: entry.goal,
				conversation: {
					cwd: provisioned.workspace.cwd,
					...(launch.interactive === true
						? {}
						: {
								prompt: brief({
									goal: entry.goal,
									...(entry.supervisor === null ? {} : { supervisor: entry.supervisor }),
								}),
							}),
					...(model === undefined ? {} : { model }),
					...(launch.thinkingLevel === undefined ? {} : { thinkingLevel: launch.thinkingLevel }),
				},
				...(launch.link === undefined ? {} : { link: launch.link }),
				...(launch.refs === undefined ? {} : { refs: launch.refs }),
				/* The tether on the wire (ledger 18 a / 57): a background Worker's
				   parent is its supervisor when that supervisor is a rostered
				   session of this context — a lane elsewhere delegates a peer. */
				...(parent === undefined ? {} : { parent }),
			});
			sessionId = session.id;
			await roster.patch(slot, (candidate) =>
				withAdoptedSession({ ...candidate, workspace: provisioned!.workspace }, session.id),
			);
			// Drawing is presentation, not launch authority. A later arrival or loop
			// redraw repairs a transient refusal without turning a live Worker into
			// a false startup failure.
			await quietly(
				tend.sessions.draw(
					session.id,
					workerCard({ role: entry.role, workspace: provisioned.workspace }),
				),
			);
			for (const handler of landedHandlers) await quietly(handler(tend, ctx, { sessionId: session.id, slot }));
			return { sessionId: session.id, slot };
		} catch (error) {
			if (sessionId !== undefined) return { sessionId, slot };
			if (control.retired()) return undefined;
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
			throw new Error(failure.message);
		}
	};

	const launchSlot = (
		tend: WorkerTend,
		ctx: WorkerContext,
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
		ctx: WorkerContext,
		input: DelegateWorkerInput,
	): Promise<{ sessionId: string; slot: string }> => {
		await validateModel(tend, ctx, input.model, input.thinkingLevel);
		const accepted = await accept(ctx, input);
		const launched = await launchSlot(tend, ctx, accepted.slot, { retired: () => false });
		if (launched === undefined) throw new Error("The Worker launch was retired.");
		return launched;
	};

	/**
	 * Adopt a session that arrived here on its own — dragged in from another
	 * context — as an ordinary frontline Worker: the user's, no supervisor, its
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
	const scheduleLaunch = (tend: WorkerTend, ctx: WorkerContext, slot: string): void => {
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
		ctx: WorkerContext,
		input: DelegateWorkerInput,
	): Promise<{ status: "accepted"; slot: string; workerId: string }> => {
		await validateModel(tend, ctx, input.model, input.thinkingLevel);
		const accepted = await accept(ctx, input);
		scheduleLaunch(tend, ctx, accepted.slot);
		return { status: "accepted", slot: accepted.slot, workerId: accepted.slot };
	};

	/**
	 * The mail join the roster cannot make on its own.
	 *
	 * `ctx.sessions` carries no mail, so this reads the mailbox through the
	 * same public `sessions.messages` any caller uses. Paging is bounded by
	 * the mailbox's own cap, so the answer is the whole mailbox, never a
	 * silently truncated guess.
	 */
	const mailSummary = async (tend: WorkerTend, sessionId: string): Promise<MailSummary> => {
		let revision = 0;
		let count = 0;
		let last: MailSummary["last"];
		for (let page = 0; page < MAX_MAIL_PAGES; page += 1) {
			const answer = await tend.sessions.messages({
				id: sessionId,
				afterRevision: revision,
				limit: MAIL_PAGE,
			});
			if (answer.messages.length === 0) break;
			const tail = answer.messages[answer.messages.length - 1]!;
			count += answer.messages.length;
			revision = tail.revision;
			last = { from: tail.from, at: tail.createdAt };
			if (answer.messages.length < MAIL_PAGE) break;
		}
		return { revision, count, ...(last === undefined ? {} : { last }) };
	};

	/** The projection a verb works from: the one the caller already holds
	 *  from this tick, else a fresh reconcile. */
	const projectionFor = (
		tend: WorkerTend,
		ctx: WorkerContext,
		standing: WorkersProjection | undefined,
	): Promise<WorkersProjection> =>
		standing === undefined ? reconcile(tend, ctx) : Promise.resolve(standing);

	const inspect = async (
		tend: WorkerTend,
		ctx: WorkerContext,
		input: { workerId?: string; slot?: string; sessionId?: string; root?: string } = {},
		standing?: WorkersProjection,
	): Promise<{ workers: WorkerSummary[]; ungrouped: string[] }> => {
		const projection = await projectionFor(tend, ctx, standing);
		const visible = new Set(ctx.sessions.map((session) => session.id));
		const selected = projection.workers.filter(
			(worker) =>
				(input.workerId === undefined || worker.slot === input.workerId) &&
				(input.slot === undefined || worker.slot === input.slot) &&
				(input.sessionId === undefined || worker.sessionId === input.sessionId) &&
				(input.root === undefined || worker.root === input.root),
		);
		const workers: WorkerSummary[] = [];
		for (const worker of selected) {
			// Mail is only readable for a session that is still here; a departed
			// or archived Worker is answered honestly without a mail join.
			let enriched = worker;
			if (worker.sessionId !== null && visible.has(worker.sessionId)) {
				enriched = { ...worker, mail: await mailSummary(tend, worker.sessionId) };
				if (worker.state === "returned" || worker.state === "resting") {
					try {
						const result =
							worker.result ??
							resultFromTranscript(await tend.sessions.transcript({ id: worker.sessionId }), now());
						enriched = {
							...enriched,
							result,
							...(result.error ? { lastError: result.error } : {}),
						};
					} catch {
						/* Existing result and identity remain usable during runtime outages. */
					}
				}
			}
			workers.push(enriched);
		}
		return { workers, ungrouped: projection.ungrouped };
	};

	/** Resolve one durable identity and enforce supervision before any runtime access. */
	const ownedWorker = async (
		ctx: WorkerContext,
		workerId: string,
		caller: Extract<WorkerOrigin, { kind: "user" | "session" }>,
	) => {
		const entry = (await roster.entries()).find(
			(e) => e.slot === workerId || e.sessionId === workerId,
		);
		if (
			!entry ||
			entry.archived ||
			entry.departed ||
			(entry.sessionId && !ctx.sessions.some((s) => s.id === entry.sessionId))
		)
			throw new Error("Worker is not visible in this context.");
		if (
			caller.kind === "session" &&
			(entry.role !== "background" || entry.supervisor !== caller.sessionId)
		)
			throw new Error("A supervisor may control only its own direct background child.");
		return entry;
	};

	const models = async (tend: WorkerTend, ctx: WorkerContext, sessionId?: string) => {
		const session =
			ctx.sessions.find((s) => s.id === sessionId && s.alive) ??
			(sessionId === undefined ? ctx.sessions.find((s) => s.alive) : undefined);
		if (!session || !tend.sessions.agentInfo)
			return {
				status: "unavailable" as const,
				code: "model_catalog_unavailable",
				retryable: false,
				message:
					"Model discovery needs a live conversation in this context. Open one and retry models; do not guess a route.",
			};
		try {
			const info = await tend.sessions.agentInfo({ id: session.id });
			return {
				status: "ok" as const,
				sourceSessionId: session.id,
				models: modelsFromInfo(info).filter((m) => {
					try {
						return resolveModel(m.id) === m.id;
					} catch {
						return false;
					}
				}),
				thinkingLevels: info.thinkingLevels,
			};
		} catch (error) {
			return {
				status: "unavailable" as const,
				code: "model_catalog_unavailable",
				retryable: true,
				message: diagnosticText(messageOf(error)),
			};
		}
	};

	const validateModel = async (
		tend: WorkerTend,
		ctx: WorkerContext,
		model?: string,
		level?: string,
	) => {
		if (level && !["off", "minimal", "low", "medium", "high", "xhigh"].includes(level))
			throw new Error("Unsupported thinking level. Use off, minimal, low, medium, high, or xhigh.");
		if (!model || !tend.sessions.agentInfo) return;
		const catalog = await models(tend, ctx);
		// Discovery is an extra check when a live conversation can supply it,
		// never a prerequisite for the first PR/Worker lane or for recovery.
		// accept() and runLaunch() still enforce route syntax and profile policy;
		// Pi validates the selected model when starting the new conversation.
		if (catalog.status !== "ok") return;
		const selected = catalog.models.find((m) => m.id === model);
		if (!selected)
			throw new Error(
				"Unknown or disallowed configured model. Call actions.workers.models and use its exact id.",
			);
		if (selected.reasoning === false && level && level !== "off")
			throw new Error(
				"The selected model declares no reasoning support; choose thinkingLevel off.",
			);
	};

	const logs = async (
		tend: WorkerTend,
		ctx: WorkerContext,
		input: { workerId: string; cursor?: string; limit?: number },
		caller: Extract<WorkerOrigin, { kind: "user" | "session" }>,
	) => {
		const entry = await ownedWorker(ctx, input.workerId, caller);
		if (!entry.sessionId)
			return {
				status: "pending" as const,
				workerId: entry.slot,
				items: [],
				failure: entry.launchFailure,
			};
		try {
			const snapshot = await tend.sessions.transcript({ id: entry.sessionId });
			const version = `${snapshot.epoch ?? 0}:${snapshot.revision ?? 0}`;
			const limit = input.limit ?? 20;
			if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50)
				throw new Error("Log limit must be between 1 and 50.");
			let start = Math.max(0, snapshot.items.length - limit);
			if (input.cursor) {
				const match = /^(\d+):(\d+):(\d+)$/.exec(input.cursor);
				if (!match || `${match[1]}:${match[2]}` !== version)
					return {
						status: "cursor_expired" as const,
						workerId: entry.slot,
						message: "Transcript changed; read again without a cursor.",
					};
				start = Number(match[3]);
				if (!Number.isSafeInteger(start) || start > snapshot.items.length)
					throw new Error("Invalid log cursor.");
			}
			const end = Math.min(start + limit, snapshot.items.length);
			return {
				status: "ok" as const,
				workerId: entry.slot,
				sessionId: entry.sessionId,
				result: resultFromTranscript(snapshot, now(), entry.completionReported),
				items: snapshot.items.slice(start, end).map((item, offset) => {
					const raw = recordOf(item);
					const m = raw.message ? recordOf(raw.message) : raw;
					return {
						index: start + offset,
						role: m.role,
						text: diagnosticText(
							lineOf(m) ??
								(typeof m.errorMessage === "string" ? m.errorMessage : "[non-text event]"),
						),
					};
				}),
				previousCursor: start > 0 ? `${version}:${Math.max(0, start - limit)}` : null,
				nextCursor: end < snapshot.items.length ? `${version}:${end}` : null,
			};
		} catch (error) {
			return {
				status: "unavailable" as const,
				code: "transcript_unavailable",
				retryable: true,
				workerId: entry.slot,
				message: diagnosticText(messageOf(error)),
			};
		}
	};

	const cancel = async (
		tend: WorkerTend,
		ctx: WorkerContext,
		input: { workerId: string },
		caller: Extract<WorkerOrigin, { kind: "user" | "session" }>,
	) => {
		const entry = await ownedWorker(ctx, input.workerId, caller);
		if (!entry.sessionId)
			throw new Error(
				"Worker is still provisioning; inspect until a session exists before cancelling.",
			);
		if (!tend.sessions.abort)
			return {
				status: "unsupported" as const,
				code: "abort_unavailable",
				retryable: false,
				workerId: entry.slot,
			};
		const snapshot = await tend.sessions.transcript({ id: entry.sessionId });
		if (snapshot.status === "idle" || snapshot.status === "exited")
			return { status: "stopped" as const, workerId: entry.slot, sessionId: entry.sessionId };
		await tend.sessions.abort(entry.sessionId);
		await roster.patch(entry.slot, (e) => ({ ...e, cancelRequestedAt: now() }));
		const observed = await tend.sessions.transcript({ id: entry.sessionId });
		const stopped = observed.status === "idle" || observed.status === "exited";
		if (stopped)
			await roster.patch(entry.slot, (e) => ({
				...e,
				result: { status: "cancelled", at: now(), summary: "Worker stopped after cancellation." },
			}));
		return {
			status: stopped ? ("stopped" as const) : ("cancelling" as const),
			workerId: entry.slot,
			sessionId: entry.sessionId,
			observedStatus: observed.status,
		};
	};

	const wait = async (
		tend: WorkerTend,
		ctx: WorkerContext,
		input: { workerId: string; timeoutMs?: number },
		caller: Extract<WorkerOrigin, { kind: "user" | "session" }>,
	) => {
		const entry = await ownedWorker(ctx, input.workerId, caller);
		const timeoutMs = input.timeoutMs ?? 30000;
		if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 0 || timeoutMs > 60000)
			throw new Error("Wait timeout must be between 0 and 60000 milliseconds.");
		if (!entry.sessionId)
			return {
				status: entry.launchFailure ? "failed" : "pending",
				workerId: entry.slot,
				failure: entry.launchFailure,
			};
		try {
			let snapshot = await tend.sessions.transcript({ id: entry.sessionId });
			if (snapshot.status !== "idle" && snapshot.status !== "exited" && timeoutMs > 0) {
				if (!tend.sessions.await)
					return {
						status: "unsupported",
						code: "wait_unavailable",
						retryable: false,
						workerId: entry.slot,
						message:
							"Use actions.workers.inspect for a snapshot; completion is delivered to supervisor mail.",
					};
				await tend.sessions.await({
					session: { id: entry.sessionId, until: "resting" },
					timeoutMs,
				});
				snapshot = await tend.sessions.transcript({ id: entry.sessionId });
			}
			const stopped = snapshot.status === "idle" || snapshot.status === "exited";
			return {
				status: stopped ? "returned" : "running",
				workerId: entry.slot,
				sessionId: entry.sessionId,
				...(stopped
					? { result: resultFromTranscript(snapshot, now(), entry.completionReported) }
					: {}),
			};
		} catch (error) {
			return {
				status: "unavailable",
				code: "wait_unavailable",
				retryable: true,
				workerId: entry.slot,
				message: diagnosticText(messageOf(error)),
				recovery:
					"Inspect the worker or await supervisor mail; do not repeatedly call an unavailable wait.",
			};
		}
	};

	const retry = async (
		tend: WorkerTend,
		ctx: WorkerContext,
		input: { workerId: string; model?: string; thinkingLevel?: string },
		caller: Extract<WorkerOrigin, { kind: "user" | "session" }>,
	) => {
		const entry = await ownedWorker(ctx, input.workerId, caller);
		if (entry.sessionId) {
			const snapshot = await tend.sessions.transcript({ id: entry.sessionId });
			if (snapshot.status !== "idle" && snapshot.status !== "exited")
				throw new Error("Worker is still running. Cancel it and wait for stopped before retrying.");
		} else if (!entry.launchFailure)
			throw new Error("Worker is still provisioning; do not duplicate its launch.");
		const recipe = entry.recipe ?? entry.launch;
		if (!recipe || recipe.workspace.mode === "attached")
			throw new Error(
				"This legacy or attached Worker has no safely replayable recipe. Delegate explicitly.",
			);
		const model = input.model ?? recipe.model;
		const level = input.thinkingLevel ?? recipe.thinkingLevel;
		await validateModel(tend, ctx, model, level);
		// Keep the prior workspace intact. A retry is a linked new attempt, never cleanup.
		const accepted = await accept(
			ctx,
			{
				role: entry.role,
				goal: entry.goal,
				origin: entry.origin,
				workspace: recipe.workspace,
				...(model ? { model } : {}),
				...(level ? { thinkingLevel: level } : {}),
			},
			entry.slot,
		);
		scheduleLaunch(tend, ctx, accepted.slot);
		return {
			status: "accepted" as const,
			workerId: accepted.slot,
			slot: accepted.slot,
			retryOf: entry.slot,
		};
	};

	/**
	 * The approved end of a background goal: report, natural rest, explicit
	 * archive. Archive runs through the one public verb, so the hook does
	 * safe cleanup, retaining the clone and its reason when local work or a
	 * filesystem failure prevents reclamation.
	 */
	const archive = async (
		tend: WorkerTend,
		ctx: WorkerContext,
		input: { workerId?: string; sessionId?: string; slot?: string },
		requestedBy: Extract<WorkerOrigin, { kind: "user" | "session" }> = {
			kind: "user",
		},
		standing?: WorkersProjection,
	): Promise<{ slot: string; sessionId: string | null; role: WorkerRole }> => {
		if (input.workerId !== undefined) {
			if (input.slot !== undefined || input.sessionId !== undefined)
				throw new Error("Name one workerId, session id, or slot.");
			const entry = await ownedWorker(ctx, input.workerId, requestedBy);
			input = entry.sessionId ? { sessionId: entry.sessionId } : { slot: entry.slot };
		}
		if ((input.sessionId === undefined) === (input.slot === undefined)) {
			throw new Error("Archive one Worker: name either its session id or its slot.");
		}
		const projection = await projectionFor(tend, ctx, standing);
		const worker = projection.workers.find(
			(candidate) =>
				grouped(candidate.state) &&
				(input.sessionId === undefined
					? candidate.slot === input.slot
					: candidate.sessionId === input.sessionId),
		);
		if (worker === undefined) {
			throw new Error("That session is not a Worker this context can archive.");
		}
		if (requestedBy.kind === "session" && input.sessionId === undefined && !(worker.state === "failed" && worker.sessionId === null)) {
			throw new Error("A Worker supervisor must name its child's session id unless the launch failed before creating a session.");
		}
		if (
			requestedBy.kind === "session" &&
			(worker.role !== "background" || worker.supervisor !== requestedBy.sessionId)
		) {
			throw new Error("A Worker supervisor can archive only its own direct background child.");
		}
		if (requestedBy.kind === "session" && worker.state !== "returned" && !(worker.state === "failed" && worker.sessionId === null)) {
			throw new Error(
				`A Worker supervisor can archive its child only after it has returned; this Worker is ${worker.state}.`,
			);
		}
		if (worker.sessionId === null) {
			// A delegation whose spawn was lost: there is no session to archive,
			// only the clone it had already prepared.
			await lifecycle.discardPending(tend, worker.slot);
		} else {
			await tend.sessions.archive(worker.sessionId);
		}
		return { slot: worker.slot, sessionId: worker.sessionId, role: worker.role };
	};

	/**
	 * The Worker's own word that its work is finished. Only the session itself
	 * may say so; the word stands — replaced by a later one — until Brian
	 * cleans the Worker up, hands its PR to the PRs context, or the record
	 * leaves. Nothing here ends the session: that is his call, made on the page.
	 */
	const done = async (
		ctx: WorkerContext,
		input: { summary: string; pr?: number },
		requestedBy: Extract<WorkerOrigin, { kind: "user" | "session" }>,
	): Promise<{ recorded: true; pr: number | null; message: string }> => {
		if (requestedBy.kind !== "session") throw new Error("Only a Worker says its own work is done.");
		const summary = input.summary.trim();
		if (summary.length === 0) throw new Error("Say what was done, in a sentence.");
		const pr = input.pr ?? null;
		if (pr !== null && !(Number.isSafeInteger(pr) && pr > 0)) throw new Error("Name the pull request by its number.");
		if (!ctx.sessions.some((session) => session.id === requestedBy.sessionId)) throw new Error("The calling session must belong to this context.");
		const entries = await roster.entries();
		const entry = entries.find((candidate) => candidate.sessionId === requestedBy.sessionId && candidate.archived !== true);
		if (entry === undefined) throw new Error("The calling session is not a Worker of this context.");
		await roster.patch(entry.slot, (current) => ({ ...current, done: { at: now(), summary, pr } }));
		return {
			recorded: true,
			pr,
			message: pr === null
				? "Recorded. End your turn and wait: Brian decides whether this session is cleaned up or kept."
				: `Recorded. End your turn and wait: Brian decides whether this session is cleaned up, kept to babysit PR #${pr}, or replaced by a fresh one on the PR.`,
		};
	};

	/** Archive settled direct children through the ordinary lifecycle path. */
	const clearSettled = async (
		tend: WorkerTend,
		ctx: WorkerContext,
		input: { parentSessionId?: string },
		requestedBy: Extract<WorkerOrigin, { kind: "user" | "session" }>,
	): Promise<{
		cleared: string[];
		skipped: Array<{ workerId: string; reason: string }>;
		failures: Array<{ workerId: string; message: string }>;
	}> => {
		if (requestedBy.kind === "session" && input.parentSessionId !== undefined && input.parentSessionId !== requestedBy.sessionId) {
			throw new Error("A Worker may clear only its own settled background children.");
		}
		const parent = requestedBy.kind === "session" ? requestedBy.sessionId : input.parentSessionId;
		if (parent === undefined || !ctx.sessions.some((session) => session.id === parent)) {
			throw new Error("Name a parent session visible in this context.");
		}
		/* Cleanup observes the roster without running notification/wake reconciliation. */
		const projection = projectWorkers(await roster.entries(), ctx.sessions);
		const children = projection.workers.filter((worker) => worker.role === "background" && grouped(worker.state));
		const cleared: string[] = [];
		const skipped: Array<{ workerId: string; reason: string }> = [];
		const failures: Array<{ workerId: string; message: string }> = [];
		const settledTree = (worker: WorkerSummary, seen = new Set<string>()): boolean => {
			if (worker.state === "failed" && worker.sessionId === null) return true;
			if (worker.state !== "returned" || worker.sessionId === null || seen.has(worker.slot)) return false;
			seen.add(worker.slot);
			return children.filter((child) => child.supervisor === worker.sessionId).every((child) => settledTree(child, seen));
		};
		for (const worker of children.filter((child) => child.supervisor === parent)) {
			if (!settledTree(worker)) {
				skipped.push({ workerId: worker.slot, reason: "The Worker or one of its background descendants has not returned." });
				continue;
			}
			try {
				await archive(tend, ctx, worker.sessionId === null ? { slot: worker.slot } : { sessionId: worker.sessionId }, requestedBy, projection);
				cleared.push(worker.slot);
			} catch (error) {
				failures.push({ workerId: worker.slot, message: messageOf(error) });
			}
		}
		return { cleared, skipped, failures };
	};

	/**
	 * User-only emergency control: stop the visible background work in one
	 * tree, deepest-first, through the same archive verb. Frontline Workers in
	 * the tree are peers and are spared — ancestry never sweeps a peer.
	 */
	const stopTree = async (
		tend: WorkerTend,
		ctx: WorkerContext,
		input: { root: string },
		standing?: WorkersProjection,
	): Promise<{
		stopped: string[];
		spared: string[];
		failures: Array<{ slot: string; message: string }>;
	}> => {
		const projection = await projectionFor(tend, ctx, standing);
		const tree = projection.workers.filter(
			(worker) => worker.root === input.root && grouped(worker.state),
		);
		if (tree.length === 0) throw new Error("No visible Worker tree has that root.");
		const targets = tree
			.filter((worker) => worker.role === "background" && worker.sessionId !== null)
			.sort((left, right) => right.depth - left.depth);
		const stopped: string[] = [];
		const failures: Array<{ slot: string; message: string }> = [];
		for (const worker of targets) {
			try {
				await tend.sessions.archive(worker.sessionId!);
				stopped.push(worker.slot);
			} catch (error) {
				failures.push({ slot: worker.slot, message: messageOf(error) });
			}
		}
		return {
			stopped,
			spared: tree.filter((worker) => worker.role === "frontline").map((worker) => worker.slot),
			failures,
		};
	};

	const clones = async (tend: WorkerTend, ctx: WorkerContext): Promise<{ clones: CloneInventoryRow[] }> => {
		const entries = await roster.entries();
		const isInUse = cloneInUseOf(entries, await lifecycle.heldCheckouts(), new Set(ctx.sessions.map((session) => session.id)));
		const workspaces = workspacesFor(tend, ISOLATED_NAMESPACE);
		const inventoried = async (slot: string): Promise<CloneInventoryRow> => {
			const entry = entries.find((candidate) => candidate.slot === slot);
			const checkout = entry?.workspace !== undefined && "cwd" in entry.workspace ? { checkout: entry.workspace.cwd } : {};
			const said = (status: CloneInventoryRow["status"], why: CloneRetention): CloneInventoryRow => ({ workerId: slot, status, reason: why.sentence, fragment: why.fragment, ...checkout });
			if (entry === undefined || !isRetired(entry) || entry.workspace?.mode !== "isolated") return said("preserved", CLONE_RETENTION.notOwned);
			if (isInUse(entry)) return said("held", CLONE_RETENTION.heldElsewhere);
			try {
				if (!workspaces.inspectCleanup) throw new Error("Clone inspection is unavailable.");
				return { workerId: slot, ...(await workspaces.inspectCleanup(slot)) };
			} catch (error) {
				return said("preserved", couldNotVerify(messageOf(error)));
			}
		};
		const inventory: CloneInventoryRow[] = [];
		for (const slot of await workspaces.list()) inventory.push(await inventoried(slot));
		return { clones: inventory };
	};

	/**
	 * Brian's press on a Worker's done word — and the PRs lane's retire: the
	 * Worker and the background subworkers its archive takes along are marked
	 * `discardClone`, and the archive runs through the one lifecycle path,
	 * whose hook then takes each clone with its record, local work included —
	 * the work is on GitHub or nowhere it needs to be, as the Worker said. A
	 * clone another session still works in stays with that session, and the
	 * answer says so.
	 */
	const cleanUp = async (
		tend: WorkerTend,
		ctx: WorkerContext,
		input: { sessionId: string },
	): Promise<{ slot: string; removed: string[]; retained: Array<{ workerId: string; reason: string }> }> => {
		const projection = await reconcile(tend, ctx);
		const entries = await roster.entries();
		const worker = entries.find((entry) => entry.sessionId === input.sessionId && entry.archived !== true);
		if (worker === undefined) throw new Error("That session is not a Worker this context can clean up.");
		const tree = new Set([worker, ...supervisedDescendants(entries, input.sessionId, ctx.sessions)].map((entry) => entry.slot));
		await roster.mutate((current) => ({
			entries: current.map((entry) => (tree.has(entry.slot) ? { ...entry, discardClone: true as const } : entry)),
			result: undefined,
		}));
		await archive(tend, ctx, { sessionId: input.sessionId }, { kind: "user" }, projection);
		const after = (await roster.entries()).filter((entry) => tree.has(entry.slot));
		return {
			slot: worker.slot,
			removed: after.filter((entry) => entry.cloneRetention === undefined).map((entry) => entry.slot),
			retained: after.flatMap((entry) => (entry.cloneRetention === undefined ? [] : [{ workerId: entry.slot, reason: entry.cloneRetention.reason }])),
		};
	};

	/** Every clone an archived Worker of this roster still holds goes, local
	 *  work and all: the sweep a context whose work is all on its source (the
	 *  PRs lanes) runs, so a clone a Stop or a kill kept never waits for a fold. */
	const discardRetired = (tend: WorkerTend, ctx: WorkerContext) =>
		lifecycle.cleanupClones(tend, ctx.sessions, undefined, { discardLocalWork: true });

	return {
		delegate,
		adopt,
		enqueue,
		onLanded,
		inspect,
		models,
		logs,
		cancel,
		wait,
		retry,
		reconcile,
		archive,
		done,
		clearSettled,
		cleanUp,
		discardRetired,
		clones,
		deleteClone: (tend: WorkerTend, ctx: WorkerContext, workerId: string) => lifecycle.deleteClone(tend, ctx.sessions, workerId),
		cleanupClones: (tend: WorkerTend, ctx: WorkerContext, workerIds?: readonly string[]) => lifecycle.cleanupClones(tend, ctx.sessions, workerIds),
		stopTree,
		remove: lifecycle.remove,
		restore: lifecycle.restore,
	};
};

export type WorkerDelegation = ReturnType<typeof createWorkerDelegation>;

/** Luna through the devbox's litellm proxy — the only door the devbox pi
 *  has to the gpt-5.6 family (the bare `openai` provider carries no key
 *  there). Its cost is why naming may run on every lane. */
const DEVBOX_NAMING_MODEL = "litellm/openai/us/gpt-5.6-luna";

/** Delegation over the real devbox seams: managed clones, conversations on
 *  the context's declared agent program, names from Luna. */
const createDevboxWorkerDelegation = (
	roster: WorkerRoster = createWorkerRoster(),
	cleanup: CleanupQueue = createCleanupQueue(),
): WorkerDelegation =>
	createWorkerDelegation({
		roster,
		cleanup,
		workspacesFor: (tend, namespace) =>
			createManagedWorkspaces({
				namespace,
				runner: createManagedCommandRunner(tend),
			}),
		namerFor: (tend) =>
			createPiNamer({ runner: createManagedCommandRunner(tend), model: DEVBOX_NAMING_MODEL }),
	});

/**
 * The one delegation every authored context shares. A context delegates from
 * an explicit user-dispatched action with its own context origin, for example
 * `workerDelegation.delegate(tend, ctx, { role, goal, origin: { kind:
 * "context", contextId: "prs", goal: "#2135" } })`. There is no
 * cross-context action API and no auto-spawning loop.
 */
export const workerDelegation: WorkerDelegation = createDevboxWorkerDelegation();
