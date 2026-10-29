import "../../test-support/test-dom"
import { CANVAS_TEST_PROPS, shownBoard } from "../../test-support/board-canvas"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "../../test-support/render"

import type { BoardRecord, BoardTarget } from "../../../boards/src/board-geometry"
import type { BoardPatchInput } from "../../../tend/src/index"
import { createFakeTendClient, type TendBoardSession, type TendBoardStation } from "../../../protocol/src/client"
import { BoardCanvas } from "./BoardCanvas"
import { bridgedPages, type PageLayout } from "../../test-support/page-frames"
import { BoardPlaces, type BoardPlacesPort, type PlaceLanding } from "./board-places-port"
import type { BoardGoHow } from "../../../kit/src/board"
import type { BoardPlace } from "./board-places"

afterEach(cleanup)

const conversation = (boards: Record<string, BoardRecord>) =>
  ({ program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 }, boards }) as unknown as NonNullable<TendBoardSession["conversation"]>

const sessionOf = (id: string, name: string, boards: Record<string, BoardRecord>): TendBoardSession => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName: name,
  alive: true,
  machine: "local",
  terminal: "rpc",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  conversation: conversation(boards),
})

const far = { id: "far", kind: "rect", x: 3000, y: 2000, w: 120, h: 60, text: "far row" } as const
const index: BoardRecord = {
  name: "Index",
  revision: 1,
  shapes: [
    { id: "row-1", kind: "rect", x: 0, y: 0, w: 160, h: 60, text: "row one", link: { to: { session: "s-w1", board: "explainer", shape: "intro" } } },
    { id: "row-2", kind: "ellipse", x: 0, y: 100, w: 160, h: 60, text: "row two", link: { to: { session: "s-lead", board: "notes", shape: "far" } } },
    { id: "row-3", kind: "diamond", x: 0, y: 200, w: 160, h: 60, text: "row three", link: { to: { session: "s-old", board: "explainer" } } },
    { id: "row-4", kind: "rect", x: 0, y: 300, w: 160, h: 60, text: "row four", link: { to: { session: "s-w1", board: "drafts" } } },
  ],
}
const notes: BoardRecord = { name: "Notes", revision: 1, shapes: [{ id: "near", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "near" }, far] }
const explainer: BoardRecord = { name: "Explainer", revision: 1, shapes: [{ id: "intro", kind: "html", x: 0, y: 0, w: 600, h: 300, html: "<h1>Intro</h1>" }] }

const lead = sessionOf("s-lead", "Lead", { index, notes })
const worker = sessionOf("s-w1", "Worker one", { explainer })
const stations = [{ id: "workers", title: "Workers", sessions: [lead, worker] } as unknown as TendBoardStation]

const portBy = (landing: PlaceLanding | null = null) => {
  const follows: { to: BoardTarget; how: BoardGoHow }[] = []
  const switches: { from: BoardPlace; to: BoardPlace }[] = []
  const steps: string[] = []
  let here: () => BoardPlace | null = () => null
  const port: BoardPlacesPort = {
    landing,
    shows: null,
    back: { label: "Index", go: () => steps.push("back") },
    forward: null,
    landed: () => {},
    attach: (read) => {
      here = read
      return () => {}
    },
    follow: (to, how) => {
      follows.push({ to, how })
    },
    switched: (from, to) => switches.push({ from, to }),
  }
  return { port, follows, switches, steps, here: () => here() }
}

