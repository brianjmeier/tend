import {
  SWEEP_LOOK_MS,
  isRecord,
  sweepsOf,
  type Json,
  type Sweeps,
} from "tend";
import { SEED_LIMIT_MS, START_LIMIT_MS } from "./supabase";

export { SWEEP_LOOK_MS };
export const SWEEP_GRACE_MS = START_LIMIT_MS + SEED_LIMIT_MS;

// Existing Tend installations store "project". Normalize it at the store
// boundary so the board and cleanup worker always use the same SDK records.
export function readSweeps(kept: Json | null): Sweeps {
  if (!isRecord(kept) || !Array.isArray(kept.swept)) return sweepsOf(kept);
  return sweepsOf({
    ...kept,
    swept: kept.swept.map((one: Json) => {
      if (!isRecord(one) || !("project" in one)) return one;
      const { project, ...rest } = one;
      return { ...rest, id: project ?? "" };
    }),
  });
}

export const writeSweeps = ({ machines, swept }: Sweeps): Json => ({
  machines,
  swept: swept.map(({ id, ...rest }) => ({ ...rest, project: id })),
});
