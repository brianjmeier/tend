import { describe, expect, test } from "bun:test"

import { laneGroupOf, orderLane, type LaneRow } from "./ordering"

const MINUTE = 60 * 1000
const NOW = Date.parse("2026-09-23T15:00:00Z")

const row = (id: string, fields: Partial<LaneRow> = {}): LaneRow => ({ id, standing: "working", needsYou: false, edges: [], children: [], ...fields })
const idsOf = (rows: LaneRow[]): string[] => rows.map((each) => each.id)

describe("the lane is ordered by one fixed precedence", () => {
  test("needs you, then a boundary within 15 m, then working, then back-burner, then outside", () => {
    const rows = [
      row("outside", { standing: "outside", createdAt: 1 }),
      row("back-burner", { standing: "back-burner", createdAt: 2 }),
      row("working", { createdAt: 3 }),
      row("boundary", { edges: [NOW + 10 * MINUTE], createdAt: 4 }),
      row("needs-you", { needsYou: true, createdAt: 5 }),
    ]
    expect(idsOf(orderLane(rows, NOW))).toEqual(["needs-you", "boundary", "working", "back-burner", "outside"])
  })

  test("a boundary exactly 15 m away counts; one 15 m and a second away does not", () => {
    const rows = [row("far", { edges: [NOW + 15 * MINUTE + 1000], createdAt: 1 }), row("edge", { edges: [NOW + 15 * MINUTE], createdAt: 2 })]
    expect(rows.map((each) => laneGroupOf(each, NOW))).toEqual(["working", "boundary"])
  })

  test("a boundary already passed does not lift a row", () => {
    expect(laneGroupOf(row("passed", { edges: [NOW - MINUTE] }), NOW)).toBe("working")
  })

  test("the order does not depend on the order rows arrive in", () => {
    const rows = [row("a", { createdAt: 3 }), row("b", { needsYou: true, createdAt: 2 }), row("c", { standing: "outside", createdAt: 1 })]
    expect(idsOf(orderLane(rows, NOW))).toEqual(idsOf(orderLane([...rows].reverse(), NOW)))
  })
})

describe("within a group, start order", () => {
  test("the worker that started first stands first", () => {
    const rows = [row("late", { createdAt: 300 }), row("early", { createdAt: 100 }), row("middle", { createdAt: 200 })]
    expect(idsOf(orderLane(rows, NOW))).toEqual(["early", "middle", "late"])
  })

  test("a worker with no start time stands after every worker that has one, and those without are ordered by id", () => {
    const rows = [row("z-unknown"), row("known", { createdAt: 100 }), row("a-unknown")]
    expect(idsOf(orderLane(rows, NOW))).toEqual(["known", "a-unknown", "z-unknown"])
  })

  test("two workers that started at the same instant are ordered by id", () => {
    const rows = [row("b", { createdAt: 100 }), row("a", { createdAt: 100 })]
    expect(idsOf(orderLane(rows, NOW))).toEqual(["a", "b"])
  })
})

describe("a child needing Brian lifts its parent", () => {
  test("a working parent whose child needs you stands in the needs-you group", () => {
    const parent = row("parent", { createdAt: 1, children: [row("child", { needsYou: true })] })
    expect(laneGroupOf(parent, NOW)).toBe("needs you")
  })

  test("a back-burner parent whose child needs you is lifted, never hidden", () => {
    const parent = row("parent", { standing: "back-burner", createdAt: 1, children: [row("child", { needsYou: true })] })
    const others = [row("working", { createdAt: 0 })]
    expect(idsOf(orderLane([...others, parent], NOW))).toEqual(["parent", "working"])
  })

  test("a grandchild needing you lifts the whole branch", () => {
    const parent = row("parent", { standing: "outside", children: [row("child", { children: [row("grandchild", { needsYou: true })] })] })
    expect(laneGroupOf(parent, NOW)).toBe("needs you")
  })

  test("children are ordered by the same rule", () => {
    const parent = row("parent", { children: [row("quiet", { createdAt: 1 }), row("waiting", { needsYou: true, createdAt: 2 })] })
    expect(idsOf(orderLane([parent], NOW)[0].children)).toEqual(["waiting", "quiet"])
  })

  test("a child's boundary does not lift its parent", () => {
    const parent = row("parent", { children: [row("child", { edges: [NOW + MINUTE] })] })
    expect(laneGroupOf(parent, NOW)).toBe("working")
  })
})

