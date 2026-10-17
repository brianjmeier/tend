import "../../test-support/test-dom"
import { sidebarInputs } from "../shell/sidebar-model.test-support"
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, renderHook, waitFor } from "../../test-support/render"
import type { TendBoardStation } from "../../../protocol/src/client"
import { presentStation, usePresentedStations } from "./station-presentation"
import { stationIcon, sidebarSections } from "../shell/sidebar-model"
import { presentPullRequests } from "../../../../examples/ui/pull-request-presentation"

afterEach(cleanup)
const station = (extra: Partial<TendBoardStation> = {}): TendBoardStation => ({
  id: "arbitrary", title: "Arbitrary", updatedRevision: 0, draw: null, view: null, frame: null,
  sessions: [{ id: "s1", callsign: "called-s1", identityRevision: 0, displayName: "A session", alive: true, machine: "local", terminal: "pi", mail: { revision: 0, count: 0 }, card: { station: null, agent: null } }],
  ...extra,
})
const rows = (station: TendBoardStation) => sidebarSections({ ...sidebarInputs, stations: [station], machinePins: new Map(), folded: new Set(), expanded: new Set() })[0]!.rows

test("workflow-shaped draws stay opaque until an author explicitly presents them", () => {
  const value = station({ draw: { yourCall: [{ pr: 123, title: "Review" }], reviewing: [], fixing: [], yours: [] } })
  expect(rows(value).map((row) => row.name)).toEqual(["A session"])
  const presented = presentStation(value, 0, presentPullRequests)
  expect(presented.draw).toBe(value.draw)
  expect(rows(presented).map((row) => [row.name, row.tab])).toEqual([["#123 Review", "d:arbitrary/123"]])
})

test("missing and throwing presenters retain generic sessions", () => {
  const value = station()
  expect(presentStation(value, 0)).toBe(value)
  expect(presentStation(value, 0, () => { throw new Error("authored failure") })).toBe(value)
  expect(rows(value)).toHaveLength(1)
})

test("an actual view module supplies presentation and sees the latest draw", async () => {
  const value = station({ view: { href: "/presentation-test/loaded", fingerprint: "1" }, draw: "first" })
  const fetch = async () => 'export default function View() { return null }; export function present({draw}) { return {subtitle: String(draw)} }'
  const hook = renderHook(({ value }) => usePresentedStations([value], fetch), { initialProps: { value } })
  await waitFor(() => expect(hook.result.current[0]!.presentation?.subtitle).toBe("first"))
  hook.rerender({ value: { ...value, draw: "second" } })
  expect(hook.result.current[0]!.presentation?.subtitle).toBe("second")
})

test("a slow view does not hold another station's presentation or overwrite its replacement", async () => {
  let release!: (value: string) => void
  const slow = new Promise<string>((resolve) => { release = resolve })
  const value = station({ view: { href: "/presentation-test/slow", fingerprint: "1" } })
  const fast = station({ id: "fast", view: { href: "/presentation-test/fast", fingerprint: "2" } })
  const fetch = (href: string) => href.endsWith("slow") ? slow : Promise.resolve('export default function View() { return null }; export const present = () => ({subtitle:"ready"})')
  const hook = renderHook(({ stations }) => usePresentedStations(stations, fetch), { initialProps: { stations: [value, fast] } })
  await waitFor(() => expect(hook.result.current[1]!.presentation?.subtitle).toBe("ready"))
  hook.rerender({ stations: [fast] })
  await act(async () => { release('export default function View() { return null }; export const present = () => ({subtitle:"stale"})'); await slow })
  expect(hook.result.current.map((station) => station.presentation?.subtitle)).toEqual(["ready"])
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
  { icon: "not-an-icon" },
  { menu: [{ id: "x", label: "X", opens: "" }] },
  { menu: [{ id: "x", label: "X", opens: "sheet", action: "run" }] },
  { menu: [{ id: "x", label: "X", action: "run", disabled: true }] },
  { menu: [{ id: "x", label: "X", action: "run", disabled: {} }] },
  { menu: [{ id: "x", label: "X", action: "run", disabled: { reason: "" } }] },
  { menu: [{ id: "x", label: "X", action: "run", disabled: { reason: "two\nlines" } }] },
  { menu: [{ id: "x", label: "X", action: "run", disabled: { reason: "x".repeat(121) } }] },
  { menu: [{ id: "x", label: "X", opens: "sheet", disabled: { reason: 1 } }] },
  { count: -1 },
  { count: 1.5 },
  { count: "3" },
  { count: Number.POSITIVE_INFINITY },
  { notices: {} },
  { notices: [null] },
  { notices: [{ id: "", headline: "A", severity: "info" }] },
  { notices: [{ id: "x".repeat(201), headline: "A", severity: "info" }] },
  { notices: [{ id: "a", headline: "", severity: "info" }] },
  { notices: [{ id: "a", headline: "x".repeat(121), severity: "info" }] },
  { notices: [{ id: "a", headline: "two\nlines", severity: "info" }] },
  { notices: [{ id: "a", headline: "A", severity: "urgent" }] },
  { notices: [{ id: "a", headline: "A", severity: "needs", opens: {} }] },
  { notices: [{ id: "a", headline: "A", severity: "needs", opens: { sessionId: "" } }] },
  { notices: [{ id: "a", headline: "A", severity: "info" }, { id: "a", headline: "B", severity: "needs" }] },
  { notices: Array.from({ length: 51 }, (_, index) => ({ id: `n${index}`, headline: "A", severity: "info" })) },
])("malformed authored presentation falls back without breaking navigation: %j", (answer) => {
  const value = station()
  const present = (() => answer) as unknown as import("../../../protocol/src/presentation").StationPresenter
  const result = presentStation(value, 0, present)
  expect(result).toBe(value)
  expect(rows(result).map((row) => row.name)).toEqual(["A session"])
})