const mount = (port: BoardPlacesPort | null) => {
  const patches: BoardPatchInput[] = []
  const archived = createFakeTendClient({ status: "ready" } as never, {
    patchBoard: (input) => {
      patches.push(input)
      return Promise.resolve()
    },
  })
  const client = {
    ...archived,
    sessions: { ...archived.sessions, archivedSince: () => Promise.resolve({ sessions: [{ stationId: "workers", id: "s-old", callsign: "c", displayName: "Old" }] }) },
    boardArchive: { ...archived.boardArchive, archived: (sessionId: string) => Promise.resolve(sessionId === "s-w1" ? [{ sessionId, boardId: "drafts" }] : []) },
  }
  const canvas = (shown: BoardPlacesPort | null) => (
    <BoardCanvas {...CANVAS_TEST_PROPS} client={client} session={lead} stations={stations} initialCamera={{ x: 0, y: 0, scale: 1 }} />
  )
  const wrapped = (shown: BoardPlacesPort | null) =>
    shown === null ? canvas(shown) : <BoardPlaces.Provider value={shown}>{canvas(shown)}</BoardPlaces.Provider>
  const view = render(wrapped(port))
  const shown = () => [...shownBoard(view.getByRole("img", { name: /Index|Notes/ }))]
  return { view, patches, shown, rerender: (next: BoardPlacesPort | null) => view.rerender(wrapped(next)) }
}

const settle = async () => {
  await act(async () => {
    for (let turn = 0; turn < 8; turn++) await Promise.resolve()
  })
}

