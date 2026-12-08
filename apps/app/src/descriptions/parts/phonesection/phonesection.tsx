import { useMemo } from "react"

import { PhoneSection } from "../../../../../../packages/kit/src/parts/phonesection/phonesection"
import type { Choice } from "../../../../../../packages/view/src/index"
import { Group } from "../../../settings/group"
import { PhoneSection as PhoneSettings } from "../../../settings/phone-section"
import { useWords } from "../../../transcript/markdown"
import type { SectionCalls } from "../../settings-port"
import { drawn } from "../drawing"
import { everyMachineOf, InSettings, THIS_MACHINE } from "../settings/opened"
import { SettingsSection } from "../settingspage/settingspage"

function Phone({ sections, machine, now }: { readonly sections: SectionCalls; readonly machine: Choice<string>; readonly now: number }) {
  const { copy } = useWords()
  const calls = useMemo(() => sections.phone(machine.value, copy), [sections, machine.value, copy])
  return <PhoneSettings calls={calls} machine={machine.value} now={now} />
}

export const DrawnPhoneSection = drawn(PhoneSection, () => (
  <InSettings>
    {({ port, at, here }) => {
      const every = everyMachineOf(at.facts.machines, here)
      return (
        <SettingsSection kind="phone">
          {every.length === 0 ? (
            <p role="status" className="m-0 break-words text-meta text-muted">
              The phone appears when this machine answers.
            </p>
          ) : (
            every.map((machine) => (
              <Group key={machine.value} name={machine.value === here ? THIS_MACHINE : machine.label}>
                <Phone sections={port.sections} machine={machine} now={at.facts.now} />
              </Group>
            ))
          )}
        </SettingsSection>
      )
    }}
  </InSettings>
))
