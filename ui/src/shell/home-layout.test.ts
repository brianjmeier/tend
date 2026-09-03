import { describe, expect, test } from "bun:test"

import { homeLayout } from "./home-layout"

describe("Home's layout", () => {
  test("the first two contexts side by side, the rest as tabs of the first", () => {
    expect(homeLayout(["workers", "prs", "planner", "shells"])).toEqual({
      kind: "split",
      direction: "row",
      children: [
        { node: { kind: "tile", tabs: ["workers", "planner", "shells"], active: "workers" }, ratio: 1 },
        { node: { kind: "tile", tabs: ["prs"], active: "prs" }, ratio: 1 },
      ],
    })
  })

  test("one context is one pane; none is no tree; a narrow stage gathers", () => {
    expect(homeLayout(["workers"])).toEqual({ kind: "tile", tabs: ["workers"], active: "workers" })
    expect(homeLayout([])).toBeNull()
    expect(homeLayout(["workers", "prs"], 900)).toEqual({ kind: "tile", tabs: ["workers", "prs"], active: "workers" })
  })
})
