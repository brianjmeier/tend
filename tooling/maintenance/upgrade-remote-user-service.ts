#!/usr/bin/env bun
/** Maintenance-only migration of one explicitly versioned persistent unit. */

import { proveMacClientClosed } from "./bootstrap-remote"
import { upgradeRemoteUserServiceOverSsh } from "../../apps/daemon/src/machines/remote-user-service-upgrade"

const usage =
  "Usage: bun run upgrade:remote-unit -- --host <ssh-alias>"

const main = async (argv: readonly string[]): Promise<void> => {
  if (
    argv.length !== 2 ||
    argv[0] !== "--host" ||
    argv[1] === undefined ||
    argv[1].length === 0
  ) {
    throw new Error(usage)
  }

  const result = await upgradeRemoteUserServiceOverSsh({
    host: argv[1],
    proveMacClientClosed,
    report: (message) => console.log(`[tend unit upgrade] ${message}`),
  })
  console.log(`[tend unit upgrade] ready: ${result.machineId}`)
}

if (import.meta.main) {
  await main(Bun.argv.slice(2)).catch((error) => {
    console.error(
      `[tend unit upgrade] failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    )
    process.exitCode = 1
  })
}
