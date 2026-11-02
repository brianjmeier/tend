import { isRecord } from "./decode";
import { readJsonLines } from "./json-lines";
import type { RosterEntry, WorkerLaunch, WorkerOrigin } from "./roster-entry";

export const ARCHIVED_GOAL_BOUND = 280;
export const ARCHIVED_RETENTION_MS = 7 * 24 * 60 * 60 * 1_000;

export type ArchiveLine =
	| { slot: string; sessionId: string | null; goal: string }
	| { slot: string; sessionId: string | null; fields: Partial<RosterEntry> }
	| { slot: string; sessionId: string | null; entry: RosterEntry };

export type Compacted = { items: RosterEntry[]; shelved: ArchiveLine[] };

export const firstLineWithin = (goal: string): string => {
	const line = goal.split("\n").find((each) => each.trim() !== "") ?? goal.trim();
	return line.length <= ARCHIVED_GOAL_BOUND ? line : `${line.slice(0, ARCHIVED_GOAL_BOUND - 1)}…`;
};

const evidenceOf = (entry: RosterEntry): (string | undefined)[] => [
	entry.leaving?.at,
	entry.cloneRetention?.at,
	entry.outcome?.at,
	entry.done?.at,
	entry.endedAt,
	entry.rested?.at,
	entry.launchFailure?.at,
	entry.createdAt,
];

const archivedSince = (entry: RosterEntry, now: number): number => {
	if (entry.archivedAt !== undefined) return Date.parse(entry.archivedAt);
	const times = evidenceOf(entry).flatMap((at) => (at === undefined ? [] : [Date.parse(at)])).filter(Number.isFinite);
	return times.length === 0 ? now : Math.max(...times);
};

const stamped = (entry: RosterEntry, now: number): RosterEntry =>
	entry.archived !== true || entry.archivedAt !== undefined ? entry : { ...entry, archivedAt: new Date(archivedSince(entry, now)).toISOString() };

export const stampNewlyArchived = (before: readonly RosterEntry[], after: RosterEntry[], now: number): RosterEntry[] => {
	const wasArchived = new Set(before.filter((entry) => entry.archived === true).map((entry) => entry.slot));
	return after.map((entry) =>
		entry.archived === true && entry.archivedAt === undefined && !wasArchived.has(entry.slot) ? { ...entry, archivedAt: new Date(now).toISOString() } : entry,
	);
};

const isStillHeld = (entry: RosterEntry): boolean =>
	entry.cloneRetention !== undefined || (entry.owed?.length ?? 0) > 0 || (entry.answering?.length ?? 0) > 0;

const isExpired = (entry: RosterEntry, now: number): boolean =>
	entry.archived === true && !isStillHeld(entry) && now - archivedSince(entry, now) >= ARCHIVED_RETENTION_MS;

const referencedBy = (kept: readonly RosterEntry[]): { sessions: Set<string>; slots: Set<string> } => ({
	sessions: new Set(kept.flatMap((entry) => (entry.supervisor === null ? [] : [entry.supervisor]))),
	slots: new Set(kept.flatMap((entry) => [
		...(entry.retryOf === undefined ? [] : [entry.retryOf]),
		...(entry.workspace?.mode === "inherited" ? [entry.workspace.clone.slot] : []),
	])),
});

const movingOut = (entries: readonly RosterEntry[], now: number): Set<string> => {
	let moving = new Set(entries.filter((entry) => isExpired(entry, now)).map((entry) => entry.slot));
	for (;;) {
		const { sessions, slots } = referencedBy(entries.filter((entry) => !moving.has(entry.slot)));
		const next = new Set([...moving].filter((slot) => {
			const entry = entries.find((each) => each.slot === slot)!;
			return !slots.has(slot) && (entry.sessionId === undefined || !sessions.has(entry.sessionId));
		}));
		if (next.size === moving.size) return moving;
		moving = next;
	}
};

const KEPT_RECIPE_KEYS = ["workspace", "refs", "workflow"] as const;

