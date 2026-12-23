import { afterEach, expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";

import type {
  MachineResources,
  TendyId,
} from "../../../packages/protocol/src/index";
import {
  cleanupScratch,
  FAKE_REPO,
  homeOf,
  linkedPairOn,
  listedOn,
  rpc,
  rpcAnswer,
  type Daemon,
} from "./test-support/compose-harness";
import { BUILT, rootCode } from "./test-support/compose-peer-harness";

afterEach(cleanupScratch);

const KILNS = `import { defineToolkit, done } from "tend"

export default defineToolkit({
  id: "kilns",
  name: "Kilns",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    releaseFor: {
      says: "Lets a kiln go.",
      input: { tendy: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        await tend.store.put("let-go", tend.caller.kind + " " + input.tendy);
        return done("released", true);
      },
    },
  },
  listens: [],
  words: {},
  publishes: {
    leases: {
      shape: "list",
      every: 60000,
      params: [],
      lists: "leases",
      read: async (tend) => {
        const gone = await tend.store.get("let-go");
        return {
          from: "Kilns",
          groups: [{ name: "Kilns", waits: false }],
          items: [{
            id: "k-1", reference: null, title: "Moss", end: "bisque",
            word: gone ?? "hot", tone: "ok", address: null, opens: null, asks: null,
            press: { label: "Release", tool: "kilns.releaseFor", input: { tendy: "t-moss" }, open: [], glyph: "trash" },
            also: null, group: "Kilns", tags: [], progress: null,
          }],
        };
      },
    },
  },
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;

const BROKEN = KILNS.replaceAll("kilns", "looms")
  .replaceAll("Kilns", "Looms")
  .replace(
    `const gone = await tend.store.get("let-go");`,
    `const gone = null; throw new Error("the loom shed is locked");`,
  );

const readOf = (
  daemon: Daemon,
  garden: TendyId,
  machine: string,
): Promise<MachineResources> =>
  rpcAnswer(daemon, "resources.read", daemon.app, { machine, garden });

const kilnWords = (read: MachineResources) =>
  read.kinds
    .filter((kind) => kind.name !== "Databases")
    .map((kind) =>
      kind.leases.kind === "failed"
        ? [kind.name, kind.leases.why]
        : [kind.name, ...kind.leases.rows.map((row) => row.word)],
    );

const pressed = (garden: TendyId, machine: string, tendy: string) => ({
  machine,
  garden,
  toolkit: "kilns",
  label: "Release",
  tool: "kilns.releaseFor",
  input: { tendy },
});

test("each machine says its room and what a toolkit the widget never heard of leases there, and a press runs as the person's on the machine that holds the lease", async () => {
  const code = await rootCode();
  await writeFile(`${code}/toolkits/kilns.ts`, KILNS);
  await writeFile(`${code}/toolkits/looms.ts`, BROKEN);
  const pair = await linkedPairOn(code, BUILT, FAKE_REPO, "yolo", "dialing");
  try {
    const home = await homeOf(pair.home);
    await listedOn(pair.far(), home);
    const [near, far] = await Promise.all([
      readOf(pair.home, home, "local"),
      readOf(pair.home, home, "devbox"),
    ]);
    for (const read of [near, far]) {
      expect(kilnWords(read)).toEqual([
        ["Kilns", "hot"],
        ["Looms", "the loom shed is locked"],
      ]);
      expect(read.load!.cores).toBeGreaterThan(0);
      expect(read.memory!.free).toBeLessThanOrEqual(read.memory!.total);
      expect(read.disk!.free).toBeLessThanOrEqual(read.disk!.total);
    }

    const forged = await rpcAnswer(
      pair.home,
      "resources.press",
      pair.home.app,
      pressed(home, "devbox", "t-fern"),
    );
    expect(forged.kind).toBe("refused");

    const released = await rpcAnswer(
      pair.home,
      "resources.press",
      pair.home.app,
      pressed(home, "devbox", "t-moss"),
    );
    expect(released.kind).toBe("done");
    expect([
      kilnWords(await readOf(pair.home, home, "devbox"))[0],
      kilnWords(await readOf(pair.home, home, "local"))[0],
    ]).toEqual([
      ["Kilns", "person t-moss"],
      ["Kilns", "hot"],
    ]);

    const fromFar = await rpc(
      pair.far(),
      "resources.press",
      pair.far().app,
      pressed(home, "local", "t-moss"),
    );
    expect(JSON.stringify(fromFar.body)).not.toContain('"done"');
    expect(kilnWords(await readOf(pair.home, home, "local"))[0]).toEqual([
      "Kilns",
      "hot",
    ]);

    pair.older(true);
    const older = await rpc(pair.home, "resources.read", pair.home.app, {
      machine: "devbox",
      garden: home,
    });
    expect(JSON.stringify(older.body)).toContain(
      "devbox runs an older Tend, which serves no resources.read: update Tend there",
    );
  } finally {
    await pair.stop();
  }
});
