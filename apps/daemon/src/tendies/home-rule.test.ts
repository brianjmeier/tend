import { expect, test } from "bun:test";

import {
  above,
  actsHome,
  FIRST,
  heldOf,
  highest,
  markAt,
  RESTING,
  sameStamp,
  stepHome,
  type Asking,
  type Carried,
  type HomeEvent,
  type HomeHere,
  type Homes,
  type Mark,
  type Message,
  type Reply,
  type Said,
  type Stamp,
  type Stepped,
} from "./home-rule";

const MACHINES = ["mac", "box", "pod"] as const;

type Machine = (typeof MACHINES)[number];

type Far = Exclude<Machine, "mac">;

const FARS: readonly Far[] = ["box", "pod"];

const linksOf = (
  machines: readonly Machine[],
  machine: Machine,
): readonly Machine[] =>
  machine === "mac" ? FARS.filter((far) => machines.includes(far)) : ["mac"];

const farOf = (one: Machine, two: Machine): Far =>
  (one === "mac" ? two : one) as Far;

type Item =
  | {
      readonly kind: "request";
      readonly from: Machine;
      readonly to: Machine;
      readonly asking: Asking;
      readonly message: Message;
      readonly content: readonly string[];
      readonly epoch: number;
      readonly answered: boolean;
      readonly bare: boolean;
    }
  | {
      readonly kind: "reply";
      readonly to: Machine;
      readonly from: Machine;
      readonly asking: Asking;
      readonly message: Message;
      readonly reply: Reply;
      readonly epoch: number;
    }
  | {
      readonly kind: "silent";
      readonly at: Machine;
      readonly about: Machine;
      readonly asking: Asking;
      readonly message: Message;
      readonly epoch: number;
    }
  | {
      readonly kind: "refused";
      readonly at: Machine;
      readonly about: Machine;
      readonly asking: Asking;
      readonly message: Message;
      readonly epoch: number;
    };

type Home = "H" | "P";

type Copied = {
  readonly home: string;
  readonly at: Stamp;
  readonly content: readonly string[];
};

type World = {
  readonly machines: readonly Machine[];
  readonly homes: readonly Home[];
  readonly turn: Machine | null;
  readonly chose: readonly Machine[];
  readonly here: Readonly<Record<Machine, Homes>>;
  readonly epoch: Readonly<Record<Machine, number>>;
  readonly content: Readonly<Record<Machine, readonly string[] | null>>;
  readonly link: Readonly<Record<Far, boolean>>;
  readonly queue: readonly Item[];
  readonly accepted: readonly {
    readonly home: string;
    readonly write: string;
    readonly epoch: number;
  }[];
  readonly stopped: readonly {
    readonly home: string;
    readonly at: Stamp;
    readonly mover: Machine;
  }[];
  readonly copies: Readonly<Record<Machine, Copied | null>>;
  readonly asides: readonly {
    readonly home: string;
    readonly content: readonly string[];
  }[];
  readonly claims: number;
  readonly writes: number;
  readonly presses: number;
  readonly faults: number;
};

export type Move =
  | { readonly kind: "press"; readonly at: Machine; readonly to: Machine }
  | { readonly kind: "deliver"; readonly index: number }
  | { readonly kind: "lose"; readonly index: number }
  | { readonly kind: "twice"; readonly index: number }
  | { readonly kind: "late"; readonly index: number }
  | { readonly kind: "fault"; readonly index: number }
  | { readonly kind: "bare"; readonly index: number }
  | { readonly kind: "begin"; readonly at: Machine }
  | { readonly kind: "end" }
  | { readonly kind: "down"; readonly far: Far }
  | { readonly kind: "up"; readonly far: Far }
  | { readonly kind: "timer"; readonly at: Machine }
  | { readonly kind: "stop"; readonly at: Machine }
  | { readonly kind: "keep"; readonly at: Machine }
  | { readonly kind: "leave"; readonly at: Machine }
  | { readonly kind: "restart"; readonly at: Machine }
  | {
      readonly kind: "write";
      readonly at: Machine;
      readonly what: "settings" | "board";
    }
  | { readonly kind: "wipe"; readonly at: Machine }
  | { readonly kind: "copy"; readonly at: Machine; readonly to: Machine }
  | { readonly kind: "claim"; readonly at: Machine };

type Family = Move["kind"];

const MOST_CLAIMS = 2;

const EVERY: readonly Family[] = [
  "press",
  "deliver",
  "lose",
  "twice",
  "late",
  "fault",
  "bare",
  "begin",
  "end",
  "down",
  "up",
  "timer",
  "stop",
  "keep",
  "leave",
  "restart",
  "write",
];

const startOf = (machines: readonly Machine[], pod: number | null): World => ({
  machines,
  homes: pod === null ? ["H"] : ["H", "P"],
  turn: null,
  chose: [],
  here: {
    mac: { H: { kind: "holds", at: FIRST, seen: FIRST, mark: RESTING } },
    box: {},
    pod:
      pod === null
        ? {}
        : {
            P: {
              kind: "holds",
              at: { ...FIRST, generation: pod },
              seen: { ...FIRST, generation: pod },
              mark: RESTING,
            },
          },
  },
  epoch: { mac: 0, box: 0, pod: 0 },
  content: { mac: [], box: null, pod: pod === null ? null : [] },
  link: { box: true, pod: true },
  queue: [],
  accepted: [],
  stopped: [],
  copies: { mac: null, box: null, pod: null },
  asides: [],
  claims: 0,
  writes: 0,
  presses: 0,
  faults: 0,
});

const START = startOf(MACHINES, null);

const endsOf = (item: Item): readonly [Machine, Machine] => {
  if (item.kind === "request") return [item.from, item.to];
  if (item.kind === "reply") return [item.from, item.to];
  return [item.at, item.about];
};

const linkOf = (item: Item): Far => farOf(...endsOf(item));

