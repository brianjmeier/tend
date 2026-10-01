// checks.ts — the PR-checks monitor and its widget: a PR's checks at its head, read off GitHub and drawn on each of its conversations' boards. Imports memory, lib/board-widget.

import { boardWidgets, escapeHtml, type Widget, type WidgetBoard } from "./lib/board-widget"
import { sessionsOf, type PullRequest } from "./memory"

/** The checks at one head: how many passed, failed, are still running, or were skipped. */
export type Checks = { head: string; passed: number; failed: number; pending: number; skipped: number }

/** The board every PR conversation holds its widgets on, and the checks widget's shape on it. */
export const PR_BOARD = "pr"
export const CHECKS_SHAPE = "pr-checks"
const SIZE = { w: 260, h: 132 }
const SOURCE = "PR checks"

const MINUTE_MS = 60_000
const WHILE_RUNNING_MS = MINUTE_MS
const WHILE_ABSENT_MS = 2 * MINUTE_MS
const ONCE_SETTLED_MS = 10 * MINUTE_MS

/** The `gh pr view` fields one read asks for: the head and the checks GitHub rolls up at it, in one answer. */
export const CHECKS_FIELDS = "headRefOid,statusCheckRollup"

type Bucket = "passed" | "failed" | "pending" | "skipped"
type RollupEntry = { __typename?: string; name?: string; context?: string; workflowName?: string; status?: string; conclusion?: string; state?: string; startedAt?: string }

const CONCLUSIONS: Record<string, Bucket> = {
	SUCCESS: "passed", NEUTRAL: "passed",
	SKIPPED: "skipped", STALE: "skipped",
	FAILURE: "failed", TIMED_OUT: "failed", CANCELLED: "failed", ACTION_REQUIRED: "failed", STARTUP_FAILURE: "failed",
}
const STATES: Record<string, Bucket> = { SUCCESS: "passed", FAILURE: "failed", ERROR: "failed", PENDING: "pending", EXPECTED: "pending" }

const bucketOf = (entry: RollupEntry): Bucket => {
	if (entry.__typename === "StatusContext") return STATES[entry.state ?? ""] ?? "pending"
	if (entry.status !== "COMPLETED") return "pending"
	return CONCLUSIONS[entry.conclusion ?? ""] ?? "failed"
}

/** A check rerun at the same head is one check: the latest start under its workflow and name stands. */
const latestOfEach = (entries: RollupEntry[]): RollupEntry[] => {
	const latest = new Map<string, RollupEntry>()
	for (const entry of entries) {
		const key = `${entry.workflowName ?? ""}\u0000${entry.name ?? entry.context ?? ""}`
		const standing = latest.get(key)
		if (standing === undefined || (entry.startedAt ?? "") > (standing.startedAt ?? "")) latest.set(key, entry)
	}
	return [...latest.values()]
}

/** `gh pr view --json headRefOid,statusCheckRollup` as counts, or a refusal naming what GitHub left out. */
export const checksOf = (answer: string): Checks => {
	const parsed = JSON.parse(answer) as { headRefOid?: unknown; statusCheckRollup?: unknown }
	if (typeof parsed.headRefOid !== "string" || parsed.headRefOid === "") throw new Error("GitHub answered no head for the pull request.")
	const rollup = Array.isArray(parsed.statusCheckRollup) ? (parsed.statusCheckRollup as RollupEntry[]) : []
	const counts = { passed: 0, failed: 0, pending: 0, skipped: 0 }
	for (const entry of latestOfEach(rollup)) counts[bucketOf(entry)] += 1
	return { head: parsed.headRefOid, ...counts }
}

type Verdict = { word: string; color: string }
const RED = "#e5484d"
const AMBER = "#f5a524"
const GREEN = "#30a46c"
const GREY = "color-mix(in srgb, var(--tend-ink) 35%, transparent)"

const verdictOf = (checks: Checks): Verdict => {
	if (checks.failed > 0) return { word: "red", color: RED }
	if (checks.pending > 0) return { word: "running", color: AMBER }
	if (checks.passed > 0) return { word: "green", color: GREEN }
	return { word: "no checks", color: GREY }
}

const segment = (count: number, color: string) => (count === 0 ? "" : `<div style="flex:${count};background:${color}"></div>`)

/** The card's body: the state word and its dot, the counts, a bar of them, the head. */
export const renderChecks = (checks: Checks): string => {
	const verdict = verdictOf(checks)
	const counts = ([["failed", checks.failed], ["running", checks.pending], ["passed", checks.passed], ["skipped", checks.skipped]] as const)
		.filter(([, count]) => count > 0)
		.map(([word, count]) => `${count} ${word}`)
	const bar = checks.passed + checks.failed + checks.pending + checks.skipped === 0
		? `<div style="flex:1;background:${GREY}"></div>`
		: [segment(checks.failed, RED), segment(checks.pending, AMBER), segment(checks.passed, GREEN), segment(checks.skipped, GREY)].join("")
	return [
		`<div style="display:flex;align-items:center;gap:6px;font-weight:600;font-size:13px"><span style="width:8px;height:8px;border-radius:50%;background:${verdict.color}"></span>${verdict.word}</div>`,
		`<div>${counts.length === 0 ? "nothing reported at this head" : counts.join(" · ")}</div>`,
		`<div style="display:flex;gap:2px;height:6px;border-radius:3px;overflow:hidden">${bar}</div>`,
		`<div style="opacity:.75;font-family:ui-monospace,monospace">head ${escapeHtml(checks.head.slice(0, 7))}</div>`,
	].join("")
}

const everyMs = (checks: Checks | null): number => {
	if (checks === null || checks.pending > 0) return WHILE_RUNNING_MS
	if (checks.passed + checks.failed + checks.skipped === 0) return WHILE_ABSENT_MS
	return ONCE_SETTLED_MS
}

/** The conversations a PR keeps that are on the board now: the author's and the reviewer's, each once. */
const conversationsOf = (pr: PullRequest): string[] =>
	[...new Set(sessionsOf(pr.memory).filter(([, session]) => session.offBoard !== true).map(([, session]) => session.id))]

/** One checks widget per conversation of an open PR, all of them over a single read of its checks per tick. */
const widgetsOf = (readChecks: (pr: number) => Promise<string>) => (pr: PullRequest): Widget<Checks>[] => {
	if (pr.gh.isMerged) return []
	let reading: Promise<Checks> | null = null
	const read = () => (reading ??= readChecks(pr.gh.number).then(checksOf))
	return conversationsOf(pr).map((session) => ({
		place: { session, board: PR_BOARD, shape: CHECKS_SHAPE },
		boardName: `Pull request #${pr.gh.number}`,
		size: SIZE,
		source: SOURCE,
		stamp: pr.gh.head,
		read,
		render: renderChecks,
		everyMs,
	}))
}

/** The station's checks widgets: `tick` with the PRs on the page places and refreshes one on each conversation they keep. `readChecks` answers `gh pr view <n> --json headRefOid,statusCheckRollup`. */
export const prChecksWidgets = (board: WidgetBoard, readChecks: (pr: number) => Promise<string>) => {
	const runner = boardWidgets(board)
	return { tick: (now: number, prs: readonly PullRequest[]) => runner.tick(now, prs.flatMap(widgetsOf(readChecks))) }
}
