import { describe, expect, test } from "bun:test"

import { sessionOfProvided } from "./lane-session"
import type { Session } from "./lanes/memory"

const archived: Session = { id: "sess-a", running: false, checkout: "/clones/a", startedAt: 1, lastActiveAt: 2, offBoard: true }

describe("sessionOfProvided", () => {
	test("a conversation restored from the archive is on the board again: nothing restores it twice", () => {
		expect(sessionOfProvided({ id: "sess-a", how: "restored" }, archived, 9)).toEqual({ session: { id: "sess-a", running: false, checkout: "/clones/a", startedAt: 1, lastActiveAt: 2 }, isNew: false })
	})

	test("one the daemon found on the board is on it, whatever the memory said", () => {
		expect(sessionOfProvided({ id: "sess-a", how: "found" }, archived, 9).session.offBoard).toBeUndefined()
	})
})
