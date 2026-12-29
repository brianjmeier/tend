import { refusesNothing, type SettingDeclaration } from "../declare";
import { MINUTE } from "./minute";

export type Limit = "maxRunning" | "idleLimit" | "maxCores" | "maxMemoryMb";

type Limited = Pick<
  SettingDeclaration,
  "label" | "default" | "control" | "refuses"
>;

const mostAtOnce = (
  label: string,
  byDefault: number,
  most: number,
): Limited => ({
  label,
  default: byDefault,
  control: { kind: "count", least: 1, most },
  refuses: refusesNothing,
});

const unusedFor = (label: string, byDefault: number): Limited => ({
  label,
  default: byDefault,
  control: { kind: "duration", least: MINUTE },
  refuses: refusesNothing,
});

export const NEVER_RELEASED = "never";

export const RELEASE_CHOICES: readonly string[] = [
  NEVER_RELEASED,
  "5",
  "15",
  "30",
  "60",
];

const RELEASE_OPTIONS = RELEASE_CHOICES.map((value) => ({
  value,
  words:
    value === NEVER_RELEASED ? "No idle timer" : `After ${value} minutes idle`,
}));

const LEAST_MB = 256;

const MOST_MB = 65536;

const memoryEach = (label: string, byDefault: number): Limited => ({
  label,
  default: byDefault,
  control: { kind: "count", least: LEAST_MB, most: MOST_MB },
  refuses: refusesNothing,
});

/** Everything Tend runs that a machine limits. A kind has the limits something can keep it to. */
const KINDS = {
  databases: {
    maxRunning: mostAtOnce("Databases at once", 8, 100),
    idleLimit: unusedFor(
      "Stop an unused database, keeping its data, after",
      120 * MINUTE,
    ),
    maxCores: {
      label: "Cores for each database (0: no limit)",
      default: 0,
      control: { kind: "count", least: 0, most: 256 },
      refuses: refusesNothing,
    },
    maxMemoryMb: {
      label:
        "Memory for each database, in MB (0: no limit). Docker ends one that takes more",
      default: 0,
      control: { kind: "count", least: 0, most: MOST_MB },
      refuses: (value) =>
        typeof value === "number" && value > 0 && value < LEAST_MB
          ? `it is 0 for no limit, or at least ${LEAST_MB} MB`
          : null,
    },
  },
  browsers: {
    maxRunning: mostAtOnce("Browsers at once", 4, 32),
    idleLimit: unusedFor("Close an unused browser after", 15 * MINUTE),
    maxMemoryMb: memoryEach(
      "Memory for each browser, in MB. Tend closes one that takes more",
      2048,
    ),
  },
  servers: {
    maxRunning: mostAtOnce("Servers at once", 4, 32),
    idleLimit: unusedFor("Stop an unused server after", 30 * MINUTE),
    maxMemoryMb: memoryEach(
      "Memory for each server, in MB. Tend stops one that takes more",
      2048,
    ),
  },
  agents: {
    maxRunning: mostAtOnce("Automatic agent turns at once", 8, 256),
    idleLimit: {
      label: "Stop a rested Tendy's program",
      default: NEVER_RELEASED,
      control: { kind: "select", options: RELEASE_OPTIONS },
      refuses: refusesNothing,
    },
  },
  commands: {
    maxRunning: mostAtOnce(
      "Heavy commands at once, such as builds and test runs",
      3,
      64,
    ),
  },
} satisfies Record<string, Partial<Record<Limit, Limited>>>;

export type Kind = keyof typeof KINDS;

export const QUEUE = "resources.queue";

export const limitId = (kind: Kind, limit: Limit): string =>
  `resources.${kind}.${limit}`;

export const isLimited = (kind: Kind, limit: Limit): boolean =>
  Object.hasOwn(KINDS[kind], limit);

/** What the person chooses for a machine: whether what Tendies start waits in line, and each limit. */
export const SETTINGS: readonly SettingDeclaration[] = [
  {
    id: QUEUE,
    label:
      "Queue work when busy and close idle agent programs when memory runs low",
    default: false,
    control: { kind: "toggle" },
    refuses: refusesNothing,
    shownOn: "page",
    job: "machines",
    critical: null,
  },
  ...Object.entries(KINDS).flatMap(([kind, limits]) =>
    Object.entries(limits).map(([limit, limited]) => ({
      ...limited,
      id: limitId(kind as Kind, limit as Limit),
      shownOn: "page" as const,
      job: "machines",
      critical: null,
    })),
  ),
];
