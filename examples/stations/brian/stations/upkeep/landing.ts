import { join } from "node:path"
import type { StationChangeMessage, StationLoadInput, StationLoadReceipt } from "tend"

import { currentBranch } from "./lib/git-branch"
import { runChecked, type ManagedCommandResult, type ManagedCommandRunner } from "./lib/managed-command"
import { messageOf } from "./lib/errors"
import { causeOf, clip, clipEnd, goalTitle } from "./lib/text"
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
const SUBJECT = 72
const TEST_OUTPUT_TAIL = 4_000

const outputOf = (result: ManagedCommandResult): string => causeOf(`${result.stdout}${result.stderr}`)
const testTailOf = (result: ManagedCommandResult): string => clipEnd(`${result.stdout}${result.stderr}`.trim(), TEST_OUTPUT_TAIL)

export const changeOf = (fix: Fix, summary: string, callsign: string): StationChangeMessage => {
  return {
    subject: clip(goalTitle(summary).trim(), SUBJECT),
    body: `Upkeep fixer ${fix.id} (${callsign}) for ${fix.title} on ${fix.machine}, which failed with ${fix.failure.kind}: ${fix.failure.detail}\n\n${summary}`.slice(0, 4096),
  }
}

type Checkout = ManagedCommandRunner & { cwd: string }

const checkoutAt = (io: LandingIo, cwd: string): Checkout =>
  ({ cwd, run: (argv) => io.run(argv, { cwd, timeoutMs: GIT_TIMEOUT_MS, source: "upkeep.fix-record" }) })

const git = (checkout: Checkout, args: readonly string[]): Promise<ManagedCommandResult> => checkout.run(["git", ...args])

const refused = (reason: string): never => { throw new Error(`${reason} Nothing landed.`) }

const checked = (checkout: Checkout, args: readonly string[], what: string): Promise<string> =>
  runChecked(checkout, ["git", ...args]).then((stdout) => stdout.trim(), (error: unknown) => refused(`${what}: ${messageOf(error)}`))

const changesTo = async (checkout: Checkout, from: string, to: string, path: string, what: string): Promise<boolean> => {
  const result = await git(checkout, ["diff", "--quiet", from, to, "--", path])
  if (result.exitCode > 1) refused(`${what}: ${outputOf(result)}`)
  return result.exitCode === 1
}

const liveIsMain = async (live: Checkout, path: string): Promise<void> => {
  const branch = await currentBranch(live, live.cwd).catch((error: unknown) => refused(`git could not read the live checkout's branch: ${messageOf(error)}`))
  if (branch !== "main") refused(`The live checkout is on ${branch ?? "no branch"}, not main; Brian lands ${path} there by hand.`)
  for (const held of [path, "lib"]) {
    const dirty = await checked(live, ["status", "--porcelain", "--untracked-files=all", "--", held], `git could not read ${held} in the live checkout`)
    if (dirty !== "") refused(`${held} holds changes nobody committed in the live checkout (${dirty.split("\n").map((line) => line.slice(3)).join(", ")}); Upkeep lands nothing over them. Call cannotFix and name them for Brian.`)
  }
}

const originChanged = (path: string): never =>
  refused(`Origin main changed ${path} since your clone's base, so your source would undo that change. Rebase your branch onto origin/main, run the tests again, and call landFix again.`)

const treeOf = (checkout: Checkout, rev: string, path: string): Promise<string> =>
  checked(checkout, ["rev-parse", `${rev}:./${path}`], `git could not read ${path} at ${rev}`)

const BRIANS_COMMITS = "commit(s) origin does not; Upkeep pushes none of Brian's own."

const liveAtOrigin = async (live: Checkout, path: string): Promise<string> => {
  await checked(live, ["fetch", "--quiet", "origin", "main"], "git could not fetch ai-sharing main into the live checkout")
  const [ahead = "0", behind = "0"] = (await checked(live, ["rev-list", "--left-right", "--count", "HEAD...FETCH_HEAD"], "git could not compare the live checkout with origin")).split(/\s+/)
  if (ahead !== "0") refused(`The live checkout's main holds ${ahead} ${BRIANS_COMMITS} Call cannotFix and say so.`)
  if (behind !== "0") await checked(live, ["merge", "--ff-only", "--quiet", "FETCH_HEAD"], `git could not bring the live checkout up to origin main without touching Brian's own changes, so ${path} is not landed over an old main`)
  return checked(live, ["rev-parse", "HEAD"], "git could not read the live checkout's main")
}

