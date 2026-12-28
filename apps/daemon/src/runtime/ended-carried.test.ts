import { expect, test } from "bun:test";

import {
  defineRole,
  defineToolkit,
  ToolkitId,
} from "../../../../packages/tend/src/index";
import { readingDaemon } from "./test-support/bench";

test("a Tendy that ends just after it was given a toolkit is cleaned up after by that toolkit, though the roster's watchers rest", async () => {
  const cleaned: string[] = [];
  const notes = defineToolkit({
    id: "notes",
    name: "Notes",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {},
    listens: [],
    words: {},
    publishes: {},
    base: false,
    supervises: null,
    skills: [
      { name: "notes", description: "Read this for notes.", body: "Notes." },
    ],
    components: {},
    results: [],
    ended: async (_tend, ending) => {
      cleaned.push(ending.tendy);
    },
  });
  const builder = defineRole({
    id: "builder",
    tools: [],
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
  const bench = await readingDaemon([notes], [builder]);
  const fern = await bench.wear("builder");
  if (fern.caller.kind !== "tendy") throw new Error(fern.caller.kind);
  const { tendy } = fern.caller.who;
  bench.tellingTakes(50);
  await bench.endTurn(tendy);
  await bench.acted();
  await bench.carry(tendy, "builder", ToolkitId.spelled("notes"));
  await bench.endByPerson(tendy);
  await bench.acted();
  expect(cleaned).toEqual([tendy]);
});
