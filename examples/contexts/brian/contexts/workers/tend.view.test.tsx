/**
 * The Workers page and desk after pairing landed (docs/pairing-on-workers.md),
 * in happy-dom over a draw built by hand: a row has one destination — its
 * Worker's desk, here on press, beside on ▣, a new tab on ⌘-click; a
 * Worker whose agent cued wears the cue as a chip, never a jump; the `Desk`
 * export is the Worker desk over that Worker's own root — its name
 * over `Worker · machine · repo · branch`, its clone's tree, every call
 * naming its root — and a Worker without a workspace has no Files. The
 * presentation titles each Worker's desk with the Worker's own name, so a
 * desk tab never prints the session id.
 */

import { openMenu, setScreenWidth } from "../../testing/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, waitForElementToBeRemoved, within } from "@testing-library/react"
import { useEffect, useState, type ComponentProps, type ReactNode } from "react"

import { askFollowThrough, sessionKey, TendViewProvider, type ConversationToolBodyProps, type DeskProps, type RegionProps, type RegionStage, type RegionStart, type TendViewRuntime } from "tend/kit"
import { standKit } from "../../../../../packages/kit/test-support/render-on-clock"

import WorkersView, { Desk, present, conversation } from "./tend.view"
import type { WorkerRegion } from "./context"
import type { WorkerCard, WorkerSummary } from "./controller"
import { cloneDeletion } from "./clone-deletion"
import { NO_FILES } from "./desk/worker-desk"
import type { DeskReveal } from "./lib/desk-types"
import type { WorkflowRecord } from "./workflows/workflow-record"
import { planKey, workflowKey } from "./workflows/workflow-panel"
import { IDLE_DAYS } from "./view-model-rows"

afterEach(() => { cleanup(); cloneDeletion.dismiss(); window.sessionStorage.removeItem("tend.workers.new-draft.v1:workers"); })

const machine = "brian@dev.internal"

