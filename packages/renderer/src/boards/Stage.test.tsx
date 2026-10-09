
import { BoardWindows, type BoardWindowsPort } from "./board-windows"
import "../../test-support/test-dom"
import { setScreenWidth } from "../../test-support/test-dom"

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { act, cleanup, render, waitFor } from "../../test-support/render"

import { fireEvent } from "@testing-library/react"

import { installBoardStorePort, readBoardPreferences, reloadBoardPreferences, setSheetShare } from "./board-preferences"
import { createFakeTendClient, type TendBoardSession } from "../../../protocol/src/client"
import { Stage } from "./Stage"
import { preloadBoardCanvas } from "./LazyBoardCanvas"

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
  callsign: "called-sess-plan",
  displayName: "Planner",
  alive: true,
  machine: "local",
  terminal: "rpc",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  conversation: conversation(boards),
})

const stage = (held: TendBoardSession, boards = true) =>
  render(
    <Stage
      client={createFakeTendClient({ status: "ready" } as never)}
      appearance="light"
      boards={boards}
      session={held}
      stations={[]}
      visible
      renderChat={() => <div data-the-chat="" />}
    />,
  )

describe("the Stage 2 pane (h4)", () => {
  test("with the shell's chat the sheet stands beside it on the divider; a session without boards is the chat alone", async () => {
    const held = session({ plan: { name: "rollout", revision: 1, shapes: [] } })
    const view = render(
      <Stage
        client={createFakeTendClient({ status: "ready" } as never)}
        appearance="light"
        session={held}
        stations={[]}
        visible
        renderChat={() => <div data-the-chat="" />}
      />,
    )
    const room = view.getByLabelText("Planner on stage")
    expect(room.hasAttribute("data-board")).toBe(true)
    expect(room.querySelector("[data-sheet-split]")).not.toBeNull()
    expect(view.getByRole("separator", { name: "Sheet divider" })).toBeDefined()
    await waitFor(() => expect(room.querySelector('[aria-label="Board"]')).not.toBeNull())
    expect(room.querySelector("[data-chat-side] [data-the-chat]")).not.toBeNull()
    expect(room.querySelector(".chat-panel")).toBeNull()
    view.rerender(
      <Stage client={createFakeTendClient({ status: "ready" } as never)} appearance="light" session={session()} stations={[]} visible renderChat={() => <div data-the-chat="" />} />,
    )
    expect(view.queryByRole("separator", { name: "Sheet divider" })).toBeNull()
    expect(view.container.querySelector('[aria-label="Board"]')).toBeNull()
    expect(view.container.querySelector("[data-the-chat]")).not.toBeNull()
  })

  test("with the sheet out in a window the pane is the chat and the dock, its tooltip naming the display", () => {
    let back = 0
    const held = session({ plan: { name: "diagram-proof", revision: 1, shapes: [] } })
    const windows: BoardWindowsPort = {
      carryOut: () => {},
      windowOf: (holder) => ("session" in holder && holder.session === held.id ? { board: "plan", monitor: "Display 2" } : null),
      bringBack: () => {
        back += 1
      },
    }
    const view = render(
      <BoardWindows.Provider value={windows}>
        <Stage
          client={createFakeTendClient({ status: "ready" } as never)}
          appearance="light"
          session={held}
          stations={[{ id: "workers", title: "Workers", sessions: [held] } as never]}
          visible
          renderChat={() => <div data-the-chat="" />}
        />
      </BoardWindows.Provider>,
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
        stations={[]}
        visible
        renderChat={() => <div data-the-chat="" />}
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
          stations={[{ id: "workers", title: "Workers", sessions: [held] } as never]}
          visible
          renderChat={() => <div data-the-chat="" />}
        />,
      )
      await Promise.resolve()
      await Promise.resolve()
      expect(calls).toEqual([])
      expect(document.querySelector("[data-board]")).toBeNull()
      expect(document.querySelector('[aria-label="Board"]')).toBeNull()
    } finally {
      delete document.documentElement.dataset.shell
    }
  })
})


test("a warmed board opens immediately without mounting its presence while closed", async () => {
  const presence: string[] = []
  const client = createFakeTendClient({ status: "ready" } as never, {
    presence: {
      present: async () => { presence.push("present"); return { kind: "desktop", name: "Mac" } },
      absent: async () => { presence.push("absent") },
    },
  })
  const held = session({ plan: { name: "plan", revision: 1, shapes: [] } })
  const props = { client, appearance: "light" as const, session: held, visible: true, renderChat: () => <div>Chat remains available</div> }
  const view = render(<Stage {...props} stations={[]} boards={false} />)
  await preloadBoardCanvas()
  expect(view.getByText("Chat remains available")).toBeDefined()
  expect(view.queryByRole("region", { name: "Board" })).toBeNull()
  expect(presence).toEqual([])
  view.rerender(<Stage {...props} stations={[]} boards />)
  expect(view.getByRole("region", { name: "Board" })).toBeDefined()
  expect(view.queryByText("Loading board…")).toBeNull()
  expect(presence).toEqual(["present"])
  view.unmount()
  expect(presence).toEqual(["present", "absent"])
})

test("phone board tools clear the measured chat drawer as it grows, expands, and hides", async () => {
  setScreenWidth(390)
  const OriginalObserver = globalThis.ResizeObserver
  const originalRect = HTMLElement.prototype.getBoundingClientRect
  let height = 181
  const observations = new Map<Element, () => void>()
  class ObservedResize {
    private elements = new Set<Element>()
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(element: Element) { this.elements.add(element); observations.set(element, () => this.callback([], this as unknown as ResizeObserver)) }
    unobserve(element: Element) { this.elements.delete(element); observations.delete(element) }
    disconnect() { for (const element of this.elements) observations.delete(element); this.elements.clear() }
  }
  globalThis.ResizeObserver = ObservedResize as unknown as typeof ResizeObserver
  HTMLElement.prototype.getBoundingClientRect = function () {
    const rect = originalRect.call(this)
    return this.hasAttribute("data-chat-side") ? { ...rect, height, bottom: height, toJSON: () => ({}) } : rect
  }
  try {
    const view = render(<Stage client={createFakeTendClient({ status: "ready" } as never)} appearance="light" session={session({ plan: { name: "plan", revision: 1, shapes: [] } })} stations={[]} visible renderChat={(_class, drawer) => <button onClick={drawer?.onToggle}>Toggle chat</button>} />)
    const tools = await view.findByRole("toolbar", { name: "Tools" })
    expect(tools.style.bottom).toBe("193px")
    const drawer = view.container.querySelector("[data-chat-side]")!
    height = 246
    act(() => observations.get(drawer)!())
    expect(tools.style.bottom).toBe("258px")
    height = 490
    fireEvent.click(view.getByRole("button", { name: "Toggle chat" }))
    expect(tools.style.bottom).toBe("502px")
    act(() => setSheetShare(1))
    expect(tools.style.bottom).toBe("12px")
    expect(observations.has(drawer)).toBe(false)
    height = 181
    fireEvent.click(view.getByRole("button", { name: "Show chat" }))
    expect(tools.style.bottom).toBe("193px")
    const queued = observations.get(drawer)!
    view.unmount()
    expect(observations.has(drawer)).toBe(false)
    act(() => queued())
  } finally {
    cleanup()
    globalThis.ResizeObserver = OriginalObserver
    HTMLElement.prototype.getBoundingClientRect = originalRect
    setScreenWidth(1440)
  }
})
