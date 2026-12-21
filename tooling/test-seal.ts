import { resolve } from "node:path";

import { ensurePinnedBun, withBunOnPath } from "./toolchain";
import { publishCargoCache, seedCargoCache } from "./worktree-cache";

const REPO_ROOT = resolve(import.meta.dir, "..");

type Ran = {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
};

const runBuffered = async (
  cmd: readonly string[],
  env: Record<string, string | undefined>,
): Promise<Ran> => {
  const proc = Bun.spawn([...cmd], {
    cwd: REPO_ROOT,
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, stdout, stderr };
};

export const executablesFromCargoJson = (
  stdout: string,
): ReadonlyMap<string, string> => {
  const found = new Map<string, string>();
  for (const line of stdout.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const msg = JSON.parse(trimmed) as {
        readonly reason?: unknown;
        readonly executable?: unknown;
        readonly target?: { readonly name?: unknown };
      };
      if (
        msg.reason === "compiler-artifact" &&
        typeof msg.executable === "string" &&
        typeof msg.target?.name === "string"
      ) {
        found.set(msg.target.name, msg.executable);
      }
    } catch {
      // Ignore non-JSON lines.
    }
  }
  return found;
};

if (import.meta.main) {
  await ensurePinnedBun();
  const env = withBunOnPath();
  const sealArgs = process.argv.slice(2);

  const seeded = await seedCargoCache(REPO_ROOT);
  if (seeded.seeded) {
    console.log(
      `Seeded .cache/cargo from worktree cache via APFS clone (${(seeded.ms / 1000).toFixed(1)}s)`,
    );
  }

  // Build page and seal bundles in parallel; neither depends on the other.
  const [page, sealBuild] = await Promise.all([
    runBuffered([process.execPath, "run", "build:page"], env),
    runBuffered([process.execPath, "run", "build:seal"], env),
  ]);
  if (page.code !== 0) {
    process.stdout.write(page.stdout);
    process.stderr.write(page.stderr);
    process.exit(page.code);
  }
  if (sealBuild.code !== 0) {
    process.stdout.write(sealBuild.stdout);
    process.stderr.write(sealBuild.stderr);
    process.exit(sealBuild.code);
  }

  // Check framing.js while compiling both Rust integration test binaries.
  const [checked, compiled] = await Promise.all([
    runBuffered(
      [
        process.execPath,
        "run",
        "tooling/check-built.ts",
        ".cache/seal/framing.js",
      ],
      env,
    ),
    runBuffered(
      [
        "cargo",
        "test",
        "--no-run",
        "--message-format=json-render-diagnostics",
        "--manifest-path",
        "native/shell/Cargo.toml",
        "--test",
        "seal",
        "--test",
        "kept",
      ],
      env,
    ),
  ]);
  if (checked.code !== 0) {
    process.stdout.write(checked.stdout);
    process.stderr.write(checked.stderr);
    process.exit(checked.code);
  }
  if (compiled.stderr.trim() !== "") process.stderr.write(compiled.stderr);
  if (compiled.code !== 0) process.exit(compiled.code);

  const bins = executablesFromCargoJson(compiled.stdout);
  const sealBin = bins.get("seal");
  const keptBin = bins.get("kept");
  if (sealBin === undefined || keptBin === undefined) {
    console.error(
      "Could not locate compiled seal/kept binaries from cargo output; falling back to cargo test.",
    );
    const fallback = Bun.spawn(
      [
        "cargo",
        "test",
        "--manifest-path",
        "native/shell/Cargo.toml",
        "--test",
        "seal",
        "--test",
        "kept",
      ],
      { cwd: REPO_ROOT, env, stdio: ["inherit", "inherit", "inherit"] },
    );
    const fallbackCode = await fallback.exited;
    if (fallbackCode === 0) await publishCargoCache(REPO_ROOT);
    process.exit(fallbackCode);
  }

  // Run seal first (avoid extra concurrent WebKit contention during mac's 45s
  // watchdog), then kept (~2.5s) unless specific seal windows were requested.
  const runKept = sealArgs.length === 0;
  const sealRes = await runBuffered([sealBin, ...sealArgs], env);
  process.stdout.write(sealRes.stdout);
  if (sealRes.stderr.trim() !== "") process.stderr.write(sealRes.stderr);

  const keptRes: Ran = runKept
    ? await runBuffered([keptBin], env)
    : { code: 0, stdout: "", stderr: "" };
  if (runKept) {
    process.stdout.write(keptRes.stdout);
    if (keptRes.stderr.trim() !== "") process.stderr.write(keptRes.stderr);
  }

  const exitCode = sealRes.code !== 0 ? sealRes.code : keptRes.code;
  if (exitCode === 0) await publishCargoCache(REPO_ROOT);
  if (exitCode !== 0) process.exit(exitCode);
}
