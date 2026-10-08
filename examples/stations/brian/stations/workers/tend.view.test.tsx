
import { openMenu, setScreenWidth } from "../../testing/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "../../../../../packages/renderer/test-support/render"
import { useEffect, useState, type ComponentProps, type ReactNode } from "react"

import { IdsContext, askFollowThrough, sessionKey, TendViewProvider, type ConversationToolBodyProps, type DeskProps, type RegionProps, type RegionStage, type TendViewRuntime } from "tend/kit"
import { standKit } from "../../../../../packages/kit/test-support/render-on-clock"

import WorkersView, { Desk, present, conversation } from "./tend.view"
import type { WorkerRegion } from "./station"
import type { WorkerCard, WorkerSummary } from "./controller"
import { NO_FILES } from "./desk/worker-desk"
import { forgetPendingDraft, NEW_WORKER_DESK } from "./new-worker"
import type { DeskReveal } from "./lib/desk-types"

afterEach(() => { cleanup(); window.localStorage.clear() })

const openIdle = (view: ReturnType<typeof render>) => fireEvent.click(view.getByRole("button", { name: /^Idle/, expanded: false }))

const machine = "brian@dev.internal"
const AT = Date.parse("2026-10-02T12:00:00.000Z")

type Session = RegionProps<WorkerRegion, WorkerCard>["sessions"][number]
const session = (id: string, displayName: string, status: "idle" | "running" = "idle"): Session => ({
  id,
  callsign: `called-${id}`,
  displayName,
  alive: true,
  machine,
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  conversation: { program: "pi", status, revision: 1, epoch: 1, pendingRequests: 0 },
  createdAt: new Date(AT - 14 * 60_000).toISOString(),
})
const fix = session("w-fix", "Fix the wheel focus ring", "running")
const bare = session("w-bare", "Dragged in from elsewhere")

const worker = (slot: string, sessionId: string, goal: string, workspace: WorkerSummary["workspace"]): WorkerSummary => ({
  slot, workerId: slot, sessionId, role: "frontline", origin: { kind: "user" }, supervisor: null, root: slot, depth: 0, goal, state: "running", createdAt: fix.createdAt!, ...(workspace === undefined ? {} : { workspace }),
})
const cue: DeskReveal = {
  root: "worker:s-fix",
  path: "apps/dashboard/focus.tsx",
  range: { start: { line: 127, column: 0 }, end: { line: 130, column: 4 } },
  note: "this is the race",
  at: "2026-09-09T10:00:00Z",
  by: "agent",
}
const draw = (over: Partial<WorkerRegion> = {}): WorkerRegion => ({
  summary: { live: 2, resting: 0, returned: 0, pending: 0, failed: 0, departed: 0, archived: 0, migratedConversations: 0 },
  groups: [
    { head: { kind: "frontline", sessionId: fix.id, slot: "s-fix", goal: "Fix the wheel focus ring" }, members: [{ slot: "s-fix", sessionId: fix.id, role: "frontline", depth: 0, status: "running", goal: "Fix the wheel focus ring" }] },
    { head: { kind: "frontline", sessionId: bare.id, slot: "s-bare", goal: "Dragged in from elsewhere" }, members: [{ slot: "s-bare", sessionId: bare.id, role: "frontline", depth: 0, status: "running", goal: "Dragged in from elsewhere" }] },
  ],
  workers: [
    worker("s-fix", fix.id, "Fix the wheel focus ring", { mode: "isolated", cwd: "/home/example-user/tend/s-fix", repository: "tend", branch: "main" }),
    worker("s-bare", bare.id, "Dragged in from elsewhere", { mode: "foreign" }),
  ],
  ungrouped: [],
  cleanupFailures: [],
  files: { [fix.id]: { root: "worker:s-fix", label: "tend · main", lsp: { kind: "off", reason: "No tsserver in this clone." } } },
  reveal: { [fix.id]: cue },
  login: "brian",
  ...over,
})

const stageOf = (
  opened: Array<{ readonly key: string; readonly how: string | undefined }>,
  sessions: Array<{ readonly id: string; readonly how: string }>,
  key: string | null = null,
): RegionStage => ({
  key,
  open: (which, how) => opened.push({ key: which, how }),
  close: () => opened.push({ key: "(closed)", how: undefined }),
  openSession: (id, how) => sessions.push({ id, how }),
})

const runtime: TendViewRuntime = {
  station: { id: "workers", title: "Workers", updatedRevision: 0, draw: null, view: null, pendingVersion: null, sessions: [], frame: null } as unknown as TendViewRuntime["station"],
  titleId: "workers-title",
  now: AT,
}

function FakeConversation({ sessionId }: { readonly sessionId: string; readonly attach?: () => string | null }) {
  return <div data-conversation={sessionId} />
}
function ReplyConversation({ sessionId, onPrompt }: ComponentProps<DeskProps<WorkerRegion, WorkerCard>["Conversation"]>) {
	return <button onClick={() => void onPrompt?.({
		message: "The worker's branch is ready.",
		attachments: [{ type: "file", machine, id: "upload-one", name: "notes.txt", mimeType: "text/plain", sizeBytes: 12 }],
		delivery: "steer",
		invocationId: "composer-send-1",
	})}>Send worker reply · {sessionId}</button>
}
function FakeBoards({ address }: { readonly address: { readonly session: string } | { readonly station: string }; readonly boardId?: string }) {
  return <div data-boards={JSON.stringify(address)} />
}

const daemon = () => {
  const calls: Array<{ action: string; input: Record<string, unknown> }> = []
  const dispatch = async (action: string, input: object): Promise<object> => {
    calls.push({ action, input: input as Record<string, unknown> })
    if (action === "filesList") return { root: (input as { root: string }).root, path: (input as { path: string }).path, entries: [{ name: "a.ts", kind: "file" }], truncated: false, limit: 500 }
    if (action === "filesRead") return { revision: "abcdef1234", text: "const a = 1\n" }
    throw new Error(`No such action: ${action}`)
  }
  return { calls, dispatch, of: (action: string) => calls.filter((call) => call.action === action) }
}


test("a board shape's New worker starts a fresh draft with its link, and its words land in that draft's composer", async () => {
  const region = draw({ repositories: ["brian/tend"], defaultRepository: "brian/tend" })
  const opened: Array<{ readonly key: string; readonly how: string | undefined }> = []
  const calls: Array<{ action: string; input: object }> = []
  const dispatch = async (action: string, input: object) => { calls.push({ action, input }); return { slot: "shape-slot" } }
  let consumed = 0
  const mount = (people: Session[], intakeRequest?: { id: number; prefill: { prompt: string; link: { session: string; board: string; shape: string } } }) => <TendViewProvider runtime={{
    ...runtime, station: { ...runtime.station, draw: region, sessions: people }, consumeIntake: () => { consumed++ },
    ...(intakeRequest === undefined ? {} : { intakeRequest }),
  }}>
    <WorkersView draw={region} sessions={people} frame={null} dispatch={dispatch} stage={stageOf(opened, [])} />
  </TendViewProvider>
  const link = { session: "owner", board: "board-1", shape: "shape-1" }
  const view = render(<IdsContext.Provider value={() => "shape-owned-request"}>{mount([fix, bare], { id: 1, prefill: { prompt: "Look at this shape", link } })}</IdsContext.Provider>)
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(consumed).toBe(1)
  expect(calls[0]).toMatchObject({ action: "prestart", input: { link, requestId: "shape-owned-request" } })
  const standing = { ...session("w-shape", "worker:shape-slot · New worker"), unlisted: true as const }
  view.rerender(<IdsContext.Provider value={() => "shape-owned-request"}>{mount([fix, bare, standing])}</IdsContext.Provider>)
  await waitFor(() => expect(opened).toContainEqual({ key: sessionKey(standing.id), how: undefined }))
  expect(calls[1]).toEqual({ action: "holdDraftWords", input: { workerId: standing.id, words: "Look at this shape" } })
})

test("a board shape's New worker lets the draft that stood before it go once the new one's desk opens, so drafts never pile up", async () => {
  const region = draw({ repositories: ["brian/tend"], defaultRepository: "brian/tend" })
  const opened: Array<{ readonly key: string; readonly how: string | undefined }> = []
  const calls: Array<{ action: string; input: object }> = []
  const dispatch = async (action: string, input: object) => { calls.push({ action, input }); return { slot: "shape-slot" } }
  const earlier = { ...session("w-earlier", "worker:earlier-slot · New worker"), unlisted: true as const }
  const mount = (people: Session[], intakeRequest?: { id: number; prefill: { prompt: string; link: { session: string; board: string; shape: string } } }) => <TendViewProvider runtime={{
    ...runtime, station: { ...runtime.station, draw: region, sessions: people }, consumeIntake: () => {},
    ...(intakeRequest === undefined ? {} : { intakeRequest }),
  }}>
    <WorkersView draw={region} sessions={people} frame={null} dispatch={dispatch} stage={stageOf(opened, [])} />
  </TendViewProvider>
  const link = { session: "owner", board: "board-1", shape: "shape-1" }
  const view = render(mount([fix, earlier], { id: 1, prefill: { prompt: "Look at this shape", link } }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls.some((call) => call.action === "discardDraft")).toBe(false)
  const standing = { ...session("w-shape", "worker:shape-slot · New worker"), unlisted: true as const }
  view.rerender(mount([fix, earlier, standing]))
  await waitFor(() => expect(opened).toContainEqual({ key: sessionKey(standing.id), how: undefined }))
  expect(calls.filter((call) => call.action === "discardDraft")).toEqual([{ action: "discardDraft", input: { slot: "earlier-slot" } }])
})


const settingsStage = (
  values: Readonly<Record<string, unknown>>,
  configure: (next: Readonly<Record<string, unknown>>) => void = () => {},
  fix: () => void = () => {},
): RegionStage => ({
  ...stageOf([], []),
  settings: {
    schema: {
      machine: { kind: "machine", title: "Where workers run" },
      login: { kind: "text", title: "GitHub login" },
      repositories: { kind: "list", title: "Repositories" },
    },
    values,
    file: "/Users/sample/.config/tend/stations/workers/settings.json",
    machines: ["local", "dev-brian"],
    configure: async (next) => {
      configure(next)
    },
    fix: async () => {
      fix()
    },
  },
})

describe("a station's own setup", () => {
  test("with no repositories the page leaves conversation-only Workers available and keeps setup folded", () => {
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={draw()} sessions={[fix, bare]} frame={null} dispatch={daemon().dispatch} stage={settingsStage({ machine: "local", login: "", repositories: [] })} />
      </TendViewProvider>,
    )
    expect(view.queryByText("Add a repository and your GitHub login to delegate.")).toBeNull()
    expect(view.queryByRole("dialog", { name: "Configure Workers" })).toBeNull()
    expect(view.getByText("Fix the wheel focus ring")).toBeDefined()
  })

  test("with repositories and a login the surface folds to a Configure press that opens the same sheet", () => {
    const titleActions = document.createElement("span")
    document.body.append(titleActions)
    const view = render(
      <TendViewProvider runtime={{ ...runtime, titleActions }}>
        <WorkersView draw={draw()} sessions={[fix, bare]} frame={null} dispatch={daemon().dispatch} stage={settingsStage({ machine: "local", login: "example", repositories: ["example-org/monorepo"] })} />
      </TendViewProvider>,
    )
    expect(view.queryByText("Add a repository and your GitHub login to delegate.")).toBeNull()
    expect(view.queryByRole("dialog", { name: "Configure Workers" })).toBeNull()
    fireEvent.click(within(titleActions).getByRole("button", { name: "Configure" }))
    expect(view.getByRole("dialog", { name: "Configure Workers" })).toBeDefined()
    titleActions.remove()
  })

  test("the Lead Worker stands in its own slot atop the page, never among the Workers, and Open opens it beside", async () => {
    const calls: { action: string; input: unknown }[] = []
    const opened: [string, string][] = []
    const leadSession = { ...bare, id: "sess-lead", callsign: "called-lead", displayName: "Lead Worker", refs: [{ kind: "workers-lead", id: "lead" }] }
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={draw()} sessions={[fix, bare, leadSession]} frame={null} dispatch={async (action, input) => { calls.push({ action, input }); return { sessionId: "sess-lead" } }} stage={{ ...settingsStage({ machine: "local", login: "example", repositories: ["example-org/monorepo"] }), openSession: (id, how) => opened.push([id, how]) }} />
      </TendViewProvider>,
    )
    const slot = within(view.container.querySelector("[data-lead-slot]") as HTMLElement)
    expect(slot.getByText("Lead Worker")).toBeDefined()
    expect(view.getAllByText("Lead Worker")).toHaveLength(1)
    fireEvent.click(slot.getByRole("button", { name: "Open" }))
    await waitFor(() => expect(opened).toEqual([["sess-lead", "beside"]]))
    expect(calls).toEqual([{ action: "lead", input: {} }])
  })

  test("Save calls the stage's configure with the answers the fields hold", async () => {
    const saved: Readonly<Record<string, unknown>>[] = []
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={draw()} sessions={[fix, bare]} frame={null} dispatch={daemon().dispatch} stage={settingsStage({ machine: "local", login: "", repositories: ["org/repo"] }, (next) => saved.push(next))} />
      </TendViewProvider>,
    )
    const sheet = view.getByRole("dialog", { name: "Configure Workers" })
    fireEvent.input(within(sheet).getByLabelText("GitHub login"), { target: { value: "me" } })
    fireEvent.click(within(sheet).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(saved).toEqual([{ machine: "local", login: "me", repositories: ["org/repo"] }]))
  })

  test("Fix hands the refusal to an agent through the stage", () => {
    let fixes = 0
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={draw()} sessions={[fix, bare]} frame={null} dispatch={daemon().dispatch} stage={settingsStage({ machine: "local", login: "", repositories: ["org/repo"] }, () => {}, () => { fixes += 1 })} />
      </TendViewProvider>,
    )
    fireEvent.click(view.getByRole("button", { name: "Fix with an agent" }))
    expect(fixes).toBe(1)
  })
})

