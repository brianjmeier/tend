import "../../testing/test-dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { useState } from "react"

import { TendViewProvider, type IntakePrefill, type TendBoardStation, type TendViewRuntime } from "tend/kit"
import type { ConversationProgram } from "../../../../../packages/tend/src/handle"

import { NewWorker } from "./intake"

const DRAFT_KEY = "tend.workers.new-draft.v1:workers"
afterEach(() => { cleanup(); window.sessionStorage.removeItem(DRAFT_KEY) })

const programs: readonly ConversationProgram[] = [
  { id: "pi", label: "Pi", state: "ready", available: true },
  { id: "opencode", label: "OpenCode", state: "installed", available: true },
]
const freshCatalog = { updatedAt: "2026-09-28T12:00:00.000Z", stale: false, selectable: true }
const listed = (program: string, models: readonly object[]) => ({ status: "ok", sourceProgram: program, models, catalog: freshCatalog, selectable: true })

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

const newWorkerDraft = (answer: (action: string, input: object) => Promise<object> = async () => ({ slot: "slot-1" }), prefill?: IntakePrefill, repositories: readonly string[] = ["brian/tend", "brian/kit"], catalog?: (program: string) => object | Promise<object>, programList: readonly ConversationProgram[] = programs, loadPrograms?: () => Promise<readonly ConversationProgram[]>) => {
  const context: TendBoardStation = {
    id: "workers", title: "Workers", updatedRevision: 0,
    draw: { repositories, defaultRepository: repositories[0] ?? "", machine: "local" },
    view: null, pendingVersion: null, sessions: [], frame: null,
    defaults: { model: { provider: "openai", modelId: "gpt-5.6-terra" } },
    agent: "pi", agentLabel: "Pi",
  }
  let pickedProgram: string | null = null
  const calls: Array<{ action: string; input: object; program: string | null }> = []
  const reads: object[] = []
  const accepted: Array<{ goal: string; slot: string | null }> = []
  const runtime: TendViewRuntime = {
    context, titleId: "workers-title", addsSessions: true,
    start: {
      agent: { program: "pi", label: "Pi" },
      programs: async () => ({ currentProgram: "pi", programs: await (loadPrograms?.() ?? Promise.resolve(programList)) }),
      run: (program, submit) => { pickedProgram = program; return submit() },
    },
  }
  function Harness() {
    const [open, setOpen] = useState(true)
    return <TendViewProvider runtime={runtime}>
      <button onClick={() => setOpen(true)}>Reopen draft</button>
      <NewWorker open={open} prefill={prefill} onClose={() => setOpen(false)} dispatch={async (action, input) => {
        if (action === "models") {
          reads.push(input)
          const program = (input as { program: string }).program
          return catalog?.(program) ?? (program === "pi"
            ? listed("pi", [{ value: "openai/gpt-5.6-terra", label: "GPT 5.6 Terra", cost: { input: 0.22, output: 0.66 } }])
            : listed("opencode", [{ value: "opencode-go/gpt-5.6-luna", label: "GPT 5.6 Luna" }]))
        }
        calls.push({ action, input, program: pickedProgram })
        return answer(action, input)
      }} onAccepted={(goal, slot) => accepted.push({ goal, slot })} />
    </TendViewProvider>
  }
  return { view: render(<Harness />), calls, reads, accepted }
}

const pickOpenCode = async (view: ReturnType<typeof newWorkerDraft>["view"]) => {
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  fireEvent.click(await view.findByRole("tab", { name: "OpenCode" }))
  fireEvent.click(await view.findByRole("button", { name: /GPT 5.6 Luna/ }))
}

const compose = (view: ReturnType<typeof newWorkerDraft>["view"], words: string) =>
  fireEvent.change(view.getByRole("textbox", { name: "Message" }), { target: { value: words } })

