import type { ReactElement } from "react"

import type { Timers } from "../kit/timers"

export type StartPorts = {
  readonly clock: Timers
  readonly limitMs: number
  readonly said: (line: string, error: Error) => void
  readonly draw: (page: ReactElement) => void
}

export const startDrawn = <R,>(_ports: StartPorts, _reads: () => Promise<R>, _app: (ready: R) => ReactElement): void => undefined
