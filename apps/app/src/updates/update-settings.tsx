import { needsSdkReview } from "../../../../packages/protocol/src/toolkit-help"
import { hereMachineOf } from "../../../../packages/view/src/machines"
import { useLive } from "../descriptions/live"
import { AskHome } from "../settings/ask-home"
import { useState, type ReactNode } from "react"

import type { Clock } from "../../../../packages/world/src/index"
import { STANDING_LOOK, StandingBanner } from "../kit/banner"
import { cx, Icon } from "../kit/icons"
import { EmptyState, pressClass, type PressKind } from "../kit/primitives"
import { Status } from "../kit/status"
import { ROW } from "../settings/row"
import { RowLabel, subLine } from "../settings/row-label"
import { buildsShown, keptLineOf, progressOf, updateLineOf, updateStatusOf, versionWordsOf, type Builds, type UpdateLine, type UpdatePress, type UpdateSnapshot, type UpdatesPort } from "./updates"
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

function UpdatePressButton({ look, port, press, accept, fail }: { readonly look: PressKind; readonly port: UpdatesPort; readonly press: UpdatePress; readonly accept: (next: UpdateSnapshot) => void; readonly fail: (error: unknown) => void }) {
  const [pending, setPending] = useState(false)
  const run = (): void => {
    if (pending) return
    setPending(true)
    void workOf(port, press)
      .then(accept, fail)
      .finally(() => setPending(false))
  }
  return (
    <button type="button" className={pressClass(look)} aria-busy={pending} disabled={pending} onClick={run}>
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
    <div role="status" aria-label="Update" data-update-slot="" className={cx(STANDING_LOOK, "flex min-h-8 flex-none flex-wrap items-center gap-x-3 gap-y-1 py-1")}>
      {shown === null ? null : <span className="min-w-0 break-words">{shown.words}</span>}
      {shown === null || shown.press === null ? null : <UpdatePressButton look="quiet" port={port} press={shown.press} accept={accept} fail={fail} />}
      {failure === null ? null : (
        <span role="alert" className="min-w-0 break-words text-muted">
          {failure}
        </span>
      )}
    </div>
  )
}

const newsOf = (line: UpdateLine | null): string | null => (line === null || line.kind === "running" ? null : line.words)

function SdkHelp() {
  const { data } = useLive()
  const machine = hereMachineOf(data)
  if (machine === null) return null
  return <AskHome machine={machine} topic={{ kind: "upgrade", name: "", source: "", reason: "" }} />
}

export function UpdateSettings({ port, machines }: { readonly port: UpdatesPort; readonly machines: string | null }) {
  const { snapshot, failure, accept, fail } = useUpdateSnapshot(port)
  const line = snapshot === null ? null : updateLineOf(snapshot)
  const kept = snapshot === null ? null : keptLineOf(snapshot)
  const progress = snapshot === null ? null : progressOf(snapshot)
  return (
    <section aria-label="Updates" className="text-ui text-ink">
      <div data-update-row="" className={cx(ROW, "flex-wrap")}>
        <RowLabel label={snapshot === null ? "…" : versionWordsOf(snapshot)} sub={subLine([newsOf(line), progress, machines])} />
        {snapshot === null ? null : <Status tone={updateStatusOf(snapshot).tone} words={updateStatusOf(snapshot).words} />}
        {snapshot?.phase === "failed" && needsSdkReview(snapshot.message) ? <SdkHelp /> : null}
        {line === null || line.kind !== "news" || line.press === null ? null : <UpdatePressButton look="primary" port={port} press={line.press} accept={accept} fail={fail} />}
      </div>
      {kept === null || snapshot === null || snapshot.kept === null ? null : (
        <div data-update-kept="" className="flex min-h-[44px] flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-2 row-inset">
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
