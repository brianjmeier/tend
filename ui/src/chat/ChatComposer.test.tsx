/**
 * The composer's foot: the model and thinking controls are Tend's own menu,
 * hung above the composer; the print line under the card carries pi's
 * state word and the facts; a resting session's controls are facts.
 */

import "../test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import type { ChatModel } from "./chat-session"
import { ChatComposer, dispatchLocalCommand, type ModelChoice } from "./ChatComposer"

afterEach(cleanup)

const MODELS: ModelChoice[] = [
  { id: "openai/us/gpt-5.6-sol", name: "GPT-5.6 Sol (litellm)", provider: "litellm" },
  { id: "openai/us/gpt-5.6-luna", name: "GPT-5.6 Luna (litellm)", provider: "litellm" },
  { id: "gemini-3-pro", name: "Gemini 3 Pro", provider: "google-vertex" },
]

const LEVELS = ["off", "low", "medium", "high", "xhigh"]

const model = (overrides: Partial<ChatModel> = {}): ChatModel => ({
  connection: "live",
  status: "idle",
  epoch: 1,
  draft: "",
  modelName: "GPT-5.6 Sol (litellm)",
  thinkingLevel: "high",
  stats: {
    contextTokens: 38_200,
    contextWindow: 1_050_000,
    contextPercent: 4,
    cost: 0.12,
    cacheHitPercent: null,
  },
  entries: [],
  live: null,
  queued: [],
  pendingRequests: [],
  statusLines: [],
  exit: null,
  notices: [],
  forkMessages: [],
  ...overrides,
})

const mount = ({
  alive = true,
  resting = false,
  chat = model(),
  defaultModel = null,
  withDefaults = false,
  onPrompt = async () => {},
  onUploadFile = async (file) => ({
    type: "file" as const,
    machine: "local",
    id: `uploaded-${file.name}`,
    name: file.name,
    mimeType: file.mimeType,
    sizeBytes: file.sizeBytes,
  }),
  onDiscardFile = async () => {},
}: {
  alive?: boolean
  resting?: boolean
  chat?: ChatModel
  defaultModel?: { provider: string; modelId: string } | null
  /** Whether the stage knows the context — the default marks exist only then. */
  withDefaults?: boolean
  onPrompt?: Parameters<typeof ChatComposer>[0]["onPrompt"]
  onUploadFile?: Parameters<typeof ChatComposer>[0]["onUploadFile"]
  onDiscardFile?: Parameters<typeof ChatComposer>[0]["onDiscardFile"]
} = {}) => {
  const chosen: {
    models: ModelChoice[]
    levels: string[]
    cycled: string[]
    defaults: (ModelChoice | null)[]
    forks: string[]
  } = {
    models: [],
    levels: [],
    cycled: [],
    defaults: [],
    forks: [],
  }
  const view = render(
    <ChatComposer
      model={chat}
      sessionId="sess-1"
      commands={[]}
      resting={resting}
      waking={false}
      alive={alive}
      models={MODELS}
      levels={LEVELS}
      onPrompt={onPrompt}
      onUploadFile={onUploadFile}
      onDiscardFile={onDiscardFile}
      onFollowUp={async () => {}}
      onCompact={async () => {}}
      onReload={async () => {}}
      onFork={async (entryId) => {
        chosen.forks.push(entryId)
        return "restored prompt"
      }}
      onAbort={() => {}}
      onCycleModel={() => chosen.cycled.push("model")}
      onCycleThinking={() => chosen.cycled.push("thinking")}
      onChooseModel={(choice) => chosen.models.push(choice)}
      onChooseThinking={(level) => chosen.levels.push(level)}
      defaultModel={defaultModel}
      {...(withDefaults
        ? { onSetDefaultModel: (choice: ModelChoice | null) => chosen.defaults.push(choice) }
        : {})}
      onNotice={() => {}}
    />,
  )
  return { ...view, chosen }
}

