import { macOf, type Doing, type Stopped } from "./mac";
import type { Window } from "./seen";
import { PART_MISSING, quoted } from "./words";

const LONGEST_VALUE = 200;
// An app can take a moment to show what was set.
const SHOWS_WITHIN_MS = 700;
/** What holds a text letter by letter. Anything else can write a number or the name of an option in its own way. */
const TEXTS = ["AXTextField", "AXTextArea", "AXComboBox", "AXSearchField"];

const HOLDS_IT = "Read back, the field holds it as you set it.";
const NOT_READ_BACK =
  "It is not known whether the field holds it, since it could not be read back. Look, and judge by that, before you go on.";

const lengthOf = (text: string): number => [...text].length;
/** On one line, with the spaces at its ends, since one of them can be what went wrong. */
const shown = (held: string): string => {
  const line = held.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ");
  return quoted(
    line.length > LONGEST_VALUE ? `${line.slice(0, LONGEST_VALUE)}…` : line,
  );
};

const isHeld = (held: string, value: string, isText: boolean): boolean => {
  if (held === value) return true;
  const [now, asked] = [held.trim().toLowerCase(), value.trim().toLowerCase()];
  return (
    !isText &&
    (now === asked ||
      (now !== "" && asked !== "" && Number(now) === Number(asked)))
  );
};

/** The field for a number in Chrome, which takes one by keys alone. */
const BY_KEYS = "AXIncrementor";
const differs = (
  held: string,
  value: string,
  role: string | undefined,
): string =>
  `The value did not go in as you gave it. The field ${
    held === ""
      ? "holds nothing now"
      : `holds ${lengthOf(held)} characters now where you gave ${lengthOf(value)}: ${shown(held)}`
  }. ${role === BY_KEYS ? "Type it there with computer.type instead." : "Set it again, unless the app writes it another way."}`;

/** What a Tendy hears of a field it has just set, by what the field holds now. */
export const readBack = async (
  doing: Doing,
  target: Window,
  element: string,
  value: string,
): Promise<string> => {
  const mac = macOf(doing.tend);
  const seen = mac.seen(doing.who.tendy, target.window);
  const role = seen?.fieldOf(element)?.role;
  const isText = role !== undefined && TEXTS.includes(role);
  const isIn = (held: string): boolean => isHeld(held, value, isText);
  const now = await mac.holds(doing, target, element, isIn, SHOWS_WITHIN_MS);
  if (now === null) return NOT_READ_BACK;
  return isIn(now.text) ? HOLDS_IT : differs(now.text, value, role);
};

/** How far a text came that the driver stopped in the middle of. */
export const typedSoFar = (
  text: string,
  { before, now }: Stopped,
): { readonly isAny: boolean; readonly words: string } => {
  const held = now.text;
  if (held === before + text)
    return {
      isAny: true,
      words:
        "Read back, the field holds the whole text. Type none of it again.",
    };
  // Letters may still be on their way.
  if (!now.isSettled)
    return { isAny: true, words: `The text stopped early. ${PART_MISSING}` };
  const arrived = held.startsWith(before) ? held.slice(before.length) : null;
  const holding =
    held === ""
      ? "holds nothing now"
      : `holds ${lengthOf(held)} characters now: ${shown(held)}`;
  return arrived !== null && text.startsWith(arrived)
    ? {
        isAny: arrived !== "",
        words: `The text stopped early. Read back, the field took the first ${lengthOf(arrived)} of ${lengthOf(text)} characters. Still missing is ${shown(text.slice(arrived.length))}. Look whether that went into another field. If not, type only that with another call.`,
      }
    : {
        isAny: true,
        words: `The text stopped early. Read back, the field ${holding}. Compare that with your text before you type more of it.`,
      };
};
