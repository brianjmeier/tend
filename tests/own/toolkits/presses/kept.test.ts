import { describe, expect, test } from "bun:test";
import {
  drawnAnswer,
  pagedAnswer,
} from "../../../../packages/tend/src/answers";

import {
  actsFor,
  defineRole,
  done,
  ToolkitId,
  type Answer,
  type Hand,
  type Json,
  type TendyId,
  type View,
} from "tend";
import { garden } from "tend/testing";

import presses from "./index";
import { HANDOFF, MERGE_CARD } from "./kept";

const MERGER = defineRole({
  id: "merger",
  tools: ["presses.card", "presses.handoff"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
});

const PRESSES = { kind: "toolkit", toolkit: ToolkitId.spelled("presses") };

const tendyOf = (who: Hand): TendyId => {
  if (who.kind !== "tendy") throw new Error(`a ${who.kind} is not a Tendy`);
  return who.tendy;
};

const startedBy = (answer: Answer): TendyId | null =>
  answer.kind === "done" && typeof answer.done.started === "string"
    ? (answer.done.started as TendyId)
    : null;

const twoGardens = async () => {
  const g = garden({ toolkits: [presses], roles: [MERGER] });
  const outer = g.wear("merger");
  const started = startedBy(
    await outer.start({
      role: "merger",
      parent: actsFor(outer.caller),
      name: null,
      brief: "Merge what is ready.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    }),
  );
  if (started === null) throw new Error("the inner merger did not start");
  const inner = g.tendOf(started);
  return { g, outer, inner };
};

describe("the Presses toolkit keeps its UI in a file beside the tool it presses", () => {
  test("Tendies in two gardens call presses.card: each board shows the same card, named as the Presses toolkit, and its press merges as the person", async () => {
    const { g, outer, inner } = await twoGardens();
    const [one, other] = [tendyOf(outer.caller.who), tendyOf(inner.caller.who)];
    const answers = [
      await outer.call("presses.card", { region: "canvas" }),
      await inner.call("presses.card", { region: "canvas" }),
    ];
    expect([answers, [outer.caller.garden, inner.caller.garden]]).toEqual([
      [drawnAnswer("canvas"), drawnAnswer("canvas")],
      [g.home, one],
    ]);
    expect(
      g
        .record()
        .draws.map(
          (drawn): readonly Json[] =>
            [drawn.on, drawn.region, drawn.view, drawn.made] as Json[],
        ),
    ).toEqual([
      [one, "canvas", MERGE_CARD, PRESSES],
      [other, "canvas", MERGE_CARD, PRESSES],
    ]);
    expect(
      await g.pressOn(other, {
        region: "canvas" as never,
        at: 0,
        label: "Merge #42",
        tool: "presses.merge",
        input: { pr: 42, method: "squash" },
      }),
    ).toEqual(done("merged", 42));
  });

  test("presses.handoff puts up the page its folder holds on the caller's board, named as the Presses toolkit", async () => {
    const { g, inner } = await twoGardens();
    const answer = await inner.call("presses.handoff", { region: "canvas" });
    expect([
      answer,
      g
        .record()
        .pages.map(
          (paged): readonly Json[] =>
            [paged.region, paged.page, paged.body, paged.made] as Json[],
        ),
    ] as Json[]).toEqual([
      pagedAnswer("handoff", "canvas"),
      [["canvas", "handoff", { kind: "markdown", markdown: HANDOFF }, PRESSES]],
    ]);
  });

  test("the card it keeps holds one press, for the tool beside it", () => {
    const presses: View[] =
      MERGE_CARD.kind === "card"
        ? MERGE_CARD.items.filter((item) => item.kind === "press")
        : [];
    expect(
      presses.map((one) => (one.kind === "press" ? one.tool : one.kind)),
    ).toEqual(["presses.merge"]);
  });
});
