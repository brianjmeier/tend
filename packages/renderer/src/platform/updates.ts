export type UpdatePhase = "unavailable" | "idle" | "checking" | "available" | "downloading" | "ready" | "installing" | "failed" | "incomplete"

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
}

export interface UpdatesPort {
  read(): Promise<UpdateSnapshot>
  check(): Promise<UpdateSnapshot>
  download(token: string): Promise<UpdateSnapshot>
  install(token: string): Promise<UpdateSnapshot>
  cancel(): Promise<UpdateSnapshot>
  subscribe(listener: (snapshot: UpdateSnapshot) => void): Promise<() => void>
}

let installed: UpdatesPort | undefined
export const installUpdatesPort = (port?: UpdatesPort): void => { installed = port }
export const getUpdatesPort = (): UpdatesPort | undefined => installed
