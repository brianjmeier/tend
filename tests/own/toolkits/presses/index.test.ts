import { describe, expect, test } from "bun:test";

import { defineRole, type View } from "tend";
import { garden } from "tend/testing";

import presses from "./index";

const SHOWER = defineRole({
  id: "shower",
  tools: [],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: ["presses"],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
});

const timesLeftIn = (view: View): readonly View[] => {
  if (view.kind === "timeLeft") return [view];
  if (
    view.kind === "stack" ||
    view.kind === "card" ||
    view.kind === "row" ||
    view.kind === "list"
  )
    return view.items.flatMap(timesLeftIn);
  return [];
};

describe("the Presses toolkit's drawing", () => {
  test("starts its time left at the moment it is drawn, by the garden's clock, so the bar shrinks from full", async () => {
    const g = garden({ toolkits: [presses], roles: [SHOWER] });
    g.wear("shower");
    await g.advance(1_000);
    const [drawn] = g.record().draws;
    expect(drawn === undefined ? [] : timesLeftIn(drawn.view as View)).toEqual([
      {
        kind: "timeLeft",
        startedAt: new Date(g.clock.now()).toISOString(),
        ms: 600_000,
      },
    ]);
  });
});
