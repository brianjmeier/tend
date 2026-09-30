import "../../test-support/test-dom"

import { beforeEach, describe, expect, test } from "bun:test"

import {
  applyRememberedAppearance,
  closeBoardWorkspace,
  installBoardStorePort,
  legacyStoredDocument,
  openBoardWorkspace,
  pruneBoardPreferences,
  setBoardFocus,
  readBoardPreferences,
  reloadBoardPreferences,
  rememberAppearance,
  setBoardZoom,
  setChatColumn,
  setSheetShare,
  setStationOrder,
  setRailFolded,
  setWorkersFolded,
  setStationCardOrder,
  setStationCollapsed,
  setWorkspaceActiveStation,
  setWorkspaceTree,
  subscribeBoardPreferences,
} from "./board-preferences"
import type { WorkspaceTree } from "./workspace-layout"

const store = () => window.localStorage

/** The one document, as storage holds it. */
const stored = () => JSON.parse(store().getItem("tend.board") ?? "null")

const writeDocument = (document: unknown) => {
  store().setItem("tend.board", JSON.stringify(document))
  reloadBoardPreferences()
}

beforeEach(() => {
  installBoardStorePort()
  store().clear()
  reloadBoardPreferences()
})

describe("what the board remembers about how it was left", () => {
  test("a session's board workspace can be put away and opened again", () => {
    closeBoardWorkspace("sess-plan")
    closeBoardWorkspace("sess-plan")
    expect(stored().closedBoardSessions).toEqual(["sess-plan"])
    expect([...readBoardPreferences().closedBoardSessionIds]).toEqual([
      "sess-plan",
    ])

    openBoardWorkspace("sess-plan")
    expect(readBoardPreferences().closedBoardSessionIds.size).toBe(0)
    expect("closedBoardSessions" in stored()).toBe(false)
  })

  test("the short-lived per-board hiding shape migrates to a closed workspace", () => {
    writeDocument({
      collapsed: [],
      orders: {},
      hiddenBoards: [
        { sessionId: "sess-plan", boardId: "priorities" },
        { sessionId: "sess-plan", boardId: "scratch" },
      ],
    })

    expect([...readBoardPreferences().closedBoardSessionIds]).toEqual([
      "sess-plan",
    ])
  })

  test("the chat column beside a whiteboard is remembered in px, within bounds, and null is the default split", () => {
    setChatColumn(512.4)
    expect(stored().chatColumn).toBe(512)
    expect(readBoardPreferences().chatColumn).toBe(512)
    setChatColumn(10)
    expect(readBoardPreferences().chatColumn).toBe(512)
    setChatColumn(null)
    expect("chatColumn" in stored()).toBe(false)
    writeDocument({ collapsed: [], orders: {}, chatColumn: 700 })
    expect(readBoardPreferences().chatColumn).toBe(700)
    writeDocument({ collapsed: [], orders: {}, chatColumn: "wide" })
    expect(readBoardPreferences().chatColumn).toBeUndefined()
  })

  test("the sheet's share of its pane is remembered to a thousandth, inside (0, 1]; null is the drawn split", () => {
    setSheetShare(0.6078431)
    expect(stored().sheetShare).toBe(0.608)
    expect(readBoardPreferences().sheetShare).toBe(0.608)
    setSheetShare(1.2)
    expect(readBoardPreferences().sheetShare).toBe(0.608)
    setSheetShare(1)
    expect(readBoardPreferences().sheetShare).toBe(1)
    setSheetShare(null)
    expect("sheetShare" in stored()).toBe(false)
    writeDocument({ collapsed: [], orders: {}, sheetShare: "wide" })
    expect(readBoardPreferences().sheetShare).toBeUndefined()
  })

  test("the rail's fold stands in the document as a word, and shown is absence", () => {
    setRailFolded(true)
    expect(stored().rail).toBe("folded")
    expect(readBoardPreferences().railFolded).toBe(true)
    setRailFolded(false)
    expect("rail" in stored()).toBe(false)
    expect(readBoardPreferences().railFolded).toBeUndefined()
    writeDocument({ collapsed: [], orders: {}, rail: "folded" })
    expect(readBoardPreferences().railFolded).toBe(true)
    writeDocument({ collapsed: [], orders: {}, rail: "sideways" })
    expect(readBoardPreferences().railFolded).toBeUndefined()
  })

  test("the workers deck's fold stands the same way, and is one standing preference (ledger 304)", () => {
    setWorkersFolded(true)
    expect(stored().workers).toBe("folded")
    expect(readBoardPreferences().workersFolded).toBe(true)
    setWorkersFolded(false)
    expect("workers" in stored()).toBe(false)
    expect(readBoardPreferences().workersFolded).toBeUndefined()
    writeDocument({ collapsed: [], orders: {}, workers: "folded" })
    expect(readBoardPreferences().workersFolded).toBe(true)
    writeDocument({ collapsed: [], orders: {}, workers: "open" })
    expect(readBoardPreferences().workersFolded).toBeUndefined()
  })

  test("a closed station stands in the one document, and is read back", () => {
    setStationCollapsed("workers", true)
    expect(stored().collapsed).toEqual(["workers"])
    expect(readBoardPreferences().collapsedStationIds.has("workers")).toBe(true)

    setStationCollapsed("workers", false)
    expect(stored().collapsed).toEqual([])
    expect(readBoardPreferences().collapsedStationIds.has("workers")).toBe(
      false,
    )
  })

  test("a card order stands in the same document, under its station's id", () => {
    setStationCardOrder("workers", ["sess-b", "sess-a"])
    expect(stored().orders).toEqual({ workers: ["sess-b", "sess-a"] })
    expect(readBoardPreferences().cardOrders.get("workers")).toEqual([
      "sess-b",
      "sess-a",
    ])

    setStationCardOrder("workers", [])
    expect(stored().orders).toEqual({})
    expect(readBoardPreferences().cardOrders.has("workers")).toBe(false)
  })

  test("the order the hand dragged the stations into stands in the one document and is read back", () => {
    setStationOrder(["workers", "reviewers", "planner"])
    expect(stored().stationOrder).toEqual(["workers", "reviewers", "planner"])
    expect(readBoardPreferences().stationOrder).toEqual([
      "workers",
      "reviewers",
      "planner",
    ])

    writeDocument({
      collapsed: [],
      orders: {},
      stationOrder: ["planner", "workers"],
    })
    expect(readBoardPreferences().stationOrder).toEqual(["planner", "workers"])
  })

  test("an empty station order forgets the key", () => {
    setStationOrder(["workers", "reviewers"])
    setStationOrder([])
    expect("stationOrder" in stored()).toBe(false)
    expect(readBoardPreferences().stationOrder).toBeUndefined()
  })

  test("writing the same station order twice does not touch the document", () => {
    setStationOrder(["workers", "reviewers"])
    const standing = readBoardPreferences()
    const before = store().getItem("tend.board")

    setStationOrder(["workers", "reviewers"])

    expect(store().getItem("tend.board")).toBe(before)
    expect(readBoardPreferences()).toBe(standing)
  })

  test("a station order that is not an array of strings is no order at all", () => {
    writeDocument({ collapsed: [], orders: {}, stationOrder: "workers" })
    expect(readBoardPreferences().stationOrder).toBeUndefined()
    writeDocument({ collapsed: [], orders: {}, stationOrder: { first: "workers" } })
    expect(readBoardPreferences().stationOrder).toBeUndefined()
    writeDocument({ collapsed: [], orders: {}, stationOrder: [3, true, null] })
    expect(readBoardPreferences().stationOrder).toBeUndefined()
  })

  test("one write does not disturb what the others wrote", () => {
    setStationCollapsed("workers", true)
    setStationCardOrder("reviewers", ["two", "one"])
    rememberAppearance("light")

    expect(stored()).toEqual({
      appearance: "light",
      collapsed: ["workers"],
      orders: { reviewers: ["two", "one"] },
    })
  })

  test("what a previous run wrote is what the next run opens with", () => {
    writeDocument({
      collapsed: ["reviewers"],
      orders: { reviewers: ["two", "one"] },
    })

    const preferences = readBoardPreferences()
    expect(preferences.collapsedStationIds.has("reviewers")).toBe(true)
    expect(preferences.cardOrders.get("reviewers")).toEqual(["two", "one"])
  })

  test("nonsense in storage is no preference at all, never a crash", () => {
    store().setItem("tend.board", "{not json")
    reloadBoardPreferences()
    expect(readBoardPreferences().cardOrders.size).toBe(0)

    writeDocument({ collapsed: "maybe", orders: { reviewers: "sometime" } })
    const preferences = readBoardPreferences()
    expect(preferences.cardOrders.has("reviewers")).toBe(false)
    expect(preferences.collapsedStationIds.size).toBe(0)
  })

  test("the snapshot is one value until a write lands, and subscribers hear it", () => {
    const first = readBoardPreferences()
    expect(readBoardPreferences()).toBe(first)

    let heard = 0
    const unsubscribe = subscribeBoardPreferences(() => {
      heard += 1
    })
    setStationCollapsed("workers", true)
    expect(heard).toBe(1)
    expect(readBoardPreferences()).not.toBe(first)

    /* A write that writes nothing new is not a write. */
    setStationCollapsed("workers", true)
    expect(heard).toBe(1)

    unsubscribe()
    setStationCollapsed("workers", false)
    expect(heard).toBe(1)
  })

  /* The fold has to happen whether or not it can be remembered: a webview
     with no quota is a board that forgets, not a board that refuses. */
  test("storage that refuses the write still folds the region this run", () => {
    /* A webview with no quota, a browser in private mode: `setItem` throws.
       The module resolves its storage per call and prefers the global one,
       so standing one here is the whole stand-in. */
    const refusing = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError")
      },
      removeItem: () => {},
      clear: () => {},
      key: () => null,
      length: 0,
    } as unknown as Storage
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: refusing,
    })
    try {
      reloadBoardPreferences()
      setStationCollapsed("workers", true)
      expect(readBoardPreferences().collapsedStationIds.has("workers")).toBe(
        true,
      )
    } finally {
      delete (globalThis as { localStorage?: Storage }).localStorage
    }
    /* And genuinely forgotten by the next launch — the run kept it, storage
       never did. */
    reloadBoardPreferences()
    expect(readBoardPreferences().collapsedStationIds.has("workers")).toBe(
      false,
    )
  })
})

