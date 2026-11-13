import { UNSPLIT } from "./lib/pr-station/testing/side"
import { describe, expect, test } from "bun:test"
import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { stationActionFacts, type ActionSection, type StationConfig } from "tend"
import type { LeadWatchConfig } from "./lib/lead"
import { WRITE_ACTIONS } from "./lib/pr-station/writes"

const STATIONS = ["backlog", "fixers", "workers", "retrospective", "tunnels", "shells", "safety", "upkeep"] as const

type Station = (typeof STATIONS)[number]
type Reasons = Readonly<Record<string, string>>

const NOT_A_DISPATCH: Readonly<Record<Station, Reasons>> = {
	backlog: {},
	fixers: {
		wait: "the id of the wait lane's rows on the page; wait is a sub-Worker's rest read",
	},
	workers: {
		done: "a plate's work state on the page; done is a Worker's own report",
	},
	retrospective: {},
	tunnels: {},
	shells: {},
	safety: {
		verdict: "a check's verdict field the page reads; verdict is the Safety reviewer's own answer",
	},
	upkeep: {
		landed: "a report's outcome kind on the page; landed is the builder's own word",
	},
}

const PERSON_ONLY: Readonly<Record<Station, Reasons>> = {
	backlog: {
		projectLead: "a project's lead hears Brian's words as his own turn; no agent speaks to it in his place (ruling 2026-10-16)",
	},
	fixers: {
		liftGate: "a gate holds a merge until its condition is met; only Brian may lift it early, never an agent waiting on it (R-159)",
	},
	workers: {
		readSavedCode: "no session reads another session's saved code, and nothing is shared before a lock; the sources are Brian's to read (SC-Q7, SC-02)",
	},
	retrospective: {},
	tunnels: {},
	shells: {},
	safety: {
		setReviewers: "an agent must never choose who judges its calls; the reviewer ladder is Brian's to set (R-604, R-663)",
		allowOnce: "an agent must never let through a call the checker refused it",
		alwaysAllow: "an agent must never widen the rules that judge it",
		rule: "an agent must never edit the rules that judge it",
		saveDecision: "Brian's press is what makes a decision his word (R-460)",
		discardDecision: "a proposal is Brian's to read and throw away (R-460)",
		revokeDecision: "a decision is Brian's word; only he takes it back (R-460)",
	},
	upkeep: {
		dismiss: "Not a Tend problem is Brian's word on a report; the keeper closes one through notTend (ruling 2026-10-21)",
		fix: "A fixer starts only when Brian presses Fix in Upkeep, never on its own (ruling 2026-10-15)",
	},
}

const tsx = new Bun.Transpiler({ loader: "tsx" })
const ts = new Bun.Transpiler({ loader: "ts" })

const resolvedImport = (from: string, path: string): string | undefined => {
	const base = resolve(dirname(from), path)
	return [base, `${base}.ts`, `${base}.tsx`].find((candidate) => existsSync(candidate) && statSync(candidate).isFile())
}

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

const configOf = async (station: Station): Promise<StationConfig> =>
	(await import(`./stations/${station}/tend.station.ts`)).default as StationConfig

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

const CONFIRMED_ON_THE_PAGE: Readonly<Record<string, Readonly<Record<string, string>>>> = {
	fixers: { close: "confirmed" },
	workers: { delete: "confirmed" },
}

test("an action the page confirms first asks an agent's call for the same confirmation", async () => {
	const declared = await Promise.all(Object.entries(CONFIRMED_ON_THE_PAGE).map(async ([station, fields]) => {
		const actions = (await configOf(station as Station)).actions ?? {}
		return [station, Object.fromEntries(Object.keys(fields).map((name) => [name, actions[name]?.confirm]))] as const
	}))
	expect(Object.fromEntries(declared)).toEqual(CONFIRMED_ON_THE_PAGE)
})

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

test("Workers' archive takes a required list, each with a required Worker or folder name and reach", async () => {
	const archive = ((await configOf("workers")).actions ?? {}).archive!
	expect(archive.input).toMatchObject({ workers: { type: "array", items: { type: "object", properties: { by: { type: "string", enum: ["workerId", "sessionId", "slot", "folder"] }, id: { type: "string" }, reach: { type: "string", enum: ["worker", "tree"] } } } } })
	expect(Object.keys(archive.input as object)).toEqual(["workers"])
	expect(Object.values(archive.input as Record<string, { optional?: boolean }>).filter((field) => field.optional === true)).toEqual([])
})

