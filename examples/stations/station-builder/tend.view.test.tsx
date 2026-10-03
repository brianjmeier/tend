import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor, within } from "@ui/test-support/render"
import { useState, type ReactNode } from "react"
import { TendViewProvider, type RegionProps, type TendBoardStation } from "tend/kit"

import StationBuilderView, { DRAFT_STATE, viewWordOf } from "./tend.view"
import type { BuilderDraw, DraftRow } from "./types"

afterEach(cleanup)

const station = (sessions: TendBoardStation["sessions"] = []): TendBoardStation => ({
  id: "station-builder",
  title: "Station builder",
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions,
  frame: null,
})

/** The shell lends the header's slot the view's verb lands in. */
function Page({ children, sessions = [] }: { readonly children: ReactNode; readonly sessions?: TendBoardStation["sessions"] }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  return (
    <TendViewProvider runtime={{ station: station(sessions), titleId: "station-builder-title", now: 0, titleActions: slot }}>
      <span data-title-actions-for="station-builder" ref={setSlot} />
      {children}
    </TendViewProvider>
  )
}

const stage = { key: null, open: () => {}, close: () => {}, openSession: () => {} }

const aDraft = (id: string, over: Partial<DraftRow> = {}): DraftRow => ({
  id,
  title: id[0]!.toUpperCase() + id.slice(1),
  template: "starter",
  directory: `/drafts/${id}`,
  declaredId: id,
  state: "written",
  compile: null,
  activation: null,
  requestId: null,
  requestDigest: null,
  failure: null,
  ...over,
})

const aDraw = (over: Partial<BuilderDraw> = {}): BuilderDraw => ({
  templatesRoot: "/templates",
  draftsRoot: "/drafts",
  templatesFailure: null,
  templates: [{ id: "shells", title: "Shells", description: "One action and one button open the same plain login shell." }],
  drafts: [],
  ...over,
})

const renderView = (draw: BuilderDraw | null, dispatch: RegionProps["dispatch"] = async () => ({}), sessions: RegionProps["sessions"] = []) =>
  render(
    <Page sessions={sessions}>
      <StationBuilderView draw={draw} sessions={sessions} frame={null} stage={stage} dispatch={dispatch} />
    </Page>,
  )

