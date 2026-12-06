import { useMemo } from "react"

import type { Call } from "../../../../../../packages/client/src/index"
import { SignInsSection } from "../../../../../../packages/kit/src/parts/signinssection/signinssection"
import type { Choice } from "../../../../../../packages/view/src/index"
import { Group } from "../../../settings/group"
import type { ViewerClock } from "../../../transcript/turn-time"
import { drawn } from "../drawing"
import { accountCalls, AccountsSection, type AccountsWhere } from "../settings/accounts"
import { everyMachineOf, InSettings } from "../settings/opened"
import { SettingsSection } from "../settingspage/settingspage"

function Accounts({ call, machine, where, now, viewer }: { readonly call: Call; readonly machine: string; readonly where: AccountsWhere; readonly now: number; readonly viewer: ViewerClock }) {
  const calls = useMemo(() => accountCalls(call, machine), [call, machine])
  return <AccountsSection calls={calls} machine={machine} where={where} now={now} viewer={viewer} />
}

export function SignIns({ call, here, machines, now, viewer }: { readonly call: Call; readonly here: string | null; readonly machines: readonly Choice<string>[]; readonly now: number; readonly viewer: ViewerClock }) {
  return everyMachineOf(machines, here).map((machine) => (
    <Group key={machine.value} name={`Accounts on ${machine.label}`}>
      <Accounts call={call} machine={machine.value} where={machine.value === here ? { kind: "here" } : { kind: "away", name: machine.label }} now={now} viewer={viewer} />
    </Group>
  ))
}

export const DrawnSignInsSection = drawn(SignInsSection, () => (
  <InSettings>
    {({ port, at, here }) => (
      <SettingsSection kind="signins">
        <SignIns call={port.call} here={here} machines={at.facts.machines} now={at.facts.now} viewer={at.facts.viewer} />
      </SettingsSection>
    )}
  </InSettings>
))
