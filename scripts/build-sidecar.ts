import { mkdir } from "node:fs/promises"
import { dirname, resolve } from "node:path"

const projectRoot = resolve(import.meta.dir, "..")
const entrypoint = resolve(projectRoot, "src", "daemon-sidecar.ts")

type DaemonTarget = "bun-darwin-arm64" | "bun-darwin-x64"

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
