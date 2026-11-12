import { describe, expect, test } from "bun:test"

import { homeGardenAsShipped, type SessionRecord } from "./state-document"
import {
  everyTendy,
  tendiesIn,
  tendiesOfRole,
  tendyIn,
  tendyOfRole,
  withEachTendy,
  withoutTendy,
  withRole,
  withRoleOfAll,
  withTendy,
  withTendyAdded,
} from "./tendies"
import { sessionRecordOf, stateDocumentOf, stationRecordOf } from "../test-support/documents"

const idsOf = (sessions: readonly SessionRecord[]): string[] => sessions.map((session) => session.id)

const unchanged = (session: SessionRecord): SessionRecord => session
const renamed = (session: SessionRecord): SessionRecord => ({ ...session, displayName: `${session.displayName} again` })

const twoRoleStations = () => [
  { ...stationRecordOf("workers"), sessions: [sessionRecordOf("a"), sessionRecordOf("b")] },
  { ...stationRecordOf("reviewers"), sessions: [sessionRecordOf("c")] },
]

const twoRoles = () => stateDocumentOf({ stations: twoRoleStations() })

const family = () =>
  stateDocumentOf({
    stations: [
      {
        ...stationRecordOf("workers"),
        sessions: [
          sessionRecordOf("grand"),
          sessionRecordOf("parent", { parentId: "grand" }),
          sessionRecordOf("child", { parentId: "parent" }),
          sessionRecordOf("sibling", { parentId: "parent" }),
        ],
      },
      { ...stationRecordOf("reviewers"), sessions: [sessionRecordOf("cousin", { parentId: "parent" })] },
    ],
    homeGarden: { ...homeGardenAsShipped(), tendy: { kind: "tendy", id: "grand" } },
  })

describe("law 1: order within a role is the order Tendies arrived in it", () => {
  test("Tendies added to a role read in the order they were added", () => {
    const document = withTendyAdded(withTendyAdded(twoRoles(), "workers", sessionRecordOf("d")), "workers", sessionRecordOf("e"))

    expect(idsOf(tendiesOfRole(document, "workers"))).toEqual(["a", "b", "d", "e"])
  })

  test("a Tendy that changes role arrives last in its new role", () => {
    const document = withRole(twoRoles(), "a", "reviewers", unchanged)

    expect(idsOf(tendiesOfRole(document, "reviewers"))).toEqual(["c", "a"])
    expect(idsOf(tendiesOfRole(document, "workers"))).toEqual(["b"])
  })

  test("a Tendy given its own role again arrives last in it", () => {
    const document = withRole(twoRoles(), "a", "workers", unchanged)

    expect(idsOf(tendiesOfRole(document, "workers"))).toEqual(["b", "a"])
  })

  test("moving every Tendy of a role keeps their order after the Tendies already there", () => {
    const document = withRoleOfAll(twoRoles(), "workers", "reviewers", unchanged)

    expect(idsOf(tendiesOfRole(document, "reviewers"))).toEqual(["c", "a", "b"])
    expect(tendiesOfRole(document, "workers")).toEqual([])
  })
})

describe("law 2: a write that changes nothing returns the document it was given", () => {
  test("a change that returns its argument leaves the document as it was", () => {
    const document = twoRoles()

    expect(withTendy(document, "a", unchanged)).toBe(document)
    expect(withEachTendy(document, unchanged)).toBe(document)
  })

  test("moving a Tendy that is already last in its role, as it was, leaves the document as it was", () => {
    const document = twoRoles()

    expect(withRole(document, "b", "workers", unchanged)).toBe(document)
  })

  test("moving every Tendy of a role with none leaves the document as it was", () => {
    const document = withRoleOfAll(twoRoles(), "reviewers", "workers", unchanged)

    expect(withRoleOfAll(document, "reviewers", "workers", renamed)).toBe(document)
  })

  test("a change to one Tendy leaves the Tendies it did not change as they were", () => {
    const document = twoRoles()
    const changed = withTendy(document, "a", renamed)

    expect(changed).not.toBe(document)
    expect(tendyIn(changed, "a")?.session.displayName).toBe("a again")
    expect(tendyIn(changed, "b")?.session).toBe(tendyIn(document, "b")?.session)
    expect(tendyIn(changed, "c")?.session).toBe(tendyIn(document, "c")?.session)
  })
})

