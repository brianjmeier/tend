import { expect } from "bun:test"

import { SayId, startedBy, type Answer, type Json, type TendyId } from "../../../packages/protocol/src/index"
import { CODE_FOLDER, type Daemon, type Daemons } from "../harness"
import type { Scenario } from "../scenario"
import { PERSON, agentSaid, callAs, eventually, homeTendy, role, start, transcript, yoloAt } from "../steps"

const GARDENER_FILE = `${CODE_FOLDER}/roles/gardener.ts`

const PICKS = `"pantry.take"]`

const PICKS_WITH_SETTINGS = `"pantry.take", "settings.read", "settings.change"]`

const SET_IDS = ["roles.carry", "roles.board", "automations"]

const SET: readonly Json[] = [
  { id: "roles.carry", value: [{ role: "gardener", toolkit: "shelf" }], was: null },
  { id: "roles.board", value: [{ role: "gardener", component: "board.garden" }], was: null },
  { id: "automations", value: "on", was: null },
]

const chosenIn = async (daemon: Daemon, garden: TendyId): Promise<readonly (readonly [string, boolean])[]> =>
  (await daemon.call("tendies.settings", { tendy: garden }, PERSON)).filter((one) => SET_IDS.includes(one.setting.id)).map((one) => [String(one.setting.id), one.chosen] as const)

const questions = async (daemon: Daemon): Promise<readonly string[]> => (await daemon.call("asks.list", {}, PERSON)).flatMap((ask) => ask.questions.map((one) => one.question))

const doneOf = (answer: Answer): Readonly<Record<string, Json>> => (answer.kind === "done" ? (answer.done as Readonly<Record<string, Json>>) : {})

const withSettings = async (daemons: Daemons): Promise<void> => {
  const files = daemons.world(0).files
  const before = new TextDecoder().decode(await files.read(GARDENER_FILE))
  await files.writeAtomic(GARDENER_FILE, new TextEncoder().encode(before.replace(PICKS, PICKS_WITH_SETTINGS)))
  await eventually(daemons, () => daemons.daemon(0).call("roles.words", { role: role("gardener") }, PERSON), (now) => now.tools.includes("settings.change"))
}

const homeTurn = async (daemons: Daemons, home: TendyId, words: string, said: string): Promise<void> => {
  daemons.program(0).play([{ kind: "say", text: said }])
  await daemons.daemon(0).call("tendies.say", { tendy: home, words, id: SayId.spelled("say-reviews"), goes: "now", files: [], pointed: [] }, PERSON)
  await eventually(daemons, () => transcript(daemons.daemon(0), home), (rows) => agentSaid(rows, said))
}

export const reviewersGardenByAskingHome: Scenario = {
  name: "reviewers-garden-by-asking-home",
  proves:
    "Asked for a reviews garden, Home's Tendy starts it, searches its settings for the toolkit it needs, and proposes the whole set itself; nothing is written until the person's one Change, which writes all of it, and the next Tendy there holds the toolkit. The person is asked that one question and nothing else.",
  needs: ["state/state", "state/boot", "link/serve", "runtime/registry", "runtime/loader", "tendies/tendies", "tendies/runs", "conversations/turns", "conversations/mail", "conversations/asks", "gardens/gardens", "gardens/settings"],
  waitsFor: [],
  daemons: "one",
  automations: "off",
  run: async (daemons) => {
    const daemon = daemons.daemon(0)
    const program = daemons.program(0)
    await withSettings(daemons)
    const home = await homeTendy(daemon)
    await yoloAt(daemon, home)
    await homeTurn(daemons, home, "Set up a garden that reviews pull requests.", "I will set up the reviews garden.")

    const listed = doneOf(await callAs(daemon, home, "settings.read", { garden: "home", find: null }))
    expect((listed.sections as readonly { readonly section: string }[]).map((one) => one.section)).toContain("Toolkits")
    expect(JSON.stringify(listed)).not.toContain('"now"')

    program.play([{ kind: "say", text: "Reviews is up." }])
    const reviews = startedBy(await callAs(daemon, home, "crew.start", { role: "gardener", brief: '"Set up a garden that reviews pull requests."', place: "inside" }))
    expect(reviews).not.toBeNull()
    if (reviews === null) return
    const named = (await daemon.call("tendies.list", {}, PERSON)).find((one) => one.id === reviews)?.name ?? ""

    const found = doneOf(await callAs(daemon, home, "settings.read", { garden: named, find: "shelf" }))
    expect(found.toolkits).toEqual([{ id: "shelf", name: "Shelf", needs: "Needs nothing beside it." }])
    const missing = doneOf(await callAs(daemon, home, "settings.read", { garden: named, find: "invoice" }))
    expect(missing.none).toBe(`no setting of ${named} matches "invoice": nothing here is about it`)

    expect(await callAs(daemon, home, "settings.change", { garden: reviews, changes: SET })).toMatchObject({ kind: "done", done: { proposed: expect.any(String) } })
    expect([...(await chosenIn(daemon, reviews))].sort()).toEqual([["automations", false], ["roles.board", false], ["roles.carry", false]])
    const asked = await daemon.call("asks.list", {}, PERSON)
    expect(asked.flatMap((ask) => ask.questions.map((one) => one.question.split("\n")[0]))).toEqual([`Change 3 settings in ${named}?`])

    const card = asked[0]!
    program.play([{ kind: "say", text: "The reviews garden is set." }])
    expect(await daemon.call("asks.answer", { ask: card.id, version: card.version, replies: [{ kind: "picked", labels: ["Change 3 settings"], words: "" }] }, PERSON)).toMatchObject({ by: "person" })
    const written = await eventually(daemons, () => chosenIn(daemon, reviews), (now) => now.every(([, chosen]) => chosen))
    expect([...written].sort()).toEqual([["automations", true], ["roles.board", true], ["roles.carry", true]])
    await eventually(daemons, () => transcript(daemon, home), (rows) => agentSaid(rows, "The reviews garden is set."))

    program.play([{ kind: "say", text: "Looking at the shelf." }])
    const next = await start(daemon, reviews, "gardener", "Look at the shelf.", daemons.machine(0), PERSON)
    await eventually(daemons, () => transcript(daemon, next), (rows) => agentSaid(rows, "Looking at the shelf."))
    expect(await callAs(daemon, next, "shelf.peek", {})).toMatchObject({ kind: "done" })
    expect((await questions(daemon)).filter((one) => !one.startsWith(`Change 3 settings in ${named}?`))).toEqual([])
  },
}
