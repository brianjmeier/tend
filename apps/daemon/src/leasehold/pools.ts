import { TendyId } from "../../../../packages/protocol/src/index";
import { ToolkitId } from "../../../../packages/tend/src/ids";
import { openTend } from "../../../../packages/tend/src/tend";
import type {
  Guest,
  GuestAction,
  GuestPool,
} from "../../../../packages/tend/src/leases/guests";
import { guests as browsers } from "../../../../toolkits/browsers/index";
import { guests as servers } from "../../../../toolkits/servers/index";
import { guests as databases } from "../../../../toolkits/databases/index";
import type { Runtime } from "../runtime/index";

// This is the complete allowlist. Only the host maps pool names to tools.
// Unused, a database stops with its data kept. A browser or server ends, and what the person was shown there is gone.
const POOLS = {
  chrome: { id: "browsers", pool: browsers, unused: "ends" },
  supabase: { id: "databases", pool: databases, unused: "stops" },
  server: { id: "servers", pool: servers, unused: "ends" },
} as const;
export type Pool = keyof typeof POOLS;
const names = Object.keys(POOLS) as Pool[];
export const LEASED = Object.values(POOLS).map(({ id, unused }) => ({
  toolkit: id,
  unused,
}));
const local = TendyId.spelled("leasehold");

// Every operation runs inside one toolkit hand. Session code has no access
// to native tools or the underlying store.
export type BoundPool = {
  call(guest: Guest, action: GuestAction): ReturnType<GuestPool["call"]>;
};

export function poolRegistry({
  running,
  root,
  available,
  granted,
}: {
  running: Pick<Runtime, "toolkitHand">;
  root: () => TendyId | null;
  available: (id: ToolkitId) => boolean;
  granted: (tendy: TendyId, tool: string) => boolean;
}) {
  const enabled = (name: Pool) => available(ToolkitId.spelled(POOLS[name].id));
  const pools = (tendy: TendyId | null = null) =>
    names
      .filter(
        (name) =>
          enabled(name) &&
          (tendy === null ||
            (granted(tendy, POOLS[name].id + ".lease") &&
              granted(tendy, POOLS[name].id + ".held"))),
      )
      .map((name) => ({ name, variants: POOLS[name].pool.variants }));
  const withPool = async <T>(
    name: Pool,
    work: (pool: BoundPool) => Promise<T>,
  ): Promise<T> => {
    const { pool, id } = POOLS[name];
    const opened = openTend(
      running.toolkitHand(root() ?? local, ToolkitId.spelled(id)),
    );
    try {
      return await work({
        call: (guest, action) => pool.call(opened.tend, guest, action),
      });
    } finally {
      opened.end();
    }
  };

  return {
    pools,
    withPool,
    find(value: unknown) {
      const name = names.find((one) => one === value && enabled(one));
      return name ? { name, ...POOLS[name] } : null;
    },
  };
}
export type Registry = ReturnType<typeof poolRegistry>;
