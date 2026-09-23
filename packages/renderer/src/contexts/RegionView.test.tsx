/**
 * The view loader, exercised the way production exercises it: sources become
 * modules through a real blob import against the published runtime globals —
 * including one bundle built by the daemon's own bundler, so the two halves
 * of the §8 handshake (synthesized externals, published namespaces) are
 * pinned against each other in one test.
 */

import "../../test-support/test-dom"

import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { StrictMode, useState } from "react"

import { buildContextViewModule } from "../../../../apps/daemon/src/contexts/context-view"
import type { TendBoardStation, TendBoardSession } from "../../../protocol/src/client"
import { installExternalLinkPort } from "../platform/external-links"
import { loadView, RegionView, useConversationPresentation, useRegionStart } from "./RegionView"
import { readViewFailures, resetViewFailures } from "./view-failures"
import { TendViewProvider } from "../../../kit/src/index"

afterEach(cleanup)
afterEach(resetViewFailures)

describe("authored conversation presentation modules", () => {
  test("a selected tool body is accepted and malformed selection is rejected", async () => {
    const loaded = await loadView("/views/tool-body", async () => `export default function Region(){return null}; export const conversation={ToolBody:()=>null}`)
    expect(typeof loaded.conversation?.ToolBody).toBe("function")
    await expect(loadView("/views/tool-body-invalid", async () => `export default function Region(){return null}; export const conversation={ToolBody:3}`)).rejects.toThrow("conversation export")
  })

  test("shares the existing import and adopts owner replacement without remounting children", async () => {
    const owner = aContext("conversation-owner", "one")
    const world = recordingClient(async href => `export default function Region() { return null }; export const conversation = { Footer: function Footer() { return ${JSON.stringify(href)} } }`)
    function Host({ context }: { context: TendBoardStation }) {
      const loaded = useConversationPresentation(context, world.client.fetchViewBundle)
      const Footer = loaded?.presentation?.Footer
      return <><input aria-label="Preserved draft" defaultValue="unsent" />{Footer ? <Footer sessionId="s" epoch={1} model="" level="" modelValue={null} effort={null} chips={[]} statusLine={null} /> : null}</>
    }
    const view = render(<Host context={owner} />)
    const editor = view.getByRole("textbox")
    await waitFor(() => expect(view.queryByText(owner.view!.href) !== null).toBe(true))
    await loadView(owner.view!.href, world.client.fetchViewBundle)
    expect(world.fetched).toEqual([owner.view!.href])
    const next = aContext("conversation-owner", "two")
    view.rerender(<Host context={next} />)
    await waitFor(() => expect(view.queryByText(next.view!.href) !== null).toBe(true))
    expect(view.getByRole("textbox") === editor).toBe(true)
    expect((editor as HTMLInputElement).value).toBe("unsent")
  })

  test("a later owner revision retries a failed import at the same fingerprint", async () => {
    const owner = aContext("retry-conversation-owner", "same")
    let attempts = 0
    const fetch = async () => { if (++attempts === 1) throw new Error("temporary failure"); return `export default function Region(){return null}; export const conversation={Footer:()=>"ready"}` }
    function Host({ context }: { context: TendBoardStation }) {
      const loaded = useConversationPresentation(context, fetch)
      return <p>{loaded?.error ?? (loaded?.presentation ? "recovered" : "default")}</p>
    }
    const view = render(<Host context={owner} />)
    await waitFor(() => expect(view.queryByText("temporary failure") !== null).toBe(true))
    view.rerender(<Host context={{ ...owner, updatedRevision: 2 }} />)
    await waitFor(() => expect(view.queryByText("recovered") !== null).toBe(true))
    expect(attempts).toBe(2)
  })

  test("invalid conversation parts fail explicitly instead of becoming a silent default", async () => {
    await expect(loadView("/views/conversation-invalid", async () => `export default function Region() { return null }; export const conversation = { Footer: 3 }`)).rejects.toThrow("conversation export")
  })

  test("a late previous owner's import cannot replace the current owner or its fallback", async () => {
    const previous = Promise.withResolvers<string>()
    const first = aContext("late-conversation-owner", "first")
    const second = aContext("current-conversation-owner", "second")
    const fetch = (href: string) => href === first.view!.href ? previous.promise : Promise.reject(new Error("owner bundle unavailable"))
    function Host({ context }: { context: TendBoardStation }) {
      const loaded = useConversationPresentation(context, fetch)
      return <p>{loaded?.error ?? (loaded?.presentation ? "custom" : "default")}</p>
    }
    const view = render(<Host context={first} />)
    view.rerender(<Host context={second} />)
    await waitFor(() => expect(view.queryByText("owner bundle unavailable") !== null).toBe(true))
    await act(async () => {
      previous.resolve(`export default function Region(){return null}; export const conversation={Footer:()=>"stale"}`)
      await loadView(first.view!.href, fetch)
    })
    expect(view.queryByText("custom")).toBeNull()
    expect(view.getByText("owner bundle unavailable")).toBeDefined()
  })
})

const aSession = (id: string, displayName: string): TendBoardSession => ({
  id,
  displayName,
  alive: true,
  machine: "local",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { context: { title: "watching" }, agent: { title: "on it" } },
})

/* Each test names its own context, because the loader's module cache is
   deliberately app-lifetime: an href seen twice must not fetch twice, so an
   href must never mean two different sources. */
const aContext = (
  id: string,
  fingerprint: string | null,
  overrides: Partial<TendBoardStation> = {},
): TendBoardStation => ({
  id,
  title: id,
  updatedRevision: 0,
  draw: null,
  view:
    fingerprint === null
      ? null
      : { href: `/v1/views/${id}/${fingerprint}`, fingerprint },
  pendingVersion: null,
  sessions: [],
  frame: null,
  ...overrides,
})

const recordingClient = (sourceFor: (href: string) => Promise<string>) => {
  const fetched: string[] = []
  const dispatched: Array<{
    contextId: string
    action: string
    input: object
  }> = []
  return {
    fetched,
    dispatched,
    client: {
      fetchViewBundle: (href: string) => {
        fetched.push(href)
        return sourceFor(href)
      },
      dispatchAction: async (
        contextId: string,
        action: string,
        input: object,
      ) => {
        dispatched.push({ contextId, action, input })
        return { ok: true }
      },
      contextPrograms: () => Promise.reject(new Error("No programs are offered here.")),
    },
  }
}

const renderRegion = (
  context: TendBoardStation,
  client: Parameters<typeof RegionView>[0]["client"],
  revision = 1,
) =>
  render(
    <TendViewProvider runtime={{ context, titleId: "region-title-0" }}>
      <RegionView context={context} client={client} revision={revision} />
    </TendViewProvider>,
  )

const noContextPrograms = async () => { throw new Error("No program read in an isolated view test.") }

test("a machine region never imports its authored bundle in the phone key origin", async () => {
  const context = aContext("workers", "isolated1")
  let fetchedAsData = 0
  let parentImports = 0
  const client = {
    fetchViewBundle: async () => { parentImports++; throw new Error("parent import attempted") },
    dispatchAction: async () => ({}),
    contextPrograms: noContextPrograms,
    isolatedViews: {
      frameUrl: "/isolated-view.html",
      fetchBundle: async () => { fetchedAsData++; return "export default function Region() { return null }" },
    },
  }
  const view = renderRegion(context, client)
  await waitFor(() => expect(fetchedAsData).toBe(1))
  expect(parentImports).toBe(0)
  const frame = view.container.querySelector("iframe")
  expect(frame?.getAttribute("sandbox")).toBe("allow-scripts")
  expect(frame?.getAttribute("src")).toBe("/isolated-view.html")
})

test("an isolated view failure removes its frame and closes its action port", async () => {
  const context = aContext("workers", "isolation-failure")
  const dispatched: string[] = []
  const client = {
    fetchViewBundle: async () => { throw new Error("parent import attempted") },
    dispatchAction: async (_context: string, action: string) => { dispatched.push(action); return {} },
    contextPrograms: noContextPrograms,
    isolatedViews: { frameUrl: "/isolated-view.html", fetchBundle: async () => "export default function Region() { return null }" },
  }
  const view = renderRegion(context, client)
  const frame = view.container.querySelector("iframe")!
  const posting = spyOn(frame.contentWindow!, "postMessage")
  fireEvent.load(frame)
  const visitor = ((posting.mock.calls as unknown as unknown[][])[0]?.[2] as MessagePort[] | undefined)?.[0]
  expect(visitor).toBeDefined()
  visitor!.postMessage({ kind: "error", message: "render failed" })
  await waitFor(() => expect(view.container.querySelector("iframe")).toBeNull())
  visitor!.postMessage({ kind: "action", id: 1, name: "fix", input: {} })
  await Promise.resolve()
  expect(dispatched).toEqual([])
  expect(view.getByText("render failed")).toBeDefined()
})

test("isolated fetch and size failures remove the frame before fallback", async () => {
  for (const [fingerprint, fetchBundle] of [
    ["fetch-refused", async () => { throw new Error("source refused") }],
    ["bundle-oversize", async () => "x".repeat(4 * 1024 * 1024 + 1)],
  ] as const) {
    const context = aContext(`workers-${fingerprint}`, fingerprint)
    const client = {
      fetchViewBundle: async () => { throw new Error("parent import attempted") },
      dispatchAction: async () => ({}),
      contextPrograms: noContextPrograms,
      isolatedViews: { frameUrl: "/isolated-view.html", fetchBundle },
    }
    const view = renderRegion(context, client)
    if (fingerprint === "bundle-oversize") fireEvent.load(view.container.querySelector("iframe")!)
    await waitFor(() => expect(view.container.querySelector("iframe")).toBeNull())
    expect(view.getByRole("alert")).toBeDefined()
    view.unmount()
  }
})

test("new snapshots update an isolated frame without resending its source", async () => {
  const context = aContext("workers", "stable-module")
  const client = {
    fetchViewBundle: async () => { throw new Error("parent import attempted") },
    dispatchAction: async () => ({}),
    contextPrograms: noContextPrograms,
    isolatedViews: { frameUrl: "/isolated-view.html", fetchBundle: async () => "export default function Region() { return null }" },
  }
  const view = renderRegion(context, client)
  const frame = view.container.querySelector("iframe")!
  const posting = spyOn(frame.contentWindow!, "postMessage")
  fireEvent.load(frame)
  const visitor = ((posting.mock.calls as unknown as unknown[][])[0]?.[2] as MessagePort[] | undefined)?.[0]
  expect(visitor).toBeDefined()
  const messages: Array<Record<string, unknown>> = []
  visitor!.onmessage = event => messages.push(event.data as Record<string, unknown>)
  await waitFor(() => expect(messages[0]?.kind).toBe("load"))
  const updated = { ...context, draw: { value: 2 }, updatedRevision: 2 }
  view.rerender(<TendViewProvider runtime={{ context: updated, titleId: "region-title-0" }}>
    <RegionView context={updated} client={client} revision={2} />
  </TendViewProvider>)
  await waitFor(() => expect(messages[1]?.kind).toBe("update"))
  expect(messages[1]).not.toHaveProperty("source")
  expect(view.container.querySelector("iframe")).toBe(frame)
})

