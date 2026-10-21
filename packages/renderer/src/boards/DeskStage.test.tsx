import "../../test-support/test-dom"
import { setScreenWidth } from "../../test-support/test-dom"
import { shownBoardText } from "../../test-support/board-canvas"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "../../test-support/render"

import type { BoardRecord } from "../../../boards/src/board-geometry"
import { createFakeTendClient, type TendBoardStation, type TendBoardSession } from "../../../protocol/src/client"
import type { BoardPatchInput } from "../../../tend/src/index"
import { boardsFor, conversationFor, DeskStage, DESK_LOADING_WORDS } from "./DeskStage"
import { Desk, TendViewProvider } from "../../../kit/src/index"
import { WAIT_DELAY_MS } from "../../../kit/src/loader"
import { renderOnClock } from "../../../kit/test-support/render-on-clock"
import { noStage } from "../stations/RegionView"
import { BoardCanvas } from "./LazyBoardCanvas"
import { BoardWindows, type BoardInWindow, type BoardWindowsPort } from "./board-windows"
import { type BoardRef } from "../../../boards/src/board-holder"
import type { BoardHolder } from "../../../boards/src/board-holder"

afterEach(cleanup)
afterEach(() => setScreenWidth(1440))

const board: BoardRecord = {
  name: "what #3075 is about",
  revision: 1,
  shapes: [{ id: "registry", kind: "rect", x: 0, y: 0, w: 120, h: 40, text: "registry" }],
}

const hand: TendBoardSession = {
  id: "sess-hand",
  callsign: "called-sess-hand",
  identityRevision: 0,
  displayName: "hand on #3075",
  alive: true,
  machine: "dev-brian",
  terminal: "rpc",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  conversation: {
    program: "pi",
    status: "idle",
    revision: 1,
    epoch: 1,
    pendingRequests: 0, asks: { waiting: 0, open: 0 },
    boards: { sketch: { revision: 1, shapes: [] } },
  } as unknown as NonNullable<TendBoardSession["conversation"]>,
}

const prs: TendBoardStation = {
  id: "prs",
  title: "Pull requests",
  updatedRevision: 1,
  draw: null,
  view: null,
  sessions: [hand],
  frame: null,
  boards: { "pr:3075": board },
}

const accessibleText = (root: Element): string => {
  const parts: string[] = []
  const walk = (node: Node) => {
    if (node.nodeType === 3) parts.push(node.textContent ?? "")
    if (node.nodeType !== 1) return
    const element = node as Element
    if (element.getAttribute("aria-hidden") === "true") return
    for (const child of element.childNodes) walk(child)
  }
  walk(root)
  return parts.join("").trim()
}

