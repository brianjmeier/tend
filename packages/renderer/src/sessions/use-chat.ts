
import { useEffect, useMemo, useState, useSyncExternalStore } from "react"

import { createChatController, settingOf, type ChatController, type ChatModel } from "../chat/chat-session"
import type { TendChatPort } from "../../../protocol/src/client"
import { splitModelValue, type ModelRoute } from "../../../protocol/src/conversation-wire"
import type { ProgramDescription } from "../../../tend/src/index"
import { guidanceFactOf, type GuidanceFact } from "./guidance-facts"
import { useTimers } from "../../../kit/src/clock"
import { useMintId } from "../platform/ids"

export type ModelChoice = ModelRoute & {
  readonly name: string
  readonly value: string
  readonly cost?: { readonly input: number; readonly output: number }
  readonly contextWindow?: number
  readonly maxTokens?: number
  readonly reasoning?: boolean
  readonly images?: boolean
  readonly legacy?: boolean
  readonly refusal?: string
}

export type ModelCatalogAge = { readonly updatedAt: string; readonly stale: boolean }

export type PaletteCommand = { readonly id: string; readonly label: string; readonly description?: string }

export type AgentPalette = {
  readonly commands: readonly PaletteCommand[]
  readonly models: readonly ModelChoice[]
  readonly levels: readonly string[]
  readonly guidance: GuidanceFact | null
}

export const CHAT_BACKGROUND_RETENTION_MS = 5 * 60_000

type PreparePrompt = (input: Parameters<TendChatPort["prompt"]>[1]) => Parameters<TendChatPort["prompt"]>[1] | Promise<Parameters<TendChatPort["prompt"]>[1]>

type ChatOwner = {
  readonly controller: ChatController
  readonly consumers: Map<object, { port: TendChatPort; preparePrompt?: PreparePrompt }>
  port: TendChatPort
  preparePrompt?: PreparePrompt
  expiry: unknown
  cancelExpiry: () => void
  dispose: () => void
}

const chatOwners = new WeakMap<TendChatPort, Map<string, ChatOwner>>()

export const useChatController = (
  port: TendChatPort,
  sessionId: string,
  active = true,
  retentionMs = CHAT_BACKGROUND_RETENTION_MS,
  preparePrompt?: PreparePrompt,
  identity: TendChatPort = port,
): ChatController | null => {
  const [retained, setRetained] = useState(active)
  const [controller, setController] = useState<ChatController | null>(null)
  const timers = useTimers()
  const mintId = useMintId()

  useEffect(() => {
    if (active) {
      setRetained(true)
      return
    }
    if (!retained) return
    const timer = timers.setTimeout(() => setRetained(false), retentionMs)
    return () => timers.clearTimeout(timer)
  }, [active, retained, retentionMs, timers])

  useEffect(() => {
    if (!retained) {
      setController(null)
      return
    }
    const owners = chatOwners.get(identity) ?? new Map<string, ChatOwner>()
    chatOwners.set(identity, owners)
    let owner = owners.get(sessionId)
    if (owner === undefined) {
      const route = { port, preparePrompt }
      const created = createChatController(new Proxy(port, { get: (_target, key) => Reflect.get(route.port, key) }), sessionId, {
        timers, mintId, preparePrompt: input => route.preparePrompt?.(input) ?? input,
      })
      const made: ChatOwner = Object.assign(route, {
        controller: created, consumers: new Map(), expiry: undefined,
        cancelExpiry: () => { if (made.expiry !== undefined) timers.clearTimeout(made.expiry); made.expiry = undefined },
        dispose: () => {
          if (owners.get(sessionId) !== made || made.consumers.size > 0) return
          made.cancelExpiry()
          unwatch()
          owners.delete(sessionId)
          created.stop()
        },
      })
      const unwatch = created.subscribe(() => {
        if (made.expiry !== undefined && !created.hasPendingWork()) made.dispose()
      })
      owner = made
      owners.set(sessionId, owner)
    }
    const held = owner
    const consumer = {}
    held.consumers.set(consumer, { port, preparePrompt })
    held.port = port
    held.preparePrompt = preparePrompt
    held.cancelExpiry()
    setController(held.controller)
    return () => {
      held.consumers.delete(consumer)
      const remaining = [...held.consumers.values()].at(-1)
      if (remaining !== undefined) held.port = remaining.port
      held.preparePrompt = remaining === undefined ? preparePrompt : remaining.preparePrompt
      if (remaining !== undefined) return
      if (!held.controller.hasPendingWork()) { held.dispose(); return }
      held.expiry = timers.setTimeout(held.dispose, retentionMs)
    }
  }, [port, identity, sessionId, retained, timers, mintId, preparePrompt, retentionMs])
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
      ...(typeof model.refusal === "string" && model.refusal !== "" ? { refusal: model.refusal } : {}),
    }]
  })
}

export const catalogAgeFromInfo = (answer: unknown): ModelCatalogAge | null => {
  const catalog = recordOf(recordOf(recordOf(answer)?.models)?.catalog)
  if (catalog === undefined || typeof catalog.updatedAt !== "string" || !Number.isFinite(Date.parse(catalog.updatedAt)) || typeof catalog.stale !== "boolean") return null
  return { updatedAt: catalog.updatedAt, stale: catalog.stale }
}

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

export const useAgentPalette = (model: ChatModel): AgentPalette =>
  useMemo(() => paletteOf(model.program), [model.program])

export const useChatModel = (controller: ChatController): ChatModel =>
  useSyncExternalStore(controller.subscribe, controller.getModel)
