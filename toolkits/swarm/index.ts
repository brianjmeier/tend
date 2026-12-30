import {
  defineToolkit,
  doneAll,
  getTendy,
  refused,
  seenFrom,
  type Answer,
  type Json,
  type RosterEntry,
  type Tend,
  type TendyId,
} from "tend";

import { readFeed, readTasks, SWARM_COMPONENTS } from "./board";
import {
  ACTIONS,
  applyPost,
  decodeState,
  releaseClaimsOf,
  resolveMentions,
  storeKey,
  validatePost,
  type Action,
  type Actor,
  type SwarmState,
} from "./state";

const REFRESH_MS = 60_000;

const SWARM_GARDEN_ROLE = "swarm-garden";

const SKILL = {
  name: "swarm-board",
  description:
    "Coordinate with sibling subgardens on the shared Swarm board using swarm.post and swarm.read.",
  body: `This garden shares a live Swarm board with your sibling subgardens.

- Pull before acting: call \`swarm.read\` to see open/claimed tasks and only the posts added since your last read. Use \`since: "all"\` on your first read if you want older context, or \`peek: true\` to look without moving your read cursor.
- Dump updates and task transitions through one tool: \`swarm.post\`.
  - Plain update: \`swarm.post({ text: "..." })\`
  - Add a task: \`swarm.post({ task: "auth-rls", action: "open", text: "..." })\`
  - Claim atomically: \`swarm.post({ task: "auth-rls", action: "claim", text: "..." })\` — refuses immediately if another sibling already claimed it.
  - Finish or release: \`action: "done"\` or \`action: "unclaim"\`.
- Pull-first, never noisy: posts do not wake every sibling. Put \`@Name\` in \`text\` (or pass \`notify: ["Name"]\`) only when a specific sibling actually needs to wake now.`,
} as const;

const targetGarden = (
  tend: Tend,
  board: "parent" | "own" | undefined,
  explicitGarden: string | undefined,
):
  | { readonly kind: "ok"; readonly garden: TendyId }
  | { readonly kind: "refused"; readonly answer: Answer } => {
  if (explicitGarden !== undefined) {
    const found = getTendy(tend.roster(), explicitGarden as TendyId);
    if (found === null)
      return {
        kind: "refused",
        answer: refused(
          { kind: "unknown", closest: [] },
          `no garden is called ${explicitGarden}`,
        ),
      };
    if (tend.caller.kind === "tendy") {
      const ownId = tend.caller.who.tendy;
      const allowed =
        found.id === ownId ||
        found.id === tend.caller.garden ||
        seenFrom(found).includes(ownId);
      if (!allowed)
        return {
          kind: "refused",
          answer: refused(
            "denied",
            "you may target only your own garden, the garden you stand in, or a direct child",
          ),
        };
    }
    return { kind: "ok", garden: found.id };
  }
  if (tend.caller.kind === "tendy") {
    if (board === "own") return { kind: "ok", garden: tend.caller.who.tendy };
    if (board === "parent") return { kind: "ok", garden: tend.caller.garden };
    const self = getTendy(tend.roster(), tend.caller.who.tendy);
    if (self?.role === SWARM_GARDEN_ROLE)
      return { kind: "ok", garden: self.id };
    return { kind: "ok", garden: tend.caller.garden };
  }
  return { kind: "ok", garden: tend.caller.garden };
};

const actorOf = (tend: Tend): Actor => {
  if (tend.caller.kind === "tendy") {
    const id = tend.caller.who.tendy;
    const entry = getTendy(tend.roster(), id);
    return {
      key: `tendy:${id}`,
      tendy: id,
      name: entry?.name ?? id,
      isPerson: false,
    };
  }
  if (tend.caller.kind === "person") {
    return { key: "person", tendy: null, name: "Person", isPerson: true };
  }
  return {
    key: `system:${tend.caller.garden}`,
    tendy: null,
    name: "Tend",
    isPerson: false,
  };
};

const siblingsIn = (tend: Tend, garden: TendyId): readonly RosterEntry[] =>
  tend
    .roster()
    .entries.filter(
      (entry) =>
        entry.helping === null &&
        (entry.id === garden || seenFrom(entry).includes(garden)),
    );

