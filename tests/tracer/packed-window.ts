import { resolve } from "node:path";
import { packApp, startWindowBuild } from "../../apps/pack/src/app";
import { built, hostTarget, planOf } from "../../apps/pack/src/index";
import { realWorld } from "../../packages/world/src/real";
import { DAEMON_ENV } from "./daemon";

export const HOST = hostTarget(process.platform, process.arch)!;
export const IS_MAC = HOST.folder === "macos-arm64";
const REPO = resolve(import.meta.dir, "../..");

const spawned = async (
  cmd: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): Promise<{ readonly exitCode: number; readonly stderr: string }> => {
  const child = Bun.spawn([...cmd], {
    cwd: REPO,
    env,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "pipe",
  });
  const [stderr, exitCode] = await Promise.all([
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { exitCode, stderr };
};

export const packWindow = async (root: string): Promise<string> => {
  const world = realWorld();
  const needed = IS_MAC ? ["macos-arm64", "linux-x64"] : [HOST.folder];
  const cargo = Bun.which("cargo");
  const [nativeBuilt, packedDaemon] = await Promise.all([
    spawned([process.execPath, "run", "build:page"], {
      ...DAEMON_ENV,
      NODE_ENV: "production",
    }).then(async (page) => {
      if (page.exitCode !== 0)
        throw new Error(`the page did not build: ${page.stderr}`);
      const example = await spawned(
        [
          "cargo",
          "build",
          "--locked",
          "--example",
          "door",
          "--manifest-path",
          `${REPO}/native/shell/Cargo.toml`,
          "--target-dir",
          `${REPO}/.cache/cargo`,
        ],
        process.env,
      );
      if (example.exitCode !== 0)
        throw new Error(`the bridge's probe did not build: ${example.stderr}`);
      return startWindowBuild(world, REPO, cargo, { kind: "local" });
    }),
    (async () => {
      const planned = await planOf(world, {
        repo: REPO,
        out: `${root}/out`,
        bun: process.execPath,
        dirty: true,
        named: "by-source",
      });
      if (planned.kind === "refused") throw new Error(planned.why);
      return built(world, {
        ...planned.plan,
        compiles: planned.plan.compiles.filter((one) =>
          needed.includes(one.folder),
        ),
      });
    })(),
  ]);
  if (packedDaemon.kind === "refused") throw new Error(packedDaemon.why);
  const packed = await packApp(world, packedDaemon, {
    repo: REPO,
    target: HOST.folder,
    cargo,
    codesign: "/usr/bin/codesign",
    windowBuilt: nativeBuilt,
  });
  if (packed.kind === "refused") throw new Error(packed.why);
  return packed.app;
};
