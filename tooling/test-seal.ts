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

export type PreparedSeal =
  | {
      readonly ok: true;
      readonly sealBin: string | null;
      readonly keptBin: string | null;
      readonly output: string;
    }
  | {
      readonly ok: false;
      readonly code: number;
      readonly output: string;
    };

export const prepareSeal = async (
  env: Record<string, string | undefined>,
  options: { readonly skipSeed?: boolean } = {},
): Promise<PreparedSeal> => {
  const chunks: string[] = [];
  if (!options.skipSeed) {
    const seeded = await seedCargoCache(REPO_ROOT);
    if (seeded.seeded) {
      chunks.push(
        `Seeded .cache/cargo from worktree cache via APFS clone (${(seeded.ms / 1000).toFixed(1)}s)\n`,
      );
    }
  }

  // Build page and seal bundles in parallel; neither depends on the other.
  const [page, sealBuild] = await Promise.all([
    runBuffered([process.execPath, "run", "build:page"], env),
    runBuffered([process.execPath, "run", "build:seal"], env),
  ]);
  if (page.code !== 0) {
    return {
      ok: false,
      code: page.code,
      output: `${chunks.join("")}${page.stdout}${page.stderr}`,
    };
  }
  if (sealBuild.code !== 0) {
    return {
      ok: false,
      code: sealBuild.code,
      output: `${chunks.join("")}${sealBuild.stdout}${sealBuild.stderr}`,
    };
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
    return {
      ok: false,
      code: checked.code,
      output: `${chunks.join("")}${checked.stdout}${checked.stderr}`,
    };
  }
  if (compiled.stderr.trim() !== "") chunks.push(compiled.stderr);
  if (compiled.code !== 0) {
    return {
      ok: false,
      code: compiled.code,
      output: chunks.join(""),
    };
  }

  const bins = executablesFromCargoJson(compiled.stdout);
  return {
    ok: true,
    sealBin: bins.get("seal") ?? null,
    keptBin: bins.get("kept") ?? null,
    output: chunks.join(""),
  };
};

export const runPreparedSeal = async (
  prepared: Extract<PreparedSeal, { readonly ok: true }>,
  env: Record<string, string | undefined>,
  sealArgs: readonly string[] = [],
): Promise<{ readonly code: number; readonly output: string }> => {
  const chunks: string[] = [prepared.output];
  if (prepared.sealBin === null || prepared.keptBin === null) {
    chunks.push(
      "Could not locate compiled seal/kept binaries from cargo output; falling back to cargo test.\n",
    );
    const fallback = await runBuffered(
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
      env,
    );
    chunks.push(fallback.stdout, fallback.stderr);
    return { code: fallback.code, output: chunks.join("") };
  }

  const runKept = sealArgs.length === 0;
  const sealRes = await runBuffered([prepared.sealBin, ...sealArgs], env);
  chunks.push(sealRes.stdout, sealRes.stderr);

  const keptRes: Ran = runKept
    ? await runBuffered([prepared.keptBin], env)
    : { code: 0, stdout: "", stderr: "" };
  if (runKept) {
    chunks.push(keptRes.stdout, keptRes.stderr);
  }

  const code = sealRes.code !== 0 ? sealRes.code : keptRes.code;
  return { code, output: chunks.join("") };
};

if (import.meta.main) {
  await ensurePinnedBun();
  const env = withBunOnPath();
  const sealArgs = process.argv.slice(2);

  const prepared = await prepareSeal(env);
  if (!prepared.ok) {
    if (prepared.output !== "") process.stderr.write(prepared.output);
    process.exitCode = prepared.code;
  } else {
    const ran = await runPreparedSeal(prepared, env, sealArgs);
    process.stdout.write(ran.output);
    if (ran.code === 0) await publishCargoCache(REPO_ROOT);
    process.exitCode = ran.code;
  }
}
