import { useState, type ReactNode } from "react"

import type { Clock } from "../../../../packages/world/src/index"
import { StandingBanner } from "../kit/banner"
import { Icon } from "../kit/icons"
import { EmptyState, pressClass } from "../kit/primitives"
import { WRITES_AT_ONCE, type AsksFirst } from "../settings/readers"
import { buildsShown, keptLineOf, progressOf, updateLineOf, type Builds, type UpdateLine, type UpdatePress, type UpdateSnapshot, type UpdatesPort } from "./updates"
import { useBuildStanding } from "./use-build-standing"
import { useUpdateSnapshot } from "./use-update-snapshot"

export { BUILDS_EVERY_MS } from "./use-build-standing"

export type DaemonStanding = "up" | "down"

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

const ASKED: Readonly<Record<UpdatePress["act"], string>> = { install: "Install the new build of Tend?", switchNow: "Switch Tend to the new build now?", retry: "Retry the update of Tend?" }

const EVERY_GARDEN_RESTARTS = "Tend restarts for every garden on this machine"

function UpdatePressButton({ port, press, accept, fail, asks }: { readonly port: UpdatesPort; readonly press: UpdatePress; readonly accept: (next: UpdateSnapshot) => void; readonly fail: (error: unknown) => void; readonly asks: AsksFirst }) {
  const [pending, setPending] = useState(false)
  const run = async (): Promise<void> => {
    if (pending) return
    setPending(true)
    if (await asks(async () => ({ title: ASKED[press.act], why: EVERY_GARDEN_RESTARTS }))) await workOf(port, press).then(accept, fail)
    setPending(false)
  }
  return (
    <button type="button" className={pressClass("quiet")} aria-busy={pending} disabled={pending} onClick={() => void run()}>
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
      {shown === null || shown.press === null ? null : <UpdatePressButton port={port} press={shown.press} accept={accept} fail={fail} asks={WRITES_AT_ONCE} />}
      {failure === null ? null : (
        <span role="alert" className="min-w-0 break-words text-muted">
          {failure}
        </span>
      )}
    </div>
  )
}

export function UpdateSettings({ port, asks }: { readonly port: UpdatesPort; readonly asks: AsksFirst }) {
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
        {line === null || line.kind !== "news" || line.press === null ? null : <UpdatePressButton port={port} press={line.press} accept={accept} fail={fail} asks={asks} />}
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

export function BuildsGate({ builds, restart, clock, again, children }: { readonly builds: () => Promise<Builds>; readonly restart: () => Promise<void>; readonly clock: Clock; readonly again: number; readonly children: ReactNode }) {
  const standing = useBuildStanding(builds, clock, again)
  const [refused, setRefused] = useState<string | null>(null)
  if (standing.kind !== "differ") return children
  const shown = buildsShown(standing.window, standing.daemon)
  const restarting = (): void => {
    setRefused(null)
    void restart().catch((error: unknown) => setRefused(`The window could not restart: ${error instanceof Error ? error.message : String(error)}.`))
  }
  return (
    <div className="flex h-full flex-col bg-paper text-ink" data-app="" data-builds-differ="">
      <StandingBanner tone="lost" busy={false} title={null} presses={shown.restarts ? [{ label: "Restart", icon: "retry", onPress: restarting }] : []}>
        {refused === null ? shown.words : `${shown.words} ${refused}`}
      </StandingBanner>
      <div className="flex flex-1 items-center justify-center">
        <EmptyState icon="sprout">The garden opens once this app and the daemon run the same build.</EmptyState>
      </div>
    </div>
  )
}
