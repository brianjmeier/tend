import type {
  Answer,
  BoardChanged,
  CardPlace,
  Described,
  TendyId,
} from "../../protocol/src/index";
import { done, refused } from "./answers";
import { keptText, notesIn } from "./describe";

export type PlacingOptions = {
  readonly boards: {
    readonly place: (
      tendy: TendyId,
      place: CardPlace,
      notes: readonly string[],
    ) => Promise<BoardChanged>;
  };
  readonly described: (tendy: TendyId) => Described;
};

export type Placer = (tendy: TendyId, place: CardPlace) => Promise<Answer>;

export const placer =
  ({ boards, described }: PlacingOptions): Placer =>
  async (tendy, place) => {
    const changed = await boards.place(
      tendy,
      place,
      notesIn(keptText(described(tendy))),
    );
    return changed.kind === "changed"
      ? done("placed", tendy)
      : refused("invalid", changed.reasons.join(" "));
  };
