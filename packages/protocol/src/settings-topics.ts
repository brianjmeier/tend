import type { JobId } from "./ids";
import {
  tendJobId,
  tendJobOf,
  type ListedJob,
  type ListedSetting,
  type TendJob,
} from "./settings";

export type SettingsTopic =
  | TendJob
  | "automations"
  | "roles"
  | "repositories"
  | "resources"
  | "accounts"
  | "mcp"
  | "phone"
  | "voice"
  | "updates";

/** The topics of the Settings page, by the name it shows. A text that sends someone to Settings takes the name from here. */
export const SETTINGS_TOPICS: Readonly<Record<SettingsTopic, string>> = {
  models: "Programs and models",
  safety: "Safety and permissions",
  pullRequests: "Pull requests and reviews",
  automations: "Automations and Backyard",
  gardens: "Garden settings",
  roles: "Roles and toolkits",
  repositories: "Repositories and storage",
  resources: "Resources",
  accounts: "Accounts and secrets",
  mcp: "MCP servers",
  machines: "Machines",
  phone: "Phone and relay",
  look: "Appearance and shortcuts",
  voice: "Voice and screen",
  updates: "Updates and setup",
};

/** A job of Tend's own is named for the topic that opens on it. */
export const tendJobListed = (job: TendJob): ListedJob => ({
  id: tendJobId(job),
  name: SETTINGS_TOPICS[job],
});

const TOPIC_BY_ID: ReadonlyMap<string, SettingsTopic> = new Map([
  ["roles.carry", "roles"],
  ["roles.listeners", "roles"],
  ["roles.board", "roles"],
  ["code.own", "roles"],
  ["mcpProxy.servers", "mcp"],
  ["mcpProxy.offInPrograms", "mcp"],
  ["automations", "automations"],
  ["snooze.role", "automations"],
  ["snooze.atOnce", "automations"],
  ["repository", "repositories"],
  ["rebuildable.folders", "repositories"],
  ["rebuildable.freeUnder", "repositories"],
  ["appearance", "look"],
  ["overlay.keys", "look"],
  ["overlay.on", "look"],
  ["overlay.excluded", "safety"],
  ["overlay.allowed", "safety"],
  ["first-run", "updates"],
  ["phone.on", "phone"],
  ["phone.relay", "phone"],
  ["phone.relay-here", "phone"],
]);

export type ToolkitTopic = `job/${string}`;

export type TopicKey = SettingsTopic | ToolkitTopic;

export const topicOfJob = (job: JobId): TopicKey =>
  tendJobOf(job) ?? `job/${job}`;

export const topicOfId = (id: string, job: JobId | null): TopicKey => {
  if (job !== null && tendJobOf(job) === null) return topicOfJob(job);
  const own = TOPIC_BY_ID.get(id);
  if (own !== undefined) return own;
  if (id === "programs" || id.startsWith("models.")) return "models";
  if (id === "gate.safety" || id.startsWith("safety-rules.")) return "safety";
  if (id.startsWith("pr.") || id.startsWith("reviewers."))
    return "pullRequests";
  if (id.startsWith("overlay.")) return "voice";
  if (id.startsWith("resources.")) return "resources";
  if (/^(browsers|servers|databases|tunnels)\./.test(id)) return "roles";
  return job === null ? "machines" : topicOfJob(job);
};

const topicOf = (
  setting: Pick<ListedSetting["setting"], "id"> & {
    readonly control: { readonly kind: string };
  },
  job: JobId | null,
): TopicKey =>
  setting.control.kind === "secret" ? "accounts" : topicOfId(setting.id, job);

export const topicOfSetting = (row: ListedSetting): TopicKey =>
  topicOf(row.setting, row.from.kind === "machine" ? null : row.job.id);

/** Where a setting stands whose job nobody declares: Tend lists it with its garden settings. */
export const undeclaredTopicName = (
  setting: Parameters<typeof topicOf>[0],
): string => {
  const topic = topicOf(setting, tendJobId("gardens"));
  return SETTINGS_TOPICS[isTendsTopic(topic) ? topic : "gardens"];
};

const isTendsTopic = (topic: TopicKey): topic is SettingsTopic =>
  Object.hasOwn(SETTINGS_TOPICS, topic);

/** The topic a setting is under, by the name the page shows: a toolkit's job names its own. */
export const topicNameOf = (row: ListedSetting): string => {
  const topic = topicOfSetting(row);
  return isTendsTopic(topic) ? SETTINGS_TOPICS[topic] : row.job.name;
};
