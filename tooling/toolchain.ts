import { MINIMUM_BUN_VERSION } from "../apps/install/src/minimum-bun";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { bunVersionRefusal, meetsMinimumBun } from "./bun-version";

export const REPO_ROOT = resolve(import.meta.dir, "..");
const REEXEC_ENV = "TEND_BUN_REEXEC";

export const pinnedBunVersion = (miseToml: string): string | null =>
  /^bun\s*=\s*"([^"]+)"/m.exec(miseToml)?.[1] ?? null;

const readMisePinnedBun = (repoRoot: string): string | null => {
  try {
    return pinnedBunVersion(readFileSync(join(repoRoot, "mise.toml"), "utf8"));
  } catch {
    return null;
  }
};

const safeEntries = (dir: string): readonly string[] => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};

export const candidateBunPaths = (
  home: string,
  pinned: string | null,
  platform: string = process.platform,
  arch: string = process.arch,
): readonly string[] => {
  const bunArch = arch === "arm64" ? "aarch64" : arch;
  const bunPlatform = platform === "darwin" ? "darwin" : platform;
  const seen = new Set<string>();
  const candidates: string[] = [];
  const add = (path: string): void => {
    if (!seen.has(path)) {
      seen.add(path);
      candidates.push(path);
    }
  };

  const miseBase = join(home, ".local", "share", "mise", "installs", "bun");
  if (pinned !== null) add(join(miseBase, pinned, "bin", "bun"));
  add(join(miseBase, "latest", "bin", "bun"));
  for (const entry of [...safeEntries(miseBase)].sort().reverse()) {
    if (/^\d+\.\d+/.test(entry)) add(join(miseBase, entry, "bin", "bun"));
  }

  const cacheBase = join(home, ".cache");
  if (pinned !== null) {
    add(
      join(cacheBase, `bun-${pinned}`, `bun-${bunPlatform}-${bunArch}`, "bun"),
    );
    add(join(cacheBase, `bun-${pinned}`, `bun-${bunPlatform}-${arch}`, "bun"));
  }
  for (const entry of [...safeEntries(cacheBase)].sort().reverse()) {
    if (!entry.startsWith("bun-")) continue;
    add(join(cacheBase, entry, `bun-${bunPlatform}-${bunArch}`, "bun"));
    add(join(cacheBase, entry, `bun-${bunPlatform}-${arch}`, "bun"));
  }

  return candidates;
};

const versionOfBinary = (binary: string): string | null => {
  try {
    const out = Bun.spawnSync([binary, "--version"], {
      stdout: "pipe",
      stderr: "ignore",
    });
    if (out.exitCode !== 0) return null;
    const version = out.stdout.toString().trim();
    return /^\d+\.\d+\.\d+/.test(version) ? version : null;
  } catch {
    return null;
  }
};

const miseWhichBun = (repoRoot: string): string | null => {
  const mise = Bun.which("mise");
  if (mise === null) return null;
  try {
    const out = Bun.spawnSync([mise, "which", "bun"], {
      cwd: repoRoot,
      stdout: "pipe",
      stderr: "ignore",
    });
    if (out.exitCode !== 0) return null;
    const path = out.stdout.toString().trim();
    return path !== "" && existsSync(path) ? path : null;
  } catch {
    return null;
  }
};

export const findQualifyingBun = (
  repoRoot: string = REPO_ROOT,
  home: string = homedir(),
): { readonly path: string; readonly version: string } | null => {
  const pinned = readMisePinnedBun(repoRoot);
  const candidates = candidateBunPaths(home, pinned);
  let fallback: { readonly path: string; readonly version: string } | null =
    null;

  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    const version = versionOfBinary(candidate);
    if (version === null || !meetsMinimumBun(version)) continue;
    if (pinned !== null && version === pinned)
      return { path: candidate, version };
    if (fallback === null) fallback = { path: candidate, version };
  }

  const fromMise = miseWhichBun(repoRoot);
  if (fromMise !== null) {
    const version = versionOfBinary(fromMise);
    if (version !== null && meetsMinimumBun(version))
      return { path: fromMise, version };
  }

  return fallback;
};

export const withBunOnPath = (
  bunPath: string = process.execPath,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Record<string, string | undefined> => {
  const binDir = dirname(bunPath);
  const current = env.PATH ?? "";
  const parts = current.split(":").filter((part) => part !== "");
  const nextPath =
    parts[0] === binDir
      ? current
      : [binDir, ...parts.filter((part) => part !== binDir)].join(":");
  return { ...env, PATH: nextPath };
};

/** Run a program in the person's terminal, with this Bun first on its path, and give its exit code. */
export const run = (command: readonly string[]): Promise<number> =>
  Bun.spawn([...command], {
    cwd: REPO_ROOT,
    stdio: ["inherit", "inherit", "inherit"],
    env: withBunOnPath(),
  }).exited;

export const ensurePinnedBun = async (
  argv: readonly string[] = process.argv.slice(1),
  repoRoot: string = REPO_ROOT,
): Promise<void> => {
  const refusal = bunVersionRefusal(Bun.version);
  if (refusal === undefined) return;
  if (process.env[REEXEC_ENV] === "1") {
    console.error(refusal);
    process.exit(1);
  }
  const found = findQualifyingBun(repoRoot);
  if (found === null) {
    console.error(
      `${refusal}\nNo Bun >= ${MINIMUM_BUN_VERSION} was found in mise installs or ~/.cache; install the pinned toolchain with \`mise install\`.`,
    );
    process.exit(1);
  }
  const child = Bun.spawn([found.path, ...argv], {
    stdio: ["inherit", "inherit", "inherit"],
    env: { ...withBunOnPath(found.path), [REEXEC_ENV]: "1" },
  });
  process.exit(await child.exited);
};
