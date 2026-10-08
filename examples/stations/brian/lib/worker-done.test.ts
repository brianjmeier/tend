import { expect, test } from "bun:test"

import { projectWorkers } from "./worker-projection"

const said = (inputRevision: number | null) => ({ at: "2026-10-08T15:00:00.000Z", summary: "Pushed the fix; PR is up.", pr: 3820, inputRevision })
const entry = (done: ReturnType<typeof said>) => ({ slot: "a", sessionId: "sess-a", role: "frontline", origin: { kind: "user" }, supervisor: null, root: "a", goal: "Do a", done })
const session = (inputRevision: number) => ({ id: "sess-a", displayName: "a", alive: true, inputRevision })
const doneOf = (standing: ReturnType<typeof entry>, live: ReturnType<typeof session>) => projectWorkers([standing as never], [live]).workers[0]?.done

test("a Worker's done word stands until the Worker hears something new", () => {
	expect(doneOf(entry(said(4)), session(4))).toEqual(said(4))
	expect(doneOf(entry(said(4)), session(5))).toBeUndefined()
})

test("a done word kept before its revision was recorded waits for Close", () => {
	expect(doneOf(entry(said(null)), session(9))).toEqual(said(null))
})
