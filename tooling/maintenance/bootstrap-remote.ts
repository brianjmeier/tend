#!/usr/bin/env bun
/** One-time D037 migration for Tend's sole legacy remote installation. */

import { lstat } from "node:fs/promises"
import { isAbsolute, resolve } from "node:path"

import { macMaintenanceBoundaryBlocker } from "../../apps/daemon/src/machines/remote-maintenance-mac-boundary"
import { bootstrapRemoteOverSsh } from "../../apps/daemon/src/machines/remote-maintenance-bootstrap-ssh"

const usage =
  "Usage: bun run bootstrap:remote -- --host <ssh-alias> --state-directory <mac-tend-state> [--relay-url <url>] [--skip-build]"

const valueAfter = (argv: readonly string[], flag: string): string | undefined => {
  const at = argv.indexOf(flag)
  return at === -1 ? undefined : argv[at + 1]
}

export const proveMacClientClosed = async (input: {
  readonly allowedControlPath: string
}): Promise<void> => {
  if (process.platform !== "darwin") {
    throw new Error("The one-time maintenance cutover must run from the paired Mac.")
  }
  const child = Bun.spawn(["ps", "-axww", "-o", "command="], {
    stdout: "pipe",
    stderr: "pipe",
  })
  const [status, stdout] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
  ])
  if (status !== 0) {
    throw new Error("The maintenance cutover could not prove Tend is closed.")
  }
  const defaultAppBundlePresent = await lstat("/Applications/Tend.app").then(
    () => true,
    (error) => {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false
      throw error
    },
  )
  const blocker = macMaintenanceBoundaryBlocker({
    defaultAppBundlePresent,
    processes: stdout,
    allowedControlPath: input.allowedControlPath,
  })
  if (blocker === "process") {
    throw new Error(
      "Preparation is complete. Quit the Tend app completely, then rerun this command.",
    )
  }
  if (blocker === "app-bundle") {
    throw new Error(
      "Preparation is complete. Temporarily move /Applications/Tend.app aside so it cannot relaunch, then rerun this command.",
    )
  }
}

const main = async (argv: readonly string[]): Promise<void> => {
  const host = valueAfter(argv, "--host")
  const stateDirectory = valueAfter(argv, "--state-directory")
  const relayUrl = valueAfter(argv, "--relay-url")
  const allowed = new Set([
    "--host",
    "--state-directory",
    "--relay-url",
    "--skip-build",
  ])
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]!
    if (!allowed.has(argument)) throw new Error(usage)
    if (argument !== "--skip-build") index += 1
  }
  if (
    host === undefined ||
    host.length === 0 ||
    stateDirectory === undefined ||
    !isAbsolute(stateDirectory)
  ) {
    throw new Error(usage)
  }

  const projectRoot = resolve(import.meta.dir, "../..")
  if (!argv.includes("--skip-build")) {
    for (const script of ["build:mobile", "build:sidecar"]) {
      const child = Bun.spawn([process.execPath, "run", script], {
        cwd: projectRoot,
        stdin: "inherit",
        stdout: "inherit",
        stderr: "inherit",
      })
      if ((await child.exited) !== 0) {
        throw new Error(`Tend ${script} failed.`)
      }
    }
  }

  const result = await bootstrapRemoteOverSsh({
    host,
    macStateDirectory: stateDirectory,
    artifacts: {
      descriptor: resolve(import.meta.dir, "../../native/tend-shell/binaries/tend-linux-x64.artifact.json"),
      runtimeArchive: resolve(import.meta.dir, "../../native/tend-shell/binaries/tend-bun-linux-x64.gz"),
      daemonBundle: resolve(import.meta.dir, "../../native/tend-shell/binaries/tend-daemon-linux-x64.mjs"),
      phoneProbeBundle: resolve(import.meta.dir, "../../native/tend-shell/binaries/tend-phone-probe-linux-x64.mjs"),
    },
    proveMacClientClosed,
    ...(relayUrl === undefined ? {} : { relayUrl }),
    report: (message) => console.log(`[tend bootstrap] ${message}`),
  })
  console.log(`[tend bootstrap] ready: ${result.machineId}`)
  console.log(`[tend bootstrap] open on the paired phone: ${result.url}`)
}

if (import.meta.main) {
  await main(Bun.argv.slice(2)).catch((error) => {
    console.error(
      `[tend bootstrap] failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    )
    process.exitCode = 1
  })
}
