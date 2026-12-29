import type { Told } from "./driver";
import { isPartTyped, PART_MISSING, plain, quoted, shown } from "./words";

const PIECE = 16;
const TYPES_FOR_MS = 35_000;

const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });

const LINE_END = /[\r\n\u2028\u2029]/;
const OTHER_KEY = /[^\P{Cc}\r\n]/u;

const LEAVES_FIELD =
  "A Tab or another control character is a key and can move on to another field, so nothing was typed. Fill in one field at a time, and press a key with computer.key.";
const ONE_LINE =
  'A line end is the Return key, which can send what stands there or move on to another field, so nothing was typed. Type one line. With computer.key, press ["shift", "return"] for a new line in a chat, or ["return"] to send or to go on. A whole text of several lines goes into a text area with computer.set.';
const NO_AREA =
  "A value of several lines goes only into a text area, an AXTextArea in the rows. Elsewhere a line end can act as Return, so nothing was set. Set it without line ends.";

export const keyInside = (
  name: "type" | "set",
  text: string,
  isTextArea: boolean,
): string | null => {
  if (OTHER_KEY.test(text)) return LEAVES_FIELD;
  if (!LINE_END.test(text)) return null;
  if (name === "type") return ONE_LINE;
  return isTextArea ? null : NO_AREA;
};

export const nextOf = (text: string, isByKeys: boolean): string => {
  let next = "";
  for (const { segment } of graphemes.segment(text)) {
    if (next !== "" && (isByKeys || next.length + segment.length > PIECE))
      break;
    next += segment;
  }
  return next;
};

const lengthOf = (text: string): number => [...text].length;

const arrivedOf = (
  { delivered_chars: arrived, effect }: Told["facts"],
  piece: string,
): number | null => {
  if (effect === "refused") return 0;
  return typeof arrived === "number" &&
    Number.isInteger(arrived) &&
    arrived >= 0 &&
    arrived <= lengthOf(piece)
    ? arrived
    : null;
};

export const isCut = (facts: Told["facts"]): boolean =>
  facts.isCut === true || isPartTyped(facts);

export type Moved = {
  readonly role: string;
  readonly name: string;
  readonly isPassword: boolean;
};
export const movedTo = ({ role, name, isPassword }: Moved): string => {
  if (isPassword)
    return "The cursor is now in a password field. What belongs there is left to the person.";
  if (role === "AXWebArea")
    return "The cursor is in no field any more. Look before you type the rest.";
  const field =
    name === ""
      ? `another field (${plain(role, 40)})`
      : `${quoted(plain(name, 60))} (${plain(role, 40)})`;
  return `The cursor is now in ${field}. If the rest belongs there, look and type it there by its row.`;
};

export type Reading = {
  readonly text: string;
  readonly isSettled: boolean;
  readonly moved: Moved | null;
};
export type Stopped = { readonly before: string; readonly now: Reading };
export type Went = { readonly sure: number; readonly most: number };

const tookOf = (
  text: string,
  { before, now: { text: held } }: Stopped,
  { sure, most }: Went,
): number | null => {
  const added = held.length - before.length;
  if (added < 0) return null;
  let first = before.length;
  let last = 0;
  while (first > 0 && before[first - 1] === held[first - 1 + added]) first -= 1;
  while (last < before.length && before[last] === held[last]) last += 1;
  if (first > last) return null;

  const endsWith = (prefix: string): boolean => {
    if (prefix.length > added) return false;
    const at = held.indexOf(prefix, first + added - prefix.length);
    return at >= 0 && at + prefix.length <= last + added;
  };
  const whole = text.slice(0, added);
  let took = whole.length === added && endsWith(whole) ? lengthOf(whole) : null;

  const letters = [...text];
  for (
    let count = Math.max(1, sure);
    count <= most && count <= letters.length;
    count += 1
  ) {
    const prefix = letters.slice(0, count).join("");
    if (prefix.length >= added) break;
    if (!endsWith(prefix)) continue;
    if (took !== null) return null;
    took = count;
  }
  return took;
};

