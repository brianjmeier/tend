import { sameJson, type Answer, type Json } from "../../protocol/src/index";
import { refused } from "./answers";

export type OfferedCall = { readonly tool: string; readonly input: Json };

export type OfferedOption = {
  readonly label: string;
  readonly consequence: string;
  readonly call: OfferedCall;
};

export type Offered = {
  readonly question: string;
  readonly yes: OfferedOption;
  readonly no: OfferedOption;
};

export const OFFERED_BY_ITS_TOOLKIT =
  "choices are offered to the person by a toolkit's code, as the Tendy that code acts as: a Tendy's agent asks the person itself, and the person and a supervisor offer none";

export const offersOnlyItsOwn = (toolkit: string, tool: string): string =>
  `${toolkit} offers only its own tools to the person, and ${tool} is not one of them`;

export const callsOfOffered = (
  choices: readonly Offered[],
): readonly OfferedCall[] =>
  choices.flatMap((choice) => [choice.yes.call, choice.no.call]);

export const noSuchToolWords = (toolkit: string, tool: string): string =>
  `${toolkit} has no tool ${tool} the person can run: name one of its own tools that anyone calls`;

export const labelledTwiceWords = (label: string): string =>
  `two options are labelled ${label}, so the person could not tell which tool it runs: label each option once`;

export const labelsOfOffered = (
  choices: readonly Offered[],
): readonly (readonly string[])[] =>
  choices.map((choice) => [choice.yes.label, choice.no.label]);

export const callsRefusal = (
  toolkit: string,
  calls: readonly OfferedCall[],
  labels: readonly (readonly string[])[],
  pressable: (tool: string) => boolean,
): Answer | null => {
  const foreign = calls.find((call) => !call.tool.startsWith(`${toolkit}.`));
  if (foreign !== undefined)
    return refused("denied", offersOnlyItsOwn(toolkit, foreign.tool));
  const missing = calls.find((call) => !pressable(call.tool));
  if (missing !== undefined)
    return refused("invalid", noSuchToolWords(toolkit, missing.tool));
  const twice =
    calls.length === 0
      ? undefined
      : labels.flatMap((one) =>
          one.filter((label, at) => one.indexOf(label) !== at),
        )[0];
  return twice === undefined
    ? null
    : refused("invalid", labelledTwiceWords(twice));
};

export const sameOffered = (
  one: readonly Offered[],
  other: readonly Offered[],
): boolean => sameJson(one as unknown as Json, other as unknown as Json);
