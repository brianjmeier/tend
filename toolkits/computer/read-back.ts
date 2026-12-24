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

/** What a Tendy hears of a field it has just set, by what the field holds now. The value was sent, so nothing that ends the reading makes it undone. */
export const readBack = async (
  doing: Doing,
  target: Window,
  element: string,
  value: string,
): Promise<string> => {
  const { tend, who, signal } = doing;
  const { clock } = tend.world;
  const mac = macOf(tend);
  const role = mac.seen(who.tendy, target.window)?.fieldOf(element)?.role;
  const isText = role !== undefined && TEXTS.includes(role);
  const ending = AbortSignal.any([tend.signal, signal]);
  for (const began = clock.now(); ;) {
    const held = await mac.holds(doing, target, element);
    if (held !== null && isHeld(held, value, isText)) return HOLDS_IT;
    if (ending.aborted || clock.now() - began >= READS_FOR_MS)
      return held === null ? NOT_READ_BACK : differs(held, value);
    await sleep(clock, EVERY_MS, ending).catch(() => {});
  }
};
