import "./test-dom"

import { beforeEach, describe, expect, test } from "bun:test"

import {
  applyRememberedAppearance,
  pruneCanvasPreferences,
  readCanvasPreferences,
  reloadCanvasPreferences,
  rememberAppearance,
  setContextCardOrder,
  setContextCollapsed,
  subscribeCanvasPreferences,
} from "./canvas-preferences"

const store = () => window.localStorage

/** The one document, as storage holds it. */
const stored = () => JSON.parse(store().getItem("tend.canvas") ?? "null")

const writeDocument = (document: unknown) => {
  store().setItem("tend.canvas", JSON.stringify(document))
  reloadCanvasPreferences()
}

beforeEach(() => {
  store().clear()
  reloadCanvasPreferences()
})

describe("what the canvas remembers about how it was left", () => {
  test("a closed context stands in the one document, and is read back", () => {
    setContextCollapsed("workers", true)
    expect(stored().collapsed).toEqual(["workers"])
    expect(readCanvasPreferences().collapsedContextIds.has("workers")).toBe(true)

    setContextCollapsed("workers", false)
    expect(stored().collapsed).toEqual([])
    expect(readCanvasPreferences().collapsedContextIds.has("workers")).toBe(
      false,
    )
  })

  test("a card order stands in the same document, under its context's id", () => {
    setContextCardOrder("workers", ["sess-b", "sess-a"])
    expect(stored().orders).toEqual({ workers: ["sess-b", "sess-a"] })
    expect(readCanvasPreferences().cardOrders.get("workers")).toEqual([
      "sess-b",
      "sess-a",
    ])

    setContextCardOrder("workers", [])
    expect(stored().orders).toEqual({})
    expect(readCanvasPreferences().cardOrders.has("workers")).toBe(false)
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

    const preferences = readCanvasPreferences()
    expect(preferences.collapsedContextIds.has("reviewers")).toBe(true)
    expect(preferences.cardOrders.get("reviewers")).toEqual(["two", "one"])
  })

  test("nonsense in storage is no preference at all, never a crash", () => {
    store().setItem("tend.canvas", "{not json")
    reloadCanvasPreferences()
    expect(readCanvasPreferences().cardOrders.size).toBe(0)

    writeDocument({ collapsed: "maybe", orders: { reviewers: "sometime" } })
    const preferences = readCanvasPreferences()
    expect(preferences.cardOrders.has("reviewers")).toBe(false)
    expect(preferences.collapsedContextIds.size).toBe(0)
  })

  test("the snapshot is one value until a write lands, and subscribers hear it", () => {
    const first = readCanvasPreferences()
    expect(readCanvasPreferences()).toBe(first)

    let heard = 0
    const unsubscribe = subscribeCanvasPreferences(() => {
      heard += 1
    })
    setContextCollapsed("workers", true)
    expect(heard).toBe(1)
    expect(readCanvasPreferences()).not.toBe(first)

    /* A write that writes nothing new is not a write. */
    setContextCollapsed("workers", true)
    expect(heard).toBe(1)

    unsubscribe()
    setContextCollapsed("workers", false)
    expect(heard).toBe(1)
  })

  /* The fold has to happen whether or not it can be remembered: a webview
     with no quota is a canvas that forgets, not a canvas that refuses. */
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
      reloadCanvasPreferences()
      setContextCollapsed("workers", true)
      expect(readCanvasPreferences().collapsedContextIds.has("workers")).toBe(
        true,
      )
    } finally {
      delete (globalThis as { localStorage?: Storage }).localStorage
    }
    /* And genuinely forgotten by the next launch — the run kept it, storage
       never did. */
    reloadCanvasPreferences()
    expect(readCanvasPreferences().collapsedContextIds.has("workers")).toBe(
      false,
    )
  })
})

describe("forgetting the contexts that left the canvas", () => {
  test("drops what was remembered about a context that is gone", () => {
    setContextCollapsed("workers", true)
    setContextCollapsed("retired", true)
    setContextCardOrder("workers", ["sess-b", "sess-a"])
    setContextCardOrder("retired", ["sess-x"])

    pruneCanvasPreferences(["workers"])

    const preferences = readCanvasPreferences()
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

    pruneCanvasPreferences([])

    expect(readCanvasPreferences().appearance).toBe("light")
  })

  test("a prune that drops nothing is not a write", () => {
    setContextCollapsed("workers", true)
    const standing = readCanvasPreferences()

    pruneCanvasPreferences(["workers", "reviewers"])

    expect(readCanvasPreferences()).toBe(standing)
  })
})

describe("the appearance the canvas last stood in", () => {
  test("stands in the one document and is read back", () => {
    rememberAppearance("light")
    expect(stored().appearance).toBe("light")
    expect(readCanvasPreferences().appearance).toBe("light")

    rememberAppearance("dark")
    expect(readCanvasPreferences().appearance).toBe("dark")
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

    expect(readCanvasPreferences().appearance).toBeUndefined()
  })
})
