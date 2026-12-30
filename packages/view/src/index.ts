import type { Drawn as GraphDrawn } from "../../kit/src/parts/graph/graph";
import {
  type CardWays,
  A_FREE_TURN,
  isDraftState,
  callTally,
  isListed,
  NEEDS_YOU,
  STALLED,
  workWords,
  roleNameOf,
  type WantsKind,
  type CallTally,
  type RowAsks,
  type RowGroup,
  type RowProgress,
  type RowTag,
  type At,
  type Call,
  type AnsweredCall,
  type CallReply,
  type AskVersion,
  type QuestionWhen,
  type ProposedSettings,
  type OwnWords,
  type Asides,
  type CallId,
  type GardenListenerSwitch,
  type GardenBackyard,
  type GardenSnooze,
  type SnoozeUntil,
  type GardenRepository,
  type GardenBoard,
  type MachineEntry,
  type MachineRoles,
  type HomeAway,
  type MoveWaiting,
  type MoveAnswer,
  type After,
  type PageFormat,
  type PageId,
  type Region,
  type ComponentId,
  type ListedComponent,
  type RegionTrouble,
  type Reading,
  type RegionId,
  type RoleId,
  offeredFirstIn,
  type RoleInfo,
  type RolePalette,
  type Shape,
  type Standing,
  type Subject,
  type TendyHolds,
  type TendyId,
  type TendyLine,
  type Thread,
  type Maker,
  type GardenDescription,
  type ViewAsked,
  type MachineAppearance,
  type Appearance,
  type View,
  type WaitingCall,
  type WorkState,
  type SourceBinding,
  type NoteFacts,
  type Erased,
  type CardPlace,
  type Unstall,
} from "../../protocol/src/index";
import type { Piece, PressedOn, PressShown } from "./press";
import type { RepositoryLine } from "./repository";

export {
  openFieldsOf,
  piecesOf,
  presser,
  sentOf,
  SHORT_INPUT,
  undrawnWords,
  VALUE_CHARS,
  type GridHead,
  type GridLine,
  type Leaf,
  type OpenField,
  type OpenFields,
  type Piece,
  type PressedOn,
  type Presser,
  type PressShown,
  type Runs,
  type RunsShown,
  type Sendable,
  type Typed,
} from "./press";
export { isListed, unseenEscaped } from "../../protocol/src/index";

export type Tendy = Omit<TendyLine, "result" | "turns"> & {
  readonly line: string;
  readonly standing: Standing;
  readonly startedAt: At;
  readonly activeAt: At;
  readonly board: GardenBoard;
  readonly troubles: readonly RegionTrouble[];
  readonly components: readonly ListedComponent[];
  readonly holds: TendyHolds | null;
  readonly readings: readonly Reading[] | null;
  readonly knownBy: readonly string[];
  readonly notes: NoteFacts;
};

export type Drawn = {
  readonly by: TendyId;
  readonly region: RegionId;
  readonly view: View;
  readonly made: Maker;
  readonly at: At | null;
};

export type DrawnPage = {
  readonly tendy: TendyId;
  readonly page: PageId;
  readonly format: PageFormat;
  readonly revision: number;
};

export type Data = {
  readonly roles: readonly RoleInfo[];
  readonly tendies: readonly Tendy[];
  readonly asks: readonly Call[];
  readonly answered: readonly AnsweredCall[];
  readonly drawn: readonly Drawn[];
  readonly pages: readonly DrawnPage[];
  readonly threads: readonly Thread[];
  readonly waiting: readonly WaitingCall[];
  readonly machines: readonly MachineEntry[];
  readonly listenerSwitches: readonly GardenListenerSwitch[];
  readonly repositories: readonly GardenRepository[];
  readonly descriptions: readonly GardenDescription[];
  readonly views: readonly ViewAsked[];
  readonly appearances: readonly MachineAppearance[];
  readonly machineRoles: readonly MachineRoles[];
  readonly homesAway: readonly HomeAway[];
  readonly moves: readonly MoveWaiting[];
  readonly snoozes: readonly GardenSnooze[];
  readonly backyards: readonly GardenBackyard[];
};

export const HOME_NAME = "Home";

export const NEW_TENDY = "New Tendy";