type Session = RegionProps<WorkerRegion, WorkerCard>["sessions"][number]
const session = (id: string, displayName: string, status: "idle" | "running" = "idle"): Session => ({
  id,
  displayName,
  alive: true,
  machine,
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { context: null, agent: null },
  conversation: { program: "pi", status, revision: 1, epoch: 1, pendingRequests: 0 },
  createdAt: new Date(Date.now() - 14 * 60_000).toISOString(),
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

/** The kit hooks the page reads (`useContextView`, `useSessionAffordances`)
 *  need the shell's runtime around the region. */
const runtime: TendViewRuntime = {
  context: { id: "workers", title: "Workers", updatedRevision: 0, draw: null, view: null, pendingVersion: null, sessions: [], frame: null } as unknown as TendViewRuntime["context"],
  titleId: "workers-title",
}

function FakeConversation({ sessionId }: { readonly sessionId: string; readonly attach?: () => string | null }) {
  return <div data-conversation={sessionId} />
}
function ReplyConversation({ sessionId, onPrompt }: ComponentProps<DeskProps<WorkerRegion, WorkerCard>["Conversation"]>) {
	return <button onClick={() => void onPrompt?.({
		message: "The worker's branch is ready.",
		attachments: [{ type: "file", machine, id: "upload-one", name: "notes.txt", mimeType: "text/plain", sizeBytes: 12 }],
		mode: "steer",
		invocationId: "composer-send-1",
	})}>Send worker reply · {sessionId}</button>
}
function FakeBoards({ address }: { readonly address: { readonly session: string } | { readonly context: string }; readonly boardId?: string }) {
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

test("New worker opens the draft chat in place and its accepted first send opens the arriving session", async () => {
  const titleActions = document.createElement("span")
  document.body.append(titleActions)
  const opened: Array<{ readonly key: string; readonly how: string | undefined }> = []
  const startDraw = draw({ repositories: ["brian/tend"], defaultRepository: "brian/tend" })
  const context = { ...runtime.context, draw: startDraw }
  const start: RegionStart = { agent: { program: "pi", label: "Pi" }, programs: async () => ({ currentProgram: "pi", programs: [] }), run: (_program, submit) => submit() }
  const calls: Array<{ action: string; input: object }> = []
  const dispatch = async (action: string, input: object) => { calls.push({ action, input }); return { status: "accepted", slot: "new-slot" } }
  const renderPage = (region: WorkerRegion, people: Session[]) => <TendViewProvider runtime={{ ...runtime, context: { ...context, draw: region, sessions: people }, titleActions, start }}>
    <WorkersView draw={region} sessions={people} frame={null} dispatch={dispatch} stage={stageOf(opened, [])} />
  </TendViewProvider>
  const view = render(renderPage(startDraw, [fix, bare]))
  fireEvent.click(within(titleActions).getByRole("button", { name: "New worker" }))
  expect(view.getByRole("region", { name: "New worker draft" })).toBeDefined()
  expect((view.getByText("Fix the wheel focus ring").closest("div[style]") as HTMLElement).style.display).toBe("none")
  fireEvent.change(view.getByRole("textbox", { name: "Message" }), { target: { value: "Build the chat first" } })
  fireEvent.click(view.getByRole("button", { name: "Send" }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0]).toEqual({ action: "delegate", input: { role: "frontline", goal: "Build the chat first", workspace: { mode: "isolated", repository: "brian/tend", branch: "main" } } })
  const arriving = session("w-new", "Build the chat first")
  const arrived = draw({ ...startDraw, workers: [...startDraw.workers, worker("new-slot", arriving.id, "Build the chat first", { mode: "isolated", cwd: "/clones/new-slot", repository: "brian/tend", branch: "main" })] })
  view.rerender(renderPage(arrived, [fix, bare, arriving]))
  await waitFor(() => expect(opened).toContainEqual({ key: sessionKey(arriving.id), how: undefined }))
  titleActions.remove()
})

test("consumed Worker draft requests may reuse id 1 and carry each board shape's own prefill", async () => {
  const region = draw({ repositories: ["brian/tend"], defaultRepository: "brian/tend" })
  const opened: Array<{ readonly key: string; readonly how: string | undefined }> = []
  const stage = stageOf(opened, [], sessionKey(fix.id))
  const calls: object[] = []
  const dispatch = async (_action: string, input: object) => { calls.push(input); return { slot: "new-slot" } }
  let consumed = 0
  const context = { ...runtime.context, draw: region, sessions: [fix, bare] }
  const consumeIntake = () => { consumed++ }
  const view = render(<TendViewProvider runtime={{
    ...runtime,
    context,
    intakeRequest: { id: 1, prefill: { prompt: "Look at this shape", link: { session: "owner", board: "board-1", shape: "shape-1" } } },
    consumeIntake,
  }}>
    <WorkersView draw={region} sessions={[fix, bare]} frame={null} dispatch={dispatch} stage={stage} />
  </TendViewProvider>)
  await waitFor(() => expect((view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value).toBe("Look at this shape"))
  expect(opened).toContainEqual({ key: "(closed)", how: undefined })
  expect(consumed).toBe(1)
  view.rerender(<TendViewProvider runtime={{ ...runtime, context, consumeIntake }}>
    <WorkersView draw={region} sessions={[fix, bare]} frame={null} dispatch={dispatch} stage={stage} />
  </TendViewProvider>)
  fireEvent.click(view.getByRole("button", { name: "Workers" }))
  view.rerender(<TendViewProvider runtime={{
    ...runtime, context, consumeIntake,
    intakeRequest: { id: 1, prefill: { prompt: "Review the second shape", link: { session: "owner", board: "board-2", shape: "shape-2" } } },
  }}>
    <WorkersView draw={region} sessions={[fix, bare]} frame={null} dispatch={dispatch} stage={stage} />
  </TendViewProvider>)
  await waitFor(() => expect((view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value).toBe("Review the second shape"))
  expect(consumed).toBe(2)
  fireEvent.click(view.getByRole("button", { name: "Send" }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0]).toMatchObject({ goal: "Review the second shape", link: { session: "owner", board: "board-2", shape: "shape-2" } })
})

/* ————— the page ————— */

/** The station's own settings as the shell lends them: the schema and
 *  values a station declares, plus the two hands — save the file, or hand
 *  the refusal to an agent. */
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
    file: "/Users/sample/.config/tend/contexts/workers/settings.json",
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
    /* The cue is a chip after repo · branch — read from the draw's reveal, keyed by session. */
    const fixRow = view.getByText("Fix the wheel focus ring").closest("[role=button]") as HTMLElement
    expect(within(fixRow).getByText("reveal · focus.tsx · lines 127–130")).toBeDefined()
    expect(within(fixRow).getByText("tend")).toBeDefined()
    const bareRow = view.getByText("Dragged in from elsewhere").closest("[role=button]") as HTMLElement
    expect(within(bareRow).queryByText(/^reveal · /)).toBeNull()
    /* Opening a Worker IS pairing with it, so no row verb says so. */
    expect(within(fixRow).queryByRole("button", { name: "Pair" })).toBeNull()

    /* The row's own press opens this Worker's desk in the focused pane. */
    fireEvent.click(fixRow)
    expect(opened).toEqual([{ key: sessionKey(fix.id), how: "replace" }])

    /* ▣ puts the same desk beside it, and ⌘-click opens it as a new tab. */
    fireEvent.click(within(fixRow).getByRole("button", { name: "Open beside" }))
    fireEvent.click(fixRow, { metaKey: true })
    expect(opened).toEqual([
      { key: sessionKey(fix.id), how: "replace" },
      { key: sessionKey(fix.id), how: "beside" },
      { key: sessionKey(fix.id), how: "tab" },
    ])
    /* Never a session tab, and the key is the one every entry point spells
       for a session (DK-09), so ⌘K and the sidebar land on this same tab. */
    expect(sessions).toEqual([])
    /* Nothing was asked of the daemon for the page. */
    expect(d.calls).toEqual([])
  })

  /* By state folds by what a row means to Brian (WK-01), not by whether a
     process is alive: an ask, a run, a finished lane and a lane left for a
     week stand under four plates, the Done and Idle plates' headers archive
     all of theirs, counted, through the context's archive (review 2 q4), the
     Idle plate says its rule (q3), and a Done row's Archive is a row verb. */
  test("plates by work — Needs you · Working · Done · Idle — Archive all N on Done and Idle archives each of its slots, Idle says its rule, a Done row offers Archive", async () => {
    const hours = (count: number) => new Date(Date.now() - count * 3_600_000).toISOString()
    const asks: Session = { ...session("w-asks", "Which schema?"), conversation: { program: "pi", status: "waiting", revision: 1, epoch: 1, pendingRequests: 1, question: "Which schema should the migration target?" } as Session["conversation"], lastActiveAt: hours(1) }
    const runs: Session = { ...session("w-runs", "Upgrade Bun", "running"), lastActiveAt: hours(1) }
    const done: Session = { ...session("w-done", "Inspect the trace"), lastActiveAt: hours(13) }
    const idleA: Session = { ...session("w-idle-a", "Old brief A"), lastActiveAt: hours(24 * 6) }
    const idleB: Session = { ...session("w-idle-b", "Old brief B"), lastActiveAt: hours(24 * 8) }
    const all = [asks, runs, done, idleA, idleB]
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
    /* The plates, in order, each counting its rows. */
    const plates = view.getAllByRole("button", { expanded: true }).map((plate) => plate.textContent)
    expect(plates).toEqual(["Needs you1", "Working1", "Done1", "Idle2"])
    /* The asking row's second line is the question itself (ledger 127). */
    const asksRow = view.getByText("Which schema?").closest("[role=button]") as HTMLElement
    expect(within(asksRow).getByText("Which schema should the migration target?")).toBeDefined()
    /* The branch chip is the branch's tail, not the whole path (WK-04), less Brian's own login (R3). */
    expect(within(asksRow).getByText("the-4932-review-bot")).toBeDefined()
    /* A Done row's Archive is its lead act (R8): a glyph AT REST in the
       lead slot, the ⋯ beside it, rename and open beside behind hover to
       their left — never a four-glyph cluster. A Working row has no Archive. */
    const doneRow = view.getByText("Inspect the trace").closest("[role=button]") as HTMLElement
    expect(within(doneRow).queryByRole("button", { name: "Archive" })).toBeNull()
    expect(within(doneRow).queryByRole("button", { name: "Rename" })).toBeNull()
    expect(within(doneRow).getByRole("button", { name: "Open beside" }).closest(".opacity-0")).toBeNull()
    const runsRow = view.getByText("Upgrade Bun").closest("[role=button]") as HTMLElement
    expect(within(runsRow).queryByRole("button", { name: "Archive" })).toBeNull()
    /* The ⋯ stands at rest on every row with a session, faint, and the age
       is still the grid's third cell on each (DK-05). */
    for (const each of [asksRow, runsRow, doneRow]) {
      const more = within(each).getByRole("button", { name: "More" })
      expect(more.closest(".opacity-0")).toBeNull()
      expect(more.className.split(" ")).toContain("text-faint")
      expect(each.className).toContain("grid-cols-[14px_minmax(0,1fr)_40px]")
      expect((each.children[2] as HTMLElement).className).toContain("tabular-nums")
      expect(each.children[1]!.contains(more)).toBe(true)
    }
    /* The Idle plate states its rule beside its name. */
    expect(view.getByText(`nothing said for ${IDLE_DAYS}d`)).toBeDefined()
    /* Archive all is a glyph whose words carry its count (R4), on Done and
       Idle, nowhere else; the Idle one archives each idle slot, and no other. */
    expect(view.getAllByRole("button", { name: /^Archive all/ }).map((verb) => [verb.getAttribute("aria-label"), verb.textContent])).toEqual([["Archive all 1", ""], ["Archive all 2", ""]])
    fireEvent.click(view.getByRole("button", { name: "Archive all 2" }))
    await waitFor(() => expect(d.of("archive").map((call) => call.input.slot)).toEqual(["s-w-idle-a", "s-w-idle-b"]))
    /* And the Done plate's Archive all sweeps the same slot. */
    fireEvent.click(view.getByRole("button", { name: "Archive all 1" }))
    await waitFor(() => expect(d.of("archive").map((call) => call.input.slot)).toEqual(["s-w-idle-a", "s-w-idle-b", "s-w-done"]))
  })

  /* Review 2.4 / 2.7: a child's ask bubbles to its parent's row — the
     parent stands under Needs you, amber, and says the count — and the
     asking row itself shows Answer without a hover, which opens its desk
     the way pressing the row does. The parent, amber for its child, has
     no Answer of its own: the child's row carries it. */
  test("a background child's ask files its parent under Needs you with the count; Answer stands on the asking row without hover and opens its desk", () => {
    const hours = (count: number) => new Date(Date.now() - count * 3_600_000).toISOString()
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
    /* One plate: Needs you, holding the parent. */
    expect(view.getAllByRole("button", { expanded: true }).filter((button) => button.textContent?.startsWith("Needs you")).map((plate) => plate.textContent)).toEqual(["Needs you1"])
    const parentRow = view.getByText("Extract sprint grooming").closest("[role=button]") as HTMLElement
    expect(within(parentRow).getByText("needs you · 1 of 2")).toBeDefined()
    expect(within(parentRow).queryByRole("button", { name: "Answer" })).toBeNull()
    /* The asking child's Answer is drawn without a hover and opens its desk. */
    const childRow = view.getByText("deadline worker").closest("[role=button]") as HTMLElement
    const answer = within(childRow).getByRole("button", { name: "Answer" })
    expect(answer.closest(".opacity-0")).toBeNull()
    /* As the row's lead verb (kit F1), not a hover forced on: the row wears
       no hover wash and the maintenance glyphs stay hidden at rest — the ⋯
       alone stands beside the lead (R8). */
    expect(childRow.className.split(" ")).not.toContain("bg-hover")
    expect(within(childRow).queryByRole("button", { name: "Rename" })).toBeNull()
    expect(within(childRow).getByRole("button", { name: "More" }).closest(".opacity-0")).toBeNull()
    fireEvent.click(answer)
    expect(opened).toEqual([{ key: sessionKey(asks.id), how: "replace" }])
    /* The quiet sibling neither asks nor answers. */
    const quietRow = view.getByText("spike worker").closest("[role=button]") as HTMLElement
    expect(within(quietRow).queryByRole("button", { name: "Answer" })).toBeNull()
  })

  /* WK-03: the ⋯ menu is one right-click away; the row's words are not
     for selecting; the whole name and the whole branch ride as tooltips. */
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
    /* fireEvent answers false when the default was prevented — WebKit's menu never shows. */
    expect(fireEvent.contextMenu(row, { clientX: 240, clientY: 96 })).toBe(false)
    expect(menus).toEqual([{ id: fix.id, at: { x: 240, y: 96 } }])
    expect(row.className.split(" ")).toContain("select-none")
    expect(view.getByText("Fix the wheel focus ring").getAttribute("title")).toBe("Fix the wheel focus ring")
    expect(view.getByText("the-4932-review-bot").getAttribute("title")).toBe("feature/brian/the-4932-review-bot")
  })

  /* R1: a monitored Worker wears one chip over all its monitors, never one
     per monitor; the monitors themselves stand in the chip's title. */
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
    /* Amber once one needs a look (R1) — the chip's own tone, through the kit. */
    expect(chip.getAttribute("data-tone")).toBe("amber")
    expect(within(fixRow).queryByText(/^monitor · /)).toBeNull()
    expect(within(fixRow).queryByText("lint")).toBeNull()
  })

  /* R3: the draw says whose login the branches carry; the chip drops it
     and keeps the whole branch as its title, and By branch still folds on
     the whole branch, never the chip. */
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

  /* Fable's missed list: the two Clear presses were the page's only worded
     presses without a glyph. Both wear ✕ now, and both still archive. */
  test("Clear on a lost launch and Clear failed (N) in the header carry a glyph and archive the slot", async () => {
    const lost: WorkerSummary = { ...worker("s-lost", "w-lost", "Port the guards", undefined), sessionId: null, state: "failed", failure: { at: fix.createdAt!, message: "spawn refused" } }
    const region = draw({
      groups: [{ head: { kind: "frontline", sessionId: null, slot: "s-lost", goal: "Port the guards" }, members: [{ slot: "s-lost", sessionId: null, role: "frontline", depth: 0, status: "failed", goal: "Port the guards" }] }],
      workers: [lost],
      files: {},
      reveal: {},
    })
    const d = daemon()
    /* The header's verbs live in the shell's title slot; the harness lends one. */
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
    fireEvent.click(clear)
    await waitFor(() => expect(d.of("archive").map((call) => call.input.slot)).toEqual(["s-lost"]))
    fireEvent.click(clearFailed)
    await waitFor(() => expect(d.of("archive").map((call) => call.input.slot)).toEqual(["s-lost", "s-lost"]))
    titleActions.remove()
  })

  /* WK-03: a set of rows, built from the focused row by shift-click or
     ⇧↓, archived or killed once from the strip over the plates. */
  test("shift-click selects a range from the focused row, the strip's Archive archives each slot, ⇧↓ extends, Kill confirms then kills each session, Esc clears", async () => {
    const hours = (count: number) => new Date(Date.now() - count * 3_600_000).toISOString()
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
    const killed: string[] = []
    const focusedRows: Array<string | null> = []
    const affordances = { kill: (which: { id: string }) => killed.push(which.id) } as unknown as NonNullable<TendViewRuntime["affordances"]>
    const view = render(
      <TendViewProvider runtime={{ ...runtime, affordances }}>
        <WorkersView draw={region} sessions={all} frame={null} dispatch={async (action, input) => (action === "archive" ? (d.calls.push({ action, input: input as Record<string, unknown> }), {}) : d.dispatch(action, input))} stage={{ ...stageOf([], []), focusRow: (id) => focusedRows.push(id) }} />
      </TendViewProvider>,
    )
    const rowOf = (name: string) => view.getByText(name).closest("[role=button]") as HTMLElement
    expect(view.queryByRole("toolbar", { name: "Selection" })).toBeNull()
    /* Focus Alpha (the shell hears it, A7a), then shift-click Charlie: the
       range is Alpha … Charlie, drawn selected, and nothing opened. */
    act(() => rowOf("Alpha").focus())
    expect(focusedRows).toEqual([all[0]!.id])
    fireEvent.mouseDown(rowOf("Charlie"), { shiftKey: true })
    fireEvent.click(rowOf("Charlie"), { shiftKey: true })
    const strip = view.getByRole("toolbar", { name: "Selection" })
    expect(within(strip).getByText("3 selected")).toBeDefined()
    expect(names.map((name) => rowOf(name).hasAttribute("data-selected"))).toEqual([true, true, true, false])
    /* The ring followed the press to Charlie, so ⇧↓ goes on from there: the
       range grows one row down and the ring moves with it. */
    expect(document.activeElement).toBe(rowOf("Charlie"))
    fireEvent.keyDown(rowOf("Charlie"), { key: "ArrowDown", shiftKey: true })
    expect(document.activeElement).toBe(rowOf("Delta"))
    expect(within(strip).getByText("4 selected")).toBeDefined()
    expect(names.map((name) => rowOf(name).hasAttribute("data-selected"))).toEqual([true, true, true, true])
    /* Esc lets it go; a fresh shift-click without a focused anchor selects the row alone. */
    fireEvent.keyDown(rowOf("Delta"), { key: "Escape" })
    expect(view.queryByRole("toolbar", { name: "Selection" })).toBeNull()
    expect(names.some((name) => rowOf(name).hasAttribute("data-selected"))).toBe(false)
    act(() => rowOf("Delta").blur())
    fireEvent.click(rowOf("Delta"), { shiftKey: true })
    expect(within(view.getByRole("toolbar", { name: "Selection" })).getByText("1 selected")).toBeDefined()
    fireEvent.mouseDown(rowOf("Bravo"), { shiftKey: true })
    fireEvent.click(rowOf("Bravo"), { shiftKey: true })
    expect(within(view.getByRole("toolbar", { name: "Selection" })).getByText("3 selected")).toBeDefined()
    /* Kill asks once for the set, then kills each session through the shell's verb. */
    fireEvent.click(within(view.getByRole("toolbar", { name: "Selection" })).getByRole("button", { name: "Kill" }))
    const dialog = view.getByText("Kill 3 workers?").closest("[role=alertdialog]") as HTMLElement
    expect(killed).toEqual([])
    fireEvent.click(within(dialog).getByRole("button", { name: "Kill" }))
    expect(killed).toEqual([all[1]!.id, all[2]!.id, all[3]!.id])
    expect(view.queryByRole("toolbar", { name: "Selection" })).toBeNull()
    /* The dialog gave the ring back to Bravo; a shift-click up to Alpha
       selects the two, and Archive from the strip archives each slot in
       order. */
    expect(document.activeElement).toBe(rowOf("Bravo"))
    fireEvent.mouseDown(rowOf("Alpha"), { shiftKey: true })
    fireEvent.click(rowOf("Alpha"), { shiftKey: true })
    expect(within(view.getByRole("toolbar", { name: "Selection" })).getByText("2 selected")).toBeDefined()
    /* (Each Idle row carries its own Archive; the strip's is the one over the set.) */
    fireEvent.click(within(view.getByRole("toolbar", { name: "Selection" })).getByRole("button", { name: "Archive" }))
    await waitFor(() => expect(d.of("archive").map((call) => call.input.slot)).toEqual(["s-w-alpha", "s-w-bravo"]))
    expect(view.queryByRole("toolbar", { name: "Selection" })).toBeNull()
    /* ⌫ on a row archives the set, not the shell's one focused row: the key
       never reaches the window the shell listens on. */
    let reachedWindow = 0
    const count = () => reachedWindow++
    window.addEventListener("keydown", count)
    act(() => rowOf("Charlie").focus())
    fireEvent.mouseDown(rowOf("Delta"), { shiftKey: true })
    fireEvent.click(rowOf("Delta"), { shiftKey: true })
    fireEvent.keyDown(rowOf("Delta"), { key: "Backspace" })
    await waitFor(() => expect(d.of("archive").map((call) => call.input.slot)).toEqual(["s-w-alpha", "s-w-bravo", "s-w-charlie", "s-w-delta"]))
    expect(reachedWindow).toBe(0)
    window.removeEventListener("keydown", count)
  })

  /* WK-03: a retained clone the controller finds clean is reclaimed on one
     press with no dialog; one with local edits keeps the confirmation. */
  test("Reclaim deletes only the clones the controller marks clean, without a dialog; a clone with local edits still asks first", async () => {
    const retained = (slot: string, goal: string): WorkerSummary => ({
      ...worker(slot, `w-${slot}`, goal, { mode: "isolated", cwd: `/clones/${slot}`, repository: "tend", branch: "main" }),
      state: "archived",
      cloneRetention: { at: new Date(Date.now() - 3_600_000).toISOString(), reason: "Clone retained: Could not verify the checkout: git failed." },
    })
    const clean = retained("s-clean", "Rename the loader")
    const dirty = retained("s-dirty", "Rewrite the parser. Keep the grammar file as it is, and do not touch the tests.")
    const d = daemon()
    const dispatch = async (action: string, input: object): Promise<object> => {
      d.calls.push({ action, input: input as Record<string, unknown> })
      if (action === "clones") return { clones: [
        { workerId: "s-clean", status: "clean", reason: "No local file changes or commits outside the recorded origin refs.", fragment: "clean" },
        { workerId: "s-dirty", status: "preserved", reason: "The checkout contains changed, untracked, or ignored files.", fragment: "changed or untracked files" },
      ] }
      if (action === "deleteClone") return { deleted: (input as { workerId: string }).workerId }
      throw new Error(`No such action: ${action}`)
    }
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={draw({ workers: [clean, dirty], groups: [] })} sessions={[]} frame={null} dispatch={dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    /* The plate asked the controller once, and says how many are free to
       reclaim — every verb a glyph with its words on hover, the bulk
       delete red beside the reclaim (R4). */
    await waitFor(() => expect(d.of("clones")).toHaveLength(1))
    const reclaimAll = await view.findByRole("button", { name: "Reclaim 1" })
    expect(reclaimAll.textContent).toBe("")
    const deleteAll = view.getByRole("button", { name: "Delete all with edits" })
    expect(deleteAll.textContent).toBe("")
    expect(deleteAll.className.split(" ")).toContain("text-red")
    expect(view.queryByRole("button", { name: "Delete all clones" })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: /Retained clones/ }))
    /* Each side under its own word, the controller's reason as a fragment
       on the hand line, its sentence on hover (R7). */
    expect(view.getByText("Reclaimable · no local work")).toBeDefined()
    expect(view.getByText("With local edits")).toBeDefined()
    expect(view.getByText("changed or untracked files")).toBeDefined()
    expect(view.queryByText("The checkout contains changed, untracked, or ignored files.")).toBeNull()
    /* A clone's name is its goal's first sentence; the whole goal is the
       row's title, the reason's sentence the reason line's own, and the
       repo chip's title says where the clone lives (R6, R7). */
    const dirtyRow = view.getByText("Rewrite the parser").closest("div[title]") as HTMLElement
    expect(dirtyRow.getAttribute("title")).toBe(dirty.goal)
    expect(within(dirtyRow).getByText("changed or untracked files").getAttribute("title")).toBe("The checkout contains changed, untracked, or ignored files.")
    expect(within(dirtyRow).getByText("tend").getAttribute("title")).toBe("/clones/s-dirty")
    /* Reclaim: deleteClone, confirmed on the controller's word, for the clean one alone — no dialog. */
    fireEvent.click(reclaimAll)
    await waitFor(() => expect(d.of("deleteClone").map((call) => call.input)).toEqual([{ workerId: "s-clean", confirmDelete: true }]))
    expect(view.queryByRole("alertdialog")).toBeNull()
    expect(view.queryByText(/permanently deletes/)).toBeNull()
    /* Delete on the one with edits asks first; nothing is dispatched until the verb. */
    const deleteOne = view.getByRole("button", { name: "Delete clone" })
    expect(deleteOne.textContent).toBe("")
    fireEvent.click(deleteOne)
    expect(view.getByText("Delete retained clone?")).toBeDefined()
    expect(d.of("deleteClone")).toHaveLength(1)
    fireEvent.click(view.getByRole("button", { name: "Delete permanently" }))
    await waitFor(() => expect(d.of("deleteClone").map((call) => call.input.workerId)).toEqual(["s-clean", "s-dirty"]))
  })

  /* A departed Worker — its session left without the archive hook — kept
     its clone with no verb to reach it; four of them held 3 GB. It stands
     in the fold like a retained one, the one word every kept clone wears
     (R5) — the reason line says it left — and the controller's inventory
     decides Reclaim or Delete the same way. A goal-less lane is named by
     its slot, so four `interactive` clones tell apart (R5). */
  test("a departed Worker's clone stands in the fold as `clone kept`, named by its slot when it had no goal, and Reclaim or Delete reach it like a retained one", async () => {
    const departed: WorkerSummary = {
      ...worker("3f9a2c1e-0b1d-4c2e-9f00-000000000000", "w-left", "interactive", { mode: "isolated", cwd: "/clones/s-left", repository: "tend", branch: "main" }),
      state: "departed",
    }
    const d = daemon()
    const dispatch = async (action: string, input: object): Promise<object> => {
      d.calls.push({ action, input: input as Record<string, unknown> })
      if (action === "clones") return { clones: [{ workerId: "3f9a2c1e-0b1d-4c2e-9f00-000000000000", status: "clean", reason: "No local file changes or commits outside the recorded origin refs.", fragment: "clean" }] }
      if (action === "deleteClone") return { deleted: (input as { workerId: string }).workerId }
      throw new Error(`No such action: ${action}`)
    }
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={draw({ workers: [departed], groups: [] })} sessions={[]} frame={null} dispatch={dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    expect(await view.findByRole("button", { name: "Reclaim 1" })).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: /Retained clones/ }))
    expect(view.getByText("interactive · 3f9a2c1e")).toBeDefined()
    expect(view.getByText("clone kept")).toBeDefined()
    expect(view.queryByText(/departed/)).toBeNull()
    expect(view.getByText("clean")).toBeDefined()
    /* One group alone draws no sub-header: the plate's count already says (R4). */
    expect(view.queryByText("Reclaimable · no local work")).toBeNull()
    expect(view.queryByRole("button", { name: "Delete all with edits" })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Reclaim 1" }))
    await waitFor(() => expect(d.of("deleteClone").map((call) => call.input)).toEqual([{ workerId: "3f9a2c1e-0b1d-4c2e-9f00-000000000000", confirmDelete: true }]))
  })
})

