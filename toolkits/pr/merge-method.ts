import type { MergeMethod, PrFacts } from "../github/facts";

const MERGE_HOWS = ["squash", "merge", "rebase"] as const;

export type MergeHow = (typeof MERGE_HOWS)[number];

export const MERGE_WAYS = [...MERGE_HOWS, "queue"] as const;

export type MergeWay = (typeof MERGE_WAYS)[number];

type Merging = Pick<PrFacts, "mergeQueue" | "autoMergeMethod" | "mergeMethods">;

const HOWS: Readonly<Record<MergeMethod, MergeHow>> = {
  MERGE: "merge",
  SQUASH: "squash",
  REBASE: "rebase",
};

/** The method Tend names to GitHub: the one its auto-merge has, else one the repository allows, a squash where it may be. */
export const methodFor = ({
  autoMergeMethod,
  mergeMethods,
}: Merging): MergeMethod => {
  if (autoMergeMethod !== null) return autoMergeMethod;
  return mergeMethods === null || mergeMethods.includes("SQUASH")
    ? "SQUASH"
    : (mergeMethods[0] ?? "SQUASH");
};

/** How a pull request merges where nobody picks a way. */
export const wayFor = (facts: Merging): MergeWay =>
  facts.mergeQueue ? "queue" : HOWS[methodFor(facts)];

/** Why the way is a choice Tend would make, or null where the repository or the pull request leaves only one. */
export const whyUnsettled = (facts: Merging): string | null => {
  const allowed = facts.mergeMethods;
  if (facts.mergeQueue || facts.autoMergeMethod !== null) return null;
  if (allowed === null)
    return "GitHub did not say which merge methods the repository allows";
  if (allowed.length === 1) return null;
  return allowed.length === 0
    ? "GitHub says the repository allows no merge method"
    : `the repository allows ${allowed.map((one) => HOWS[one]).join(", ")}, and no auto-merge says which`;
};

const PRESS: Readonly<
  Record<MergeWay, { readonly label: string; readonly does: string }>
> = {
  squash: { label: "Squash and merge", does: "Squashes it into" },
  merge: { label: "Merge", does: "Merges it into" },
  rebase: { label: "Rebase and merge", does: "Rebases it onto" },
  queue: { label: "Join merge queue", does: "It joins the merge queue for" },
};

/** What a press to merge is called, and what it does to the branch it names next. */
export const mergeWords = (facts: Merging) =>
  !facts.mergeQueue &&
  facts.autoMergeMethod === null &&
  facts.mergeMethods?.length === 0
    ? {
        label: "Merge",
        does: "GitHub lists no merge method the repository allows, so it may refuse to merge it into",
      }
    : PRESS[wayFor(facts)];
