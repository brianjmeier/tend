import { useEffect, useState, type ReactElement } from "react"

import { thrownWords } from "../../../../packages/world/src/index"
import { AT_ROOT, Guard, ROOT_FRAME, troublesOf, TroublesIn } from "../descriptions/could-not-draw"
import { Icon } from "../kit/icons"
import { Loader } from "../kit/loader"
import { Press } from "../kit/primitives"
import { TimersContext, type Timers } from "../kit/timers"

export type StartPorts = {
  readonly clock: Timers
  readonly limitMs: number
  readonly said: (line: string, error: Error) => void
  readonly draw: (page: ReactElement) => void
}

export const START_LIMIT_MS = 15_000

type Reached<R> = { readonly kind: "reaching" } | { readonly kind: "failed"; readonly words: string } | { readonly kind: "ready"; readonly ready: R }

const REACHING: Reached<never> = { kind: "reaching" }

const lateWords = (limitMs: number): string => `Tend on this machine has not answered in ${Math.round(limitMs / 1000)} seconds`

const refusedWords = (error: unknown): string => `Tend on this machine could not start the window: ${thrownWords(error)}`

const notReady = <R,>(was: Reached<R>, next: Reached<R>): Reached<R> => (was.kind === "ready" ? was : next)

const begun = <R,>(reads: (signal: AbortSignal) => Promise<R>): Promise<R> => {
  const attempt = reads(new AbortController().signal)
  attempt.catch(() => undefined)
  return attempt
}

function Starting<R>({ first, reads, limitMs, clock, app }: { readonly first: Promise<R>; readonly reads: (signal: AbortSignal) => Promise<R>; readonly limitMs: number; readonly clock: Timers; readonly app: (ready: R) => ReactElement }) {
  const [attempt, setAttempt] = useState(() => first)
  const [reached, setReached] = useState<Reached<R>>(REACHING)
  useEffect(() => {
    let current = true
    attempt.then(
      (ready) => setReached({ kind: "ready", ready }),
      (error: unknown) => {
        if (current) setReached((was) => notReady(was, { kind: "failed", words: refusedWords(error) }))
      },
    )
    const timer = clock.setTimeout(() => setReached((was) => (was.kind === "reaching" ? { kind: "failed", words: lateWords(limitMs) } : was)), limitMs)
    return () => {
      current = false
      clock.clearTimeout(timer)
    }
  }, [attempt, clock, limitMs])
  if (reached.kind === "ready") return app(reached.ready)
  if (reached.kind === "reaching")
    return (
      <div data-first-paint="reaching" className={ROOT_FRAME}>
        <p className="flex items-center gap-2 text-body text-muted">
          <Loader />
          Reaching Tend on this machine
        </p>
      </div>
    )
  const again = (): void => {
    setReached(REACHING)
    setAttempt(begun(reads))
  }
  return (
    <div data-first-paint="failed" className={`${ROOT_FRAME} gap-3`}>
      <p role="alert" className="flex max-w-[60ch] items-start gap-2 text-body text-red [overflow-wrap:anywhere]">
        <span className="mt-[3px] flex-none">
          <Icon name="x" size={14} />
        </span>
        {reached.words}
      </p>
      <span className="touch:[&>button]:min-h-11">
        <Press kind="quiet" icon="retry" onClick={again}>
          Try again
        </Press>
      </span>
    </div>
  )
}

export const startDrawn = <R,>(ports: StartPorts, reads: (signal: AbortSignal) => Promise<R>, app: (ready: R) => ReactElement): void => {
  const first = begun(reads)
  ports.draw(
    <TimersContext.Provider value={ports.clock}>
      <TroublesIn value={troublesOf(ports.said)}>
        <Guard name="Tend" given={[]} failing={AT_ROOT}>
          <Starting first={first} reads={reads} limitMs={ports.limitMs} clock={ports.clock} app={app} />
        </Guard>
      </TroublesIn>
    </TimersContext.Provider>,
  )
}
