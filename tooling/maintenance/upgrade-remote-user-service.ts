#!/usr/bin/env bun
/** Maintenance-only move of one persistent unit along the unit ladder. */

import { proveMacClientClosed } from "./bootstrap-remote"
import { moveRemoteUserServiceOverSsh } from "../../apps/daemon/src/machines/remote-user-service-upgrade"
import { UNIT_LADDER, type UnitRungName } from "../../apps/daemon/src/machines/remote-user-service"

const usage =
  `Usage: bun run upgrade:remote-unit -- --host <ssh-alias> [--to <${UNIT_LADDER.map((rung) => rung.name).join("|")}>]`

const rungNamed = (value: string | undefined): UnitRungName => {
  const rung = UNIT_LADDER.find((candidate) => candidate.name === value)
  if (rung === undefined) throw new Error(usage)
  return rung.name
}

const parse = (argv: readonly string[]): Readonly<{ host: string; target: UnitRungName }> => {
  const [hostFlag, host, toFlag, to] = argv
  if (hostFlag !== "--host" || host === undefined || host.length === 0) throw new Error(usage)
  if (argv.length === 2) return { host, target: "current" }
  if (argv.length === 4 && toFlag === "--to") return { host, target: rungNamed(to) }
  throw new Error(usage)
}

const main = async (argv: readonly string[]): Promise<void> => {
  const { host, target } = parse(argv)
  const result = await moveRemoteUserServiceOverSsh({
    host,
    target,
    proveMacClientClosed,
    report: (message: string) => console.log(`[tend unit upgrade] ${message}`),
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
