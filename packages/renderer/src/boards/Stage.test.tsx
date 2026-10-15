
import { BoardWindows, type BoardWindowsPort } from "./board-windows"
import "../../test-support/test-dom"
import { setScreenWidth } from "../../test-support/test-dom"

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { act, cleanup, render, waitFor } from "../../test-support/render"

import { fireEvent } from "@testing-library/react"

import { installBoardStorePort, readBoardPreferences, reloadBoardPreferences } from "./board-preferences"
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
  identityRevision: 0,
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
    <Stage sshHost={undefined}
      client={createFakeTendClient({ status: "ready" } as never)}
      appearance="light"
      boards={boards}
      session={held}
      stations={[]}
      visible
      renderChat={() => <div data-the-chat="" />}
    />,
  )

describe("the kit Desk on the stage", () => {
  test("every conversation opens chat and board in the kit Desk, including one with no drawing yet", async () => {
    const held = session({ plan: { name: "rollout", revision: 1, shapes: [] } })
    const view = render(
      <Stage sshHost={undefined}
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
    expect(room.querySelector("[data-desk-surface]")).not.toBeNull()
    expect(view.getByRole("separator", { name: "Resize Board" })).toBeDefined()
    await waitFor(() => expect(room.querySelector('[aria-label="Board"]')).not.toBeNull())
    expect(room.querySelector('[data-region="chat"] [data-the-chat]')).not.toBeNull()
    expect(room.querySelector(".chat-panel")).toBeNull()
    view.rerender(
      <Stage sshHost={undefined} client={createFakeTendClient({ status: "ready" } as never)} appearance="light" session={session()} stations={[]} visible renderChat={() => <div data-the-chat="" />} />,
    )
    expect(view.getByRole("separator", { name: "Resize Board" })).toBeDefined()
    await waitFor(() => expect(view.container.querySelector('[data-sheet]')).not.toBeNull())
    expect(view.container.querySelector("[data-the-chat]")).not.toBeNull()
  })

  test("a board carried into a window keeps chat on the Desk and names where the board went", () => {
    let back = 0
    let focused = 0
    const held = session({ plan: { name: "diagram-proof", revision: 1, shapes: [] } })
    const windows: BoardWindowsPort = {
      carryOut: () => {},
      windowOf: (holder) => ("session" in holder && holder.session === held.id ? { board: "plan", monitor: "Display 2" } : null),
      bringBack: () => {
        back += 1
      },
      focus: () => {
        focused += 1
      },
    }
    const view = render(
      <BoardWindows.Provider value={windows}>
        <Stage sshHost={undefined}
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
    expect(view.getByRole("separator", { name: "Resize Board" })).toBeDefined()
    expect(view.getByRole("status").textContent).toContain("diagram-proof · Display 2")
    const press = view.getByRole("button", { name: "Bring back" })
    fireEvent.click(press)
    expect(back).toBe(1)
    expect(focused).toBe(0)
  })

  test("a reveal for a board already in another window focuses that window without opening the main board pane", async () => {
    let focused = 0
    const held: TendBoardSession = {
      ...session({ plan: { name: "diagram-proof", revision: 1, shapes: [{ id: "target", kind: "rect", x: 10, y: 10, w: 200, h: 100 }] } }),
      desk: JSON.stringify({ v: 3, sizes: { files: 3, board: 4, chat: 3 }, tucked: ["files", "board"], revealSeen: 0 }),
      reveal: { nonce: 1, target: { kind: "board", board: "plan", shape: "target", element: null } },
    }
    const windows: BoardWindowsPort = {
      carryOut: () => {},
      windowOf: (holder) => ("session" in holder && holder.session === held.id ? { board: "plan", monitor: "Display 2" } : null),
      bringBack: () => {},
      focus: () => {
        focused += 1
      },
    }
    const view = render(
      <BoardWindows.Provider value={windows}>
        <Stage sshHost={undefined}
          client={createFakeTendClient({ status: "ready" } as never)}
          appearance="light"
          boards={false}
          session={held}
          stations={[{ id: "workers", title: "Workers", sessions: [held] } as never]}
          visible
          renderChat={() => <div data-the-chat="" />}
        />
      </BoardWindows.Provider>,
    )
    await waitFor(() => expect(focused).toBe(1))
    expect(view.container.querySelector("[data-held-in-window]")).toBeNull()
    expect(view.container.querySelector("[data-desk-revealed]")).toBeNull()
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
            { kind: "desktop", name: "brians-mac", since: "2026-08-29T00:00:00.000Z" },
            { kind: "tablet", name: "iPad", since: "2026-08-29T00:00:01.000Z" },
          ],
        },
      },
    }
    const view = render(
      <Stage sshHost={undefined}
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
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(calls).toEqual([
      {
        session: "sess-plan",
        board: "plan",
        viewer: { kind: "desktop", id: expect.any(String) },
      },
    ])
    const chips = view.getByLabelText("Also on this board")
    await waitFor(() => expect([...chips.querySelectorAll("[data-board-viewer]")].map((chip) => chip.textContent)).toEqual(["tablet"]))
    expect(chips.querySelector("[data-board-viewer]")?.getAttribute("title")).toBe("iPad")
  })

  test("under the phone's shell the stage announces nobody — the board screen owns that hand", async () => {
    document.documentElement.dataset.shell = "mobile"
    try {
      const calls: unknown[] = []
      const held = session({
        plan: { name: "rollout", revision: 1, shapes: [] },
      })
      const view = render(
        <Stage sshHost={undefined}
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
      expect(view.queryByRole("region", { name: "Board" })).toBeNull()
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
  const view = render(<Stage sshHost={undefined} {...props} stations={[]} boards={false} />)
  await preloadBoardCanvas()
  expect(view.getByText("Chat remains available")).toBeDefined()
  expect(view.queryByRole("region", { name: "Board" })).toBeNull()
  expect(presence).toEqual([])
  view.rerender(<Stage sshHost={undefined} {...props} stations={[]} boards />)
  expect(view.getByRole("region", { name: "Board" })).toBeDefined()
  expect(view.queryByText("Loading board…")).toBeNull()
  expect(presence).toEqual(["present"])
  view.unmount()
  expect(presence).toEqual(["present", "absent"])
})

test("phone Desk stacks chat and board, with board tools inset inside their own region", async () => {
  setScreenWidth(390)
  try {
    const view = stage(session({ plan: { name: "plan", revision: 1, shapes: [] } }))
    const tools = await view.findByRole("toolbar", { name: "Tools" })
    expect(tools.style.bottom).toBe("12px")
    expect(view.container.querySelector("[data-region-row]")?.getAttribute("data-region-row")).toBe("stacked")
    expect(view.container.querySelector('[data-region="chat"] [data-the-chat]')).not.toBeNull()
    expect(view.container.querySelector("[data-sheet-split]")).toBeNull()
  } finally {
    setScreenWidth(1440)
  }
})
