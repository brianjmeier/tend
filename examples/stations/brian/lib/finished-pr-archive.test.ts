import { expect, test } from "bun:test"
import { createFinishedPrArchive, PR_LOOKUP_INTERVAL_MS } from "./finished-pr-archive"
import type { ManagedCommandRunner } from "./managed-command"
import type { RosterEntry } from "./roster-entry"

const catalog = { tend: { origin: "git@github.com:acme/tend.git", defaultBranch: "main" } } as const

const entry = (overrides: Partial<RosterEntry> = {}): RosterEntry => ({
	slot: "slot-1", sessionId: "sess-1", role: "background", origin: { kind: "user" }, supervisor: null, root: "slot-1", goal: "Fix it",
	workspace: { mode: "isolated", cwd: "/clones/slot-1", repository: "tend", branch: "main" },
	...overrides,
})

const exited = { id: "sess-1", alive: false }
const running = { id: "sess-1", alive: true, conversation: { status: "running" as const } }

const harness = (answers: { branch?: string; states?: Record<string, string>; failing?: boolean }) => {
	let clock = Date.parse("2026-10-23T12:00:00.000Z")
	const commands: string[][] = []
	const archived: string[] = []
	const runner: ManagedCommandRunner = {
		run: async (argv) => {
			commands.push([...argv])
			if (answers.failing === true) return { exitCode: 1, stdout: "", stderr: "HTTP 502" }
			if (argv[0] === "git") return { exitCode: 0, stdout: `${answers.branch ?? "main"}\n`, stderr: "" }
			const state = answers.states?.[argv[3]!]
			return state === undefined
				? { exitCode: 1, stdout: "", stderr: `no pull requests found for branch "${argv[3]}"` }
				: { exitCode: 0, stdout: JSON.stringify({ state }), stderr: "" }
		},
	}
	const { pass, hasFinishedPr } = createFinishedPrArchive({ catalog, now: () => new Date(clock).toISOString(), finishedPrs: "archive" })
	const tend = { sessions: { archive: async (id: string) => { archived.push(id) } } }
	return {
		commands, archived, hasFinishedPr,
		answer: (ref: string, state: string) => { answers.states = { ...answers.states, [ref]: state } },
		run: (entries: readonly RosterEntry[], sessions: readonly { id: string; alive: boolean }[]) => pass(tend, runner, sessions, entries),
		advance: (ms: number) => { clock += ms },
	}
}

test("an exited worker whose done PR merged is archived", async () => {
	const { run, archived, commands } = harness({ states: { "4058": "MERGED" } })
	await run([entry({ done: { at: "2026-10-22T10:00:00.000Z", summary: "Landed", pr: 4058, inputRevision: null } })], [exited])
	expect(archived).toEqual(["sess-1"])
	expect(commands).toEqual([["gh", "pr", "view", "4058", "--repo", "acme/tend", "--json", "state,headRefOid"]])
})

test("an exited worker with no done PR is archived when its checkout's branch has a closed PR", async () => {
	const { run, archived } = harness({ branch: "brian/fix-thing", states: { "brian/fix-thing": "CLOSED" } })
	await run([entry()], [exited])
	expect(archived).toEqual(["sess-1"])
})

test("an exited worker with an open PR stays", async () => {
	const { run, archived } = harness({ states: { "4058": "OPEN" } })
	await run([entry({ done: { at: "2026-10-22T10:00:00.000Z", summary: "Opened", pr: 4058, inputRevision: null } })], [exited])
	expect(archived).toEqual([])
})

test("a running worker with a merged PR stays, and is not looked up", async () => {
	const { run, archived, commands } = harness({ states: { "4058": "MERGED" } })
	await run([entry({ done: { at: "2026-10-22T10:00:00.000Z", summary: "Landed", pr: 4058, inputRevision: null } })], [running])
	expect(archived).toEqual([])
	expect(commands).toEqual([])
})

test("an exited worker on the base branch has no PR and stays, without asking GitHub", async () => {
	const { run, archived, commands } = harness({ branch: "main" })
	await run([entry()], [exited])
	expect(archived).toEqual([])
	expect(commands.filter((argv) => argv[0] === "gh")).toEqual([])
})

test("an exited worker whose branch has no PR stays", async () => {
	const { run, archived } = harness({ branch: "brian/mid-task" })
	await run([entry()], [exited])
	expect(archived).toEqual([])
})

test("a failed GitHub lookup leaves the worker and throws nothing", async () => {
	const { run, archived } = harness({ failing: true })
	await expect(run([entry({ done: { at: "2026-10-22T10:00:00.000Z", summary: "Landed", pr: 4058, inputRevision: null } })], [exited])).resolves.toBeUndefined()
	expect(archived).toEqual([])
})

test("a worker is looked up at most once inside ten minutes", async () => {
	const { run, commands, advance } = harness({ states: { "4058": "OPEN" } })
	const entries = [entry({ done: { at: "2026-10-22T10:00:00.000Z", summary: "Opened", pr: 4058, inputRevision: null } })]
	await run(entries, [exited])
	advance(9 * 60_000)
	await run(entries, [exited])
	expect(commands).toHaveLength(1)
	advance(60_000)
	await run(entries, [exited])
	expect(commands).toHaveLength(2)
})

test("archived workers, workers without a clone, and workers off the board are skipped", async () => {
	const { run, archived, commands } = harness({ states: { "4058": "MERGED" } })
	const done = { at: "2026-10-22T10:00:00.000Z", summary: "Landed", pr: 4058, inputRevision: null }
	await run([
		entry({ done, archived: true }),
		entry({ slot: "slot-2", sessionId: "sess-2", done, workspace: { mode: "shared", cwd: "/shared" } }),
		entry({ slot: "slot-3", sessionId: "sess-gone", done }),
	], [exited, { id: "sess-2", alive: false }])
	expect(archived).toEqual([])
	expect(commands).toEqual([])
})

test("a PR reopened after it closed is no longer finished once a later lookup reads it open, and a Worker back at work is not finished", async () => {
	const done = { at: "2026-10-22T10:00:00.000Z", summary: "Landed", pr: 4058, inputRevision: null }
	const { run, hasFinishedPr, answer, advance } = harness({ states: { "4058": "CLOSED" } })
	await run([entry({ done })], [exited])
	expect(hasFinishedPr("sess-1")).toBe(true)
	await run([entry({ done })], [running])
	expect(hasFinishedPr("sess-1")).toBe(false)
	advance(PR_LOOKUP_INTERVAL_MS)
	await run([entry({ done })], [exited])
	expect(hasFinishedPr("sess-1")).toBe(true)
	answer("4058", "OPEN")
	advance(PR_LOOKUP_INTERVAL_MS)
	await run([entry({ done })], [exited])
	expect(hasFinishedPr("sess-1")).toBe(false)
})
