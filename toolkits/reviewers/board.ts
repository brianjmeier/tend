import type { Json } from "tend";

import type { Verdict } from "./findings";
import type { Guard } from "./guardians";
import { isHeld, reasonWords, type HeldDraft, type Hold } from "./hold";
import { POSTING } from "./manual";
import type { Facts, Intake } from "./intake";
import {
  PRIVATE_REVIEW,
  askedWords,
  guardsWords,
  hereWords,
  listed,
  refusedRowWords,
  STARTS_ON_THE_NEXT_LOOK,
  wouldGuardWords,
} from "./words";

export const GROUPS = {
  held: "Held for you",
  answered: "Waiting on a fix",
  reading: "Being read",
  posted: "Waiting on the author",
  notStarted: "Not started",
} as const;

type Group = (typeof GROUPS)[keyof typeof GROUPS];

export type Posted = {
  readonly head: string;
  readonly verdict: Verdict;
  readonly by: "reviewer" | "person";
  readonly handedTo?: string | null;
};

export type Standing = {
  readonly progress: { done: number; of: number; words: string } | null;
  readonly facts: Facts;
  readonly intake: Intake;
  readonly reading: string | null;
  readonly reviewer: string | null;
  readonly posted: Posted | null;
  readonly unconfirmed: boolean;
  readonly confirmed: boolean;
  readonly told: boolean;
  readonly hold: Hold | null;
  readonly covered: boolean;
  readonly guard: Guard | null;
  readonly drafted: HeldDraft | null;
};

const POSTED_WORDS: Readonly<Record<Posted["verdict"], string>> = {
  approve: "Approved",
  changes: "Changes asked",
};

const BY_WORDS: Readonly<Record<Posted["by"], string>> = {
  reviewer: "by its Reviewer",
  person: "by you",
};

const blockedWords = (intake: Intake): string | null => {
  if (intake.kind === "conflicts") return `Conflicts with ${intake.base}.`;
  if (intake.kind === "failing" && intake.checks.length === 0)
    return "Its checks fail.";
  if (intake.kind === "failing")
    return `The ${intake.checks.length === 1 ? "check" : "checks"} ${listed(intake.checks)} ${intake.checks.length === 1 ? "fails" : "fail"}.`;
  if (intake.kind === "labelled")
    return `It carries the label ${intake.label}, so Tend leaves its review to you.`;
  if (intake.kind === "unknown")
    return "GitHub has not said yet whether it merges cleanly.";
  return null;
};

const guardWords = (guard: Guard | null): string | null => {
  if (guard === null) return null;
  if (guard.kind === "would") return wouldGuardWords(guard.name, guard.reason);
  if (guard.kind === "asked" || guard.kind === "taking")
    return askedWords(guard.name, guard.reason);
  if (guard.kind === "refused") return refusedRowWords(guard.name, guard.why);
  if (guard.kind === "taken") return guardsWords(guard.name, guard.reason);
  return hereWords(guard.why);
};

const guardianOf = (guard: Guard | null): string | null =>
  guard !== null &&
  (guard.kind === "asked" ||
    guard.kind === "taking" ||
    guard.kind === "refused")
    ? guard.tendy
    : null;

// Until a Reviewer reads it, the row opens the guardian the review was handed to.
const openerOf = (it: Standing): string | null =>
  it.reading !== null ? it.reading : guardianOf(it.guard);

const START_ASKS = {
  question: "Start its review?",
  says: STARTS_ON_THE_NEXT_LOOK,
};

type Pressing = { readonly press: Json; readonly asks: Json };

const repeat = (it: Standing): Pressing => ({
  press: {
    label: "Re-review",
    tool: "reviewers.request",
    input: { pr: it.facts.url },
    open: [],
    glyph: "play",
  },
  asks: { question: `Review #${it.facts.number} again?`, says: POSTING },
});

const START = (link: string): Pressing => ({
  press: {
    label: "Start its review",
    tool: "reviewers.start",
    input: { pullRequest: link },
    open: [],
    glyph: "play",
  },
  asks: START_ASKS,
});

type Placed = {
  readonly group: Group;
  readonly word: string | null;
  readonly tone: "plain" | "ok" | "warn" | "waits";
  readonly tags: readonly string[];
  readonly pressing: Pressing | null;
  readonly opens: string | null;
};

