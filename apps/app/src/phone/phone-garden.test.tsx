import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import { answered, failed, fakeClient, type FakeClient, type Script } from "../../../../packages/client/src/fake"
import { PHONE_CALLS } from "../../../../packages/protocol/src/phone"
import { PROCEDURES, TendyId, type ProcedureName } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"
import { FIXTURE_NOW, fixture } from "../../../../packages/view/src/fake"
import { manualClock, seqIds } from "../../../../packages/world/src/fake"
import { NO_ALERTS } from "../asks/alerts"
import { revealInBrowser } from "../files/downloads"
import { GardenApp, HOME_OPENING } from "../garden-app"
import { NOWHERE } from "../shell/tabs"
import { RESTING_APPEARANCE } from "../../test-support/appearance"
import { frame } from "../../test-support/dom"
import { pickingNothing } from "../../test-support/files"
import { heldScreens } from "../../test-support/screens"
import { fakeScroll } from "../../test-support/scroll"
import { RELAY_REACH } from "./phone-app"

afterEach(cleanup)

const MOSS = TendyId.spelled("t-moss")

const REFUSED_WORDS = "not one a phone may call"

const doorRefuses: Script = Object.fromEntries((Object.keys(PROCEDURES) as ProcedureName[]).filter((name) => !PHONE_CALLS.has(name)).map((name) => [name, () => failed(403, "unauthorized", `${name} is ${REFUSED_WORDS}`)]))

const PHONE_SCRIPT: Script = {
  ...doorRefuses,
  "tendies.transcript": () => answered({ rows: [], older: null, newer: null }),
  "tendies.say": () => answered({ kind: "sent" }),
  "asks.answer": (input) => answered({ ask: input.ask, by: "person", at: "2026-11-11T11:00:00.000Z", replies: input.replies, undoUntil: "2026-11-11T11:00:10.000Z" }),
}

const outsideOf = (client: FakeClient): readonly string[] => client.calls.map((call) => call.name).filter((name) => !PHONE_CALLS.has(name))

const mountedOnPhone = (data: Data = fixture()) => {
  const client = fakeClient({ live: [], reachable: true, stream: [data], script: PHONE_SCRIPT })
  render(
    <GardenApp
      stashes={() => NOWHERE}
      client={client}
      clock={manualClock(FIXTURE_NOW)}
      every={() => () => {}}
      opening={HOME_OPENING}
      viewer={{ timeZone: "UTC", locale: "en-US" }}
      outside={{ open: () => {}, copy: async () => {}, file: async () => ({ kind: "opened" }) }}
      leaves={{ random: () => 0, still: () => false }}
      appearance={RESTING_APPEARANCE}
      ids={seqIds()}
      scroll={fakeScroll()}
      files={pickingNothing}
      reveal={revealInBrowser}
      alerts={NO_ALERTS}
      updates={null}
      screens={heldScreens("phone", "one")}
      offered={RELAY_REACH.offered}
      tellsTheLine={RELAY_REACH.tellsTheLine}
    />,
  )
  return client
}

const body = () => within(document.body)
const region = (id: string): HTMLElement => document.querySelector(`[data-region="${id}"]`) as HTMLElement
const gardenLine = (id: TendyId): HTMLElement | null => document.querySelector(`[data-region="gardens"] [data-garden="${id}"]`)
const settled = () => act(async () => frame())

describe("the garden through the phone's door", () => {
  test("asks for nothing a phone may not call while the list, a Tendy's page, the composer, an ask, the palette and settings are walked, and draws no refusal", async () => {
    const client = mountedOnPhone()
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull())
    await settled()

    const ask = fixture().asks[0]!
    const card = region("asks").querySelector(`[data-ask="${ask.id}"]`) as HTMLElement
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: "B · Per plan" }))
      await frame()
    })

    fireEvent.click(gardenLine(MOSS)!)
    const talk = await waitFor(() => body().getByRole("region", { name: "Conversation with moss" }))
    await settled()
    expect([within(talk).queryByRole("button", { name: "Attach" }), talk.querySelector("[data-route-press]"), within(talk).queryByRole("button", { name: /^Stop/ }), within(talk).getByRole("button", { name: "Send" }).tagName]).toEqual([null, null, null, "BUTTON"])
    const box = within(talk).getByRole("textbox", { name: "Message" })
    fireEvent.change(box, { target: { value: "carry on with the limits" } })
    await act(async () => {
      fireEvent.keyDown(box, { key: "Enter" })
      await frame()
    })
    fireEvent.click(body().getByRole("button", { name: "Back to the list" }))
    await settled()

    await act(async () => {
      fireEvent.keyDown(document.body, { key: "k", metaKey: true })
      await frame()
    })
    const palette = within(body().getByRole("dialog", { name: "Jump to a garden or a Tendy" }))
    expect(["Spawn a Tendy", "Archive", "Health"].filter((action) => palette.queryAllByRole("option").some((option) => option.textContent?.startsWith(action)))).toEqual([])
    await act(async () => {
      fireEvent.keyDown(document.body, { key: "Escape" })
      await frame()
    })

    fireEvent.click(body().getByRole("button", { name: "Settings" }))
    await settled()
    await settled()
    expect(body().queryByRole("navigation", { name: "Settings sections" })).toBeNull()

    expect(client.calls.filter((call) => call.name === "tendies.say").length).toBe(1)
    expect(client.calls.filter((call) => call.name === "asks.answer").length).toBe(1)
    expect([...new Set(outsideOf(client))]).toEqual([])
    expect(document.body.textContent?.includes(REFUSED_WORDS)).toBe(false)
  })

  test("the list offers nothing a phone may not do: no row menu, no terminal, no deciding proposals, no dropping a waiting call, no way into the Mac's settings", async () => {
    mountedOnPhone()
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull())
    await settled()
    const presses = [...document.querySelectorAll("button")].map((one) => one.getAttribute("aria-label") ?? one.textContent ?? "")
    expect(presses.filter((name) => ["More", "Open terminal", "Keep", "Drop", "Delete", "Open settings", "Spawn a Tendy"].includes(name) || name.startsWith("Drop "))).toEqual([])
    expect(document.querySelector('[data-automations="off"]')?.textContent).toBe("Automations are off. Nothing here starts by itself.")
  })

  test("a refusal that happens anyway is one plain sentence", async () => {
    mountedOnPhone()
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull())
    await act(async () => {
      fireEvent.keyDown(document.body, { key: "k", metaKey: true })
      await frame()
    })
    expect(document.body.textContent?.includes(REFUSED_WORDS)).toBe(false)
  })
})

describe("a daemon with no Home, through the phone's door", () => {
  test("says Home is started on the Mac and how, never the Mac's set-up, and opens the garden by itself once Home is there", async () => {
    const noHome: Data = { ...fixture(), tendies: [], asks: [], waiting: [], machines: [{ kind: "here", machine: "local" }] }
    const client = mountedOnPhone(noHome)
    await waitFor(() => expect(body().getByRole("heading", { name: "Home is not started on the Mac yet" })).toBeDefined())
    expect([body().getByText("Start it there: open Tend Gardens on the Mac and press “Start Home here”. This phone opens the garden by itself once Home is there.").tagName, body().queryByText("Where should Home run?")]).toEqual(["P", null])
    await act(async () => client.show(fixture()))
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull())
    expect([...new Set(outsideOf(client))]).toEqual([])
  })
})
