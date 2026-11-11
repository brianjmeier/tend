import { expect, test } from "bun:test"

import { backlogLead, TICKET_FACTS } from "./station-lead"
import { NO_MONITORS } from "../../testing/monitors"
import { ungrantedActions } from "./lib/lead-grants"

const WATCH = { root: "/no-watches", facts: { subject: "ticket", facts: TICKET_FACTS, held: async (ids: readonly string[]) => ids, read: async () => new Map() }, now: () => "2026-10-15T12:00:00.000Z", newId: () => "watch-1" }

test("the Backlog lead is granted every action its skill names, in every section", () => {
  expect(ungrantedActions(backlogLead("backlog", WATCH, NO_MONITORS))).toEqual([])
})

test("the Backlog lead's skill says every item it puts before Brian on its board stands on its own, and shows the item not to write", () => {
  const skill = backlogLead("backlog", WATCH, NO_MONITORS).skill
  expect(skill).toContain("Every item you put in front of Brian on your board is one of three things")
  expect(skill).toContain("Never write: \"Earlier: service-role rules move to #4337, OK?")
})