const placed = (auto: boolean, it: Standing): Placed | null => {
  if (it.unconfirmed)
    return {
      group: GROUPS.reading,
      word:
        it.reviewer === null
          ? "Review submission unconfirmed. The original Reviewer is no longer available. Check GitHub. Tend will not submit another review for this commit."
          : "Review submission unconfirmed. Open the Reviewer to resolve it after checking GitHub.",
      tone: "warn",
      tags: [],
      pressing: null,
      opens: it.reviewer,
    };
  const blocked = blockedWords(it.intake);
  if (it.drafted !== null && it.drafted.head === it.facts.head)
    return {
      group: GROUPS.held,
      word: it.drafted.why,
      tone: "waits",
      tags: [],
      pressing: null,
      opens: it.reading,
    };
  if (isHeld(it.hold) && it.hold.head === it.facts.head)
    return {
      group: GROUPS.held,
      word: null,
      tone: "waits",
      tags: it.hold.reasons.map(reasonWords),
      pressing: null,
      opens: it.reading,
    };
  if (!auto && it.intake.kind === "review" && !it.covered)
    return {
      group: GROUPS.notStarted,
      word: null,
      tone: "plain",
      tags: [],
      pressing: START(it.facts.url),
      opens: null,
    };
  const opener = openerOf(it);
  if (opener !== null)
    return {
      group: GROUPS.reading,
      word: guardWords(it.guard),
      tone: "plain",
      tags: [],
      pressing: null,
      opens: opener,
    };
  if (it.told && blocked !== null)
    return {
      group: GROUPS.answered,
      word: `${blocked} The author was told.`,
      tone: "warn",
      tags: [],
      pressing: null,
      opens: null,
    };
  if (it.posted !== null)
    return {
      group: GROUPS.posted,
      word: it.posted.handedTo
        ? PRIVATE_REVIEW
        : it.confirmed
          ? "You marked this review as posted."
          : `${POSTED_WORDS[it.posted.verdict]} ${BY_WORDS[it.posted.by]}.`,
      tone: it.posted.handedTo
        ? "plain"
        : it.posted.verdict === "approve"
          ? "ok"
          : "warn",
      tags: [],
      pressing: repeat(it),
      opens: it.reviewer,
    };
  if (auto || it.intake.kind === "out") return null;
  if (it.covered)
    return {
      group: GROUPS.notStarted,
      word: STARTS_ON_THE_NEXT_LOOK,
      tone: "plain",
      tags: [],
      pressing: null,
      opens: null,
    };
  return {
    group: GROUPS.notStarted,
    word: blocked,
    tone: "plain",
    tags: [],
    pressing: null,
    opens: null,
  };
};

const rowOf = (auto: boolean, it: Standing) => {
  const at = placed(auto, it);
  if (at === null) return null;
  return {
    id: `#${it.facts.number}`,
    reference: `#${it.facts.number}`,
    title: it.facts.title,
    end: `Opened by ${it.facts.author.login}`,
    word: at.word,
    tone: at.tone,
    press: at.pressing?.press ?? null,
    also: null,
    address: it.facts.url,
    opens: at.opens,
    asks: at.pressing?.asks ?? null,
    group: at.group,
    tags: at.tags.map((word) => ({ word, tone: "warn" })),
    progress: at.group === GROUPS.reading ? it.progress : null,
  };
};

const GROUPS_ON = [GROUPS.held, GROUPS.answered, GROUPS.reading, GROUPS.posted];

/** Whether automatic reviews run here, or wait for the person's answer on the card that asks them. */
export type Automatic = "on" | "off" | "asked";

const AUTOMATIC_WORDS: Readonly<Record<Automatic, string>> = {
  on: "automatic reviews on",
  off: "automatic reviews off",
  asked: "automatic reviews wait for your answer in Needs you",
};

export const boardOf = (
  repository: string,
  automatic: Automatic,
  standings: readonly Standing[],
): Json => {
  const auto = automatic === "on";
  const items = standings.flatMap((it) => {
    const row = rowOf(auto, it);
    return row === null ? [] : [row];
  });
  const occupied = new Set(items.map((item) => item.group));
  const groups = auto ? GROUPS_ON : [...GROUPS_ON, GROUPS.notStarted];
  return {
    from: `${repository}, ${AUTOMATIC_WORDS[automatic]}`,
    groups: groups
      .filter((name) => items.length === 0 || occupied.has(name))
      .map((name) => ({ name, waits: name === GROUPS.held })),
    items,
  };
};
