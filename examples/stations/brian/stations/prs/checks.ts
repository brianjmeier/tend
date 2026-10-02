// checks.ts — the PR monitor and its widget: a PR's checks at its head, read off GitHub and drawn on each of its conversations' boards — on a held PR beside its gates, merge and queue — and the station's tick that refreshes them. Imports facts, memory, store, view, lib/board-widget, lib/github, lib/landing-judgment.

import type { BoardReadBoard } from "tend"

import { boardWidgets, escapeHtml, UNTIL_THE_STAMP_MOVES, type Widget, type WidgetBoard, type WidgetFailure } from "./lib/board-widget"
import { checksFrom } from "./lib/github"
import { HELD_FOR } from "./lib/landing-judgment"
import { short, type GitHubFacts, type Queue } from "./facts"
import { CHECKS_SHAPE, HELD_SIZE, PR_BOARD, sessionsOf, type PullRequest } from "./memory"
import type { Store } from "./store"
import { GATE_LABEL, type Gate, type Row, type Tone } from "./view"

/** The checks at one head: how many passed, which failed, how many are still running or were skipped. */
export type Checks = { head: string; passed: number; failing: string[]; pending: number; skipped: number }

export const SIZE = { w: 260, h: 132 }
export const SOURCE = "PR checks"
export const HELD_SOURCE = "PR state"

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
	return { head: parsed.headRefOid, passed: summary.passed, failing: summary.failing, pending: summary.pending, skipped: summary.skipped }
}

type BoardColor = NonNullable<Extract<BoardReadBoard, { shapes: unknown }>["shapes"][number]["color"]>
const board = (name: BoardColor) => `var(--tend-board-${name})`
const TONE_COLOR: Readonly<Record<Tone, string>> = { bad: board("brick"), warn: board("amber"), ok: board("green"), none: board("muted") }

/** Each kind of check as the card counts it and colours it, in the order the counts and the bar say them. */
const BUCKETS = [
	{ count: (checks: Checks) => checks.failing.length, word: "failed", color: TONE_COLOR.bad },
	{ count: (checks: Checks) => checks.pending, word: "running", color: TONE_COLOR.warn },
	{ count: (checks: Checks) => checks.passed, word: "passed", color: TONE_COLOR.ok },
	{ count: (checks: Checks) => checks.skipped, word: "skipped", color: TONE_COLOR.none },
] as const

type Said = { word: string; tone: Tone }

const verdictOf = (checks: Checks): Said => {
	if (checks.failing.length > 0) return { word: "red", tone: "bad" }
	if (checks.pending > 0) return { word: "running", tone: "warn" }
	if (checks.passed > 0) return { word: "green", tone: "ok" }
	return { word: "no checks", tone: "none" }
}

const dot = (tone: Tone) => `<span style="flex:none;width:8px;height:8px;border-radius:50%;background:${TONE_COLOR[tone]}"></span>`
const mono = (text: string) => `<span style="font-family:ui-monospace,monospace">${escapeHtml(text)}</span>`
const stateLine = (said: Said) => `<div style="display:flex;align-items:center;gap:6px;font-weight:600;font-size:13px">${dot(said.tone)}${escapeHtml(said.word)}</div>`
const label = (text: string) => `<div style="font-size:10.5px;letter-spacing:.06em;text-transform:uppercase;opacity:.65">${text}</div>`

const countedOf = (checks: Checks) => BUCKETS.map((bucket) => ({ ...bucket, count: bucket.count(checks) })).filter(({ count }) => count > 0)
const countsOf = (checks: Checks): string => {
	const counted = countedOf(checks)
	return counted.length === 0 ? "nothing reported at this head" : counted.map(({ count, word }) => `${count} ${word}`).join(" · ")
}
const barOf = (checks: Checks): string => {
	const counted = countedOf(checks)
	const parts = counted.length === 0
		? `<div style="flex:1;background:${TONE_COLOR.none}"></div>`
		: counted.map(({ count, color }) => `<div style="flex:${count};background:${color}"></div>`).join("")
	return `<div style="display:flex;gap:2px;height:6px;border-radius:3px;overflow:hidden">${parts}</div>`
}

