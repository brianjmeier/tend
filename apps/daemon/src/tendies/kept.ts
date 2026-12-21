import {
  decodeWith,
  list,
  RoleId,
  settingJob,
  struct,
  TendyId,
  type Json,
  type SettingJob,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import type { Doc } from "../state/index";

export const SETTINGS_ROLE = RoleId.spelled("settings");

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
