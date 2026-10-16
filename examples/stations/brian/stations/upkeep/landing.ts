import { join } from "node:path"
import type { StationChangeMessage, StationLoadInput, StationLoadReceipt } from "tend"

import type { ManagedCommandResult } from "./lib/managed-command"
import { clip, goalTitle } from "./lib/text"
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

export const changeOf = (fix: Fix, summary: string, callsign: string): StationChangeMessage => {
  return {
    subject: clip(goalTitle(summary).trim(), SUBJECT),
    body: `Upkeep fixer ${fix.id} (${callsign}) for ${fix.title} on ${fix.machine}, which failed with ${fix.failure.kind}: ${fix.failure.detail}\n\n${summary}`.slice(0, 4096),
  }
}

type Git = (args: readonly string[]) => Promise<ManagedCommandResult>

const gitIn = (io: LandingIo, cwd: string): Git => (args) =>
  io.run(["git", ...args], { cwd, timeoutMs: GIT_TIMEOUT_MS, source: "upkeep.fix-record" })

const refused = (reason: string): never => { throw new Error(`${reason} Nothing landed.`) }

const checked = async (git: Git, args: readonly string[], what: string): Promise<string> => {
  const result = await git(args)
  if (result.exitCode !== 0) refused(`${what}: ${tailOf(result)}`)
  return result.stdout.trim()
}

const changesTo = async (git: Git, from: string, to: string, path: string, what: string): Promise<boolean> => {
  const result = await git(["diff", "--quiet", from, to, "--", path])
  if (result.exitCode > 1) refused(`${what}: ${tailOf(result)}`)
  return result.exitCode === 1
}

const liveIsMain = async (live: Git, path: string): Promise<void> => {
  const branch = await checked(live, ["rev-parse", "--abbrev-ref", "HEAD"], "git could not read the live checkout's branch")
  if (branch !== "main") refused(`The live checkout is on ${branch}, not main; Brian lands ${path} there by hand.`)
  const dirty = await checked(live, ["status", "--porcelain", "--untracked-files=all", "--", path], `git could not read ${path} in the live checkout`)
  if (dirty !== "") refused(`${path} holds changes nobody committed in the live checkout (${dirty.split("\n").map((line) => line.slice(3)).join(", ")}); Upkeep lands nothing over them. Call cannotFix and name them for Brian.`)
}

const originChanged = (path: string): never =>
  refused(`Origin main changed ${path} since your clone's base, so your source would undo that change. Rebase your branch onto origin/main, run the tests again, and call landFix again.`)

const treeOf = (git: Git, rev: string, path: string): Promise<string> =>
  checked(git, ["rev-parse", `${rev}:./${path}`], `git could not read ${path} at ${rev}`)

const BRIANS_COMMITS = "commit(s) origin does not; Upkeep pushes none of Brian's own."

const liveAtOrigin = async (live: Git, path: string): Promise<string> => {
  await checked(live, ["fetch", "--quiet", "origin", "main"], "git could not fetch ai-sharing main into the live checkout")
  const [ahead = "0", behind = "0"] = (await checked(live, ["rev-list", "--left-right", "--count", "HEAD...FETCH_HEAD"], "git could not compare the live checkout with origin")).split(/\s+/)
  if (ahead !== "0") refused(`The live checkout's main holds ${ahead} ${BRIANS_COMMITS} Call cannotFix and say so.`)
  if (behind !== "0") await checked(live, ["merge", "--ff-only", "--quiet", "FETCH_HEAD"], `git could not bring the live checkout up to origin main without touching Brian's own changes, so ${path} is not landed over an old main`)
  return checked(live, ["rev-parse", "HEAD"], "git could not read the live checkout's main")
}

const cloneOnMain = async (clone: Git, path: string): Promise<string> => {
  await checked(clone, ["fetch", "--quiet", "origin", "main"], "git could not fetch ai-sharing main into your clone")
  const base = await checked(clone, ["merge-base", "HEAD", "FETCH_HEAD"], "git found no common base between your clone and origin main")
  if (await changesTo(clone, base, "FETCH_HEAD", path, "git could not compare your clone's base with origin main")) originChanged(path)
  return treeOf(clone, base, path)
}

