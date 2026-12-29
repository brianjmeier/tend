import {
  type BuildId,
  type DaemonReport,
  type MachineEntry,
  type MachineLink,
  type ReportedGroup,
  type ShownHolds,
  type TendyId,
} from "../../../../../../packages/protocol/src/index";
import {
  buildWords,
  machineProgress,
} from "../../../../../../packages/view/src/machines";
import type { StatusTone } from "../../../kit/status";
import { stoppedWords } from "../../../reach/away";
import type { ReportAnswer } from "../../acts";
import { instantWords, type ViewerClock } from "../../../transcript/turn-time";

export type Reading = { readonly kind: "reading" } | ReportAnswer;

export type PhaseLine = { readonly name: string; readonly took: string };

export type TroubleLine = {
  readonly key: string;
  readonly words: string;
  readonly about: string;
  readonly times: string;
  readonly when: string;
  readonly giveUp: ({ readonly owner: TendyId } & ShownHolds) | null;
};

export type HealthBody =
  | { readonly kind: "reading" }
  | { readonly kind: "out"; readonly words: string }
  | { readonly kind: "refused"; readonly words: string }
  | {
      readonly kind: "report";
      readonly build: string;
      readonly since: string;
      readonly started: string;
      readonly phases: readonly PhaseLine[];
      readonly trouble: readonly TroubleLine[];
      readonly history: readonly TroubleLine[];
    };

export type Standing = { readonly tone: StatusTone; readonly words: string };

export type MachineHealth = {
  readonly machine: string;
  readonly name: string;
  readonly standing: Standing;
  readonly body: HealthBody;
};

export const NOTHING_WRONG = "Nothing has gone wrong since it started.";

export const asked = (entry: MachineEntry): boolean =>
  entry.kind !== "notConnected";

export const inOrder = (
  entries: readonly MachineEntry[],
): readonly MachineEntry[] => [
  ...entries.filter((entry) => entry.kind === "here"),
  ...entries.filter((entry) => entry.kind !== "here"),
];

const timesWords = (count: number): string =>
  count === 1 ? "once" : `${count} times`;

const ms = (taken: number): string => `${taken} ms`;

export const outWords = (
  entry: Extract<MachineEntry, { readonly kind: "notConnected" }>,
  link: MachineLink | null,
  now: number,
  viewer: ViewerClock,
): string => {
  const at = (instant: string): string =>
    instantWords(Date.parse(instant), now, viewer);
  const progress = machineProgress(entry.machine, entry, link);
  if (progress !== null)
    return link?.start.kind === "steady"
      ? `${progress.words}.`
      : progress.words;
  if (entry.reach.kind === "down")
    return `Out of reach since ${at(entry.reach.since)}: ${entry.reach.cause}.`;
  if (entry.reach.kind === "signedOut")
    return `Signed out of ${entry.machine}: sign in to it again to read it.`;
  if (entry.reach.kind === "stopped")
    return `${stoppedWords(entry.reach.at, now, viewer)}.`;
  return entry.lastConnected === null
    ? "Not connected, and not heard from yet."
    : `Not connected since ${at(entry.lastConnected)}.`;
};

const troubleOf = (
  groups: readonly ReportedGroup[],
  now: number,
  viewer: ViewerClock,
): readonly TroubleLine[] => {
  const at = (instant: string): string =>
    instantWords(Date.parse(instant), now, viewer);
  return [...groups]
    .sort((a, b) => Date.parse(b.lastSeen) - Date.parse(a.lastSeen))
    .map((group) => ({
      key: `${group.kind}:${group.reason}:${group.subject}`,
      words: group.words,
      about: `About ${group.subject}`,
      times: timesWords(group.count),
      when:
        group.count === 1
          ? `at ${at(group.lastSeen)}`
          : `first at ${at(group.firstSeen)}, last at ${at(group.lastSeen)}`,
      giveUp: group.giveUp,
    }));
};