test("new Worker opens a draft chat, keeps its choices and unsent words after backing out, and hides one-option Where", async () => {
  const { view, calls } = newWorkerDraft()
  expect(view.getByRole("region", { name: "New worker draft" })).toBeDefined()
  expect(view.queryByText("Where")).toBeNull()
  expect(view.queryByText("Shared checkout")).toBeNull()
  expect(view.queryByRole("button", { name: "Attach" })).toBeNull()
  expect(view.queryByRole("textbox", { name: "Model" })).toBeNull()
  expect(view.getByText("A fresh clone gives this Worker its own checkout, separate from your existing working trees. It starts from main when you send the first message.")).toBeDefined()
  await pickOpenCode(view)
  fireEvent.click(view.getByRole("button", { name: "brian/tend" }))
  fireEvent.click(view.getByRole("menuitem", { name: "brian/kit" }))
  compose(view, "Keep these words")
  fireEvent.click(view.getByRole("button", { name: "Workers" }))
  fireEvent.click(view.getByRole("button", { name: "Reopen draft" }))
  expect((view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value).toBe("Keep these words")
  expect(view.getByRole("button", { name: "brian/kit" })).toBeDefined()
  expect(view.getByRole("button", { name: "Provider and model: OpenCode, opencode-go/gpt-5.6-luna" })).toBeDefined()
  expect(calls).toHaveLength(0)
})

test("a board shape's suggested words and link survive backing out and ride the single first send", async () => {
  const link = { session: "owner", board: "board-1", shape: "shape-1" }
  const { view, calls } = newWorkerDraft(undefined, { prompt: "Review this shape", link })
  await waitFor(() => expect((view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value).toBe("Review this shape"))
  fireEvent.click(view.getByRole("button", { name: "Workers" }))
  fireEvent.click(view.getByRole("button", { name: "Reopen draft" }))
  fireEvent.click(view.getByRole("button", { name: "Send" }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0]!.input).toMatchObject({ goal: "Review this shape", link })
})

test("an unsent draft restores after the Workers view remounts and clears only on accepted start", async () => {
  const first = newWorkerDraft()
  await pickOpenCode(first.view)
  fireEvent.click(first.view.getByRole("button", { name: "brian/tend" }))
  fireEvent.click(first.view.getByRole("menuitem", { name: "brian/kit" }))
  compose(first.view, "Continue after navigation")
  first.view.unmount()

  const second = newWorkerDraft()
  expect((second.view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value).toBe("Continue after navigation")
  expect(second.view.getByRole("button", { name: "brian/kit" })).toBeDefined()
  expect(second.view.getByRole("button", { name: "Provider and model: opencode, opencode-go/gpt-5.6-luna" })).toBeDefined()
  fireEvent.click(second.view.getByRole("button", { name: "Send" }))
  await waitFor(() => expect(second.accepted).toHaveLength(1))
  await waitFor(() => expect(window.sessionStorage.getItem(DRAFT_KEY)).toBeNull())
})

test("first send is one authored delegate goal, with the selected program, model, and isolated repository", async () => {
  const { view, calls, accepted } = newWorkerDraft()
  await pickOpenCode(view)
  compose(view, "  Fix the focus ring  ")
  fireEvent.click(view.getByRole("button", { name: "Send" }))
  await waitFor(() => expect(accepted).toEqual([{ goal: "Fix the focus ring", slot: "slot-1" }]))
  expect(calls).toEqual([{ action: "delegate", program: "opencode", input: {
    role: "frontline", goal: "Fix the focus ring",
    workspace: { mode: "isolated", repository: "brian/tend", branch: "main" },
    model: "opencode-go/gpt-5.6-luna",
  } }])
  expect((view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value).toBe("")
})

test("the combined chat control reads exact routes for its provider and selects one before first send", async () => {
  const { view, calls, reads } = newWorkerDraft()
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  await waitFor(() => expect(reads).toContainEqual({ program: "pi" }))
  expect(view.getByText("$0.22 in · $0.66 out / 1M")).toBeDefined()
  fireEvent.click(await view.findByRole("button", { name: /GPT 5.6 Terra, openai\/gpt-5\.6-terra/ }))
  compose(view, "Use the catalog route")
  fireEvent.click(view.getByRole("button", { name: "Send" }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0]).toMatchObject({ action: "delegate", program: null, input: { model: "openai/gpt-5.6-terra" } })
})

test.each([
  ["claude-code", "Claude Code", "sonnet-preset", "Sonnet 5"],
  ["codex", "Codex", "gpt-preset", "GPT 5.6"],
])("New Worker prints %s beneath a bare model while selecting its exact ID", async (program, label, value, name) => {
  const offered = [...programs, { id: program, label, state: "ready" as const, available: true }]
  const { view, calls } = newWorkerDraft(undefined, undefined, undefined,
    selected => listed(selected, [{ value, label: name }]), offered)
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  fireEvent.click(await view.findByRole("tab", { name: label }))
  fireEvent.change(view.getByRole("searchbox", { name: "Search models" }), { target: { value } })
  const row = await view.findByRole("button", { name: `${name}, ${value}` })
  expect(row.textContent).toBe(`${name}${label}`)
  expect(row.getAttribute("title")).toBe(value)
  fireEvent.click(row)
  compose(view, "Use this preset")
  fireEvent.click(view.getByRole("button", { name: "Send" }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0]).toMatchObject({ program, input: { model: value } })
})

test("a program without a catalog shows an unavailable list with no manual or default action", async () => {
  const { view, calls, reads } = newWorkerDraft(undefined, undefined, undefined, program => ({ status: "unavailable", sourceProgram: program, message: `No ${program} model catalog is available` }))
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  fireEvent.click(await view.findByRole("tab", { name: "OpenCode" }))
  expect(view.getByRole("tab", { name: "Pi" }).querySelector('[title="Current program"]')).not.toBeNull()
  await waitFor(() => expect(reads).toContainEqual({ program: "opencode" }))
  await waitFor(() => expect(view.getByText("Model catalog unavailable for this provider.")).toBeDefined())
  expect(view.queryByText(/No opencode model catalog is available/)).toBeNull()
  expect(view.queryByRole("textbox", { name: "Exact model value" })).toBeNull()
  expect(view.queryByRole("button", { name: /Use (model|OpenCode default)/ })).toBeNull()
  expect(calls).toEqual([])
})

test("new Worker search reveals explicitly legacy models and picks their exact value in one click", async () => {
  const { view } = newWorkerDraft(undefined, undefined, undefined, program => listed(program, [
    { value: "sonnet", label: "Sonnet" },
    { value: "opus-old", label: "Opus Old", legacy: true },
  ]))
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  expect(view.queryByRole("button", { name: /Opus Old/ })).toBeNull()
  fireEvent.change(view.getByRole("searchbox", { name: "Search models" }), { target: { value: "opus" } })
  fireEvent.click(await view.findByRole("button", { name: /Opus Old/ }))
  expect(view.getByRole("button", { name: "Provider and model: Pi, opus-old" })).toBeDefined()
})

test("new Worker distinguishes same-name LiteLLM routes with upstream and price, then submits the exact route", async () => {
  const routes = [
    { value: "litellm/fireworks/global/deepseek-v4-1-flash", label: "DeepSeek V4.1 Flash", provider: "litellm", cost: { input: 0.22, output: 0.66 } },
    { value: "litellm/venice/us/deepseek-v4-1-flash", label: "DeepSeek V4.1 Flash", provider: "litellm", cost: { input: 0.375, output: 1.5 } },
  ]
  const { view, calls } = newWorkerDraft(undefined, undefined, undefined, program => listed(program, routes))
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  const first = await view.findByRole("button", { name: `DeepSeek V4.1 Flash, ${routes[0]!.value}` })
  const second = view.getByRole("button", { name: `DeepSeek V4.1 Flash, ${routes[1]!.value}` })
  expect(first.textContent).toBe("DeepSeek V4.1 Flashlitellm/fireworks/global$0.22 in · $0.66 out / 1M")
  expect(second.textContent).toBe("DeepSeek V4.1 Flashlitellm/venice/us$0.375 in · $1.5 out / 1M")
  expect(second.getAttribute("title")).toBe(routes[1]!.value)
  fireEvent.change(view.getByRole("searchbox", { name: "Search models" }), { target: { value: "venice/us/deepseek" } })
  expect(view.queryByRole("button", { name: `DeepSeek V4.1 Flash, ${routes[0]!.value}` })).toBeNull()
  fireEvent.click(view.getByRole("button", { name: `DeepSeek V4.1 Flash, ${routes[1]!.value}` }))
  compose(view, "Use the Venice route")
  fireEvent.click(view.getByRole("button", { name: "Send" }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0]).toMatchObject({ input: { model: routes[1]!.value } })
})

test("a verified stale catalog states its age and still allows its listed route", async () => {
  const { view } = newWorkerDraft(undefined, undefined, undefined, program => ({
    ...listed(program, [{ value: "pi/current", label: "Current" }]),
    catalog: { ...freshCatalog, stale: true },
  }))
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  const row = await view.findByRole("button", { name: "Current, pi/current" }) as HTMLButtonElement
  expect(row.disabled).toBe(false)
  expect(view.getByText("Catalog updated 2026-09-28 12:00 UTC · may be stale")).toBeDefined()
  fireEvent.click(row)
  expect(view.getByRole("button", { name: "Provider and model: Pi, pi/current" })).toBeDefined()
})

test("a live Pi session's model list stays selectable without a cache timestamp", async () => {
  const { view } = newWorkerDraft(undefined, undefined, undefined, program => ({
    status: "ok", sourceProgram: program, sourceSessionId: "session-pi", selectable: true,
    models: [{ value: "litellm/pi-current", label: "Pi Current" }],
  }))
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  const row = await view.findByRole("button", { name: "Pi Current, litellm/pi-current" }) as HTMLButtonElement
  expect(row.disabled).toBe(false)
  expect(view.queryByText("Catalog freshness is unverified; retry shortly.")).toBeNull()
  fireEvent.click(row)
  expect(view.getByRole("button", { name: "Provider and model: Pi, litellm/pi-current" })).toBeDefined()
})

test.each([
  ["top-level false", { selectable: false, catalog: freshCatalog }],
  ["nested false", { selectable: true, catalog: { ...freshCatalog, stale: true, selectable: false } }],
  ["nested false from a live session", { selectable: true, sourceSessionId: "session-pi", catalog: { ...freshCatalog, stale: true, selectable: false } }],
  ["missing action flag", { selectable: undefined, catalog: freshCatalog }],
  ["missing age", { selectable: true, catalog: undefined }],
])("a catalog with %s selectability remains inspectable but cannot set the draft", async (_case, facts) => {
  const { view, calls } = newWorkerDraft(undefined, undefined, undefined, program => ({
    ...listed(program, [{ value: "pi/current", label: "Current" }]), ...facts,
  }))
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  fireEvent.change(view.getByRole("searchbox", { name: "Search models" }), { target: { value: "pi/current" } })
  const row = await view.findByRole("button", { name: "Current, pi/current" }) as HTMLButtonElement
  expect(row.disabled).toBe(true)
  expect(row.getAttribute("title")).toBe("pi/current")
  if (_case === "nested false") expect(view.getByText("Catalog updated 2026-09-28 12:00 UTC · too old to select; waiting for refresh")).toBeDefined()
  fireEvent.click(row)
  expect(view.getByRole("button", { name: "Provider and model: Pi, default" })).toBeDefined()
  compose(view, "Keep default model")
  fireEvent.click(view.getByRole("button", { name: "Send" }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0]!.input).not.toHaveProperty("model")
})

test("late catalog and search results cannot make another provider's blocked route selectable", async () => {
  const pi = deferred<object>()
  const piReturn = deferred<object>()
  const openCode = deferred<object>()
  let piReads = 0
  const { view, calls } = newWorkerDraft(undefined, undefined, undefined, program => program === "pi" ? (++piReads === 1 ? pi.promise : piReturn.promise) : openCode.promise)
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  fireEvent.click(await view.findByRole("tab", { name: "OpenCode" }))
  fireEvent.change(view.getByRole("searchbox", { name: "Search models" }), { target: { value: "luna" } })
  await act(async () => openCode.resolve({ ...listed("opencode", [{ value: "opencode-go/luna", label: "Luna" }]), selectable: false }))
  const row = await view.findByRole("button", { name: "Luna, opencode-go/luna" }) as HTMLButtonElement
  expect(row.disabled).toBe(true)
  await act(async () => pi.resolve(listed("pi", [{ value: "pi/luna", label: "Luna" }])))
  expect((view.getByRole("button", { name: "Luna, opencode-go/luna" }) as HTMLButtonElement).disabled).toBe(true)
  expect(view.queryByRole("button", { name: "Luna, pi/luna" })).toBeNull()
  fireEvent.click(row)
  expect(view.getByRole("button", { name: "Provider and model: Pi, default" })).toBeDefined()
  fireEvent.click(view.getByRole("tab", { name: "Pi" }))
  fireEvent.change(view.getByRole("searchbox", { name: "Search models" }), { target: { value: "luna" } })
  expect(view.queryByRole("button", { name: "Luna, pi/luna" })).toBeNull()
  await act(async () => piReturn.resolve({ ...listed("pi", [{ value: "pi/luna", label: "Luna" }]), selectable: false }))
  expect((view.getByRole("button", { name: "Luna, pi/luna" }) as HTMLButtonElement).disabled).toBe(true)
  expect(calls).toEqual([])
})

test("a failed catalog read does not show its raw error", async () => {
  const { view } = newWorkerDraft(undefined, undefined, undefined, () => Promise.reject(new Error("private token in catalog failure")))
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  expect(await view.findByText("Model catalog unavailable for this provider.")).toBeDefined()
  expect(view.queryByText(/private token/)).toBeNull()
})

test("legacy expansion resets on each New Worker provider tab and a selected legacy row opens visible", async () => {
  const { view } = newWorkerDraft(undefined, undefined, undefined, program => listed(program, [
    { value: `${program}/current`, label: "Current" }, { value: `${program}/old`, label: "Old", legacy: true },
  ]))
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  const piLegacy = await view.findByRole("button", { name: /Legacy models/ })
  expect(piLegacy.getAttribute("aria-expanded")).toBe("false")
  fireEvent.click(piLegacy)
  fireEvent.click(view.getByRole("tab", { name: "OpenCode" }))
  await waitFor(() => expect(view.getByRole("button", { name: /Legacy models/ }).getAttribute("aria-expanded")).toBe("false"))
  fireEvent.click(view.getByRole("tab", { name: "Pi" }))
  await waitFor(() => expect(view.getByRole("button", { name: /Legacy models/ }).getAttribute("aria-expanded")).toBe("false"))
  fireEvent.click(view.getByRole("button", { name: /Legacy models/ }))
  fireEvent.click(view.getByRole("button", { name: "Old, pi/old" }))
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, pi/old" }))
  await waitFor(() => expect(view.getByRole("button", { name: /Legacy models/ }).getAttribute("aria-expanded")).toBe("true"))
  expect(view.getByRole("button", { name: "Old, pi/old" })).toBeDefined()
})

test("an unverified selected provider stays visible but cannot offer a choice", async () => {
  const held = deferred<readonly ConversationProgram[]>()
  const { view } = newWorkerDraft(undefined, undefined, undefined, program => listed(program, [{ value: "pi/current", label: "Current" }]), programs, () => held.promise)
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  const pending = await view.findByRole("button", { name: "Current, pi/current" }) as HTMLButtonElement
  expect(pending.disabled).toBe(true)
  expect(view.getByText("Loading providers…")).toBeDefined()
  await act(async () => held.resolve([{ id: "pi", label: "Pi", state: "missing", available: false, reason: "Pi is offline" }]))
  expect((view.getByRole("button", { name: "Current, pi/current" }) as HTMLButtonElement).disabled).toBe(true)
  expect(view.getByText("Pi is offline")).toBeDefined()
})

test("a failed provider read never makes the synthesized selected provider selectable", async () => {
  const held = deferred<readonly ConversationProgram[]>()
  const { view } = newWorkerDraft(undefined, undefined, undefined, program => listed(program, [{ value: "pi/current", label: "Current" }]), programs, () => held.promise)
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  await view.findByRole("button", { name: "Current, pi/current" })
  await act(async () => held.reject(new Error("Provider read failed")))
  expect((view.getByRole("button", { name: "Current, pi/current" }) as HTMLButtonElement).disabled).toBe(true)
  expect(view.getByText("Provider read failed")).toBeDefined()
})

test("new Worker shows loading before a catalog arrives and disables rows for an unavailable provider", async () => {
  const held = deferred<object>()
  const { view } = newWorkerDraft(undefined, undefined, undefined, program => program === "pi" ? held.promise : listed(program, [{ value: "opencode-go/gpt-5.6-luna", label: "GPT 5.6 Luna" }]), [
    programs[0]!, { id: "opencode", label: "OpenCode", state: "installed", available: false, reason: "OpenCode is offline" },
  ])
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  expect(view.getByText("Loading models…")).toBeDefined()
  await act(async () => { held.resolve(listed("pi", [])) })
  const tab = await view.findByRole("tab", { name: "OpenCode" })
  expect(tab.getAttribute("aria-description")).toContain("OpenCode is offline")
  fireEvent.click(tab)
  const row = await view.findByRole("button", { name: /GPT 5.6 Luna/ }) as HTMLButtonElement
  expect(row.disabled).toBe(true)
  expect(view.getByText("OpenCode is offline")).toBeDefined()
  fireEvent.click(row)
  expect(view.getByRole("button", { name: "Provider and model: Pi, default" })).toBeDefined()
})

test("a refused first send keeps the entire draft for retry and pending send dispatches once", async () => {
  const attempt = deferred<object>()
  const { view, calls, accepted } = newWorkerDraft(() => attempt.promise)
  await pickOpenCode(view)
  compose(view, "Do not lose this")
  fireEvent.click(view.getByRole("button", { name: "Send" }))
  fireEvent.click(view.getByRole("button", { name: "Send" }))
  expect(calls).toHaveLength(1)
  attempt.reject(new Error("Repository unavailable"))
  await waitFor(() => expect(view.getByRole("alert").textContent).toBe("Repository unavailable"))
  expect((view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value).toBe("Do not lose this")
  expect(view.getByRole("button", { name: "Provider and model: OpenCode, opencode-go/gpt-5.6-luna" })).toBeDefined()
  expect(accepted).toHaveLength(0)
})

test("a Worker without a configured repository sends its first message as a conversation with no checkout", async () => {
  const { view, calls, accepted } = newWorkerDraft(undefined, undefined, [])
  expect(view.getByText("This Worker starts with no checkout.")).toBeDefined()
  compose(view, "Talk through the plan")
  fireEvent.click(view.getByRole("button", { name: "Send" }))
  await waitFor(() => expect(accepted).toEqual([{ goal: "Talk through the plan", slot: "slot-1" }]))
  expect(calls[0]).toMatchObject({ action: "delegate", input: { goal: "Talk through the plan", workspace: { mode: "conversation" } } })
})

test("conversation choice and first message survive remount with managed repositories", async () => {
  const first = newWorkerDraft()
  fireEvent.click(first.view.getByRole("button", { name: "Main · fresh clone" }))
  fireEvent.click(first.view.getByRole("menuitem", { name: "Conversation · no checkout" }))
  compose(first.view, "Discuss this first")
  first.view.unmount()
  const second = newWorkerDraft()
  expect((second.view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value).toBe("Discuss this first")
  expect(second.view.getByText("This Worker starts with no checkout.")).toBeDefined()
  fireEvent.click(second.view.getByRole("button", { name: "Send" }))
  await waitFor(() => expect(second.calls).toHaveLength(1))
  expect(second.calls[0]!.input).toMatchObject({ workspace: { mode: "conversation" } })
})
