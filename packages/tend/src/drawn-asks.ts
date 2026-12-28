import { stampOf } from "../../world/src/index";
import {
  askUnnamed,
  questionsOf,
  CallId,
  type Answer,
  type Call,
  type Raising,
  type TendyId,
} from "../../protocol/src/index";
import { refused } from "./answers";
import type {
  BoundAsk,
  Describer,
  Describing,
  DrawnAsk,
  DrawnOption,
} from "./describe";

export type KnownAsk = {
  readonly id: CallId;
  readonly key: string | null;
  readonly open: boolean;
  readonly question: string;
  readonly options: readonly DrawnOption[];
};

export type Binds =
  | { readonly kind: "keep"; readonly ask: CallId }
  | { readonly kind: "raise" }
  | { readonly kind: "refused"; readonly reason: string };

export type Drawn =
  | {
      readonly kind: "drawn";
      readonly bound: readonly BoundAsk[];
      readonly raised: readonly Answer[];
    }
  | { readonly kind: "refused"; readonly answer: Answer };

export type AsksHere = {
  readonly known: (tendy: TendyId, ask: CallId) => KnownAsk | null;
  readonly draw: (
    tendy: TendyId,
    drawn: readonly DrawnAsk[],
    shown: readonly KnownAsk[],
    title: string,
  ) => Promise<Drawn>;
};

const MINUTE_MS = 60_000;

const NOT_RAISED_YET = CallId.spelled("ask-not-raised-yet");

export const ASK_IN_A_NOTE =
  "an Ask is drawn in a note with board.note, beside the parts it is about; the garden's description holds none";

export const ASK_ON_A_DRAFT =
  "a draft asks nobody anything: put the question on a card in words, or ask it yourself with messages.ask";

export const draftCardRefusal = (
  describer: Pick<Describer, "drawnAsksIn">,
  statements: string,
): string | null => {
  const drawn = describer.drawnAsksIn(statements);
  return drawn.kind === "drawn" && drawn.asks.length === 0
    ? null
    : ASK_ON_A_DRAFT;
};

const OPEN_IN_OTHER_WORDS = (key: string, id: CallId): string =>
  `your open ask keyed ${JSON.stringify(key)}, ${id}, asks something else: draw it as it stands, or change it first with messages.revise, giving what changed and why`;

const SETTLED_IN_OTHER_WORDS = (key: string, id: CallId): string =>
  `your ask keyed ${JSON.stringify(key)}, ${id}, was settled in other words: a new question takes a key of its own`;

export const knownOf = (ask: Call, open: boolean): KnownAsk => ({
  id: ask.id,
  key: ask.key,
  open,
  question: questionsOf(ask)[0]?.question ?? "",
  options: (questionsOf(ask)[0]?.options ?? []).map(
    ({ label, consequence, lean }) => ({ label, consequence, lean }),
  ),
});

const sameWords = (drawn: DrawnAsk, known: KnownAsk): boolean =>
  drawn.question === known.question &&
  drawn.options.length === known.options.length &&
  drawn.options.every(
    (one, n) =>
      one.label === known.options[n]?.label &&
      one.consequence === known.options[n]?.consequence &&
      one.lean === known.options[n]?.lean,
  );

export const bindingOf = (
  drawn: DrawnAsk,
  shown: readonly KnownAsk[],
  open: KnownAsk | null,
): Binds => {
  const kept = open ?? shown.at(-1) ?? null;
  if (kept === null) return { kind: "raise" };
  if (sameWords(drawn, kept)) return { kind: "keep", ask: kept.id };
  return {
    kind: "refused",
    reason: kept.open
      ? OPEN_IN_OTHER_WORDS(drawn.key, kept.id)
      : SETTLED_IN_OTHER_WORDS(drawn.key, kept.id),
  };
};

export const raisingOf = (
  drawn: DrawnAsk,
  title: string,
  now: number,
): Raising => ({
  key: drawn.key,
  holdsUp: drawn.holdsUp,
  context: title,
  questions: [
    {
      question: drawn.question,
      options: drawn.options.map((one) => ({ ...one, whole: null })),
      several: false,
    },
  ],
  wait:
    drawn.assumption === ""
      ? { kind: "blocks" }
      : { kind: "assumption", assumption: drawn.assumption },
  answerBy: stampOf(now + drawn.minutes * MINUTE_MS),
  argument: { kind: "none" },
});

