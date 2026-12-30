import {
  BOARD_CALL_REGIONS,
  own,
  statements,
  type Json,
  type Tend,
  type TendyId,
} from "tend";

import {
  decodeState,
  storeKey,
  type SwarmEntry,
  type SwarmTask,
} from "./state";

const FEED_SHOWN = 40;

export const SWARM_DESK = statements(
  'root = Stack("stack", [head, talk])',
  "head = Head([strips])",
  "strips = Strips()",
  'asks = Asks("inside")',
  'waiting = Proposals("asks")',
  'talk = Conversation("Talk", [asks, waiting, tasks, feed, children, page, regions, comments])',
  'tasks = Columns("tasks")',
  'feed = Listed("feed")',
  'children = Tendies("Subgardens")',
  'page = Page("canvas")',
  "regions = Regions()",
  'comments = Comments("right")',
);

export const SWARM_COMPONENTS = {
  board: [
    {
      id: "tasks",
      title: "Tasks",
      component: "bound-columns",
      source: own("swarm.tasks"),
    },
    {
      id: "feed",
      title: "Feed",
      component: "bound-list",
      source: own("swarm.feed"),
    },
  ],
  desk: {
    params: [],
    regions: [
      {
        id: "tasks",
        title: "Tasks",
        component: "bound-columns",
        source: own("swarm.tasks"),
      },
      {
        id: "feed",
        title: "Feed",
        component: "bound-list",
        source: own("swarm.feed"),
      },
      {
        id: "tendies",
        title: "Subgardens",
        component: "tendies",
        source: own("garden.tendies"),
      },
      {
        id: "canvas",
        title: null,
        component: "canvas",
        source: own("garden.canvas"),
      },
      ...BOARD_CALL_REGIONS,
      {
        id: "conversation",
        title: null,
        component: "conversation",
        source: own("garden.conversation"),
      },
    ],
    template: SWARM_DESK,
  },
} as const;

const groupOf = (task: SwarmTask): "Open" | "Claimed" | "Done" =>
  task.state === "open"
    ? "Open"
    : task.state === "claimed"
      ? "Claimed"
      : "Done";

const toneOf = (task: SwarmTask): "plain" | "warn" | "ok" =>
  task.state === "done" ? "ok" : task.state === "claimed" ? "warn" : "plain";

const trimLine = (value: string, max: number): string => {
  const oneLine = value.replace(/\s+/g, " ").trim();
  const chars = [...oneLine];
  return chars.length <= max
    ? oneLine
    : `${chars.slice(0, max - 3).join("")}...`;
};

const taskRow = (task: SwarmTask): Json => ({
  id: task.id,
  reference: task.id,
  title: task.title,
  end:
    task.ownerName !== null
      ? `${task.ownerName} · ${trimLine(task.note, 80)}`
      : trimLine(task.note, 100),
  word: task.ownerName ?? task.state,
  tone: toneOf(task),
  press:
    task.state === "claimed"
      ? {
          label: "Release",
          tool: "swarm.post",
          input: {
            task: task.id,
            action: "unclaim",
            text: "Released from board.",
          },
          open: [],
          glyph: null,
        }
      : null,
  also: null,
  address: null,
  opens: task.owner,
  asks: null,
  group: groupOf(task),
  tags: [],
  progress: null,
});

const feedRow = (entry: SwarmEntry): Json => ({
  id: `seq-${entry.seq}`,
  reference: entry.task,
  title: trimLine(entry.text, 140),
  end: entry.byName,
  word: entry.kind,
  tone:
    entry.kind === "done" ? "ok" : entry.kind === "claim" ? "warn" : "plain",
  press: null,
  also: null,
  address: null,
  opens: entry.by,
  asks: null,
  group: "Feed",
  tags: entry.mentions.map((name) => ({ word: `@${name}`, tone: "plain" })),
  progress: null,
});

export const readTasks = async (tend: Tend): Promise<Json> => {
  const garden: TendyId = tend.caller.garden;
  const decoded = decodeState(await tend.store.get(storeKey(garden)));
  const tasks = decoded.kind === "ok" ? decoded.state.tasks : [];
  return {
    from: "swarm",
    groups: [
      { name: "Open", waits: false },
      { name: "Claimed", waits: false },
      { name: "Done", waits: false },
    ],
    items: [...tasks].reverse().map(taskRow),
  };
};

export const readFeed = async (tend: Tend): Promise<Json> => {
  const garden: TendyId = tend.caller.garden;
  const decoded = decodeState(await tend.store.get(storeKey(garden)));
  const feed = decoded.kind === "ok" ? decoded.state.feed : [];
  return {
    from: "swarm",
    groups: [{ name: "Feed", waits: false }],
    items: [...feed].slice(-FEED_SHOWN).reverse().map(feedRow),
  };
};
