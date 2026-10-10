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

export interface UpdateSnapshot {
  readonly revision: number
  readonly phase: UpdatePhase
  readonly currentVersion: string
  readonly version?: string
  readonly token?: string
  readonly downloaded?: number
  readonly total?: number
  readonly message?: string
  readonly notes?: string
  readonly staged?: StagedBuild
  readonly waiting?: UpdateWaiting
  readonly kept?: string
}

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
  | { readonly label: "Refresh to install"; readonly icon: IconName; readonly act: "install" }
  | { readonly label: "Switch now"; readonly icon: IconName; readonly act: "switchNow" }
  | { readonly label: "Retry"; readonly icon: IconName; readonly act: "retry" }

export interface UpdateStatus {
  readonly words: string
  readonly press: UpdatePress | null
}

export type DaemonStanding = "running" | "crashed"

const REFRESH: UpdatePress = { label: "Refresh to install", icon: "refresh", act: "install" }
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

export const updateStatusOf = (snapshot: UpdateSnapshot, daemon: DaemonStanding): UpdateStatus | null => {
  if (daemon === "crashed") return snapshot.kept === undefined ? null : { words: `${releaseName(snapshot.kept)} is kept: tend rollback`, press: null }
  const name = snapshot.version === undefined ? undefined : releaseName(snapshot.version)
  switch (snapshot.phase) {
    case "staged": {
      if (name === undefined) return null
      const ready = snapshot.staged?.untested === true ? `${name} ready, untested` : `${name} ready`
      return { words: snapshot.message === undefined ? ready : `${ready}: ${snapshot.message}`, press: REFRESH }
    }
    case "waiting": {
      if (name === undefined) return null
      if (snapshot.waiting === undefined) return { words: `${name} waits`, press: null }
      const reasons = waitedFor(snapshot.waiting)
      return { words: reasons.length === 0 ? `${name} waits` : `${name} waits: ${reasons.join(", ")}`, press: SWITCH_NOW }
    }
    case "installing":
      return name === undefined ? null : { words: `Switching to ${name}`, press: null }
    case "ready":
    case "failed":
      return snapshot.message === undefined ? null : { words: snapshot.message, press: RETRY }
    case "incomplete":
      return snapshot.message === undefined ? null : { words: snapshot.message, press: null }
    case "unavailable":
    case "idle":
    case "checking":
    case "downloading":
    case "staging":
      return null
  }
}

export const updateLineOf = (snapshot: UpdateSnapshot): string =>
  updateStatusOf(snapshot, "running")?.words ?? `${releaseName(snapshot.currentVersion)} is running`
