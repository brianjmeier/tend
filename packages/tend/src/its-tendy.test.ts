import { describe, expect, test } from "bun:test";

import {
  BuildId,
  RegionId,
  TendyId,
  ToolkitId,
  type Answer,
  type Hand,
  type Pressed,
} from "../../protocol/src/index";
import { fakeWorld } from "../../world/src/fake";
import { FROM_UNKNOWN, localMachine } from "../../world/src/index";
import { done, refused } from "./answers";
import { ListenerId } from "./ids";
import { personCaller, type MadeBy } from "./ports";
import {
  asItsTendy,
  openTend,
  type Host,
  type ItsTendyWords,
  type Store,
} from "./tend";

const HOME = TendyId.spelled("t-juniper");
const MOSS = TendyId.spelled("t-moss");
const OWN = ToolkitId.spelled("databases");
const OTHER = ToolkitId.spelled("ledger");
const LISTENER = ListenerId.spelled("l-1");
const WORDS: ItsTendyWords = { byToolkit: "by a toolkit", undrawn: "undrawn" };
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

const asked = (madeBy: MadeBy): Promise<Answer> => {
  const { tend } = openTend({
    host,
    caller: personCaller(HOME),
    madeBy,
    machine: localMachine(),
    build: BuildId.spelled("test.1"),
    builtFrom: FROM_UNKNOWN,
    world: fakeWorld(0).world,
    folders: "/under/toolkits",
    store,
    toolkit: OWN,
  });
  return asItsTendy(tend, WORDS, OWN, async (by: Hand) =>
    done("by", by.kind === "tendy" ? by.tendy : by.kind),
  );
};

describe("a call the person did not make by hand acts as the person only from the toolkit whose card stands for the person", () => {
  test("the person's own call and the toolkit's own offer act as the person; another toolkit's offer does not", async () => {
    expect([
      await asked({ kind: "caller" }),
      await asked({ kind: "offered", toolkit: OWN, by: MOSS, words: "" }),
      await asked({ kind: "offered", toolkit: OTHER, by: MOSS, words: "" }),
    ]).toEqual([
      done("by", "person"),
      done("by", "person"),
      refused("denied", "undrawn"),
    ]);
  });

  test("a listener's call and a written trigger never act as the person", async () => {
    const listened = await asked({
      kind: "listener",
      listener: LISTENER,
      toolkit: null,
    });
    const written = await asked({ kind: "written", listener: LISTENER });
    expect([listened, written]).toEqual([
      refused("denied", "by a toolkit"),
      refused("denied", "by a toolkit"),
    ]);
  });

  test("a press acts as the Tendy that drew it, or as the person on the toolkit's own card", async () => {
    const pressed = (drawnBy: Pressed["drawnBy"]) =>
      asked({
        kind: "pressed",
        pressed: {
          label: "Release",
          tool: "databases.releaseFor",
          input: {},
          region: RegionId.spelled("canvas"),
          drawnBy,
          at: "2026-12-07T12:00:00.000Z",
        },
      });
    expect([
      await pressed({ kind: "tendy", tendy: MOSS }),
      await pressed({ kind: "toolkit", toolkit: OWN }),
      await pressed({ kind: "toolkit", toolkit: OTHER }),
    ]).toEqual([
      done("by", MOSS),
      done("by", "person"),
      refused("denied", "undrawn"),
    ]);
  });
});
