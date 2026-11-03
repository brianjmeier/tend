import { checkStateOf, latestByName, type CheckRead, type CiGap } from "./lib/github"
import { messageOf } from "./lib/errors"
import { clip, oneLine } from "./lib/text"

export type { CiGap } from "./lib/github"

export const REQUIRED_CHECK = "required-ci"
export const WHILE_RUNNING_MS = 60_000
export const WHILE_ABSENT_MS = 2 * WHILE_RUNNING_MS

const PAGE_SIZE = 100
const HEADS_HELD = 500
const REASON_CHARS = 160
const SETTLED_MS = Number.POSITIVE_INFINITY

export type Dispatched =
	| { kind: "not-asked" }
	| { kind: "read"; nodes: readonly unknown[] }
	| { kind: "unknown"; why: string }

export const NOT_ASKED: Dispatched = { kind: "not-asked" }

export const CI_GAP_WORDS: Readonly<Record<Exclude<CiGap, "none">, string>> = {
	"not-run": `${REQUIRED_CHECK}: not run at this head`,
	unknown: "checks unknown",
}

export type HeadChecks = (repository: string, head: string, base: string) => Promise<Dispatched>

const nodeOfRun = (line: string): unknown => {
	const run = JSON.parse(line) as { id?: unknown; name?: unknown; status?: unknown; conclusion?: unknown; started_at?: unknown; html_url?: unknown }
	const node = {
		__typename: "CheckRun",
		databaseId: run.id,
		name: run.name,
		status: String(run.status).toUpperCase(),
		conclusion: typeof run.conclusion === "string" ? run.conclusion.toUpperCase() : null,
		startedAt: run.started_at,
		detailsUrl: run.html_url,
	}
	if (checkStateOf(node) === undefined) throw new Error(`GitHub answered a check run this station cannot read: ${String(run.name)}.`)
	return node
}

const everyMs = (nodes: readonly unknown[]): number => {
	const latest = latestByName(nodes.flatMap((node) => checkStateOf(node) ?? []))
	if (latest.some((check) => check.state === "pending")) return WHILE_RUNNING_MS
	const required = latest.find((check) => check.name === REQUIRED_CHECK)
	return required === undefined || required.state === "failing" ? WHILE_ABSENT_MS : SETTLED_MS
}

export const headChecksOf = ({ now, run }: { now: () => number; run: (argv: readonly string[]) => Promise<string> }): HeadChecks => {
	const held = new Map<string, { dueAt: number; nodes: readonly unknown[] }>()
	return async (repository, head, base) => {
		if (base === "main" || head === "") return NOT_ASKED
		const key = `${repository}@${head}`
		const standing = held.get(key)
		if (standing !== undefined && now() < standing.dueAt) return { kind: "read", nodes: standing.nodes }
		try {
			const answer = await run(["gh", "api", "--paginate", `repos/${repository}/commits/${head}/check-runs?per_page=${PAGE_SIZE}`, "--jq", ".check_runs[] | {id, name, status, conclusion, started_at, html_url} | @json"])
			const nodes = answer.split("\n").filter((line) => line.trim() !== "").map(nodeOfRun)
			held.delete(key)
			held.set(key, { dueAt: now() + everyMs(nodes), nodes })
			for (const oldest of [...held.keys()].slice(0, Math.max(0, held.size - HEADS_HELD))) held.delete(oldest)
			return { kind: "read", nodes }
		} catch (error) {
			return { kind: "unknown", why: clip(oneLine(messageOf(error)), REASON_CHARS) }
		}
	}
}

export const withDispatched = (rollup: readonly unknown[], dispatched: Dispatched): unknown[] => {
	if (dispatched.kind !== "read") return [...rollup]
	const read = [...rollup, ...dispatched.nodes].flatMap((node) => {
		const check = checkStateOf(node)
		return check === undefined ? [] : [{ ...check, node }]
	})
	return latestByName(read).map((check) => check.node)
}

export const ciGapOf = (dispatched: Dispatched, latest: readonly CheckRead[]): CiGap => {
	if (dispatched.kind === "not-asked" || latest.some((check) => check.state === "failing" || check.state === "pending")) return "none"
	if (dispatched.kind === "unknown") return "unknown"
	return latest.some((check) => check.name === REQUIRED_CHECK) ? "none" : "not-run"
}

export const atMostAtOnce = async <T, R>(items: readonly T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> => {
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
