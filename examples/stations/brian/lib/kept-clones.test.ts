import { expect, test } from "bun:test"

import { CLONE_RETENTION, ignoredLocalFile, type CloneRetention } from "./clone-retention"
import { keptClonesIn } from "./kept-clones"
import type { ManagedCommandRunner } from "./managed-command"
import type { RosterEntry } from "./roster-entry"

const entry = (slot: string, retained: CloneRetention | null, over: Partial<RosterEntry> = {}): RosterEntry => ({
	slot, sessionId: `sess-${slot}`, role: "frontline", origin: { kind: "user" }, supervisor: null, root: slot, goal: `Do ${slot}`,
	workspace: { mode: "isolated", cwd: `/clones/${slot}`, repository: "tend", branch: "main" }, archived: true,
	...(retained === null ? {} : { cloneRetention: { at: "2026-11-02T08:03:38.268Z", reason: retained.sentence, fragment: retained.fragment } }),
	...over,
})

const gitAnswering = (branch: string, commits: string) => {
	const calls: string[][] = []
	const runner = { run: async (argv: readonly string[]) => {
		calls.push([...argv])
		if (argv.includes("rev-list")) return { exitCode: 0, stdout: `${commits}\n`, stderr: "" }
		if (argv.includes("branch")) return { exitCode: 0, stdout: `${branch}\n`, stderr: "" }
		throw new Error(`unexpected ${argv.join(" ")}`)
	} } as unknown as ManagedCommandRunner
	return { runner, calls }
}

test("a clone kept for commits on no remote is a line with its ticket, branch, commit count and reason", async () => {
	const { runner, calls } = gitAnswering("brian/the-6838", "3")
	const kept = await keptClonesIn(runner, [entry("a", CLONE_RETENTION.localCommits, { named: { revision: 1, items: 1, at: "2026-11-01T00:00:00.000Z", title: "T", policy: 3, ticket: "THE-6838", settled: true } })])
	expect(kept).toEqual({
		clones: [{ slot: "a", sessionId: "sess-a", ticket: "THE-6838", branch: "brian/the-6838", commitsOnNoRemote: 3, reason: CLONE_RETENTION.localCommits.sentence }],
		ignoredOnly: 0,
	})
	expect(calls).toContainEqual(["git", "-C", "/clones/a", "rev-list", "--count", "HEAD", "--branches", "--not", "--remotes"])
})

test("a clone kept for changed files is a line too", async () => {
	const { runner } = gitAnswering("brian/x", "0")
	const kept = await keptClonesIn(runner, [entry("a", CLONE_RETENTION.dirty)])
	expect(kept.clones.map((clone) => [clone.slot, clone.commitsOnNoRemote, clone.reason])).toEqual([["a", 0, CLONE_RETENTION.dirty.sentence]])
})

test("clones kept only for ignored files are a count, never read and never a line", async () => {
	const { runner, calls } = gitAnswering("brian/x", "0")
	const kept = await keptClonesIn(runner, [entry("a", ignoredLocalFile("apps/dashboard/.env")), entry("b", CLONE_RETENTION.ignoredLocalFiles)])
	expect(kept).toEqual({ clones: [], ignoredOnly: 2 })
	expect(calls).toEqual([])
})

test("a clone Tend cannot read stays a line, with its commits unknown rather than none", async () => {
	const runner = { run: async () => { throw new Error("no such directory") } } as unknown as ManagedCommandRunner
	const kept = await keptClonesIn(runner, [entry("a", CLONE_RETENTION.localCommits)])
	expect(kept.clones).toEqual([{ slot: "a", sessionId: "sess-a", ticket: null, branch: null, commitsOnNoRemote: null, reason: CLONE_RETENTION.localCommits.sentence }])
})

test("only archived Workers with a retained clone count: a clean archive and a working Worker do not", async () => {
	const { runner } = gitAnswering("brian/x", "1")
	const kept = await keptClonesIn(runner, [entry("clean", null), entry("working", CLONE_RETENTION.localCommits, { archived: false })])
	expect(kept).toEqual({ clones: [], ignoredOnly: 0 })
})
