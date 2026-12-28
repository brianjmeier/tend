import {
  boardShownOf,
  CORE_SOURCES,
  gardenBoard,
  decodeWith,
  discarded,
  keptOne,
  locked,
  readsOf,
  shownRegions,
  withoutRegion,
  withoutProposal,
  withPlace,
  withProposal,
  type Answer,
  type BoardChanged,
  type CardPlace,
  type BoardShown,
  type BoardEdit,
  type Changed,
  type GardenBoard,
  type Json,
  type Proposed,
  type Proposer,
  type Catalogue,
  type Reading,
  type SourceBinding,
  type HeldToolkit,
  type ListenerRan,
  type Looking,
  type Subject,
  type TendyHolds,
  TendyId,
} from "../../../../packages/protocol/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import { drawnStaysWords } from "../../../../packages/tend/src/erase";
import type {
  Code,
  Held as Holds,
} from "../../../../packages/tend/src/holding";
import { type ToolkitId } from "../../../../packages/tend/src/ids";
import {
  componentCatalogue,
  toolkitSources,
} from "../../../../packages/tend/src/starts";
import {
  nowAt,
  thrownWords,
  type World,
} from "../../../../packages/world/src/index";
import { loadedCatalogue, type Registry } from "../registry/index";
import { partKey } from "../runtime/stores";
import {
  directKeysUnder,
  keysWithPrefix,
  type Doc,
  type PartKey,
  type Writer,
} from "../state/index";
import type { BoardRead } from "../../../../packages/tend/src/tend";

export type Place =
  | {
      readonly kind: "here";
      readonly name: string;
      readonly starter: GardenBoard;
    }
  | { readonly kind: "ended"; readonly name: string }
  | { readonly kind: "unknown" };

export type BoardsOptions = {
  readonly writer: Writer;
  readonly world: Pick<World, "clock" | "ids">;
  readonly root: () => TendyId | null;
  readonly place: (tendy: TendyId) => Place;
  readonly catalogue: () => Catalogue;
  readonly touched: () => void;
  readonly forget: (
    doc: Doc,
    tendy: TendyId,
    before: GardenBoard,
    after: GardenBoard,
  ) => ReadonlyMap<PartKey, Json>;
  readonly drawnIn: (doc: Doc, tendy: TendyId, region: string) => boolean;
  readonly proposed: (tendies: readonly TendyId[]) => void;
};

export type Boards = {
  propose(board: Subject, edit: BoardEdit, by: Proposer): Promise<Proposed>;
  drop(board: Subject, proposal: string): Promise<BoardChanged>;
  keep(board: Subject, proposal: string): Promise<BoardChanged>;
  remove(tendy: TendyId, region: string): Promise<BoardChanged>;
  place(
    tendy: TendyId,
    place: CardPlace,
    notes: readonly string[],
  ): Promise<BoardChanged>;
  discard(board: Subject): Promise<BoardChanged>;
  lock(board: Subject): Promise<BoardChanged>;
  read(tendy: TendyId): BoardRead;
  kept(garden: TendyId): GardenBoard | null;
};

export const answerOf = (proposed: Proposed): Answer =>
  proposed.kind === "proposed"
    ? done("proposed", proposed.proposal)
    : refused("invalid", proposed.reasons.join(" "));

const boardKeys = new Map<TendyId, PartKey>();

export const boardKey = (tendy: TendyId): PartKey => {
  let key = boardKeys.get(tendy);
  if (key === undefined) {
    key = partKey(["boards", tendy]);
    if (boardKeys.size > 4096) boardKeys.clear();
    boardKeys.set(tendy, key);
  }
  return key;
};

type Held =
  | { readonly kind: "none" }
  | { readonly kind: "kept"; readonly board: GardenBoard }
  | { readonly kind: "unread" };

const decodedBoards = new WeakMap<object, Held>();

