// checks.ts — the PR monitor: a PR's checks at its head, read off GitHub on the station's own loop with no agent in it, published into the draw with the merge and the queue the store already read — and the old `pr-checks` card it once drew, removed from each conversation's board. Imports facts, memory, store, view, lib/errors, lib/github, lib/text.

import type { Tend } from "tend"

import { messageOf } from "./lib/errors"
import { checksFrom } from "./lib/github"
import { clip, oneLine } from "./lib/text"
import type { GitHubFacts } from "./facts"
import { CHECKS_SHAPE, PR_BOARD, sessionsOf, type PullRequest } from "./memory"
import type { Store } from "./store"
import type { Checks, ChecksReading, PrReading } from "./view"

export type { Checks } from "./view"

const MINUTE_MS = 60_000
const WHILE_RUNNING_MS = MINUTE_MS
const WHILE_ABSENT_MS = 2 * MINUTE_MS
const UNTIL_THE_STAMP_MOVES = Number.POSITIVE_INFINITY
const READS_AT_ONCE = 4
const REASON_CHARS = 160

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

const UNREAD: ChecksReading = { kind: "unread" }

/** A PR's reading: the monitor's checks, the merge and the queue as the store last read them. */
export const prReadingOf = (gh: GitHubFacts, checks: ChecksReading): PrReading => ({ checks, base: gh.baseRef, hasConflicts: gh.hasConflicts, queue: gh.queue })

/** Settled checks stand until the head or its CI state moves. GitHub's rollup does not tell running checks from none yet, so an empty reading is asked again too, only slower; a failed read is asked again while running would be. */
const everyMs = (reading: ChecksReading): number => {
	if (reading.kind !== "live" || reading.checks.pending > 0) return WHILE_RUNNING_MS
	if (reading.checks.passed + reading.checks.failing.length + reading.checks.skipped === 0) return WHILE_ABSENT_MS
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

/** `work` over every item, at most `limit` running at once, answering in the items' order. */
const atMostAtOnce = async <T, R>(items: readonly T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> => {
	const results: R[] = []
	const queue = items.map((item, index) => ({ item, index }))
	const lane = async (): Promise<void> => {
		const next = queue.shift()
		if (next === undefined) return
		results[next.index] = await work(next.item)
		await lane()
	}
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane))
	return results
}

export type MonitorBoard = Pick<Tend["board"], "patch" | "read">
/** A conversation whose board the old card could not be taken off, and why. */
export type MonitorFailure = { session: string; why: string }

type Held = { stamp: string; dueAt: number; reading: ChecksReading; lastGoodAt: number | null }

/**
 * The station's PR monitor. `tick(now, listed)` reads, a few at once, the checks of each open PR that keeps a conversation on the board when they are due — their interval ran out, or the store's read moved the head or its CI state — and takes the `pr-checks` card an older station drew off each such conversation's `pr` board, once per conversation. `readingsOf(listed)` is every open PR's reading for the draw. A tick while the last is still running does nothing. `readChecks` answers `gh pr view <n> --json headRefOid,statusCheckRollup`.
 */
export const prMonitor = (board: MonitorBoard, readChecks: (pr: number) => Promise<string>) => {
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
			const checks = checksOf(await readChecks(number))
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

/** The station's one tick: the store reads and acts, then the monitor reads over the PRs it lists. It answers once the store has ticked, so the page need not wait on the monitor; `monitor` settles when its readings stand. */
export const tickStation = async (store: Pick<Store, "tick" | "listed">, monitor: PrMonitor, now: number): Promise<{ monitor: Promise<MonitorFailure[]> }> => {
	await store.tick()
	return { monitor: monitor.tick(now, store.listed()) }
}
