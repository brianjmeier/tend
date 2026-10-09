import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { embeddedPhoneAppPlugin } from "../../build/embedded-phone-app"
import { buildLinuxArtifactDescriptor, compressLinuxRuntime } from "../../build/sidecar-artifacts"
import { repo } from "./materialize"

export const artifactPaths = (root: string) => ({
  runtime: join(root, "artifacts/tend-bun-linux-x64.gz"),
  daemon: join(root, "artifacts/tend-daemon-linux-x64.mjs"),
  descriptor: join(root, "artifacts/tend-linux-x64.artifact.json"),
})

export const buildArtifacts = async (root: string): Promise<void> => {
  if (!Bun.semver.satisfies(Bun.version, ">=1.4.2")) throw new Error("The lab needs Bun >=1.4.2 to compile genuine Linux artifacts.")
  const paths = artifactPaths(root)
  await mkdir(join(root, "artifacts"), { recursive: true })
  const runtimePath = join(root, "artifacts/tend-bun-linux-x64")
  const linux = await Bun.build({ entrypoints: [join(repo, "tooling/build/linux-runtime-launcher.ts")], compile: { target: "bun-linux-x64-baseline" as Bun.Build.Target, outfile: runtimePath }, minify: true, sourcemap: "none" })
  if (!linux.success) throw new Error(`Linux runtime build failed: ${linux.logs.join("\n")}`)
  const plugin = await embeddedPhoneAppPlugin(join(repo, "apps/mobile/web/dist"), join(repo, "apps/daemon/src/phone/phone-app.embedded.ts"))
  const daemon = await Bun.build({ entrypoints: [join(repo, "apps/daemon/src/bootstrap/sidecar-entry.ts")], plugins: [plugin], format: "esm", minify: true, sourcemap: "none", target: "bun" })
  if (!daemon.success || daemon.outputs.length !== 1) throw new Error(`Linux daemon bundle build failed: ${daemon.logs.join("\n")}`)
  const runtimeBytes = new Uint8Array(await readFile(runtimePath))
  const runtimeArchive = compressLinuxRuntime(runtimeBytes)
  const daemonBytes = new Uint8Array(await daemon.outputs[0]!.arrayBuffer())
  const descriptor = buildLinuxArtifactDescriptor({ runtimeArchive, runtime: runtimeBytes, daemonBundle: daemonBytes })
  await Promise.all([writeFile(paths.runtime, runtimeArchive), writeFile(paths.daemon, daemonBytes), writeFile(paths.descriptor, descriptor)])
}
