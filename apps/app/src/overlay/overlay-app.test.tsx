import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import { answered, fakeClient } from "../../../../packages/client/src/fake"
import { TendyId } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"
import { FIXTURE_NOW, fixture } from "../../../../packages/view/src/fake"
import { manualClock, seqIds } from "../../../../packages/world/src/fake"
import { sendsKey, type Stashes } from "../composer/stash"
import { NOWHERE, type Place } from "../shell/tabs"
import { pickingNothing } from "../../test-support/files"
import { fakeScroll } from "../../test-support/scroll"
import { fakeVisibility } from "../../test-support/visibility"
import { OverlayApp } from "./overlay-app"
import { AT_REST, type TrayPort, type TrayShown } from "./tray"
import { memoryNotes } from "../../test-support/starts"
import { fakeStored } from "../stored/fake"
import { RESTING_APPEARANCE } from "../../test-support/appearance"

afterEach(cleanup)

const JUNIPER = TendyId.spelled("t-juniper")

const body = () => within(document.body)

const fakeTray = () => {
  const asked: string[] = []
  const heard: ((shown: TrayShown) => void)[] = []
  const tray: TrayPort = {
    watch: (shown) => {
      heard.push(shown)
      return () => {}
    },
    press: () => void asked.push("press"),
    putAway: () => void asked.push("put away"),
    drag: () => void asked.push("drag"),
    holds: (kind) => void asked.push(`holds ${kind}`),
  }
  return { tray, asked, told: (shown: TrayShown) => act(() => heard.forEach((each) => each(shown))) }
}

const calm = (data: Data): Data => ({ ...data, asks: [], waiting: [], tendies: data.tendies.map((tendy) => (tendy.state.kind === "waitingOnYou" ? { ...tendy, state: { kind: "idle" } } : tendy)) })

const mounted = (data: Data | null) => mountedWith(data, () => NOWHERE)

const mountedWith = (data: Data | null, stashes: Stashes) => {
  const client = fakeClient({
    live: [{ kind: "stand", epoch: "e-1", n: 0, page: { rows: [], older: null, newer: null }, open: [], queued: [] }],
    reachable: data !== null,
    stream: data === null ? [] : [data],
    script: { "tendies.say": () => answered({ kind: "done", done: { said: true } }), "tendies.transcript": () => answered({ rows: [], older: null, newer: null }), "tendies.picks": () => answered({ entries: [], ladders: ["agents"] }) },
  })
  const { tray, asked, told } = fakeTray()
  const view = render(
    <OverlayApp
      client={client}
      clock={manualClock(FIXTURE_NOW)}
      starts={memoryNotes().notes}
      stored={fakeStored()}
      ids={seqIds()}
      viewer={{ timeZone: "UTC", locale: "en-US" }}
      leaves={{ random: () => 0, still: () => true }}
      scroll={fakeScroll()}
      visibility={fakeVisibility()}
      files={pickingNothing}
      stashes={stashes}
      tray={tray}
      appearance={RESTING_APPEARANCE}
      platform="other"
    />,
  )
  return { view, client, asked, told }
}

const sprite = async (): Promise<HTMLElement> => waitFor(() => document.querySelector<HTMLElement>('[data-sprite="home"]') ?? Promise.reject(new Error("no sprite")))