describe("law 3: removing a Tendy never leaves a child naming it, nor Home naming it", () => {
  test("the children of a removed Tendy take its parent, whatever role they are under", () => {
    const document = withoutTendy(family(), "parent")

    expect(tendyIn(document, "parent")).toBeUndefined()
    expect(tendyIn(document, "child")?.session.parentId).toBe("grand")
    expect(tendyIn(document, "sibling")?.session.parentId).toBe("grand")
    expect(tendyIn(document, "cousin")?.session.parentId).toBe("grand")
    expect(tendiesIn(document).filter(({ session }) => session.parentId === "parent")).toEqual([])
  })

  test("removing Home's Tendy leaves Home with no Tendy and its board as it was", () => {
    const before = family()
    const document = withoutTendy(before, "grand")

    expect(document.homeGarden).toEqual({ board: before.homeGarden.board, tendy: { kind: "none" } })
  })

  test("the children of a removed child of Home end with no parent", () => {
    const document = withoutTendy(family(), "grand")

    expect(tendyIn(document, "parent")?.session.parentId).toBeUndefined()
    expect(tendyIn(document, "parent")?.session).not.toHaveProperty("parentId")
  })

  test("removing a Tendy that is not Home's leaves Home's Tendy where it was", () => {
    const before = family()
    const document = withoutTendy(before, "child")

    expect(document.homeGarden).toBe(before.homeGarden)
    expect(idsOf(tendiesOfRole(document, "workers"))).toEqual(["grand", "parent", "sibling"])
  })

  test("removing a Tendy leaves the archive to its caller", () => {
    const archived = { stationId: "workers", session: sessionRecordOf("gone", { parentId: "a" }) }
    const before = stateDocumentOf({ stations: twoRoleStations(), archived: [archived] })

    expect(withoutTendy(before, "a").archived).toEqual([archived])
  })
})

describe("law 4: a Tendy is found under exactly one role", () => {
  const shuffled = () =>
    withRoleOfAll(
      withRole(withTendyAdded(twoRoles(), "reviewers", sessionRecordOf("d")), "a", "reviewers", renamed),
      "reviewers",
      "workers",
      unchanged,
    )

  test("a Tendy is found by id under the role that holds it and under no other", () => {
    const document = twoRoles()

    expect(tendyOfRole(document, "workers", "a")?.id).toBe("a")
    expect(tendyOfRole(document, "reviewers", "a")).toBeUndefined()
    expect(tendyOfRole(document, "workers", "nobody")).toBeUndefined()
    expect(tendyOfRole(withRole(document, "a", "reviewers", unchanged), "reviewers", "a")?.id).toBe("a")
  })

  test("every read agrees on where each Tendy is", () => {
    const document = shuffled()
    const held = tendiesIn(document)

    expect(held.map(({ stationId, session }) => [stationId, session.id])).toEqual([
      ["workers", "b"],
      ["workers", "c"],
      ["workers", "d"],
      ["workers", "a"],
    ])
    for (const { stationId, session } of held) {
      expect(tendyIn(document, session.id)).toEqual({ stationId, session })
      expect(["workers", "reviewers"].filter((role) => idsOf(tendiesOfRole(document, role)).includes(session.id))).toEqual([stationId])
    }
  })

  test("Tendies read in saved order: roles in order, each role's Tendies in order", () => {
    expect(tendiesIn(twoRoles()).map(({ stationId, session }) => [stationId, session.id])).toEqual([
      ["workers", "a"],
      ["workers", "b"],
      ["reviewers", "c"],
    ])
  })

  test("adding a Tendy whose id is already on the board changes nothing", () => {
    const document = twoRoles()

    expect(withTendyAdded(document, "reviewers", sessionRecordOf("a"))).toBe(document)
    expect(tendyIn(document, "a")?.stationId).toBe("workers")
  })
})

