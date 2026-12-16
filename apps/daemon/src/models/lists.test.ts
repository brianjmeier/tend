import { describe, expect, test } from "bun:test"
import { LadderName, ModelId, ProgramName, type ModelStep, type ModelTarget } from "../../../../packages/protocol/src/index"
import { CredentialName, WindowName, type Credential, type ModelRefusal, type Route } from "../../../../packages/programs/src/index"
import { accountOf, type Ledger, type Mark } from "./ledger"
import { decideOnLists, orderOnLists, runsOnLists, type ListWalk } from "./lists"
import { ANYTHING, type Decision, type Standing } from "./routing"

const NOW = "2026-01-05T09:00:00.000Z"
const LATER = "2026-01-05T10:00:00.000Z"
const MAIN = LadderName.spelled("main")
const CLAUDE = ProgramName.spelled("claude-code")
const CODEX = ProgramName.spelled("codex")
const home = (name: string): Credential => ({ kind: "home", name: CredentialName.spelled(name) })
const model = (name: string): ModelTarget => ({ kind: "model", model: ModelId.spelled(name) })
const OPUS = model("opus")
const SONNET = model("sonnet")
const GPT = model("gpt")
const step = (target: ModelTarget): ModelStep => ({ target, effort: null })
const routeOn = (program: ProgramName, credential: Credential, target: ModelTarget): Route => ({ program, credential, model: target.kind === "model" ? target.model : null, effort: null })

const team = home("team")
const personal = home("personal")
const work = home("work")

const walk = (change: Partial<ListWalk>): ListWalk => ({
  name: MAIN,
  accounts: [
    { account: { program: CLAUDE, credential: team }, serves: [OPUS, SONNET], usable: true },
    { account: { program: CLAUDE, credential: personal }, serves: [SONNET], usable: true },
    { account: { program: CODEX, credential: work }, serves: [GPT], usable: true },
  ],
  models: [step(OPUS), step(SONNET), step(GPT)],
  comeBack: true,
  nearlySpent: "stay",
  fence: ANYTHING,
  ...change,
})

const spent = (route: Route, until: string | null): Mark => ({ account: accountOf(route), window: WindowName.spelled("five_hour"), until, end: "known", reason: null })
const ledger = (...marks: Mark[]): Ledger => ({ at: NOW, marks })
const limit: ModelRefusal = { kind: "spent", window: WindowName.spelled("five_hour"), resets: null, reason: null }
const blocked: ModelRefusal = { kind: "content-refused" }
const standing = (route: Route, change: Partial<Standing>): Standing => ({ route, wanted: null, startedHere: false, warnedOff: null, ...change })
const where = (decision: Decision): unknown => (decision.kind === "move" ? { to: decision.to, wanted: decision.wanted, why: decision.why.kind } : decision)

