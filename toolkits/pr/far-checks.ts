import {
  refusal,
  type ListenerDeclaration,
  type Outcome,
  type Tend,
  type TendyId,
} from "tend";

import { lookRefusing } from "../github/client";
import { owedIn, recheck, type Owed, type OwedAt } from "./far";
import { settleMoved } from "./landing";
import { SETTLED } from "./reads";
import { named } from "./send";

export const FAR_CHECK_MS = 5 * 60_000;

const TENDY = "tendy:";

const BY_TEND = "tend";

const takenOffWords = (owed: Owed, why: string): string =>
  `${named(owed.waits)} no longer waits for ${named(owed.on)}: Tend read the linked machines again after it was kept, and ${why}, so Tend took it back off.`;

const toldSetter = async (
  tend: Tend,
  owed: Owed,
  why: string,
): Promise<string | null> => {
  if (!owed.reason.by.startsWith(TENDY)) return null;
  const tendy = owed.reason.by.slice(TENDY.length) as TendyId;
  if (!tend.roster().entries.some((entry) => entry.id === tendy)) return null;
  const told = await tend.mail(tendy, takenOffWords(owed, why));
  return told.kind === "refused"
    ? `${named(owed.waits)}: its setter was not told the wait came off: ${told.refusal.why}`
    : null;
};

const checkedOnce = async (
  tend: Tend,
  { key, owed }: OwedAt,
): Promise<readonly string[]> => {
  const checked = await recheck(tend, { key, owed }, "keep");
  if (checked.kind === "refused")
    return [
      `${named(owed.waits)} waiting for ${named(owed.on)} is still to be read against the linked machines: ${checked.why}`,
    ];
  if (checked.kind !== "undone") return [];
  const settled =
    checked.moved === null
      ? null
      : await settleMoved(
          tend,
          checked.moved,
          BY_TEND,
          tend.world.clock.now(),
          "atNextLook",
        );
  const told = await toldSetter(tend, owed, checked.why);
  return [
    ...(settled !== null && settled.kind === "refused"
      ? [`${named(owed.waits)} came off, but ${settled.why}`]
      : []),
    ...(told === null ? [] : [told]),
  ];
};

const checkAll = async (
  tend: Tend,
  owed: readonly OwedAt[],
): Promise<Outcome> => {
  const troubles: string[] = [];
  for (const one of owed) troubles.push(...(await checkedOnce(tend, one)));
  return troubles.length === 0
    ? SETTLED
    : {
        kind: "failed",
        refusal: refusal(lookRefusing(tend, "look"), troubles.join("; ")),
      };
};

const owedNow = async (tend: Tend): Promise<readonly OwedAt[] | null> => {
  const owed = await owedIn(tend);
  return owed.length === 0 ? null : owed;
};

// A wait kept here whose second read of the linked machines never finished is read again until it is, also after a restart.
export const farChecks: ListenerDeclaration<readonly OwedAt[]> = {
  id: "far-checks",
  every: FAR_CHECK_MS,
  when: owedNow,
  then: checkAll,
};