const failed = (item: Item): Item => {
  if (item.kind === "silent" || item.kind === "refused") return item;
  if (item.kind === "request")
    return {
      kind: "silent",
      at: item.from,
      about: item.to,
      asking: item.asking,
      message: item.message,
      epoch: item.epoch,
    };
  return {
    kind: "silent",
    at: item.to,
    about: item.from,
    asking: item.asking,
    message: item.message,
    epoch: item.epoch,
  };
};

const applied = (
  world: World,
  at: Machine,
  stepped: Stepped,
  carried: readonly string[],
): { readonly world: World; readonly sent: readonly Item[] } => {
  const content =
    stepped.effect === "took"
      ? carried
      : stepped.effect === "dropped"
        ? null
        : world.content[at];
  const sent = stepped.sends.map((send): Item => {
    const to = send.to as Machine;
    if (world.link[farOf(at, to)])
      return {
        kind: "request",
        from: at,
        to,
        asking: send.asking,
        message: send.message,
        content: content ?? [],
        epoch: world.epoch[at],
        answered: true,
        bare: false,
      };
    return {
      kind: "silent",
      at,
      about: to,
      asking: send.asking,
      message: send.message,
      epoch: world.epoch[at],
    };
  });
  const turn =
    stepped.effect === "dropped" && world.turn === at ? null : world.turn;
  const chose =
    stepped.told === "took" && !world.chose.includes(at)
      ? [...world.chose, at]
      : world.chose;
  const was = stepped.home === null ? undefined : world.here[at][stepped.home];
  const stopped =
    stepped.told === "stopped" &&
    stepped.home !== null &&
    was?.kind === "holds" &&
    was.mark.kind === "moving"
      ? [
          ...world.stopped,
          {
            home: stepped.home,
            at: markAt(was, was.mark.generation),
            mover: at,
          },
        ]
      : world.stopped;
  const after = stepped.home === null ? undefined : stepped.homes[stepped.home];
  const outranked =
    stepped.effect === "dropped" &&
    was?.kind === "holds" &&
    after !== undefined &&
    (after.seen.epoch !== was.at.epoch || after.seen.by !== was.at.by);
  const asides =
    outranked && stepped.home !== null
      ? [
          ...world.asides,
          { home: stepped.home, content: world.content[at] ?? [] },
        ]
      : world.asides;
  return {
    world: {
      ...world,
      turn,
      chose,
      stopped,
      asides,
      here: { ...world.here, [at]: stepped.homes },
      content: { ...world.content, [at]: content },
    },
    sent,
  };
};

const factsAt = (world: World, at: Machine, carried: Carried) => ({
  turn: world.turn === at,
  carried,
});

const heldAt = (world: World, at: Machine): HomeHere | null => {
  const home = heldOf(world.here[at]);
  return home === null ? null : world.here[at][home]!;
};

const actsAt = (world: World, at: Machine): boolean => {
  const here = heldAt(world, at);
  return here !== null && actsHome(here);
};

const stepAt = (
  world: World,
  at: Machine,
  event: HomeEvent,
  carried: readonly string[],
): World => {
  const result = applied(
    world,
    at,
    stepHome(world.here[at], event, factsAt(world, at, "none")),
    carried,
  );
  return result.sent.length === 0
    ? result.world
    : { ...result.world, queue: [...result.world.queue, ...result.sent] };
};

const linkedIn = (world: World, machine: Machine): readonly Machine[] =>
  linksOf(world.machines, machine);

const followAll = (world: World): World =>
  world.machines.reduce(
    (was, machine) =>
      stepAt(
        was,
        machine,
        { kind: "follow", linked: linkedIn(was, machine) },
        [],
      ),
    world,
  );

const answerOf = (
  item: Extract<Item, { readonly kind: "request" }>,
  stepped: Stepped,
  fault: boolean,
): readonly Item[] => {
  if (stepped.reply === null || !item.answered) return [];
  if (fault)
    return [
      {
        kind: "refused",
        at: item.from,
        about: item.to,
        asking: item.asking,
        message: item.message,
        epoch: item.epoch,
      },
    ];
  return [
    {
      kind: "reply",
      to: item.from,
      from: item.to,
      asking: item.asking,
      message: item.message,
      reply: stepped.reply,
      epoch: item.epoch,
    },
  ];
};

const carriedOf = (
  item: Extract<Item, { readonly kind: "request" }>,
): Carried => (item.message.kind === "take" && !item.bare ? "payload" : "none");

const delivered = (world: World, index: number, fault: boolean): World => {
  const item = world.queue[index]!;
  const queue = world.queue.filter((_, at) => at !== index);
  const rest = { ...world, queue };
  if (item.kind === "silent")
    return item.epoch === world.epoch[item.at]
      ? stepAt(
          rest,
          item.at,
          {
            kind: "silent",
            to: item.about,
            asking: item.asking,
            message: item.message,
          },
          [],
        )
      : rest;
  if (item.kind === "refused")
    return item.epoch === world.epoch[item.at]
      ? stepAt(
          rest,
          item.at,
          {
            kind: "refused",
            to: item.about,
            asking: item.asking,
            message: item.message,
          },
          [],
        )
      : rest;
  if (item.kind === "reply")
    return item.epoch === world.epoch[item.to]
      ? stepAt(
          rest,
          item.to,
          {
            kind: "answered",
            to: item.from,
            asking: item.asking,
            message: item.message,
            reply: item.reply,
          },
          [],
        )
      : rest;
  const stepped = stepHome(
    world.here[item.to],
    { kind: "received", from: item.from, message: item.message },
    factsAt(world, item.to, carriedOf(item)),
  );
  const result = applied(rest, item.to, stepped, item.content);
  const answers = answerOf(item, stepped, fault);
  if (result.sent.length === 0 && answers.length === 0) return result.world;
  return {
    ...result.world,
    queue: [...result.world.queue, ...result.sent, ...answers],
  };
};