describe("the Station builder view", () => {
  test("one verb in the header — Start builder — dispatches, waits while pending, then is pressable again", async () => {
    let finish!: (value: object) => void
    const dispatched: Array<[string, object]> = []
    const pending = new Promise<object>((resolve) => {
      finish = resolve
    })
    const view = renderView(null, (action, input) => (dispatched.push([action, input]), pending))
    const button = view.getByRole("button", { name: "Start builder" })
    expect(button.closest("[data-title-actions-for]")).not.toBeNull()
    expect(view.getByText("No templates root configured")).toBeDefined()
    expect(view.getByText("No drafts")).toBeDefined()
    expect(view.getByText("No builder sessions")).toBeDefined()
    fireEvent.click(button)
    expect(dispatched).toEqual([["start", {}]])
    expect((button as HTMLButtonElement).disabled).toBe(true)
    finish({ id: "sess-1" })
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false))
  })

  test("templates are rows wearing 'template', drafts wear their state words and their facts as chips", () => {
    const drafts: DraftRow[] = [
      aDraft("one"),
      aDraft("two", { state: "compiles", compile: { status: "compiles" } }),
      aDraft("three", { state: "compile-failed", compile: { status: "failed", detail: 'tend.view.tsx: Could not resolve: "./missing"' } }),
      aDraft("four", { state: "active", compile: { status: "compiles" }, activation: { requestId: "r", stationId: "four", destinationName: "four", machine: "local", fingerprint: "f", viewStatus: "built" } }),
      aDraft("five", { state: "active", compile: { status: "compiles" }, activation: { requestId: "r", stationId: "five", destinationName: "five", machine: "local", fingerprint: "f", viewStatus: "failed" } }),
      aDraft("six", { state: "activation-failed", compile: { status: "compiles" }, failure: "Source tree enumeration is unverified on this platform; only macOS arm64 is supported." }),
      aDraft("seven", { template: null }),
    ]
    const view = renderView(aDraw({ drafts }))
    expect(view.getByText("Shells")).toBeDefined()
    expect(view.getByText("template")).toBeDefined()
    expect(view.getByText("shells")).toBeDefined()
    expect(view.queryByText("No templates")).toBeNull()
    /* Each draft's word, in row order — the ids are chips, so they are
       chosen not to spell a state word. */
    const rows = view.getAllByText(/^(written|compiles|compile failed|active|publication unconfirmed)$/)
    expect(rows.map((node) => node.textContent)).toEqual(["written", "compiles", "compile failed", "active", "active", "publication unconfirmed", "written"])
    expect(view.getByText("view built")).toBeDefined()
    expect(view.getByText("view failed")).toBeDefined()
    expect(view.getAllByText("starter")).toHaveLength(6)
    expect(Object.values(DRAFT_STATE).map((state) => state.word)).toEqual(["written", "compiles", "compile failed", "active", "publication unconfirmed"])
    expect(viewWordOf("absent")).toBe("no view")
  })

  test("a failed draft is a banner row with the sentence and a Retry — the preview or the activation again", async () => {
    const dispatched: Array<[string, object]> = []
    const dispatch: RegionProps["dispatch"] = async (action, input) => (dispatched.push([action, input]), {})
    const drafts: DraftRow[] = [
      aDraft("broken", { state: "compile-failed", compile: { status: "failed", detail: 'tend.view.tsx: Could not resolve: "./missing"' } }),
      aDraft("refused", { state: "activation-failed", compile: { status: "compiles" }, failure: "Source tree enumeration is unverified on this platform; only macOS arm64 is supported." }),
    ]
    const view = renderView(aDraw({ drafts }), dispatch)
    /* A warn banner is a status row (the empty states are too); the lost
       one is the page's only alert. */
    const compileBanner = view.getAllByRole("status").find((node) => node.textContent?.includes("compile failed"))!
    expect(compileBanner.textContent).toContain("Broken · compile failed")
    expect(compileBanner.textContent).toContain('Could not resolve: "./missing"')
    fireEvent.click(within(compileBanner).getByRole("button", { name: "Retry" }))
    const activationBanner = view.getByRole("alert")
    expect(activationBanner.textContent).toContain("Refused · publication unconfirmed")
    expect(activationBanner.textContent).toContain("only macOS arm64")
    fireEvent.click(within(activationBanner).getByRole("button", { name: "Retry" }))
    expect(dispatched).toEqual([
      ["preview", { id: "broken" }],
      ["activate", { id: "refused" }],
    ])
    expect(view.container.querySelector("h1, h2, h3")).toBeNull()
  })

  test("a draft's verbs dispatch preview, activate and discard; a refused verb is a banner with Retry, never a red heading", async () => {
    const dispatched: Array<[string, object]> = []
    let refuse = true
    const dispatch: RegionProps["dispatch"] = async (action, input) => {
      dispatched.push([action, input])
      if (refuse && action === "activate") throw new Error("Station loading is unavailable on this daemon.")
      return {}
    }
    const view = renderView(aDraw({ drafts: [aDraft("notes", { state: "compiles", compile: { status: "compiles" } })] }), dispatch)
    fireEvent.click(view.getByRole("button", { name: "Preview" }))
    fireEvent.click(view.getByRole("button", { name: "Discard" }))
    fireEvent.click(view.getByRole("button", { name: "Activate" }))
    const banner = await view.findByRole("alert")
    expect(banner.textContent).toContain("Notes · activate: Station loading is unavailable on this daemon.")
    expect(view.container.querySelector(".text-red h1, .text-red h2, h1, h2, h3")).toBeNull()
    refuse = false
    fireEvent.click(within(banner).getByRole("button", { name: "Retry" }))
    await waitFor(() => expect(view.queryByRole("alert")).toBeNull())
    expect(dispatched).toEqual([
      ["preview", { id: "notes" }],
      ["discard", { id: "notes" }],
      ["activate", { id: "notes" }],
      ["activate", { id: "notes" }],
    ])
  })

  test("an unreadable templates root is a banner whose Retry lists the templates again", () => {
    const dispatched: Array<[string, object]> = []
    const view = renderView(aDraw({ templates: [], templatesFailure: "The templates root /templates cannot be read." }), async (action, input) => (dispatched.push([action, input]), {}))
    const banner = view.getAllByRole("status").find((node) => node.textContent?.includes("cannot be read"))!
    expect(banner.textContent).toContain("The templates root /templates cannot be read.")
    fireEvent.click(within(banner).getByRole("button", { name: "Retry" }))
    expect(dispatched).toEqual([["listTemplates", {}]])
    expect(view.getByText("No templates")).toBeDefined()
  })

  test("a builder conversation is a session row", () => {
    const session = { id: "sess-1", displayName: "Station builder", alive: true, machine: "local", terminal: "zellij", mail: { revision: 0, count: 0 }, card: { station: null, agent: null }, conversation: { program: "pi", status: "running" as const, revision: 1, epoch: 1, pendingRequests: 0 } }
    const view = renderView(aDraw(), async () => ({}), [session])
    expect(view.getByRole("button", { name: /^Station builder/ })).toBeDefined()
    expect(view.queryByText("No builder sessions")).toBeNull()
  })

  test("publication history recovers a discarded draft's exact request and new attempts stay explicit", async () => {
    const dispatched: Array<[string, object]> = []
    const view = renderView(aDraw({
      drafts: [aDraft("notes", { requestId: "latest", state: "activation-failed", failure: "Unconfirmed" })],
      publications: [{ id: "discarded", requestId: "older-request", activation: null, failure: "Lost response" }],
    }), async (action, input) => (dispatched.push([action, input]), {}))
    expect(view.getByText("older-request")).toBeDefined()
    expect(view.getByText(/Discard removes draft files, not publication/)).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Recover" }))
    fireEvent.click(view.getByRole("button", { name: "Start new attempt" }))
    await waitFor(() => expect(dispatched).toEqual([
      ["activate", { id: "discarded", requestId: "older-request" }],
      ["startNewAttempt", { id: "notes" }],
    ]))
  })
})
