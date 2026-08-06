import { resolve } from "node:path"

export type DaemonCompileTarget =
  | "bun-darwin-arm64"
  | "bun-darwin-x64"
  | "bun-linux-x64-baseline"

export type SidecarArtifact = {
  readonly compileTarget: DaemonCompileTarget
  readonly outfile: string
}

export type SidecarArtifacts = {
  readonly nativeDaemon: SidecarArtifact
  readonly linuxRuntime: {
    readonly compileTarget: "bun-linux-x64-baseline"
    readonly archiveOutfile: string
  }
  readonly linuxDaemonBundle: {
    readonly outfile: string
  }
}

/** Gzip is deliberately the on-host boundary: Bun makes the shipped bytes
 * deterministic, while generic Linux hosts can expand them without first
 * having Bun or a Tend-specific bootstrap installed. */
export const compressLinuxRuntime = (
  executable: Uint8Array<ArrayBuffer>,
): Uint8Array<ArrayBuffer> =>
  Bun.gzipSync(executable, { level: 9 })

export const assertLinuxArtifactSizes = (sizes: {
  readonly runtimeBytes: number
  readonly runtimeArchiveBytes: number
  readonly daemonBundleBytes: number
}): void => {
  if (
    sizes.runtimeBytes <= 0 ||
    sizes.runtimeArchiveBytes <= 0 ||
    sizes.runtimeArchiveBytes * 4 > sizes.runtimeBytes * 3
  ) {
    throw new Error(
      "The Tend Linux runtime archive is not materially smaller than the executable.",
    )
  }
  if (sizes.daemonBundleBytes <= 0 || sizes.daemonBundleBytes > 1024 * 1024) {
    throw new Error("The Tend Linux daemon bundle exceeds its 1 MiB bound.")
  }
}

/** The shell's native daemon remains a Tauri external binary. The Linux home
 * daemon is a named resource whose stable path is passed into that native
 * daemon at launch; no checkout path is needed after packaging. */
export const sidecarArtifacts = (
  projectRoot: string,
  targetTriple: string,
  platform: NodeJS.Platform,
  architecture: string,
): SidecarArtifacts => {
  const nativeTarget =
    platform === "darwin" && architecture === "arm64"
      ? "bun-darwin-arm64"
      : platform === "darwin" && architecture === "x64"
        ? "bun-darwin-x64"
        : undefined
  if (nativeTarget === undefined) {
    throw new Error("Tend currently builds its shell sidecar only on macOS.")
  }
  const binaries = resolve(projectRoot, "src-tauri", "binaries")
  return {
    nativeDaemon: {
      compileTarget: nativeTarget,
      outfile: resolve(binaries, `tend-daemon-${targetTriple}`),
    },
    linuxRuntime: {
      compileTarget: "bun-linux-x64-baseline",
      archiveOutfile: resolve(binaries, "tend-bun-linux-x64.gz"),
    },
    linuxDaemonBundle: {
      outfile: resolve(binaries, "tend-daemon-linux-x64.mjs"),
    },
  }
}