const written = (world: World, at: Machine, what: string): World => {
  const content = world.content[at];
  const home = heldOf(world.here[at]);
  if (!actsAt(world, at) || content === null || home === null)
    return { ...world, writes: world.writes + 1 };
  const write = `${what}${world.writes}`;
  return {
    ...world,
    writes: world.writes + 1,
    accepted: [
      ...world.accepted,
      { home, write, epoch: epochOf(world, home, at) },
    ],
    content: { ...world.content, [at]: [...content, write] },
  };
};

const copied = (world: World, at: Machine, to: Machine): World => {
  const home = heldOf(world.here[at]);
  const here = heldAt(world, at);
  const content = world.content[at];
  if (
    home === null ||
    here?.kind !== "holds" ||
    !actsHome(here) ||
    content === null ||
    !world.link[farOf(at, to)]
  )
    return world;
  return {
    ...world,
    copies: { ...world.copies, [to]: { home, at: here.at, content } },
  };
};

const claimedAt = (world: World, at: Machine): World => {
  const copy = world.copies[at]!;
  const result = applied(
    world,
    at,
    stepHome(
      world.here[at],
      { kind: "claim", home: copy.home, copy: copy.at, by: at },
      factsAt(world, at, "none"),
    ),
    copy.content,
  );
  return {
    ...result.world,
    claims: world.claims + 1,
    queue: [...result.world.queue, ...result.sent],
  };
};

const atIndex = (
  world: World,
  index: number,
  change: (item: Item) => readonly Item[],
): World => ({
  ...world,
  queue: world.queue.flatMap((item, at) =>
    at === index ? change(item) : [item],
  ),
});

export const moved = (world: World, move: Move): World => {
  if (move.kind === "press")
    return {
      ...stepAt(world, move.at, { kind: "press", to: move.to }, []),
      presses: world.presses + 1,
    };
  if (move.kind === "deliver") return delivered(world, move.index, false);
  if (move.kind === "fault")
    return { ...delivered(world, move.index, true), faults: world.faults + 1 };
  if (move.kind === "bare")
    return {
      ...delivered(
        atIndex(world, move.index, (item) =>
          item.kind === "request" ? [{ ...item, bare: true }] : [item],
        ),
        move.index,
        false,
      ),
      faults: world.faults + 1,
    };
  if (move.kind === "begin") return { ...world, turn: move.at };
  if (move.kind === "end") return { ...world, turn: null };
  if (move.kind === "lose")
    return atIndex(world, move.index, (item) => [failed(item)]);
  if (move.kind === "twice")
    return {
      ...atIndex(world, move.index, (item) => [item, item]),
      faults: world.faults + 1,
    };
  if (move.kind === "late")
    return {
      ...atIndex(world, move.index, (item) =>
        item.kind === "request"
          ? [{ ...item, answered: false }, failed(item)]
          : [item],
      ),
      faults: world.faults + 1,
    };
  if (move.kind === "down")
    return {
      ...world,
      link: { ...world.link, [move.far]: false },
      queue: world.queue.map((item) =>
        linkOf(item) === move.far ? failed(item) : item,
      ),
    };
  if (move.kind === "up")
    return (["mac", move.far] as const).reduce(
      (was, machine) =>
        stepAt(
          was,
          machine,
          { kind: "follow", linked: linkedIn(was, machine) },
          [],
        ),
      { ...world, link: { ...world.link, [move.far]: true } },
    );
  if (move.kind === "timer")
    return stepAt(
      world,
      move.at,
      { kind: "follow", linked: linkedIn(world, move.at) },
      [],
    );
  if (move.kind === "stop")
    return stepAt(world, move.at, { kind: move.kind }, []);
  if (move.kind === "keep" || move.kind === "leave")
    return stepAt(
      { ...world, chose: world.chose.filter((one) => one !== move.at) },
      move.at,
      { kind: move.kind },
      [],
    );
  if (move.kind === "restart")
    return stepAt(
      {
        ...world,
        epoch: { ...world.epoch, [move.at]: world.epoch[move.at] + 1 },
      },
      move.at,
      { kind: "follow", linked: linkedIn(world, move.at) },
      [],
    );
  if (move.kind === "copy") return copied(world, move.at, move.to);
  if (move.kind === "claim") return claimedAt(world, move.at);
  if (move.kind === "wipe")
    return {
      ...world,
      here: { ...world.here, [move.at]: {} },
      content: { ...world.content, [move.at]: null },
    };
  return written(world, move.at, move.what);
};

type Bounds = {
  readonly machines: readonly Machine[];
  readonly pod: number | null;
  readonly depth: number;
  readonly writes: number;
  readonly presses: number;
  readonly faults: number;
  readonly families: readonly Family[];
  readonly first: readonly Move[];
};

const stampKey = (stamp: Stamp): string =>
  `${stamp.epoch}.${stamp.by}.${stamp.generation}`;

const saidKey = (said: Said): string =>
  said.kind === "holds" ? `H.${stampKey(said.at)}` : `N.${stampKey(said.seen)}`;

const markKey = (mark: Mark): string => {
  if (mark.kind === "rests") return "r";
  if (mark.kind === "arriving") return `a.${mark.from}`;
  return `${mark.kind === "moving" ? "m" : "c"}.${mark.to}.${mark.generation}`;
};

const messageKey = (message: Message): string => {
  if (message.kind === "hello")
    return `h.${message.home}.${saidKey(message.said)}`;
  return `${message.kind === "take" ? "t" : "s"}.${message.home}.${stampKey(message.at)}`;
};

const homeHereKey = (here: HomeHere | undefined): string => {
  if (here === undefined) return "";
  if (here.kind === "none") return `n.${stampKey(here.seen)}`;
  return `h.${stampKey(here.at)}.${stampKey(here.seen)}.${markKey(here.mark)}`;
};

const homesKey = (homes: Homes, names: readonly Home[]): string =>
  names.length === 1
    ? homeHereKey(homes[names[0]!])
    : `${homeHereKey(homes[names[0]!])},${homeHereKey(homes[names[1]!])}`;

