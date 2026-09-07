import { expect, test } from "bun:test"
import type { TendClientState } from "./client"
import { observeContexts } from "./context-observation"

test("a disconnected view retains only its last observed context facts and connection state", () => {
  const state: TendClientState = {
    status: "unavailable",
    issue: { code: "daemon-unavailable", message: "private transport diagnostic" },
    snapshot: {
      revision: 7,
      contexts: [{
        id: "delivery", title: "Delivery", updatedRevision: 6,
        draw: { privateDraw: "not observation" }, view: null, pendingVersion: null,
        frame: { kind: "context-unavailable", detail: "Source is unavailable" },
        actions: [{ name: "inspect", title: "Inspect", takesInput: false }],
        sessions: [{
          id: "worker", displayName: "Worker", alive: true, machine: "local", terminal: "fixture",
          mail: { revision: 4, count: 2 }, card: { context: "opaque context", agent: "opaque agent" },
          conversation: { program: "peer", status: "idle", revision: 3, epoch: 1, pendingRequests: 0,
            model: "fixture", statusLine: "private authored text" },
          parentId: "caller",
        }],
      }],
    },
  }
  expect(observeContexts(state)).toEqual({
    connection: "unavailable", revision: 7,
    contexts: [{
      id: "delivery", title: "Delivery", updatedRevision: 6,
      frame: { kind: "context-unavailable", detail: "Source is unavailable" },
      actions: [{ name: "inspect", title: "Inspect", takesInput: false }],
      sessions: [{ id: "worker", displayName: "Worker", alive: true, machine: "local",
        conversation: { program: "peer", status: "idle", model: "fixture" }, parentId: "caller" }],
    }],
  })
})

test("one view cannot rewrite the shared observation another view receives", () => {
  const context = {
    id: "empty", title: "Empty", updatedRevision: 1, draw: null, view: null,
    pendingVersion: null, frame: null, sessions: [],
    actions: [{ name: "inspect", title: "Inspect", takesInput: false }],
  }
  const observed = observeContexts({ status: "connecting", snapshot: { revision: 1, contexts: [context] } })!
  expect(() => { (observed.contexts[0] as { title: string }).title = "Rewritten" }).toThrow()
  expect(() => { (observed.contexts[0]!.actions![0] as { title: string }).title = "Rewritten" }).toThrow()
  expect(() => { (observed.contexts as unknown[]).push({}) }).toThrow()
  expect(context.title).toBe("Empty")
  expect(observed.contexts[0]!.title).toBe("Empty")
})

test("connection transitions stay visible even when the last snapshot revision is unchanged", () => {
  const snapshot = { revision: 12, contexts: [] }
  /* Carve note: the assembly wrote `"system"` here; that appearance value lands with the
     appearance slice (protocol client.ts widening). The fixture is incidental to this test. */
  const settings = { appearance: "dark" as const, contextsDirectory: "/private-context-path" }
  expect(observeContexts({ status: "ready", snapshot, settings })).toEqual({ connection: "ready", revision: 12, contexts: [] })
  expect(observeContexts({ status: "connecting", snapshot })).toEqual({ connection: "connecting", revision: 12, contexts: [] })
  expect(observeContexts({ status: "unavailable", snapshot, issue: { code: "device-unpaired", message: "private detail" } }))
    .toEqual({ connection: "unavailable", revision: 12, contexts: [] })
  expect(observeContexts({ status: "connecting" })).toBeUndefined()
  expect(observeContexts({ status: "unavailable", issue: { code: "daemon-unavailable", message: "not connected" } })).toBeUndefined()
})

test("a later snapshot moves the observed identity without changing an earlier observation", () => {
  const session = { id: "same-worker", displayName: "Worker", alive: true, machine: "local", terminal: "fixture",
    mail: { revision: 0, count: 0 }, card: { context: null, agent: null },
    createdAt: "2026-09-06T00:00:00Z", lastActiveAt: "2026-09-06T01:00:00Z" }
  const context = { id: "source", title: "Source", updatedRevision: 1, draw: null, view: null, pendingVersion: null, frame: null, sessions: [session] }
  const initial = observeContexts({ status: "connecting", snapshot: { revision: 1, contexts: [context] } })!
  const next = observeContexts({ status: "connecting", snapshot: { revision: 2, contexts: [
    { ...context, sessions: [] }, { ...context, id: "destination", title: "Destination", updatedRevision: 2 },
  ] } })!
  expect(initial.contexts[0]!.sessions.map(row => row.id)).toEqual(["same-worker"])
  expect(next.contexts[0]!.sessions).toEqual([])
  expect(next.contexts[1]!.sessions).toEqual([{ id: "same-worker", displayName: "Worker", alive: true,
    machine: "local", createdAt: session.createdAt, lastActiveAt: session.lastActiveAt }])
  expect(session.card).toEqual({ context: null, agent: null })
})
