import {
  decodeWith,
  list,
  RoleId,
  settingJob,
  struct,
  TendyId,
  SETTING_JOB_WORDS,
  type Json,
  type KeptGarden,
  type SettingJob,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import type { Doc } from "../state/index";

export const SETTINGS_ROLE = RoleId.spelled("settings-keeper");

export const TEND_PLANTS: readonly RoleId[] = [SETTINGS_ROLE];

export const TEND_GIVES_WORDS =
  "is the role of the gardens Tend keeps for Settings, and Tend alone gives it";

export const SETTINGS_NAME = "Settings";

export const JOB_GARDENS: readonly SettingJob[] = ["safety"];

export type JobGarden = { readonly job: SettingJob; readonly garden: TendyId };

export type SettingsGardens = {
  readonly settings: TendyId;
  readonly jobs: readonly JobGarden[];
};

export const SETTINGS_GARDENS = partKey(["roster", "settings"]);

const settingsGardens = struct<SettingsGardens>({
  settings: TendyId,
  jobs: list(struct<JobGarden>({ job: settingJob, garden: TendyId })),
});

export const settingsGardensIn = (doc: Doc): SettingsGardens | null => {
  const raw = doc.part(SETTINGS_GARDENS);
  const read = raw === null ? null : decodeWith(settingsGardens, raw);
  return read?.kind === "decoded" ? read.value : null;
};

export const settingsGardensPart = (gardens: SettingsGardens): Json =>
  gardens as unknown as Json;

export const keptGardenIn = (
  gardens: SettingsGardens | null,
  id: TendyId,
): KeptGarden | null => {
  if (gardens === null) return null;
  if (gardens.settings === id) return { kind: "settings" };
  const job = gardens.jobs.find((one) => one.garden === id);
  return job === undefined ? null : { kind: "job", job: job.job };
};

const keptWhat = (kept: KeptGarden): string =>
  kept.kind === "settings"
    ? "the garden Tend keeps under Home for Settings"
    : `the garden Tend keeps in Settings for ${SETTING_JOB_WORDS[kept.job]}`;

export const keptStaysWords = (
  name: string,
  kept: KeptGarden,
  act: string,
): string =>
  `${name} is ${keptWhat(kept)}, and is never ${act}: change its settings on the Settings page, or tell its Tendy what to change`;

export const intoKeptWords = (name: string, kept: KeptGarden): string =>
  `${name} is ${keptWhat(kept)}, and holds only the gardens Tend plants in it`;