describe("forgetting the stations that left the board", () => {
  test("drops what was remembered about a station that is gone", () => {
    setStationCollapsed("workers", true)
    setStationCollapsed("retired", true)
    setStationCardOrder("workers", ["sess-b", "sess-a"])
    setStationCardOrder("retired", ["sess-x"])

    pruneBoardPreferences(["workers"])

    const preferences = readBoardPreferences()
    expect([...preferences.collapsedStationIds]).toEqual(["workers"])
    expect([...preferences.cardOrders.keys()]).toEqual(["workers"])
    expect(stored()).toEqual({
      collapsed: ["workers"],
      orders: { workers: ["sess-b", "sess-a"] },
    })
  })

  test("drops the stations that left the board and keeps the rest in their order", () => {
    setStationOrder(["workers", "retired", "reviewers"])

    pruneBoardPreferences(["workers", "reviewers"])

    expect(readBoardPreferences().stationOrder).toEqual([
      "workers",
      "reviewers",
    ])
    expect(stored().stationOrder).toEqual(["workers", "reviewers"])

    pruneBoardPreferences(["planner"])
    expect("stationOrder" in stored()).toBe(false)
    expect(readBoardPreferences().stationOrder).toBeUndefined()
  })

  test("keeps the appearance, which belongs to no station", () => {
    rememberAppearance("light")
    setStationCollapsed("retired", true)

    pruneBoardPreferences([])

    expect(readBoardPreferences().appearance).toBe("light")
  })

  test("drops closed-board memory for sessions that are gone", () => {
    closeBoardWorkspace("sess-plan")
    closeBoardWorkspace("sess-retired")

    pruneBoardPreferences(["workers"], ["sess-plan"])

    expect([...readBoardPreferences().closedBoardSessionIds]).toEqual([
      "sess-plan",
    ])
    expect(stored().closedBoardSessions).toEqual(["sess-plan"])
  })

  test("a prune that drops nothing is not a write", () => {
    setStationCollapsed("workers", true)
    const standing = readBoardPreferences()

    pruneBoardPreferences(["workers", "reviewers"])

    expect(readBoardPreferences()).toBe(standing)
  })

})

