import { expect, test } from "bun:test";
import { TendyId } from "../../../protocol/src/index";
import {
  RESOURCES_REGION,
  lockedBoard,
  ToolkitId,
} from "../../../protocol/src/index";
import { fixture, FIXTURE_NOW } from "../../../view/src/fake";
import { selectBlocks } from "./content";
import { flowchart } from "./mermaid";
import { snapshot } from "./snapshot";

test("a whole board uses its current region contents, and a selected drawing omits other regions and other boards", () => {
  const data = fixture();
  const board = snapshot(
    data,
    TendyId.spelled("t-moss"),
    () => {
      throw new Error("another board's page was read");
    },
    FIXTURE_NOW,
    [],
  );
  const whole = selectBlocks(board, { kind: "whole" });
  if (whole.kind !== "selected") throw new Error(whole.why);
  const source = flowchart(whole.blocks);
  expect(source).toContain("2 of 6 slices shipped.");
  expect(source).toContain("Needs you");
  const single = selectBlocks(board, { kind: "some", elements: ["plan"] });
  if (single.kind !== "selected") throw new Error(single.why);
  expect(flowchart(single.blocks)).toContain("2 of 6 slices shipped.");
  expect(flowchart(single.blocks)).not.toContain("Needs you");
  expect(
    selectBlocks(board, { kind: "some", elements: ["handoff"] }).kind,
  ).toBe("refused");
});

test("a page and its canvas refer to the same element and carry no scripted presses", () => {
  const board = snapshot(
    fixture(),
    TendyId.spelled("t-dusk-otter"),
    () => ({
      kind: "scripted",
      html: "<p>Latest</p>",
      tells: true,
      presses: [
        {
          label: "Finish",
          glyph: null,
          input: { note: "private" },
          tool: "internal",
          open: [],
        },
      ],
    }),
    FIXTURE_NOW,
    [],
  );
  const both = selectBlocks(board, {
    kind: "some",
    elements: ["canvas", "handoff"],
  });
  expect(both).toEqual(
    selectBlocks(board, { kind: "some", elements: ["handoff"] }),
  );
  if (both.kind !== "selected") throw new Error(both.why);
  expect(both.blocks).toHaveLength(1);
  expect(JSON.stringify(both.blocks)).toContain("Latest");
  expect(JSON.stringify(both.blocks)).not.toContain("private");
});

test("Resources holds what is leased on this machine by kind, a list that could not be read, and the machines it leaves out", () => {
  const data = fixture();
  const home = data.tendies.find((one) => one.parent === null)!;
  const row = {
    id: "l-1",
    reference: null,
    title: "Moss",
    end: "full",
    word: "ready",
    tone: "ok" as const,
    press: null,
    also: null,
    address: "127.0.0.1:54322",
    opens: null,
    asks: null,
    group: "Databases",
    tags: [],
    progress: null,
  };
  const board = snapshot(
    {
      ...data,
      tendies: data.tendies.map((one) =>
        one === home
          ? {
              ...one,
              board: lockedBoard({
                id: "board.home",
                regions: [RESOURCES_REGION],
              }),
            }
          : one,
      ),
    },
    home.id,
    () => null,
    FIXTURE_NOW,
    [
      {
        toolkit: ToolkitId.spelled("databases"),
        name: "Databases",
        leases: { kind: "read", rows: [row] },
      },
      {
        toolkit: ToolkitId.spelled("servers"),
        name: "Servers",
        leases: { kind: "failed", why: "Leasehold did not answer" },
      },
    ],
  );
  const selected = selectBlocks(board, {
    kind: "some",
    elements: ["resources"],
  });
  if (selected.kind !== "selected") throw new Error(selected.why);
  const text = JSON.stringify(selected.blocks);
  for (const said of [
    "Databases",
    "Moss · full · ready · 127.0.0.1:54322",
    "Servers could not be read: Leasehold did not answer",
    "Not listed here: what devbox holds.",
  ])
    expect(text).toContain(said);
});
