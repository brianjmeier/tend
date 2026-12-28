import type {
  CallOption,
  RaisedQuestion,
  Raising,
  TendyId,
} from "../../protocol/src/index";
import type { OfferedCall } from "./offer";

export type CodeRaising = Omit<Raising, "argument">;

export type TroubleOption = CallOption & { readonly call: OfferedCall | null };

/** Whom a card is for. Once one of them or the Tendy it is raised for has ended, or runs on another machine, the card closes and its toolkit runs the call, so that it can tell those who wait. */
export type WhenGone = {
  readonly tendies: readonly TendyId[];
  readonly call: OfferedCall;
};

export type TroubleQuestion = Omit<RaisedQuestion, "options"> & {
  readonly options: readonly TroubleOption[];
};

/** Whose the card is. A machine's own is raised there for a Tendy of another one, in Home's name, and stays when Home moves. */
export type TroubleIn = "tendy" | "garden" | "machine";

export type Trouble = Omit<CodeRaising, "questions"> & {
  readonly questions: readonly TroubleQuestion[];
  readonly whenGone?: WhenGone;
  /** A read-only OpenUI summary. The full context stays available beside it. */
  readonly visual?: string;
};

export const callsOfTrouble = (trouble: Trouble): readonly OfferedCall[] =>
  trouble.questions.flatMap((one) =>
    one.options.flatMap((option) =>
      option.call === null ? [] : [option.call],
    ),
  );

export const raisingOf = ({
  whenGone: _whenGone,
  visual,
  ...trouble
}: Trouble): Raising => ({
  ...trouble,
  argument:
    visual === undefined
      ? { kind: "none" }
      : { kind: "visual", statements: visual },
  questions: trouble.questions.map((one) => ({
    ...one,
    options: one.options.map(({ call: _call, ...option }) => option),
  })),
});

export const RUNS_ONE_TOOL =
  "trouble whose options name tools asks one question, of one pick, so the person's answer runs one tool or none: split it, or name the tools on one question";

export const runsOneTool = (trouble: Trouble): boolean =>
  callsOfTrouble(trouble).length === 0 ||
  (trouble.questions.length === 1 && !trouble.questions[0]!.several);

export const labelsOfTrouble = (
  trouble: Trouble,
): readonly (readonly string[])[] =>
  trouble.questions.map((one) => one.options.map((option) => option.label));

export const ANSWER_UNDER_WAY =
  "an answer to this question is being carried out now: wait for it, and the card shows what became of it";

export const callsOfOptions = (
  trouble: Trouble,
): readonly (OfferedCall | null)[] =>
  trouble.questions[0]?.options.map((option) => option.call) ?? [];

export const optionWithoutCall = (trouble: Trouble): string | null =>
  trouble.questions
    .flatMap((one) => one.options)
    .find((option) => option.call === undefined)?.label ?? null;

export const callIsNeeded = (label: string): string =>
  `the option "${label}" says nothing of what picking it runs: give it a call, naming one of this toolkit's tools, or null when it runs none`;