const post = async (
  tend: Tend,
  input: {
    readonly text: string;
    readonly task?: string;
    readonly action?: Action;
    readonly title?: string;
    readonly notify?: readonly string[];
    readonly board?: "parent" | "own";
    readonly garden?: string;
  },
): Promise<Answer> => {
  const wrong = validatePost(input);
  if (wrong !== null) return refused("invalid", wrong);

  const resolved = targetGarden(tend, input.board, input.garden);
  if (resolved.kind === "refused") return resolved.answer;
  const garden = resolved.garden;
  const actor = actorOf(tend);
  const siblings = siblingsIn(tend, garden);
  const { matched, unknown } = resolveMentions(
    input.text,
    input.notify,
    siblings,
    actor.tendy,
  );
  const mentionNames = matched.map((entry) => entry.name);
  const key = storeKey(garden);
  const now = tend.world.clock.now();

  const outcome: {
    refusal?: Answer;
    entry?: Json;
    task?: Json | null;
    seq?: number;
  } = {};

  const written = await tend.store.transact((stored) => {
    const changes = new Map<string, Json>();
    const decoded = decodeState(stored.get(key));
    if (decoded.kind === "corrupt") {
      outcome.refusal = refused(
        "invalid",
        "The saved swarm board state is unreadable. Nothing was changed.",
      );
      return changes;
    }
    const applied = applyPost(decoded.state, actor, input, mentionNames, now);
    if (applied.kind === "refused") {
      outcome.refusal = applied.answer;
      return changes;
    }
    changes.set(key, applied.state as unknown as Json);
    outcome.entry = applied.entry as unknown as Json;
    outcome.task = applied.task as unknown as Json | null;
    outcome.seq = applied.entry.seq;
    return changes;
  });

  if (outcome.refusal !== undefined) return outcome.refusal;
  if (written.kind !== "written")
    return refused("unreachable", "Could not save the swarm board update.");

  const notified: string[] = [];
  const unreached: { readonly to: string; readonly why: string }[] =
    unknown.map((name) => ({
      to: name,
      why: "no sibling with that name in this garden",
    }));

  const taskTag = input.task !== undefined ? ` [${input.task}]` : "";
  const mailBody = `Swarm board (${actor.name}${taskTag}):\n\n${input.text.trim()}`;

  for (const peer of matched) {
    if (
      peer.role === SWARM_GARDEN_ROLE &&
      !(input.notify ?? []).some(
        (name) =>
          name.replace(/^@/, "").trim().toLowerCase() ===
            peer.name.toLowerCase() || name === peer.id,
      )
    )
      continue;
    const sent = await tend.mail(peer.id, mailBody);
    if (sent.kind === "done") notified.push(peer.name);
    else
      unreached.push({
        to: peer.name,
        why:
          sent.kind === "refused" ? sent.refusal.why : sent.condition.waitsFor,
      });
  }

  return doneAll({
    garden,
    seq: outcome.seq ?? 0,
    entry: outcome.entry ?? null,
    task: outcome.task ?? null,
    notified,
    ...(unreached.length > 0 ? { unreached } : {}),
  });
};

const read = async (
  tend: Tend,
  input: {
    readonly since?: string;
    readonly peek?: boolean;
    readonly board?: "parent" | "own";
    readonly garden?: string;
  },
): Promise<Answer> => {
  const mode = input.since ?? "unread";
  let explicitSeq: number | null = null;
  if (mode !== "unread" && mode !== "all") {
    if (!/^(0|[1-9][0-9]*)$/.test(mode)) {
      return refused(
        "invalid",
        'since must be "unread", "all", or a non-negative integer sequence number',
      );
    }
    explicitSeq = Number(mode);
  }

  const resolved = targetGarden(tend, input.board, input.garden);
  if (resolved.kind === "refused") return resolved.answer;
  const garden = resolved.garden;
  const actor = actorOf(tend);
  const key = storeKey(garden);
  const peek = input.peek ?? false;

  const result: {
    refusal?: Answer;
    state?: SwarmState;
    previousCursor?: number;
  } = {};

  if (peek) {
    const decoded = decodeState(await tend.store.get(key));
    if (decoded.kind === "corrupt")
      return refused("invalid", "The saved swarm board state is unreadable.");
    result.state = decoded.state;
    result.previousCursor = decoded.state.cursors[actor.key] ?? 0;
  } else {
    const written = await tend.store.transact((stored) => {
      const changes = new Map<string, Json>();
      const decoded = decodeState(stored.get(key));
      if (decoded.kind === "corrupt") {
        result.refusal = refused(
          "invalid",
          "The saved swarm board state is unreadable.",
        );
        return changes;
      }
      const prev = decoded.state.cursors[actor.key] ?? 0;
      result.previousCursor = prev;
      if (prev < decoded.state.seq) {
        const next: SwarmState = {
          ...decoded.state,
          cursors: {
            ...decoded.state.cursors,
            [actor.key]: decoded.state.seq,
          },
        };
        changes.set(key, next as unknown as Json);
        result.state = next;
      } else {
        result.state = decoded.state;
      }
      return changes;
    });
    if (result.refusal !== undefined) return result.refusal;
    if (written.kind !== "written")
      return refused("unreachable", "Could not update the read cursor.");
  }

  const state = result.state!;
  const previousCursor = result.previousCursor ?? 0;
  const floor =
    mode === "all" ? 0 : explicitSeq !== null ? explicitSeq : previousCursor;
  const entries = state.feed.filter((entry) => entry.seq > floor);
  const unreadBefore = state.feed.filter(
    (entry) => entry.seq > previousCursor,
  ).length;

  return doneAll({
    garden,
    cursor: peek ? previousCursor : state.seq,
    latestSeq: state.seq,
    unreadBefore,
    tasks: {
      open: state.tasks.filter(
        (task) => task.state === "open",
      ) as unknown as Json[],
      claimed: state.tasks.filter(
        (task) => task.state === "claimed",
      ) as unknown as Json[],
      done: state.tasks.filter(
        (task) => task.state === "done",
      ) as unknown as Json[],
    },
    entries: entries as unknown as Json[],
  });
};

