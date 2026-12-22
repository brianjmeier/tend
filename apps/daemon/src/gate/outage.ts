import type { TendyId } from "../../../../packages/protocol/src/index";
import type { ToolkitId } from "../../../../packages/tend/src/ids";
import type { Reviewed, Ruled } from "../../../../packages/tend/src/ports";
import type { Clock } from "../../../../packages/world/src/index";
import type { LogGroup } from "../diagnostics/index";

export type Outage = {
  readonly cause: string;
  readonly count: number;
  readonly firstSeen: number;
  readonly lastSeen: number;
};

export type HeldOutage = { readonly garden: TendyId; readonly outage: Outage };

export type Outages = {
  heard(subject: TendyId, ruled: readonly Ruled[]): void;
  now(reviewing: (subject: TendyId) => boolean): readonly HeldOutage[];
};

export type OutageReads = {
  readonly gardenOf: (subject: TendyId) => TendyId;
  readonly isSafety: (toolkit: ToolkitId) => boolean;
};

type Kept = { readonly subject: TendyId; readonly outage: Outage };

export const outages = (
  clock: Pick<Clock, "now">,
  reads: OutageReads,
): Outages => {
  const held = new Map<TendyId, Kept>();
  const answersOf = (ruled: readonly Ruled[]): readonly Reviewed[] =>
    ruled
      .flatMap(({ by, ruling }) =>
        reads.isSafety(by) && ruling.kind === "review" ? [ruling.answer] : [],
      )
      // No reason means no reviewer was asked: the rules alone looked at it.
      .filter((answer) => answer.kind !== "unjudged" || answer.reason !== "");
  return {
    heard: (subject, ruled) => {
      const garden = reads.gardenOf(subject);
      const answers = answersOf(ruled);
      const unjudged = answers.find((answer) => answer.kind === "unjudged");
      const before = held.get(garden)?.outage;
      if (unjudged !== undefined) {
        const now = clock.now();
        held.set(garden, {
          subject,
          outage: {
            cause: unjudged.reason,
            count: (before?.count ?? 0) + 1,
            firstSeen: before?.firstSeen ?? now,
            lastSeen: now,
          },
        });
        return;
      }
      if (answers.length > 0) held.delete(garden);
    },
    now: (reviewing) => {
      for (const [garden] of [...held].filter(
        ([, one]) => !reviewing(one.subject),
      ))
        held.delete(garden);
      return [...held].map(([garden, kept]) => ({
        garden,
        outage: kept.outage,
      }));
    },
  };
};

export type OutageWords = {
  readonly garden: (garden: TendyId) => string;
  readonly program: (garden: TendyId) => string | null;
  readonly machine: string;
};

const reviewerWords = (garden: TendyId, words: OutageWords): string => {
  const reviewer = `Safety's reviewer for ${words.garden(garden)} on ${words.machine}`;
  const program = words.program(garden);
  return program === null ? reviewer : `${reviewer}, which runs on ${program}`;
};

export const outageGroups = (
  held: readonly HeldOutage[],
  words: OutageWords,
): readonly LogGroup[] =>
  held.map(({ garden, outage }) => ({
    kind: "safety",
    reason: "not judged",
    subject: reviewerWords(garden, words),
    words: `Safety could not judge a call: ${outage.cause}`,
    count: outage.count,
    firstSeen: outage.firstSeen,
    lastSeen: outage.lastSeen,
  }));
