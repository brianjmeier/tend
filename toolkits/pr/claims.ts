import { stampOf as stamp, type Tend } from "tend";

import type { PrRef } from "./reads";
import { changeAt, keyOf, RECORD_PREFIX, type Claim } from "./record";
import { invalid, named, wrote, type Wrote } from "./send";

export const MOST_MINUTES = 24 * 60;

const MINUTE_MS = 60_000;

const claimer = (tend: Tend): string | null =>
  tend.caller.kind === "tendy" ? tend.caller.who.tendy : null;

const notATendy = (tend: Tend, call: string): string =>
  `only a Tendy claims a pull request, and ${tend.caller.kind === "person" ? "the person" : "Tend's own code"} called ${call}`;

const onRoster = (tend: Tend, tendy: string): boolean =>
  tend.roster().entries.some((entry) => entry.id === tendy);

const holds = (tend: Tend, claim: Claim | null, now: number): claim is Claim =>
  claim !== null && claim.until > now && onRoster(tend, claim.tendy);

const holderOf = (
  tend: Tend,
  claim: Claim,
): { readonly tendy: string; readonly name: string } => ({
  tendy: claim.tendy,
  name:
    tend.roster().entries.find((entry) => entry.id === claim.tendy)?.name ??
    claim.tendy,
});

type Claimed = { readonly yours: boolean; readonly held: Claim };

export const claim = async (
  tend: Tend,
  ref: PrRef,
  minutes: number,
): Promise<Wrote> => {
  const me = claimer(tend);
  if (me === null) return invalid(notATendy(tend, "pr.claim"));
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MOST_MINUTES)
    return invalid(
      `minutes is a whole number from 1 to ${MOST_MINUTES}; ${minutes} is not`,
    );
  const now = tend.world.clock.now();
  const changed = await changeAt<Claimed>(tend, keyOf(ref), (record) => {
    const standing = record.claim;
    if (holds(tend, standing, now) && standing.tendy !== me)
      return { record, value: { yours: false, held: standing } };
    const held = { tendy: me, until: now + minutes * MINUTE_MS };
    return { record: { ...record, claim: held }, value: { yours: true, held } };
  });
  if (changed.kind === "refused") return changed;
  const { yours, held } = changed.value;
  return yours
    ? wrote({ yours, until: stamp(held.until) })
    : wrote({ yours, by: holderOf(tend, held), until: stamp(held.until) });
};

export const release = async (tend: Tend, ref: PrRef): Promise<Wrote> => {
  const me = claimer(tend);
  if (me === null) return invalid(notATendy(tend, "pr.release"));
  const changed = await changeAt(tend, keyOf(ref), (record) =>
    record.claim?.tendy === me
      ? { record: { ...record, claim: null }, value: true }
      : { record, value: false },
  );
  if (changed.kind === "refused") return changed;
  return changed.value
    ? wrote({ released: true })
    : wrote({ released: false, why: `you hold no claim on ${named(ref)}` });
};

export const endClaims = async (tend: Tend, tendy: string): Promise<void> => {
  const keys = (await tend.store.keys()).filter((key) =>
    key.startsWith(RECORD_PREFIX),
  );
  await Promise.all(
    keys.map((key) =>
      changeAt(tend, key, (record) => ({
        record:
          record.claim?.tendy === tendy ? { ...record, claim: null } : record,
        value: null,
      })),
    ),
  );
};
