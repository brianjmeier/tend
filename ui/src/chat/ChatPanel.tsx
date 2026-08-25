/**
 * The chat panel: one conversation session on the stage, promoted from the
 * M0 prototype. Shell furniture, like the terminal panel beside it — no kit
 * export, no pins.
 *
 * The controller (`chat-session.ts`) owns the stream; this component owns
 * the chrome: the header's facts (model dropdown, effort pill, context/cost
 * stats, the hand-voice status line), the transcript, the composer, and the
 * wake-on-send gesture for a resting session.
 *
 * `data-running` on the root is the shell's Esc contract: while a turn
 * streams, Esc belongs to the composer (abort); at rest it falls through
 * and folds the stage — one keypress never does both.
 */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"

import type { TendBoardSession, TendClientPort } from "../client"
import { createChatController, type ChatController } from "./chat-session"
import type { PiCommandInfo } from "./chat-protocol"
import { ChatComposer, LOCAL_COMMANDS } from "./ChatComposer"
import { ChatTranscript } from "./ChatTranscript"
import { AnnotationContext, type AnnotationPort } from "./DiffAnnotation"
import "./chat.css"

type ModelChoice = { id: string; name: string; provider: string }

const formatTokens = (tokens: number): string =>
  tokens >= 1000 ? `${Math.round(tokens / 1000)}k` : String(tokens)

const formatCost = (cost: number): string =>
  cost >= 10 ? `$${cost.toFixed(0)}` : `$${cost.toFixed(2)}`

export const ChatPanel = ({
  client,
  session,
}: {
  readonly client: TendClientPort
  /** The staged session — its `alive` fact decides resting behavior. */
  readonly session: TendBoardSession
}) => {
  /* The subscription is owned by the MOUNT, not the render: a render React
     abandons must not open a stream nothing will ever close. */
  const [controller, setController] = useState<ChatController | null>(null)
  useEffect(() => {
    const created = createChatController(client.chat, session.id)
    setController(created)
    return () => {
      created.stop()
    }
  }, [client, session.id])
  if (controller === null) {
    return <div className="chat-panel" />
  }
  return <ConnectedChatPanel client={client} session={session} controller={controller} />
}

