import {
  decodeWith,
  list,
  struct,
  text,
  described as describedCodec,
  NOT_DESCRIBED,
  TendyId as TendyIds,
  type Answer,
  type BoardLayout,
  type Described,
  type GardenDescription,
  type GardenPress,
  type Json,
  type LayoutRequest,
  type SourceTakes,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import { shownKey } from "../../../../packages/tend/src/shown";
import {
  describedBy,
  keptText,
  pressFoundIn,
  type DescribedBy,
  type Describer,
  type Describing,
  cardFrom,
  cardsFromAfter,
  cardsTwiceWords,
  landing,
  notTakenWords,
  type CardFrom,
  notesIn,
  type NewCard,
  type KeptTendy,
  type TendyKept,
  type TendiesKept,
} from "../../../../packages/tend/src/describe";
import { thrownWords } from "../../../../packages/world/src/index";
import type { Place } from "../boards/index";
import { partKey } from "../runtime/stores";
import {
  askedFor,
  draftCardRefusal,
  writtenAnswer,
  type AsksHere,
  type WrittenBy,
} from "../../../../packages/tend/src/drawn-asks";
import {
  directKeysUnderIfIndexed,
  type Change,
  type Doc,
  type PartKey,
  type Writer,
} from "../state/index";
import { layouts } from "./layout";

export type DescriptionsOptions = {
  readonly describer: Describer;
  readonly unread: (text: string) => readonly string[];
  readonly writer: Writer;
  readonly place: (tendy: TendyId) => Place;
  readonly touched: () => void;
  readonly tell: (
    tendy: TendyId,
    words: string,
    key: string | null,
  ) => Promise<Answer>;
  readonly template: (tendy: TendyId) => string | null;
  readonly kept: () => readonly KeptTendy[];
  readonly asks: AsksHere;
  readonly takes: SourceTakes;
  readonly written: (
    doc: Doc,
    tendy: TendyId,
    after: Described,
    describing: Describing,
  ) => ReadonlyMap<PartKey, Json | null>;
};

export type Descriptions = {
  layout(input: LayoutRequest): Promise<BoardLayout>;
  write(
    tendy: TendyId,
    describing: Describing,
    writtenBy: WrittenBy,
  ): Promise<Answer>;
  /** What a draft that stands on no board yet keeps, so it is made together with its cards. */
  opening(
    cards: readonly NewCard[],
  ): (doc: Doc, tendy: TendyId) => OpeningBoard;
  /** A card written on a draft by who prepares it, unless it is refused by the time the write lands. */
  card(
    tendy: TendyId,
    card: NewCard,
    refusing: () => Answer | null,
  ): Promise<Answer>;
  /** The cards of these names, as they were written, to send to another board. */
  lift(
    tendy: TendyId,
    names: readonly string[],
  ):
    | { readonly kind: "lifted"; readonly cards: readonly NewCard[] }
    | { readonly kind: "refused"; readonly answer: Answer };
  /** Writes every one of these cards or none, under the names the answer gives. */
  take(
    tendy: TendyId,
    sender: { readonly by: TendyId; readonly from: string },
    cards: readonly NewCard[],
    refusing: () => Answer | null,
  ): Promise<Taken>;
  /** The names of the cards written on its own board, not those its role's template ships. */
  cards(tendy: TendyId): readonly string[];
  read(tendy: TendyId): Described;
  press(press: GardenPress): Promise<Answer>;
  shown(live: readonly TendyId[]): readonly GardenDescription[];
  unreadTold(tendies: readonly TendyId[]): Promise<readonly UnreadTold[]>;
};

export type OpeningBoard =
  | {
      readonly kind: "opens";
      readonly parts: ReadonlyMap<PartKey, Json | null>;
    }
  | { readonly kind: "refused"; readonly answer: Answer };

export type Taken =
  | { readonly kind: "landed"; readonly cards: readonly NewCard[] }
  | { readonly kind: "refused"; readonly answer: Answer };

export type UnreadTold = { readonly tendy: TendyId; readonly answer: Answer };

const DESCRIPTIONS_PREFIX = "descriptions/";
const descriptionKeys = new Map<TendyId, PartKey>();

const descriptionKey = (tendy: TendyId): PartKey => {
  let key = descriptionKeys.get(tendy);
  if (key === undefined) {
    key = partKey(["descriptions", tendy]);
    if (descriptionKeys.size > 4096) descriptionKeys.clear();
    descriptionKeys.set(tendy, key);
  }
  return key;
};

const cardsFromKeys = new Map<TendyId, PartKey>();

const cardsFromKey = (tendy: TendyId): PartKey => {
  let key = cardsFromKeys.get(tendy);
  if (key === undefined) {
    key = partKey(["cards-from", tendy]);
    if (cardsFromKeys.size > 4096) cardsFromKeys.clear();
    cardsFromKeys.set(tendy, key);
  }
  return key;
};

const cardsFrom = list(struct<CardFrom>({ here: text, by: text, name: text }));

const cardsFromIn = (doc: Doc, tendy: TendyId): readonly CardFrom[] => {
  const part = doc.part(cardsFromKey(tendy));
  if (part === null) return [];
  const read = decodeWith(cardsFrom, part);
  return read.kind === "decoded" ? read.value : [];
};

const decodedDescriptions = new WeakMap<object, Described>();

const describedIn = (doc: Doc, tendy: TendyId): Described => {
  const indexed = directKeysUnderIfIndexed(doc, DESCRIPTIONS_PREFIX);
  if (indexed !== null && indexed.length === 0) return NOT_DESCRIBED;
  const part = doc.part(descriptionKey(tendy));
  if (part === null) return NOT_DESCRIBED;
  if (typeof part === "object") {
    const kept = decodedDescriptions.get(part);
    if (kept !== undefined) return kept;
  }
  const read = decodeWith(describedCodec, part);
  const described = read.kind === "decoded" ? read.value : NOT_DESCRIBED;
  if (typeof part === "object") decodedDescriptions.set(part, described);
  return described;
};

type Placed =
  | { readonly kind: "here"; readonly name: string }
  | { readonly kind: "refused"; readonly answer: Answer };

const placedOf = (place: Place, tendy: TendyId, doing: string): Placed => {
  if (place.kind === "here") return { kind: "here", name: place.name };
  if (place.kind === "ended")
    return {
      kind: "refused",
      answer: refused(
        "gone",
        `${place.name} has ended, so its garden is not ${doing}: restore ${place.name} first`,
      ),
    };
  return {
    kind: "refused",
    answer: refused(
      "unreachable",
      `no Tendy ${tendy} is kept on this machine, so its garden is not ${doing} here`,
    ),
  };
};

const standingIn = (
  id: string,
  place: (tendy: TendyId) => Place,
): TendyKept => {
  const parsed = TendyIds.parse(id);
  return parsed.kind === "id" ? place(parsed.id).kind : "unknown";
};

const unreadWords = (reasons: readonly string[]): string =>
  [
    "Your garden's description no longer reads in this version of Tend, so what these name is not drawn and the person sees the problems under your board:",
    ...reasons.map((reason) => `- ${reason}`),
    "Rewrite the named parts with board.describe in the shape shown, or use board.erase to remove a broken note. You can still edit other notes.",
  ].join("\n");

export const descriptions = (options: DescriptionsOptions): Descriptions => {
  const {
    describer,
    unread,
    writer,
    place,
    touched,
    tell,
    kept,
    asks,
    takes,
    written: noted,
  } = options;
  const board = layouts(options, describedIn);
  const tendies: TendiesKept = {
    standingOf: (id) => standingIn(id, place),
    kept,
  };
  const partsOf = (
    doc: Doc,
    tendy: TendyId,
    described: Described,
    describing: Describing,
  ): ReadonlyMap<PartKey, Json | null> =>
    new Map<PartKey, Json | null>([
      [descriptionKey(tendy), described],
      board.written(doc, tendy, described, describing),
      ...noted(doc, tendy, described, describing),
    ]);
  const ownedAfter = (
    doc: Doc,
    tendy: TendyId,
    described: Described,
    describing: Describing,
  ): Change =>
    doc.part(cardsFromKey(tendy)) === null
      ? new Map()
      : new Map([
          [
            cardsFromKey(tendy),
            cardsFromAfter(
              cardsFromIn(doc, tendy),
              notesIn(keptText(described)),
              describing,
            ),
          ],
        ]);
  const writing = async (
    tendy: TendyId,
    asked: Describing,
    writtenBy: WrittenBy,
    refusing: () => Answer | null,
  ): Promise<Answer> => {
    const placed = placedOf(place(tendy), tendy, "described");
    if (placed.kind === "refused") return placed.answer;
    const shown = board.shown(writer.doc(), tendy);
    const wouldWrite = (describing: Describing): Answer | null => {
      const would = describedBy(
        describer,
        keptText(board.shown(writer.doc(), tendy)),
        describing,
        tendies,
        takes,
      );
      return would.described === null ? would.answer : null;
    };
    const written = await askedFor(
      tendy,
      asked,
      describer,
      shown.kind === "described" ? shown.text : "",
      asks,
      wouldWrite,
      writtenBy,
    );
    if (written.kind === "refused") return written.answer;
    const { describing, raised } = written;
    const outcome: { written: DescribedBy | null; refused: Answer | null } = {
      written: null,
      refused: null,
    };
    try {
      await writer.commit((doc) => {
        outcome.refused = refusing();
        if (outcome.refused !== null) return new Map();
        const written = describedBy(
          describer,
          keptText(board.shown(doc, tendy)),
          describing,
          tendies,
          takes,
        );
        outcome.written = written;
        return written.described === null
          ? new Map()
          : new Map([
              ...partsOf(doc, tendy, written.described, describing),
              ...ownedAfter(doc, tendy, written.described, describing),
            ]);
      });
    } catch (error) {
      return refused(
        "unreachable",
        `${placed.name}'s description could not be kept: ${thrownWords(error)}`,
      );
    }
    if (outcome.refused !== null) return outcome.refused;
    if (outcome.written === null)
      return refused(
        "unreachable",
        `${placed.name}'s description was not read`,
      );
    if (outcome.written.described !== null) touched();
    return writtenAnswer(outcome.written.answer, raised);
  };
  const opened = (
    cards: readonly NewCard[],
    doc: Doc,
    tendy: TendyId,
  ):
    | Extract<OpeningBoard, { readonly kind: "refused" }>
    | {
        readonly kind: "opens";
        readonly parts: ReadonlyMap<PartKey, Json | null>;
        readonly text: string;
      } => {
    const twice = cardsTwiceWords(cards.map((card) => card.name));
    if (twice !== null)
      return { kind: "refused", answer: refused("invalid", twice) };
    let described: Described = board.shown(doc, tendy);
    let parts: ReadonlyMap<PartKey, Json | null> = new Map();
    // A new card goes above the others, so the last is written first.
    for (const card of [...cards].reverse()) {
      const refusing = draftCardRefusal(describer, card.statements);
      if (refusing !== null)
        return { kind: "refused", answer: refused("invalid", refusing) };
      const describing: Describing = { kind: "note", ...card };
      const written = describedBy(
        describer,
        keptText(described),
        describing,
        tendies,
        takes,
      );
      if (written.described === null)
        return { kind: "refused", answer: written.answer };
      described = written.described;
      parts = partsOf(doc, tendy, described, describing);
    }
    return { kind: "opens", parts, text: keptText(described) };
  };
  const unsendable = (
    text: string,
    cards: readonly NewCard[],
  ): Answer | null => {
    for (const card of cards) {
      const lifted = cardFrom(describer, text, card.name);
      if (lifted.kind === "refused") return lifted.answer;
    }
    return null;
  };
  return {
    layout: board.layout,
    write: (tendy, asked, writtenBy) =>
      writing(tendy, asked, writtenBy, () => null),
    opening: (cards) => (doc, tendy) => opened(cards, doc, tendy),
    card: async (tendy, card, refusing) => {
      const asking = draftCardRefusal(describer, card.statements);
      return asking === null
        ? writing(tendy, { kind: "note", ...card }, "its Tendy", refusing)
        : refused("invalid", asking);
    },
    lift: (tendy, names) => {
      const text = keptText(board.shown(writer.doc(), tendy));
      const cards: NewCard[] = [];
      for (const name of names) {
        const lifted = cardFrom(describer, text, name);
        if (lifted.kind === "refused") return lifted;
        cards.push(lifted.card);
      }
      return { kind: "lifted", cards };
    },
    take: async (tendy, sender, cards, refusing) => {
      const placed = placedOf(place(tendy), tendy, "written on");
      if (placed.kind === "refused")
        return { kind: "refused", answer: placed.answer };
      const outcome: { taken: Taken } = {
        taken: { kind: "landed", cards: [] },
      };
      const refuse = (answer: Answer): Change => {
        outcome.taken = { kind: "refused", answer };
        return new Map();
      };
      try {
        await writer.commit((doc) => {
          const refusal = refusing();
          if (refusal !== null) return refuse(refusal);
          const landed = landing(
            sender,
            cards,
            notesIn(keptText(board.shown(doc, tendy))),
            cardsFromIn(doc, tendy),
          );
          const notTaken = (answer: Answer): Change =>
            refuse(
              answer.kind === "refused"
                ? refused(
                    "invalid",
                    notTakenWords(placed.name, answer.refusal.why),
                  )
                : answer,
            );
          const written = opened(landed.cards, doc, tendy);
          if (written.kind === "refused") return notTaken(written.answer);
          const unsent = unsendable(written.text, landed.cards);
          if (unsent !== null) return notTaken(unsent);
          outcome.taken = { kind: "landed", cards: landed.cards };
          return new Map([
            ...written.parts,
            [cardsFromKey(tendy), landed.after],
          ]);
        });
      } catch (error) {
        return {
          kind: "refused",
          answer: refused(
            "unreachable",
            `the cards could not be kept on ${placed.name}'s board: ${thrownWords(error)}`,
          ),
        };
      }
      if (outcome.taken.kind === "landed") touched();
      return outcome.taken;
    },
    cards: (tendy) => {
      const own = describedIn(writer.doc(), tendy);
      return own.kind === "described" ? notesIn(own.text) : [];
    },
    read: (tendy) => board.shown(writer.doc(), tendy),
    shown: (() => {
      const itemCache = new Map<TendyId, GardenDescription>();
      let prevList: readonly GardenDescription[] | null = null;
      return (live: readonly TendyId[]): readonly GardenDescription[] => {
        const doc = writer.doc();
        const out: GardenDescription[] = [];
        let sameAsPrev = prevList !== null;
        for (let i = 0; i < live.length; i += 1) {
          const tendy = live[i]!;
          const shown = board.shown(doc, tendy);
          if (shown.kind !== "described") continue;
          let item = itemCache.get(tendy);
          if (
            item === undefined ||
            item.text !== shown.text ||
            item.kit !== shown.kit
          ) {
            item = { tendy, text: shown.text, kit: shown.kit };
            if (itemCache.size > 4096) itemCache.clear();
            itemCache.set(tendy, item);
          }
          if (
            sameAsPrev &&
            (out.length >= prevList!.length || prevList![out.length] !== item)
          )
            sameAsPrev = false;
          out.push(item);
        }
        if (sameAsPrev && prevList !== null && prevList.length === out.length)
          return prevList;
        prevList = out;
        return out;
      };
    })(),
    unreadTold: async (tendies) => {
      const doc = writer.doc();
      const toTell = tendies.flatMap((tendy) => {
        const kept = describedIn(doc, tendy);
        const reasons =
          place(tendy).kind === "here" && kept.kind === "described"
            ? unread(keptText(board.shown(doc, tendy)))
            : [];
        return reasons.length === 0
          ? []
          : [{ tendy, words: unreadWords(reasons) }];
      });
      return Promise.all(
        toTell.map(async ({ tendy, words }) => ({
          tendy,
          answer: await tell(
            tendy,
            words,
            `description-unread:${tendy}:${shownKey(words)}`,
          ),
        })),
      );
    },
    press: async ({ tendy, ...pressing }) => {
      const placed = placedOf(place(tendy), tendy, "pressed");
      if (placed.kind === "refused") return placed.answer;
      const found = pressFoundIn(
        describer,
        placed.name,
        board.shown(writer.doc(), tendy),
        pressing,
      );
      if (found.kind === "refused") return found.answer;
      const told = await tell(tendy, found.words, null);
      return told.kind === "done" ? done("told", tendy) : told;
    },
  };
};
