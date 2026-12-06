import { useMemo } from "react"

import { PhoneSection } from "../../../../../../packages/kit/src/parts/phonesection/phonesection"
import { Group } from "../../../settings/group"
import { PhoneSection as PhoneSettings } from "../../../settings/phone-section"
import { useWords } from "../../../transcript/markdown"
import type { SectionCalls } from "../../settings-port"
import { drawn } from "../drawing"
import { everyMachineOf, InSettings } from "../settings/opened"
import { SettingsSection } from "../settingspage/settingspage"

function Phone({ sections, machine, now }: { readonly sections: SectionCalls; readonly machine: string; readonly now: number }) {
  const { copy } = useWords()
  const calls = useMemo(() => sections.phone(machine, copy), [sections, machine, copy])
  return <PhoneSettings calls={calls} machine={machine} now={now} />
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
              <Group key={machine.value} name={machine.label}>
                <Phone sections={port.sections} machine={machine.value} now={at.facts.now} />
              </Group>
            ))
          )}
        </SettingsSection>
      )
    }}
  </InSettings>
))
