import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"

import type { BoardRecord } from "../../../boards/src/board-geometry"
import { createFakeTendClient, type TendBoardContext, type TendBoardSession } from "../../../protocol/src/client"
import { boardsFor, DeskStage, DESK_LOADING_WORDS } from "./DeskStage"
import { noStage } from "../contexts/RegionView"

afterEach(cleanup)

const board: BoardRecord = {
  name: "what #3075 is about",
  revision: 1,
  shapes: [{ id: "registry", kind: "rect", x: 0, y: 0, w: 120, h: 40, text: "registry" }],
}

const hand: TendBoardSession = {
  id: "sess-hand",
  displayName: "hand on #3075",
  alive: true,
  machine: "dev-brian",
  terminal: "rpc",
  mail: { revision: 0, count: 0 },
  card: { context: null, agent: null },
  conversation: {
    program: "pi",
    status: "idle",
    revision: 1,
    epoch: 1,
    pendingRequests: 0,
    boards: { sketch: { revision: 1, shapes: [] } },
  } as unknown as NonNullable<TendBoardSession["conversation"]>,
}

const prs: TendBoardContext = {
  id: "prs",
  title: "Pull requests",
  updatedRevision: 1,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions: [hand],
  frame: null,
  boards: { "pr:3075": board },
}

/** The text a screen reader can reach under an element: every text node
 *  not inside an `aria-hidden="true"` subtree, whitespace-trimmed. */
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
  const withView = (href: string): TendBoardContext => ({ ...prs, view: { href, fingerprint: href.slice(-6) } })
  const held = () => {
    const pending = new Map<string, { resolve: (source: string) => void; reject: (failure: unknown) => void }>()
    const client = createFakeTendClient({ status: "ready" } as never, {
      fetchViewBundle: (href) => new Promise<string>((resolve, reject) => pending.set(href, { resolve, reject })),
    })
    return { client, pending }
  }
  const mount = (client: ReturnType<typeof held>["client"], context: TendBoardContext) =>
    render(<DeskStage client={client} context={context} contexts={[context]} staged="pr:3075" stage={noStage} active />)

  test("while the view loads the desk prints the word at once in one status with the S leaf, and a view that changes underneath shows the wait again, never the old desk", async () => {
    const { client, pending } = held()
    const view = mount(client, withView("/v1/views/prs/desk-fp-1"))
    /* What a screen reader is told: a live status speaks its accessible
       CONTENT (a status is not a name-from-content role, so no name query
       can stand in for this), and content under aria-hidden is not content.
       `textContent` and a status count both pass with the words hidden
       inside the leaf's wrapper; the accessible text does not. */
    const status = view.getByRole("status")
    expect(accessibleText(status)).toBe(DESK_LOADING_WORDS)
    expect(view.getAllByRole("status")).toHaveLength(1)
    /* The leaf's place is held (S), the leaf itself after the wait's delay;
       the leaf and its box stay decorative and say nothing. */
    const wait = status.querySelector("[data-wait]") as HTMLElement
    expect(wait.getAttribute("data-wait")).toBe("hidden")
    expect(wait.getAttribute("aria-hidden")).toBe("true")
    expect(accessibleText(wait)).toBe("")
    await new Promise((resolve) => setTimeout(resolve, 350))
    expect(status.querySelector("[data-loader]")?.getAttribute("data-loader")).toBe("sm")
    expect(status.querySelector("[data-loader]")?.closest("[aria-hidden='true']")).not.toBeNull()
    expect(accessibleText(status)).toBe(DESK_LOADING_WORDS)
    expect(pending.has("/v1/views/prs/desk-fp-1")).toBe(true)

    view.rerender(<DeskStage client={client} context={withView("/v1/views/prs/desk-fp-2")} contexts={[prs]} staged="pr:3075" stage={noStage} active />)
    expect(accessibleText(view.getByRole("status"))).toBe(DESK_LOADING_WORDS)
    expect(view.container.querySelector("[data-desk-boards]")).toBeNull()
  })

  test("a view that fails to load replaces the wait with the failure — one status, no leaf left behind", async () => {
    const { client, pending } = held()
    const view = mount(client, withView("/v1/views/prs/desk-fp-3"))
    expect(accessibleText(view.getByRole("status"))).toBe(DESK_LOADING_WORDS)
    pending.get("/v1/views/prs/desk-fp-3")!.reject(new Error("The view bundle is unavailable."))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(view.getAllByRole("status")).toHaveLength(1)
    expect(view.getByRole("status").textContent).toBe("This context’s desk failed — The view bundle is unavailable.")
    expect(view.container.querySelector("[data-wait]")).toBeNull()
    expect(view.container.querySelector("[data-loader]")).toBeNull()
  })
})

describe("the desk's board surface", () => {
  test("a context address opens the context's own board; a session address opens the conversation's", async () => {
    const client = createFakeTendClient({ status: "ready" } as never)
    const Boards = boardsFor(client, () => [prs])
    const view = render(<Boards address={{ context: "prs" }} boardId="pr:3075" />)
    /* The canvas is a lazy chunk: wait for it rather than lean on an earlier
       test having already loaded it. */
    expect((await view.findByRole("img", { name: "what #3075 is about" })).querySelector('[data-shape="registry"]')).not.toBeNull()
    expect(view.container.querySelector('[data-desk-boards="context-prs"]')).not.toBeNull()
    view.unmount()
    const bySession = render(<Boards address={{ session: "sess-hand" }} />)
    expect(await bySession.findByRole("img", { name: "sketch" })).not.toBeNull()
    bySession.unmount()
    /* A session the board does not hold renders nothing, like Conversation. */
    const gone = render(<Boards address={{ session: "sess-gone" }} />)
    expect(gone.container.innerHTML).toBe("")
  })
})