describe("a box that goes to another board", () => {
  test("wears a corner arrow named for the board it goes to, titled with its holder and shape", () => {
    const it = mount(portBy().port)
    const go = it.view.getByRole("button", { name: "Go to Explainer" })
    expect(go.getAttribute("title")).toBe("Explainer · Worker one · intro")
    expect(it.view.getByRole("button", { name: "Go to Notes" }).getAttribute("title")).toBe("Notes · Lead · far row")
  })

  test("follows only from its arrow: the body selects, the arrow follows and selects nothing", () => {
    const places = portBy()
    const it = mount(places.port)
    const body = it.view.container.querySelector('[data-shape="row-1"] rect')!
    fireEvent.pointerDown(body, { clientX: 80, clientY: 30, button: 0, pointerId: 1 })
    fireEvent.pointerUp(body, { clientX: 80, clientY: 30, pointerId: 1 })
    expect(it.patches.at(-1)?.ops).toEqual([{ op: "select", ids: ["row-1"] }])
    expect(places.follows).toEqual([])
    const sent = it.patches.length
    const go = it.view.getByRole("button", { name: "Go to Explainer" })
    fireEvent.pointerDown(go, { clientX: 150, clientY: 8, button: 0, pointerId: 2 })
    fireEvent.pointerUp(go, { clientX: 150, clientY: 8, pointerId: 2 })
    fireEvent.click(go)
    expect(places.follows).toEqual([{ to: { session: "s-w1", board: "explainer", shape: "intro" }, how: "here" }])
    fireEvent.click(go, { metaKey: true })
    expect(places.follows.at(-1)?.how).toBe("window")
    expect(it.patches.length).toBe(sent)
  })

  test("never follows while commenting", () => {
    const places = portBy()
    const it = mount(places.port)
    fireEvent.click(it.view.getByRole("button", { name: /^Comment/ }))
    fireEvent.click(it.view.getByRole("button", { name: "Go to Explainer" }))
    expect(places.follows).toEqual([])
  })

  test("to an archived conversation, a closed board or a deleted one reads so, refuses, and goes nowhere", async () => {
    const places = portBy()
    const it = mount(places.port)
    await settle()
    const archived = it.view.getByRole("button", { name: "Go to explainer — Archived" })
    expect(archived.textContent).toBe("Archived")
    expect(it.view.getByRole("button", { name: "Go to drafts — Closed" }).textContent).toBe("Closed")
    fireEvent.click(archived)
    expect(it.view.getByRole("status").textContent).toContain(
      "The board this link goes to is on an archived conversation; restore it to follow the link.",
    )
    expect(places.follows).toEqual([])
  })

  test("a target that goes stale after another already has reads its own word", async () => {
    const roster: BoardRecord = {
      name: "Index",
      revision: 1,
      shapes: [
        { id: "w7", kind: "rect", x: 0, y: 0, w: 160, h: 60, text: "seven", link: { to: { session: "s-w7", board: "seven" } } },
        { id: "w6", kind: "rect", x: 0, y: 100, w: 160, h: 60, text: "six", link: { to: { session: "s-w6", board: "six" } } },
        { id: "drafts", kind: "rect", x: 0, y: 200, w: 160, h: 60, text: "drafts", link: { to: { session: "s-w1", board: "drafts" } } },
        { id: "plans", kind: "rect", x: 0, y: 300, w: 160, h: 60, text: "plans", link: { to: { session: "s-w1", board: "plans" } } },
      ],
    }
    const page: BoardRecord = { name: "Page", revision: 1, shapes: [] }
    const archivedSessions: string[] = ["s-w7"]
    const closedBoards: string[] = ["drafts"]
    const fake = createFakeTendClient({ status: "ready" } as never)
    const client = {
      ...fake,
      sessions: { ...fake.sessions, archivedSince: () => Promise.resolve({ sessions: archivedSessions.map((id) => ({ stationId: "workers", id, callsign: "c", displayName: id })) }) },
      boardArchive: { ...fake.boardArchive, archived: (sessionId: string) => Promise.resolve(sessionId === "s-w1" ? closedBoards.map((boardId) => ({ sessionId, boardId })) : []) },
    }
    const holder = sessionOf("s-lead", "Lead", { index: roster })
    const canvas = (held: readonly TendBoardSession[]) => (
      <BoardCanvas {...CANVAS_TEST_PROPS} client={client} session={holder} stations={[{ id: "workers", title: "Workers", sessions: [holder, ...held] } as unknown as TendBoardStation]} initialCamera={{ x: 0, y: 0, scale: 1 }} />
    )
    const view = render(canvas([sessionOf("s-w6", "Six", { six: page }), sessionOf("s-w1", "Worker one", { plans: page })]))
    await settle()
    expect(view.getByRole("button", { name: "Go to seven — Archived" })).toBeTruthy()
    expect(view.getByRole("button", { name: "Go to drafts — Closed" })).toBeTruthy()
    archivedSessions.push("s-w6")
    closedBoards.push("plans")
    view.rerender(canvas([sessionOf("s-w1", "Worker one", {})]))
    await settle()
    expect(view.getByRole("button", { name: "Go to six — Archived" }).textContent).toBe("Archived")
    expect(view.getByRole("button", { name: "Go to plans — Closed" }).textContent).toBe("Closed")
  })

  test("a new link asks for the archive with the revision it holds, and an unchanged archive is not listed again", async () => {
    const roster: BoardRecord = {
      name: "Index",
      revision: 1,
      shapes: [
        { id: "w7", kind: "rect", x: 0, y: 0, w: 160, h: 60, text: "seven", link: { to: { session: "s-w7", board: "seven" } } },
        { id: "w6", kind: "rect", x: 0, y: 100, w: 160, h: 60, text: "six", link: { to: { session: "s-w6", board: "six" } } },
      ],
    }
    const page: BoardRecord = { name: "Page", revision: 1, shapes: [] }
    const asked: (string | undefined)[] = []
    let listings = 0
    const fake = createFakeTendClient({ status: "ready" } as never)
    const client = {
      ...fake,
      sessions: {
        ...fake.sessions,
        archivedSince: (revision: string | undefined) => {
          asked.push(revision)
          if (revision === "r1") return Promise.resolve({ unchanged: true as const, revision: "r1" })
          listings += 1
          return Promise.resolve({ sessions: [{ stationId: "workers", id: "s-w7", callsign: "c", displayName: "Seven" }], revision: "r1" })
        },
      },
    }
    const holder = sessionOf("s-lead", "Lead", { index: roster })
    const canvas = (held: readonly TendBoardSession[]) => (
      <BoardCanvas {...CANVAS_TEST_PROPS} client={client} session={holder} stations={[{ id: "workers", title: "Workers", sessions: [holder, ...held] } as unknown as TendBoardStation]} initialCamera={{ x: 0, y: 0, scale: 1 }} />
    )
    const view = render(canvas([sessionOf("s-w6", "Six", { six: page })]))
    await settle()
    view.rerender(canvas([]))
    await settle()
    expect(asked).toEqual([undefined, "r1"])
    expect(listings).toBe(1)
    expect(view.getByRole("button", { name: "Go to seven — Archived" }).textContent).toBe("Archived")
  })

  test("Go and Open in window stand in the island of a selected linked box", () => {
    const places = portBy()
    const selected: BoardRecord = { ...index, selection: ["row-1"] }
    const it = mount(places.port)
    it.view.rerender(
      <BoardPlaces.Provider value={places.port}>
        <BoardCanvas {...CANVAS_TEST_PROPS} client={createFakeTendClient({ status: "ready" } as never)} session={sessionOf("s-lead", "Lead", { index: selected, notes })} stations={stations} initialCamera={{ x: 0, y: 0, scale: 1 }} />
      </BoardPlaces.Provider>,
    )
    fireEvent.click(it.view.getByRole("button", { name: "Go" }))
    fireEvent.click(it.view.getByRole("button", { name: "Open in window" }))
    expect(places.follows.map((entry) => entry.how)).toEqual(["here", "window"])
  })
})

