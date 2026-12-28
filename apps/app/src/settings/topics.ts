import {
  tendJobId,
  tendJobOf,
  type JobId,
  type ListedJob,
  type ListedSetting,
  type TendJob,
} from "../../../../packages/protocol/src/index";
import type { IconName } from "../kit/icons";

// Topic names describe the decision. Jobs still own the settings and their keepers.
export type Topic = {
  readonly key: string;
  readonly title: string;
  readonly group: string;
  readonly glyph: IconName;
  readonly job: JobId;
  readonly words: string;
  readonly scoped: boolean;
};

function topic(
  key: string,
  title: string,
  group: string,
  glyph: IconName,
  job: TendJob,
  words: string,
  scoped = false,
): Topic {
  return { key, title, group, glyph, job: tendJobId(job), words, scoped };
}

const WORK = "How Tend works";
const GARDENS = "Gardens";
const LINKS = "Connections";
const APP = "Personal";

export const PROGRAMS_TITLE = "Programs and models";

const core = [
  topic(
    "models",
    PROGRAMS_TITLE,
    WORK,
    "users",
    "models",
    "Choose a model, its backups and the accounts to try in order.",
    true,
  ),
  topic(
    "safety",
    "Safety and permissions",
    WORK,
    "shield",
    "safety",
    "Decide which calls need a review and which apps Tend can use.",
    true,
  ),
  topic(
    "pullRequests",
    "Pull requests and reviews",
    WORK,
    "comment",
    "pullRequests",
    "Choose which repositories get automatic reviews.",
    true,
  ),
  topic(
    "automations",
    "Automations and Backyard",
    WORK,
    "clock",
    "gardens",
    "Choose when Tend can start work on its own.",
    true,
  ),
  topic(
    "gardens",
    "Garden settings",
    GARDENS,
    "sprout",
    "gardens",
    "See what a garden follows and what it changes.",
  ),
  topic(
    "roles",
    "Roles and toolkits",
    GARDENS,
    "package",
    "gardens",
    "Choose tools and starting boards for each role.",
    true,
  ),
  topic(
    "repositories",
    "Repositories and storage",
    GARDENS,
    "folder",
    "gardens",
    "Choose a working repository and what Tend may clear to free space.",
    true,
  ),
  topic(
    "resources",
    "Development resources",
    GARDENS,
    "terminal",
    "machines",
    "Set limits for browsers, servers and databases.",
    true,
  ),
  topic(
    "accounts",
    "Accounts and secrets",
    LINKS,
    "key",
    "models",
    "Manage program sign-ins and keys kept by Home.",
  ),
  topic(
    "mcp",
    "MCP servers",
    LINKS,
    "grid",
    "machines",
    "Manage the servers and tools each machine makes available.",
  ),
  topic(
    "machines",
    "Machines",
    LINKS,
    "monitor",
    "machines",
    "Check connections and choose where Home runs.",
  ),
  topic(
    "phone",
    "Phone and relay",
    LINKS,
    "phone",
    "machines",
    "Pair a phone and manage its connection.",
  ),
  topic(
    "look",
    "Appearance and shortcuts",
    APP,
    "keyboard",
    "look",
    "Choose a theme and see your keyboard shortcuts.",
  ),
  topic(
    "voice",
    "Voice and screen",
    APP,
    "mic",
    "look",
    "Choose when Home can listen or see your screen.",
  ),
  topic(
    "updates",
    "Updates and setup",
    APP,
    "download",
    "look",
    "Check for updates and revisit setup.",
  ),
];

export const topicsFor = (jobs: readonly ListedJob[]): readonly Topic[] => [
  ...core,
  ...jobs
    .filter((job) => tendJobOf(job.id) === null)
    .map(({ id, name }) => ({
      key: "job/" + id,
      title: name,
      group: "Toolkits",
      glyph: "package" as const,
      job: id,
      words: "Settings provided by this toolkit.",
      scoped: true,
    })),
];

export const AUTO_FOR = "reviewers.autoReviewFor";
export const WATCH_HERE = "reviewers.watch";
export const PROGRESS = "reviewers.liveProgress";

const topicIds: Readonly<Record<string, string>> = {
  "roles.carry": "roles",
  "roles.listeners": "roles",
  "roles.board": "roles",
  "code.own": "roles",
  "models.spent": "accounts",
  "mcpProxy.servers": "mcp",
  "mcpProxy.offInPrograms": "mcp",
  automations: "automations",
  "snooze.role": "automations",
  "snooze.atOnce": "automations",
  repository: "repositories",
  "rebuildable.folders": "repositories",
  "rebuildable.freeUnder": "repositories",
  appearance: "look",
  "overlay.keys": "look",
  "overlay.on": "look",
  "overlay.excluded": "safety",
  "overlay.allowed": "safety",
  "first-run": "updates",
  "phone.on": "phone",
  "phone.relay": "phone",
  "phone.relay-here": "phone",
};

export const topicOf = (id: string, job?: JobId): string => {
  if (job && tendJobOf(job) === null) return "job/" + job;
  if (Object.hasOwn(topicIds, id)) return topicIds[id]!;
  if (id === "programs" || id.startsWith("models.")) return "models";
  if (id === "gate.safety" || id.startsWith("safety-rules.")) return "safety";
  if (id.startsWith("pr.") || id.startsWith("reviewers."))
    return "pullRequests";
  if (id.startsWith("overlay.")) return "voice";
  if (/^(browsers|servers|databases|tunnels)\./.test(id)) return "resources";
  return job ?? "machines";
};

export function destination(row: ListedSetting): string {
  if (row.setting.control.kind === "secret") return "accounts";
  if (row.from.kind === "machine") return topicOf(row.setting.id);
  return topicOf(row.setting.id, row.job.id);
}

export const jobTopic = (job: JobId): string => tendJobOf(job) ?? "job/" + job;
