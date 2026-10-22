import { expect, test } from "bun:test"
import type { AgentProgram } from "tend"
import { withSkills } from "tend/agents"

import { cavemanLevelOf, cavemanOf } from "./caveman"

const OVERLAYS = ["caveman-review", "caveman-commit", "cavecrew", "investigate-first", "lean-build", "surgical-patch", "safe-refactor", "migration", "verify-and-stop"]

test("each role carries its own voice, and every program carries the overlays while any role speaks caveman", () => {
	const caveman = cavemanOf({ lead: "caveman", worker: "caveman", subWorker: "ultra" })
	expect(Object.keys(caveman.lead)).toEqual(["caveman"])
	expect(Object.keys(caveman.worker)).toEqual(["caveman"])
	expect(Object.keys(caveman.subWorker)).toEqual(["ultracave"])
	expect(Object.keys(caveman.program).sort()).toEqual([...OVERLAYS].sort())
})

test("a role left unset or off speaks normally, and with every role off no program carries an overlay", () => {
	expect(cavemanOf({ lead: "off", subWorker: "ultra" })).toMatchObject({ lead: {}, worker: {} })
	expect(Object.keys(cavemanOf({ subWorker: "ultra" }).program)).toHaveLength(OVERLAYS.length)
	expect(cavemanOf(undefined)).toEqual({ program: {}, lead: {}, worker: {}, subWorker: {} })
	expect(cavemanOf({ lead: "off", worker: "off", subWorker: "off" }).program).toEqual({})
})

test("a typed level is read loosely, and a word that names no level is none", () => {
	expect(cavemanLevelOf(" Caveman ")).toBe("caveman")
	expect(cavemanLevelOf("ULTRA")).toBe("ultra")
	expect(cavemanLevelOf("")).toBe("off")
	expect(cavemanLevelOf("ultar")).toBeUndefined()
})

test("every caveman skill is one Tend accepts on a program, and its voice text layers on the setup instead of replacing it", () => {
	const caveman = cavemanOf({ lead: "caveman", worker: "caveman", subWorker: "ultra" })
	const pi: AgentProgram = { id: "pi" } as AgentProgram
	const program = withSkills(pi, { ...caveman.program, ...caveman.lead, ...caveman.subWorker })
	expect(Object.keys(program.skills!)).toHaveLength(OVERLAYS.length + 2)
	for (const voice of [caveman.lead.caveman!, caveman.subWorker.ultracave!]) {
		expect(voice).toContain("## On this setup")
		expect(voice).toContain("PR titles and bodies, GitHub review comments, Linear tickets")
		expect(voice).not.toContain("disable-model-invocation")
		expect(voice).not.toContain("Caveman mode: <mode>")
	}
	expect(caveman.program["caveman-review"]).toContain("`review-pr`")
	expect(caveman.program["surgical-patch"]).toContain("`tdd-bug-fix` wins")
})
