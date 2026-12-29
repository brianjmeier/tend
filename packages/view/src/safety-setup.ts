import {
  SETTINGS_TOPICS,
  REVIEWER_CHOICE,
  type ListedSetting,
  type Json,
} from "../../protocol/src/index";
export const losesReviewer = (
  now: ListedSetting,
  choice: Json,
  gate: Json | undefined,
): boolean =>
  now.setting.id === REVIEWER_CHOICE &&
  now.setting.value !== null &&
  choice === null &&
  now.aboveValue === null &&
  gate !== "yolo";

export const reviewerGoneWords = (where: string): string =>
  `Safety turns off ${where}, and in any garden inside it that takes this from it, because no reviewer is selected`;

export const SAFETY_QUESTION = "Should Safety check each call?";
export const SAFETY_SAYS =
  "Safety checks each call a Tendy makes before it runs: first by your rules, then by a reviewer, a second Tendy that reads the call and allows or refuses it.";
export const SKIPPED_WORDS = `If you skip Safety, Tendies can run calls without review. You can turn it on later in Settings › ${SETTINGS_TOPICS.safety}.`;