const heldAt = (doc: Doc, tendy: TendyId): Held => {
  const part = doc.part(boardKey(tendy));
  if (part === null) return { kind: "none" };
  if (typeof part === "object") {
    const kept = decodedBoards.get(part);
    if (kept !== undefined) return kept;
    const read = decodeWith(gardenBoard, part);
    const result: Held =
      read.kind === "decoded"
        ? { kind: "kept", board: read.value }
        : { kind: "unread" };
    decodedBoards.set(part, result);
    return result;
  }
  const read = decodeWith(gardenBoard, part);
  return read.kind === "decoded"
    ? { kind: "kept", board: read.value }
    : { kind: "unread" };
};

const BOARDS = `${partKey(["boards"])}/`;

export const keptBoards = (
  doc: Doc,
): readonly (readonly [PartKey, GardenBoard])[] =>
  directKeysUnder(doc, BOARDS).flatMap((key) => {
    const tendy = key.slice(BOARDS.length);
    const held = heldAt(doc, tendy as TendyId);
    return held.kind === "kept" ? [[key, held.board] as const] : [];
  });

export const shownBoardOr = (
  doc: Doc,
  tendy: TendyId,
  starter: () => GardenBoard,
): GardenBoard => {
  const held = heldAt(doc, tendy);
  return held.kind === "kept" ? held.board : starter();
};

export const shownBoard = (
  doc: Doc,
  tendy: TendyId,
  starter: GardenBoard,
): GardenBoard => shownBoardOr(doc, tendy, () => starter);

export type Shown = {
  readonly garden: TendyId;
  readonly sources: readonly SourceBinding[];
};

// Only the immutable board and its catalogue determine the source bindings.
// The actual readings stay live and belong to the individual garden.
const sourcesOf = new WeakMap<
  GardenBoard,
  { catalogue: Catalogue; sources: readonly SourceBinding[] }
>();
const boardSources = (board: GardenBoard, catalogue: Catalogue) => {
  const previous = sourcesOf.get(board);
  if (previous?.catalogue === catalogue) return previous.sources;
  const sources = readsOf(board, catalogue);
  sourcesOf.set(board, { catalogue, sources });
  return sources;
};

export const boardsShown = (
  doc: Doc,
  gardens: readonly TendyId[],
  place: (tendy: TendyId) => Place,
  catalogue: Catalogue,
): readonly Shown[] =>
  gardens.flatMap((garden) => {
    const placed = place(garden);
    return placed.kind === "here"
      ? [
          {
            garden,
            sources: boardSources(
              shownBoard(doc, garden, placed.starter),
              catalogue,
            ),
          },
        ]
      : [];
  });

const SAVED_TEMPLATES = "templates/";

export const forgetSavedTemplates = async (writer: Writer): Promise<void> => {
  const saved = keysWithPrefix(writer.doc(), SAVED_TEMPLATES);
  if (saved.length === 0) return;
  await writer.commit(() => new Map(saved.map((key) => [key, null])));
};

export const catalogueOf = (
  registry: Registry,
  inUse: readonly ToolkitId[],
): Catalogue => ({
  sources: {
    ...toolkitSources(inUse.flatMap((id) => registry.toolkit(id) ?? [])),
    ...CORE_SOURCES,
  },
  components: componentCatalogue(registry.toolkits()),
});

export type ShownOn = (garden: TendyId, board: GardenBoard) => BoardShown;

export const boardShownOn =
  (
    registry: () => Registry,
    readings: (
      garden: TendyId,
      sources: readonly SourceBinding[],
    ) => readonly Reading[],
  ): ShownOn =>
  (garden, board) =>
    boardShownOf(board, loadedCatalogue(registry().toolkits()), (sources) =>
      readings(garden, sources),
    );

const heldToolkitsCache = new WeakMap<
  Holds["why"],
  WeakMap<Pick<Code, "toolkit">, readonly HeldToolkit[]>
>();