describe("panel-local commands", () => {
  test("/compact invokes the conversation control instead of falling through to a prompt", () => {
    const called: string[] = []
    const handled = dispatchLocalCommand("/compact", {
      model: () => called.push("model"),
      effort: () => called.push("effort"),
      compact: () => called.push("compact"),
      fork: () => called.push("fork"),
      reload: () => called.push("reload"),
    })

    expect(handled).toBe(true)
    expect(called).toEqual(["compact"])
  })

  test("/reload invokes the conversation control instead of falling through to a prompt", () => {
    const called: string[] = []
    const handled = dispatchLocalCommand("/reload", {
      model: () => called.push("model"),
      effort: () => called.push("effort"),
      compact: () => called.push("compact"),
      fork: () => called.push("fork"),
      reload: () => called.push("reload"),
    })

    expect(handled).toBe(true)
    expect(called).toEqual(["reload"])
  })

  test("/fork opens the previous-message picker and restores the chosen prompt", async () => {
    const it = mount({
      chat: model({
        forkMessages: [
          { entryId: "first", text: "first prompt" },
          { entryId: "second", text: "second prompt" },
        ],
      }),
    })
    const composer = it.getByRole("textbox")
    fireEvent.input(composer, { target: { value: "/fork" } })
    fireEvent.click(it.getByRole("button", { name: "Send" }))

    const picker = it.getByRole("listbox", { name: "Fork from a message" })
    expect(within(picker).getAllByRole("option").map((row) => row.textContent)).toEqual([
      "second prompt",
      "first prompt",
    ])
    fireEvent.click(within(picker).getByRole("option", { name: "second prompt" }))

    await waitFor(() => expect(it.chosen.forks).toEqual(["second"]))
    expect((composer as HTMLTextAreaElement).value).toBe("restored prompt")
  })
})

describe("file attachments", () => {
  test("the picker snapshots a temporary file immediately and sends its host reference", async () => {
    const uploads: Array<{ name: string; mimeType: string; sizeBytes: number; data: string }> = []
    const prompts: Parameters<Parameters<typeof ChatComposer>[0]["onPrompt"]>[] = []
    const it = mount({
      onUploadFile: async (file) => {
        uploads.push(file)
        return {
          type: "file",
          machine: "local",
          id: "hosted-brief.pdf",
          name: file.name,
          mimeType: file.mimeType,
          sizeBytes: file.sizeBytes,
        }
      },
      onPrompt: async (...args) => {
        prompts.push(args)
      },
    })
    const picker = it.container.querySelector<HTMLInputElement>('input[type="file"]')
    expect(picker).not.toBeNull()

    fireEvent.change(picker!, {
      target: {
        files: [new File(["temporary bytes"], "brief.pdf", { type: "application/pdf" })],
      },
    })

    await waitFor(() => expect(it.getByText(/brief\.pdf/)).toBeDefined())
    expect(uploads).toEqual([
      {
        name: "brief.pdf",
        mimeType: "application/pdf",
        sizeBytes: 15,
        data: "dGVtcG9yYXJ5IGJ5dGVz",
      },
    ])

    fireEvent.input(it.getByRole("textbox"), { target: { value: "Read this" } })
    fireEvent.click(it.getByRole("button", { name: "Send" }))
    await waitFor(() => expect(prompts).toHaveLength(1))
    expect(prompts[0]?.[1]).toEqual([
      {
        type: "file",
        machine: "local",
        id: "hosted-brief.pdf",
        name: "brief.pdf",
        mimeType: "application/pdf",
        sizeBytes: 15,
      },
    ])
  })

  test("an image uses the same machine upload handle and can be the whole prompt", async () => {
    const uploads: Array<{ name: string; mimeType: string; sizeBytes: number; data: string }> = []
    const prompts: Parameters<Parameters<typeof ChatComposer>[0]["onPrompt"]>[] = []
    const uploaded = {
      type: "file" as const,
      machine: "dev@host",
      id: "hosted-screen.png",
      name: "screen.png",
      mimeType: "image/png",
      sizeBytes: 3,
    }
    const it = mount({
      onUploadFile: async (file) => {
        uploads.push(file)
        return uploaded
      },
      onPrompt: async (...args) => {
        prompts.push(args)
      },
    })
    const picker = it.container.querySelector<HTMLInputElement>('input[type="file"]')!

    fireEvent.change(picker, {
      target: {
        files: [new File([new Uint8Array([1, 2, 3])], "screen.png", { type: "image/png" })],
      },
    })
    await waitFor(() => expect(it.getByText(/screen\.png/)).toBeDefined())
    fireEvent.click(it.getByRole("button", { name: "Send" }))
    await waitFor(() => expect(prompts).toHaveLength(1))

    expect(uploads).toEqual([
      {
        name: "screen.png",
        mimeType: "image/png",
        sizeBytes: 3,
        data: "AQID",
      },
    ])
    expect(prompts).toEqual([["", [uploaded]]])
  })

  test("removing an unsent attachment discards its machine upload", async () => {
    const discarded: string[] = []
    const it = mount({
      onDiscardFile: async (file) => {
        discarded.push(file.id)
      },
    })
    const picker = it.container.querySelector<HTMLInputElement>('input[type="file"]')!

    fireEvent.change(picker, {
      target: {
        files: [new File(["temporary"], "unused.txt", { type: "text/plain" })],
      },
    })
    await waitFor(() => expect(it.getByText(/unused\.txt/)).toBeDefined())
    fireEvent.click(it.getByRole("button", { name: "Remove unused.txt" }))

    await waitFor(() => expect(discarded).toEqual(["uploaded-unused.txt"]))
  })

  test("overlapping drops reserve capacity before their uploads finish", async () => {
    const uploads: string[] = []
    const it = mount({
      onUploadFile: (file) => {
        uploads.push(file.name)
        return new Promise(() => {})
      },
    })
    const picker = it.container.querySelector<HTMLInputElement>('input[type="file"]')!
    const files = (prefix: string) =>
      Array.from(
        { length: 8 },
        (_, index) => new File(["x"], `${prefix}-${index}.txt`, { type: "text/plain" }),
      )

    fireEvent.change(picker, { target: { files: files("first") } })
    fireEvent.change(picker, { target: { files: files("second") } })

    await waitFor(() => expect(uploads).toHaveLength(8))
  })
})

