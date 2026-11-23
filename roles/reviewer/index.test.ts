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
import reviewer from "./index"

const ROOT = resolve(import.meta.dir, "../..")
const REVIEWER = RoleId.spelled("reviewer")
const CALLS_NAMED = /`([a-z-]+\.[a-zA-Z]+)`/g
const GITHUB_TOOLS: readonly string[] = ["pr", "push", "github"]

const PICKS = ["review.work", "review.post", "pr.find", "pr.view", "pr.diff", "pr.logs", "tendy.proposeName", "files.give"]

const REVIEWING = `You review one piece of work and say whether it is ready. Read what you are handed with \`review.work\`: what its author says it does, and where the change is. Then read the change itself: the diff against its base, the code around it and its tests. Run the tests and typechecks of the scope it touches, in your own worktree.

Judge the change, not its description. Every finding names a file and a line and says what goes wrong and when. A finding is something you checked, not something you suspect. Leave out what a formatter or a linter settles.

Your review is said only with \`review.post\`: never comment or review on GitHub yourself, and never push to the branch you review.

When you are done, post your review with \`review.post\`. Its verdict is \`approve\` when nothing must change before the work merges, and \`ask for changes\` otherwise. Its words name the commit you reviewed and then your findings, one per line, the most serious first; with \`approve\`, what you checked.

When you are told the work changed, read it again with \`review.work\`, review what changed since the commit you last reviewed, check each of your earlier findings, and post again.`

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

  test("of the calls that reach GitHub it picks only those that read: no review, reply, comment or push", async () => {
    const code = await registry()
    const writes = reviewer.tools.filter((call) => GITHUB_TOOLS.includes(toolkitOf(call)) && code.tool(call)?.onlyReads !== true)
    expect([writes, reviewer.tools.filter((call) => ["pr.review", "pr.reply", "push.push", "push.squash"].includes(call))]).toEqual([[], []])
  })

  test("it says nothing of who judges it, as the Builder does not, and has no listener and no helper", () => {
    expect([reviewer.board, reviewer.listens, reviewer.helpers, "supervises" in reviewer, "supervisedBy" in builder]).toEqual(["board.garden", [], [], false, false] as never)
  })

  test("it declares reviewer.repository, a folder or a repository's address left empty until the person names one, keeps no secret, and works in a worktree of it", () => {
    expect([reviewer.settings, reviewer.secrets, reviewer.worksIn]).toEqual([
      [{ id: "reviewer.repository", label: "The repository each Reviewer works in, in a worktree of its own", default: "", control: { kind: "repository" }, refuses: refusesNothing }],
      [],
      { kind: "worktree", repository: "reviewer.repository" },
    ] as never)
  })

  test("it has one skill, reviewing, in exactly its words, naming only calls the role picks", () => {
    const picked: readonly string[] = reviewer.tools
    expect([reviewer.skills.map((skill) => skill.name), reviewing(), [...reviewing().matchAll(CALLS_NAMED)].map((found) => found[1]!).filter((call) => !picked.includes(call))]).toEqual([["reviewing"], REVIEWING, []] as never)
  })

  test("its words name no Tendy and no role: whose work it reviews is the toolkit's that handed it, never the Reviewer's", () => {
    expect(["builder", "fixer", "author's name", "tendy"].filter((word) => reviewing().toLowerCase().includes(word))).toEqual([])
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
