import { appendFileSync, readFileSync, writeFileSync } from "node:fs"
import { z } from "zod"
import { PINS, pinnedIn, releaseTag, repinned } from "../../apps/channel/src/pins"
import { realClock } from "../../packages/world/src/real-clock"
import { sleep } from "../../packages/world/src/index"
import { mobileCode, nextVersion } from "./upgrade"

export type Ran = { readonly code: number; readonly stdout: string; readonly stderr: string }
export type Run = (argv: readonly string[]) => Promise<Ran>
export type Files = { readonly read: (path: string) => string; readonly write: (path: string, text: string) => void }
export type Clock = { readonly now: () => number; readonly pause: (ms: number) => Promise<void> }
export type Report = { readonly summary: (markdown: string) => void; readonly output: (key: string, value: string) => void }
export type Io = { readonly run: Run; readonly files: Files; readonly clock: Clock; readonly report: Report }
export type Setup = { readonly distribution: string; readonly author: { readonly name: string; readonly email: string } }
export type Attempt = "first" | "retry"
export type Phase = "bump" | "land" | "watch"
export type Cut = { readonly version: string; readonly branch: string; readonly main: string; readonly head: string; readonly run: string }
export type Tagged = { readonly version: string; readonly sha: string }
type Stopped = { readonly kind: "stopped"; readonly why: string }
type Failed = { readonly kind: "failed"; readonly why: string }
export type Bumped = Stopped | Failed | ({ readonly kind: "gating"; readonly overrode: readonly string[] } & Cut)
export type Landed = Stopped | Failed | ({ readonly kind: "tagged" } & Tagged)
export type Watched = { readonly kind: "released"; readonly url: string } | Failed
type Enforcement = "active" | "disabled"

export const BUDGET_MINUTES: { readonly [P in Phase]: number } = { bump: 40, land: 330, watch: 330 }

const UPDATE = "update.yml"
const CI = "ci.yml"
const RELEASED = "apps/daemon/src/launched-with/released.json"
const FLAKY = ["iPhone · in-place upgrade", "iPad · in-place upgrade"]
const FOLLOWS_FLAKY = ["Upgrade gate"]
const RERUNS = 2
const MINUTE = 60_000
const POLL = MINUTE
const RUN_APPEARS = 30 * MINUTE
const STABLE_TAG = /^v\d+\.\d+\.\d+$/
const MOVED = "main moved during the cut; the next run cuts again"
const RECUT = "run Cut a release by hand with retry to re-cut on top of main"
export const HOLD = "Release cut holds main"
export const TIP_CHECKED = "Verify source and sign eligible phones / protections"
const RULESETS = "repos/{owner}/{repo}/rulesets"
const UNLOCK_TRIES = 3
const UNLOCK_PAUSE = 20_000

const subject = (version: string): string => `Release Tend ${version} and record what its Tendies read`
const branchOf = (version: string): string => `codex/public/release-${version}`
const later = (one: string, other: string): string => (mobileCode(one) >= mobileCode(other) ? one : other)

const succeeded = async (io: Io, argv: readonly string[]): Promise<string> => {
  const ran = await io.run(argv)
  if (ran.code !== 0) throw new Error(`${argv.join(" ")} failed: ${ran.stderr.trim()}`)
  return ran.stdout
}

const must = async (io: Io, argv: readonly string[]): Promise<string> => (await succeeded(io, argv)).trim()

const deadline = (io: Io, phase: Phase): number => io.clock.now() + BUDGET_MINUTES[phase] * MINUTE

const until = async <T>(clock: Clock, ends: number, look: () => Promise<T | null>): Promise<T | null> => {
  for (;;) {
    const seen = await look()
    if (seen !== null) return seen
    if (clock.now() >= ends) return null
    await clock.pause(POLL)
  }
}

const late = (phase: Phase, pending: string, after: string): Failed =>
  ({ kind: "failed", why: `Out of time: the ${phase} job's ${BUDGET_MINUTES[phase]}-minute budget ran out while ${pending}. ${after}` })