describe("the Workers page", () => {
  test("a row has one destination, the Worker's desk, in three placements; no verb says 'pair'; the cued Worker wears the cue as a chip and the other does not", () => {
    const opened: Array<{ key: string; how: string | undefined }> = []
    const sessions: Array<{ id: string; how: string }> = []
    const d = daemon()
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={draw()} sessions={[fix, bare]} frame={null} dispatch={d.dispatch} stage={stageOf(opened, sessions)} />
      </TendViewProvider>,
    )
    openIdle(view)
    const fixRow = view.getByText("Fix the wheel focus ring").closest("[role=button]") as HTMLElement
    expect(within(fixRow).getByText("reveal · focus.tsx · lines 127–130")).toBeDefined()
    expect(within(fixRow).getByText("tend")).toBeDefined()
    const bareRow = view.getByText("Dragged in from elsewhere").closest("[role=button]") as HTMLElement
    expect(within(bareRow).queryByText(/^reveal · /)).toBeNull()
    expect(within(fixRow).queryByRole("button", { name: "Pair" })).toBeNull()

    fireEvent.click(fixRow)
    expect(opened).toEqual([{ key: sessionKey(fix.id), how: "replace" }])

    fireEvent.click(within(fixRow).getByRole("button", { name: "Open beside" }))
    fireEvent.click(fixRow, { metaKey: true })
    expect(opened).toEqual([
      { key: sessionKey(fix.id), how: "replace" },
      { key: sessionKey(fix.id), how: "beside" },
      { key: sessionKey(fix.id), how: "tab" },
    ])
    expect(sessions).toEqual([])
    expect(d.calls).toEqual([])
  })

  test("tiers by attention — Needs you · Running · Idle, folded — Archive all N on Idle archives each of its slots in its order, done before quiet", async () => {
    const hours = (count: number) => new Date(AT - count * 3_600_000).toISOString()
    const asks: Session = { ...session("w-asks", "Which schema?"), conversation: { program: "pi", status: "waiting", revision: 1, epoch: 1, pendingRequests: 1, question: "Which schema should the migration target?" } as Session["conversation"], lastActiveAt: hours(1) }
    const runs: Session = { ...session("w-runs", "Upgrade Bun", "running"), lastActiveAt: hours(1) }
    const done: Session = { ...session("w-done", "Inspect the trace"), lastActiveAt: hours(13) }
    const idleA: Session = { ...session("w-idle-a", "Old brief A"), lastActiveAt: hours(24 * 6) }
    const idleB: Session = { ...session("w-idle-b", "Old brief B"), lastActiveAt: hours(24 * 8) }
    const all = [asks, runs, idleB, done, idleA]
    const workers = all.map((each) => worker(`s-${each.id}`, each.id, each.displayName, { mode: "isolated", cwd: `/clones/${each.id}`, repository: "tend", branch: "feature/brian/the-4932-review-bot" }))
    const region = draw({
      groups: all.map((each) => ({ head: { kind: "frontline", sessionId: each.id, slot: `s-${each.id}`, goal: each.displayName }, members: [{ slot: `s-${each.id}`, sessionId: each.id, role: "frontline", depth: 0, status: "running", goal: each.displayName }] })),
      workers,
      files: {},
      reveal: {},
    })
    const d = daemon()
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={region} sessions={all} frame={null} dispatch={async (action, input) => (action === "archive" ? (d.calls.push({ action, input: input as Record<string, unknown> }), {}) : d.dispatch(action, input))} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    expect(view.getAllByRole("button", { expanded: true }).map((plate) => plate.textContent)).toEqual(["Needs you1", "Running1"])
    expect(view.getAllByRole("button", { expanded: false }).map((plate) => plate.textContent)).toEqual(["Idle3"])
    expect(view.queryByText("Inspect the trace")).toBeNull()
    const asksRow = view.getByText("Which schema?").closest("[role=button]") as HTMLElement
    expect(within(asksRow).getByText("Which schema should the migration target?")).toBeDefined()
    expect(within(asksRow).getByText("the-4932-review-bot")).toBeDefined()
    openIdle(view)
    expect(view.getAllByText(/^(Inspect the trace|Old brief [AB])$/).map((name) => name.textContent)).toEqual(["Inspect the trace", "Old brief A", "Old brief B"])
    const doneRow = view.getByText("Inspect the trace").closest("[role=button]") as HTMLElement
    expect(within(doneRow).queryByRole("button", { name: "Archive" })).toBeNull()
    expect(within(doneRow).queryByRole("button", { name: "Rename" })).toBeNull()
    expect(within(doneRow).getByRole("button", { name: "Open beside" }).closest(".opacity-0")).toBeNull()
    const runsRow = view.getByText("Upgrade Bun").closest("[role=button]") as HTMLElement
    expect(within(runsRow).queryByRole("button", { name: "Archive" })).toBeNull()
    for (const each of [asksRow, runsRow, doneRow]) {
      const more = within(each).getByRole("button", { name: "More" })
      expect(more.closest(".opacity-0")).toBeNull()
      expect(more.className.split(" ")).toContain("text-faint")
      expect(each.className).toContain("grid-cols-[14px_minmax(0,1fr)_40px]")
      expect((each.children[2] as HTMLElement).className).toContain("tabular-nums")
      expect(each.children[1]!.contains(more)).toBe(true)
    }
    expect(view.getAllByRole("button", { name: /^Archive all/ }).map((verb) => [verb.getAttribute("aria-label"), verb.textContent])).toEqual([["Archive all 3", ""]])
    fireEvent.click(view.getByRole("button", { name: "Archive all 3" }))
    await waitFor(() => expect(d.of("archive").map((call) => `${call.input.by}:${call.input.id}`)).toEqual(["slot:s-w-done", "slot:s-w-idle-a", "slot:s-w-idle-b"]))
  })

  test("a tier's fold is the person's, kept for the station across a remount: a folded Running stays folded and an opened Idle stays open; with nothing kept Idle stands folded and the rest open", () => {
    const asks: Session = { ...session("w-asks", "Which schema?"), conversation: { program: "pi", status: "waiting", revision: 1, epoch: 1, pendingRequests: 1, question: "Which schema?" } as Session["conversation"] }
    const runs = session("w-runs", "Upgrade Bun", "running")
    const idle = { ...session("w-idle", "Old brief"), lastActiveAt: new Date(AT - 24 * 6 * 3_600_000).toISOString() }
    const all = [asks, runs, idle]
    const region = draw({
      groups: all.map((each) => ({ head: { kind: "frontline", sessionId: each.id, slot: `s-${each.id}`, goal: each.displayName }, members: [{ slot: `s-${each.id}`, sessionId: each.id, role: "frontline", depth: 0, status: "running", goal: each.displayName }] })),
      workers: all.map((each) => worker(`s-${each.id}`, each.id, each.displayName, { mode: "conversation" })),
      files: {},
      reveal: {},
    })
    const mount = () => render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={region} sessions={all} frame={null} dispatch={daemon().dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    const openTiers = (view: ReturnType<typeof render>) => view.getAllByRole("button", { expanded: true }).map((plate) => plate.textContent)
    const foldedTiers = (view: ReturnType<typeof render>) => view.getAllByRole("button", { expanded: false }).map((plate) => plate.textContent)
    const first = mount()
    expect(openTiers(first)).toEqual(["Needs you1", "Running1"])
    expect(foldedTiers(first)).toEqual(["Idle1"])
    fireEvent.click(first.getByRole("button", { name: /^Running/, expanded: true }))
    openIdle(first)
    first.unmount()
    const again = mount()
    expect(openTiers(again)).toEqual(["Needs you1", "Idle1"])
    expect(foldedTiers(again)).toEqual(["Running1"])
    expect(again.queryByText("Upgrade Bun")).toBeNull()
    expect(again.getByText("Old brief")).toBeDefined()
  })

  test("inside a tier, two Workers of one project stand under its name; a Worker alone in its project wears the name as its first chip; one with no project wears neither", () => {
    const names = ["Shared inbox lib", "Workers adopt inbox", "Namer prompt", "Bump bun"]
    const all = names.map((name, at) => session(`w-${at}`, name, "running"))
    const inbox = { id: "p-inbox", name: "Inbox" }
    const namer = { id: "p-namer", name: "Namer" }
    const region = draw({
      groups: all.map((each) => ({ head: { kind: "frontline", sessionId: each.id, slot: `s-${each.id}`, goal: each.displayName }, members: [{ slot: `s-${each.id}`, sessionId: each.id, role: "frontline", depth: 0, status: "running", goal: each.displayName }] })),
      workers: all.map((each) => worker(`s-${each.id}`, each.id, each.displayName, { mode: "conversation" })),
      files: {},
      reveal: {},
      filed: { "s-w-0": { ticket: "THE-1", project: inbox }, "s-w-1": { ticket: "THE-2", project: inbox }, "s-w-2": { ticket: "THE-3", project: namer } },
      projects: [namer, inbox],
    })
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={region} sessions={all} frame={null} dispatch={daemon().dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    const rowOf = (name: string) => view.getByText(name).closest("[role=button]") as HTMLElement
    expect(view.getAllByText(new RegExp(`^(${names.join("|")})$`)).map((name) => name.textContent)).toEqual(["Namer prompt", "Shared inbox lib", "Workers adopt inbox", "Bump bun"])
    const cell = view.container.querySelector("[data-project='p-inbox']") as HTMLElement
    expect(within(cell).getByText("Inbox")).toBeDefined()
    expect([rowOf("Shared inbox lib"), rowOf("Workers adopt inbox")].every((row) => cell.contains(row))).toBe(true)
    expect(within(rowOf("Shared inbox lib")).queryByText("Inbox")).toBeNull()
    expect(within(rowOf("Namer prompt")).getByText("Namer")).toBeDefined()
    expect(view.container.querySelector("[data-project='p-namer']")).toBeNull()
    expect(within(rowOf("Bump bun")).queryByText(/^(Inbox|Namer)$/)).toBeNull()
  })

  test("a project's header folds its Workers away yet keeps its count and its tier's dot; the fold is the person's, kept for the station across a remount; pressed again the Workers come back", () => {
    const names = ["Shared inbox lib", "Workers adopt inbox", "Bump bun"]
    const all = names.map((name, at) => session(`w-${at}`, name, "running"))
    const inbox = { id: "p-inbox", name: "Inbox" }
    const region = draw({
      groups: all.map((each) => ({ head: { kind: "frontline", sessionId: each.id, slot: `s-${each.id}`, goal: each.displayName }, members: [{ slot: `s-${each.id}`, sessionId: each.id, role: "frontline", depth: 0, status: "running", goal: each.displayName }] })),
      workers: all.map((each) => worker(`s-${each.id}`, each.id, each.displayName, { mode: "conversation" })),
      files: {},
      reveal: {},
      filed: { "s-w-0": { ticket: "THE-1", project: inbox }, "s-w-1": { ticket: "THE-2", project: inbox } },
      projects: [inbox],
    })
    const mount = () => render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={region} sessions={all} frame={null} dispatch={daemon().dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    const shown = (view: ReturnType<typeof render>) => view.queryAllByText(new RegExp(`^(${names.join("|")})$`)).map((name) => name.textContent)
    const fold = (view: ReturnType<typeof render>) => within(view.container.querySelector("[data-project='p-inbox']") as HTMLElement).getByRole("button", { name: /Inbox/ })
    const first = mount()
    expect(fold(first).getAttribute("aria-expanded")).toBe("true")
    fireEvent.click(fold(first))
    expect(fold(first).getAttribute("aria-expanded")).toBe("false")
    expect(shown(first)).toEqual(["Bump bun"])
    expect(fold(first).textContent).toBe("Inbox2")
    expect(fold(first).querySelector("[data-state]")?.getAttribute("data-state")).toBe("working")
    first.unmount()
    const again = mount()
    expect(fold(again).getAttribute("aria-expanded")).toBe("false")
    expect(shown(again)).toEqual(["Bump bun"])
    fireEvent.click(fold(again))
    expect(shown(again)).toEqual(["Shared inbox lib", "Workers adopt inbox", "Bump bun"])
  })

  test("a shift range across a folded project group selects and archives only the Workers in view, never the ones folded away", async () => {
    const names = ["Alpha", "Bravo", "Charlie", "Delta"]
    const all = names.map((name) => session(`w-${name.toLowerCase()}`, name, "running"))
    const namer = { id: "p-namer", name: "Namer" }
    const inbox = { id: "p-inbox", name: "Inbox" }
    const region = draw({
      groups: all.map((each) => ({ head: { kind: "frontline", sessionId: each.id, slot: `s-${each.id}`, goal: each.displayName }, members: [{ slot: `s-${each.id}`, sessionId: each.id, role: "frontline", depth: 0, status: "running", goal: each.displayName }] })),
      workers: all.map((each) => worker(`s-${each.id}`, each.id, each.displayName, { mode: "isolated", cwd: `/clones/${each.id}`, repository: "tend", branch: "main" })),
      files: {},
      reveal: {},
      filed: { "s-w-alpha": { ticket: "THE-1", project: namer }, "s-w-bravo": { ticket: "THE-2", project: inbox }, "s-w-charlie": { ticket: "THE-3", project: inbox } },
      projects: [namer, inbox],
    })
    const d = daemon()
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={region} sessions={all} frame={null} dispatch={async (action, input) => (action === "archive" ? (d.calls.push({ action, input: input as Record<string, unknown> }), {}) : d.dispatch(action, input))} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    const rowOf = (name: string) => view.getByText(name).closest("[role=button]") as HTMLElement
    expect(view.getAllByText(/^(Alpha|Bravo|Charlie|Delta)$/).map((name) => name.textContent)).toEqual(names)
    fireEvent.click(within(view.container.querySelector("[data-project='p-inbox']") as HTMLElement).getByRole("button", { name: /Inbox/ }))
    expect(view.queryByText("Bravo")).toBeNull()
    act(() => rowOf("Alpha").focus())
    fireEvent.mouseDown(rowOf("Delta"), { shiftKey: true })
    fireEvent.click(rowOf("Delta"), { shiftKey: true })
    const strip = view.getByRole("toolbar", { name: "Selection" })
    expect(within(strip).getByText("2 selected")).toBeDefined()
    fireEvent.click(within(strip).getByRole("button", { name: "Archive" }))
    await waitFor(() => expect(d.of("archive").map((call) => `${call.input.by}:${call.input.id}`)).toEqual(["slot:s-w-alpha", "slot:s-w-delta"]))
  })

  test("a background child's ask files its parent under Needs you with the count; Answer stands on the asking row without hover and opens its desk", () => {
    const hours = (count: number) => new Date(AT - count * 3_600_000).toISOString()
    const parent: Session = { ...session("w-parent", "Extract sprint grooming"), lastActiveAt: hours(2) }
    const asks: Session = { ...session("w-child", "deadline worker"), conversation: { program: "pi", status: "waiting", revision: 1, epoch: 1, pendingRequests: 1, question: "Which deadline counts?" } as Session["conversation"], lastActiveAt: hours(1) }
    const quiet: Session = { ...session("w-quiet", "spike worker"), lastActiveAt: hours(1) }
    const head = worker("s-parent", parent.id, parent.displayName, { mode: "isolated", cwd: "/clones/parent", repository: "tend", branch: "main" })
    const inside = [asks, quiet].map((each): WorkerSummary => ({ ...worker(`s-${each.id}`, each.id, each.displayName, { mode: "isolated", cwd: `/clones/${each.id}`, repository: "tend", branch: "main" }), role: "background", supervisor: parent.id, root: "s-parent", depth: 1 }))
    const region = draw({
      groups: [{ head: { kind: "frontline", sessionId: parent.id, slot: "s-parent", goal: parent.displayName }, members: [head, ...inside].map((each) => ({ slot: each.slot, sessionId: each.sessionId, role: each.role, depth: each.depth, status: each.state, goal: each.goal })) }],
      workers: [head, ...inside],
      files: {},
      reveal: {},
    })
    const opened: Array<{ readonly key: string; readonly how: string | undefined }> = []
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={region} sessions={[parent, asks, quiet]} frame={null} dispatch={daemon().dispatch} stage={stageOf(opened, [])} />
      </TendViewProvider>,
    )
    expect(view.getAllByRole("button", { expanded: true }).filter((button) => button.textContent?.startsWith("Needs you")).map((plate) => plate.textContent)).toEqual(["Needs you1"])
    const parentRow = view.getByText("Extract sprint grooming").closest("[role=button]") as HTMLElement
    expect(within(parentRow).getByText("needs you · 1 of 2")).toBeDefined()
    expect(within(parentRow).queryByRole("button", { name: "Answer" })).toBeNull()
    const childRow = view.getByText("deadline worker").closest("[role=button]") as HTMLElement
    const answer = within(childRow).getByRole("button", { name: "Answer" })
    expect(answer.closest(".opacity-0")).toBeNull()
    expect(childRow.className.split(" ")).not.toContain("bg-hover")
    expect(within(childRow).queryByRole("button", { name: "Rename" })).toBeNull()
    expect(within(childRow).getByRole("button", { name: "More" }).closest(".opacity-0")).toBeNull()
    fireEvent.click(answer)
    expect(opened).toEqual([{ key: sessionKey(asks.id), how: "replace" }])
    const quietRow = view.getByText("spike worker").closest("[role=button]") as HTMLElement
    expect(within(quietRow).queryByRole("button", { name: "Answer" })).toBeNull()
  })

  test("right-click on a row opens the session menu at the pointer instead of WebKit's own, and the row's words carry their tooltips unselectable", () => {
    const menus: Array<{ id: string; at: { x: number; y: number } }> = []
    const stage: RegionStage = { ...stageOf([], []), sessionMenu: (id, at) => menus.push({ id, at }) }
    const workers = [worker("s-fix", fix.id, "Fix the wheel focus ring", { mode: "isolated", cwd: "/clones/fix", repository: "tend", branch: "feature/brian/the-4932-review-bot" })]
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={draw({ workers })} sessions={[fix]} frame={null} dispatch={daemon().dispatch} stage={stage} />
      </TendViewProvider>,
    )
    const row = view.getByText("Fix the wheel focus ring").closest("[role=button]") as HTMLElement
    expect(fireEvent.contextMenu(row, { clientX: 240, clientY: 96 })).toBe(false)
    expect(menus).toEqual([{ id: fix.id, at: { x: 240, y: 96 } }])
    expect(row.className.split(" ")).toContain("select-none")
    expect(view.getByText("Fix the wheel focus ring").getAttribute("title")).toBe("Fix the wheel focus ring")
    expect(view.getByText("the-4932-review-bot").getAttribute("title")).toBe("feature/brian/the-4932-review-bot")
  })

  test("a Worker's monitors fold into one chip that names each in its title, worded only when one alerts", () => {
    const monitor = (id: string, name: string, status: "ok" | "alert") => ({ id, name, description: "", enabled: true, status, summary: null, at: null, runs: 3 })
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={draw({ monitors: { [fix.id]: [monitor("m-ci", "ci", "ok"), monitor("m-lint", "lint", "alert"), monitor("m-deploy", "deploy", "ok")] } })} sessions={[fix, bare]} frame={null} dispatch={daemon().dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    const fixRow = view.getByText("Fix the wheel focus ring").closest("[role=button]") as HTMLElement
    const chip = within(fixRow).getByText("1 of 3 alert")
    expect(chip.getAttribute("title")).toBe("ci · ok\nlint · alert\ndeploy · ok")
    expect(chip.getAttribute("data-tone")).toBe("amber")
    expect(within(fixRow).queryByText(/^monitor · /)).toBeNull()
    expect(within(fixRow).queryByText("lint")).toBeNull()
  })

  test("the branch chip drops Brian's own login and caps, the title and the By branch plate keep the whole branch", () => {
    const branch = "brian/the-4932-rework-the-pr-reason-lines-and-such"
    const workers = [worker("s-fix", fix.id, "Fix the wheel focus ring", { mode: "isolated", cwd: "/clones/fix", repository: "tend", branch })]
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={draw({ workers, folders: { folders: [], filed: {}, sort: {}, grouping: "branch" } })} sessions={[fix]} frame={null} dispatch={daemon().dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    const chip = view.getByText("the-4932-rework-the-pr-…")
    expect(chip.getAttribute("title")).toBe(branch)
    expect(view.getByRole("button", { expanded: true }).textContent).toBe(`${branch}1`)
  })

  test("Clear on a lost launch and Clear failed (N) in the header carry a glyph and archive the slot", async () => {
    const lost: WorkerSummary = { ...worker("s-lost", "w-lost", "Port the guards", undefined), sessionId: null, state: "failed", failure: { at: fix.createdAt!, message: "spawn refused" } }
    const region = draw({
      groups: [{ head: { kind: "frontline", sessionId: null, slot: "s-lost", goal: "Port the guards" }, members: [{ slot: "s-lost", sessionId: null, role: "frontline", depth: 0, status: "failed", goal: "Port the guards" }] }],
      workers: [lost],
      files: {},
      reveal: {},
    })
    const d = daemon()
    const titleActions = document.createElement("span")
    document.body.append(titleActions)
    const view = render(
      <TendViewProvider runtime={{ ...runtime, titleActions }}>
        <WorkersView draw={region} sessions={[]} frame={null} dispatch={async (action, input) => (action === "archive" ? (d.calls.push({ action, input: input as Record<string, unknown> }), {}) : d.dispatch(action, input))} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    const clearFailed = within(titleActions).getByRole("button", { name: "Clear failed (1)" })
    expect(clearFailed.querySelector("svg")).not.toBeNull()
    const clear = view.getByRole("button", { name: "Clear" })
    expect(clear.querySelector("svg")).not.toBeNull()
    fireEvent.click(clearFailed)
    await waitFor(() => expect(d.of("archive").map((call) => `${call.input.by}:${call.input.id}`)).toEqual(["slot:s-lost"]))
    expect(view.queryByRole("button", { name: "Clear" })).toBeNull()
    titleActions.remove()
  })

  test("Clear takes the row off the page at once and puts it back with the refusal", async () => {
    const lost: WorkerSummary = { ...worker("s-lost", "w-lost", "Port the guards", undefined), sessionId: null, state: "failed", failure: { at: fix.createdAt!, message: "spawn refused" } }
    const region = draw({
      groups: [{ head: { kind: "frontline", sessionId: null, slot: "s-lost", goal: "Port the guards" }, members: [{ slot: "s-lost", sessionId: null, role: "frontline", depth: 0, status: "failed", goal: "Port the guards" }] }],
      workers: [lost],
      files: {},
      reveal: {},
    })
    const answer = Promise.withResolvers<object>()
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={region} sessions={[]} frame={null} dispatch={(action, input) => (action === "archive" ? answer.promise : daemon().dispatch(action, input))} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    fireEvent.click(view.getByRole("button", { name: "Clear" }))
    expect(view.queryByText("Port the guards")).toBeNull()
    await act(async () => answer.reject(new Error("The clone is still in use.")))
    expect(view.getByText("Port the guards")).toBeDefined()
    expect(view.getByText("The clone is still in use.")).toBeDefined()
  })

  test("archiving a Worker takes it and its sub-Workers off every surface at the press, and a refusal brings them back with the reason", async () => {
    const hours = (count: number) => new Date(AT - count * 3_600_000).toISOString()
    const lead: Session = { ...session("w-lead", "Ship the importer"), lastActiveAt: hours(13) }
    const subs = ["w-sub-a", "w-sub-b", "w-sub-c"].map((id) => ({ ...session(id, `Sub ${id}`), lastActiveAt: hours(12) }))
    const head = worker("s-lead", lead.id, lead.displayName, { mode: "conversation" })
    const inside = subs.map((each): WorkerSummary => ({ ...worker(`s-${each.id}`, each.id, each.displayName, { mode: "conversation" }), role: "background", supervisor: lead.id, root: "s-lead", depth: 1, state: "returned" }))
    const region = draw({
      groups: [{ head: { kind: "frontline", sessionId: lead.id, slot: "s-lead", goal: lead.displayName }, members: [head, ...inside].map((each) => ({ slot: each.slot, sessionId: each.sessionId, role: each.role, depth: each.depth, status: each.state, goal: each.goal })) }],
      workers: [{ ...head, state: "resting" }, ...inside],
      files: {},
      reveal: {},
    })
    const leaving: Array<{ sessionIds: readonly string[]; answer: Promise<unknown> }> = []
    const affordances = { archiving: (sessionIds: readonly string[], answer: Promise<unknown>) => { leaving.push({ sessionIds, answer }) } } as unknown as NonNullable<TendViewRuntime["affordances"]>
    const answer = Promise.withResolvers<object>()
    const view = render(
      <TendViewProvider runtime={{ ...runtime, affordances }}>
        <WorkersView draw={region} sessions={[lead, ...subs]} frame={null} dispatch={(action, input) => (action === "archive" ? answer.promise : daemon().dispatch(action, input))} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    openIdle(view)
    expect(view.getByText("Ship the importer")).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Archive all 1" }))
    expect(view.queryByText("Ship the importer")).toBeNull()
    for (const each of subs) expect(view.queryByText(each.displayName)).toBeNull()
    expect(leaving.map((each) => each.sessionIds)).toEqual([[lead.id]])

    await act(async () => answer.reject(new Error("The clone holds unpushed work.")))
    await expect(leaving[0]!.answer).rejects.toThrow("The clone holds unpushed work.")
    expect(view.getByText("Ship the importer")).toBeDefined()
    expect(view.getByText("The clone holds unpushed work.")).toBeDefined()
  })

  test("shift-click selects a range from the focused row, the strip's Archive archives each slot, ⇧↓ extends, Esc clears", async () => {
    const hours = (count: number) => new Date(AT - count * 3_600_000).toISOString()
    const names = ["Alpha", "Bravo", "Charlie", "Delta"]
    const all = names.map((name) => ({ ...session(`w-${name.toLowerCase()}`, name), lastActiveAt: hours(24 * 6) }))
    const workers = all.map((each) => worker(`s-${each.id}`, each.id, each.displayName, { mode: "isolated", cwd: `/clones/${each.id}`, repository: "tend", branch: "main" }))
    const region = draw({
      groups: all.map((each) => ({ head: { kind: "frontline", sessionId: each.id, slot: `s-${each.id}`, goal: each.displayName }, members: [{ slot: `s-${each.id}`, sessionId: each.id, role: "frontline", depth: 0, status: "running", goal: each.displayName }] })),
      workers,
      files: {},
      reveal: {},
    })
    const d = daemon()
    const focusedRows: Array<string | null> = []
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={region} sessions={all} frame={null} dispatch={async (action, input) => (action === "archive" ? (d.calls.push({ action, input: input as Record<string, unknown> }), {}) : d.dispatch(action, input))} stage={{ ...stageOf([], []), focusRow: (id) => focusedRows.push(id) }} />
      </TendViewProvider>,
    )
    openIdle(view)
    const rowOf = (name: string) => view.getByText(name).closest("[role=button]") as HTMLElement
    expect(view.queryByRole("toolbar", { name: "Selection" })).toBeNull()
    act(() => rowOf("Alpha").focus())
    expect(focusedRows).toEqual([all[0]!.id])
    fireEvent.mouseDown(rowOf("Charlie"), { shiftKey: true })
    fireEvent.click(rowOf("Charlie"), { shiftKey: true })
    const strip = view.getByRole("toolbar", { name: "Selection" })
    expect(within(strip).getByText("3 selected")).toBeDefined()
    expect(names.map((name) => rowOf(name).hasAttribute("data-selected"))).toEqual([true, true, true, false])
    expect(document.activeElement).toBe(rowOf("Charlie"))
    fireEvent.keyDown(rowOf("Charlie"), { key: "ArrowDown", shiftKey: true })
    expect(document.activeElement).toBe(rowOf("Delta"))
    expect(within(strip).getByText("4 selected")).toBeDefined()
    expect(names.map((name) => rowOf(name).hasAttribute("data-selected"))).toEqual([true, true, true, true])
    fireEvent.keyDown(rowOf("Delta"), { key: "Escape" })
    expect(view.queryByRole("toolbar", { name: "Selection" })).toBeNull()
    expect(names.some((name) => rowOf(name).hasAttribute("data-selected"))).toBe(false)
    act(() => rowOf("Delta").blur())
    fireEvent.click(rowOf("Delta"), { shiftKey: true })
    expect(within(view.getByRole("toolbar", { name: "Selection" })).getByText("1 selected")).toBeDefined()
    fireEvent.mouseDown(rowOf("Bravo"), { shiftKey: true })
    fireEvent.click(rowOf("Bravo"), { shiftKey: true })
    expect(within(view.getByRole("toolbar", { name: "Selection" })).getByText("3 selected")).toBeDefined()
    expect(document.activeElement).toBe(rowOf("Bravo"))
    fireEvent.keyDown(rowOf("Bravo"), { key: "Escape" })
    expect(view.queryByRole("toolbar", { name: "Selection" })).toBeNull()
    fireEvent.mouseDown(rowOf("Alpha"), { shiftKey: true })
    fireEvent.click(rowOf("Alpha"), { shiftKey: true })
    expect(within(view.getByRole("toolbar", { name: "Selection" })).getByText("2 selected")).toBeDefined()
    fireEvent.click(within(view.getByRole("toolbar", { name: "Selection" })).getByRole("button", { name: "Archive" }))
    await waitFor(() => expect(d.of("archive").map((call) => `${call.input.by}:${call.input.id}`)).toEqual(["slot:s-w-alpha", "slot:s-w-bravo"]))
    expect(view.queryByRole("toolbar", { name: "Selection" })).toBeNull()
    let reachedWindow = 0
    const count = () => reachedWindow++
    window.addEventListener("keydown", count)
    act(() => rowOf("Charlie").focus())
    fireEvent.mouseDown(rowOf("Delta"), { shiftKey: true })
    fireEvent.click(rowOf("Delta"), { shiftKey: true })
    fireEvent.keyDown(rowOf("Delta"), { key: "Backspace" })
    await waitFor(() => expect(d.of("archive").map((call) => `${call.input.by}:${call.input.id}`)).toEqual(["slot:s-w-alpha", "slot:s-w-bravo", "slot:s-w-charlie", "slot:s-w-delta"]))
    expect(reachedWindow).toBe(0)
    window.removeEventListener("keydown", count)
  })

})


describe("the presentation", () => {
  test("titles each Worker's desk with the Worker's own name and targets that desk, so a desk tab never prints the session id and the sidebar lands on the desk; the quiet Worker is left to ⌘K", () => {
    const presented = present({ draw: draw(), sessions: [fix, bare], now: 0 })
    expect(presented.navigation?.label).toBe("Workers")
    const rows = presented.navigation?.rows ?? []
    expect(rows.map((row) => [row.id, row.title, row.target])).toEqual([
      [fix.id, "Fix the wheel focus ring", { desk: sessionKey(fix.id) }],
    ])
    expect(presented.search?.[0]?.rows.map((row) => [row.id, row.title, row.target])).toEqual([
      [fix.id, "Fix the wheel focus ring", { desk: sessionKey(fix.id) }],
      [bare.id, "Dragged in from elsewhere", { desk: sessionKey(bare.id) }],
    ])
    for (const row of rows) {
      expect(row.title).not.toBe(row.id)
      expect("session" in row.target).toBe(false)
    }
  })
})


const deskProps = (staged: string, d: ReturnType<typeof daemon>, opened: Array<{ key: string; how: string | undefined }> = []): DeskProps<WorkerRegion, WorkerCard> => ({
  draw: draw(),
  sessions: [fix, bare],
  frame: null,
  dispatch: d.dispatch,
  stage: stageOf(opened, [], staged),
  staged,
  Conversation: FakeConversation,
  Boards: FakeBoards,
})

const rememberingFiles = (props: DeskProps<WorkerRegion, WorkerCard>): DeskProps<WorkerRegion, WorkerCard> => ({
  ...props,
  sessions: props.sessions.map((session) => ({
    ...session,
    desk: JSON.stringify({ v: 1, opened: ["files", "chat"], sizes: { files: 6, chat: 3 }, tucked: [] }),
  })),
})


function HeadConversation({ sessionId, head }: { readonly sessionId: string; readonly head?: ReactNode; readonly attach?: () => string | null }) {
  return <div data-conversation={sessionId}>{head}</div>
}

describe("an authored Worker ask on its row and in its chat", () => {
  const pending = {
    id: "ask:chat-1", from: { kind: "session" as const, id: fix.id }, about: null,
    to: { kind: "you" as const }, question: "Which scope should this Worker use?",
    kind: "select" as const, options: ["Board only", "Board and phone", "All clients", "Defer"],
    askedAt: "2026-09-25T10:00:00.000Z", answer: null,
  }

  for (const width of [1440, 390]) {
    test(`Read question opens the exact worker without answering at ${width}px`, () => {
      setScreenWidth(width)
      const opened: Array<{ key: string; how: string | undefined }> = []
      const calls: object[] = []
      const view = render(<TendViewProvider runtime={runtime}>
        <WorkersView draw={draw({ asks: [{ ...pending, question: "Read the complete request: https://fixture.invalid/" + "x".repeat(350) }] })}
          sessions={[fix, bare]} frame={null} dispatch={async (action, input) => { calls.push({ action, input }); return {} }}
          stage={stageOf(opened, [])} />
      </TendViewProvider>)
      try {
        const read = view.getByRole("button", { name: "Read question" })
        read.focus()
        expect(document.activeElement).toBe(read)
        fireEvent.click(read)
        expect(opened).toEqual([{ key: sessionKey(fix.id), how: "replace" }])
        expect(calls).toEqual([])
        expect(view.queryByRole("button", { name: "Read question" })).not.toBeNull()
      } finally {
        setScreenWidth(1440)
      }
    })
  }

  test("the same pending ask is actionable in the mounted chat and row; one answer clears both after the draw changes", async () => {
    const calls: Array<{ action: string; input: object }> = []
    let release!: () => void
    const dispatch = async (action: string, input: object) => {
      calls.push({ action, input })
      await new Promise<void>((resolve) => { release = resolve })
      return {}
    }
    const current = draw({ asks: [pending] })
    const mount = (region: WorkerRegion) => (
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={region} sessions={[fix, bare]} frame={null} dispatch={dispatch} stage={stageOf([], [])} />
        <Desk {...deskProps(fix.id, daemon())} draw={region} dispatch={dispatch} Conversation={HeadConversation} />
      </TendViewProvider>
    )
    const view = render(mount(current))
    const row = within(view.container.querySelector("[data-rows]") as HTMLElement).getByText("Fix the wheel focus ring").closest("[role=button]") as HTMLElement
    const chat = view.container.querySelector(`[data-conversation="${fix.id}"]`) as HTMLElement
    const question = within(chat).getByRole("group", { name: "Question from Fix the wheel focus ring" })
    expect(question.textContent).toContain(pending.question)
    expect(within(row).getByText(pending.question)).toBeDefined()
    expect(within(question).getAllByRole("button").map((button) => button.textContent)).toEqual(pending.options)
    fireEvent.click(within(question).getByRole("button", { name: "All clients" }))
    await waitFor(() => expect(calls).toEqual([{ action: "answer", input: { sessionId: fix.id, requestId: pending.id, answer: { kind: "choice", value: "All clients" } } }]))
    expect(within(question).getAllByRole("button").every((button) => (button as HTMLButtonElement).disabled)).toBe(true)
    expect(within(row).getAllByRole("button", { name: "Board only" }).every((button) => (button as HTMLButtonElement).disabled)).toBe(true)
    fireEvent.click(within(row).getByRole("button", { name: "Board only" }))
    expect(calls).toHaveLength(1)
    await act(async () => release())
    expect(within(row).getAllByRole("button", { name: "Board only" }).every((button) => (button as HTMLButtonElement).disabled)).toBe(true)
    view.rerender(mount(draw({ asks: [] })))
    expect(view.container.querySelector("[data-worker-chat-ask]")).toBeNull()
    expect(view.queryByText(pending.question)).toBeNull()
  })

  test("a refused answer keeps the question and its controls available, with the refusal in chat", async () => {
	const refusedAsk = { ...pending, id: "ask:refused-1" }
    const calls: object[] = []
    const dispatch = async (action: string, input: object) => {
      if (action !== "answer") throw new Error(`No such action: ${action}`)
      calls.push(input)
      if (calls.length === 1) throw new Error("The request is still pending on the machine.")
      return {}
    }
    const view = render(<TendViewProvider runtime={runtime}><Desk {...deskProps(fix.id, daemon())} draw={draw({ asks: [refusedAsk] })} dispatch={dispatch} Conversation={HeadConversation} /></TendViewProvider>)
    const question = view.getByRole("group", { name: "Question from Fix the wheel focus ring" })
    fireEvent.click(within(question).getByRole("button", { name: "Board only" }))
    await waitFor(() => expect(within(question).getByRole("alert").textContent).toBe("The request is still pending on the machine."))
    fireEvent.click(within(question).getByRole("button", { name: "Board and phone" }))
    await waitFor(() => expect(calls).toEqual([
      { sessionId: fix.id, requestId: refusedAsk.id, answer: { kind: "choice", value: "Board only" } },
      { sessionId: fix.id, requestId: refusedAsk.id, answer: { kind: "choice", value: "Board and phone" } },
    ]))
  })

  test("an accepted answer stays settled after navigation and a late reply, until the draw clears it", async () => {
	const navigatedAsk = { ...pending, id: "ask:navigation-1" }
    const calls: object[] = []
    let release!: () => void
    const dispatch = async (action: string, input: object) => {
      if (action !== "answer") throw new Error(`No such action: ${action}`)
      calls.push(input)
      await new Promise<void>((resolve) => { release = resolve })
      return {}
    }
    const mount = (region: WorkerRegion) => <TendViewProvider runtime={runtime}><Desk {...deskProps(fix.id, daemon())} draw={region} dispatch={dispatch} Conversation={HeadConversation} /></TendViewProvider>
    const withAsk = draw({ asks: [navigatedAsk] })
    const first = render(mount(withAsk))
    fireEvent.click(within(first.getByRole("group", { name: "Question from Fix the wheel focus ring" })).getByRole("button", { name: "Board only" }))
    await waitFor(() => expect(calls).toHaveLength(1))
    first.unmount()
    await act(async () => release())
    const returned = render(mount(withAsk))
    const answer = within(returned.getByRole("group", { name: "Question from Fix the wheel focus ring" })).getByRole("button", { name: "Board and phone" }) as HTMLButtonElement
    expect(answer.disabled).toBe(true)
    fireEvent.click(answer)
    expect(calls).toHaveLength(1)
    returned.rerender(mount(draw({ asks: [] })))
    expect(returned.container.querySelector("[data-worker-chat-ask]")).toBeNull()
    returned.rerender(mount(withAsk))
    expect((within(returned.getByRole("group", { name: "Question from Fix the wheel focus ring" })).getByRole("button", { name: "Board and phone" }) as HTMLButtonElement).disabled).toBe(false)
  })

  test("a text ask takes words in chat; another session's and a ticket's asks do not appear there", async () => {
    const calls: object[] = []
    const dispatch = async (action: string, input: object) => {
      if (action === "answer") calls.push(input)
      return {}
    }
    const textAsk = { ...pending, id: "ask:text-1", kind: "text" as const, options: [], question: "What should I tell the reviewer?" }
    const unrelated = { ...pending, id: "ask:other", from: { kind: "session" as const, id: bare.id }, question: "A different worker's question" }
    const region = draw({ asks: [textAsk, unrelated] })
    const view = render(<TendViewProvider runtime={runtime}><Desk {...deskProps(fix.id, daemon())} draw={region} dispatch={dispatch} Conversation={HeadConversation} /></TendViewProvider>)
    const card = view.getByRole("group", { name: "Question from Fix the wheel focus ring" })
    expect(card.textContent).toContain(textAsk.question)
    expect(card.textContent).not.toContain(unrelated.question)
    const field = within(card).getByRole("textbox", { name: "Reply" }) as HTMLTextAreaElement
    fireEvent.input(field, { target: { value: "Keep the exact byte budget." } })
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() => expect(calls).toEqual([{ sessionId: fix.id, requestId: textAsk.id, answer: { kind: "text", text: "Keep the exact byte budget." } }]))
    view.rerender(<TendViewProvider runtime={runtime}><Desk {...deskProps(fix.id, daemon())} draw={draw({ asks: [{ ...textAsk, to: { kind: "ticket", id: "THE-1" } }] })} dispatch={dispatch} Conversation={HeadConversation} /></TendViewProvider>)
    expect(view.container.querySelector("[data-worker-chat-ask]")).toBeNull()
  })
})

describe("a Worker that said it is done", () => {
  const doneDraw = (pr: number | null) => draw({
    workers: [
      { ...worker("s-fix", fix.id, "Fix the wheel focus ring", { mode: "isolated", cwd: "/home/example-user/tend/s-fix", repository: "tend", branch: "main" }), state: "returned", done: { at: "2026-09-12T03:46:00Z", summary: "Pushed the fix; PR is up.", pr, inputRevision: null } },
      worker("s-bare", bare.id, "Dragged in from elsewhere", { mode: "foreign" }),
    ],
  })

  test("the page files it under Needs you with the word: done, its PR, and that the call is Brian's", () => {
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={doneDraw(42)} sessions={[fix, bare]} frame={null} dispatch={async () => ({})} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    const row = view.getByRole("button", { name: /Fix the wheel focus ring/ })
    expect(row.textContent).toContain("done · PR #42 · your call")
    expect(row.closest("[data-plate]")?.getAttribute("data-plate") ?? view.getByText("Needs you")).toBeTruthy()
  })

  test("its desk leads the conversation with the ask: the summary and — with a PR — Babysit here, the station's own verb; nothing offers to end the session", async () => {
    const d = daemon()
    const view = render(<Desk {...deskProps(fix.id, d)} draw={doneDraw(42)} Conversation={HeadConversation} />)
    const card = view.container.querySelector("[data-done-ask]") as HTMLElement
    expect(card).not.toBeNull()
    expect(card.textContent).toContain("Pushed the fix; PR is up.")
    expect(card.textContent).toContain("#42")
    expect(within(card).getAllByRole("button").map((button) => button.textContent)).toEqual(["Close", "Babysit #42 here"])
    fireEvent.click(within(card).getByRole("button", { name: "Babysit #42 here" }))
    await waitFor(() => expect(d.calls).toEqual([{ action: "babysit", input: { pr: 42, sessionId: fix.id } }]))
  })

  test("Close forgets the done word through the station's own verb", async () => {
    const d = daemon()
    const view = render(<Desk {...deskProps(fix.id, d)} draw={doneDraw(null)} Conversation={HeadConversation} />)
    const card = view.container.querySelector("[data-done-ask]") as HTMLElement
    fireEvent.click(within(card).getByRole("button", { name: "Close" }))
    await waitFor(() => expect(d.calls).toEqual([{ action: "closeDone", input: { sessionId: fix.id } }]))
  })

  test("with no PR the ask is the summary and Close; a Worker that has not said so gets no ask", () => {
    const d = daemon()
    const view = render(<Desk {...deskProps(fix.id, d)} draw={doneDraw(null)} Conversation={HeadConversation} />)
    const card = view.container.querySelector("[data-done-ask]") as HTMLElement
    expect(card.textContent).toContain("Pushed the fix; PR is up.")
    expect(within(card).getAllByRole("button").map((button) => button.textContent)).toEqual(["Close"])
    const quiet = render(<Desk {...deskProps(fix.id, d)} Conversation={HeadConversation} />)
    expect(quiet.container.querySelector("[data-done-ask]")).toBeNull()
  })

  test("the page raises no offer to end a done Worker and lists no kept clones: a kept clone lives on its archived record", async () => {
    const d = daemon()
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={doneDraw(42)} sessions={[fix, bare]} frame={null} dispatch={async (action, input) => { d.calls.push({ action, input: input as Record<string, unknown> }); return {} }} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    expect(view.getByRole("button", { name: /Fix the wheel focus ring/ }).textContent).toContain("done · PR #42 · your call")
    expect(view.queryByRole("status")).toBeNull()
    expect(view.queryByRole("button", { name: /Retained clones/ })).toBeNull()
    expect(d.calls).toEqual([])
  })

})


describe("a row that needs you carries the ask and takes the answer (R10)", () => {
  afterEach(() => setScreenWidth(1440))
  type Ask = { readonly requestId: string; readonly kind: "select" | "permission" | "text" | "secret" | "questions"; readonly options?: readonly { readonly value: string; readonly label: string }[]; readonly allowFreeform?: boolean; readonly multiple?: boolean; readonly open?: string; readonly questions?: readonly { readonly id: string; readonly kind: "select" | "text" | "secret"; readonly title?: string; readonly message?: string; readonly options?: readonly { readonly value: string; readonly label: string }[]; readonly allowFreeform?: boolean; readonly multiple?: boolean; readonly open?: string }[] }
  const asking = (id: string, name: string, question: string, ask: Ask, statusLine?: string): Session => ({
    ...session(id, name),
    conversation: { program: "pi", status: "waiting", revision: 1, epoch: 1, pendingRequests: 1, question, ask, ...(statusLine === undefined ? {} : { statusLine }) } as Session["conversation"],
    lastActiveAt: new Date(AT - 3_600_000).toISOString(),
  })
  const answered = (asked: Session): Session => ({ ...asked, conversation: { program: "pi", status: "running", revision: 2, epoch: 1, pendingRequests: 0 } })
  const regionOf = (all: readonly Session[]) => draw({
    groups: all.map((each) => ({ head: { kind: "frontline", sessionId: each.id, slot: `s-${each.id}`, goal: each.displayName }, members: [{ slot: `s-${each.id}`, sessionId: each.id, role: "frontline", depth: 0, status: "running", goal: each.displayName }] })),
    workers: all.map((each) => worker(`s-${each.id}`, each.id, each.displayName, { mode: "isolated", cwd: `/clones/${each.id}`, repository: "tend", branch: "main" })),
    files: {},
    reveal: {},
  })
  const answering = (refuse: string | null = null) => {
    const calls: Array<Record<string, unknown>> = []
    let release: (() => void) | null = null
    const dispatch = async (action: string, input: object): Promise<object> => {
      if (action !== "answer") throw new Error(`No such action: ${action}`)
      calls.push(input as Record<string, unknown>)
      await new Promise<void>((resolve) => { release = resolve })
      if (refuse !== null) throw new Error(refuse)
      return {}
    }
    return { calls, dispatch, release: () => { release?.(); release = null } }
  }
  const rowOf = (view: ReturnType<typeof render>, name: string) => view.getByText(name).closest("[role=button]") as HTMLElement

  test("a select ask: line two is the question in ink, its options stand as quiet presses at the line's end, one answers the very request, and the ask clears with the draw", async () => {
    const asks = asking("w-scope", "Previews V2 Prototyping Reuse", "Two scopes fit THE-4335 — dashboard-only, or shared with the notifications worker?", { requestId: "r1", kind: "select", options: [{ value: "dashboard", label: "dashboard-only" }, { value: "shared-worker", label: "shared with the notifications worker" }] }, "reading the ticket")
    const a = answering()
    const opened: Array<{ key: string; how: string | undefined }> = []
    const view = render(standKit(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([asks])} sessions={[asks]} frame={null} dispatch={a.dispatch} stage={stageOf(opened, [])} />
      </TendViewProvider>,
      { tipDelay: 0 },
    ))
    const row = rowOf(view, "Previews V2 Prototyping Reuse")
    const hand = row.querySelector("[data-hand]") as HTMLElement
    expect(hand.textContent).toBe("Two scopes fit THE-4335 — dashboard-only, or shared with the notifications worker?")
    expect(hand.className).toContain("text-ink")
    expect(within(row).queryByText("reading the ticket")).toBeNull()
    expect(within(row).queryByRole("button", { name: "Answer" })).toBeNull()
    const lead = row.querySelector("[data-hand-lead]") as HTMLElement
    expect(hand.nextElementSibling).toBe(lead)
    const presses = within(lead).getAllByRole("button")
    expect(presses.map((press) => press.textContent)).toEqual(["dashboard-only", "shared with the…"])
    await act(async () => {
      fireEvent.pointerEnter(presses[1]!, { pointerType: "mouse" })
      fireEvent.mouseEnter(presses[1]!)
      fireEvent.mouseMove(presses[1]!)
    })
    expect([...document.body.querySelectorAll('[role="tooltip"]')].map((tip) => tip.textContent)).toContain("shared with the notifications worker")
    expect(presses[0]!.querySelector("svg")).not.toBeNull()
    fireEvent.click(presses[1]!)
    await waitFor(() => expect(a.calls).toEqual([{ sessionId: asks.id, requestId: "r1", answer: { kind: "choice", value: "shared-worker" } }]))
    const working = within(lead).getAllByRole("button")
    expect(working[0]!.getAttribute("aria-busy")).toBe("true")
    expect((working[0]! as HTMLButtonElement).disabled).toBe(true)
    expect(opened).toEqual([])
    await act(async () => a.release())
    await waitFor(() => expect(working[0]!.getAttribute("aria-busy")).not.toBe("true"))
    expect(row.querySelector("[data-hand-lead]")).not.toBeNull()
    expect((working[0]! as HTMLButtonElement).disabled).toBe(true)
    view.rerender(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([asks])} sessions={[answered(asks)]} frame={null} dispatch={a.dispatch} stage={stageOf(opened, [])} />
      </TendViewProvider>,
    )
    const after = rowOf(view, "Previews V2 Prototyping Reuse")
    expect(after.querySelector("[data-hand-lead]")).toBeNull()
    expect(within(after).getByText("working")).toBeDefined()
    fireEvent.click(after)
    expect(opened).toEqual([{ key: sessionKey(asks.id), how: "replace" }])
  })

  test("more than three options: the first two and a ⋯ that opens the desk", () => {
    const asks = asking("w-many", "Pick a lane", "Which lane?", { requestId: "r1", kind: "select", options: [{ value: "a", label: "a" }, { value: "b", label: "b" }, { value: "c", label: "c" }, { value: "d", label: "d" }] })
    const opened: Array<{ key: string; how: string | undefined }> = []
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([asks])} sessions={[asks]} frame={null} dispatch={answering().dispatch} stage={stageOf(opened, [])} />
      </TendViewProvider>,
    )
    const lead = rowOf(view, "Pick a lane").querySelector("[data-hand-lead]") as HTMLElement
    expect(within(lead).getAllByRole("button").map((press) => press.textContent || press.getAttribute("aria-label"))).toEqual(["a", "b", "More options"])
    fireEvent.click(within(lead).getByRole("button", { name: "More options" }))
    expect(opened).toEqual([{ key: sessionKey(asks.id), how: "replace" }])
    const three = asking("w-three", "Three lanes", "Which lane?", { requestId: "r2", kind: "select", options: [{ value: "a", label: "a" }, { value: "b", label: "b" }, { value: "c", label: "c" }] })
    view.rerender(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([three])} sessions={[three]} frame={null} dispatch={answering().dispatch} stage={stageOf(opened, [])} />
      </TendViewProvider>,
    )
    expect(within(rowOf(view, "Three lanes").querySelector("[data-hand-lead]") as HTMLElement).getAllByRole("button").map((press) => press.textContent)).toEqual(["a", "b", "c"])
    const freeform = asking("w-free", "Free lanes", "Which lane?", { requestId: "r3", kind: "select", options: [{ value: "a", label: "a" }, { value: "b", label: "b" }, { value: "c", label: "c" }], allowFreeform: true })
    view.rerender(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([freeform])} sessions={[freeform]} frame={null} dispatch={answering().dispatch} stage={stageOf(opened, [])} />
      </TendViewProvider>,
    )
    expect(within(rowOf(view, "Free lanes").querySelector("[data-hand-lead]") as HTMLElement).getAllByRole("button").map((press) => press.textContent || press.getAttribute("aria-label"))).toEqual(["a", "b", "c", "More options"])
  })

  test("a questions ask: every question on the row, each answered on its own, submitted once as one group answer", async () => {
    const asks = asking("w-both", "Settle two things", "Two things need you", { requestId: "r12", kind: "questions", questions: [
      { id: "scope", kind: "select", title: "Which scope?", options: [{ value: "dashboard", label: "dashboard-only" }, { value: "shared", label: "shared" }] },
      { id: "why", kind: "text", title: "Why?" },
    ] }, "weighing the two")
    const a = answering()
    const opened: Array<{ key: string; how: string | undefined }> = []
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([asks])} sessions={[asks]} frame={null} dispatch={a.dispatch} stage={stageOf(opened, [])} />
      </TendViewProvider>,
    )
    const lead = rowOf(view, "Settle two things").querySelector("[data-hand-lead]") as HTMLElement
    expect(within(lead).getByRole("group", { name: "Which scope?" })).toBeDefined()
    expect(within(lead).getByRole("group", { name: "Why?" })).toBeDefined()
    fireEvent.click(within(lead).getByRole("radio", { name: "shared" }))
    fireEvent.input(within(lead).getByRole("textbox", { name: "Why?" }), { target: { value: "because" } })
    fireEvent.click(within(lead).getByRole("button", { name: "Send" }))
    await waitFor(() => expect(a.calls).toEqual([{ sessionId: asks.id, requestId: "r12", answer: { kind: "answers", answers: [
      { questionId: "scope", answer: { kind: "choice", value: "shared" } },
      { questionId: "why", answer: { kind: "text", text: "because" } },
    ] } }]))
    expect(opened).toEqual([])
    await act(async () => a.release())
  })

  test("two rows whose groups reuse a question id answer independently: choosing in one never unchecks the other", () => {
    const group = (id: string, name: string) => asking(id, name, "Pick", { requestId: `${id}-r`, kind: "questions", questions: [
      { id: "scope", kind: "select", title: "Which scope?", options: [{ value: "a", label: "A" }, { value: "b", label: "B" }] },
    ] })
    const one = group("w-one", "One")
    const two = group("w-two", "Two")
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([one, two])} sessions={[one, two]} frame={null} dispatch={answering().dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    const leadOf = (name: string) => within(rowOf(view, name).querySelector("[data-hand-lead]") as HTMLElement)
    fireEvent.click(leadOf("One").getByRole("radio", { name: "A" }))
    expect((leadOf("One").getByRole("radio", { name: "A" }) as HTMLInputElement).checked).toBe(true)
    expect((leadOf("Two").getByRole("radio", { name: "A" }) as HTMLInputElement).checked).toBe(false)
    fireEvent.click(leadOf("Two").getByRole("radio", { name: "B" }))
    expect((leadOf("One").getByRole("radio", { name: "A" }) as HTMLInputElement).checked).toBe(true)
    expect((leadOf("Two").getByRole("radio", { name: "B" }) as HTMLInputElement).checked).toBe(true)
  })

  test("a select that takes several also takes the person's own words: typing replaces the picks, picking replaces the words", async () => {
    const multi = asking("w-multi", "Multi lane", "Which lanes?", { requestId: "r40", kind: "select", options: [{ value: "a", label: "A" }, { value: "b", label: "B" }], allowFreeform: true, multiple: true })
    const a = answering()
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([multi])} sessions={[multi]} frame={null} dispatch={a.dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    const lead = rowOf(view, "Multi lane").querySelector("[data-hand-lead]") as HTMLElement
    const words = within(lead).getByLabelText("Your own words") as HTMLInputElement
    fireEvent.click(within(lead).getByRole("checkbox", { name: "A" }))
    fireEvent.input(words, { target: { value: "none of these" } })
    expect((within(lead).getByRole("checkbox", { name: "A" }) as HTMLInputElement).checked).toBe(false)
    fireEvent.click(within(lead).getByRole("button", { name: "Send" }))
    await waitFor(() => expect(a.calls).toEqual([{ sessionId: multi.id, requestId: "r40", answer: { kind: "text", text: "none of these" } }]))
    await act(async () => a.release())
    view.unmount()

    const b = answering()
    const next = asking("w-multi", "Multi lane", "Which lanes?", { requestId: "r40-next", kind: "select", options: [{ value: "a", label: "A" }, { value: "b", label: "B" }], allowFreeform: true, multiple: true })
    const second = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([next])} sessions={[next]} frame={null} dispatch={b.dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    const lead2 = rowOf(second, "Multi lane").querySelector("[data-hand-lead]") as HTMLElement
    fireEvent.input(within(lead2).getByLabelText("Your own words"), { target: { value: "draft words" } })
    fireEvent.click(within(lead2).getByRole("checkbox", { name: "A" }))
    expect((within(lead2).getByLabelText("Your own words") as HTMLInputElement).value).toBe("")
    fireEvent.click(within(lead2).getByRole("checkbox", { name: "B" }))
    fireEvent.click(within(lead2).getByRole("button", { name: "Send" }))
    await waitFor(() => expect(b.calls).toEqual([{ sessionId: next.id, requestId: "r40-next", answer: { kind: "choices", values: ["a", "b"] } }]))
    await act(async () => b.release())
  })

  test("a group secret's sign-in page opens only on its press, and its field stays masked", async () => {
    const opened: string[] = []
    const doorway: TendViewRuntime = { ...runtime, openExternal: (href) => { opened.push(href); return true } }
    const address = "https://accounts.example.test/o/oauth2/auth?client_id=x"
    const asks = asking("w-code", "Sign in for staging", "Sign in", { requestId: "r41", kind: "questions", questions: [
      { id: "code", kind: "secret", title: "Paste the code", open: address },
    ] })
    const a = answering()
    const view = render(
      <TendViewProvider runtime={doorway}>
        <WorkersView draw={regionOf([asks])} sessions={[asks]} frame={null} dispatch={a.dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    const lead = rowOf(view, "Sign in for staging").querySelector("[data-hand-lead]") as HTMLElement
    expect(opened).toEqual([])
    const field = lead.querySelector("input[type=password]") as HTMLInputElement
    expect(field.type).toBe("password")
    fireEvent.click(within(lead).getByRole("button", { name: "Open sign-in page" }))
    expect(opened).toEqual([address])
    fireEvent.input(field, { target: { value: "4/0AX-group" } })
    fireEvent.click(within(lead).getByRole("button", { name: "Send" }))
    await waitFor(() => expect(a.calls).toEqual([{ sessionId: asks.id, requestId: "r41", answer: { kind: "answers", answers: [
      { questionId: "code", answer: { kind: "text", text: "4/0AX-group" } },
    ] } }]))
    expect(rowOf(view, "Sign in for staging").textContent).not.toContain("4/0AX-group")
    await act(async () => a.release())
  })

  test("a replaced request clears the row's draft, while the same request refused keeps it for the retry", async () => {
    const questions = [
      { id: "scope", kind: "select" as const, title: "Which scope?", options: [{ value: "a", label: "A" }, { value: "b", label: "B" }] },
      { id: "why", kind: "text" as const, title: "Why?" },
    ]
    const first = asking("w-swap", "Swap it", "First", { requestId: "r50", kind: "questions", questions })
    const second = asking("w-swap", "Swap it", "Second", { requestId: "r51", kind: "questions", questions })
    const a = answering()
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([first])} sessions={[first]} frame={null} dispatch={a.dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    const leadOf = () => rowOf(view, "Swap it").querySelector("[data-hand-lead]") as HTMLElement
    fireEvent.click(within(leadOf()).getByRole("radio", { name: "A" }))
    fireEvent.input(within(leadOf()).getByRole("textbox", { name: "Why?" }), { target: { value: "because" } })
    view.rerender(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([second])} sessions={[second]} frame={null} dispatch={a.dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    await waitFor(() => expect((within(leadOf()).getByRole("radio", { name: "A" }) as HTMLInputElement).checked).toBe(false))
    expect((within(leadOf()).getByRole("textbox", { name: "Why?" }) as HTMLInputElement).value).toBe("")
    expect((within(leadOf()).getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true)
    const b = answering("the daemon said no")
    view.rerender(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([first])} sessions={[first]} frame={null} dispatch={b.dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    fireEvent.click(within(leadOf()).getByRole("radio", { name: "A" }))
    fireEvent.input(within(leadOf()).getByRole("textbox", { name: "Why?" }), { target: { value: "kept" } })
    fireEvent.click(within(leadOf()).getByRole("button", { name: "Send" }))
    await waitFor(() => expect(b.calls).toHaveLength(1))
    await act(async () => b.release())
    await waitFor(() => expect((within(leadOf()).getByRole("radio", { name: "A" }) as HTMLInputElement).checked).toBe(true))
    expect((within(leadOf()).getByRole("textbox", { name: "Why?" }) as HTMLInputElement).value).toBe("kept")
  })

  test("the Worker sign-in page opens here even when its code ask arrives before Allow is acknowledged", async () => {
    const opened: string[] = []
    const address = "https://accounts.google.com/o/oauth2/auth?client_id=row-race"
    const first = asking("w-auth-race", "Google sign-in", "Sign in?", { requestId: "auth-race-allow", kind: "permission", options: [{ value: "yes", label: "Allow" }, { value: "no", label: "Deny" }] })
    const second = asking("w-auth-race", "Google sign-in", "Paste the code", { requestId: "auth-race-code", kind: "secret", open: address })
    const a = answering()
    const here = { ...runtime, openExternal: (href: string) => { opened.push(href); return true } }
    const ui = (session: Session) => <TendViewProvider runtime={here}>
      <WorkersView draw={regionOf([session])} sessions={[session]} frame={null} dispatch={a.dispatch} stage={stageOf([], [])} />
    </TendViewProvider>
    const view = render(ui(first))
    fireEvent.click(within(rowOf(view, "Google sign-in")).getByRole("button", { name: "Allow" }))
    await waitFor(() => expect(a.calls).toHaveLength(1))
    view.rerender(ui(second))
    expect(opened).toEqual([])
    await act(async () => a.release())
    await waitFor(() => expect(opened).toEqual([address]))
    view.rerender(ui(second))
    expect(opened).toEqual([address])
  })

  test("an answer in flight when its request is replaced lands on nobody: the replacement stays answerable and no follow-through is recorded", async () => {
    const options = [{ value: "a", label: "A" }, { value: "b", label: "B" }]
    const first = asking("w-stale", "Stale lane", "First?", { requestId: "r60", kind: "select", options })
    const second = asking("w-stale", "Stale lane", "Second?", { requestId: "r61", kind: "select", options })
    const a = answering()
    const followsAfterAnswer = (requestId: string) => askFollowThrough.addressToFollow("w-stale", { requestId, open: "https://follow.example.test" })
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([first])} sessions={[first]} frame={null} dispatch={a.dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    const press = () => within(rowOf(view, "Stale lane").querySelector("[data-hand-lead]") as HTMLElement).getByRole("button", { name: "A" }) as HTMLButtonElement
    fireEvent.click(press())
    await waitFor(() => expect(a.calls).toHaveLength(1))
    expect(a.calls[0]).toMatchObject({ requestId: "r60" })
    view.rerender(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([second])} sessions={[second]} frame={null} dispatch={a.dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    await act(async () => a.release())
    expect(view.queryByRole("alert")).toBeNull()
    expect(press().disabled).toBe(false)
    expect(followsAfterAnswer("probe-stale")).toBeUndefined()
    fireEvent.click(press())
    await waitFor(() => expect(a.calls).toHaveLength(2))
    expect(a.calls[1]).toMatchObject({ requestId: "r61" })
    await act(async () => a.release())
    await waitFor(() => expect(followsAfterAnswer("probe-answered")).toBe("https://follow.example.test"))
  })

  test("a pending secret answer replaced before it is refused leaks no secret and shows no stale refusal, while the replacement's own refusal still surfaces", async () => {
    const first = asking("w-stale-secret", "Stale secret", "Sign in", { requestId: "r62", kind: "secret", open: "https://accounts.example.test/auth" })
    const second = asking("w-stale-secret", "Stale secret", "Second?", { requestId: "r63", kind: "select", options: [{ value: "a", label: "A" }] })
    const a = answering("the daemon said no")
    const followsAfterAnswer = (requestId: string) => askFollowThrough.addressToFollow("w-stale-secret", { requestId, open: "https://follow.example.test" })
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([first])} sessions={[first]} frame={null} dispatch={a.dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    const leadOf = () => rowOf(view, "Stale secret").querySelector("[data-hand-lead]") as HTMLElement
    const field = leadOf().querySelector("input[type=password]") as HTMLInputElement
    fireEvent.input(field, { target: { value: "S3CR3T" } })
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() => expect(a.calls).toHaveLength(1))
    expect(a.calls[0]).toMatchObject({ requestId: "r62", answer: { kind: "text", text: "S3CR3T" } })
    view.rerender(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([second])} sessions={[second]} frame={null} dispatch={a.dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    await act(async () => a.release())
    expect(view.queryByRole("alert")).toBeNull()
    expect(view.container.textContent).not.toContain("S3CR3T")
    expect(followsAfterAnswer("probe-stale-secret")).toBeUndefined()
    const press = within(leadOf()).getByRole("button", { name: "A" }) as HTMLButtonElement
    expect(press.disabled).toBe(false)
    fireEvent.click(press)
    await waitFor(() => expect(a.calls).toHaveLength(2))
    await act(async () => a.release())
    const banner = await view.findByRole("alert")
    expect(banner.textContent).toContain("Stale secret: the daemon said no")
    expect(banner.textContent).not.toContain("S3CR3T")
  })

  test("a permission ask: the program's own verdicts, in its order — three of them, the refusal first — each named as the glance printed it; never a cancel, never a yes or no of Tend's", async () => {
    const verdicts = [
      { value: "refuse", label: "Refuse" },
      { value: "permit", label: "Permit" },
      { value: "permit-always", label: "Permit this, and every request like it, without asking again" },
    ]
    const asks = asking("w-perm", "Assess Bun 1.4.2 Upgrade Risks", "Wants to run bun install --frozen-lockfile in the clone", { requestId: "r7", kind: "permission", options: verdicts })
    const a = answering()
    const view = render(standKit(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([asks])} sessions={[asks]} frame={null} dispatch={a.dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
      { tipDelay: 0 },
    ))
    const lead = rowOf(view, "Assess Bun 1.4.2 Upgrade Risks").querySelector("[data-hand-lead]") as HTMLElement
    const presses = within(lead).getAllByRole("button")
    expect(presses.map((press) => press.textContent)).toEqual(["Refuse", "Permit", "Permit this, an…"])
    await act(async () => {
      fireEvent.pointerEnter(presses[2]!, { pointerType: "mouse" })
      fireEvent.mouseEnter(presses[2]!)
      fireEvent.mouseMove(presses[2]!)
    })
    expect([...document.body.querySelectorAll('[role="tooltip"]')].map((tip) => tip.textContent)).toContain(verdicts[2]!.label)
    const third = () => within(lead).getByRole("button", { name: "Permit this, an…" })
    fireEvent.click(third())
    await waitFor(() => expect(a.calls).toEqual([{ sessionId: asks.id, requestId: "r7", answer: { kind: "choice", value: verdicts[2]!.value } }]))
    await act(async () => a.release())
    await waitFor(() => expect(third().getAttribute("aria-busy")).not.toBe("true"))
    expect((within(lead).getByRole("button", { name: "Refuse" }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(within(lead).getByRole("button", { name: "Refuse" }))
    expect(a.calls).toHaveLength(1)
    const bare = asking("w-bare", "Bare permission", "Run it?", { requestId: "r8", kind: "permission" })
    view.rerender(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([bare])} sessions={[bare]} frame={null} dispatch={a.dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    const bareLead = rowOf(view, "Bare permission").querySelector("[data-hand-lead]") as HTMLElement
    expect(within(bareLead).getAllByRole("button").map((press) => press.textContent || press.getAttribute("aria-label"))).toEqual(["More options"])
  })

  test("an ask on the record (lib/asks): a resting Worker that asked Brian wears the amber dot and `Asks you`, the question is line two and Yes · No answer the ask's own id; a wait on a ticket wears no dot and still takes a paste", async () => {
    const resting: Session = { ...session("w-split", "Migration builder"), alive: false, conversation: { program: "pi", status: "exited", revision: 3, epoch: 1, pendingRequests: 0 } as Session["conversation"], lastActiveAt: new Date(AT - 3_600_000).toISOString() }
    const waiting: Session = { ...session("w-export", "Export builder"), lastActiveAt: new Date(AT - 3_600_000).toISOString() }
    const asks = [
      { id: "ask:split", from: { kind: "session" as const, id: resting.id }, about: { kind: "ticket", id: "THE-1" }, to: { kind: "you" as const }, question: "Split the migration into two PRs?", kind: "confirm" as const, options: [], askedAt: new Date(AT).toISOString(), answer: null },
      { id: "ask:export", from: { kind: "session" as const, id: waiting.id }, about: { kind: "ticket", id: "THE-2" }, to: { kind: "ticket" as const, id: "THE-2" }, question: "CSV or JSON?", kind: "text" as const, options: [], askedAt: new Date(AT).toISOString(), answer: null },
    ]
    const a = answering()
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={{ ...regionOf([resting, waiting]), asks }} sessions={[resting, waiting]} frame={null} dispatch={a.dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    const row = rowOf(view, "Migration builder")
    expect(within(row).getByText("Asks you")).toBeDefined()
    expect(row.querySelector("[data-state]")?.getAttribute("data-state")).toBe("needs")
    expect((row.querySelector("[data-hand]") as HTMLElement).textContent).toBe("Split the migration into two PRs?")
    const lead = row.querySelector("[data-hand-lead]") as HTMLElement
    expect(within(lead).getAllByRole("button").map((press) => press.textContent)).toEqual(["Yes", "No"])
    fireEvent.click(within(lead).getByRole("button", { name: "Yes" }))
    await waitFor(() => expect(a.calls).toEqual([{ sessionId: resting.id, requestId: "ask:split", answer: { kind: "choice", value: "Yes" } }]))
    await act(async () => a.release())
    openIdle(view)
    const wait = rowOf(view, "Export builder")
    expect(within(wait).getByText("Asked on THE-2")).toBeDefined()
    expect(wait.querySelector("[data-state]")?.getAttribute("data-state")).toBe("settled")
    expect(wait.querySelector("[data-reply]")).not.toBeNull()
  })

  test("a secret ask: Allow here, then the next ask's address opens here once and a masked field answers it — the words never print", async () => {
    const opened: string[] = []
    const doorway: TendViewRuntime = { ...runtime, openExternal: (href) => { opened.push(href); return true } }
    const permission = asking("w-gcloud", "Read the staging bucket", "Sign in to Google Cloud? gcloud auth login", { requestId: "r10", kind: "permission", options: [{ value: "permit-once", label: "Allow once" }, { value: "deny", label: "Deny" }] })
    const a = answering()
    const view = render(
      <TendViewProvider runtime={doorway}>
        <WorkersView draw={regionOf([permission])} sessions={[permission]} frame={null} dispatch={a.dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    const row = () => rowOf(view, "Read the staging bucket")
    fireEvent.click(within(row()).getByRole("button", { name: "Allow once" }))
    await waitFor(() => expect(a.calls).toEqual([{ sessionId: permission.id, requestId: "r10", answer: { kind: "choice", value: "permit-once" } }]))
    await act(async () => a.release())
    expect(opened).toEqual([])
    const address = "https://accounts.google.com/o/oauth2/auth?client_id=fake"
    const secret = asking("w-gcloud", "Read the staging bucket", "Paste the Google authorization code", { requestId: "r11", kind: "secret", open: address })
    view.rerender(
      <TendViewProvider runtime={doorway}>
        <WorkersView draw={regionOf([secret])} sessions={[secret]} frame={null} dispatch={a.dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    await waitFor(() => expect(opened).toEqual([address]))
    const field = row().querySelector("input[type=password]") as HTMLInputElement
    expect(field).not.toBeNull()
    expect(field.autocomplete).toBe("off")
    fireEvent.input(field, { target: { value: "4/0AX-code" } })
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() => expect(a.calls[1]).toEqual({ sessionId: secret.id, requestId: "r11", answer: { kind: "text", text: "4/0AX-code" } }))
    await act(async () => a.release())
    await waitFor(() => expect(field.value).toBe(""))
    expect(row().textContent).not.toContain("4/0AX-code")
    view.rerender(
      <TendViewProvider runtime={doorway}>
        <WorkersView draw={regionOf([secret])} sessions={[secret]} frame={null} dispatch={a.dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    expect(opened).toEqual([address])
  })

  test("a free-text ask: a reply field with ⏎ at its right; ⏎ sends the words, ⇧⏎ grows it with the three-key hint, Esc clears; none of those keys reach the row or the page", async () => {
    const asks = asking("w-text", "Review-Bot Projection Lane Decision Brief", "Which reviewer voice should the brief assume?", { requestId: "r3", kind: "text" })
    const a = answering()
    const opened: Array<{ key: string; how: string | undefined }> = []
    const archived: string[] = []
    const dispatch = async (action: string, input: object): Promise<object> => {
      if (action === "archive") { archived.push((input as { by: "slot"; id: string }).id); return {} }
      return a.dispatch(action, input)
    }
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([asks])} sessions={[asks]} frame={null} dispatch={dispatch} stage={stageOf(opened, [])} />
      </TendViewProvider>,
    )
    const row = rowOf(view, "Review-Bot Projection Lane Decision Brief")
    const field = within(row).getByRole("textbox", { name: "Reply" }) as HTMLTextAreaElement
    expect(field.getAttribute("placeholder")).toBe("Reply…")
    const reply = field.closest("[data-reply]") as HTMLElement
    expect(reply.lastElementChild?.textContent).toBe("⏎")
    fireEvent.click(row, { shiftKey: true })
    expect(view.getByRole("toolbar", { name: "Selection" })).toBeDefined()
    fireEvent.input(field, { target: { value: "The projection lane's" } })
    fireEvent.keyDown(field, { key: "Backspace" })
    fireEvent.keyDown(field, { key: "Delete" })
    expect(archived).toEqual([])
    fireEvent.keyDown(field, { key: "ArrowDown", shiftKey: true })
    expect(document.activeElement).not.toBe(row)
    fireEvent.keyDown(field, { key: "Escape" })
    expect(field.value).toBe("")
    expect(view.getByRole("toolbar", { name: "Selection" })).toBeDefined()
    fireEvent.input(field, { target: { value: "Keep the guard fail-closed." } })
    fireEvent.keyDown(field, { key: "Enter", shiftKey: true })
    expect(a.calls).toEqual([])
    fireEvent.input(field, { target: { value: "Keep the guard fail-closed.\nPort only the two scripts." } })
    expect(reply.lastElementChild?.textContent).toBe("⇧⏎ newline · ⏎ send · esc clears")
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() => expect(a.calls).toEqual([{ sessionId: asks.id, requestId: "r3", answer: { kind: "text", text: "Keep the guard fail-closed.\nPort only the two scripts." } }]))
    expect(field.disabled).toBe(true)
    await act(async () => a.release())
    await waitFor(() => expect(field.value).toBe(""))
    expect(field.disabled).toBe(true)
    expect(opened).toEqual([])
  })

  test("a refused answer keeps the ask and says why on the page's banner, under the row's name; the field keeps its words", async () => {
    const asks = asking("w-refused", "Port WIF guards", "Fail closed?", { requestId: "r9", kind: "text" })
    const a = answering("The dialog is no longer pending.")
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([asks])} sessions={[asks]} frame={null} dispatch={a.dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    const row = rowOf(view, "Port WIF guards")
    const field = within(row).getByRole("textbox", { name: "Reply" }) as HTMLTextAreaElement
    fireEvent.input(field, { target: { value: "Yes." } })
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() => expect(a.calls).toHaveLength(1))
    await act(async () => a.release())
    const banner = await view.findByRole("alert")
    expect(banner.textContent).toContain("Port WIF guards: The dialog is no longer pending.")
    expect(field.value).toBe("Yes.")
    expect(row.querySelector("[data-hand-lead]")).not.toBeNull()
  })

  test("a needs row without a dialog keeps Answer, the desk; the phone's one line says the ask where the state word stood and the tap opens the desk", () => {
    const wrote = { ...session("w-wrote", "Grooming"), conversation: { program: "pi", status: "waiting", revision: 1, epoch: 1, pendingRequests: 1, question: "Which deadline counts?" } as Session["conversation"], lastActiveAt: new Date(AT - 3_600_000).toISOString() }
    const asks = asking("w-phone", "Previews V2", "Two scopes fit THE-4335 — dashboard-only, or shared with the notifications worker?", { requestId: "r1", kind: "select", options: [{ value: "dashboard", label: "dashboard-only" }, { value: "shared", label: "shared" }] })
    const opened: Array<{ key: string; how: string | undefined }> = []
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([wrote, asks])} sessions={[wrote, asks]} frame={null} dispatch={answering().dispatch} stage={stageOf(opened, [])} />
      </TendViewProvider>,
    )
    expect(within(rowOf(view, "Grooming")).getByRole("button", { name: "Answer" })).toBeDefined()
    expect(rowOf(view, "Grooming").querySelector("[data-hand-lead]")).toBeNull()
    setScreenWidth(390)
    view.rerender(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([wrote, asks])} sessions={[wrote, asks]} frame={null} dispatch={answering().dispatch} stage={stageOf(opened, [])} />
      </TendViewProvider>,
    )
    const phoneRow = rowOf(view, "Previews V2")
    expect(phoneRow.querySelector("[data-hand-lead]")).toBeNull()
    expect(within(phoneRow).queryByText("needs you")).toBeNull()
    expect(phoneRow.textContent).toContain("Two scopes fit THE-4335 — dashboard-only, or sh…")
    fireEvent.pointerDown(phoneRow)
    fireEvent.pointerUp(phoneRow)
    fireEvent.click(phoneRow)
    expect(opened).toEqual([{ key: sessionKey(asks.id), how: "replace" }])
  })
})

describe("the Workers desk", () => {
  test("snapshot dispatch replacements preserve the focused conversation and send through the latest dispatcher", async () => {
    let mounts = 0
    let unmounts = 0
    const sent: Array<{ generation: number; action: string; input: object }> = []
    function HeldConversation({ onPrompt }: ComponentProps<DeskProps<WorkerRegion, WorkerCard>["Conversation"]>) {
      const [words, setWords] = useState("")
      useEffect(() => { mounts++; return () => { unmounts++ } }, [])
      return <>
        <textarea aria-label="Unsent worker message" value={words} onChange={event => setWords(event.currentTarget.value)} />
        <button onClick={() => void onPrompt?.({ message: words, delivery: "queue", invocationId: "kept-draft" })}>Send held message</button>
      </>
    }
    const props = { ...deskProps(fix.id, daemon()), Conversation: HeldConversation }
    const renderDesk = (generation: number) => <Desk {...props} dispatch={async (action, input) => {
      sent.push({ generation, action, input })
      return {}
    }} />
    const view = render(renderDesk(0))
    const field = view.getByRole("textbox", { name: "Unsent worker message" }) as HTMLTextAreaElement
    field.focus()
    for (let generation = 1; generation <= 3; generation++) {
      fireEvent.change(field, { target: { value: `Keep these words${".".repeat(generation)}` } })
      view.rerender(renderDesk(generation))
      expect(view.getByRole("textbox", { name: "Unsent worker message" })).toBe(field)
      expect(field.value).toBe(`Keep these words${".".repeat(generation)}`)
      expect(document.activeElement).toBe(field)
    }
    expect(mounts).toBe(1)
    expect(unmounts).toBe(0)
    fireEvent.click(view.getByRole("button", { name: "Send held message" }))
    await waitFor(() => expect(sent).toEqual([{ generation: 3, action: "replyToWorker", input: {
      workerId: fix.id, text: "Keep these words...", delivery: "queue", invocationId: "kept-draft",
    } }]))
  })
  test("a fresh Worker opens only its conversation and waits for a file door", async () => {
    const d = daemon()
    const view = render(<Desk {...deskProps(fix.id, d)} />)
    expect(view.getByRole("region", { name: "Conversation" })).toBeDefined()
    expect(view.queryByRole("region", { name: "Files" })).toBeNull()
    expect(view.queryByRole("region", { name: "Board" })).toBeNull()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(d.calls).toEqual([])
  })
  test("the composer's prose reaches replyToWorker with files, mode and the same retry id", async () => {
	const calls: Array<{ action: string; input: Record<string, unknown> }> = []
	const props = {
		...deskProps(fix.id, daemon()),
		dispatch: async (action: string, input: object) => { calls.push({ action, input: input as Record<string, unknown> }); return {} },
		Conversation: ReplyConversation,
	}
	const view = render(<Desk {...props} />)
	fireEvent.click(view.getByRole("button", { name: `Send worker reply · ${fix.id}` }))
	await waitFor(() => expect(calls).toHaveLength(1))
	fireEvent.click(view.getByRole("button", { name: `Send worker reply · ${fix.id}` }))
	await waitFor(() => expect(calls).toHaveLength(2))
	const expected = { action: "replyToWorker", input: {
		workerId: fix.id,
		text: "The worker's branch is ready.",
		attachments: [{ type: "file", machine, id: "upload-one", name: "notes.txt", mimeType: "text/plain", sizeBytes: 12 }],
		delivery: "steer",
		invocationId: "composer-send-1",
	} }
	expect(calls).toEqual([expected, expected])
  })
  test("a remembered Files region uses the Worker's own root, and its editor carries the agent's cue", async () => {
    const d = daemon()
    const view = render(<Desk {...rememberingFiles(deskProps(fix.id, d))} />)
    expect(view.container.querySelector(`[data-worker-desk="${fix.id}"]`)).not.toBeNull()
    expect(view.getByText("Fix the wheel focus ring")).toBeDefined()
    expect(view.getByText(`Worker · ${machine} · tend`)).toBeDefined()
    expect(view.container.querySelector("[data-desk-root]")!.textContent).toBe("tend")
    fireEvent.click(view.getByRole("button", { name: "Open the board · B" }))
    expect(view.getByRole("region", { name: "Board" }).querySelector("[data-boards]")!.getAttribute("data-boards")).toBe(JSON.stringify({ session: fix.id }))
    expect(view.getByRole("region", { name: "Conversation" }).querySelector(`[data-conversation="${fix.id}"]`)).not.toBeNull()
    await waitFor(() => expect(d.of("filesList").map((call) => [call.input.sessionId, call.input.root, call.input.path])).toEqual([[fix.id, "worker:s-fix", ""]]))
    expect(await view.findByRole("button", { name: "a.ts" })).toBeDefined()
    expect(view.queryByRole("group", { name: "Agent reveal cue" })).toBeNull()
    expect(view.getByRole("button", { name: "Reveal the agent's lines · focus.tsx" })).toBeDefined()
    expect(d.of("filesRead")).toEqual([])
    fireEvent.click(view.getByRole("button", { name: "a.ts" }))
    await waitFor(() => expect(d.of("filesRead").map((call) => [call.input.sessionId, call.input.machine, call.input.root, call.input.path])).toEqual([[fix.id, machine, "worker:s-fix", "a.ts"]]))
  })

  test("a foreign Worker's remembered Files region explains the missing workspace without daemon calls", async () => {
    const d = daemon()
    const view = render(<Desk {...rememberingFiles(deskProps(bare.id, d))} />)
    expect(view.container.querySelector(`[data-worker-desk="${bare.id}"]`)).not.toBeNull()
    expect(view.getByText(`Worker · ${machine}`)).toBeDefined()
    expect(within(view.getByRole("region", { name: "Files" })).getByText(NO_FILES)).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Open the board · B" }))
    expect(view.getByRole("region", { name: "Board" }).querySelector("[data-boards]")).not.toBeNull()
    expect(view.getByRole("region", { name: "Conversation" }).querySelector(`[data-conversation="${bare.id}"]`)).not.toBeNull()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(d.calls).toEqual([])
  })

  test("a staged session the page does not hold is said plainly, with the fold", () => {
    const opened: Array<{ key: string; how: string | undefined }> = []
    const view = render(<Desk {...deskProps("w-gone", daemon(), opened)} />)
    expect(view.getByText("This session is no longer on the board")).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Close desk" }))
    expect(opened).toEqual([{ key: "(closed)", how: undefined }])
  })
})


const folders = {
  folders: [
    { id: "f-deep", label: "Deep links" },
    { id: "f-empty", label: "Notifications" },
  ],
  filed: { "s-fix": { folder: "f-deep", place: 0, lastSeen: "2026-09-10T00:00:00.000Z" } },
  sort: { "f-deep": "manual" as const, "f-empty": "manual" as const },
}

const foldered = (d: ReturnType<typeof daemon>) => {
  const titleActions = document.createElement("span")
  document.body.append(titleActions)
  const view = render(
    <TendViewProvider runtime={{ ...runtime, titleActions }}>
      <WorkersView draw={draw({ folders })} sessions={[fix, bare]} frame={null} dispatch={d.dispatch} stage={stageOf([], [])} />
    </TendViewProvider>,
  )
  openMenu(view.getByRole("button", { name: "Group by" }))
  fireEvent.click(view.getByRole("menuitem", { name: "By folder" }))
  return { view, verbs: within(titleActions) }
}

describe("the Workers page, by folder", () => {
  test("the folders are the plates — an empty one included — and what nobody filed falls to Unfiled", () => {
    const { view } = foldered(daemon())
    const plates = [...view.container.querySelectorAll("[data-folder]")].map((node) => node.getAttribute("data-folder"))
    expect(plates).toEqual(["f-deep", "f-empty", "unfiled"])
    expect(view.getByText("Notifications")).toBeDefined()
    const deep = view.container.querySelector("[data-folder='f-deep']") as HTMLElement
    expect(within(deep).getByText("Fix the wheel focus ring")).toBeDefined()
    const unfiled = view.container.querySelector("[data-folder='unfiled']") as HTMLElement
    expect(within(unfiled).getByText("Dragged in from elsewhere")).toBeDefined()
  })

  test("carrying a row into a folder files it there, above the row it was dropped on", () => {
    const d = daemon()
    const { view } = foldered(d)
    const grip = view.getByRole("button", { name: "Carry Dragged in from elsewhere" })
    fireEvent.pointerDown(grip, { button: 0, clientX: 4, clientY: 4, pointerId: 1 })
    fireEvent.pointerMove(window, { clientX: 4, clientY: 40 })
    fireEvent.pointerEnter(view.container.querySelector("[data-carry-key='s-fix']")!, { clientX: 4, clientY: 40 })
    fireEvent.pointerUp(window, {})
    expect(d.of("fileWorker")[0]!.input).toEqual({ workerId: "s-bare", folder: "f-deep", before: "s-fix" })
  })

  test("the keyboard carries it too: ⌥↓ crosses into the next folder, Enter drops", () => {
    const d = daemon()
    const { view } = foldered(d)
    const grip = view.getByRole("button", { name: "Carry Fix the wheel focus ring" })
    fireEvent.keyDown(grip, { key: " " })
    fireEvent.keyDown(grip, { key: "ArrowDown", altKey: true })
    fireEvent.keyDown(grip, { key: "Enter" })
    expect(d.of("fileWorker")[0]!.input).toEqual({ workerId: "s-fix", folder: "f-empty" })
  })

  test("a drop on Unfiled takes the Worker out of its folder", () => {
    const d = daemon()
    const { view } = foldered(d)
    const grip = view.getByRole("button", { name: "Carry Fix the wheel focus ring" })
    fireEvent.keyDown(grip, { key: " " })
    fireEvent.keyDown(grip, { key: "ArrowDown", altKey: true })
    fireEvent.keyDown(grip, { key: "ArrowDown", altKey: true })
    fireEvent.keyDown(grip, { key: "Enter" })
    expect(d.of("fileWorker")[0]!.input).toEqual({ workerId: "s-fix", before: "s-bare" })
  })

  test("Esc puts a carried row back and files nothing", () => {
    const d = daemon()
    const { view } = foldered(d)
    const grip = view.getByRole("button", { name: "Carry Fix the wheel focus ring" })
    fireEvent.keyDown(grip, { key: " " })
    fireEvent.keyDown(grip, { key: "ArrowDown", altKey: true })
    fireEvent.keyDown(grip, { key: "Escape" })
    expect(d.of("fileWorker")).toEqual([])
  })

  test("a folder's own verbs are the person's: rename in place, remove — and the sort speaks for every folder", () => {
    const d = daemon()
    const { view, verbs } = foldered(d)
    fireEvent.click(view.getByRole("button", { name: "Deep links folder" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Rename folder…" }))
    const field = view.getByRole("textbox", { name: "Rename folder" }) as HTMLInputElement
    fireEvent.input(field, { target: { value: "Deep links v2" } })
    fireEvent.keyDown(field, { key: "Enter" })
    expect(d.of("renameFolder")[0]!.input).toEqual({ folder: "f-deep", label: "Deep links v2" })

    openMenu(verbs.getByRole("button", { name: "Sort" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Newest" }))
    expect(d.of("sortFolder")[0]!.input).toEqual({ by: "newest" })
  })

  test("a refusal is the station's own words, on the page", async () => {
    const d = daemon()
    d.dispatch = async (action: string) => {
      if (action === "fileWorker") throw new Error("A Worker files itself and the Workers it delegated — TEN-9 is neither.")
      return {}
    }
    const { view } = foldered(d)
    const grip = view.getByRole("button", { name: "Carry Fix the wheel focus ring" })
    fireEvent.keyDown(grip, { key: " " })
    fireEvent.keyDown(grip, { key: "ArrowDown", altKey: true })
    fireEvent.keyDown(grip, { key: "Enter" })
    await waitFor(() => expect(view.getByText(/TEN-9 is neither/)).toBeDefined())
  })

  test("no grip stands while the page is grouped by anything else", () => {
    const { view, verbs } = foldered(daemon())
    expect(view.queryAllByRole("button", { name: /^Carry / })).toHaveLength(2)
    openMenu(verbs.getByRole("button", { name: "Group by" }))
    fireEvent.click(view.getByRole("menuitem", { name: "By state" }))
    expect(view.queryAllByRole("button", { name: /^Carry / })).toHaveLength(0)
  })
})

describe("the grouping the sidebar follows", () => {
  test("the page opens the way the station last published, and choosing tells it", () => {
    const d = daemon()
    const titleActions = document.createElement("span")
    document.body.append(titleActions)
    const view = render(
      <TendViewProvider runtime={{ ...runtime, titleActions }}>
        <WorkersView draw={draw({ folders: { ...folders, grouping: "folder" } })} sessions={[fix, bare]} frame={null} dispatch={d.dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    expect(view.container.querySelector("[data-folder='f-deep']")).not.toBeNull()
    openMenu(view.getByRole("button", { name: "Group by" }))
    fireEvent.click(view.getByRole("menuitem", { name: "By branch" }))
    expect(d.of("groupWorkers")[0]!.input).toEqual({ by: "branch" })
    expect(view.container.querySelector("[data-folder='f-deep']")).toBeNull()
  })
})

describe("what the sidebar is told", () => {
  test("only a foldered page publishes groups, and they carry sessions in the folder's order", () => {
    expect(present({ draw: draw({ folders }), sessions: [], now: 0 }).grouping).toBeUndefined()
    const grouped = present({ draw: draw({ folders: { ...folders, grouping: "folder" } }), sessions: [], now: 0 }).grouping
    expect(grouped).toEqual([
      { id: "f-deep", label: "Deep links", sessions: [fix.id] },
      { id: "f-empty", label: "Notifications", sessions: [] },
    ])
  })
})

describe("the way back out of a folder", () => {
  test("Unfiled stands as a place to drop while something is carried, even with nothing in it", () => {
    const d = daemon()
    const everyoneFiled = {
      ...folders,
      filed: {
        "s-fix": { folder: "f-deep", place: 0, lastSeen: "2026-09-10T00:00:00.000Z" },
        "s-bare": { folder: "f-deep", place: 1, lastSeen: "2026-09-10T00:00:00.000Z" },
      },
      grouping: "folder",
    }
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={draw({ folders: everyoneFiled })} sessions={[fix, bare]} frame={null} dispatch={d.dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    expect(view.container.querySelector("[data-folder='unfiled']")).toBeNull()
    const grip = view.getByRole("button", { name: "Carry Fix the wheel focus ring" })
    fireEvent.keyDown(grip, { key: " " })
    expect(view.container.querySelector("[data-folder='unfiled']")).not.toBeNull()
    fireEvent.keyDown(grip, { key: "ArrowDown", altKey: true })
    fireEvent.keyDown(grip, { key: "ArrowDown", altKey: true })
    fireEvent.keyDown(grip, { key: "Enter" })
    expect(d.of("fileWorker")[0]!.input).toEqual({ workerId: "s-fix" })
  })
})


describe("Workers composed tool presentation", () => {
  const receipt = { kind: "file-cue", version: 1, sessionId: fix.id, at: "2026-09-14T08:00:00.000Z", target: { machine, root: "worker:s-fix", rootPath: "/repo", path: "src/a.ts" }, observedRevision: "a".repeat(64) }
  const facts = (): ConversationToolBodyProps => ({ tool: { sessionId: fix.id, epoch: 1, entryKey: "entry", toolCallId: "call", toolName: "tend", call: null, result: { content: [], details: receipt, isError: false, completeness: "complete" }, partialText: null, phase: "completed" }, fallback: <p>Host generic fallback</p>, Diff: () => <textarea aria-label="Diff annotation" defaultValue="" /> })
  test("outside a desk a valid receipt is readable with no return link", () => {
    const Body = conversation.ToolBody
    const view = render(<Body {...facts()} />)
    expect(view.getByText("Pointed to src/a.ts")).toBeDefined()
    expect(view.queryByRole("button", { name: "Reveal file" })).toBeNull()
  })
  test("unmatched facts retain Pi presentation and its stable Diff, then generic fallback", () => {
    const Body = conversation.ToolBody
    const props = facts()
    const editTool: ConversationToolBodyProps["tool"] = { ...props.tool, toolName: "edit", call: { arguments: { path: "file.ts", oldText: "old", newText: "new" }, completeness: "complete" }, result: { content: [{ type: "text", text: "edited" }], details: null, isError: false, completeness: "complete" as const } }
    const edited = { ...props, tool: editTool }
    const view = render(<Body {...edited} />)
    const note = view.getByRole("textbox", { name: "Diff annotation" }) as HTMLTextAreaElement
    fireEvent.input(note, { target: { value: "preserved annotation" } })
    view.rerender(<Body {...edited} tool={{ ...edited.tool }} />)
    expect(view.getByRole("textbox", { name: "Diff annotation" })).toBe(note)
    expect(note.value).toBe("preserved annotation")
    view.rerender(<Body {...edited} tool={{ ...edited.tool, toolName: "unknown" }} />)
    expect(view.getByText("Host generic fallback")).toBeDefined()
  })
  test("the Workers desk supplies only a stable ToolBody override with a return callback", () => {
    const seen: unknown[] = []
    const props = facts()
    const Conversation: DeskProps["Conversation"] = ({ presentation }) => {
      seen.push(presentation)
      const Body = presentation?.ToolBody ?? conversation.ToolBody
      return <Body {...props} />
    }
    const inputs = { ...deskProps(fix.id, daemon()), Conversation }
    const view = render(<Desk {...inputs} />)
    expect(view.getByRole("button", { name: "Reveal file" })).toBeDefined()
    const first = seen.at(-1) as { ToolBody: unknown }
    expect(Object.keys(first)).toEqual(["ToolBody"])
    view.rerender(<Desk {...inputs} />)
    expect((seen.at(-1) as { ToolBody: unknown }).ToolBody).toBe(first.ToolBody)
  })
})


describe("a New worker draft on its desk", () => {
  const drafting = { ...session("w-draft", "worker:slot-a · New worker"), unlisted: true as const }
  const region = draw({ repositories: ["brian/tend"], defaultRepository: "brian/tend", drafts: [{ slot: "slot-a", workspace: { mode: "isolated", repository: "brian/tend", branch: "main" } }] })

  test("its head is where it works; another place starts it over there and the desk moves to the new session", async () => {
    const calls: Array<{ action: string; input: object }> = []
    const dispatch = async (action: string, input: object) => { calls.push({ action, input }); return { slot: "slot-b" } }
    const opened: Array<{ key: string; how: string | undefined }> = []
    const mount = (people: Session[]) => <TendViewProvider runtime={runtime}><Desk {...deskProps(drafting.id, daemon(), opened)} sessions={people} draw={region} dispatch={dispatch} Conversation={HeadConversation} /></TendViewProvider>
    const view = render(mount([fix, drafting]))
    const head = view.container.querySelector("[data-draft-head]") as HTMLElement
    expect(within(head).getByRole("button", { name: "brian/tend" })).toBeDefined()
    fireEvent.click(within(head).getByRole("button", { name: "Fresh clone of main" }))
    fireEvent.click(view.getByRole("menuitem", { name: "No checkout" }))
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0]).toMatchObject({ action: "prestart", input: { workspace: { mode: "conversation" } } })
    const next = { ...session("w-next", "worker:slot-b · New worker"), unlisted: true as const }
    view.rerender(mount([fix, drafting, next]))
    await waitFor(() => expect(opened).toContainEqual({ key: sessionKey(next.id), how: "replace" }))
    expect(calls[1]).toEqual({ action: "discardDraft", input: { slot: "slot-a" } })
  })

  const presence = (calls: Array<{ action: string; input: object }>) => {
    const dispatch = async (action: string, input: object) => { calls.push({ action, input }); return {} }
    return (people: Session[], active: boolean, key = "desk") => <TendViewProvider runtime={runtime}><Desk key={key} {...deskProps(drafting.id, daemon())} active={active} sessions={people} draw={region} dispatch={dispatch} Conversation={HeadConversation} /></TendViewProvider>
  }

  test("stepping away rests it: its tab put behind another", async () => {
    const calls: Array<{ action: string; input: object }> = []
    const mount = presence(calls)
    const view = render(mount([fix, drafting], true))
    expect(calls).toEqual([])
    view.rerender(mount([fix, drafting], false))
    await waitFor(() => expect(calls).toEqual([{ action: "restDraft", input: { slot: "slot-a" } }]))
  })

  test("stepping away rests it: its desk closed", async () => {
    const calls: Array<{ action: string; input: object }> = []
    render(presence(calls)([fix, drafting], true)).unmount()
    await waitFor(() => expect(calls).toEqual([{ action: "restDraft", input: { slot: "slot-a" } }]))
  })

  test("back on its screen, a rested draft stands again", async () => {
    const calls: Array<{ action: string; input: object }> = []
    const mount = presence(calls)
    const rested = { ...drafting, alive: false }
    const view = render(mount([fix, rested], false))
    view.rerender(mount([fix, rested], true))
    await waitFor(() => expect(calls).toEqual([{ action: "reviveDraft", input: { slot: "slot-a" } }]))
  })

  test("a desk that stands again in the same commit is not stepping away", async () => {
    const calls: Array<{ action: string; input: object }> = []
    const mount = presence(calls)
    const view = render(mount([fix, drafting], true, "first"))
    view.rerender(mount([fix, drafting], true, "again"))
    await Promise.resolve()
    expect(calls).toEqual([])
  })

  test("a sent Worker's desk is no draft's: leaving it rests nothing", async () => {
    const calls: Array<{ action: string; input: object }> = []
    const mount = presence(calls)
    const locked = { ...drafting, unlisted: undefined }
    const view = render(mount([fix, drafting], true))
    view.rerender(mount([fix, locked], true))
    view.rerender(mount([fix, locked], false))
    view.unmount()
    await Promise.resolve()
    expect(calls).toEqual([])
  })

  test("Discard draft lets it go and closes its desk", async () => {
    const calls: Array<{ action: string; input: object }> = []
    const dispatch = async (action: string, input: object) => { calls.push({ action, input }); return {} }
    const opened: Array<{ key: string; how: string | undefined }> = []
    const view = render(<TendViewProvider runtime={runtime}><Desk {...deskProps(drafting.id, daemon(), opened)} sessions={[fix, drafting]} draw={region} dispatch={dispatch} Conversation={HeadConversation} /></TendViewProvider>)
    fireEvent.click(view.getByRole("button", { name: "Discard draft" }))
    expect(calls).toEqual([{ action: "discardDraft", input: { slot: "slot-a" } }])
    expect(opened).toContainEqual({ key: "(closed)", how: undefined })
  })

  test("a locked Worker's desk is no draft: no head of choices, and leaving it lets nothing go", async () => {
    const calls: Array<{ action: string; input: object }> = []
    const dispatch = async (action: string, input: object) => { calls.push({ action, input }); return {} }
    const locked = { ...drafting, unlisted: undefined }
    const view = render(<TendViewProvider runtime={runtime}><Desk {...deskProps(locked.id, daemon())} sessions={[fix, locked]} draw={region} dispatch={dispatch} Conversation={HeadConversation} /></TendViewProvider>)
    expect(view.container.querySelector("[data-draft-head]")).toBeNull()
    view.unmount()
    await new Promise((resolve) => setTimeout(resolve, 1_100))
    expect(calls).toEqual([])
  })
})


describe("New worker at the press", () => {
  afterEach(() => { act(() => forgetPendingDraft()) })
  const region = draw({ repositories: ["brian/tend"], defaultRepository: "brian/tend" })
  const claude = (id: string, displayName: string, createdAt: string, model: string, thinkingLevel: string): Session => ({
    ...session(id, displayName),
    createdAt,
    conversation: { program: "claude-code", programLabel: "Claude Code", status: "idle", revision: 1, epoch: 1, pendingRequests: 0, model, thinkingLevel } as Session["conversation"],
  })
  const older = claude("w-old", "An older Worker", "2026-10-01T10:00:00.000Z", "Sonnet 5.5", "low")
  const newest = claude("w-newest", "The newest Worker", "2026-10-02T10:00:00.000Z", "Opus 5.5 (Claude Code's default)", "medium")
  const stationWith = (people: Session[]): TendViewRuntime => ({
    ...runtime,
    station: { ...runtime.station, agent: "claude-code", agentLabel: "Claude Code", launchPreview: {
      program: { id: "codex", label: "Codex" },
      model: { kind: "named", value: "gpt-policy", name: "GPT Policy" },
      effort: { kind: "named", name: "high" },
    }, draw: region, sessions: people } as TendViewRuntime["station"],
  })
  const slowDaemon = () => {
    const calls: Array<{ action: string; input: object }> = []
    let answer: (value: object) => void = () => {}
    let refuse: (error: Error) => void = () => {}
    const dispatch = (action: string, input: object): Promise<object> => {
      calls.push({ action, input })
      if (action !== "newWorker" && action !== "prestart") return Promise.resolve({})
      return new Promise((resolve, reject) => { answer = resolve; refuse = reject })
    }
    return { calls, dispatch, answer: (value: object) => answer(value), refuse: (error: Error) => refuse(error) }
  }
  const newWorkerDesk = (d: ReturnType<typeof slowDaemon>, people: Session[], opened: Array<{ key: string; how: string | undefined }>) =>
    <TendViewProvider runtime={stationWith(people)}>
      <Desk {...deskProps(NEW_WORKER_DESK, daemon(), opened)} draw={region} sessions={people} dispatch={d.dispatch} Conversation={HeadConversation} />
    </TendViewProvider>

  test("the press opens the draft's desk at once, before the daemon answers", async () => {
    const titleActions = document.createElement("span")
    document.body.append(titleActions)
    const opened: Array<{ readonly key: string; readonly how: string | undefined }> = []
    const d = slowDaemon()
    render(<TendViewProvider runtime={{ ...stationWith([fix, bare]), titleActions }}>
      <WorkersView draw={region} sessions={[fix, bare]} frame={null} dispatch={d.dispatch} stage={stageOf(opened, [])} />
    </TendViewProvider>)
    fireEvent.click(within(titleActions).getByRole("button", { name: "New worker" }))
    expect(opened).toEqual([{ key: NEW_WORKER_DESK, how: undefined }])
    expect(d.calls[0]).toMatchObject({ action: "newWorker", input: { workspace: { mode: "isolated", repository: "brian/tend", branch: "main" } } })
    titleActions.remove()
  })

  test("its composer wears the policy's real program, model and effort before spawn answers, not the newest session's", () => {
    const d = slowDaemon()
    const view = render(newWorkerDesk(d, [older, newest], []))
    const composer = view.container.querySelector("[data-composer]") as HTMLElement
    expect(within(composer).getByRole("img", { name: "Codex" })).toBeDefined()
    expect(within(composer).getByText("GPT Policy")).toBeDefined()
    expect(within(composer).getByText("high")).toBeDefined()
    expect(within(composer).queryByText("Opus 5.5")).toBeNull()
    expect(view.queryByText(/Default/)).toBeNull()
    expect(within(view.container.querySelector("[data-draft-head]") as HTMLElement).getByRole("button", { name: "Fresh clone of main" })).toBeDefined()
  })

  test("the policy's names appear even with no existing Workers to copy", () => {
    const view = render(newWorkerDesk(slowDaemon(), [], []))
    const composer = view.container.querySelector("[data-composer]") as HTMLElement
    expect(within(composer).getByRole("img", { name: "Codex" })).toBeDefined()
    expect(within(composer).getByText("GPT Policy")).toBeDefined()
    expect(within(composer).getByText("high")).toBeDefined()
  })

  test("a draft waiting on its clone shows its saved unknown choices immediately, not today's different policy", () => {
    const d = slowDaemon()
    const drafted = { ...region, drafts: [{ slot: "held", workspace: { mode: "isolated" as const, repository: "brian/tend", branch: "main" }, launchPreview: {
      program: { id: "claude-code", label: "Claude Code" }, model: { kind: "unknown" as const }, effort: { kind: "unknown" as const },
    } }] }
    const view = render(<TendViewProvider runtime={stationWith([newest])}>
      <Desk {...deskProps(NEW_WORKER_DESK, daemon())} draw={drafted} sessions={[newest]} dispatch={d.dispatch} Conversation={HeadConversation} />
    </TendViewProvider>)
    const composer = view.container.querySelector("[data-composer]") as HTMLElement
    expect(within(composer).getByRole("img", { name: "Claude Code" })).toBeDefined()
    expect(within(composer).getByText("Model not known yet")).toBeDefined()
    expect(within(composer).getByText("Effort not known yet")).toBeDefined()
    expect(within(composer).queryByText("GPT Policy")).toBeNull()
  })

  test("a reopened draft's standing session supplies its current model and effort, not its old launch or current policy", () => {
    const d = slowDaemon()
    const saved = { slot: "own", workspace: { mode: "isolated" as const, repository: "brian/tend", branch: "main" }, launchPreview: {
      program: { id: "claude-code", label: "Claude Code" }, model: { kind: "named" as const, value: "sonnet", name: "Sonnet" }, effort: { kind: "named" as const, name: "medium" },
    } }
    const waiting = { ...region, drafts: [saved] }
    const own = { ...claude("w-own", "worker:own · New worker", "2026-10-01T11:00:00.000Z", "Opus now", "high"), unlisted: true as const }
    const dispatch = (action: string, input: object): Promise<object> => action === "holdDraftWords" ? new Promise(() => {}) : d.dispatch(action, input)
    const mount = (people: Session[], drawn: WorkerRegion) => <TendViewProvider runtime={stationWith(people)}>
      <Desk {...deskProps(NEW_WORKER_DESK, daemon())} draw={drawn} sessions={people} dispatch={dispatch} Conversation={HeadConversation} />
    </TendViewProvider>
    const view = render(mount([newest], waiting))
    fireEvent.change(view.getByRole("textbox", { name: "Message" }), { target: { value: "Keep these words" } })
    view.rerender(mount([newest, own], { ...waiting, drafts: [{ ...saved, sessionId: own.id }] }))
    const composer = view.container.querySelector("[data-composer]") as HTMLElement
    expect(within(composer).getByRole("img", { name: "Claude Code" })).toBeDefined()
    expect(within(composer).getByText("Opus now")).toBeDefined()
    expect(within(composer).getByText("high")).toBeDefined()
    expect(within(composer).queryByText("Sonnet")).toBeNull()
    expect(within(composer).queryByText("GPT Policy")).toBeNull()
  })

  test("the accepted launch updates a stale optimistic face without dropping the words typed while it waited", async () => {
    const d = slowDaemon()
    const view = render(newWorkerDesk(d, [], []))
    fireEvent.change(view.getByRole("textbox", { name: "Message" }), { target: { value: "Keep the draft" } })
    await act(async () => { d.answer({ slot: "new-slot", launchPreview: {
      program: { id: "claude-code", label: "Claude Code" }, model: { kind: "named", value: "sonnet", name: "Sonnet 5.5" }, effort: { kind: "named", name: "medium" },
    } }) })
    const composer = view.container.querySelector("[data-composer]") as HTMLElement
    expect(within(composer).getByRole("img", { name: "Claude Code" })).toBeDefined()
    expect(within(composer).getByText("Sonnet 5.5")).toBeDefined()
    expect(within(composer).getByText("medium")).toBeDefined()
    expect((view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value).toBe("Keep the draft")
  })

  test("words typed while the session is made wait in its composer; the desk becomes the session's when it stands", async () => {
    const d = slowDaemon()
    const opened: Array<{ key: string; how: string | undefined }> = []
    const view = render(newWorkerDesk(d, [newest], opened))
    fireEvent.change(view.getByRole("textbox", { name: "Message" }), { target: { value: "Fix the flaky test" } })
    await act(async () => { d.answer({ status: "accepted", slot: "new-slot" }) })
    expect(opened).toEqual([])
    const standing = { ...session("w-new", "worker:new-slot · New worker"), unlisted: true as const }
    view.rerender(newWorkerDesk(d, [newest, standing], opened))
    await waitFor(() => expect(opened).toEqual([{ key: sessionKey("w-new"), how: "replace" }]))
    expect(d.calls.at(-1)).toEqual({ action: "holdDraftWords", input: { workerId: "w-new", words: "Fix the flaky test" } })
  })

  test("words sent before the session stands go the moment it stands", async () => {
    const d = slowDaemon()
    const opened: Array<{ key: string; how: string | undefined }> = []
    const view = render(newWorkerDesk(d, [newest], opened))
    fireEvent.change(view.getByRole("textbox", { name: "Message" }), { target: { value: "Fix the flaky test" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    expect(view.getByText("Fix the flaky test")).toBeDefined()
    await act(async () => { d.answer({ status: "accepted", slot: "new-slot" }) })
    const standing = { ...session("w-new", "worker:new-slot · New worker"), unlisted: true as const }
    view.rerender(newWorkerDesk(d, [newest, standing], opened))
    await waitFor(() => expect(d.calls.at(-1)).toMatchObject({ action: "replyToWorker", input: { workerId: "w-new", text: "Fix the flaky test", requestId: expect.any(String) } }))
    expect(opened).toEqual([{ key: sessionKey("w-new"), how: "replace" }])
  })

  test("a rejected first send keeps its words and refusal on the draft, and retry opens the Worker only after delivery", async () => {
    const opened: Array<{ key: string; how: string | undefined }> = []
    const first = Promise.withResolvers<object>()
    const second = Promise.withResolvers<object>()
    let deliveries = 0
    const d = {
      dispatch: (action: string): Promise<object> => {
        if (action === "newWorker") return Promise.resolve({ slot: "new-slot" })
        if (action === "replyToWorker") return ++deliveries === 1 ? first.promise : second.promise
        return Promise.resolve({})
      },
    }
    const mount = (people: Session[]) => <TendViewProvider runtime={stationWith(people)}>
      <Desk {...deskProps(NEW_WORKER_DESK, daemon(), opened)} draw={region} sessions={people} dispatch={d.dispatch} Conversation={HeadConversation} />
    </TendViewProvider>
    const view = render(mount([newest]))
    fireEvent.change(view.getByRole("textbox", { name: "Message" }), { target: { value: "Fix the flaky test" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    const standing = { ...session("w-new", "worker:new-slot · New worker"), unlisted: true as const }
    await act(async () => { view.rerender(mount([newest, standing])) })
    expect(opened).toEqual([])
    await act(async () => { first.reject(new Error("The Worker could not receive the message.")) })
    expect(opened).toEqual([])
    expect(view.getByRole("alert").textContent).toBe("The Worker could not receive the message.")
    expect((view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value).toBe("Fix the flaky test")
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    expect(opened).toEqual([])
    await act(async () => { second.resolve({}) })
    expect(opened).toEqual([{ key: sessionKey("w-new"), how: "replace" }])
  })

  test("a refused draft hold keeps edited words here until a successful retry moves them into the session composer", async () => {
    const opened: Array<{ key: string; how: string | undefined }> = []
    let holds = 0
    const d = {
      dispatch: (action: string): Promise<object> => {
        if (action === "newWorker") return Promise.resolve({ slot: "new-slot" })
        if (action === "holdDraftWords") return ++holds === 1 ? Promise.reject(new Error("The draft could not be saved.")) : Promise.resolve({})
        return Promise.resolve({})
      },
    }
    const mount = (people: Session[]) => <TendViewProvider runtime={stationWith(people)}>
      <Desk {...deskProps(NEW_WORKER_DESK, daemon(), opened)} draw={region} sessions={people} dispatch={d.dispatch} Conversation={HeadConversation} />
    </TendViewProvider>
    const view = render(mount([newest]))
    fireEvent.change(view.getByRole("textbox", { name: "Message" }), { target: { value: "Keep this draft" } })
    const standing = { ...session("w-new", "worker:new-slot · New worker"), unlisted: true as const }
    await act(async () => { view.rerender(mount([newest, standing])) })
    expect(opened).toEqual([])
    expect(view.getByRole("alert").textContent).toBe("The draft could not be saved.")
    expect((view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value).toBe("Keep this draft")
    fireEvent.click(view.getByRole("button", { name: "Keep draft and open Worker" }))
    await waitFor(() => expect(opened).toEqual([{ key: sessionKey("w-new"), how: "replace" }]))
  })

  test("words typed while the first send awaits its answer are kept until the new draft is acknowledged", async () => {
    const opened: Array<{ key: string; how: string | undefined }> = []
    const first = Promise.withResolvers<object>()
    const later = Promise.withResolvers<object>()
    const calls: string[] = []
    const dispatch = (action: string): Promise<object> => {
      calls.push(action)
      if (action === "newWorker") return Promise.resolve({ slot: "new-slot" })
      if (action === "replyToWorker") return first.promise
      if (action === "holdDraftWords") return later.promise
      return Promise.resolve({})
    }
    const mount = (people: Session[]) => <TendViewProvider runtime={stationWith(people)}>
      <Desk {...deskProps(NEW_WORKER_DESK, daemon(), opened)} draw={region} sessions={people} dispatch={dispatch} Conversation={HeadConversation} />
    </TendViewProvider>
    const view = render(mount([newest]))
    fireEvent.change(view.getByRole("textbox", { name: "Message" }), { target: { value: "First task" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    const standing = { ...session("w-new", "worker:new-slot · New worker"), unlisted: true as const }
    await act(async () => { view.rerender(mount([newest, standing])) })
    fireEvent.change(view.getByRole("textbox", { name: "Message" }), { target: { value: "One more detail" } })
    await act(async () => { first.resolve({}) })
    expect(calls).toContain("holdDraftWords")
    expect(opened).toEqual([])
    expect((view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value).toBe("One more detail")
    await act(async () => { later.resolve({}) })
    expect(opened).toEqual([{ key: sessionKey("w-new"), how: "replace" }])
  })

  test("a refusal stands beside the draft, its words kept, and Discard is the way out", async () => {
    const d = slowDaemon()
    const opened: Array<{ key: string; how: string | undefined }> = []
    const view = render(newWorkerDesk(d, [newest], opened))
    fireEvent.change(view.getByRole("textbox", { name: "Message" }), { target: { value: "Keep these words" } })
    await act(async () => { d.refuse(new Error("The managed workspace repository is invalid.")) })
    expect(view.getByRole("alert").textContent).toBe("The managed workspace repository is invalid.")
    expect((view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value).toBe("Keep these words")
    fireEvent.click(view.getByRole("button", { name: "Discard draft" }))
    expect(opened).toEqual([{ key: "(closed)", how: undefined }])
  })

  test("discarded before the daemon named the draft, the draft goes the moment it is named", async () => {
    const d = slowDaemon()
    const view = render(newWorkerDesk(d, [newest], []))
    fireEvent.click(view.getByRole("button", { name: "Discard draft" }))
    await act(async () => { d.answer({ status: "accepted", slot: "late-slot" }) })
    expect(d.calls.at(-1)).toEqual({ action: "discardDraft", input: { slot: "late-slot" } })
  })

  test("the draft stepped away from opens again at once, its own session's desk", async () => {
    const d = slowDaemon()
    const opened: Array<{ key: string; how: string | undefined }> = []
    const kept = { ...session("w-kept", "worker:kept · New worker"), unlisted: true as const }
    const drafted = { ...region, drafts: [{ slot: "kept", workspace: { mode: "isolated" as const, repository: "brian/tend", branch: "main" } }] }
    render(<TendViewProvider runtime={stationWith([newest, kept])}>
      <Desk {...deskProps(NEW_WORKER_DESK, daemon(), opened)} draw={drafted} sessions={[newest, kept]} dispatch={d.dispatch} Conversation={HeadConversation} />
    </TendViewProvider>)
    await waitFor(() => expect(opened).toEqual([{ key: sessionKey("w-kept"), how: "replace" }]))
  })

  test("a workspace chosen before the session stands starts the draft over there once it does", async () => {
    const d = slowDaemon()
    const opened: Array<{ key: string; how: string | undefined }> = []
    const view = render(newWorkerDesk(d, [newest], opened))
    fireEvent.click(view.getByRole("button", { name: "Fresh clone of main" }))
    fireEvent.click(view.getByRole("menuitem", { name: "No checkout" }))
    await act(async () => { d.answer({ status: "accepted", slot: "first" }) })
    const first = { ...session("w-first", "worker:first · New worker"), unlisted: true as const }
    view.rerender(newWorkerDesk(d, [newest, first], opened))
    await waitFor(() => expect(d.calls.at(-1)).toMatchObject({ action: "prestart", input: { workspace: { mode: "conversation" } } }))
    expect(d.calls).toContainEqual({ action: "discardDraft", input: { slot: "first" } })
    expect(opened).toEqual([])
  })
})
