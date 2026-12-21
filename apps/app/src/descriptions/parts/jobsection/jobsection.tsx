import type { ReactNode } from "react";

import { JobSection } from "../../../../../../packages/kit/src/parts/jobsection/jobsection";
import {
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
import { drawn } from "../drawing";
import { GardensOwn } from "../gardenssection/gardenssection";
import {
  GardenSettingsAt,
  JobRows,
  PAGE,
  type Keeps,
} from "../gardensettings/gardensettings";
import { GARDENS_SECTION } from "../../settings-port";
import { Look } from "../looksection/looksection";
import { MachineLinks } from "../machinessection/machinessection";
import { Phones } from "../phonesection/phonesection";
import { SafetyAround } from "../safetysection/safety";
import { ONLY_KEPT, Secrets } from "../secretssection/secretssection";
import { Refused, type SettingsAt } from "../settingrow/settingrow";
import { HomeHeard, InSettings, type Opened } from "../settings/opened";
import {
  SectionGroup,
  SettingsSection,
} from "../settingspage/settings-section";
import { SignIns } from "../signinssection/signinssection";
import { UpdatesOf } from "../updatessection/updatessection";

type Placed = (opened: Opened, rows: ReactNode) => ReactNode;

const GARDENS_ROWS: Keeps = (listed) => listed.job.id === GARDENS_SECTION;

const rowsThen =
  (things: (opened: Opened) => ReactNode): Placed =>
  (opened, rows) => (
    <>
      {rows}
      {things(opened)}
    </>
  );

type TendJobPlace = { readonly icon: IconName; readonly placed: Placed };

export const TEND_JOB_PLACES: Readonly<Record<TendJob, TendJobPlace>> = {
  models: {
    icon: "users",
    placed: rowsThen((opened) => (
      <SectionGroup name="Sign-ins" note={null}>
        <SignIns {...opened} />
      </SectionGroup>
    )),
  },
  safety: {
    icon: "shield",
    placed: (opened, rows) => <SafetyAround {...opened} rows={rows} />,
  },
  pullRequests: { icon: "comment", placed: (_, rows) => rows },
  gardens: {
    icon: "sprout",
    placed: (opened) => (
      <>
        <GardensOwn
          {...opened}
          between={
            <GardenSettingsAt
              at={opened.at}
              garden={opened.at.facts.home}
              shows="all"
              face={PAGE}
              keeps={GARDENS_ROWS}
            />
          }
        />
        <SectionGroup name="Secrets" note={ONLY_KEPT}>
          <Secrets secrets={opened.port.sections.secrets} at={opened.at} />
        </SectionGroup>
      </>
    ),
  },
  machines: {
    icon: "monitor",
    placed: rowsThen((opened) => (
      <>
        <SectionGroup name="Machines" note={null}>
          <MachineLinks port={opened.port} />
        </SectionGroup>
        <SectionGroup name="Phone" note={null}>
          <Phones {...opened} />
        </SectionGroup>
      </>
    )),
  },
  look: {
    icon: "eye",
    placed: rowsThen((opened) => (
      <>
        <SectionGroup name={null} note={null}>
          <Look
            appearance={opened.port.appearance}
            overlay={opened.port.overlay}
          />
        </SectionGroup>
        {opened.port.updates === null ? null : (
          <SectionGroup name="Updates" note={null}>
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

export const jobNameOf = (job: JobId, listed: readonly ListedJob[]): string => {
  const own = tendJobOf(job);
  if (own !== null) return TEND_JOBS[own].name;
  return listed.find((one) => one.id === job)?.name ?? job;
};

export const useJobsListed = (at: SettingsAt): readonly ListedJob[] => {
  const settings = useGardenSettings(
    at.readers,
    at.places.atOf(at.facts.home),
    at.moved,
    KEPT_UNDER_SECRETS,
  );
  const listed =
    settings.listing.kind === "read" ? settings.listing.listed : [];
  return listed
    .map((one) => one.job)
    .filter(
      (job, at, every) => every.findIndex((one) => one.id === job.id) === at,
    );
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
  const rows = <JobRows at={opened.at} job={job} />;
  return (
    <SettingsSection section={job} words={name} named="seen" note={null}>
      <HomeHeard />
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
  const listed = useJobsListed(opened.at);
  return (
    <JobSectionOf opened={opened} job={job} name={jobNameOf(job, listed)} />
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
