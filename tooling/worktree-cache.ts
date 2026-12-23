import { existsSync, readFileSync, statSync } from "node:fs";
import {
  copyFile,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

export type RepoLayout = {
  readonly repoRoot: string;
  readonly gitDir: string;
  readonly commonDir: string;
  readonly mainCheckout: string | null;
  readonly isWorktree: boolean;
  readonly sharedCache: string;
};

type CargoStamp = {
  readonly lockHash: string;
  readonly profiles: readonly string[];
};

const DISABLED_ENV = "TEND_NO_WORKTREE_CACHE";

const isCacheDisabled = (
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean =>
  env[DISABLED_ENV] === "1" || env.RUNNER_ENVIRONMENT === "github-hosted";

export const detectRepoLayout = (repoRoot: string): RepoLayout | null => {
  const root = resolve(repoRoot);
  const dotGit = join(root, ".git");
  let stats;
  try {
    stats = statSync(dotGit);
  } catch {
    return null;
  }

  if (stats.isDirectory()) {
    return {
      repoRoot: root,
      gitDir: dotGit,
      commonDir: dotGit,
      mainCheckout: root,
      isWorktree: false,
      sharedCache: join(dotGit, "tend-cache"),
    };
  }

  if (!stats.isFile()) return null;
  let content: string;
  try {
    content = readFileSync(dotGit, "utf8");
  } catch {
    return null;
  }
  const match = /^gitdir:\s*(.+)$/m.exec(content);
  if (match === null) return null;
  const gitDir = resolve(root, match[1]!.trim());
  let commonDir = gitDir;
  try {
    const commonRel = readFileSync(join(gitDir, "commondir"), "utf8").trim();
    if (commonRel !== "") commonDir = resolve(gitDir, commonRel);
  } catch {
    // Fallback to gitDir when commondir is absent.
  }
  const mainCheckout =
    basename(commonDir) === ".git" ? dirname(commonDir) : null;
  return {
    repoRoot: root,
    gitDir,
    commonDir,
    mainCheckout,
    isWorktree: gitDir !== commonDir,
    sharedCache: join(commonDir, "tend-cache"),
  };
};

export const seedTimingsCache = async (
  repoRoot: string,
  timingsRelOrAbs: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<boolean> => {
  if (isCacheDisabled(env)) return false;
  const localPath = resolve(repoRoot, timingsRelOrAbs);
  if (existsSync(localPath)) return false;
  const layout = detectRepoLayout(repoRoot);
  if (layout === null) return false;

  const candidates = [
    join(layout.sharedCache, "test-timings.json"),
    ...(layout.mainCheckout !== null && layout.mainCheckout !== layout.repoRoot
      ? [join(layout.mainCheckout, ".cache", "tend", "test-timings.json")]
      : []),
  ];
  const source = candidates.find((candidate) => existsSync(candidate));
  if (source === undefined) return false;

  try {
    await mkdir(dirname(localPath), { recursive: true });
    await copyFile(source, localPath);
    return true;
  } catch {
    return false;
  }
};

export const publishTimingsCache = async (
  repoRoot: string,
  timingsRelOrAbs: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<boolean> => {
  if (isCacheDisabled(env)) return false;
  const localPath = resolve(repoRoot, timingsRelOrAbs);
  if (!existsSync(localPath)) return false;
  const layout = detectRepoLayout(repoRoot);
  if (layout === null) return false;

  const dest = join(layout.sharedCache, "test-timings.json");
  const tmp = `${dest}.tmp.${process.pid}.${Date.now()}`;
  try {
    await mkdir(layout.sharedCache, { recursive: true });
    await copyFile(localPath, tmp);
    await rename(tmp, dest);
    return true;
  } catch {
    await rm(tmp, { force: true }).catch(() => undefined);
    return false;
  }
};

const cargoProfilesIn = (cargoDir: string): readonly string[] =>
  (["debug", "release"] as const).filter((profile) =>
    existsSync(join(cargoDir, profile)),
  );

const cargoLockHash = async (repoRoot: string): Promise<string | null> => {
  try {
    const bytes = await readFile(
      join(repoRoot, "native", "shell", "Cargo.lock"),
    );
    return new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
  } catch {
    return null;
  }
};

const readCargoStamp = async (
  stampPath: string,
): Promise<CargoStamp | null> => {
  try {
    const parsed = JSON.parse(await readFile(stampPath, "utf8")) as {
      readonly lockHash?: unknown;
      readonly profiles?: unknown;
    };
    if (
      typeof parsed.lockHash !== "string" ||
      !Array.isArray(parsed.profiles) ||
      !parsed.profiles.every((item) => typeof item === "string")
    )
      return null;
    return { lockHash: parsed.lockHash, profiles: parsed.profiles };
  } catch {
    return null;
  }
};

const apfsCloneDir = async (
  source: string,
  target: string,
): Promise<boolean> => {
  const child = Bun.spawn(["/bin/cp", "-c", "-R", source, target], {
    stdout: "ignore",
    stderr: "ignore",
  });
  return (await child.exited) === 0;
};

export const seedCargoCache = async (
  repoRoot: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<{ readonly seeded: boolean; readonly ms: number }> => {
  if (process.platform !== "darwin" || isCacheDisabled(env))
    return { seeded: false, ms: 0 };
  const layout = detectRepoLayout(repoRoot);
  if (layout === null || !layout.isWorktree) return { seeded: false, ms: 0 };

  const localCargo = join(layout.repoRoot, ".cache", "cargo");
  if (cargoProfilesIn(localCargo).length > 0) return { seeded: false, ms: 0 };

  const candidates = [
    join(layout.sharedCache, "cargo"),
    ...(layout.mainCheckout !== null && layout.mainCheckout !== layout.repoRoot
      ? [join(layout.mainCheckout, ".cache", "cargo")]
      : []),
  ];
  const source = candidates.find(
    (candidate) => cargoProfilesIn(candidate).length > 0,
  );
  if (source === undefined) return { seeded: false, ms: 0 };

  const started = performance.now();
  const parent = dirname(localCargo);
  const staging = join(parent, `.cargo-seed-${process.pid}-${Date.now()}`);
  try {
    await mkdir(parent, { recursive: true });
    if (!(await apfsCloneDir(source, staging))) {
      await rm(staging, { recursive: true, force: true }).catch(
        () => undefined,
      );
      return { seeded: false, ms: 0 };
    }
    if (existsSync(localCargo)) {
      if (cargoProfilesIn(localCargo).length > 0) {
        await rm(staging, { recursive: true, force: true }).catch(
          () => undefined,
        );
        return { seeded: false, ms: 0 };
      }
      await rm(localCargo, { recursive: true, force: true });
    }
    await rename(staging, localCargo);
    return { seeded: true, ms: Math.round(performance.now() - started) };
  } catch {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined);
    return { seeded: false, ms: 0 };
  }
};

export const publishCargoCache = async (
  repoRoot: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<boolean> => {
  if (process.platform !== "darwin" || isCacheDisabled(env)) return false;
  const layout = detectRepoLayout(repoRoot);
  if (layout === null) return false;

  const localCargo = join(layout.repoRoot, ".cache", "cargo");
  const localProfiles = cargoProfilesIn(localCargo);
  if (localProfiles.length === 0) return false;

  const lockHash = await cargoLockHash(layout.repoRoot);
  if (lockHash === null) return false;

  const sharedCargo = join(layout.sharedCache, "cargo");
  const stampPath = join(layout.sharedCache, "cargo.stamp.json");
  const existing = await readCargoStamp(stampPath);
  if (
    existing !== null &&
    existing.lockHash === lockHash &&
    existsSync(sharedCargo) &&
    localProfiles.every((profile) => existing.profiles.includes(profile))
  ) {
    return false;
  }

  const next = join(
    layout.sharedCache,
    `.cargo-next-${process.pid}-${Date.now()}`,
  );
  const old = join(
    layout.sharedCache,
    `.cargo-old-${process.pid}-${Date.now()}`,
  );
  try {
    await mkdir(layout.sharedCache, { recursive: true });
    if (!(await apfsCloneDir(localCargo, next))) {
      await rm(next, { recursive: true, force: true }).catch(() => undefined);
      return false;
    }
    if (existsSync(sharedCargo)) {
      await rename(sharedCargo, old).catch(() => undefined);
    }
    await rename(next, sharedCargo);
    const stamp: CargoStamp = { lockHash, profiles: localProfiles };
    const stampTmp = `${stampPath}.tmp.${process.pid}`;
    await writeFile(stampTmp, `${JSON.stringify(stamp, null, 2)}\n`);
    await rename(stampTmp, stampPath);
    await rm(old, { recursive: true, force: true }).catch(() => undefined);
    return true;
  } catch {
    await rm(next, { recursive: true, force: true }).catch(() => undefined);
    return false;
  }
};

/** Start from the worktrees' shared Rust output when this one has none, and share it back when the run passes. */
export const withCargoCache = async (
  run: () => Promise<number>,
): Promise<number> => {
  const repoRoot = resolve(import.meta.dir, "..");
  const { seeded, ms } = await seedCargoCache(repoRoot);
  if (seeded)
    console.log(
      `Seeded .cache/cargo from worktree cache via APFS clone (${(ms / 1000).toFixed(1)}s)`,
    );
  const code = await run();
  if (code === 0) await publishCargoCache(repoRoot);
  return code;
};