test("a later same-href reload receives the isolated frame's rendered acknowledgment", async () => {
  const context = aContext("workers", "late-reload")
  const client = {
    fetchViewBundle: async () => { throw new Error("parent import attempted") },
    dispatchAction: async () => ({}),
    contextPrograms: noContextPrograms,
    isolatedViews: { frameUrl: "/isolated-view.html", fetchBundle: async () => "export default function Region() { return null }" },
  }
  const view = renderRegion(context, client)
  const frame = view.container.querySelector("iframe")!
  const posting = spyOn(frame.contentWindow!, "postMessage")
  fireEvent.load(frame)
  const visitor = ((posting.mock.calls as unknown as unknown[][])[0]?.[2] as MessagePort[] | undefined)?.[0]
  expect(visitor).toBeDefined()
  const messages: unknown[] = []
  visitor!.onmessage = event => messages.push(event.data)
  await waitFor(() => expect(messages).toHaveLength(1))
  const settled: string[] = []
  const updated = { ...context, draw: { new: true }, updatedRevision: 2 }
  view.rerender(<TendViewProvider runtime={{ context: updated, titleId: "region-title-0" }}>
    <RegionView context={updated} client={client} revision={2} onPresentationSettled={fingerprint => settled.push(fingerprint)} />
  </TendViewProvider>)
  await waitFor(() => expect(messages).toHaveLength(2))
  visitor!.postMessage({ kind: "rendered" })
  await waitFor(() => expect(settled).toEqual(["late-reload"]))
})

test("a newer snapshot retries an isolated bundle fetch refused at the same href", async () => {
  const context = aContext("workers", "same-href-retry")
  let attempts = 0
  const client = {
    fetchViewBundle: async () => { throw new Error("parent import attempted") },
    dispatchAction: async () => ({}),
    contextPrograms: noContextPrograms,
    isolatedViews: { frameUrl: "/isolated-view.html", fetchBundle: async () => {
      attempts++
      if (attempts === 1) throw new Error("temporarily unavailable")
      return "export default function Region() { return null }"
    } },
  }
  const view = renderRegion(context, client, 1)
  await waitFor(() => expect(view.container.querySelector("iframe")).toBeNull())
  const updated = { ...context, updatedRevision: 2 }
  view.rerender(<TendViewProvider runtime={{ context: updated, titleId: "region-title-0" }}>
    <RegionView context={updated} client={client} revision={2} />
  </TendViewProvider>)
  await waitFor(() => expect(attempts).toBe(2))
  expect(view.container.querySelector("iframe")).not.toBeNull()
})

test("a recovered connection can retry the same isolated href without a new snapshot revision", async () => {
  const context = aContext("workers", "same-revision-reconnect")
  let connected = false
  let attempts = 0
  const client = {
    fetchViewBundle: async () => { throw new Error("parent import attempted") },
    dispatchAction: async () => ({}),
    contextPrograms: noContextPrograms,
    isolatedViews: { frameUrl: "/isolated-view.html", fetchBundle: async () => {
      attempts++
      if (!connected) throw new Error("machine is away")
      return "export default function Region() { return null }"
    } },
  }
  const view = renderRegion(context, client, 7)
  await waitFor(() => expect(view.container.querySelector("iframe")).toBeNull())
  expect(attempts).toBe(1)
  connected = true
  view.rerender(<TendViewProvider runtime={{ context, titleId: "region-title-0" }}>
    <RegionView context={context} client={client} revision={7} />
  </TendViewProvider>)
  expect(attempts).toBe(1)
  fireEvent.click(view.getByRole("button", { name: "Retry view" }))
  await waitFor(() => expect(attempts).toBe(2))
  expect(view.container.querySelector("iframe")).not.toBeNull()
})

test("replacing an isolated view retires the previous frame's action port", async () => {
  const context = aContext("workers", "first-module")
  const dispatched: string[] = []
  const client = {
    fetchViewBundle: async () => { throw new Error("parent import attempted") },
    dispatchAction: async (_context: string, action: string) => { dispatched.push(action); return {} },
    contextPrograms: noContextPrograms,
    isolatedViews: { frameUrl: "/isolated-view.html", fetchBundle: async () => "export default function Region() { return null }" },
  }
  const view = renderRegion(context, client)
  const oldFrame = view.container.querySelector("iframe")!
  const posting = spyOn(oldFrame.contentWindow!, "postMessage")
  fireEvent.load(oldFrame)
  const oldPort = ((posting.mock.calls as unknown as unknown[][])[0]?.[2] as MessagePort[] | undefined)?.[0]
  expect(oldPort).toBeDefined()
  const next = aContext("workers", "second-module")
  await act(async () => {
    view.rerender(<TendViewProvider runtime={{ context: next, titleId: "region-title-0" }}>
      <RegionView context={next} client={client} revision={2} />
    </TendViewProvider>)
  })
  expect(view.container.querySelector("iframe")).not.toBe(oldFrame)
  oldPort!.postMessage({ kind: "action", id: 1, name: "fix", input: {} })
  await Promise.resolve()
  expect(dispatched).toEqual([])
})

/** What the header's state slot says about a failed view: which failure,
 *  its word, the sentence behind the word, and the verbs offered. */
const failureOf = (root: ParentNode) => {
  const slot = root.querySelector("[data-view-failure]")
  if (slot === null) return null
  return {
    kind: slot.getAttribute("data-view-failure"),
    word: slot.querySelector("[data-header-state] > *")?.textContent ?? null,
    sentence: slot.querySelector("[data-header-state-detail]")?.textContent ?? null,
    verbs: [...slot.querySelectorAll("button")].slice(1).map((button) => button.textContent?.trim()),
  }
}

/* A source shaped exactly like the daemon's output: bare specifiers already
   compiled to reads of the renderer's published globals. */