export const homeOf = (data: Data): Tendy | null =>
  data.tendies.find((tendy) => tendy.parent === null) ?? null;

export const isHelper = (tendy: Pick<Tendy, "helping">): boolean =>
  tendy.helping !== null;

export const listedAt = (data: Pick<Data, "tendies">, id: TendyId): TendyId => {
  const tendy = data.tendies.find((one) => one.id === id);
  return tendy === undefined || isListed(tendy) || tendy.parent === null
    ? id
    : listedAt(data, tendy.parent);
};

export const shownNameOf = (
  data: Pick<Data, "tendies" | "machineRoles">,
  tendy: Tendy,
): string => {
  const reviewed = data.tendies.find((one) => one.id === tendy.parent);
  if (!isHelper(tendy) || reviewed === undefined) return tendy.name;
  return `${roleWordsIn(data, tendy).name} for ${reviewed.parent === null ? HOME_NAME : reviewed.name}`;
};

export const appearanceHere = (data: Data): Appearance | null => {
  const here = data.machines.find((one) => one.kind === "here");
  return (
    data.appearances.find((one) => one.machine === here?.machine)?.appearance ??
    null
  );
};

export const boardOf = (data: Data, subject: Subject): GardenBoard | null => {
  if (subject.kind === "home") return homeOf(data)?.board ?? null;
  if (subject.kind === "tendy")
    return (
      data.tendies.find((tendy) => tendy.id === subject.tendy)?.board ?? null
    );
  return null;
};

export type FaceState = "needs" | "working" | "idle";

export type Dot = "none" | "you" | "stall";

export type Pose = "quiet" | "attentive" | "working" | "presenting";

export type Face = {
  readonly state: FaceState;
  readonly dot: Dot;
  readonly pose: Pose;
  readonly word: string;
};

const quiet = (word: string): Face => ({
  state: "idle",
  dot: "none",
  pose: "quiet",
  word,
});

const NEEDS: Face = {
  state: "needs",
  dot: "you",
  pose: "attentive",
  word: NEEDS_YOU,
};

export const IDLE: Face = quiet("idle");

export const WAITS_FOR_THE_WAKE: Face = quiet("waits for the wake");

export const WAITS_TO_BEGIN: Face = quiet("waits to begin");

export const WAITS_FOR_A_FREE_TURN: Face = quiet(`waits for ${A_FREE_TURN}`);

export const faceOf = (state: WorkState, calls: boolean): Face => {
  if (calls) return NEEDS;
  switch (state.kind) {
    case "working":
      return {
        state: "working",
        dot: "none",
        pose: "working",
        word: workWords(state),
      };
    case "missed":
      return {
        state: "idle",
        dot: "stall",
        pose: "quiet",
        word:
          state.owedTo === null
            ? STALLED
            : `${STALLED} · ${state.owedTo} was told`,
      };
    case "waits":
      if (isDraftState(state)) return WAITS_TO_BEGIN;
      return state.forStep === A_FREE_TURN
        ? WAITS_FOR_A_FREE_TURN
        : quiet(workWords(state));
    case "idle":
    case "waitingOnYou":
    case "chooses":
      return IDLE;
    case "held":
    case "stoppedByDaemon":
    case "moving":
      return quiet(workWords(state));
  }
};

export type Activity = "working" | "stuck" | "resting";

const STUCK: ReadonlySet<WorkState["kind"]> = new Set([
  "missed",
  "held",
  "stoppedByDaemon",
]);

export const activityOf = (
  data: Pick<Data, "tendies">,
  id: TendyId,
): Activity => {
  const own = data.tendies.find((tendy) => tendy.id === id);
  if (own === undefined) return "resting";
  const helpers = data.tendies.filter(
    (tendy) => tendy.parent === id && isHelper(tendy),
  );
  if ([own, ...helpers].some((tendy) => tendy.state.kind === "working"))
    return "working";
  return STUCK.has(own.state.kind) ? "stuck" : "resting";
};

export const restingPose = (bubble: string | null): Pose =>
  bubble === null ? "quiet" : "presenting";

export type Palette = RolePalette | "unlisted";

export type RoleShown = { readonly name: string; readonly palette: Palette };

export type RoleOn = { readonly machine: string; readonly role: RoleId };

