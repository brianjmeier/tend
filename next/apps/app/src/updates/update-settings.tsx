import { useEffect, useRef, useState, type ReactNode } from "react"

import type { Clock } from "../../../../packages/world/src/index"
import { StandingBanner } from "../kit/banner"
import { Icon } from "../kit/icons"
import { EmptyState, pressClass } from "../kit/primitives"
import { buildStandingOf, buildsWords, keptLineOf, progressOf, updateLineOf, type Builds, type BuildStanding, type UpdateLine, type UpdatePress, type UpdateSnapshot, type UpdatesPort } from "./updates"

export type DaemonStanding = "up" | "down"

const failureWords = (error: unknown): string => {
  if (error instanceof Error && error.message !== "") return error.message
  if (typeof error === "string" && error !== "") return error
  return "Tend Gardens could not complete the update request."
}

type Followed = { readonly snapshot: UpdateSnapshot | null; readonly failure: string | null; readonly accept: (next: UpdateSnapshot) => void; readonly fail: (error: unknown) => void }

const useUpdateSnapshot = (port: UpdatesPort): Followed => {
  const [snapshot, setSnapshot] = useState<UpdateSnapshot | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const latest = useRef<UpdateSnapshot | null>(null)
  const alive = useRef(false)
  const accept = (next: UpdateSnapshot): void => {
    if (!alive.current || (latest.current !== null && next.revision <= latest.current.revision)) return
    latest.current = next
    setSnapshot(next)
    setFailure(null)
  }
  const fail = (error: unknown): void => {
    if (alive.current) setFailure(failureWords(error))
  }
  useEffect(() => {
    alive.current = true
    let active = true
    let dispose: (() => void) | null = null
    void port
      .subscribe((next) => {
        if (active) accept(next)
      })
      .then((release) => {
        if (!active) return release()
        dispose = release
        return port.state().then((next) => {
          if (active) accept(next)
        })
      })
      .catch((error: unknown) => {
        if (active) fail(error)
      })
    return () => {
      active = false
      alive.current = false
      if (dispose !== null) dispose()
    }
  }, [port])
  return { snapshot, failure, accept, fail }
}

const workOf = (port: UpdatesPort, press: UpdatePress): Promise<UpdateSnapshot> => {
  switch (press.act) {
    case "install":
      return port.install(press.token)
    case "switchNow":
      return port.switchNow()
    case "retry":
      return port.retry()
  }
}

function UpdatePressButton({ port, press, accept, fail }: { readonly port: UpdatesPort; readonly press: UpdatePress; readonly accept: (next: UpdateSnapshot) => void; readonly fail: (error: unknown) => void }) {
  const [pending, setPending] = useState(false)
  const run = (): void => {
    if (pending) return
    setPending(true)
    void workOf(port, press)
      .then(accept, fail)
      .finally(() => setPending(false))
  }
  return (
    <button type="button" className={pressClass("quiet")} aria-busy={pending} disabled={pending} onClick={run}>
      <Icon name={press.icon} size={14} />
      {press.label}
    </button>
  )
}

const slotLineOf = (snapshot: UpdateSnapshot | null, daemon: DaemonStanding): UpdateLine | null => {
  if (snapshot === null) return null
  return daemon === "down" ? keptLineOf(snapshot) : updateLineOf(snapshot)
}

export function UpdateSlot({ port, daemon }: { readonly port: UpdatesPort; readonly daemon: DaemonStanding }) {
  const { snapshot, failure, accept, fail } = useUpdateSnapshot(port)
  const line = slotLineOf(snapshot, daemon)
  const shown = line !== null && line.kind === "news" ? line : null
  if (shown === null && failure === null) return null
  return (
    <div role="status" aria-label="Update" data-update-slot="" className="flex min-h-8 flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-paper-deep px-3 py-1 text-ui text-ink">
      {shown === null ? null : <span className="min-w-0 break-words">{shown.words}</span>}
      {shown === null || shown.press === null ? null : <UpdatePressButton port={port} press={shown.press} accept={accept} fail={fail} />}
      {failure === null ? null : (
        <span role="alert" className="min-w-0 break-words text-muted">
          {failure}
        </span>
      )}
    </div>
  )
}

export function UpdateSettings({ port }: { readonly port: UpdatesPort }) {
  const { snapshot, failure, accept, fail } = useUpdateSnapshot(port)
  const line = snapshot === null ? null : updateLineOf(snapshot)
  const kept = snapshot === null ? null : keptLineOf(snapshot)
  const progress = snapshot === null ? null : progressOf(snapshot)
  return (
    <section aria-label="Updates" className="px-[10px] text-ui text-ink">
      <div data-update-row="" className="flex min-h-[34px] flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-1">
        <span className="font-mono text-fact text-muted">{snapshot === null ? "…" : (snapshot.staged?.buildId ?? snapshot.currentVersion)}</span>
        <span className="min-w-0 flex-1 break-words">
          {line === null ? "" : line.words}
          {progress === null ? null : <span className="block text-muted">{progress}</span>}
        </span>
        {line === null || line.kind !== "news" || line.press === null ? null : <UpdatePressButton port={port} press={line.press} accept={accept} fail={fail} />}
      </div>
      {kept === null || snapshot === null || snapshot.kept === null ? null : (
        <div data-update-kept="" className="flex min-h-[34px] flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-1">
          <span className="font-mono text-fact text-muted">{snapshot.kept}</span>
          <span className="min-w-0 flex-1 break-words">{kept.words}</span>
        </div>
      )}
      {failure === null ? null : (
        <p role="alert" className="my-2 break-words">
          {failure}
        </p>
      )}
    </section>
  )
}

export const BUILDS_EVERY_MS = 2_000

const useBuildStanding = (builds: () => Promise<Builds>, clock: Clock): BuildStanding => {
  const [standing, setStanding] = useState<BuildStanding>({ kind: "settling" })
  useEffect(() => {
    const started = clock.monotonic()
    let active = true
    let waiting: unknown = null
    const ask = (): void => {
      void builds().then(
        (answer) => {
          if (!active) return
          const next = buildStandingOf(answer, clock.monotonic() - started)
          setStanding(next)
          if (next.kind !== "same") waiting = clock.setTimeout(ask, BUILDS_EVERY_MS)
        },
        () => {
          if (active) waiting = clock.setTimeout(ask, BUILDS_EVERY_MS)
        },
      )
    }
    ask()
    return () => {
      active = false
      if (waiting !== null) clock.clearTimeout(waiting)
    }
  }, [builds, clock])
  return standing
}

export function BuildsGate({ builds, clock, children }: { readonly builds: () => Promise<Builds>; readonly clock: Clock; readonly children: ReactNode }) {
  const standing = useBuildStanding(builds, clock)
  if (standing.kind !== "differ") return children
  return (
    <div className="flex h-dvh flex-col bg-paper text-ink" data-app="" data-builds-differ="">
      <StandingBanner tone="lost" busy={false} title={null} press={null}>
        {buildsWords(standing.window, standing.daemon)}
      </StandingBanner>
      <div className="flex flex-1 items-center justify-center">
        <EmptyState icon="leaf">The garden opens once this app and the daemon run the same build.</EmptyState>
      </div>
    </div>
  )
}
