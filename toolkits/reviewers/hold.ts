import {
  list,
  nullable,
  struct,
  text,
  words,
  type Json,
  type View,
} from "tend";

import {
  ASK_INSTEAD,
  DRAFT_HELD_GROUP,
  POST_ASKS,
  POST_DRAFT_ASKS,
} from "./words";

export const REASONS = [
  "not shown safe",
  "critical code",
  "deploy step first",
] as const;

export type Reason = (typeof REASONS)[number] | "author on your list";

export type Hold = {
  readonly head: string;
  readonly reasons: readonly Reason[];
  readonly spots: readonly string[];
  readonly words: string | null;
};

export type Held = Hold & { readonly words: string };

export const isHeld = (one: Hold | null): one is Held =>
  one !== null && one.words !== null;

export const hold = struct<Hold>({
  head: text,
  reasons: list(words<Reason>([...REASONS, "author on your list"])),
  spots: list(text),
  words: nullable(text),
});

const REASON_WORDS: Readonly<Record<Reason, string>> = {
  "not shown safe": "Not proven safe",
  "critical code": "Critical code",
  "deploy step first": "Deploy step first",
  "author on your list": "You require confirmation for this author",
};

export const reasonWords = (reason: Reason): string => REASON_WORDS[reason];

const NUMBERED = /^\s*\d+[.)]\s*/;

const line = (words: string): View => ({ kind: "word", words, tone: "calm" });

const spotsOf = (spots: readonly string[]): View => ({
  kind: "stack",
  items: spots.map((spot, at) =>
    line(`${at + 1}. ${spot.replace(NUMBERED, "")}`),
  ),
});

const wordsOf = (words: string): View => ({
  kind: "stack",
  items: words
    .split("\n")
    .filter((one) => one.trim() !== "")
    .map(line),
});

type Pulled = { readonly link: string; readonly title: string };

export const heldCard = (pull: Pulled, held: Held): View => ({
  kind: "card",
  items: [
    { kind: "heading", text: "Approval held for you", level: 2 },
    { kind: "heading", text: pull.title, level: 1 },
    {
      kind: "row",
      items: held.reasons.map((reason) => ({
        kind: "word",
        words: reasonWords(reason),
        tone: "amber",
      })),
    },
    ...(held.spots.length === 0
      ? []
      : [
          { kind: "heading", text: "Weak spots", level: 2 } as const,
          spotsOf(held.spots),
        ]),
    { kind: "heading", text: "The approval", level: 2 },
    wordsOf(held.words),
  ],
});

export const draftCard = (link: string, why: string, words: string): View => ({
  kind: "card",
  items: [
    { kind: "heading", text: DRAFT_HELD_GROUP, level: 2 },
    { kind: "heading", text: link, level: 1 },
    { kind: "row", items: [{ kind: "word", words: why, tone: "amber" }] },
    { kind: "heading", text: "The review", level: 2 },
    wordsOf(words),
  ],
});

export type Settled = "approved" | "changes asked" | "moved";

const SETTLED_HEADINGS: Readonly<Record<Settled, string>> = {
  approved: "Approved",
  "changes asked": "Changes asked",
  moved: "The held approval is out of date",
};

const settledWords = (what: Settled): string =>
  what === "moved"
    ? "New commits came in after the review, so its Reviewer reads it again."
    : "Posted on GitHub under your name.";

export const CLEARED: View = { kind: "stack", items: [] };

export type HeldDraft = { readonly head: string; readonly why: string };

export type HeldStanding =
  | {
      readonly kind: "checking";
      readonly progress: { done: number; of: number; words: string };
    }
  | { readonly kind: "held"; readonly hold: Held }
  | { readonly kind: "drafted"; readonly draft: HeldDraft }
  | { readonly kind: "settled"; readonly what: Settled }
  | { readonly kind: "none" };

export type Shown = {
  readonly number: number;
  readonly link: string;
  readonly title: string;
  readonly author: string;
};

const HELD_GROUP = "Approval held for you";

const rowOf = (
  pull: Shown,
  group: string,
  word: string | null,
  press: Json,
  asks: Json,
  tags: readonly string[],
  progress: Json,
): Json => ({
  id: `#${pull.number}`,
  title: pull.title,
  end: `Opened by ${pull.author}`,
  word,
  tone: group === SETTLED_HEADINGS.approved ? "ok" : "plain",
  press,
  also: null,
  address: null,
  opens: null,
  asks,
  group,
  tags: tags.map((tag) => ({ word: tag, tone: "warn" })),
  progress,
});

const rowsOf = (pull: Shown, standing: HeldStanding): readonly Json[] => {
  if (standing.kind === "checking")
    return [rowOf(pull, "Being read", null, null, null, [], standing.progress)];
  if (standing.kind === "none") return [];
  if (standing.kind === "settled")
    return [
      rowOf(
        pull,
        SETTLED_HEADINGS[standing.what],
        settledWords(standing.what),
        null,
        null,
        [],
        null,
      ),
    ];
  if (standing.kind === "drafted")
    return [
      rowOf(
        pull,
        DRAFT_HELD_GROUP,
        standing.draft.why,
        {
          label: "Post it",
          tool: "reviewers.postHeld",
          input: { pullRequest: pull.link, head: standing.draft.head },
          open: [],
          glyph: "play",
        },
        POST_DRAFT_ASKS,
        [],
        null,
      ),
    ];
  const press = {
    label: "Approve it",
    tool: "reviewers.approve",
    input: { pullRequest: pull.link, head: standing.hold.head },
    open: [],
    glyph: "play",
  };
  return [
    rowOf(
      pull,
      HELD_GROUP,
      ASK_INSTEAD,
      press,
      POST_ASKS,
      standing.hold.reasons.map(reasonWords),
      null,
    ),
  ];
};

const groupsOf = (standing: HeldStanding): readonly Json[] => {
  if (standing.kind === "checking")
    return [{ name: "Being read", waits: false }];
  if (standing.kind === "held") return [{ name: HELD_GROUP, waits: true }];
  if (standing.kind === "settled")
    return [{ name: SETTLED_HEADINGS[standing.what], waits: false }];
  if (standing.kind === "drafted")
    return [{ name: DRAFT_HELD_GROUP, waits: true }];
  return [];
};

export const reviewBoard = (
  repository: string,
  pull: Shown,
  standing: HeldStanding,
): Json => ({
  from: repository,
  groups: groupsOf(standing),
  items: rowsOf(pull, standing),
});
