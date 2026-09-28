/**
 * The conversation behind a session surface: the controller (owned by the
 * mount, never by a render React abandons) and the program's palette —
 * commands, models, effort levels — read from the description the stream
 * carries, so it is always the standing program's own.
 */

import { useEffect, useMemo, useState, useSyncExternalStore } from "react"

import { createChatController, settingOf, type ChatController, type ChatModel } from "../chat/chat-session"
import type { TendChatPort } from "../../../protocol/src/client"
import { splitModelValue } from "../../../protocol/src/conversation-wire"
import type { ProgramDescription } from "../../../tend/src/index"
import { guidanceFactOf, type GuidanceFact } from "./guidance-facts"

export type ModelChoice = {
  readonly id: string
  readonly name: string
  readonly provider: string
  readonly value: string
  /** Pi quotes USD per million tokens. Absent when the program gives no rates. */
  readonly cost?: { readonly input: number; readonly output: number }
  readonly contextWindow?: number
  readonly maxTokens?: number
  readonly reasoning?: boolean
  readonly images?: boolean
  /** Display grouping supplied by the catalog; never inferred from a name. */
  readonly legacy?: boolean
}

export type ModelCatalogAge = { readonly updatedAt: string; readonly stale: boolean; readonly selectable: boolean }

export type PaletteCommand = { readonly id: string; readonly label: string; readonly description?: string }

export type AgentPalette = {
  readonly commands: readonly PaletteCommand[]
  readonly models: readonly ModelChoice[]
  readonly levels: readonly string[]
  /** Which guidance this process registered, when the program's own
   *  palette (its `detail`) says; null when it says nothing. */
  readonly guidance: GuidanceFact | null
}

/** A recently hidden tab keeps its logical conversation channel warm so a
 *  quick tab switch does not tear down and rebuild the stream. */
export const CHAT_BACKGROUND_RETENTION_MS = 5 * 60_000

type ChatRetentionTimers = {
  readonly setTimeout: (run: () => void, delay: number) => ReturnType<typeof setTimeout>
  readonly clearTimeout: (handle: ReturnType<typeof setTimeout>) => void
}

type ChatRetentionOptions = {
  readonly retentionMs?: number
  readonly timers?: ChatRetentionTimers
}

export const useChatController = (
  port: TendChatPort,
  sessionId: string,
  active = true,
  options: ChatRetentionOptions = {},
): ChatController | null => {
  const [retained, setRetained] = useState(active)
  const [controller, setController] = useState<ChatController | null>(null)
  const retentionMs = options.retentionMs ?? CHAT_BACKGROUND_RETENTION_MS
  const timers = options.timers

  useEffect(() => {
    if (active) {
      setRetained(true)
      return
    }
    if (!retained) return
    if (timers !== undefined) {
      const timer = timers.setTimeout(() => setRetained(false), retentionMs)
      return () => timers.clearTimeout(timer)
    }
    const timer = setTimeout(() => setRetained(false), retentionMs)
    return () => clearTimeout(timer)
  }, [active, retained, retentionMs, timers])

  useEffect(() => {
    if (!retained) {
      setController(null)
      return
    }
    const created = createChatController(port, sessionId)
    setController(created)
    return () => created.stop()
  }, [port, sessionId, retained])
  return controller
}

export const NO_PALETTE: AgentPalette = { commands: [], models: [], levels: [], guidance: null }

export { splitModelValue }

const recordOf = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined

const rateOf = (value: unknown): ModelChoice["cost"] => {
  const cost = recordOf(value)
  return cost !== undefined && typeof cost.input === "number" && Number.isFinite(cost.input) && cost.input >= 0 &&
    typeof cost.output === "number" && Number.isFinite(cost.output) && cost.output >= 0
    ? { input: cost.input, output: cost.output }
    : undefined
}

const tokenLimit = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined

/** The agent's latest model list. A qualified target catalog carries the
 * program's exact setting value, which may be a bare alias such as `sonnet`;
 * Pi's older route rows spell it as provider/id instead. */
