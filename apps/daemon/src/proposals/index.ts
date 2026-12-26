import type {
  Answer,
  Call,
  CallOption,
  ProposedSettings,
  Refusal,
  SettingEdit,
  StatedQuestion,
  TendyId,
} from "../../../../packages/protocol/src/index";
import { refusal } from "../../../../packages/tend/src/answers";
import { stampOf, type Clock } from "../../../../packages/world/src/index";
import {
  statedSame,
  type Asks,
  type Chose,
  type Stated,
  type Taken,
} from "../asks/index";
import type { Report } from "../scope/task";
import { serially } from "../scope/serial";

export type Offer = Omit<CallOption, "lean" | "whole">;

export type Decided =
  | { readonly kind: "decided"; readonly said: readonly string[] }
  | { readonly kind: "refused"; readonly refusal: Refusal };

export const decidedBy = (answer: Answer): Decided =>
  answer.kind === "refused"
    ? { kind: "refused", refusal: answer.refusal }
    : { kind: "decided", said: [] };

// `yes` is null where what was proposed can no longer be done, so the person only drops it.
export type Choice = {
  readonly generation: symbol | null;
  readonly question: string;
  readonly yes: Offer | null;
  readonly no: Offer;
  readonly tells: boolean;
  readonly settings: ProposedSettings | null;
  readonly decide: (
    yes: boolean,
    edits: readonly SettingEdit[],
    words: string,
  ) => Promise<Decided>;
};

export type Source = (tendy: TendyId) => Promise<readonly Choice[]>;

export type ProposalsOptions = {
  readonly sources: readonly Source[];
  readonly asks: () => Pick<Asks, "stateAs"> | null;
  readonly tendies: () => readonly TendyId[];
  readonly tell: (tendy: TendyId, words: string) => Promise<void>;
  readonly clock: Pick<Clock, "now">;
  readonly report: Report;
};

export type Proposals = {
  changed(tendy: TendyId): Promise<void>;
  later(tendy: TendyId): void;
  resume(): Promise<void>;
  answering(ask: Call, chose: readonly Chose[]): Promise<Taken>;
  clearing(ask: Call): void;
  ended(ask: Call): void;
};

export const PROPOSALS_KEY = "proposals";

export const SHOWN_CHANGED =
  "What you answered changed since it was shown, so nothing was done: the card now shows it as it stands";

const listed = (lines: readonly string[]): readonly string[] =>
  lines.map((one) => `- ${one}`);

export const CLEARED_TOLD = (
  dropped: readonly string[],
  kept: readonly string[],
): string =>
  [
    "The person cleared your proposals without answering.",
    ...(dropped.length === 0
      ? []
      : [
          "Each of these is dropped, and nothing of it was done:",
          ...listed(dropped),
        ]),
    ...(kept.length === 0
      ? []
      : [
          "Each of these could not be dropped, so it waits on the card again:",
          ...listed(kept),
        ]),
  ].join("\n");

export const DONE_BEFORE_REFUSED = (
  done: readonly string[],
  why: string,
): string =>
  [
    `The person answered your proposals, and this much was done before one was refused (${why}); the rest waits on the card again:`,
    ...listed(done),
  ].join("\n");

const ANSWER_WITHIN_MS = 24 * 60 * 60 * 1000;

const optionOf = (offer: Offer): CallOption => ({
  ...offer,
  lean: false,
  whole: null,
});

const questionOf = (choice: Choice): StatedQuestion => ({
  question: choice.question,
  options: [choice.yes, choice.no].flatMap((one) =>
    one === null ? [] : [optionOf(one)],
  ),
  several: false,
  settings: choice.settings,
});

const headOf = (choice: Choice): string =>
  choice.question.split("\n")[0] ?? choice.question;

