import {
  decodeWith,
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
  type KeptTendy,
  type TendyKept,
  type TendiesKept,
} from "../../../../packages/tend/src/describe";
import { thrownWords } from "../../../../packages/world/src/index";
import type { Place } from "../boards/index";
import { partKey } from "../runtime/stores";
import {
  askedFor,
  writtenAnswer,
  type AsksHere,
  type WrittenBy,
} from "../../../../packages/tend/src/drawn-asks";
import type { Doc, PartKey, Writer } from "../state/index";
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
  read(tendy: TendyId): Described;
  press(press: GardenPress): Promise<Answer>;
  shown(live: readonly TendyId[]): readonly GardenDescription[];
  unreadTold(tendies: readonly TendyId[]): Promise<readonly UnreadTold[]>;
};

export type UnreadTold = { readonly tendy: TendyId; readonly answer: Answer };

const descriptionKey = (tendy: TendyId): PartKey =>
  partKey(["descriptions", tendy]);

const decodedDescriptions = new WeakMap<object, Described>();

const describedIn = (doc: Doc, tendy: TendyId): Described => {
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
  return {
    layout: board.layout,
    write: async (tendy, asked, writtenBy) => {
      const placed = placedOf(place(tendy), tendy, "described");
      if (placed.kind === "refused") return placed.answer;
      const shown = board.shown(writer.doc(), tendy);
      const tendies: TendiesKept = {
        standingOf: (id) => standingIn(id, place),
        kept,
      };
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
      const outcome: { written: DescribedBy | null } = { written: null };
      try {
        await writer.commit((doc) => {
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
            : new Map<PartKey, Json | null>([
                [descriptionKey(tendy), written.described],
                board.written(doc, tendy, written.described, describing),
                ...noted(doc, tendy, written.described, describing),
              ]);
        });
      } catch (error) {
        return refused(
          "unreachable",
          `${placed.name}'s description could not be kept: ${thrownWords(error)}`,
        );
      }
      if (outcome.written === null)
        return refused(
          "unreachable",
          `${placed.name}'s description was not read`,
        );
      if (outcome.written.described !== null) touched();
      return writtenAnswer(outcome.written.answer, raised);
    },
    read: (tendy) => board.shown(writer.doc(), tendy),
    shown: (live) => {
      const doc = writer.doc();
      return live.flatMap((tendy) => {
        const shown = board.shown(doc, tendy);
        return shown.kind === "described"
          ? [{ tendy, text: shown.text, kit: shown.kit }]
          : [];
      });
    },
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
