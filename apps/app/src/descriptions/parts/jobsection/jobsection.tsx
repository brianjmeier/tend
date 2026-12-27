import type { ReactNode } from "react";

import { JobSection } from "../../../../../../packages/kit/src/parts/jobsection/jobsection";
import {
  APPEARANCE_CHOICES,
  idRefusalWords,
  JobId,
  TEND_JOBS,
  tendJobOf,
  type ListedJob,
  type TendJob,
} from "../../../../../../packages/protocol/src/index";
import type { IconName } from "../../../kit/icons";
import {
  KEPT_UNDER_SECRETS,
  useGardenSettings,
} from "../../../settings/readers";
import { OVERLAY_LISTEN } from "../../../overlay/watch";
import { HomeOnHaikuRow } from "../../../settings/home-on-haiku";
import type { DeclaredState } from "../../../settings/use-declared";
import { homeOf } from "../../../../../../packages/view/src/index";
import { useLive } from "../../live";
import { drawn } from "../drawing";
import { GardensOwn } from "../gardenssection/gardenssection";
import { JobRows, type Under } from "../gardensettings/gardensettings";
import { Look } from "../looksection/looksection";
import { MachineLinks } from "../machinessection/machinessection";
import { Phones } from "../phonesection/phonesection";
import { SafetyAround } from "../safetysection/safety";
import { ONLY_KEPT, Secrets } from "../secretssection/secretssection";
import { Refused, type SettingsAt } from "../settingrow/settingrow";
import { InSettings, SectionHeard, type Opened } from "../settings/opened";
import {
  SectionGroup,
  SettingsSection,
} from "../settingspage/settings-section";
import { SignIns } from "../signinssection/signinssection";
import { UpdatesOf } from "../updatessection/updatessection";

type Placed = (opened: Opened, rows: ReactNode) => ReactNode;

const rowsThen =
  (things: (opened: Opened) => ReactNode): Placed =>
  (opened, rows) => (
    <>
      {rows}
      {things(opened)}
    </>
  );

const SIGN_INS = ["Sign-ins", "Accounts"];

const LOOKS = [
  TEND_JOBS.look.name,
  "Appearance",
  // A joined alias matches "dark mode" and "darkmode" without treating
  // "model" as a typo for "mode".
  ...APPEARANCE_CHOICES.flatMap((choice) => [
    `${choice} theme`,
    `${choice}mode`,
  ]),
  "Take the tour",
  "Keyboard shortcuts",
  "The kit",
];

type Holds = "rows only" | "rows and more";

const haikuUnder = ({ port, at }: Opened): Under => ({
  setting: OVERLAY_LISTEN,
  row: <HomeOnHaikuRow haiku={port.sections.homeHaiku} fresh={at.moved} />,
});

type TendJobPlace = {
  readonly icon: IconName;
  readonly holds: Holds;
  readonly placed: Placed;
};

export const TEND_JOB_PLACES: Readonly<Record<TendJob, TendJobPlace>> = {
  models: {
    icon: "users",
    holds: "rows and more",
    placed: rowsThen((opened) => (
      <SectionGroup name="Sign-ins" finds={SIGN_INS} note={null}>
        <SignIns {...opened} />
      </SectionGroup>
    )),
  },
  safety: {
    icon: "shield",
    holds: "rows and more",
    placed: (opened, rows) => <SafetyAround {...opened} rows={rows} />,
  },
  pullRequests: {
    icon: "comment",
    holds: "rows only",
    placed: (_, rows) => rows,
  },
  gardens: {
    icon: "sprout",
    holds: "rows and more",
    placed: rowsThen((opened) => (
      <>
        <GardensOwn {...opened} between={null} />
        <SectionGroup name="Secrets" finds={["Secrets"]} note={ONLY_KEPT}>
          <Secrets secrets={opened.port.sections.secrets} at={opened.at} />
        </SectionGroup>
      </>
    )),
  },
  machines: {
    icon: "monitor",
    holds: "rows and more",
    placed: rowsThen((opened) => (
      <>
        <SectionGroup name="Machines" finds={[]} note={null}>
          <MachineLinks port={opened.port} />
        </SectionGroup>
        <SectionGroup
          name="Phone"
          finds={["Phone", "The relay's address"]}
          note={null}
        >
          <Phones {...opened} />
        </SectionGroup>
      </>
    )),
  },
  look: {
    icon: "eye",
    holds: "rows and more",
    placed: rowsThen((opened) => (
      <>
        <SectionGroup name={null} finds={LOOKS} note={null}>
          <Look
            appearance={opened.port.appearance}
            overlay={opened.port.overlay}
          />
        </SectionGroup>
        {opened.port.updates === null ? null : (
          <SectionGroup name="Updates" finds={["Updates"]} note={null}>
            <UpdatesOf {...opened} updates={opened.port.updates} />
          </SectionGroup>
        )}
      </>
    )),
  },
};