const hereKey = (
  here: World["here"],
  machines: readonly Machine[],
  homes: readonly Home[],
): string => {
  let out = "";
  for (let i = 0; i < machines.length; i += 1) {
    if (i > 0) out += ";";
    out += homesKey(here[machines[i]!], homes);
  }
  return out;
};

const itemKey = (item: Item, epoch: World["epoch"]): string => {
  if (item.kind === "request")
    return `q:${item.from}>${item.to}:${item.asking}:${messageKey(item.message)}:${item.content.join(",")}:${item.epoch === epoch[item.from] ? 1 : 0}:${item.answered ? 1 : 0}:${item.bare ? 1 : 0}`;
  if (item.kind === "reply")
    return `r:${item.to}<${item.from}:${item.asking}:${messageKey(item.message)}:${item.reply.home}=${saidKey(item.reply.said)}:${item.epoch === epoch[item.to] ? 1 : 0}`;
  return `${item.kind === "silent" ? "s" : "f"}:${item.at}>${item.about}:${item.asking}:${messageKey(item.message)}:${item.epoch === epoch[item.at] ? 1 : 0}`;
};

const worldKey = (world: World): string => {
  const { machines, homes } = world;
  let content = "";
  let copies = "";
  for (let i = 0; i < machines.length; i += 1) {
    const machine = machines[i]!;
    if (i > 0) {
      content += ";";
      copies += ";";
    }
    const items = world.content[machine];
    content += items === null ? "!" : items.join(",");
    const copy = world.copies[machine];
    copies +=
      copy === null
        ? "!"
        : `${copy.home}.${stampKey(copy.at)}.${copy.content.join(",")}`;
  }
  let queue = "";
  if (world.queue.length === 1) {
    queue = itemKey(world.queue[0]!, world.epoch);
  } else if (world.queue.length > 1) {
    const keys: string[] = [];
    for (let i = 0; i < world.queue.length; i += 1)
      keys.push(itemKey(world.queue[i]!, world.epoch));
    keys.sort();
    queue = keys.join("|");
  }
  let accepted = "";
  for (let i = 0; i < world.accepted.length; i += 1) {
    if (i > 0) accepted += "|";
    const one = world.accepted[i]!;
    accepted += `${one.home}.${one.write}.${one.epoch}`;
  }
  let stopped = "";
  for (let i = 0; i < world.stopped.length; i += 1) {
    if (i > 0) stopped += "|";
    const one = world.stopped[i]!;
    stopped += `${one.home}.${stampKey(one.at)}.${one.mover}`;
  }
  let asides = "";
  for (let i = 0; i < world.asides.length; i += 1) {
    if (i > 0) asides += "|";
    const one = world.asides[i]!;
    asides += `${one.home}.${one.content.join(",")}`;
  }
  return `${world.turn ?? "-"}#${world.chose.join(",")}#${hereKey(world.here, machines, homes)}#${content}#${world.link.box ? 1 : 0}${world.link.pod ? 1 : 0}#${queue}#${accepted}#${stopped}#${copies}#${asides}#${world.claims},${world.writes},${world.presses},${world.faults}`;
};

const movesOf = (
  world: World,
  bounds: Bounds,
  families: ReadonlySet<Family>,
): readonly Move[] => {
  const has = (family: Family): boolean => families.has(family);
  const moves: Move[] = [];
  const holding: Machine[] = [];
  const moving: Machine[] = [];
  for (const at of world.machines) {
    const here = heldAt(world, at);
    if (here !== null) {
      holding.push(at);
      if (
        here.kind === "holds" &&
        (here.mark.kind === "moving" || here.mark.kind === "chooses")
      )
        moving.push(at);
    }
  }
  const faulting = world.faults < bounds.faults;
  if (has("press") && world.presses < bounds.presses) {
    for (const at of world.machines)
      for (const to of linkedIn(world, at))
        moves.push({ kind: "press", at, to });
  }
  if (has("deliver"))
    for (let index = 0; index < world.queue.length; index += 1)
      moves.push({ kind: "deliver", index });
  const wantLose = has("lose");
  const wantReq =
    faulting && (has("twice") || has("late") || has("fault") || has("bare"));
  if (wantLose || wantReq) {
    for (let index = 0; index < world.queue.length; index += 1) {
      const item = world.queue[index]!;
      if (
        item.kind !== "silent" &&
        item.kind !== "refused" &&
        world.link[linkOf(item)]
      ) {
        if (wantLose) moves.push({ kind: "lose", index });
        if (wantReq && item.kind === "request") {
          if (has("twice")) moves.push({ kind: "twice", index });
          if (has("late")) moves.push({ kind: "late", index });
          if (has("fault")) moves.push({ kind: "fault", index });
          if (has("bare") && item.message.kind === "take")
            moves.push({ kind: "bare", index });
        }
      }
    }
  }
  if (has("begin") && world.turn === null)
    for (const at of world.machines)
      if (actsAt(world, at)) moves.push({ kind: "begin", at });
  if (has("end") && world.turn !== null) moves.push({ kind: "end" });
  if (has("down"))
    for (const far of FARS)
      if (world.machines.includes(far) && world.link[far])
        moves.push({ kind: "down", far });
  if (has("up"))
    for (const far of FARS)
      if (world.machines.includes(far) && !world.link[far])
        moves.push({ kind: "up", far });
  if (has("timer")) for (const at of holding) moves.push({ kind: "timer", at });
  if (has("stop")) for (const at of moving) moves.push({ kind: "stop", at });
  if (has("keep")) for (const at of moving) moves.push({ kind: "keep", at });
  if (has("leave")) for (const at of moving) moves.push({ kind: "leave", at });
  if (has("restart"))
    for (const at of world.machines) moves.push({ kind: "restart", at });
  if (has("wipe")) {
    for (const at of world.machines) {
      const home = heldOf(world.here[at]);
      const here = heldAt(world, at);
      if (
        home !== null &&
        here?.kind === "holds" &&
        here.mark.kind === "arriving" &&
        holders(world, home).length > 1 &&
        !world.queue.some(
          (item) =>
            (item.kind === "request" || item.kind === "reply") &&
            item.from === at,
        )
      )
        moves.push({ kind: "wipe", at });
    }
  }
  if (has("copy")) {
    for (const at of world.machines) {
      if (actsAt(world, at)) {
        for (const to of linkedIn(world, at))
          if (world.link[farOf(at, to)]) moves.push({ kind: "copy", at, to });
      }
    }
  }
  if (has("claim") && world.claims < MOST_CLAIMS) {
    for (const at of world.machines)
      if (world.copies[at] !== null && heldAt(world, at) === null)
        moves.push({ kind: "claim", at });
  }
  if (has("write") && world.writes < bounds.writes) {
    for (const at of world.machines)
      moves.push({ kind: "write", at, what: "settings" });
    for (const at of world.machines)
      moves.push({ kind: "write", at, what: "board" });
  }
  return moves;
};