export const rolesOn = (
  data: Pick<Data, "machineRoles">,
  machine: string,
): readonly RoleInfo[] =>
  data.machineRoles.find((one) => one.machine === machine)?.roles ?? [];

export const roleWordsIn = (
  data: Pick<Data, "machineRoles">,
  on: RoleOn,
): RoleShown => {
  const role = rolesOn(data, on.machine).find((one) => one.id === on.role);
  return role === undefined
    ? { name: `${roleNameOf(on.role)}, not loaded`, palette: "unlisted" }
    : { name: role.name, palette: role.palette };
};

export const offeredFirstOf = (roles: readonly RoleInfo[]): RoleId | null => {
  const saying = offeredFirstIn(roles);
  return saying.length === 1 ? saying[0]!.id : null;
};

export type Choice<Value extends string> = {
  readonly value: Value;
  readonly label: string;
};

export type GardenChoice = Choice<TendyId> & { readonly depth: number };

export type Offered = {
  readonly roles: readonly Choice<RoleId>[];
  readonly first: RoleId | null;
};

export const offeredOn = (
  data: Pick<Data, "machineRoles">,
  machine: string,
): Offered => {
  const roles = rolesOn(data, machine);
  return {
    roles: roles
      .filter((role) => role.pickable)
      .map((role) => ({ value: role.id, label: role.name })),
    first: offeredFirstOf(roles),
  };
};

export type LineTone = "plain" | "ok" | "warn" | "waits";

export type Layout =
  | { readonly kind: "locked" }
  | { readonly kind: "changes"; readonly count: number };

export type TendyHeaderView = {
  readonly tendy: TendyId;
  readonly name: string;
  readonly palette: Palette;
  readonly role: string | null;
  readonly facts: readonly string[];
  readonly heard: string | null;
};

export type DetailsView = {
  readonly tendy: TendyId;
  readonly state: readonly string[];
  readonly standing: string;
};

export type AskWho = {
  readonly id: TendyId;
  readonly name: string;
  readonly role: string | null;
  readonly palette: Palette;
  readonly garden: string;
};

export type AskOptionView = {
  readonly key: string;
  readonly label: string;
  readonly consequence: string;
  readonly lean: boolean;
  readonly opens?: string;
};

export type AskQuestionView = {
  readonly key: string;
  readonly author?: string;
  readonly topic?: string;
  readonly sharing?: string;
  readonly readers?: readonly { readonly id: string; readonly name: string }[];
  readonly words: string;
  readonly when?: QuestionWhen;
  readonly options: readonly AskOptionView[];
  readonly several: boolean;
  readonly ownWords: OwnWords;
  readonly asides: Asides;
  readonly settings: ProposedSettings | null;
};

export type ShownPage = {
  readonly show: Extract<Act, { readonly kind: "show" }>;
  readonly preview?: Extract<Drawing, { readonly kind: "page" }>;
  readonly title: string | null;
  readonly page: { readonly tendy: TendyId; readonly page: PageId };
};

export type LookShows =
  | { readonly kind: "save" }
  | { readonly kind: "page"; readonly page: ShownPage }
  | { readonly kind: "link"; readonly url: string }
  | { readonly kind: "file"; readonly path: string }
  | { readonly kind: "none" };

type AnswerKind = Exclude<WantsKind, "look" | "trouble">;

export type CallWants =
  | (AnswerKind extends infer K
      ? K extends AnswerKind
        ? { readonly kind: K }
        : never
      : never)
  | { readonly kind: "look"; readonly shows: LookShows };

export type AskView<W extends CallWants = CallWants> = {
  readonly key: string;
  readonly ask: CallId;
  readonly who: AskWho;
  readonly at: string;
  readonly version: number;
  readonly holdsUp: string | null;
  readonly changed: string | null;
  readonly overdue: string | null;
  readonly title: string;
  readonly titleIsSubject?: true;
  readonly shared?: {
    readonly key: string;
    readonly together: readonly AskVersion[];
    readonly sources: readonly AskView[];
  };
  readonly line: string;
  readonly why: string | null;
  readonly wordsDrawn: WordsDrawn;
  readonly wants: W;
  readonly questions: readonly AskQuestionView[];
  readonly forAll: readonly PickForAll[];
  readonly sendsOnPick: boolean;
  readonly keepsPicks?: true;
  readonly raisedBy: AskRaisedBy;
  readonly clear: ClearOne;
  readonly clearAll: ClearAll | null;
  readonly open: AskOpen;
  readonly argument: ShownPage | null;
  readonly visual?: string;
  readonly waitsFor: string | null;
  readonly wentAheadOn: string | null;
};

