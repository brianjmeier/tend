import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { applyReport, decodeApplyReport } from "./report-apply"
import type { Item } from "./lib/published-items"
import type { Patch, Ticket } from "./sources/contract"

const published: Item[] = [{ kind: "ticket", id: "THE-1", key: "THE-1", title: "Ticket", isDone: false, url: "https://linear.app/the/issue/THE-1", repository: "repo" }]
const ticket = (status: Ticket["status"] = "inProgress"): Ticket => ({ id: "THE-1", title: "Ticket", body: "", text: "Ticket", url: null, project: null, parent: null, priority: "none", status, state: status, cycle: null, estimate: null, labels: [], blockedBy: [], sortOrder: 0, assignee: null, updatedAt: "2026-09-15T10:00:00Z", comments: [], isGone: false, duplicateOf: null })
const input = (changes: unknown[]) => ({ reportId: "report-1", revision: "rev-3", applyId: "apply-1", source: { name: "Linear · THE", publishedAt: 42 }, changes })
const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

const world = () => {
	const root = mkdtempSync(join(tmpdir(), "backlog-report-apply-"))
	roots.push(root)
	let current = ticket()
	const writes: string[] = []
	return {
		writes,
		world: {
			path: join(root, "receipts.json"),
			readTicket: async () => current,
			comment: async (id: string, text: string) => { writes.push(`comment:${id}:${text}`); return "comment-1" },
			update: async (_id: string, patch: Patch) => { writes.push(`update:${String(patch.status)}`); current = { ...current, status: patch.status ?? current.status } },
		},
	}
}

describe("Backlog applies a pressed report", () => {
	test("accepts the shared contract and rejects duplicate change ids", () => {
		expect(decodeApplyReport(input([{ id: "c1", ticketId: "THE-1", kind: "close" }]))).toMatchObject({ applyId: "apply-1", changes: [{ kind: "close" }] })
		expect(decodeApplyReport(input([{ id: "c1", ticketId: "THE-1", kind: "close" }, { id: "c1", ticketId: "THE-1", kind: "close" }]))).toBeNull()
	})

	test("applies status and close through Backlog, refuses estimate, and settles per item", async () => {
		const fake = world()
		const result = await applyReport(fake.world, input([
			{ id: "s1", ticketId: "THE-1", kind: "status", value: "done" },
			{ id: "e1", ticketId: "THE-1", kind: "estimate", value: 3 },
			{ id: "c1", ticketId: "THE-1", kind: "close" },
		]) as ReturnType<typeof decodeApplyReport> & {}, published, "Linear · THE", 42)
		expect(result.outcomes.map(({ status }) => status)).toEqual(["applied", "refused", "already-applied"])
		expect(result.outcomes[1]?.detail).toContain("does not support estimates")
		expect(fake.writes).toEqual(["update:done"])
	})

	test("writes a durable pending receipt before a comment and refuses an uncertain retry", async () => {
		const fake = world()
		fake.world.comment = async () => { throw new Error("connection lost after send; access-token=private") }
		const decoded = decodeApplyReport(input([{ id: "c1", ticketId: "THE-1", kind: "comment", value: "Landed." }]))!
		const first = await applyReport(fake.world, decoded, published, "Linear · THE", 42)
		expect(first.outcomes[0]?.status).toBe("refused")
		expect(first.outcomes[0]?.detail).not.toContain("access-token=private")
		expect(readFileSync(fake.world.path, "utf8")).toContain('"state": "pending"')
		fake.world.comment = async (_id, text) => { fake.writes.push(`comment:${text}`); return "comment-2" }
		const retry = await applyReport(fake.world, decoded, published, "Linear · THE", 42)
		expect(retry.outcomes[0]?.detail).toContain("may have reached the tracker")
		expect(fake.writes).toEqual([])
	})

	test("a source read failure stays generic in the report result", async () => {
		const fake = world()
		fake.world.readTicket = async () => { throw new Error("source token and private ticket body") }
		const decoded = decodeApplyReport(input([{ id: "s1", ticketId: "THE-1", kind: "status", value: "done" }]))!
		const result = await applyReport(fake.world, decoded, published, "Linear · THE", 42)
		expect(result.outcomes[0]?.detail).toBe("Backlog could not read this ticket.")
	})

	test("refuses future source revisions and tickets outside the published source while accepting an older report revision", async () => {
		const fake = world()
		const decoded = decodeApplyReport(input([{ id: "s1", ticketId: "THE-1", kind: "status", value: "done" }]))!
		const stale = await applyReport(fake.world, decoded, published, "Linear · THE", 41)
		expect(stale.outcomes[0]?.detail).toContain("does not name Backlog's published source")
		const olderPublication = await applyReport(fake.world, { ...decoded, applyId: "apply-old", source: { name: "Linear · THE", publishedAt: 41 } }, published, "Linear · THE", 42)
		expect(olderPublication.outcomes[0]?.status).toBe("applied")
		const outside = world()
		const elsewhere = await applyReport(outside.world, { ...decoded, applyId: "apply-2", changes: [{ ...decoded.changes[0]!, id: "s2", ticketId: "THE-2" }] }, published, "Linear · THE", 42)
		expect(elsewhere.outcomes[0]?.detail).toContain("not among Backlog's currently published tickets")
		expect(outside.writes).toEqual([])
	})
})
