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
    maxRunning: mostAtOnce(
      "The most databases running or being built at once on this machine",
      8,
      100,
    ),
    idleLimit: unusedFor(
      "Stop a database, keeping its data, once it and its Tendy sit unused this long",
      120 * MINUTE,
    ),
    maxCores: {
      label: "The most cores each database may use, or 0 for no limit",
      default: 0,
      control: { kind: "count", least: 0, most: 256 },
      refuses: refusesNothing,
    },
    maxMemoryMb: {
      label:
        "The most memory (MB) each database may take before Docker ends it, or 0 for no limit",
      default: 0,
      control: { kind: "count", least: 0, most: MOST_MB },
      refuses: (value) =>
        typeof value === "number" && value > 0 && value < LEAST_MB
          ? `it is 0 for no limit, or at least ${LEAST_MB} MB`
          : null,
    },
  },
  browsers: {
    maxRunning: mostAtOnce(
      "The most browsers running or starting at once on this machine",
      4,
      32,
    ),
    idleLimit: unusedFor(
      "Reclaim a browser once it and its Tendy sit unused this long",
      15 * MINUTE,
    ),
    maxMemoryMb: memoryEach(
      "Maximum memory (MB) per leased browser before Tend stops it to protect this machine",
      2048,
    ),
  },
  servers: {
    maxRunning: mostAtOnce(
      "The most servers running or starting at once on this machine",
      4,
      32,
    ),
    idleLimit: unusedFor(
      "Reclaim a server once it and its Tendy sit unused this long",
      30 * MINUTE,
    ),
    maxMemoryMb: memoryEach(
      "Maximum memory (MB) per leased dev server before Tend stops it to protect this machine",
      2048,
    ),
  },
  commands: {
    maxRunning: mostAtOnce(
      "How many heavy commands run at once on this machine while the others wait",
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
      "Make heavy commands, such as builds and test runs, wait in line, and start no database, browser or server while this machine is full",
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
