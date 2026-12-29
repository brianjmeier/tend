import { expect, test } from "bun:test";

import {
  callerOf,
  defineRole,
  getTendy,
  type RoleId,
  type TendyId,
} from "tend";
import { garden } from "tend/testing";

import { localSettings } from "./fixtures";
import gardenToolkit from "../garden/index";
import { gardenOf, tearDownOf } from "./setup";

test("taking reviews down finds the garden by name among more Tendies than one page of garden.peers holds", async () => {
  const g = garden({
    toolkits: [gardenToolkit, localSettings],
    roles: [
      defineRole({
        id: "bare",
        tools: ["settings.read"],
        skills: [],
        listens: [],
        settings: [],
        secrets: [],
        board: "board.garden",
        helpers: [],
        carries: [],
        worksIn: { kind: "folder" },
        programTools: "all",
        palette: "role-1",
        offeredFirst: false,
      }),
    ],
  });
  const home = g.roster.roster().entries[0]!;
  const lead = g.wear("bare");
  const put = (id: string, name: string) =>
    g.roster.put({
      ...home,
      id: id as TendyId,
      name,
      role: "bare" as RoleId,
      parent: callerOf(lead),
    });
  for (let at = 0; at < 200; at += 1) put(`t-below-${at}`, `Shelf ${at}`);
  put("t-reviews", gardenOf("file:///shelf.git"));
  g.choose("repository", "file:///shelf.git");
  const down = await tearDownOf(lead, "file:///shelf.git");
  expect(down.kind).toBe("done");
  expect(getTendy(g.roster.roster(), "t-reviews" as TendyId)).toBeNull();
});