const globalsReactSource = (body: string) =>
  [
    `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
    body,
  ].join("\n")

describe("RegionView", () => {
  test("a context declaring an agent lends its intake the start picker, and the pick rides the submit's dispatch as its start (AG-03)", async () => {
    const dispatched: Array<{ action: string; input: object; start: { program: string } | undefined }> = []
    const reads: string[] = []
    const client: Parameters<typeof RegionView>[0]["client"] = {
      fetchViewBundle: () =>
        Promise.resolve(
          globalsReactSource(
            `const ui = globalThis[globalThis.Symbol.for("tend.view.tend/kit")]
             export default (props) => runtime.createElement(ui.RegionIntake,
               { label: "New chat", submitLabel: "Start", onSubmit: () => props.dispatch("chat", { goal: "hi" }) },
               runtime.createElement("p", null, "fields"))`,
          ),
        ),
      dispatchAction: async (_contextId, action, input, start) => {
        dispatched.push({ action, input, start })
        return {}
      },
      contextPrograms: async (contextId) => {
        reads.push(contextId)
        return {
          currentProgram: "pi",
          programs: [
            { id: "pi", label: "Pi", state: "ready", available: true },
            { id: "claude-code", label: "Claude Code", state: "installed", available: true },
          ],
        }
      },
    }
    const context = aContext("start-picker", "fp1", { agent: "pi", agentLabel: "Pi" })
    function Host() {
      const [slot, setSlot] = useState<HTMLElement | null>(null)
      return (
        <TendViewProvider runtime={{ context, titleId: "region-title-0" }}>
          <span data-title-actions-for="start-picker" ref={setSlot} />
          <RegionView context={context} client={client} revision={1} titleActions={slot} addsSessions />
        </TendViewProvider>
      )
    }
    const view = render(<Host />)
    await waitFor(() => expect(view.getByRole("button", { name: "New chat" })).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "New chat" }))
    /* Nothing is read until the picker opens; the trigger already wears the
       declared agent from the snapshot, by its name. */
    expect(reads).toEqual([])
    fireEvent.click(view.getByRole("button", { name: "Provider: Pi" }))
    await waitFor(() => expect(view.getByRole("menuitemradio", { name: "Claude Code" })).toBeDefined())
    expect(reads).toEqual(["start-picker"])
    fireEvent.click(view.getByRole("menuitemradio", { name: "Claude Code" }))
    fireEvent.click(view.getByRole("button", { name: "Start" }))
    await waitFor(() => expect(dispatched).toHaveLength(1))
    expect(dispatched[0]).toEqual({ action: "chat", input: { goal: "hi" }, start: { program: "claude-code" } })
    /* The next start, unpicked, is the plain dispatch: the station's agent. */
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())
    fireEvent.click(view.getByRole("button", { name: "New chat" }))
    fireEvent.click(view.getByRole("button", { name: "Start" }))
    await waitFor(() => expect(dispatched).toHaveLength(2))
    expect(dispatched[1]?.start).toBeUndefined()
  })

  test("a submit written with await keeps its pick across the await: every dispatch it makes carries the start, and none after its answer settles does (AG-03)", async () => {
    const dispatched: Array<{ action: string; start: { program: string } | undefined }> = []
    let settle: (() => void) | undefined
    const client: Parameters<typeof RegionView>[0]["client"] = {
      fetchViewBundle: () =>
        Promise.resolve(
          globalsReactSource(
            `const ui = globalThis[globalThis.Symbol.for("tend.view.tend/kit")]
             export default (props) => runtime.createElement("div", null,
               runtime.createElement(ui.RegionIntake,
                 { label: "New chat", submitLabel: "Start",
                   /* The ordinary authored shape: check first, then start. */
                   onSubmit: async () => { await props.dispatch("validate", {}); return props.dispatch("chat", {}) } },
                 runtime.createElement("p", null, "fields")),
               runtime.createElement("button", { type: "button", onClick: () => props.dispatch("stop", {}) }, "Stop"))`,
          ),
        ),
      dispatchAction: (_contextId, action, _input, start) => {
        dispatched.push({ action, start })
        return action === "chat" ? new Promise((resolve) => { settle = () => resolve({}) }) : Promise.resolve({})
      },
      contextPrograms: async () => ({
        currentProgram: "pi",
        programs: [
          { id: "pi", label: "Pi", state: "ready", available: true },
          { id: "claude-code", label: "Claude Code", state: "installed", available: true },
        ],
      }),
    }
    const context = aContext("awaited-start", "fp1", { agent: "pi", agentLabel: "Pi" })
    function Host() {
      const [slot, setSlot] = useState<HTMLElement | null>(null)
      return (
        <TendViewProvider runtime={{ context, titleId: "region-title-0" }}>
          <span data-title-actions-for="awaited-start" ref={setSlot} />
          <RegionView context={context} client={client} revision={1} titleActions={slot} addsSessions />
        </TendViewProvider>
      )
    }
    const view = render(<Host />)
    await waitFor(() => expect(view.getByRole("button", { name: "New chat" })).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "New chat" }))
    fireEvent.click(view.getByRole("button", { name: "Provider: Pi" }))
    fireEvent.click(await view.findByRole("menuitemradio", { name: "Claude Code" }))
    fireEvent.click(view.getByRole("button", { name: "Start" }))
    /* The start comes after an await: it still wears the pick. */
    await waitFor(() => expect(dispatched).toHaveLength(2))
    expect(dispatched).toEqual([
      { action: "validate", start: { program: "claude-code" } },
      { action: "chat", start: { program: "claude-code" } },
    ])
    /* The answer settles; the pick leaves with it. */
    settle?.()
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())
    fireEvent.click(view.getByRole("button", { name: "Stop" }))
    await waitFor(() => expect(dispatched).toHaveLength(3))
    expect(dispatched[2]).toEqual({ action: "stop", start: undefined })
  })

  for (const outcome of ["success", "rejection"] as const) test(`a second intake waits through A's validation ${outcome} and then starts on its own program`, async () => {
    const dispatched: Array<{ action: string; start: { program: string } | undefined }> = []
    let finishValidation: ((failure?: Error) => void) | undefined
    let finishSpawn: (() => void) | undefined
    let land: (() => void) | undefined
    const client: Parameters<typeof RegionView>[0]["client"] = {
      fetchViewBundle: () => Promise.resolve(globalsReactSource(
        `const ui = globalThis[globalThis.Symbol.for("tend.view.tend/kit")]
         export default (props) => runtime.createElement("div", null,
           runtime.createElement(ui.RegionIntake,
             { label: "New A", submitLabel: "Start A", onSubmit: async () => {
               await props.dispatch("validateA", {}); return props.dispatch("spawnA", {})
             } }, runtime.createElement("p", null, "A fields")),
           runtime.createElement(ui.RegionIntake,
             { label: "New B", submitLabel: "Start B", onSubmit: () => props.dispatch("spawnB", {}) },
             runtime.createElement("p", null, "B fields")),
           runtime.createElement("button", { type: "button", onClick: () => props.dispatch("stop", {}) }, "Stop"))`,
      )),
      dispatchAction: (_contextId, action, _input, start) => {
        dispatched.push({ action, start })
        return action === "validateA" ? new Promise((resolve, reject) => { finishValidation = (failure) => failure === undefined ? resolve({}) : reject(failure) })
          : action === "spawnA" ? new Promise((resolve) => { finishSpawn = () => resolve({}) }) : Promise.resolve({})
      },
      contextPrograms: async () => ({
        currentProgram: "pi",
        programs: [
          { id: "pi", label: "Pi", state: "ready", available: true },
          { id: "codex", label: "Codex", state: "installed", available: true },
          { id: "claude-code", label: "Claude Code", state: "installed", available: true },
        ],
      }),
    }
    const context = aContext("overlapping-starts", "fp1", { agent: "pi", agentLabel: "Pi" })
    function Host() {
      const [slot, setSlot] = useState<HTMLElement | null>(null)
      const [sessions, setSessions] = useState<TendBoardStation["sessions"]>([])
      land = () => setSessions([aSession("arrived-A", "A")])
      const current = { ...context, sessions }
      return (
        <TendViewProvider runtime={{ context: current, titleId: "region-title-0" }}>
          <span data-title-actions-for="overlapping-starts" ref={setSlot} />
          <RegionView context={current} client={client} revision={1} titleActions={slot} addsSessions />
        </TendViewProvider>
      )
    }
    const view = render(<Host />)
    await waitFor(() => expect(view.getByRole("button", { name: "New A" })).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "New A" }))
    const a = view.getByRole("dialog", { name: "New A" })
    fireEvent.click(within(a).getByRole("button", { name: "Provider: Pi" }))
    fireEvent.click(await within(a).findByRole("menuitemradio", { name: "Codex" }))
    fireEvent.click(within(a).getByRole("button", { name: "Start A" }))
    expect(dispatched).toEqual([{ action: "validateA", start: { program: "codex" } }])
    fireEvent.click(view.getByRole("button", { name: "New B" }))
    const b = view.getByRole("dialog", { name: "New B" })
    fireEvent.click(within(b).getByRole("button", { name: "Provider: Pi" }))
    fireEvent.click(await within(b).findByRole("menuitemradio", { name: "Claude Code" }))
    fireEvent.click(within(b).getByRole("button", { name: "Start B" }))
    expect(within(b).getByRole("button", { name: "Waiting to start…" }).hasAttribute("disabled")).toBe(true)
    const submittedProvider = within(b).getByRole("button", { name: "Provider: Claude Code" })
    expect(submittedProvider.getAttribute("aria-disabled")).toBe("true")
    fireEvent.click(submittedProvider)
    expect(within(b).queryByRole("menu", { name: "Provider" })).toBeNull()
    expect(within(b).getByRole("button", { name: "Provider: Claude Code" })).toBeDefined()
    expect(dispatched).toEqual([{ action: "validateA", start: { program: "codex" } }])
    fireEvent.click(view.getByRole("button", { name: "Stop" }))
    expect(dispatched[1]).toEqual({ action: "stop", start: { program: "codex" } })
    finishValidation?.(outcome === "rejection" ? new Error("Validation failed.") : undefined)
    if (outcome === "success") {
      await waitFor(() => expect(dispatched).toHaveLength(3))
      await act(async () => land?.())
      expect(within(b).getByRole("button", { name: "Waiting to start…" })).toBeDefined()
      expect(within(b).getByRole("button", { name: "Provider: Claude Code" })).toBeDefined()
      finishSpawn?.()
    }
    await waitFor(() => expect(dispatched).toHaveLength(outcome === "success" ? 4 : 3))
    expect(dispatched.slice(2)).toEqual(outcome === "success"
      ? [{ action: "spawnA", start: { program: "codex" } }, { action: "spawnB", start: { program: "claude-code" } }]
      : [{ action: "spawnB", start: { program: "claude-code" } }])
    if (outcome === "rejection") await waitFor(() => expect(within(a).getByText("Validation failed.")).toBeDefined())
  })

  for (const outcome of ["success", "rejection"] as const) test(`A's late session does not close B before B's ${outcome}`, async () => {
    const dispatched: Array<{ action: string; start: { program: string } | undefined }> = []
    let finishA: (() => void) | undefined
    let finishB: ((failure?: Error) => void) | undefined
    let landA: (() => void) | undefined
    const client: Parameters<typeof RegionView>[0]["client"] = {
      fetchViewBundle: () => Promise.resolve(globalsReactSource(
        `const ui = globalThis[globalThis.Symbol.for("tend.view.tend/kit")]
         export default (props) => runtime.createElement("div", null,
           runtime.createElement(ui.RegionIntake,
             { label: "New A", submitLabel: "Start A", onSubmit: () => props.dispatch("spawnA", {}) },
             runtime.createElement("p", null, "A fields")),
           runtime.createElement(ui.RegionIntake,
             { label: "New B", submitLabel: "Start B", onSubmit: () => props.dispatch("spawnB", {}) },
             runtime.createElement("p", null, "B fields")))`,
      )),
      dispatchAction: (_contextId, action, _input, start) => {
        dispatched.push({ action, start })
        return new Promise((resolve, reject) => {
          if (action === "spawnA") finishA = () => resolve({})
          else finishB = (failure) => failure === undefined ? resolve({}) : reject(failure)
        })
      },
      contextPrograms: async () => ({ currentProgram: "pi", programs: [
        { id: "pi", label: "Pi", state: "ready", available: true },
        { id: "claude-code", label: "Claude Code", state: "installed", available: true },
      ] }),
    }
    const context = aContext("late-arrival", "fp1", { agent: "pi", agentLabel: "Pi" })
    function Host() {
      const [slot, setSlot] = useState<HTMLElement | null>(null)
      const [sessions, setSessions] = useState<TendBoardStation["sessions"]>([])
      landA = () => setSessions([aSession("arrived-A", "A")])
      const current = { ...context, sessions }
      return (
        <TendViewProvider runtime={{ context: current, titleId: "region-title-0" }}>
          <span data-title-actions-for="late-arrival" ref={setSlot} />
          <RegionView context={current} client={client} revision={1} titleActions={slot} addsSessions />
        </TendViewProvider>
      )
    }
    const view = render(<Host />)
    await waitFor(() => expect(view.getByRole("button", { name: "New A" })).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "New A" }))
    fireEvent.click(view.getByRole("button", { name: "Start A" }))
    fireEvent.click(view.getByRole("button", { name: "New B" }))
    const b = view.getByRole("dialog", { name: "New B" })
    fireEvent.click(within(b).getByRole("button", { name: "Provider: Pi" }))
    fireEvent.click(await within(b).findByRole("menuitemradio", { name: "Claude Code" }))
    fireEvent.click(within(b).getByRole("button", { name: "Start B" }))
    expect(dispatched.map(({ action }) => action)).toEqual(["spawnA"])
    expect(within(b).getByRole("button", { name: "Waiting to start…" })).toBeDefined()
    finishA?.()
    await waitFor(() => expect(dispatched.map(({ action }) => action)).toEqual(["spawnA", "spawnB"]))
    expect(dispatched[1]?.start).toEqual({ program: "claude-code" })
    expect(within(b).getByRole("button", { name: "Start B…" })).toBeDefined()
    await act(async () => landA?.())
    expect(view.getByRole("dialog", { name: "New B" })).toBe(b)
    expect(within(b).getByRole("button", { name: "Start B…" })).toBeDefined()
    finishB?.(outcome === "rejection" ? new Error("B failed.") : undefined)
    if (outcome === "success") await waitFor(() => expect(view.queryByRole("dialog", { name: "New B" })).toBeNull())
    else {
      await waitFor(() => expect(within(b).getByText("B failed.")).toBeDefined())
      expect(within(b).getByRole("button", { name: "Provider: Claude Code" })).toBeDefined()
    }
  })

  for (const outcome of ["success", "failure"] as const) test(`an earlier arrival-close and ${outcome} cannot close a new queued submit on the same intake`, async () => {
    const first = Promise.withResolvers<object>()
    const second = Promise.withResolvers<object>()
    const dispatched: Array<{ input: object; start: { program: string } | undefined }> = []
    let land: (() => void) | undefined
    const client: Parameters<typeof RegionView>[0]["client"] = {
      fetchViewBundle: () => Promise.resolve(globalsReactSource(
        `const ui = globalThis[globalThis.Symbol.for("tend.view.tend/kit")]
         let count = 0
         export default (props) => runtime.createElement(ui.RegionIntake,
           { label: "New chat", submitLabel: "Start", onSubmit: () => props.dispatch("spawn", { count: ++count }) },
           runtime.createElement("p", null, "fields"))`,
      )),
      dispatchAction: async (_contextId, _action, input, start) => {
        dispatched.push({ input, start })
        return (input as { count: number }).count === 1 ? first.promise : second.promise
      },
      contextPrograms: async () => ({ currentProgram: "pi", programs: [
        { id: "pi", label: "Pi", state: "ready", available: true },
        { id: "codex", label: "Codex", state: "installed", available: true },
        { id: "claude-code", label: "Claude Code", state: "installed", available: true },
      ] }),
    }
    const context = aContext(`reopened-pending-${outcome}`, "fp1", { agent: "pi", agentLabel: "Pi" })
    function Host() {
      const [slot, setSlot] = useState<HTMLElement | null>(null)
      const [sessions, setSessions] = useState<TendBoardStation["sessions"]>([])
      land = () => setSessions([aSession("first-arrived", "First")])
      const current = { ...context, sessions }
      return (
        <TendViewProvider runtime={{ context: current, titleId: "region-title-0" }}>
          <span data-title-actions-for="reopened-pending" ref={setSlot} />
          <RegionView context={current} client={client} revision={1} titleActions={slot} addsSessions />
        </TendViewProvider>
      )
    }
    const view = render(<Host />)
    await waitFor(() => expect(view.getByRole("button", { name: "New chat" })).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "New chat" }))
    fireEvent.click(view.getByRole("button", { name: "Provider: Pi" }))
    fireEvent.click(await view.findByRole("menuitemradio", { name: "Codex" }))
    fireEvent.click(view.getByRole("button", { name: "Start" }))
    expect(dispatched).toEqual([{ input: { count: 1 }, start: { program: "codex" } }])
    await act(async () => land?.())
    expect(view.queryByRole("dialog", { name: "New chat" })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "New chat" }))
    fireEvent.click(view.getByRole("button", { name: "Provider: Pi" }))
    fireEvent.click(await view.findByRole("menuitemradio", { name: "Claude Code" }))
    fireEvent.click(view.getByRole("button", { name: "Start" }))
    const queued = view.getByRole("dialog", { name: "New chat" })
    expect(within(queued).getByRole("button", { name: "Waiting to start…" })).toBeDefined()
    if (outcome === "success") first.resolve({})
    else first.reject(new Error("First failed."))
    await waitFor(() => expect(dispatched).toHaveLength(2))
    expect(dispatched[1]).toEqual({ input: { count: 2 }, start: { program: "claude-code" } })
    expect(view.getByRole("dialog", { name: "New chat" })).toBe(queued)
    expect(within(queued).getByRole("button", { name: "Start…" })).toBeDefined()
    second.resolve({})
    await waitFor(() => expect(view.queryByRole("dialog", { name: "New chat" })).toBeNull())
  })

  test("a queued submit that throws synchronously releases the next queued start", async () => {
    let start: ReturnType<typeof useRegionStart>["start"]
    const calls: string[] = []
    const context = aContext("queued-throw", "fp1", { agent: "pi", agentLabel: "Pi" })
    function Host() {
      start = useRegionStart(context, {
        dispatchAction: async () => ({}),
        contextPrograms: async () => ({ currentProgram: "pi", programs: [] }),
      }).start
      return null
    }
    render(<Host />)
    let finishFirst: (() => void) | undefined
    const first = start!.run("pi", () => new Promise<void>((resolve) => { finishFirst = resolve }))
    const throwing = start!.run("codex", () => { calls.push("throwing"); throw new Error("Bad input.") })
    const following = start!.run("claude-code", () => { calls.push("following"); return "done" })
    expect(calls).toEqual([])
    finishFirst?.()
    await expect(Promise.resolve(throwing)).rejects.toThrow("Bad input.")
    expect(await Promise.resolve(following)).toBe("done")
    expect(calls).toEqual(["throwing", "following"])
    await first
  })

  test("retiring the region rejects queued starts without cancelling the active authored continuation", async () => {
    const dispatched: Array<{ action: string; start: { program: string } | undefined }> = []
    const validation = Promise.withResolvers<void>()
    let start: ReturnType<typeof useRegionStart>["start"]
    let dispatch: ReturnType<typeof useRegionStart>["dispatch"]
    const context = aContext("retired-starts", "fp1", { agent: "pi", agentLabel: "Pi" })
    const client: Parameters<typeof RegionView>[0]["client"] = {
      fetchViewBundle: async () => "",
      dispatchAction: async (_contextId, action, _input, picked) => { dispatched.push({ action, start: picked }); return {} },
      contextPrograms: async () => ({ currentProgram: "pi", programs: [] }),
    }
    function Host() {
      const current = useRegionStart(context, client)
      start = current.start
      dispatch = current.dispatch
      return null
    }
    const view = render(<Host />)
    const first = start!.run("codex", async () => {
      await validation.promise
      return dispatch("spawnA", {})
    })
    const second = start!.run("claude-code", () => dispatch("spawnB", {}))
    const secondOutcome = Promise.resolve(second).then(
      () => ({ kind: "resolved" as const }),
      (error: unknown) => ({ kind: "rejected" as const, error }),
    )
    view.unmount()
    const outcome = await secondOutcome
    expect(outcome.kind).toBe("rejected")
    if (outcome.kind === "rejected") expect(outcome.error).toBeInstanceOf(Error)
    validation.resolve()
    await first
    expect(dispatched).toEqual([{ action: "spawnA", start: { program: "codex" } }])
  })

  test("removing only a queued intake prevents its authored action from running after A settles", async () => {
    const validation = Promise.withResolvers<void>()
    const dispatched: Array<{ action: string; start: { program: string } | undefined }> = []
    let hideB: (() => void) | undefined
    const client: Parameters<typeof RegionView>[0]["client"] = {
      fetchViewBundle: () => Promise.resolve(globalsReactSource(
        `const ui = globalThis[globalThis.Symbol.for("tend.view.tend/kit")]
         export default (props) => runtime.createElement("div", null,
           runtime.createElement(ui.RegionIntake,
             { label: "New A", submitLabel: "Start A", onSubmit: async () => {
               await props.dispatch("validateA", {}); return props.dispatch("spawnA", {})
             } }, runtime.createElement("p", null, "A fields")),
           props.draw.showB ? runtime.createElement(ui.RegionIntake,
             { label: "New B", submitLabel: "Start B", onSubmit: () => props.dispatch("spawnB", {}) },
             runtime.createElement("p", null, "B fields")) : null)`,
      )),
      dispatchAction: async (_contextId, action, _input, picked) => {
        dispatched.push({ action, start: picked })
        if (action === "validateA") await validation.promise
        return {}
      },
      contextPrograms: async () => ({ currentProgram: "pi", programs: [
        { id: "pi", label: "Pi", state: "ready", available: true },
        { id: "claude-code", label: "Claude Code", state: "installed", available: true },
      ] }),
    }
    const context = aContext("removed-intake", "fp1", { agent: "pi", agentLabel: "Pi" })
    function Host() {
      const [slot, setSlot] = useState<HTMLElement | null>(null)
      const [showB, setShowB] = useState(true)
      hideB = () => setShowB(false)
      const current = { ...context, draw: { showB } }
      return (
        <TendViewProvider runtime={{ context: current, titleId: "region-title-0" }}>
          <span data-title-actions-for="removed-intake" ref={setSlot} />
          <RegionView context={current} client={client} revision={1} titleActions={slot} addsSessions />
        </TendViewProvider>
      )
    }
    const view = render(<Host />)
    await waitFor(() => expect(view.getByRole("button", { name: "New A" })).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "New A" }))
    fireEvent.click(view.getByRole("button", { name: "Start A" }))
    fireEvent.click(view.getByRole("button", { name: "New B" }))
    const b = view.getByRole("dialog", { name: "New B" })
    fireEvent.click(within(b).getByRole("button", { name: "Provider: Pi" }))
    fireEvent.click(await within(b).findByRole("menuitemradio", { name: "Claude Code" }))
    fireEvent.click(within(b).getByRole("button", { name: "Start B" }))
    expect(dispatched.map(({ action }) => action)).toEqual(["validateA"])
    await act(async () => hideB?.())
    expect(view.queryByRole("dialog", { name: "New B" })).toBeNull()
    validation.resolve()
    await waitFor(() => expect(dispatched.map(({ action }) => action)).toEqual(["validateA", "spawnA"]))
    expect(dispatched[1]?.start).toBeUndefined()
  })

  test("the pick is the submit's from its call to its answer: a row's action pressed while the start is pending wears it, a dispatch after the answer settles or after a submit that threw carries no start (AG-03)", async () => {
    const dispatched: Array<{ action: string; start: { program: string } | undefined }> = []
    let settle: (() => void) | undefined
    const client: Parameters<typeof RegionView>[0]["client"] = {
      fetchViewBundle: () =>
        Promise.resolve(
          globalsReactSource(
            `const ui = globalThis[globalThis.Symbol.for("tend.view.tend/kit")]
             export default (props) => runtime.createElement("div", null,
               runtime.createElement(ui.RegionIntake,
                 { label: "New chat", submitLabel: "Start", onSubmit: () => props.dispatch("chat", {}) },
                 runtime.createElement("p", null, "fields")),
               runtime.createElement(ui.RegionIntake,
                 { label: "New plan", submitLabel: "Plan", onSubmit: () => { throw new Error("The plan is empty.") } },
                 runtime.createElement("p", null, "plan fields")),
               runtime.createElement("button", { type: "button", onClick: () => props.dispatch("stop", {}) }, "Stop"))`,
          ),
        ),
      dispatchAction: (_contextId, action, _input, start) => {
        dispatched.push({ action, start })
        return action === "chat" ? new Promise((resolve) => { settle = () => resolve({}) }) : Promise.resolve({})
      },
      contextPrograms: async () => ({
        currentProgram: "pi",
        programs: [
          { id: "pi", label: "Pi", state: "ready", available: true },
          { id: "claude-code", label: "Claude Code", state: "installed", available: true },
        ],
      }),
    }
    const context = aContext("scoped-start", "fp1", { agent: "pi", agentLabel: "Pi" })
    function Host() {
      const [slot, setSlot] = useState<HTMLElement | null>(null)
      return (
        <TendViewProvider runtime={{ context, titleId: "region-title-0" }}>
          <span data-title-actions-for="scoped-start" ref={setSlot} />
          <RegionView context={context} client={client} revision={1} titleActions={slot} addsSessions />
        </TendViewProvider>
      )
    }
    const view = render(<Host />)
    await waitFor(() => expect(view.getByRole("button", { name: "New chat" })).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "New chat" }))
    fireEvent.click(view.getByRole("button", { name: "Provider: Pi" }))
    fireEvent.click(await view.findByRole("menuitemradio", { name: "Claude Code" }))
    fireEvent.click(view.getByRole("button", { name: "Start" }))
    await waitFor(() => expect(dispatched).toHaveLength(1))
    expect(dispatched[0]).toEqual({ action: "chat", start: { program: "claude-code" } })
    /* The start is still pending: the region cannot tell the submit's
       own continuation from a press beside it, so a row's action pressed
       now wears the pick too. */
    fireEvent.click(view.getByRole("button", { name: "Stop" }))
    await waitFor(() => expect(dispatched).toHaveLength(2))
    expect(dispatched[1]).toEqual({ action: "stop", start: { program: "claude-code" } })
    /* The answer settles; the pick leaves with it. */
    settle?.()
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())
    fireEvent.click(view.getByRole("button", { name: "Stop" }))
    await waitFor(() => expect(dispatched).toHaveLength(3))
    expect(dispatched[2]).toEqual({ action: "stop", start: undefined })
    /* The second intake's submit throws before it dispatches; the pick it
       was handed leaves with it, and the refusal prints. */
    fireEvent.click(view.getByRole("button", { name: "New plan" }))
    const plan = view.getByRole("dialog", { name: "New plan" })
    fireEvent.click(within(plan).getByRole("button", { name: "Provider: Pi" }))
    fireEvent.click(await within(plan).findByRole("menuitemradio", { name: "Claude Code" }))
    fireEvent.click(view.getByRole("button", { name: "Plan" }))
    await waitFor(() => expect(view.getByText("The plan is empty.")).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Stop" }))
    await waitFor(() => expect(dispatched).toHaveLength(4))
    expect(dispatched[3]).toEqual({ action: "stop", start: undefined })
  })

  test("the view runtime offers configuration application", async () => {
    const applyContextConfiguration = () => Promise.resolve()
    const world = recordingClient(() =>
      Promise.resolve(
        globalsReactSource(
          `const ui = globalThis[globalThis.Symbol.for("tend.view.tend/kit")]
           export default () => runtime.createElement("p", { "data-context-configuration": "" }, String(typeof ui.useRuntime().applyContextConfiguration))`,
        ),
      ),
    )

    const context = aContext("context-configuration-runtime", "fp1")
    const view = render(
      <TendViewProvider runtime={{ context, titleId: "region-title-0" }}>
        <RegionView context={context} client={world.client} revision={1} applyContextConfiguration={applyContextConfiguration} />
      </TendViewProvider>,
    )
    await waitFor(() => expect(view.container.querySelector("[data-context-configuration]")?.textContent).toBe("function"))
  })

  test("a bundle the daemon's own bundler built renders through the published globals", async () => {
    const directory = join(
      mkdtempSync(join(tmpdir(), "tend-region-view-")),
      "contexts",
      "demo",
    )
    mkdirSync(directory, { recursive: true })
    writeFileSync(
      join(directory, "tend.view.tsx"),
      [
        `import { EmptyState, type RegionProps } from "tend/kit"`,
        `export default function View(props: RegionProps<{ headline: string }>) {`,
        `  return (`,
        `    <div data-custom-view="">`,
        `      <h3>{props.draw?.headline ?? "no headline"}</h3>`,
        `      <EmptyState icon="leaf">Nothing yet.</EmptyState>`,
        `    </div>`,
        `  )`,
        `}`,
      ].join("\n"),
    )
    const bundle = await buildContextViewModule(
      join(directory, "tend.view.tsx"),
    )
    const world = recordingClient(() => Promise.resolve(bundle))
    const context = aContext("bundled", "fp1", {
      draw: { headline: "Two open PRs" },
    })

    const view = renderRegion(context, world.client)

    await waitFor(() =>
      expect(view.container.querySelector("[data-custom-view]")).not.toBeNull(),
    )
    expect(view.getByText("Two open PRs")).toBeDefined()
    expect(view.getByText("Nothing yet.")).toBeDefined()
    expect(world.fetched).toEqual(["/v1/views/bundled/fp1"])
  })

  test("the view receives the whole region as §8 props", async () => {
    const world = recordingClient(() =>
      Promise.resolve(
        globalsReactSource(
          `export default (props) =>
            runtime.createElement("pre", { "data-region-props": "" },
              JSON.stringify({
                draw: props.draw,
                sessions: props.sessions,
                frame: props.frame,
                dispatches: typeof props.dispatch,
              }))`,
        ),
      ),
    )
    const context = aContext("props-whole", "fp1", {
      draw: { stacks: [1, 2] },
      sessions: [{ ...aSession("sess-a", "PR #15"), subtitle: "Review the parser", refs: [{ kind: "pr", id: "15", url: "https://github.com/o/r/pull/15", target: { context: "prs", desk: "15" } }] }],
      frame: { kind: "loop-failing", detail: "poll: gh timeout" },
    })

    const view = renderRegion(context, world.client)

    await waitFor(() =>
      expect(
        view.container.querySelector("[data-region-props]"),
      ).not.toBeNull(),
    )
    const props = JSON.parse(
      view.container.querySelector("[data-region-props]")?.textContent ?? "",
    )
    expect(props).toEqual({
      draw: { stacks: [1, 2] },
      sessions: [
        {
          id: "sess-a",
          displayName: "PR #15",
          subtitle: "Review the parser",
          refs: [{ kind: "pr", id: "15", url: "https://github.com/o/r/pull/15", target: { context: "prs", desk: "15" } }],
          alive: true,
          machine: "local",
          terminal: "zellij",
          mail: { revision: 0, count: 0 },
          card: { context: { title: "watching" }, agent: { title: "on it" } },
        },
      ],
      frame: { kind: "loop-failing", detail: "poll: gh timeout" },
      dispatches: "function",
    })
  })

  test("dispatch rides the context's own action route and answers the JSON", async () => {
    const world = recordingClient(() =>
      Promise.resolve(
        globalsReactSource(
          `export default (props) => {
            const [answer, setAnswer] = runtime.useState("")
            return runtime.createElement("button", {
              onClick: () => props.dispatch("do-thing", { n: 1 }).then(
                (a) => setAnswer(JSON.stringify(a)),
                (e) => setAnswer(e.message),
              ),
            }, answer === "" ? "Go" : answer)
          }`,
        ),
      ),
    )
    const view = renderRegion(aContext("dispatching", "fp1"), world.client)

    await waitFor(() => expect(view.getByText("Go")).toBeDefined())
    fireEvent.click(view.getByText("Go"))

    await waitFor(() => expect(view.getByText('{"ok":true}')).toBeDefined())
    expect(world.dispatched).toEqual([
      { contextId: "dispatching", action: "do-thing", input: { n: 1 } },
    ])
  })

  test("a dispatch the daemon refuses rejects with its speakable sentence", async () => {
    const world = recordingClient(() =>
      Promise.resolve(
        globalsReactSource(
          `export default (props) => {
            const [answer, setAnswer] = runtime.useState("")
            return runtime.createElement("button", {
              onClick: () => props.dispatch("do-thing", {}).then(
                () => setAnswer("resolved"),
                (e) => setAnswer(e.message),
              ),
            }, answer === "" ? "Go" : answer)
          }`,
        ),
      ),
    )
    const client = {
      fetchViewBundle: world.client.fetchViewBundle,
      contextPrograms: world.client.contextPrograms,
      dispatchAction: () =>
        Promise.reject(new Error("The action needs its url.")),
    }
    const view = renderRegion(aContext("refused-dispatch", "fp1"), client)

    await waitFor(() => expect(view.getByText("Go")).toBeDefined())
    fireEvent.click(view.getByText("Go"))

    await waitFor(() =>
      expect(view.getByText("The action needs its url.")).toBeDefined(),
    )
  })

  test("a spawn the daemon refuses for a missing program or terminal prints the daemon's sentence verbatim — quotes, dash and install words intact (C2)", async () => {
    const sentences = [
      'Pi is not installed: "pi" is not on the launch PATH — install a current pi (@earendil-works/pi-coding-agent) where your shell finds it.',
      "zellij is not on PATH: install zellij 0.44.1 or newer (https://zellij.dev/documentation/installation).",
    ]
    for (const sentence of sentences) {
      const world = recordingClient(() =>
        Promise.resolve(
          globalsReactSource(
            `export default (props) => {
              const [answer, setAnswer] = runtime.useState("")
              return runtime.createElement("button", {
                onClick: () => props.dispatch("spawn-worker", { goal: "index the repo" }).then(
                  () => setAnswer("resolved"),
                  (e) => setAnswer(e.message),
                ),
              }, answer === "" ? "Spawn" : answer)
            }`,
          ),
        ),
      )
      const client = {
        fetchViewBundle: world.client.fetchViewBundle,
        contextPrograms: world.client.contextPrograms,
        dispatchAction: () => Promise.reject(new Error(sentence)),
      }
      const view = renderRegion(aContext(`refused-spawn-${sentences.indexOf(sentence)}`, "fp1"), client)
      await waitFor(() => expect(view.getByText("Spawn")).toBeDefined())
      fireEvent.click(view.getByText("Spawn"))
      await waitFor(() => expect(view.getByText(sentence)).toBeDefined())
      view.unmount()
    }
  })

  test("a crashing view falls back to the default interior wearing the labeled failure", async () => {
    const world = recordingClient(() =>
      Promise.resolve(
        globalsReactSource(
          `export default () => { throw new Error("stacks is not iterable") }`,
        ),
      ),
    )
    const view = renderRegion(aContext("crashing", "fp1"), world.client)

    await waitFor(() =>
      expect(
        view.container.querySelector("[data-view-failure]"),
      ).not.toBeNull(),
    )
    expect(failureOf(view.container)).toEqual({
      kind: "crash",
      word: "view crashed",
      sentence: "stacks is not iterable",
      verbs: ["Retry", "Use default view"],
    })
    expect(view.getByText("No sessions")).toBeDefined()
  })

  test("a fetch the daemon refuses falls back the same way, sentence kept", async () => {
    const world = recordingClient(() =>
      Promise.reject(
        new Error(
          "The Tend daemon no longer serves this view bundle. The board catches up on its next snapshot.",
        ),
      ),
    )
    const view = renderRegion(aContext("unserved", "fp1"), world.client)

    await waitFor(() =>
      expect(
        view.container.querySelector("[data-view-failure]"),
      ).not.toBeNull(),
    )
    expect(failureOf(view.container)).toEqual({
      kind: "fetch",
      word: "view not loaded",
      sentence:
        "The Tend daemon no longer serves this view bundle. The board catches up on its next snapshot.",
      verbs: ["Retry", "Use default view"],
    })
    expect(view.getByText("No sessions")).toBeDefined()
  })

  test("a failed bundle fetch retries once when a newer snapshot carries the same href", async () => {
    let attempt = 0
    const world = recordingClient(() => {
      attempt += 1
      return attempt === 1
        ? Promise.reject(new Error("The bundle is not ready yet."))
        : Promise.resolve(
            globalsReactSource(
              `export default () => runtime.createElement("p", null, "caught up")`,
            ),
          )
    })
    const context = aContext("retrying", "fp1")
    const view = renderRegion(context, world.client, 7)

    await waitFor(() =>
      expect(view.container.querySelector("[data-view-failure]")).not.toBeNull(),
    )
    view.rerender(
      <TendViewProvider runtime={{ context, titleId: "region-title-0" }}>
        <RegionView context={context} client={world.client} revision={7} />
      </TendViewProvider>,
    )
    expect(world.fetched).toEqual(["/v1/views/retrying/fp1"])

    view.rerender(
      <TendViewProvider runtime={{ context, titleId: "region-title-0" }}>
        <RegionView context={context} client={world.client} revision={8} />
      </TendViewProvider>,
    )
    await waitFor(() => expect(view.getByText("caught up")).toBeDefined())
    expect(world.fetched).toEqual([
      "/v1/views/retrying/fp1",
      "/v1/views/retrying/fp1",
    ])
  })

  test("StrictMode's effect replay stays attached to an in-flight bundle", async () => {
    let finish!: (source: string) => void
    const world = recordingClient(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve
        }),
    )
    const context = aContext("strict-replay", "fp1")
    const view = render(
      <StrictMode>
        <TendViewProvider runtime={{ context, titleId: "region-title-0" }}>
          <RegionView context={context} client={world.client} revision={1} />
        </TendViewProvider>
      </StrictMode>,
    )

    finish(
      globalsReactSource(
        `export default () => runtime.createElement("p", null, "strict view")`,
      ),
    )

    await waitFor(() => expect(view.getByText("strict view")).toBeDefined())
    expect(world.fetched).toEqual(["/v1/views/strict-replay/fp1"])
  })

  test("a transient bridge failure retries on the next snapshot revision", async () => {
    const answers: Array<() => Promise<string>> = [
      () => Promise.reject(new Error("The Tend daemon could not be reached.")),
      () =>
        Promise.resolve(
          globalsReactSource(
            `export default () => runtime.createElement("p", null, "bridge returned")`,
          ),
        ),
    ]
    const world = recordingClient(() => answers.shift()?.() ?? Promise.reject())
    const context = aContext("bridge-retry", "fp1")
    const view = renderRegion(context, world.client, 10)
    await waitFor(() =>
      expect(view.container.querySelector("[data-view-failure]")).not.toBeNull(),
    )

    view.rerender(
      <TendViewProvider runtime={{ context, titleId: "region-title-0" }}>
        <RegionView context={context} client={world.client} revision={11} />
      </TendViewProvider>,
    )
    await waitFor(() => expect(view.getByText("bridge returned")).toBeDefined())
  })

  test("a view that crashes on one snapshot recovers when newer draw data is valid", async () => {
    const world = recordingClient(() =>
      Promise.resolve(
        globalsReactSource(
          `export default (props) => {
            if (props.draw?.ready !== true) throw new Error("draw is not ready")
            return runtime.createElement("p", null, "healthy draw")
          }`,
        ),
      ),
    )
    const bad = aContext("recovering-crash", "fp1", { draw: { ready: false } })
    const view = renderRegion(bad, world.client, 20)
    await waitFor(() =>
      expect(view.container.querySelector("[data-view-failure]")).not.toBeNull(),
    )

    const good = aContext("recovering-crash", "fp1", { draw: { ready: true } })
    view.rerender(
      <TendViewProvider runtime={{ context: good, titleId: "region-title-0" }}>
        <RegionView context={good} client={world.client} revision={21} />
      </TendViewProvider>,
    )
    await waitFor(() => expect(view.getByText("healthy draw")).toBeDefined())
  })

  test("a module that is not a component is a labeled failure, not a crash", async () => {
    const world = recordingClient(() =>
      Promise.resolve("export default 42"),
    )
    const view = renderRegion(aContext("not-a-component", "fp1"), world.client)

    await waitFor(() =>
      expect(
        view.container.querySelector("[data-view-failure]"),
      ).not.toBeNull(),
    )
    /* An immutable bundle that is not a component cannot be refetched into
       one: the verb is the context's reload, and only where the shell
       lends it — a harness offers the default interior alone. */
    expect(failureOf(view.container)).toEqual({
      kind: "module",
      word: "view invalid",
      sentence: "The view module does not default-export a React component.",
      verbs: ["Use default view"],
    })
  })

  test.each([
    [
      "memo",
      `export default runtime.memo(() => runtime.createElement("p", null, "memo view"))`,
      "memo view",
    ],
    [
      "forwardRef",
      `export default runtime.forwardRef(() => runtime.createElement("p", null, "forwardRef view"))`,
      "forwardRef view",
    ],
    [
      "lazy",
      `export default runtime.lazy(() => Promise.resolve({ default: () => runtime.createElement("p", null, "lazy view") }))`,
      "lazy view",
    ],
  ])("a %s default export is a standard React component", async (_, source, text) => {
    const world = recordingClient(() => Promise.resolve(globalsReactSource(source)))
    const view = renderRegion(aContext(`exotic-${text}`, "fp1"), world.client)

    await waitFor(() => expect(view.getByText(text)).toBeDefined())
    expect(view.container.querySelector("[data-view-failure]")).toBeNull()
  })

  test("an old pair keeps running and dispatching until an explicit reload publishes its replacement", async () => {
    let finishReplacement!: (source: string) => void
    const firstSource = globalsReactSource(
      `export default (props) => {
        const tendUi = globalThis[globalThis.Symbol.for("tend.view.tend/kit")]
        const runtimeContext = tendUi.useContextView()
        const [status, setStatus] = runtime.useState("ready")
        return runtime.createElement("button", {
          onClick: () => props.dispatch("old-action", {}).then(
            () => setStatus("sent"),
            () => setStatus("failed"),
          ),
        }, runtimeContext.draw.version + "/" + props.draw.version + ":" + status)
      }`,
    )
    const world = recordingClient((href) =>
      href.endsWith("/fp-a")
        ? Promise.resolve(firstSource)
        : new Promise<string>((resolve) => {
            finishReplacement = resolve
          }),
    )
    const first = aContext("paired-loading", "fp-a", {
      draw: { version: "A" },
      pendingVersion: { fingerprint: "fp-b" },
    })
    const view = renderRegion(first, world.client, 40)
    await waitFor(() => expect(view.getByText("A/A:ready")).toBeDefined())

    fireEvent.click(view.getByText("A/A:ready"))
    await waitFor(() => expect(view.getByText("A/A:sent")).toBeDefined())
    expect(world.dispatched).toEqual([
      { contextId: "paired-loading", action: "old-action", input: {} },
    ])

    /* The explicit reload publishes one new code/view pair. While its
       immutable bundle crosses the bridge, the last compatible pair still
       stands whole; the app shell makes this interior inert for that gap. */
    const second = aContext("paired-loading", "fp-b", {
      draw: { version: "B" },
    })
    view.rerender(
      <TendViewProvider runtime={{ context: second, titleId: "region-title-0" }}>
        <RegionView context={second} client={world.client} revision={41} />
      </TendViewProvider>,
    )

    expect(view.getByText("A/A:sent")).toBeDefined()

    finishReplacement(
      globalsReactSource(
        `export default (props) => runtime.createElement("p", null, "new " + props.draw.version)`,
      ),
    )
    await waitFor(() => expect(view.getByText("new B")).toBeDefined())
  })

  test("one fingerprint is one fetch; a new fingerprint is the reload signal", async () => {
    const gates = new Map<string, (source: string) => void>()
    const world = recordingClient(
      (href) =>
        new Promise<string>((resolve) => {
          gates.set(href, resolve)
        }),
    )
    const first = aContext("reloading", "fp1")
    const view = renderRegion(first, world.client)
    gates.get("/v1/views/reloading/fp1")?.(
      globalsReactSource(
        `export default () => runtime.createElement("p", null, "first view")`,
      ),
    )
    await waitFor(() => expect(view.getByText("first view")).toBeDefined())

    /* The same snapshot rendered again: the cache answers, no second fetch. */
    view.rerender(
      <TendViewProvider runtime={{ context: first, titleId: "region-title-0" }}>
        <RegionView context={first} client={world.client} revision={2} />
      </TendViewProvider>,
    )
    await waitFor(() => expect(view.getByText("first view")).toBeDefined())
    expect(world.fetched).toEqual(["/v1/views/reloading/fp1"])

    /* A new fingerprint refetches — and until it lands, the region stands
       as it last stood instead of blanking. */
    const second = aContext("reloading", "fp2")
    view.rerender(
      <TendViewProvider
        runtime={{ context: second, titleId: "region-title-0" }}
      >
        <RegionView context={second} client={world.client} revision={3} />
      </TendViewProvider>,
    )
    expect(view.getByText("first view")).toBeDefined()
    expect(world.fetched).toEqual([
      "/v1/views/reloading/fp1",
      "/v1/views/reloading/fp2",
    ])
    gates.get("/v1/views/reloading/fp2")?.(
      globalsReactSource(
        `export default () => runtime.createElement("p", null, "second view")`,
      ),
    )
    await waitFor(() => expect(view.getByText("second view")).toBeDefined())
  })

  test("an immutable href is evaluated once for the app lifetime even after many newer versions", async () => {
    const world = recordingClient((href) => {
      const fingerprint = href.split("/").at(-1)!
      return Promise.resolve(
        globalsReactSource(
          `export default () => runtime.createElement("p", null, ${JSON.stringify(fingerprint)})`,
        ),
      )
    })
    const first = aContext("bounded-cache", "bounded-0")
    const view = renderRegion(first, world.client, 100)
    await waitFor(() => expect(view.getByText("bounded-0")).toBeDefined())

    for (let version = 1; version < 18; version += 1) {
      const context = aContext("bounded-cache", `bounded-${version}`)
      view.rerender(
        <TendViewProvider runtime={{ context, titleId: "region-title-0" }}>
          <RegionView
            context={context}
            client={world.client}
            revision={100 + version}
          />
        </TendViewProvider>,
      )
      await waitFor(() =>
        expect(view.getByText(`bounded-${version}`)).toBeDefined(),
      )
    }

    view.rerender(
      <TendViewProvider runtime={{ context: first, titleId: "region-title-0" }}>
        <RegionView context={first} client={world.client} revision={200} />
      </TendViewProvider>,
    )
    await waitFor(() => expect(view.getByText("bounded-0")).toBeDefined())
    expect(
      world.fetched.filter((href) => href.endsWith("/bounded-0")),
    ).toHaveLength(1)
  })
})

