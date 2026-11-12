import { UNSPLIT } from "./testing/side"
import { expect, test } from "bun:test"

import { PR_SESSION_ACTIONS } from "../worker-capabilities"
import station from "../../stations/fixers/tend.station"
import { WRITE_ACTIONS } from "./writes"
import { settleCallsIn } from "../../testing/settle-call"
import { validateActionInput } from "../../../../../packages/tend/src/action-schema"

test("every pull request read is offered to every session", () => {
  for (const name of ["find", "view", "diff", "checkLogs"]) {
    const action = station.actions![name]!
    expect(action.access).toBe("all")
    expect(action.description).toContain(`actions.fixers.${name}(`)
    expect(Object.keys(action.input ?? {})).not.toContain("cwd")
  }
  expect(station.actions!.logs!.title).toBe("Read a Worker's log")
})

test("Workers are granted exactly the reads, writes and lease verbs PRs offers every session", () => {
  expect<string[]>([...PR_SESSION_ACTIONS].sort()).toEqual(["find", "view", "diff", "checkLogs", ...WRITE_ACTIONS, "leases", "askLease", "releaseLease", "delegateLease", "declineLease", "block", "unblock"].sort())
  for (const name of PR_SESSION_ACTIONS) expect(station.actions![name]!.access).toBe("all")
})

test("reassigning a lease is Brian's press, which a lead may make on his word", () => {
  const action = station.actions!.reassignLease!
  expect(action.access).toBe("user")
  expect(action.delegable).toBe(true)
})

test("settling a cut-off write is Brian's press, which only the lead may make on his word: no other session holds it", () => {
  const action = station.actions!.settleEffect!
  expect(action.access).toBe("user")
  expect(action.delegable).toBe(true)
  expect(action.policy).toMatchObject({ callerRef: expect.any(String) })
  expect<readonly string[]>(UNSPLIT.lead.actions).toContain("settleEffect")
  expect<readonly string[]>(PR_SESSION_ACTIONS).not.toContain("settleEffect")
  expect(Object.keys(action.input ?? {}).sort()).toEqual(["lane", "outcome", "pr", "reason"])
})

test("the settleEffect description's example can be called as written", () => {
  const action = station.actions!.settleEffect!
  const calls = settleCallsIn(action.description ?? "")
  expect(calls.map(({ station }) => station)).toEqual(["fixers"])
  expect(validateActionInput(action.input ?? {}, calls[0]!.input)).toEqual(calls[0]!.input)
})
