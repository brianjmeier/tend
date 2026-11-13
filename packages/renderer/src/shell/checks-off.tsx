import { useState } from "react"

import { Banner, cx, Press, StateDot } from "../../../kit/src/index"
import type { TendBoardMachinePin, TendBoardStation, TendClientPort } from "../../../protocol/src/client"
import { shortMachine } from "../sessions/names"

export type CheckerStanding = {
  readonly stationId: string
  readonly title: string
  readonly machine: string | undefined
  readonly offSince: string | null
}

export const checkersOf = (stations: readonly TendBoardStation[], pins: readonly TendBoardMachinePin[]): readonly CheckerStanding[] =>
  stations.flatMap((station) => station.checker === undefined ? [] : [{
    stationId: station.id,
    title: station.title,
    machine: pins.find((pin) => pin.stationId === station.id)?.pinned,
    offSince: station.checker.offSince,
  }])

export const clockTimeOf = (at: string): string => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })

export const offSinceWords = (offSince: string): string => `Off since ${clockTimeOf(offSince)}`

export const checksOffSentence = (checker: CheckerStanding & { readonly offSince: string }): string =>
  `${checker.title} is off${checker.machine === undefined ? "" : ` on ${shortMachine(checker.machine)}`} since ${clockTimeOf(checker.offSince)}: agents' calls there run without a check.`

export const turnOffLabel = (title: string): string => `Turn ${title} off`
export const turnOnLabel = (title: string): string => `Turn ${title} back on`

export function useChecksSwitch(client: Pick<TendClientPort, "switchChecks">, onRefuse: (error: unknown) => void) {
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set())
  const flip = (stationId: string, checks: "on" | "off") => {
    if (busy.has(stationId)) return
    setBusy((held) => new Set(held).add(stationId))
    void client.switchChecks(stationId, checks).catch(onRefuse).finally(() => {
      setBusy((held) => {
        const next = new Set(held)
        next.delete(stationId)
        return next
      })
    })
  }
  return { busy, flip }
}

export function ChecksOffMarker({ stations, pins, client, onRefuse }: {
  readonly stations: readonly TendBoardStation[]
  readonly pins: readonly TendBoardMachinePin[]
  readonly client: Pick<TendClientPort, "switchChecks">
  readonly onRefuse: (error: unknown) => void
}) {
  const { busy, flip } = useChecksSwitch(client, onRefuse)
  const off = checkersOf(stations, pins).flatMap((checker) => checker.offSince === null ? [] : [{ ...checker, offSince: checker.offSince }])
  return off.map((checker) => (
    <div key={checker.stationId} data-checks-off={checker.stationId}>
      <Banner
        title={new Date(checker.offSince).toLocaleString()}
        busy={busy.has(checker.stationId)}
        action={{ label: turnOnLabel(checker.title), icon: "check", onPress: () => flip(checker.stationId, "on") }}
      >
        {checksOffSentence(checker)}
      </Banner>
    </div>
  ))
}

export function ChecksOffRow({ offSince, phone }: { readonly offSince: string; readonly phone: boolean }) {
  return (
    <div
      role="status"
      data-checks-off-row=""
      title={new Date(offSince).toLocaleString()}
      className={cx("flex items-center gap-2 rounded-press text-muted", phone ? "h-11 pl-7 pr-4 text-[15px]" : "h-7 pl-[26px] pr-2 text-ui")}
    >
      <StateDot state="broken" size={6} />
      <span className="flex-1 truncate">{offSinceWords(offSince)}</span>
    </div>
  )
}

export function ChecksSettings({ stations, pins, client, onRefuse, phone }: {
  readonly stations: readonly TendBoardStation[]
  readonly pins: readonly TendBoardMachinePin[]
  readonly client: Pick<TendClientPort, "switchChecks">
  readonly onRefuse: (error: unknown) => void
  readonly phone: boolean
}) {
  const { busy, flip } = useChecksSwitch(client, onRefuse)
  const checkers = checkersOf(stations, pins)
  if (checkers.length === 0) return null
  return (
    <section aria-label="Checks" className={cx("flex flex-col", phone ? "px-4 py-2" : "px-[10px] py-1")}>
      {checkers.map((checker) => (
        <div key={checker.stationId} data-checks-setting={checker.stationId} className={cx("flex items-center gap-3 border-b border-line text-ink", phone ? "min-h-11 py-1 text-[15px]" : "min-h-[34px] py-1 text-ui")}>
          <StateDot state={checker.offSince === null ? "settled" : "broken"} size={6} />
          <span className="min-w-0 flex-1 truncate">
            {checker.title}
            {checker.machine === undefined ? null : <span className="ml-2 font-mono text-fact text-faint">{shortMachine(checker.machine)}</span>}
          </span>
          <span className="text-meta text-muted">{checker.offSince === null ? "Checking every call" : offSinceWords(checker.offSince)}</span>
          <Press
            kind="quiet"
            size={phone ? "touch" : "sm"}
            busy={busy.has(checker.stationId)}
            onClick={() => flip(checker.stationId, checker.offSince === null ? "off" : "on")}
          >
            {checker.offSince === null ? turnOffLabel(checker.title) : turnOnLabel(checker.title)}
          </Press>
        </div>
      ))}
    </section>
  )
}
