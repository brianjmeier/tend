import { describe, expect, test } from "bun:test"

import { findOrCreateSession, type SessionSource } from "./find-or-create-session"

const daemon = (whereabouts: Record<string, "board" | "archive">, restoreRefusal: string | null = null) => {
	const asked: string[] = []
	const sessions: SessionSource = {
		await: async ({ session }) => {
			asked.push(`await ${session!.id}`)
			return whereabouts[session!.id] === "board" ? { kind: "timeout" } : { kind: "session", state: "gone" }
		},
		restore: async (id) => {
			asked.push(`restore ${id}`)
			if (whereabouts[id] !== "archive") throw new Error(`The session "${id}" is not in the archive.`)
			if (restoreRefusal !== null) throw new Error(restoreRefusal)
			whereabouts[id] = "board"
		},
	}
	let created = 0
	const create = async () => { created += 1; asked.push(`create sess-new-${created}`); return { id: `sess-new-${created}` } }
	return { sessions, create, asked }
}

describe("findOrCreateSession", () => {
	test("nothing remembered: a new session", async () => {
		const { sessions, create, asked } = daemon({})
		expect(await findOrCreateSession(sessions, null, create)).toEqual({ id: "sess-new-1", how: "created" })
		expect(asked).toEqual(["create sess-new-1"])
	})

	test("the remembered session still on the board is the one", async () => {
		const { sessions, create, asked } = daemon({ "sess-a": "board" })
		expect(await findOrCreateSession(sessions, "sess-a", create)).toEqual({ id: "sess-a", how: "found" })
		expect(asked).toEqual(["await sess-a"])
	})

	test("one in the archive is restored first", async () => {
		const { sessions, create, asked } = daemon({ "sess-a": "archive" })
		expect(await findOrCreateSession(sessions, "sess-a", create)).toEqual({ id: "sess-a", how: "restored" })
		expect(asked).toEqual(["await sess-a", "restore sess-a"])
	})

	test("one the daemon has neither on the board nor in the archive is replaced", async () => {
		const { sessions, create, asked } = daemon({})
		expect(await findOrCreateSession(sessions, "sess-a", create)).toEqual({ id: "sess-new-1", how: "created" })
		expect(asked).toEqual(["await sess-a", "restore sess-a", "create sess-new-1"])
	})

	test("a restore refused for a session the daemon still holds replaces it with a new one", async () => {
		const { sessions, create, asked } = daemon({ "sess-a": "archive" }, "The clone could not be reprovisioned.")
		expect(await findOrCreateSession(sessions, "sess-a", create)).toEqual({ id: "sess-new-1", how: "created" })
		expect(asked).toEqual(["await sess-a", "restore sess-a", "create sess-new-1"])
	})

	describe("for a kept conversation", () => {
		test("a restore refused for one the daemon still holds refuses the start with the restore's word: the conversation is never replaced", async () => {
			const { sessions, create, asked } = daemon({ "sess-a": "archive" }, "The clone could not be reprovisioned.")
			await expect(findOrCreateSession(sessions, "sess-a", create, { isKept: true })).rejects.toThrow("The clone could not be reprovisioned.")
			expect(asked).toEqual(["await sess-a", "restore sess-a"])
		})

		test("one the daemon has neither on the board nor in the archive is replaced", async () => {
			const { sessions, create, asked } = daemon({})
			expect(await findOrCreateSession(sessions, "sess-a", create, { isKept: true })).toEqual({ id: "sess-new-1", how: "created" })
			expect(asked).toEqual(["await sess-a", "restore sess-a", "create sess-new-1"])
		})
	})

	test("a board check its machine could not answer refuses the start, so the next turn asks again and nothing is restored or replaced", async () => {
		const asked: string[] = []
		const sessions = {
			await: async () => { asked.push("await sess-a"); throw new Error('The machine "brian@dev.internal" is unreachable.') },
			restore: async (id: string) => { asked.push(`restore ${id}`) },
		}
		const create = async () => { asked.push("create"); return { id: "sess-new-1" } }
		await expect(findOrCreateSession(sessions, "sess-a", create)).rejects.toThrow("is unreachable")
		expect(asked).toEqual(["await sess-a"])
	})
})
