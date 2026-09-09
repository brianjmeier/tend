/**
 * The conversation behind a session surface: the controller (owned by the
 * mount, never by a render React abandons) and the agent's palette —
 * commands, models, thinking levels — asked once the child is there to
 * answer, and again after a wake or a reload.
 */

import { useEffect, useRef, useState, useSyncExternalStore } from "react"

import { createChatController, type ChatController, type ChatModel } from "../chat/chat-session"
import type { PiCommandInfo } from "../chat/chat-protocol"
import type { TendChatPort } from "../../../protocol/src/client"
import { guidanceFactOf, type GuidanceFact } from "./guidance-facts"

export type ModelChoice = { readonly id: string; readonly name: string; readonly provider: string }

export type AgentPalette = {
  readonly commands: readonly PiCommandInfo[]
  readonly models: readonly ModelChoice[]
  readonly levels: readonly string[]
  /** Which guidance this process registered (from the commands' source
   *  metadata); null until the agent has answered with a commands list. */
  readonly guidance: GuidanceFact | null
}

/** How long a refused palette ask waits before knocking again. */
const INFO_RETRY_MS = 2_000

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

const NONE: AgentPalette = { commands: [], models: [], levels: [], guidance: null }

/** What `agentInfo` answered, as the palette — every shape the agent does
 *  not carry reads as empty. Commands are kept whole: their source metadata
 *  is what the guidance fact is derived from. */
export const paletteOf = (answer: unknown): AgentPalette => {
  const info = (answer ?? {}) as {
    commands?: { commands?: PiCommandInfo[] }
    models?: { models?: (Record<string, unknown> & ModelChoice)[] }
    thinkingLevels?: { levels?: unknown[] }
  }
  return {
    commands: Array.isArray(info.commands?.commands) ? info.commands.commands : [],
    guidance: guidanceFactOf(info.commands),
    models: Array.isArray(info.models?.models)
      ? info.models.models.map((entry) => ({
          id: String(entry.id),
          name: typeof entry.name === "string" ? entry.name : String(entry.id),
          provider: String(entry.provider ?? ""),
        }))
      : [],
    levels: Array.isArray(info.thinkingLevels?.levels) ? info.thinkingLevels.levels.map(String) : [],
  }
}

/** The palette, and a way to ask again (after /reload). */
export const useAgentPalette = (
  controller: ChatController,
  model: ChatModel,
  alive: boolean,
  retryMs = INFO_RETRY_MS,
): { readonly palette: AgentPalette; readonly refresh: () => void } => {
  const [registered, setRegistered] = useState<{
    readonly controller: ChatController
    readonly epoch: ChatModel["epoch"]
    readonly palette: AgentPalette
  } | null>(null)
  const loaded = useRef(false)
  const generation = useRef(0)
  const [attempt, setAttempt] = useState(0)
  const ready = alive && model.connection === "live" && model.status !== "starting"
  useEffect(() => {
    loaded.current = false
  }, [controller, model.epoch])
  useEffect(() => {
    if (!ready || loaded.current) return
    loaded.current = true
    const asked = (generation.current += 1)
    let retry: ReturnType<typeof setTimeout> | null = null
    void controller.agentInfo().then(
      (answer) => {
        /* A pre-revive answer arriving late must not dress the new child. */
        if (asked !== generation.current) return
        setRegistered({ controller, epoch: model.epoch, palette: paletteOf(answer) })
      },
      () => {
        /* A resting or mid-revive child has no palette yet: knock again. */
        if (asked !== generation.current) return
        loaded.current = false
        retry = setTimeout(() => setAttempt((count) => count + 1), retryMs)
      },
    )
    return () => {
      generation.current += 1
      loaded.current = false
      if (retry !== null) clearTimeout(retry)
    }
  }, [ready, model.epoch, controller, attempt, retryMs])
  return {
    // Process facts belong to the process that answered, including the first
    // render before the replacement process's request effect has run.
    palette: registered?.controller === controller && registered.epoch === model.epoch
      ? registered.palette
      : NONE,
    refresh: () => {
      loaded.current = false
      setAttempt((count) => count + 1)
    },
  }
}

export const useChatModel = (controller: ChatController): ChatModel =>
  useSyncExternalStore(controller.subscribe, controller.getModel)
