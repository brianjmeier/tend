import { appendFileSync, readFileSync, writeFileSync } from "node:fs"
import { z } from "zod"
import { PINS, pinnedIn, releaseTag, repinned } from "../../apps/channel/src/pins"
import { realClock } from "../../packages/world/src/real-clock"
import { sleep } from "../../packages/world/src/index"
import { followingPatch, mobileCode } from "./upgrade"

export type Ran = { readonly code: number; readonly stdout: string; readonly stderr: string }
export type Run = (argv: readonly string[]) => Promise<Ran>
export type Files = { readonly read: (path: string) => string; readonly write: (path: string, text: string) => void }
export type Clock = { readonly now: () => number; readonly pause: (ms: number) => Promise<void> }
export type Report = { readonly summary: (markdown: string) => void; readonly output: (key: string, value: string) => void }
export type Io = { readonly run: Run; readonly files: Files; readonly clock: Clock; readonly report: Report }
export type Setup = { readonly distribution: string; readonly author: { readonly name: string; readonly email: string } }
export type Attempt = "first" | "retry"
export type Cut = { readonly version: string; readonly branch: string; readonly main: string; readonly head: string; readonly run: string }
export type Tagged = { readonly version: string; readonly sha: string }
export type Bumped = { readonly kind: "stopped"; readonly why: string } | ({ readonly kind: "gating" } & Cut)
export type Landed = { readonly kind: "stopped"; readonly why: string } | { readonly kind: "failed"; readonly why: string } | ({ readonly kind: "tagged" } & Tagged)
export type Watched = { readonly kind: "released"; readonly url: string } | { readonly kind: "failed"; readonly why: string }

const WORKFLOW = "update.yml"
const RELEASED = "apps/daemon/src/launched-with/released.json"
const FLAKY = ["iPhone · in-place upgrade", "iPad · in-place upgrade"]
const FOLLOWS_FLAKY = ["Upgrade gate"]
const RERUNS = 2
const MINUTE = 60_000
const RUN_POLL = MINUTE
const RUN_APPEARS = 30 * MINUTE
const RUN_ENDS = 330 * MINUTE
const CHECKS_POLL = MINUTE / 2
const CHECKS_END = 120 * MINUTE
const STABLE_TAG = /^v\d+\.\d+\.\d+$/
const MOVED = "main moved during the cut; the next run cuts again"

const subject = (version: string): string => `Release Tend ${version} and record what its Tendies read`
const branchOf = (version: string): string => `codex/public/release-${version}`

const succeeded = async (io: Io, argv: readonly string[]): Promise<string> => {
  const ran = await io.run(argv)
  if (ran.code !== 0) throw new Error(`${argv.join(" ")} failed: ${ran.stderr.trim()}`)
  return ran.stdout
}

const must = async (io: Io, argv: readonly string[]): Promise<string> => (await succeeded(io, argv)).trim()

const until = async <T>(clock: Clock, everyMs: number, forMs: number, look: () => Promise<T | null>): Promise<T | null> => {
  const ends = clock.now() + forMs
  for (;;) {
    const seen = await look()
    if (seen !== null) return seen
    if (clock.now() >= ends) return null
    await clock.pause(everyMs)
  }
}

const as = (git: Setup["author"]): string[] => ["-c", `user.name=${git.name}`, "-c", `user.email=${git.email}`]

const listed = z.array(z.object({ databaseId: z.number(), url: z.string() }))
const job = z.object({ name: z.string(), conclusion: z.string(), url: z.string() })
const viewed = z.object({ attempt: z.number(), status: z.string(), conclusion: z.string(), url: z.string(), jobs: z.array(job) })
const checked = z.array(z.object({ name: z.string(), bucket: z.string(), link: z.string() }))
type Job = z.infer<typeof job>
type Gate = { readonly kind: "passed"; readonly url: string } | { readonly kind: "failed"; readonly url: string; readonly jobs: readonly Job[] }

const found = async (io: Io, filter: readonly string[]): Promise<{ readonly id: string; readonly url: string } | null> =>
  until(io.clock, RUN_POLL, RUN_APPEARS, async () => {
    const [first] = listed.parse(JSON.parse(await must(io, ["gh", "run", "list", "--workflow", WORKFLOW, ...filter, "--json", "databaseId,url", "--limit", "1"])))
    return first === undefined ? null : { id: String(first.databaseId), url: first.url }
  })

const failedJobs = (jobs: readonly Job[]): Job[] => jobs.filter((one) => !["success", "skipped", "neutral"].includes(one.conclusion))
const flakyOnly = (failed: readonly Job[]): boolean =>
  failed.some((one) => FLAKY.includes(one.name)) && failed.every((one) => FLAKY.includes(one.name) || FOLLOWS_FLAKY.includes(one.name))

