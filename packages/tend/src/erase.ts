import {
  letterFromWords,
  type Answer,
  type BoardChanged,
  type Erased,
  type Hand,
  type RegionId,
  type TendyId,
} from "../../protocol/src/index";
import { done, doneAll, refused } from "./answers";
import type { Describing } from "./describe";
import { getTendy, type Roster } from "./ports";

export const nothingDrawnWords = (region: string): string =>
  `nothing is drawn in ${region}, so nothing is erased: erase with kind region to take ${region} off the board`;

export const drawnStaysWords = (region: string): string =>
  `${region} holds a drawing, so it stays on the board: erase with kind drawn to erase what is drawn there`;

const doneWords = (card: Erased): string => {
  if (card.kind === "note") return `erased the note ${card.name}`;
  if (card.kind === "drawn") return `erased what was drawn in ${card.region}`;
  return `took the region ${card.region} off the board`;
};

const erasedWords = (roster: Roster, by: Hand, card: Erased): string =>
  `${letterFromWords(by, { person: "The person", tendy: (tendy) => getTendy(roster, tendy)?.name ?? tendy })} ${doneWords(card)}.`;

export type EraserOptions = {
  readonly describe: (
    tendy: TendyId,
    describing: Describing,
  ) => Promise<Answer>;
  readonly boards: {
    readonly remove: (
      tendy: TendyId,
      region: RegionId,
    ) => Promise<BoardChanged>;
  };
  readonly draws: {
    readonly erase: (tendy: TendyId, region: RegionId) => Promise<Answer>;
  };
  readonly roster: () => Roster;
  readonly note: (tendy: TendyId, words: string) => Promise<void>;
};

export type Eraser = (
  tendy: TendyId,
  card: Erased,
  by: Hand,
) => Promise<Answer>;

export const eraser = ({
  describe,
  boards,
  draws,
  roster,
  note,
}: EraserOptions): Eraser => {
  const erasing = async (tendy: TendyId, card: Erased): Promise<Answer> => {
    if (card.kind === "note")
      return describe(tendy, { kind: "unnote", name: card.name });
    if (card.kind === "drawn") return draws.erase(tendy, card.region);
    const removed = await boards.remove(tendy, card.region);
    return removed.kind === "changed"
      ? done("erased", tendy)
      : refused("invalid", removed.reasons.join(" "));
  };
  return async (tendy, card, by) => {
    const answer = await erasing(tendy, card);
    if (answer.kind !== "done") return answer;
    await note(tendy, erasedWords(roster(), by, card));
    return card.kind === "note" && answer.done.remaining !== undefined
      ? doneAll({ erased: tendy, remaining: answer.done.remaining })
      : done("erased", tendy);
  };
};
