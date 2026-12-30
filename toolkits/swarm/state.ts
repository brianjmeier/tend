import {
  decodeWith,
  dict,
  findMailed,
  list,
  nameKey,
  nullable,
  real,
  refused,
  struct,
  text,
  type Answer,
  type Json,
  type Roster,
  type RosterEntry,
  type TendyId,
} from "tend";

export const ACTIONS = ["post", "open", "claim", "done", "unclaim"] as const;

export type Action = (typeof ACTIONS)[number];

export type TaskState = "open" | "claimed" | "done";

export const TASK_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,47}$/;

export const TEXT_MAX = 2000;

export const FEED_MAX = 200;

export const TASKS_MAX = 200;

export type SwarmTask = {
  readonly id: string;
  readonly title: string;
  readonly state: TaskState;
  readonly owner: string | null;
  readonly ownerName: string | null;
  readonly note: string;
  readonly updatedAt: number;
  readonly updatedBy: string;
};

export type SwarmEntry = {
  readonly seq: number;
  readonly at: number;
  readonly by: string | null;
  readonly byName: string;
  readonly kind: Action | "released";
  readonly task: string | null;
  readonly text: string;
  readonly mentions: readonly string[];
};

export type SwarmState = {
  readonly seq: number;
  readonly tasks: readonly SwarmTask[];
  readonly feed: readonly SwarmEntry[];
  readonly cursors: Readonly<Record<string, number>>;
};

export type Actor = {
  readonly key: string;
  readonly tendy: TendyId | null;
  readonly name: string;
  readonly isPerson: boolean;
};

export type PostInput = {
  readonly text: string;
  readonly task?: string;
  readonly action?: Action;
  readonly title?: string;
};

export type PostResult =
  | {
      readonly kind: "applied";
      readonly state: SwarmState;
      readonly entry: SwarmEntry;
      readonly task: SwarmTask | null;
    }
  | {
      readonly kind: "refused";
      readonly answer: Answer;
    };

export const EMPTY_STATE: SwarmState = {
  seq: 0,
  tasks: [],
  feed: [],
  cursors: {},
};

const isTaskState = (value: string): value is TaskState =>
  value === "open" || value === "claimed" || value === "done";

const isEntryKind = (value: string): value is Action | "released" =>
  value === "post" ||
  value === "open" ||
  value === "claim" ||
  value === "done" ||
  value === "unclaim" ||
  value === "released";

type RawTask = Omit<SwarmTask, "state"> & { readonly state: string };

type RawEntry = Omit<SwarmEntry, "kind"> & { readonly kind: string };

type RawState = {
  readonly seq: number;
  readonly tasks: readonly RawTask[];
  readonly feed: readonly RawEntry[];
  readonly cursors: Readonly<Record<string, number>>;
};

const taskDecoder = struct<RawTask>({
  id: text,
  title: text,
  state: text,
  owner: nullable(text),
  ownerName: nullable(text),
  note: text,
  updatedAt: real,
  updatedBy: text,
});

const entryDecoder = struct<RawEntry>({
  seq: real,
  at: real,
  by: nullable(text),
  byName: text,
  kind: text,
  task: nullable(text),
  text: text,
  mentions: list(text),
});

const stateDecoder = struct<RawState>({
  seq: real,
  tasks: list(taskDecoder),
  feed: list(entryDecoder),
  cursors: dict(text, real),
});

export const storeKey = (garden: TendyId): string => `board:${garden}`;

export const decodeState = (
  raw: Json | null,
):
  | { readonly kind: "ok"; readonly state: SwarmState }
  | { readonly kind: "corrupt" } => {
  if (raw === null) return { kind: "ok", state: EMPTY_STATE };
  const parsed = decodeWith(stateDecoder, raw);
  if (parsed.kind !== "decoded") return { kind: "corrupt" };
  const { seq, tasks, feed, cursors } = parsed.value;
  if (!tasks.every((task) => isTaskState(task.state)))
    return { kind: "corrupt" };
  if (!feed.every((entry) => isEntryKind(entry.kind)))
    return { kind: "corrupt" };
  return {
    kind: "ok",
    state: {
      seq,
      tasks: tasks as readonly SwarmTask[],
      feed: feed as readonly SwarmEntry[],
      cursors,
    },
  };
};

