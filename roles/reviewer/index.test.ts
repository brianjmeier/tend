import { describe, expect, test } from "bun:test"
import { resolve } from "node:path"

import { loadRegistry, type Registry } from "../../apps/daemon/src/registry/index"
import { RoleId } from "../../packages/protocol/src/index"
import { refusesNothing } from "../../packages/tend/src/declare"
import { CallName, toolkitOf } from "../../packages/tend/src/ids"
import { realWorld } from "../../packages/world/src/real"
import { garden } from "../../packages/tend/src/testing/index"
import gardenToolkit from "../../toolkits/garden/index"
import builder from "../builder/index"
import { APPROVED, CHANGES_WANTED, READY_FOR_REVIEW } from "./outcomes"
import reviewer from "./index"

const ROOT = resolve(import.meta.dir, "../..")
const REVIEWER = RoleId.spelled("reviewer")
const CALLS_NAMED = /`([a-z-]+\.[a-zA-Z]+)`/g
const GITHUB_TOOLS: readonly string[] = ["pr", "push", "github"]

const PICKS = ["pr.find", "pr.view", "pr.diff", "pr.logs", "tendy.result", "tendy.leaveResult", "tendy.proposeName", "messages.mail", "files.give"]

const REVIEWING = `You review one piece of work and say whether it is ready. Read what its author says it does, then the change itself: the diff against its base, the code around it and its tests. Run the tests and typechecks of the scope it touches, in your own worktree.

Judge the change, not its description. Every finding names a file and a line and says what goes wrong and when. A finding is something you checked, not something you suspect. Leave out what a formatter or a linter settles.

This review stays inside Tend: never post, comment or review on GitHub, and never push to the branch you review.

When you are done, leave your result with \`tendy.leaveResult\`. Its outcome is \`approved\` when nothing must change before the work merges, and \`changes wanted\` otherwise. Its words name the commit you reviewed and then your findings, one per line, the most serious first; with \`approved\`, what you checked.

When you are told the work changed, review what changed since the commit you last reviewed, check each of your earlier findings, and leave a new result.`

const registry = async (): Promise<Registry> => {
  const loaded = await loadRegistry(realWorld().files, (path) => import(path), [ROOT], [])
  if (loaded.kind === "refused") throw new Error(loaded.why)
  return loaded.registry
}

const callOf = (call: string): CallName => {
  const parsed = CallName.parse(call)
  if (parsed.kind === "refused") throw new Error(`${call} is not a call`)
  return parsed.id
}

const reviewing = (): string => {
  const body = reviewer.skills.find((skill) => skill.name === "reviewing")?.body ?? ""
  return body.slice(body.indexOf("---\n\n") + 5)
}

describe("the Reviewer, the role a Tendy wears to review one piece of work inside Tend", () => {
  test("it loads with every tool that ships through the real registry, as a role a started Tendy can wear", async () => {
    const code = await registry()
    expect(code.roles().find((info) => info.id === REVIEWER)).toMatchObject({ name: "Reviewer", pickable: true })
  })

  test("every call it picks is a tool of a real tool", async () => {
    const code = await registry()
    expect(reviewer.tools.filter((call) => code.tool(callOf(call)) === null)).toEqual([])
  })

  test("it picks what a review reads, its peers' results, its own result and mail, and nothing else", () => {
    expect([...reviewer.tools].map(String).sort()).toEqual([...PICKS].sort())
  })

  test("of the calls that reach GitHub it picks only those that read: no review, reply, comment or push", async () => {
    const code = await registry()
    const writes = reviewer.tools.filter((call) => GITHUB_TOOLS.includes(toolkitOf(call)) && code.tool(call)?.onlyReads !== true)
    expect([writes, reviewer.tools.filter((call) => ["pr.review", "pr.reply", "push.push", "push.squash"].includes(call))]).toEqual([[], []])
  })

  test("it says nothing of who judges it, as the Builder does not, and has no listener and no helper", () => {
    expect([reviewer.template, reviewer.listens, reviewer.helpers, "supervises" in reviewer, "supervisedBy" in builder]).toEqual(["garden", [], [], false, false] as never)
  })

  test("it declares reviewer.repository, a folder or a repository's address left empty until the person names one, keeps no secret, and works in a worktree of it", () => {
    expect([reviewer.settings, reviewer.secrets, reviewer.worksIn]).toEqual([
      [{ id: "reviewer.repository", label: "The repository each Reviewer works in, in a worktree of its own", default: "", control: { kind: "folder", remote: true }, refuses: refusesNothing }],
      [],
      { kind: "worktree", repository: "reviewer.repository" },
    ] as never)
  })

  test("it has one skill, reviewing, in exactly its words, naming only calls the role picks", () => {
    const picked: readonly string[] = reviewer.tools
    expect([reviewer.skills.map((skill) => skill.name), reviewing(), [...reviewing().matchAll(CALLS_NAMED)].map((found) => found[1]!).filter((call) => !picked.includes(call))]).toEqual([["reviewing"], REVIEWING, []] as never)
  })

  test("its skill's two outcomes are the labels both roles share, and the third is the Builder's", () => {
    expect([[APPROVED, CHANGES_WANTED].every((label) => reviewing().includes(`\`${label}\``)), reviewing().includes(READY_FOR_REVIEW), [READY_FOR_REVIEW, APPROVED, CHANGES_WANTED]]).toEqual([true, false, ["ready for review", "approved", "changes wanted"]])
  })

  test("its own picks only read, yet it starts, renames and ends a Tendy of its own and proposes deleting it, holding the garden toolkit as every role does", async () => {
    const g = garden({ toolkits: [gardenToolkit], roles: [reviewer, builder] })
    const own = g.wear("reviewer")
    const started = await own.call("garden.start", { role: "builder", brief: "write the missing test", place: "inside" })
    const id = started.kind === "done" ? String(started.done.started) : ""
    const renamed = await own.call("garden.rename", { of: id, name: "missing test" })
    const ended = await own.call("garden.end", { of: "missing test", why: "the test is written" })
    const proposed = await own.call("garden.proposeDeletion", { of: "missing test", why: "nothing in it is needed again" })
    expect([started.kind, renamed, ended, proposed]).toEqual(["done", { kind: "done", done: { name: "missing test" } }, { kind: "done", done: { ended: id } }, { kind: "done", done: { proposed: id } }] as never)
  })
})
