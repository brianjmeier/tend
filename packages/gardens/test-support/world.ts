import type { FrameCondition, WireConversationSummary, WireMachinePin, WireSession, WireSnapshot, WireStation } from "../../protocol/src/board-snapshot"
import type { GardenBoard } from "../../protocol/src/garden-board"
import type { HomeTendy } from "../../protocol/src/garden-home"
import { wireSession, wireSnapshot, wireStation } from "../../protocol/test-support/board-snapshots"

export const WORLD_NOW = Date.parse("2026-11-11T11:30:00.000Z")

export const minutesAgo = (minutes: number): string => new Date(WORLD_NOW - minutes * 60_000).toISOString()

export type Conversation = WireConversationSummary

export type Role = Omit<WireStation, "sessions">

export const role = (
  id: string,
  title: string,
  { childRoles, agent, frame }: { readonly childRoles: readonly string[]; readonly agent: string | null; readonly frame: FrameCondition | null },
): Role => {
  const { sessions: _sessions, ...station } = wireStation(id, { title, frame, childRoles: [...childRoles], ...(agent === null ? {} : { agent }) })
  return station
}

export type Planted = { readonly role: string; readonly session: WireSession }

export const tendy = (
  id: string,
  {
    name,
    role,
    parent,
    conversation,
    board,
    machine,
    minutes,
  }: {
    readonly name: string
    readonly role: string
    readonly parent: string | null
    readonly conversation: Conversation | null
    readonly board: GardenBoard
    readonly machine: string
    readonly minutes: number
  },
): Planted => ({
  role,
  session: wireSession(id, {
    displayName: name,
    machine,
    terminal: "pi",
    board,
    createdAt: minutesAgo(minutes),
    lastActiveAt: minutesAgo(minutes),
    ...(parent === null ? {} : { parentId: parent }),
    ...(conversation === null ? {} : { conversation }),
  }),
})

export const idle = (statusLine: string): Conversation => ({ program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 }, statusLine })

export const working = (statusLine: string): Conversation => ({ ...idle(statusLine), status: "running" })

export const asking = (question: string, options: readonly (readonly [string, string])[], request: string): Conversation => ({
  ...idle(""),
  status: "waiting",
  pendingRequests: 1,
  asks: { waiting: 1, open: 1 },
  question,
  ask: { requestId: request, kind: "select", options: options.map(([value, label]) => ({ value, label })) },
})

export const snapshotOf = ({
  revision,
  roles,
  tendies,
  home,
  homeTendy,
  pins,
}: {
  readonly revision: number
  readonly roles: readonly Role[]
  readonly tendies: readonly Planted[]
  readonly home: GardenBoard
  readonly homeTendy: HomeTendy
  readonly pins: readonly WireMachinePin[]
}): WireSnapshot =>
  wireSnapshot({
    revision,
    homeGarden: { board: home, tendy: homeTendy },
    stations: roles.map((each) => ({ ...each, sessions: tendies.filter((planted) => planted.role === each.id).map((planted) => planted.session) })),
    machinePins: [...pins],
  })