const unpushed = (commit: string | null, reason: string): Recorded => ({ kind: "unpushed", commit, reason })

const commitPath = (live: Git, path: string, change: StationChangeMessage): Promise<ManagedCommandResult> =>
  live(["commit", "--quiet", "-m", change.subject, "-m", change.body ?? "", "--", path])

const pushOnto = async (live: Git, parent: string, commit: string): Promise<ManagedCommandResult | Recorded> => {
  if ((await live(["rev-parse", `${commit}~1`])).stdout.trim() !== parent) return unpushed(commit, `The live checkout's main gained ${BRIANS_COMMITS}`)
  return live(["push", "--quiet", "origin", `${commit}:refs/heads/main`])
}

const pushedAfterOriginMoved = async (live: Git, path: string, change: StationChangeMessage, commit: string, rejected: string): Promise<Recorded> => {
  const keep = (reason: string): Recorded => unpushed(commit, `${rejected}; then ${reason}`)
  if ((await live(["fetch", "--quiet", "origin", "main"])).exitCode !== 0) return keep("git could not fetch origin main again")
  if ((await live(["rev-parse", "HEAD"])).stdout.trim() !== commit) return keep("the live checkout's main moved past the fix")
  if ((await live(["reset", "--quiet", "--soft", "HEAD~1"])).exitCode !== 0) return keep("git could not set the commit aside to take origin's")
  const merged = await live(["merge", "--ff-only", "--quiet", "FETCH_HEAD"])
  if (merged.exitCode !== 0) {
    await live(["reset", "--quiet", "--soft", commit])
    return keep(`origin main moved in a way the live checkout cannot take without touching Brian's changes: ${tailOf(merged)}`)
  }
  const again = await commitPath(live, path, change)
  if (again.exitCode !== 0) return unpushed(null, `${rejected}; then git could not commit ${path} again on origin's main: ${tailOf(again)}`)
  const head = (await live(["rev-parse", "HEAD"])).stdout.trim()
  const pushed = await pushOnto(live, (await live(["rev-parse", "FETCH_HEAD"])).stdout.trim(), head)
  if ("kind" in pushed) return pushed
  return pushed.exitCode === 0 ? { kind: "pushed", commit: head } : unpushed(head, `git push refused twice: ${tailOf(pushed)}`)
}

const recordInSetup = async (live: Git, path: string, change: StationChangeMessage, parent: string): Promise<Recorded> => {
  const added = await live(["add", "-A", "--", path])
  if (added.exitCode !== 0) return unpushed(null, `git add refused: ${tailOf(added)}`)
  const committed = await commitPath(live, path, change)
  if (committed.exitCode !== 0) return unpushed(null, `git commit refused: ${tailOf(committed)}`)
  const commit = (await live(["rev-parse", "HEAD"])).stdout.trim()
  const pushed = await pushOnto(live, parent, commit)
  if ("kind" in pushed) return pushed
  if (pushed.exitCode === 0) return { kind: "pushed", commit }
  return pushedAfterOriginMoved(live, path, change, commit, `git push refused: ${tailOf(pushed)}`)
}

export const landFixFrom = async (io: LandingIo, setup: Setup, fix: Fix, clone: string, change: StationChangeMessage): Promise<Landing> => {
  const root = join(clone, setup.root)
  const target = join(setup.stations, fix.destinationName)
  const live = gitIn(io, join(setup.checkout, setup.root))
  await liveIsMain(live, target)
  const based = await cloneOnMain(gitIn(io, root), target)
  const tested = await io.run(["bun", "test", target], { cwd: root, timeoutMs: TEST_TIMEOUT_MS, source: "upkeep.fix-tests" })
  if (tested.exitCode !== 0) throw new Error(`bun test ${target} failed in your clone, so nothing landed:\n${tailOf(tested)}`)
  const parent = await liveAtOrigin(live, target)
  await liveIsMain(live, target)
  if (await treeOf(live, parent, target) !== based) originChanged(target)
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
  const recorded = await recordInSetup(live, target, change, parent)
  return { at: io.now(), summary: change.subject, sourceDigest: receipt.sourceDigest, fingerprint: receipt.activation.fingerprint, recorded }
}
