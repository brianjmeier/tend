import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { FIXTURE_NOW, fixture } from "../../../../../../packages/view/src/fake"
import { Description } from "../../description"
import { GARDEN_IN_VIEW, LiveData } from "../../live"
import { WINDOW_REACH } from "../../../kit/offered"
import { Reached } from "../../../../test-support/reach"
import { Timed } from "../../../../test-support/descriptions/seen"
import { drawnLiveAt, recordedActs } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const FERN = TendyId.spelled("t-fern")

test("Strips offers to lock or discard the changes to the garden's layout", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Strips()])', fixture(), FERN)
  expect(view.getByText("1 change to this layout")).toBeTruthy()
  fireEvent.click(view.getByRole("button", { name: "Discard" }))
  fireEvent.click(view.getByRole("button", { name: "Lock layout" }))
  expect(seen.acts).toEqual([
    { kind: "discard", tendy: FERN },
    { kind: "lock", tendy: FERN },
  ])
})

test("Strips says quietly that automations are off, with Open settings for that garden, and nothing of the layout when it is locked", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Strips()])', fixture(), TendyId.spelled("t-juniper"))
  expect([view.getByText("Automations off") !== null, view.queryByText(/to this layout/), view.container.querySelector(".bg-accent-wash")]).toEqual([true, null, null])
  fireEvent.click(view.getByRole("button", { name: "Open settings" }))
  expect(seen.acts).toEqual([{ kind: "settings", garden: TendyId.spelled("t-juniper") }])
})

test("Strips says automations are on, with Open settings, in a garden whose setting differs from the one above", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Strips()])', fixture(), TendyId.spelled("t-moss"))
  expect([view.queryByText("Automations off"), view.getByText("Automations on") !== null]).toEqual([null, true])
  fireEvent.click(view.getByRole("button", { name: "Open settings" }))
  expect(seen.acts).toEqual([{ kind: "settings", garden: TendyId.spelled("t-moss") }])
})

test("Strips says nothing of automations in a garden that only inherits them", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Strips()])', fixture(), FERN)
  expect([view.queryByText(/^Automations/), view.queryByRole("button", { name: "Open settings" })]).toEqual([null, null])
})

test("Strips offers to change the garden's repository as presses, no card: the folder itself is the Head's", () => {
  const view = render(
    <Reached reach={WINDOW_REACH}>
      <LiveData live={{ data: fixture(), now: FIXTURE_NOW, here: FERN, inView: GARDEN_IN_VIEW, act: recordedActs(() => Promise.resolve({ kind: "done" } as never)).acts }}>
        <Description text={'root = Stack("stack", [Strips()])'} onDo={() => {}} />
      </LiveData>
    </Reached>,
    { wrapper: Timed },
  )
  expect(view.container.querySelector("[data-repository-line]")?.getAttribute("data-repository-line")).toBe("t-fern")
  expect(view.getByRole("button", { name: "Change" })).toBeTruthy()
  expect(view.queryByText("/Users/you/code/shelf")).toBeNull()
  expect(view.container.querySelector("[data-repository-line]")!.className.split(" ").filter((name) => ["border", "rounded-pane", "bg-card"].includes(name))).toEqual([])
})

test("at Home, where the repository is chosen, Strips offers Change and Use the default, and Use the default writes it back", async () => {
  const written: unknown[] = []
  const view = render(
    <Reached reach={WINDOW_REACH}>
      <LiveData live={{ data: fixture(), now: FIXTURE_NOW, here: TendyId.spelled("t-juniper"), inView: GARDEN_IN_VIEW, act: recordedActs((name: string, input: unknown) => (written.push([name, input]), Promise.resolve({ kind: "done" } as never))).acts }}>
        <Description text={'root = Stack("stack", [Strips()])'} onDo={() => {}} />
      </LiveData>
    </Reached>,
    { wrapper: Timed },
  )
  expect([view.getByRole("button", { name: "Change" }) !== null, view.getByRole("button", { name: "Use the default" }) !== null]).toEqual([true, true])
  fireEvent.click(view.getByRole("button", { name: "Use the default" }))
  expect(written).toEqual([["settings.write", { tendy: "t-juniper", id: "repository", path: [], value: null }]])
})

test("Strips sits as one wrapping row of quiet words and presses, never a full-width band, and nothing warm", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Strips()])', fixture(), FERN)
  const strips = view.container.querySelector("[data-strips]")!.className.split(" ")
  const layout = view.container.querySelector("[data-layout]")!.className
  expect([strips.includes("flex-wrap"), strips.includes("-mx-2"), layout.includes("amber"), layout.includes("rounded-pane")]).toEqual([true, false, false, false])
})

test("Strips' Use the default sends the garden's repository, emptied, as an act", async () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Strips()])', fixture(), TendyId.spelled("t-juniper"))
  await act(async () => fireEvent.click(view.getByRole("button", { name: "Use the default" })))
  expect(seen.acts.map((one) => (one.kind === "setRepository" ? [one.garden, one.value] : one.kind))).toEqual([["t-juniper", null]])
})
