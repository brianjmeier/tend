import { Fragment, useMemo } from "react"

import { PhoneSection } from "../../../../../../packages/kit/src/parts/phonesection/phonesection"
import type { Choice } from "../../../../../../packages/view/src/index"
import { machineHeadingOf } from "../../../../../../packages/view/src/machines"
import { CardDivider, SettingsCard } from "../../../settings/group"
import { PhoneSection as PhoneSettings } from "../../../settings/phone-section"
import { useWords } from "../../../transcript/markdown"
import type { SectionCalls } from "../../settings-port"
import { drawn } from "../drawing"
import { everyMachineOf, InSettings } from "../settings/opened"
import { SettingsSection } from "../settingspage/settingspage"

function Phone({ sections, machine, now }: { readonly sections: SectionCalls; readonly machine: Choice<string>; readonly now: number }) {
  const { copy } = useWords()
  const calls = useMemo(() => sections.phone(machine.value, copy), [sections, machine.value, copy])
  return <PhoneSettings calls={calls} machine={machine.value} name={machine.label} now={now} />
}

export const DrawnPhoneSection = drawn(PhoneSection, () => (
  <InSettings>
    {({ port, at, here }) => {
      const every = everyMachineOf(at.facts.machines, here)
      return (
        <SettingsSection kind="phone" named="seen" note={null}>
          {every.length === 0 ? (
            <p role="status" className="m-0 break-words text-meta text-muted">
              The phone appears when this machine answers.
            </p>
          ) : (
            <SettingsCard>
              {every.map((machine) => (
                <Fragment key={machine.value}>
                  {every.length > 1 ? <CardDivider name={machineHeadingOf(machine.label)} /> : null}
                  <Phone sections={port.sections} machine={machine} now={at.facts.now} />
                </Fragment>
              ))}
            </SettingsCard>
          )}
        </SettingsSection>
      )
    }}
  </InSettings>
))
