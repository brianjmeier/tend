import { NO_FALLBACKS } from "./provider-retry"
import { expect, test } from "bun:test"

import { daemonBoards } from "../testing/daemon-boards"
import { stationIoFixture } from "../testing/station-io"
import { memoryPendingPrograms } from "./pending-programs"
import { admissionPolicyOf } from "./profile-workers"
import { RESTED_WORK_BOARD, RESTED_WORK_PAGE, RESTED_WORK_RECHECK_MS, createRestedWorkPage, dismissRestedWork } from "./rested-work"
import type { RosterEntry } from "./roster-entry"
import { createWorkerDelegation, type WorkerTend } from "./worker-delegation"
import { createWorkflowProfile } from "./workflow-profile"
import type { WorkflowSettings } from "./workflow-settings"
const SAME_NAMED_STATIONS = { backlog: "backlog", fixers: "fixers", reviewers: "reviewers", retrospective: "retrospective", upkeep: "upkeep" }

const SETTINGS: WorkflowSettings = {
	machine: "dev-example",
	login: "brianjmeier",
	repositories: ["example-org/monorepo", "example-org/ai-sharing", "brianjmeier/michiadas", "brianjmeier/tend"],
	namingModel: "litellm/openai/us/gpt-5.6-luna",
	agentShell: "nix develop --command",
	gcloudAuth: true,
	tunnels: true,
}

const CWD = "/clones/w"
const BRANCH = "brian/the-6685"
const WORKER = "sess-worker"
const SUPERVISOR = "sess-supervisor"
const LEAD = "sess-lead"

type Checkout = { files: string[]; pushed: boolean; ahead: number; prOpen: boolean; branch: string }

const fakeGitAndGh = (checkout: Checkout) => {
	const gh: string[] = []
	const run = async (argv: readonly string[]) => {
		const line = argv.join(" ")
		const answer = (stdout: string) => ({ exitCode: 0, stdout, stderr: "" })
		if (argv[0] === "gh") {
			gh.push(line)
			if (line === `gh pr list --repo brianjmeier/tend --head ${checkout.branch} --state open --json number`) return answer(JSON.stringify(checkout.prOpen ? [{ number: 4200 }] : []))
			return { exitCode: 1, stdout: "", stderr: `unexpected ${line}` }
		}
		const git = argv.slice(3).join(" ")
		if (argv[2] !== CWD) return { exitCode: 128, stdout: "", stderr: "not a git repository" }
		if (git.startsWith("status --porcelain")) return answer(checkout.files.map((file) => `?? ${file}`).join("\0"))
		if (git.startsWith("for-each-ref")) return answer([`refs/heads/${checkout.branch} local-tip`, "refs/remotes/origin/main base-tip", ...(checkout.pushed ? [`refs/remotes/origin/${checkout.branch} local-tip`] : [])].join("\n"))
		if (git === "rev-parse HEAD") return answer("local-tip\n")
		if (git === "rev-parse --is-shallow-repository") return answer("false\n")
		if (git === "branch --show-current") return answer(`${checkout.branch}\n`)
		if (git === `rev-list --count refs/remotes/origin/main..refs/remotes/origin/${checkout.branch}`) return checkout.pushed ? answer(`${checkout.ahead}\n`) : { exitCode: 128, stdout: "", stderr: "unknown revision" }
		if (git.startsWith("rev-list --count local-tip")) return answer(checkout.pushed ? "0\n" : `${checkout.ahead}\n`)
		return { exitCode: 1, stdout: "", stderr: `unexpected git ${git}` }
	}
	return { run, gh }
}

const workerEntry = (over: Partial<RosterEntry> = {}): RosterEntry => ({
	slot: "w", sessionId: WORKER, role: "background", origin: { kind: "session", sessionId: SUPERVISOR }, supervisor: SUPERVISOR, root: "w",
	goal: "Fix THE-6685", workspace: { mode: "isolated", cwd: CWD, repository: "tend", branch: "main" }, ...over,
})

