// Helpers shared by the crash and torn-tail probes. Never read a path outside
// the caller's disposable garden. Check disk independently of the native cache.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, resolve } from "node:path";

import {
  TendyId,
  type TranscriptRow,
} from "../../../packages/protocol/src/index";
import { follow, setup, type Daemon } from "../support/daemon";
import { rpcFor, say, start } from "../support/client";

// Keep all fault injection inside the disposable sandbox created by the runner.
export async function inGarden(run: (home: string) => Promise<void>) {
  const room = tmpdir();
  assert(
    room === process.env.HOME &&
      /^confined\.[A-Za-z0-9]{6}$/.test(basename(room)),
    "Run this probe through tooling/reliability/confined",
  );
  const home = await mkdtemp(resolve(room, "p3-"));
  try {
    await run(home);
  } finally {
    await rm(home, { recursive: true });
  }
}

const seed = "one";

export const file = (home: string, id: TendyId) =>
  home + "/u/conversations/" + id + "/rows.ndjson";

export async function completed(d: Daemon, tendy: TendyId, words: string) {
  const rpc = rpcFor(d);
  const updates = await follow(d);
  try {
    await updates.next();
    for (;;) {
      const page = await rpc("tendies.transcript", { tendy, at: null });
      const state = await rpc("tendies.state", { tendy });
      const last = page.rows.at(-1)?.row;
      if (state.kind === "missed") throw Error("turn missed");
      if (
        state.kind === "idle" &&
        last?.kind === "turn" &&
        last.edge === "ended" &&
        page.rows.some(
          ({ row }) =>
            row.kind === "agent" &&
            row.words.includes(words) &&
            row.ended.kind === "whole",
        )
      )
        return page.rows;
      await updates.next();
    }
  } finally {
    updates.close();
  }
}

export async function send(d: Daemon, tendy: TendyId, key: string) {
  const result = await rpcFor(d)("tendies.say", say(tendy, "say-" + key, key));
  assert.equal(result.kind, "done");
}

export async function first(home: string, d: Daemon) {
  const parent = TendyId.spelled(await setup(home, d));
  const tendy = await start(rpcFor(d), parent, "Crash probe");
  await send(d, tendy, seed);
  await completed(d, tendy, seed);
  const prefix = await readFile(file(home, tendy));
  assert(prefix.at(-1) === 10);
  return { tendy, prefix };
}

export type Snapshot = Awaited<ReturnType<typeof first>>;

export function checkRows(raw: Buffer, prefix: Buffer) {
  assert(
    raw.subarray(0, prefix.length).equals(prefix),
    "an acknowledged transcript prefix changed",
  );
  assert(raw.at(-1) === 10, "unterminated journal");
  return raw
    .toString("utf8")
    .slice(0, -1)
    .split("\n")
    .map((line, n) => {
      const item = JSON.parse(line) as { at: string; row: TranscriptRow };
      assert(typeof item.at === "string" && typeof item.row.kind === "string");
      return { ...item, n };
    });
}
