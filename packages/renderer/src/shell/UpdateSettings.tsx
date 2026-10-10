import { useEffect, useRef, useState } from "react"
import { Press } from "../../../kit/src/index"
import { crashLineOf, updateLineOf, type UpdateLine, type UpdatePress, type UpdateSnapshot, type UpdatesPort } from "../platform/updates"

export type DaemonStanding = "connected" | "crashed" | "away"

const failureWords = (error: unknown): string => {
  if (error instanceof Error && error.message) return error.message
  if (typeof error === "string" && error) return error
  return "Tend could not complete the update request."
}

function useUpdateSnapshot(port: UpdatesPort): { readonly snapshot: UpdateSnapshot | undefined; readonly failure: string | undefined; readonly accept: (next: UpdateSnapshot) => void; readonly fail: (error: unknown) => void } {
  const [snapshot, setSnapshot] = useState<UpdateSnapshot>()
  const [failure, setFailure] = useState<string>()
  const latest = useRef<UpdateSnapshot | undefined>(undefined)
  const alive = useRef(false)
  const accept = (next: UpdateSnapshot) => {
    if (!alive.current || (latest.current !== undefined && next.revision <= latest.current.revision)) return
    latest.current = next
    setSnapshot(next)
    setFailure(undefined)
  }
  const fail = (error: unknown) => { if (alive.current) setFailure(failureWords(error)) }
  useEffect(() => {
    alive.current = true
    let active = true
    let dispose: (() => void) | undefined
    void port.subscribe(next => { if (active) accept(next) }).then(release => {
      if (!active) { release(); return }
      dispose = release
      return port.state().then(next => { if (active) accept(next) })
    }).catch(error => { if (active) fail(error) })
    return () => { active = false; alive.current = false; dispose?.() }
  }, [port])
  return { snapshot, failure, accept, fail }
}

const workOf = (port: UpdatesPort, press: UpdatePress): Promise<UpdateSnapshot> => {
  switch (press.act) {
    case "install": return port.install(press.token)
    case "switchNow": return port.switchNow()
    case "retry": return port.retry()
  }
}

function UpdatePressButton({ port, press, accept, fail }: {
  readonly port: UpdatesPort
  readonly press: UpdatePress
  readonly accept: (next: UpdateSnapshot) => void
  readonly fail: (error: unknown) => void
}) {
  const [pending, setPending] = useState(false)
  const run = () => {
    if (pending) return
    setPending(true)
    void workOf(port, press).then(accept, fail).finally(() => setPending(false))
  }
  return <Press kind="quiet" size="sm" icon={press.icon} busy={pending} disabled={pending} onClick={run}>{press.label}</Press>
}

const slotLineOf = (snapshot: UpdateSnapshot | undefined, daemon: DaemonStanding): UpdateLine | null => {
  if (snapshot === undefined) return null
  return daemon === "crashed" ? crashLineOf(snapshot) : updateLineOf(snapshot)
}

export function UpdateSlot({ port, daemon }: { readonly port: UpdatesPort; readonly daemon: DaemonStanding }) {
  const { snapshot, failure, accept, fail } = useUpdateSnapshot(port)
  const line = slotLineOf(snapshot, daemon)
  const published = daemon === "connected" ? line?.words : undefined
  useEffect(() => {
    if (published === undefined) return
    void port.publish(published).catch((error: unknown) => console.error("[tend] the update line did not reach the daemon:", error))
  }, [port, published])
  const shown = line?.kind === "news" ? line : null
  if (shown === null && failure === undefined) return null
  return (
    <div role="status" aria-label="Update" data-update-slot="" className="flex min-h-8 flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-3 py-1 font-mono text-fact text-ink">
      {shown === null ? null : <span className="min-w-0 break-words">{shown.words}</span>}
      {shown === null || shown.press === null ? null : <UpdatePressButton port={port} press={shown.press} accept={accept} fail={fail} />}
      {failure === undefined ? null : <span role="alert" className="min-w-0 break-words text-muted">{failure}</span>}
    </div>
  )
}

export function UpdateSettings({ port }: { readonly port: UpdatesPort }) {
  const { snapshot, failure, accept, fail } = useUpdateSnapshot(port)
  const line = snapshot === undefined ? null : updateLineOf(snapshot)
  return (
    <section aria-label="Updates" className="px-[10px] text-ui text-ink">
      <div data-update-row="" className="flex min-h-[34px] flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-1">
        <span className="font-mono text-fact text-muted">{snapshot === undefined ? "…" : snapshot.staged?.buildId ?? snapshot.currentVersion}</span>
        <span className="min-w-0 flex-1 break-words">{line === null ? "" : line.words}</span>
        {line?.kind !== "news" || line.press === null ? null : <UpdatePressButton port={port} press={line.press} accept={accept} fail={fail} />}
      </div>
      {failure === undefined ? null : <p role="alert" className="my-2 break-words">{failure}</p>}
    </section>
  )
}
