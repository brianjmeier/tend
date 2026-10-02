// checks.ts — the PR-checks monitor and its widget: a PR's checks at its head, read off GitHub and drawn on each of its conversations' boards, and the station's tick that refreshes them. Imports facts, memory, store, lib/board-widget, lib/github.

import { boardWidgets, escapeHtml, UNTIL_THE_STAMP_MOVES, type Widget, type WidgetBoard, type WidgetFailure } from "./lib/board-widget"
import { checksFrom } from "./lib/github"
import type { GitHubFacts } from "./facts"
import { sessionsOf, type PullRequest } from "./memory"
import type { Store } from "./store"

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

/** The `gh pr view` fields one read asks for: the head and the checks GitHub rolls up at it, in one answer. */
export const CHECKS_FIELDS = "headRefOid,statusCheckRollup"

/** `gh pr view --json headRefOid,statusCheckRollup` as counts, one name one check at its worst run, or a refusal naming what GitHub left out. */
export const checksOf = (answer: string): Checks => {
	const parsed = JSON.parse(answer) as { headRefOid?: unknown; statusCheckRollup?: unknown }
	if (typeof parsed.headRefOid !== "string" || parsed.headRefOid === "") throw new Error("GitHub answered no head for the pull request.")
	const summary = checksFrom(parsed.statusCheckRollup ?? [])
	if (summary === undefined) throw new Error("GitHub answered checks this station cannot read.")
	return { head: parsed.headRefOid, passed: summary.passed, failed: summary.failing.length, pending: summary.pending, skipped: summary.skipped }
}

const RED = "#e5484d"
const AMBER = "#f5a524"
const GREEN = "#30a46c"
const GREY = "color-mix(in srgb, var(--tend-ink) 35%, transparent)"

/** Each kind of check as the card counts it and colours it, in the order the counts and the bar say them. */
const BUCKETS = [
	{ count: (checks: Checks) => checks.failed, word: "failed", color: RED },
	{ count: (checks: Checks) => checks.pending, word: "running", color: AMBER },
	{ count: (checks: Checks) => checks.passed, word: "passed", color: GREEN },
	{ count: (checks: Checks) => checks.skipped, word: "skipped", color: GREY },
] as const

const verdictOf = (checks: Checks): { word: string; color: string } => {
	if (checks.failed > 0) return { word: "red", color: RED }
	if (checks.pending > 0) return { word: "running", color: AMBER }
	if (checks.passed > 0) return { word: "green", color: GREEN }
	return { word: "no checks", color: GREY }
}

/** The card's body: the state word and its dot, the counts, a bar of them, the head. */
export const renderChecks = (checks: Checks): string => {
	const verdict = verdictOf(checks)
	const counted = BUCKETS.map((bucket) => ({ ...bucket, count: bucket.count(checks) })).filter(({ count }) => count > 0)
	const counts = counted.length === 0 ? "nothing reported at this head" : counted.map(({ count, word }) => `${count} ${word}`).join(" · ")
	const bar = counted.length === 0
		? `<div style="flex:1;background:${GREY}"></div>`
		: counted.map(({ count, color }) => `<div style="flex:${count};background:${color}"></div>`).join("")
	return [
		`<div style="display:flex;align-items:center;gap:6px;font-weight:600;font-size:13px"><span style="width:8px;height:8px;border-radius:50%;background:${verdict.color}"></span>${verdict.word}</div>`,
		`<div>${counts}</div>`,
		`<div style="display:flex;gap:2px;height:6px;border-radius:3px;overflow:hidden">${bar}</div>`,
		`<div style="opacity:.75;font-family:ui-monospace,monospace">head ${escapeHtml(checks.head.slice(0, 7))}</div>`,
	].join("")
}

/** Settled checks stand until the head or its CI state moves. GitHub's rollup does not tell running checks from none yet, so an empty reading is asked again too, only slower. */
const everyMs = (checks: Checks | null): number => {
	if (checks === null || checks.pending > 0) return WHILE_RUNNING_MS
	if (checks.passed + checks.failed + checks.skipped === 0) return WHILE_ABSENT_MS
	return UNTIL_THE_STAMP_MOVES
}

/** The checks' revision as the store's last read already knows it: the head, and where GitHub's rollup stands at it. */
const stampOf = (gh: GitHubFacts): string => {
	if (gh.isCiFailing) return `${gh.head}:failing`
	return gh.isCiGreen ? `${gh.head}:green` : `${gh.head}:unsettled`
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
		stamp: stampOf(pr.gh),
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

export type PrChecksWidgets = ReturnType<typeof prChecksWidgets>

/** The station's one tick: the store reads and acts, then the checks widgets refresh over the PRs it lists. It answers once the store has ticked, so the page need not wait on the widgets; `widgets` settles when they are drawn. */
export const tickStation = async (store: Pick<Store, "tick" | "listed">, checks: PrChecksWidgets, now: number): Promise<{ widgets: Promise<WidgetFailure[]> }> => {
	await store.tick()
	return { widgets: checks.tick(now, store.listed()) }
}