const as = (git: Setup["author"]): string[] => ["-c", `user.name=${git.name}`, "-c", `user.email=${git.email}`]

const listed = z.array(z.object({ databaseId: z.number(), url: z.string() }))
const states = z.array(z.object({ status: z.string(), url: z.string() }))
const job = z.object({ name: z.string(), conclusion: z.string(), url: z.string() })
const viewed = z.object({ attempt: z.number(), status: z.string(), conclusion: z.string(), url: z.string(), jobs: z.array(job) })
type Job = z.infer<typeof job>
type Found = { readonly id: string; readonly url: string }
type Gate = { readonly kind: "passed"; readonly url: string } | { readonly kind: "failed"; readonly url: string; readonly jobs: readonly Job[] } | { readonly kind: "late" }

const found = async (io: Io, ends: number, workflow: string, filter: readonly string[]): Promise<Found | null> =>
  until(io.clock, Math.min(ends, io.clock.now() + RUN_APPEARS), async () => {
    const [first] = listed.parse(JSON.parse(await must(io, ["gh", "run", "list", "--workflow", workflow, ...filter, "--json", "databaseId,url", "--limit", "1"])))
    return first === undefined ? null : { id: String(first.databaseId), url: first.url }
  })

const failedJobs = (jobs: readonly Job[]): Job[] => jobs.filter((one) => !["success", "skipped", "neutral"].includes(one.conclusion))
const flakyOnly = (failed: readonly Job[]): boolean =>
  failed.some((one) => FLAKY.includes(one.name)) && failed.every((one) => FLAKY.includes(one.name) || FOLLOWS_FLAKY.includes(one.name))

const unwatched = async (): Promise<void> => {}

const gated = async (io: Io, ends: number, id: string, watching: (jobs: readonly Job[]) => Promise<void>): Promise<Gate> => {
  for (let attempt = 1; ; attempt += 1) {
    const seen = await until(io.clock, ends, async () => {
      const one = viewed.parse(JSON.parse(await must(io, ["gh", "run", "view", id, "--json", "attempt,status,conclusion,url,jobs"])))
      await watching(one.jobs)
      return one.attempt >= attempt && one.status === "completed" ? one : null
    })
    if (seen === null) return { kind: "late" }
    if (seen.conclusion === "success") return { kind: "passed", url: seen.url }
    const failed = failedJobs(seen.jobs)
    if (attempt > RERUNS || !flakyOnly(failed)) return { kind: "failed", url: seen.url, jobs: failed }
    await must(io, ["gh", "run", "rerun", id, "--failed"])
  }
}

const rulesets = z.array(z.object({ id: z.number(), name: z.string(), enforcement: z.string() }))

const administered = async (io: Io, argv: readonly string[]): Promise<string> => {
  const ran = await io.run(argv)
  if (ran.code === 0) return ran.stdout
  if (ran.stderr.includes("HTTP 403")) throw new Error(`${argv.join(" ")} was refused with HTTP 403: give RELEASE_TOKEN the fine-grained permission Administration: Read and write on this repository, so the cut can hold main.`)
  throw new Error(`${argv.join(" ")} failed: ${ran.stderr.trim()}`)
}

const holdOf = async (io: Io): Promise<{ readonly id: number; readonly enforcement: string }> => {
  const hold = rulesets.parse(JSON.parse(await administered(io, ["gh", "api", `${RULESETS}?per_page=100`]))).find((one) => one.name === HOLD)
  if (hold === undefined) throw new Error(`No ruleset named "${HOLD}", so the cut cannot hold main. Create it once as docs/releasing.md shows under Configure GitHub once.`)
  return hold
}

const enforce = async (io: Io, id: number, enforcement: Enforcement): Promise<void> => {
  await administered(io, ["gh", "api", "-X", "PUT", `${RULESETS}/${id}`, "-f", `enforcement=${enforcement}`])
}

export const unlock = async (io: Io): Promise<void> => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await enforce(io, (await holdOf(io)).id, "disabled")
    } catch (error) {
      if (attempt >= UNLOCK_TRIES) throw error
      await io.clock.pause(UNLOCK_PAUSE)
    }
  }
}