const slimRecipe = (recipe: WorkerLaunch): WorkerLaunch => ({
	workspace: recipe.workspace,
	...(recipe.refs === undefined ? {} : { refs: recipe.refs }),
	...(recipe.workflow === undefined ? {} : { workflow: recipe.workflow }),
});

const slimOrigin = (origin: WorkerOrigin): WorkerOrigin =>
	origin.kind === "station" ? { ...origin, goal: firstLineWithin(origin.goal) } : origin;

const slimmed = (entry: RosterEntry): { entry: RosterEntry; fields: Partial<RosterEntry> | null } => {
	const fields: Partial<RosterEntry> = {};
	let next: RosterEntry = entry;
	if (entry.rested !== undefined) {
		fields.rested = entry.rested;
		const { rested: _rested, ...rest } = next;
		next = rest;
	}
	if (entry.recipe !== undefined && Object.keys(entry.recipe).some((key) => !(KEPT_RECIPE_KEYS as readonly string[]).includes(key))) {
		fields.recipe = entry.recipe;
		next = { ...next, recipe: slimRecipe(entry.recipe) };
	}
	if (entry.origin.kind === "station" && firstLineWithin(entry.origin.goal) !== entry.origin.goal) {
		fields.origin = entry.origin;
		next = { ...next, origin: slimOrigin(entry.origin) };
	}
	return { entry: next, fields: Object.keys(fields).length === 0 ? null : fields };
};

export const compactRoster = (entries: readonly RosterEntry[], now: number): Compacted => {
	const moving = movingOut(entries, now);
	const shelved: ArchiveLine[] = [];
	const items: RosterEntry[] = [];
	for (const entry of entries) {
		const sessionId = entry.sessionId ?? null;
		if (moving.has(entry.slot)) {
			shelved.push({ slot: entry.slot, sessionId, entry: stamped(entry, now) });
			continue;
		}
		if (entry.archived !== true) {
			items.push(entry);
			continue;
		}
		const { entry: slim, fields } = slimmed(stamped(entry, now));
		if (fields !== null) shelved.push({ slot: entry.slot, sessionId, fields });
		if (slim.goal.length > ARCHIVED_GOAL_BOUND) {
			shelved.push({ slot: entry.slot, sessionId, goal: slim.goal });
			items.push({ ...slim, goal: firstLineWithin(slim.goal) });
		} else items.push(slim);
	}
	return { items, shelved };
};

const isArchiveLine = (value: unknown): value is ArchiveLine =>
	isRecord(value) && typeof value.slot === "string" && ("goal" in value || "fields" in value || "entry" in value);

const linesFor = (archive: string, id: string): ArchiveLine[] => {
	const quoted = JSON.stringify(id);
	const mentioning = archive.split("\n").filter((text) => text.includes(quoted)).join("\n");
	return readJsonLines(mentioning, isArchiveLine).entries.filter((line) => line.slot === id || line.sessionId === id);
};

export const archivedGoalIn = (archive: string, slot: string): string | undefined => {
	const lines = linesFor(archive, slot).filter((line) => line.slot === slot);
	const goal = lines.flatMap((line) => ("goal" in line ? [line.goal] : [])).at(-1);
	return goal ?? lines.flatMap((line) => ("entry" in line ? [line.entry.goal] : [])).at(-1);
};

export const archivedEntryIn = (archive: string, id: string): unknown | undefined => {
	const lines = linesFor(archive, id);
	const moved = lines.flatMap((line) => ("entry" in line ? [line.entry] : [])).at(-1);
	if (moved === undefined) return undefined;
	const own = lines.filter((line) => line.slot === moved.slot);
	const fields = own.flatMap((line) => ("fields" in line ? [line.fields] : [])).reduce((all, each) => ({ ...all, ...each }), {});
	const goal = archivedGoalIn(archive, moved.slot) ?? moved.goal;
	return { ...moved, ...fields, goal };
};
