import type { Answer, Json } from "../../protocol/src/index";
import { refused } from "./answers";

export type OfferedCall = { readonly tool: string; readonly input: Json };

export const offersOnlyItsOwn = (toolkit: string, tool: string): string =>
  `${toolkit} offers only its own tools to the person, and ${tool} is not one of them`;

export const noSuchToolWords = (toolkit: string, tool: string): string =>
  `${toolkit} has no tool ${tool} the person can run: name one of its own tools that anyone calls`;

export const labelledTwiceWords = (label: string): string =>
  `two options are labelled ${label}, so the person could not tell which tool it runs: label each option once`;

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