const harness = (checkout: Checkout, entry: RosterEntry = workerEntry()) => {
	const fixture = stationIoFixture()
	let entries: RosterEntry[] = [entry]
	const roster = {
		entries: async () => entries,
		mutate: async (change: (current: RosterEntry[]) => { entries: RosterEntry[]; result: unknown }) => { const next = change(entries); entries = next.entries; return next.result },
		patch: async (slot: string, change: (entry: RosterEntry) => RosterEntry) => { entries = entries.map((each) => (each.slot === slot ? change(each) : each)) },
	}
	const sent: { id: string; body: string }[] = []
	const tend = { sessions: new Proxy({
		messages: async () => ({ messages: [], nextRevision: 0 }),
		transcript: async () => ({ items: [{ item: { role: "agent", parts: [{ kind: "text", text: "Pushed the fix." }], at: "2026-10-30T10:00:00.000Z" } }] }),
		send: async (input: { id: string; body: string }) => { sent.push({ id: input.id, body: input.body }) },
		rename: async () => {},
	}, { get: (target, key) => (key in target ? target[key as keyof typeof target] : async () => ({})) }) } as unknown as WorkerTend
	const commands = fakeGitAndGh(checkout)
	const delegation = () => createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "station", checksRestedWork: true, releaseLeases: async () => {}, runnerFor: () => ({ run: commands.run }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, createSlot: fixture.io.newId,
		roster: roster as never,
		cleanup: { intents: async () => [], mutate: async (change: (current: unknown[]) => { entries: unknown[]; result: unknown }) => change([]).result } as never,
		workspacesAt: () => ({}) as never, settleHandovers: async () => {}, idleClones: "leave", peerEntries: async () => [], workspacesFor: () => new Proxy({ list: async () => [], pruneSpares: async () => {} }, { get: (target, key) => (key in target ? target[key as keyof typeof target] : async () => undefined) }) as never,
		namerFor: () => ({ name: async () => ({ title: "Fix THE-6685", settled: true, trouble: null }) }),
		now: () => new Date(fixture.clock.now()).toISOString(),
		policy: admissionPolicyOf(createWorkflowProfile(SETTINGS, fixture.io)),
	})
	const lane = (status: string, revision: number) => ({ sessions: [
		{ id: WORKER, displayName: "worker:w · Fix THE-6685", alive: true, conversation: { status, revision, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } } },
		{ id: SUPERVISOR, displayName: "Supervisor", alive: true, conversation: { status: "running", revision: 9, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } } },
	] as never[] })
	const boards = daemonBoards({ [LEAD]: { "b-progress": "Progress", planning: "Planning prep" } })
	const drawPage = createRestedWorkPage("workers", { now: fixture.clock.now, warn: (line) => { throw new Error(line) } })
	const page = async (status = "idle", at = 7) => {
		await drawPage(boards.tend, LEAD, entries, lane(status, at).sessions as never)
		return boards.pageOn(LEAD, RESTED_WORK_BOARD, RESTED_WORK_PAGE)?.html ?? null
	}
	return { delegation, tend, lane, sent, gh: commands.gh, entries: () => entries, roster, page, clock: fixture.clock }
}

const toWorker = (sent: readonly { id: string; body: string }[]) => sent.filter((mail) => mail.id === WORKER)
const toSupervisor = (sent: readonly { id: string; body: string }[]) => sent.filter((mail) => mail.id === SUPERVISOR)