const heldToolkitsOf = (
  code: Pick<Code, "toolkit">,
  why: Holds["why"],
): readonly HeldToolkit[] => {
  let byCode = heldToolkitsCache.get(why);
  const cached = byCode?.get(code);
  if (cached !== undefined) return cached;
  const seen = new Set<ToolkitId>();
  const toolkits: HeldToolkit[] = [];
  for (let i = 0; i < why.length; i += 1) {
    const id = why[i]!.toolkit;
    if (seen.has(id)) continue;
    seen.add(id);
    const toolkit = code.toolkit(id);
    if (toolkit === null) continue;
    const from: Holds["why"][number]["from"][] = [];
    for (let j = 0; j < why.length; j += 1) {
      if (why[j]!.toolkit === id) from.push(why[j]!.from);
    }
    toolkits.push({ toolkit: id, name: toolkit.name, from });
  }
  if (byCode === undefined) {
    byCode = new WeakMap();
    heldToolkitsCache.set(why, byCode);
  }
  byCode.set(code, toolkits);
  return toolkits;
};

export const heldShown = (
  code: Pick<Code, "toolkit">,
  held: Holds,
  ran: readonly ListenerRan[],
  looking: Looking,
): TendyHolds => ({
  toolkits: heldToolkitsOf(code, held.why),
  listeners: ran,
  looking,
});

type Target =
  | {
      readonly kind: "target";
      readonly tendy: TendyId;
      readonly name: string;
      readonly starter: GardenBoard;
    }
  | { readonly kind: "refused"; readonly why: string };

const NO_BOARD = "a board is Home's or a Tendy's.";

const proposersOf = (boards: readonly GardenBoard[]): readonly TendyId[] => [
  ...new Set(
    boards.flatMap((board) =>
      board.proposals.flatMap((one) =>
        one.by.kind === "tendy" ? [TendyId.spelled(one.by.tendy)] : [],
      ),
    ),
  ),
];

