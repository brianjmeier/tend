import { useMemo } from "react";

import type { MachineEntry } from "../../../../../../packages/protocol/src/index";
import { SignInsSection } from "../../../../../../packages/kit/src/parts/signinssection/signinssection";
import { machineHeadingOf } from "../../../../../../packages/view/src/machines";
import { reachStatusOf, type DaemonStatus } from "../../../settings/daemon-row";
import { SettingsCard } from "../../../settings/group";
import { RowLabel } from "../../../settings/row-label";
import { StatusRow } from "../../../settings/status-row";
import type { ViewerClock } from "../../../transcript/turn-time";
import { useLive } from "../../live";
import type { SectionCalls } from "../../settings-port";
import { tendJobId } from "../../../../../../packages/protocol/src/index";
import { drawn } from "../drawing";
import { AccountsSection, type AccountsWhere } from "../settings/accounts";
import { everyMachineOf, InSettings, type Opened } from "../settings/opened";
import { SettingsSection } from "../settingspage/settings-section";

function Accounts({
  sections,
  machine,
  on,
  where,
  now,
  viewer,
}: {
  readonly sections: SectionCalls;
  readonly machine: string;
  readonly on: string | null;
  readonly where: AccountsWhere;
  readonly now: number;
  readonly viewer: ViewerClock;
}) {
  const calls = useMemo(() => sections.accounts(machine), [sections, machine]);
  return (
    <AccountsSection
      calls={calls}
      machine={machine}
      on={on}
      where={where}
      now={now}
      viewer={viewer}
    />
  );
}

function Unreached({
  machine,
  name,
  status,
}: {
  readonly machine: string;
  readonly name: string;
  readonly status: DaemonStatus;
}) {
  return (
    <StatusRow
      marks={{ "data-accounts-unreached": machine }}
      title={<RowLabel label={name} sub="its sign-ins show once it answers" />}
      status={status}
      under={null}
      press={null}
      more={null}
    />
  );
}

const entryOf = (
  entries: readonly MachineEntry[],
  machine: string,
): MachineEntry | null =>
  entries.find((one) => one.machine === machine) ?? null;

export function SignIns({ port, at, here }: Opened) {
  const entries = useLive().data.machines;
  const every = everyMachineOf(at.facts.machines, here);
  return (
    <SettingsCard>
      {every.map((machine) => {
        const unreached = reachStatusOf(entryOf(entries, machine.value));
        if (unreached !== null)
          return (
            <Unreached
              key={machine.value}
              machine={machine.value}
              name={machineHeadingOf(machine.label)}
              status={unreached}
            />
          );
        return (
          <Accounts
            key={machine.value}
            sections={port.sections}
            machine={machine.value}
            on={every.length > 1 ? machine.label : null}
            where={
              machine.value === here
                ? { kind: "here" }
                : { kind: "away", name: machine.label }
            }
            now={at.facts.now}
            viewer={at.facts.viewer}
          />
        );
      })}
    </SettingsCard>
  );
}

export const DrawnSignInsSection = drawn(SignInsSection, () => (
  <InSettings>
    {(opened) => (
      <SettingsSection
        section={tendJobId("models")}
        words="Sign-ins"
        named="seen"
        note={null}
      >
        <SignIns {...opened} />
      </SettingsSection>
    )}
  </InSettings>
));
