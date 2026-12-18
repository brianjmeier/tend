import { describe, expect, test } from "bun:test"
import { resolve } from "node:path"

import { loadRegistry, type Registry } from "../../apps/daemon/src/registry/index"
import { DERIVED_PROVIDED } from "../../apps/daemon/src/settings/test-support/provided"
import { RoleId } from "../../packages/protocol/src/index"
import { CallName, toolkitOf } from "../../packages/tend/src/ids"
import { realWorld } from "../../packages/world/src/real"
import { garden } from "../../packages/tend/src/testing/index"
import { actsFor } from "../../packages/tend/src/ports"
import gardenToolkit from "../../toolkits/garden/index"
import builder from "../builder/index"
import reviewer from "./index"

const ROOT = resolve(import.meta.dir, "../..")
const REVIEWER = RoleId.spelled("reviewer")
const CALLS_NAMED = /`([a-z-]+\.[a-zA-Z]+)`/g
const GITHUB_TOOLS: readonly string[] = ["pr", "push", "github"]

const PICKS = ["review.post", "pr.view", "pr.logs", "tendy.proposeName", "files.give", "databases.lease", "databases.held", "databases.release", "databases.using", "databases.releaseFor", "browsers.lease", "browsers.held", "browsers.release", "browsers.using", "browsers.releaseFor", "servers.lease", "servers.held", "servers.release", "servers.using", "servers.releaseFor", "board.sources", "board.note", "board.reveal", "board.description", "board.erase", "board.kit", "board.export"]

const REVIEWING = `Your checkout stands at the head of the change you were assigned, and Tend puts it back there before each of your turns; your brief names the change, its base, its head and what it is for. Read the change against that base: \`git diff <base>...HEAD\` and \`git log <base>..HEAD\`, the code around it and its tests, and run the tests and typechecks of what it touches. When what it is for names a pull request, read its discussion with \`pr.view\` and its checks with \`pr.logs\`. Judge the change, not its description. A finding is something you checked: it names a file and a line and says what goes wrong and when. Leave out what a formatter or a linter settles. Leave your review with \`review.post\`, naming the head your checkout stands at: "approve", or "changes" with the findings. That is your result, and nothing else leaves it. Never comment on GitHub, and never push to the branch you review. When you are given a new head or round, your checkout stands there: check each of your earlier findings there first, then read the change again and post again.`

const registry = async (): Promise<Registry> => {
  const loaded = await loadRegistry(realWorld().files, (path) => import(path), [ROOT], DERIVED_PROVIDED)
  if (loaded.kind === "refused") throw new Error(loaded.why)
  return loaded.registry
}

const callOf = (call: string): CallName => {
  const parsed = CallName.parse(call)
  if (parsed.kind === "refused") throw new Error(`${call} is not a call`)
  return parsed.id
}

const reviewing = (): string => {
  const body = reviewer.skills.find((skill) => skill.name === "role")?.body ?? ""
  return body.slice(body.indexOf("---\n\n") + 5)
}

describe("the Reviewer, the role a Tendy wears to review one piece of work inside Tend", () => {
  test("it loads through the real registry, and every call it picks is a tool of a real toolkit", async () => {
    const code = await registry()
    expect([code.roles().find((info) => info.id === REVIEWER)?.name, reviewer.tools.filter((call) => code.tool(callOf(call)) === null)]).toEqual(["Reviewer", []] as never)
  })

  test("it picks review.post and what a review reads, and no diff handed to it, no result, no peer's result and no mail", () => {
    expect([...reviewer.tools].map(String).sort()).toEqual([...PICKS].sort())
  })

  test("it writes nothing to GitHub: no review, reply, comment or push, as its review leaves with review.post", async () => {
    const code = await registry()
    const writes = reviewer.tools.filter((call) => GITHUB_TOOLS.includes(toolkitOf(call)) && code.tool(call)?.onlyReads !== true)
    expect([writes, reviewer.tools.filter((call) => ["pr.review", "pr.reply", "pr.progress", "push.push", "push.squash"].includes(call))]).toEqual([[], []] as never)
  })

  test("its skill's description says it reads the change in its own checkout and leaves its review with review.post", () => {
    expect(reviewer.skills.map((skill) => skill.body.split("\n")[2])).toEqual(['description: "You are a Reviewer of one change: read it in your own checkout against the base you were given, judge the change itself, not its description, and leave your review with review.post."'])
  })

  test("it says nothing of who judges it, as the Builder does not, and has no listener and no helper", () => {
    expect([reviewer.board, reviewer.listens, reviewer.helpers, "supervises" in reviewer, "supervisedBy" in builder]).toEqual(["board.garden", [], [], false, false] as never)
  })

  test("it declares no setting and no secret of its own, and its Tendies read a checkout of the garden's repository that code places and they never edit", () => {
    expect([reviewer.settings, reviewer.secrets, reviewer.worksIn]).toEqual([[], [], { kind: "reading" }] as never)
  })

  test("it has one skill, role, in exactly its words, naming only calls the role picks", () => {
    const picked: readonly string[] = reviewer.tools
    expect([reviewer.skills.map((skill) => skill.name), reviewing(), [...reviewing().matchAll(CALLS_NAMED)].map((found) => found[1]!).filter((call) => !picked.includes(call))]).toEqual([["role"], `You are a Reviewer. ${REVIEWING}\n\nWhen a test, a seed or a run needs a database, read what \`databases.lease\` says first, and do as it says. When a task needs Chrome/Chromium or a dev server, read \`browsers.lease\` or \`servers.lease\` first and lease one rather than launching your own.`, []] as never)
  })

  test("its words name no Tendy and no role: whose work it reviews is the toolkit's that handed it, never the Reviewer's", () => {
    expect(["builder", "fixer", "author's name", "tendy"].filter((word) => reviewing().toLowerCase().includes(word))).toEqual([])
  })

  test("its own picks only read, yet it starts, renames and ends a Tendy of its own and proposes deleting it, holding the garden toolkit as every role does", async () => {
    const g = garden({ toolkits: [gardenToolkit], roles: [reviewer, builder] })
    const own = g.wear("reviewer")
    const started = await own.call("garden.start", { role: "builder", parent: actsFor(own.caller), name: "Write the missing test", brief: "write the missing test", machine: null, route: null, works: { kind: "garden" }, once: null })
    const id = started.kind === "done" ? String(started.done.started) : ""
    const renamed = await own.call("garden.rename", { of: id, name: "missing test" })
    const ended = await own.call("garden.end", { of: "missing test", why: "the test is written" })
    const proposed = await own.call("garden.proposeDeletion", { of: "missing test", why: "nothing in it is needed again" })
    expect([started.kind, renamed, ended, proposed]).toEqual(["done", { kind: "done", done: { name: "missing test" } }, { kind: "done", done: { ended: id } }, { kind: "done", done: { proposed: id } }] as never)
  })
})
