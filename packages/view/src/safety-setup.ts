import {
  SETTINGS_TOPICS,
  isFallbackPool,
  isRecord,
  keptFallbacksOf,
  LadderName,
  pairOfChain,
  pickedCredential,
  poolOfChain,
  SAFETY_REVIEWER,
  samePicked,
  targetOf,
  type Json,
  type Picked,
} from "../../protocol/src/index";

const REVIEWER_MAP = LadderName.spelled("safety-reviewer");

export const ladderMaps = (item: Json): readonly Json[] => {
  if (isFallbackPool(item)) return [item];
  const read = keptFallbacksOf(pickedCredential, samePicked, String)(item);
  return read.kind === "decoded" ? read.value.maps : [item];
};

const notReviewers = (item: Json): boolean =>
  !isRecord(item) ||
  (item as { readonly [key: string]: Json })["name"] !== REVIEWER_MAP;

export const reviewerLadders = (ladders: Json, picked: Picked): Json => {
  const existing = (Array.isArray(ladders) ? ladders : [])
    .flatMap(ladderMaps)
    .filter(notReviewers);
  if (existing.some(isFallbackPool)) {
    const models =
      picked.model === null && picked.effort === null
        ? []
        : [{ target: targetOf(picked.model), effort: picked.effort }];
    return [
      ...existing,
      poolOfChain(
        REVIEWER_MAP,
        [{ program: picked.program, credential: picked.credential }],
        models,
        { kind: "roles", roles: [SAFETY_REVIEWER] },
      ) as unknown as Json,
    ];
  }
  return [
    ...existing,
    ...pairOfChain(REVIEWER_MAP, [picked], [SAFETY_REVIEWER], samePicked),
  ];
};

const includes = (list: unknown, one: string): boolean =>
  Array.isArray(list) && list.includes(one);

const reachesReviewer = (
  applies: unknown,
  around: readonly string[],
): boolean => {
  if (!isRecord(applies)) return false;
  if (applies.kind === "everything") return true;
  if (applies.kind === "roles") return includes(applies.roles, SAFETY_REVIEWER);
  return (
    applies.kind === "gardens" &&
    around.some((garden) => includes(applies.gardens, garden))
  );
};

const accountsIn = (item: Json): unknown => {
  if (!isRecord(item)) return null;
  if (isFallbackPool(item)) return item.accounts;
  return item.kind === "accounts" ? item.cards : null;
};

// Whether these Fallbacks hold an account for the reviewer in a garden: `around` names that garden, then each it grows in. Whether the account can run is the daemon's to say.
export const reviewerServed = (
  ladders: Json,
  around: readonly string[],
): boolean =>
  (Array.isArray(ladders) ? ladders : []).flatMap(ladderMaps).some((item) => {
    const accounts = accountsIn(item);
    return (
      Array.isArray(accounts) &&
      accounts.length > 0 &&
      isRecord(item) &&
      reachesReviewer(item.applies, around)
    );
  });

export const reviewerGoneWords = (where: string): string =>
  `Safety turns off ${where}, and in any garden inside it that takes this from it, because no account is left for its reviewer to run on`;

export const SAFETY_QUESTION = "Should Safety check each call?";
export const SAFETY_SAYS =
  "Safety checks each call a Tendy makes before it runs: first by your rules, then by a reviewer, a second Tendy that reads the call and allows or refuses it.";
export const SKIPPED_WORDS = `If you skip Safety, Tendies can run calls without review. You can turn it on later in Settings › ${SETTINGS_TOPICS.safety}.`;