export type PickForAll = {
  readonly label: string;
  readonly word: string;
  readonly says: string;
};

export type AskRaisedBy = "itself" | "tend";

export type WordsDrawn = CardWays["words"];

export type ClearAsked = { readonly title: string; readonly body: string };

export type ClearOne = {
  readonly act: Act;
  readonly word: "Clear" | "Seen";
  readonly says: string;
  readonly asks: ClearAsked | null;
};

export type ClearAll = {
  readonly press: string;
  readonly named: string;
  readonly title: string;
  readonly body: string;
  readonly acts: readonly Act[];
};

export type BoxAnswer = {
  readonly ask: CallId;
  readonly version: number;
  readonly placeholder: string;
};

export type WaitingLine = {
  readonly key: string;
  readonly what: string;
  readonly machine: string;
  readonly since: string;
  readonly refused: string | null;
  readonly drop: Act;
};

export type TroubleShown =
  | {
      readonly kind: "state";
      readonly who: string;
      readonly words: string;
      readonly acts: readonly TroubleAct[];
    }
  | { readonly kind: "refused"; readonly line: WaitingLine };

export type TroubleAct = { readonly word: string; readonly act: Act };

export type TroubleView = {
  readonly key: string;
  readonly wants: { readonly kind: "trouble"; readonly shown: TroubleShown };
};

export type CallView = AskView | TroubleView;

export const isTroubleView = (call: CallView): call is TroubleView =>
  call.wants.kind === "trouble";

export const tallyOf = (call: CallView): CallTally =>
  callTally(call.wants.kind, isTroubleView(call) ? 0 : call.questions.length);

export const waitingLinesOf = (view: AsksView): readonly WaitingLine[] => [
  ...view.waiting,
  ...view.calls.flatMap((call) =>
    isTroubleView(call) && call.wants.shown.kind === "refused"
      ? [call.wants.shown.line]
      : [],
  ),
];

export type CallKind = CallView["wants"]["kind"];

export type CallOf<K extends CallKind> = K extends "trouble"
  ? TroubleView
  : AskView<Extract<CallWants, { readonly kind: K }>>;

export type AsksView = {
  readonly calls: readonly CallView[];
  readonly waiting: readonly WaitingLine[];
  readonly none: string;
};

export type MoveAsked = {
  readonly tendy: TendyId;
  readonly name: string;
  readonly from: string;
  readonly into: string;
  readonly question: string;
  readonly why: string;
  readonly changes: readonly string[];
};

export type Moves = {
  readonly role: RoleId;
  readonly roles: readonly Choice<RoleId>[];
  readonly parent: TendyId;
  readonly parents: readonly GardenChoice[];
  readonly up: After | null;
  readonly down: After | null;
  readonly beside: readonly TendyId[];
  readonly moving: string | null;
  readonly asked: readonly MoveAsked[];
};

export type Rest =
  | { readonly kind: "reason"; readonly words: string }
  | {
      readonly kind: "nothing";
      readonly words: string;
      readonly quietFor: number;
    };

export const ARCHIVE_OFFERED_AFTER_MS = 3_600_000;

export const offersArchive = (rest: Rest): boolean =>
  rest.kind === "nothing" && rest.quietFor >= ARCHIVE_OFFERED_AFTER_MS;

export type TendyRowHead = {
  readonly id: TendyId;
  readonly name: string;
  readonly role: string;
  readonly palette: Palette;
  readonly place: string;
  readonly line: string;
  readonly age: string;
  readonly state: FaceState;
  readonly machine: string | null;
  readonly heard: string | null;
  readonly callsHeld: readonly string[];
  readonly unrevived: string | null;
  readonly rest: Rest | null;
  readonly snooze: RowSnooze;
  readonly moves: Moves;
};

