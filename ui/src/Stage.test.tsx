/**
 * The stage splits for a conversation that holds boards (Q2a) — the
 * Board beside the chat — and stays the chat alone, exactly as
 * before, for one that holds none.
 */

import "./test-dom"

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"

import { fireEvent } from "@testing-library/react"

import { installBoardStorePort, readBoardPreferences, reloadBoardPreferences } from "./board-preferences"
import { createFakeTendClient, type TendBoardSession } from "./client"
import { Stage } from "./Stage"

beforeEach(() => {
  installBoardStorePort()
  window.localStorage.clear()
  reloadBoardPreferences()
})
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

const stage = (held: TendBoardSession, boards = true) =>
  render(
    <Stage
      client={createFakeTendClient({ status: "ready" } as never)}
      appearance="light"
      boards={boards}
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

  test("a closed board workspace leaves the chat alone and owns no duplicate controls", () => {
    const view = stage(
      session({ plan: { name: "rollout", revision: 1, shapes: [] } }),
      false,
    )
    const room = view.getByLabelText("Planner on stage")
    expect(room.className).toBe("stage relative")
    expect(room.querySelector('[aria-label="Board"]')).toBeNull()
    expect(view.queryByRole("button", { name: "Add a board" })).toBeNull()
    expect(view.queryByRole("button", { name: "Show hidden boards" })).toBeNull()
  })

  test("the edge between the drawing and the chat is the hand's: drag it, double-click it home, and it is remembered", () => {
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

  test("a conversation without boards is the chat alone; the app bar owns the pen", () => {
    const view = stage(session())
    const room = view.getByLabelText("Planner on stage")
    expect(room.className).toBe("stage relative")
    expect(room.querySelector('[aria-label="Board"]')).toBeNull()
    expect(room.querySelector(":scope > .chat-panel")).not.toBeNull()
    expect(view.queryByRole("button", { name: "Add a board" })).toBeNull()
  })
})

describe("the Stage 2 pane (h4)", () => {
  test("with the shell's chat the sheet stands beside it on the divider; a session without boards is the chat alone", () => {
    const held = session({ plan: { name: "rollout", revision: 1, shapes: [] } })
    const view = render(
      <Stage
        client={createFakeTendClient({ status: "ready" } as never)}
        appearance="light"
        session={held}
        visible
        renderChat={() => <div data-the-chat="" />}
      />,
    )
    const room = view.getByLabelText("Planner on stage")
    expect(room.hasAttribute("data-board")).toBe(true)
    expect(room.querySelector("[data-sheet-split]")).not.toBeNull()
    expect(view.getByRole("separator", { name: "Sheet divider" })).toBeDefined()
    expect(room.querySelector('[aria-label="Board"]')).not.toBeNull()
    expect(room.querySelector("[data-chat-side] [data-the-chat]")).not.toBeNull()
    expect(room.querySelector(".chat-panel")).toBeNull()
    view.rerender(
      <Stage client={createFakeTendClient({ status: "ready" } as never)} appearance="light" session={session()} visible renderChat={() => <div data-the-chat="" />} />,
    )
    expect(view.queryByRole("separator", { name: "Sheet divider" })).toBeNull()
    expect(view.container.querySelector('[aria-label="Board"]')).toBeNull()
    expect(view.container.querySelector("[data-the-chat]")).not.toBeNull()
  })

  test("with the sheet out in a window the pane is the chat and the dock, its tooltip naming the display", () => {
    let back = 0
    const held = session({ plan: { name: "diagram-proof", revision: 1, shapes: [] } })
    const view = render(
      <Stage
        client={createFakeTendClient({ status: "ready" } as never)}
        appearance="light"
        session={held}
        visible
        renderChat={() => <div data-the-chat="" />}
        sheet={{ detached: { monitor: "Display 2", onBringBack: () => (back += 1) } }}
      />,
    )
    const room = view.getByLabelText("Planner on stage")
    expect(room.hasAttribute("data-sheet-out")).toBe(true)
    expect(room.querySelector('[aria-label="Board"]')).toBeNull()
    expect(view.queryByRole("separator", { name: "Sheet divider" })).toBeNull()
    const press = view.getByRole("button", { name: "diagram-proof · Display 2 · click to bring back" })
    fireEvent.pointerEnter(press.parentElement!)
    expect(view.getByRole("tooltip").textContent).toBe("diagram-proof · Display 2 · click to bring back")
    fireEvent.click(press)
    expect(back).toBe(1)
  })
})

describe("the desktop's hand on a board", () => {
  test("the stage announces the Mac on the board it shows, and prints the other hands as chips", async () => {
    const calls: unknown[] = []
    const held = session({
      plan: { name: "rollout", revision: 1, shapes: [] },
    })
    const seen: TendBoardSession = {
      ...held,
      conversation: {
        ...held.conversation!,
        boardViewers: {
          plan: [
            { kind: "desktop", name: "Mac", since: "2026-08-29T00:00:00.000Z" },
            { kind: "tablet", name: "iPad", since: "2026-08-29T00:00:01.000Z" },
          ],
        },
      },
    }
    const view = render(
      <Stage
        client={createFakeTendClient({ status: "ready" } as never, {
          presence: {
            present: async (input) => {
              calls.push(input)
              return { kind: input.viewer.kind, name: "brians-mac" }
            },
            absent: async () => {},
          },
        })}
        appearance="light"
        session={seen}
        visible
      />,
    )
    await Promise.resolve()
    expect(calls).toEqual([
      {
        session: "sess-plan",
        board: "plan",
        viewer: { kind: "desktop", id: expect.any(String) },
      },
    ])
    const chips = view.getByLabelText("Also on this board")
    expect([...chips.querySelectorAll("[data-board-viewer]")].map((chip) => chip.textContent)).toEqual(["tablet"])
    expect(chips.querySelector("[data-board-viewer]")?.getAttribute("title")).toBe("iPad")
  })

  test("under the phone's shell the stage announces nobody — the board screen owns that hand", async () => {
    document.documentElement.dataset.shell = "mobile"
    try {
      const calls: unknown[] = []
      const held = session({
        plan: { name: "rollout", revision: 1, shapes: [] },
      })
      render(
        <Stage
          boards={false}
          client={createFakeTendClient({ status: "ready" } as never, {
            presence: {
              present: async (input) => {
                calls.push(input)
                return { kind: input.viewer.kind, name: "brians-mac" }
              },
              absent: async () => {},
            },
          })}
          appearance="light"
          session={held}
          visible
        />,
      )
      await Promise.resolve()
      await Promise.resolve()
      expect(calls).toEqual([])
      /* Structural, not a guard: no board column stands on the phone's
         stage at all. */
      expect(document.querySelector("[data-board]")).toBeNull()
      expect(document.querySelector('[aria-label="Board"]')).toBeNull()
    } finally {
      delete document.documentElement.dataset.shell
    }
  })
})
