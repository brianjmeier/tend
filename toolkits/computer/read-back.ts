import { macOf, SHOWS_WITHIN_MS, type Doing } from "./mac";
import type { Window } from "./seen";
import { shown } from "./words";

/** What holds a text letter by letter, by the words of a Mac and of a Linux app. Anything else can write a number or the name of an option in its own way. */
const TEXTS = [
  ...["AXTextField", "AXTextArea", "AXComboBox", "AXSearchField"],
  ...["text", "entry", "text box", "search box"],
];

const HOLDS_IT = "Read back, the field holds it as you set it.";
const NOT_READ_BACK =
  "It is not known whether the field holds it, since it could not be read back. Look, and judge by that, before you go on.";

const lengthOf = (text: string): number => [...text].length;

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