describe("the desk before its view (UX-10, Loaders row 15)", () => {
  test("a foreign session inherits its owner presentation and keeps a local override", async () => {
    const owner = { ...prs, id: "widget-owner", view: { href: "/views/owner-conversation", fingerprint: "owner" } }
    const desk = { ...prs, id: "foreign-desk", sessions: [] }
    const client = createFakeTendClient({ status: "ready" } as never)
    const fetched: string[] = []
    const localClient = { ...client, fetchViewBundle: async (href: string) => { fetched.push(href); return `export default function Region(){return null}; export const conversation={Footer:()=>"Owner footer"}` } }
    const Conversation = conversationFor(localClient, () => [desk, owner], () => noStage, () => undefined, () => undefined, () => true)
    const tree = (custom: boolean) => <TendViewProvider runtime={{ station: desk, titleId: "foreign-title", now: 0 }}><Conversation sessionId="sess-hand" {...(custom ? { presentation: { Footer: () => <span>Local footer</span> } } : {})} /></TendViewProvider>
    const view = render(tree(false))
    await waitFor(() => expect(view.queryByText("Owner footer") !== null).toBe(true))
    const editor = view.getByRole("textbox")
    view.rerender(tree(true))
    expect(view.getByText("Local footer")).toBeDefined()
    expect(view.getByRole("textbox") === editor).toBe(true)
    expect(fetched).toEqual([owner.view.href])
  })
  const withView = (href: string): TendBoardStation => ({ ...prs, view: { href, fingerprint: href.slice(-6) } })
  const held = () => {
    const pending = new Map<string, { resolve: (source: string) => void; reject: (failure: unknown) => void }>()
    const client = createFakeTendClient({ status: "ready" } as never, {
      fetchViewBundle: (href) => new Promise<string>((resolve, reject) => pending.set(href, { resolve, reject })),
    })
    return { client, pending }
  }
  const mount = (client: ReturnType<typeof held>["client"], station: TendBoardStation) => {
    const desk = (next: TendBoardStation) => (
      <DeskStage client={client} station={next} stations={[next]} staged="pr:3075" stage={noStage} active />
    )
    const { view, advance, rerender } = renderOnClock(desk(station))
    return Object.assign(view, { pass: advance, show: (next: TendBoardStation) => rerender(desk(next)) })
  }

  test("while the view loads the desk prints the word at once in one status with the S leaf, and a view that changes underneath shows the wait again, never the old desk", async () => {
    const { client, pending } = held()
    const view = mount(client, withView("/v1/views/prs/desk-fp-1"))
    const status = view.getByRole("status")
    expect(accessibleText(status)).toBe(DESK_LOADING_WORDS)
    expect(view.getAllByRole("status")).toHaveLength(1)
    const wait = status.querySelector("[data-wait]") as HTMLElement
    expect(wait.getAttribute("data-wait")).toBe("hidden")
    expect(wait.getAttribute("aria-hidden")).toBe("true")
    expect(accessibleText(wait)).toBe("")
    view.pass(WAIT_DELAY_MS)
    expect(status.querySelector("[data-loader]")?.getAttribute("data-loader")).toBe("sm")
    expect(status.querySelector("[data-loader]")?.closest("[aria-hidden='true']")).not.toBeNull()
    expect(accessibleText(status)).toBe(DESK_LOADING_WORDS)
    expect(pending.has("/v1/views/prs/desk-fp-1")).toBe(true)

    view.show(withView("/v1/views/prs/desk-fp-2"))
    expect(accessibleText(view.getByRole("status"))).toBe(DESK_LOADING_WORDS)
    expect(view.container.querySelector("[data-desk-boards]")).toBeNull()
  })

  test("a view that fails to load replaces the wait with the failure — one status, no leaf left behind", async () => {
    const { client, pending } = held()
    const view = mount(client, withView("/v1/views/prs/desk-fp-3"))
    expect(accessibleText(view.getByRole("status"))).toBe(DESK_LOADING_WORDS)
    pending.get("/v1/views/prs/desk-fp-3")!.reject(new Error("The view bundle is unavailable."))
    await act(async () => {})
    expect(view.getAllByRole("status")).toHaveLength(1)
    expect(view.getByRole("status").textContent).toBe("This station’s desk failed — The view bundle is unavailable.")
    expect(view.container.querySelector("[data-wait]")).toBeNull()
    expect(view.container.querySelector("[data-loader]")).toBeNull()
  })
})

