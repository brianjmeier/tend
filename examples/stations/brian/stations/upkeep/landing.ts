import { join } from "node:path"
import type { StationChangeMessage, StationLoadInput, StationLoadReceipt } from "tend"

import type { ManagedCommandResult } from "./lib/managed-command"
import type { Fix, Landing, Recorded } from "./fixes"
import type { Setup } from "./settings"

export type LandingIo = {
  run(argv: readonly string[], options: { cwd: string; timeoutMs: number; source: string }): Promise<ManagedCommandResult>
  load(input: StationLoadInput): Promise<StationLoadReceipt>
  now(): number
  newId(): string
}

const TEST_TIMEOUT_MS = 10 * 60_000
const GIT_TIMEOUT_MS = 60_000
const OUTPUT_TAIL = 4_000
const SUBJECT = 72

const tailOf = (result: ManagedCommandResult): string => `${result.stdout}${result.stderr}`.trim().slice(-OUTPUT_TAIL)

const firstLine = (text: string): string => text.split("\n")[0]!.trim()

export const changeOf = (fix: Fix, summary: string, callsign: string): StationChangeMessage => {
  const line = firstLine(summary)
  return {
    subject: line.length <= SUBJECT ? line : `${line.slice(0, SUBJECT - 1)}…`,
    body: `Upkeep fixer ${fix.id} (${callsign}) for ${fix.title} on ${fix.machine}, which failed with ${fix.failure.kind}: ${fix.failure.detail}\n\n${summary}`.slice(0, 4096),
  }
}

const git = (io: LandingIo, cwd: string, args: readonly string[]): Promise<ManagedCommandResult> =>
  io.run(["git", ...args], { cwd, timeoutMs: GIT_TIMEOUT_MS, source: "upkeep.fix-record" })

const unpushed = (commit: string | null, reason: string): Recorded => ({ kind: "unpushed", commit, reason })

export const recordInSetup = async (io: LandingIo, setup: Setup, fix: Fix, change: StationChangeMessage): Promise<Recorded> => {
  const cwd = join(setup.checkout, setup.root)
  const path = join(setup.stations, fix.destinationName)
  const branch = await git(io, cwd, ["rev-parse", "--abbrev-ref", "HEAD"])
  if (branch.exitCode !== 0) return unpushed(null, `git could not read the live checkout's branch: ${tailOf(branch)}`)
  if (branch.stdout.trim() !== "main") return unpushed(null, `the live checkout is on ${branch.stdout.trim()}, not main; commit ${path} there by hand`)
  const added = await git(io, cwd, ["add", "-A", "--", path])
  if (added.exitCode !== 0) return unpushed(null, `git add refused: ${tailOf(added)}`)
  const committed = await git(io, cwd, ["commit", "-m", change.subject, "-m", change.body ?? "", "--", path])
  if (committed.exitCode !== 0) return unpushed(null, `git commit refused: ${tailOf(committed)}`)
  const head = await git(io, cwd, ["rev-parse", "HEAD"])
  const commit = head.stdout.trim()
  const pushed = await git(io, cwd, ["push", "origin", "HEAD:main"])
  if (pushed.exitCode !== 0) return unpushed(commit, `git push refused: ${tailOf(pushed)}`)
  return { kind: "pushed", commit }
}

export const landFixFrom = async (io: LandingIo, setup: Setup, fix: Fix, clone: string, change: StationChangeMessage): Promise<Landing> => {
  const root = join(clone, setup.root)
  const target = join(setup.stations, fix.destinationName)
  const tested = await io.run(["bun", "test", target], { cwd: root, timeoutMs: TEST_TIMEOUT_MS, source: "upkeep.fix-tests" })
  if (tested.exitCode !== 0) throw new Error(`bun test ${target} failed in your clone, so nothing landed:\n${tailOf(tested)}`)
  const receipt = await io.load({
    requestId: `upkeep-${fix.id}-${io.newId()}`,
    source: { machine: "local", directory: join(root, target) },
    destinationName: fix.destinationName,
    operation: { kind: "replace", expectedStationId: fix.stationId, expectedSourceDigest: fix.expectedSourceDigest },
    change,
  }).catch((error: unknown) => {
    const said = error instanceof Error ? error.message : String(error)
    throw new Error(`Tend refused the landing: ${said} When the station's source moved since you started, take the new source into your clone, re-apply your change, and call landFix again.`)
  })
  const recorded = await recordInSetup(io, setup, fix, change)
  return { at: io.now(), summary: change.subject, sourceDigest: receipt.sourceDigest, fingerprint: receipt.activation.fingerprint, recorded }
}
