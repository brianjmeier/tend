import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, waitFor, within } from "@testing-library/react"

import { answered, fakeClient } from "../../../../../../packages/client/src/fake"
import { AskId, SettingId, TendyId, type Ask } from "../../../../../../packages/protocol/src/index"
import { fixture, settingsFixture } from "../../../../../../packages/view/src/fake"
import type { Data } from "../../../../../../packages/view/src/index"
import { RESTING_APPEARANCE } from "../../../../test-support/appearance"
import { drawnOnBoard } from "../../../../test-support/descriptions/seen-live"
import { boardOf } from "../../../../test-support/settings-page"

afterEach(cleanup)

const MOSS = TendyId.spelled("t-moss")

const SOUND = SettingId.spelled("agents.sound")

const QUESTION = "Change 2 settings in Moss?"

const proposals: Ask = {
  id: AskId.spelled("ask-proposals"),
  from: MOSS,
  askedBy: "proposal",
  key: "proposals",
  holdsUp: null,
  version: 1,
  changes: [],
  overdue: false,
  argument: { kind: "none" },
  context: "",
  questions: [
    {
      question: `${QUESTION}\nSound: Off → On\nBuilder's models: Lamp large → Lamp small`,
      options: [
        { label: "Change 2 settings", consequence: "Each is written as its row stands.", lean: false, whole: null },
        { label: "Drop", consequence: "Nothing is written.", lean: false, whole: null },
      ],
      several: false,
      ownWords: "each option",
      settings: { garden: MOSS, rows: [{ kind: "setting", id: SOUND, value: true }, { kind: "worded", line: "Builder's models: Lamp large → Lamp small" }] },
    },
  ],
  wait: { kind: "nothing" },
  raisedAt: "2026-11-11T10:50:00Z",
  answerBy: "2026-11-12T10:50:00Z",
  field: { kind: "choice" },
}

const withProposals = (): Data => {
  const data = fixture()
  return { ...data, asks: [proposals, ...data.asks.filter((ask) => ask.from !== MOSS)] }
}

const daemon = () =>
  fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered(settingsFixture("home")),
      "tendies.settings": ({ tendy }) => answered(settingsFixture(tendy)),
      "settings.change": () => answered({ kind: "done", done: {} }),
    },
  })

const onMoss = (client: ReturnType<typeof daemon>) => drawnOnBoard('root = Stack("stack", [Asks("own")])', withProposals(), MOSS, client.call, boardOf(client.call, MOSS, RESTING_APPEARANCE, null))

const heldRow = async (view: ReturnType<typeof onMoss>["view"]): Promise<HTMLElement> =>
  waitFor(() => {
    const found = view.container.querySelector<HTMLElement>(`[data-held-row="${SOUND}"]`)
    if (found === null || within(found).queryByRole("switch") === null) throw new Error("the held row is not drawn yet")
    return found
  })

test("a proposals card draws its settings question as live rows holding the proposed values, says what each is now, and shows a row it cannot change as its words", async () => {
  const client = daemon()
  const { view } = onMoss(client)
  const row = await heldRow(view)
  const card = view.container.querySelector<HTMLElement>("[data-question]")!
  expect([within(row).getByRole("switch", { name: "Sound" }).getAttribute("aria-checked"), row.textContent?.includes("Now Off"), row.hasAttribute("data-changed-by-you")]).toEqual(["true", true, false])
  expect([card.textContent?.includes("Sound: Off → On"), card.textContent?.includes("Builder's models: Lamp large → Lamp small")]).toEqual([false, true])
})

test("a press on a held row changes only what the answer will carry: nothing is written, and picking Change sends the person's change with it", async () => {
  const client = daemon()
  const { view, seen } = onMoss(client)
  await act(async () => void fireEvent.click(within(await heldRow(view)).getByRole("switch", { name: "Sound" })))
  const changed = (await heldRow(view)).hasAttribute("data-changed-by-you")
  await act(async () => void fireEvent.click(view.getByRole("radio", { name: /Change 2 settings/ })))
  const asked = client.calls.filter((call) => call.name === "settings.change")
  expect([changed, asked, view.queryByRole("alertdialog")]).toEqual([true, [], null])
  expect(seen.acts.filter((one) => one.kind === "answer")).toEqual([{ kind: "answer", ask: proposals.id, version: 1, replies: [{ kind: "edited", labels: ["Change 2 settings"], words: "", edits: [{ id: SOUND, value: null }] }] }])
})

test("a row changed back to what was proposed is no change, and picking Change sends a plain pick", async () => {
  const client = daemon()
  const { view, seen } = onMoss(client)
  await act(async () => void fireEvent.click(within(await heldRow(view)).getByRole("switch", { name: "Sound" })))
  await act(async () => void fireEvent.click(within(await heldRow(view)).getByRole("switch", { name: "Sound" })))
  const changed = (await heldRow(view)).hasAttribute("data-changed-by-you")
  await act(async () => void fireEvent.click(view.getByRole("radio", { name: /Change 2 settings/ })))
  expect([changed, seen.acts.filter((one) => one.kind === "answer")]).toEqual([false, [{ kind: "answer", ask: proposals.id, version: 1, replies: [{ kind: "picked", labels: ["Change 2 settings"], words: "" }] }]])
})