describe("the desk's board surface", () => {
  test("a station address opens the station's own board; a session address opens the conversation's", async () => {
    const client = createFakeTendClient({ status: "ready" } as never)
    const Boards = boardsFor(client, () => [prs])
    const view = render(<Boards focus={null} address={{ station: "prs" }} boardId="pr:3075" />)
    expect((await view.findByRole("img", { name: "what #3075 is about" })).querySelector('[data-shape="registry"]')).not.toBeNull()
    expect(view.container.querySelector('[data-desk-boards="station-prs"]')).not.toBeNull()
    view.unmount()
    const bySession = render(<Boards focus={null} address={{ session: "sess-hand" }} />)
    expect(await bySession.findByRole("img", { name: "sketch" })).not.toBeNull()
    bySession.unmount()
    const gone = render(<Boards focus={null} address={{ session: "sess-gone" }} />)
    expect(gone.container.innerHTML).toBe("")
  })

  test("a desk's board opens fitted to its width and frames the shape the desk points at", async () => {
    const client = createFakeTendClient({ status: "ready" } as never)
    const wide: BoardRecord = {
      name: "wide",
      revision: 1,
      shapes: [
        { id: "left", kind: "rect", x: 0, y: 0, w: 100, h: 40 },
        { id: "right", kind: "rect", x: 1340, y: 0, w: 100, h: 40 },
        { id: "below", kind: "rect", x: 0, y: 3000, w: 100, h: 40 },
      ],
    }
    const Boards = boardsFor(client, () => [{ ...prs, boards: { "pr:3075": wide } }])
    const view = render(<Boards focus={null} address={{ station: "prs" }} boardId="pr:3075" />)
    const svg = await view.findByRole("img", { name: "wide" })
    expect(shownBoardText(svg)).toBe("-80 -80 1600 1200")
    view.rerender(<Boards address={{ station: "prs" }} boardId="pr:3075" focus={{ shape: "below", element: null, nonce: 1 }} />)
    await waitFor(() => expect(view.container.querySelector("[data-board-focus]")).not.toBeNull())
  })

  test("a conversation with no board gets 'Board 1' stood up once, so a card has somewhere to land", async () => {
    const patches: BoardPatchInput[] = []
    const client = createFakeTendClient({ status: "ready" } as never, {
      patchBoard: (input) => {
        patches.push(input)
        return Promise.resolve()
      },
    })
    const bare: TendBoardSession = {
      ...hand,
      id: "sess-bare",
      conversation: { ...hand.conversation!, boards: {} },
    }
    const Boards = boardsFor(client, () => [{ ...prs, sessions: [hand, bare] }])
    const view = render(<Boards focus={null} address={{ session: "sess-bare" }} />)
    await view.findByRole("img")
    expect(patches).toHaveLength(1)
    expect(patches[0]?.session).toBe("sess-bare")
    expect(patches[0]?.ops).toEqual([{ op: "clear" }, { op: "rename", name: "Board 1" }])
    view.rerender(<Boards focus={null} address={{ session: "sess-bare" }} />)
    expect(patches).toHaveLength(1)
    view.unmount()
    render(<Boards focus={null} address={{ session: "sess-hand" }} />)
    render(<Boards focus={null} address={{ station: "prs" }} boardId="pr:3075" />)
    await act(async () => {})
    expect(patches).toHaveLength(1)
  })

  test("two desks on one boardless conversation ask for its first board once, and a refusal is a toast, not silence", async () => {
    const asked: string[] = []
    const refused = Promise.withResolvers<void>()
    const client = createFakeTendClient({ status: "ready" } as never, {
      patchBoard: (input) => {
        asked.push(input.session ?? "")
        return refused.promise
      },
    })
    const bare: TendBoardSession = {
      ...hand,
      id: "sess-bare",
      conversation: { ...hand.conversation!, boards: {} },
    }
    const Boards = boardsFor(client, () => [{ ...prs, sessions: [hand, bare] }])
    const tab = render(<Boards focus={null} address={{ session: "sess-bare" }} />)
    const split = render(<Boards focus={null} address={{ session: "sess-bare" }} />)
    await within(tab.container).findByRole("img")
    await within(split.container).findByRole("img")
    expect(asked).toEqual(["sess-bare"])
    refused.reject(new Error("The session \"sess-bare\" is not alive."))
    await waitFor(() => expect(within(tab.container).getByRole("status").textContent).toBe("The session \"sess-bare\" is not alive."))
    expect(within(split.container).queryByRole("status")).toBeNull()
    tab.unmount()
    split.unmount()
    const again = render(<Boards focus={null} address={{ session: "sess-bare" }} />)
    await again.findByRole("img")
    expect(asked).toEqual(["sess-bare", "sess-bare"])
  })
})