/* ————— what the shell may print about this context ————— */

describe("the presentation", () => {
  test("titles each Worker's desk with the Worker's own name and targets that desk, so a desk tab never prints the session id and the sidebar lands on the desk", () => {
    const presented = present({ draw: draw(), sessions: [fix, bare] })
    expect(presented.navigation?.label).toBe("Workers")
    const rows = presented.navigation?.rows ?? []
    expect(rows.map((row) => [row.id, row.title, row.target])).toEqual([
      [fix.id, "Fix the wheel focus ring", { desk: sessionKey(fix.id) }],
      [bare.id, "Dragged in from elsewhere", { desk: sessionKey(bare.id) }],
    ])
    /* No row is titled with a join key, and none targets the bare session:
       the desk composes the conversation, so nothing is lost on the way. */
    for (const row of rows) {
      expect(row.title).not.toBe(row.id)
      expect("session" in row.target).toBe(false)
    }
  })
})

/* ————— the desk ————— */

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

/* ————— done: the Worker's word, and Brian's call at the head of its conversation ————— */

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
      { ...worker("s-fix", fix.id, "Fix the wheel focus ring", { mode: "isolated", cwd: "/home/example-user/tend/s-fix", repository: "tend", branch: "main" }), state: "returned", done: { at: "2026-09-12T03:46:00Z", summary: "Pushed the fix; PR is up.", pr } },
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

  test("its desk leads the conversation with the ask: the summary, Clean up, and — with a PR — Babysit here; each press is the context's own verb", async () => {
    const d = daemon()
    const view = render(<Desk {...deskProps(fix.id, d)} draw={doneDraw(42)} Conversation={HeadConversation} />)
    const card = view.container.querySelector("[data-done-ask]") as HTMLElement
    expect(card).not.toBeNull()
    expect(card.textContent).toContain("Pushed the fix; PR is up.")
    expect(card.textContent).toContain("#42")
    fireEvent.click(within(card).getByRole("button", { name: "Babysit #42 here" }))
    await waitFor(() => expect(d.calls).toEqual([{ action: "babysit", input: { pr: 42, sessionId: fix.id } }]))
    /* One press at a time: the second waits for the first to settle. */
    await waitFor(() => expect((within(card).getByRole("button", { name: "Clean up" }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(within(card).getByRole("button", { name: "Clean up" }))
    await waitFor(() => expect(d.calls.filter((call) => call.action !== "cleanUp" || call.input.sessionId === fix.id).map((call) => call.action)).toContain("cleanUp"))
    expect(d.calls.find((call) => call.action === "cleanUp")?.input).toEqual({ sessionId: fix.id })
  })

  test("with no PR the ask offers Clean up alone; a Worker that has not said so gets no ask", () => {
    const d = daemon()
    const view = render(<Desk {...deskProps(fix.id, d)} draw={doneDraw(null)} Conversation={HeadConversation} />)
    const card = view.container.querySelector("[data-done-ask]") as HTMLElement
    expect(within(card).getByRole("button", { name: "Clean up" })).toBeDefined()
    expect(within(card).queryByRole("button", { name: /Babysit/ })).toBeNull()
    const quiet = render(<Desk {...deskProps(fix.id, d)} Conversation={HeadConversation} />)
    expect(quiet.container.querySelector("[data-done-ask]")).toBeNull()
  })

  /* The word raises the offer bottom-right (storage cleanup, 2026-09-17):
     the Worker by the name its row wears, its PR, and the one press that is
     the same verb as the desk's. Offered once per word: gone by itself or by
     the x, it does not come back on the next draw. */
  test("the page raises the offer to clean the done Worker up, once; Clean up is the context's verb and the fold never lists a clone a session still works in", async () => {
    const d = daemon()
    const dispatch = async (action: string, input: object): Promise<object> => {
      d.calls.push({ action, input: input as Record<string, unknown> })
      if (action === "cleanUp") return { slot: "s-fix", removed: ["s-fix"], retained: [] }
      if (action === "clones") return { clones: [] }
      return {}
    }
    const heldElsewhere: WorkerSummary = {
      ...worker("s-held", "w-held", "Babysit PR #7", { mode: "isolated", cwd: "/clones/s-held", repository: "tend", branch: "main" }),
      state: "departed", cloneInUse: true,
    }
    const drawn = doneDraw(42)
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={{ ...drawn, workers: [...drawn.workers, heldElsewhere] }} sessions={[fix, bare]} frame={null} dispatch={dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    const offer = await view.findByRole("status")
    expect(offer.textContent).toContain("Fix the wheel focus ring is done · PR #42. Clean up its session and clone?")
    expect(view.queryByRole("button", { name: /Retained clones/ })).toBeNull()
    fireEvent.click(within(offer).getByRole("button", { name: "Clean up" }))
    await waitFor(() => expect(d.of("cleanUp").map((call) => call.input)).toEqual([{ sessionId: fix.id }]))
    /* The card leaves behind the press, after the kit's slide-out. Waited on
       by the element's removal, not on `expect(queryByRole).toBeNull()`
       polls: bun spends about a second formatting a happy-dom element for
       each failed expectation, which starved waitFor's 50 ms polls past its
       timeout. The same word, drawn again, raises nothing: Brian already
       had it. */
    await waitForElementToBeRemoved(offer)
    expect(view.queryByRole("status")).toBeNull()
    view.rerender(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={doneDraw(42)} sessions={[fix, bare]} frame={null} dispatch={dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    expect(view.queryByRole("status")).toBeNull()
  })
})

/* ————— a Worker's workflow: the plan region, the node panel ————— */

const reviewer = session("c-review", "reviewer", "running")
const workflow = (over: Partial<WorkflowRecord["nodes"][number]> = {}): WorkflowRecord => ({
  owner: fix.id,
  board: "proof",
  name: "wheel fix",
  nodes: [
    { id: "research", contextId: `wf-abc-research`, title: "Research", directory: "/w/research", shape: "b1", prompt: "Read the brief.\nName the files.", actions: [], produces: [{ name: "findings", kind: "text", description: "The files the change touches, one line each." }], digest: "d1", activated: { fingerprint: "f", digest: "d1", revision: 1 }, occupants: [], passed: [{ session: fix.id, model: "anthropic/opus", thinkingLevel: "high", enteredAt: new Date(Date.now() - 40 * 60_000).toISOString(), leftAt: new Date(Date.now() - 20 * 60_000).toISOString(), outcome: "three files named", messageRevisionAt: { entered: 4, left: 9 } }] },
    { id: "build", contextId: `wf-abc-build`, title: "Build", directory: "/w/build", shape: "b2", prompt: "Build what research named.", model: "moonshot/Kimi K3", thinkingLevel: "xhigh", actions: ["runTests"], consumes: ["findings"], produces: [{ name: "diff", kind: "file", description: "The patch." }], digest: "d2", activated: { fingerprint: "f", digest: "d2", revision: 1 }, occupants: [reviewer.id], passed: [
      { session: bare.id, enteredAt: new Date(Date.now() - 30 * 60_000).toISOString(), leftAt: new Date(Date.now() - 10 * 60_000).toISOString(), outcome: "failed: tests red", messageRevisionAt: { entered: 2, left: 7 } },
      { session: reviewer.id, enteredAt: new Date(Date.now() - 5 * 60_000).toISOString(), messageRevisionAt: { entered: 12 } },
    ], ...over },
    { id: "review", contextId: `wf-abc-review`, title: "Review", directory: "/w/review", shape: "b3", prompt: "Review the diff.", actions: [], consumes: ["diff"], digest: "d3", activated: null, occupants: [], passed: [] },
  ],
  edges: [
    { from: "research", to: "build", shape: "a1", drawn: "board", via: "move", handoff: { name: "findings", inject: "prompt" }, taken: [{ session: fix.id, at: new Date().toISOString() }] },
    { from: "build", to: "review", shape: "a2", drawn: "board", via: "spawn", handoff: { name: "diff", inject: "workspace", path: ".tend/handoff/diff.patch" }, taken: [] },
  ],
  handoffs: [{ id: "h1", edge: { from: "research", to: "build" }, name: "findings", kind: "text", producedBy: fix.id, at: new Date(Date.now() - 21 * 60_000).toISOString(), body: "focus.ts, wheel.ts, ring.css", deliveredTo: { session: fix.id, at: new Date(Date.now() - 20 * 60_000).toISOString(), how: "prompt" } }],
})
const workflowDraw = (over: Partial<WorkflowRecord["nodes"][number]> = {}) => draw({ workflows: [workflow(over)] })
/** The desk the Worker left with its plan standing beside the conversation. */
const rememberingPlan = (props: DeskProps<WorkerRegion, WorkerCard>): DeskProps<WorkerRegion, WorkerCard> => ({
  ...props,
  sessions: props.sessions.map((session) => ({ ...session, desk: JSON.stringify({ v: 1, opened: ["plan", "chat"], sizes: { plan: 4, chat: 3 }, tucked: [] }) })),
})

describe("a Worker's workflow on its desk", () => {
  test("the plan region (\"Before it runs\"): a flow diagram — the frame legend says dot · word · name · n nodes · m edges; boxes in topological order carry title · model · effort · action chips, ports on their edges and the inlet where an artefact lands; connectors are straight for a move, forked for a spawn, a taken one marked; the handoff rides each as name / → inject; the file glyph opens the brief flyout with the standing brief, the composed arrival text and Open node; a Worker without a workflow has no plan and its door says so", () => {
    const opened: Array<{ key: string; how: string | undefined }> = []
    const d = daemon()
    /* The record lists Review first: the drawing orders by the edges, not the record. */
    const record = workflow()
    const shuffled: WorkflowRecord = { ...record, nodes: [record.nodes[2]!, record.nodes[0]!, record.nodes[1]!] }
    const view = render(<Desk {...rememberingPlan({ ...deskProps(fix.id, d, opened), sessions: [fix, bare, reviewer] })} draw={draw({ workflows: [shuffled] })} Conversation={HeadConversation} />)
    const plan = view.container.querySelector("[data-desk-plan]") as HTMLElement
    expect(plan.getAttribute("data-plan-headline")).toBe("running")
    expect(plan.getAttribute("data-plan-layout")).toBe("flow")
    expect(plan.querySelector("[data-plan-head]")!.textContent).toBe("running")
    expect(plan.querySelector("[data-plan-dot]")).toBeNull()
    expect(plan.textContent).toContain("wheel fix")
    expect(plan.textContent).toContain("3 nodes · 2 edges")
    const nodes = [...plan.querySelectorAll<HTMLElement>("[data-plan-node]")]
    expect(nodes.map((node) => [node.getAttribute("data-plan-node-id"), node.getAttribute("data-plan-node")])).toEqual([["research", "done"], ["build", "working"], ["review", "pending"]])
    /* Even spacing, one row: 160 wide, 96 apart. */
    expect(nodes.map((node) => Number.parseInt(node.style.left, 10))).toEqual([14, 270, 526])
    expect(new Set(nodes.map((node) => node.style.top)).size).toBe(1)
    expect(nodes.map((node) => node.querySelector("[data-plan-model]")!.textContent)).toEqual(["the Worker's own model", "Kimi K3 · xhigh", "the Worker's own model"])
    expect(nodes[1]!.querySelector("[data-plan-actions]")!.textContent).toBe("runTests")
    const ports = (node: HTMLElement, side: string) => [...node.querySelectorAll(`[data-plan-port="${side}"]`)].map((port) => port.textContent)
    expect([ports(nodes[0]!, "in"), ports(nodes[0]!, "out"), ports(nodes[1]!, "in"), ports(nodes[1]!, "out"), ports(nodes[2]!, "in")]).toEqual([[], ["findings"], ["findings"], ["diff"], ["diff"]])
    /* Injection is visible at the target: the fenced heading under Build's title, the path under Review's. */
    expect(nodes[1]!.querySelector('[data-plan-inlet="prompt"]')!.textContent).toBe("## From Research: findings")
    expect(nodes[2]!.querySelector('[data-plan-inlet="workspace"]')!.textContent).toBe(".tend/handoff/diff.patch")
    /* A green dot and the occupant's name in the box someone stands in. */
    expect(nodes.map((node) => node.querySelector("[data-plan-occupant]")?.textContent ?? null)).toEqual([null, "reviewer", null])
    const edges = [...plan.querySelectorAll("g[data-plan-edge]")]
    expect(edges.map((edge) => [edge.getAttribute("data-plan-edge"), edge.getAttribute("data-plan-route"), edge.hasAttribute("data-plan-taken")])).toEqual([
      ["move", "straight", true],
      ["spawn", "fork", false],
    ])
    expect(edges.map((edge) => edge.querySelectorAll("circle").length)).toEqual([1, 1])
    expect(edges[0]!.classList.contains("stroke-green")).toBe(true)
    expect(edges[1]!.classList.contains("stroke-ink")).toBe(true)
    expect([...plan.querySelectorAll("[data-plan-label]")].map((label) => label.getAttribute("data-plan-label"))).toEqual(["findings", "diff"])
    expect(plan.textContent).toContain("→ prompt")
    expect(plan.textContent).toContain("→ workspace")
    expect(plan.querySelector("[data-plan-key]")!.textContent).toBe("movespawnsend·textfilefiles")
    /* No strip anywhere, no row list: the drawing is the desk's one listing of nodes (v4 §4). */
    expect(view.container.querySelector("[data-desk-workflow]")).toBeNull()
    expect(plan.querySelector("[data-plan-brief]")).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Open the Build brief" }))
    const brief = plan.querySelector('[data-plan-brief="build"]') as HTMLElement
    expect(brief.querySelector("[data-plan-prompt]")!.textContent).toBe("Build what research named.")
    expect(brief.querySelector("[data-plan-arrival] pre")!.textContent).toBe('Build what research named.\n\n<handoff name="findings" from="research">\nThe files the change touches, one line each.\n<body>\n</handoff>')
    expect(brief.querySelector("[data-plan-mail]")).toBeNull()
    fireEvent.click(within(brief).getByRole("button", { name: "Open node" }))
    expect(opened).toEqual([{ key: workflowKey("wf-abc-build"), how: undefined }])
    /* One brief at a time: Review's glyph swaps the flyout; its own glyph closes it. */
    fireEvent.click(view.getByRole("button", { name: "Open the Review brief" }))
    expect(plan.querySelectorAll("[data-plan-brief]").length).toBe(1)
    expect(plan.querySelector('[data-plan-brief="review"] [data-plan-arrival] pre')!.textContent).toContain('<handoff name="diff" from="build">\nThe patch.\nFiles: <paths>, written at .tend/handoff/diff.patch\n</handoff>')
    fireEvent.click(view.getByRole("button", { name: "Close the brief" }))
    expect(plan.querySelector("[data-plan-brief]")).toBeNull()

    const quiet = render(<Desk {...rememberingPlan(deskProps(bare.id, d))} draw={workflowDraw()} Conversation={HeadConversation} />)
    expect(quiet.container.querySelector("[data-desk-plan]")).toBeNull()
    expect(quiet.container.querySelector("[data-desk-dropped]")!.textContent).toContain("The plan could not be opened — this Worker has no workflow to plan.")
  })

  test("the plan before lock: `planned`, a hollow dot, outlines and connectors muted; a send back-edge loops under the boxes with plane · name · → mail on the line and the plane beside the target's port, and the brief's foot says what arrives later by mail; a workflow's row lands on the owner's desk opened on the plan (`plan:<owner>`)", () => {
    const d = daemon()
    const planned = workflow()
    const unlocked: WorkflowRecord = {
      ...planned,
      nodes: planned.nodes.map((node) => ({
        ...node,
        activated: null,
        occupants: [],
        passed: [],
        ...(node.id === "build" ? { consumes: ["findings", "verdict"] } : {}),
        ...(node.id === "review" ? { produces: [{ name: "verdict", kind: "text" as const, description: "One line: land it, or what stands in the way." }] } : {}),
      })),
      edges: [...planned.edges.map((edge) => ({ ...edge, taken: [] })), { from: "review", to: "build", shape: "wf-abc-a3", drawn: "workers" as const, via: "send" as const, handoff: { name: "verdict", inject: "mail" as const }, taken: [] }],
      handoffs: [],
    }
    const view = render(<Desk {...deskProps(planKey(fix.id), d)} draw={draw({ workflows: [unlocked] })} sessions={[fix, bare]} Conversation={HeadConversation} />)
    const plan = view.container.querySelector("[data-desk-plan]") as HTMLElement
    expect(plan.getAttribute("data-plan-headline")).toBe("planned")
    expect(plan.querySelector("[data-plan-dot]")!.getAttribute("data-plan-dot")).toBe("hollow")
    expect(plan.textContent).toContain("3 nodes · 3 edges")
    const nodes = [...plan.querySelectorAll<HTMLElement>("[data-plan-node]")]
    expect(nodes.every((node) => node.classList.contains("border-line-strong"))).toBe(true)
    const edges = [...plan.querySelectorAll("g[data-plan-edge]")]
    expect(edges.map((edge) => [edge.getAttribute("data-plan-edge"), edge.getAttribute("data-plan-route")])).toEqual([["move", "straight"], ["spawn", "fork"], ["send", "loop"]])
    expect(edges.every((edge) => edge.classList.contains("stroke-line-strong"))).toBe(true)
    expect(edges[2]!.querySelector("path")!.getAttribute("stroke-dasharray")).toBe("4 4")
    /* The loop leaves Review's port downward and comes up into Build's second port. */
    const loop = edges[2]!.querySelector("path")!.getAttribute("d")!
    expect(loop.startsWith("M692 132 L692 194")).toBe(true)
    expect(loop.endsWith("L262 156")).toBe(true)
    const verdict = plan.querySelector('[data-plan-label="verdict"]') as HTMLElement
    expect(verdict.textContent).toBe("verdict→ mail")
    expect(verdict.querySelector("svg")).not.toBeNull()
    expect(nodes[1]!.querySelector('[data-plan-inlet="mail"]')).not.toBeNull()
    expect([...nodes[1]!.querySelectorAll('[data-plan-port="in"]')].map((port) => port.textContent)).toEqual(["findings", "verdict"])
    fireEvent.click(view.getByRole("button", { name: "Open the Build brief" }))
    expect(plan.querySelector("[data-plan-mail]")!.textContent).toBe("later, when Review hands over: [handoff verdict · review → build]")
    expect(view.container.querySelector(`[data-worker-desk="${fix.id}"]`)).not.toBeNull()
    expect(view.container.querySelector("[data-desk-chat]")).not.toBeNull()
  })

  test("the phone stacks the same boxes down one spine: ports become rows under the title saying where each lands, an adjacent edge rides the spine, the send loop the right margin, and the labels stand under the box each leaves", () => {
    setScreenWidth(390)
    try {
      const d = daemon()
      const planned = workflow()
      const unlocked: WorkflowRecord = {
        ...planned,
        nodes: planned.nodes.map((node) => ({ ...node, activated: null, occupants: [], passed: [], ...(node.id === "build" ? { consumes: ["findings", "verdict"] } : {}), ...(node.id === "review" ? { produces: [{ name: "verdict", kind: "text" as const, description: "One line." }] } : {}) })),
        edges: [...planned.edges.map((edge) => ({ ...edge, taken: [] })), { from: "review", to: "build", shape: "wf-abc-a3", drawn: "workers" as const, via: "send" as const, handoff: { name: "verdict", inject: "mail" as const }, taken: [] }],
        handoffs: [],
      }
      const view = render(<Desk {...deskProps(planKey(fix.id), d)} draw={draw({ workflows: [unlocked] })} sessions={[fix, bare]} Conversation={HeadConversation} />)
      const plan = view.container.querySelector("[data-desk-plan]") as HTMLElement
      expect(plan.getAttribute("data-plan-layout")).toBe("stacked")
      const nodes = [...plan.querySelectorAll<HTMLElement>("[data-plan-node]")]
      expect(nodes.map((node) => node.getAttribute("data-plan-node-id"))).toEqual(["research", "build", "review"])
      expect(new Set(nodes.map((node) => node.style.left)).size).toBe(1)
      expect(nodes.map((node) => Number.parseInt(node.style.top, 10))).toEqual([30, 198, 366])
      expect(nodes[0]!.textContent).toContain("starts from the brief")
      expect([...nodes[1]!.querySelectorAll('[data-plan-port="in"]')].map((port) => port.textContent)).toEqual(["findings · ## From Research: findings", "verdict · mail from Review"])
      expect([...nodes[2]!.querySelectorAll('[data-plan-port="in"]')].map((port) => port.textContent)).toEqual(["diff · .tend/handoff/diff.patch"])
      expect(nodes[2]!.querySelector('[data-plan-port="out"]')!.textContent).toBe("verdict")
      const edges = [...plan.querySelectorAll("g[data-plan-edge]")]
      expect(edges.map((edge) => [edge.getAttribute("data-plan-edge"), edge.getAttribute("data-plan-route")])).toEqual([["move", "spine"], ["spawn", "spine"], ["send", "margin"]])
      expect([...plan.querySelectorAll<HTMLElement>("[data-plan-label]")].map((label) => [label.getAttribute("data-plan-label"), Number.parseInt(label.style.top, 10)])).toEqual([["findings", 154], ["diff", 322], ["verdict", 490]])
    } finally {
      setScreenWidth(1440)
    }
  })

  test("the node panel: title with `ephemeral · worker`, the eyebrow word, the prompt verbatim in mono, model · thinking, the declared actions, the stays occupant first each opening its session, the outcomes", () => {
    const opened: Array<{ key: string; how: string | undefined }> = []
    const sessions: Array<{ id: string; how: string }> = []
    const d = daemon()
    const stage = { ...stageOf(opened, sessions, workflowKey("wf-abc-build")) }
    const view = render(
      <TendViewProvider runtime={runtime}>
        <Desk {...deskProps(workflowKey("wf-abc-build"), d)} stage={stage} draw={workflowDraw()} sessions={[fix, bare, reviewer]} />
      </TendViewProvider>,
    )
    const panel = view.container.querySelector(`[data-desk="${workflowKey("wf-abc-build")}"]`) as HTMLElement
    expect(panel.getAttribute("data-node-state")).toBe("working")
    expect(within(panel).getByRole("heading", { level: 1 }).textContent).toBe("Buildephemeral · Fix the wheel focus ring")
    expect(panel.querySelector("[data-state-word]")!.textContent).toBe("working")
    expect(panel.querySelector("[data-node-prompt]")!.textContent).toBe("Build what research named.")
    expect(panel.querySelector("[data-node-facts]")!.textContent).toContain("moonshot/Kimi K3 · xhigh")
    expect([...panel.querySelectorAll("[data-node-action]")].map((action) => action.textContent)).toEqual(["runTests"])
    const stays = [...panel.querySelectorAll("[data-node-stay]")]
    expect(stays.map((stay) => [stay.getAttribute("data-node-stay"), stay.textContent])).toEqual([
      ["working", "workingreviewer5m → standing"],
      ["failed", "failedDragged in from elsewhere30m → 10m"],
    ])
    fireEvent.click(stays[0]!)
    expect(sessions).toEqual([{ id: reviewer.id, how: "replace" }])
    expect([...panel.querySelectorAll("[data-node-outcome]")].map((line) => line.textContent)).toEqual(["Dragged in from elsewherefailed: tests red"])
    /* v4: what the node produces and consumes, and the handoffs that reached it. */
    expect([...panel.querySelectorAll("[data-node-produces]")].map((line) => line.textContent)).toEqual(["diff · fileThe patch."])
    expect([...panel.querySelectorAll("[data-node-consumes]")].map((line) => line.textContent)).toEqual(["findings"])
    expect([...panel.querySelectorAll("[data-node-handoff]")].map((line) => [line.getAttribute("data-node-handoff"), line.textContent])).toEqual([["delivered", "findings ← Research · 21m · delivered · prompt"]])
  })

  test("Promote is the lead press with a glyph: it opens an inline name · summary field, ⏎ calls promote with the node, the name, the summary and the Worker; a refusal stays on the panel; a staged promotion holds the press", async () => {
    const d = daemon()
    const calls: Array<Record<string, unknown>> = []
    const dispatch = async (action: string, input: object): Promise<object> => {
      calls.push({ action, ...input })
      if (action === "promote" && (input as { summary: string }).summary === "no") throw new Error("Brian refused the last one.")
      return { askId: "ask:1" }
    }
    const view = render(
      <TendViewProvider runtime={runtime}>
        <Desk {...deskProps(workflowKey("wf-abc-build"), d)} dispatch={dispatch} draw={workflowDraw()} sessions={[fix, bare, reviewer]} />
      </TendViewProvider>,
    )
    const lead = view.container.querySelector("[data-node-lead]") as HTMLElement
    const press = within(lead).getByRole("button", { name: "Promote" })
    expect(press.querySelector("svg")).not.toBeNull()
    fireEvent.click(press)
    const field = lead.querySelector("[data-promote-field]") as HTMLElement
    expect((within(field).getByLabelText("Context name") as HTMLInputElement).value).toBe("build")
    const summary = within(field).getByLabelText("Why it should stay") as HTMLInputElement
    expect((within(field).getByRole("button", { name: "Promote" }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.input(summary, { target: { value: "no" } })
    fireEvent.keyDown(summary, { key: "Enter" })
    await waitFor(() => expect(view.getByRole("alert").textContent).toBe("Brian refused the last one."))
    fireEvent.input(within(field).getByLabelText("Context name"), { target: { value: "builder" } })
    fireEvent.input(summary, { target: { value: "Builds whatever research names." } })
    fireEvent.click(within(field).getByRole("button", { name: "Promote" }))
    await waitFor(() => expect(calls).toEqual([
      { action: "promote", node: "build", name: "build", summary: "no", session: fix.id },
      { action: "promote", node: "build", name: "builder", summary: "Builds whatever research names.", session: fix.id },
    ]))
    await waitFor(() => expect(lead.querySelector("[data-promote-field]")).toBeNull())

    const staged = render(
      <TendViewProvider runtime={runtime}>
        <Desk {...deskProps(workflowKey("wf-abc-build"), d)} draw={workflowDraw({ promotion: { askId: "ask:1", name: "builder", directory: "/w/build-promoted", sourceDigest: "s", manifest: { files: [] } as never, stagedAt: new Date().toISOString() } })} sessions={[fix, bare, reviewer]} />
      </TendViewProvider>,
    )
    const stagedLead = staged.container.querySelector("[data-node-lead]") as HTMLElement
    expect((within(stagedLead).getByRole("button", { name: "Promote" }) as HTMLButtonElement).disabled).toBe(true)
    expect(stagedLead.textContent).toContain('Staged as "builder"')
  })

  test("⋯ holds Open board and Close — no Enter; Open board is the shell's own hand on the owner's board; a node the record no longer holds folds", () => {
    const opened: Array<{ key: string; how: string | undefined }> = []
    const boards: Array<[string, string]> = []
    const affordances = { openBoard: (session: { id: string }, boardId: string) => boards.push([session.id, boardId]) } as unknown as NonNullable<TendViewRuntime["affordances"]>
    const view = render(
      <TendViewProvider runtime={{ ...runtime, affordances }}>
        <Desk {...deskProps(workflowKey("wf-abc-build"), daemon(), opened)} draw={workflowDraw()} sessions={[fix, bare, reviewer]} />
      </TendViewProvider>,
    )
    fireEvent.click(view.getByRole("button", { name: "More" }))
    expect(view.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Open board", "Close"])
    fireEvent.click(view.getByRole("menuitem", { name: "Open board" }))
    expect(boards).toEqual([[fix.id, "proof"]])
    fireEvent.click(view.getByRole("button", { name: "Open beside" }))
    expect(opened).toEqual([{ key: workflowKey("wf-abc-build"), how: "beside" }])

    const gone = render(
      <TendViewProvider runtime={runtime}>
        <Desk {...deskProps(workflowKey("wf-abc-promoted"), daemon(), opened)} draw={workflowDraw()} sessions={[fix, bare, reviewer]} />
      </TendViewProvider>,
    )
    expect(gone.getByText(/This node is no longer in its Worker's workflow/)).toBeDefined()
  })

  test("the presentation lists each node under Workflow nodes — its title over `ephemeral · Worker` — targeting its panel, so the tab is titled and ⌘K reaches it", () => {
    const presented = present({ draw: workflowDraw(), sessions: [fix, bare, reviewer] })
    const nodes = presented.search?.find((section) => section.label === "Workflow nodes")?.rows ?? []
    expect(nodes.map((row) => [row.title, row.subtitle, row.state, row.word, row.target])).toEqual([
      ["Research", "ephemeral · Fix the wheel focus ring", "settled", "done", { desk: workflowKey("wf-abc-research") }],
      ["Build", "ephemeral · Fix the wheel focus ring · 1 in", "working", "working", { desk: workflowKey("wf-abc-build") }],
      ["Review", "ephemeral · Fix the wheel focus ring", "resting", "pending", { desk: workflowKey("wf-abc-review") }],
    ])
    /* The sidebar's unit (v4 §3): under the Worker's row ONE workflow row —
       `word · name`, landing on the plan — with the nodes nested as `word ·
       title`, each naming the context it stands for, and the reviewer
       standing in Build under Build rather than under the Worker. */
    const rows = presented.navigation?.rows ?? []
    const byId = new Map(rows.map((row) => [row.id, row]))
    expect(byId.get("workflow:w-fix")).toEqual({ id: "workflow:w-fix", title: "running · wheel fix", state: "working", parent: "w-fix", target: { desk: planKey(fix.id) } })
    expect(rows.filter((row) => row.parent === "workflow:w-fix").map((row) => [row.id, row.title, row.state, row.contextId])).toEqual([
      ["node:wf-abc-research", "done · Research", "settled", "wf-abc-research"],
      ["node:wf-abc-build", "working · Build", "working", "wf-abc-build"],
      ["node:wf-abc-review", "pending · Review", "resting", "wf-abc-review"],
    ])
    expect(byId.get("w-fix")?.parent).toBeUndefined()
  })
})

/* ————— R10: a row that needs you carries the ask and takes the answer ————— */

describe("a row that needs you carries the ask and takes the answer (R10)", () => {
  afterEach(() => setScreenWidth(1440))
  type Ask = { readonly requestId: string; readonly kind: "select" | "permission" | "text" | "secret" | "questions"; readonly options?: readonly { readonly value: string; readonly label: string }[]; readonly allowFreeform?: boolean; readonly multiple?: boolean; readonly open?: string; readonly questions?: readonly { readonly id: string; readonly kind: "select" | "text" | "secret"; readonly title?: string; readonly message?: string; readonly options?: readonly { readonly value: string; readonly label: string }[]; readonly allowFreeform?: boolean; readonly multiple?: boolean; readonly open?: string }[] }
  const asking = (id: string, name: string, question: string, ask: Ask, statusLine?: string): Session => ({
    ...session(id, name),
    conversation: { program: "pi", status: "waiting", revision: 1, epoch: 1, pendingRequests: 1, question, ask, ...(statusLine === undefined ? {} : { statusLine }) } as Session["conversation"],
    lastActiveAt: new Date(Date.now() - 3_600_000).toISOString(),
  })
  const answered = (asked: Session): Session => ({ ...asked, conversation: { program: "pi", status: "running", revision: 2, epoch: 1, pendingRequests: 0 } })
  const regionOf = (all: readonly Session[]) => draw({
    groups: all.map((each) => ({ head: { kind: "frontline", sessionId: each.id, slot: `s-${each.id}`, goal: each.displayName }, members: [{ slot: `s-${each.id}`, sessionId: each.id, role: "frontline", depth: 0, status: "running", goal: each.displayName }] })),
    workers: all.map((each) => worker(`s-${each.id}`, each.id, each.displayName, { mode: "isolated", cwd: `/clones/${each.id}`, repository: "tend", branch: "main" })),
    files: {},
    reveal: {},
  })
  /** The context's `answer`, recorded; a refusal when the test says so. */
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
    /* Tips stand as the pointer rests: the delay is injected (kit tip.tsx),
       and its default is proven once, in the kit's tip.test.tsx. */
    const view = render(standKit(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([asks])} sessions={[asks]} frame={null} dispatch={a.dispatch} stage={stageOf(opened, [])} />
      </TendViewProvider>,
      { tipDelay: 0 },
    ))
    const row = rowOf(view, "Previews V2 Prototyping Reuse")
    /* The ask, not the hand, is the second line — in ink. */
    const hand = row.querySelector("[data-hand]") as HTMLElement
    expect(hand.textContent).toBe("Two scopes fit THE-4335 — dashboard-only, or shared with the notifications worker?")
    expect(hand.className).toContain("text-ink")
    expect(within(row).queryByText("reading the ticket")).toBeNull()
    /* No Answer lead on line one; the options are line two's end, each cut
       at 16 characters with the whole option as its tooltip. */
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
    /* Pressing an option answers that request with that option, through the
       context's `answer`; the row is busy while it is in flight and did
       not open. */
    fireEvent.click(presses[1]!)
    await waitFor(() => expect(a.calls).toEqual([{ sessionId: asks.id, requestId: "r1", answer: { kind: "choice", value: "shared-worker" } }]))
    /* A busy press drops its tooltip for the reason's native title, so the
       pressed options are fresh elements. */
    const working = within(lead).getAllByRole("button")
    expect(working[0]!.getAttribute("aria-busy")).toBe("true")
    expect((working[0]! as HTMLButtonElement).disabled).toBe(true)
    expect(opened).toEqual([])
    await act(async () => a.release())
    await waitFor(() => expect(working[0]!.getAttribute("aria-busy")).not.toBe("true"))
    /* The ask still stands until the draw says so — nothing is faked — but
       an answered ask stays answered: no second press until the glance
       carries the next request. */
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
    /* The row's own click still opens the desk. */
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
    /* Exactly three stand as three. */
    const three = asking("w-three", "Three lanes", "Which lane?", { requestId: "r2", kind: "select", options: [{ value: "a", label: "a" }, { value: "b", label: "b" }, { value: "c", label: "c" }] })
    view.rerender(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([three])} sessions={[three]} frame={null} dispatch={answering().dispatch} stage={stageOf(opened, [])} />
      </TendViewProvider>,
    )
    expect(within(rowOf(view, "Three lanes").querySelector("[data-hand-lead]") as HTMLElement).getAllByRole("button").map((press) => press.textContent)).toEqual(["a", "b", "c"])
    /* A select that also takes the person's own words says so on the glance
       (`allowFreeform`), never as an option of its own: the words are the
       desk's — the ⋯ stands for them (ledger 269). */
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
    /* A second dialog is a new request. Reusing r40 after remount would
       correctly preserve the accepted answer until the draw clears it. */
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
    /* A different request replaces it: the old entries do not ride along. */
    view.rerender(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([second])} sessions={[second]} frame={null} dispatch={a.dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    await waitFor(() => expect((within(leadOf()).getByRole("radio", { name: "A" }) as HTMLInputElement).checked).toBe(false))
    expect((within(leadOf()).getByRole("textbox", { name: "Why?" }) as HTMLInputElement).value).toBe("")
    expect((within(leadOf()).getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true)
    /* The same request refused keeps every entry for the retry. */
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

  test("an answer in flight when its request is replaced lands on nobody: the replacement stays answerable and no follow-through is recorded", async () => {
    const options = [{ value: "a", label: "A" }, { value: "b", label: "B" }]
    const first = asking("w-stale", "Stale lane", "First?", { requestId: "r60", kind: "select", options })
    const second = asking("w-stale", "Stale lane", "Second?", { requestId: "r61", kind: "select", options })
    const a = answering()
    /* This renderer follows a session's next address only after it answered
       there; a stale answer must not count as one. */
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
    /* The replacement's own answer does count: this renderer follows the
       next address once. */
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
    /* Answered once: another verdict does not wake for the same request —
       the daemon would only say it is no longer pending. */
    await waitFor(() => expect(third().getAttribute("aria-busy")).not.toBe("true"))
    expect((within(lead).getByRole("button", { name: "Refuse" }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(within(lead).getByRole("button", { name: "Refuse" }))
    expect(a.calls).toHaveLength(1)
    /* A glance with no verdicts (an older daemon's) sends the person to the
       desk rather than guess at a yes or a no. */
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
    const resting: Session = { ...session("w-split", "Migration builder"), alive: false, conversation: { program: "pi", status: "exited", revision: 3, epoch: 1, pendingRequests: 0 } as Session["conversation"], lastActiveAt: new Date(Date.now() - 3_600_000).toISOString() }
    const waiting: Session = { ...session("w-export", "Export builder"), lastActiveAt: new Date(Date.now() - 3_600_000).toISOString() }
    const asks = [
      { id: "ask:split", from: { kind: "session" as const, id: resting.id }, about: { kind: "ticket", id: "THE-1" }, to: { kind: "you" as const }, question: "Split the migration into two PRs?", kind: "confirm" as const, options: [], askedAt: new Date().toISOString(), answer: null },
      { id: "ask:export", from: { kind: "session" as const, id: waiting.id }, about: { kind: "ticket", id: "THE-2" }, to: { kind: "ticket" as const, id: "THE-2" }, question: "CSV or JSON?", kind: "text" as const, options: [], askedAt: new Date().toISOString(), answer: null },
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
    /* The wait: the place in the word, no attention, a reply field for Brian's paste. */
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
    /* The glance carries the secret with its address: opened once, here. */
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
    /* Re-drawn, the same ask opens nothing twice. */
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
      if (action === "archive") { archived.push((input as { slot: string }).slot); return {} }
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
    /* A selection stands (a shift-click), so ⌫ and Esc on the page would
       archive and clear it: from the field they do neither, and ⏎ in the
       field never opens the row. */
    fireEvent.click(row, { shiftKey: true })
    expect(view.getByRole("toolbar", { name: "Selection" })).toBeDefined()
    fireEvent.input(field, { target: { value: "The projection lane's" } })
    fireEvent.keyDown(field, { key: "Backspace" })
    fireEvent.keyDown(field, { key: "Delete" })
    expect(archived).toEqual([])
    fireEvent.keyDown(field, { key: "ArrowDown", shiftKey: true })
    expect(document.activeElement).not.toBe(row)
    /* Esc clears the draft, not the selection. */
    fireEvent.keyDown(field, { key: "Escape" })
    expect(field.value).toBe("")
    expect(view.getByRole("toolbar", { name: "Selection" })).toBeDefined()
    /* ⇧⏎ is the browser's newline; with one in the draft the hint says the
       three keys. ⏎ sends the words and clears the field once the daemon
       took them. */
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
    /* Sent: the field rests until the glance carries the next ask. */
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
    const wrote = { ...session("w-wrote", "Grooming"), conversation: { program: "pi", status: "waiting", revision: 1, epoch: 1, pendingRequests: 1, question: "Which deadline counts?" } as Session["conversation"], lastActiveAt: new Date(Date.now() - 3_600_000).toISOString() }
    const asks = asking("w-phone", "Previews V2", "Two scopes fit THE-4335 — dashboard-only, or shared with the notifications worker?", { requestId: "r1", kind: "select", options: [{ value: "dashboard", label: "dashboard-only" }, { value: "shared", label: "shared" }] })
    const opened: Array<{ key: string; how: string | undefined }> = []
    const view = render(
      <TendViewProvider runtime={runtime}>
        <WorkersView draw={regionOf([wrote, asks])} sessions={[wrote, asks]} frame={null} dispatch={answering().dispatch} stage={stageOf(opened, [])} />
      </TendViewProvider>,
    )
    /* Words without a shape (an older daemon, or no dialog): Answer → desk. */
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
        <button onClick={() => void onPrompt?.({ message: words, invocationId: "kept-draft" })}>Send held message</button>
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
      workerId: fix.id, text: "Keep these words...", invocationId: "kept-draft",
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
	/* A composer retry reuses its original id, and the daemon consumes this
	   top-level metadata before validating the authored action's input. */
	fireEvent.click(view.getByRole("button", { name: `Send worker reply · ${fix.id}` }))
	await waitFor(() => expect(calls).toHaveLength(2))
	const expected = { action: "replyToWorker", input: {
		workerId: fix.id,
		text: "The worker's branch is ready.",
		attachments: [{ type: "file", machine, id: "upload-one", name: "notes.txt", mimeType: "text/plain", sizeBytes: 12 }],
		mode: "steer",
		invocationId: "composer-send-1",
	} }
	expect(calls).toEqual([expected, expected])
  })
  test("a remembered Files region uses the Worker's own root, and its editor carries the agent's cue", async () => {
    const d = daemon()
    const view = render(<Desk {...rememberingFiles(deskProps(fix.id, d))} />)
    expect(view.container.querySelector(`[data-worker-desk="${fix.id}"]`)).not.toBeNull()
    expect(view.getByText("Fix the wheel focus ring")).toBeDefined()
    expect(view.getByText(`Worker · ${machine} · tend · main`)).toBeDefined()
    expect(view.container.querySelector("[data-desk-root]")!.textContent).toBe("tend · main")
    fireEvent.click(view.getByRole("button", { name: "Open the board · B" }))
    expect(view.getByRole("region", { name: "Board" }).querySelector("[data-boards]")!.getAttribute("data-boards")).toBe(JSON.stringify({ session: fix.id }))
    expect(view.getByRole("region", { name: "Conversation" }).querySelector(`[data-conversation="${fix.id}"]`)).not.toBeNull()
    await waitFor(() => expect(d.of("filesList").map((call) => [call.input.sessionId, call.input.root, call.input.path])).toEqual([[fix.id, "worker:s-fix", ""]]))
    expect(await view.findByRole("button", { name: "a.ts" })).toBeDefined()
    /* The cue is a mark in the file it names, never a row above the desk
       (DK-03). Its file is not the one open, so what stands here is the
       path bar's glyph — and the cue alone opened nothing. */
    expect(view.queryByRole("group", { name: "Agent reveal cue" })).toBeNull()
    expect(view.getByRole("button", { name: "Reveal the agent's lines · focus.tsx" })).toBeDefined()
    expect(d.of("filesRead")).toEqual([])
    /* Opening a file reads it with the whole identity: session, machine, the Worker's root, path. */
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
    fireEvent.click(view.getByRole("button", { name: "Back to the board" }))
    expect(opened).toEqual([{ key: "(closed)", how: undefined }])
  })
})

/* ————— folders (the page's fifth grouping) ————— */

const folders = {
  folders: [
    { id: "f-deep", label: "Deep links" },
    { id: "f-empty", label: "Notifications" },
  ],
  filed: { "s-fix": { folder: "f-deep", place: 0, lastSeen: "2026-09-10T00:00:00.000Z" } },
  sort: { "f-deep": "manual" as const, "f-empty": "manual" as const },
}

/** The page's verbs live in the shell's title slot, so the harness lends
 *  one — `RegionActions` renders nothing without it. */
const foldered = (d: ReturnType<typeof daemon>) => {
  const titleActions = document.createElement("span")
  document.body.append(titleActions)
  const view = render(
    <TendViewProvider runtime={{ ...runtime, titleActions }}>
      <WorkersView draw={draw({ folders })} sessions={[fix, bare]} frame={null} dispatch={d.dispatch} stage={stageOf([], [])} />
    </TendViewProvider>,
  )
  /* The page starts By state; folders are the grouping the person chooses. */
  openMenu(view.getByRole("button", { name: "Group by" }))
  fireEvent.click(view.getByRole("menuitem", { name: "By folder" }))
  return { view, verbs: within(titleActions) }
}

describe("the Workers page, by folder", () => {
  test("the folders are the plates — an empty one included — and what nobody filed falls to Unfiled", () => {
    const { view } = foldered(daemon())
    const plates = [...view.container.querySelectorAll("[data-folder]")].map((node) => node.getAttribute("data-folder"))
    expect(plates).toEqual(["f-deep", "f-empty", "unfiled"])
    /* A folder you just made is a place to drop into, so it is drawn empty. */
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

  test("a refusal is the context's own words, on the page", async () => {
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
  test("the page opens the way the context last published, and choosing tells it", () => {
    const d = daemon()
    const titleActions = document.createElement("span")
    document.body.append(titleActions)
    const view = render(
      <TendViewProvider runtime={{ ...runtime, titleActions }}>
        <WorkersView draw={draw({ folders: { ...folders, grouping: "folder" } })} sessions={[fix, bare]} frame={null} dispatch={d.dispatch} stage={stageOf([], [])} />
      </TendViewProvider>,
    )
    /* Published as folders: the page is already foldered, no press needed. */
    expect(view.container.querySelector("[data-folder='f-deep']")).not.toBeNull()
    openMenu(view.getByRole("button", { name: "Group by" }))
    fireEvent.click(view.getByRole("menuitem", { name: "By branch" }))
    expect(d.of("groupWorkers")[0]!.input).toEqual({ by: "branch" })
    /* The choice stands while the draw catches up. */
    expect(view.container.querySelector("[data-folder='f-deep']")).toBeNull()
  })
})

describe("what the sidebar is told", () => {
  test("only a foldered page publishes groups, and they carry sessions in the folder's order", () => {
    expect(present({ draw: draw({ folders }), sessions: [] }).grouping).toBeUndefined()
    const grouped = present({ draw: draw({ folders: { ...folders, grouping: "folder" } }), sessions: [] }).grouping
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
    /* At rest there is nothing unfiled, so no plate stands for it. */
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
