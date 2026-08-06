import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"

import {
  assertLinuxArtifactSizes,
  compressLinuxRuntime,
  sidecarArtifacts,
  type DaemonCompileTarget,
} from "./sidecar-artifacts"

const projectRoot = resolve(import.meta.dir, "..")
const entrypoint = resolve(projectRoot, "src", "daemon-sidecar.ts")
const linuxRuntimeEntrypoint = resolve(
  projectRoot,
  "scripts",
  "linux-runtime-launcher.ts",
)

const buildDaemon = async (
  source: string,
  compileTarget: DaemonCompileTarget,
  outfile: string,
) => {
  await mkdir(dirname(outfile), { recursive: true })
  const result = await Bun.build({
    entrypoints: [source],
    compile: {
      /* Bun 1.3.5 accepts and documents the baseline glibc spelling, while
         its Target template literal omits that shorthand. */
      target: compileTarget as Bun.Build.Target,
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

const buildDaemonBundle = async (): Promise<Uint8Array> => {
  const result = await Bun.build({
    entrypoints: [entrypoint],
    format: "esm",
    minify: true,
    sourcemap: "none",
    target: "bun",
  })
  if (!result.success || result.outputs.length !== 1) {
    for (const message of result.logs) {
      console.error(message)
    }
    throw new Error("The Tend Linux daemon bundle could not be built.")
  }
  return new Uint8Array(await result.outputs[0]!.arrayBuffer())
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
const artifacts = sidecarArtifacts(
  projectRoot,
  targetTriple,
  process.platform,
  process.arch,
)

await buildDaemon(
  entrypoint,
  artifacts.nativeDaemon.compileTarget,
  artifacts.nativeDaemon.outfile,
)

const temporaryDirectory = await mkdtemp(join(tmpdir(), "tend-sidecar-build-"))
try {
  const runtimeOutfile = join(temporaryDirectory, "tend-bun-linux-x64")
  await buildDaemon(
    linuxRuntimeEntrypoint,
    artifacts.linuxRuntime.compileTarget,
    runtimeOutfile,
  )
  const runtime = new Uint8Array(await Bun.file(runtimeOutfile).arrayBuffer())
  const runtimeArchive = compressLinuxRuntime(runtime)
  const daemonBundle = await buildDaemonBundle()
  assertLinuxArtifactSizes({
    runtimeBytes: runtime.byteLength,
    runtimeArchiveBytes: runtimeArchive.byteLength,
    daemonBundleBytes: daemonBundle.byteLength,
  })
  await mkdir(dirname(artifacts.linuxRuntime.archiveOutfile), {
    recursive: true,
  })
  await Promise.all([
    writeFile(artifacts.linuxRuntime.archiveOutfile, runtimeArchive),
    writeFile(artifacts.linuxDaemonBundle.outfile, daemonBundle),
  ])
  console.log(artifacts.linuxRuntime.archiveOutfile)
  console.log(artifacts.linuxDaemonBundle.outfile)
} finally {
  await rm(temporaryDirectory, { recursive: true })
}