const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error))

const unlockedAfter = async (io: Io, error: unknown): Promise<never> => {
  try {
    await unlock(io)
  } catch (failed) {
    throw new Error(`${reason(error)}\n\nMain is still held: letting it move again failed too: ${reason(failed)}`)
  }
  throw error
}

const unlockedUnless = async <R extends { readonly kind: string }>(io: Io, keeps: R["kind"], work: () => Promise<R>): Promise<R> => {
  const result = await work().catch((error: unknown) => unlockedAfter(io, error))
  if (result.kind !== keeps) await unlock(io)
  return result
}

const jobLines = (jobs: readonly Job[]): string =>
  jobs.length === 0 ? "No job failed by name; open the run." : jobs.map((one) => `- [${one.name}](${one.url})`).join("\n")

const mainNow = async (io: Io): Promise<string> => (await must(io, ["git", "ls-remote", "origin", "refs/heads/main"])).split("\t")[0]!

const pinnedOnMain = (io: Io): string => {
  const pins = PINS.map((pin) => pinnedIn(pin, io.files.read(pin.path)))
  const [first] = pins
  if (first === null || first === undefined || pins.some((one) => one !== first) || !STABLE_TAG.test(`v${first}`)) throw new Error(`main's version pins disagree or are not major.minor.patch: ${pins.join(", ")}`)
  return first
}

const decided = async (io: Io, setup: Setup, attempt: Attempt): Promise<Bumped> => {
  const ends = deadline(io, "bump")
  await must(io, ["git", "fetch", "--tags", "origin", "main"])
  const main = await must(io, ["git", "rev-parse", "refs/remotes/origin/main"])
  const published = await must(io, ["gh", "release", "view", "--repo", setup.distribution, "--json", "tagName", "--jq", ".tagName"])
  if (!STABLE_TAG.test(published)) throw new Error(`the latest release ${published} is not a stable version tag`)
  if ((await must(io, ["git", "rev-list", "--count", `refs/tags/${published}..${main}`])) === "0") return { kind: "stopped", why: `nothing new since ${published}` }
  const running = states.parse(JSON.parse(await must(io, ["gh", "run", "list", "--workflow", UPDATE, "--event", "workflow_run", "--json", "status,url", "--limit", "20"]))).find((one) => one.status !== "completed")
  if (running !== undefined) return { kind: "stopped", why: `a release is still running at ${running.url}; the next run cuts once it ends` }
  const tags = (await must(io, ["git", "tag", "--list", "v*"])).split("\n").filter((one) => STABLE_TAG.test(one)).map((one) => one.slice(1))
  const highest = tags.reduce(later, published.slice(1))
  await must(io, ["git", "checkout", "--quiet", "--detach", main])
  const pinned = pinnedOnMain(io)
  const version = nextVersion(later(highest, pinned))
  const overrode: string[] = []
  const spent = mobileCode(highest) > mobileCode(published.slice(1))
  const untagged = mobileCode(pinned) > mobileCode(highest)
  if (attempt === "retry" && spent) overrode.push(`the spent tag ${releaseTag(highest)}, above the latest published release ${published}`)
  if (attempt === "retry" && untagged) overrode.push(`main's untagged pin ${pinned}`)
  if (attempt === "first" && spent) return { kind: "failed", why: `${releaseTag(highest)} is above the latest published release ${published}: its release never published, so that tag is spent. A person must look at its run, any draft release and any TestFlight build, then run Cut a release by hand with retry to cut ${version}.` }
  if (attempt === "first" && untagged) return { kind: "failed", why: `main pins ${pinned} with no ${releaseTag(pinned)} tag: an earlier cut landed it untagged. A person must look, then ${RECUT} as ${version}; its rehearsal tests that tree before any tag.` }
  const branch = branchOf(version)
  const tried = (await must(io, ["git", "ls-remote", "--heads", "origin", `refs/heads/${branch}`])).split("\t")[0]!
  if (tried !== "") {
    await must(io, ["git", "fetch", "origin", `refs/heads/${branch}`])
    const parent = await must(io, ["git", "rev-parse", `${tried}^`])
    if (parent === main && attempt === "first") return { kind: "failed", why: `${branch} was already tried on main ${main} and did not land. A person must look at its run, then run Cut a release by hand with retry to delete it and cut again.` }
    if (parent === main) overrode.push(`the release branch ${branch} already tried on main ${main}, now deleted`)
    await must(io, ["git", "push", "origin", "--delete", branch])
  }
  await must(io, ["git", "checkout", "-B", branch, main])
  for (const pin of PINS) {
    const text = repinned(pin, io.files.read(pin.path), version)
    if (text === null) throw new Error(`no version pin in ${pin.path}`)
    io.files.write(pin.path, text)
  }
  io.files.write(RELEASED, await succeeded(io, ["bun", "tooling/guidance.ts", "released", version]))
  await must(io, ["git", "add", "--", ...PINS.map((pin) => pin.path), RELEASED])
  await must(io, ["git", ...as(setup.author), "commit", "--quiet", "-m", subject(version)])
  const head = await must(io, ["git", "rev-parse", "HEAD"])
  await must(io, ["git", "push", "origin", `HEAD:refs/heads/${branch}`])
  await must(io, ["gh", "workflow", "run", UPDATE, "--ref", branch])
  const run = await found(io, ends, UPDATE, ["--branch", branch, "--commit", head, "--event", "workflow_dispatch"])
  if (run === null) return late("bump", `waiting for the ${UPDATE} rehearsal to start on ${branch}`, `The branch stays; ${RECUT}.`)
  return { kind: "gating", overrode, version, branch, main, head, run: run.id }
}