/* UX-09 (TDA-01, D-17): the three failures are named apart in the header's
   state slot, each with the recovery that is real for it — a fetch is
   retried, a bad module needs the context reloaded, a crash is re-rendered —
   and every one can settle into the default interior. The person's focus
   stays where it was: nothing navigates, the sessions beneath keep working. */
describe("recovering a failed view", () => {
  test("Retry refetches a bundle that failed to load; the slot clears when it lands", async () => {
    let attempt = 0
    const world = recordingClient(() => {
      attempt += 1
      return attempt === 1
        ? Promise.reject(new Error("The bundle is not ready yet."))
        : Promise.resolve(
            globalsReactSource(
              `export default () => runtime.createElement("p", null, "loaded on retry")`,
            ),
          )
    })
    const view = renderRegion(aContext("retry-fetch", "fp1"), world.client)
    await waitFor(() =>
      expect(failureOf(view.container)?.kind).toBe("fetch"),
    )

    fireEvent.click(view.getByRole("button", { name: "Retry" }))

    await waitFor(() => expect(view.getByText("loaded on retry")).toBeDefined())
    expect(view.container.querySelector("[data-view-failure]")).toBeNull()
    expect(world.fetched).toEqual(["/v1/views/retry-fetch/fp1", "/v1/views/retry-fetch/fp1"])
  })

  test("a Retry that fails again keeps the slot, the new sentence, and the press under the person's hand", async () => {
    let attempt = 0
    let refuseSecond!: () => void
    const world = recordingClient(() => {
      attempt += 1
      return attempt === 1
        ? Promise.reject(new Error("attempt 1 refused"))
        : new Promise<string>((_, reject) => {
            refuseSecond = () => reject(new Error("attempt 2 refused"))
          })
    })
    const view = renderRegion(aContext("retry-refused", "fp1"), world.client)
    await waitFor(() =>
      expect(failureOf(view.container)?.sentence).toBe("attempt 1 refused"),
    )

    const retry = view.getByRole("button", { name: "Retry" }) as HTMLButtonElement
    retry.focus()
    fireEvent.click(retry)

    /* Pending: the press says busy, refuses a second press, and is never
       disabled — a disabled press drops focus to the body in a browser. */
    await waitFor(() => expect(retry.getAttribute("aria-busy")).toBe("true"))
    expect(retry.disabled).toBe(false)
    expect(document.activeElement).toBe(retry)
    fireEvent.click(retry)
    expect(world.fetched).toHaveLength(2)

    refuseSecond()
    await waitFor(() =>
      expect(failureOf(view.container)?.sentence).toBe("attempt 2 refused"),
    )
    expect(view.getByRole("button", { name: "Retry" })).toBe(retry)
    expect(document.activeElement).toBe(retry)
    expect(retry.getAttribute("aria-busy")).toBeNull()
  })

  test("Retry re-renders a crashed view once its data can draw", async () => {
    /* The crash comes and goes with the world outside the draw — a global
       the view reads, which the test flips before the person's Retry. */
    const crashing = globalThis as { __tendViewCrashes?: boolean }
    crashing.__tendViewCrashes = true
    const world = recordingClient(() =>
      Promise.resolve(
        globalsReactSource(
          `export default () => {
             if (globalThis.__tendViewCrashes) throw new Error("stacks is not iterable")
             return runtime.createElement("p", null, "drawn on retry")
           }`,
        ),
      ),
    )
    const view = renderRegion(aContext("retry-crash", "fp1"), world.client)
    await waitFor(() =>
      expect(failureOf(view.container)?.kind).toBe("crash"),
    )

    crashing.__tendViewCrashes = false
    fireEvent.click(view.getByRole("button", { name: "Retry" }))

    await waitFor(() => expect(view.getByText("drawn on retry")).toBeDefined())
    expect(view.container.querySelector("[data-view-failure]")).toBeNull()
    expect(world.fetched).toEqual(["/v1/views/retry-crash/fp1"])
  })

  test("a crashed view's Retry that crashes again keeps the same slot, its new sentence, and the press under the person's hand", async () => {
    const crashing = globalThis as { __tendViewCrashCount?: number }
    crashing.__tendViewCrashCount = 0
    const world = recordingClient(() =>
      Promise.resolve(
        globalsReactSource(
          `export default () => {
             globalThis.__tendViewCrashCount += 1
             throw new Error("crash " + globalThis.__tendViewCrashCount)
           }`,
        ),
      ),
    )
    const view = renderRegion(aContext("recrash", "fp1"), world.client)
    await waitFor(() =>
      expect(failureOf(view.container)?.sentence).toMatch(/^crash \d$/),
    )
    const before = failureOf(view.container)!.sentence!

    const retry = view.getByRole("button", { name: "Retry" })
    retry.focus()
    fireEvent.click(retry)

    /* The retry drew behind the standing slot and crashed again: the slot
       never left, so the press the person holds is the same element, the
       sentence is the new crash's, and the region beneath still stands. */
    await waitFor(() => expect(failureOf(view.container)?.sentence).not.toBe(before))
    expect(failureOf(view.container)).toEqual({
      kind: "crash",
      word: "view crashed",
      sentence: `crash ${crashing.__tendViewCrashCount}`,
      verbs: ["Retry", "Use default view"],
    })
    expect(view.getByRole("button", { name: "Retry" })).toBe(retry)
    expect(document.activeElement).toBe(retry)
    expect(view.getByText("No sessions")).toBeDefined()
  })

  test("a standing failure is reported for the rail's cue and forgotten with its recovery", async () => {
    const world = recordingClient(() =>
      Promise.resolve(globalsReactSource(`export default () => { throw new Error("stacks is not iterable") }`)),
    )
    const view = renderRegion(aContext("report-crash", "fp1"), world.client)
    await waitFor(() => expect(failureOf(view.container)?.kind).toBe("crash"))

    expect(readViewFailures().get("report-crash")).toEqual({
      href: "/v1/views/report-crash/fp1",
      kind: "crash",
      word: "view crashed",
      sentence: "stacks is not iterable",
    })

    fireEvent.click(view.getByRole("button", { name: "Use default view" }))
    expect(readViewFailures().has("report-crash")).toBe(false)
  })

  test("Reload is the verb for a module that is not a component; it runs the shell's reload once and shows its refusal", async () => {
    const world = recordingClient(() => Promise.resolve("export default 42"))
    let finishReload!: (outcome: "ok" | Error) => void
    const reloaded: string[][] = []
    const reloadContexts = (ids: readonly string[]) => {
      reloaded.push([...ids])
      return new Promise<void>((resolve, reject) => {
        finishReload = (outcome) => (outcome === "ok" ? resolve() : reject(outcome))
      })
    }
    const context = aContext("reload-module", "fp1")
    const view = render(
      <TendViewProvider runtime={{ context, titleId: "region-title-0" }}>
        <RegionView context={context} client={world.client} revision={1} reloadContexts={reloadContexts} />
      </TendViewProvider>,
    )
    await waitFor(() =>
      expect(failureOf(view.container)?.verbs).toEqual(["Reload", "Use default view"]),
    )

    const reload = view.getByRole("button", { name: "Reload" }) as HTMLButtonElement
    fireEvent.click(reload)
    fireEvent.click(reload)
    expect(reloaded).toEqual([["reload-module"]])
    await waitFor(() => expect(reload.getAttribute("aria-busy")).toBe("true"))
    expect(reload.disabled).toBe(false)

    finishReload(new Error("The context has no pending version to load."))
    await waitFor(() =>
      expect(
        view.container.querySelector("[data-header-state-refusal]")?.textContent,
      ).toBe("The context has no pending version to load."),
    )
    expect(reload.disabled).toBe(false)
  })

  test("Use default view settles the failure into the default interior until the next fingerprint", async () => {
    const world = recordingClient((href) =>
      href.endsWith("/fp1")
        ? Promise.resolve(globalsReactSource(`export default () => { throw new Error("stacks is not iterable") }`))
        : Promise.resolve(globalsReactSource(`export default () => runtime.createElement("p", null, "second version")`)),
    )
    const first = aContext("settle-default", "fp1", { sessions: [aSession("sess-a", "PR #15")] })
    const view = renderRegion(first, world.client)
    await waitFor(() =>
      expect(failureOf(view.container)?.kind).toBe("crash"),
    )

    fireEvent.click(view.getByRole("button", { name: "Use default view" }))

    expect(view.container.querySelector("[data-view-failure]")).toBeNull()
    expect(view.getByText("PR #15")).toBeDefined()

    const second = aContext("settle-default", "fp2", { sessions: [aSession("sess-a", "PR #15")] })
    view.rerender(
      <TendViewProvider runtime={{ context: second, titleId: "region-title-0" }}>
        <RegionView context={second} client={world.client} revision={2} />
      </TendViewProvider>,
    )
    await waitFor(() => expect(view.getByText("second version")).toBeDefined())
  })

  /* UX-09-3: a recovery clears the slot and the press the person held
     with it; the focus is handed to the region's heading — the home the
     slot names — never dropped to the body. */
  test("a Retry that lands hands the focus to the region's heading with the view", async () => {
    let attempt = 0
    const world = recordingClient(() => {
      attempt += 1
      return attempt === 1
        ? Promise.reject(new Error("The bundle is not ready yet."))
        : Promise.resolve(globalsReactSource(`export default () => runtime.createElement("p", null, "back again")`))
    })
    const context = aContext("focus-home", "fp1")
    const view = render(
      <TendViewProvider runtime={{ context, titleId: "region-title-0" }}>
        <h2 id="region-title-0">focus-home</h2>
        <RegionView context={context} client={world.client} revision={1} titleId="region-title-0" />
      </TendViewProvider>,
    )
    await waitFor(() => expect(failureOf(view.container)?.kind).toBe("fetch"))

    const retry = view.getByRole("button", { name: "Retry" })
    retry.focus()
    fireEvent.click(retry)

    await waitFor(() => expect(view.getByText("back again")).toBeDefined())
    expect(view.container.querySelector("[data-view-failure]")).toBeNull()
    expect(document.activeElement).toBe(document.getElementById("region-title-0"))
  })

  /* D-17: the header has one state slot. While the context's runtime
     frame stands in it — the daemon provisioning, reconnecting, a build
     that failed — the view's own failure defers: no second slot, no cue;
     the frame is the word that explains the view's absence. It returns
     with its verbs the moment the frame clears. */
  test("a view failure defers to the runtime frame in the header it shares, and returns when the frame clears", async () => {
    const host = document.createElement("span")
    document.body.appendChild(host)
    const world = recordingClient(() => Promise.reject(new Error("The Tend daemon could not be reached.")))
    const framed = aContext("framed-failure", "fp1", {
      frame: { kind: "reconnecting", detail: "dev-brian answered nothing for 20s" },
    })
    const region = (context: TendBoardStation, revision: number) => (
      <TendViewProvider runtime={{ context, titleId: "region-title-0" }}>
        <RegionView context={context} client={world.client} revision={revision} titleActions={host} />
      </TendViewProvider>
    )
    const view = render(region(framed, 1))
    await waitFor(() => expect(world.fetched).toHaveLength(1))
    /* The fetch refused, but the frame holds the slot: nothing of the
       view's own stands in the header, and the rail hears nothing. */
    await waitFor(() => expect(view.getByText("No sessions")).toBeDefined())
    expect(failureOf(host)).toBeNull()
    expect(readViewFailures().has("framed-failure")).toBe(false)

    view.rerender(region(aContext("framed-failure", "fp1"), 2))

    await waitFor(() => expect(failureOf(host)?.kind).toBe("fetch"))
    expect(failureOf(host)?.verbs).toEqual(["Retry", "Use default view"])
    expect(readViewFailures().get("framed-failure")?.kind).toBe("fetch")
    host.remove()
  })

  test.each(["fetch", "crash"] as const)("Use default view survives a successful same-href %s retry and releases a new href", async (kind) => {
    let attempts = 0
    const world = recordingClient((href) => {
      attempts += 1
      if (kind === "fetch" && attempts === 1) return Promise.reject(new Error("Not ready"))
      return Promise.resolve(globalsReactSource(`export default (props) => {
        if (props.draw?.ready !== true) throw new Error("Not ready")
        return runtime.createElement("p", null, ${JSON.stringify(href.endsWith("/fp1") ? "same custom view" : "new custom view")})
      }`))
    })
    const first = aContext(`settled-${kind}-retry`, "fp1", { sessions: [aSession("s", "Original session")] })
    const view = renderRegion(first, world.client)
    await waitFor(() => expect(failureOf(view.container)?.kind).toBe(kind))
    fireEvent.click(view.getByRole("button", { name: "Use default view" }))

    const updated = { ...first, draw: { ready: true }, sessions: [aSession("s", "Updated session")] }
    await act(async () => {
      view.rerender(
        <TendViewProvider runtime={{ context: updated, titleId: "region-title-0" }}>
          <RegionView context={updated} client={world.client} revision={2} />
        </TendViewProvider>,
      )
      // Wait for the actual cached import, so absence of the custom view
      // cannot pass merely because the retry has not finished yet.
      await loadView(first.view!.href, world.client.fetchViewBundle)
    })
    expect(world.fetched).toHaveLength(kind === "fetch" ? 2 : 1)
    expect(view.queryByText("same custom view")?.textContent ?? null).toBeNull()
    expect(view.getAllByText("Updated session")).toHaveLength(1)
    expect(failureOf(view.container)).toBeNull()
    expect(readViewFailures().has(first.id)).toBe(false)

    const next = aContext(first.id, "fp2", { draw: { ready: true } })
    view.rerender(
      <TendViewProvider runtime={{ context: next, titleId: "region-title-0" }}>
        <RegionView context={next} client={world.client} revision={3} />
      </TendViewProvider>,
    )
    expect(view.getByText("Updated session")).toBeDefined()
    await waitFor(() => expect(view.getByText("new custom view")).toBeDefined())
    expect(failureOf(view.container)).toBeNull()
  })

  test("the failure stands in the header slot the shell lends, above a region that keeps working", async () => {
    const host = document.createElement("span")
    document.body.appendChild(host)
    const world = recordingClient(() =>
      Promise.reject(new Error("The Tend daemon could not be reached.")),
    )
    const context = aContext("lent-slot", "fp1", { sessions: [aSession("sess-a", "PR #15")] })
    const view = render(
      <TendViewProvider runtime={{ context, titleId: "region-title-0" }}>
        <RegionView context={context} client={world.client} revision={1} titleActions={host} />
      </TendViewProvider>,
    )

    await waitFor(() => expect(failureOf(host)?.kind).toBe("fetch"))
    expect(view.container.querySelector("[data-view-failure]")).toBeNull()
    expect(view.getByText("PR #15")).toBeDefined()
    host.remove()
  })
})

