import { mkdir } from "node:fs/promises"
import { dirname, resolve } from "node:path"

const projectRoot = resolve(import.meta.dir, "..")
const entrypoint = resolve(projectRoot, "src", "daemon-sidecar.ts")

// `--all-targets` also cross-compiles the Linux daemons a remote home is
// provisioned with. Without it the build stays darwin-only, exactly as before,
// so `tauri:dev` never pays for the extra targets.
const allTargets = process.argv.includes("--all-targets")

type DaemonTarget =
  | "bun-darwin-arm64"
  | "bun-darwin-x64"
  | "bun-linux-x64"
  | "bun-linux-arm64"

const buildDaemon = async (compileTarget: DaemonTarget, outfile: string) => {
  await mkdir(dirname(outfile), { recursive: true })
  const result = await Bun.build({
    entrypoints: [entrypoint],
    compile: {
      target: compileTarget,
      outfile,
    },
    minify: true,
    sourcemap: "none",
  })
  if (!result.success) {
    for (const message of result.logs) {
      console.error(message)
    }
    throw new Error("The Tend daemon sidecar could not be compiled.")
  }
  console.log(outfile)
}

const targetTripleResult = Bun.spawnSync({
  cmd: ["rustc", "--print", "host-tuple"],
  cwd: projectRoot,
  stderr: "pipe",
  stdout: "pipe",
})

if (targetTripleResult.exitCode !== 0) {
  throw new Error("Rust could not determine the native target triple.")
}

const targetTriple = targetTripleResult.stdout.toString().trim()
const compileTarget =
  process.platform === "darwin" && process.arch === "arm64"
    ? "bun-darwin-arm64"
    : process.platform === "darwin" && process.arch === "x64"
      ? "bun-darwin-x64"
      : undefined

if (compileTarget === undefined) {
  throw new Error("Tend currently builds its sidecar only on macOS.")
}

// The native daemon is an `externalBin`, resolved beside the app executable.
await buildDaemon(
  compileTarget,
  resolve(projectRoot, "src-tauri", "binaries", `tend-daemon-${targetTriple}`),
)

// The Linux daemons are bundled as tauri `resources` (not `externalBin`): the
// shell pushes the one matching a remote home's detected architecture over ssh.
if (allTargets) {
  const linuxTargets = [
    ["bun-linux-x64", "tend-daemon-x86_64-unknown-linux-gnu"],
    ["bun-linux-arm64", "tend-daemon-aarch64-unknown-linux-gnu"],
  ] as const
  for (const [compileTarget, name] of linuxTargets) {
    await buildDaemon(
      compileTarget,
      resolve(projectRoot, "src-tauri", "resources", name),
    )
  }
}