export type RowSnooze =
  | { readonly kind: "snoozable"; readonly backyard: TendyId | null }
  | {
      readonly kind: "snoozed";
      readonly until: At;
      readonly wakesInto: readonly GardenChoice[];
    }
  | { readonly kind: "backyard" }
  | { readonly kind: "never" };

export type TendyRowView = TendyRowHead & {
  readonly started: readonly TendyRowView[];
};

export type TendiesView = { readonly tendies: readonly TendyRowView[] };

export type RunningItem = {
  readonly name: string;
  readonly line: string;
  readonly tone: LineTone;
};

export type RunningView = { readonly items: readonly RunningItem[] };

export type ListItem = {
  readonly id: string;
  readonly reference: string | null;
  readonly title: string;
  readonly end: string;
  readonly word: string | null;
  readonly tone: LineTone;
  readonly press: PressShown | null;
  readonly also: PressShown | null;
  readonly address: string | null;
  readonly opens: TendyId | null;
  readonly asks: RowAsks | null;
  readonly group: string | null;
  readonly tags: readonly RowTag[];
  readonly progress: RowProgress | null;
};

export const actionsOnly = (item: ListItem): boolean =>
  item.opens === null &&
  item.press?.label === item.title &&
  item.end === "" &&
  item.address === null &&
  (item.reference === null || item.reference === item.id) &&
  item.word === null &&
  item.asks === null &&
  item.tags.length === 0 &&
  item.progress === null;

export type RowsFailed = {
  readonly why: string;
  readonly since: string | null;
  readonly pressesWait: boolean;
};

export type RowsQuiet = {
  readonly machine: string;
  readonly since: string | null;
};

export type RowsRead = {
  readonly source: SourceBinding;
  readonly at: string | null;
  readonly failed: RowsFailed | null;
  readonly quiet: RowsQuiet | null;
};

export type ListView = {
  readonly from: string;
  readonly groups: readonly RowGroup[];
  readonly items: readonly ListItem[];
  readonly on: PressedOn;
  readonly unpressed: string | null;
  readonly here: boolean;
  readonly read: RowsRead;
};

export type Drawing =
  | {
      readonly kind: "view";
      readonly pieces: readonly Piece[];
      readonly on: PressedOn;
    }
  | {
      readonly kind: "page";
      readonly tendy: TendyId;
      readonly page: PageId;
      readonly format: PageFormat;
      readonly revision: number;
      readonly on: PressedOn;
    }
  | { readonly kind: "unheld"; readonly page: PageId };

export type DrawingView = {
  readonly by: string;
  readonly maker: string | null;
  readonly line: string;
  readonly drawing: Drawing;
};

export type SurfaceView = { readonly tendy: TendyId };

export type ConversationView = SurfaceView;

export type CanvasView = SurfaceView & {
  readonly drawn: DrawingView | null;
  readonly emptyLine: string;
};

export type HeldLine = {
  readonly key: string;
  readonly name: string;
  readonly why: string;
};

export type HeldView =
  | { readonly kind: "only"; readonly words: string }
  | { readonly kind: "each"; readonly toolkits: readonly HeldLine[] };

export type ListenerLine = {
  readonly key: string;
  readonly name: string;
  readonly says: string;
  readonly failed: string | null;
  readonly trouble: boolean;
};

export type HoldingView = {
  readonly tendy: TendyId;
  readonly name: string;
  readonly role: string;
  readonly palette: Palette;
  readonly held: HeldView;
  readonly stopped: string | null;
  readonly listeners: readonly ListenerLine[];
};

export type HoldsView = {
  readonly says: string | null;
  readonly tendies: readonly HoldingView[];
};

export type ResourcesView = {
  readonly garden: TendyId;
  readonly everyMachine: boolean;
  readonly machines: ReadonlySet<string>;
};

export type ShapeViews = {
  readonly tendy: TendyHeaderView;
  readonly asks: AsksView;
  readonly tendies: TendiesView;
  readonly list: ListView;
  readonly running: RunningView;
  readonly drawing: DrawingView;
  readonly conversation: ConversationView;
  readonly canvas: CanvasView;
  readonly holds: HoldsView;
  readonly graph: GraphView;
  readonly resources: ResourcesView;
};

