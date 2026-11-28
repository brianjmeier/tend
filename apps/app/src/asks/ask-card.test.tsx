import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"

import { AskId, TendyId } from "../../../../packages/protocol/src/index"
import type { Act, AskView } from "../../../../packages/view/src/index"
import { AskCard } from "./ask-card"

afterEach(cleanup)

const WREN = TendyId.spelled("t-tidal-wren")
const CAP = AskId.spelled("ask-cap")

const CARD: AskView = {
  key: CAP,
  ask: CAP,
  who: { id: WREN, name: "Linden", role: "Fixer", palette: "role-2", garden: "Moss" },
  at: "41m",
  version: 3,
  holdsUp: "the rate limiter and the plans page",
  changed: "Changed 10m ago: a cap per user was measured too costly, so a cap per plan replaces it",
  overdue: null,
  title: "Cap per endpoint, or per plan?",
  line: "Cap per endpoint, or per plan?",
  why: null,
  questions: [{ key: "cap-0", words: "Cap per endpoint, or per plan?", options: [{ key: "A", label: "Per endpoint", consequence: "", lean: false }, { key: "B", label: "Per plan", consequence: "", lean: true }], several: false, ownWords: "none" }],
  sendsOnPick: true,
  dismiss: null,
  open: { kind: "open", subject: { kind: "tendy", tendy: WREN } },
  waitsFor: null,
  wentAheadOn: null,
}

test("an ask card says what waiting on it holds up and what changed in it last, and a pick answers the version it shows", () => {
  const acts: Act[] = []
  const view = render(<AskCard ask={CARD} onAct={(act) => void acts.push(act)} opens={false} />)
  expect(view.getByText("Holds up: the rate limiter and the plans page.")).toBeTruthy()
  expect(view.getByText("Changed 10m ago: a cap per user was measured too costly, so a cap per plan replaces it.")).toBeTruthy()
  fireEvent.click(view.getByRole("button", { name: /Per plan/ }))
  expect(acts).toEqual([{ kind: "answer", ask: CAP, version: 3, replies: [{ kind: "picked", labels: ["Per plan"] }] }])
})

test("a program's question on a card says nothing of what it holds up or of a change", () => {
  const view = render(<AskCard ask={{ ...CARD, holdsUp: null, changed: null }} onAct={() => {}} opens={false} />)
  expect([view.queryByText(/^Holds up/), view.queryByText(/^Changed /)]).toEqual([null, null])
})

test("an ask past its time says on its card how far past it is", () => {
  const view = render(<AskCard ask={{ ...CARD, overdue: "Past its time by 12m, and still waiting" }} onAct={() => {}} opens={false} />)
  expect(view.getByText("Past its time by 12m, and still waiting.")).toBeTruthy()
})

test("a card whose question changed starts its picks over and keeps the words being typed", () => {
  const several: AskView = { ...CARD, sendsOnPick: false, questions: CARD.questions.map((one) => ({ ...one, several: true, ownWords: "shown" })) }
  const view = render(<AskCard ask={several} onAct={() => {}} opens={false} />)
  fireEvent.click(view.getByRole("button", { name: /Per endpoint/ }))
  fireEvent.change(view.getByRole("textbox"), { target: { value: "per endpoint, but only for writes" } })
  expect(view.getByRole("button", { name: /Per endpoint/ }).getAttribute("aria-pressed")).toBe("true")
  view.rerender(<AskCard ask={{ ...several, version: 4 }} onAct={() => {}} opens={false} />)
  expect([view.getByRole("button", { name: /Per endpoint/ }).getAttribute("aria-pressed"), (view.getByRole("textbox") as HTMLInputElement).value]).toEqual(["false", "per endpoint, but only for writes"])
})

test("an ask's title of one long unbroken run may break anywhere, so it wraps inside its card", () => {
  const title = "cap-per-endpoint-or-per-plan-for-the-rate-limiter-and-the-plans-page-and-the-refunds-queue"
  const view = render(<AskCard ask={{ ...CARD, title }} onAct={() => {}} opens={false} />)
  expect(view.getByText(title).className.split(" ")).toContain("[overflow-wrap:anywhere]")
})
