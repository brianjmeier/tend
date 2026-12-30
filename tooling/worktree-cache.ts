import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { copyFile, mkdir, readFile, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

export type RepoLayout = {
  readonly repoRoot: string;
  readonly gitDir: string;
  readonly commonDir: string;
  readonly mainCheckout: string | null;
  readonly isWorktree: boolean;
  readonly sharedCache: string;
};

export type SharedCargo = {
  readonly dir: string;
  readonly lockPath: string;
  readonly worktree: string;
};

export type CargoCacheOptions = {
  readonly lock?: boolean;
};

const isSet = (value: string | undefined): value is string =>
  value !== undefined && value !== "";

const isCacheDisabled = (
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean => env.RUNNER_ENVIRONMENT === "github-hosted";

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
  } catch {}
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

const readRustcInfo = (
  repoRoot: string,
  env: Readonly<Record<string, string | undefined>>,
): string | null => {
  try {
    const out = Bun.spawnSync(["rustc", "--version", "--verbose"], {
      cwd: repoRoot,
      env: { ...env },
      stdout: "pipe",
      stderr: "ignore",
    });
    if (out.exitCode !== 0) return null;
    const text = out.stdout.toString().trim();
    return text === "" ? null : text;
  } catch {
    return null;
  }
};

const rustcRelease = (info: string): string => {
  const match = /^release:\s*(.+)$/m.exec(info);
  const raw = match?.[1]?.trim() ?? "unknown";
  return raw.replace(/[^A-Za-z0-9._-]/g, "_") || "unknown";
};

export const lockCommand = (
  lockPath: string,
  platform: NodeJS.Platform = process.platform,
  which: (name: string) => string | null = Bun.which,
): readonly string[] | null => {
  const hold = 'printf "locked\\n"; exec cat';
  if (platform === "darwin") {
    const lockf =
      which("lockf") ??
      (existsSync("/usr/bin/lockf") ? "/usr/bin/lockf" : null);
    return lockf === null ? null : [lockf, "-k", lockPath, "sh", "-c", hold];
  }
  const flock = which("flock");
  return flock === null ? null : [flock, lockPath, "sh", "-c", hold];
};

const canonicalPath = (target: string): string => {
  const full = resolve(target);
  const tail: string[] = [];
  let current = full;
  for (;;) {
    try {
      return tail.length === 0
        ? realpathSync(current)
        : join(realpathSync(current), ...tail.reverse());
    } catch {
      const parent = dirname(current);
      if (parent === current) return full;
      tail.push(basename(current));
      current = parent;
    }
  }
};

export const resolveSharedCargo = async (
  repoRoot: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
  readRustc: (
    repoRoot: string,
    env: Readonly<Record<string, string | undefined>>,
  ) => string | null = readRustcInfo,
): Promise<SharedCargo | null> => {
  if (
    isCacheDisabled(env) ||
    isSet(env.CARGO_BUILD_BUILD_DIR) ||
    isSet(env.CARGO_TARGET_DIR)
  )
    return null;

  let lockBytes: Buffer;
  try {
    lockBytes = await readFile(join(repoRoot, "native", "shell", "Cargo.lock"));
  } catch {
    return null;
  }

  const rustcInfo = readRustc(repoRoot, env);
  if (rustcInfo === null) return null;

  const hash = new Bun.CryptoHasher("sha256")
    .update(rustcInfo)
    .update("\n")
    .update(lockBytes)
    .digest("hex")
    .slice(0, 16);
  const key = `${rustcRelease(rustcInfo)}-${hash}`;
  const cacheBase = canonicalPath(
    isSet(env.XDG_CACHE_HOME)
      ? env.XDG_CACHE_HOME
      : join(isSet(env.HOME) ? env.HOME : homedir(), ".cache"),
  );
  const dir = join(cacheBase, "tend", "cargo", key);
  return {
    dir,
    lockPath: `${dir}.lock`,
    worktree: canonicalPath(repoRoot),
  };
};

export const withCacheLock = async <T>(
  lockPath: string,
  run: () => Promise<T>,
  command: readonly string[] | null = lockCommand(lockPath),
): Promise<T> => {
  if (command === null)
    throw new Error(`No lock utility available for ${lockPath}`);
  await mkdir(dirname(lockPath), { recursive: true });
  const child = Bun.spawn([...command], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "inherit",
  });
  const timer = setTimeout(() => {
    console.log(`Waiting for shared Cargo cache lock (${lockPath})...`);
  }, 500);
  const reader = child.stdout.getReader();
  const decoder = new TextDecoder();
  try {
    let seen = "";
    while (!seen.includes("locked\n")) {
      const { value, done } = await reader.read();
      if (done) {
        const code = await child.exited;
        throw new Error(
          `Failed to acquire shared Cargo cache lock at ${lockPath} (exit ${code})`,
        );
      }
      seen += decoder.decode(value, { stream: true });
    }
    clearTimeout(timer);
    return await run();
  } finally {
    clearTimeout(timer);
    reader.releaseLock();
    child.stdin.end();
    await child.exited.catch(() => undefined);
  }
};

export const withCargoCache = async (
  run: () => Promise<number>,
  options: CargoCacheOptions = {},
): Promise<number> => {
  const repoRoot = resolve(import.meta.dir, "..");
  const shared = await resolveSharedCargo(repoRoot, process.env);
  if (shared === null) return run();
  const command = (options.lock ?? true) ? lockCommand(shared.lockPath) : null;
  if ((options.lock ?? true) && command === null) return run();
  const runWithEnv = async (): Promise<number> => {
    const previousBuildDir = process.env.CARGO_BUILD_BUILD_DIR;
    const previousWorktree = process.env.TEND_CARGO_WORKTREE;
    process.env.CARGO_BUILD_BUILD_DIR = shared.dir;
    process.env.TEND_CARGO_WORKTREE = shared.worktree;
    try {
      return await run();
    } finally {
      if (previousBuildDir === undefined)
        delete process.env.CARGO_BUILD_BUILD_DIR;
      else process.env.CARGO_BUILD_BUILD_DIR = previousBuildDir;
      if (previousWorktree === undefined)
        delete process.env.TEND_CARGO_WORKTREE;
      else process.env.TEND_CARGO_WORKTREE = previousWorktree;
    }
  };
  return (options.lock ?? true)
    ? withCacheLock(shared.lockPath, runWithEnv, command)
    : runWithEnv();
};