const ConnectedChatPanel = ({
  client,
  session,
  controller,
}: {
  readonly client: TendClientPort
  readonly session: TendBoardSession
  readonly controller: ChatController
}) => {
  const sessionId = session.id
  const model = useSyncExternalStore(controller.subscribe, controller.getModel)

  const [commands, setCommands] = useState<PiCommandInfo[] | null>(null)
  const [models, setModels] = useState<ModelChoice[]>([])
  const [levels, setLevels] = useState<string[]>([])
  const [waking, setWaking] = useState(false)
  const infoLoaded = useRef(false)

  const resting = !session.alive && !waking
  const alive = session.alive
  const annotationPort = useMemo<AnnotationPort>(
    () => ({ send: (body) => client.sessions.send(sessionId, body) }),
    [client, sessionId],
  )

  /* A resting session's words come off the durable record (D5): one pull,
     applied only while nothing live has spoken. */
  useEffect(() => {
    if (!alive) void controller.seed()
  }, [alive, controller])

  /* The palette and the control facts, once the child answers — and again
     after a wake (the epoch changes, the palette may too). */
  useEffect(() => {
    infoLoaded.current = false
  }, [sessionId, model.epoch])
  const infoGeneration = useRef(0)
  useEffect(() => {
    if (!alive || infoLoaded.current || model.connection !== "live") return
    infoLoaded.current = true
    const generation = (infoGeneration.current += 1)
    void controller.agentInfo().then(
      (answer) => {
        /* A pre-revive answer arriving late must not dress the new child
           in the old child's palette. */
        if (generation !== infoGeneration.current) return
        const info = (answer ?? {}) as {
          commands?: { commands?: PiCommandInfo[] }
          models?: { models?: (Record<string, unknown> & ModelChoice)[] }
          thinkingLevels?: { levels?: unknown[] }
        }
        setCommands([
          ...LOCAL_COMMANDS,
          ...(Array.isArray(info.commands?.commands) ? info.commands.commands : []),
        ])
        if (Array.isArray(info.models?.models)) {
          setModels(
            info.models.models.map((m) => ({
              id: String(m.id),
              name: typeof m.name === "string" ? m.name : String(m.id),
              provider: String(m.provider ?? ""),
            })),
          )
        }
        if (Array.isArray(info.thinkingLevels?.levels)) {
          setLevels(info.thinkingLevels.levels.map(String))
        }
      },
      () => {
        /* A resting or mid-revive child has no palette yet; retry on the
           next live connection. */
        if (generation === infoGeneration.current) infoLoaded.current = false
      },
    )
  }, [alive, model.connection, model.epoch, controller])

  const cycleThinking = (): void => {
    if (levels.length === 0 || model.thinkingLevel === null) return
    const index = levels.indexOf(model.thinkingLevel)
    const next = levels[(index + 1) % levels.length]
    if (next !== undefined) void controller.configure({ thinkingLevel: next })
  }

  const cycleModel = (): void => {
    if (models.length === 0) return
    const index = models.findIndex(
      (m) => m.name === model.modelName || m.id === model.modelName,
    )
    const next = models[(index + 1) % models.length]
    if (next !== undefined) {
      void controller.configure({
        model: { provider: next.provider, modelId: next.id },
      })
    }
  }

  /* Wake-on-send (§5): revive through the ordinary verb, then speak. The
     composer is live on a resting session precisely for this gesture. A
     refused wake rethrows so the composer can hand the words back. */
  const wakeAndPrompt = async (
    message: string,
    images?: import("../client").TendChatImage[],
  ): Promise<void> => {
    setWaking(true)
    try {
      await client.sessions.revive(sessionId)
    } catch (error) {
      controller.notify(
        "error",
        error instanceof Error && error.message.length > 0
          ? error.message
          : "Tend could not wake this session.",
      )
      throw error
    } finally {
      setWaking(false)
    }
    await controller.prompt(message, images)
  }

  const running = model.status === "running" && alive

  return (
    <div
      className="chat-panel"
      data-running={running ? "" : undefined}
      onKeyDown={(e) => {
        /* The Esc contract, panel-wide: while a turn streams, Esc aborts
           from ANY focus inside the panel — unless something closer already
           claimed the key (the palette's dismiss preventDefaults first). */
        if (e.key === "Escape" && running && !e.defaultPrevented) {
          e.preventDefault()
          void controller.abort()
        }
      }}
    >
      <header className="chat-bar">
        <span className="chat-bar__title type-mono-body">
          {session.displayName.length > 0 ? session.displayName : sessionId}
        </span>
        {models.length > 0 && alive ? (
          <select
            className="chat-bar__select type-mono-fact"
            value={models.find((m) => m.name === model.modelName || m.id === model.modelName)?.id ?? ""}
            onChange={(e) => {
              const chosen = models.find((m) => m.id === e.target.value)
              if (chosen !== undefined) {
                void controller.configure({
                  model: { provider: chosen.provider, modelId: chosen.id },
                })
              }
            }}
          >
            <option value="" disabled>
              {model.modelName ?? "model"}
            </option>
            {models.map((m) => (
              <option key={`${m.provider}/${m.id}`} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="chat-bar__model type-mono-fact">{model.modelName ?? "—"}</span>
        )}
        {model.thinkingLevel !== null ? (
          <button
            type="button"
            className="chat-bar__effort type-mono-fact"
            title="Thinking level — click or Tab cycles"
            onClick={cycleThinking}
          >
            {model.thinkingLevel}
          </button>
        ) : null}
        {model.stats !== null ? (
          <span className="chat-bar__stats type-mono-fact">
            {model.stats.contextTokens !== null ? (
              <>
                ctx {formatTokens(model.stats.contextTokens)}
                {model.stats.contextPercent !== null ? ` · ${model.stats.contextPercent}%` : ""}
              </>
            ) : null}
            {model.stats.cost !== null ? ` · ${formatCost(model.stats.cost)}` : ""}
            {model.stats.cacheHitPercent !== null ? ` · cache ${model.stats.cacheHitPercent}%` : ""}
          </span>
        ) : null}
        <span className="chat-bar__status type-hand-note" data-status={resting ? "exited" : model.status}>
          {resting
            ? "resting"
            : waking
              ? "waking…"
              : model.status === "running"
                ? (model.statusLines[0] ?? "thinking…")
                : model.status === "exited"
                  ? "gone"
                  : model.status === "starting"
                    ? "waking…"
                    : (model.statusLines[0] ?? "settled ✓")}
        </span>
        {model.connection !== "live" && model.connection !== "over" ? (
          <span className="chat-bar__connection type-stamp">{model.connection}</span>
        ) : null}
      </header>

      {/* A note on a diff line is mail to this session: the ordinary verb,
          bound here so any diff in the transcript can take one. */}
      <AnnotationContext.Provider value={annotationPort}>
        <ChatTranscript
          model={model}
          respond={(requestId, response) => void controller.respond(requestId, response)}
        />
      </AnnotationContext.Provider>

      <ChatComposer
        model={model}
        sessionId={sessionId}
        commands={commands}
        resting={resting}
        onPrompt={(message, images) =>
          resting
            ? wakeAndPrompt(message, images)
            : controller.prompt(message, images)
        }
        onFollowUp={(message) => controller.followUp(message)}
        onAbort={() => void controller.abort()}
        onCycleModel={cycleModel}
        onCycleThinking={cycleThinking}
        onNotice={(message) => controller.notify("error", message)}
      />
    </div>
  )
}
