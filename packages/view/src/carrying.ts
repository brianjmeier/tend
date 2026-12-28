import {
  isRecord,
  roleNameIn,
  type Carriable,
  type CarryRole,
  type Carrying,
  type Json,
  RoleId,
  type RolesCarried,
  type TendyId,
  ToolkitId,
} from "../../protocol/src/index";

export type CarriedReading =
  | { readonly kind: "reading" }
  | { readonly kind: "read"; readonly carried: RolesCarried }
  | { readonly kind: "refused"; readonly why: string };

export type Pair = { readonly role: RoleId; readonly toolkit: ToolkitId };

export type CarryLine = {
  readonly toolkit: ToolkitId;
  readonly name: string;
  readonly words: string;
  readonly fault: string | null;
  readonly removes: Pair | null;
};

export type CarryOffer = {
  readonly toolkit: ToolkitId;
  readonly label: string;
};

export type CarryAdds =
  | { readonly kind: "offers"; readonly offers: readonly CarryOffer[] }
  | { readonly kind: "none"; readonly words: string }
  | { readonly kind: "gone" };

export type CarryRow = {
  readonly role: RoleId;
  readonly name: string;
  readonly gone: string | null;
  readonly lines: readonly CarryLine[];
  readonly adds: CarryAdds;
};

export type RoleOffer = { readonly role: RoleId; readonly label: string };

export type CarryView =
  | { readonly kind: "reading"; readonly words: string }
  | { readonly kind: "refused"; readonly words: string }
  | {
      readonly kind: "read";
      readonly none: string | null;
      readonly rows: readonly CarryRow[];
      readonly roles: readonly RoleOffer[];
    };

const READING = "Reading what each role carries here.";

const NONE_ADDED = "No toolkit is added to a role here.";

type Seen = {
  readonly roles: readonly CarryRole[];
  readonly here: TendyId;
  readonly nameOf: (at: TendyId) => string;
  readonly carriable: readonly Carriable[];
};

const roleName = (seen: Seen, role: RoleId): string =>
  roleNameIn(seen.roles, role);

const placeWords = (seen: Seen, at: TendyId): string =>
  at === seen.here ? "here" : `in ${seen.nameOf(at)}`;

const sourceWords = (seen: Seen, one: Carrying): string => {
  if (one.from.kind === "role")
    return `${roleName(seen, one.role)} always carries it`;
  const added = `Added ${[one.from.at, ...one.from.also].map((at) => placeWords(seen, at)).join(" and ")}`;
  return one.from.at === seen.here ? added : `${added}: remove it there`;
};

const faultWords = (seen: Seen, one: Carrying): string | null => {
  if (one.fault === "toolkit")
    return `No toolkit called ${one.name} is loaded now.`;
  if (one.fault === "base")
    return `${roleName(seen, one.role)} has ${one.name} already.`;
  return one.fault === "always"
    ? `${roleName(seen, one.role)} always carries it, so adding it here changes nothing.`
    : null;
};

const lineOf = (seen: Seen, one: Carrying): CarryLine => ({
  toolkit: one.toolkit,
  name: one.name,
  words: sourceWords(seen, one),
  fault: faultWords(seen, one),
  removes:
    one.from.kind === "garden" && one.from.at === seen.here
      ? { role: one.role, toolkit: one.toolkit }
      : null,
});

const offerOf = (seen: Seen, toolkit: Carriable): CarryOffer => {
  const twinned = seen.carriable.some(
    (other) => other.id !== toolkit.id && other.name === toolkit.name,
  );
  const named = twinned ? `${toolkit.name} (${toolkit.id})` : toolkit.name;
  return {
    toolkit: toolkit.id,
    label: toolkit.from === "yours" ? `${named}, from your folder` : named,
  };
};

const offersFor = (
  seen: Seen,
  carried: readonly Carrying[],
): readonly CarryOffer[] =>
  seen.carriable
    .filter((toolkit) => !carried.some((one) => one.toolkit === toolkit.id))
    .sort(
      (one, other) =>
        one.name.localeCompare(other.name) || one.id.localeCompare(other.id),
    )
    .map((toolkit) => offerOf(seen, toolkit));

const addsOf = (
  seen: Seen,
  role: RoleId,
  gone: boolean,
  carried: readonly Carrying[],
): CarryAdds => {
  if (gone) return { kind: "gone" };
  const offers = offersFor(seen, carried);
  return offers.length === 0
    ? {
        kind: "none",
        words: `${roleName(seen, role)} carries every toolkit there is to carry here.`,
      }
    : { kind: "offers", offers };
};