/** The card's body: the state word and its dot, the counts, a bar of them, the head. */
export const renderChecks = (checks: Checks): string => [
	stateLine(verdictOf(checks)),
	`<div>${countsOf(checks)}</div>`,
	barOf(checks),
	`<div style="opacity:.75;font-family:ui-monospace,monospace">head ${escapeHtml(short(checks.head))}</div>`,
].join("")

/** What a held PR's card says beside its checks, all of it from the station's own read of the PR and the call on its desk: the gates past CI, the merge and the queue. */
export type PrState = { number: number; base: string; call: string; heldFor: string[]; gates: Gate[]; hasConflicts: boolean; review: string; queue: Queue }
export type HeldReading = { checks: Checks; state: PrState }

const REVIEW_WORDS: { holds: (gh: GitHubFacts) => boolean; word: string }[] = [
	{ holds: (gh) => gh.hasChangesRequested, word: "changes requested" },
	{ holds: (gh) => gh.isApproved, word: "approved" },
	{ holds: (gh) => gh.approvalsShort > 0, word: "review required" },
	{ holds: () => true, word: "no review decision" },
]

const prStateOf = (pr: PullRequest, row: Row, decision: NonNullable<Row["decision"]>): PrState => ({
	number: pr.gh.number,
	base: pr.gh.baseRef,
	call: decision.eyebrow,
	heldFor: row.held === null ? [] : row.held.heldFor.map((criterion) => HELD_FOR[criterion]),
	gates: row.gates.filter((gate) => gate.id !== "ci"),
	hasConflicts: pr.gh.hasConflicts,
	review: REVIEW_WORDS.find((entry) => entry.holds(pr.gh))!.word,
	queue: pr.gh.queue,
})

const queueSaidOf = (queue: Queue): Said => {
	if (queue.kind === "queued") return { word: `queued · position ${queue.position}`, tone: "ok" }
	if (queue.kind === "removed") return { word: `removed · ${queue.reason}`, tone: "bad" }
	return { word: "not queued", tone: "none" }
}

const CI_GATE_WORDS: Readonly<Record<Tone, string>> = { bad: "✕ failing", warn: "running", ok: "✓ green", none: "no checks" }
const isHolding = (gate: Gate) => gate.tone === "bad" || gate.tone === "warn"
const chip = (gate: Gate) => {
	const text = escapeHtml(`${GATE_LABEL[gate.id]} · ${gate.facts.join(" · ")}`)
	return `<span title="${text}" style="box-sizing:border-box;display:inline-flex;align-items:center;gap:5px;min-width:0;max-width:100%;padding:2px 8px;border-radius:999px;border:1px solid ${TONE_COLOR[gate.tone]};font-weight:${isHolding(gate) ? 600 : 400}">${dot(gate.tone)}<span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${text}</span></span>`
}
const line = (said: Said) => `<div style="display:flex;align-items:center;gap:6px">${dot(said.tone)}${escapeHtml(said.word)}</div>`

/** The held card's body: the PR and its head with the call on the desk, the gates with the holding ones marked, the checks live with a red check named, the merge and the queue. */
export const renderHeld = ({ checks, state }: HeldReading): string => {
	const verdict = verdictOf(checks)
	const ciGate: Gate = { id: "ci", tone: verdict.tone, facts: [CI_GATE_WORDS[verdict.tone]] }
	const failingLine = checks.failing.length === 0 ? "" : `<div style="color:${TONE_COLOR.bad};font-weight:600">${escapeHtml(checks.failing.join(", "))} failed</div>`
	const heldForLine = state.heldFor.length === 0 ? "" : `<div>held for · ${escapeHtml(state.heldFor.join(" · "))}</div>`
	const conflict: Said = state.hasConflicts ? { word: `conflicts with ${state.base}`, tone: "bad" } : { word: `no conflicts with ${state.base}`, tone: "ok" }
	return [
		`<div style="display:flex;justify-content:space-between;gap:12px;opacity:.85">${mono(`#${state.number} · head ${short(checks.head)}`)}<span style="font-weight:600">${escapeHtml(state.call)}</span></div>`,
		`<div style="display:flex;flex-wrap:wrap;gap:6px;min-width:0;max-width:100%">${[ciGate, ...state.gates].map(chip).join("")}</div>`,
		heldForLine,
		`<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">`,
		`<div style="display:flex;flex-direction:column;gap:4px">${label("CI")}${stateLine(verdict)}${failingLine}<div>${countsOf(checks)}</div>${barOf(checks)}</div>`,
		`<div style="display:flex;flex-direction:column;gap:4px">${label("Merge")}${line(conflict)}${line({ word: state.review, tone: "none" })}${label("Merge queue")}${line(queueSaidOf(state.queue))}</div>`,
		`</div>`,
	].join("")
}