describe("the appearance the board last stood in", () => {
  test("stands in the one document and is read back", () => {
    rememberAppearance("light")
    expect(stored().appearance).toBe("light")
    expect(readBoardPreferences().appearance).toBe("light")

    rememberAppearance("dark")
    expect(readBoardPreferences().appearance).toBe("dark")
  })

  test("paints the document before anything else renders", () => {
    document.documentElement.dataset.appearance = "dark"
    writeDocument({ appearance: "light" })

    applyRememberedAppearance()

    expect(document.documentElement.dataset.appearance).toBe("light")
  })

  test("paints nothing when nothing is remembered", () => {
    document.documentElement.dataset.appearance = "dark"

    applyRememberedAppearance()

    expect(document.documentElement.dataset.appearance).toBe("dark")
  })

  test("a ramp Tend does not have is no memory at all", () => {
    writeDocument({ appearance: "sepia" })

    expect(readBoardPreferences().appearance).toBeUndefined()
  })
})

describe("the scale the hand set the canvas to", () => {
  test("stands in the one document and is read back", () => {
    setBoardZoom(0.9)
    expect(stored().zoom).toBe(0.9)
    expect(readBoardPreferences().zoom).toBe(0.9)
  })

  test("a standing scale is no preference at all", () => {
    setBoardZoom(0.9)
    setBoardZoom(1)
    expect(stored().zoom).toBeUndefined()
    expect(readBoardPreferences().zoom).toBeUndefined()
  })

  test("a scale outside the bounds is never remembered", () => {
    setBoardZoom(4)
    expect(readBoardPreferences().zoom).toBeUndefined()

    writeDocument({ zoom: 12 })
    expect(readBoardPreferences().zoom).toBeUndefined()

    writeDocument({ zoom: "large" })
    expect(readBoardPreferences().zoom).toBeUndefined()
  })
})

