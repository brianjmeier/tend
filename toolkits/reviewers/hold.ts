import {
  filledSince,
  isRecord,
  list,
  nullable,
  struct,
  text,
  words,
  type Decoder,
  type InferToolInput,
  type Json,
  type View,
} from "tend";

import { ownWords } from "../garden/voice";
import { LABELS, riskLine, risksCodec, type Risk } from "../pr/explained";
import { hazardsCodec, type Hazards } from "../pr/hazards";
import { checkedWords } from "./compatibility";
import type { Attempt, AttemptKey } from "./attempt";
import {
  ASK_INSTEAD,
  BEING_POSTED,
  PRIVATE_REVIEW,
  DRAFT_HELD_GROUP,
  POST_ASKS,
  POST_DRAFT_ASKS,
} from "./words";

export const REASONS = [
  "not shown safe",
  "critical code",
  "deploy step first",
] as const;

export const HOLD_INPUT = {
  reasons: {
    type: "array",
    items: { type: "string", enum: REASONS },
    description: "The reasons that apply, at least one.",
  },
  risks: {
    type: "schema",
    schema: { type: "array" },
    description:
      "[{ risk, prevention }], 1 to 6, the worst first, for the person. risk: what they would notice if it happens. prevention: what in the change or your tests stops it, never a promise, or null when nothing does or you could not show it.",
  },
  explain: {
    type: "object",
    description:
      "Give this comparison for the decision card. Describe the effect on people, not the review process.",
    properties: {
      before: {
        type: "string",
        description: "Before the change, in up to eight words.",
      },
      after: {
        type: "string",
        description: "After the change, in up to eight words.",
      },
      checked: {
        type: "string",
        description:
          "What you actually checked and what happened, or what you could not check. One sentence, up to 240 characters.",
      },
      request: {
        type: "string",
        description:
          "One public request to the author for verification or fixes covering the gaps. No private notes. Up to 500 characters.",
      },
    },
  },
} as const;

export type Explanation = InferToolInput<typeof HOLD_INPUT>["explain"];

export const explanation = struct<{
  readonly id: string;
  readonly facts: Explanation;
}>({
  id: text,
  facts: struct<Explanation>({
    before: text,
    after: text,
    checked: text,
    request: text,
  }),
});

export const wrongExplanation = ({
  before,
  after,
  checked,
  request,
}: Explanation): string | null => {
  for (const [name, line] of Object.entries({
    before,
    after,
    checked,
    request,
  })) {
    if (!line.trim() || /[\p{Cc}\u2028\u2029]/u.test(line))
      return `explain.${name} needs one non-empty line`;
  }
  for (const side of [before, after]) {
    const words = side.trim().split(/\s+/);
    if (words.length > 8 || words.some((one) => one.length > 40))
      return "Give Before and After in up to eight words each, at most 40 characters per word.";
  }
  if (before.trim() === after.trim())
    return "Say what changes: Before and After are the same.";
  if (ownWords(request) !== request)
    return "Write the request without a greeting from Tend.";
  if (checked.length > 240 || request.length > 500)
    return "Give checked in at most 240 characters and request in at most 500.";
  return null;
};

export type Reason = (typeof REASONS)[number] | "author on your list";

export type Hold = {
  readonly id: string;
  readonly head: string;
  readonly reasons: readonly Reason[];
  readonly risks: readonly Risk[];
  readonly words: string | null;
};

export type Held = Hold & { readonly words: string };

export const isHeld = (one: Hold | null): one is Held =>
  one !== null && one.words !== null;

const heldNow = filledSince(
  { id: "legacy" },
  struct<Hold>({
    id: text,
    head: text,
    reasons: list(words<Reason>([...REASONS, "author on your list"])),
    risks: risksCodec,
    words: nullable(text),
  }),
);

const spotted = struct<{ readonly spots: readonly string[] }>({
  spots: list(text),
});

export const hold: Decoder<Hold> = {
  decode: (value, where, refuse) => {
    if (!isRecord(value) || !("spots" in value))
      return heldNow.decode(value, where, refuse);
    const { spots, ...rest } = value;
    const read = spotted.decode({ spots }, where, refuse);
    return heldNow.decode(
      {
        ...rest,
        risks: read.spots
          .filter((spot) => spot.trim() !== "")
          .map((risk) => ({ risk, prevention: null })),
      },
      where,
      refuse,
    );
  },
};

export const heldHazards = struct<{
  readonly id: string;
  readonly hazards: Hazards;
}>({ id: text, hazards: hazardsCodec });

const REASON_WORDS: Readonly<Record<Reason, string>> = {
  "not shown safe": "Not proven safe",
  "critical code": "Critical code",
  "deploy step first": "Deploy step first",
  "author on your list": "You require confirmation for this author",
};

export const reasonWords = (reason: Reason): string => REASON_WORDS[reason];

const NUMBERED = /^\s*\d+[.)]\s*/;

const line = (words: string): View => ({ kind: "word", words, tone: "calm" });

