import { useMemo } from "react"

import { SignInsSection } from "../../../../../../packages/kit/src/parts/signinssection/signinssection"
import { Group } from "../../../settings/group"
import type { ViewerClock } from "../../../transcript/turn-time"
import { useSettingsReaders, type SectionCalls } from "../../settings-port"
import { drawn } from "../drawing"
import { AccountsSection, type AccountsWhere } from "../settings/accounts"
import { everyMachineOf, InSettings } from "../settings/opened"
import { SettingsSection } from "../settingspage/settingspage"

function Accounts({ sections, machine, where, now, viewer }: { readonly sections: SectionCalls; readonly machine: string; readonly where: AccountsWhere; readonly now: number; readonly viewer: ViewerClock }) {
  const calls = useMemo(() => sections.accounts(machine), [sections, machine])
  return <AccountsSection calls={calls} machine={machine} where={where} now={now} viewer={viewer} asks={useSettingsReaders().asks} />
}

export const DrawnSignInsSection = drawn(SignInsSection, () => (
  <InSettings>
    {({ port, at, here }) => (
      <SettingsSection kind="signins">
        {everyMachineOf(at.facts.machines, here).map((machine) => (
          <Group key={machine.value} name={`Accounts on ${machine.label}`}>
            <Accounts sections={port.sections} machine={machine.value} where={machine.value === here ? { kind: "here" } : { kind: "away", name: machine.label }} now={at.facts.now} viewer={at.facts.viewer} />
          </Group>
        ))}
      </SettingsSection>
    )}
  </InSettings>
))
