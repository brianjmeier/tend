import { expect, test } from "bun:test";
import { TendyId } from "../../../protocol/src/index";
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