const rowOf = (
  seen: Seen,
  role: RoleId,
  all: readonly Carrying[],
): CarryRow => {
  const carried = all.filter((one) => one.role === role);
  const gone = carried.some((one) => one.fault === "role");
  return {
    role,
    name: roleName(seen, role),
    gone: gone ? `No role called ${roleName(seen, role)} is loaded now.` : null,
    lines: carried.map((one) => lineOf(seen, one)),
    adds: addsOf(seen, role, gone, carried),
  };
};

const rolesShown = (
  roles: readonly CarryRole[],
  carried: readonly Carrying[],
  adding: RoleId | null,
): readonly RoleId[] => {
  const holding = new Set([
    ...carried.map((one) => one.role),
    ...(adding === null ? [] : [adding]),
  ]);
  const known = roles.map((one) => one.id).filter((role) => holding.has(role));
  return [...known, ...[...holding].filter((role) => !known.includes(role))];
};

export const carryOf = (
  reading: CarriedReading,
  here: TendyId,
  nameOf: (at: TendyId) => string,
  adding: RoleId | null,
): CarryView => {
  if (reading.kind === "reading") return { kind: "reading", words: READING };
  if (reading.kind === "refused")
    return { kind: "refused", words: reading.why };
  const roles = reading.carried.roles;
  const seen: Seen = {
    roles,
    here,
    nameOf,
    carriable: reading.carried.carriable,
  };
  const carried = reading.carried.carried;
  const shown = rolesShown(roles, carried, adding);
  const rows = shown.map((role) => rowOf(seen, role, carried));
  const others = roles
    .filter((one) => !shown.includes(one.id) && offersFor(seen, []).length > 0)
    .map((one) => ({ role: one.id, label: one.name }));
  return {
    kind: "read",
    none: rows.length === 0 ? NONE_ADDED : null,
    rows,
    roles: others,
  };
};

const sameAs = (item: Json, pair: Pair): boolean =>
  isRecord(item) && item.role === pair.role && item.toolkit === pair.toolkit;

export const carryAdded = (
  kept: readonly Json[],
  pair: Pair,
): readonly Json[] => [...kept, { role: pair.role, toolkit: pair.toolkit }];

export const carryRemoved = (
  kept: readonly Json[],
  pair: Pair,
): readonly Json[] => kept.filter((item) => !sameAs(item, pair));

// Replace only this garden's rows when showing a pending settings change.
// A removed local assignment can still be inherited from a garden above.
export const proposedCarry = (
  reading: CarriedReading,
  here: TendyId,
  own: readonly Json[],
): CarriedReading => {
  if (reading.kind !== "read") return reading;
  const { carried, roles, carriable } = reading.carried;
  const next = carried.flatMap((one): Carrying[] => {
    if (one.from.kind === "role") return [one];
    const [at, ...also] = [one.from.at, ...one.from.also].filter(
      (id) => id !== here,
    );
    return at === undefined
      ? []
      : [{ ...one, from: { kind: "garden", at, also } }];
  });
  for (const item of own) {
    if (
      !isRecord(item) ||
      typeof item.role !== "string" ||
      typeof item.toolkit !== "string"
    )
      continue;
    const role = RoleId.parse(item.role),
      kit = ToolkitId.parse(item.toolkit);
    if (role.kind !== "id" || kit.kind !== "id") continue;
    const pair = { role: role.id, toolkit: kit.id };
    const was = carried.find(
      (one) => one.from.kind === "garden" && sameAs(item, one),
    );
    const index = next.findIndex(
      (one) => one.from.kind === "garden" && sameAs(item, one),
    );
    const from = next[index]?.from;
    const entry = carriable.find((one) => one.id === kit.id);
    const also = from?.kind === "garden" ? [from.at, ...from.also] : [];
    if (index !== -1) next.splice(index, 1);
    next.push({
      ...pair,
      name: was?.name ?? entry?.name ?? kit.id,
      from: { kind: "garden", at: here, also },
      fault: was
        ? was.fault
        : !roles.some((one) => one.id === role.id)
          ? "role"
          : !entry
            ? "toolkit"
            : null,
    });
  }
  return { kind: "read", carried: { ...reading.carried, carried: next } };
};