test("a Worker that rests with a pushed branch three commits ahead and no PR is woken once with a note naming the branch and the count, and its supervisor is not mailed for that rest", async () => {
	const h = harness({ files: [], pushed: true, ahead: 3, prOpen: false, branch: BRANCH })
	const workers = h.delegation()
	await workers.reconcile(h.tend, h.lane("running", 6))
	await workers.reconcile(h.tend, h.lane("idle", 7))
	await workers.reconcile(h.tend, h.lane("idle", 7))
	expect(toWorker(h.sent).map((mail) => mail.body)).toEqual([
		`You rested with 3 pushed commits on ${BRANCH} and no PR. Open the PR (or commit and push first). If this work should not become a PR, end your turn saying why: your supervisor reads it with your rest.`,
	])
	expect(toSupervisor(h.sent)).toEqual([])
	expect(await h.page()).toBeNull()
})

test("a woken Worker that rests again unchanged is not woken again: its supervisor's mail leads with the no-PR line, and the lead's board shows it with an Open press", async () => {
	const h = harness({ files: [], pushed: true, ahead: 3, prOpen: false, branch: BRANCH })
	const workers = h.delegation()
	await workers.reconcile(h.tend, h.lane("running", 6))
	await workers.reconcile(h.tend, h.lane("idle", 7))
	await workers.reconcile(h.tend, h.lane("running", 8))
	await workers.reconcile(h.tend, h.lane("idle", 10))
	await workers.reconcile(h.tend, h.lane("idle", 10))
	expect(toWorker(h.sent)).toHaveLength(1)
	const mail = toSupervisor(h.sent)
	expect(mail).toHaveLength(1)
	expect(mail[0]!.body.split("\n")[0]).toBe(`Worker lane "Fix THE-6685" rested with 3 pushed commits on ${BRANCH} and no PR.`)
	expect(mail[0]!.body).toContain("Pushed the fix.")
	const page = await h.page("idle", 10)
	expect(page!.match(/<li>/g)).toHaveLength(1)
	expect(page).toContain(`data-board-session="${WORKER}"`)
	expect(page).toContain(">Open<")
	expect(page).toContain(`3 pushed commits on ${BRANCH} and no PR`)
})

test("opening the PR clears the lead's board line once the checkout is read again", async () => {
	const checkout = { files: [], pushed: true, ahead: 3, prOpen: false, branch: BRANCH }
	const h = harness(checkout)
	const workers = h.delegation()
	await workers.reconcile(h.tend, h.lane("running", 6))
	await workers.reconcile(h.tend, h.lane("idle", 7))
	await workers.reconcile(h.tend, h.lane("running", 8))
	await workers.reconcile(h.tend, h.lane("idle", 10))
	expect(await h.page("idle", 10)).not.toBeNull()
	checkout.prOpen = true
	await workers.reconcile(h.tend, h.lane("idle", 10))
	expect(await h.page("idle", 10)).not.toBeNull()
	await h.clock.advance(RESTED_WORK_RECHECK_MS)
	await workers.reconcile(h.tend, h.lane("idle", 10))
	expect(await h.page("idle", 10)).toBeNull()
	expect(h.entries()[0]!.restedWork).toBeUndefined()
})

test("the wake note for unpushed commits never asks the Worker to reply: it says to end its turn with why the work should not become a PR", async () => {
	const h = harness({ files: [], pushed: false, ahead: 2, prOpen: false, branch: BRANCH })
	const workers = h.delegation()
	await workers.reconcile(h.tend, h.lane("running", 6))
	await workers.reconcile(h.tend, h.lane("idle", 7))
	const [note] = toWorker(h.sent).map((mail) => mail.body)
	expect(note).not.toMatch(/\brepl(y|ies)\b/i)
	expect(note).toContain("end your turn saying why")
})