/* The door out is the shell's, installed once at startup — never lent to a
   region. An authored view importing `Link` from `tend/kit` must reach the
   very same opener the default interior reaches, which is exactly what a
   runtime-threaded hand used to get wrong: the view had no runtime of the
   shell's making, so its links quietly navigated nowhere inside the webview. */
describe("a link an authored view draws", () => {
  const linkingView = () =>
    recordingClient(() =>
      Promise.resolve(
        globalsReactSource(
          `const ui = globalThis[globalThis.Symbol.for("tend.view.tend/kit")]
           export default () => runtime.createElement(ui.Link,
             { href: "https://github.com/michiadas/tend/pull/40", variant: "ink" }, "Open")`,
        ),
      ),
    )

  afterEach(() => installExternalLinkPort())

  test("opens through the shell's installed port", async () => {
    const opened: string[] = []
    installExternalLinkPort({
      open: async (href) => {
        opened.push(href)
      },
    })
    const world = linkingView()

    const view = renderRegion(aContext("authored-link", "fp1"), world.client)

    await waitFor(() => expect(view.getByRole("link", { name: "Open" })))
    const navigated = fireEvent.click(view.getByRole("link", { name: "Open" }))

    expect(opened).toEqual(["https://github.com/michiadas/tend/pull/40"])
    expect(navigated).toBe(false)
  })

  test("is left to the browser when no shell installed one", async () => {
    const world = linkingView()

    const view = renderRegion(aContext("authored-link-bare", "fp1"), world.client)

    await waitFor(() => expect(view.getByRole("link", { name: "Open" })))

    expect(fireEvent.click(view.getByRole("link", { name: "Open" }))).toBe(true)
  })
})

