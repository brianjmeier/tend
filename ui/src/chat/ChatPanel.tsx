/**
 * The chat panel: one conversation session on the stage, promoted from the
 * M0 prototype. Shell furniture, like the terminal panel beside it — no kit
 * export, no pins.
 *
 * The controller (`chat-session.ts`) owns the stream; this component owns
 * the chrome: the transcript, the composer (whose foot carries the model
 * and thinking controls, the context/cost facts, and the hand-voice status
 * line — the session's name is the app bar's, printed once), and the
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
import { ChatComposer, LOCAL_COMMANDS, type ModelChoice } from "./ChatComposer"
import { ChatTranscript } from "./ChatTranscript"
import { AnnotationContext, type AnnotationPort } from "./DiffAnnotation"
import "./chat.css"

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

  const chooseThinking = (level: string): void => {
    void controller.configure({ thinkingLevel: level })
  }

  const cycleThinking = (): void => {
    if (levels.length === 0 || model.thinkingLevel === null) return
    const index = levels.indexOf(model.thinkingLevel)
    const next = levels[(index + 1) % levels.length]
    if (next !== undefined) chooseThinking(next)
  }

  const chooseModel = (choice: ModelChoice): void => {
    void controller.configure({
      model: { provider: choice.provider, modelId: choice.id },
    })
  }

  const cycleModel = (): void => {
    if (models.length === 0) return
    const index = models.findIndex(
      (m) => m.name === model.modelName || m.id === model.modelName,
    )
    const next = models[(index + 1) % models.length]
    if (next !== undefined) chooseModel(next)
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
        waking={waking}
        alive={alive}
        models={models}
        levels={levels}
        onPrompt={(message, images) =>
          resting
            ? wakeAndPrompt(message, images)
            : controller.prompt(message, images)
        }
        onFollowUp={(message) => controller.followUp(message)}
        onAbort={() => void controller.abort()}
        onCycleModel={cycleModel}
        onCycleThinking={cycleThinking}
        onChooseModel={chooseModel}
        onChooseThinking={chooseThinking}
        onNotice={(message) => controller.notify("error", message)}
      />
    </div>
  )
}