test("uncommitted files trigger the same wake, then the same supervisor line and board line", async () => {
	const h = harness({ files: ["a.ts", "b.ts", "c.ts", "d.ts"], pushed: true, ahead: 0, prOpen: false, branch: BRANCH })
	const workers = h.delegation()
	await workers.reconcile(h.tend, h.lane("running", 6))
	await workers.reconcile(h.tend, h.lane("idle", 7))
	expect(toWorker(h.sent).map((mail) => mail.body)).toEqual([
		"You rested with 4 uncommitted files. Open the PR (or commit and push first). If this work should not become a PR, end your turn saying why: your supervisor reads it with your rest.",
	])
	await workers.reconcile(h.tend, h.lane("running", 8))
	await workers.reconcile(h.tend, h.lane("idle", 10))
	expect(toSupervisor(h.sent)[0]!.body.split("\n")[0]).toBe('Worker lane "Fix THE-6685" rested with 4 uncommitted files.')
	expect(await h.page("idle", 10)).toContain("4 uncommitted files")
})

test("unpushed commits trigger the same wake, then the same supervisor line and board line", async () => {
	const h = harness({ files: [], pushed: false, ahead: 2, prOpen: false, branch: BRANCH })
	const workers = h.delegation()
	await workers.reconcile(h.tend, h.lane("running", 6))
	await workers.reconcile(h.tend, h.lane("idle", 7))
	expect(toWorker(h.sent).map((mail) => mail.body)).toEqual([
		`You rested with commits not on GitHub on ${BRANCH}. Open the PR (or commit and push first). If this work should not become a PR, end your turn saying why: your supervisor reads it with your rest.`,
	])
	await workers.reconcile(h.tend, h.lane("running", 8))
	await workers.reconcile(h.tend, h.lane("idle", 10))
	expect(toSupervisor(h.sent)[0]!.body.split("\n")[0]).toBe(`Worker lane "Fix THE-6685" rested with commits not on GitHub on ${BRANCH}.`)
	expect(await h.page("idle", 10)).toContain(`commits not on GitHub on ${BRANCH}`)
})

test("a review-only Worker with a clean checkout triggers nothing: no wake, its usual rest mail, no board line, and GitHub is never asked", async () => {
	const h = harness({ files: [], pushed: true, ahead: 3, prOpen: false, branch: BRANCH }, workerEntry({ goal: "Review PR #4184", launch: { workspace: { mode: "isolated" }, refs: [{ kind: "pr", id: "#4184" }] } }))
	const workers = h.delegation()
	await workers.reconcile(h.tend, h.lane("running", 6))
	await workers.reconcile(h.tend, h.lane("idle", 7))
	expect(toWorker(h.sent)).toEqual([])
	expect(toSupervisor(h.sent)).toHaveLength(1)
	expect(toSupervisor(h.sent)[0]!.body.startsWith(`Worker lane "Fix THE-6685" (w; session ${WORKER}) came to rest.`)).toBe(true)
	expect(h.gh).toEqual([])
	expect(await h.page()).toBeNull()
})

test("after a reload, a Worker already resting with a pushed branch and no PR is flagged without being woken, and the lead's board shows it", async () => {
	const h = harness({ files: [], pushed: true, ahead: 5, prOpen: false, branch: BRANCH }, workerEntry({ restNotifiedAt: "2026-10-30T10:00:00.000Z", restNotifiedRevision: 0, completionMailedAt: "2026-10-30T10:00:01.000Z" }))
	const workers = h.delegation()
	await workers.reconcile(h.tend, h.lane("idle", 7))
	await workers.reconcile(h.tend, h.lane("idle", 7))
	expect(toWorker(h.sent)).toEqual([])
	expect(await h.page()).toContain(`5 pushed commits on ${BRANCH} and no PR`)
})

test("a flagged line the lead dismisses for Brian leaves the board, and stays gone while the state is unchanged", async () => {
	const h = harness({ files: [], pushed: true, ahead: 5, prOpen: false, branch: BRANCH })
	const workers = h.delegation()
	await workers.reconcile(h.tend, h.lane("idle", 7))
	expect(await h.page()).not.toBeNull()
	await dismissRestedWork(h.roster, WORKER)
	await h.clock.advance(RESTED_WORK_RECHECK_MS)
	await workers.reconcile(h.tend, h.lane("idle", 7))
	expect(await h.page()).toBeNull()
})