const drained = (start: World): World => {
  let world = start;
  for (let round = 0; round < 64 && world.queue.length > 0; round += 1)
    world = delivered(world, 0, false);
  return world;
};

export const settledOf = (start: World): World => {
  let world = drained(followAll(start));
  let before = hereKey(world.here, world.machines, world.homes);
  for (let round = 0; round < 8; round += 1) {
    const again = drained(followAll(world));
    const after = hereKey(again.here, again.machines, again.homes);
    if (after === before) return again;
    world = again;
    before = after;
  }
  return world;
};

const holders = (world: World, home: string): readonly Machine[] =>
  MACHINES.filter((machine) => world.here[machine][home]?.kind === "holds");

const actors = (world: World, home: string): readonly Machine[] =>
  holders(world, home).filter((machine) =>
    actsHome(world.here[machine][home]!),
  );

const epochOf = (world: World, home: string, machine: Machine): number => {
  const here = world.here[machine][home];
  return here?.kind === "holds" ? here.at.epoch : 0;
};

const keptOlder = (
  world: World,
  home: string,
  write: World["accepted"][number],
): boolean =>
  world.asides.some(
    (aside) => aside.home === home && aside.content.includes(write.write),
  ) ||
  holders(world, home).some(
    (other) =>
      epochOf(world, home, other) === write.epoch &&
      world.content[other]?.includes(write.write) === true,
  );

const everyWrite = (world: World, home: string, machine: Machine): boolean =>
  world.accepted.every(
    (one) =>
      one.home !== home ||
      world.content[machine]?.includes(one.write) === true ||
      (one.epoch < epochOf(world, home, machine) &&
        keptOlder(world, home, one)),
  );

const atRest = (world: World): boolean =>
  FARS.every((far) => world.link[far]) && world.queue.length === 0;

const choosing = (world: World): Machine | null =>
  world.machines.find((machine) => {
    const here = heldAt(world, machine);
    return here?.kind === "holds" && here.mark.kind === "chooses";
  }) ?? null;

const restBrokenFor = (rest: World, home: string): string | null => {
  const resting = holders(rest, home);
  if (resting.length !== 1)
    return `at rest ${resting.length} machines hold Home ${home}`;
  const holder = resting[0]!;
  if (!actsHome(rest.here[holder][home]!))
    return `at rest Home ${home} does not take turns`;
  if (!everyWrite(rest, home, holder))
    return `at rest a write answered as done to Home ${home} is lost`;
  const held = rest.here[holder][home]!;
  if (
    held.kind === "holds" &&
    linkedIn(rest, holder).some((machine) =>
      above(held.at, rest.here[machine][home]?.seen ?? held.at),
    )
  )
    return `at rest the machines disagree on where Home ${home} stands`;
  return null;
};

const restBroken = (world: World, chosen: number): string | null => {
  const rest = settledOf(world);
  const chooser = choosing(rest);
  const left =
    chooser === null
      ? null
      : settledOf(moved(rest, { kind: "leave", at: chooser }));
  if (left !== null && choosing(left) === chooser)
    return "the choice still stands after its Leave was answered";
  if (chooser !== null && chosen < 2)
    return (
      restBroken(moved(rest, { kind: "leave", at: chooser }), chosen + 1) ??
      restBroken(moved(rest, { kind: "keep", at: chooser }), chosen + 1)
    );
  return (
    rest.homes
      .map((home) => restBrokenFor(rest, home))
      .find((why) => why !== null) ?? null
  );
};

const homeBroken = (world: World, home: string): string | null => {
  let holderCount = 0;
  let actorCount = 0;
  let top = FIRST;
  for (let i = 0; i < world.machines.length; i += 1) {
    const machine = world.machines[i]!;
    const here = world.here[machine][home];
    if (here !== undefined) {
      top = highest(top, here.seen);
      if (here.kind === "holds") {
        holderCount += 1;
        if (here.mark.kind === "rests") actorCount += 1;
      }
    }
  }
  if (holderCount === 0) return `no machine holds Home ${home}`;
  if (world.claims === 0 && actorCount > 1)
    return `two copies of Home ${home} take turns`;
  let hasEveryWrite = world.accepted.length === 0;
  let isBacked = false;
  for (let i = 0; i < world.machines.length; i += 1) {
    const machine = world.machines[i]!;
    const here = world.here[machine][home];
    if (here !== undefined && here.kind === "holds") {
      if (!hasEveryWrite && everyWrite(world, home, machine))
        hasEveryWrite = true;
      if (
        !isBacked &&
        (!above(top, here.at) ||
          ((here.mark.kind === "moving" || here.mark.kind === "chooses") &&
            sameStamp(markAt(here, here.mark.generation), top)))
      )
        isBacked = true;
    }
  }
  if (!hasEveryWrite)
    return `a write answered as done to Home ${home} is in no copy of it`;
  if (!isBacked)
    return `a generation of Home ${home} is seen that no machine holds or sends`;
  return null;
};

