import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react"

import { answered, fakeClient, type FakeClient } from "../../../../packages/client/src/fake"
import { homeMovesOf, MoveHome, type HomeIs } from "./move-home"
import { WRITES_AT_ONCE, type AskedChange, type AsksFirst } from "./readers"

afterEach(cleanup)

const moving = (answer: () => unknown): FakeClient => fakeClient({ reachable: true, stream: [], live: [], script: { "tendies.moveHome": () => answered(answer()) } })

const stopping = (answers: readonly unknown[]): FakeClient => {
  let at = 0
  return fakeClient({ reachable: true, stream: [], live: [], script: { "tendies.stopMove": () => answered(answers[Math.min((at += 1) - 1, answers.length - 1)]) } })
}

const stops = (client: FakeClient): readonly unknown[] => client.calls.filter((one) => one.name === "tendies.stopMove").map((one) => one.input)

const WAITING: HomeIs = { kind: "moving", from: "local", to: "devbox" }

const WAITS_WORDS = "Home is moving to devbox and waits for it to answer."

const TOOK: HomeIs = { kind: "took", from: "local", to: "devbox" }

const TOOK_WORDS = "devbox took Home before the stop reached it. Home takes no turn on either machine until you choose where it stays."

const MOVED = { kind: "done", done: { moved: "devbox" } }

const ELSEWHERE: HomeIs = { kind: "elsewhere", on: "local" }

const pressesIn = (view: ReturnType<typeof render>): readonly string[] => [...view.container.querySelectorAll("button")].map((button) => `${button.textContent}:${button.querySelector("svg") === null ? "bare" : "glyph"}`)

const moves = (client: FakeClient): readonly unknown[] => client.calls.filter((one) => one.name === "tendies.moveHome").map((one) => one.input)