test("a navigation row may stand in every life state, stopping included", () => {
  const value = station()
  const navigation = { label: "Items", rows: [{ id: "x", title: "X", target: { desk: "x" }, state: "stopping" as const }] }
  expect(presentStation(value, 0, () => ({ navigation })).presentation?.navigation).toEqual(navigation)
})

test("a nonempty configuration key remains an opaque presentation fact", () => {
  const value = station()
  const presented = presentStation(value, 0, () => ({ configurationKey: "opaque-key" }))
  expect(presented.presentation?.configurationKey).toBe("opaque-key")
  expect(presented.sessions).toBe(value.sessions)
})

test("an authored icon stands over the declared one while the presentation says it", () => {
  const value = station({ icon: "clock" })
  expect(stationIcon(value)).toBe("clock")
  expect(stationIcon(presentStation(value, 0, () => ({ icon: "sun" })))).toBe("sun")
  expect(sidebarSections({ ...sidebarInputs, stations: [presentStation(value, 0, () => ({ icon: "moon" }))], machinePins: new Map(), folded: new Set(), expanded: new Set() })[0]!.icon).toBe("moon")
})

test("a menu entry may ask the view to open something by an opaque key, grouped by the author", () => {
  const value = station()
  const menu = [{ id: "a", label: "Settings", opens: "anything-at-all", group: "reads" }, { id: "b", label: "Run", action: "run", group: "acts" }]
  expect(presentStation(value, 0, () => ({ menu })).presentation?.menu).toEqual(menu)
})

test("a menu entry, action or opening, may stand disabled with a one-line reason", () => {
  const value = station()
  const menu = [
    { id: "a", label: "Wrap up now", action: "wrap", disabled: { reason: "Nothing to wrap up yet" } },
    { id: "b", label: "Settings", opens: "settings", disabled: { reason: "x".repeat(120) } },
  ]
  expect(presentStation(value, 0, () => ({ menu })).presentation?.menu).toEqual(menu)
})

test("a count and bounded notices stand as the author gave them", () => {
  const value = station()
  const notices = [
    { id: "held:THE-1", headline: "A worker is blocked on you", severity: "needs", opens: { sessionId: "s1" } },
    ...Array.from({ length: 49 }, (_, index) => ({ id: `n${index}`, headline: "x".repeat(120), severity: "info" })),
  ]
  const presented = presentStation(value, 0, () => ({ count: 0, notices }) as never).presentation
  expect(presented?.count).toBe(0)
  expect(presented?.notices).toEqual(notices as never)
})

test("navigation accepts an optional literal subtitle", () => {
  const value = station()
  const absent = presentStation(value, 0, () => ({ navigation: { label: "Items", rows: [{ id: "a", title: "A", target: { session: "s1" } }] } }))
  expect(absent.presentation?.navigation?.rows[0]?.subtitle).toBeUndefined()
  const literal = presentStation(value, 0, () => ({ navigation: { label: "Items", rows: [{ id: "a", title: "A", subtitle: "Authored detail", target: { session: "s1" } }] } }))
  expect(literal.presentation?.navigation?.rows[0]?.subtitle).toBe("Authored detail")
})

test("a transient view load failure retries on the next reading revision", async () => {
  let calls = 0
  const value = station({ updatedRevision: 1, view: { href: "/presentation-test/retry", fingerprint: "1" } })
  const fetch = async () => {
    if (++calls === 1) throw new Error("temporary failure")
    return 'export default function View() { return null }; export const present = () => ({subtitle:"recovered"})'
  }
  const hook = renderHook(({ value }) => usePresentedStations([value], fetch), { initialProps: { value } })
  await waitFor(() => expect(calls).toBe(1))
  hook.rerender({ value: { ...value, updatedRevision: 2 } })
  await waitFor(() => expect(hook.result.current[0]!.presentation?.subtitle).toBe("recovered"))
  expect(calls).toBe(2)
})
