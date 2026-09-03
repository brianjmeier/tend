/**
 * The chat panel: one conversation session on the stage, promoted from the
 * M0 prototype. Shell furniture, like the terminal panel beside it — no kit
 * export, no pins.
 *
 * The controller (`chat-session.ts`) owns the stream; this component owns
 * the chrome: the transcript, the composer (whose foot carries the model
 * and thinking controls and the send mark, with pi's state and the
 * context/cost facts on the print line beneath — the session's name is the
 * app bar's, printed once), and the wake-on-send gesture for a resting
 * session.
 *
 * `data-running` on the root is the shell's Esc contract: while a turn
 * streams, Esc belongs to the composer (abort); at rest it falls through
 * and folds the stage — one keypress never does both.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { Paperclip } from "lucide-react"

import type { TendBoardContext, TendBoardSession, TendClientPort } from "../client"
import { createChatController, type ChatController } from "./chat-session"
import type { PiCommandInfo } from "./chat-protocol"
import {
  ChatComposer,
  LOCAL_COMMANDS,
  type ChatComposerHandle,
  type ModelChoice,
} from "./ChatComposer"
import { ChatTranscript } from "./ChatTranscript"
import { AnnotationContext, type AnnotationPort } from "./DiffAnnotation"
import { speakWithBoards, type BoardsMemory } from "../boards/board-delta"
import { splitPromptBlocks, withPromptBlock } from "./prompt-blocks"
import "./chat.css"

/** How long a refused palette ask waits before knocking again. */
const INFO_RETRY_MS = 2_000

export const ChatPanel = ({
  client,
  session,
  context,
  attach,
  className,
  infoRetryMs = INFO_RETRY_MS,
}: {
  readonly client: TendClientPort
  /** Utilities the stage lays on the panel's root — its column beside a
   *  Board. */
  readonly className?: string
  /** The staged session — its `alive` fact decides resting behavior. */
  readonly session: TendBoardSession
  /** The session's context, when the stage knows it: the model menu shows
   *  and sets the context's default from it. */
  readonly context?: TendBoardContext
  /** Asked at each send for a block to ride the words — a desk's selection
   *  under its own `[tend …]` header, ahead of the board delta. */
  readonly attach?: () => string | null
  /** Test seam: how long a refused palette ask waits before knocking again. */
  readonly infoRetryMs?: number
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
    return <div className={["chat-panel", className].filter(Boolean).join(" ")} />
  }
  return (
    <ConnectedChatPanel
      client={client}
      session={session}
      {...(context === undefined ? {} : { context })}
      {...(attach === undefined ? {} : { attach })}
      {...(className === undefined ? {} : { className })}
      controller={controller}
      infoRetryMs={infoRetryMs}
    />
  )
}

/* What each conversation's agent last saw of its boards (Q20b): renderer
   state for the renderer's life, keyed by session — a fresh window lists
   every board whole once, which is the honest first delta. */
const boardsSeen: BoardsMemory = new Map()

