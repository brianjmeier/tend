import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import { answered, fakeClient } from "../../../../packages/client/src/fake"
import { TendyId } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"
import { FIXTURE_NOW, fixture } from "../../../../packages/view/src/fake"
import { manualClock, seqIds } from "../../../../packages/world/src/fake"
import { NOWHERE } from "../shell/tabs"
import { pickingNothing } from "../../test-support/files"
import { fakeScroll } from "../../test-support/scroll"
import { fakeVisibility } from "../../test-support/visibility"
import { OverlayApp } from "./overlay-app"
import type { TrayPort, TrayShown } from "./tray"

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
  }
  return { tray, asked, told: (shown: TrayShown) => act(() => heard.forEach((each) => each(shown))) }
}

const calm = (data: Data): Data => ({ ...data, tendies: data.tendies.map((tendy) => (tendy.state.kind === "waitingOnYou" ? { ...tendy, state: { kind: "idle" } } : tendy)) })

const mounted = (data: Data) => {
  const client = fakeClient({
    live: [{ kind: "stand", epoch: "e-1", n: 0, page: { rows: [], older: null, newer: null }, open: [], queued: [] }],
    reachable: true,
    stream: [data],
    script: { "tendies.say": () => answered({ kind: "done", done: { said: true } }), "tendies.transcript": () => answered({ rows: [], older: null, newer: null }), "tendies.picks": () => answered({ entries: [], ladders: ["agents"] }) },
  })
  const { tray, asked, told } = fakeTray()
  const view = render(
    <OverlayApp
      client={client}
      clock={manualClock(FIXTURE_NOW)}
      ids={seqIds()}
      viewer={{ timeZone: "UTC", locale: "en-US" }}
      leaves={{ random: () => 0, still: () => true }}
      scroll={fakeScroll()}
      visibility={fakeVisibility()}
      files={pickingNothing}
      stashes={() => NOWHERE}
      tray={tray}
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
    fireEvent.click(body().getByRole("button", { name: "Talk to Home" }))
    expect([asked, body().queryByRole("textbox", { name: "Message" })]).toEqual([["press"], null])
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
    expect(asked).toEqual(["put away"])
    told({ kind: "away" })
    expect(body().queryByRole("textbox", { name: "Message" })).toBeNull()
  })

  test("carried past a few points it asks the shell to drag the window and is not pressed", async () => {
    const { asked } = mounted(fixture())
    const press = body().getByRole("button", { name: "Talk to Home" })
    fireEvent.pointerDown(press, { button: 0, clientX: 10, clientY: 10 })
    fireEvent.pointerMove(press, { clientX: 11, clientY: 10 })
    fireEvent.pointerMove(press, { clientX: 30, clientY: 10 })
    fireEvent.pointerMove(press, { clientX: 40, clientY: 10 })
    fireEvent.click(press)
    expect(asked).toEqual(["drag"])
  })
})
