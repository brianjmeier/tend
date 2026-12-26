export type WaitTone = "plain" | "ok" | "warn" | "waits";

export const WAIT_TONES: readonly WaitTone[] = ["plain", "ok", "warn", "waits"];

export type BadgeTone = "plain" | "good" | "warn" | "waits";

export const BADGE_TONES: { readonly [T in WaitTone]: BadgeTone } = {
  plain: "plain",
  ok: "good",
  warn: "warn",
  waits: "waits",
};

export type Who =
  | "you"
  | "person"
  | "ourReviewer"
  | "reviewer"
  | "bot"
  | "ci"
  | "tend"
  | "queue"
  | "draft";

export const WHOS: readonly Who[] = [
  "you",
  "person",
  "ourReviewer",
  "reviewer",
  "bot",
  "ci",
  "tend",
  "queue",
  "draft",
];
