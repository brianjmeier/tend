import { describe, expect, test } from "bun:test"

import { fakeAppearanceEdge } from "../../test-support/appearance"
import { keptAppearance } from "./appearance"

describe("the appearance the page keeps", () => {
  test("with nothing kept it is System, painted as the machine is", () => {
    const edge = fakeAppearanceEdge({ kind: "working", holds: null }, true)
    const appearance = keptAppearance(edge)
    expect(appearance.chosen()).toBe("system")
    expect(edge.painted()).toEqual(["dark"])
  })

  test("the kept choice paints the document before anything else, and outranks the machine", () => {
    const edge = fakeAppearanceEdge({ kind: "working", holds: "light" }, true)
    keptAppearance(edge)
    expect(edge.painted()).toEqual(["light"])
    edge.machineTurns(false)
    edge.machineTurns(true)
    expect(edge.painted()).toEqual(["light"])
  })

  test("choosing Dark paints it at once and is what the next load finds", () => {
    const edge = fakeAppearanceEdge({ kind: "working", holds: null }, false)
    keptAppearance(edge).choose("dark")
    expect(edge.painted()).toEqual(["light", "dark"])
    expect(edge.stored()).toBe("dark")
    const reloaded = keptAppearance(edge)
    expect(reloaded.chosen()).toBe("dark")
    expect(edge.painted().at(-1)).toBe("dark")
  })

  test("System is kept as System, so after a reload the page follows the machine again", () => {
    const edge = fakeAppearanceEdge({ kind: "working", holds: "dark" }, false)
    keptAppearance(edge).choose("system")
    expect(edge.stored()).toBe("system")
    const reloaded = keptAppearance(edge)
    expect(reloaded.chosen()).toBe("system")
    expect(edge.painted().at(-1)).toBe("light")
    edge.machineTurns(true)
    expect(edge.painted().at(-1)).toBe("dark")
  })

  test("a kept word that is not a choice reads as System", () => {
    const edge = fakeAppearanceEdge({ kind: "working", holds: "sepia" }, true)
    expect(keptAppearance(edge).chosen()).toBe("system")
  })

  test("storage that cannot be read or written leaves the choice at System and the page working", () => {
    const edge = fakeAppearanceEdge({ kind: "broken" }, false)
    const appearance = keptAppearance(edge)
    expect(appearance.chosen()).toBe("system")
    expect(() => appearance.choose("dark")).not.toThrow()
    expect(edge.painted().at(-1)).toBe("dark")
    expect(keptAppearance(edge).chosen()).toBe("system")
  })
})
