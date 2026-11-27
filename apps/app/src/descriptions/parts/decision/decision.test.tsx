import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "@testing-library/react"

import { AskId, TendyId } from "../../../../../../packages/protocol/src/index"
import { FIXTURE_NOW, fixture } from "../../../../../../packages/view/src/fake"
import type { Act, Data } from "../../../../../../packages/view/src/index"
import { Description } from "../../description"
import { LiveData } from "../../live"
import { drawnLive } from "../../../../test-support/descriptions/seen-live"
import { Timed } from "../../../../test-support/descriptions/seen"

afterEach(cleanup)

const answer = (label: string): Act => ({ kind: "answer", ask: AskId.spelled("ask-cap"), replies: [{ kind: "picked", labels: [label] }] })

test("a Decision shows the question, why it is asked, and every option with what it leads to, with nothing picked", () => {
  const { view } = drawnLive('root = Stack("stack", [Decision("ask-cap")])', fixture())
  expect(view.getByRole("heading", { name: "Cap per endpoint, or per plan?" })).toBeTruthy()
  expect(view.getByText("The rate limiter takes one cap.")).toBeTruthy()
  const options = view.getAllByRole("radio")
  expect(options.map((option) => option.getAttribute("aria-checked"))).toEqual(["false", "false"])
  expect(options[1]!.textContent).toContain("One limit covers every call a plan makes.")
  expect(view.getByRole("button", { name: "Pick one to answer" }).hasAttribute("disabled")).toBe(true)
})

test("Enter answers only once something is picked, and sends what was picked", () => {
  const { view, seen } = drawnLive('root = Stack("stack", [Decision("ask-cap")])', fixture())
  const decision = view.getByRole("region", { name: "Cap per endpoint, or per plan?" })
  fireEvent.keyDown(decision, { key: "Enter" })
  expect(seen.acts).toEqual([])
  fireEvent.click(view.getByRole("radio", { name: /Per plan/ }))
  fireEvent.keyDown(view.getByRole("radio", { name: /Per plan/ }), { key: "Enter" })
  expect(seen.acts).toEqual([answer("Per plan")])
})

test("once the answer has gone, the Decision says what was answered, though the ask has left the stream", async () => {
  const { view, seen } = drawnLive('root = Stack("stack", [Decision("ask-cap")])', fixture())
  fireEvent.click(view.getByRole("radio", { name: /Per endpoint/ }))
  fireEvent.click(view.getByRole("button", { name: "Answer" }))
  expect(seen.acts).toEqual([answer("Per endpoint")])
  expect(await view.findByText("You answered: Per endpoint.")).toBeTruthy()
})

test("a Decision whose description names a new ask starts afresh: what was answered or picked for the old ask is not carried to the new one", async () => {
  const acts: Act[] = []
  const tree = (text: string, data: Data) => (
    <LiveData live={{ data, now: FIXTURE_NOW, here: TendyId.spelled("t-juniper"), act: (one) => void acts.push(one) }}>
      <Description text={text} onDo={() => {}} />
    </LiveData>
  )
  const view = render(tree('root = Stack("stack", [Decision("ask-cap")])', fixture()), { wrapper: Timed })
  fireEvent.click(view.getByRole("radio", { name: /Per endpoint/ }))
  fireEvent.click(view.getByRole("button", { name: "Answer" }))
  expect(await view.findByText("You answered: Per endpoint.")).toBeTruthy()
  const planted = fixture()
  view.rerender(tree('root = Stack("stack", [Decision("ask-later")])', { ...planted, asks: planted.asks.filter((one) => one.id !== "ask-cap") }))
  expect([view.queryByText("You answered: Per endpoint."), view.getByText("That question is not waiting on you.") !== null]).toEqual([null, true])
  view.rerender(tree('root = Stack("stack", [Decision("ask-cap")])', fixture()))
  fireEvent.click(view.getByRole("radio", { name: /Per plan/ }))
  view.rerender(tree('root = Stack("stack", [Decision("ask-cap")])', fixture()))
  expect(view.getAllByRole("radio").map((one) => one.getAttribute("aria-checked"))).toEqual(["false", "true"])
})

test("an answer the app refused leaves the Decision open to answer again", async () => {
  const acts: Act[] = []
  const refuse = (act: Act): Promise<void> => {
    acts.push(act)
    return Promise.reject(new Error("refused"))
  }
  const view = render(
    <LiveData live={{ data: fixture(), now: FIXTURE_NOW, here: TendyId.spelled("t-juniper"), act: refuse }}>
      <Description text={'root = Stack("stack", [Decision("ask-cap")])'} onDo={() => {}} />
    </LiveData>,
    { wrapper: Timed },
  )
  fireEvent.click(view.getByRole("radio", { name: /Per plan/ }))
  fireEvent.click(view.getByRole("button", { name: "Answer" }))
  const again = await view.findByRole("button", { name: "Answer" })
  expect(again.hasAttribute("disabled")).toBe(false)
  expect(view.queryByText(/You answered/)).toBeNull()
  expect(acts).toHaveLength(1)
})

test("a Decision whose ask is not waiting draws one plain line", () => {
  const { view } = drawnLive('root = Stack("stack", [Decision("ask-gone")])', fixture())
  expect(view.queryByRole("radio")).toBeNull()
  expect([view.getByText("That question is not waiting on you.").tagName, view.getByText("ask-gone").tagName]).toEqual(["SPAN", "CODE"])
})

test("a picked option takes the leaf wash and a leaf ring, the colour of the press that answers, not an ink outline", () => {
  const { view } = drawnLive('root = Stack("stack", [Decision("ask-cap")])', fixture())
  fireEvent.click(view.getByRole("radio", { name: /Per plan/ }))
  const picked = view.getByRole("radio", { name: /Per plan/ }).className.split(" ")
  expect([picked.includes("bg-accent-wash"), picked.includes("ring-accent"), picked.includes("border-ink")]).toEqual([true, true, false])
})

test("an answer that waits for its link is not told as gone: the Decision stays held and says so, and opens again if the wait ends with the ask still here", async () => {
  const text = 'root = Stack("stack", [Decision("ask-cap")])'
  const waiting = (data: Data): Data => ({ ...data, waiting: [...data.waiting, { id: "call-9", procedure: "asks.answer", about: { kind: "kept", what: "ask", id: "ask-cap" }, machine: "devbox", at: "2026-11-11T11:30:00.000Z", hand: { kind: "person" }, from: { kind: "person" }, refused: null }] })
  const drawnWith = (data: Data) => (
    <LiveData live={{ data, now: FIXTURE_NOW, here: TendyId.spelled("t-juniper"), act: () => Promise.resolve() }}>
      <Description text={text} onDo={() => {}} />
    </LiveData>
  )
  const view = render(drawnWith(fixture()), { wrapper: Timed })
  fireEvent.click(view.getByRole("radio", { name: /Per plan/ }))
  fireEvent.click(view.getByRole("button", { name: "Answer" }))
  view.rerender(drawnWith(waiting(fixture())))
  await act(async () => {})
  expect([view.queryByText(/You answered/), view.getByText("Your answer waits for the link to devbox.") !== null, view.getByRole("button", { name: "Answer" }).hasAttribute("disabled")]).toEqual([null, true, true])
  view.rerender(drawnWith(fixture()))
  await act(async () => {})
  expect([view.queryByText(/You answered/), view.getByRole("button", { name: "Answer" }).hasAttribute("disabled")]).toEqual([null, false])
})
