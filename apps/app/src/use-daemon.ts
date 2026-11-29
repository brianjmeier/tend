import { useCallback, useEffect, useRef, useState } from "react"

import { OlderPage, type Client } from "../../../packages/client/src/index"
import type { Data } from "../../../packages/view/src/index"
import { thrownWords, type Clock } from "../../../packages/world/src/index"

export type Daemon =
  | { readonly kind: "connecting" }
  | { readonly kind: "ready"; readonly data: Data }
  | { readonly kind: "down"; readonly why: string }
  | { readonly kind: "lost"; readonly data: Data; readonly since: number }
  | { readonly kind: "older"; readonly data: Data | null }

const REDIAL_MS: readonly number[] = [1_000, 2_000, 3_000]

const redialAfter = (missed: number): number => REDIAL_MS[Math.min(missed, REDIAL_MS.length - 1)]!

const ENDED = "the daemon ended the data stream"

const lostFrom = (was: Daemon, why: string, at: number): Daemon => {
  if (was.kind === "ready") return { kind: "lost", data: was.data, since: at }
  if (was.kind === "lost") return was
  return { kind: "down", why }
}

export const dataOf = (daemon: Daemon): Data | null => (daemon.kind === "ready" || daemon.kind === "lost" || daemon.kind === "older" ? daemon.data : null)

export type Dialing = { readonly daemon: Daemon; readonly redial: () => void }

export const useDaemon = (client: Client, clock: Clock): Dialing => {
  const [daemon, setDaemon] = useState<Daemon>({ kind: "connecting" })
  const [dial, setDial] = useState(0)
  const missed = useRef(0)
  const redial = useCallback(() => setDial((count) => count + 1), [])
  useEffect(() => {
    const stop = new AbortController()
    let waiting: unknown = null
    const over = (why: string): void => {
      if (stop.signal.aborted) return
      const at = clock.now()
      setDaemon((was) => lostFrom(was, why, at))
      waiting = clock.setTimeout(redial, redialAfter(missed.current))
      missed.current += 1
    }
    const older = (): void => {
      if (!stop.signal.aborted) setDaemon((was) => ({ kind: "older", data: dataOf(was) }))
    }
    client
      .data(stop.signal, (data) => {
        missed.current = 0
        setDaemon({ kind: "ready", data })
      })
      .then(
        () => over(ENDED),
        (error: unknown) => (error instanceof OlderPage ? older() : over(thrownWords(error))),
      )
    return () => {
      stop.abort()
      if (waiting !== null) clock.clearTimeout(waiting)
    }
  }, [client, clock, dial, redial])
  return { daemon, redial }
}
