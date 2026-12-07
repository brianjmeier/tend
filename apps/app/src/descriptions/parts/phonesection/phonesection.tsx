import { useMemo } from "react"

import type { Refused, Waits } from "../../../../../../packages/client/src/index"
import { PhoneSection } from "../../../../../../packages/kit/src/parts/phonesection/phonesection"
import type { Json, ListedSetting } from "../../../../../../packages/protocol/src/index"
import type { Choice } from "../../../../../../packages/view/src/index"
import { outcomeOf } from "../../../outcome"
import { Group } from "../../../settings/group"
import { PhoneSection as PhoneSettings, type AskedFirst } from "../../../settings/phone-section"
import { askedChangeOf, type AskedChange } from "../../../settings/readers"
import { useWords } from "../../../transcript/markdown"
import { useSettingsReaders, type SectionCalls } from "../../settings-port"
import { drawn } from "../drawing"
import { everyMachineOf, InSettings } from "../settings/opened"
import { SettingsSection } from "../settingspage/settingspage"

const askedOn = (listing: readonly ListedSetting[] | Refused | Waits, id: string, where: string, value: Json): AskedChange => {
  const outcome = outcomeOf(listing)
  if (outcome.kind !== "answer") return { title: `Change ${id} in ${where}?`, why: outcome.why.replace(/\.$/, "") }
  const listed = outcome.answer.find((one) => one.setting.id === id)
  return listed === undefined ? { title: `Change ${id} in ${where}?`, why: null } : askedChangeOf(listed, where, value)
}

const PAIRED_REACHES = "a paired phone reaches your Tendies"

function Phone({ sections, machine, now }: { readonly sections: SectionCalls; readonly machine: Choice<string>; readonly now: number }) {
  const { copy } = useWords()
  const { asks } = useSettingsReaders()
  const calls = useMemo(() => sections.phone(machine.value, copy), [sections, machine.value, copy])
  const asked: AskedFirst = (press) => asks(async () => (press.kind === "pair" ? { title: `Pair a phone with ${machine.label}?`, why: PAIRED_REACHES } : askedOn(await sections.settingsOn(machine.value).read(), press.id, machine.label, press.value)))
  return <PhoneSettings calls={calls} asked={asked} machine={machine.value} now={now} />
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
                <Phone sections={port.sections} machine={machine} now={at.facts.now} />
              </Group>
            ))
          )}
        </SettingsSection>
      )
    }}
  </InSettings>
))
