import { beforeEach as resetIds } from "bun:test";
import { stationIoFixture } from "./testing/station-io";
import { describe, expect, test } from "bun:test"
import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { stationActionFacts, type ActionSection, type StationConfig } from "tend"

import { createDayStation } from "./stations/day/station"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./stations/day/example-settings"
import { createWorkflowProfile } from "./stations/day/lib/workflow-profile"
import { daySettingsOf } from "./stations/day/settings"

let testIds = stationIoFixture().io.newId;
resetIds(() => { testIds = stationIoFixture().io.newId; });

/* Brian, 2026-10-01: everything a station's UI can do, an agent can do — once
   the person grants it. */
/** A wait that never ends: no timer Day arms fires inside these tests unless one says so. */
const NEVER_SLEEPS = () => ({ result: new Promise<void>(() => {}), teardown: () => {} })

const STATIONS = ["backlog", "prs", "workers", "retrospective", "tunnels", "shells", "day"] as const

type Station = (typeof STATIONS)[number]
type Reasons = Readonly<Record<string, string>>

/** A name the view's source spells that is not a dispatch of that action. */
const NOT_A_DISPATCH: Readonly<Record<Station, Reasons>> = {
	backlog: {},
	prs: {
		wait: "the id of the wait lane's rows on the page; wait is a sub-Worker's rest read",
	},
	workers: {
		done: "a plate's work state on the page; done is a Worker's own report",
		filesMoved: "named in the desk's notes; it is a Worker's own cue about its tree",
	},
	retrospective: {},
	tunnels: {},
	shells: {},
	day: {},
}

/** A UI action whose own code refuses every agent, by ruling. */
const PERSON_ONLY: Readonly<Record<Station, Reasons>> = {
	backlog: {},
	prs: {},
	workers: {},
	retrospective: {},
	tunnels: {},
	shells: {},
	day: {
		beginCalendarAuthorization: "a calendar connection is the person's own Google sign-in",
		completeCalendarAuthorization: "a calendar connection is the person's own Google sign-in",
		allowAssistant: "it decides what an agent holds: grant authority is never delegated (grants ADR, one action seam ADR)",
	},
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
	const pending = [join(import.meta.dir, "stations", station, "tend.view.tsx")]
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

/** Day's shipped entry reads its settings file; the gate builds it as its own tests do. */
const dayConfig = (): StationConfig =>
	createDayStation(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io), daySettingsOf({ zone: "Europe/Madrid" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" }), { newId: testIds, newGoalId: testIds, ids: testIds, sleep: NEVER_SLEEPS, assistant: true, now: () => 0, environment: { XDG_STATE_HOME: "/nonexistent/tend-test-state" } }) as unknown as StationConfig

const configOf = async (station: Station): Promise<StationConfig> =>
	station === "day" ? dayConfig() : (await import(`./stations/${station}/tend.station.ts`)).default as StationConfig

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
		const uncallable = (await uiActionsOf(station)).filter((name) => !isAgentCallable(actions[name]!) && PERSON_ONLY[station][name] === undefined)
		expect(uncallable).toEqual([])
	})

	test("every agent-callable action wears a title the person reads in ⌘K and in the assistant's picker (DAY-05 answer 5)", async () => {
		const actions = Object.entries((await configOf(station)).actions ?? {})
		const untitled = actions.filter(([, action]) => isAgentCallable(action) && (action.title ?? "").trim() === "").map(([name]) => name)
		expect(untitled).toEqual([])
	})

	test("no action is the person's alone unless its own code refuses agents by ruling", async () => {
		const actions = Object.entries((await configOf(station)).actions ?? {})
		const personOnly = actions.filter(([, action]) => action.access === "user" && action.delegable !== true).map(([name]) => name)
		expect(personOnly).toEqual(Object.keys(PERSON_ONLY[station]))
	})

	test("every exemption names an action the UI dispatches that is still not agent-callable", async () => {
		const actions = (await configOf(station)).actions ?? {}
		const ui = await uiActionsOf(station)
		const exempt = Object.keys(PERSON_ONLY[station])
		expect(exempt.filter((name) => !ui.includes(name) || isAgentCallable(actions[name]!))).toEqual([])
		const sources = viewSources(station).map((file) => readFileSync(file, "utf8"))
		const unspelled = Object.keys(NOT_A_DISPATCH[station]).filter((name) => actions[name] === undefined || sources.every((source) => !isSpelled(source, name)))
		expect(unspelled).toEqual([])
	})
})

/** The actions the page dispatches only from behind its Confirm dialog. */
const CONFIRMED_ON_THE_PAGE: Readonly<Record<string, Readonly<Record<string, string>>>> = {
	prs: { close: "confirmed" },
	workers: { delete: "confirmed" },
}

test("an action the page confirms first asks an agent's call for the same confirmation", async () => {
	const declared = await Promise.all(Object.entries(CONFIRMED_ON_THE_PAGE).map(async ([station, fields]) => {
		const actions = (await configOf(station as Station)).actions ?? {}
		return [station, Object.fromEntries(Object.keys(fields).map((name) => [name, actions[name]?.confirm]))] as const
	}))
	expect(Object.fromEntries(declared)).toEqual(CONFIRMED_ON_THE_PAGE)
})

/* Brian, 2026-10-01: ⌘K runs a titled action that takes no input at once,
   with nothing — so an action that deletes must ask for what it deletes. */
test("⌘K never runs an action that deletes bare: every titled one takes input", async () => {
	const bare = await Promise.all(STATIONS.map(async (station) => {
		const config = await configOf(station)
		const deletes = new Set(Object.entries(config.actions ?? {}).filter(([, action]) => action.effect === "deletes").map(([name]) => name))
		return stationActionFacts(config).filter((fact) => deletes.has(fact.name) && !fact.takesInput).map((fact) => `${station}.${fact.name}`)
	}))
	expect(bare.flat()).toEqual([])
})

test("Workers' archive and delete are the actions it says delete, and the gate above reads both", async () => {
	const actions = (await configOf("workers")).actions ?? {}
	expect([actions.archive!.effect, actions.delete!.effect]).toEqual(["deletes", "deletes"])
})

test("Workers' delete names the archived Worker and asks for confirmation", async () => {
	const remove = ((await configOf("workers")).actions ?? {}).delete!
	expect(remove.confirm).toBe("confirmed")
	expect(remove.input).toMatchObject({ workerId: { type: "string" }, confirmed: { type: "boolean" } })
	expect(Object.values(remove.input as Record<string, { optional?: boolean }>).filter((field) => field.optional === true)).toEqual([])
})

test("Workers' archive takes exactly one required name: how it names the Worker, and the id", async () => {
	const archive = ((await configOf("workers")).actions ?? {}).archive!
	expect(archive.input).toMatchObject({ by: { type: "string", enum: ["workerId", "sessionId", "slot"] }, id: { type: "string" } })
	expect(Object.keys(archive.input as object)).toEqual(["by", "id"])
	expect(Object.values(archive.input as Record<string, { optional?: boolean }>).filter((field) => field.optional === true)).toEqual([])
})
