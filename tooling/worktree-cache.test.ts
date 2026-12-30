import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  detectRepoLayout,
  lockCommand,
  publishTimingsCache,
  resolveSharedCargo,
  seedTimingsCache,
  withCacheLock,
  withCargoCache,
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
    expect(await seedTimingsCache(wtB, timingsRel, {})).toBe(false);
    expect(
      await publishTimingsCache(wtA, timingsRel, {
        RUNNER_ENVIRONMENT: "github-hosted",
      }),
    ).toBe(false);
    expect(
      await seedTimingsCache(wtB, timingsRel, {
        RUNNER_ENVIRONMENT: "github-hosted",
      }),
    ).toBe(false);
  });
});

describe("shared cargo build cache", () => {
  const RUSTC_199 =
    "rustc 1.99.1 (58cf8f9c3 2026-10-13)\nhost: aarch64-apple-darwin\nrelease: 1.99.1\n";
  const RUSTC_200 =
    "rustc 2.0.0 (aaaaaaaaa 2027-01-01)\nhost: aarch64-apple-darwin\nrelease: 2.0.0\n";

  const makeShellRepo = async (name: string, lock: string): Promise<string> => {
    const dir = join(root, name);
    await mkdir(join(dir, "native", "shell"), { recursive: true });
    await writeFile(join(dir, "native", "shell", "Cargo.lock"), lock);
    return dir;
  };

  test("shares one directory across worktrees with the same toolchain and lockfile, and splits on either change", async () => {
    const wtA = await makeShellRepo("cargo-wt-a", "lock-v1\n");
    const wtB = await makeShellRepo("cargo-wt-b", "lock-v1\n");
    const wtLock = await makeShellRepo("cargo-wt-lock", "lock-v2\n");
    const home = join(root, "home");
    const realRoot = await realpath(root);

    const seenRoots: string[] = [];
    const a = await resolveSharedCargo(wtA, { HOME: home }, (cwd) => {
      seenRoots.push(cwd);
      return RUSTC_199;
    });
    const b = await resolveSharedCargo(wtB, { HOME: home }, (cwd) => {
      seenRoots.push(cwd);
      return RUSTC_199;
    });
    const diffLock = await resolveSharedCargo(
      wtLock,
      { HOME: home },
      () => RUSTC_199,
    );
    const diffRustc = await resolveSharedCargo(
      wtA,
      { HOME: home },
      () => RUSTC_200,
    );

    expect(a).not.toBeNull();
    expect(seenRoots).toEqual([wtA, wtB]);
    expect(b?.dir).toBe(a!.dir);
    expect(b?.lockPath).toBe(a!.lockPath);
    expect(a?.worktree).toBe(join(realRoot, "cargo-wt-a"));
    expect(b?.worktree).toBe(join(realRoot, "cargo-wt-b"));
    expect(
      a!.dir.startsWith(join(realRoot, "home", ".cache", "tend", "cargo")),
    ).toBe(true);
    expect(diffLock?.dir).not.toBe(a!.dir);
    expect(diffRustc?.dir).not.toBe(a!.dir);
  });

  test("canonicalizes symlinks in XDG_CACHE_HOME so Cargo test binaries never run through a symlink", async () => {
    const wt = await makeShellRepo("cargo-wt-symlink", "lock-v1\n");
    const realTarget = join(root, "real-cache");
    const linkTarget = join(root, "link-cache");
    await mkdir(realTarget, { recursive: true });
    await symlink(realTarget, linkTarget);

    const resolved = await resolveSharedCargo(
      wt,
      { XDG_CACHE_HOME: join(linkTarget, "nested") },
      () => RUSTC_199,
    );

    expect(
      resolved?.dir.startsWith(
        join(await realpath(realTarget), "nested", "tend", "cargo"),
      ),
    ).toBe(true);
  });

  test("prefers XDG_CACHE_HOME and respects CI and explicit Cargo directory overrides", async () => {
    const wt = await makeShellRepo("cargo-wt-env", "lock-v1\n");
    const xdg = join(root, "xdg-cache");
    const home = join(root, "home-unused");

    const fromXdg = await resolveSharedCargo(
      wt,
      { HOME: home, XDG_CACHE_HOME: xdg },
      () => RUSTC_199,
    );
    expect(
      fromXdg?.dir.startsWith(
        join(await realpath(root), "xdg-cache", "tend", "cargo"),
      ),
    ).toBe(true);
    expect(
      await resolveSharedCargo(
        wt,
        { HOME: home, RUNNER_ENVIRONMENT: "github-hosted" },
        () => RUSTC_199,
      ),
    ).toBeNull();
    expect(
      await resolveSharedCargo(
        wt,
        { HOME: home, CARGO_BUILD_BUILD_DIR: "/custom/build" },
        () => RUSTC_199,
      ),
    ).toBeNull();
    expect(
      await resolveSharedCargo(
        wt,
        { HOME: home, CARGO_TARGET_DIR: "/custom/target" },
        () => RUSTC_199,
      ),
    ).toBeNull();
    expect(await resolveSharedCargo(wt, { HOME: home }, () => null)).toBeNull();
    expect(
      await resolveSharedCargo(
        join(root, "no-lock"),
        { HOME: home },
        () => RUSTC_199,
      ),
    ).toBeNull();
  });

  test("picks the platform lock command and returns null when none exists", () => {
    expect(
      lockCommand("/tmp/a.lock", "darwin", () => "/usr/bin/lockf")?.slice(0, 3),
    ).toEqual(["/usr/bin/lockf", "-k", "/tmp/a.lock"]);
    expect(
      lockCommand("/tmp/a.lock", "linux", () => "/usr/bin/flock")?.slice(0, 2),
    ).toEqual(["/usr/bin/flock", "/tmp/a.lock"]);
    expect(lockCommand("/tmp/a.lock", "linux", () => null)).toBeNull();
  });

  test("serializes concurrent callers behind the advisory lock and releases it on error", async () => {
    const lockPath = join(root, "locks", "shared.lock");
    const events: string[] = [];
    const entered = Promise.withResolvers<void>();

    const first = withCacheLock(lockPath, async () => {
      events.push("first-enter");
      entered.resolve();
      await Bun.sleep(150);
      events.push("first-exit");
      throw new Error("boom");
    });
    await entered.promise;
    const second = withCacheLock(lockPath, async () => {
      events.push("second-enter");
      return "ok";
    });

    await expect(first).rejects.toThrow("boom");
    expect(await second).toBe("ok");
    expect(events).toEqual(["first-enter", "first-exit", "second-enter"]);
  });

  test("sets and restores CARGO_BUILD_BUILD_DIR and TEND_CARGO_WORKTREE around the callback", async () => {
    const previousBuildDir = process.env.CARGO_BUILD_BUILD_DIR;
    const previousWorktree = process.env.TEND_CARGO_WORKTREE;
    const previousXdg = process.env.XDG_CACHE_HOME;
    const previousRunner = process.env.RUNNER_ENVIRONMENT;
    const previousTargetDir = process.env.CARGO_TARGET_DIR;
    try {
      delete process.env.CARGO_BUILD_BUILD_DIR;
      delete process.env.TEND_CARGO_WORKTREE;
      delete process.env.RUNNER_ENVIRONMENT;
      delete process.env.CARGO_TARGET_DIR;
      const xdg = join(root, "callback-xdg");
      process.env.XDG_CACHE_HOME = xdg;

      let seenBuildDir: string | undefined;
      let seenWorktree: string | undefined;
      const code = await withCargoCache(
        async () => {
          seenBuildDir = process.env.CARGO_BUILD_BUILD_DIR;
          seenWorktree = process.env.TEND_CARGO_WORKTREE;
          return 7;
        },
        { lock: false },
      );

      expect(code).toBe(7);
      expect(
        seenBuildDir?.startsWith(
          join(await realpath(root), "callback-xdg", "tend", "cargo"),
        ),
      ).toBe(true);
      expect(seenWorktree).toBe(await realpath(join(import.meta.dir, "..")));
      expect(process.env.CARGO_BUILD_BUILD_DIR).toBeUndefined();
      expect(process.env.TEND_CARGO_WORKTREE).toBeUndefined();
    } finally {
      if (previousBuildDir === undefined)
        delete process.env.CARGO_BUILD_BUILD_DIR;
      else process.env.CARGO_BUILD_BUILD_DIR = previousBuildDir;
      if (previousWorktree === undefined)
        delete process.env.TEND_CARGO_WORKTREE;
      else process.env.TEND_CARGO_WORKTREE = previousWorktree;
      if (previousXdg === undefined) delete process.env.XDG_CACHE_HOME;
      else process.env.XDG_CACHE_HOME = previousXdg;
      if (previousRunner === undefined) delete process.env.RUNNER_ENVIRONMENT;
      else process.env.RUNNER_ENVIRONMENT = previousRunner;
      if (previousTargetDir === undefined) delete process.env.CARGO_TARGET_DIR;
      else process.env.CARGO_TARGET_DIR = previousTargetDir;
    }
  });
});
