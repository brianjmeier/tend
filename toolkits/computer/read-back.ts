import { sleep } from "tend";
import { macOf, type Doing } from "./mac";
import type { Window } from "./seen";
import { quoted } from "./words";

// An app can take a moment to show what was written.
const READS_FOR_MS = 700;
const EVERY_MS = 100;
const LONGEST_VALUE = 200;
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

const differs = (held: string, value: string): string =>
  `The value did not go in as you gave it. The field ${
    held === ""
      ? "holds nothing now"
      : `holds ${lengthOf(held)} characters now where you gave ${lengthOf(value)}: ${shown(held)}`
  }. Set it again, unless the app writes it another way.`;

/** What a field holds once that is as wanted, or a moment later, or null when it cannot be read. What was written was sent, so nothing that ends the reading makes it undone. */
const heldSoon = async (
  doing: Doing,
  target: Window,
  element: string,
  isWanted: (held: string) => boolean,
): Promise<string | null> => {
  const { tend, signal } = doing;
  const { clock } = tend.world;
  const ending = AbortSignal.any([tend.signal, signal]);
  for (const began = clock.now(); ;) {
    const held = await macOf(tend).holds(doing, target, element);
    if (
      (held !== null && isWanted(held)) ||
      ending.aborted ||
      clock.now() - began >= READS_FOR_MS
    )
      return held;
    await sleep(clock, EVERY_MS, ending).catch(() => {});
  }
};

/** What a Tendy hears of a field it has just set, by what the field holds now. */
export const readBack = async (
  doing: Doing,
  target: Window,
  element: string,
  value: string,
): Promise<string> => {
  const { tend, who } = doing;
  const seen = macOf(tend).seen(who.tendy, target.window);
  const role = seen?.fieldOf(element)?.role;
  const isText = role !== undefined && TEXTS.includes(role);
  const isIn = (held: string): boolean => isHeld(held, value, isText);
  const held = await heldSoon(doing, target, element, isIn);
  if (held === null) return NOT_READ_BACK;
  return isIn(held) ? HOLDS_IT : differs(held, value);
};

/** How far a text came that the driver stopped in the middle of, by what its field held before and holds now. Null when that cannot be read. */
export const typedSoFar = async (
  doing: Doing,
  target: Window,
  element: string,
  text: string,
  before: string,
): Promise<{ readonly isAny: boolean; readonly words: string } | null> => {
  const isWhole = (held: string): boolean => held === before + text;
  const held = await heldSoon(doing, target, element, isWhole);
  if (held === null) return null;
  if (isWhole(held))
    return {
      isAny: true,
      words:
        "Read back, the field holds the whole text. Type none of it again.",
    };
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