const titled = (result: Stopped | Failed): string => `## ${result.kind === "stopped" ? "No release cut" : "Release cut failed"}\n\n${result.why}`

const locked = async (io: Io, setup: Setup, attempt: Attempt): Promise<Bumped> => {
  const hold = await holdOf(io)
  if (hold.enforcement === "active") {
    io.report.output("lock", "held")
    return { kind: "failed", why: `The ruleset "${HOLD}" already holds main, and no other cut runs now, so a cut that died left it on or a person holds main on purpose. Once no cut is running and main may move, clear it with \`gh api -X PUT ${RULESETS}/${hold.id} -f enforcement=disabled\`, then run Cut a release again.` }
  }
  io.report.output("lock", "taken")
  await enforce(io, hold.id, "active")
  return unlockedUnless(io, "gating", () => decided(io, setup, attempt))
}

export const bump = async (io: Io, setup: Setup, attempt: Attempt): Promise<Bumped> => {
  const result = await locked(io, setup, attempt)
  io.report.output("state", result.kind)
  if (result.kind !== "gating") {
    io.report.summary(titled(result))
    return result
  }
  const { kind, overrode, ...cut } = result
  for (const [key, value] of Object.entries(cut)) io.report.output(key, value)
  const overrides = attempt === "first" ? "" : `\n\nThis retry overrode${overrode.length === 0 ? " nothing." : `:\n\n${overrode.map((one) => `- ${one}`).join("\n")}`}`
  io.report.summary(`## Cutting Tend ${cut.version}\n\nRehearsing ${cut.branch} (${cut.head}) on main ${cut.main}.${overrides}`)
  return result
}

