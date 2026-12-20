import { thrownWords } from "../../world/src/index";

export type Fact = {
  readonly source: string;
  readonly key: string;
  readonly generation: string;
};

export type Need = { readonly fact: Fact; readonly waitsFor: string };

export type Resume =
  | { readonly kind: "look"; readonly every: number }
  | { readonly kind: "at"; readonly at: number }
  | { readonly kind: "release"; readonly by: string };

export type Seen =
  | { readonly kind: "met"; readonly at: number }
  | { readonly kind: "pending"; readonly at: number; readonly resume: Resume }
  | {
      readonly kind: "unknown";
      readonly at: number | null;
      readonly why: string;
    }
  | { readonly kind: "impossible"; readonly at: number; readonly why: string };

export type Unmet = Exclude<Seen, { readonly kind: "met" }>;

export type Reason = { readonly need: Need; readonly seen: Unmet };

export type Standing =
  | { readonly kind: "free" }
  | { readonly kind: "waits"; readonly reasons: readonly Reason[] };

export const NOT_CHECKED = "Not checked yet";

export const factKey = (fact: Fact): string =>
  JSON.stringify([fact.source, fact.key, fact.generation]);

const reusable = (
  seen: Seen | undefined,
  now: number,
  freshFor: number,
): seen is Exclude<Seen, { readonly kind: "unknown" }> =>
  seen !== undefined && seen.kind !== "unknown" && now - seen.at < freshFor;

export const seenOnce = async (
  facts: readonly Fact[],
  kept: ReadonlyMap<string, Seen>,
  now: number,
  freshFor: number,
  look: (fact: Fact) => Promise<Seen>,
): Promise<ReadonlyMap<string, Seen>> => {
  const distinct = new Map(facts.map((fact) => [factKey(fact), fact] as const));
  const seen = await Promise.all(
    [...distinct].map(async ([key, fact]) => {
      const before = kept.get(key);
      if (reusable(before, now, freshFor)) return [key, before] as const;
      try {
        return [key, await look(fact)] as const;
      } catch (error) {
        return [
          key,
          { kind: "unknown", at: null, why: thrownWords(error) } satisfies Seen,
        ] as const;
      }
    }),
  );
  return new Map(seen);
};

const RANK: { readonly [K in Unmet["kind"]]: number } = {
  impossible: 0,
  unknown: 1,
  pending: 2,
};

const unmetOf = (
  seen: Seen | undefined,
  now: number,
  freshFor: number,
): Unmet | null => {
  if (seen === undefined)
    return { kind: "unknown", at: null, why: NOT_CHECKED };
  if (
    (seen.kind === "met" || seen.kind === "pending") &&
    now - seen.at > freshFor
  )
    return { kind: "unknown", at: seen.at, why: NOT_CHECKED };
  return seen.kind === "met" ? null : seen;
};

export const standingOf = (
  needs: readonly Need[],
  seen: ReadonlyMap<string, Seen>,
  now: number,
  freshFor: number,
): Standing => {
  const reasons = needs
    .flatMap((need): readonly Reason[] => {
      const unmet = unmetOf(seen.get(factKey(need.fact)), now, freshFor);
      return unmet === null ? [] : [{ need, seen: unmet }];
    })
    .sort(
      (one, other) =>
        RANK[one.seen.kind] - RANK[other.seen.kind] ||
        factKey(one.need.fact).localeCompare(factKey(other.need.fact)),
    );
  return reasons.length === 0 ? { kind: "free" } : { kind: "waits", reasons };
};

const MINUTE = 60_000;

const PER_HOUR = 60;

const spanWords = (ms: number): string => {
  const minutes = Math.max(1, Math.round(ms / MINUTE));
  return minutes < PER_HOUR
    ? `${minutes} min`
    : `${Math.round(minutes / PER_HOUR)} h`;
};

const resumeWords = (resume: Resume, now: number): string => {
  if (resume.kind === "look") return "";
  if (resume.kind === "release") return ` · ${resume.by} releases it`;
  return resume.at > now
    ? ` · Follow up in ${spanWords(resume.at - now)}`
    : " · Follow up due";
};

export const reasonWords = ({ need, seen }: Reason, now: number): string => {
  if (seen.kind === "impossible") return `Stalled · ${seen.why}`;
  if (seen.kind === "unknown")
    return `Can’t check for ${need.waitsFor} · ${seen.at === null ? seen.why : `Last checked ${spanWords(now - seen.at)} ago`}`;
  return `Waiting for ${need.waitsFor}${resumeWords(seen.resume, now)}`;
};

export const standingWords = (
  standing: Standing,
  now: number,
): readonly string[] =>
  standing.kind === "free"
    ? []
    : standing.reasons.map((one) => reasonWords(one, now));
