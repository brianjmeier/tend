import "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import type { TendBoardContext } from "../../../protocol/src/client"
import { presentContext, usePresentedContexts } from "./context-presentation"
import { sidebarSections } from "../shell/sidebar-model"
import { presentPullRequests } from "../../../../examples/ui/pull-request-presentation"

afterEach(cleanup)
const context = (extra: Partial<TendBoardContext> = {}): TendBoardContext => ({
  id: "arbitrary", title: "Arbitrary", updatedRevision: 0, draw: null, view: null, pendingVersion: null, frame: null,
  sessions: [{ id: "s1", displayName: "A session", alive: true, machine: "local", terminal: "pi", mail: { revision: 0, count: 0 }, card: { context: null, agent: null } }],
  ...extra,
})
const rows = (context: TendBoardContext) => sidebarSections({ contexts: [context], machinePins: new Map(), folded: new Set(), expanded: new Set() })[0]!.rows

test("workflow-shaped draws stay opaque until an author explicitly presents them", () => {
  const value = context({ draw: { yourCall: [{ pr: 123, title: "Review" }], reviewing: [], fixing: [], yours: [] } })
  expect(rows(value).map((row) => row.name)).toEqual(["A session"])
  const presented = presentContext(value, presentPullRequests)
  expect(presented.draw).toBe(value.draw)
  expect(rows(presented).map((row) => [row.name, row.tab])).toEqual([["#123 Review", "d:arbitrary/123"]])
})

test("missing and throwing presenters retain generic sessions", () => {
  const value = context()
  expect(presentContext(value)).toBe(value)
  expect(presentContext(value, () => { throw new Error("authored failure") })).toBe(value)
  expect(rows(value)).toHaveLength(1)
})

test("an actual view module supplies presentation and sees the latest draw", async () => {
  const value = context({ view: { href: "/presentation-test/loaded", fingerprint: "1" }, draw: "first" })
  const fetch = async () => 'export default function View() { return null }; export function present({draw}) { return {subtitle: String(draw)} }'
  const hook = renderHook(({ value }) => usePresentedContexts([value], fetch), { initialProps: { value } })
  await waitFor(() => expect(hook.result.current[0]!.presentation?.subtitle).toBe("first"))
  hook.rerender({ value: { ...value, draw: "second" } })
  expect(hook.result.current[0]!.presentation?.subtitle).toBe("second")
})

test("a slow view does not hold another context's presentation or overwrite its replacement", async () => {
  let release!: (value: string) => void
  const slow = new Promise<string>((resolve) => { release = resolve })
  const value = context({ view: { href: "/presentation-test/slow", fingerprint: "1" } })
  const fast = context({ id: "fast", view: { href: "/presentation-test/fast", fingerprint: "2" } })
  const fetch = (href: string) => href.endsWith("slow") ? slow : Promise.resolve('export default function View() { return null }; export const present = () => ({subtitle:"ready"})')
  const hook = renderHook(({ contexts }) => usePresentedContexts(contexts, fetch), { initialProps: { contexts: [value, fast] } })
  await waitFor(() => expect(hook.result.current[1]!.presentation?.subtitle).toBe("ready"))
  hook.rerender({ contexts: [fast] })
  await act(async () => { release('export default function View() { return null }; export const present = () => ({subtitle:"stale"})'); await slow })
  expect(hook.result.current.map((context) => context.presentation?.subtitle)).toEqual(["ready"])
})

test.each([
  null,
  { navigation: { label: "Items", rows: null } },
  { navigation: { label: "Items", rows: [{ id: "x", title: "X", target: null }] } },
  { navigation: { label: "Items", rows: [{ id: "x", title: "X", target: { desk: "x" }, state: "unknown" }] } },
  { navigation: { label: "Items", rows: [{ id: "x", title: "X", subtitle: null, target: { desk: "x" } }] } },
  { menu: [{ id: "x", label: "X", action: "run", control: { value: true } }] },
  { menu: [{ id: "x", label: "X", action: "run", control: { value: "one", input: () => ({}), options: [null] } }] },
  { relatedSessions: [{ id: "x", parent: "s1", sessionId: null }] },
  { boardIntake: "not callable" },
  { configurationKey: null },
  { configurationKey: "" },
  { configurationKey: 1 },
])("malformed authored presentation falls back without breaking navigation: %j", (answer) => {
  const value = context()
  const present = (() => answer) as unknown as import("../../../protocol/src/presentation").ContextPresenter
  const result = presentContext(value, present)
  expect(result).toBe(value)
  expect(rows(result).map((row) => row.name)).toEqual(["A session"])
})

test("a nonempty configuration key remains an opaque presentation fact", () => {
  const value = context()
  const presented = presentContext(value, () => ({ configurationKey: "opaque-key" }))
  expect(presented.presentation?.configurationKey).toBe("opaque-key")
  expect(presented.sessions).toBe(value.sessions)
})

test("navigation accepts an optional literal subtitle", () => {
  const value = context()
  const absent = presentContext(value, () => ({ navigation: { label: "Items", rows: [{ id: "a", title: "A", target: { session: "s1" } }] } }))
  expect(absent.presentation?.navigation?.rows[0]?.subtitle).toBeUndefined()
  const literal = presentContext(value, () => ({ navigation: { label: "Items", rows: [{ id: "a", title: "A", subtitle: "Authored detail", target: { session: "s1" } }] } }))
  expect(literal.presentation?.navigation?.rows[0]?.subtitle).toBe("Authored detail")
})

test("a transient view load failure retries on the next reading revision", async () => {
  let calls = 0
  const value = context({ updatedRevision: 1, view: { href: "/presentation-test/retry", fingerprint: "1" } })
  const fetch = async () => {
    if (++calls === 1) throw new Error("temporary failure")
    return 'export default function View() { return null }; export const present = () => ({subtitle:"recovered"})'
  }
  const hook = renderHook(({ value }) => usePresentedContexts([value], fetch), { initialProps: { value } })
  await waitFor(() => expect(calls).toBe(1))
  hook.rerender({ value: { ...value, updatedRevision: 2 } })
  await waitFor(() => expect(hook.result.current[0]!.presentation?.subtitle).toBe("recovered"))
  expect(calls).toBe(2)
})