const ConnectedChatPanel = ({
  client,
  session,
  context,
  attach,
  className,
  controller,
  infoRetryMs,
}: {
  readonly client: TendClientPort
  readonly session: TendBoardSession
  readonly context?: TendBoardContext
  readonly attach?: () => string | null
  readonly className?: string
  readonly controller: ChatController
  readonly infoRetryMs: number
}) => {
  const sessionId = session.id
  const model = useSyncExternalStore(controller.subscribe, controller.getModel)

  const [commands, setCommands] = useState<PiCommandInfo[] | null>(null)
  const [models, setModels] = useState<ModelChoice[]>([])
  const [levels, setLevels] = useState<string[]>([])
  const [waking, setWaking] = useState(false)
  const [fileDragActive, setFileDragActive] = useState(false)
  const [restoreDraft, setRestoreDraft] = useState<{ text: string }>()
  const infoLoaded = useRef(false)
  const composer = useRef<ChatComposerHandle>(null)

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
     after a wake (the epoch changes, the palette may too). A child still
     starting has no palette to give: the ask waits for it, and a refused
     ask knocks again shortly rather than leaving the controls mute for the
     session's whole life (the 0.1.37 blank-chips bug). */
  useEffect(() => {
    infoLoaded.current = false
  }, [sessionId, model.epoch])
  const infoGeneration = useRef(0)
  const [infoAttempt, setInfoAttempt] = useState(0)
  useEffect(() => {
    if (
      !alive ||
      infoLoaded.current ||
      model.connection !== "live" ||
      model.status === "starting"
    )
      return
    infoLoaded.current = true
    const generation = (infoGeneration.current += 1)
    let retry: ReturnType<typeof setTimeout> | null = null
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
        /* A resting or mid-revive child has no palette yet: knock again. */
        if (generation !== infoGeneration.current) return
        infoLoaded.current = false
        retry = setTimeout(() => setInfoAttempt((n) => n + 1), infoRetryMs)
      },
    )
    return () => {
      /* Leaving this ask behind retires it: a late answer must not dress a
         newer child, and a late refusal must not schedule a knock nobody
         is waiting for. */
      infoGeneration.current += 1
      if (retry !== null) clearTimeout(retry)
    }
  }, [alive, model.connection, model.epoch, model.status, controller, infoAttempt, infoRetryMs])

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

  /* The context's default is the snapshot's fact; setting it is one verb on
     the context, and a refusal prints where the chat prints its notices. */
  const defaultModel = context?.defaults?.model ?? null
  const setDefaultModel =
    context === undefined
      ? undefined
      : (choice: ModelChoice | null): void => {
          client
            .configureContext(context.id, {
              model:
                choice === null
                  ? null
                  : { provider: choice.provider, modelId: choice.id },
            })
            .catch((error: unknown) => {
              controller.notify(
                "error",
                error instanceof Error ? error.message : String(error),
              )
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
    attachments?: import("../client").TendUploadedFile[],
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
    await controller.prompt(message, attachments)
  }

  /* What rides the user's words: first whatever the surface attaches (a
     desk's selection, under its own header), then the board delta (Q20b) —
     what moved on the conversation's boards since the agent last saw them,
     remembered only once the prompt is accepted. */
  const speak = async (
    message: string,
    attachments?: import("../client").TendUploadedFile[],
  ): Promise<void> => {
    const { spoken, remember } = speakWithBoards(
      boardsSeen,
      sessionId,
      session.conversation?.boards,
      withPromptBlock(message, attach?.() ?? null),
    )
    if (resting) await wakeAndPrompt(spoken, attachments)
    else await controller.prompt(spoken, attachments)
    remember()
  }

  const running = model.status === "running" && alive
  const busy = (model.status === "running" || model.status === "compacting") && alive

  const forkAt = useCallback(
    async (entryId: string): Promise<string | null> => {
      if (busy) {
        controller.notify("error", "Fork after the current run settles.")
        return null
      }
      if (!alive) {
        setWaking(true)
        try {
          await client.sessions.revive(sessionId)
        } catch (error) {
          controller.notify(
            "error",
            error instanceof Error
              ? error.message
              : "Tend could not wake this session.",
          )
          return null
        } finally {
          setWaking(false)
        }
      }
      const answer = await controller.fork(entryId).catch(() => null)
      if (answer === null || answer.cancelled) return null
      /* The branch has not seen the renderer's remembered board state. The
         resubmitted edit therefore carries a fresh full board delta, while
         injected Tend context from the old prompt stays out of the textarea. */
      boardsSeen.delete(sessionId)
      return splitPromptBlocks(answer.text).words
    },
    [alive, busy, client, controller, sessionId],
  )

  const editAt = useCallback(
    (entryId: string): void => {
      void forkAt(entryId).then((text) => {
        if (text !== null) setRestoreDraft({ text })
      })
    },
    [forkAt],
  )

  return (
    <div
      className={["chat-panel", className].filter(Boolean).join(" ")}
      data-running={running ? "" : undefined}
      onDragEnter={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return
        event.preventDefault()
        setFileDragActive(true)
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return
        event.preventDefault()
        event.dataTransfer.dropEffect = "copy"
        setFileDragActive(true)
      }}
      onDragLeave={(event) => {
        if (!fileDragActive) return
        const next = event.relatedTarget
        if (next instanceof Node && event.currentTarget.contains(next)) return
        setFileDragActive(false)
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return
        event.preventDefault()
        setFileDragActive(false)
        composer.current?.attachFiles(event.dataTransfer.files)
      }}
      onKeyDown={(e) => {
        /* The Esc contract, panel-wide: while a turn streams, Esc aborts
           from ANY focus inside the panel — unless something closer already
           claimed the key (the palette's dismiss preventDefaults first). */
        if (e.key === "Escape" && running && !e.defaultPrevented) {
          e.preventDefault()
          void controller.abort().catch(() => {})
        }
      }}
    >
      {fileDragActive ? (
        <div className="chat-file-drop" role="status">
          <Paperclip size={17} strokeWidth={1.9} aria-hidden="true" />
          Drop files to attach
        </div>
      ) : null}
      {/* A note on a diff line is mail to this session: the ordinary verb,
          bound here so any diff in the transcript can take one. */}
      <AnnotationContext.Provider value={annotationPort}>
        <ChatTranscript
          model={model}
          respond={(requestId, response) => void controller.respond(requestId, response).catch(() => {})}
          {...(busy ? {} : { onEdit: editAt })}
        />
      </AnnotationContext.Provider>

      <ChatComposer
        ref={composer}
        model={model}
        sessionId={sessionId}
        commands={commands}
        resting={resting}
        waking={waking}
        alive={alive}
        models={models}
        levels={levels}
        onPrompt={(message, attachments) => speak(message, attachments)}
        onUploadFile={(input) =>
          client.machineFiles.upload(session.machine, input)
        }
        onDiscardFile={(file) => client.machineFiles.discard(file)}
        onFollowUp={(message) => controller.followUp(message)}
        onCompact={() => controller.configure({ compact: true })}
        onReload={async () => {
          await controller.reload()
          /* Reload may change extension commands and model resources without
             changing the conversation epoch, so re-read the child's facts. */
          infoLoaded.current = false
          setInfoAttempt((attempt) => attempt + 1)
        }}
        onFork={forkAt}
        onAbort={() => void controller.abort().catch(() => {})}
        onCycleModel={cycleModel}
        onCycleThinking={cycleThinking}
        onChooseModel={chooseModel}
        onChooseThinking={chooseThinking}
        defaultModel={defaultModel}
        {...(setDefaultModel === undefined ? {} : { onSetDefaultModel: setDefaultModel })}
        onNotice={(message) => controller.notify("error", message)}
        {...(restoreDraft === undefined ? {} : { restoreDraft })}
      />
    </div>
  )
}