const landed = async (io: Io, setup: Setup, cut: Cut): Promise<Landed> => {
  const ends = deadline(io, "land")
  const kept = `Nothing was released. The branch stays for inspection; run Cut a release by hand with retry to cut again on the same main.`
  const gate = await gated(io, ends, cut.run, unwatched)
  if (gate.kind === "late") return late("land", `the rehearsal of ${cut.branch} was still running`, kept)
  if (gate.kind === "failed") return { kind: "failed", why: `The rehearsal of ${cut.branch} failed: ${gate.url}\n\n${jobLines(gate.jobs)}\n\n${kept}` }
  if ((await mainNow(io)) !== cut.main) return { kind: "stopped", why: MOVED }
  const url = await must(io, ["gh", "pr", "create", "--base", "main", "--head", cut.branch, "--title", subject(cut.version), "--body", `The cut release workflow pinned Tend ${cut.version} on main ${cut.main}, and its rehearsal passed: ${gate.url}`])
  const pr = url.split("/").at(-1)!
  const unmerged = `Nothing was merged or released; the pull request ${url} stays open, and ${RECUT}.`
  const ci = await found(io, ends, CI, ["--commit", cut.head, "--event", "pull_request"])
  if (ci === null) return late("land", `waiting for CI to start on ${url}`, unmerged)
  const checked = await gated(io, ends, ci.id, unwatched)
  if (checked.kind === "late") return late("land", `CI was still running on ${url}`, unmerged)
  if (checked.kind === "failed") return { kind: "failed", why: `CI failed on ${url}: ${checked.url}\n\n${jobLines(checked.jobs)}\n\n${unmerged}` }
  if ((await mainNow(io)) !== cut.main) return { kind: "stopped", why: MOVED }
  const hold = await holdOf(io)
  await enforce(io, hold.id, "disabled")
  const merge = await io.run(["gh", "pr", "merge", pr, "--rebase", "--match-head-commit", cut.head])
  await enforce(io, hold.id, "active")
  if (merge.code !== 0) {
    if ((await mainNow(io)) !== cut.main) return { kind: "stopped", why: `main moved while ${url} merged, so the merge was refused and nothing landed; the next run re-cuts` }
    throw new Error(`gh pr merge ${pr} failed: ${merge.stderr.trim()}`)
  }
  await must(io, ["git", "fetch", "origin", "main"])
  const sha = await must(io, ["gh", "pr", "view", pr, "--json", "mergeCommit", "--jq", ".mergeCommit.oid"])
  const untagged = `Nothing was tagged or released; main now pins ${cut.version} untagged, so ${RECUT}.`
  const [mergedTree, headTree] = (await must(io, ["git", "rev-parse", `${sha}^{tree}`, `${cut.head}^{tree}`])).split("\n")
  if (mergedTree !== headTree) return { kind: "failed", why: `${url} merged as ${sha}, which does not hold the tree tested at ${cut.head}, as main moved during the merge. ${untagged}` }
  const tip = await mainNow(io)
  if (tip !== sha) return { kind: "failed", why: `${url} merged as ${sha}, but main moved on to ${tip} before the tag, and the trusted release requires its tag on main's tip. No tag was pushed. ${untagged}` }
  const tag = releaseTag(cut.version)
  await must(io, ["git", ...as(setup.author), "tag", "-a", tag, sha, "-m", `Tend ${cut.version}`])
  const pushed = await io.run(["git", "push", "origin", `refs/tags/${tag}`])
  if (pushed.code !== 0) return { kind: "failed", why: `${url} merged as ${sha}, but pushing ${tag} failed: ${pushed.stderr.trim()}. ${untagged}` }
  return { kind: "tagged", version: cut.version, sha }
}

export const land = async (io: Io, setup: Setup, cut: Cut): Promise<Landed> => {
  const result = await unlockedUnless(io, "tagged", () => landed(io, setup, cut))
  io.report.output("state", result.kind)
  if (result.kind !== "tagged") {
    io.report.summary(titled(result))
    return result
  }
  io.report.output("version", result.version)
  io.report.output("sha", result.sha)
  io.report.summary(`## Tagged ${releaseTag(result.version)}\n\n${result.sha} on main holds the tested tree; the trusted release run starts from the tag.`)
  return result
}

