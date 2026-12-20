import { isRecord, type Json } from "./decode";
import type { Press } from "./view";

export const PRESS_LABEL_CHARS = 60;

export type InputFields = { readonly [field: string]: Json };

export const inputFieldsOf = (input: Json): InputFields | null =>
  isRecord(input) ? (input as InputFields) : null;

export const pressDrawnRefusal = (
  press: Press,
  takes: readonly string[] | null,
): string | null => {
  if (press.label.length > PRESS_LABEL_CHARS)
    return `a press's label holds at most ${PRESS_LABEL_CHARS} characters, and "${press.label}" has ${press.label.length}: say what it does in fewer words`;
  if (press.open.length === 0) return null;
  const fixed = inputFieldsOf(press.input);
  if (fixed === null)
    return `"${press.label}" leaves fields open over an input that is not a set of fields`;
  const both = press.open.find((field) => Object.hasOwn(fixed, field));
  if (both !== undefined)
    return `"${press.label}" fixes ${both} and leaves it open too: a field is fixed or left open, never both`;
  const untaken =
    takes === null
      ? undefined
      : press.open.find((field) => !takes.includes(field));
  return untaken === undefined
    ? null
    : `"${press.label}" leaves ${untaken} open, and ${press.tool} takes no field ${untaken}`;
};

export const filledInput = (
  press: Pick<Press, "input" | "open">,
  filled: InputFields,
): Json => {
  if (press.open.length === 0) return press.input;
  const open = Object.fromEntries(
    Object.entries(filled).filter(([field]) => press.open.includes(field)),
  );
  return { ...(inputFieldsOf(press.input) ?? {}), ...open };
};
