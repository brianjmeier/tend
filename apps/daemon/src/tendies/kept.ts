import {
  decodeWith,
  JobId,
  list,
  RoleId,
  struct,
  TendyId,
  type Json,
  type KeptGarden,
  type Skill,
} from "../../../../packages/protocol/src/index";
import type { Holding } from "../../../../packages/tend/src/holding";
import { partKey } from "../runtime/stores";
import type { Doc } from "../state/index";

export const SETTINGS_ROLE = RoleId.spelled("settings-keeper");

export const TEND_PLANTS: readonly RoleId[] = [SETTINGS_ROLE];

export const TEND_GIVES_WORDS =
  "is the role of the gardens Tend keeps for Settings, and Tend alone gives it";

export const SETTINGS_NAME = "Settings";

export type JobGarden = { readonly job: JobId; readonly garden: TendyId };

export type SettingsGardens = {
  readonly settings: TendyId;
  readonly jobs: readonly JobGarden[];
};

export const SETTINGS_GARDENS = partKey(["roster", "settings"]);

const settingsGardens = struct<SettingsGardens>({
  settings: TendyId,
  jobs: list(struct<JobGarden>({ job: JobId, garden: TendyId })),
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

export const jobGoneWords = (name: string): string =>
  `The toolkit that declares the job ${name} is not loaded, so Tend archived its garden. Load that toolkit again and the garden comes back.`;

export const jobGoneClosedWords = (name: string): string =>
  `the toolkit that declares the job ${name} is not loaded, so nothing ${name} proposed was written: load that toolkit again and its garden comes back`;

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

const keptWhat = (name: string, kept: KeptGarden): string =>
  kept.kind === "settings"
    ? "the garden Tend keeps under Home for Settings"
    : `the garden Tend keeps in Settings for ${name}`;

export const keptStaysWords = (
  name: string,
  kept: KeptGarden,
  act: string,
): string =>
  `${name} is ${keptWhat(name, kept)}, and is never ${act}: what it holds is changed on the Settings page`;

export const intoKeptWords = (name: string, kept: KeptGarden): string =>
  `${name} is ${keptWhat(name, kept)}, and holds only the gardens Tend plants in it`;

export const keeperHoldsWords = (name: string): string =>
  `${name} wears ${SETTINGS_ROLE}, the role of the gardens Tend keeps for Settings, and holds only the gardens Tend plants in it`;

export const keepersHolding = <H extends Holding>(
  holding: H,
  skillOf: (job: JobId) => Skill | null,
): H => ({
  ...holding,
  holds: (entry) => {
    const held = holding.holds(entry);
    const skill = entry.kept.kind === "job" ? skillOf(entry.kept.job) : null;
    return skill === null || held.skills.some((one) => one.name === skill.name)
      ? held
      : { ...held, skills: [...held.skills, skill] };
  },
});