export const openProposals = (options: ProposalsOptions): Proposals => {
  const { sources, report } = options;
  const serial = serially();

  const choicesOf = async (tendy: TendyId): Promise<readonly Choice[]> =>
    (await Promise.all(sources.map((source) => source(tendy)))).flat();

  const statedOf = (choices: readonly Choice[]): Stated => ({
    key: PROPOSALS_KEY,
    holdsUp: null,
    context: "",
    questions: choices.map(questionOf),
    wait: { kind: "nothing" },
    answerBy: stampOf(options.clock.now() + ANSWER_WITHIN_MS),
  });

  const shown = new Map<TendyId, readonly symbol[]>();

  const generations = (choices: readonly Choice[]): readonly symbol[] =>
    choices.flatMap((choice) =>
      choice.generation === null ? [] : [choice.generation],
    );

  const matches = (tendy: TendyId, current: readonly symbol[]): boolean => {
    const before = shown.get(tendy) ?? [];
    return (
      before.length === current.length &&
      before.every((token, at) => token === current[at])
    );
  };

  const stated = async (tendy: TendyId): Promise<void> => {
    const asks = options.asks();
    if (asks === null) return;
    const choices = await choicesOf(tendy);
    const current = generations(choices);
    await asks.stateAs(
      tendy,
      PROPOSALS_KEY,
      () => (choices.length === 0 ? null : statedOf(choices)),
      "proposal",
      matches(tendy, current) ? "keep" : "replace",
    );
    if (current.length === 0) shown.delete(tendy);
    else shown.set(tendy, current);
  };

  const changed = (tendy: TendyId): Promise<void> =>
    serial(() => stated(tendy));

  const later = (tendy: TendyId): void => {
    void changed(tendy).catch((error: unknown) =>
      report(`the proposals of ${tendy} were not stated again`, error),
    );
  };

  type Decided = {
    readonly done: readonly string[];
    readonly under: readonly (readonly string[])[];
    readonly refusal: Refusal | null;
  };

  const decided = async (
    choices: readonly Choice[],
    chose: readonly Chose[],
  ): Promise<Decided> => {
    const done: string[] = [];
    const under: (readonly string[])[] = [];
    for (const [at, choice] of choices.entries()) {
      const label = chose[at]?.labels[0] ?? choice.no.label;
      const yes = label === choice.yes?.label;
      const decision = await choice.decide(
        yes,
        yes ? (chose[at]?.edits ?? []) : [],
        chose[at]?.words ?? "",
      );
      if (decision.kind === "refused")
        return { done, under, refusal: decision.refusal };
      if (choice.tells) done.push(`${headOf(choice)} → ${label}`);
      under.push(decision.said);
    }
    return { done, under, refusal: null };
  };

  const answering = async (
    ask: Call,
    chose: readonly Chose[],
  ): Promise<Taken> => {
    const choices = await choicesOf(ask.from);
    if (
      !matches(ask.from, generations(choices)) ||
      !statedSame(ask, statedOf(choices))
    ) {
      later(ask.from);
      return { kind: "refused", refusal: refusal("invalid", SHOWN_CHANGED) };
    }
    const { done, under, refusal: refused } = await decided(choices, chose);
    if (refused !== null && done.length > 0)
      void options
        .tell(ask.from, DONE_BEFORE_REFUSED(done, refused.why))
        .catch((error: unknown) =>
          report(
            `${ask.from} was not told what of its proposals was done`,
            error,
          ),
        );
    later(ask.from);
    return refused === null
      ? { kind: "taken", said: under }
      : { kind: "refused", refusal: refused };
  };

  type Dropped = {
    readonly dropped: readonly string[];
    readonly kept: readonly string[];
  };

  const dropEach = async (tendy: TendyId): Promise<Dropped> => {
    const dropped: string[] = [];
    const kept: string[] = [];
    for (const choice of await choicesOf(tendy)) {
      const decision = await choice.decide(false, [], "");
      if (!choice.tells) continue;
      if (decision.kind === "refused")
        kept.push(`${headOf(choice)} (${decision.refusal.why})`);
      else dropped.push(headOf(choice));
    }
    return { dropped, kept };
  };

  const dropped = async (ask: Call): Promise<void> => {
    const { dropped, kept } = await dropEach(ask.from);
    if (dropped.length + kept.length > 0)
      await options.tell(ask.from, CLEARED_TOLD(dropped, kept));
    await changed(ask.from);
  };

  const clearing = (ask: Call): void => {
    void dropped(ask).catch((error: unknown) =>
      report(
        `the proposals of ${ask.from} were not dropped when the person cleared them`,
        error,
      ),
    );
  };

  const ended = (ask: Call): void => {
    const drop = async (): Promise<void> => {
      const { kept } = await dropEach(ask.from);
      if (kept.length > 0) throw new Error(kept.join("; "));
    };
    void drop().catch((error: unknown) =>
      report(
        `the proposals of ${ask.from}, which ended, were not dropped`,
        error,
      ),
    );
  };

  const resume = async (): Promise<void> => {
    for (const tendy of options.tendies()) await changed(tendy);
  };

  return { changed, later, resume, answering, clearing, ended };
};
