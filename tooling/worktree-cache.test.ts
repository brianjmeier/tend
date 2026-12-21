import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  detectRepoLayout,
  publishTimingsCache,
  seedTimingsCache,
} from "./worktree-cache";

let root = "";

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "tend-wt-cache-test-"));
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("worktree cache detection and timings sharing", () => {
  test("detects both main checkouts and linked git worktrees from .git without spawning git", async () => {
    const mainRepo = join(root, "main");
    const wtDir = join(mainRepo, ".git", "worktrees", "feature-a");
    const linked = join(root, "feature-a");
    await mkdir(wtDir, { recursive: true });
    await mkdir(linked, { recursive: true });
    await writeFile(join(wtDir, "commondir"), "../..\n");
    await writeFile(join(linked, ".git"), `gitdir: ${wtDir}\n`);

    const mainLayout = detectRepoLayout(mainRepo);
    expect(mainLayout?.isWorktree).toBe(false);
    expect(mainLayout?.sharedCache).toBe(join(mainRepo, ".git", "tend-cache"));

    const wtLayout = detectRepoLayout(linked);
    expect(wtLayout?.isWorktree).toBe(true);
    expect(wtLayout?.commonDir).toBe(join(mainRepo, ".git"));
    expect(wtLayout?.mainCheckout).toBe(mainRepo);
    expect(wtLayout?.sharedCache).toBe(join(mainRepo, ".git", "tend-cache"));
  });

  test("publishes timings from one worktree and seeds them into a fresh sibling worktree", async () => {
    const mainRepo = join(root, "shared-main");
    const wtA = join(root, "wt-a");
    const wtB = join(root, "wt-b");
    for (const [name, dir] of [
      ["a", wtA],
      ["b", wtB],
    ] as const) {
      const gitDir = join(mainRepo, ".git", "worktrees", name);
      await mkdir(gitDir, { recursive: true });
      await mkdir(dir, { recursive: true });
      await writeFile(join(gitDir, "commondir"), "../..\n");
      await writeFile(join(dir, ".git"), `gitdir: ${gitDir}\n`);
    }

    const timingsRel = ".cache/tend/test-timings.json";
    await mkdir(join(wtA, ".cache", "tend"), { recursive: true });
    await writeFile(
      join(wtA, timingsRel),
      JSON.stringify({
        version: 1,
        files: { "tests/tracer/window.test.ts": 12000 },
      }),
    );

    expect(await publishTimingsCache(wtA, timingsRel, {})).toBe(true);
    expect(await seedTimingsCache(wtB, timingsRel, {})).toBe(true);
    expect(JSON.parse(await readFile(join(wtB, timingsRel), "utf8"))).toEqual({
      version: 1,
      files: { "tests/tracer/window.test.ts": 12000 },
    });
    // Does not overwrite existing timings in wtB.
    expect(await seedTimingsCache(wtB, timingsRel, {})).toBe(false);
    // Disabled on GitHub-hosted runners and when explicitly opted out.
    expect(
      await publishTimingsCache(wtA, timingsRel, {
        RUNNER_ENVIRONMENT: "github-hosted",
      }),
    ).toBe(false);
    expect(
      await seedTimingsCache(wtB, timingsRel, { TEND_NO_WORKTREE_CACHE: "1" }),
    ).toBe(false);
  });
});
