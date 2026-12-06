import { MachinesSection } from "../../../../../../packages/kit/src/parts/machinessection/machinessection"
import { daemonFactsOf } from "../../../settings/daemon-row"
import { useLive } from "../../live"
import { usePresses } from "../../presses"
import { drawn } from "../drawing"
import { MachinesSection as Machines } from "../settings/machines"
import { InSettings, type Opened } from "../settings/opened"
import { SettingsSection } from "../settingspage/settingspage"

const HEALTH_OPENED = { kind: "open", subject: { kind: "health" } } as const

function MachinesOpened({ port, at, here }: Opened) {
  const { data } = useLive()
  const presses = usePresses()
  const { machines, secrets, now, viewer } = at.facts
  return (
    <SettingsSection kind="machines">
      <Machines call={port.call} here={here} machines={machines} daemons={new Map(data.machines.map((one) => [one.machine, daemonFactsOf(data, one.machine)]))} secrets={secrets} now={now} viewer={viewer} onHealth={() => void presses.send(HEALTH_OPENED)} />
    </SettingsSection>
  )
}

export const DrawnMachinesSection = drawn(MachinesSection, () => <InSettings>{(opened) => <MachinesOpened {...opened} />}</InSettings>)
