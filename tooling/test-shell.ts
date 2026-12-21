import { resolve } from "node:path";

import { ensurePinnedBun, withBunOnPath } from "./toolchain";
import { publishCargoCache, seedCargoCache } from "./worktree-cache";

const REPO_ROOT = resolve(import.meta.dir, "..");

if (import.meta.main) {
  await ensurePinnedBun();
  const env = withBunOnPath();
  const extraArgs = process.argv.slice(2);

  const seeded = await seedCargoCache(REPO_ROOT);
  if (seeded.seeded) {
    console.log(
      `Seeded .cache/cargo from worktree cache via APFS clone (${(seeded.ms / 1000).toFixed(1)}s)`,
    );
  }

  const page = Bun.spawn([process.execPath, "run", "build:page"], {
    cwd: REPO_ROOT,
    env,
    stdio: ["inherit", "inherit", "inherit"],
  });
  const pageCode = await page.exited;
  if (pageCode !== 0) process.exit(pageCode);

  const tests = Bun.spawn(
    [
      "cargo",
      "test",
      "--manifest-path",
      "native/shell/Cargo.toml",
      ...extraArgs,
    ],
    {
      cwd: REPO_ROOT,
      env,
      stdio: ["inherit", "inherit", "inherit"],
    },
  );
  const code = await tests.exited;
  if (code === 0) await publishCargoCache(REPO_ROOT);
  if (code !== 0) process.exit(code);
}
