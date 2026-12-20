import { describe, expect, test } from "bun:test";
import { dirname, relative } from "node:path";

import { BuildId, type Json } from "../../../../packages/protocol/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import type {
  Command,
  Files,
  Output,
} from "../../../../packages/world/src/index";
import { sdkDigest } from "../../../pack/src/index";
import { wholeSdk } from "../../../pack/src/sdk-fixture";
import { openWriter, parsePartKey, type PartKey } from "../state/index";
import type { Compiler } from "./code";
import { runPrepare } from "./index";

const UNDER = "/home/someone/tend";
const STATE = `${UNDER}/state`;
const SCRATCH = "/tmp/someone";
const BUILD = BuildId.spelled("0.1.77+0123456789ab");
const STAGED = "/home/someone/tend/installs/staged/0.1.77/Tend.app";
const PROGRAM = `${STAGED}/Contents/MacOS/tend-daemon`;
const CODE = `${STAGED}/Contents/Resources/code`;
const CLONE = `${UNDER}/installs/previous/Tend.app/Contents/Resources/code`;
const MINE = "/home/someone/own";

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text);
const decoded = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
const write = (files: Files, path: string, text: string): Promise<void> =>
  files.writeAtomic(path, encoded(text));

const key = (text: string): PartKey => {
  const parsed = parsePartKey(text);
  if (typeof parsed !== "string") throw new Error(text);
  return parsed;
};

const SDK_CONFIG_TEXT =
  '{ "compilerOptions": { "paths": { "tend": ["./packages/tend/src/index.ts"] } } }\n';

const sdkAt = async (
  files: Files,
  root: string,
  exported: readonly string[],
): Promise<void> => {
  await wholeSdk(files, root);
  await write(files, `${root}/tsconfig.json`, SDK_CONFIG_TEXT);
  await write(
    files,
    `${root}/packages/tend/src/index.ts`,
    exported.map((name) => `export const ${name} = null\n`).join(""),
  );
};

const IMPORTED_FROM_TEND = /import \{([^}]*)\} from "tend"/;

const said = (code: number, lines: readonly string[]): Output => ({
  exit: { kind: "code", code },
  stdout: encoded(lines.map((line) => `${line}\n`).join("")),
  stderr: new Uint8Array(),
});

const inventedTsc =
  (files: Files) =>
  async (command: Command): Promise<Output> => {
    const config = JSON.parse(decoded(await files.read(command.args[2]!))) as {
      readonly extends: string;
      readonly files: readonly string[];
    };
    const exports = decoded(
      await files.read(`${dirname(config.extends)}/packages/tend/src/index.ts`),
    );
    const found: string[] = [];
    for (const file of config.files) {
      const lines = decoded(await files.read(file)).split("\n");
      lines.forEach((line, at) => {
        const names = (IMPORTED_FROM_TEND.exec(line)?.[1] ?? "")
          .split(",")
          .map((name) => name.trim())
          .filter((name) => name !== "");
        for (const name of names.filter(
          (one) => !exports.includes(`export const ${one} `),
        ))
          found.push(
            `${relative(command.cwd, file)}(${at + 1},10): error TS2305: Module '"tend"' has no exported member '${name}'.`,
          );
        if (line.includes('const count: number = "'))
          found.push(
            `${relative(command.cwd, file)}(${at + 1},7): error TS2322: Type 'string' is not assignable to type 'number'.`,
          );
      });
    }
    return said(found.length === 0 ? 0 : 2, found);
  };

type Bench = { readonly fake: FakeWorld; readonly compiler: Compiler };

const bench = async (
  staged: readonly string[],
  running: readonly string[],
): Promise<Bench> => {
  const fake = fakeWorld(FAKE_START);
  const opened = await openWriter(fake.world, STATE, "the daemon before");
  if (opened.kind !== "opened") throw new Error(JSON.stringify(opened));
  const parts: [PartKey, Json][] = [
    [key("settings/machine"), { "code.own": MINE }],
  ];
  await opened.writer.commit(() => new Map(parts));
  await opened.writer.close();
  await sdkAt(fake.files, CODE, staged);
  await sdkAt(fake.files, CLONE, running);
  await write(
    fake.files,
    `${MINE}/toolkits/greet/index.ts`,
    'import { defineToolkit, done } from "tend"\nconst count: number = "an old mistake"\nexport default defineToolkit({ count, done })\n',
  );
  const digested = await sdkDigest(fake.files, CODE);
  if (digested.kind === "refused") throw new Error(digested.why);
  return {
    fake,
    compiler: {
      sdk: { kind: "carried", root: CODE, digest: digested.digest },
      program: PROGRAM,
      env: [["BUN_BE_BUN", "1"]],
    },
  };
};

const ran = async (
  bench: Bench,
): Promise<{
  readonly exit: number;
  readonly said: readonly string[];
  readonly runs: number;
}> => {
  const lines: string[] = [];
  let runs = 0;
  const tsc = inventedTsc(bench.fake.files);
  const processes = {
    ...bench.fake.world.processes,
    run: (command: Command) => {
      runs += 1;
      return tsc(command);
    },
  };
  const exit = await runPrepare(
    { ...bench.fake.world, processes },
    ["--under", UNDER],
    BUILD,
    bench.compiler,
    SCRATCH,
    (to, text) => lines.push(`${to}: ${text}`),
  );
  return { exit, said: lines, runs };
};

describe("the first update from a shell that names no running SDK compares with the copy of the running app it made under the data folder", () => {
  test("an error the running build already has is kept, and the update goes ahead", async () => {
    const bench_ = await bench(
      ["defineToolkit", "done"],
      ["defineToolkit", "done"],
    );
    expect(await ran(bench_)).toEqual({
      exit: 0,
      runs: 2,
      said: [
        `out: ${STATE} opens under build ${BUILD} as it is, and the code in ${MINE} gains no type error under the SDK it carries; it already has 1 error under the running build.\n`,
      ],
    });
  });

  test("an SDK member the new build no longer has is named and blocks the update, and the old error is not", async () => {
    const bench_ = await bench(["defineToolkit"], ["defineToolkit", "done"]);
    expect(await ran(bench_)).toEqual({
      exit: 1,
      runs: 2,
      said: [
        `err: the code in ${MINE} has type errors under the SDK build ${BUILD} carries that it does not have under the running build, so the current build keeps running: toolkits/greet/index.ts (1 error, first TS2305 at 1:10: Module '"tend"' has no exported member 'done'.). Ask Home to review these files against the new SDK, then try the update again.\n`,
      ],
    });
  });

  test("with no copy to compare with, the old error counts too and the update waits", async () => {
    const bench_ = await bench(
      ["defineToolkit", "done"],
      ["defineToolkit", "done"],
    );
    await bench_.fake.files.remove(`${UNDER}/installs/previous`);
    const result = await ran(bench_);
    expect([result.exit, result.runs]).toEqual([1, 1]);
    expect(result.said.join("")).toContain(
      `toolkits/greet/index.ts (1 error, first TS2322 at 2:7: Type 'string' is not assignable to type 'number'.). Whether the running build has these errors too is unknown (no running SDK was named, and ${UNDER}/installs/previous is missing), so they all count.`,
    );
  });
});
