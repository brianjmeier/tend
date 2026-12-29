import type { ProcedureName, Subject } from "../../protocol/src/index";
import { refusedAtTheDoor } from "../../protocol/src/phone";
import {
  actionsOnly,
  type Act,
  type Board,
  type BoardRegion,
  type Drawing,
  type DrawingView,
  type SourceView,
} from "./index";
import type { GridLine, Piece } from "./press";

export const OFFERS = {
  startTendies: [
    "tendies.start",
    "tendies.picks",
    "models.recents",
    "models.recent",
    "folders.list",
    "folders.look",
  ],
  beginTendies: ["tendies.begin"],
  writeCards: ["tendies.card"],
  tendTendies: [
    "tendies.rename",
    "tendies.end",
    "tendies.forget",
    "tendies.takeRole",
    "tendies.move",
    "tendies.order",
    "tendies.snooze",
    "tendies.answerMove",
    "tendies.startOver",
    "tendies.bringBack",
  ],
  pickPrograms: [
    "tendies.picks",
    "models.askAgain",
    "models.recents",
    "models.recent",
    "tendies.pin",
    "tendies.unpin",
  ],
  readHosting: ["tendies.hosting"],
  stopTurns: ["tendies.stop"],
  unstallTendies: ["tendies.unstall"],
  continueTurns: ["tendies.continue"],
  compactTurns: ["tendies.compact"],
  editSent: ["tendies.goBack", "tendies.withdraw"],
  attachFiles: [
    "files.begin",
    "files.append",
    "files.complete",
    "files.stop",
    "files.discard",
  ],
  listen: [
    "overlay.listen",
    "overlay.heard",
    "overlay.allow",
    "overlay.glance",
    "overlay.speak",
    "settings.listHere",
  ],
  senses: ["overlay.allow", "settings.writeHere"],
  saveCode: ["code.review", "code.decide"],
  readDownloads: ["downloads.list", "downloads.again", "downloads.retry"],
  rememberJumps: ["palette.history", "palette.record"],
  readArchive: ["tendies.archived", "tendies.restore"],
  readSettings: [
    "settings.list",
    "settings.compare",
    "settings.listHere",
    "settings.listOn",
    "settings.write",
    "settings.change",
    "settings.writeHere",
    "settings.changeHere",
    "settings.writeOn",
    "settings.changeOn",
    "settings.secret",
    "tendies.settings",
    "tendies.carried",
    "tendies.starts",
    "tendies.picks",
    "models.startsOn",
    "machines.links",
    "machines.press",
    "accounts.list",
    "accounts.add",
    "accounts.remove",
    "accounts.retryable",
    "accounts.retry",
    "accounts.schedule",
    "accounts.signIn.begin",
    "accounts.signIn.complete",
    "accounts.signIn.status",
    "accounts.signIn.cancel",
    "code.yours",
    "folders.list",
    "folders.look",
    "mcpProxy.list",
    "mcpProxy.tools",
    "mcpProxy.signIn.begin",
    "mcpProxy.signIn.complete",
    "mcpProxy.signOut",
    "mcpProxy.client.keep",
    "phone.state",
    "phone.pair",
    "phone.rekey",
    "phone.revoke",
  ],
  keepAppearance: ["settings.listHere", "settings.writeHere"],
  openFiles: ["machines.links"],
  reconnectMachines: ["machines.press"],
  moveHome: ["tendies.claimHome"],
  signInMachines: [
    "machines.signIn.begin",
    "machines.signIn.complete",
    "machines.signIn.status",
    "machines.signIn.cancel",
    "machines.signIn.underWay",
  ],
  openTerminals: [
    "terminals.open",
    "terminals.read",
    "terminals.write",
    "terminals.resize",
    "terminals.close",
  ],
  setUpHome: [
    "tendies.startHome",
    "machines.hosts",
    "machines.programs",
    "machines.links",
    "machines.press",
    "settings.list",
    "settings.listHere",
    "settings.write",
    "settings.writeHere",
  ],
  readHealth: ["daemon.report", "machines.links"],
  readResources: ["resources.read"],
  pressResources: ["resources.press"],
  dropWaiting: ["waiting.drop"],
  arrangeBoards: ["boards.discard", "boards.lock"],
  boardLayout: ["boards.layout"],
  pressBoards: ["boards.fields", "boards.press"],
  readAgain: ["boards.again"],
  commentPages: [
    "comments.send",
    "comments.reply",
    "comments.resolve",
    "comments.delete",
    "comments.clear",
  ],
  readKit: [],
} as const satisfies Readonly<Record<string, readonly ProcedureName[]>>;

export type Offer = keyof typeof OFFERS;

export type Offered = Readonly<Record<Offer, boolean>>;

export type MayCall = (name: ProcedureName) => boolean;

export const EVERY_CALL: MayCall = () => true;

export const offeredBy = (may: MayCall): Offered =>
  Object.fromEntries(
    Object.entries(OFFERS).map(([offer, needs]) => [offer, needs.every(may)]),
  ) as Offered;

const TAB_NEEDS: Readonly<Record<Subject["kind"], Offer | null>> = {
  home: null,
  tendy: null,
  settings: null,
  archive: "readArchive",
  health: "readHealth",
  kit: "readKit",
  terminal: "openTerminals",
};

export const tabOffered = (
  tab: Pick<Subject, "kind">,
  offered: Offered,
): boolean => {
  const needs = TAB_NEEDS[tab.kind];
  return needs === null || offered[needs];
};