describe("the workspace the board was left in", () => {
  test("nothing remembered is the derived tab group, and no slice at all", () => {
    expect(readBoardPreferences().workspace).toBeUndefined()
  })

  test("the split tree and current station stand in the one document", () => {
    const tree: WorkspaceTree = {
      kind: "split",
      direction: "row",
      children: [
        {
          node: { kind: "tile", tabs: ["workers"], active: "workers" },
          ratio: 1.5,
        },
        {
          node: {
            kind: "tile",
            tabs: ["planner", "reviewers"],
            active: "planner",
          },
          ratio: 1,
        },
      ],
    }

    setWorkspaceTree(tree)
    setWorkspaceActiveStation("planner")

    expect(stored().workspace).toEqual({ tree, active: "planner" })
    expect(readBoardPreferences().workspace).toEqual({
      tree,
      active: "planner",
    })
  })

  test("handing the tree back at the default removes the whole slice", () => {
    setWorkspaceTree({
      kind: "tile",
      tabs: ["workers"],
      active: "workers",
    })
    setWorkspaceTree(null)
    expect(readBoardPreferences().workspace).toBeUndefined()
    expect(stored().workspace).toBeUndefined()
  })

  test("the modes prototype migrates tabs into one tile on its next write", () => {
    writeDocument({
      workspace: {
        mode: "tabs",
        tabOrder: ["workers", "planner"],
        activeTab: "planner",
        grid: [],
      },
    })
    expect(readBoardPreferences().workspace).toEqual({
      tree: {
        kind: "tile",
        tabs: ["workers", "planner"],
        active: "planner",
      },
      active: "planner",
    })

    setWorkspaceActiveStation("workers")
    expect(stored().workspace).toEqual({
      tree: {
        kind: "tile",
        tabs: ["workers", "planner"],
        active: "planner",
      },
      active: "workers",
    })
  })

  test("the modes prototype migrates a pinned grid into a row of tiles", () => {
    writeDocument({
      workspace: {
        mode: "grid",
        tabOrder: ["workers", "planner", "reviewers"],
        activeTab: "planner",
        grid: ["workers", "planner"],
      },
    })
    expect(readBoardPreferences().workspace).toEqual({
      tree: {
        kind: "split",
        direction: "row",
        children: [
          {
            node: { kind: "tile", tabs: ["workers"], active: "workers" },
            ratio: 1,
          },
          {
            node: { kind: "tile", tabs: ["planner"], active: "planner" },
            ratio: 1,
          },
        ],
      },
      active: "planner",
    })
  })

  test("a malformed tree is no workspace preference at all", () => {
    writeDocument({
      workspace: {
        tree: { kind: "tile", tabs: [], active: "workers" },
        active: 42,
      },
    })
    expect(readBoardPreferences().workspace).toBeUndefined()
  })

  test("a prune sheds departed tabs, dissolves empty tiles, and clears current", () => {
    setWorkspaceTree({
      kind: "split",
      direction: "row",
      children: [
        {
          node: { kind: "tile", tabs: ["workers"], active: "workers" },
          ratio: 1,
        },
        {
          node: { kind: "tile", tabs: ["retired"], active: "retired" },
          ratio: 1,
        },
      ],
    })
    setWorkspaceActiveStation("retired")

    pruneBoardPreferences(["workers"])

    expect(readBoardPreferences().workspace).toEqual({
      tree: { kind: "tile", tabs: ["workers"], active: "workers" },
      active: null,
    })
    expect(stored().workspace).toEqual({
      tree: { kind: "tile", tabs: ["workers"], active: "workers" },
      active: null,
    })
  })

  test("a prune that drops nothing from the slice is not a write", () => {
    setWorkspaceTree({
      kind: "tile",
      tabs: ["workers"],
      active: "workers",
    })
    setWorkspaceActiveStation("workers")
    const standing = readBoardPreferences()

    pruneBoardPreferences(["workers"])

    expect(readBoardPreferences()).toBe(standing)
  })
})

