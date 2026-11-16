import { describe, expect, test } from "bun:test"
import { resolve } from "node:path"

import { loadRegistry, type Registry } from "../../apps/daemon/src/registry/index"
import { RoleId } from "../../packages/protocol/src/index"
import { CallName } from "../../packages/tend/src/ids"
import { realWorld } from "../../packages/world/src/real"
import builder from "../builder/index"
import fixer from "./index"

const NEXT = resolve(import.meta.dir, "../..")
const FIXER = RoleId.spelled("fixer")
const CALLS_NAMED = /`([a-z-]+\.[a-zA-Z]+)`/g

const PICKS = [
  "pr.find",
  "pr.view",
  "pr.diff",
  "pr.logs",
  "pr.owes",
  "pr.reply",
  "pr.progress",
  "pr.edit",
  "pr.attach",
  "push.push",
  "push.squash",
  "tunnels.tunnel",
  "tunnels.closeTunnel",
  "tunnels.list",
  "messages.mail",
  "messages.ask",
  "messages.withdraw",
  "tendy.start",
  "tendy.peers",
  "tendy.listen",
  "tendy.unlisten",
  "tendy.listeners",
  "tendy.leaveResult",
  "tendy.result",
]

const NOT_PICKED = [
  "pr.resolve",
  "pr.mergeRules",
  "pr.ruleMet",
  "pr.keepRules",
  "pr.setGate",
  "pr.liftGate",
  "pr.review",
  "pr.merge",
  "pr.ready",
  "pr.draft",
  "pr.autoMerge",
  "pr.claim",
  "pr.release",
  "board.add",
  "board.move",
  "board.remove",
]

const registry = async (): Promise<Registry> => {
  const loaded = await loadRegistry(realWorld().files, (path) => import(path), NEXT)
  if (loaded.kind === "refused") throw new Error(loaded.why)
  return loaded.registry
}

const callOf = (call: string): CallName => {
  const parsed = CallName.parse(call)
  if (parsed.kind === "refused") throw new Error(`${call} is not a call`)
  return parsed.id
}

const fixing = (): string => fixer.skills.find((skill) => skill.name === "fixing")?.body ?? ""

const said = (): string => fixing().replace(/\s+/g, " ")

describe("the Fixer, the role a Tendy wears for one fix round on a pull request it is handed", () => {
  test("it loads with every tool of next/ through the real registry, as a role a started Tendy can wear", async () => {
    const code = await registry()
    expect(code.roles().find((info) => info.id === FIXER)).toMatchObject({ name: "Fixer", pickable: true })
  })

  test("every call it picks is an action of a real tool", async () => {
    const code = await registry()
    expect(fixer.tools.filter((call) => code.action(callOf(call)) === null)).toEqual([])
  })

  test("it picks what a fix round calls and nothing else", () => {
    expect([...fixer.tools].map(String).sort()).toEqual([...PICKS].sort())
  })

  test("it picks tendy.leaveResult and tendy.result, and its skills say nothing of when to leave a result or whose to read", () => {
    const words = fixer.skills.map((skill) => skill.body).join("\n").toLowerCase()
    expect([["tendy.leaveResult", "tendy.result"].filter((call) => !fixer.tools.includes(call as never)), ["leaveresult", "tendy.result", "a result"].filter((word) => words.includes(word))]).toEqual([[], []])
  })

  test("it picks no merge rule, gate, review, merge, ready, draft, claim or board proposal", () => {
    const picked: readonly string[] = fixer.tools
    expect(NOT_PICKED.filter((call) => picked.includes(call))).toEqual([])
  })

  test("it is judged by what its garden picks, and has no listener, no helper and supervises nothing", () => {
    expect([fixer.template, fixer.listens, fixer.supervises, fixer.supervisedBy, fixer.helpers]).toEqual(["garden", [], [], [], []] as never)
  })

  test("it declares fixer.repository, a text left empty until the person names one, keeps no secret, and works in a worktree of it", () => {
    expect([fixer.settings, fixer.secrets, fixer.worksIn]).toEqual([
      [{ id: "fixer.repository", label: "The repository each Fixer works in, in a worktree of its own", default: "", control: { kind: "text" } }],
      [],
      { kind: "worktree", repository: "fixer.repository" },
    ] as never)
  })

  test("it has two skills, fixing and delegating, and each names only calls the role picks", () => {
    const picked: readonly string[] = fixer.tools
    const unpicked = fixer.skills.map((skill): readonly [string, readonly string[]] => [skill.name, [...skill.body.matchAll(CALLS_NAMED)].map((found) => found[1]!).filter((call) => !picked.includes(call))])
    expect(unpicked).toEqual([["fixing", []], ["delegating", []]])
  })

  test("it starts a Tendy with the Builder's own words about delegating", () => {
    const delegating = (role: typeof fixer): string => role.skills.find((skill) => skill.name === "delegating")?.body ?? ""
    expect(delegating(fixer)).toBe(delegating(builder))
  })

  test("its delegating skill says what each place is for, and writes no flow into them", () => {
    const words = (fixer.skills.find((skill) => skill.name === "delegating")?.body ?? "").replace(/\s+/g, " ")
    expect(words).toContain("Say where it starts. `inside` starts it in your own garden, for work it does for you alone. `beside` starts it next to you, in the garden you stand in, as a peer on the same project.")
    const lower = words.toLowerCase()
    expect(["builder", "reviewer", "fixer", "lander", "gardener", "send it", "hand it", "report back", "report to"].filter((word) => lower.includes(word))).toEqual([])
  })

})

describe("the fixing skill's words", () => {
  test("every finding is a hypothesis checked against the code first", () => {
    expect(said()).toContain("Treat every finding as a hypothesis: check it against the code before you change anything")
  })

  test("each finding is answered where it was made, with pr.reply", () => {
    expect(said()).toContain("Answer each finding where it was made, with `pr.reply`")
  })

  test("a round with nothing to change leaves the head exactly as it is", () => {
    expect(said()).toContain("A round with nothing to change leaves the head exactly as it is")
  })

  test("a rebase or force-push only for a conflict or a rebase GitHub refused, never because the branch is behind", () => {
    expect(said()).toContain("Rebase or force-push only for a conflict or a rebase GitHub refused, never because the branch is behind its base.")
  })

  test("a conflicting draft gets the rebase-only pass: rebase, resolve, run what the rebase touched, push; no review or CI fixes; it stays a draft", () => {
    const words = said()
    expect(words).toContain("When the pull request is a draft and conflicts with its base, the round is a rebase-only pass: rebase it onto its base, resolve the conflicts, run the tests and typechecks the rebase touched, and push.")
    expect(words).toContain("Fix no review finding and no failing check, and do not mark it ready: it stays a draft.")
  })

  test("on a pull request with the adr label every push waits for the person's \"Push it.\", a rebase-only pass included", () => {
    expect(said()).toContain('On a pull request with the adr label, every push waits for the person, a rebase-only pass included: commit locally, and push only after they say "Push it."')
  })

  test("it names no Tendy, no role to send work back to and no flow after the fix", () => {
    const words = fixing().toLowerCase()
    expect(["builder", "reviewer", "lander", "gardener", "safety", "tendy", "hand off", "hand it", "report to", "report back", "send it"].filter((word) => words.includes(word))).toEqual([])
  })
})