const ACT_NEEDS: Readonly<Record<Exclude<Act["kind"], "open">, Offer | null>> =
  {
    close: null,
    ask: null,
    show: null,
    readEnded: "readArchive",
    answer: null,
    dismiss: null,
    jump: null,
    next: null,
    settings: null,
    rename: "tendTendies",
    name: "tendTendies",
    forget: "tendTendies",
    takeRole: "tendTendies",
    move: "tendTendies",
    order: "tendTendies",
    snooze: "tendTendies",
    wakeInto: "tendTendies",
    answerMove: "tendTendies",
    restart: "tendTendies",
    archive: "tendTendies",
    spawn: "startTendies",
    erase: "arrangeBoards",
    place: "arrangeBoards",
    discard: "arrangeBoards",
    lock: "arrangeBoards",
    dropWaiting: "dropWaiting",
    unstall: "unstallTendies",
  };

export const actOffered = (act: Act, offered: Offered): boolean => {
  if (act.kind === "open") return tabOffered(act.subject, offered);
  const needs = ACT_NEEDS[act.kind];
  return needs === null || offered[needs];
};

const COMMAND_NEEDS: ReadonlyMap<string, Offer> = new Map<string, Offer>([
  ["compact", "compactTurns"],
  ["model", "pickPrograms"],
  ["effort", "pickPrograms"],
  ["fork", "editSent"],
]);

export const commandOffered = (command: string, offered: Offered): boolean => {
  const needs = COMMAND_NEEDS.get(command);
  return needs === undefined || offered[needs];
};

const itemsOffered = (
  items: readonly (readonly Piece[])[],
): readonly (readonly Piece[])[] =>
  items.map(withoutPresses).filter((item) => item.length > 0);

const pieceOffered = (piece: Piece): readonly Piece[] => {
  switch (piece.kind) {
    case "press":
    case "presses":
      return [];
    case "card": {
      const pieces = withoutPresses(piece.pieces);
      return pieces.length === 0 ? [] : [{ kind: "card", pieces }];
    }
    case "row":
    case "list": {
      const items = itemsOffered(piece.items);
      return items.length === 0 ? [] : [{ kind: piece.kind, items }];
    }
    case "grid":
      return [
        {
          kind: "grid",
          heads: piece.heads.map((head) => ({
            label: head.label,
            beside: withoutPresses(head.beside),
          })),
          lines: piece.lines.map((line): GridLine => ({
            header: line.header,
            beside: withoutPresses(line.beside),
            cells: line.cells.map(withoutPresses),
            press: null,
            menu: [],
          })),
        },
      ];
    default:
      return [piece];
  }
};

export const withoutPresses = (pieces: readonly Piece[]): readonly Piece[] =>
  pieces.flatMap(pieceOffered);

const drawingOffered = (drawing: Drawing, offered: Offered): Drawing | null => {
  if (drawing.kind !== "view") return drawing;
  if (offered.pressBoards) return drawing;
  const pieces = withoutPresses(drawing.pieces);
  return pieces.length === 0 ? null : { ...drawing, pieces };
};

const drawnOffered = (
  drawn: DrawingView,
  offered: Offered,
): DrawingView | null => {
  const drawing = drawingOffered(drawn.drawing, offered);
  return drawing === null ? null : { ...drawn, drawing };
};

const viewOffered = (
  source: SourceView,
  offered: Offered,
): SourceView | null => {
  if (source.shape === "list" && !offered.pressBoards)
    return {
      ...source,
      view: {
        ...source.view,
        unpressed:
          source.view.unpressed ??
          (source.view.items.some(
            (item) => item.press !== null || item.also !== null,
          )
            ? DONE_ON_THE_COMPUTER
            : null),
        items: source.view.items
          .filter((item) => !actionsOnly(item))
          .map((item) => ({
            ...item,
            press: null,
            also: null,
          })),
      },
    };
  if (source.shape === "reference") {
    const shown = regionOffered(source.view.shown, offered)[0];
    return shown === undefined
      ? null
      : { ...source, view: { ...source.view, shown } };
  }
  if (source.shape === "component")
    return {
      ...source,
      view: {
        ...source.view,
        regions: source.view.regions.flatMap((one) =>
          regionOffered(one, offered),
        ),
      },
    };
  if (source.shape === "drawing") {
    const drawn = drawnOffered(source.view, offered);
    return drawn === null ? null : { shape: "drawing", view: drawn };
  }
  if (source.shape !== "canvas" || source.view.drawn === null) return source;
  const drawn = drawnOffered(source.view.drawn, offered);
  return drawn === null
    ? null
    : { shape: "canvas", view: { ...source.view, drawn } };
};

const regionOffered = (
  region: BoardRegion,
  offered: Offered,
): readonly BoardRegion[] => {
  if (region.view === null) return [region];
  const view = viewOffered(region.view, offered);
  return view === null ? [] : [{ ...region, view }];
};

const FILTERED_BOARDS = new WeakMap<Board, Board>();

export const boardOffered = (board: Board, offered: Offered): Board => {
  if (offered.pressBoards) return board;
  const cached = FILTERED_BOARDS.get(board);
  if (cached !== undefined) return cached;
  const filtered: Board = {
    ...board,
    regions: board.regions.flatMap((region) => regionOffered(region, offered)),
  };
  FILTERED_BOARDS.set(board, filtered);
  return filtered;
};

export const DONE_ON_THE_COMPUTER = "This is done on the computer.";

export const refusalShown = (kind: string, why: string): string =>
  kind === "unauthorized" && refusedAtTheDoor(why) ? DONE_ON_THE_COMPUTER : why;