/** Settled checks stand until the head or its CI state moves. GitHub's rollup does not tell running checks from none yet, so an empty reading is asked again too, only slower. */
const everyMs = (checks: Checks | null): number => {
	if (checks === null || checks.pending > 0) return WHILE_RUNNING_MS
	if (checks.passed + checks.failing.length + checks.skipped === 0) return WHILE_ABSENT_MS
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

/** A PR on the page with its row: the row says whether a call waits on Brian, and the gates. */
export type Subject = { pr: PullRequest; row: Row }

type Face = Omit<Widget<unknown>, "place" | "boardName">

const checksFace = (pr: PullRequest, read: () => Promise<Checks>): Face => ({ size: SIZE, source: SOURCE, stamp: stampOf(pr.gh), read, render: renderChecks, everyMs })

/** A held PR's face: its stamp carries everything the card says off the store's read, so a merge or queue change redraws it. */
const heldFace = (pr: PullRequest, state: PrState, read: () => Promise<Checks>): Face => {
	const widget: Omit<Widget<HeldReading>, "place" | "boardName"> = {
		size: HELD_SIZE,
		source: HELD_SOURCE,
		stamp: `${stampOf(pr.gh)}|${JSON.stringify(state)}`,
		read: async () => ({ checks: await read(), state }),
		render: renderHeld,
		everyMs: (reading) => everyMs(reading === null ? null : reading.checks),
	}
	return widget
}

/** One widget per conversation of an open PR, all of them over a single read of its checks per tick: the PR-state card on a PR whose desk holds a call, the checks card on the rest. */
const widgetsOf = (readChecks: (pr: number) => Promise<string>) => ({ pr, row }: Subject): Widget<unknown>[] => {
	if (pr.gh.isMerged) return []
	let reading: Promise<Checks> | null = null
	const read = () => (reading ??= readChecks(pr.gh.number).then(checksOf))
	const face = row.decision === null ? checksFace(pr, read) : heldFace(pr, prStateOf(pr, row, row.decision), read)
	return conversationsOf(pr).map((session) => ({
		place: { session, board: PR_BOARD, shape: CHECKS_SHAPE },
		boardName: `Pull request #${pr.gh.number}`,
		...face,
	}))
}

/** The station's PR widgets: `tick` with the PRs on the page and their rows places and refreshes one on each conversation they keep. `readChecks` answers `gh pr view <n> --json headRefOid,statusCheckRollup`. */
export const prChecksWidgets = (board: WidgetBoard, readChecks: (pr: number) => Promise<string>) => {
	const runner = boardWidgets(board)
	return { tick: (now: number, subjects: readonly Subject[]) => runner.tick(now, subjects.flatMap(widgetsOf(readChecks))) }
}

export type PrChecksWidgets = ReturnType<typeof prChecksWidgets>

/** The PRs the store lists, each with its row. */
const subjectsOf = (store: Pick<Store, "listed" | "rows">): Subject[] => {
	const rows = new Map(store.rows().map((row) => [row.number, row]))
	return store.listed().flatMap((pr) => {
		const row = rows.get(pr.gh.number)
		return row === undefined ? [] : [{ pr, row }]
	})
}

/** The station's one tick: the store reads and acts, then the widgets refresh over the PRs it lists. It answers once the store has ticked, so the page need not wait on the widgets; `widgets` settles when they are drawn. */
export const tickStation = async (store: Pick<Store, "tick" | "listed" | "rows">, checks: PrChecksWidgets, now: number): Promise<{ widgets: Promise<WidgetFailure[]> }> => {
	await store.tick()
	return { widgets: checks.tick(now, subjectsOf(store)) }
}
