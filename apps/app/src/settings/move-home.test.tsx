import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react"

import { answered, fakeClient, type FakeClient } from "../../../../packages/client/src/fake"
import { MoveHome, type HomeIs } from "./move-home"

afterEach(cleanup)

const moving = (answer: () => unknown): FakeClient => fakeClient({ reachable: true, stream: [], live: [], script: { "tendies.moveHome": () => answered(answer()) } })

const MOVED = { kind: "done", done: { moved: "devbox" } }

const ELSEWHERE: HomeIs = { kind: "elsewhere", on: "this machine" }

const pressesIn = (view: ReturnType<typeof render>): readonly string[] => [...view.container.querySelectorAll("button")].map((button) => `${button.textContent}:${button.querySelector("svg") === null ? "bare" : "glyph"}`)

const moves = (client: FakeClient): readonly unknown[] => client.calls.filter((one) => one.name === "tendies.moveHome").map((one) => one.input)

describe("Home's row on a machine's group", () => {
  test("before the machine is heard from it shows no Home row", () => {
    const view = render(<MoveHome call={moving(() => MOVED).call} machine="devbox" name="devbox" home={{ kind: "unheard" }} />)
    expect(view.container.querySelector("[data-move-home]")).toBeNull()
  })

  test("on the machine Home runs on it says so and offers no move", () => {
    const view = render(<MoveHome call={moving(() => MOVED).call} machine="devbox" name="devbox" home={{ kind: "here" }} />)
    expect([view.getByText("Home runs here.").textContent, pressesIn(view)]).toEqual(["Home runs here.", []])
  })

  test("on another machine it offers Move Home here with a glyph, asks once more saying what moves and what stays, and moves only once confirmed", async () => {
    const client = moving(() => MOVED)
    const view = render(<MoveHome call={client.call} machine="devbox" name="devbox" home={ELSEWHERE} />)
    expect([view.getByText("Home runs on this machine.").textContent, pressesIn(view)]).toEqual(["Home runs on this machine.", ["Move Home here:glyph"]])
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Move Home here" })))
    const dialog = view.getByRole("alertdialog", { name: "Move Home to devbox?" })
    expect([...dialog.querySelectorAll("p")].map((line) => line.textContent)).toEqual([
      "Home moves to devbox with its settings, its board with everything that waits on you, and the text of its conversation. It goes on there in a new conversation on devbox's own programs.",
      "Its gardens stay on the machines they run on and stay Home's gardens. Secrets stay where they were given: if Home needs any again on devbox, the move names them.",
      "Home must be resting: while it is in a turn, the move is refused.",
    ])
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
    expect(during).toEqual(["Moving Home to devbox", []])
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
    const secrets = "Secrets never cross between machines, so give this one again on devbox for Home to use there: GitHub token. It stays given on this machine."
    const client = moving(() => ({ kind: "done", done: { moved: "devbox", secrets } }))
    const view = render(<MoveHome call={client.call} machine="devbox" name="devbox" home={ELSEWHERE} />)
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Move Home here" })))
    await act(async () => void fireEvent.click(view.getByRole("button", { name: "Move Home" })))
    await waitFor(() => expect(view.getByText(secrets)).toBeTruthy())
    view.rerender(<MoveHome call={client.call} machine="devbox" name="devbox" home={{ kind: "here" }} />)
    expect([view.getByText("Home runs here.").textContent, view.getByText(secrets).textContent, pressesIn(view)]).toEqual(["Home runs here.", secrets, []])
  })
})
