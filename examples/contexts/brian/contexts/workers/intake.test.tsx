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

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

const newWorkerDraft = (answer: (action: string, input: object) => Promise<object> = async () => ({ slot: "slot-1" }), prefill?: IntakePrefill, repositories: readonly string[] = ["brian/tend", "brian/kit"], catalog?: (program: string) => object | Promise<object>, programList: readonly ConversationProgram[] = programs) => {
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
      programs: async () => ({ currentProgram: "pi", programs: programList }),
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
            ? { status: "ok", sourceProgram: "pi", models: [{ value: "openai/gpt-5.6-terra", label: "GPT 5.6 Terra", cost: { input: 0.22, output: 0.66 } }] }
            : { status: "ok", sourceProgram: "opencode", models: [{ value: "opencode-go/gpt-5.6-luna", label: "GPT 5.6 Luna" }] })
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
  fireEvent.click(await view.findByRole("button", { name: /GPT 5.6 Terra openai\/gpt-5\.6-terra/ }))
  compose(view, "Use the catalog route")
  fireEvent.click(view.getByRole("button", { name: "Send" }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0]).toMatchObject({ action: "delegate", program: null, input: { model: "openai/gpt-5.6-terra" } })
})

test("a program without a catalog shows an unavailable list with no manual or default action", async () => {
  const { view, calls, reads } = newWorkerDraft(undefined, undefined, undefined, program => ({ status: "unavailable", sourceProgram: program, message: `No ${program} model catalog is available` }))
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  fireEvent.click(await view.findByRole("tab", { name: "OpenCode" }))
  expect(view.getByRole("tab", { name: "Pi" }).querySelector('[title="Current program"]')).not.toBeNull()
  await waitFor(() => expect(reads).toContainEqual({ program: "opencode" }))
  await waitFor(() => expect(view.getByText(/No opencode model catalog is available/)).toBeDefined())
  expect(view.queryByRole("textbox", { name: "Exact model value" })).toBeNull()
  expect(view.queryByRole("button", { name: /Use (model|OpenCode default)/ })).toBeNull()
  expect(calls).toEqual([])
})

test("new Worker search reveals explicitly legacy models and picks their exact value in one click", async () => {
  const { view } = newWorkerDraft(undefined, undefined, undefined, program => ({ status: "ok", sourceProgram: program, models: [
    { value: "sonnet", label: "Sonnet" },
    { value: "opus-old", label: "Opus Old", legacy: true },
  ] }))
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  expect(view.queryByRole("button", { name: /Opus Old/ })).toBeNull()
  fireEvent.change(view.getByRole("searchbox", { name: "Search models" }), { target: { value: "opus" } })
  fireEvent.click(await view.findByRole("button", { name: /Opus Old/ }))
  expect(view.getByRole("button", { name: "Provider and model: Pi, opus-old" })).toBeDefined()
})

test("new Worker shows loading before a catalog arrives and disables rows for an unavailable provider", async () => {
  const held = deferred<object>()
  const { view } = newWorkerDraft(undefined, undefined, undefined, program => program === "pi" ? held.promise : ({ status: "ok", sourceProgram: program, models: [{ value: "opencode-go/gpt-5.6-luna", label: "GPT 5.6 Luna" }] }), [
    programs[0]!, { id: "opencode", label: "OpenCode", state: "installed", available: false, reason: "OpenCode is offline" },
  ])
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  expect(view.getByText("Loading models…")).toBeDefined()
  await act(async () => { held.resolve({ status: "ok", sourceProgram: "pi", models: [] }) })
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

test("sending a draft without a configured repository explains the missing setup and keeps the words", () => {
  const { view, calls } = newWorkerDraft(undefined, undefined, [])
  compose(view, "Keep this until setup is complete")
  fireEvent.click(view.getByRole("button", { name: "Send" }))
  expect(view.getByRole("alert").textContent).toBe("Add a repository in Workers settings before sending.")
  expect((view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value).toBe("Keep this until setup is complete")
  expect(calls).toEqual([])
})
