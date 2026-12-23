import {
  decodeWith,
  list,
  struct,
  text,
  TendyId,
  type Decoder,
  type Json,
} from "../../protocol/src/index";
import { OVERLAY_ALLOWED_SETTING } from "../../protocol/src/overlay";
import type { MachineId } from "../../world/src/index";
import { getTendy, tendyAbove, type Roster, type RosterEntry } from "./ports";

/** An app of the computer the person sits at, allowed for one garden by their own press. */
export type AllowedApp = {
  readonly app: string;
  readonly developer: string;
  readonly in: string;
  readonly garden: TendyId;
  /** The garden it grew in when the person answered, or "" for Home's own. */
  readonly under: string;
  readonly machine: string;
  readonly bundle: string;
  readonly team: string;
};

export const ALLOWED_APPS = OVERLAY_ALLOWED_SETTING;

export const allowedApp: Decoder<AllowedApp> = struct<AllowedApp>({
  app: text,
  developer: text,
  in: text,
  garden: TendyId,
  under: text,
  machine: text,
  bundle: text,
  team: text,
});

/** Whether a kept record reads. One that does not allows nothing, and the others hold without it. */
export const readsAsAllowed = (kept: unknown): boolean =>
  decodeWith(allowedApp, kept as Json).kind === "decoded";

/** The allowed apps, without the records that do not read. */
export const allowedApps: Decoder<readonly AllowedApp[]> = {
  decode: (value, where, refuse) =>
    list(allowedApp).decode(
      Array.isArray(value) ? value.filter(readsAsAllowed) : value,
      where,
      refuse,
    ),
};

/** A garden as a yes names it: a garden that moved since is another one. */
export const gardenStanding = (
  entry: RosterEntry,
): { readonly under: string; readonly machine: MachineId } => ({
  under: tendyAbove(entry) ?? "",
  machine: entry.machine,
});

/** Whether two are the same yes, however the app or the garden was called when it was given. */
export const isSameYes = (one: AllowedApp, other: AllowedApp): boolean =>
  (["garden", "under", "machine", "bundle", "team"] as const).every(
    (key) => one[key] === other[key],
  );

export const isStanding = (roster: Roster, one: AllowedApp): boolean => {
  const entry = getTendy(roster, one.garden);
  if (entry === null) return false;
  const { under, machine } = gardenStanding(entry);
  return under === one.under && machine === one.machine;
};

/** The gardens whose answer about an app holds for a Tendy, its own first. Home's covers Home's own Tendy alone. */
export const gardensOver = (
  roster: Roster,
  tendy: TendyId,
): readonly TendyId[] => {
  const over: TendyId[] = [];
  let at = getTendy(roster, tendy);
  while (at !== null && !over.includes(at.id)) {
    const above = tendyAbove(at);
    if (above === null) return over.length === 0 ? [at.id] : over;
    over.push(at.id);
    at = getTendy(roster, above);
  }
  return [];
};

/** The ones whose yes holds. A machine names the parents of its own Tendies, so no yes reaches past the machine a Tendy runs on. */
const gardensAllowing = (
  roster: Roster,
  tendy: TendyId,
): readonly TendyId[] => {
  const over = gardensOver(roster, tendy);
  const here = getTendy(roster, tendy)?.machine;
  const edge = over.findIndex((one) => getTendy(roster, one)?.machine !== here);
  return edge === -1 ? over : over.slice(0, edge);
};

/** The garden a Tendy asks for: the one it stands in, or its own when only Home or another machine's garden is above it. */
export const gardenAskedFor = (
  roster: Roster,
  tendy: TendyId,
): RosterEntry | null => {
  const [own, above] = gardensAllowing(roster, tendy);
  const garden = above ?? own;
  return garden === undefined ? null : getTendy(roster, garden);
};

/** The apps the person allowed that this Tendy may see and use now. */
export const appsFor = (
  roster: Roster,
  kept: readonly AllowedApp[],
  tendy: TendyId,
): readonly AllowedApp[] => {
  const over = gardensAllowing(roster, tendy);
  return kept.filter(
    (one) => over.includes(one.garden) && isStanding(roster, one),
  );
};