export const modelsFromInfo = (answer: unknown): readonly ModelChoice[] => {
  const models = recordOf(answer)?.models
  const entries = Array.isArray(models) ? models : recordOf(models)?.models
  if (!Array.isArray(entries)) return []
  return entries.flatMap((entry: unknown) => {
    const model = recordOf(entry)
    if (model === undefined) return []
    const provider = typeof model.provider === "string" && model.provider !== "" ? model.provider : null
    const id = typeof model.id === "string" && model.id !== "" ? model.id : null
    const routed = provider !== null && id !== null
    const value = typeof model.value === "string" && model.value !== ""
      ? model.value
      : routed ? `${provider}/${id}` : null
    if (value === null) return []
    const route = routed ? { provider, id } : splitModelValue(value)
    const cost = rateOf(model.cost)
    const contextWindow = tokenLimit(model.contextWindow)
    const maxTokens = tokenLimit(model.maxTokens)
    const name = typeof model.label === "string" && model.label !== "" ? model.label
      : typeof model.name === "string" && model.name !== "" ? model.name : route.id
    return [{ ...route, value, name,
      ...(cost === undefined ? {} : { cost }),
      ...(contextWindow === undefined ? {} : { contextWindow }),
      ...(maxTokens === undefined ? {} : { maxTokens }),
      ...(typeof model.reasoning === "boolean" ? { reasoning: model.reasoning } : {}),
      ...(typeof model.image === "boolean" ? { images: model.image } : Array.isArray(model.input) ? { images: model.input.includes("image") } : {}),
      ...(typeof model.legacy === "boolean" ? { legacy: model.legacy } : {}),
    }]
  })
}

/** A resting author's freshness fact. Live program descriptions omit it. */
export const catalogAgeFromInfo = (answer: unknown): ModelCatalogAge | null => {
  const catalog = recordOf(recordOf(recordOf(answer)?.models)?.catalog)
  if (catalog === undefined || typeof catalog.updatedAt !== "string" || !Number.isFinite(Date.parse(catalog.updatedAt)) || typeof catalog.stale !== "boolean" || typeof catalog.selectable !== "boolean") return null
  return { updatedAt: catalog.updatedAt, stale: catalog.stale, selectable: catalog.selectable }
}

/** The palette, from the program's description: the reserved `model` and
 *  `effort` choices as the pickers' rows, the commands as the slash
 *  palette, the guidance fact from the program's own palette when it kept
 *  one in `detail`. */
export const paletteOf = (program: ProgramDescription): AgentPalette => {
  const model = settingOf(program, "model")
  const effort = settingOf(program, "effort")
  const detail = recordOf(program.detail)
  const described = new Map(modelsFromInfo({ models: detail?.models }).map(choice => [choice.value, choice]))
  return {
    commands: program.commands.map((command) => ({ id: command.id, label: command.label, ...(command.description === undefined ? {} : { description: command.description }) })),
    models: model?.kind === "choice"
      ? model.options.map((option) => {
          const facts = described.get(option.value)
          return { ...splitModelValue(option.value), name: option.label, value: option.value,
            ...(facts?.cost === undefined ? {} : { cost: facts.cost }),
            ...(facts?.contextWindow === undefined ? {} : { contextWindow: facts.contextWindow }),
            ...(facts?.maxTokens === undefined ? {} : { maxTokens: facts.maxTokens }),
            ...(facts?.reasoning === undefined ? {} : { reasoning: facts.reasoning }),
            ...(facts?.images === undefined ? {} : { images: facts.images }),
            ...(facts?.legacy === undefined ? {} : { legacy: facts.legacy }),
          }
        })
      : [],
    levels: effort?.kind === "choice" ? effort.options.map((option) => option.value) : [],
    guidance: guidanceFactOf(detail?.commands),
  }
}

/** The palette the chat model's program describes, memoized on it. */
export const useAgentPalette = (model: ChatModel): AgentPalette =>
  useMemo(() => paletteOf(model.program), [model.program])

export const useChatModel = (controller: ChatController): ChatModel =>
  useSyncExternalStore(controller.subscribe, controller.getModel)