const gated = async (io: Io, id: string): Promise<Gate> => {
  for (let attempt = 1; ; attempt += 1) {
    const seen = await until(io.clock, RUN_POLL, RUN_ENDS, async () => {
      const run = viewed.parse(JSON.parse(await must(io, ["gh", "run", "view", id, "--json", "attempt,status,conclusion,url,jobs"])))
      return run.attempt >= attempt && run.status === "completed" ? run : null
    })
    if (seen === null) return { kind: "failed", url: `run ${id}, which did not finish in time`, jobs: [] }
    if (seen.conclusion === "success") return { kind: "passed", url: seen.url }
    const failed = failedJobs(seen.jobs)
    if (attempt > RERUNS || !flakyOnly(failed)) return { kind: "failed", url: seen.url, jobs: failed }
    await must(io, ["gh", "run", "rerun", id, "--failed"])
  }
}

const jobLines = (jobs: readonly { readonly name: string; readonly url: string }[]): string =>
  jobs.length === 0 ? "No job failed by name; open the run." : jobs.map((one) => `- [${one.name}](${one.url})`).join("\n")

const mainNow = async (io: Io): Promise<string> => (await must(io, ["git", "ls-remote", "origin", "refs/heads/main"])).split("\t")[0]!

const decided = async (io: Io, setup: Setup, attempt: Attempt): Promise<Bumped> => {
  await must(io, ["git", "fetch", "--tags", "origin", "main"])
  const main = await must(io, ["git", "rev-parse", "refs/remotes/origin/main"])
  const published = await must(io, ["gh", "release", "view", "--repo", setup.distribution, "--json", "tagName", "--jq", ".tagName"])
  if (!STABLE_TAG.test(published)) throw new Error(`the latest release ${published} is not a stable version tag`)
  if ((await must(io, ["git", "rev-list", "--count", `refs/tags/${published}..${main}`])) === "0") return { kind: "stopped", why: `nothing new since ${published}` }
  const tags = (await must(io, ["git", "tag", "--list", "v*"])).split("\n").filter((one) => STABLE_TAG.test(one)).map((one) => one.slice(1))
  const highest = tags.reduce((top, one) => (mobileCode(one) > mobileCode(top) ? one : top), published.slice(1))
  const version = followingPatch(PINS.map(() => highest), highest)
  const branch = branchOf(version)
  const tried = (await must(io, ["git", "ls-remote", "--heads", "origin", `refs/heads/${branch}`])).split("\t")[0]!
  if (tried !== "") {
    await must(io, ["git", "fetch", "origin", `refs/heads/${branch}`])
    const parent = await must(io, ["git", "rev-parse", `${tried}^`])
    if (parent === main && attempt === "first") return { kind: "stopped", why: `${branch} was already tried on main ${main}; run Cut a release by hand with retry to delete it and cut again` }
    await must(io, ["git", "push", "origin", "--delete", branch])
  }
  await must(io, ["git", "checkout", "-B", branch, main])
  if (pinnedIn(PINS[0]!, io.files.read(PINS[0]!.path)) === version) return { kind: "stopped", why: `main already pins ${version} without a ${releaseTag(version)} tag: an earlier cut landed it, so tag main by hand as docs/releasing.md says` }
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
  await must(io, ["gh", "workflow", "run", WORKFLOW, "--ref", branch])
  const run = await found(io, ["--branch", branch, "--commit", head, "--event", "workflow_dispatch"])
  if (run === null) throw new Error(`no ${WORKFLOW} run started on ${branch}`)
  return { kind: "gating", version, branch, main, head, run: run.id }
}

export const bump = async (io: Io, setup: Setup, attempt: Attempt): Promise<Bumped> => {
  const result = await decided(io, setup, attempt)
  if (result.kind === "stopped") {
    io.report.output("state", "stopped")
    io.report.summary(`## No release cut\n\n${result.why}.`)
    return result
  }
  const { kind, ...cut } = result
  io.report.output("state", kind)
  for (const [key, value] of Object.entries(cut)) io.report.output(key, value)
  io.report.summary(`## Cutting Tend ${cut.version}\n\nRehearsing ${cut.branch} (${cut.head}) on main ${cut.main}.`)
  return result
}

const checksSettled = async (io: Io, pr: string) =>
  until(io.clock, CHECKS_POLL, CHECKS_END, async () => {
    const ran = await io.run(["gh", "pr", "checks", pr, "--json", "name,bucket,link"])
    if (ran.code !== 0 && ran.stderr.includes("no checks reported")) return null
    if (![0, 1, 8].includes(ran.code)) throw new Error(`gh pr checks ${pr} failed: ${ran.stderr.trim()}`)
    const list = checked.parse(JSON.parse(ran.stdout))
    return list.length === 0 || list.some((one) => one.bucket === "pending") ? null : list
  })