describe("law 5: a write to a missing Tendy, or into a role with no station record, changes nothing", () => {
  test("a write to a Tendy that is not on the board returns the document it was given", () => {
    const document = twoRoles()

    expect(withTendy(document, "missing", renamed)).toBe(document)
    expect(withoutTendy(document, "missing")).toBe(document)
    expect(withRole(document, "missing", "reviewers", renamed)).toBe(document)
  })

  test("a write into a role with no station record returns the document it was given", () => {
    const document = twoRoles()

    expect(withTendyAdded(document, "nobody", sessionRecordOf("d"))).toBe(document)
    expect(withRole(document, "a", "nobody", renamed)).toBe(document)
    expect(withRoleOfAll(document, "workers", "nobody", renamed)).toBe(document)
  })

  test("an archived Tendy is not on the board, so a write to it changes nothing", () => {
    const document = stateDocumentOf({ stations: twoRoleStations(), archived: [{ stationId: "workers", session: sessionRecordOf("gone") }] })

    expect(withTendy(document, "gone", renamed)).toBe(document)
    expect(withoutTendy(document, "gone")).toBe(document)
  })
})

describe("reads", () => {
  test("a Tendy is found with the role that holds it", () => {
    expect(tendyIn(twoRoles(), "c")).toEqual({ stationId: "reviewers", session: sessionRecordOf("c") })
  })

  test("an archived Tendy is not on the board", () => {
    const document = stateDocumentOf({ stations: twoRoleStations(), archived: [{ stationId: "workers", session: sessionRecordOf("gone") }] })

    expect(tendyIn(document, "gone")).toBeUndefined()
    expect(idsOf(tendiesIn(document).map(({ session }) => session))).toEqual(["a", "b", "c"])
  })

  test("a role with no station record has no Tendies", () => {
    expect(tendiesOfRole(twoRoles(), "nobody")).toEqual([])
  })

  test("every Tendy lists the board's, then the archive's", () => {
    const document = stateDocumentOf({ stations: twoRoleStations(), archived: [{ stationId: "reviewers", session: sessionRecordOf("gone") }] })

    expect(idsOf(everyTendy(document))).toEqual(["a", "b", "c", "gone"])
  })
})

describe("writes", () => {
  test("a changed Tendy keeps its place and its role", () => {
    const document = withTendy(twoRoles(), "a", renamed)

    expect(idsOf(tendiesOfRole(document, "workers"))).toEqual(["a", "b"])
    expect(tendyIn(document, "a")?.session.displayName).toBe("a again")
  })

  test("changing each Tendy hands it its role and changes only those on the board", () => {
    const archived = { stationId: "workers", session: sessionRecordOf("gone") }
    const before = stateDocumentOf({ stations: twoRoleStations(), archived: [archived] })
    const document = withEachTendy(before, (session, stationId) => ({ ...session, subtitle: stationId }))

    expect(tendiesIn(document).map(({ session }) => [session.id, session.subtitle])).toEqual([
      ["a", "workers"],
      ["b", "workers"],
      ["c", "reviewers"],
    ])
    expect(document.archived).toEqual([archived])
  })

  test("a Tendy changing role arrives as the arriving change made it", () => {
    const document = withRole(twoRoles(), "a", "reviewers", renamed)

    expect(tendyIn(document, "a")).toEqual({ stationId: "reviewers", session: renamed(sessionRecordOf("a")) })
  })

  test("every Tendy moved with its role arrives as the arriving change made it", () => {
    const document = withRoleOfAll(twoRoles(), "workers", "reviewers", renamed)

    expect(tendiesOfRole(document, "reviewers").map((session) => session.displayName)).toEqual(["c", "a again", "b again"])
  })

  test("an added Tendy is found under the role it was added to", () => {
    const added = sessionRecordOf("d")
    const document = withTendyAdded(twoRoles(), "reviewers", added)

    expect(tendyIn(document, "d")).toEqual({ stationId: "reviewers", session: added })
  })
})
