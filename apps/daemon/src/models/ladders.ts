import {
  accountCardWords,
  appliesClash,
  decodeWith,
  duplicateMap,
  duplicatePool,
  duplicatePoolWords,
  duplicateWords,
  fallbackPoolCodec,
  isFallbackPool,
  isKeptLadder,
  isMapOfAKind,
  keptFallbacksOf,
  keptLadderCodec,
  keptPoolsOf,
  mapNameKey,
  poolAppliesClash,
  poolsOfKept,
  union,
  type Decoded,
  type Decoder,
  type FallbackPool,
  type Json,
  type KeptDefaults,
  type ListControl,
  type ProgramName,
  type Read,
  type RoleId,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import {
  CredentialName,
  sameRoute,
  type Credential,
} from "../../../../packages/programs/src/index";
import { servingPoolsOf, type Pool, type ServingPools } from "./pools";
import {
  malformed,
  servingOf,
  type FallbackItem,
  type Fence,
  type Ladder,
} from "./routing";

export const credential = union<Credential>({
  home: { name: CredentialName },
  tag: { name: CredentialName },
  own: {},
});

const ladder: Decoder<Ladder> = keptLadderCodec(credential);

const itemIn = (
  item: Json,
  shown: (program: ProgramName) => string,
): Decoded<Read<Credential>> => {
  const kept = keptFallbacksOf(credential, sameRoute, shown);
  if (!isKeptLadder(item)) return kept(item);
  const read = decodeWith(ladder, item);
  if (read.kind === "refused") return read;
  const wrong = malformed(read.value);
  return wrong === null ? kept(item) : { kind: "refused", why: wrong };
};

export type ReadLadders =
  | { readonly kind: "read"; readonly maps: readonly FallbackItem[] }
  | { readonly kind: "refused"; readonly why: string };

export type ReadPools =
  | {
      readonly kind: "read";
      readonly pools: readonly FallbackPool<Credential>[];
    }
  | { readonly kind: "refused"; readonly why: string };

const SHAPE =
  "models.ladders is a list of fallback pools (or legacy fallback maps), each with its name, what it applies to, its accounts and its models";

export const readPools = (
  value: Json,
  shown: (program: ProgramName) => string,
): ReadPools => {
  if (!Array.isArray(value)) return { kind: "refused", why: SHAPE };
  const read = keptPoolsOf(credential, sameRoute, shown)(value);
  if (read.kind === "refused") return read;
  const pools: FallbackPool<Credential>[] = [];
  for (const pool of read.value) {
    const twice = duplicatePool(pools, [pool]);
    if (twice !== null)
      return { kind: "refused", why: duplicatePoolWords(twice, "two") };
    pools.push(pool);
  }
  const clash = poolAppliesClash(pools, {
    role: (role) => role,
    garden: (garden) => garden,
  });
  return clash === null
    ? { kind: "read", pools }
    : { kind: "refused", why: clash };
};

export const readLadders = (
  value: Json,
  shown: (program: ProgramName) => string,
): ReadLadders => {
  if (!Array.isArray(value)) return { kind: "refused", why: SHAPE };
  const maps: FallbackItem[] = [];
  for (const [index, item] of value.entries()) {
    if (isFallbackPool(item)) {
      const read = decodeWith(
        fallbackPoolCodec(credential, sameRoute, (step) =>
          accountCardWords(step, shown(step.program)),
        ),
        item,
      );
      if (read.kind === "refused")
        return {
          kind: "refused",
          why: `fallback pool ${index + 1} does not read: ${read.why}`,
        };
      continue;
    }
    const read = itemIn(item, shown);
    if (read.kind === "refused")
      return {
        kind: "refused",
        why: `fallback map ${index + 1} does not read: ${read.why}`,
      };
    const twice = duplicateMap(maps, read.value.maps);
    if (twice !== null)
      return { kind: "refused", why: duplicateWords(twice, "two") };
    maps.push(...read.value.maps);
  }
  const clash = appliesClash(maps, {
    role: (role) => role,
    garden: (garden) => garden,
  });
  return clash === null
    ? { kind: "read", maps }
    : { kind: "refused", why: clash };
};

export const LADDERS_LIST: ListControl = {
  kind: "list",
  titledBy: "name",
  shows: [],
  starts: {
    kind: "fallbacks",
    name: "",
    applies: { kind: "everything" },
    accounts: [],
    models: [],
  },
  fields: [
    {
      path: ["name"],
      label: "Name",
      control: { kind: "text", trims: true },
      when: null,
    },
    { path: ["kind"], label: "Kind", control: { kind: "json" }, when: null },
    {
      path: ["applies"],
      label: "Applies to",
      control: { kind: "json" },
      when: null,
    },
    {
      path: ["accounts"],
      label: "Accounts",
      control: { kind: "json" },
      when: null,
    },
    {
      path: ["models"],
      label: "Models",
      control: { kind: "json" },
      when: null,
    },
  ],
};

export const laddersRefusal = (value: Json): string | null =>
  laddersRefusalIn(value, String);

export const laddersRefusalIn = (
  value: Json,
  shown: (program: ProgramName) => string,
): string | null => {
  if (!Array.isArray(value)) return SHAPE;
  const old = value.findIndex((item) => !isMapOfAKind(item));
  if (old !== -1)
    return `fallback ${old + 1} is not a fallback pool or map: write each as one`;
  if (value.some(isFallbackPool)) {
    const read = readPools(value, shown);
    return read.kind === "refused" ? read.why : null;
  }
  const read = readLadders(value, shown);
  return read.kind === "refused" ? read.why : null;
};

export const laddersIn = (value: Json): readonly FallbackItem[] => {
  const items = Array.isArray(value) ? value : [];
  const maps = items.flatMap((item) => {
    if (isFallbackPool(item)) return [];
    const read = itemIn(item, String);
    return read.kind === "decoded" ? read.value.maps : [];
  });
  return maps.filter(
    (one, index) =>
      maps.findIndex(
        (other) =>
          other.kind === one.kind &&
          mapNameKey(other.name) === mapNameKey(one.name),
      ) === index,
  );
};

const holds = (
  one: KeptDefaults<Credential>,
  half: "accounts" | "models",
): boolean =>
  one.kind === "fallbacks" ? one[half].length > 0 : one.kind === half;

// The accounts of a nearer garden stand in for those of their name above it, and so do its models. What it does not name still comes from above.
const nearestNamed = (
  kept: readonly KeptDefaults<Credential>[],
): readonly KeptDefaults<Credential>[] =>
  kept.flatMap((one, at) => {
    const nearer = kept
      .slice(0, at)
      .filter((other) => mapNameKey(other.name) === mapNameKey(one.name));
    const hidden = (half: "accounts" | "models"): boolean =>
      nearer.some((other) => holds(other, half));
    if (nearer.length === 0) return [one];
    if (one.kind !== "fallbacks") return hidden(one.kind) ? [] : [one];
    const left = {
      ...one,
      accounts: hidden("accounts") ? [] : one.accounts,
      models: hidden("models") ? [] : one.models,
    };
    return holds(left, "accounts") || holds(left, "models") ? [left] : [];
  });

const keptIn = (value: Json): readonly KeptDefaults<Credential>[] => {
  const poolCodec = fallbackPoolCodec(credential, sameRoute, (step) =>
    accountCardWords(step, String(step.program)),
  );
  return (Array.isArray(value) ? value : []).flatMap(
    (item): readonly KeptDefaults<Credential>[] => {
      if (isFallbackPool(item)) {
        const read = decodeWith(poolCodec, item);
        return read.kind === "decoded" ? [read.value] : [];
      }
      const read = itemIn(item, String);
      return read.kind === "decoded" ? read.value.maps : [];
    },
  );
};

export const keepsPools = (value: Json): boolean =>
  keptIn(value).some((one) => one.kind === "fallbacks");

export const poolsIn = (value: Json): readonly FallbackPool<Credential>[] =>
  poolsOfKept(nearestNamed(keptIn(value)));

/** The defaults a role runs on where these are kept, read as the form in use reads them. */
export const servingIn = (
  kept: Json,
  role: RoleId,
  around: readonly TendyId[],
  fence: Fence,
): ServingPools => {
  if (keepsPools(kept))
    return servingPoolsOf(poolsIn(kept), role, around, fence);
  const { accounts, models } = servingOf(laddersIn(kept), role, around, fence);
  const asPool = (map: FallbackItem | null): Pool | null =>
    map === null ? null : (poolsOfKept([map])[0] ?? null);
  return { accounts: asPool(accounts), models: asPool(models) };
};

export const unlistedRefusal = (
  maps: readonly FallbackItem[],
  listed: readonly ProgramName[],
): string | null => {
  const missing = maps.flatMap((one) =>
    one.kind === "accounts"
      ? one.cards
          .filter((card) => !listed.includes(card.program))
          .map((card) => ({ map: one.name, card }))
      : [],
  )[0];
  return missing === undefined
    ? null
    : `the Accounts map ${missing.map} has a card on the program ${missing.card.program}, which is not listed under Programs for this garden: list it there first`;
};

export const unlistedPoolRefusal = (
  pools: readonly FallbackPool<Credential>[],
  listed: readonly ProgramName[],
): string | null => {
  const missing = pools.flatMap((pool) =>
    pool.accounts
      .filter((step) => !listed.includes(step.program))
      .map((step) => ({ pool: pool.name, step })),
  )[0];
  return missing === undefined
    ? null
    : `the fallback pool ${missing.pool} lists the program ${missing.step.program}, which is not listed under Programs for this garden: list it there first`;
};

// Compatibility boundary. Never guess from a list name whether a user
// intended to restrict traffic. A saved account list remains a constraint.
export function previousProviders(
  kept: Json,
  role: RoleId,
  around: readonly TendyId[],
  fence: Fence,
) {
  if (!Array.isArray(kept) || !kept.length)
    return { configured: false, name: null, accounts: null };
  const saved = servingIn(kept, role, around, fence);
  return {
    configured: !!saved.accounts || !!saved.models,
    name: saved.accounts?.name ?? null,
    accounts: saved.accounts?.accounts ?? null,
  };
}