const takenAfterStop = (
  world: World,
  stopped: World["stopped"][number],
): boolean =>
  MACHINES.some((machine) => {
    const here = world.here[machine][stopped.home];
    return (
      machine !== stopped.mover &&
      here?.kind === "holds" &&
      sameStamp(here.at, stopped.at)
    );
  });

export const brokenIn = (world: World): string | null => {
  for (let i = 0; i < world.homes.length; i += 1) {
    const why = homeBroken(world, world.homes[i]!);
    if (why !== null) return why;
  }
  if (
    world.stopped.length > 0 &&
    world.stopped.some((one) => takenAfterStop(world, one))
  )
    return "a machine other than the mover took Home at a generation the person was told stopped";
  if (world.turn !== null && !actsAt(world, world.turn))
    return "a turn runs on a copy of Home that does not act";
  if (world.chose.length > 0) {
    for (let i = 0; i < world.chose.length; i += 1) {
      const one = world.chose[i]!;
      if (heldAt(world, one) === null)
        return "the copy the person was asked to leave or keep is dropped before the person chose";
      const home = heldOf(world.here[one]);
      if (home !== null && actors(world, home).length > 0)
        return "a copy of Home takes turns before the person chose where Home stays";
    }
  }
  return atRest(world) ? restBroken(world, 0) : null;
};

const shown = (move: Move): string =>
  [
    move.kind,
    "at" in move ? move.at : "",
    "to" in move ? `to ${move.to}` : "",
    "far" in move ? move.far : "",
    "index" in move ? String(move.index) : "",
    "what" in move ? move.what : "",
  ]
    .filter((one) => one !== "")
    .join(" ");

type Walked = {
  readonly states: number;
  readonly orders: number;
  readonly broken: readonly {
    readonly why: string;
    readonly order: readonly string[];
  }[];
};

type Node = {
  readonly world: World;
  readonly move: Move | null;
  readonly parent: Node | null;
  paths: number;
};

const orderOf = (
  node: Node,
  first: readonly Move[],
  last: Move,
): readonly string[] => {
  const tail: Move[] = [last];
  for (
    let current: Node | null = node;
    current !== null && current.move !== null;
    current = current.parent
  )
    tail.push(current.move);
  tail.reverse();
  return [...first, ...tail].map(shown);
};

export const walk = (bounds: Bounds): Walked => {
  const families = new Set(bounds.families);
  const origin = startOf(bounds.machines, bounds.pod);
  const start = bounds.first.reduce(moved, origin);
  const seen = new Set<string>([worldKey(start)]);
  let layer: Node[] = [{ world: start, move: null, parent: null, paths: 1 }];
  const broken = new Map<string, readonly string[]>();
  const first =
    [brokenIn(origin), ...replayed(origin, bounds.first)].find(
      (why) => why !== null,
    ) ?? null;
  if (first !== null) broken.set(first, bounds.first.map(shown));
  let orders = 1;
  let leafStates = 0;
  for (let depth = 0; depth < bounds.depth && layer.length > 0; depth += 1) {
    const isLast = depth === bounds.depth - 1;
    if (isLast) {
      const restSeen = new Set<string>();
      for (const node of layer) {
        const { world, paths } = node;
        for (const move of movesOf(world, bounds, families)) {
          const after = moved(world, move);
          orders += paths;
          if (atRest(after)) {
            const key = worldKey(after);
            if (!seen.has(key) && !restSeen.has(key)) {
              restSeen.add(key);
              leafStates += 1;
              const why = brokenIn(after);
              if (why !== null && !broken.has(why))
                broken.set(why, orderOf(node, bounds.first, move));
            }
          } else {
            leafStates += 1;
            const why = brokenIn(after);
            if (why !== null && !broken.has(why))
              broken.set(why, orderOf(node, bounds.first, move));
          }
        }
      }
      layer = [];
    } else {
      const next = new Map<string, Node>();
      for (const node of layer) {
        const { world, paths } = node;
        for (const move of movesOf(world, bounds, families)) {
          const after = moved(world, move);
          const key = worldKey(after);
          orders += paths;
          const known = next.get(key);
          if (known !== undefined) known.paths += paths;
          else if (!seen.has(key)) {
            const why = brokenIn(after);
            if (why !== null && !broken.has(why))
              broken.set(why, orderOf(node, bounds.first, move));
            if (why === null)
              next.set(key, { world: after, move, parent: node, paths });
            seen.add(key);
          }
        }
      }
      layer = [...next.values()];
    }
  }
  return {
    states: seen.size + leafStates,
    orders,
    broken: [...broken.entries()].map(([why, order]) => ({ why, order })),
  };
};

const replayed = (
  start: World,
  order: readonly Move[],
): readonly (string | null)[] => {
  let world = start;
  return order.map((move) => {
    world = moved(world, move);
    return brokenIn(world);
  });
};

const FINDING_ONE: readonly Move[] = [
  { kind: "press", at: "mac", to: "box" },
  { kind: "deliver", index: 0 },
  { kind: "down", far: "box" },
  { kind: "deliver", index: 0 },
  { kind: "keep", at: "mac" },
  { kind: "up", far: "box" },
  { kind: "deliver", index: 0 },
  { kind: "deliver", index: 0 },
  { kind: "deliver", index: 0 },
  { kind: "timer", at: "mac" },
  { kind: "deliver", index: 0 },
];

const FINDING_TWO: readonly Move[] = [
  { kind: "press", at: "mac", to: "box" },
  { kind: "deliver", index: 0 },
  { kind: "down", far: "box" },
  { kind: "deliver", index: 0 },
  { kind: "keep", at: "mac" },
  { kind: "deliver", index: 0 },
  { kind: "write", at: "mac", what: "settings" },
  { kind: "up", far: "box" },
  { kind: "press", at: "mac", to: "box" },
  { kind: "deliver", index: 1 },
  { kind: "deliver", index: 1 },
];

