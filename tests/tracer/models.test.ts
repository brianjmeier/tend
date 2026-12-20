import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { readState } from "../../apps/daemon/src/state/index";
import { lines } from "../../packages/programs/src/lines";
import type { Json } from "../../packages/protocol/src/index";
import { installUnder } from "../../packages/world/src/install";
import { realWorld } from "../../packages/world/src/real";
import { CODE, DAEMON_ENV, MAIN, programmed, STAND_IN } from "./daemon";

const PI_STAND_IN = resolve(
  import.meta.dir,
  "../../packages/programs/src/pi/stand-in.ts",
);
const READS = 400;

const launcher = (standIn: string): string => `#!/bin/sh
exec "${process.execPath}" "${standIn}" "$@"
`;

let root = "";
let kept: readonly Json[] = [];

const catalogsIn = async (state: string): Promise<readonly Json[]> => {
  const read = await readState(realWorld(), state);
  return read === null
    ? []
    : [...read.values]
        .filter(([key]) => key.startsWith("catalogs/"))
        .map(([, value]) => value);
};

const ran = async (): Promise<readonly Json[]> => {
  const under = `${root}/u`;
  const socket = installUnder(under).socket;
  for (const [kind, standIn] of [
    ["claude-code", STAND_IN],
    ["pi", PI_STAND_IN],
  ] as const) {
    await writeFile(`${root}/${kind}`, launcher(standIn));
    await chmod(`${root}/${kind}`, 0o755);
  }
  const daemon = Bun.spawn(
    [
      process.execPath,
      MAIN,
      "--under",
      under,
      "--code",
      CODE,
      "--build",
      "tracer",
    ],
    { env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "inherit" },
  );
  try {
    const first = await lines(daemon.stdout).next();
    if (first.done || !first.value.includes(socket))
      throw new Error(
        `the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
      );
    const app = await readFile(`${under}/credentials/app`, "utf8");
    await programmed(socket, app, {
      programs: [
        {
          name: "claude-code",
          kind: "claude-code",
          machine: "local",
          executable: `${root}/claude-code`,
        },
        { name: "pi", kind: "pi", machine: "local", executable: `${root}/pi` },
      ],
      ladders: [],
    });
    for (let read = 0; read < READS; read += 1) {
      const found = await catalogsIn(`${under}/state`);
      if (
        found.length === 2 &&
        found.every(
          (one) => (one as { readonly listed: unknown }).listed !== null,
        )
      )
        return found;
      await Bun.sleep(25);
    }
    throw new Error(
      `the daemon did not keep both programs' models: ${JSON.stringify(await catalogsIn(`${under}/state`))}`,
    );
  } finally {
    daemon.kill("SIGTERM");
    await daemon.exited;
  }
};

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-models-`);
  kept = await ran();
}, 60_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("a real daemon with both stand-ins listed", () => {
  test("asks each for its models and keeps both answers on its state document", () => {
    const ids = kept
      .map((one) =>
        (
          one as {
            readonly listed: {
              readonly models: readonly { readonly id: string }[];
            };
          }
        ).listed.models.map((model) => model.id),
      )
      .sort((a, b) => a[0]!.localeCompare(b[0]!));
    expect(ids).toEqual([
      ["default", "stand-in-large", "stand-in-small"],
      ["stand-in/plain", "stand-in/thinker", "stand-in/deep"],
    ]);
    expect(
      kept.map((one) => (one as { readonly failed: unknown }).failed),
    ).toEqual([null, null]);
  });
});