describe("what a view is told of a session's whiteboards (DK-08)", () => {
  const printingSource = () =>
    Promise.resolve(
      globalsReactSource(
        `export default (props) =>
          runtime.createElement("pre", { "data-region-props": "" }, JSON.stringify(props.sessions.map((s) => s.conversation)))`,
      ),
    )
  const conversing = (id: string, boards: NonNullable<TendBoardSession["conversation"]>["boards"]): TendBoardSession => ({
    ...aSession(id, id),
    conversation: { program: "pi", status: "idle", revision: 3, epoch: 1, pendingRequests: 0, ...(boards === undefined ? {} : { boards }) },
  })

  test("a session holding a drawing says so as one fact — and hands over none of the geometry", async () => {
    const world = recordingClient(printingSource)
    const context = aContext("drawing-fact", "fp1", {
      sessions: [
        conversing("drawn", { proof: { revision: 2, name: "proof", shapes: [{ id: "b1", kind: "rect", x: 0, y: 0, w: 10, h: 10 }] } }),
        conversing("blank", { proof: { revision: 1, name: "proof", shapes: [] } }),
        conversing("boardless", undefined),
      ],
    })
    const view = renderRegion(context, world.client)
    await waitFor(() => expect(view.container.querySelector("[data-region-props]")).not.toBeNull())
    const told = JSON.parse(view.container.querySelector("[data-region-props]")?.textContent ?? "") as Array<Record<string, unknown>>
    expect(told.map((conversation) => conversation.drawing)).toEqual([true, false, false])
    /* The drawing stays behind the shell's own Boards: no `boards` reaches
       an authored view, not even as an empty record. */
    expect(told.every((conversation) => !("boards" in conversation))).toBe(true)
    expect(told[0]).toEqual({ program: "pi", status: "idle", revision: 3, epoch: 1, pendingRequests: 0, drawing: true })
  })
})

