import { expect, test } from "bun:test"

import { defaultWorkspaceOf, draftSessionOf, draftWorkspaceOf, slotOf, workspaceWire } from "./intake"

test("a draft starts on the default repository's fresh clone, or as a conversation when none is managed", () => {
  expect(defaultWorkspaceOf({ repositories: ["brian/tend", "brian/kit"], defaultRepository: "brian/kit" } as never)).toEqual({ mode: "isolated", repository: "brian/kit" })
  expect(defaultWorkspaceOf({ repositories: [] } as never)).toEqual({ mode: "conversation" })
  expect(workspaceWire({ mode: "isolated", repository: "brian/tend" })).toEqual({ mode: "isolated", repository: "brian/tend", branch: "main" })
  expect(workspaceWire({ mode: "conversation" })).toEqual({ mode: "conversation" })
})

test("the workspace a draft was started on reads back as the choice that names it", () => {
  expect(draftWorkspaceOf({ mode: "isolated", repository: "brian/tend", branch: "main" })).toEqual({ mode: "isolated", repository: "brian/tend" })
  expect(draftWorkspaceOf({ mode: "conversation" })).toEqual({ mode: "conversation" })
})

test("a prestart answer's slot, and the session its slot stands for", () => {
  expect(slotOf({ slot: "a" })).toBe("a")
  expect(slotOf({ status: "accepted" })).toBeNull()
  const sessions = [{ id: "s-a", displayName: "worker:a · New worker" }, { id: "s-b", displayName: "Other" }]
  expect(draftSessionOf(sessions as never, "a")?.id).toBe("s-a")
  expect(draftSessionOf(sessions as never, null)).toBeUndefined()
})
