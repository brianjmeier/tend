import { createContext, useContext, useMemo, type ReactNode } from "react";

import type { MachineEntry } from "../../../../../../packages/protocol/src/index";
import { machineHeadingOf } from "../../../../../../packages/view/src/machines";
import { reachStatusOf, type DaemonStatus } from "../../../settings/daemon-row";
import { SettingsCard } from "../../../settings/group";
import { RowLabel } from "../../../settings/row-label";
import { StatusRow } from "../../../settings/status-row";
import type { ViewerClock } from "../../../transcript/turn-time";
import { useLive } from "../../live";
import type { SectionCalls } from "../../settings-port";
import {
  AccountsOf,
  AccountsSection,
  Program,
  type AccountsWhere,
} from "../settings/accounts";
import { useAccounts } from "../settings/use-accounts";
import {
  AccountsHere,
  MachineFrame,
  type MachineFrameProps,
  type WithParts,
} from "../../../settings/accounts-here";
import { LeadLine } from "../../../settings/note";
import { everyMachineOf, type Opened } from "../settings/opened";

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

export function SignIns(opened: Opened) {
  return (
    <SettingsCard>
      <SignInsOn opened={opened} listed={[]} />
    </SettingsCard>
  );
}

export function SignInsOn({
  opened: { port, at, here },
  listed,
}: {
  readonly opened: Opened;
  readonly listed: readonly string[];
}) {
  const entries = useLive().data.machines;
  const every = everyMachineOf(at.facts.machines, here);
  return (
    <>
      {every
        .filter((machine) => !listed.includes(machine.value))
        .map((machine) => {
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
    </>
  );
}

function MachineAccounts({
  opened: { port, at, here },
  name,
  machine,
  programs,
  children,
}: MachineFrameProps & { readonly opened: Opened; readonly name: string }) {
  const calls = useMemo(
    () => port.sections.accounts(machine),
    [port.sections, machine],
  );
  const { listing, read } = useAccounts(calls);
  const listed = listing.kind === "read" ? listing.programs : [];
  const held = listed.map((accounts) => ({
    accounts,
    where:
      machine === here
        ? ({ kind: "here" } as const)
        : ({ kind: "away", name } as const),
    clock: { now: at.facts.now, viewer: at.facts.viewer },
    calls,
    reread: read,
  }));
  return (
    <AccountsHere.Provider
      value={
        new Map(
          held.map((one): [string, WithParts] => [
            one.accounts.program,
            (draw) => <AccountsOf {...one}>{draw}</AccountsOf>,
          ]),
        )
      }
    >
      <li data-accounts={machine}>
        <ul className="m-0 list-none p-0">
          {children}
          {listing.kind === "refused" ? (
            <li className="row-inset">
              <LeadLine words={listing.why} tone="error" />
            </li>
          ) : null}
          {held
            .filter(({ accounts }) => !programs.includes(accounts.program))
            .map((one) => (
              <li key={one.accounts.program}>
                <Program {...one} on={null} />
              </li>
            ))}
        </ul>
      </li>
    </AccountsHere.Provider>
  );
}

const OpenedAt = createContext<Opened | null>(null);

function AccountsFrame({ children, ...of }: MachineFrameProps) {
  const opened = useContext(OpenedAt);
  const entries = useLive().data.machines;
  if (opened === null) return children;
  const name =
    opened.at.facts.machines.find((one) => one.value === of.machine)?.label ??
    of.machine;
  const unreached = reachStatusOf(entryOf(entries, of.machine));
  return unreached === null ? (
    <MachineAccounts {...of} opened={opened} name={name}>
      {children}
    </MachineAccounts>
  ) : (
    <>
      {children}
      <li>
        <Unreached
          machine={of.machine}
          name={machineHeadingOf(name)}
          status={unreached}
        />
      </li>
    </>
  );
}

export function WithAccounts({
  opened,
  children,
}: {
  readonly opened: Opened;
  readonly children: ReactNode;
}) {
  return (
    <OpenedAt.Provider value={opened}>
      <MachineFrame.Provider value={AccountsFrame}>
        {children}
      </MachineFrame.Provider>
    </OpenedAt.Provider>
  );
}
