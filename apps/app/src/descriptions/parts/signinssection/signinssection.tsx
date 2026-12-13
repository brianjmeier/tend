import { Fragment, useMemo } from "react"

import { SignInsSection } from "../../../../../../packages/kit/src/parts/signinssection/signinssection"
import { machineHeadingOf } from "../../../../../../packages/view/src/machines"
import { CardDivider, SettingsCard } from "../../../settings/group"
import type { ViewerClock } from "../../../transcript/turn-time"
import type { SectionCalls } from "../../settings-port"
import { drawn } from "../drawing"
import { AccountsSection, type AccountsWhere } from "../settings/accounts"
import { everyMachineOf, InSettings } from "../settings/opened"
import { SettingsSection } from "../settingspage/settingspage"

function Accounts({ sections, machine, where, now, viewer }: { readonly sections: SectionCalls; readonly machine: string; readonly where: AccountsWhere; readonly now: number; readonly viewer: ViewerClock }) {
  const calls = useMemo(() => sections.accounts(machine), [sections, machine])
  return <AccountsSection calls={calls} machine={machine} where={where} now={now} viewer={viewer} />
}

export const DrawnSignInsSection = drawn(SignInsSection, () => (
  <InSettings>
    {({ port, at, here }) => {
      const every = everyMachineOf(at.facts.machines, here)
      return (
        <SettingsSection kind="signins" named="seen" note={null}>
          <SettingsCard>
            {every.map((machine) => (
              <Fragment key={machine.value}>
                {every.length > 1 ? <CardDivider name={machineHeadingOf(machine.label)} /> : null}
                <Accounts sections={port.sections} machine={machine.value} where={machine.value === here ? { kind: "here" } : { kind: "away", name: machine.label }} now={at.facts.now} viewer={at.facts.viewer} />
              </Fragment>
            ))}
          </SettingsCard>
        </SettingsSection>
      )
    }}
  </InSettings>
))
