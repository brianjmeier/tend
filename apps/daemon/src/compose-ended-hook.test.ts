import { afterEach, expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";

import type { Json } from "../../../packages/protocol/src/index";
import { NONE } from "../../../packages/programs/src/index";
import { partKey } from "./runtime/stores";
import {
  buildersOn,
  cleanupScratch,
  homeOf,
  kindOfBody,
  linesOf,
  realRolesCode,
  rpc,
  scratch,
  startUnder,
  stateValuesOf,
  until,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const CHIME = `import { defineToolkit, done } from "tend"
export default defineToolkit({
  id: "chime",
  name: "Chime",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    ping: {
      says: "Pings.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async () => done("ok", true),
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
  ended: async (tend, { tendy }) => { await tend.store.put("ended", tendy) },
})
`;

test("a Tendy that got a toolkit because a garden above it moved runs that toolkit's ended hook when it ends", async () => {
  const code = await realRolesCode();
  await writeFile(`${code}/toolkits/chime.ts`, CHIME);
  const daemon = await buildersOn(await scratch(), NONE, code);
  const did = async (procedure: string, input: Json): Promise<void> => {
    const answer = await rpc(daemon, procedure, daemon.app, input);
    if (kindOfBody(answer.body) !== "done")
      throw new Error(`${procedure}: ${JSON.stringify(answer.body)}`);
  };
  const home = await homeOf(daemon);
  const without = await startUnder(daemon, "gardener", home);
  const gives = await startUnder(daemon, "gardener", home);
  const moves = await startUnder(daemon, "gardener", without);
  const builder = await startUnder(daemon, "builder", moves);
  await did("settings.write", {
    tendy: gives,
    id: "roles.carry",
    path: [],
    value: [{ role: "builder", toolkit: "chime" }],
  });
  await rpc(daemon, "tendies.move", daemon.app, {
    tendy: moves,
    parent: gives,
    why: "tidy",
  });
  for (const head of [without, gives])
    await rpc(daemon, "tendies.answerMove", daemon.app, {
      tendy: moves,
      head,
      answer: "agree",
      words: "",
    });
  await until(
    () => linesOf(daemon),
    (lines) => lines.find((one) => one.id === moves)?.parent === gives,
  );
  await did("tendies.end", { tendy: builder, why: "done" });
  const ended = await until(
    async () =>
      (await stateValuesOf(daemon)).get(partKey(["tools", "chime", "ended"])) ??
      null,
    (who) => who !== null,
  );
  await daemon.stop();
  expect(ended).toBe(builder);
});