describe("Home's row on a machine's group", () => {
  test("before the machine is heard from it shows no Home row", () => {
    const view = render(<MoveHome moves={homeMovesOf(moving(() => MOVED).call)} machine="devbox" name="devbox" home={{ kind: "unheard" }} asks={WRITES_AT_ONCE} />)
    expect(view.container.querySelector("[data-move-home]")).toBeNull()
  })

  test("on the machine Home runs on it names that machine, never here, and offers no move", () => {
    const view = render(<MoveHome moves={homeMovesOf(moving(() => MOVED).call)} machine="devbox" name="devbox" home={{ kind: "here" }} asks={WRITES_AT_ONCE} />)
    expect([view.getByText("Home runs on devbox.").textContent, view.queryByText(/here/), pressesIn(view)]).toEqual(["Home runs on devbox.", null, []])
  })

  test("on another machine it offers Move Home here with a glyph, asks once more saying what moves, what stays behind and what Stop does, with the verb not in the danger colour, and moves only once confirmed", async () => {
    const client = moving(() => MOVED)
    const view = render(<MoveHome moves={homeMovesOf(client.call)} machine="devbox" name="devbox" home={ELSEWHERE} asks={WRITES_AT_ONCE} />)
    expect([view.getByText("Home runs on the machine you sit at.").textContent, pressesIn(view)]).toEqual(["Home runs on the machine you sit at.", ["Move Home here:glyph"]])
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Move Home here" })))
    const dialog = view.getByRole("alertdialog", { name: "Move Home to devbox?" })
    expect([...dialog.querySelectorAll("p")].map((line) => line.textContent)).toEqual([
      "Home moves to devbox with its settings, its board with everything that waits on you, and the text of its conversation. It goes on there in a new conversation on devbox's own programs.",
      "Its gardens stay on the machines they run on and stay Home's gardens. Secrets stay where they were given: if Home needs any again on devbox, the move names them.",
      "Its program pin and the settings kept per machine, such as MCP servers, stay on the machine it leaves: on devbox, Home uses devbox's own.",
      "Home must be resting: while it is in a turn, the move is refused.",
      "While the move waits for devbox, Stop the move asks devbox: if it has not taken Home, Home stays where it runs; if it has, you choose where Home stays.",
    ])
    expect(view.getByRole("button", { name: "Move Home" }).className.includes("text-red")).toBe(false)
    expect(moves(client)).toEqual([])
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Move Home" })))
    expect([moves(client), view.queryByRole("alertdialog")]).toEqual([[{ machine: "devbox" }], null])
  })

  test("Cancel moves nothing", async () => {
    const client = moving(() => MOVED)
    const view = render(<MoveHome moves={homeMovesOf(client.call)} machine="devbox" name="devbox" home={ELSEWHERE} asks={WRITES_AT_ONCE} />)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Move Home here" })))
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Cancel" })))
    expect([moves(client), view.queryByRole("alertdialog")]).toEqual([[], null])
  })

  test("while the move runs the row says so and offers no press", async () => {
    const client = moving(() => MOVED)
    const view = render(<MoveHome moves={homeMovesOf(client.call)} machine="devbox" name="devbox" home={ELSEWHERE} asks={WRITES_AT_ONCE} />)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Move Home here" })))
    const release = client.holds()
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Move Home" })))
    const during = [view.getByRole("status").textContent, pressesIn(view)]
    await act(async () => release())
    await waitFor(() => expect(view.queryByRole("status")).toBeNull())
    expect(during).toEqual(["Moving Home to devbox.", []])
  })

  test("a refused move shows the daemon's words whole under the row, and the press stays", async () => {
    const why = "Home is in a turn, so it was not moved: wait for the turn to end, or stop it, then move Home."
    const client = moving(() => ({ kind: "refused", refusal: { kind: { kind: "invalid" }, why } }))
    const view = render(<MoveHome moves={homeMovesOf(client.call)} machine="devbox" name="devbox" home={ELSEWHERE} asks={WRITES_AT_ONCE} />)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Move Home here" })))
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Move Home" })))
    await waitFor(() => expect(view.getByRole("alert").textContent).toBe(why))
    expect(pressesIn(view)).toEqual(["Move Home here:glyph"])
  })

  test("a move that names secrets to give again says so in its words, once Home shows on its new machine", async () => {
    const secrets = "Secrets never cross between machines, so give this one again on devbox for Home to use there: GitHub token. It stays given on the machine Home left."
    const client = moving(() => ({ kind: "done", done: { moved: "devbox", secrets } }))
    const view = render(<MoveHome moves={homeMovesOf(client.call)} machine="devbox" name="devbox" home={ELSEWHERE} asks={WRITES_AT_ONCE} />)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Move Home here" })))
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Move Home" })))
    await waitFor(() => expect(view.getByText(secrets)).toBeTruthy())
    view.rerender(<MoveHome moves={homeMovesOf(client.call)} machine="devbox" name="devbox" home={{ kind: "here" }} asks={WRITES_AT_ONCE} />)
    expect([view.getByText("Home runs on devbox.").textContent, view.getByText(secrets).textContent, pressesIn(view)]).toEqual(["Home runs on devbox.", secrets, []])
  })

  test("a move answered as waiting adds no words of its own, and once the data shows it waiting it is drawn in the waiting colour and never as an error, with one press to stop it", async () => {
    const client = moving(() => ({ kind: "queued", condition: { waitsFor: "devbox to answer: Home rests where it runs without taking a turn until then, and moves as soon as it answers", on: { kind: "delivery" } } }))
    const view = render(<MoveHome moves={homeMovesOf(client.call)} machine="devbox" name="devbox" home={ELSEWHERE} asks={WRITES_AT_ONCE} />)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Move Home here" })))
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Move Home" })))
    await waitFor(() => expect(view.queryByText("Moving Home to devbox.")).toBeNull())
    view.rerender(<MoveHome moves={homeMovesOf(client.call)} machine="devbox" name="devbox" home={WAITING} asks={WRITES_AT_ONCE} />)
    const waiting = view.getByText(WAITS_WORDS)
    expect([waiting.getAttribute("role"), waiting.className.includes("text-amber"), view.queryByRole("alert"), pressesIn(view)]).toEqual(["status", true, null, ["Stop the move:glyph"]])
  })

  test("a move the data shows waiting offers Stop the move; devbox never took Home, so the stop says Home stays where it runs", async () => {
    const client = stopping([{ kind: "done", done: { stopped: "devbox" } }])
    const view = render(<MoveHome moves={homeMovesOf(client.call)} machine="devbox" name="devbox" home={WAITING} asks={WRITES_AT_ONCE} />)
    expect([view.getByText(WAITS_WORDS).className.includes("text-amber"), pressesIn(view)]).toEqual([true, ["Stop the move:glyph"]])
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Stop the move" })))
    await waitFor(() => expect(view.getByText("Home was not moved, and stays awake where it runs.")).toBeTruthy())
    expect(stops(client)).toEqual([{ choice: "ask" }])
  })

  test("Stop the move hands the gate words naming Home and the machine, and a gate that says no stops nothing", async () => {
    const said: AskedChange[] = []
    const refuses: AsksFirst = async (change) => {
      said.push(await change())
      return false
    }
    const client = stopping([{ kind: "done", done: { stopped: "devbox" } }])
    const view = render(<MoveHome moves={homeMovesOf(client.call)} machine="devbox" name="devbox" home={WAITING} asks={refuses} />)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Stop the move" })))
    expect([said, stops(client)]).toEqual([[{ title: "Stop moving Home to devbox?", why: "Home holds every garden" }], []])
  })

  test("devbox does not answer the stop: its words show whole, drawn as waiting and never as an error, and Keep Home where it runs asks once more with what can be lost before it keeps Home, then adds only what the row does not say", async () => {
    const why = "The move still waits: devbox does not answer, so it cannot say whether it took Home."
    const client = stopping([{ kind: "refused", refusal: { kind: { kind: "unreachable" }, why } }, { kind: "done", done: { kept: "devbox" } }])
    const view = render(<MoveHome moves={homeMovesOf(client.call)} machine="devbox" name="devbox" home={WAITING} asks={WRITES_AT_ONCE} />)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Stop the move" })))
    await waitFor(() => expect(view.getByText(why)).toBeTruthy())
    expect([view.getByText(why).closest("[role]")?.getAttribute("role"), view.queryByRole("alert"), pressesIn(view)]).toEqual(["status", null, ["Stop the move:glyph", "Keep Home where it runs:glyph"]])
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Keep Home where it runs" })))
    const dialog = view.getByRole("alertdialog", { name: "Keep Home where it runs?" })
    expect([...dialog.querySelectorAll("p")].map((line) => line.textContent)).toEqual([
      "devbox does not answer, so it cannot say whether it took Home.",
      "If it did, that copy has taken no turn and no change, and devbox drops it as soon as it is heard again, so nothing is lost with it.",
      "Home goes on where it runs now, from where it was when the move began.",
    ])
    expect(stops(client)).toEqual([{ choice: "ask" }])
    expect(view.getByRole("button", { name: "Keep Home" }).className.includes("text-red")).toBe(false)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Keep Home" })))
    await waitFor(() => expect(stops(client)).toEqual([{ choice: "ask" }, { choice: "keep" }]))
    view.rerender(<MoveHome moves={homeMovesOf(client.call)} machine="devbox" name="devbox" home={ELSEWHERE} asks={WRITES_AT_ONCE} />)
    expect(view.container.textContent).toBe("HomeHome runs on the machine you sit at.Move Home hereIf devbox took Home, its copy there is dropped when devbox is heard again.")
  })

  test("under the machine Home moves from, the row names that machine, never here, says Home is moving, and offers no press", () => {
    const view = render(<MoveHome moves={homeMovesOf(stopping([]).call)} machine="local" name="the machine you sit at" home={WAITING} asks={WRITES_AT_ONCE} />)
    expect([view.getByText("Home runs on the machine you sit at, and is moving to devbox.").textContent, pressesIn(view)]).toEqual(["Home runs on the machine you sit at, and is moving to devbox.", []])
  })

  test("a stop answered that devbox took Home adds no words of its own: the row waits for the data, which still shows the move waiting", async () => {
    const client = stopping([{ kind: "done", done: { took: "devbox" } }])
    const view = render(<MoveHome moves={homeMovesOf(client.call)} machine="devbox" name="devbox" home={WAITING} asks={WRITES_AT_ONCE} />)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Stop the move" })))
    await waitFor(() => expect(stops(client)).toEqual([{ choice: "ask" }]))
    expect([view.queryByRole("note"), view.queryByRole("alert"), pressesIn(view)]).toEqual([null, null, ["Stop the move:glyph"]])
  })

  test("the data shows devbox took Home: the row says once, in the waiting colour, that Home takes no turn on either machine until you choose, offers Leave and Keep each naming its machine, and Leave asks devbox to keep it, adding no words the data then says itself", async () => {
    const client = stopping([{ kind: "done", done: { moved: "devbox" } }])
    const view = render(<MoveHome moves={homeMovesOf(client.call)} machine="devbox" name="devbox" home={TOOK} asks={WRITES_AT_ONCE} />)
    const line = view.getByText(TOOK_WORDS)
    expect([line.className.includes("text-amber"), view.getAllByText(/took Home/).length, view.queryByText(/where it was/), pressesIn(view)]).toEqual([true, 1, null, ["Leave Home on devbox:glyph", "Keep Home on the machine you sit at:glyph"]])
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Leave Home on devbox" })))
    await waitFor(() => expect(stops(client)).toEqual([{ choice: "leave" }]))
    view.rerender(<MoveHome moves={homeMovesOf(client.call)} machine="devbox" name="devbox" home={{ kind: "here" }} asks={WRITES_AT_ONCE} />)
    expect([view.container.textContent, pressesIn(view)]).toEqual(["HomeHome runs on devbox.", []])
  })

  test("devbox took Home and does not answer the Leave: the daemon's words show whole as waiting, never as an error, and Leave and Keep stay offered", async () => {
    const why = "Home is not left on devbox yet, because devbox does not answer now: press Leave again once it is connected, or keep Home on the machine you sit at."
    const client = stopping([{ kind: "refused", refusal: { kind: { kind: "unreachable" }, why } }])
    const view = render(<MoveHome moves={homeMovesOf(client.call)} machine="devbox" name="devbox" home={TOOK} asks={WRITES_AT_ONCE} />)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Leave Home on devbox" })))
    await waitFor(() => expect(view.getByText(why)).toBeTruthy())
    expect([view.getByText(why).closest("[role]")?.getAttribute("role"), view.queryByRole("alert"), pressesIn(view)]).toEqual(["status", null, ["Leave Home on devbox:glyph", "Keep Home on the machine you sit at:glyph"]])
  })

  test("devbox took Home but answers the Leave that it no longer holds it: the row shows as news, never as an error, only the half it does not say itself once the data shows Home resting where it runs", async () => {
    const words = "Home stays on the machine you sit at and takes turns there again: devbox no longer holds it, so there is nothing to leave there."
    const news = "devbox no longer holds Home, so there is nothing to leave there."
    const client = stopping([{ kind: "done", done: { stays: words } }])
    const view = render(<MoveHome moves={homeMovesOf(client.call)} machine="devbox" name="devbox" home={TOOK} asks={WRITES_AT_ONCE} />)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Leave Home on devbox" })))
    await waitFor(() => expect(view.getByText(news)).toBeTruthy())
    const role = view.getByText(news).closest("[role]")?.getAttribute("role")
    view.rerender(<MoveHome moves={homeMovesOf(client.call)} machine="devbox" name="devbox" home={ELSEWHERE} asks={WRITES_AT_ONCE} />)
    expect([role, view.queryByRole("alert"), view.container.textContent, pressesIn(view)]).toEqual(["status", null, `HomeHome runs on the machine you sit at.Move Home here${news}`, ["Move Home here:glyph"]])
  })

  test("the choice stands only while the data shows it: once devbox holds Home alone, or Home is kept, the row offers neither press", () => {
    const view = render(<MoveHome moves={homeMovesOf(stopping([]).call)} machine="devbox" name="devbox" home={TOOK} asks={WRITES_AT_ONCE} />)
    const before = pressesIn(view)
    view.rerender(<MoveHome moves={homeMovesOf(stopping([]).call)} machine="devbox" name="devbox" home={{ kind: "here" }} asks={WRITES_AT_ONCE} />)
    const left = pressesIn(view)
    view.rerender(<MoveHome moves={homeMovesOf(stopping([]).call)} machine="devbox" name="devbox" home={ELSEWHERE} asks={WRITES_AT_ONCE} />)
    expect([before, left, pressesIn(view)]).toEqual([["Leave Home on devbox:glyph", "Keep Home on the machine you sit at:glyph"], [], ["Move Home here:glyph"]])
  })

  test("devbox took Home, and Keep Home on the machine you sit at asks once more saying devbox's copy took no turn and no change, before it keeps Home, then adds only that devbox drops its copy, without doubting that devbox took it", async () => {
    const client = stopping([{ kind: "done", done: { kept: "devbox" } }])
    const view = render(<MoveHome moves={homeMovesOf(client.call)} machine="devbox" name="devbox" home={TOOK} asks={WRITES_AT_ONCE} />)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Keep Home on the machine you sit at" })))
    const dialog = view.getByRole("alertdialog", { name: "Keep Home on the machine you sit at?" })
    expect([...dialog.querySelectorAll("p")].map((line) => line.textContent)).toEqual([
      "devbox drops its copy of Home as soon as it is heard. That copy has taken no turn and no change, so nothing is lost with it.",
      "Home takes turns again on the machine you sit at, as it was when the move began.",
    ])
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Keep Home" })))
    await waitFor(() => expect(stops(client)).toEqual([{ choice: "keep" }]))
    view.rerender(<MoveHome moves={homeMovesOf(client.call)} machine="devbox" name="devbox" home={ELSEWHERE} asks={WRITES_AT_ONCE} />)
    expect(view.container.textContent).toBe("HomeHome runs on the machine you sit at.Move Home heredevbox drops its copy of Home as soon as it is heard.")
  })

  test("under the machine Home moves from, a choice that stands says devbox holds a copy until you choose, and offers no press there", () => {
    const view = render(<MoveHome moves={homeMovesOf(stopping([]).call)} machine="local" name="the machine you sit at" home={TOOK} asks={WRITES_AT_ONCE} />)
    expect([view.getByText("Home runs on the machine you sit at, and devbox holds a copy until you choose where Home stays.").textContent, pressesIn(view)]).toEqual(["Home runs on the machine you sit at, and devbox holds a copy until you choose where Home stays.", []])
  })

  test("moving to the machine you sit at, the confirm names it in lower case words", async () => {
    const view = render(<MoveHome moves={homeMovesOf(moving(() => MOVED).call)} machine="local" name="the machine you sit at" home={{ kind: "elsewhere", on: "devbox" }} asks={WRITES_AT_ONCE} />)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Move Home here" })))
    expect([view.getByText("Home runs on devbox.").textContent, view.getByRole("alertdialog", { name: "Move Home to the machine you sit at?" }) !== null]).toEqual(["Home runs on devbox.", true])
  })
})
