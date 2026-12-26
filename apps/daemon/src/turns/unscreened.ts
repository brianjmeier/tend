import { ABOUT_NOTHING } from "../../../../packages/protocol/src/index";
import { heldIn, heldText, type Held, type PutBack, type Unseen } from "./held";
import type { Delivery, LetterRow } from "./index";

export const isPerson = (delivery: Delivery): boolean =>
  delivery.by.kind === "person";

export const shownOf = (delivery: Delivery): LetterRow =>
  delivery.letter ?? { words: delivery.words, about: ABOUT_NOTHING };

/** The person's own words, or what they shared, whose words stay untrusted. */
export const isSentByPerson = (delivery: Delivery): boolean =>
  delivery.kind !== "fyi" &&
  (isPerson(delivery) ||
    (delivery.by.kind === "tend" && shownOf(delivery).about.kind === "shared"));

/** What the person's screen showed, when nobody spoke. */
export const isSight = (delivery: Delivery): boolean =>
  delivery.seen !== null && !isPerson(delivery);

/** A turn asked again. Its letter holds what was asked, without the person's screen. */
export const isAskedAgain = (delivery: Delivery): boolean =>
  delivery.kind === "wake" && delivery.letter !== null;

/** What may still go out of it once nothing of the person's screen may: the words, or nothing when it was the screen alone. */
export const unscreened = (delivery: Delivery): readonly Delivery[] => {
  if (isSight(delivery)) return [];
  const { words } = shownOf(delivery);
  if (isAskedAgain(delivery))
    return words === "" ? [] : [{ ...delivery, words }];
  return [
    delivery.seen === null ? delivery : { ...delivery, words, seen: null },
  ];
};

export const unscreenedIn = (unseen: Unseen | null): Unseen | null =>
  unseen === null
    ? null
    : { ...unseen, words: unseen.words.flatMap(unscreened) };

/** Only words from someone are ever put back, never the screen alone. */
export const putBackUnscreened = (putBack: PutBack | null): PutBack | null => {
  const [words] = putBack === null ? [] : unscreened(putBack.words);
  return putBack === null || words === undefined ? null : { ...putBack, words };
};

/** The very same when it holds nothing of the screen. */
export const heldUnscreened = (held: Held): Held => {
  const left = {
    ...held,
    words: held.words.flatMap(unscreened),
    putBack: putBackUnscreened(held.putBack),
    unseen: unscreenedIn(held.unseen),
  };
  return heldText(left) === heldText(held) ? held : left;
};

/** The kept file as another machine may have it, since the apps a person allowed Home do not move with it. */
export const heldToSend = (bytes: Uint8Array): Uint8Array => {
  const read = heldIn(bytes);
  if (read.kind === "unreadable") return bytes;
  const left = heldUnscreened(read.held);
  return left === read.held ? bytes : new TextEncoder().encode(heldText(left));
};