export const validatePost = (input: PostInput): string | null => {
  const body = input.text.trim();
  if (body.length === 0) return "text cannot be blank";
  if ([...body].length > TEXT_MAX)
    return `text is at most ${TEXT_MAX} characters`;
  const action: Action =
    input.action ?? (input.task !== undefined ? "open" : "post");
  if (action !== "post" && input.task === undefined)
    return `action "${action}" requires a task id`;
  if (input.task !== undefined && !TASK_ID_PATTERN.test(input.task))
    return "task id must be 1 to 48 lowercase letters, digits, dots, underscores or hyphens, starting with a letter or digit";
  if (input.title !== undefined && [...input.title.trim()].length > 120)
    return "title is at most 120 characters";
  return null;
};

const firstLine = (value: string): string => {
  const line = value.trim().split(/\r?\n/, 1)[0] ?? "";
  const chars = [...line];
  return chars.length <= 120 ? line : `${chars.slice(0, 117).join("")}...`;
};

const trimFeed = (entries: readonly SwarmEntry[]): readonly SwarmEntry[] =>
  entries.length <= FEED_MAX
    ? entries
    : entries.slice(entries.length - FEED_MAX);

const upsertTask = (
  tasks: readonly SwarmTask[],
  next: SwarmTask,
): readonly SwarmTask[] => {
  const exists = tasks.some((item) => item.id === next.id);
  const updated = exists
    ? tasks.map((item) => (item.id === next.id ? next : item))
    : [...tasks, next];
  return updated.length <= TASKS_MAX
    ? updated
    : updated.slice(updated.length - TASKS_MAX);
};

export const applyPost = (
  state: SwarmState,
  actor: Actor,
  input: PostInput,
  mentions: readonly string[],
  now: number,
): PostResult => {
  const body = input.text.trim();
  const action: Action =
    input.action ?? (input.task !== undefined ? "open" : "post");
  const taskId = input.task ?? null;
  const existing =
    taskId === null
      ? null
      : (state.tasks.find((item) => item.id === taskId) ?? null);
  let nextTask: SwarmTask | null = existing;

  if (action === "open" && taskId !== null) {
    if (existing !== null) {
      const held =
        existing.ownerName !== null
          ? ` (${existing.state} by ${existing.ownerName})`
          : ` (${existing.state})`;
      return {
        kind: "refused",
        answer: refused(
          "invalid",
          `task "${taskId}" already exists${held}: claim, update or pick another id`,
        ),
      };
    }
    nextTask = {
      id: taskId,
      title: input.title?.trim() || firstLine(body),
      state: "open",
      owner: null,
      ownerName: null,
      note: body,
      updatedAt: now,
      updatedBy: actor.name,
    };
  } else if (action === "claim" && taskId !== null) {
    if (existing !== null && existing.state === "done") {
      return {
        kind: "refused",
        answer: refused(
          "invalid",
          `task "${taskId}" is already done (finished by ${existing.ownerName ?? existing.updatedBy})`,
        ),
      };
    }
    if (
      existing !== null &&
      existing.state === "claimed" &&
      existing.owner !== null &&
      existing.owner !== actor.tendy &&
      !actor.isPerson
    ) {
      return {
        kind: "refused",
        answer: refused(
          "invalid",
          `task "${taskId}" is already claimed by ${existing.ownerName ?? existing.owner} ("${firstLine(existing.note)}")`,
        ),
      };
    }
    nextTask = {
      id: taskId,
      title: input.title?.trim() || existing?.title || firstLine(body),
      state: "claimed",
      owner: actor.tendy,
      ownerName: actor.name,
      note: body,
      updatedAt: now,
      updatedBy: actor.name,
    };
  } else if (action === "done" && taskId !== null) {
    if (
      existing !== null &&
      existing.state === "claimed" &&
      existing.owner !== null &&
      existing.owner !== actor.tendy &&
      !actor.isPerson
    ) {
      return {
        kind: "refused",
        answer: refused(
          "invalid",
          `task "${taskId}" is claimed by ${existing.ownerName ?? existing.owner}: ask them to finish or unclaim it first`,
        ),
      };
    }
    nextTask = {
      id: taskId,
      title: input.title?.trim() || existing?.title || firstLine(body),
      state: "done",
      owner: existing?.owner ?? actor.tendy,
      ownerName: existing?.ownerName ?? actor.name,
      note: body,
      updatedAt: now,
      updatedBy: actor.name,
    };
  } else if (action === "unclaim" && taskId !== null) {
    if (existing === null) {
      return {
        kind: "refused",
        answer: refused(
          "invalid",
          `task "${taskId}" does not exist on this board`,
        ),
      };
    }
    if (existing.state !== "claimed") {
      return {
        kind: "refused",
        answer: refused(
          "invalid",
          `task "${taskId}" is ${existing.state}, not claimed`,
        ),
      };
    }
    if (
      existing.owner !== null &&
      existing.owner !== actor.tendy &&
      !actor.isPerson
    ) {
      return {
        kind: "refused",
        answer: refused(
          "invalid",
          `task "${taskId}" is claimed by ${existing.ownerName ?? existing.owner}: only they or the person can release it`,
        ),
      };
    }
    nextTask = {
      ...existing,
      state: "open",
      owner: null,
      ownerName: null,
      note: body,
      updatedAt: now,
      updatedBy: actor.name,
    };
  } else if (action === "post" && existing !== null) {
    nextTask = {
      ...existing,
      note: body,
      updatedAt: now,
      updatedBy: actor.name,
    };
  }

  const seq = state.seq + 1;
  const entry: SwarmEntry = {
    seq,
    at: now,
    by: actor.tendy,
    byName: actor.name,
    kind: action,
    task: taskId,
    text: body,
    mentions,
  };
  const nextTasks =
    nextTask === null ? state.tasks : upsertTask(state.tasks, nextTask);
  const nextCursors = { ...state.cursors, [actor.key]: seq };
  return {
    kind: "applied",
    state: {
      seq,
      tasks: nextTasks,
      feed: trimFeed([...state.feed, entry]),
      cursors: nextCursors,
    },
    entry,
    task: nextTask,
  };
};

