import "./test-dom"

import { beforeEach, describe, expect, test } from "bun:test"

import {
  applyRememberedAppearance,
  pruneBoardPreferences,
  readBoardPreferences,
  reloadBoardPreferences,
  rememberAppearance,
  setBoardContextOrder,
  setBoardZoom,
  setContextCardOrder,
  setContextCollapsed,
  setContextColumnWidth,
  setWorkspaceActiveContext,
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
  store().clear()
  reloadBoardPreferences()
})

describe("what the board remembers about how it was left", () => {
  test("a closed context stands in the one document, and is read back", () => {
    setContextCollapsed("workers", true)
    expect(stored().collapsed).toEqual(["workers"])
    expect(readBoardPreferences().collapsedContextIds.has("workers")).toBe(true)

    setContextCollapsed("workers", false)
    expect(stored().collapsed).toEqual([])
    expect(readBoardPreferences().collapsedContextIds.has("workers")).toBe(
      false,
    )
  })

  test("a card order stands in the same document, under its context's id", () => {
    setContextCardOrder("workers", ["sess-b", "sess-a"])
    expect(stored().orders).toEqual({ workers: ["sess-b", "sess-a"] })
    expect(readBoardPreferences().cardOrders.get("workers")).toEqual([
      "sess-b",
      "sess-a",
    ])

    setContextCardOrder("workers", [])
    expect(stored().orders).toEqual({})
    expect(readBoardPreferences().cardOrders.has("workers")).toBe(false)
  })

  test("a hand-pinned width stands in the document, and null hands it back", () => {
    setContextColumnWidth("prs", 460)
    expect(stored().widths).toEqual({ prs: 460 })
    expect(readBoardPreferences().columnWidths.get("prs")).toBe(460)

    setContextColumnWidth("prs", null)
    expect(stored().widths).toBeUndefined()
    expect(readBoardPreferences().columnWidths.has("prs")).toBe(false)
  })

  test("a width that is no number at all never lands", () => {
    setContextColumnWidth("prs", Number.NaN)
    setContextColumnWidth("prs", -40)
    expect(readBoardPreferences().columnWidths.size).toBe(0)
    writeDocument({ widths: { prs: "wide", workers: 333.4 } })
    expect(readBoardPreferences().columnWidths.get("prs")).toBeUndefined()
    expect(readBoardPreferences().columnWidths.get("workers")).toBe(333)
  })

  test("one write does not disturb what the others wrote", () => {
    setContextCollapsed("workers", true)
    setContextCardOrder("reviewers", ["two", "one"])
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
    expect(preferences.collapsedContextIds.has("reviewers")).toBe(true)
    expect(preferences.cardOrders.get("reviewers")).toEqual(["two", "one"])
  })

  test("nonsense in storage is no preference at all, never a crash", () => {
    store().setItem("tend.board", "{not json")
    reloadBoardPreferences()
    expect(readBoardPreferences().cardOrders.size).toBe(0)

    writeDocument({ collapsed: "maybe", orders: { reviewers: "sometime" } })
    const preferences = readBoardPreferences()
    expect(preferences.cardOrders.has("reviewers")).toBe(false)
    expect(preferences.collapsedContextIds.size).toBe(0)
  })

  test("the snapshot is one value until a write lands, and subscribers hear it", () => {
    const first = readBoardPreferences()
    expect(readBoardPreferences()).toBe(first)

    let heard = 0
    const unsubscribe = subscribeBoardPreferences(() => {
      heard += 1
    })
    setContextCollapsed("workers", true)
    expect(heard).toBe(1)
    expect(readBoardPreferences()).not.toBe(first)

    /* A write that writes nothing new is not a write. */
    setContextCollapsed("workers", true)
    expect(heard).toBe(1)

    unsubscribe()
    setContextCollapsed("workers", false)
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
      setContextCollapsed("workers", true)
      expect(readBoardPreferences().collapsedContextIds.has("workers")).toBe(
        true,
      )
    } finally {
      delete (globalThis as { localStorage?: Storage }).localStorage
    }
    /* And genuinely forgotten by the next launch — the run kept it, storage
       never did. */
    reloadBoardPreferences()
    expect(readBoardPreferences().collapsedContextIds.has("workers")).toBe(
      false,
    )
  })
})

describe("forgetting the contexts that left the board", () => {
  test("a pruned context loses its width with everything else", () => {
    setContextColumnWidth("gone", 500)
    setContextColumnWidth("prs", 460)
    pruneBoardPreferences(["prs"])
    expect(readBoardPreferences().columnWidths.get("gone")).toBeUndefined()
    expect(readBoardPreferences().columnWidths.get("prs")).toBe(460)
  })

  test("drops what was remembered about a context that is gone", () => {
    setContextCollapsed("workers", true)
    setContextCollapsed("retired", true)
    setContextCardOrder("workers", ["sess-b", "sess-a"])
    setContextCardOrder("retired", ["sess-x"])

    pruneBoardPreferences(["workers"])

    const preferences = readBoardPreferences()
    expect([...preferences.collapsedContextIds]).toEqual(["workers"])
    expect([...preferences.cardOrders.keys()]).toEqual(["workers"])
    expect(stored()).toEqual({
      collapsed: ["workers"],
      orders: { workers: ["sess-b", "sess-a"] },
    })
  })

  test("keeps the appearance, which belongs to no context", () => {
    rememberAppearance("light")
    setContextCollapsed("retired", true)

    pruneBoardPreferences([])

    expect(readBoardPreferences().appearance).toBe("light")
  })

  test("a prune that drops nothing is not a write", () => {
    setContextCollapsed("workers", true)
    const standing = readBoardPreferences()

    pruneBoardPreferences(["workers", "reviewers"])

    expect(readBoardPreferences()).toBe(standing)
  })

  test("a dragged context order sheds the contexts that left, keeping its order", () => {
    setBoardContextOrder(["planner", "retired", "workers"])

    pruneBoardPreferences(["workers", "planner"])

    expect(readBoardPreferences().contextOrder).toEqual(["planner", "workers"])
  })
})

describe("the order the contexts were dragged into", () => {
  test("stands in the one document and is read back", () => {
    setBoardContextOrder(["planner", "workers", "reviewers"])
    expect(stored().contextOrder).toEqual(["planner", "workers", "reviewers"])
    expect(readBoardPreferences().contextOrder).toEqual([
      "planner",
      "workers",
      "reviewers",
    ])
  })

  test("an empty order forgets the preference entirely", () => {
    setBoardContextOrder(["planner", "workers"])
    setBoardContextOrder([])
    expect(readBoardPreferences().contextOrder).toBeUndefined()
    expect(stored().contextOrder).toBeUndefined()
  })

  test("writing the same order again is not a write", () => {
    setBoardContextOrder(["planner", "workers"])
    const standing = readBoardPreferences()
    setBoardContextOrder(["planner", "workers"])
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

  test("the split tree and current context stand in the one document", () => {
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
    setWorkspaceActiveContext("planner")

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

    setWorkspaceActiveContext("workers")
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
    setWorkspaceActiveContext("retired")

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
    setWorkspaceActiveContext("workers")
    const standing = readBoardPreferences()

    pruneBoardPreferences(["workers"])

    expect(readBoardPreferences()).toBe(standing)
  })
})