describe("Home's Tendy over your other windows", () => {
  test("at rest it is Home's sprite alone, posed as Home's own corner Tendy is: presenting while anything waits on you", async () => {
    const { view } = mounted(fixture())
    expect((await sprite()).dataset.pose).toBe("presenting")
    expect(view.container.textContent).toBe("")
    cleanup()
    mounted(calm(fixture()))
    await waitFor(async () => expect((await sprite()).dataset.pose).toBe("quiet"))
  })

  test("a press asks the shell to open the tray, and nothing opens until the shell says it is open", async () => {
    const { asked } = mounted(fixture())
    await waitFor(() => expect(asked).toContain("holds talk"))
    fireEvent.click(body().getByRole("button", { name: "Talk to Home" }))
    expect([asked.filter((one) => !one.startsWith("holds")), body().queryByRole("textbox", { name: "Message" })]).toEqual([["press"], null])
  })

  test("with no Home yet, open it holds one plain line saying so, tells the shell it holds a line, and Escape still puts it away", async () => {
    const { asked, told } = mounted({ ...fixture(), tendies: [] })
    await sprite()
    told({ kind: "open", left: true, up: true })
    const line = await body().findByText("Home has not started yet")
    await waitFor(() => expect(document.activeElement).toBe(body().getByRole("button", { name: "Talk to Home" })))
    fireEvent.keyDown(line, { key: "Escape", code: "Escape" })
    expect([asked, body().queryByRole("textbox", { name: "Message" })]).toEqual([["holds line", "put away"], null])
  })

  test("with the daemon not answering, open it says that in its one line", async () => {
    const { asked, told } = mounted(null)
    await sprite()
    told({ kind: "open", left: false, up: false })
    expect([(await body().findByText("Tend's daemon is not answering")).tagName, asked]).toEqual(["P", ["holds line"]])
  })

  test("open, it holds Home's conversation with the keyboard in its field, and what you send reaches Home", async () => {
    const { client, told } = mounted(fixture())
    await sprite()
    told({ kind: "open", left: true, up: true })
    const field = (await body().findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement
    await waitFor(() => expect(document.activeElement).toBe(field))
    fireEvent.change(field, { target: { value: "tidy the release notes" } })
    fireEvent.keyDown(field, { key: "Enter", code: "Enter" })
    await waitFor(() => expect(client.calls.filter((call) => call.name === "tendies.say").map((call) => (call.input as { tendy: string; words: string }).tendy)).toEqual([JUNIPER]))
  })

  test("Escape asks the shell to put it away, and the shell saying away closes the tray", async () => {
    const { asked, told } = mounted(fixture())
    await sprite()
    told({ kind: "open", left: false, up: false })
    const field = await body().findByRole("textbox", { name: "Message" })
    fireEvent.keyDown(field, { key: "Escape", code: "Escape" })
    expect(asked.filter((one) => one === "put away")).toEqual(["put away"])
    told({ kind: "away", left: false, up: false })
    expect(body().queryByRole("textbox", { name: "Message" })).toBeNull()
  })

  test("Escape with the route picker open closes the picker and leaves the tray open; the next Escape puts it away", async () => {
    const { asked, told } = mounted(fixture())
    await sprite()
    told({ kind: "open", left: false, up: false })
    fireEvent.click(await body().findByRole("button", { name: /^Choose the program and model\./ }))
    const picker = await body().findByRole("dialog", { name: "What Juniper runs on" })
    fireEvent.keyDown(picker, { key: "Escape", code: "Escape" })
    await waitFor(() => expect(body().queryByRole("dialog", { name: "What Juniper runs on" })).toBeNull())
    expect(asked.filter((one) => one === "put away")).toEqual([])
    fireEvent.keyDown(body().getByRole("textbox", { name: "Message" }), { key: "Escape", code: "Escape" })
    expect(asked.filter((one) => one === "put away")).toEqual(["put away"])
  })

  test("its unlanded lines are kept apart from the window's: it brings back only its own, and a window's kept line is left as it was", async () => {
    const kept = new Map<string, string>()
    const placeOf = (key: string): Place => ({ read: () => kept.get(key) ?? null, write: (text) => void kept.set(key, text) })
    const lineOf = (id: string, words: string): string => JSON.stringify([{ id, words, goes: "now", files: [], why: "The page closed before Tend answered." }])
    kept.set(sendsKey(JUNIPER, "window"), lineOf("id-window", "sweep the porch"))
    kept.set(sendsKey(JUNIPER, "overlay"), lineOf("id-overlay", "water the ferns"))
    const { told } = mountedWith(fixture(), placeOf)
    await sprite()
    told({ kind: "open", left: true, up: true })
    const line = (await body().findByText("Not delivered")).closest("[data-not-delivered]") as HTMLElement
    expect(body().getAllByText("Not delivered").length).toBe(1)
    expect(body().queryByText("sweep the porch")).toBeNull()
    expect(body().getByText("water the ferns")).toBeDefined()
    fireEvent.click(within(line).getByRole("button", { name: "Delete" }))
    await waitFor(() => expect(body().queryByText("Not delivered")).toBeNull())
    expect([kept.get(sendsKey(JUNIPER, "overlay")), kept.get(sendsKey(JUNIPER, "window"))]).toEqual(["[]", lineOf("id-window", "sweep the porch")])
  })

  test("the sprite fills the window it rests in whether the tray is away or open", async () => {
    const { told } = mounted(fixture())
    await sprite()
    const press = body().getByRole("button", { name: "Talk to Home" })
    const sized = (): readonly string[] => [press.style.width, press.style.height]
    const resting = [`${AT_REST.width}px`, `${AT_REST.height}px`]
    expect(sized()).toEqual(resting)
    told({ kind: "open", left: true, up: true })
    await body().findByRole("textbox", { name: "Message" })
    expect(sized()).toEqual(resting)
  })

  test("it is laid out toward where the tray will open before it opens, and stays that way when the tray is put away", async () => {
    const { told } = mounted(fixture())
    await sprite()
    const laid = (): readonly boolean[] => {
      const classes = document.querySelector("[data-overlay]")?.classList
      return [classes?.contains("flex-col-reverse") ?? false, classes?.contains("items-end") ?? false]
    }
    told({ kind: "away", left: true, up: true })
    expect(laid()).toEqual([true, true])
    told({ kind: "open", left: true, up: true })
    await body().findByRole("textbox", { name: "Message" })
    expect(laid()).toEqual([true, true])
    told({ kind: "away", left: true, up: true })
    expect([laid(), body().queryByRole("textbox", { name: "Message" })]).toEqual([[true, true], null])
    told({ kind: "away", left: false, up: false })
    expect(laid()).toEqual([false, false])
  })

  test("carried past a few points it asks the shell to drag the window and is not pressed", async () => {
    const { asked } = mounted(fixture())
    const press = body().getByRole("button", { name: "Talk to Home" })
    fireEvent.pointerDown(press, { button: 0, clientX: 10, clientY: 10 })
    fireEvent.pointerMove(press, { clientX: 11, clientY: 10 })
    fireEvent.pointerMove(press, { clientX: 30, clientY: 10 })
    fireEvent.pointerMove(press, { clientX: 40, clientY: 10 })
    fireEvent.click(press)
    expect(asked.filter((one) => !one.startsWith("holds"))).toEqual(["drag"])
  })

  test("carried while the chat is open it carries the chat along and does not close it", async () => {
    const { asked, told } = mounted(fixture())
    await sprite()
    told({ kind: "open", left: true, up: true })
    await body().findByRole("textbox", { name: "Message" })
    const press = body().getByRole("button", { name: "Talk to Home" })
    fireEvent.pointerDown(press, { button: 0, clientX: 10, clientY: 10 })
    fireEvent.pointerMove(press, { clientX: 40, clientY: 10 })
    fireEvent.click(press)
    expect([asked.filter((one) => !one.startsWith("holds")), body().queryByRole("textbox", { name: "Message" }) !== null]).toEqual([["drag"], true])
  })
})
