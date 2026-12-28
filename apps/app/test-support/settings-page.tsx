import { render } from "@testing-library/react";

import type { Call } from "../../../packages/client/src/index";
import {
  TEND_JOB_IDS,
  SETTINGS_TOPICS,
  tendJobId,
  RoleId,
  TendyId,
  type JobId,
  type KeptPlace,
  type TendJob,
} from "../../../packages/protocol/src/index";
import { fixture, FIXTURE_NOW } from "../../../packages/view/src/fake";
import type { Data, Tendy } from "../../../packages/view/src/index";
import { Surface } from "../src/descriptions/description";
import { GARDEN_IN_VIEW } from "../src/descriptions/live";
import {
  AT_THE_TOP,
  openedFor,
  openingAt,
  sectionCallsOf,
  type OpensAt,
  type SettingsPort,
  NO_KEEPERS,
} from "../src/descriptions/settings-port";
import { windowOf } from "../src/descriptions/window";
import type { GardenReach } from "../src/kit/offered";
import type { Appearances } from "../src/settings/appearance";
import { SETTINGS } from "../src/shipped/settings";
import type { UpdatesPort } from "../src/updates/updates";
import { portsFor, windowFactsOn } from "./descriptions/ports";
import { drawnShippedCalling, recordedPresses } from "./descriptions/seen-live";

export type Planted = {
  readonly id: TendyId;
  readonly name: string;
  readonly parent: TendyId;
  readonly machine: string;
};

export type Opened = {
  readonly call: Call;
  readonly opensOn: OpensAt;
  readonly appearance: Appearances;
  readonly updates: UpdatesPort | null;
  readonly onShown: (shown: OpensAt) => void;
};

export const atJob = (job: TendJob): OpensAt => openingAt(tendJobId(job));

export const inGarden = (garden: TendyId): OpensAt => ({
  kind: "garden",
  garden,
});

export const placed = (shown: OpensAt): string => {
  switch (shown.kind) {
    case "top":
      return "top";
    case "section":
      return shown.section;
    case "garden":
      return shown.garden;
  }
};

const PICKED: ReadonlySet<string> = new Set([
  RoleId.spelled("builder"),
  RoleId.spelled("fixer"),
]);

export const settingsData = (
  home: TendyId,
  gardens: readonly Planted[],
  here: string | null,
  linked: readonly string[],
): Data => {
  const data = fixture();
  const root = data.tendies.find((one) => one.parent === null)!;
  const listed = data.tendies.find((one) => one.parent === root.id)!;
  return {
    ...data,
    roles: data.roles.map((role) => ({
      ...role,
      pickable: PICKED.has(role.id),
    })),
    tendies: [
      { ...root, id: home, machine: here ?? "local" },
      ...gardens.map((garden) => ({
        ...listed,
        id: garden.id,
        name: garden.name,
        parent: garden.parent,
        machine: garden.machine,
        state: { kind: "idle" as const },
      })),
    ],
    asks: [],
    answered: [],
    drawn: [],
    threads: [],
    waiting: [],
    descriptions: [],
    machines: [
      ...(here === null
        ? []
        : [
            {
              kind: "here" as const,
              machine: here,
              newHome: { kind: "offered" as const },
              unreached: null,
            },
          ]),
      ...linked.map((machine) => ({ kind: "connected" as const, machine })),
    ],
  };
};

export const SETTINGS_KEEPER = TendyId.spelled("t-settings-kept");

export const SAFETY_KEEPER = TendyId.spelled("t-safety-kept");

export const JOB_KEEPERS: Readonly<Record<TendJob, TendyId>> = {
  models: TendyId.spelled("t-models-kept"),
  safety: SAFETY_KEEPER,
  pullRequests: TendyId.spelled("t-pull-requests-kept"),
  gardens: TendyId.spelled("t-gardens-kept"),
  machines: TendyId.spelled("t-machines-kept"),
  look: TendyId.spelled("t-look-kept"),
};

const KEEPER = RoleId.spelled("settings-keeper");

export type KeptJob = {
  readonly id: TendyId;
  readonly job: JobId;
  readonly name: string;
};

const TEND_KEPT: readonly KeptJob[] = TEND_JOB_IDS.map((job) => ({
  id: JOB_KEEPERS[job],
  job: tendJobId(job),
  name: SETTINGS_TOPICS[job],
}));

export const keptJobsOn = (
  data: Data,
  machine: string,
  jobs: readonly KeptJob[],
): Data => {
  const home = data.tendies.find((one) => one.parent === null)!;
  const listed = data.tendies.find((one) => one.parent === home.id)!;
  const kept = (
    id: TendyId,
    name: string,
    parent: TendyId,
    place: KeptPlace,
  ): Tendy => ({
    ...listed,
    id,
    name,
    parent,
    machine,
    role: KEEPER,
    kept: place,
    state: { kind: "idle" },
  });
  return {
    ...data,
    tendies: [
      ...data.tendies,
      kept(SETTINGS_KEEPER, "Settings", home.id, { kind: "settings" }),
      ...jobs.map((one) =>
        kept(one.id, one.name, SETTINGS_KEEPER, { kind: "job", job: one.job }),
      ),
    ],
  };
};

export const keptGardensOn = (data: Data, machine: string): Data =>
  keptJobsOn(data, machine, TEND_KEPT);

export const keptGardensIn = (data: Data): Data =>
  keptGardensOn(data, data.tendies.find((one) => one.parent === null)!.machine);

export const openedOn = (opened: Opened): SettingsPort => ({
  kind: "open",
  sections: sectionCallsOf(opened.call),
  appearance: opened.appearance,
  updates: opened.updates,
  overlay: null,
  opensAt: opened.opensOn,
  lands: null,
  asked: 0,
  onShown: opened.onShown,
  garden: openedFor(opened.opensOn),
  critical: "writes at once",
  keepers: NO_KEEPERS,
});

export const boardOf = (
  call: Call,
  garden: TendyId,
  appearance: Appearances,
  updates: UpdatesPort | null,
): SettingsPort => ({
  kind: "open",
  sections: sectionCallsOf(call),
  appearance,
  updates,
  overlay: null,
  opensAt: AT_THE_TOP,
  lands: null,
  asked: 0,
  onShown: () => {},
  garden,
  critical: "asks first",
  keepers: NO_KEEPERS,
});

export const drawnSettings = (data: Data, opened: Opened) =>
  drawnShippedCalling(SETTINGS, data, opened.call, openedOn(opened));

export const drawnSettingsReached = (
  reach: GardenReach,
  home: TendyId,
  data: Data,
  opened: Opened,
) => {
  const base = portsFor(
    { data, now: FIXTURE_NOW, here: home, inView: GARDEN_IN_VIEW },
    recordedPresses(opened.call).presses,
    () => {},
  );
  return render(
    <Surface
      text={SETTINGS}
      ports={{
        ...base,
        writer: "tend",
        settings: openedOn(opened),
        window: windowOf({ ...windowFactsOn(opened.call, []), granted: reach }),
      }}
    />,
  );
};