export type GraphRead = {
  readonly name: string;
  readonly none: string;
  readonly drawn: GraphDrawn | null;
};

export type GraphView = GraphRead & {
  readonly on: PressedOn;
  readonly read: RowsRead;
};

export type ComponentView = {
  readonly id: ComponentId;
  readonly regions: readonly BoardRegion[];
};

export type SourceView =
  | {
      readonly [S in Shape]: {
        readonly shape: S;
        readonly view: ShapeViews[S];
      };
    }[Shape]
  | { readonly shape: "component"; readonly view: ComponentView }
  | {
      readonly shape: "reference";
      readonly view: {
        readonly garden: TendyId;
        readonly name: string;
        readonly shown: BoardRegion;
        readonly note?:
          | { readonly kind: "drawn"; readonly text: string }
          | { readonly kind: "open"; readonly why: string };
      };
    };

export type ProposalView = {
  readonly id: string;
  readonly change: "add" | "remove";
  readonly by: string;
};

export type BoardRegion = {
  readonly region: Region;
  readonly view: SourceView | null;
  readonly trouble: string | null;
  readonly proposals: readonly ProposalView[];
};

export type Board = {
  readonly of: TendyId;
  readonly id: string;
  readonly regions: readonly BoardRegion[];
  readonly layout: Layout;
  readonly repository: RepositoryLine | null;
};

export type AskOpen = Extract<Act, { readonly kind: "ask" }>;

export type Act =
  | { readonly kind: "open"; readonly subject: Subject }
  | { readonly kind: "ask"; readonly tendy: TendyId; readonly ask: CallId }
  | {
      readonly kind: "show";
      readonly tendy: TendyId;
      readonly region: RegionId;
    }
  | {
      readonly kind: "readEnded";
      readonly tendy: TendyId;
      readonly name: string;
    }
  | { readonly kind: "close"; readonly subject: Subject }
  | {
      readonly kind: "answer";
      readonly together?: readonly AskVersion[];
      readonly ask: CallId;
      readonly version: number;
      readonly replies: readonly CallReply[];
    }
  | { readonly kind: "dismiss"; readonly ask: CallId }
  | { readonly kind: "rename"; readonly tendy: TendyId; readonly spot: string }
  | { readonly kind: "name"; readonly tendy: TendyId; readonly name: string }
  | { readonly kind: "forget"; readonly tendy: TendyId }
  | {
      readonly kind: "takeRole";
      readonly tendy: TendyId;
      readonly role: RoleId;
    }
  | {
      readonly kind: "move";
      readonly tendy: TendyId;
      readonly parent: TendyId;
      readonly why: string;
    }
  | { readonly kind: "order"; readonly tendy: TendyId; readonly after: After }
  | {
      readonly kind: "snooze";
      readonly tendy: TendyId;
      readonly until: SnoozeUntil;
    }
  | {
      readonly kind: "wakeInto";
      readonly tendy: TendyId;
      readonly parent: TendyId;
      readonly why: string;
    }
  | {
      readonly kind: "answerMove";
      readonly tendy: TendyId;
      readonly head: TendyId;
      readonly answer: MoveAnswer;
      readonly words: string;
    }
  | { readonly kind: "restart"; readonly tendy: TendyId }
  | { readonly kind: "archive"; readonly tendy: TendyId }
  | { readonly kind: "spawn"; readonly parent: TendyId }
  | { readonly kind: "jump"; readonly tendy: TendyId }
  | { readonly kind: "next"; readonly tendy: TendyId }
  | { readonly kind: "erase"; readonly tendy: TendyId; readonly card: Erased }
  | {
      readonly kind: "place";
      readonly tendy: TendyId;
      readonly place: CardPlace;
    }
  | { readonly kind: "discard"; readonly tendy: TendyId }
  | { readonly kind: "lock"; readonly tendy: TendyId }
  | { readonly kind: "dropWaiting"; readonly waiting: string }
  | {
      readonly kind: "unstall";
      readonly tendy: TendyId;
      readonly how: Unstall;
    }
  | { readonly kind: "settings"; readonly garden: TendyId };

export type Acts = (act: Act) => Promise<void> | void;

export type FillBoard = (
  subject: Subject,
  board: GardenBoard,
  data: Data,
  now: number,
) => Board;
