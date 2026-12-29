import { expect, test } from "bun:test";
import { TendyId } from "../../../protocol/src/index";
import {
  ComponentId,
  RESOURCES_REGION,
  lockedBoard,
  ToolkitId,
} from "../../../protocol/src/index";
import { fixture, FIXTURE_NOW } from "../../../view/src/fake";
import { selectBlocks } from "./content";
import { flowchart } from "./mermaid";
import { snapshot } from "./snapshot";
import { KIT_VERSION } from "../../../kit/src/version";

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

test("a linked drawing exports under its parent name without the rest of the child board", () => {
  const data = fixture();
  const parent = TendyId.spelled("t-fern");
  const child = TendyId.spelled("t-moss");
  const component = ComponentId.spelled("board.link");
  const board = lockedBoard({
    id: "overview",
    regions: [
      {
        id: "summary",
        title: null,
        component,
        params: { garden: child, region: "plan" },
      },
    ],
  });
  const blocks = snapshot(
    {
      ...data,
      tendies: data.tendies.map((one) =>
        one.id === child
          ? { ...one, parent }
          : one.id === parent
            ? {
                ...one,
                board,
                components: [
                  {
                    id: component,
                    params: ["garden", "region"],
                    regions: [],
                    troubles: [],
                  },
                ],
              }
            : one,
      ),
    },
    parent,
    () => {
      throw new Error("unrelated page");
    },
    FIXTURE_NOW,
    [],
  );
  const selected = selectBlocks(blocks, {
    kind: "some",
    elements: ["summary"],
  });
  if (selected.kind !== "selected") throw new Error(selected.why);
  const content = flowchart(selected.blocks);
  expect(content).toContain("From Moss");
  expect(content).toContain("2 of 6 slices shipped.");
  expect(content).not.toContain("Needs you");
  expect(selectBlocks(blocks, { kind: "some", elements: ["plan"] }).kind).toBe(
    "refused",
  );
});

test("a linked named note exports only its safe current content with the child's attribution", () => {
  const initial = fixture();
  const parent = TendyId.spelled("t-fern");
  const child = TendyId.spelled("t-moss");
  const component = ComponentId.spelled("board.note-link");
  const board = lockedBoard({
    id: "parent",
    regions: [
      {
        id: "summary",
        title: null,
        component,
        params: { garden: child, note: "build-plan" },
      },
    ],
  });
  const data = {
    ...initial,
    tendies: initial.tendies.map((one) =>
      one.id === child
        ? { ...one, parent }
        : one.id === parent
          ? {
              ...one,
              board,
              components: [
                {
                  id: component,
                  params: ["garden", "note"],
                  regions: [],
                  troubles: [],
                },
              ],
            }
          : one,
    ),
  };
  const exported = (body: string): string => {
    const blocks = snapshot(
      {
        ...data,
        descriptions: [
          {
            tendy: child,
            kit: KIT_VERSION,
            text: `root = Stack("stack", [buildPlan, privateNote])\nbuildPlan = Card([Title("Build plan"), ${body}])\nprivateNote = Card([Markdown("Not linked")])`,
          },
        ],
      },
      parent,
      () => {
        throw new Error("no child pages requested");
      },
      FIXTURE_NOW,
      [],
    );
    const selected = selectBlocks(blocks, {
      kind: "some",
      elements: ["summary"],
    });
    if (selected.kind !== "selected") throw new Error(selected.why);
    return flowchart(selected.blocks);
  };
  const before = exported('Markdown("First slice ready")');
  expect(before).toContain("From Moss");
  expect(before).toContain("First slice ready");
  expect(before).not.toContain("Not linked");
  const after = exported('Markdown("All slices ready")');
  expect(after).toContain("All slices ready");
  expect(after).not.toContain("First slice ready");
  const active = exported('Press("Start", "play", @Do("Start the build"))');
  expect(active).toContain("Open the child garden");
  expect(active).not.toContain("Start the build");
});