const TOOK: readonly Move[] = [
  { kind: "press", at: "mac", to: "box" },
  { kind: "deliver", index: 0 },
  { kind: "lose", index: 0 },
  { kind: "deliver", index: 0 },
  { kind: "stop", at: "mac" },
  { kind: "deliver", index: 0 },
  { kind: "deliver", index: 0 },
];

const THIRD_MACHINE: readonly Move[] = [
  { kind: "press", at: "mac", to: "box" },
  { kind: "deliver", index: 0 },
  { kind: "lose", index: 0 },
  { kind: "deliver", index: 0 },
  { kind: "keep", at: "mac" },
  { kind: "lose", index: 0 },
  { kind: "deliver", index: 0 },
];

const OWNER_MOVE: readonly Move[] = [
  { kind: "press", at: "mac", to: "box" },
  { kind: "deliver", index: 0 },
  { kind: "deliver", index: 0 },
  { kind: "deliver", index: 0 },
  { kind: "deliver", index: 0 },
];

const STOP_BEFORE_TAKE: readonly Move[] = [
  { kind: "press", at: "mac", to: "box" },
  { kind: "stop", at: "mac" },
  { kind: "deliver", index: 1 },
  { kind: "deliver", index: 1 },
  { kind: "deliver", index: 0 },
];

const CASE_A: readonly Move[] = [
  ...OWNER_MOVE,
  { kind: "timer", at: "pod" },
  { kind: "deliver", index: 0 },
  { kind: "deliver", index: 0 },
  { kind: "timer", at: "box" },
  { kind: "deliver", index: 0 },
  { kind: "deliver", index: 0 },
];

const CASE_B: readonly Move[] = [
  ...OWNER_MOVE,
  { kind: "timer", at: "pod" },
  { kind: "deliver", index: 0 },
  { kind: "deliver", index: 0 },
];

test("the fourth review's case A, pod's own Home at a higher generation says hello to mac after the owner's move to box, leaves the owner's Home on box at every step", () => {
  expect(
    replayed(startOf(MACHINES, 2), CASE_A).filter((why) => why !== null),
  ).toEqual([]);
});

test("the fourth review's case B, pod's own Home at a lower generation says hello to mac after the owner's move to box, leaves pod its own Home at every step", () => {
  expect(
    replayed(startOf(MACHINES, 0), CASE_B).filter((why) => why !== null),
  ).toEqual([]);
});

test("a stop that reaches box before its take, answered to the person as stopped, leaves the late take refused at every step", () => {
  expect(
    replayed(START, STOP_BEFORE_TAKE).filter((why) => why !== null),
  ).toEqual([]);
});

test("the order of the second review's finding 1, keep Home where it runs while a send waits for the link, keeps one Home at every step", () => {
  expect(replayed(START, FINDING_ONE).filter((why) => why !== null)).toEqual(
    [],
  );
});

test("the order of the second review's finding 2, a new move while the far machine keeps a copy of a stopped one, keeps one Home and every write at every step", () => {
  expect(replayed(START, FINDING_TWO).filter((why) => why !== null)).toEqual(
    [],
  );
});

test("the third review's order, a move to box whose answer is lost, kept where it runs, then a move to pod, keeps one Home at every step and at rest", () => {
  const order: readonly Move[] = [
    ...THIRD_MACHINE,
    { kind: "press", at: "mac", to: "pod" },
    { kind: "deliver", index: 0 },
    { kind: "deliver", index: 0 },
    { kind: "deliver", index: 0 },
    { kind: "deliver", index: 0 },
  ];
  expect(replayed(START, order).filter((why) => why !== null)).toEqual([]);
});

test("after a stop is answered that box took Home, the slow timer and the link coming back change nothing until the person chooses", () => {
  const moves: readonly Move[] = [
    ...TOOK,
    { kind: "timer", at: "mac" },
    { kind: "timer", at: "box" },
    { kind: "deliver", index: 0 },
    { kind: "deliver", index: 0 },
    { kind: "down", far: "box" },
    { kind: "up", far: "box" },
  ];
  let world = START;
  const found: (string | null)[] = [];
  for (const move of moves) {
    world = moved(world, move);
    found.push(brokenIn(world));
  }
  while (world.queue.length > 0) {
    world = moved(world, { kind: "deliver", index: 0 });
    found.push(brokenIn(world));
  }
  expect([
    found.filter((why) => why !== null),
    world.here.mac.H?.kind,
    world.here.box.H?.kind,
  ]).toEqual([[], "holds", "holds"]);
});

const CLAIMED_CUT_OFF: readonly Move[] = [
  { kind: "copy", at: "mac", to: "box" },
  { kind: "down", far: "box" },
  { kind: "claim", at: "box" },
];

const CLAIMED_TWICE: readonly Move[] = [
  { kind: "copy", at: "mac", to: "box" },
  { kind: "copy", at: "mac", to: "pod" },
  { kind: "down", far: "box" },
  { kind: "down", far: "pod" },
  { kind: "claim", at: "box" },
  { kind: "claim", at: "pod" },
];

test("Home claimed on box from its copy while mac is cut off, with a write on each, is held by box alone once mac is back, with box's write", () => {
  const order: readonly Move[] = [
    ...CLAIMED_CUT_OFF,
    { kind: "write", at: "mac", what: "settings" },
    { kind: "write", at: "box", what: "board" },
    { kind: "up", far: "box" },
  ];
  const found = replayed(START, order).filter((why) => why !== null);
  const rest = settledOf(order.reduce(moved, START));
  expect([
    found,
    holders(rest, "H"),
    rest.content.box?.includes("board1"),
    brokenIn(rest),
  ]).toEqual([[], ["box"], true, null]);
});

test("Home claimed on box and on pod at once, each cut off from mac, is held by box alone once both are back, though box and pod never talk", () => {
  const order: readonly Move[] = [
    ...CLAIMED_TWICE,
    { kind: "up", far: "box" },
    { kind: "up", far: "pod" },
  ];
  const rest = settledOf(order.reduce(moved, START));
  expect([
    replayed(START, order).filter((why) => why !== null),
    holders(rest, "H"),
    brokenIn(rest),
  ]).toEqual([[], ["box"], null]);
});

