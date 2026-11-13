import { useEffect, useRef, useState } from "react"

import { Banner } from "../../../kit/src/index"
import type { TendClientPort } from "../../../protocol/src/client"
import type { WireMachineOutOfReach } from "../../../protocol/src/machine-reach"
import type { AskNote, AskNotifierPort } from "../platform/ask-notifier"
import { shortMachine } from "../sessions/names"
import { clockTimeOf } from "./checks-off"

export const outOfReachSentence = (machine: WireMachineOutOfReach): string =>
  `${shortMachine(machine.machineId)} has been out of reach since ${clockTimeOf(machine.since)}: ${machine.cause}.`

const awayNote = (machine: WireMachineOutOfReach): AskNote => ({
  title: `${shortMachine(machine.machineId)} is out of reach`,
  body: outOfReachSentence(machine),
})

const backNote = (machineId: string): AskNote => ({
  title: `${shortMachine(machineId)} is back`,
  body: "Tend reaches it again.",
})

export function OutOfReachMarker({ machines, client, onRefuse }: {
  readonly machines: readonly WireMachineOutOfReach[]
  readonly client: Pick<TendClientPort, "redialMachines">
  readonly onRefuse: (error: unknown) => void
}) {
  const [busy, setBusy] = useState(false)
  const redial = client.redialMachines
  const tryAgain = () => {
    if (busy || redial === null) return
    setBusy(true)
    void redial().catch(onRefuse).finally(() => setBusy(false))
  }
  return machines.filter((machine) => machine.alerting).map((machine) => (
    <div key={machine.machineId} data-out-of-reach={machine.machineId}>
      <Banner
        title={new Date(machine.since).toLocaleString()}
        busy={busy}
        {...(redial === null ? {} : { action: { label: "Try again now", icon: "refresh", onPress: tryAgain } })}
      >
        {outOfReachSentence(machine)}
      </Banner>
    </div>
  ))
}

export function useOutOfReachNotes(machines: readonly WireMachineOutOfReach[] | null, notifier: AskNotifierPort): void {
  const alerted = useRef<ReadonlySet<string> | null>(null)
  useEffect(() => {
    if (machines === null) return
    const before = alerted.current
    const alerting = machines.filter((machine) => machine.alerting)
    const away = new Set(machines.map((machine) => machine.machineId))
    alerted.current = new Set([...alerting.map((machine) => machine.machineId), ...[...(before ?? [])].filter((id) => away.has(id))])
    if (before === null) return
    for (const machine of alerting) if (!before.has(machine.machineId)) void notifier.notify(awayNote(machine)).catch(() => {})
    for (const machineId of before) if (!away.has(machineId)) void notifier.notify(backNote(machineId)).catch(() => {})
  }, [machines, notifier])
}
