import type { IconName } from "../../../protocol/src/wire-vocabulary"

export const UPDATE_PHASES = ["unavailable", "idle", "checking", "downloading", "staging", "ready", "staged", "waiting", "installing", "failed", "incomplete"] as const
export type UpdatePhase = typeof UPDATE_PHASES[number]

export interface StagedBuild {
  readonly buildId: string
  readonly untested: boolean
}

export interface UpdateWaiting {
  readonly conversations: number
  readonly remote: number
  readonly deploy: string | null
}

interface UpdateBasis {
  readonly revision: number
  readonly currentVersion: string
  readonly downloaded?: number
  readonly total?: number
  readonly message?: string
  readonly notes?: string
  readonly staged?: StagedBuild
  readonly kept?: string
}

interface Offered { readonly version: string; readonly token: string }

export type UpdateSnapshot = UpdateBasis & (
  | { readonly phase: "unavailable" | "idle" | "checking" | "incomplete"; readonly version?: string; readonly token?: string }
  | ({ readonly phase: "downloading" | "staging" } & Offered)
  | ({ readonly phase: "staged"; readonly staged: StagedBuild } & Offered)
  | ({ readonly phase: "waiting"; readonly waiting?: UpdateWaiting } & Offered)
  | ({ readonly phase: "ready"; readonly message: string } & Offered)
  | { readonly phase: "installing"; readonly version: string; readonly token?: string }
  | { readonly phase: "failed"; readonly message: string; readonly version?: string }
)

export interface UpdatesPort {
  state(): Promise<UpdateSnapshot>
  install(token: string): Promise<UpdateSnapshot>
  switchNow(): Promise<UpdateSnapshot>
  retry(): Promise<UpdateSnapshot>
  subscribe(listener: (snapshot: UpdateSnapshot) => void): Promise<() => void>
  publish(line: string): Promise<void>
}

let installed: UpdatesPort | undefined
export const installUpdatesPort = (port?: UpdatesPort): void => { installed = port }
export const getUpdatesPort = (): UpdatesPort | undefined => installed

export type UpdatePress =
  | { readonly label: "Refresh to install"; readonly icon: IconName; readonly act: "install"; readonly token: string }
  | { readonly label: "Switch now"; readonly icon: IconName; readonly act: "switchNow" }
  | { readonly label: "Retry"; readonly icon: IconName; readonly act: "retry" }

export type UpdateLine =
  | { readonly kind: "news"; readonly words: string; readonly press: UpdatePress | null }
  | { readonly kind: "running"; readonly words: string }

const refresh = (token: string): UpdatePress => ({ label: "Refresh to install", icon: "refresh", act: "install", token })
const SWITCH_NOW: UpdatePress = { label: "Switch now", icon: "bolt", act: "switchNow" }
const RETRY: UpdatePress = { label: "Retry", icon: "refresh", act: "retry" }

const releaseName = (version: string): string => {
  const dash = version.indexOf("-")
  return dash === -1 ? version : version.slice(dash + 1)
}

const counted = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`

const waitedFor = (waiting: UpdateWaiting): string[] => [
  ...(waiting.conversations === 0 ? [] : [counted(waiting.conversations, "conversation", "conversations")]),
  ...(waiting.remote === 0 ? [] : [counted(waiting.remote, "remote operation", "remote operations")]),
  ...(waiting.deploy === null ? [] : [`${waiting.deploy} syncing`]),
]

const runningLineOf = (snapshot: UpdateSnapshot): UpdateLine => ({ kind: "running", words: `${releaseName(snapshot.currentVersion)} is running` })

const news = (words: string, press: UpdatePress | null): UpdateLine => ({ kind: "news", words, press })

export const updateLineOf = (snapshot: UpdateSnapshot): UpdateLine => {
  switch (snapshot.phase) {
    case "staged": {
      const name = releaseName(snapshot.version)
      const ready = snapshot.staged.untested ? `${name} ready, untested` : `${name} ready`
      return news(snapshot.message === undefined ? ready : `${ready}: ${snapshot.message}`, refresh(snapshot.token))
    }
    case "waiting": {
      const name = releaseName(snapshot.version)
      if (snapshot.waiting === undefined) return news(`${name} waits`, null)
      const reasons = waitedFor(snapshot.waiting)
      return news(reasons.length === 0 ? `${name} waits` : `${name} waits: ${reasons.join(", ")}`, SWITCH_NOW)
    }
    case "installing":
      return news(`Switching to ${releaseName(snapshot.version)}`, null)
    case "ready":
    case "failed":
      return news(snapshot.message, RETRY)
    case "incomplete":
      if (snapshot.message !== undefined) return news(snapshot.message, null)
      return runningLineOf(snapshot)
    case "unavailable":
    case "idle":
    case "checking":
    case "downloading":
    case "staging":
      return runningLineOf(snapshot)
  }
}

export const crashLineOf = (snapshot: UpdateSnapshot): UpdateLine | null =>
  snapshot.kept === undefined ? null : news(`${releaseName(snapshot.kept)} is kept: tend rollback`, null)