describe("where the document is kept", () => {
  test("a shell's store takes the browser's place: read once, written whole, snapshot first", () => {
    const writes: string[] = []
    let held: string | null = JSON.stringify({
      collapsed: ["workers"],
      orders: {},
      rail: "folded",
    })
    installBoardStorePort({
      read: () => held,
      write: (document) => {
        held = document
        writes.push(document)
      },
    })
    expect(readBoardPreferences().collapsedStationIds.has("workers")).toBe(true)
    expect(readBoardPreferences().railFolded).toBe(true)
    /* The browser's key is not consulted while a store is installed. */
    expect(store().getItem("tend.board")).toBeNull()

    setStationCollapsed("workers", false)
    expect(writes).toHaveLength(1)
    expect(JSON.parse(writes[0]!).collapsed).toEqual([])
    expect(store().getItem("tend.board")).toBeNull()

    /* A store that refuses costs the next launch, never this click. */
    installBoardStorePort({
      read: () => held,
      write: () => {
        throw new Error("no quota")
      },
    })
    setRailFolded(false)
    expect(readBoardPreferences().railFolded).toBeUndefined()

    /* Cleared, the browser's storage speaks again. */
    installBoardStorePort()
    expect(readBoardPreferences().collapsedStationIds.size).toBe(0)
  })

  test("the browser's document is read for a shell about to keep it elsewhere", () => {
    expect(legacyStoredDocument()).toBeNull()
    store().setItem("tend.canvas", JSON.stringify({ collapsed: ["a"], orders: {} }))
    expect(JSON.parse(legacyStoredDocument() ?? "null").collapsed).toEqual(["a"])
    store().setItem("tend.board", JSON.stringify({ collapsed: ["b"], orders: {} }))
    expect(JSON.parse(legacyStoredDocument() ?? "null").collapsed).toEqual(["b"])
  })
})

describe("the stage as it was left", () => {
  test("a session or a desk stands in the document under its station; null is the Board whole", () => {
    setBoardFocus({ stationId: "workers", sessionId: "sess-w1" })
    expect(stored().focus).toEqual({ stationId: "workers", sessionId: "sess-w1" })
    expect(readBoardPreferences().focus).toEqual({
      stationId: "workers",
      sessionId: "sess-w1",
    })
    const standing = readBoardPreferences()
    setBoardFocus({ stationId: "workers", sessionId: "sess-w1" })
    expect(readBoardPreferences()).toBe(standing)

    setBoardFocus({ stationId: "prs", desk: "#7" })
    expect(stored().focus).toEqual({ stationId: "prs", desk: "#7" })

    setBoardFocus(null)
    expect("focus" in stored()).toBe(false)
    expect(readBoardPreferences().focus).toBeUndefined()
  })

  test("a focus that names no place reads as none", () => {
    writeDocument({ collapsed: [], orders: {}, focus: { sessionId: "sess-w1" } })
    expect(readBoardPreferences().focus).toBeUndefined()
    writeDocument({ collapsed: [], orders: {}, focus: { stationId: "workers" } })
    expect(readBoardPreferences().focus).toBeUndefined()
    writeDocument({
      collapsed: [],
      orders: {},
      focus: { stationId: "workers", desk: "#3" },
    })
    expect(readBoardPreferences().focus).toEqual({ stationId: "workers", desk: "#3" })
  })

  test("a prune drops the stage with its departed station and keeps a live one", () => {
    setBoardFocus({ stationId: "retired", sessionId: "sess-r1" })
    pruneBoardPreferences(["workers"])
    expect(readBoardPreferences().focus).toBeUndefined()
    expect("focus" in stored()).toBe(false)

    setBoardFocus({ stationId: "workers", sessionId: "sess-w1" })
    const standing = readBoardPreferences()
    pruneBoardPreferences(["workers"])
    expect(readBoardPreferences()).toBe(standing)
  })
})
