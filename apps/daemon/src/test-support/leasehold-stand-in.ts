// Stands in for the Leasehold worker and ends leases by its rule: one that nobody said is in use for its idle limit is asked for, and one nobody answers for in ten minutes is stopped with its data kept, or ends where nothing is kept.
import type { Json } from "../../../../packages/protocol/src/index";
import type { ResourceClient } from "../../../../packages/tend/src/tend";
import type { Clock } from "../../../../packages/world/src/index";

const MINUTE_MS = 60_000;
const ANSWER_WITHIN_MS = 10 * MINUTE_MS;
const FORGOTTEN_AFTER_MS = 30 * 24 * 60 * MINUTE_MS;

type Kept = {
  readonly id: string;
  readonly owner: string;
  readonly variant: string;
  readonly launch: Record<string, Json>;
  state: "ready" | "stopped" | "released";
  usedAt: number;
  askedAt: number | null;
  stoppedAt: number;
};

export type LeaseholdStandIn = {
  readonly client: ResourceClient;
  /** Each lease ever made, as it stands now. */
  leases(): readonly {
    readonly id: string;
    readonly owner: string;
    readonly state: string;
    readonly asked: boolean;
  }[];
  /** The most at once that each ask for a lease came with. */
  limits(): readonly (number | undefined)[];
  /** How often a holder was asked whether it still needs its lease. */
  asked(): number;
  /** The project the databases are built from changed. */
  projectChanges(): void;
  /** Every call fails with these words until they are taken back with null. */
  fails(why: string | null): void;
};

export const leaseholdStandIn = (
  clock: Pick<Clock, "now">,
  unused: "stops" | "ends",
): LeaseholdStandIn => {
  const kept: Kept[] = [];
  const named = new Map<string, number>();
  const limits: (number | undefined)[] = [];
  let asked = 0;
  let project = 0;
  let failing: string | null = null;
  const builtFrom = new Map<string, number>();

  const beat = (): void => {
    const now = clock.now();
    for (const lease of kept) {
      if (lease.state === "ready") {
        const limit = Number(lease.launch.idleMs);
        if (lease.askedAt === null && now - lease.usedAt >= limit) {
          lease.askedAt = lease.usedAt + limit;
          asked += 1;
        }
        if (lease.askedAt !== null && now - lease.askedAt >= ANSWER_WITHIN_MS) {
          lease.state = unused === "stops" ? "stopped" : "released";
          lease.stoppedAt = lease.askedAt + ANSWER_WITHIN_MS;
        }
      }
      if (
        lease.state === "stopped" &&
        now - named.get(lease.owner)! >= FORGOTTEN_AFTER_MS
      )
        lease.state = "released";
    }
  };

  const used = (lease: Kept): void => {
    lease.usedAt = clock.now();
    lease.askedAt = null;
    if (lease.state === "stopped") lease.state = "ready";
  };

  const rowOf = (lease: Kept): Record<string, Json> => ({
    id: lease.id,
    owner: lease.owner,
    pool: "supabase",
    state: lease.state,
    variant: lease.variant,
    reason: null,
    keep: false,
    position: null,
    port: lease.state === "ready" ? 35_022 : null,
    stoppedForMs:
      lease.state === "stopped" ? clock.now() - lease.stoppedAt : null,
    diskMb: lease.state === "stopped" ? 512 : null,
    ...(builtFrom.get(lease.id) === project ? {} : { projectChanged: true }),
    outputs:
      lease.state === "ready"
        ? {
            DATABASE_URL: `postgres://localhost/${lease.id}`,
            URL: `http://127.0.0.1:35022/${lease.id}`,
          }
        : null,
  });

  const SUMMARY = [
    "id",
    "owner",
    "state",
    "variant",
    "keep",
    "position",
    "port",
    "stoppedForMs",
    "diskMb",
  ];
  const summaryOf = (lease: Kept): Json =>
    Object.fromEntries(
      Object.entries(rowOf(lease)).filter(([key]) => SUMMARY.includes(key)),
    );

  const client: ResourceClient = async (name, args, context) => {
    if (failing !== null) throw new Error(failing);
    beat();
    const active = kept.filter((one) => one.state !== "released");
    const mine = active.filter((one) => one.owner === context.owner);
    if (name === "saved")
      return mine.map(({ id, state, variant, launch }) => ({
        id,
        state,
        variant,
        launch,
      }));
    if (context.owner !== "board") named.set(context.owner, clock.now());
    if (name === "held")
      return context.summary === true
        ? (context.owner === "board" ? active : mine).map(summaryOf)
        : mine.map(rowOf);
    if (name === "lease") {
      limits.push(context.limit);
      const same = mine.find((one) => one.variant === args.variant);
      if (same !== undefined) {
        used(same);
        return rowOf(same);
      }
      const made: Kept = {
        id: `l-${kept.length + 1}`,
        owner: context.owner,
        variant: String(args.variant),
        launch: context.launch ?? {},
        state: "ready",
        usedAt: clock.now(),
        askedAt: null,
        stoppedAt: 0,
      };
      kept.push(made);
      builtFrom.set(made.id, project);
      return rowOf(made);
    }
    const chosen =
      args.all === true ? mine : mine.filter((one) => one.id === args.lease);
    if (name === "release") {
      for (const one of chosen) one.state = "released";
      return args.all === true ? chosen.map(rowOf) : rowOf(chosen[0]!);
    }
    if (chosen[0] === undefined)
      throw new Error(`lease ${String(args.lease)} is not yours`);
    used(chosen[0]);
    return rowOf(chosen[0]);
  };

  return {
    client,
    leases: () => {
      beat();
      return kept.map(({ id, owner, state, askedAt }) => ({
        id,
        owner,
        state,
        asked: askedAt !== null,
      }));
    },
    limits: () => limits,
    asked: () => {
      beat();
      return asked;
    },
    projectChanges: () => {
      project += 1;
    },
    fails: (why) => {
      failing = why;
    },
  };
};