type LeadOf = (station: string, watch: LeadWatchConfig) => { userGrant(sessionId: string): { operations: readonly string[] } }

const NO_WATCH: LeadWatchConfig = { root: "/no-watches", facts: { subject: "thing", facts: {}, held: async (ids: readonly string[]) => ids, read: async () => new Map() }, now: () => "2026-10-15T12:00:00.000Z", newId: () => "watch-1" }
const leadOf = async (station: "fixers" | "workers"): Promise<LeadOf> => {
	const module = await import(station === "fixers" ? "./lib/pr-station/lead.ts" : "./stations/workers/lead.ts")
	return (station === "fixers" ? (name: string, watch: LeadWatchConfig) => module.prsLead(UNSPLIT, name, watch) : module.workersLead) as LeadOf
}

const LEADS = {
	fixers: { ref: "fixers-lead", exempt: {
		lead: "opens the lead itself", resetLead: "starts the lead itself afresh",
		models: "a PR worker's own model catalogue, not a press", wait: "a sub-Worker's rest read, not a press",
		inspect: "a supervisor's read of its own tree, not a press", logs: "a supervisor's read of its own tree, not a press",
		switchProgram: "the Workers lead moves every station's Workers in one call and reaches this one through its own grant",
		find: "a pull request read every session holds, not a press", view: "a pull request read every session holds, not a press",
		diff: "a pull request read every session holds, not a press", checkLogs: "a pull request read every session holds, not a press",
		...Object.fromEntries(WRITE_ACTIONS.map((name) => [name, "a pull request write every session holds, not a press"])),
		leases: "a lease read every session holds, not a press", askLease: "a session's own ask for a lease, not a press",
		releaseLease: "a lease holder's own act, not a press", delegateLease: "a lease holder's own act, not a press", declineLease: "a lease holder's own act, not a press",
		setGate: "a lease holder's own act, not a press", decideLease: "a lock keeper's own act, not a press",
	} as Reasons },
	workers: { ref: "workers-lead", exempt: {
		lead: "opens the lead itself", resetLead: "starts the lead itself afresh",
		delegate: "ruled out (W4): a new Worker has no name for Brian's word to carry",
		newWorker: "the New worker draft; ruled out with delegate", prestart: "the New worker draft; ruled out with delegate",
		holdDraftWords: "the New worker draft; ruled out with delegate", discardDraft: "the New worker draft; ruled out with delegate",
		stationSource: "station replacement, ruled out (W4)", replaceStation: "station replacement, ruled out (W4)", landReplacement: "station replacement, ruled out (W4)",
		ask: "a Worker's own question to Brian", wait: "a Worker's own rest read", logs: "a supervisor's read of its own tree", models: "a Worker's own model catalogue",
		replyToWorker: "Brian's own reply to a Worker; the Lead mails a Worker with sessions.send instead",
		next: "a workflow node's own step", leave: "a workflow node's own step",
		...Object.fromEntries(["ogidocStart", "ogidocStop", "ogidocReply", "ogidocHand", "ogidocUndo", "ogidocFinish", "ogidocChoose", "ogidocSettle"].map((name) => [name, "a Worker's own Ogidoc session, on its own board"])),
		...Object.fromEntries(["ogimapStart", "ogimapReply", "ogimapHand", "ogimapStop"].map((name) => [name, "a Worker's own Ogimap task, on its own board"])),
	} as Reasons },
} as const

for (const station of ["fixers", "workers"] as const) test(`${station}'s lead holds every press the page makes, each through the grant its access needs`, async () => {
	const config = await configOf(station)
	const actions = config.actions ?? {}
	const { ref, exempt } = LEADS[station]
	const lead = await leadOf(station)
	const declared = await config.sessionCapabilities!.forSession({ id: "lead-1", displayName: "lead", refs: [{ kind: ref, id: "lead" }], alive: true }, { sessions: [] } as never)
	const sessionOps = new Set(declared.flatMap((scope) => scope.resources.includes("@action") ? scope.operations : []))
	const userOps = new Set(lead(config.id, NO_WATCH).userGrant("lead-1").operations)
	const presses = (await uiActionsOf(station)).filter((name) => isAgentCallable(actions[name]!) && exempt[name] === undefined)
	const reachable = (name: string) => (actions[name]!.access === "user" ? userOps : sessionOps).has(`actions.${config.id}.${name}`)
	expect(presses.filter((name) => !reachable(name))).toEqual([])
})