const watched = async (io: Io, setup: Setup, tagged: Tagged, free: () => Promise<void>): Promise<Watched> => {
  const ends = deadline(io, "watch")
  const tag = releaseTag(tagged.version)
  const spent = `The tag ${tag} is spent and is never reused. The next cut stops until a person looks at the run, any draft release and any TestFlight build, then runs Cut a release by hand with retry.`
  const run = await found(io, ends, UPDATE, ["--event", "workflow_run", "--commit", tagged.sha])
  if (run === null) return { kind: "failed", why: `No trusted ${UPDATE} run started for ${tag} at ${tagged.sha}. ${spent}` }
  const gate = await gated(io, ends, run.id, async (jobs) => {
    if (jobs.some((one) => one.name === TIP_CHECKED && one.conclusion === "success")) await free()
  })
  if (gate.kind === "late") return late("watch", `the trusted release run ${run.url} was still running`, `It may still publish; follow it there. If it fails, ${spent}`)
  if (gate.kind === "failed") return { kind: "failed", why: `The trusted release run for ${tag} failed: ${gate.url}\n\n${jobLines(gate.jobs)}\n\n${spent}` }
  return { kind: "released", url: await must(io, ["gh", "release", "view", tag, "--repo", setup.distribution, "--json", "url", "--jq", ".url"]) }
}

export const watch = async (io: Io, setup: Setup, tagged: Tagged): Promise<Watched> => {
  let holding = true
  const free = async (): Promise<void> => {
    if (!holding) return
    holding = false
    await unlock(io)
  }
  const result = await watched(io, setup, tagged, free).catch(async (error: unknown) => {
    if (!holding) throw error
    holding = false
    return unlockedAfter(io, error)
  })
  await free()
  io.report.summary(result.kind === "released" ? `## Released Tend ${tagged.version}\n\n${result.url}` : `## Release of Tend ${tagged.version} failed\n\n${result.why}`)
  return result
}

const real = (): Io => ({
  run: async (argv) => {
    const child = Bun.spawn([...argv], { stdin: "ignore", stdout: "pipe", stderr: "pipe" })
    const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
    return { code, stdout, stderr }
  },
  files: { read: (path) => readFileSync(path, "utf8"), write: (path, text) => { writeFileSync(path, text) } },
  clock: { now: () => realClock.now(), pause: (ms) => sleep(realClock, ms, null) },
  report: {
    summary: (markdown) => { appendFileSync(needed("GITHUB_STEP_SUMMARY"), `${markdown}\n`) },
    output: (key, value) => { appendFileSync(needed("GITHUB_OUTPUT"), `${key}=${value}\n`) },
  },
})

const needed = (name: string): string => {
  const value = process.env[name]
  if (value === undefined || value === "") throw new Error(`Missing ${name}`)
  return value
}

const AUTHOR = /^(.+) <([^<>\s]+@[^<>\s]+)>$/

const setupOf = (): Setup => {
  const author = AUTHOR.exec(needed("RELEASE_AUTHOR"))
  if (author === null) throw new Error("RELEASE_AUTHOR must read Name <email>")
  return { distribution: needed("DISTRIBUTION"), author: { name: author[1]!, email: author[2]! } }
}

const attemptOf = (retry: string): Attempt => {
  if (retry === "true") return "retry"
  if (retry === "false") return "first"
  throw new Error("RETRY must be true or false")
}

const verbs = {
  bump: async (io: Io) => (await bump(io, setupOf(), attemptOf(needed("RETRY")))).kind !== "failed",
  land: async (io: Io) => (await land(io, setupOf(), { version: needed("VERSION"), branch: needed("BRANCH"), main: needed("MAIN"), head: needed("HEAD_SHA"), run: needed("RUN") })).kind !== "failed",
  watch: async (io: Io) => (await watch(io, setupOf(), { version: needed("VERSION"), sha: needed("SHA") })).kind === "released",
  unlock: async (io: Io) => {
    await unlock(io)
    return true
  },
}

if (import.meta.main) {
  const verb = process.argv[2]
  if (verb !== "bump" && verb !== "land" && verb !== "watch" && verb !== "unlock") throw new Error("Expected bump, land, watch or unlock")
  const io = real()
  const passed = await verbs[verb](io).catch((error: unknown) => {
    const why = error instanceof Error ? error.message : String(error)
    io.report.summary(`## Release cut refused\n\n${why}\n\nNothing was released.`)
    process.stderr.write(`${why}\n`)
    return false
  })
  process.exit(passed ? 0 : 1)
}
