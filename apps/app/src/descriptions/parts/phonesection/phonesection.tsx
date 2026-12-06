import { useMemo } from "react"

import type { Call } from "../../../../../../packages/client/src/index"
import { PhoneSection } from "../../../../../../packages/kit/src/parts/phonesection/phonesection"
import type { Choice } from "../../../../../../packages/view/src/index"
import { Group } from "../../../settings/group"
import { PhoneSection as PhoneSettings, phoneCalls } from "../../../settings/phone-section"
import { useWords } from "../../../transcript/markdown"
import { drawn } from "../drawing"
import { everyMachineOf, InSettings } from "../settings/opened"
import { SettingsSection } from "../settingspage/settingspage"

function Phone({ call, machine, now }: { readonly call: Call; readonly machine: string; readonly now: number }) {
  const { copy } = useWords()
  const calls = useMemo(() => phoneCalls(call, machine, copy), [call, machine, copy])
  return <PhoneSettings calls={calls} machine={machine} now={now} />
}

export function Phones({ call, here, machines, now }: { readonly call: Call; readonly here: string | null; readonly machines: readonly Choice<string>[]; readonly now: number }) {
  const every = everyMachineOf(machines, here)
  if (every.length === 0)
    return (
      <p role="status" className="m-0 break-words text-meta text-muted">
        The phone appears when this machine answers.
      </p>
    )
  return every.map((machine) => (
    <Group key={machine.value} name={machine.label}>
      <Phone call={call} machine={machine.value} now={now} />
    </Group>
  ))
}

export const DrawnPhoneSection = drawn(PhoneSection, () => (
  <InSettings>
    {({ port, at, here }) => (
      <SettingsSection kind="phone">
        <Phones call={port.call} here={here} machines={at.facts.machines} now={at.facts.now} />
      </SettingsSection>
    )}
  </InSettings>
))
