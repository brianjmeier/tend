import { expect, test } from "bun:test"

import { backlogLead, TICKET_FACTS } from "./station-lead"
import { NO_MONITORS } from "../../testing/monitors"
import { ungrantedActions } from "../../testing/lead-grants"

const WATCH = { root: "/no-watches", facts: { subject: "ticket", facts: TICKET_FACTS, held: async (ids: readonly string[]) => ids, read: async () => new Map() }, now: () => "2026-10-15T12:00:00.000Z", newId: () => "watch-1" }

test("the Backlog lead is granted every action its skill names, in every section", () => {
  expect(ungrantedActions(backlogLead("backlog", WATCH, NO_MONITORS))).toEqual([])
})
