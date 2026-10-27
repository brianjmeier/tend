import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { buildMetadataDefine } from "./build-id"
import { writeStationSourceBundle } from "./station-source-bundle"
import { writePackagedStationTypes } from "./packaged-station-types"
import { buildIdOf, TEND_BUILD_VERSION } from "../../packages/protocol/src/wire-vocabulary"

import {
  buildLinuxArtifactDescriptor,
  compressLinuxRuntime,
  sidecarArtifacts,
  type DaemonCompileTarget,
} from "./sidecar-artifacts"

if (!Bun.semver.satisfies(Bun.version, ">=1.4.2") || typeof Bun.Terminal !== "function") {
  throw new Error("Building Tend requires Bun 1.4.2 or newer with PTY support and corrected native shutdown. Run this build with an updated Bun executable.")
}

const projectRoot = resolve(import.meta.dir, "../..")
const entrypoint = resolve(import.meta.dir, "../../apps/daemon/src/bootstrap/sidecar-entry.ts")
const phoneProbeEntrypoint = resolve(import.meta.dir, "../../apps/daemon/src/bootstrap/phone-probe-entry.ts")
const cliEntrypoint = resolve(import.meta.dir, "../../apps/cli/src/cli-entry.ts")
const linuxRuntimeEntrypoint = resolve(import.meta.dir, "./linux-runtime-launcher.ts")

const define = buildMetadataDefine(process.env.TEND_BUILD_METADATA)

const buildDaemon = async (
  source: string,
  compileTarget: DaemonCompileTarget,
  outfile: string,
) => {
  await mkdir(dirname(outfile), { recursive: true })
  const result = await Bun.build({
    entrypoints: [source],
    define,
    compile: {
      /* The pinned 1.3.5 type declarations omit the baseline glibc spelling
         supported by the build runtime. */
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

const buildDaemonBundle = async (): Promise<Uint8Array<ArrayBuffer>> => {
  const result = await Bun.build({
    entrypoints: [entrypoint],
    define,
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

const buildPhoneProbeBundle = async (): Promise<Uint8Array<ArrayBuffer>> => {
  const result = await Bun.build({
    entrypoints: [phoneProbeEntrypoint],
    define,
    format: "esm", minify: true, sourcemap: "none", target: "bun",
  })
  if (!result.success || result.outputs.length !== 1) {
    for (const message of result.logs) console.error(message)
    throw new Error("The Tend Linux phone-only probe bundle could not be built.")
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

await writeStationSourceBundle(projectRoot)
await writePackagedStationTypes(
  resolve(projectRoot, "native/tend-shell/binaries/tend-station-sources"),
  buildIdOf(TEND_BUILD_VERSION, process.env.TEND_BUILD_METADATA),
)

await buildDaemon(
  entrypoint,
  artifacts.nativeDaemon.compileTarget,
  artifacts.nativeDaemon.outfile,
)
await buildDaemon(
  cliEntrypoint,
  artifacts.nativeCli.compileTarget,
  artifacts.nativeCli.outfile,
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
  const phoneProbeBundle = await buildPhoneProbeBundle()
  const artifactDescriptor = buildLinuxArtifactDescriptor({
    runtimeArchive,
    runtime,
    daemonBundle,
    phoneProbeBundle,
  })
  await mkdir(dirname(artifacts.linuxRuntime.archiveOutfile), {
    recursive: true,
  })
  await Promise.all([
    writeFile(artifacts.linuxRuntime.archiveOutfile, runtimeArchive),
    writeFile(artifacts.linuxDaemonBundle.outfile, daemonBundle),
    writeFile(artifacts.linuxPhoneProbeBundle.outfile, phoneProbeBundle),
    writeFile(artifacts.linuxArtifactDescriptor.outfile, artifactDescriptor),
  ])
  console.log(artifacts.linuxRuntime.archiveOutfile)
  console.log(artifacts.linuxDaemonBundle.outfile)
  console.log(artifacts.linuxPhoneProbeBundle.outfile)
  console.log(artifacts.linuxArtifactDescriptor.outfile)
} finally {
  await rm(temporaryDirectory, { recursive: true })
}
