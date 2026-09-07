import type {
  TendBoardContext,
  TendBoardConversation,
  TendBoardSession,
  TendClientState,
} from "./client"

export type TendObservedSession = Readonly<Pick<TendBoardSession,
  "id" | "displayName" | "alive" | "machine" | "createdAt" | "lastActiveAt" | "parentId"
>> & {
  readonly conversation?: Readonly<Pick<TendBoardConversation, "program" | "status" | "model">>
}

export type TendObservedContext = Readonly<Pick<TendBoardContext,
  "id" | "title" | "updatedRevision" | "frame" | "actions"
>> & {
  readonly sessions: readonly TendObservedSession[]
}

/** Last received facts. Only connection="ready" means the stream is connected;
 * neither connection nor a frame is a claim about authored work completion. */
export type TendObservedContexts = {
  readonly connection: TendClientState["status"]
  readonly revision: number
  readonly contexts: readonly TendObservedContext[]
}

const freezeFacts = <Value>(value: Value): Value => {
  if (typeof value !== "object" || value === null) return value
  for (const child of Object.values(value)) freezeFacts(child)
  return Object.freeze(value)
}

/** A public view receives facts, never opaque draws or the client itself. */
export const observeContexts = (state: TendClientState): TendObservedContexts | undefined => {
  const snapshot = state.snapshot
  if (snapshot === undefined) return undefined
  return freezeFacts({
    connection: state.status,
    revision: snapshot.revision,
    contexts: snapshot.contexts.map(context => ({
      id: context.id,
      title: context.title,
      updatedRevision: context.updatedRevision,
      frame: context.frame === null ? null : { kind: context.frame.kind, detail: context.frame.detail },
      ...(context.actions === undefined ? {} : { actions: context.actions.map(action => ({
        name: action.name, title: action.title, takesInput: action.takesInput,
        ...(action.primary === true ? { primary: true as const } : {}),
      })) }),
      sessions: context.sessions.map(session => ({
        id: session.id, displayName: session.displayName, alive: session.alive, machine: session.machine,
        ...(session.createdAt === undefined ? {} : { createdAt: session.createdAt }),
        ...(session.lastActiveAt === undefined ? {} : { lastActiveAt: session.lastActiveAt }),
        ...(session.parentId === undefined ? {} : { parentId: session.parentId }),
        ...(session.conversation === undefined ? {} : { conversation: {
          program: session.conversation.program, status: session.conversation.status,
          ...(session.conversation.model === undefined ? {} : { model: session.conversation.model }),
        } }),
      })),
    })),
  })
}