export const TOOLKIT_JOB_ICON: IconName = "package";

export const jobIconOf = (job: JobId): IconName => {
  const own = tendJobOf(job);
  return own === null ? TOOLKIT_JOB_ICON : TEND_JOB_PLACES[own].icon;
};

export const jobNameOf = (
  job: JobId,
  known: readonly ListedJob[],
): string | null => {
  const own = tendJobOf(job);
  if (own !== null) return TEND_JOBS[own].name;
  return known.find((one) => one.id === job)?.name ?? null;
};

export const useHomeListing = (at: SettingsAt): DeclaredState =>
  useGardenSettings(
    at.readers,
    at.places.atOf(at.facts.home),
    at.moved,
    KEPT_UNDER_SECRETS,
  );

export const useJobsListed = (at: SettingsAt): readonly ListedJob[] => {
  const settings = useHomeListing(at);
  const listed =
    settings.listing.kind === "read" ? settings.listing.listed : [];
  return listed
    .map((one) => one.job)
    .filter(
      (job, at, every) => every.findIndex((one) => one.id === job.id) === at,
    );
};

function NoSettings({ name }: { readonly name: string }) {
  return (
    <p role="status" className="m-0 break-words text-meta text-muted">
      {`${name} has no settings yet.`}
    </p>
  );
}

export const useJobsKnown = (at: SettingsAt): readonly ListedJob[] => {
  const listed = useJobsListed(at);
  const { data } = useLive();
  const home = homeOf(data);
  const kept = data.tendies.flatMap(({ kept, machine, name }) => {
    if (kept.kind !== "job" || machine !== home?.machine) return [];
    const id = kept.job;
    return listed.some((job) => job.id === id) ? [] : [{ id, name }];
  });
  return [...listed, ...kept];
};

export function JobSectionOf({
  opened,
  job,
  name,
}: {
  readonly opened: Opened;
  readonly job: JobId;
  readonly name: string;
}) {
  const own = tendJobOf(job);
  const holds = own === null ? "rows only" : TEND_JOB_PLACES[own].holds;
  const rows = (
    <JobRows
      at={opened.at}
      job={job}
      empty={holds === "rows only" ? <NoSettings name={name} /> : null}
      under={own === "look" ? haikuUnder(opened) : null}
    />
  );
  return (
    <SettingsSection section={job} words={name} named="seen" note={null}>
      <SectionHeard />
      {own === null ? rows : TEND_JOB_PLACES[own].placed(opened, rows)}
    </SettingsSection>
  );
}

function JobNamed({
  opened,
  job,
}: {
  readonly opened: Opened;
  readonly job: JobId;
}) {
  const name = jobNameOf(job, useJobsKnown(opened.at));
  return name === null ? null : (
    <JobSectionOf opened={opened} job={job} name={name} />
  );
}

export const DrawnJobSection = drawn(JobSection, ({ props }) => {
  const parsed = JobId.parse(props.job);
  if (parsed.kind === "refused")
    return (
      <Refused why={`This names no job: ${idRefusalWords(parsed.refusal)}.`} />
    );
  return (
    <InSettings>
      {(opened) => <JobNamed opened={opened} job={parsed.id} />}
    </InSettings>
  );
});
