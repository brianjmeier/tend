import { describe, expect, test } from "bun:test";

import { defineRole, type Tend, type TendyId } from "tend";
import { garden } from "tend/testing";

import notes from "./index";

const MINUTE = 60_000;

const KEEPER = defineRole({
  id: "keeper",
  tools: [],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "notes.desk",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
});

const tendyOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy")
    throw new Error("the garden wore no Tendy");
  return tend.caller.who.tendy;
};

const row = (garden: TendyId, kind: string, at: string) => ({
  kind: "read" as const,
  at,
  value: {
    from: "notes",
    groups: [{ name: "notes", waits: false }],
    items: [
      {
        id: `${garden}:${kind}`,
        title: `${kind} in ${garden}`,
        end: "",
        word: null,
        tone: "plain",
        group: "notes",
        tags: [],
        progress: null,
      },
    ],
  },
});

describe("the Notes toolkit's kind, a component that takes the kind of note it lists", () => {
  test("shown by two regions of one board with different kinds, each region lists its own rows", async () => {
    const g = garden({ toolkits: [notes], roles: [KEEPER] });
    const wearing = g.wear("keeper");
    const keeper = tendyOf(wearing);
    await g.advance(MINUTE);
    const at = new Date(wearing.world.clock.now()).toISOString();
    const shown = g
      .board(keeper)
      .template.regions.map((region) => [
        region.id,
        region.component,
        "params" in region ? region.params : null,
      ]);
    expect([
      shown,
      g.reading(keeper, "notes.kept", { kind: "todo" }),
      g.reading(keeper, "notes.kept", { kind: "done" }),
    ]).toEqual([
      [
        ["todo", "notes.kind", { kind: "todo" }],
        ["done", "notes.kind", { kind: "done" }],
      ],
      row(keeper, "todo", at),
      row(keeper, "done", at),
    ]);
  });

  test("on the boards of two gardens, each reads that garden's own", async () => {
    const g = garden({ toolkits: [notes], roles: [KEEPER] });
    const wearing = g.wear("keeper");
    const first = tendyOf(wearing);
    const second = tendyOf(g.wear("keeper"));
    await g.advance(MINUTE);
    const at = new Date(wearing.world.clock.now()).toISOString();
    expect([
      g.reading(first, "notes.kept", { kind: "todo" }),
      g.reading(second, "notes.kept", { kind: "todo" }),
      g.reading(g.home, "notes.kept", { kind: "todo" }),
    ]).toEqual([row(first, "todo", at), row(second, "todo", at), null]);
  });
});
