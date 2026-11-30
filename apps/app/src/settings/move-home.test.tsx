import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react"

import { answered, fakeClient, type FakeClient } from "../../../../packages/client/src/fake"
import { MoveHome, type HomeIs } from "./move-home"

afterEach(cleanup)

const moving = (answer: () => unknown): FakeClient => fakeClient({ reachable: true, stream: [], live: [], script: { "tendies.moveHome": () => answered(answer()) } })

const stopping = (answers: readonly unknown[]): FakeClient => {
  let at = 0
  return fakeClient({ reachable: true, stream: [], live: [], script: { "tendies.stopMove": () => answered(answers[Math.min((at += 1) - 1, answers.length - 1)]) } })
}

const stops = (client: FakeClient): readonly unknown[] => client.calls.filter((one) => one.name === "tendies.stopMove").map((one) => one.input)

const WAITING: HomeIs = { kind: "moving", from: "local", to: "devbox" }

const WAITS_WORDS = "Home is moving to devbox and waits for it to answer."

const MOVED = { kind: "done", done: { moved: "devbox" } }

const ELSEWHERE: HomeIs = { kind: "elsewhere", on: "local" }

const pressesIn = (view: ReturnType<typeof render>): readonly string[] => [...view.container.querySelectorAll("button")].map((button) => `${button.textContent}:${button.querySelector("svg") === null ? "bare" : "glyph"}`)

const moves = (client: FakeClient): readonly unknown[] => client.calls.filter((one) => one.name === "tendies.moveHome").map((one) => one.input)

