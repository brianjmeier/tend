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
import { REVIEWER_ROLE } from "../../../../packages/view/src/safety-setup";
import { partKey } from "../runtime/stores";
import type { Doc } from "../state/index";

export const SETTINGS_ROLE = RoleId.spelled("settings-keeper");

export const TEND_PLANTS: readonly RoleId[] = [SETTINGS_ROLE];

export const TEND_GIVES_WORDS =
  "is the role of the gardens Tend keeps for Settings, and Tend alone gives it";

export const SETTINGS_NAME = "Settings";

export type JobHeld = {
  readonly job: SettingJob;
  readonly runs: readonly RoleId[];
};

export const JOB_GARDENS: readonly JobHeld[] = [
  { job: "safety", runs: [REVIEWER_ROLE] },
];

export const runsHeldBy = (job: SettingJob): readonly RoleId[] =>
  JOB_GARDENS.flatMap((one) => (one.job === job ? one.runs : []));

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

export type SettingsGardensRead =
  | { readonly kind: "none" }
  | { readonly kind: "read"; readonly gardens: SettingsGardens }
  | { readonly kind: "unread"; readonly why: string };

export const settingsGardensIn = (doc: Doc): SettingsGardensRead => {
  const raw = doc.part(SETTINGS_GARDENS);
  if (raw === null) return { kind: "none" };
  const read = decodeWith(settingsGardens, raw);
  return read.kind === "decoded"
    ? { kind: "read", gardens: read.value }
    : { kind: "unread", why: read.why };
};

export const UNPLANTED_WORDS = `Tend planted no Settings garden under Home: the code folder holds no role ${SETTINGS_ROLE}, which the gardens Tend keeps for Settings wear. Tend plants them as soon as the code folder holds it again.`;

export const unreadKeptWords = (why: string): string =>
  `Tend could not read which gardens it keeps for Settings (${why}), so it planted them again under Home.`;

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
  `${name} is ${keptWhat(kept)}, and is never ${act}: what it holds is changed on the Settings page`;

export const intoKeptWords = (name: string, kept: KeptGarden): string =>
  `${name} is ${keptWhat(kept)}, and holds only the gardens Tend plants in it`;

export const keeperHoldsWords = (name: string): string =>
  `${name} wears ${SETTINGS_ROLE}, the role of the gardens Tend keeps for Settings, and holds only the gardens Tend plants in it`;
