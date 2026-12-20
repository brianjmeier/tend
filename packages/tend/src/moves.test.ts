import { expect, test } from "bun:test";

import {
  BuildId,
  RegionId,
  TendyId,
  ToolkitId,
  type Hand,
  type Pressed,
} from "../../protocol/src/index";
import { fakeWorld } from "../../world/src/fake";
import { FROM_UNKNOWN, localMachine } from "../../world/src/index";
import { done, refused } from "./answers";
import {
  moveToolkits,
  MOVES_BY_A_TENDY,
  ONLY_A_TENDYS_PRESS,
  type Moves,
} from "./moves";
import { personCaller, toolkitCaller, type Caller, type MadeBy } from "./ports";
import { openTend, type Host, type Store, type Tend } from "./tend";

const HOME = TendyId.spelled("t-juniper");
const FERN = TendyId.spelled("t-fern");
const MOSS = TendyId.spelled("t-moss");
const MOVE = {
  tendy: FERN,
  parent: MOSS,
  why: "the seed beds are Moss's work now",
};
const ANSWER = { tendy: FERN, head: HOME, answer: "agree", words: "yes" };

const store: Store = {
  get: async () => null,
  put: async () => ({ kind: "written" }),
  remove: async () => ({ kind: "written" }),
  keys: async () => [],
  update: async () => ({ kind: "written" }),
  transact: async () => ({ kind: "written" }),
};
const host = new Proxy({} as Host, {
  get: (_target, verb) => () => {
    throw new Error(`${String(verb)} reached the host`);
  },
});

const opened = (caller: Caller, madeBy: MadeBy): Tend =>
  openTend({
    host,
    caller,
    madeBy,
    machine: localMachine(),
    build: BuildId.spelled("test.1"),
    builtFrom: FROM_UNKNOWN,
    world: fakeWorld(0).world,
    folders: "/under/toolkits",
    store,
    toolkit: null,
  }).tend;

const pressed = (drawnBy: Pressed["drawnBy"]): Tend =>
  opened(personCaller(HOME), {
    kind: "pressed",
    pressed: {
      label: "Move",
      tool: "garden.move",
      input: MOVE,
      region: RegionId.spelled("canvas"),
      drawnBy,
      at: "2026-12-06T12:00:00.000Z",
    },
  });

const byToolkitCode: Tend = opened(toolkitCaller(HOME), { kind: "caller" });

const byPage: Tend = opened(personCaller(HOME), { kind: "caller" });

const handsOf = async (
  tend: Tend,
): Promise<{
  readonly hands: readonly Hand[];
  readonly answers: readonly unknown[];
}> => {
  const hands: Hand[] = [];
  const moves: Moves = {
    ask: async (by) => {
      hands.push(by);
      return done("move", "asked");
    },
    answer: async (by) => {
      hands.push(by);
      return done("move", "answered");
    },
    seen: async () => {},
  };
  const [asking, answering] = moveToolkits(() => moves);
  const answers = [
    await asking!.tools.move!.call(tend, MOVE),
    await answering!.tools.answerMove!.call(tend, ANSWER),
  ];
  return { hands, answers };
};

test("a press a Tendy drew asks and answers a move as that Tendy, never as the person; a press no Tendy drew asks and answers nothing; the person's own call is the person's", async () => {
  const drawn = await handsOf(pressed({ kind: "tendy", tendy: MOSS }));
  const byToolkit = await handsOf(
    pressed({ kind: "toolkit", toolkit: ToolkitId.spelled("notes") }),
  );
  const unknown = await handsOf(pressed({ kind: "unknown" }));
  const own = await handsOf(byPage);
  expect([drawn.hands, byToolkit, unknown, own.hands]).toEqual([
    [
      { kind: "tendy", tendy: MOSS },
      { kind: "tendy", tendy: MOSS },
    ],
    {
      hands: [],
      answers: [
        refused("denied", ONLY_A_TENDYS_PRESS),
        refused("denied", ONLY_A_TENDYS_PRESS),
      ],
    },
    {
      hands: [],
      answers: [
        refused("denied", ONLY_A_TENDYS_PRESS),
        refused("denied", ONLY_A_TENDYS_PRESS),
      ],
    },
    [{ kind: "person" }, { kind: "person" }],
  ]);
});

test("a toolkit's own code asks and answers no move", async () => {
  expect(await handsOf(byToolkitCode)).toEqual({
    hands: [],
    answers: [
      refused("denied", MOVES_BY_A_TENDY),
      refused("denied", MOVES_BY_A_TENDY),
    ],
  });
});
