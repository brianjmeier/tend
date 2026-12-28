import { afterEach, describe, expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";

import type { Json, TendyId } from "../../../packages/protocol/src/index";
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

const gardens = async () => {
  const code = await realRolesCode();
  await writeFile(`${code}/toolkits/chime.ts`, CHIME);
  const daemon = await buildersOn(await scratch(), NONE, code);
  const home = await homeOf(daemon);
  const did = async (procedure: string, input: Json): Promise<void> => {
    const answer = await rpc(daemon, procedure, daemon.app, input);
    if (kindOfBody(answer.body) !== "done")
      throw new Error(`${procedure}: ${JSON.stringify(answer.body)}`);
  };
  const garden = (parent: TendyId) => startUnder(daemon, "gardener", parent);
  const [gives, without] = [await garden(home), await garden(home)];
  await did("settings.write", {
    tendy: gives,
    id: "roles.carry",
    path: [],
    value: [{ role: "builder", toolkit: "chime" }],
  });
  return {
    daemon,
    gives,
    without,
    garden,
    builder: (parent: TendyId) => startUnder(daemon, "builder", parent),
    did,
    moved: async (
      tendy: TendyId,
      from: TendyId,
      to: TendyId,
    ): Promise<void> => {
      await rpc(daemon, "tendies.move", daemon.app, {
        tendy,
        parent: to,
        why: "tidy",
      });
      for (const head of [from, to])
        await rpc(daemon, "tendies.answerMove", daemon.app, {
          tendy,
          head,
          answer: "agree",
          words: "",
        });
      await until(
        () => linesOf(daemon),
        (lines) => lines.find((one) => one.id === tendy)?.parent === to,
      );
    },
    ranFor: async () =>
      until(
        async () =>
          (await stateValuesOf(daemon)).get(
            partKey(["tools", "chime", "ended"]),
          ) ?? null,
        (who) => who !== null,
      ),
  };
};

describe("the ended hook of a toolkit that a garden above gives runs when its Tendy ends", () => {
  test("after a garden between them moved there", async () => {
    const g = await gardens();
    const moves = await g.garden(g.without);
    const builder = await g.builder(moves);
    await g.moved(moves, g.without, g.gives);
    await g.did("tendies.end", { tendy: builder, why: "done" });
    const ran = await g.ranFor();
    await g.daemon.stop();
    expect(ran).toBe(builder);
  });

  test("after its garden was snoozed there, and the one it grew in moved away and ended", async () => {
    const g = await gardens();
    const moves = await g.garden(g.gives);
    const sleeps = await g.garden(moves);
    const builder = await g.builder(sleeps);
    await g.did("tendies.snooze", {
      of: sleeps,
      until: { kind: "preset", preset: "laterToday" },
      why: "",
    });
    await g.moved(moves, g.gives, g.without);
    await g.did("tendies.end", { tendy: moves, why: "done" });
    await g.did("tendies.end", { tendy: builder, why: "done" });
    const ran = await g.ranFor();
    await g.daemon.stop();
    expect(ran).toBe(builder);
  });
});