test("a claimed Home's move that reaches the first machine while that one still moves its own is refused there, and no write is lost or left out of what is set aside", () => {
  const before: readonly Move[] = [
    { kind: "copy", at: "mac", to: "box" },
    { kind: "write", at: "mac", what: "settings" },
    { kind: "down", far: "box" },
    { kind: "press", at: "mac", to: "box" },
    { kind: "claim", at: "box" },
    { kind: "press", at: "box", to: "mac" },
    { kind: "up", far: "box" },
  ];
  const reached = before.reduce(moved, START);
  const take = reached.queue.findIndex(
    (item) =>
      item.kind === "request" &&
      item.from === "box" &&
      item.message.kind === "take",
  );
  const order: readonly Move[] = [...before, { kind: "deliver", index: take }];
  const rest = settledOf(order.reduce(moved, START));
  const kept = [
    ...rest.asides.flatMap((one) => one.content),
    ...(rest.content.box ?? []),
    ...(rest.content.mac ?? []),
  ];
  expect([
    take >= 0,
    replayed(START, order).filter((why) => why !== null),
    brokenIn(rest),
    kept.includes("settings0"),
  ]).toEqual([true, [], null, true]);
});

const searched = (name: string, bounds: Bounds): void => {
  test(`every order of events ${name} keeps one Home, one actor and every write answered as done`, () => {
    const walked = walk(bounds);
    expect(
      walked.broken.map((one) => `${one.why}: ${one.order.join(", ")}`),
    ).toEqual([]);
  });
};

searched("on two machines from the start to depth 7", {
  machines: ["mac", "box"],
  pod: null,
  depth: 7,
  writes: 1,
  presses: 2,
  faults: 0,
  families: EVERY,
  first: [],
});

searched("on three machines from the start to depth 6", {
  machines: MACHINES,
  pod: null,
  depth: 6,
  writes: 1,
  presses: 2,
  faults: 1,
  families: EVERY,
  first: [],
});

searched("after the third review's move to box, its lost answer and the keep", {
  machines: MACHINES,
  pod: null,
  depth: 5,
  writes: 1,
  presses: 2,
  faults: 1,
  families: EVERY,
  first: THIRD_MACHINE,
});

searched("after a stop answered that box took Home", {
  machines: MACHINES,
  pod: null,
  depth: 5,
  writes: 1,
  presses: 2,
  faults: 1,
  families: EVERY,
  first: TOOK,
});

searched("after the first five events of finding 1", {
  machines: ["mac", "box"],
  pod: null,
  depth: 6,
  writes: 1,
  presses: 2,
  faults: 0,
  families: EVERY,
  first: FINDING_ONE.slice(0, 5),
});

searched("after the first seven events of finding 2", {
  machines: ["mac", "box"],
  pod: null,
  depth: 5,
  writes: 2,
  presses: 2,
  faults: 1,
  families: EVERY,
  first: FINDING_TWO.slice(0, 7),
});

const depthOnePrefixes = (
  machines: readonly Machine[],
  bounds: Omit<Bounds, "first" | "machines">,
): readonly (readonly Move[])[] => {
  const start = startOf(machines, bounds.pod);
  const families = new Set(bounds.families);
  const worlds = new Set<string>([worldKey(start)]);
  const found: (readonly Move[])[] = [];
  for (const move of movesOf(
    start,
    { ...bounds, machines, first: [] },
    families,
  )) {
    const key = worldKey(moved(start, move));
    if (!worlds.has(key)) {
      worlds.add(key);
      found.push([move]);
    }
  }
  return found;
};

for (const first of depthOnePrefixes(MACHINES, {
  pod: 0,
  depth: 6,
  writes: 1,
  presses: 2,
  faults: 1,
  families: EVERY,
})) {
  searched(
    `on three machines where pod runs a Home of its own, from the start to depth 6, first ${first.map(shown).join(", ")},`,
    {
      machines: MACHINES,
      pod: 0,
      depth: 5,
      writes: 1,
      presses: 2,
      faults: 1,
      families: EVERY,
      first,
    },
  );
}

searched(
  "after the owner's move to box, with pod running its own Home at a higher generation",
  {
    machines: MACHINES,
    pod: 2,
    depth: 6,
    writes: 0,
    presses: 0,
    faults: 0,
    families: EVERY,
    first: OWNER_MOVE,
  },
);

searched(
  "after the owner's move to box, with pod running its own Home at a lower generation",
  {
    machines: MACHINES,
    pod: 0,
    depth: 6,
    writes: 0,
    presses: 0,
    faults: 0,
    families: EVERY,
    first: OWNER_MOVE,
  },
);

const CLAIMING: readonly Family[] = [...EVERY, "copy", "claim"];

searched(
  "on two machines where a copy may be claimed, from the start to depth 7",
  {
    machines: ["mac", "box"],
    pod: null,
    depth: 7,
    writes: 1,
    presses: 1,
    faults: 0,
    families: CLAIMING,
    first: [],
  },
);

searched("after box claims Home while cut off from mac", {
  machines: ["mac", "box"],
  pod: null,
  depth: 6,
  writes: 1,
  presses: 1,
  faults: 0,
  families: CLAIMING,
  first: CLAIMED_CUT_OFF,
});

searched("after box and pod each claim Home while cut off from mac", {
  machines: MACHINES,
  pod: null,
  depth: 5,
  writes: 1,
  presses: 1,
  faults: 0,
  families: CLAIMING,
  first: CLAIMED_TWICE,
});

searched(
  "after a stop answered that box took Home, where box may lose its copy before Leave arrives",
  {
    machines: ["mac", "box"],
    pod: null,
    depth: 6,
    writes: 1,
    presses: 1,
    faults: 0,
    families: [...EVERY, "wipe"],
    first: TOOK,
  },
);