export const typedSoFar = (
  text: string,
  stopped: Stopped | null,
  went: Went,
  moved: Moved | null,
): { readonly isAny: boolean; readonly words: string } => {
  const all = lengthOf(text);
  const isSettled = stopped?.now.isSettled === true;
  const took = isSettled ? tookOf(text, stopped, went) : null;
  const where = moved === null ? [] : [movedTo(moved)];
  if (took === all)
    return {
      isAny: true,
      words: [
        "Read back, the field holds the whole text. Type none of it again.",
        ...where,
      ].join(" "),
    };
  if (took !== null)
    return {
      isAny: took > 0,
      words: [
        `The text stopped early. Read back, the field took the first ${took} of ${all} characters. Still missing is ${shown([...text].slice(took).join(""))}.`,
        ...(moved === null
          ? [
              "Look whether that went into another field. If not, type only that with another call.",
            ]
          : where),
      ].join(" "),
    };
  const { sure, most } = went;
  const sent =
    sure > 0 && sure < most ? `the first ${sure} for certain and ` : "";
  const held = stopped?.now.text ?? "";
  const holding =
    held === ""
      ? "holds nothing now"
      : `holds ${lengthOf(held)} characters now: ${shown(held)}`;
  return {
    isAny: true,
    words: [
      `The text stopped early. It is not known how many of the ${all} characters the field took. Tend sent ${sent}no more than the first ${most}.`,
      isSettled
        ? `Read back, the field ${holding}. Compare that with your text before you type more of it.`
        : PART_MISSING,
      ...where,
    ].join(" "),
  };
};

export type Sent =
  | { readonly kind: "sent"; readonly told: Told }
  | {
      readonly kind: "moved";
      readonly moved: Moved;
      readonly stopped: Stopped | null;
    }
  | {
      readonly kind: "ended";
      readonly why: string;
      readonly piece: "sent" | "not sent" | "not known";
    };

export const typesAll = async (
  text: string,
  now: () => number,
  send: (piece: string, isByKeys: boolean) => Promise<Sent>,
): Promise<
  | { readonly kind: "typed"; readonly told: Told }
  | { readonly kind: "ended"; readonly why: string }
> => {
  const began = now();
  const all = lengthOf(text);
  let rest = text;
  let isByKeys = true;
  let done = 0;
  let isSeen = true;
  const soFar = (unsure: string): string =>
    `The first ${done} of ${all} characters were sent${unsure === "" ? "" : `, and up to ${lengthOf(unsure)} more may have been`}`;
  const told = (
    words: string,
    verified: boolean,
    went: Went | null = null,
  ): Told => ({
    kind: "told",
    facts: { verified, isCut: went !== null, went },
    pieces: [{ type: "text", text: words }],
  });
  while (rest !== "") {
    if (now() - began >= TYPES_FOR_MS)
      return {
        kind: "typed",
        told: told(
          `${soFar("")}, since a call has a minute. Look, then type the rest with another call.`,
          true,
        ),
      };
    const piece = nextOf(rest, isByKeys);
    const one = await send(piece, isByKeys);
    if (one.kind === "moved") {
      const went = { sure: done, most: done };
      const moved = one.stopped?.now.moved ?? one.moved;
      return {
        kind: "ended",
        why: typedSoFar(text, one.stopped, went, moved).words,
      };
    }
    if (one.kind === "ended") {
      if (one.piece === "sent") done += lengthOf(piece);
      return {
        kind: "ended",
        why: `${one.why} ${soFar(one.piece === "not known" ? piece : "")}.`,
      };
    }
    if (one.told.kind === "refused") {
      const { facts } = one.told;
      const arrived = arrivedOf(facts, piece);
      const isAllSure = arrived !== null && !isCut(facts);
      const most = done + (isAllSure ? arrived : lengthOf(piece));
      done += arrived ?? 0;
      const went = { sure: done, most };
      if (done === 0)
        return {
          kind: "typed",
          told: { ...one.told, facts: { ...facts, went } },
        };
      const words = isCut(facts)
        ? typedSoFar(text, null, went, null).words
        : `The rest was not taken. ${soFar(arrived === null ? piece : "")}. The field may have lost the keyboard. Look, then type the rest with another call.`;
      return { kind: "typed", told: told(words, true, went) };
    }
    done += lengthOf(piece);
    isSeen &&= one.told.facts.verified === true;
    rest = rest.slice(piece.length);
    isByKeys = one.told.facts.route !== "accessibility";
  }
  return {
    kind: "typed",
    told: told(`All ${all} characters were typed.`, isSeen),
  };
};