const cloneOnMain = async (clone: Checkout, path: string): Promise<string> => {
  await checked(clone, ["fetch", "--quiet", "origin", "main"], "git could not fetch ai-sharing main into your clone")
  const base = await checked(clone, ["merge-base", "HEAD", "FETCH_HEAD"], "git found no common base between your clone and origin main")
  if (await changesTo(clone, base, "FETCH_HEAD", path, "git could not compare your clone's base with origin main")) originChanged(path)
  return treeOf(clone, base, path)
}

const unpushed = (commit: string | null, reason: string): Recorded => ({ kind: "unpushed", commit, reason })

const commitPath = (live: Checkout, path: string, change: StationChangeMessage): Promise<ManagedCommandResult> =>
  git(live, ["commit", "--quiet", "-m", change.subject, "-m", change.body ?? "", "--", path])

const pushOnto = async (live: Checkout, parent: string, commit: string): Promise<ManagedCommandResult | Recorded> => {
  if ((await git(live, ["rev-parse", `${commit}~1`])).stdout.trim() !== parent) return unpushed(commit, `The live checkout's main gained ${BRIANS_COMMITS}`)
  return git(live, ["push", "--quiet", "origin", `${commit}:refs/heads/main`])
}

const pushedAfterOriginMoved = async (live: Checkout, path: string, change: StationChangeMessage, commit: string, rejected: string): Promise<Recorded> => {
  const keep = (reason: string): Recorded => unpushed(commit, `${rejected}; then ${reason}`)
  if ((await git(live, ["fetch", "--quiet", "origin", "main"])).exitCode !== 0) return keep("git could not fetch origin main again")
  if ((await git(live, ["rev-parse", "HEAD"])).stdout.trim() !== commit) return keep("the live checkout's main moved past the fix")
  if ((await git(live, ["reset", "--quiet", "--soft", "HEAD~1"])).exitCode !== 0) return keep("git could not set the commit aside to take origin's")
  const merged = await git(live, ["merge", "--ff-only", "--quiet", "FETCH_HEAD"])
  if (merged.exitCode !== 0) {
    await git(live, ["reset", "--quiet", "--soft", commit])
    return keep(`origin main moved in a way the live checkout cannot take without touching Brian's changes: ${outputOf(merged)}`)
  }
  const again = await commitPath(live, path, change)
  if (again.exitCode !== 0) return unpushed(null, `${rejected}; then git could not commit ${path} again on origin's main: ${outputOf(again)}`)
  const head = (await git(live, ["rev-parse", "HEAD"])).stdout.trim()
  const pushed = await pushOnto(live, (await git(live, ["rev-parse", "FETCH_HEAD"])).stdout.trim(), head)
  if ("kind" in pushed) return pushed
  return pushed.exitCode === 0 ? { kind: "pushed", commit: head } : unpushed(head, `git push refused twice: ${outputOf(pushed)}`)
}

const recordInSetup = async (live: Checkout, path: string, change: StationChangeMessage, parent: string): Promise<Recorded> => {
  const added = await git(live, ["add", "-A", "--", path])
  if (added.exitCode !== 0) return unpushed(null, `git add refused: ${outputOf(added)}`)
  const committed = await commitPath(live, path, change)
  if (committed.exitCode !== 0) return unpushed(null, `git commit refused: ${outputOf(committed)}`)
  const commit = (await git(live, ["rev-parse", "HEAD"])).stdout.trim()
  const pushed = await pushOnto(live, parent, commit)
  if ("kind" in pushed) return pushed
  if (pushed.exitCode === 0) return { kind: "pushed", commit }
  return pushedAfterOriginMoved(live, path, change, commit, `git push refused: ${outputOf(pushed)}`)
}

export const landFixFrom = async (io: LandingIo, setup: Setup, fix: Fix, clone: string, change: StationChangeMessage): Promise<Landing> => {
  const root = join(clone, setup.root)
  const target = join(setup.stations, fix.destinationName)
  const live = checkoutAt(io, join(setup.checkout, setup.root))
  await liveIsMain(live, target)
  const based = await cloneOnMain(checkoutAt(io, root), target)
  const tested = await io.run(["bun", "test", target], { cwd: root, timeoutMs: TEST_TIMEOUT_MS, source: "upkeep.fix-tests" })
  if (tested.exitCode !== 0) throw new Error(`bun test ${target} failed in your clone, so nothing landed:\n${testTailOf(tested)}`)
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
    throw new Error(`Tend refused the landing: ${messageOf(error)} When the station's source moved since you started, take the new source into your clone, re-apply your change, and call landFix again.`)
  })
  const recorded = await recordInSetup(live, target, change, parent)
  return { at: io.now(), summary: change.subject, sourceDigest: receipt.sourceDigest, fingerprint: receipt.activation.fingerprint, recorded }
}
