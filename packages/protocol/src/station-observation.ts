import type {
  TendBoardStation,
  TendBoardConversation,
  TendBoardSession,
  TendClientState,
} from "./client"
import { listedSessions } from "./listed-sessions"

export type TendObservedSession = Readonly<Pick<TendBoardSession,
  "id" | "callsign" | "displayName" | "alive" | "machine" | "createdAt" | "lastActiveAt" | "lastPromptAt" | "parentId"
>> & {
  readonly conversation?: Readonly<Pick<TendBoardConversation, "program" | "status" | "model">>
}

export type TendObservedStation = Readonly<Pick<TendBoardStation,
  "id" | "title" | "updatedRevision" | "frame" | "actions"
>> & {
  readonly sessions: readonly TendObservedSession[]
}

export type TendObservedStations = {
  readonly connection: TendClientState["status"]
  readonly revision: number
  readonly stations: readonly TendObservedStation[]
}

const freezeFacts = <Value>(value: Value): Value => {
  if (typeof value !== "object" || value === null) return value
  for (const child of Object.values(value)) freezeFacts(child)
  return Object.freeze(value)
}

export const observeStations = (state: TendClientState): TendObservedStations | undefined => {
  const snapshot = state.snapshot
  if (snapshot === undefined) return undefined
  return freezeFacts({
    connection: state.status,
    revision: snapshot.revision,
    stations: snapshot.stations.map(station => ({
      id: station.id,
      title: station.title,
      updatedRevision: station.updatedRevision,
      frame: station.frame === null ? null : { kind: station.frame.kind, detail: station.frame.detail },
      ...(station.actions === undefined ? {} : { actions: station.actions.map(action => ({
        name: action.name, title: action.title, takesInput: action.takesInput,
        ...(action.primary === true ? { primary: true as const } : {}),
      })) }),
      sessions: listedSessions(station.sessions).map(session => ({
        id: session.id, callsign: session.callsign, displayName: session.displayName, alive: session.alive, machine: session.machine,
        ...(session.createdAt === undefined ? {} : { createdAt: session.createdAt }),
        ...(session.lastActiveAt === undefined ? {} : { lastActiveAt: session.lastActiveAt }),
        ...(session.lastPromptAt === undefined ? {} : { lastPromptAt: session.lastPromptAt }),
        ...(session.parentId === undefined ? {} : { parentId: session.parentId }),
        ...(session.conversation === undefined ? {} : { conversation: {
          program: session.conversation.program, status: session.conversation.status,
          ...(session.conversation.model === undefined ? {} : { model: session.conversation.model }),
        } }),
      })),
    })),
  })
}