describe("a Tendy on two lists", () => {
  test("starts on the first account, running the first model on the models list that account serves", () => {
    expect(orderOnLists(walk({}), null)).toEqual([routeOn(CLAUDE, team, OPUS), routeOn(CLAUDE, personal, SONNET), routeOn(CODEX, work, GPT)])
  })

  test("refused for any limit or error, moves to the next free account in order, which runs the first model it serves", () => {
    const decided = decideOnLists(standing(routeOn(CLAUDE, team, OPUS), {}), { kind: "refused", refusal: limit }, walk({}), ledger(spent(routeOn(CLAUDE, team, OPUS), LATER)))
    expect(where(decided)).toEqual({ to: routeOn(CLAUDE, personal, SONNET), wanted: { map: MAIN, target: OPUS, effort: null, locked: false }, why: "left" })
  })

  test("passes over an account that is not free", () => {
    const decided = decideOnLists(standing(routeOn(CLAUDE, team, OPUS), {}), { kind: "refused", refusal: limit }, walk({}), ledger(spent(routeOn(CLAUDE, team, OPUS), LATER), spent(routeOn(CLAUDE, personal, SONNET), LATER)))
    expect(where(decided)).toEqual({ to: routeOn(CODEX, work, GPT), wanted: { map: MAIN, target: OPUS, effort: null, locked: false }, why: "left" })
  })

  test("with every account spent, holds until the first one frees", () => {
    const sooner = "2026-01-05T09:30:00.000Z"
    const decided = decideOnLists(standing(routeOn(CLAUDE, team, OPUS), {}), { kind: "refused", refusal: limit }, walk({}), ledger(spent(routeOn(CLAUDE, team, OPUS), LATER), spent(routeOn(CLAUDE, personal, SONNET), sooner), spent(routeOn(CODEX, work, GPT), LATER)))
    expect(decided).toEqual({ kind: "hold", until: { at: sooner, end: "known" } })
  })

  test("comes back to an earlier account once it is free, and back to the model it wanted", () => {
    const decided = decideOnLists(standing(routeOn(CLAUDE, personal, SONNET), {}), { kind: "idle" }, walk({}), ledger())
    expect(where(decided)).toEqual({ to: routeOn(CLAUDE, team, OPUS), wanted: { map: MAIN, target: OPUS, effort: null, locked: false }, why: "freed" })
  })

  test("with coming back off, stays where it was moved", () => {
    expect(decideOnLists(standing(routeOn(CLAUDE, personal, SONNET), {}), { kind: "idle" }, walk({ comeBack: false }), ledger())).toEqual({ kind: "stay" })
  })

  test("a security block moves it to the next model down, on the same account when it serves it, and locks that model", () => {
    const decided = decideOnLists(standing(routeOn(CLAUDE, team, OPUS), {}), { kind: "refused", refusal: blocked }, walk({}), ledger())
    expect(where(decided)).toEqual({ to: routeOn(CLAUDE, team, SONNET), wanted: { map: MAIN, target: SONNET, effort: null, locked: true }, why: "left" })
  })

  test("a locked model is never climbed above, even back on an account that serves the one it first wanted", () => {
    const locked = { map: MAIN, target: SONNET, effort: null, locked: true }
    const decided = decideOnLists(standing(routeOn(CLAUDE, personal, SONNET), { wanted: locked }), { kind: "idle" }, walk({}), ledger())
    expect(where(decided)).toEqual({ to: routeOn(CLAUDE, team, SONNET), wanted: locked, why: "freed" })
  })

  test("nearly at a limit, moves on only when the lists say so", () => {
    const decide = (nearlySpent: ListWalk["nearlySpent"]): unknown => where(decideOnLists(standing(routeOn(CLAUDE, team, OPUS), { startedHere: true }), { kind: "warned" }, walk({ nearlySpent }), ledger()))
    expect([decide("stay"), decide("move-on")]).toEqual([{ kind: "stay" }, { to: routeOn(CLAUDE, personal, SONNET), wanted: { map: MAIN, target: OPUS, effort: null, locked: false }, why: "warned" }])
  })

  test("with no models listed, each account runs the first model it serves", () => {
    expect(orderOnLists(walk({ models: [] }), null)).toEqual([routeOn(CLAUDE, team, OPUS), routeOn(CLAUDE, personal, SONNET), routeOn(CODEX, work, GPT)])
  })

  test("says, account by account, which model each runs for the model wanted, and that one serving none of the models from a lock down runs nothing", () => {
    const locked = { map: MAIN, target: GPT, effort: null, locked: true }
    const runs = runsOnLists(walk({}), locked)
    expect(walk({}).accounts.map(runs)).toEqual([null, null, routeOn(CODEX, work, GPT)])
  })

  test("woken while its account is still spent, moves to the first other free account", () => {
    const decided = decideOnLists(standing(routeOn(CLAUDE, team, OPUS), {}), { kind: "wake" }, walk({}), ledger(spent(routeOn(CLAUDE, team, OPUS), LATER)))
    expect(where(decided)).toEqual({ to: routeOn(CLAUDE, personal, SONNET), wanted: { map: MAIN, target: OPUS, effort: null, locked: false }, why: "freed" })
  })

  test("pinned to the list, moves to the first free account when it is above this one, and stays when it is not", () => {
    const pinned = (marks: readonly Mark[]): unknown => where(decideOnLists(standing(routeOn(CLAUDE, personal, SONNET), { startedHere: true }), { kind: "pinned" }, walk({}), ledger(...marks)))
    expect([pinned([]), pinned([spent(routeOn(CLAUDE, team, OPUS), LATER)])]).toEqual([{ to: routeOn(CLAUDE, team, OPUS), wanted: { map: MAIN, target: OPUS, effort: null, locked: false }, why: "pinned" }, { kind: "stay" }])
  })

  test("a Tendy that started on its account stays there when an earlier one frees", () => {
    expect(decideOnLists(standing(routeOn(CLAUDE, personal, SONNET), { startedHere: true }), { kind: "idle" }, walk({}), ledger())).toEqual({ kind: "stay" })
  })

  test("a security block on an account that serves no model below moves to the first free account that does, and locks that model", () => {
    const opusOnly = walk({ accounts: [{ account: { program: CLAUDE, credential: team }, serves: [OPUS], usable: true }, ...walk({}).accounts.slice(1)] })
    const decided = decideOnLists(standing(routeOn(CLAUDE, team, OPUS), {}), { kind: "refused", refusal: blocked }, opusOnly, ledger())
    expect(where(decided)).toEqual({ to: routeOn(CLAUDE, personal, SONNET), wanted: { map: MAIN, target: SONNET, effort: null, locked: true }, why: "left" })
  })

  test("a security block on the last model moves on as any refusal does, keeping the model it wanted", () => {
    const decided = decideOnLists(standing(routeOn(CODEX, work, GPT), {}), { kind: "refused", refusal: blocked }, walk({}), ledger())
    expect(where(decided)).toEqual({ to: routeOn(CLAUDE, team, OPUS), wanted: { map: MAIN, target: OPUS, effort: null, locked: false }, why: "left" })
  })
})