const landed = async (io: Io, setup: Setup, cut: Cut): Promise<Landed> => {
  const gate = await gated(io, cut.run)
  if (gate.kind === "failed") return { kind: "failed", why: `The rehearsal of ${cut.branch} failed: ${gate.url}\n\n${jobLines(gate.jobs)}\n\nNothing was released. The branch stays for inspection; run Cut a release by hand with retry to cut again on the same main.` }
  if ((await mainNow(io)) !== cut.main) return { kind: "stopped", why: MOVED }
  const url = await must(io, ["gh", "pr", "create", "--base", "main", "--head", cut.branch, "--title", subject(cut.version), "--body", `The cut release workflow pinned Tend ${cut.version} on main ${cut.main}, and its rehearsal passed: ${gate.url}`])
  const pr = url.split("/").at(-1)!
  const checks = await checksSettled(io, pr)
  if (checks === null) return { kind: "failed", why: `The checks on ${url} did not finish. Nothing was released.` }
  const failing = checks.filter((one) => !["pass", "skipping"].includes(one.bucket))
  if (failing.length > 0) return { kind: "failed", why: `Checks failed on ${url}:\n\n${jobLines(failing.map((one) => ({ name: one.name, url: one.link })))}\n\nNothing was released.` }
  if ((await mainNow(io)) !== cut.main) return { kind: "stopped", why: MOVED }
  await must(io, ["gh", "pr", "merge", pr, "--rebase", "--match-head-commit", cut.head])
  await must(io, ["git", "fetch", "origin", "main"])
  const sha = await must(io, ["git", "rev-parse", "refs/remotes/origin/main"])
  const [mainTree, headTree] = (await must(io, ["git", "rev-parse", `${sha}^{tree}`, `${cut.head}^{tree}`])).split("\n")
  if (mainTree !== headTree) return { kind: "failed", why: `main ${sha} does not hold the tree tested at ${cut.head}; no tag was pushed` }
  const tag = releaseTag(cut.version)
  await must(io, ["git", ...as(setup.author), "tag", "-a", tag, sha, "-m", `Tend ${cut.version}`])
  await must(io, ["git", "push", "origin", `refs/tags/${tag}`])
  return { kind: "tagged", version: cut.version, sha }
}

export const land = async (io: Io, setup: Setup, cut: Cut): Promise<Landed> => {
  const result = await landed(io, setup, cut)
  io.report.output("state", result.kind)
  if (result.kind === "tagged") {
    io.report.output("version", result.version)
    io.report.output("sha", result.sha)
    io.report.summary(`## Tagged ${releaseTag(result.version)}\n\nmain ${result.sha} holds the tested tree; the trusted release run starts from the tag.`)
  } else io.report.summary(`## ${result.kind === "stopped" ? "No release cut" : "Release cut failed"}\n\n${result.why}`)
  return result
}

const watched = async (io: Io, setup: Setup, tagged: Tagged): Promise<Watched> => {
  const tag = releaseTag(tagged.version)
  const spent = `The tag ${tag} is spent and is never reused. Check for a draft release or TestFlight upload before the next cut, which takes the next patch.`
  const run = await found(io, ["--event", "workflow_run", "--commit", tagged.sha])
  if (run === null) return { kind: "failed", why: `No trusted ${WORKFLOW} run started for ${tag} at ${tagged.sha}. ${spent}` }
  const gate = await gated(io, run.id)
  if (gate.kind === "failed") return { kind: "failed", why: `The trusted release run for ${tag} failed: ${gate.url}\n\n${jobLines(gate.jobs)}\n\n${spent}` }
  return { kind: "released", url: await must(io, ["gh", "release", "view", tag, "--repo", setup.distribution, "--json", "url", "--jq", ".url"]) }
}

export const watch = async (io: Io, setup: Setup, tagged: Tagged): Promise<Watched> => {
  const result = await watched(io, setup, tagged)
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
  bump: async (io: Io) => {
    await bump(io, setupOf(), attemptOf(needed("RETRY")))
    return true
  },
  land: async (io: Io) => (await land(io, setupOf(), { version: needed("VERSION"), branch: needed("BRANCH"), main: needed("MAIN"), head: needed("HEAD_SHA"), run: needed("RUN") })).kind !== "failed",
  watch: async (io: Io) => (await watch(io, setupOf(), { version: needed("VERSION"), sha: needed("SHA") })).kind === "released",
}

if (import.meta.main) {
  const verb = process.argv[2]
  if (verb !== "bump" && verb !== "land" && verb !== "watch") throw new Error("Expected bump, land or watch")
  const io = real()
  const passed = await verbs[verb](io).catch((error: unknown) => {
    const why = error instanceof Error ? error.message : String(error)
    io.report.summary(`## Release cut refused\n\n${why}\n\nNothing was released.`)
    process.stderr.write(`${why}\n`)
    return false
  })
  process.exit(passed ? 0 : 1)
}
