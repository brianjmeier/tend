import { useMemo } from "react";

import type { Choice } from "../../../../../../packages/view/src/index";
import { SettingsCard } from "../../../settings/group";
import { PhoneSection as PhoneSettings } from "../../../settings/phone-section";
import { useWords } from "../../../transcript/markdown";
import type { SectionCalls } from "../../settings-port";
import { everyMachineOf, type Opened } from "../settings/opened";

function Phone({
  sections,
  machine,
  now,
}: {
  readonly sections: SectionCalls;
  readonly machine: Choice<string>;
  readonly now: number;
}) {
  const { copy } = useWords();
  const calls = useMemo(
    () => sections.phone(machine.value, copy),
    [sections, machine.value, copy],
  );
  return (
    <PhoneSettings
      calls={calls}
      machine={machine.value}
      name={machine.label}
      now={now}
    />
  );
}

export function Phones({ port, at, here }: Opened) {
  const every = everyMachineOf(at.facts.machines, here);
  return every.length === 0 ? (
    <p role="status" className="m-0 break-words text-meta text-muted">
      The phone appears when this machine answers.
    </p>
  ) : (
    <SettingsCard>
      {every.map((machine) => (
        <Phone
          key={machine.value}
          sections={port.sections}
          machine={machine}
          now={at.facts.now}
        />
      ))}
    </SettingsCard>
  );
}
