import { useEffect, useRef, useState } from "react"
import { Confirm, Plate, Press } from "../../../kit/src/index"
import type { UpdateSnapshot, UpdatesPort } from "../platform/updates"

const failureWords = (error: unknown): string => {
  if (error instanceof Error && error.message) return error.message
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") return error.message
  if (typeof error === "string" && error) return error
  return "Tend could not complete the update request. Check for updates again."
}

export function UpdateSettings({ port }: { readonly port: UpdatesPort }) {
  const [snapshot, setSnapshot] = useState<UpdateSnapshot>()
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState<string>()
  const [confirmation, setConfirmation] = useState<string>()
  const [connectionAttempt, setConnectionAttempt] = useState(0)
  const [connection, setConnection] = useState<"connecting" | "ready" | "failed">("connecting")
  const latest = useRef<UpdateSnapshot | undefined>(undefined)
  const alive = useRef(false)
  const operation = useRef<{ name: string } | undefined>(undefined)
  const installed = useRef<string | undefined>(undefined)
  const accept = (next: UpdateSnapshot) => {
    if (!alive.current || (latest.current !== undefined && next.revision <= latest.current.revision)) return
    latest.current = next
    setSnapshot(next)
    setConfirmation(token => next.phase === "ready" && next.token === token ? token : undefined)
  }
  useEffect(() => {
    alive.current = true
    let active = true
    let dispose: (() => void) | undefined
    setConnection("connecting")
    // Listen before reading; both results pass the same revision fence.
    void port.subscribe(next => { if (active) accept(next) }).then(release => {
      if (!active) { release(); return }
      dispose = release
      setConnection("ready")
      return port.read().then(next => { if (active) accept(next) }).catch(failure => {
        if (active) setError(failureWords(failure))
      })
    }).catch(failure => {
      if (active) { setConnection("failed"); setError(failureWords(failure)) }
    })
    return () => { active = false; alive.current = false; dispose?.() }
  }, [port, connectionAttempt])

  const run = (name: string, work: () => Promise<UpdateSnapshot>) => {
    if (connection !== "ready") return
    if (operation.current !== undefined && name !== "cancel") return
    const admitted = { name }
    operation.current = admitted
    setPending(name); setError(undefined)
    void Promise.resolve().then(work).then(accept, failure => {
      if (alive.current && operation.current === admitted) setError(failureWords(failure))
    }).finally(() => {
      if (operation.current === admitted) {
        operation.current = undefined
        if (alive.current) setPending(undefined)
      }
    })
  }
  const phase = snapshot?.phase
  const canCheck = phase === undefined || phase === "idle" || phase === "available" || phase === "failed"
  const confirm = () => {
    const token = confirmation
    if (token === undefined || installed.current === token || latest.current?.phase !== "ready" || latest.current.token !== token) return
    installed.current = token
    setConfirmation(undefined)
    run("install", () => port.install(token))
  }
  return <section aria-label="Updates" className="px-[10px] text-ui text-ink">
    <Plate label="Tend updates" />
    <p className="mb-3 text-muted">Current version <span className="font-mono text-ink">{snapshot?.currentVersion ?? "Loading…"}</span></p>
    {snapshot?.version === undefined ? null : <p className="mb-2">Tend {snapshot.version}</p>}
    {snapshot?.notes === undefined || phase === "incomplete" ? null : <p className="mb-3 whitespace-pre-wrap break-words text-muted">{snapshot.notes}</p>}
    {error === undefined ? null : <p role="alert" className="mb-3">{error}</p>}
    {snapshot?.message === undefined ? null : <p role={phase === "failed" || phase === "incomplete" ? "alert" : undefined} className="mb-3 whitespace-pre-wrap break-words text-muted">{snapshot.message}</p>}
    {phase === "unavailable" && snapshot?.message === undefined ? <p>Updates are unavailable for this build.</p> : null}
    {phase === "checking" || (snapshot === undefined && error === undefined) ? <p role="status">Checking update status…</p> : null}
    {phase === "downloading" ? <div role="status" className="mb-3">
      <p>{snapshot?.total === undefined ? `${(snapshot?.downloaded ?? 0).toLocaleString()} bytes downloaded` : `${(snapshot.downloaded ?? 0).toLocaleString()} of ${snapshot.total.toLocaleString()} bytes downloaded`}</p>
      {snapshot?.total === undefined || snapshot.total === 0 ? null : <progress aria-label="Update download" max={snapshot.total} value={snapshot.downloaded ?? 0} aria-valuemin={0} aria-valuemax={snapshot.total} aria-valuenow={snapshot.downloaded ?? 0} className="mt-2 w-full" />}
    </div> : null}
    {phase === "ready" ? <p className="mb-3">The update is verified and ready to install.</p> : null}
    {phase === "installing" ? <p role="status">Installing the update. Tend will restart when installation succeeds.</p> : null}
    <div className="mt-3 flex flex-wrap gap-2">
      {connection === "failed" ? <Press kind="quiet" onClick={() => { setConnection("connecting"); setError(undefined); setConnectionAttempt(attempt => attempt + 1) }}>Retry update connection</Press> : null}
      {connection === "ready" && canCheck ? <Press kind="quiet" disabled={pending !== undefined} onClick={() => run("check", () => port.check())}>Check for updates</Press> : null}
      {connection === "ready" && phase === "available" ? <Press disabled={pending !== undefined} onClick={() => { const token = latest.current?.token; if (token) run("download", () => port.download(token)) }}>Download</Press> : null}
      {connection === "ready" && phase === "downloading" ? <Press kind="quiet" disabled={pending === "cancel"} onClick={() => run("cancel", () => port.cancel())}>Cancel download</Press> : null}
      {connection === "ready" && phase === "ready" ? <Press disabled={pending !== undefined || installed.current === snapshot?.token} onClick={() => setConfirmation(snapshot?.token)}>Restart to update</Press> : null}
    </div>
    {confirmation === undefined ? null : <Confirm title="Restart Tend to update?" verb="Restart" onCancel={() => setConfirmation(undefined)} onConfirm={confirm}>Running agents will stop. Restart to install the update now?</Confirm>}
  </section>
}