describe("a view with no Desk on the shell's stage (DK-09)", () => {
  const deskless = () =>
    Promise.resolve(
      globalsReactSource(
        `export default (props) => runtime.createElement("div", { "data-deskless-view": "" },
          runtime.createElement("button", { type: "button", onClick: () => props.stage.open("session:w1", "beside") }, "Open the worker"),
          runtime.createElement("button", { type: "button", onClick: () => props.stage.open("#9") }, "Open #9"))`,
      ),
    )

  test("a key naming a session opens on the shell's stage as openSession would; a key naming anything else is still refused in the console", async () => {
    const world = recordingClient(deskless)
    const context = aContext("deskless", "fp1", { sessions: [aSession("w1", "Extract")] })
    const opened: Array<[string, string | undefined]> = []
    const warnings: string[] = []
    const warn = console.warn
    console.warn = (...args: unknown[]) => {
      warnings.push(String(args[0]))
    }
    try {
      const view = render(
        <TendViewProvider runtime={{ context, titleId: "region-title-0" }}>
          <RegionView context={context} client={world.client} revision={1} stage={{ key: null, open: (key, how) => opened.push([key, how]), close: () => {} }} />
        </TendViewProvider>,
      )
      await waitFor(() => expect(view.container.querySelector("[data-deskless-view]")).not.toBeNull())
      /* A worker's desk is Tend's to draw whether or not the view has one. */
      fireEvent.click(view.getByRole("button", { name: "Open the worker" }))
      expect(opened).toEqual([["session:w1", "beside"]])
      expect(warnings).toEqual([])
      /* Anything else has nowhere to open: the author's mistake, named. */
      fireEvent.click(view.getByRole("button", { name: "Open #9" }))
      expect(opened).toEqual([["session:w1", "beside"]])
      expect(warnings.some((line) => line.includes("exports no Desk") && line.includes("#9"))).toBe(true)
    } finally {
      console.warn = warn
    }
  })
})