const raisedId = (answer: Answer): CallId | null =>
  answer.kind === "queued" && answer.condition.on.kind === "asks"
    ? (answer.condition.on.asks[0] ?? null)
    : null;

export const drawnBy = async (
  drawn: readonly DrawnAsk[],
  shown: readonly KnownAsk[],
  open: (key: string) => KnownAsk | null,
  raise: (one: DrawnAsk) => Promise<Answer>,
): Promise<Drawn> => {
  const binds = drawn.map((one) =>
    bindingOf(
      one,
      shown.filter((known) => known.key === one.key),
      open(one.key),
    ),
  );
  const refusals = binds.flatMap((one) =>
    one.kind === "refused" ? [one.reason] : [],
  );
  if (refusals.length > 0)
    return { kind: "refused", answer: refused("invalid", refusals.join("; ")) };
  const bound: BoundAsk[] = [];
  const raised: Answer[] = [];
  for (const [n, one] of drawn.entries()) {
    const binding = binds[n]!;
    if (binding.kind === "keep") {
      bound.push({
        statement: one.statement,
        ask: binding.ask,
        about: one.about,
      });
      continue;
    }
    const answer = await raise(one);
    const id = raisedId(answer);
    if (id === null) return { kind: "refused", answer };
    raised.push(answer);
    bound.push({ statement: one.statement, ask: id, about: one.about });
  }
  return { kind: "drawn", bound, raised };
};

export type Asked =
  | {
      readonly kind: "written";
      readonly describing: Describing;
      readonly raised: readonly Answer[];
    }
  | { readonly kind: "refused"; readonly answer: Answer };

export type WrittenBy = "its Tendy" | "code";

export type WouldWrite = (describing: Describing) => Answer | null;

export const askedFor = async (
  tendy: TendyId,
  describing: Describing,
  describer: Describer,
  shownText: string,
  here: AsksHere,
  wouldWrite: WouldWrite,
  writtenBy: WrittenBy,
): Promise<Asked> => {
  if (describing.kind === "unnote")
    return { kind: "written", describing, raised: [] };
  const drawn = describer.drawnAsksIn(describing.statements);
  if (describing.kind === "statements")
    return drawn.kind === "drawn" && drawn.asks.length === 0
      ? { kind: "written", describing, raised: [] }
      : { kind: "refused", answer: refused("invalid", ASK_IN_A_NOTE) };
  if (drawn.kind === "refused")
    return {
      kind: "refused",
      answer: refused("invalid", drawn.reasons.join("; ")),
    };
  if (drawn.asks.length === 0)
    return { kind: "written", describing, raised: [] };
  const boundTo = (bound: readonly BoundAsk[]): Describing => ({
    ...describing,
    statements: describer.boundIn(describing.statements, bound),
  });
  const unwritten = wouldWrite(
    boundTo(
      drawn.asks.map((one) => ({
        statement: one.statement,
        ask: NOT_RAISED_YET,
        about: one.about,
      })),
    ),
  );
  if (unwritten !== null) return { kind: "refused", answer: unwritten };
  const shown = describer
    .askedIn(shownText)
    .flatMap((id) => here.known(tendy, CallId.spelled(id)) ?? []);
  const unnamed =
    writtenBy === "code"
      ? null
      : (drawn.asks
          .filter((one) => !shown.some((known) => known.key === one.key))
          .map((one) => askUnnamed(raisingOf(one, describing.title, 0)))
          .find((why) => why !== null) ?? null);
  if (unnamed !== null)
    return { kind: "refused", answer: refused("invalid", unnamed) };
  const asked = await here.draw(tendy, drawn.asks, shown, describing.title);
  return asked.kind === "refused"
    ? asked
    : {
        kind: "written",
        describing: boundTo(asked.bound),
        raised: asked.raised,
      };
};

export const writtenAnswer = (
  written: Answer,
  raised: readonly Answer[],
): Answer => {
  const first = raised[0];
  if (written.kind !== "done" || first === undefined || first.kind !== "queued")
    return written;
  return {
    kind: "queued",
    condition: {
      ...first.condition,
      on: { kind: "asks", asks: raised.flatMap((one) => raisedId(one) ?? []) },
    },
  };
};
