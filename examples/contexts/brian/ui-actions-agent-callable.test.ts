import { describe, expect, test } from "bun:test"
import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import type { ActionSection, StationConfig } from "tend"

/* Brian, 2026-10-01: everything a station's UI can do, an agent can do — once
   the person grants it. Day joins this table once its own actions are exposed. */
const STATIONS = ["backlog", "prs", "workers", "retrospective", "tunnels", "shells"] as const

type Station = (typeof STATIONS)[number]
type Reasons = Readonly<Record<string, string>>

/** A name the view's source spells that is not a dispatch of that action. */
const NOT_A_DISPATCH: Readonly<Record<Station, Reasons>> = {
	backlog: {},
	prs: {},
	workers: {
		done: "a plate's work state on the page; done is a Worker's own report",
		filesMoved: "named in the desk's notes; it is a Worker's own cue about its tree",
	},
	retrospective: {},
	tunnels: {},
	shells: {},
}

/** A UI action whose own code refuses every agent, by ruling. */
const PERSON_ONLY: Readonly<Record<Station, Reasons>> = {
	backlog: {},
	prs: { push: "only the person's Push releases a fix held for their eyes (ADR fix approval)" },
	workers: {},
	retrospective: {},
	tunnels: {},
	shells: {},
}

/** Context-local UI actions the station's own Workers hold through session
 *  grants: `user` + `delegable` would take them from those Workers, and `all`
 *  meets station code that refuses a foreign agent. Open for Brian's ruling. */
const AWAITING_RULING: Readonly<Record<Station, Reasons>> = {
	backlog: {},
	prs: {},
	workers: {
		archive: "a Worker archives its own children; archive is destructive, so never all",
		fileWorker: "a Worker files itself and its delegates; folder-access refuses a foreign agent",
		newFolder: "anyone here makes a folder; a foreign agent is refused nothing but cannot reach it",
		renameFolder: "the folders are the person's; folder-access refuses any agent but a steward",
		removeFolder: "the folders are the person's; removal is a deletion, so never all",
		sortFolder: "the folders are the person's; folder-access refuses any agent but a steward",
		groupWorkers: "the folders are the person's; folder-access refuses any agent but a steward",
		promote: "a workflow is a Worker's own; workflow-callers resolves the caller's own node",
		models: "a Worker's read of its own program's models",
		babysit: "moves the calling Worker's session into PRs",
	},
	retrospective: {},
	tunnels: {},
	shells: {},
}

const tsx = new Bun.Transpiler({ loader: "tsx" })
const ts = new Bun.Transpiler({ loader: "ts" })

const resolvedImport = (from: string, path: string): string | undefined => {
	const base = resolve(dirname(from), path)
	return [base, `${base}.ts`, `${base}.tsx`].find((candidate) => existsSync(candidate) && statSync(candidate).isFile())
}

/** Every source file the station's view reaches through relative imports. */
const viewSources = (station: Station): string[] => {
	const seen = new Set<string>()
	const pending = [join(import.meta.dir, "contexts", station, "tend.view.tsx")]
	while (pending.length > 0) {
		const file = pending.pop()!
		if (!seen.has(file)) {
			seen.add(file)
			const transpiler = file.endsWith(".tsx") ? tsx : ts
			const imports = transpiler.scanImports(readFileSync(file, "utf8")).filter((entry) => entry.path.startsWith("."))
			pending.push(...imports.flatMap((entry) => resolvedImport(file, entry.path) ?? []))
		}
	}
	return [...seen]
}

const isSpelled = (source: string, name: string): boolean =>
	[`"${name}"`, `'${name}'`, `\`${name}\``].some((quoted) => source.includes(quoted))

const configOf = async (station: Station): Promise<StationConfig> =>
	(await import(`./contexts/${station}/tend.context.ts`)).default as StationConfig

/** The actions the person reaches: titled ones (⌘K, the +) and every one the view spells. */
const uiActionsOf = async (station: Station): Promise<string[]> => {
	const actions = Object.entries((await configOf(station)).actions ?? {})
	const sources = viewSources(station).map((file) => readFileSync(file, "utf8"))
	const isDispatched = ([name, action]: [string, ActionSection<unknown, unknown>]) =>
		action.title !== undefined || (NOT_A_DISPATCH[station][name] === undefined && sources.some((source) => isSpelled(source, name)))
	return actions.filter(isDispatched).map(([name]) => name)
}

const isAgentCallable = (action: ActionSection<unknown, unknown>): boolean =>
	action.access === "all" || action.delegable === true

for (const station of STATIONS) describe(station, () => {
	test("every action its UI dispatches is agent-callable by a grant", async () => {
		const actions = (await configOf(station)).actions ?? {}
		const held = { ...PERSON_ONLY[station], ...AWAITING_RULING[station] }
		const uncallable = (await uiActionsOf(station)).filter((name) => !isAgentCallable(actions[name]!) && held[name] === undefined)
		expect(uncallable).toEqual([])
	})

	test("no action is the person's alone unless its own code refuses agents by ruling", async () => {
		const actions = Object.entries((await configOf(station)).actions ?? {})
		const personOnly = actions.filter(([, action]) => action.access === "user" && action.delegable !== true).map(([name]) => name)
		expect(personOnly).toEqual(Object.keys(PERSON_ONLY[station]))
	})

	test("every exemption names an action the UI dispatches that is still not agent-callable", async () => {
		const actions = (await configOf(station)).actions ?? {}
		const ui = await uiActionsOf(station)
		const exempt = [...Object.keys(PERSON_ONLY[station]), ...Object.keys(AWAITING_RULING[station])]
		expect(exempt.filter((name) => !ui.includes(name) || isAgentCallable(actions[name]!))).toEqual([])
		const sources = viewSources(station).map((file) => readFileSync(file, "utf8"))
		const unspelled = Object.keys(NOT_A_DISPATCH[station]).filter((name) => actions[name] === undefined || sources.every((source) => !isSpelled(source, name)))
		expect(unspelled).toEqual([])
	})
})

/** The actions the page dispatches only from behind its Confirm dialog. */
const CONFIRMED_ON_THE_PAGE: Readonly<Record<string, Readonly<Record<string, string>>>> = {
	prs: { close: "confirmed" },
	workers: { deleteClone: "confirmDelete" },
}

test("an action the page confirms first asks an agent's call for the same confirmation", async () => {
	const declared = await Promise.all(Object.entries(CONFIRMED_ON_THE_PAGE).map(async ([station, fields]) => {
		const actions = (await configOf(station as Station)).actions ?? {}
		return [station, Object.fromEntries(Object.keys(fields).map((name) => [name, actions[name]?.confirm]))] as const
	}))
	expect(Object.fromEntries(declared)).toEqual(CONFIRMED_ON_THE_PAGE)
})
