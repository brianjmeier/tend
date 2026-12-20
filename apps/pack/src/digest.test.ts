import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";

import { realWorld } from "../../../packages/world/src/real";
import {
  reportedDigest,
  SMOKE_MARKER,
  smokeDigest,
  sourceDigest,
  type Digested,
} from "./digest";

const git = (cwd: string, args: readonly string[]): void => {
  const ran = Bun.spawnSync(["git", ...args], {
    cwd,
    env: { PATH: process.env.PATH ?? "", HOME: cwd, GIT_CONFIG_NOSYSTEM: "1" },
  });
  if (ran.exitCode !== 0) throw new Error(ran.stderr.toString());
};

const ENV = [["PATH", process.env.PATH ?? ""]] as const;

const objectsIn = async (repo: string): Promise<number> =>
  (await readdir(`${repo}/.git/objects`, { recursive: true })).length;

const digestOf = (answer: Digested): string => {
  if (answer.kind === "refused") throw new Error(answer.why);
  return answer.digest;
};

describe("a build's source digest (from tooling/build/build-id.ts)", () => {
  let root = "";
  let repo = "";
  const world = realWorld();
  const digest = async (): Promise<string> =>
    digestOf(
      await sourceDigest(world, ENV, repo, process.execPath, `${root}/scratch`),
    );

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-digest-`);
    repo = `${root}/repo`;
    await mkdir(`${repo}/apps/.cache`, { recursive: true });
    await writeFile(`${repo}/bun.lock`, "{}\n");
    await writeFile(`${repo}/apps/one.ts`, "export const one = 1\n");
    await writeFile(`${repo}/apps/.cache/built.js`, "built\n");
    git(repo, ["init", "--quiet", "-b", "main"]);
    git(repo, [
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t",
      "add",
      "bun.lock",
      "apps/one.ts",
    ]);
    git(repo, [
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t",
      "commit",
      "--quiet",
      "-m",
      "one",
    ]);
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("is twelve hex of the tree, the lockfile, bun and rustc, and the same tree gives the same digest", async () => {
    const first = await digest();
    expect(first).toMatch(/^[0-9a-f]{12}$/);
    expect(await digest()).toBe(first);
  });

  test("build outputs are not source: a change under .cache leaves the digest", async () => {
    const before = await digest();
    await writeFile(`${repo}/apps/.cache/built.js`, "built again\n");
    expect(await digest()).toBe(before);
  });

  test("a change not committed is in the digest, and the checkout's own git holds nothing new", async () => {
    const before = await digest();
    const objects = await objectsIn(repo);
    await writeFile(`${repo}/apps/two.ts`, "export const two = 2\n");
    const after = await digest();
    expect([after === before, await objectsIn(repo)]).toEqual([false, objects]);
    await rm(`${repo}/apps/two.ts`);
    expect(await digest()).toBe(before);
  });

  test("the smoke: a one-byte change moves the digest, and the marker is gone after", async () => {
    const smoked = await smokeDigest(
      world,
      ENV,
      repo,
      process.execPath,
      `${root}/scratch`,
    );
    expect(
      smoked.kind === "moved" ? smoked.first !== smoked.second : smoked,
    ).toBe(true);
    expect((await world.files.kind(`${repo}/${SMOKE_MARKER}`)).kind).toBe(
      "missing",
    );
  });

  test("a marker left by a killed smoke is refused in words", async () => {
    await writeFile(`${repo}/${SMOKE_MARKER}`, "1");
    expect(
      await sourceDigest(world, ENV, repo, process.execPath, `${root}/scratch`),
    ).toEqual({
      kind: "refused",
      why: `${repo}/${SMOKE_MARKER} is left from a smoke build that was killed; delete it, then build again`,
    });
    await rm(`${repo}/${SMOKE_MARKER}`);
  });

  test("the build's report line names its digest, the last one wins", () => {
    expect(
      reportedDigest(
        "noise\nTend build metadata 0123456789ab\nTend build metadata nothex\nTend build metadata abcdefabcdef\n",
      ),
    ).toBe("abcdefabcdef");
    expect(reportedDigest("no report")).toBeNull();
  });
});