const risksOf = (risks: readonly Risk[]): View => ({
  kind: "stack",
  items: risks.map((one, at) =>
    line(
      `${at + 1}. ${riskLine({ ...one, risk: one.risk.replace(NUMBERED, "") })}`,
    ),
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
    ...(held.risks.length === 0
      ? []
      : [
          { kind: "heading", text: LABELS.risks, level: 2 } as const,
          risksOf(held.risks),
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

export type Settled =
  "private" | "confirmed" | "approved" | "changes asked" | "moved";

const SETTLED_HEADINGS: Readonly<Record<Settled, string>> = {
  private: "Private review",
  confirmed: "Marked as posted",
  approved: "Approved",
  "changes asked": "Changes asked",
  moved: "The held approval is out of date",
};

const settledWords = (what: Settled): string =>
  what === "private"
    ? PRIVATE_REVIEW
    : what === "confirmed"
      ? "You confirmed this submission. Tend did not verify it on GitHub."
      : what === "moved"
        ? "New commits came in after the review, so its Reviewer reads it again."
        : "Posted on GitHub under your name.";

export const CLEARED: View = { kind: "stack", items: [] };

export type HeldDraft = {
  readonly id: string;
  readonly head: string;
  readonly why: string;
};

export type HeldStanding =
  | {
      readonly kind: "unconfirmed";
      readonly choice: (Attempt & AttemptKey) | null;
    }
  | {
      readonly kind: "checking";
      readonly progress: { done: number; of: number; words: string };
    }
  | {
      readonly kind: "held";
      readonly hold: Held;
      readonly checklist: readonly string[];
    }
  | { readonly kind: "drafted"; readonly draft: HeldDraft }
  | { readonly kind: "settled"; readonly what: Settled }
  | { readonly kind: "none" };

export type Shown = {
  readonly number: number;
  readonly link: string;
  readonly title: string;
  readonly author: string;
};

const UNCONFIRMED = "Submission unconfirmed";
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

export const DECISIONS = ["posted", "retry"] as const;

const resolutionRows = (
  pull: Shown,
  attempt: Attempt & AttemptKey,
): readonly Json[] => {
  const what =
    attempt.verdict === "approve"
      ? "Approval"
      : attempt.verdict === "changes"
        ? "Change request"
        : "Older review";
  const at = attempt.head.slice(0, 7);
  const choices = attempt.verdict === null ? (["retry"] as const) : DECISIONS;
  return choices.map((decision) => {
    const posted = decision === "posted";
    const press = {
      label: posted ? "Mark as posted" : "Allow retry",
      tool: "reviewers.resolveSubmission",
      input: {
        pullRequest: pull.link,
        head: attempt.head,
        attempt: attempt.id,
        decision,
      },
      open: [],
      glyph: null,
    };
    const asks = posted
      ? {
          question: `Did this review reach GitHub for #${pull.number} at ${at}?`,
          says: "Check the author, commit, verdict and comments on GitHub. This records your confirmation locally without sending anything.",
        }
      : {
          question: `Allow another submission for #${pull.number} at ${at}?`,
          says: "A missing review can still arrive. This may create a duplicate on GitHub. A checked draft may post automatically on the next check.",
        };
    return {
      id: "resolve-" + decision + "-" + attempt.id,
      title:
        posted || attempt.verdict === null ? pull.title : "Another attempt",
      reference: posted || attempt.verdict === null ? "#" + pull.number : null,
      address: posted || attempt.verdict === null ? pull.link : null,
      end: "",
      word: posted
        ? `${what} at ${at}. Check GitHub first.`
        : (attempt.verdict === null
            ? "Older review with no saved verdict. "
            : "") + "Retrying may post twice.",
      tone: "warn",
      press,
      also: null,
      opens: null,
      asks,
      group: UNCONFIRMED,
      tags: [],
      progress: null,
    };
  });
};

export const holdingInput = (
  link: string,
  held: Held,
  checklist: readonly string[],
) => ({
  pullRequest: link,
  head: held.head,
  hold: held.id,
  ...(checklist.length ? { checklist: [...checklist] } : {}),
});

const rowsOf = (pull: Shown, standing: HeldStanding): readonly Json[] => {
  if (standing.kind === "unconfirmed")
    return standing.choice === null
      ? [rowOf(pull, UNCONFIRMED, BEING_POSTED, null, null, [], null)]
      : resolutionRows(pull, standing.choice);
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
          input: {
            pullRequest: pull.link,
            head: standing.draft.head,
            hold: standing.draft.id,
          },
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
    input: holdingInput(pull.link, standing.hold, standing.checklist),
    open: [],
    glyph: "play",
  };
  return [
    rowOf(
      pull,
      HELD_GROUP,
      ASK_INSTEAD,
      press,
      {
        ...POST_ASKS,
        says: [
          POST_ASKS.says,
          ...(standing.checklist.length
            ? [checkedWords(standing.checklist)]
            : []),
          standing.hold.words,
        ].join("\n\n"),
      },
      standing.hold.reasons.map(reasonWords),
      null,
    ),
  ];
};

const groupsOf = (standing: HeldStanding): readonly Json[] => {
  if (standing.kind === "unconfirmed")
    return [{ name: UNCONFIRMED, waits: standing.choice !== null }];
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