describe("a desk's board carried into its own window", () => {
  const windowsFor = () => {
    const carried: { ref: BoardRef; screen: { x: number; y: number } }[] = []
    const broughtBack: BoardHolder[] = []
    let away: BoardInWindow | null = null
    const port: BoardWindowsPort = {
      carryOut: (ref, screen) => carried.push({ ref, screen }),
      windowOf: (holder) => ("station" in holder && holder.station === "prs" ? away : null),
      bringBack: (holder) => broughtBack.push(holder),
      focus: () => {},
    }
    return { port, carried, broughtBack, standOut: (next: BoardInWindow | null) => (away = next) }
  }
  const queueRef: BoardRef = { holder: { station: "prs" }, board: "pr:3075" }

  test("the station board's menu opens it in a window beside this one, and its tab let go past the edge opens it at the drop", async () => {
    const client = createFakeTendClient({ status: "ready" } as never)
    const Boards = boardsFor(client, () => [prs])
    const windows = windowsFor()
    const view = render(<BoardWindows.Provider value={windows.port}><Boards focus={null} address={{ station: "prs" }} boardId="pr:3075" /></BoardWindows.Provider>)
    fireEvent.click(await view.findByRole("button", { name: "Board menu · what #3075 is about" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Open in a window" }))
    expect(windows.carried).toEqual([{ ref: queueRef, screen: { x: window.screenX + 120, y: window.screenY + 120 } }])
    const island = view.container.querySelector("[data-boards-island]")!
    fireEvent.pointerDown(island, { button: 0, clientX: 30, clientY: 20, pointerId: 1 })
    fireEvent.pointerMove(window, { clientX: window.innerWidth - 10, clientY: 300, pointerId: 1 })
    fireEvent.pointerUp(window, { clientX: window.innerWidth - 10, clientY: 300, pointerId: 1 })
    expect(windows.carried[1]).toEqual({ ref: queueRef, screen: { x: window.screenX + window.innerWidth - 10, y: window.screenY + 300 } })
  })

  test("while the station's board stands in a window, the desk names where it went and brings it back", async () => {
    const client = createFakeTendClient({ status: "ready" } as never)
    const Boards = boardsFor(client, () => [prs])
    const windows = windowsFor()
    windows.standOut({ board: "pr:3075", monitor: "Display 2" })
    const view = render(<BoardWindows.Provider value={windows.port}><Boards focus={null} address={{ station: "prs" }} boardId="pr:3075" /></BoardWindows.Provider>)
    expect(view.getByRole("status").textContent).toContain("what #3075 is about · Display 2")
    expect(view.queryByRole("img", { name: "what #3075 is about" })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Bring back" }))
    expect(windows.broughtBack).toEqual([{ station: "prs" }])
    view.unmount()
    const bySession = render(<BoardWindows.Provider value={windows.port}><Boards focus={null} address={{ session: "sess-hand" }} /></BoardWindows.Provider>)
    expect(await bySession.findByRole("img", { name: "sketch" })).not.toBeNull()
  })

  test("without a shell to give windows, the menu offers no window", async () => {
    const client = createFakeTendClient({ status: "ready" } as never)
    const Boards = boardsFor(client, () => [prs])
    const view = render(<Boards focus={null} address={{ station: "prs" }} boardId="pr:3075" />)
    fireEvent.click(await view.findByRole("button", { name: "Board menu · what #3075 is about" }))
    expect(view.queryByRole("menuitem", { name: "Open in a window" })).toBeNull()
  })
})

describe("the desk's conversation surface", () => {
  test("a conversation placed in a kit Desk reuses its board without nesting another Desk", async () => {
    const client = createFakeTendClient({ status: "ready" } as never)
    const Conversation = conversationFor(client, () => [prs], () => noStage, () => undefined, () => undefined, () => true)
    const view = render(<TendViewProvider runtime={{ station: prs, titleId: "prs-title", now: 0 }}><Desk label="Review" board={<div>Authored board</div>} chat={<Conversation sessionId="sess-hand" />} /></TendViewProvider>)
    expect(await view.findByRole("textbox", { name: "Message" })).toBeDefined()
    expect(view.container.querySelectorAll("[data-desk-surface]")).toHaveLength(1)
    expect(view.getByText("Authored board")).toBeDefined()
    expect(view.container.querySelector("[data-desk-boards]")).toBeNull()
  })

  for (const staged of ["session:sess-hand", "sess-hand"]) {
    test(`a session key opens the kit Desk without rendering the authored file desk: ${staged}`, async () => {
      const own = { ...prs, view: { href: `/views/own-desk-${staged}`, fingerprint: staged } }
      const client = createFakeTendClient({ status: "ready" } as never, { fetchViewBundle: async () => `
        const React = globalThis[Symbol.for("tend.view.react")];
        export default () => null;
        export const Desk = () => React.createElement("div", { "data-file-explorer": "" }, "Files");
      ` })
      const view = render(<TendViewProvider runtime={{ station: own, titleId: "own-title", now: 0 }}><DeskStage client={client} station={own} stations={[own]} staged={staged} stage={noStage} active /></TendViewProvider>)
      expect(await view.findByRole("textbox", { name: "Message" })).toBeDefined()
      expect(view.container.querySelector('[data-session-desk="sess-hand"]')).not.toBeNull()
      expect(view.container.querySelector('[data-file-explorer]')).toBeNull()
    })
  }

  test("an authored desk can rename its own session but cannot rename another station's", async () => {
    const source = `
      const React = globalThis[Symbol.for("tend.view.react")];
      export default () => null;
      export function Desk({ renameSession }) {
        const [result, setResult] = React.useState("");
        return React.createElement("div", null,
          React.createElement("button", { onClick: () => renameSession("sess-hand", "Own name").then(() => setResult("own saved"), (error) => setResult(error.message)) }, "Rename own"),
          React.createElement("button", { onClick: () => renameSession("sess-foreign", "Foreign name").then(() => setResult("foreign saved"), (error) => setResult(error.message)) }, "Rename foreign"),
          React.createElement("span", { role: "status" }, result));
      }
    `
    const renamed: string[] = []
    const base = createFakeTendClient({ status: "ready" } as never, { fetchViewBundle: async () => source })
    const client = { ...base, sessions: { ...base.sessions, rename: async (id: string) => { renamed.push(id) } } }
    const own = { ...prs, view: { href: "/v1/views/prs/rename-boundary", fingerprint: "rename-boundary" } }
    const foreign = { ...prs, id: "foreign", sessions: [{ ...hand, id: "sess-foreign" }] }
    const view = render(<DeskStage client={client} station={own} stations={[own, foreign]} staged="pr:3075" stage={noStage} active />)

    fireEvent.click(await view.findByRole("button", { name: "Rename foreign" }))
    await waitFor(() => expect(view.getByRole("status").textContent).toContain("only its station's sessions"))
    expect(renamed).toEqual([])
    fireEvent.click(view.getByRole("button", { name: "Rename own" }))
    await waitFor(() => expect(renamed).toEqual(["sess-hand"]))
    expect(view.getByRole("status").textContent).toBe("own saved")
  })

  test("a child arriving after mount opens with the latest navigation without resetting the composer", async () => {
    const client = createFakeTendClient({ status: "ready" } as never, {
      fetchViewBundle: async () => `
        const React = globalThis[Symbol.for("tend.view.react")];
        export default () => null;
        export const Desk = ({ Conversation }) => React.createElement(Conversation, { sessionId: "sess-hand" });
      `,
    })
    const opened: string[] = []
    let current = { ...prs, view: { href: "/v1/views/prs/late-child-navigation", fingerprint: "late-child-navigation" } }
    let stage = { ...noStage, openSession: (id: string, how: string) => { opened.push(`old:${id}:${how}`) } }
    const tree = () => <TendViewProvider runtime={{ station: current, titleId: "prs-title", now: 0 }}><DeskStage client={client} station={current} stations={[current]} staged="pr:3075" stage={stage} active /></TendViewProvider>
    const view = render(tree())
    const composer = await view.findByRole("textbox", { name: "Message" })
    fireEvent.input(composer, { target: { textContent: "Keep this draft" } })
    current = { ...current, sessions: [hand, { ...hand, id: "late-child", parentId: hand.id, displayName: "Arrived later" }] }
    stage = { ...noStage, openSession: (id: string, how: string) => { opened.push(`new:${id}:${how}`) } }
    view.rerender(tree())
    const card = await waitFor(() => {
      const held = view.container.querySelector("[data-subagent='Arrived later']")
      expect(held).not.toBeNull()
      return held as HTMLElement
    })
    fireEvent.click(card)
    fireEvent.click(card, { metaKey: true })
    fireEvent.click(within(card).getByRole("button", { name: "Open beside" }))
    expect(opened).toEqual(["new:late-child:replace", "new:late-child:tab", "new:late-child:beside"])
    expect(view.getByRole("textbox", { name: "Message" })).toBe(composer)
    expect(composer.textContent).toBe("Keep this draft")
  })
  test("a station draws into the conversation's two named places — head above the words, composer lead above the field — and nothing else of its own", async () => {
    const client = createFakeTendClient({ status: "ready" } as never)
    const Conversation = conversationFor(client, () => [prs], () => noStage, () => undefined, () => undefined, () => true)
    const view = render(
      <TendViewProvider runtime={{ station: prs, titleId: "prs-title", now: 0 }}>
        <Conversation sessionId="sess-hand" head={<div data-strip="">2 checks · one alert</div>} composerLead={<div data-lead="">focus.ts · lines 1–2</div>} />
      </TendViewProvider>,
    )
    const transcript = await waitFor(() => view.container.querySelector("[data-transcript]")!)
    const strip = view.container.querySelector("[data-strip]")!
    const lead = view.container.querySelector("[data-lead]")!
    expect(view.container.querySelector("[data-conversation-head]")!.contains(strip)).toBe(true)
    expect(transcript.contains(strip)).toBe(false)
    expect(strip.compareDocumentPosition(transcript) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(view.container.querySelector("[data-composer-column]")!.contains(lead)).toBe(true)
    expect(transcript.compareDocumentPosition(lead) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    view.unmount()
    const bare = render(
      <TendViewProvider runtime={{ station: prs, titleId: "prs-title", now: 0 }}>
        <Conversation sessionId="sess-hand" />
      </TendViewProvider>,
    )
    await waitFor(() => bare.container.querySelector("[data-transcript]")!)
    expect(bare.container.querySelector("[data-conversation-head]")).toBeNull()
    expect(bare.container.querySelector("[data-composer-lead]")).toBeNull()
  })
})

describe("the shell's word to a view's desk", () => {
  const printingDesk = `
    const React = globalThis[Symbol.for("tend.view.react")];
    export default () => null;
    export const Desk = (props) => React.createElement("div", {
      "data-printed-desk": "",
      "data-active": String(props.active),
      "data-board-request": props.boardRequest === undefined ? "none" : String(props.boardRequest.id),
    });
  `
  const printed = { ...prs, view: { href: "/v1/views/prs/printing-desk", fingerprint: "printing-desk" } }

  test("whether its tab is the selected one reaches the desk as `active`, and follows the tab (DK-01)", async () => {
    const client = createFakeTendClient({ status: "ready" } as never, { fetchViewBundle: async () => printingDesk })
    const tree = (active: boolean) => <DeskStage client={client} station={printed} stations={[printed]} staged="pr:3075" stage={noStage} active={active} />
    const view = render(tree(true))
    const desk = await waitFor(() => {
      const drawn = view.container.querySelector("[data-printed-desk]")
      expect(drawn).not.toBeNull()
      return drawn as HTMLElement
    })
    expect(desk.getAttribute("data-active")).toBe("true")
    view.rerender(tree(false))
    expect(desk.getAttribute("data-active")).toBe("false")
  })

  test("the shell's Open board is handed to the desk once it is drawn — and counted delivered then, whether or not the desk reads it (DK-09)", async () => {
    const pending = new Map<string, (source: string) => void>()
    const client = createFakeTendClient({ status: "ready" } as never, {
      fetchViewBundle: (href) => new Promise<string>((resolve) => pending.set(href, resolve)),
    })
    const consumed: number[] = []
    const held = { ...prs, view: { href: "/v1/views/prs/printing-desk-held", fingerprint: "printing-desk-held" } }
    const tree = (request: { readonly id: number } | undefined) => (
      <DeskStage
        client={client}
        station={held}
        stations={[held]}
        staged="pr:3075"
        stage={noStage}
        active
        {...(request === undefined ? {} : { boardRequest: request })}
        consumeBoardRequest={(id) => consumed.push(id)}
      />
    )
    const view = render(tree({ id: 1 }))
    await waitFor(() => expect(pending.has("/v1/views/prs/printing-desk-held")).toBe(true))
    expect(view.getByRole("status")).toBeDefined()
    expect(consumed).toEqual([])
    pending.get("/v1/views/prs/printing-desk-held")!(printingDesk)
    const desk = await waitFor(() => {
      const drawn = view.container.querySelector("[data-printed-desk]")
      expect(drawn).not.toBeNull()
      return drawn as HTMLElement
    })
    expect(desk.getAttribute("data-board-request")).toBe("1")
    expect(consumed).toEqual([1])
    view.rerender(tree(undefined))
    expect(desk.getAttribute("data-board-request")).toBe("none")
    view.rerender(tree(undefined))
    expect(consumed).toEqual([1])
    view.rerender(tree({ id: 2 }))
    expect(desk.getAttribute("data-board-request")).toBe("2")
    expect(consumed).toEqual([1, 2])
  })
})


describe("authored desk boards use the existing phone tool presentation", () => {
  for (const width of [268, 390, 560, 1000, 1440]) {
    test(`${width}px retains board identity and selects phone tools only on phone`, async () => {
      setScreenWidth(width)
      const patches: BoardPatchInput[] = []
      const client = createFakeTendClient({ status: "ready" } as never, { patchBoard: async (input) => { patches.push(input) } })
      const Boards = boardsFor(client, () => [prs])
      const view = render(<Boards focus={null} address={{ station: "prs" }} boardId="pr:3075" />)
      const image = await view.findByRole("img", { name: "what #3075 is about" })
      const wrapper = view.container.querySelector('[data-desk-boards="station-prs"]') as HTMLElement
      const phone = width < 700
      expect(wrapper.style.minHeight).toBe(phone ? "320px" : "")
      const tools = view.getByRole("toolbar", { name: "Tools" })
      expect(tools.getAttribute("data-companion")).toBe(phone ? "phone" : null)
      expect(tools.style.bottom).toBe("12px")
      expect(view.container.querySelector('[data-desk-boards="station-prs"]')).not.toBeNull()
      expect(image.querySelector('[data-shape="registry"]')).not.toBeNull()
      if (phone) {
        for (const name of ["Diamond", "Ellipse", "Line", "Text", "Eraser"]) {
          fireEvent.click(view.getByRole("button", { name: "More tools" }), { detail: 0 })
          const option = view.getByRole("menuitem", { name: new RegExp(name) })
          option.focus()
          expect(document.activeElement).toBe(option)
          fireEvent.click(option, { detail: 0 })
          expect(view.queryByRole("menuitem", { name: new RegExp(name) })).toBeNull()
          expect(view.getByRole("img", { name: "what #3075 is about" })).toBe(image)
        }
      } else expect(view.queryByRole("button", { name: "More tools" })).toBeNull()
      act(() => setScreenWidth(phone ? 1440 : 390))
      view.rerender(<Boards focus={null} address={{ station: "prs" }} boardId="pr:3075" />)
      await waitFor(() => expect(view.getByRole("toolbar", { name: "Tools" }).getAttribute("data-companion")).toBe(phone ? null : "phone"))
      expect(wrapper.style.minHeight).toBe(phone ? "" : "320px")
      expect(view.getByRole("toolbar", { name: "Tools" }).style.bottom).toBe("12px")
      expect(view.getByRole("img", { name: "what #3075 is about" })).toBe(image)
      expect(patches).toEqual([])
    })
  }

  test("standalone phone boards retain the composer clearance while inline desks use their own inset", async () => {
    setScreenWidth(390)
    const patches: BoardPatchInput[] = []
    const client = createFakeTendClient({ status: "ready" } as never, { patchBoard: async (input) => { patches.push(input) } })
    const view = render(<BoardCanvas client={client} address={{ station: "prs" }} stations={[prs]} initialBoardId="pr:3075" fitting="width" companion="phone" prefersReducedMotion={() => false} />)
    const image = await view.findByRole("img", { name: "what #3075 is about" })
    expect(view.getByRole("toolbar", { name: "Tools" }).style.bottom).toBe("150px")
    expect(image.querySelector('[data-shape="registry"]')).not.toBeNull()
    expect(patches).toEqual([])
  })
})