export const boards = ({
  writer,
  world,
  root,
  place,
  catalogue,
  touched,
  forget,
  drawnIn,
  proposed,
}: BoardsOptions): Boards => {
  const targetOf = (board: Subject): Target => {
    if (board.kind === "settings")
      return {
        kind: "refused",
        why: `The settings page has no board to change: ${NO_BOARD}`,
      };
    if (board.kind === "archive")
      return {
        kind: "refused",
        why: `The archive has no board to change: ${NO_BOARD}`,
      };
    if (board.kind === "health")
      return {
        kind: "refused",
        why: `The health page has no board to change: ${NO_BOARD}`,
      };
    if (board.kind === "kit")
      return {
        kind: "refused",
        why: `The kit page has no board to change: ${NO_BOARD}`,
      };
    if (board.kind === "terminal")
      return {
        kind: "refused",
        why: `A terminal has no board to change: ${NO_BOARD}`,
      };
    const tendy = board.kind === "home" ? root() : board.tendy;
    if (tendy === null)
      return {
        kind: "refused",
        why: `Home's board is the root's, and no Home is known to this daemon yet: start Home, or ask again once the machine it runs on has listed it.`,
      };
    const placed = place(tendy);
    if (placed.kind === "here")
      return {
        kind: "target",
        tendy,
        name: placed.name,
        starter: placed.starter,
      };
    if (placed.kind === "ended")
      return {
        kind: "refused",
        why: `${placed.name} has ended, so its board is not changed: restore ${placed.name} first.`,
      };
    return {
      kind: "refused",
      why: `No Tendy ${tendy} is kept here, so it has no board to change.`,
    };
  };

  const changing = async (
    board: Subject,
    change: (held: GardenBoard, doc: Doc) => Changed,
  ): Promise<readonly string[] | null> => {
    const target = targetOf(board);
    if (target.kind === "refused") return [target.why];
    const key = boardKey(target.tendy);
    const outcome: {
      reasons: readonly string[] | null;
      wrote: boolean;
      moved: readonly GardenBoard[];
    } = { reasons: null, wrote: false, moved: [] };
    try {
      await writer.commit((doc) => {
        const held = heldAt(doc, target.tendy);
        if (held.kind === "unread") {
          outcome.reasons = [
            `${target.name}'s board is kept in a shape this version cannot read, so it is left as it is.`,
          ];
          return new Map();
        }
        const before = held.kind === "kept" ? held.board : target.starter;
        const changed = change(before, doc);
        if (changed.kind === "refused") {
          outcome.reasons = changed.reasons;
          return new Map();
        }
        outcome.reasons = null;
        const started =
          JSON.stringify(changed.board) === JSON.stringify(target.starter);
        outcome.wrote = started
          ? held.kind === "kept"
          : JSON.stringify(changed.board) !== JSON.stringify(before);
        if (!outcome.wrote) return new Map();
        outcome.moved =
          JSON.stringify(before.proposals) ===
          JSON.stringify(changed.board.proposals)
            ? []
            : [before, changed.board];
        return new Map([
          [key, started ? null : changed.board],
          ...forget(doc, target.tendy, before, changed.board),
        ]);
      });
    } catch (error) {
      return [
        `${target.name}'s board could not be written: ${thrownWords(error)}`,
      ];
    }
    if (outcome.wrote) touched();
    const proposers = proposersOf(outcome.moved);
    if (proposers.length > 0) proposed(proposers);
    return outcome.reasons;
  };

  const answered = (reasons: readonly string[] | null): BoardChanged =>
    reasons === null ? { kind: "changed" } : { kind: "refused", reasons };

  return {
    propose: async (board, edit, by) => {
      const made = {
        id: `proposal-${world.ids.mint()}`,
        by,
        at: nowAt(world.clock),
      };
      const reasons = await changing(board, (held) =>
        withProposal(held, edit, made, catalogue()),
      );
      return reasons === null
        ? { kind: "proposed", proposal: made.id }
        : { kind: "refused", reasons };
    },
    drop: async (board, proposal) =>
      answered(
        await changing(board, (held) =>
          withoutProposal(held, proposal, { kind: "person" }),
        ),
      ),
    keep: async (board, proposal) =>
      answered(
        await changing(board, (held) => keptOne(held, proposal, catalogue())),
      ),
    remove: async (tendy, region) =>
      answered(
        await changing({ kind: "tendy", tendy }, (held, doc) =>
          drawnIn(doc, tendy, region)
            ? { kind: "refused", reasons: [drawnStaysWords(region)] }
            : withoutRegion(held, region, catalogue()),
        ),
      ),
    place: async (tendy, place, notes) =>
      answered(
        await changing({ kind: "tendy", tendy }, (held) =>
          withPlace(held, place, notes),
        ),
      ),
    discard: async (board) =>
      answered(
        await changing(board, (held) => ({
          kind: "board",
          board: discarded(held),
        })),
      ),
    lock: async (board) =>
      answered(await changing(board, (held) => locked(held, catalogue()))),
    read: (tendy) => {
      const placed = place(tendy);
      if (placed.kind === "ended")
        return {
          kind: "refused",
          why: `${placed.name} has ended, so its board is not read: restore ${placed.name} first`,
        };
      if (placed.kind === "unknown")
        return {
          kind: "refused",
          why: `no Tendy ${tendy} is kept on this machine, so its board is not read here: ask from a Tendy on the machine that keeps it`,
        };
      const held = heldAt(writer.doc(), tendy);
      if (held.kind === "unread")
        return {
          kind: "refused",
          why: `${placed.name}'s board is kept in a shape this version cannot read`,
        };
      // Starters may be shared by many gardens. Keep the copy exposed to
      // a toolkit separate from the one used to track subscriptions.
      const board =
        held.kind === "kept" ? held.board : structuredClone(placed.starter);
      return {
        kind: "board",
        kept: board.template.regions,
        shown: shownRegions(board),
      };
    },
    kept: (garden) => {
      const held = heldAt(writer.doc(), garden);
      return held.kind === "kept" ? held.board : null;
    },
  };
};
