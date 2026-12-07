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
import { post } from "../../toolkits/review/index"
import builder from "../builder/index"
import reviewer from "./index"

const ROOT = resolve(import.meta.dir, "../..")
const REVIEWER = RoleId.spelled("reviewer")
const CALLS_NAMED = /`([a-z-]+\.[a-zA-Z]+)`/g
const GITHUB_TOOLS: readonly string[] = ["pr", "push", "github"]

const PICKS = ["review.work", "review.post", "pr.find", "pr.view", "pr.diff", "pr.logs", "pr.review", "tendy.proposeName", "files.give", "databases.lease", "databases.held", "databases.release", "databases.using", "databases.releaseFor", "board.note", "board.erase"]

const REVIEWING = `Read the change itself: the diff against its base, the code around it and its tests, and run the tests and typechecks of what it touches. Judge the change, not its description. A finding is something you checked: it names a file and a line and says what goes wrong and when. Leave out what a formatter or a linter settles. Post your review with \`review.post\`: it answers whoever handed you the work. \`pr.review\` writes a review on GitHub for everyone, and is only for a pull request you were asked to review there. Never comment on GitHub otherwise, and never push to the branch you review. When you are told the work changed, read it again with \`review.work\`, check each of your earlier findings again, and post again with \`review.post\`.`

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
  test("it loads with every tool that ships through the real registry, and is not offered to start bare: only a toolkit handing a part that fills review.work and review.post starts it", async () => {
    const code = await registry()
    expect(code.roles().find((info) => info.id === REVIEWER)).toMatchObject({ name: "Reviewer", pickable: false })
  })

  test("every call it picks is a tool of a real toolkit, review.work and review.post open ones", async () => {
    const code = await registry()
    const open = (call: CallName): boolean => code.toolkit(toolkitOf(call))?.opens[call.slice(call.indexOf(".") + 1)] !== undefined
    expect([reviewer.tools.filter((call) => code.tool(callOf(call)) === null && !open(callOf(call))), reviewer.tools.filter((call) => open(callOf(call)))]).toEqual([[], ["review.work", "review.post"]] as never)
  })

  test("it picks the two open tools of a review and what a review reads, and no result, no peer's result and no mail", () => {
    expect([...reviewer.tools].map(String).sort()).toEqual([...PICKS].sort())
  })

  test("of the calls that reach GitHub it writes only pr.review: no reply, comment or push", async () => {
    const code = await registry()
    const writes = reviewer.tools.filter((call) => GITHUB_TOOLS.includes(toolkitOf(call)) && code.tool(call)?.onlyReads !== true)
    expect([writes, reviewer.tools.filter((call) => ["pr.reply", "pr.progress", "push.push", "push.squash"].includes(call))]).toEqual([["pr.review"], []] as never)
  })

  test("its skill's description says the review goes with review.post and does not say it again or forbid GitHub", () => {
    expect(reviewer.skills.map((skill) => skill.body.split("\n")[2])).toEqual(['description: "You are a Reviewer of one piece of work: judge the change itself, not its description, and post your review with review.post."'])
  })

  test("it says nothing of who judges it, as the Builder does not, and has no listener and no helper", () => {
    expect([reviewer.board, reviewer.listens, reviewer.helpers, "supervises" in reviewer, "supervisedBy" in builder]).toEqual(["board.garden", [], [], false, false] as never)
  })

  test("it declares no setting and no secret of its own, and its Tendies work in a worktree of the garden's repository", () => {
    expect([reviewer.settings, reviewer.secrets, reviewer.worksIn]).toEqual([[], [], { kind: "worktree" }] as never)
  })

  test("review.post says when to approve and what its words name: the commit reviewed, then the findings one per line, the most serious first", () => {
    expect(post.says).toBe("Posts your review of the work you were handed. The verdict is approve when nothing must change before the work merges, and ask for changes otherwise. The words name the commit you reviewed, then your findings one per line, the most serious first; with approve, what you checked.")
  })

  test("it has one skill, role, in exactly its words, naming only calls the role picks", () => {
    const picked: readonly string[] = reviewer.tools
    expect([reviewer.skills.map((skill) => skill.name), reviewing(), [...reviewing().matchAll(CALLS_NAMED)].map((found) => found[1]!).filter((call) => !picked.includes(call))]).toEqual([["role"], `You are a Reviewer. ${REVIEWING}\n\nWhen a test, a seed or a run needs a database, read what \`databases.lease\` says first, and do as it says.`, []] as never)
  })

  test("its words name no Tendy and no role: whose work it reviews is the toolkit's that handed it, never the Reviewer's", () => {
    expect(["builder", "fixer", "author's name", "tendy"].filter((word) => reviewing().toLowerCase().includes(word))).toEqual([])
  })

  test("its own picks only read, yet it starts, renames and ends a Tendy of its own and proposes deleting it, holding the garden toolkit as every role does", async () => {
    const g = garden({ toolkits: [gardenToolkit], roles: [reviewer, builder] })
    const own = g.wear("reviewer")
    const started = await own.call("garden.start", { role: "builder", parent: actsFor(own.caller), name: "Write the missing test", brief: "write the missing test", machine: null, route: null, once: null })
    const id = started.kind === "done" ? String(started.done.started) : ""
    const renamed = await own.call("garden.rename", { of: id, name: "missing test" })
    const ended = await own.call("garden.end", { of: "missing test", why: "the test is written" })
    const proposed = await own.call("garden.proposeDeletion", { of: "missing test", why: "nothing in it is needed again" })
    expect([started.kind, renamed, ended, proposed]).toEqual(["done", { kind: "done", done: { name: "missing test" } }, { kind: "done", done: { ended: id } }, { kind: "done", done: { proposed: id } }] as never)
  })
})
