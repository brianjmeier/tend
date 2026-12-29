import { expect, test } from "bun:test";
import type { Json } from "tend";
import { garden } from "tend/testing";
import resources from "./index";

test("turning the queue off removes stale waits from its published list while running work stays visible", async () => {
  const g = garden({ toolkits: [resources], roles: [] });
  const tend = {
    ...g.press(g.home),
    resources: async (): Promise<Json> => [
      { owner: g.home, state: "queued", label: "bun test", position: 1 },
      { owner: g.home, state: "ready", turn: true },
    ],
  };
  const read = () => resources.publishes[0]!.read(tend, {});
  g.choose("resources.queue", true);
  expect(await read()).toMatchObject({
    items: [
      { end: "bun test", word: "waiting · 1" },
      { end: "Automatic turn", word: "running" },
    ],
  });
  g.choose("resources.queue", false);
  expect(await read()).toMatchObject({
    items: [{ end: "Automatic turn", word: "running" }],
  });
});
