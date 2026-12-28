import {
  TO_BEGIN,
  type Json,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import {
  directKeysUnderIfIndexed,
  type Doc,
  type PartKey,
} from "../state/index";

const DRAFT_PREFIX = "draft/";
const draftKeys = new Map<TendyId, PartKey>();

export const draftKey = (tendy: TendyId): PartKey => {
  let key = draftKeys.get(tendy);
  if (key === undefined) {
    key = partKey(["draft", tendy]);
    if (draftKeys.size > 4096) draftKeys.clear();
    draftKeys.set(tendy, key);
  }
  return key;
};

export const draftIn = (doc: Doc, tendy: TendyId): boolean => {
  const existing = directKeysUnderIfIndexed(doc, DRAFT_PREFIX);
  if (existing !== null && existing.length === 0) return false;
  return doc.part(draftKey(tendy)) !== null;
};

export const draftPart = (tendy: TendyId): readonly [PartKey, Json] => [
  draftKey(tendy),
  {},
];

export const draftWords = (name: string): string =>
  `${name} is a draft and waits for ${TO_BEGIN}`;

export const begunCardWords = (name: string): string =>
  `${name} has begun, so its board is its own: send it a comment or mail instead`;

const cardsNamed = (cards: readonly string[]): string =>
  `Your board held ${cards.length === 1 ? "a card" : "cards"} before you began: ${cards.join(", ")}.`;

const them = (cards: readonly string[]): string =>
  cards.length === 1 ? "it" : "them";

/** Told beside a brief, or the words that began it. */
export const cardsHeldWords = (cards: readonly string[]): string =>
  `${cardsNamed(cards)} What ${cards.length === 1 ? "it says is" : "they say is"} part of what you are asked. Read ${them(cards)} first, with board.description.`;

/** Told in place of a brief, when its cards say all there is to do. */
export const cardsAreTheBriefWords = (
  begunBy: string,
  cards: readonly string[],
): string =>
  `${begunBy} began you with no brief. ${cardsNamed(cards)} What ${cards.length === 1 ? "it says is" : "they say is"} what you are asked to do. Read ${them(cards)} with board.description, then do it.`;

export const cardsGoneWords = (name: string): string =>
  `${name} began with no brief and its board holds no card any more, so it rests until it is told something`;

export const stillDraftWords = (name: string, why: string): string =>
  `${name} did not begin and is still a draft: ${why}`;
