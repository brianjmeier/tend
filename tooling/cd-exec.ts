import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { copyFile, mkdir, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

import { ensurePinnedBun, withBunOnPath } from "./toolchain";

const REPO_ROOT = resolve(import.meta.dir, "..");

export const cdCacheDir = (
  env: Readonly<Record<string, string | undefined>> = process.env,
  home: string = homedir(),
): string => {
  const configured = env.TEND_CD_CACHE_DIR;
  return configured !== undefined && configured !== ""
    ? resolve(configured)
    : join(home, ".cache", "tend-cd");
};

const collectRsFiles = (dir: string, out: string[]): void => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collectRsFiles(full, out);
    else if (entry.isFile() && entry.name.endsWith(".rs")) out.push(full);
  }
};

export const cdSourceStamp = (repoRoot: string = REPO_ROOT): string => {
  const crateDir = join(repoRoot, "tooling", "cd");
  const files = [
    join(crateDir, "Cargo.toml"),
    join(crateDir, "Cargo.lock"),
    join(repoRoot, "tooling", "release", "personal_upgrade.py"),
  ].filter((file) => existsSync(file));
  const srcDir = join(crateDir, "src");
  if (existsSync(srcDir)) collectRsFiles(srcDir, files);
  files.sort();

  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(`${process.platform}-${process.arch}\n`);
  for (const file of files) {
    hasher.update(`${relative(repoRoot, file)}\0`);
    hasher.update(readFileSync(file));
    hasher.update("\0");
  }
  return hasher.digest("hex");
};

export const ensureTendCdBinary = async (
  repoRoot: string = REPO_ROOT,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<string> => {
  const cacheDir = cdCacheDir(env);
  const binDir = join(cacheDir, "bin");
  const binPath = join(binDir, "tend-cd");
  const stampPath = join(binDir, "tend-cd.stamp");
  const expectedStamp = cdSourceStamp(repoRoot);

  if (
    existsSync(binPath) &&
    existsSync(stampPath) &&
    statSync(binPath).isFile() &&
    readFileSync(stampPath, "utf8").trim() === expectedStamp
  ) {
    return binPath;
  }

  const targetDir = join(cacheDir, "cargo-cd");
  await mkdir(binDir, { recursive: true });
  const build = Bun.spawn(
    [
      "cargo",
      "build",
      "--release",
      "--manifest-path",
      join(repoRoot, "tooling", "cd", "Cargo.toml"),
      "--target-dir",
      targetDir,
    ],
    {
      cwd: repoRoot,
      env: withBunOnPath(process.execPath, env),
      stdio: ["ignore", "inherit", "inherit"],
    },
  );
  const code = await build.exited;
  if (code !== 0) {
    throw new Error(`cargo build tend-cd failed with exit code ${code}`);
  }

  const built = join(targetDir, "release", "tend-cd");
  const tmpBin = `${binPath}.tmp.${process.pid}.${Date.now()}`;
  const tmpStamp = `${stampPath}.tmp.${process.pid}.${Date.now()}`;
  await mkdir(dirname(binPath), { recursive: true });
  await copyFile(built, tmpBin);
  await rename(tmpBin, binPath);
  await writeFile(tmpStamp, `${expectedStamp}\n`);
  await rename(tmpStamp, stampPath);
  return binPath;
};

if (import.meta.main) {
  await ensurePinnedBun();
  const binary = await ensureTendCdBinary(REPO_ROOT);
  const args = process.argv.slice(2);
  const child = Bun.spawn([binary, ...args], {
    cwd: process.cwd(),
    env: withBunOnPath(),
    stdio: ["inherit", "inherit", "inherit"],
  });
  process.exit(await child.exited);
}
