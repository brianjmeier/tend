import { afterAll, beforeAll, expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";

import { codeFilesIn } from "../../apps/pack/src/index";
import { realWorld } from "../../packages/world/src/real";
import { relayRun, freePort, type RelayRun } from "./relay-run";

const REPO = resolve(import.meta.dir, "../..");

let root = "";
let run: RelayRun;
let port = 0;

beforeAll(async () => {
  root = await realpath(await mkdtemp(`${tmpdir()}/tend relay's line-`));
  const code = await codeFilesIn(realWorld().files, REPO);
  if (code.kind === "refused") throw new Error(code.why);
  for (const path of code.paths) {
    await mkdir(dirname(`${root}/code/${path}`), { recursive: true });
    await cp(`${REPO}/${path}`, `${root}/code/${path}`);
  }
  port = freePort();
  run = await relayRun(process.execPath, `${root}/code`, port);
}, 60_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

test("the daemon's relay, turned on, runs the relay a copied code folder carries with nothing but Bun's mode in its environment: it says where it listens, answers its health, and turned off it stops", () => {
  expect([run.shown, run.health, run.stopped, run.after, run.reported]).toEqual(
    [
      { kind: "listening", url: `http://127.0.0.1:${port}` },
      '{"relay":"tend","routes":0}',
      { kind: "off" },
      "no answer",
      [],
    ],
  );
});