describe("a PR's review state maps onto a state the day already has", () => {
  test("in review stands with the back-burner", () => {
    expect(laneGroupOf(row("r", { review: "in review" }), NOW)).toBe("back-burner")
  })

  test("changes asked stands with the working", () => {
    expect(laneGroupOf(row("r", { standing: "back-burner", review: "changes asked" }), NOW)).toBe("working")
  })

  test("merged is done, and done stands after outside", () => {
    const rows = [row("merged", { review: "merged", createdAt: 1 }), row("outside", { standing: "outside", createdAt: 2 })]
    expect(laneGroupOf(rows[0], NOW)).toBe("done")
    expect(idsOf(orderLane(rows, NOW))).toEqual(["outside", "merged"])
  })

  test("a row in review that needs you still stands first", () => {
    expect(laneGroupOf(row("r", { review: "in review", needsYou: true }), NOW)).toBe("needs you")
  })
})

describe("a boundary lifts only a planned row (ruling 2026-09-23)", () => {
  const soon = [NOW + 10 * MINUTE]

  test("a back-burner row whose block ends within 15 m stays with the back-burner", () => {
    expect(laneGroupOf(row("b", { standing: "back-burner", edges: soon }), NOW)).toBe("back-burner")
  })

  test("an outside row whose block ends within 15 m stays outside", () => {
    expect(laneGroupOf(row("o", { standing: "outside", edges: soon }), NOW)).toBe("outside")
  })

  test("a row in review is back-burner, so a boundary does not lift it", () => {
    expect(laneGroupOf(row("r", { review: "in review", edges: soon }), NOW)).toBe("back-burner")
  })

  test("a back-burner row with changes asked is working again, so a boundary lifts it", () => {
    expect(laneGroupOf(row("r", { standing: "back-burner", review: "changes asked", edges: soon }), NOW)).toBe("boundary")
  })

  test("a done row is not lifted by a boundary", () => {
    expect(laneGroupOf(row("d", { review: "merged", edges: soon }), NOW)).toBe("done")
  })

  test("needs you still lifts a back-burner or outside row", () => {
    const rows = [row("working", { createdAt: 1 }), row("outside", { standing: "outside", needsYou: true, edges: soon, createdAt: 2 })]
    expect(idsOf(orderLane(rows, NOW))).toEqual(["outside", "working"])
  })
})

describe("an outside session stays outside whatever its PR says (ruling 2026-09-23)", () => {
  test.each(["in review", "changes asked", "merged", "closed"] as const)("outside with a PR %s stands in outside", (review) => {
    expect(laneGroupOf(row("o", { standing: "outside", review }), NOW)).toBe("outside")
  })
})

describe("how a PR ends (ruling 2026-09-23)", () => {
  test("a PR closed without merging needs you", () => {
    expect(laneGroupOf(row("c", { standing: "back-burner", review: "closed" }), NOW)).toBe("needs you")
  })

  test("a closed PR stands with the needs-you group, ahead of a boundary", () => {
    const rows = [row("boundary", { edges: [NOW + MINUTE], createdAt: 1 }), row("closed", { review: "closed", createdAt: 2 })]
    expect(idsOf(orderLane(rows, NOW))).toEqual(["closed", "boundary"])
  })

  test("a closed PR on a child lifts its parent", () => {
    const parent = row("parent", { standing: "back-burner", children: [row("child", { review: "closed" })] })
    expect(laneGroupOf(parent, NOW)).toBe("needs you")
  })

  test("a PR merged while the row's own standing is still working counts as done", () => {
    expect(laneGroupOf(row("m", { standing: "working", review: "merged" }), NOW)).toBe("done")
  })

  test("done rows stand last, after outside and back-burner", () => {
    const rows = [row("done", { standing: "done", createdAt: 1 }), row("outside", { standing: "outside", createdAt: 2 }), row("back", { standing: "back-burner", createdAt: 3 })]
    expect(idsOf(orderLane(rows, NOW))).toEqual(["back", "outside", "done"])
  })
})