export const releaseClaimsOf = (
  state: SwarmState,
  tendyId: TendyId,
  tendyName: string,
  now: number,
): { readonly state: SwarmState; readonly released: readonly string[] } => {
  const held = state.tasks.filter(
    (task) => task.state === "claimed" && task.owner === tendyId,
  );
  if (held.length === 0) return { state, released: [] };
  let seq = state.seq;
  const added: SwarmEntry[] = [];
  const tasks = state.tasks.map((task) => {
    if (task.state !== "claimed" || task.owner !== tendyId) return task;
    seq += 1;
    added.push({
      seq,
      at: now,
      by: null,
      byName: "Swarm board",
      kind: "released",
      task: task.id,
      text: `Released "${task.id}" when ${tendyName} ended.`,
      mentions: [],
    });
    return {
      ...task,
      state: "open" as const,
      owner: null,
      ownerName: null,
      note: `Released when ${tendyName} ended.`,
      updatedAt: now,
      updatedBy: "Swarm board",
    };
  });
  return {
    state: {
      ...state,
      seq,
      tasks,
      feed: trimFeed([...state.feed, ...added]),
    },
    released: held.map((task) => task.id),
  };
};

const MENTION_PATTERN = /(?:^|[\s(])@([A-Za-z0-9][A-Za-z0-9._-]{0,63})/g;

const cleanMention = (token: string): string =>
  token
    .replace(/^@/, "")
    .trim()
    .replace(/[.,;:!?)]+$/, "");

export const resolveMentions = (
  body: string,
  explicitNotify: readonly string[] | undefined,
  siblings: readonly RosterEntry[],
  selfId: TendyId | null,
): {
  readonly matched: readonly RosterEntry[];
  readonly unknown: readonly string[];
} => {
  const scopedRoster: Roster = { entries: siblings };
  const byId = new Map<TendyId, RosterEntry>();
  const unknown: string[] = [];

  const matchOne = (token: string, recordUnknown: boolean): void => {
    const trimmed = recordUnknown
      ? token.replace(/^@/, "").trim()
      : cleanMention(token);
    if (trimmed === "") return;
    const direct = findMailed(scopedRoster, trimmed);
    const byKey =
      direct ??
      siblings.find((entry) => nameKey(entry.name) === nameKey(trimmed)) ??
      null;
    if (byKey === null) {
      if (recordUnknown) unknown.push(trimmed);
      return;
    }
    if (byKey.id !== selfId) byId.set(byKey.id, byKey);
  };

  for (const target of explicitNotify ?? []) matchOne(target, true);
  for (const match of body.matchAll(MENTION_PATTERN)) {
    const token = match[1];
    if (token !== undefined) matchOne(token, false);
  }

  return { matched: [...byId.values()], unknown };
};
