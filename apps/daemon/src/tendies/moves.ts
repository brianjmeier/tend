import {
  ABOUT_NOTHING,
  decodedOr,
  moveBook,
  NO_MOVES,
  TEND_HAND,
  type Answer,
  type Hand,
  type Json,
  type MailAbout,
  type MoveBook,
  type OwnCode,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { refused } from "../../../../packages/tend/src/answers";
import { agreedMoves, type Moves } from "../../../../packages/tend/src/moves";
import type { Roster, TendyLookup } from "../../../../packages/tend/src/ports";
import type { Clock, Ids } from "../../../../packages/world/src/index";
import type { Asks } from "../asks/index";
import type { Safety } from "../gate/index";
import { partKey } from "../runtime/stores";
import type { Report } from "../scope/task";
import type { Settings } from "../settings/index";
import { moveChanges } from "../settings/tend";
import type { PartKey, Writer } from "../state/index";
import type { Tendies } from "./index";

const MOVES = partKey(["moves"]);

export type MovesKept = {
  readonly read: () => MoveBook;
  readonly write: (book: MoveBook) => Promise<void>;
};

export const movesKept = (writer: Writer, touched: () => void): MovesKept => ({
  read: () => decodedOr(moveBook, writer.doc().part(MOVES), NO_MOVES),
  write: async (book) => {
    await writer.commit(() => new Map<PartKey, Json | null>([[MOVES, book]]));
    touched();
  },
});

export type MovesOn = {
  readonly world: { readonly clock: Clock; readonly ids: Ids };
  readonly roster: () => Roster;
  readonly tendies: Pick<Tendies, "archived" | "movable" | "move">;
  readonly settings: Settings;
  readonly safety: (garden: TendyId) => Safety;
  readonly book: MovesKept;
  readonly letters: {
    readonly send: (
      from: Hand,
      to: TendyId,
      body: string,
      key: string,
      about: MailAbout,
    ) => Promise<Answer>;
    readonly fyi: (
      from: Hand,
      to: TendyId,
      body: string,
      code: OwnCode | null,
    ) => Promise<Answer>;
  };
  readonly asking: () => Asks | null;
  readonly lookup: TendyLookup;
  readonly report: Report;
  readonly life: AbortSignal;
};

export const movesOn = ({
  world,
  roster,
  tendies,
  settings,
  safety,
  book,
  letters,
  asking,
  lookup,
  report,
  life,
}: MovesOn): Moves => {
  const agreed = agreedMoves({
    clock: world.clock,
    ids: world.ids,
    roster,
    ended: (tendy) =>
      tendies.archived().find((one) => one.id === tendy)?.name ?? null,
    movable: tendies.movable,
    changes: moveChanges(settings, roster, safety),
    move: tendies.move,
    ...book,
    mail: (from, to, body, key) =>
      letters.send(from, to, body, key, ABOUT_NOTHING),
    fyi: (to, body) => letters.fyi(TEND_HAND, to, body, null),
    show: async (tendy, look) => {
      const asks = asking();
      return asks === null
        ? refused("unreachable", "the asks are not open yet")
        : asks.showAs(tendy, look, "reminder");
    },
    report,
    life,
  });
  lookup.watch(() => {
    void agreed
      .seen()
      .catch((error: unknown) =>
        report("settling the moves whose Tendies ended", error),
      );
  }, life);
  return agreed;
};
