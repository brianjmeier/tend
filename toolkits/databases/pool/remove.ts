import {
  resourcePools,
  thrownWords as wordsOf,
  type Ending,
  type Outcome,
  type Tend,
} from "tend";

import {
  claimedToLeave,
  released,
  unremoved,
  withLease,
  type Lease,
} from "../lease";
import { projectOf, remove } from "../supabase";

import {
  SETTLED,
  change,
  driverOf,
  callerTendy,
  failedOutcome,
  withProject,
} from "./context";
import { blockCleared } from "./workspace";

type Left =
  | { readonly kind: "left alone" }
  | { readonly kind: "unremoved"; readonly words: string }
  | { readonly kind: "removed"; readonly cleared: string | null };

const left = (tend: Tend, tendy: string): Promise<Left> =>
  withProject<Left>(tend, projectOf(tendy), { kind: "left alone" }, () =>
    removeClaimed(tend, tendy),
  );

const removeClaimed = async (tend: Tend, tendy: string): Promise<Left> => {
  const at = tend.world.clock.now();
  const claimed = await change(tend, (leases) => {
    const now = leases[tendy] ?? null;
    const trying = now === null ? null : claimedToLeave(now, at);
    return [
      trying === null ? leases : withLease(leases, tendy, trying),
      trying,
    ];
  });
  if (claimed.kind !== "written" || claimed.value === null)
    return { kind: "left alone" };
  const own = claimed.value;
  try {
    await remove(driverOf(tend), own.workdir, projectOf(tendy));
  } catch (error) {
    const why = wordsOf(error);
    const failedAt = tend.world.clock.now();
    const failed = await change(tend, (leases) => {
      const now = leases[tendy] ?? null;
      const next = now === null ? null : unremoved(now, failedAt, why);
      return [
        next === null ? leases : withLease(leases, tendy, next.lease),
        next,
      ];
    });
    return {
      kind: "unremoved",
      words:
        failed.kind === "written" && failed.value !== null
          ? failed.value.words
          : `could not be removed: ${why}`,
    };
  }
  const dropped = await change(tend, (leases) => {
    const now = leases[tendy] ?? null;
    if (now === null || now.state.kind === "leaving")
      return [withLease(leases, tendy, null), true];
    return [
      withLease(leases, tendy, { ...now, built: null, block: null }),
      false,
    ];
  });
  return {
    kind: "removed",
    cleared:
      dropped.kind === "written" && dropped.value
        ? await blockCleared(tend, own.envFile)
        : null,
  };
};

export const removed = async (tend: Tend, seen: Lease): Promise<Outcome> => {
  const gone = await left(tend, seen.tendy);
  if (gone.kind === "unremoved")
    return failedOutcome(
      `${seen.tendy === callerTendy(tend) ? "your database" : `the database ${seen.tendy} left behind`} ${gone.words}`,
    );
  return gone.kind === "removed" && gone.cleared !== null
    ? failedOutcome(gone.cleared)
    : SETTLED;
};

export const markedLeaving = (
  tend: Tend,
  tendy: string,
): Promise<resourcePools.Changed<null>> =>
  change(
    tend,
    (leases) => {
      const own = leases[tendy] ?? null;
      return [
        own === null ? leases : withLease(leases, tendy, released(own)),
        null,
      ];
    },
    { name: "release", owner: tendy },
  );

export const ended = async (tend: Tend, { tendy }: Ending): Promise<void> => {
  await markedLeaving(tend, tendy);
  const gone = await left(tend, tendy);
  if (gone.kind === "removed" && gone.cleared !== null)
    throw new Error(gone.cleared);
};