describe("Home's row on a machine's group", () => {
  test("before the machine is heard from it shows no Home row", () => {
    const view = render(<MoveHome call={moving(() => MOVED).call} machine="devbox" name="devbox" home={{ kind: "unheard" }} />)
    expect(view.container.querySelector("[data-move-home]")).toBeNull()
  })

  test("on the machine Home runs on it names that machine, never here, and offers no move", () => {
    const view = render(<MoveHome call={moving(() => MOVED).call} machine="devbox" name="devbox" home={{ kind: "here" }} />)
    expect([view.getByText("Home runs on devbox.").textContent, view.queryByText(/here/), pressesIn(view)]).toEqual(["Home runs on devbox.", null, []])
  })

  test("on another machine it offers Move Home here with a glyph, asks once more saying what moves, what stays behind and what Stop does, with the verb not in the danger colour, and moves only once confirmed", async () => {
    const client = moving(() => MOVED)
    const view = render(<MoveHome call={client.call} machine="devbox" name="devbox" home={ELSEWHERE} />)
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
    const view = render(<MoveHome call={client.call} machine="devbox" name="devbox" home={ELSEWHERE} />)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Move Home here" })))
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Cancel" })))
    expect([moves(client), view.queryByRole("alertdialog")]).toEqual([[], null])
  })

  test("while the move runs the row says so and offers no press", async () => {
    const client = moving(() => MOVED)
    const view = render(<MoveHome call={client.call} machine="devbox" name="devbox" home={ELSEWHERE} />)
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
    const view = render(<MoveHome call={client.call} machine="devbox" name="devbox" home={ELSEWHERE} />)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Move Home here" })))
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Move Home" })))
    await waitFor(() => expect(view.getByRole("alert").textContent).toBe(why))
    expect(pressesIn(view)).toEqual(["Move Home here:glyph"])
  })

  test("a move that names secrets to give again says so in its words, once Home shows on its new machine", async () => {
    const secrets = "Secrets never cross between machines, so give this one again on devbox for Home to use there: GitHub token. It stays given on the machine Home left."
    const client = moving(() => ({ kind: "done", done: { moved: "devbox", secrets } }))
    const view = render(<MoveHome call={client.call} machine="devbox" name="devbox" home={ELSEWHERE} />)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Move Home here" })))
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Move Home" })))
    await waitFor(() => expect(view.getByText(secrets)).toBeTruthy())
    view.rerender(<MoveHome call={client.call} machine="devbox" name="devbox" home={{ kind: "here" }} />)
    expect([view.getByText("Home runs on devbox.").textContent, view.getByText(secrets).textContent, pressesIn(view)]).toEqual(["Home runs on devbox.", secrets, []])
  })

  test("a move answered as waiting is drawn as waiting, in the waiting colour and never as an error, with one press to stop it", async () => {
    const client = moving(() => ({ kind: "queued", condition: { waitsFor: "devbox to answer: Home rests where it runs without taking a turn until then, and moves as soon as it answers", on: { kind: "delivery" } } }))
    const view = render(<MoveHome call={client.call} machine="devbox" name="devbox" home={ELSEWHERE} />)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Move Home here" })))
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Move Home" })))
    const waiting = await waitFor(() => view.getByText(WAITS_WORDS))
    expect([waiting.getAttribute("role"), waiting.className.includes("text-amber"), view.queryByRole("alert"), pressesIn(view)]).toEqual(["status", true, null, ["Stop the move:glyph"]])
  })

  test("a move the data shows waiting offers Stop the move; devbox never took Home, so the stop says Home stays where it runs", async () => {
    const client = stopping([{ kind: "done", done: { stopped: "devbox" } }])
    const view = render(<MoveHome call={client.call} machine="devbox" name="devbox" home={WAITING} />)
    expect([view.getByText(WAITS_WORDS).className.includes("text-amber"), pressesIn(view)]).toEqual([true, ["Stop the move:glyph"]])
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Stop the move" })))
    await waitFor(() => expect(view.getByText("Home was not moved, and stays awake where it runs.")).toBeTruthy())
    expect(stops(client)).toEqual([{ choice: "ask" }])
  })

  test("devbox does not answer the stop: its words show whole, drawn as waiting and never as an error, and Keep Home where it runs asks once more with what can be lost before it keeps Home", async () => {
    const why = "The move still waits: devbox does not answer, so it cannot say whether it took Home."
    const client = stopping([{ kind: "refused", refusal: { kind: { kind: "unreachable" }, why } }, { kind: "done", done: { kept: "devbox" } }])
    const view = render(<MoveHome call={client.call} machine="devbox" name="devbox" home={WAITING} />)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Stop the move" })))
    await waitFor(() => expect(view.getByText(why)).toBeTruthy())
    expect([view.getByText(why).closest("[role]")?.getAttribute("role"), view.queryByRole("alert"), pressesIn(view)]).toEqual(["status", null, ["Stop the move:glyph", "Keep Home where it runs:glyph"]])
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Keep Home where it runs" })))
    const dialog = view.getByRole("alertdialog", { name: "Keep Home where it runs?" })
    expect([...dialog.querySelectorAll("p")].map((line) => line.textContent)).toEqual([
      "devbox does not answer, so it cannot say whether it took Home.",
      "If it did, its copy of Home there is dropped as soon as devbox is heard again, with anything said to Home or changed on its board there since.",
      "Home goes on where it runs now, from where it was when the move began.",
    ])
    expect(stops(client)).toEqual([{ choice: "ask" }])
    expect(view.getByRole("button", { name: "Keep Home" }).className.includes("text-red")).toBe(false)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Keep Home" })))
    await waitFor(() => expect(view.getByText("Home stays where it runs. If devbox took it, its copy there is dropped when devbox is heard again.")).toBeTruthy())
    expect(stops(client)).toEqual([{ choice: "ask" }, { choice: "keep" }])
  })

  test("under the machine Home moves from, the row names that machine, never here, says Home is moving, and offers no press", () => {
    const view = render(<MoveHome call={stopping([]).call} machine="local" name="the machine you sit at" home={WAITING} />)
    expect([view.getByText("Home runs on the machine you sit at, and is moving to devbox.").textContent, pressesIn(view)]).toEqual(["Home runs on the machine you sit at, and is moving to devbox.", []])
  })

  test("devbox answers the stop that it took Home: the row says so in words, no longer says it waits for an answer, and offers leave it there or keep it where it was, and leave asks devbox to keep it", async () => {
    const client = stopping([{ kind: "done", done: { took: "devbox" } }, { kind: "done", done: { moved: "devbox" } }])
    const view = render(<MoveHome call={client.call} machine="devbox" name="devbox" home={WAITING} />)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Stop the move" })))
    const took = "devbox answered that it took Home before the stop reached it. Leave Home on devbox, or keep it where it was."
    await waitFor(() => expect(view.getByText(took)).toBeTruthy())
    expect([view.queryByText(WAITS_WORDS), view.getByText("Home is moving to devbox, and devbox holds it now.").className.includes("text-amber"), view.queryByRole("alert"), pressesIn(view)]).toEqual([null, true, null, ["Leave Home on devbox:glyph", "Keep Home where it was:glyph"]])
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Leave Home on devbox" })))
    await waitFor(() => expect(view.getByText("Home stays on devbox.")).toBeTruthy())
    expect(stops(client)).toEqual([{ choice: "ask" }, { choice: "leave" }])
  })

  test("devbox took Home, and Keep Home where it was asks once more with what is dropped on devbox before it keeps Home", async () => {
    const client = stopping([{ kind: "done", done: { took: "devbox" } }, { kind: "done", done: { kept: "devbox" } }])
    const view = render(<MoveHome call={client.call} machine="devbox" name="devbox" home={WAITING} />)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Stop the move" })))
    await waitFor(() => expect(view.getByRole("button", { name: "Keep Home where it was" })).toBeTruthy())
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Keep Home where it was" })))
    const dialog = view.getByRole("alertdialog", { name: "Keep Home where it was?" })
    expect([...dialog.querySelectorAll("p")].map((line) => line.textContent)).toEqual([
      "devbox took Home, so its copy there is dropped as soon as devbox is heard, with anything said to Home or changed on its board there since.",
      "Home goes on where it was, from where it was when the move began.",
    ])
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Keep Home" })))
    await waitFor(() => expect(view.getByText("Home stays where it runs. If devbox took it, its copy there is dropped when devbox is heard again.")).toBeTruthy())
    expect(stops(client)).toEqual([{ choice: "ask" }, { choice: "keep" }])
  })

  test("moving to the machine you sit at, the confirm names it in lower case words", async () => {
    const view = render(<MoveHome call={moving(() => MOVED).call} machine="local" name="the machine you sit at" home={{ kind: "elsewhere", on: "devbox" }} />)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Move Home here" })))
    expect([view.getByText("Home runs on devbox.").textContent, view.getByRole("alertdialog", { name: "Move Home to the machine you sit at?" }) !== null]).toEqual(["Home runs on devbox.", true])
  })
})
