import { resolve } from "node:path"

import {
  describeLinuxArtifact,
  encodeLinuxArtifactDescriptor,
  LINUX_DAEMON_BUNDLE_MAX_BYTES,
  LINUX_PHONE_PROBE_BUNDLE_MAX_BYTES,
  LINUX_RUNTIME_ARCHIVE_MAX_BYTES,
  LINUX_RUNTIME_MAX_BYTES,
} from "../../apps/daemon/src/machines/artifact-generation"

export type DaemonCompileTarget =
  | "bun-darwin-arm64"
  | "bun-darwin-x64"
  | "bun-linux-arm64"
  | "bun-linux-x64-baseline"

export type SidecarArtifact = {
  readonly compileTarget: DaemonCompileTarget
  readonly outfile: string
}

export type SidecarArtifacts = {
  readonly nativeDaemon: SidecarArtifact
  /** The `tend` command for the user's own shell, beside the daemon in the
   *  bundle. The daemon executable answers `--cli` too; this one exists so
   *  a PATH entry reads as `tend`, not `tend-daemon --cli`. */
  readonly nativeCli: SidecarArtifact
  readonly linuxRuntime: {
    readonly compileTarget: "bun-linux-x64-baseline"
    readonly archiveOutfile: string
  }
  readonly linuxDaemonBundle: {
    readonly outfile: string
  }
  readonly linuxPhoneProbeBundle: {
    readonly outfile: string
  }
  readonly linuxArtifactDescriptor: {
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

export const buildLinuxArtifactDescriptor = (input: {
  readonly runtimeArchive: Uint8Array<ArrayBuffer>
  readonly runtime: Uint8Array<ArrayBuffer>
  readonly daemonBundle: Uint8Array<ArrayBuffer>
  readonly phoneProbeBundle?: Uint8Array<ArrayBuffer>
}): Uint8Array<ArrayBuffer> => {
  assertLinuxArtifactSizes({
    runtimeBytes: input.runtime.byteLength,
    runtimeArchiveBytes: input.runtimeArchive.byteLength,
    daemonBundleBytes: input.daemonBundle.byteLength,
    ...(input.phoneProbeBundle === undefined ? {} : { phoneProbeBundleBytes: input.phoneProbeBundle.byteLength }),
  })
  let expanded: Uint8Array<ArrayBuffer>
  try {
    expanded = Bun.gunzipSync(input.runtimeArchive)
  } catch {
    throw new Error(
      "The Tend Linux runtime archive does not contain the built runtime.",
    )
  }
  if (
    expanded.byteLength !== input.runtime.byteLength ||
    Buffer.compare(expanded, input.runtime) !== 0
  ) {
    throw new Error(
      "The Tend Linux runtime archive does not contain the built runtime.",
    )
  }
  return encodeLinuxArtifactDescriptor(describeLinuxArtifact(input))
}

export const assertLinuxArtifactSizes = (sizes: {
  readonly runtimeBytes: number
  readonly runtimeArchiveBytes: number
  readonly daemonBundleBytes: number
  readonly phoneProbeBundleBytes?: number
}): void => {
  if (sizes.runtimeBytes > LINUX_RUNTIME_MAX_BYTES) {
    throw new Error("The Tend Linux runtime exceeds its 256 MiB bound.")
  }
  if (sizes.runtimeArchiveBytes > LINUX_RUNTIME_ARCHIVE_MAX_BYTES) {
    throw new Error("The Tend Linux runtime archive exceeds its 64 MiB bound.")
  }
  if (
    sizes.runtimeBytes <= 0 ||
    sizes.runtimeArchiveBytes <= 0 ||
    sizes.runtimeArchiveBytes * 4 > sizes.runtimeBytes * 3
  ) {
    throw new Error(
      "The Tend Linux runtime archive is not materially smaller than the executable.",
    )
  }
  if (
    sizes.daemonBundleBytes <= 0 ||
    sizes.daemonBundleBytes > LINUX_DAEMON_BUNDLE_MAX_BYTES
  ) {
    throw new Error("The Tend Linux daemon bundle exceeds its 8 MiB bound.")
  }
  if (sizes.phoneProbeBundleBytes !== undefined &&
      (sizes.phoneProbeBundleBytes <= 0 || sizes.phoneProbeBundleBytes > LINUX_PHONE_PROBE_BUNDLE_MAX_BYTES)) {
    throw new Error("The Tend Linux phone-only probe bundle exceeds its 8 MiB bound.")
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
        : platform === "linux" && architecture === "x64"
          ? "bun-linux-x64-baseline"
          : platform === "linux" && architecture === "arm64"
            ? "bun-linux-arm64"
          : undefined
  if (nativeTarget === undefined) {
    throw new Error(`Unsupported Tend desktop platform: ${platform}/${architecture}`)
  }
  const binaries = resolve(projectRoot, "native", "tend-shell", "binaries")
  return {
    nativeDaemon: {
      compileTarget: nativeTarget,
      outfile: resolve(binaries, `tend-daemon-${targetTriple}`),
    },
    nativeCli: {
      compileTarget: nativeTarget,
      outfile: resolve(binaries, `tend-${targetTriple}`),
    },
    linuxRuntime: {
      compileTarget: "bun-linux-x64-baseline",
      archiveOutfile: resolve(binaries, "tend-bun-linux-x64.gz"),
    },
    linuxDaemonBundle: {
      outfile: resolve(binaries, "tend-daemon-linux-x64.mjs"),
    },
    linuxPhoneProbeBundle: {
      outfile: resolve(binaries, "tend-phone-probe-linux-x64.mjs"),
    },
    linuxArtifactDescriptor: {
      outfile: resolve(binaries, "tend-linux-x64.artifact.json"),
    },
  }
}
