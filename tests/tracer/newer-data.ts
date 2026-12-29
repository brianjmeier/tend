import { afterEach } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";

import {
  openBuildWriter,
  parsePartKey,
  type PartKey,
} from "../../apps/daemon/src/state/index";
import { madeHere } from "../../apps/daemon/src/boot/folder";
import { BuildId } from "../../packages/protocol/src/index";
import { realWorld } from "../../packages/world/src/real";
import { CODE, MAIN } from "./daemon";

export const OLDER = BuildId.spelled("0.0.23+aaaaaaaaaaaa");
export const NEWER = BuildId.spelled("0.0.24+bbbbbbbbbbbb");
export const REFUSED =
  "[tend] the daemon did not start: your gardens were last used with Tend 0.0.24, and this copy is the older 0.0.23. Update Tend to open them";

export const undo: (() => unknown)[] = [];

afterEach(async () => {
  for (const one of undo.splice(0).reverse()) await one();
});

export const usedByNewer = async (): Promise<string> => {
  const under = await mkdtemp("/tmp/tend-older-");
  undo.push(() => rm(under, { recursive: true, force: true }));
  await madeHere(realWorld(), under);
  const opened = await openBuildWriter(
    realWorld(),
    `${under}/state`,
    "the newer build",
    NEWER,
  );
  if (opened.kind !== "opened") throw new Error(opened.kind);
  await opened.writer.commit(
    () => new Map([[parsePartKey("notes/by-newer") as PartKey, "kept"]]),
  );
  await opened.writer.close();
  return under;
};

export const daemonOf = (under: string, build: BuildId): readonly string[] => [
  process.execPath,
  MAIN,
  "--under",
  under,
  "--code",
  CODE,
  "--build",
  build,
];

export const refusals = (log: string): readonly string[] =>
  log.split("\n").filter((line) => line.includes("did not start"));