export default defineToolkit({
  id: "swarm",
  name: "Swarm board",
  needs:
    "Assign to sibling subgardens and to the swarm-garden role (or any Gardener) to share a live pull-first board.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    post: {
      says: 'Post an update or transition a task on the shared Swarm board. action is "post" (default without task), "open" (default with task), "claim" (atomic; refuses synchronously if another sibling holds it), "done", or "unclaim". Pull-first: posts do not wake every sibling; put @Name in text or pass notify to wake only named peers.',
      input: {
        text: {
          type: "string",
          description: "Message, finding, or task summary.",
        },
        task: {
          type: "string",
          optional: true,
          description:
            "Optional task slug (lowercase letters, digits, ., _, -).",
        },
        action: {
          type: "string",
          enum: ACTIONS,
          optional: true,
          description: "post, open, claim, done, or unclaim.",
        },
        title: {
          type: "string",
          optional: true,
          description:
            "Short card title for open/claim (defaults to first line of text).",
        },
        notify: {
          type: "array",
          items: "string",
          optional: true,
          description: "Specific sibling names or ids to wake via mail.",
        },
        board: {
          type: "string",
          enum: ["parent", "own"],
          optional: true,
          description:
            'Which board to target: "parent" (default for subgardens) or "own" (for a Gardener seeding tasks for its children).',
        },
        garden: {
          type: "string",
          optional: true,
          description:
            "Optional TendyId of a direct child swarm-garden to target.",
        },
      },
      onlyReads: false,
      reachesTendies: true,
      calledBy: "anyone",
      call: post,
    },
    read: {
      says: 'Read the shared Swarm board: current tasks (open, claimed, done) and feed entries. Defaults to since="unread" using your own read cursor so you see only what is new; pass since="all" or a sequence number to read older entries, and peek=true to look without moving your cursor.',
      input: {
        since: {
          type: "string",
          optional: true,
          description:
            '"unread" (default), "all", or a non-negative integer sequence number.',
        },
        peek: {
          type: "boolean",
          optional: true,
          description: "Read without advancing your read cursor.",
        },
        board: {
          type: "string",
          enum: ["parent", "own"],
          optional: true,
          description:
            'Which board to read: "parent" (default for subgardens) or "own" (for a Gardener).',
        },
        garden: {
          type: "string",
          optional: true,
          description:
            "Optional TendyId of a direct child swarm-garden to read.",
        },
      },
      onlyReads: false,
      reachesTendies: false,
      calledBy: "anyone",
      call: read,
    },
  },
  listens: [],
  words: {},
  publishes: {
    tasks: {
      shape: "list",
      every: REFRESH_MS,
      params: [],
      read: readTasks,
    },
    feed: {
      shape: "list",
      every: REFRESH_MS,
      params: [],
      read: readFeed,
    },
  },
  base: false,
  supervises: null,
  skills: [SKILL],
  components: SWARM_COMPONENTS,
  results: [],
  ended: async (tend, ending) => {
    const entry = getTendy(tend.roster(), ending.tendy);
    const parent = entry?.parent ?? tend.caller.garden;
    const key = storeKey(parent);
    const name = entry?.name ?? ending.tendy;
    const now = tend.world.clock.now();
    await tend.store.transact((stored) => {
      const changes = new Map<string, Json>();
      const decoded = decodeState(stored.get(key));
      if (decoded.kind !== "ok") return changes;
      const updated = releaseClaimsOf(decoded.state, ending.tendy, name, now);
      if (updated.released.length === 0) return changes;
      changes.set(key, updated.state as unknown as Json);
      return changes;
    });
  },
});
