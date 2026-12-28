import {
  SETTINGS_TOPICS,
  tendJobId,
  tendJobOf,
  topicOfJob,
  type JobId,
  type ListedJob,
  type SettingsTopic,
  type TendJob,
  type TopicKey,
} from "../../../../packages/protocol/src/index";
import type { IconName } from "../kit/icons";

// Topic names describe the decision. Jobs still own the settings and their keepers.
export type Topic = {
  readonly key: TopicKey;
  readonly title: string;
  readonly group: string;
  readonly glyph: IconName;
  readonly job: JobId;
  readonly words: string;
  readonly scoped: boolean;
};

function topic(
  key: SettingsTopic,
  group: string,
  glyph: IconName,
  job: TendJob,
  words: string,
  scoped = false,
): Topic {
  return {
    key,
    title: SETTINGS_TOPICS[key],
    group,
    glyph,
    job: tendJobId(job),
    words,
    scoped,
  };
}

const WORK = "How Tend works";
const GARDENS = "Gardens";
const LINKS = "Connections";
const APP = "Personal";

const core = [
  topic(
    "models",
    WORK,
    "users",
    "models",
    "Choose a model, its backups and the accounts to try in order.",
    true,
  ),
  topic(
    "safety",
    WORK,
    "shield",
    "safety",
    "Decide which calls need a review and which apps Tend can use.",
    true,
  ),
  topic(
    "pullRequests",
    WORK,
    "comment",
    "pullRequests",
    "Choose which repositories get automatic reviews.",
    true,
  ),
  topic(
    "automations",
    WORK,
    "clock",
    "gardens",
    "Choose when Tend can start work on its own.",
    true,
  ),
  topic(
    "gardens",
    GARDENS,
    "sprout",
    "gardens",
    "See what a garden follows and what it changes.",
  ),
  topic(
    "roles",
    GARDENS,
    "package",
    "gardens",
    "Choose tools and starting boards for each role.",
    true,
  ),
  topic(
    "repositories",
    GARDENS,
    "folder",
    "gardens",
    "Choose a working repository and what Tend may clear to free space.",
    true,
  ),
  topic(
    "resources",
    GARDENS,
    "terminal",
    "machines",
    "Set limits for browsers, servers, databases and heavy commands.",
    true,
  ),
  topic(
    "accounts",
    LINKS,
    "key",
    "models",
    "Manage program sign-ins and keys kept by Home.",
  ),
  topic(
    "mcp",
    LINKS,
    "grid",
    "machines",
    "Manage the servers and tools each machine makes available.",
  ),
  topic(
    "machines",
    LINKS,
    "monitor",
    "machines",
    "Check connections and choose where Home runs.",
  ),
  topic(
    "phone",
    LINKS,
    "phone",
    "machines",
    "Pair a phone and manage its connection.",
  ),
  topic(
    "look",
    APP,
    "keyboard",
    "look",
    "Choose a theme and see your keyboard shortcuts.",
  ),
  topic(
    "voice",
    APP,
    "mic",
    "look",
    "Choose when Home can listen or see your screen.",
  ),
  topic(
    "updates",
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
      key: topicOfJob(id),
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
