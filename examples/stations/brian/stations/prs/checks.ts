
import type { Tend } from "tend"

import { messageOf } from "./lib/errors"
import { checkStateOf, checksFrom, latestByName } from "./lib/github"
import { clip, oneLine } from "./lib/text"
import type { GitHubFacts } from "./facts"
import { atMostAtOnce, ciGapOf, withDispatched, WHILE_ABSENT_MS, WHILE_RUNNING_MS, type Dispatched } from "./head-checks"
import { CHECKS_SHAPE, PR_BOARD, sessionsOf, type PullRequest } from "./memory"
import type { Store } from "./store"
import type { Checks, ChecksReading, PrReading } from "./view"

export type { Checks } from "./view"

const UNTIL_THE_STAMP_MOVES = Number.POSITIVE_INFINITY
const READS_AT_ONCE = 4
const REASON_CHARS = 160

export const CHECKS_FIELDS = "headRefOid,statusCheckRollup"

export const headOfAnswer = (answer: string): string => {
	const parsed = JSON.parse(answer) as { headRefOid?: unknown }
	if (typeof parsed.headRefOid !== "string" || parsed.headRefOid === "") throw new Error("GitHub answered no head for the pull request.")
	return parsed.headRefOid
}

export const checksOf = (answer: string, dispatched: Dispatched): Checks => {
	const parsed = JSON.parse(answer) as { headRefOid?: unknown; statusCheckRollup?: unknown }
	if (typeof parsed.headRefOid !== "string" || parsed.headRefOid === "") throw new Error("GitHub answered no head for the pull request.")
	const rollup = Array.isArray(parsed.statusCheckRollup) ? withDispatched(parsed.statusCheckRollup, dispatched) : parsed.statusCheckRollup ?? []
	const summary = checksFrom(rollup)
	if (summary === undefined || !Array.isArray(rollup)) throw new Error("GitHub answered checks this station cannot read.")
	const latest = latestByName(rollup.flatMap((node) => checkStateOf(node) ?? []))
	return { head: parsed.headRefOid, passed: summary.passed, failing: summary.failing, pending: summary.pending, skipped: summary.skipped, gap: ciGapOf(dispatched, latest) }
}

const UNREAD: ChecksReading = { kind: "unread" }

export const prReadingOf = (gh: GitHubFacts, checks: ChecksReading): PrReading => ({ checks, base: gh.baseRef, hasConflicts: gh.hasConflicts, queue: gh.queue })

const everyMs = (reading: ChecksReading): number => {
	if (reading.kind !== "live" || reading.checks.pending > 0) return WHILE_RUNNING_MS
	if (reading.checks.gap !== "none") return WHILE_ABSENT_MS
	if (reading.checks.passed + reading.checks.failing.length + reading.checks.skipped === 0) return WHILE_ABSENT_MS
	return UNTIL_THE_STAMP_MOVES
}

const stampOf = (gh: GitHubFacts): string => {
	if (gh.isCiFailing) return `${gh.head}:failing`
	return gh.isCiGreen ? `${gh.head}:green` : `${gh.head}:unsettled`
}

const conversationsOf = (pr: PullRequest): string[] =>
	[...new Set(sessionsOf(pr.memory).filter(([, session]) => session.offBoard !== true).map(([, session]) => session.id))]

export type MonitorBoard = Pick<Tend["board"], "patch" | "read">
export type MonitorFailure = { session: string; why: string }

type Held = { stamp: string; dueAt: number; reading: ChecksReading; lastGoodAt: number | null }

export const prMonitor = (board: MonitorBoard, readChecks: (pr: number) => Promise<string>, dispatchedOf: (head: string, base: string) => Promise<Dispatched>) => {
	const held = new Map<number, Held>()
	const swept = new Set<string>()
	let running: Promise<MonitorFailure[]> | null = null

	const readOne = async (pr: PullRequest, now: number): Promise<void> => {
		const { number } = pr.gh
		const standing = held.get(number)
		const stamp = stampOf(pr.gh)
		if (standing !== undefined && standing.stamp === stamp && now < standing.dueAt) return
		const lastGoodAt = standing === undefined ? null : standing.lastGoodAt
		try {
			const answer = await readChecks(number)
			const checks = checksOf(answer, await dispatchedOf(headOfAnswer(answer), pr.gh.baseRef))
			const reading: ChecksReading = { kind: "live", checks, at: now }
			held.set(number, { stamp, dueAt: now + everyMs(reading), reading, lastGoodAt: now })
		} catch (error) {
			const reading: ChecksReading = { kind: "unavailable", why: clip(oneLine(messageOf(error)), REASON_CHARS), at: now, lastGoodAt }
			held.set(number, { stamp, dueAt: now + everyMs(reading), reading, lastGoodAt })
		}
	}

	const sweep = async (session: string): Promise<MonitorFailure | null> => {
		swept.add(session)
		try {
			const answer = await board.read({ session })
			const page = "boards" in answer ? answer.boards[PR_BOARD] : undefined
			const shapes = page !== undefined && "shapes" in page ? page.shapes : []
			if (shapes.some((shape) => shape.id === CHECKS_SHAPE)) await board.patch({ session, board: PR_BOARD, ops: [{ op: "remove", id: CHECKS_SHAPE }] })
			return null
		} catch (error) {
			return { session, why: clip(oneLine(messageOf(error)), REASON_CHARS) }
		}
	}

	const run = async (now: number, listed: readonly PullRequest[]): Promise<MonitorFailure[]> => {
		const watched = listed.filter((pr) => !pr.gh.isMerged && conversationsOf(pr).length > 0)
		const named = new Set(watched.map((pr) => pr.gh.number))
		for (const number of held.keys()) if (!named.has(number)) held.delete(number)
		await atMostAtOnce(watched, READS_AT_ONCE, (pr) => readOne(pr, now))
		const unswept = [...new Set(watched.flatMap(conversationsOf))].filter((session) => !swept.has(session))
		const failures = await atMostAtOnce(unswept, READS_AT_ONCE, sweep)
		return failures.filter((failure) => failure !== null)
	}

	const tick = (now: number, listed: readonly PullRequest[]): Promise<MonitorFailure[]> => {
		if (running !== null) return Promise.resolve([])
		running = run(now, listed).finally(() => {
			running = null
		})
		return running
	}

	const readingsOf = (listed: readonly PullRequest[]): Record<number, PrReading> =>
		Object.fromEntries(listed.filter((pr) => !pr.gh.isMerged).map((pr) => [pr.gh.number, prReadingOf(pr.gh, held.get(pr.gh.number)?.reading ?? UNREAD)]))

	return { tick, readingsOf }
}

export type PrMonitor = ReturnType<typeof prMonitor>

export const tickStation = async (store: Pick<Store, "tick" | "listed">, monitor: PrMonitor, now: number): Promise<{ monitor: Promise<MonitorFailure[]> }> => {
	await store.tick()
	return { monitor: monitor.tick(now, store.listed()) }
}
