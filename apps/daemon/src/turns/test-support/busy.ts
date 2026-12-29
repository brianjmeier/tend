import {
  ProgramName,
  SayId,
  TendyId,
  type Hand,
} from "../../../../../packages/protocol/src/index";
import { FOUR_IMAGES } from "../../../../../packages/programs/src/attachments";
import {
  itemRef,
  NONE,
  type Capabilities,
  type ProgramEvent,
  type Route,
  type Running,
} from "../../../../../packages/programs/src/index";
import type { World } from "../../../../../packages/world/src/index";
import { attached } from "../../attached/index";
import { conversations, routeNamesOf, type Delivery } from "../index";

const UNDER = "/tend/busy";
const BUSY = TendyId.spelled("t-busy");

export const ON_FAKE: Route = {
  program: ProgramName.spelled("fake"),
  credential: { kind: "own" },
  model: null,
  effort: null,
};

export const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 3; turn += 1)
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
};

export const saying = (by: Hand, words: string): Delivery => ({
  reminder: null,
  by,
  words,
  kind: by.kind === "person" ? "words" : "mail",
  id: SayId.spelled(`say-${words}`),
  goes: "now",
  files: [],
  pointed: [],
  letter: null,
  pressed: null,
  from: "here",
  seen: null,
});

let items = 0;
export const nextItem = () => {
  items += 1;
  return itemRef(`item-${items}`);
};

export const spoken = (
  kind: "message" | "thinking",
  text: string,
): readonly ProgramEvent[] => {
  const item = nextItem();
  return [
    { kind: "item-opened", item, what: { kind } },
    { kind: "text-delta", item, text },
    { kind: "item-closed", item, outcome: { kind: "done" } },
  ];
};

export const used = (tool: string): readonly ProgramEvent[] => {
  const item = nextItem();
  return [
    { kind: "item-opened", item, what: { kind: "tool", tool } },
    { kind: "tool-input", item, input: { path: "shelf.ts" } },
    { kind: "tool-output", item, output: { kind: "whole", text: "done" } },
    { kind: "item-closed", item, outcome: { kind: "done" } },
  ];
};

const fed = () => {
  const events: ProgramEvent[] = [];
  const wakes: (() => void)[] = [];
  const running: Running = {
    deliver: async () => ({ kind: "taken" }),
    events: async function* () {
      for (;;) {
        const next = events.shift();
        if (next === undefined)
          await new Promise<void>((resolve) => {
            wakes.push(resolve);
          });
        else yield next;
      }
    },
    stop: async () => ({ kind: "accepted" }),
    answer: async () => ({ kind: "taken" }),
    recheckBackground: async () => {},
    compact: async () => ({ kind: "taken" }),
  };
  const feed = async (next: readonly ProgramEvent[]): Promise<void> => {
    events.push(...next);
    for (const woken of wakes.splice(0)) woken();
    await settle();
  };
  return { running, feed };
};

/** Conversations on a made-up world, each Tendy's program fed by the test. */
export const talking = (
  world: Pick<World, "files" | "clock" | "ids">,
  touch: () => void,
  paced: (tendy: TendyId) => boolean,
) => {
  const life = new AbortController();
  const kept = conversations(
    world,
    UNDER,
    attached(world, UNDER),
    async () => null,
    {
      reminded: () => true,
      forking: () => false,
      signedOut: () => false,
      paced,
      waitsFor: (tendy, why) => `${tendy} ${why}`,
    },
    (tool) => tool,
    life.signal,
    touch,
    async () => "nothing moves here",
    () => {},
    () => {},
    () =>
      routeNamesOf(
        (program) => program,
        () => null,
      ),
    (_name, work) => work(),
  );
  const open = async (
    tendy: TendyId,
    can: Capabilities,
    accepts?: Running["deliver"],
  ) => {
    const { running, feed } = fed();
    const conversation = kept.open(
      tendy,
      accepts ? { ...running, deliver: accepts } : running,
      can,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    return { conversation, feed };
  };
  const kinds = async (tendy: TendyId): Promise<readonly string[]> =>
    new TextDecoder()
      .decode(await world.files.read(`${UNDER}/${tendy}/rows.ndjson`))
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => (JSON.parse(line) as { row: { kind: string } }).row.kind);
  return { kept, open, kinds, stop: () => life.abort() };
};

/** What a follower holds of `read` while some Tendy works on and says nothing: it reads again at each touch of `touches`, and as that Tendy's rows wake it. */
export const heldWhileBusy = async <T>(
  world: Pick<World, "files" | "clock" | "ids">,
  touches: () => number,
  read: () => T,
) => {
  let held = read();
  let seen = touches();
  const talks = talking(
    world,
    () => {
      held = read();
    },
    () => false,
  );
  const { conversation, feed } = await talks.open(BUSY, NONE);
  await conversation.deliver(saying({ kind: "person" }, "tidy"));
  await feed([{ kind: "turn-started" }]);
  const caughtUp = (): T => {
    if (touches() !== seen) held = read();
    seen = touches();
    return held;
  };
  caughtUp();
  return {
    works: () => feed([...spoken("thinking", "hm"), ...used("Read")]),
    held: caughtUp,
    stop: talks.stop,
  };
};