describe("landing on a board of this canvas", () => {
  test("switches to the board and frames the named shape without writing a selection", () => {
    const it = mount(portBy({ place: { holder: { session: "s-lead" }, board: "notes", page: "far", view: null }, nonce: 1 }).port)
    expect(it.view.getByRole("tab", { name: "Notes" }).getAttribute("aria-selected")).toBe("true")
    const [x, y, w, h] = it.shown()
    expect(x <= far.x && y <= far.y && x + w >= far.x + far.w && y + h >= far.y + far.h).toBe(true)
    expect(it.patches).toEqual([])
  })

  test("a page target opens reading at its top, fitted to its width", () => {
    const tall: BoardRecord = { name: "Explainer", revision: 1, shapes: [{ id: "intro", kind: "html", x: 0, y: 500, w: 1440, h: 4000, html: "<h1>Intro</h1>" }, { id: "x", kind: "rect", x: 0, y: 0, w: 10, h: 10 }] }
    const port = portBy({ place: { holder: { session: "s-w1" }, board: "explainer", page: "intro", view: null }, nonce: 5 }).port
    const view = render(
      <BoardPlaces.Provider value={port}>
        <BoardCanvas {...CANVAS_TEST_PROPS} client={createFakeTendClient({ status: "ready" } as never)} session={sessionOf("s-w1", "Worker one", { explainer: tall })} stations={stations} />
      </BoardPlaces.Provider>,
    )
    const [x, y, w] = shownBoard(view.getByRole("img", { name: "Explainer" }))
    const pad = 216
    const scale = 720 / (1440 + pad * 2)
    expect(w).toBeCloseTo(800 / scale, 6)
    expect(x).toBeCloseTo(-pad - 40 / scale, 6)
    expect(y).toBeCloseTo(500 - pad - 40 / scale, 6)
  })

  test("restores the view a place was left with", () => {
    const it = mount(portBy({ place: { holder: { session: "s-lead" }, board: "notes", page: null, view: { x: -200, y: -100, scale: 2 } }, nonce: 3 }).port)
    expect(it.shown()).toEqual([100, 50, 400, 300])
  })

  test("a landing for another holder leaves this canvas where it is", () => {
    const it = mount(portBy({ place: { holder: { session: "s-w1" }, board: "explainer", page: null, view: null }, nonce: 4 }).port)
    expect(it.view.getByRole("tab", { name: "Index" }).getAttribute("aria-selected")).toBe("true")
  })

  test("without a pane, a link to this canvas's own board still follows", () => {
    const it = mount(null)
    fireEvent.click(it.view.getByRole("button", { name: "Go to Notes" }))
    expect(it.view.getByRole("tab", { name: "Notes" }).getAttribute("aria-selected")).toBe("true")
  })
})

