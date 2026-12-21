import {
  decodedOr,
  defineToolkit,
  done,
  list,
  refusesNothing,
  refused,
  struct,
  text,
  valueOf,
  whole,
  type Json,
  type Tend,
} from "tend";

type Lease = {
  readonly tendy: string;
  readonly database: string;
  readonly usedAt: number;
};

const lease = struct<Lease>({ tendy: text, database: text, usedAt: whole });

const leasesOf = (kept: Json | null): readonly Lease[] =>
  decodedOr(list(lease), kept, []);

const leasesIn = async (tend: Tend): Promise<readonly Lease[]> =>
  leasesOf(await tend.store.get("leases"));

const changeLeases = (
  tend: Tend,
  change: (held: readonly Lease[]) => readonly Lease[],
) =>
  tend.store.update("leases", (kept) =>
    change(leasesOf(kept)).map((held) => ({ ...held })),
  );

const idleLeases = async (tend: Tend): Promise<readonly Lease[] | null> => {
  const limit = tend.setting("databases.idleLimit", whole);
  if (limit.kind === "refused") throw new Error(limit.refusal.why);
  const now = tend.world.clock.now();
  const idle = (await leasesIn(tend)).filter(
    (held) => now - held.usedAt > limit.value,
  );
  return idle.length === 0 ? null : idle;
};

const takeBack = async (tend: Tend, idle: readonly Lease[]) => {
  const taken = new Set(idle.map((held) => held.database));
  await changeLeases(tend, (held) =>
    held.filter((one) => !taken.has(one.database)),
  );
  return { kind: "settled" } as const;
};

export default defineToolkit({
  id: "databases",
  name: "Databases",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [
    {
      shownOn: "page",
      job: "machines",
      id: "databases.idleLimit",
      label: "Take a database back after it sits unused this many milliseconds",
      default: 86_400_000,
      control: { kind: "json" },
      critical: null,
      refuses: refusesNothing,
    },
  ],
  secrets: [],
  tools: {
    lease: {
      says: "Leases a database to the calling Tendy and answers its name; a Tendy that holds one gets the same one back.",
      input: {},
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend) => {
        if (tend.caller.who.kind !== "tendy")
          return refused("denied", "a database is leased to a Tendy");
        const tendy = tend.caller.who.tendy;
        const now = tend.world.clock.now();
        const leased = { database: "" };
        const written = await changeLeases(tend, (held) => {
          leased.database =
            held.find((one) => one.tendy === tendy)?.database ??
            `db-${held.length + 1}`;
          return [
            ...held.filter((one) => one.tendy !== tendy),
            { tendy, database: leased.database, usedAt: now },
          ];
        });
        return written.kind === "written"
          ? done("database", leased.database)
          : refused("gone", "the call ended before the lease was kept");
      },
    },
    held: {
      says: "The database the calling Tendy holds, or null.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) => {
        const who = tend.caller.who;
        const own = (await leasesIn(tend)).find(
          (one) => who.kind === "tendy" && one.tendy === who.tendy,
        );
        return done("database", own?.database ?? null);
      },
    },
    release: {
      says: "Gives the calling Tendy's database back.",
      input: {},
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend) => {
        const who = tend.caller.who;
        await changeLeases(tend, (held) =>
          held.filter((one) => who.kind !== "tendy" || one.tendy !== who.tendy),
        );
        return done("released", true);
      },
    },
  },
  listens: [
    {
      id: "take-back-idle",
      every: 3_600_000,
      when: idleLeases,
      then: takeBack,
    },
  ],
  words: {},
  publishes: {
    leases: {
      shape: "list",
      every: 60_000,
      read: async (tend) => ({
        from: "databases",
        groups: [{ name: "databases", waits: false }],
        items: (await leasesIn(tend)).map((held) => ({
          id: held.database,
          title: held.database,
          end: held.tendy,
          word: null,
          tone: "plain",
          group: "databases",
          tags: [],
          progress: null,
        })),
      }),
    },
  },
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async (tend, { tendy }) => {
    await changeLeases(tend, (held) =>
      held.filter((one) => one.tendy !== tendy),
    );
  },
});

export const databases = {
  held: async (tend: Tend): Promise<string | null> => {
    const held = valueOf(
      await tend.call("databases.held", {}),
      "database",
      text,
    );
    return held.kind === "value" ? held.value : null;
  },
};
