import { expect, test } from "bun:test"
import * as tendSdk from "tend"
import { actionFieldsOf, readsMarked } from "./action-titles"

const actions = {
	inspect: { description: "Inspect.", input: {}, run: () => undefined },
	retry: { description: "Retry.", input: {}, run: () => undefined },
}

test("the running Tend says it hears readOnly; a Tend without ACTION_FIELDS hears none", () => {
	expect(actionFieldsOf(tendSdk)).toContain("readOnly")
	expect(actionFieldsOf({})).toEqual([])
})

test("reads are marked readOnly only where the Tend hears it", () => {
	expect(readsMarked(["inspect"], ["readOnly"], actions)).toEqual({ inspect: { ...actions.inspect, readOnly: true }, retry: actions.retry })
	expect(readsMarked(["inspect"], [], actions)).toBe(actions)
})

test("a read naming no action is refused", () => {
	expect(() => readsMarked(["gone"], ["readOnly"], actions)).toThrow("Reads name no action: gone.")
})