const reportBody = (
  report: DaemonReport,
  here: BuildId | null,
  now: number,
  viewer: ViewerClock,
): HealthBody => {
  const restored = new Map(
    report.groups
      .filter(
        (group) => group.kind === "downloads" && group.reason === "reached",
      )
      .map((group) => [group.subject, Date.parse(group.lastSeen)]),
  );
  const trouble: ReportedGroup[] = [];
  const history: ReportedGroup[] = [];
  for (const group of report.groups) {
    const starting =
      group.kind === "link" &&
      (group.reason === "start" || group.reason === "look");
    const later =
      (restored.get(group.subject) ?? -Infinity) > Date.parse(group.lastSeen);
    const recovered =
      group.kind === "downloads" &&
      (group.reason === "reached" || (group.reason === "unreachable" && later));
    if (starting || recovered) history.push(group);
    else if (group.kind !== "start") trouble.push(group);
  }
  return {
    kind: "report",
    build: buildWords(report.build, here),
    since: instantWords(Date.parse(report.startedAt), now, viewer),
    started: `Started in ${ms(report.phases.reduce((total, phase) => total + phase.ms, 0))}`,
    phases: report.phases.map((phase) => ({
      name: phase.name,
      took: ms(phase.ms),
    })),
    trouble: troubleOf(trouble, now, viewer),
    history: troubleOf(history, now, viewer),
  };
};

const bodyOf = (
  entry: MachineEntry,
  link: MachineLink | null,
  reading: Reading,
  here: BuildId | null,
  now: number,
  viewer: ViewerClock,
): HealthBody => {
  if (entry.kind === "notConnected")
    return { kind: "out", words: outWords(entry, link, now, viewer) };
  if (reading.kind === "reading") return { kind: "reading" };
  if (reading.kind === "refused")
    return {
      kind: "refused",
      words: `Its report could not be read: ${reading.why}`,
    };
  return reportBody(reading.report, here, now, viewer);
};

const problemsWords = (count: number): string =>
  count === 1 ? "1 problem" : `${count} problems`;

const standingOf = (body: HealthBody, updating: boolean): Standing => {
  if (
    updating &&
    (body.kind === "out" ||
      (body.kind === "report" && body.trouble.length === 0))
  )
    return { tone: "off", words: "Updating" };
  if (body.kind === "reading")
    return { tone: "off", words: "Reading its report" };
  if (body.kind === "out") return { tone: "warn", words: "Not connected" };
  if (body.kind === "refused")
    return {
      tone: "warn",
      words: "Needs attention: its report could not be read",
    };
  if (body.trouble.length === 0) return { tone: "fine", words: "Healthy" };
  return {
    tone: "warn",
    words: `Needs attention: ${problemsWords(body.trouble.length)}`,
  };
};

const READING: Reading = { kind: "reading" };

const buildHere = (
  entries: readonly MachineEntry[],
  reads: ReadonlyMap<string, Reading>,
): BuildId | null => {
  const here = entries.find((entry) => entry.kind === "here");
  const reading = here === undefined ? undefined : reads.get(here.machine);
  return reading?.kind === "read" ? reading.report.build : null;
};

export const healthView = (
  entries: readonly MachineEntry[],
  links: readonly MachineLink[],
  reads: ReadonlyMap<string, Reading>,
  nameOf: (machine: string) => string,
  now: number,
  viewer: ViewerClock,
): readonly MachineHealth[] => {
  const here = buildHere(entries, reads);
  return inOrder(entries).map((entry) => {
    const link = links.find((one) => one.machine === entry.machine) ?? null;
    const body = bodyOf(
      entry,
      link,
      reads.get(entry.machine) ?? READING,
      here,
      now,
      viewer,
    );
    return {
      machine: entry.machine,
      name: nameOf(entry.machine),
      standing: standingOf(
        body,
        machineProgress(entry.machine, entry, link)?.kind === "updating",
      ),
      body,
    };
  });
};
