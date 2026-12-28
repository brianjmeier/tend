import { describe, expect, test } from "bun:test";

import {
  defineToolkit,
  done,
  doneAll,
  json,
  refusal,
  type Json,
  type Tend,
} from "tend";

import { RegionId } from "../../packages/protocol/src/index";
import {
  deskRows,
  idOf,
  KIM,
  opened,
  plantedWith,
  startIt,
  LOOKED,
} from "./fixtures";
import reviewers, { AUTO_REVIEW, TAKE_MS, WATCH } from "./index";
import { OLD_AUTO_REVIEW } from "./keep-reviewing";

/** A garden an older Tend reviewed in by itself, with Settings as the daemon keeps it: a value stands only once it was written. */
const updated = (oldOn: "itself" | "a garden above" = "itself") => {
  const written = new Map<string, Json>(
    oldOn === "itself" ? [[OLD_AUTO_REVIEW, true]] : [],
  );
  const sets: Json[] = [];
  const settings = defineToolkit({
    id: "settings",
    name: "Settings",
    needs: "The test's settings.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      read: {
        says: "Read a setting of the garden.",
        input: { garden: "string", find: "string" },
        onlyReads: true,
        calledBy: "anyone",
        call: async (tend, { find }) => {
          const current = tend.setting(find, json);
          if (current.kind !== "value") return current;
          const isKept = find === AUTO_REVIEW || find === OLD_AUTO_REVIEW;
          return doneAll({
            settings: [
              {
                id: find,
                now: current.value,
                here: isKept ? (written.get(find) ?? null) : current.value,
              },
            ],
          });
        },
      },
      change: {
        says: "Change settings of the garden.",
        input: {
          garden: "string",
          changes: { type: "schema", schema: { type: "array" } },
        },
        onlyReads: false,
        calledBy: "anyone",
        call: async (_tend, { changes }) => {
          sets.push(changes);
          return done("proposed", true);
        },
      },
    },
    listens: [],
    words: {},
    publishes: {},
    base: false,
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });
  const planting = plantedWith(false, "reviewers.desk", settings as never);
  planting.g.choose(AUTO_REVIEW, null);
  planting.g.choose(OLD_AUTO_REVIEW, true);
  /** The person saves what was proposed. */
  const save = (): void => {
    written.set(AUTO_REVIEW, "o/r");
    planting.g.choose(AUTO_REVIEW, "o/r");
  };
  return { ...planting, sets, save };
};

const SET = [{ id: AUTO_REVIEW, value: "o/r", was: null }];

describe("after an update that asks for each repository", () => {
  test("a pull request that arrives while the card waits is listed and not started, and once it is saved its review starts", async () => {
    const { g, head, look, lookStarting, starts, sets, save } = updated();
    await look([opened(7, 1, KIM)]);
    expect(sets[0]).toEqual(SET);
    expect(starts()).toEqual([]);
    const [row] = await deskRows(g, head);
    expect(row?.press?.label).toBe("Start its review");
    save();
    expect(starts()).toEqual([]);
    await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
    expect(starts()).toHaveLength(1);
  });

  test("the person can start that review by hand while the card waits", async () => {
    const { g, head, look, lookStarting, starts } = updated();
    await look([opened(7, 1, KIM)]);
    expect((await startIt(g, head)).kind).toBe("done");
    await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
    expect(starts()).toHaveLength(1);
  });

  test("nothing is proposed while the garden watches nothing", async () => {
    const { g, look, sets } = updated();
    g.choose(WATCH, false);
    await look([]);
    expect(sets).toEqual([]);
    g.choose(WATCH, true);
    await look([]);
    expect(sets).toEqual([SET]);
  });

  test("a review asked for before the first look does not hide that an older Tend looked here", async () => {
    const { g, head, look, detailed, sets } = updated("a garden above");
    const { request } = reviewers.tools;
    g.swap({
      kind: "toolkit",
      toolkit: {
        ...reviewers,
        tools: {
          ...reviewers.tools,
          request: {
            ...request,
            call: async (
              tend: Tend,
              input: Parameters<typeof request.call>[1],
            ) => {
              await tend.store.put(`${idOf(head)}/board`, {
                repository: "o/r",
                pulls: [],
              });
              return request.call(tend, input);
            },
          },
        },
      },
    });
    detailed(opened(7, 1, KIM));
    await g.advance(LOOKED);
    const pressed = await g.pressOn(idOf(head), {
      region: RegionId.spelled("manual"),
      at: 0,
      label: "Review PR",
      tool: "reviewers.request",
      input: { pr: "#7" },
    });
    expect(pressed.kind).toBe("done");
    detailed(opened(7, 1, KIM));
    detailed(opened(7, 1, KIM));
    await g.advance(TAKE_MS);
    await g.acted();
    await look([opened(7, 1, KIM)]);
    expect(sets[0]).toEqual(SET);
  });

  const UNREAD = {
    kind: "refused",
    refusal: refusal("unreachable", "The test broke it."),
  } as const;
  const BROKEN: readonly (readonly [string, (tend: Tend) => Partial<Tend>])[] =
    [
      ["what the person said", () => ({ told: async () => UNREAD })],
      [
        "the open questions",
        () => ({ openAsks: () => ({ kind: "refused", why: "It broke." }) }),
      ],
      [
        "the note of it",
        (tend) => ({
          store: {
            ...tend.store,
            put: async (key, value) =>
              key.endsWith("/keep-reviewing")
                ? { kind: "closed" }
                : tend.store.put(key, value),
          },
        }),
      ],
      [
        "the old switch",
        (tend) => ({
          call: async (call, input) =>
            JSON.stringify(input).includes(`"${OLD_AUTO_REVIEW}"`)
              ? UNREAD
              : tend.call(call, input),
        }),
      ],
    ];

  test.each(BROKEN)(
    "when %s cannot be read or kept, the board is still drawn and a review started by hand goes on",
    async (_what, breaks) => {
      const { g, head, look, lookStarting, starts, sets } = updated();
      g.swap({
        kind: "toolkit",
        toolkit: {
          ...reviewers,
          listens: reviewers.listens.map((one) => ({
            ...one,
            when: (tend: Tend) => one.when({ ...tend, ...breaks(tend) }),
            then: (tend: Tend, seen: never) =>
              one.then({ ...tend, ...breaks(tend) }, seen),
          })) as never,
        },
      });
      await look([opened(7, 1, KIM)]);
      expect(sets).toEqual([]);
      expect(await deskRows(g, head)).toHaveLength(1);
      expect((await startIt(g, head)).kind).toBe("done");
      await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
      expect(starts()).toHaveLength(1);
      expect(sets).toEqual([]);
    },
  );
});