describe("compaction", () => {
  test("keeps accepting messages for delivery after compaction", async () => {
    const prompts: string[] = []
    const it = mount({
      chat: model({ status: "compacting" }),
      onPrompt: async (message) => {
        prompts.push(message)
      },
    })
    const composer = it.getByRole("textbox") as HTMLTextAreaElement
    const send = it.getByRole("button", {
      name: "Queue after compaction",
    }) as HTMLButtonElement

    expect(composer.disabled).toBe(false)
    expect(composer.placeholder).toBe("Queue after compaction…")
    expect(
      (it.getByRole("button", { name: "Attach files" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true)
    fireEvent.input(composer, { target: { value: "first" } })
    expect(send.disabled).toBe(false)
    fireEvent.click(send)
    fireEvent.input(composer, { target: { value: "second" } })
    fireEvent.click(send)

    await waitFor(() => expect(prompts).toEqual(["first", "second"]))
    expect(it.container.querySelector(".chat-composer__status")?.textContent).toBe(
      "compacting…",
    )
  })
})

describe("the context's default model", () => {
  test("without a context there are no marks; with one, every row carries a mark and the default's is filled", () => {
    const bare = mount()
    fireEvent.click(bare.getByRole("button", { name: "Model" }))
    expect(document.querySelectorAll(".chat-menu__default")).toHaveLength(0)
    bare.unmount()

    const it = mount({
      withDefaults: true,
      defaultModel: { provider: MODELS[1]!.provider, modelId: MODELS[1]!.id },
    })
    fireEvent.click(it.getByRole("button", { name: "Model" }))
    const marks = [...document.querySelectorAll<HTMLButtonElement>(".chat-menu__default")]
    expect(marks).toHaveLength(MODELS.length)
    expect(marks.map((mark) => mark.getAttribute("aria-pressed"))).toEqual(["false", "true", "false"])
    expect(marks[1]!.textContent).toBe("★")
    /* The session's own choice is a separate fact: the ✓ stays on row 0. */
    const rows = within(document.body).getAllByRole("menuitemradio")
    expect(rows.map((row) => row.getAttribute("aria-checked"))).toEqual(["true", "false", "false"])
  })

  test("pressing a mark names that model the default; pressing the filled mark clears it — and neither chooses for the session", () => {
    const it = mount({
      withDefaults: true,
      defaultModel: { provider: MODELS[1]!.provider, modelId: MODELS[1]!.id },
    })
    fireEvent.click(it.getByRole("button", { name: "Model" }))
    fireEvent.click(it.getByRole("button", { name: `Make ${MODELS[2]!.name} this context's default` }))
    fireEvent.click(
      it.getByRole("button", { name: `${MODELS[1]!.name} is this context's default — press to clear` }),
    )
    expect(it.chosen.defaults).toEqual([MODELS[2], null])
    expect(it.chosen.models).toEqual([])
    /* The menu stays open for the next mark. */
    expect(within(document.body).queryByRole("menu", { name: "Model" })).not.toBeNull()
  })
})

describe("the model control", () => {
  test("is Tend's own menu, grouped by provider, with the current model marked", () => {
    const it = mount()
    expect(document.querySelector("select")).toBeNull()

    const control = it.getByRole("button", { name: "Model" })
    expect(control.textContent).toContain("GPT-5.6 Sol (litellm)")
    fireEvent.click(control)

    const menu = within(document.body).getByRole("menu", { name: "Model" })
    expect(menu.classList.contains("workspace-tab-picker")).toBe(true)
    expect(
      [...menu.querySelectorAll(".chat-menu__heading")].map((h) => h.textContent),
    ).toEqual(["litellm", "google-vertex"])
    const rows = within(menu).getAllByRole("menuitemradio")
    expect(rows.map((row) => row.getAttribute("aria-checked"))).toEqual(["true", "false", "false"])

    fireEvent.click(rows[2]!)
    expect(it.chosen.models).toEqual([MODELS[2]])
    expect(within(document.body).queryByRole("menu")).toBeNull()
  })

  test("Esc closes the menu without reaching the panel", () => {
    const it = mount()
    fireEvent.click(it.getByRole("button", { name: "Model" }))
    const menu = within(document.body).getByRole("menu", { name: "Model" })
    const escape = fireEvent.keyDown(within(menu).getAllByRole("menuitemradio")[0]!, {
      key: "Escape",
    })
    /* fireEvent answers false when a handler preventDefault'ed */
    expect(escape).toBe(false)
    expect(within(document.body).queryByRole("menu")).toBeNull()
    expect(it.chosen.models).toEqual([])
    /* and the hand is back on the control it came from */
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Model")
  })

  test("opens with focus on the chosen row, and the arrows walk the rows", () => {
    const it = mount()
    fireEvent.click(it.getByRole("button", { name: "Model" }))
    const menu = within(document.body).getByRole("menu", { name: "Model" })
    const rows = within(menu).getAllByRole("menuitemradio")
    const focused = () => document.activeElement?.textContent
    expect(focused()).toBe("GPT-5.6 Sol (litellm)✓")
    fireEvent.keyDown(rows[0]!, { key: "ArrowDown" })
    expect(focused()).toBe("GPT-5.6 Luna (litellm)")
    fireEvent.keyDown(rows[1]!, { key: "ArrowUp" })
    expect(focused()).toBe("GPT-5.6 Sol (litellm)✓")
    fireEvent.keyDown(rows[0]!, { key: "ArrowUp" })
    expect(focused()).toBe("Gemini 3 Pro")
  })
})

describe("the thinking control", () => {
  test("is a chip; clicking it opens a slider with one stop per level, where the menu would hang", () => {
    const it = mount()
    const chip = it.getByRole("button", { name: "Thinking level" })
    expect(chip.textContent).toBe("high")
    expect(within(document.body).queryByRole("slider")).toBeNull()

    fireEvent.click(chip)
    const pop = within(document.body).getByRole("menu", { name: "Thinking level" })
    expect(pop.classList.contains("workspace-tab-picker")).toBe(true)
    const slider = within(pop).getByRole("slider", { name: "Thinking level" }) as HTMLInputElement
    expect(slider.min).toBe("0")
    expect(slider.max).toBe("4")
    expect(slider.value).toBe("3")
    expect(slider.getAttribute("aria-valuetext")).toBe("high")
    expect(document.activeElement).toBe(slider)
    expect(
      [...pop.querySelectorAll(".chat-effort__levels span")].map((s) => s.textContent),
    ).toEqual(["off", "low", "medium", "high", "xhigh"])

    fireEvent.input(slider, { target: { value: "4" } })
    expect(it.chosen.levels).toEqual(["xhigh"])
  })

  test("Esc closes the slider without reaching the panel, focus back on the chip", () => {
    const it = mount()
    fireEvent.click(it.getByRole("button", { name: "Thinking level" }))
    const slider = within(document.body).getByRole("slider", { name: "Thinking level" })
    expect(fireEvent.keyDown(slider, { key: "Escape" })).toBe(false)
    expect(within(document.body).queryByRole("menu")).toBeNull()
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Thinking level")
  })

  test("a resting session's level is a fact, not a control", () => {
    const it = mount({ alive: false, resting: true, chat: model({ status: "exited" }) })
    expect(it.queryByRole("button", { name: "Thinking level" })).toBeNull()
  })
})

describe("the foot's facts", () => {
  test("print context, cost, and the status word on the line under the card", () => {
    const it = mount()
    expect(it.container.querySelector(".chat-composer__facts")?.textContent).toBe(
      "ctx 38k · 4% · $0.12",
    )
    const status = it.container.querySelector(".chat-composer__status")
    expect(status?.textContent).toBe("settled")
    expect(status?.getAttribute("data-status")).toBe("idle")
  })

  test("a resting session's model and level are facts, and its status says so", () => {
    const it = mount({ alive: false, resting: true, chat: model({ status: "exited" }) })
    expect(it.queryByRole("button", { name: "Model" })).toBeNull()
    expect(it.queryByRole("button", { name: "Thinking level" })).toBeNull()
    expect(
      [...it.container.querySelectorAll(".chat-composer__fact")].map((f) => f.textContent),
    ).toEqual(["GPT-5.6 Sol (litellm)", "high"])
    expect(it.container.querySelector(".chat-composer__status")?.textContent).toBe("resting")
    expect(it.getByRole("button", { name: "Wake & send" })).toBeDefined()
  })

  test("an extension's status line is a print fact; the status word stays pi's own", () => {
    const it = mount({
      chat: model({ statusLines: ["LSP Inactive", "🔌 MCP: 3 servers enabled"] }),
    })
    expect(
      [...it.container.querySelectorAll(".chat-composer__fact--extension")].map((f) => f.textContent),
    ).toEqual(["LSP Inactive", "🔌 MCP: 3 servers enabled"])
    expect(it.container.querySelector(".chat-composer__status")?.textContent).toBe("settled")
  })

  /* A lost stream means pi's state is unknown to us — printing "waking…"
     beside the LOST stamp reads as one broken phrase. The stamp speaks
     alone until the fresh greeting lands. */
  test("while the stream is lost, the connection stamp speaks alone", () => {
    const it = mount({ chat: model({ connection: "lost", status: "starting" }) })
    expect(it.container.querySelector(".chat-composer__status")).toBeNull()
    expect(
      it.container.querySelector(".chat-composer__connection")?.textContent,
    ).toBe("lost")
  })

  test("a conversation that ended keeps its status word and prints no stamp", () => {
    const it = mount({ alive: false, resting: true, chat: model({ connection: "over", status: "exited" }) })
    expect(it.container.querySelector(".chat-composer__status")?.textContent).toBe("resting")
    expect(it.container.querySelector(".chat-composer__connection")).toBeNull()
  })
})
