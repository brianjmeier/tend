import {
  isFallbackPool,
  isRecord,
  keptFallbacksOf,
  LadderName,
  pairOfChain,
  pickedCredential,
  poolOfChain,
  RoleId,
  samePicked,
  targetOf,
  type Json,
  type Picked,
} from "../../protocol/src/index";

export const REVIEWER_ROLE = RoleId.spelled("safety-reviewer");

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
        { kind: "roles", roles: [REVIEWER_ROLE] },
      ) as unknown as Json,
    ];
  }
  return [
    ...existing,
    ...pairOfChain(REVIEWER_MAP, [picked], [REVIEWER_ROLE], samePicked),
  ];
};

export const SAFETY_QUESTION = "Should Safety check each call?";
export const SAFETY_SAYS =
  "Safety checks each call a Tendy makes before it runs: first by your rules, then by a reviewer, a second Tendy that reads the call and allows or refuses it.";
export const SKIPPED_WORDS =
  "If you skip Safety, Tendies can run calls without review. You can turn it on later in Settings › Gardens.";
