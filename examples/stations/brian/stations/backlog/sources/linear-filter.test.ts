
import { describe, expect, test } from "bun:test"

import { DEFAULT_FILTER, OPEN_STATUSES, type Clause } from "./contract"
import { filterOf, type StateOfStatus } from "./linear-filter"

const TEAM = { team: { key: { eq: "THE" } } }
const STATES: StateOfStatus = [
  { id: "state-triage", status: "triage" },
  { id: "state-backlog", status: "backlog" },
  { id: "state-prioritized", status: "prioritized" },
  { id: "state-in-progress", status: "inProgress" },
  { id: "state-in-review", status: "inReview" },
  { id: "state-done", status: "done" },
  { id: "state-canceled", status: "done" },
]
const OPEN_STATE_IDS = ["state-triage", "state-backlog", "state-prioritized", "state-in-progress", "state-in-review"]

const clause = (given: Partial<Clause>): Clause => ({ assignee: "anyone", cycle: "any", status: [], project: [], ...given })
const one = (given: Partial<Clause>) => filterOf({ clauses: [clause(given)] }, "THE", STATES)

describe("the saved filter as Linear's filter", () => {
  test("the default lists what is mine or in the current cycle, open either way", () => {
    expect(filterOf(DEFAULT_FILTER, "THE", STATES)).toEqual({
      and: [
        TEAM,
        {
          or: [
            { and: [{ assignee: { isMe: { eq: true } } }, { state: { id: { in: OPEN_STATE_IDS } } }] },
            { and: [{ cycle: { isActive: { eq: true } } }, { state: { id: { in: OPEN_STATE_IDS } } }] },
          ],
        },
      ],
    })
  })

  test("Anyone drops the assignee, Unassigned asks for nobody, a member is asked for by id", () => {
    expect(one({ assignee: "anyone", status: ["done"] })).toEqual({ and: [TEAM, { or: [{ and: [{ state: { id: { in: ["state-done", "state-canceled"] } } }] }] }] })
    expect(one({ assignee: "unassigned" })).toEqual({ and: [TEAM, { or: [{ and: [{ assignee: { null: true } }] }] }] })
    expect(one({ assignee: { id: "user-7" } })).toEqual({ and: [TEAM, { or: [{ and: [{ assignee: { id: { eq: "user-7" } } }] }] }] })
  })

  test("a cycle is asked for relatively — Linear says which is current — or by its number", () => {
    expect(one({ cycle: "next" })).toEqual({ and: [TEAM, { or: [{ and: [{ cycle: { isNext: { eq: true } } }] }] }] })
    expect(one({ cycle: "previous" })).toEqual({ and: [TEAM, { or: [{ and: [{ cycle: { isPrevious: { eq: true } } }] }] }] })
    expect(one({ cycle: { number: 27 } })).toEqual({ and: [TEAM, { or: [{ and: [{ cycle: { number: { eq: 27 } } }] }] }] })
  })

  test("Now is the team's In progress and In review states by id", () => {
    expect(one({ status: ["inProgress", "inReview"] })).toEqual({ and: [TEAM, { or: [{ and: [{ state: { id: { in: ["state-in-progress", "state-in-review"] } } }] }] }] })
  })

  test("projects are asked for by name, as the chips draw them", () => {
    expect(one({ project: ["Billing", "Search"] })).toEqual({ and: [TEAM, { or: [{ and: [{ project: { name: { in: ["Billing", "Search"] } } }] }] }] })
  })

  test("a project asked for by id is that one project, so two projects named alike stay apart; ids and names in one clause widen each other", () => {
    expect(one({ project: [{ id: "project-a" }] })).toEqual({ and: [TEAM, { or: [{ and: [{ project: { id: { in: ["project-a"] } } }] }] }] })
    expect(one({ project: ["Billing", { id: "project-a" }] })).toEqual({ and: [TEAM, { or: [{ and: [{ or: [{ project: { name: { in: ["Billing"] } } }, { project: { id: { in: ["project-a"] } } }] }] }] }] })
  })

  test("a clause naming nothing is the whole team, and so is no clause at all", () => {
    expect(one({})).toEqual({ and: [TEAM] })
    expect(filterOf({ clauses: [clause({ assignee: "me" }), clause({})] }, "THE", STATES)).toEqual({ and: [TEAM] })
    expect(filterOf({ clauses: [] }, "THE", STATES)).toEqual({ and: [TEAM] })
  })

  test("chips inside one clause narrow; a second clause widens", () => {
    expect(filterOf({ clauses: [clause({ assignee: "me", project: ["Billing"] }), clause({ cycle: "current", status: OPEN_STATUSES })] }, "THE", STATES)).toEqual({
      and: [
        TEAM,
        {
          or: [
            { and: [{ assignee: { isMe: { eq: true } } }, { project: { name: { in: ["Billing"] } } }] },
            { and: [{ cycle: { isActive: { eq: true } } }, { state: { id: { in: OPEN_STATE_IDS } } }] },
          ],
        },
      ],
    })
  })
})
