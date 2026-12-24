import type { Told } from "./driver";
import { isPartTyped, PART_MISSING } from "./words";

// In a browser the driver takes about 19 ms for a letter, and nothing ends a call to it. So this is as far as Stop can come late.
const PIECE = 16;
// Under the minute Tend gives a call, also when it first waited for another one.
const TYPES_FOR_MS = 35_000;

const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });

const LINE_END = /[\r\n\u2028\u2029]/;
// The driver presses a Tab as the key, and apps take others for Enter or Escape.
const OTHER_KEY = /[^\P{Cc}\r\n]/u;

const LEAVES_FIELD =
  "A Tab or another control character is a key and can move on to another field, so nothing was typed. Fill in one field at a time, and press a key with computer.key.";
const ONE_LINE =
  'A line end is the Return key, which can send what stands there or move on to another field, so nothing was typed. Type one line. With computer.key, press ["shift", "return"] for a new line in a chat, or ["return"] to send or to go on. A whole text of several lines goes into a text area with computer.set.';
const NO_AREA =
  "A value of several lines goes only into a text area, an AXTextArea in the rows. Elsewhere a line end can act as Return, so nothing was set. Set it without line ends.";

/** Why a text to type or a value to set holds a key that is not to be pressed, or null. */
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

/** A text in pieces that never cut a letter. */
export const piecesOf = (text: string): readonly string[] => {
  const pieces: string[] = [];
  for (const { segment } of graphemes.segment(text)) {
    const last = pieces.at(-1);
    if (last !== undefined && last.length + segment.length <= PIECE)
      pieces[pieces.length - 1] = last + segment;
    else pieces.push(segment);
  }
  return pieces.length === 0 ? [text] : pieces;
};

const lengthOf = (text: string): number => [...text].length;

/** How much of a piece the driver says arrived before the field took no more, or null when it does not tell. */
const arrivedOf = (
  { delivered_chars: arrived, effect }: Told["facts"],
  piece: string,
): number | null => {
  // It refused before it pressed anything.
  if (effect === "refused") return 0;
  return typeof arrived === "number" &&
    Number.isInteger(arrived) &&
    arrived >= 0 &&
    arrived <= lengthOf(piece)
    ? arrived
    : null;
};

/** Whether the driver stopped in the middle of a text. Its own count of what arrived can be late. */
export const isCut = (facts: Told["facts"]): boolean =>
  facts.isCut === true || isPartTyped(facts);

/** What became of one piece. When it ended the typing, why, and whether the piece itself may have been sent. */
export type Sent =
  | { readonly kind: "sent"; readonly told: Told }
  | {
      readonly kind: "ended";
      readonly why: string;
      readonly piece: "sent" | "not sent" | "not known";
    };

/** Types a long text piece by piece, and says how far it came. */
export const typesLong = async (
  pieces: readonly string[],
  now: () => number,
  send: (piece: string) => Promise<Sent>,
): Promise<
  | { readonly kind: "typed"; readonly told: Told }
  | { readonly kind: "ended"; readonly why: string }
> => {
  const began = now();
  const all = lengthOf(pieces.join(""));
  let done = 0;
  let isSeen = true;
  /** How far it came, with a piece of which nobody knows. */
  const soFar = (unsure: string): string =>
    `The first ${done} of ${all} characters were sent${unsure === "" ? "" : `, and up to ${lengthOf(unsure)} more may have been`}`;
  const told = (words: string, verified: boolean, isCut = false): Told => ({
    kind: "told",
    facts: { verified, isCut },
    pieces: [{ type: "text", text: words }],
  });
  for (const piece of pieces) {
    if (now() - began >= TYPES_FOR_MS)
      return {
        kind: "typed",
        told: told(
          `${soFar("")}, since a call has a minute. Look, then type the rest with another call.`,
          true,
        ),
      };
    const one = await send(piece);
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
      done += arrived ?? 0;
      if (done === 0) return { kind: "typed", told: one.told };
      const words = isPartTyped(facts)
        ? `${soFar([...piece].slice(arrived ?? 0).join(""))}. ${PART_MISSING}`
        : `The rest was not taken. ${soFar(arrived === null ? piece : "")}. The field may have lost the keyboard. Look, then type the rest with another call.`;
      return { kind: "typed", told: told(words, true, true) };
    }
    done += lengthOf(piece);
    isSeen &&= one.told.facts.verified === true;
  }
  return {
    kind: "typed",
    told: told(`All ${all} characters were typed.`, isSeen),
  };
};
