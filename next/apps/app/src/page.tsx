import { RotateCw } from "lucide-react"
import { useEffect, useState } from "react"

import type { Client } from "../../../packages/client/src/index"
import type { TendyId } from "../../../packages/protocol/src/index"
import type { Data } from "../../../packages/view/src/index"
import { Talk } from "./talk"
import { Tendies } from "./tendies"
import type { Every } from "./transcript"

type Daemon = { readonly kind: "connecting" } | { readonly kind: "ready"; readonly data: Data } | { readonly kind: "down"; readonly why: string }

const useDaemon = (client: Client, attempt: number): Daemon => {
  const [daemon, setDaemon] = useState<Daemon>({ kind: "connecting" })
  useEffect(() => {
    const stop = new AbortController()
    setDaemon({ kind: "connecting" })
    client
      .data(stop.signal, (data) => setDaemon({ kind: "ready", data }))
      .then(
        () => undefined,
        (error: unknown) => {
          if (!stop.signal.aborted) setDaemon({ kind: "down", why: error instanceof Error ? error.message : String(error) })
        },
      )
    return () => stop.abort()
  }, [client, attempt])
  return daemon
}

export type PageProps = { readonly client: Client; readonly every: Every }

export function Page({ client, every }: PageProps) {
  const [attempt, setAttempt] = useState(0)
  const [picked, setPicked] = useState<TendyId | null>(null)
  const daemon = useDaemon(client, attempt)
  if (daemon.kind === "connecting")
    return (
      <div data-garden-shell className="flex h-screen items-center justify-center bg-paper">
        <p role="status" className="m-0 text-ui text-muted">
          Reaching the daemon…
        </p>
      </div>
    )
  if (daemon.kind === "down")
    return (
      <div data-garden-shell className="flex h-screen flex-col items-center justify-center gap-3 bg-paper">
        <h1 className="m-0 text-pane-title font-semibold text-ink">The daemon is not reachable</h1>
        <p role="alert" className="m-0 text-ui text-muted">
          {daemon.why}
        </p>
        <button
          type="button"
          onClick={() => setAttempt((count) => count + 1)}
          className="flex h-8 items-center gap-[6px] rounded-press bg-control px-3 text-ui font-medium text-control-ink hover:bg-control-hover"
        >
          <RotateCw aria-hidden="true" size={15} strokeWidth={2} />
          Try again
        </button>
      </div>
    )
  const tendy = daemon.data.tendies.find((one) => one.id === picked) ?? null
  return (
    <div data-garden-shell className="flex h-screen bg-paper text-ink">
      <Tendies client={client} data={daemon.data} picked={tendy === null ? null : tendy.id} onPick={setPicked} />
      <Talk client={client} data={daemon.data} tendy={tendy} every={every} />
    </div>
  )
}