describe("the pane's trail from the canvas", () => {
  test("a board-tab press is recorded with where the canvas was and the view it held", () => {
    const places = portBy()
    const it = mount(places.port)
    fireEvent.click(it.view.getByRole("tab", { name: "Notes" }))
    expect(places.switches).toEqual([
      {
        from: { holder: { session: "s-lead" }, board: "index", page: null, view: { x: 0, y: 0, scale: 1 } },
        to: { holder: { session: "s-lead" }, board: "notes", page: null, view: null },
      },
    ])
    expect(places.here()?.board).toBe("notes")
  })

  test("back and forward are the pane's arrows, their tip naming where they go", async () => {
    const places = portBy()
    const it = mount(places.port)
    const back = it.view.getByRole("button", { name: "Back" })
    await act(async () => {
      back.focus()
    })
    expect([...document.body.querySelectorAll('[role="tooltip"]')].map((tip) => tip.textContent)).toContain("Index · ⌥←")
    fireEvent.click(back)
    expect(places.steps).toEqual(["back"])
    expect((it.view.getByRole("button", { name: "Forward" }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe("a link inside a page", () => {
  const pageBoard: BoardRecord = {
    name: "Pages",
    revision: 1,
    shapes: [{ id: "page", kind: "html", x: 0, y: 0, w: 600, h: 300, html: '<h2 id="row" data-board-link="explainer" data-board-session="s-w1">Row seven</h2><p>Body</p>' }],
  }
  const layout: PageLayout = {
    height: 0,
    elementAt: (doc, at) => (at.y < 20 ? (at.x > 100 ? doc.querySelector("#row [data-tend-board-glyph] svg") : doc.querySelector("#row")) : doc.body),
  }
  const mountPage = async () => {
    const places = portBy()
    const patches: BoardPatchInput[] = []
    const pages = bridgedPages(layout)
    const client = createFakeTendClient({ status: "ready" } as never, { patchBoard: (input) => { patches.push(input); return Promise.resolve() } })
    const view = render(
      <BoardPlaces.Provider value={places.port}>
        <BoardCanvas {...CANVAS_TEST_PROPS} client={client} session={sessionOf("s-lead", "Lead", { pages: pageBoard })} stations={stations} pageFrames={pages.frames} initialCamera={{ x: 0, y: 0, scale: 1 }} />
      </BoardPlaces.Provider>,
    )
    await waitFor(() => expect(pages.pages).toHaveLength(1))
    const page = pages.latest()
    await waitFor(() => expect(page.doc.querySelector("#row [data-tend-board-glyph]")).not.toBeNull())
    return { view, places, patches, page }
  }

  test("is marked by the renderer, followed by a still press on its arrow, and anywhere else a still press selects the page and a drag selects its text", async () => {
    const it = await mountPage()
    expect(it.page.doc.querySelector("#row")!.hasAttribute("data-tend-board-go")).toBe(true)
    act(() => it.page.press({ x: 120, y: 10 }))
    await waitFor(() => expect(it.places.follows).toEqual([{ to: { session: "s-w1", board: "explainer" }, how: "here" }]))
    expect(it.patches).toEqual([])
    act(() => it.page.press({ x: 120, y: 10 }, { keys: { metaKey: true } }))
    await waitFor(() => expect(it.places.follows.at(-1)?.how).toBe("window"))
    act(() => it.page.press({ x: 40, y: 10 }))
    await waitFor(() => expect(it.patches.at(-1)?.ops).toEqual([{ op: "select", ids: ["page"] }]))
    act(() => it.page.press({ x: 120, y: 10 }, { to: { x: 160, y: 40 } }))
    act(() => it.page.press({ x: 120, y: 10 }))
    await waitFor(() => expect(it.places.follows).toHaveLength(3))
    expect(it.patches).toHaveLength(1)
  })

  test("under the Comment tool, a press on the arrow names the element and follows nothing", async () => {
    const it = await mountPage()
    fireEvent.click(it.view.getByRole("button", { name: /^Comment/ }))
    await waitFor(() => {
      it.page.hover({ x: 40, y: 10 })
      expect(it.page.doc.querySelector("#row")!.hasAttribute("data-tend-hover")).toBe(true)
    })
    act(() => it.page.press({ x: 120, y: 10 }))
    await waitFor(() => expect(it.page.doc.querySelector("#row")!.hasAttribute("data-tend-picked")).toBe(true))
    expect(it.places.follows).toEqual([])
  })
})

describe("a page element that opens a session", () => {
  const pageBoard: BoardRecord = {
    name: "Pages",
    revision: 1,
    shapes: [
      { id: "page", kind: "html", x: 0, y: 0, w: 600, h: 300, html: '<ul><li id="worker" data-board-session="s-w1">Worker one</li><li id="gone" data-board-session="s-gone">Gone worker</li></ul>' },
      { id: "box", kind: "rect", x: 0, y: 400, w: 160, h: 60, text: "Worker one", link: { session: "s-w1" } },
    ],
  }
  const layout: PageLayout = {
    height: 0,
    elementAt: (doc, at) => (at.y < 20 && at.x > 100 ? doc.querySelector("#worker [data-tend-board-glyph] svg") : doc.body),
  }

  test("wears the renderer's mark, opens the session through the same handler as a session-linked box, and reads stale when the session is gone", async () => {
    const opened: string[] = []
    const pages = bridgedPages(layout)
    const client = createFakeTendClient({ status: "ready" } as never)
    render(
      <BoardCanvas
        {...CANVAS_TEST_PROPS}
        client={client}
        session={sessionOf("s-lead", "Lead", { pages: pageBoard })}
        stations={stations}
        pageFrames={pages.frames}
        resolveSession={(id) => (id === "s-w1" ? worker : undefined)}
        onOpenSession={(id, how) => opened.push(`${id} ${how}`)}
        initialCamera={{ x: 0, y: 0, scale: 1 }}
      />,
    )
    await waitFor(() => expect(pages.pages).toHaveLength(1))
    const page = pages.latest()
    await waitFor(() => expect(page.doc.querySelector("#worker [data-tend-board-glyph]")).not.toBeNull())
    expect(page.doc.querySelector("#worker")!.hasAttribute("data-tend-board-go")).toBe(true)
    expect(page.doc.querySelector("#worker [data-tend-board-glyph]")!.getAttribute("data-tend-board-glyph")).toBe("")
    expect(page.doc.querySelector("#worker [data-tend-board-glyph]")!.getAttribute("title")).toBe("Worker one")
    expect(page.doc.querySelector("#gone [data-tend-board-glyph]")!.getAttribute("data-tend-board-glyph")).toBe("stale")
    act(() => page.press({ x: 120, y: 10 }))
    await waitFor(() => expect(opened).toEqual(["s-w1 beside"]))
    act(() => page.press({ x: 120, y: 10 }, { keys: { metaKey: true } }))
    await waitFor(() => expect(opened).toEqual(["s-w1 beside", "s-w1 tab"]))
    fireEvent.click(document.querySelector('[data-glance="box"]')!)
    expect(opened.at(-1)).toBe("s-w1 beside")
  })
})

describe("the person links a box to a board", () => {
  test("Link… offers the Boards, and choosing one writes link {id, to} through the same patch", async () => {
    const plain: BoardRecord = { ...index, shapes: [{ id: "free", kind: "rect", x: 0, y: 0, w: 160, h: 60, text: "free" }], selection: ["free"] }
    const patches: BoardPatchInput[] = []
    const client = createFakeTendClient({ status: "ready" } as never, { patchBoard: (input) => { patches.push(input); return Promise.resolve() } })
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={client} session={sessionOf("s-lead", "Lead", { index: plain, notes })} stations={stations} initialCamera={{ x: 0, y: 0, scale: 1 }} />)
    fireEvent.click(view.getByRole("button", { name: "Link…" }))
    const boards = view.getByRole("group", { name: "Boards" })
    expect([...boards.querySelectorAll('[role="menuitemradio"]')].map((row) => row.textContent)).toEqual(["Notes", "Explainer"])
    fireEvent.click([...boards.querySelectorAll<HTMLElement>('[role="menuitemradio"]')][1]!)
    await settle()
    expect(patches).toEqual([{ session: "s-lead", board: "index", ops: [{ op: "link", id: "free", to: { session: "s-w1", board: "explainer" } }] }])
    expect(view.getByRole("button", { name: "Go to Explainer" })).toBeTruthy()
  })
})
