/**
 * The stage splits for a conversation that holds boards (Q2a) — the
 * Board beside the chat — and stays the chat alone, exactly as
 * before, for one that holds none.
 */

import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"

import { fireEvent } from "@testing-library/react"

import { readBoardPreferences, reloadBoardPreferences } from "./board-preferences"
import { createFakeTendClient, type TendBoardSession } from "./client"
import { Stage } from "./Stage"

afterEach(cleanup)

const conversation = (boards?: unknown) =>
  ({
    program: "pi",
    status: "idle",
    revision: 1,
    epoch: 1,
    pendingRequests: 0,
    ...(boards === undefined ? {} : { boards }),
  }) as unknown as NonNullable<TendBoardSession["conversation"]>

const session = (boards?: unknown): TendBoardSession => ({
  id: "sess-plan",
  displayName: "Planner",
  alive: true,
  machine: "local",
  terminal: "rpc",
  mail: { revision: 0, count: 0 },
  card: { context: null, agent: null },
  conversation: conversation(boards),
})

const stage = (held: TendBoardSession) =>
  render(
    <Stage
      client={createFakeTendClient({ status: "ready" } as never)}
      appearance="light"
      session={held}
      visible
    />,
  )

describe("the stage", () => {
  test("a conversation with boards is the Board beside the chat", () => {
    const view = stage(
      session({
        plan: {
          name: "rollout",
          revision: 1,
          shapes: [{ id: "a", kind: "rect", x: 0, y: 0, w: 10, h: 10, text: "parser" }],
        },
      }),
    )
    const room = view.getByLabelText("Planner on stage")
    expect(room.className).toBe("stage flex-row! items-stretch!")
    expect(room.querySelector('[aria-label="Board"]')).not.toBeNull()
    expect(room.querySelector('[data-shape="a"]')?.textContent).toBe("parser")
    /* The chat stays the stage's direct child, so its height rules hold. */
    expect(room.querySelector(":scope > .chat-panel")).not.toBeNull()
  })

  test("the edge between the drawing and the chat is the hand's: drag it, double-click it home, and it is remembered", () => {
    window.localStorage.clear()
    reloadBoardPreferences()
    const view = stage(session({ plan: { revision: 1, shapes: [] } }))
    const edge = view.getByRole("separator", { name: "Chat column" })
    expect(edge.getAttribute("aria-orientation")).toBe("vertical")
    expect(edge.getAttribute("aria-valuenow")).toBe("0")
    fireEvent.pointerDown(edge, { clientX: 1000, button: 0, pointerId: 1 })
    fireEvent.pointerMove(edge, { clientX: 900, pointerId: 1 })
    fireEvent.pointerUp(edge, { clientX: 900, pointerId: 1 })
    /* The chat had no measured width (test DOM): the drag grows the minimum. */
    expect(readBoardPreferences().chatColumn).toBe(460)
    expect(edge.getAttribute("aria-valuenow")).toBe("460")
    const room = view.getByLabelText("Planner on stage")
    expect(room.style.getPropertyValue("--chat-column")).toBe("460px")
    fireEvent.dblClick(edge)
    expect(readBoardPreferences().chatColumn).toBeUndefined()
    expect(room.style.getPropertyValue("--chat-column")).toBe("")
  })

  test("a conversation without boards is the chat alone, as before, plus the one control that starts a board", async () => {
    const patches: unknown[] = []
    const view = render(
      <Stage
        client={createFakeTendClient({ status: "ready" } as never, {
          patchBoard: async (input) => {
            patches.push(input)
          },
        })}
        appearance="light"
        session={session()}
        visible
      />,
    )
    const room = view.getByLabelText("Planner on stage")
    expect(room.className).toBe("stage relative")
    expect(room.querySelector('[aria-label="Board"]')).toBeNull()
    expect(room.querySelector(":scope > .chat-panel")).not.toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Add a board" }))
    await Promise.resolve()
    expect(patches).toHaveLength(1)
    expect(patches[0]).toMatchObject({ session: "sess-plan", ops: [{ op: "clear" }] })
    expect((patches[0] as { board: string }).board).toMatch(/^b-[a-z0-9]{6}$/)
  })

  test("a refused start prints the daemon's sentence beside the control", async () => {
    const view = render(
      <Stage
        client={createFakeTendClient({ status: "ready" } as never, {
          patchBoard: () => Promise.reject(new Error("This conversation already holds 8 boards; drop one before drawing a new one.")),
        })}
        appearance="light"
        session={session()}
        visible
      />,
    )
    fireEvent.click(view.getByRole("button", { name: "Add a board" }))
    expect((await view.findByRole("alert")).textContent).toMatch(/already holds 8 boards/)
  })
})
