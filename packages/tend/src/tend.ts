import {
  type Above,
  type AboveAt,
  cardPlace,
  closest,
  decodeEdit,
  decodeWith,
  idRefusalWords,
  letter as letterCodec,
  placeWordsOf,
  PageId,
  RegionId,
  RoleId,
  SettingId,
  type Answer,
  type Call,
  type CallId,
  type Raising,
  type Revision,
  type Showing,
  type BuildId,
  type BoardEdit,
  type Decoder,
  type Described,
  type IdKind,
  type Json,
  type Letter,
  type ListItem,
  type PageGiven,
  type Refusal,
  type Region,
  type Shape,
  type ReportedGroup,
  type TendyId,
  type TendyHolds,
  type Automations,
  type TendyStart,
  type Thread,
  type ThreadId,
  type View,
  type YourFolder,
  type Erased,
  type Hand,
  type CardPlace,
  type PlacedCard,
  type Pressed,
  factWords,
  type NoteFacts,
} from "../../protocol/src/index";
import type { WrittenBy } from "./drawn-asks";
import {
  inReach,
  reaches,
  rulingOf,
  tendiesNamed,
  type TendyRef,
} from "./ports";
import {
  thrownWords as wordsOf,
  within,
  type Branch,
  type BuiltFrom,
  type BranchAt,
  type MachineId,
  type Push,
  type ReadingAt,
  type RefName,
  type Timers,
  type World,
} from "../../world/src/index";
import { done, doneAll, refusal, refused, type Outcome } from "./answers";
import { CallName, ListenerId, toolkitOf, type ToolkitId } from "./ids";
import { inItsOwnNameRefusal } from "./press";
import type { KeptAsked, KeptCommand } from "./kept-command";
import type { Holding } from "./holding";
import type { LinkedMachine } from "./machines";
import { procedureInput } from "./procedure-input";
import type { Supervisor } from "./toolkit";
import type { Startable } from "./role";
import type {
  ArchivedEntry,
  Caller,
  Excused,
  GatedCall,
  MadeBy,
  Over,
  RecentCall,
  RefusedCall,
  Roster,
  RosterEntry,
  Ruled,
  Ruling,
  Telling,
} from "./ports";
import type { ListenerHeld, ListenerSource } from "./work";
import {
  callIsNeeded,
  callsOfTrouble,
  labelsOfTrouble,
  optionWithoutCall,
  RUNS_ONE_TOOL,
  runsOneTool,
  type Trouble,
  type TroubleIn,
} from "./trouble";
import { callsRefusal } from "./offer";
import { cardsTwiceWords, type Describing, type NewCard } from "./describe";
import type { Fetched } from "./fetched";
import { REPOSITORY_BY_A_TENDY } from "./repository";
import { aboveAnswer, pageOf } from "./forked-from";
import { restsOf, type ReadOutcome } from "./source-reads";
import {
  ASKS_OPEN_READ_BY_A_TOOLKIT,
  openAsksOf,
  sharedAsksOf,
  troublesOpen,
  type OpenAsksRead,
  type TroublesOpenRead,
} from "./open-asks";
import type { ChatKeyboard, Drawn, OnScreen } from "../../protocol/src/overlay";
import type { AllowedApp } from "./allowed-apps";
import { LANDED_BY_ITS_TENDY, PERSON_LANDS_NOTHING } from "./land";

export type Written =
  { readonly kind: "written" } | { readonly kind: "closed" };

export type Store = {
  get(key: string): Promise<Json | null>;
  put(key: string, value: Json): Promise<Written>;
  remove(key: string): Promise<Written>;
  keys(): Promise<readonly string[]>;
  update(
    key: string,
    change: (now: Json | null) => Json | null,
  ): Promise<Written>;
  transact(
    change: (now: Stored) => ReadonlyMap<string, Json | null>,
  ): Promise<Written>;
};

export type Stored = {
  get(key: string): Json | null;
  keys(): readonly string[];
};

export type SettingRead<T> =
  | { readonly kind: "value"; readonly value: T }
  | { readonly kind: "refused"; readonly refusal: Refusal };

export type SettingValue = {
  readonly chosen: Json | null;
  readonly default: Json;
};

export const PLACES = ["inside", "beside"] as const;

export type Place = (typeof PLACES)[number];

export const parsePlace = (text: string): Place | null =>
  PLACES.find((place) => place === text) ?? null;

export const placeWords = (text: string): string =>
  `a start's place is inside or beside, not ${JSON.stringify(text)}: inside starts the Tendy in your own garden, beside starts it next to you in the garden you stand in`;

export const BESIDE_NEEDS_A_TENDY =
  "only a Tendy starts one beside itself: the person, a supervisor and a toolkit's own hand act for a garden, and start a Tendy inside it";

export const HOME_STANDS_IN_NO_GARDEN =
  "Home's Tendy stands in no garden, so nothing can start beside it: start the Tendy inside Home's garden";

export const unseenBoardWords = (tendy: TendyId): string =>
  `${tendy} is no Tendy you can see, so its board is not read: name one garden.peers lists, or yourself`;

export const unseenCommentWords = (tendy: TendyId): string =>
  `${tendy} is no Tendy you can see, so no comment was left: name one garden.peers lists`;

export const COMMENTS_BY_A_TENDY =
  "a comment is left by a Tendy or by the person, never by a toolkit's own code";

const PRESS_COMMENTS_AS_ITS_TENDY =
  "a press comments, replies or resolves only as the Tendy that drew it, and no Tendy drew this one, so nothing was left: the person comments on the card itself";

export type ItsTendyWords = {
  readonly byToolkit: string;
  readonly undrawn: string;
};

type ItsHand =
  | { readonly kind: "hand"; readonly hand: Hand }
  | { readonly kind: "refused"; readonly why: keyof ItsTendyWords };

export const tendyDrawer = (pressed: Pressed): Hand | null =>
  pressed.drawnBy.kind === "tendy"
    ? { kind: "tendy", tendy: pressed.drawnBy.tendy }
    : null;

const itsHand = (
  caller: Caller,
  madeBy: MadeBy,
  personsCard: ToolkitId | null,
): ItsHand => {
  if (caller.kind === "tendy") return { kind: "hand", hand: caller.who };
  if (caller.kind !== "person") return { kind: "refused", why: "byToolkit" };
  if (madeBy.kind === "caller") return { kind: "hand", hand: caller.who };
  if (madeBy.kind === "offered")
    return madeBy.toolkit === personsCard
      ? { kind: "hand", hand: caller.who }
      : { kind: "refused", why: "undrawn" };
  if (madeBy.kind !== "pressed") return { kind: "refused", why: "byToolkit" };
  const drawer = tendyDrawer(madeBy.pressed);
  if (drawer !== null) return { kind: "hand", hand: drawer };
  const drawnBy = madeBy.pressed.drawnBy;
  return drawnBy.kind === "toolkit" && drawnBy.toolkit === personsCard
    ? { kind: "hand", hand: caller.who }
    : { kind: "refused", why: "undrawn" };
};

export const answeredByThePerson = (tend: Tend, toolkit: string): boolean =>
  tend.caller.kind === "person" &&
  tend.madeBy.kind === "offered" &&
  String(tend.madeBy.toolkit) === toolkit &&
  tend.madeBy.by === tend.caller.garden;

const COMPUTER = "computer";

export const APP_ALLOWED_BY_THE_PERSON =
  "an app is allowed only by the person's own Allow on the card computer use raised, so nothing was allowed";

export const asItsTendy = async (
  tend: Tend,
  words: ItsTendyWords,
  personsCard: ToolkitId | null,
  act: (by: Hand) => Promise<Answer>,
): Promise<Answer> => {
  const its = itsHand(tend.caller, tend.madeBy, personsCard);
  return its.kind === "hand"
    ? act(its.hand)
    : refused("denied", words[its.why]);
};

const COMMENTING: ItsTendyWords = {
  byToolkit: COMMENTS_BY_A_TENDY,
  undrawn: PRESS_COMMENTS_AS_ITS_TENDY,
};

export const unseenCallsWords = (tendy: TendyId): string =>
  `${tendy} is no Tendy you can see, so its calls are not read: name one garden.peers lists, or yourself`;

export const awayCallsWords = (entry: RosterEntry, here: MachineId): string =>
  `${entry.name} runs on ${placeWordsOf(entry.machine)}, not ${placeWordsOf(here)}, so its calls are not read here`;

export type CodeHere = {
  readonly active?: {
    readonly garden: TendyId;
    readonly role: RoleId;
    readonly safety: "yolo" | "reviewing";
    readonly automations: Automations;
    readonly toolkits: TendyHolds["toolkits"];
    readonly listeners: TendyHolds["listeners"];
  };
  readonly copy?: string;
  readonly sdk: string;
  readonly yours: YourFolder;
};

export type WorktreeHere =
  | {
      readonly kind: "worktree";
      readonly remote: string;
      readonly branch: Branch;
    }
  | { readonly kind: "none"; readonly why: string };

export type WorktreeLeaving = "landed" | "open";

export const TOOLKIT_MOVES_OFF =
  "a toolkit's own code moves a worktree only off a branch, back onto its Tendy's own: a Tendy moves its worktree onto a branch, or the worktree of a Tendy one level below it";

export const reservedBranchWords = (branch: Branch, holder: string): string =>
  `Tend reserves ${branch} for ${holder} while it is checked out there or a Git operation is in progress.`;

export const notHeldWords = (own: RefName, to: RefName): string =>
  `this worktree may push only ${own}, the branch it holds, not ${to}: put the worktree on that branch with branch.stand first, then push again`;

export type WorktreeMove =
  | { readonly kind: "branch"; readonly branch: Branch }
  | { readonly kind: "make"; readonly branch: Branch }
  | { readonly kind: "own" }
  | { readonly kind: "off"; readonly branch: Branch };

export type PublishedSource = {
  readonly source: string;
  readonly toolkit: string;
  readonly shape: Shape;
  readonly params: readonly string[];
};
export type DrawnWords = "own" | "caller";

export type ThreadsRead = {
  readonly reader: Hand;
  readonly threads: readonly Thread[];
};

export type BoardFormat = "html" | "mermaid" | "both";

export type BoardScope =
  | { readonly kind: "whole" }
  | { readonly kind: "some"; readonly elements: readonly string[] };

export type BoardRead =
  | {
      readonly kind: "board";
      readonly kept: readonly Region[];
      readonly shown: readonly Region[];
      /** Names in the existing description; absent on older board readers. */
      readonly notes?: readonly string[];
    }
  | { readonly kind: "refused"; readonly why: string };

export type TroublesRead =
  | { readonly kind: "troubles"; readonly groups: readonly ReportedGroup[] }
  | { readonly kind: "refused"; readonly why: string };

export type CallsRead =
  | { readonly kind: "calls"; readonly calls: readonly RecentCall[] }
  | { readonly kind: "refused"; readonly why: string };

export type RefusedRead =
  | { readonly kind: "refusals"; readonly refusals: readonly RefusedCall[] }
  | { readonly kind: "refused"; readonly why: string };

export type ListenerText = {
  readonly id: string;
  readonly every: number;
  readonly when: string;
  readonly then: string;
};

export type ReadingHere =
  ReadingAt | { readonly kind: "refused"; readonly why: string };

export type OwnFolder =
  | { readonly kind: "folder"; readonly path: string }
  | { readonly kind: "refused"; readonly why: string };
export type StartAsked = Omit<TendyStart, "role"> & { readonly role: string };

export type Assignment = {
  readonly key: string;
  readonly generation: string;
  readonly quiet: boolean;
};

// Authenticated resource access is bound to the calling toolkit by the daemon.
// Tool inputs cannot select the supervisor, pool or caller identity.
// `saved` answers from Leasehold's record of its leases, with the launch each
// was given, and runs nothing. Every other name can run a lease's program.
export type ResourceClient = (
  name:
    "lease" | "held" | "saved" | "lease_wait" | "using" | "keep" | "release",
  args: Record<string, Json>,
  context: {
    owner: string;
    launch?: Record<string, Json>;
    temporary?: boolean;
    limit?: number;
    summary?: boolean;
  },
) => Promise<Json>;

// The names of the environment a command does not inherit.
export type RunAsked = { readonly unset: readonly string[] };

export const RUN_AS_IS: RunAsked = { unset: [] };

export type ComputerUse = {
  allowApp(app: AllowedApp): Promise<Answer>;
  // Has the overlay's chat let the keyboard go for a Tendy that takes over, unless the person uses it there.
  freeKeyboard(): Promise<ChatKeyboard>;
  // Has the overlay show or hide its own drawing of that Tendy, while computer use draws it out at work, and answers where it stands: the point under its feet on the screen. Null when the overlay does not show that Tendy, or did not do it within a second.
  overlayTendy(tendy: TendyId, drawn: Drawn): Promise<OnScreen | null>;
};

export type Tend = {
  readonly caller: Caller;
  readonly madeBy: MadeBy;
  readonly machine: MachineId;
  // The machine this call was sent from: another one when a toolkit runs its own tool here over a link.
  readonly sender: MachineId;
  readonly build: BuildId;
  readonly builtFrom: BuiltFrom;
  readonly world: World;
  readonly folder: OwnFolder;
  readonly store: Store;
  readonly resources?: ResourceClient;
  readonly signal: AbortSignal;
  call(call: string, input: Json): Promise<Answer>;
  onMachine(machine: string, call: string, input: Json): Promise<Answer>;
  proxied(tool: string, input: Json): Promise<Answer>;
  start(input: StartAsked): Promise<Answer>;
  startForked(
    role: string,
    brief: string,
    place: Place,
    name: string | null,
  ): Promise<Answer>;
  /** A null name is a Tendy's own, as when the person starts one. */
  draft(
    role: string,
    name: string | null,
    place: Place,
    cards: readonly NewCard[],
  ): Promise<Answer>;
  begin(tendy: TendyId, brief: string): Promise<Answer>;
  draftCard(tendy: TendyId, card: NewCard): Promise<Answer>;
  end(tendy: TendyId, why: string): Promise<Answer>;
  rename(tendy: TendyId, name: string): Promise<Answer>;
  repositories(): Promise<Answer>;
  chooseRepository(
    garden: TendyId | "own",
    repository: string,
  ): Promise<Answer>;
  archived(): readonly ArchivedEntry[];
  forkedFrom(page: string): Promise<Answer>;
  takeRole(role: string): Promise<Answer>;
  changeRole(tendy: TendyId, role: string): Promise<Answer>;
  leaveResult(outcome: string, words: string): Promise<Answer>;
  resultOf(tendy: TendyRef): Promise<Answer>;
  waitForResult(
    tendy: TendyRef,
    after?: string,
    stop?: boolean,
  ): Promise<Answer>;
  proposeName(name: string): Promise<Answer>;
  stand(line: string): Promise<Answer>;
  compact(keep: string): Promise<Answer>;
  ask(raising: Raising): Promise<Answer>;
  revise(revision: Revision): Promise<Answer>;
  show(look: Showing): Promise<Answer>;
  trouble(trouble: Trouble): Promise<Answer>;
  gardenTrouble(trouble: Trouble): Promise<Answer>;
  withdraw(ask: CallId, why: string): Promise<Answer>;
  close(
    ask: CallId,
    why: string,
    answeredElsewhere: string | null,
  ): Promise<Answer>;
  mail(to: TendyId, body: string): Promise<Answer>;
  sendCards(
    to: TendyId,
    names: readonly string[],
    words: string,
  ): Promise<Answer>;
  assign(to: TendyId, words: string, about: Assignment | null): Promise<Answer>;
  settled(to: TendyId, key: string): Promise<Answer>;
  promise(
    to: TendyId,
    key: string,
    words: string,
    within: number,
    excuses?: Excused,
  ): Promise<Answer>;
  unpromise(to: TendyId, key: string, mail: string | null): Promise<Answer>;
  draw(region: string, view: View, words: DrawnWords): Promise<Answer>;
  fyi(to: TendyId, body: string): Promise<Answer>;
  unfyi(to: TendyId, fyi: string): Promise<Answer>;
  page(region: string, page: string, body: PageGiven): Promise<Answer>;
  pageAsCaller(region: string, page: string, body: PageGiven): Promise<Answer>;
  propose(edit: BoardEdit): Promise<Answer>;
  describe(statements: string): Promise<Answer>;
  note(name: string, title: string, statements: string): Promise<Answer>;
  erase(kind: Erased["kind"], name: string): Promise<Answer>;
  place(
    kind: PlacedCard["kind"],
    name: string,
    x: number,
    y: number,
  ): Promise<Answer>;
  exportBoard(format: BoardFormat, scope: BoardScope): Promise<Answer>;
  description(): Answer;
  comment(to: TendyId, about: Json, body: string): Promise<Answer>;
  reply(thread: ThreadId, body: string): Promise<Answer>;
  resolve(thread: ThreadId, resolved: boolean): Promise<Answer>;
  threads(): ThreadsRead;
  board(tendy: TendyId): BoardRead;
  sources(): readonly PublishedSource[];
  code(): Promise<CodeHere>;
  setting<T>(id: string, as: Decoder<T>): SettingRead<T>;
  // What only Tend's own computer use may ask of Tend. Null for every other toolkit.
  readonly computer: ComputerUse | null;
  // When the person last wrote to a Tendy from this machine, or "". What another machine says they wrote does not count.
  lastWrote(tendy: TendyId): string;
  items(id: string): readonly ListItem[];
  listen(listener: ListenerText): Promise<Answer>;
  unlisten(id: string): Promise<Answer>;
  listeners(): readonly ListenerHeld[];
  push(push: Push): Promise<Answer>;
  squash(base: Branch, message: string, standing: BranchAt): Promise<Answer>;
  rebase(base: Branch, standing: BranchAt): Promise<Answer>;
  land(): Promise<Answer>;
  worktree(): Promise<WorktreeHere>;
  fetched(): Promise<Fetched>;
  moveWorktree(
    tendy: TendyId,
    to: WorktreeMove,
    leaving: WorktreeLeaving,
  ): Promise<Answer>;
  moveReading(tendy: TendyId, at: ReadingAt): Promise<Answer>;
  readingOf(tendy: TendyId): ReadingHere;
  give(path: string, label: string | null): Promise<Answer>;
  run(line: string, asked?: RunAsked): Promise<Answer>;
  keptCommand(kept: KeptCommand): Promise<Answer>;
  fetch(url: string): Promise<Answer>;
  roster(): Roster;
  linked(): readonly LinkedMachine[];
  toolsOf(tendy: TendyId): readonly CallName[];
  startable(): readonly Startable[];
  opensRole(): boolean;
  covered(): readonly RosterEntry[];
  told(tendy: TendyId): Promise<Telling>;
  refused(): RefusedRead;
  calls(tendy: TendyId): CallsRead;
  troubles(): TroublesRead;
  openAsks(): OpenAsksRead;
  sharedAsks(): ReturnType<typeof sharedAsksOf>;
  asksOpen(): TroublesOpenRead;
};

export type Host = {
  call(
    tend: Tend,
    within: ToolkitId | null,
    call: CallName,
    input: Json,
  ): Promise<Answer>;
  onMachine(
    tend: Tend,
    within: ToolkitId,
    machine: string,
    call: CallName,
    input: Json,
  ): Promise<Answer>;
  proxied(
    tend: Tend,
    toolkit: ToolkitId,
    tool: string,
    input: Json,
  ): Promise<Answer>;
  start(tend: Tend, input: TendyStart): Promise<Answer>;
  fork(
    tend: Tend,
    by: TendyId,
    role: RoleId,
    brief: string,
    place: Place,
    name: string | null,
  ): Promise<Answer>;
  draft(
    tend: Tend,
    by: DraftedBy,
    role: RoleId,
    name: string | null,
    place: Place,
    cards: readonly NewCard[],
  ): Promise<Answer>;
  begin(tend: Tend, tendy: TendyId, brief: string): Promise<Answer>;
  draftCard(tend: Tend, tendy: TendyId, card: NewCard): Promise<Answer>;
  end(tend: Tend, tendy: TendyId, why: string): Promise<Answer>;
  rename(tend: Tend, tendy: TendyId, name: string): Promise<Answer>;
  repositories(tend: Tend, by: TendyId): Promise<Answer>;
  chooseRepository(
    tend: Tend,
    by: TendyId,
    garden: TendyId,
    repository: string,
  ): Promise<Answer>;
  archived(tend: Tend): readonly ArchivedEntry[];
  above(tend: Tend, at: AboveAt | null): Promise<Above>;
  takeRole(tend: Tend, by: TendyId, role: RoleId): Promise<Answer>;
  changeRole(
    tend: Tend,
    by: TendyId,
    tendy: TendyId,
    role: RoleId,
  ): Promise<Answer>;
  leaveResult(
    tend: Tend,
    within: ToolkitId | null,
    by: TendyId,
    outcome: string,
    words: string,
  ): Promise<Answer>;
  resultOf(tend: Tend, tendy: TendyId): Promise<Answer>;
  waitForResult(
    by: TendyId,
    peer: TendyId,
    after: string | null,
    stop: boolean,
  ): Answer;
  proposeName(tend: Tend, by: TendyId, name: string): Promise<Answer>;
  stand(tend: Tend, by: TendyId, line: string): Promise<Answer>;
  compact(tend: Tend, by: TendyId, keep: string): Promise<Answer>;
  ask(tend: Tend, raising: Raising): Promise<Answer>;
  revise(tend: Tend, revision: Revision): Promise<Answer>;
  show(tend: Tend, look: Showing): Promise<Answer>;
  trouble(
    tend: Tend,
    toolkit: ToolkitId,
    by: TendyId,
    trouble: Trouble,
    named: TroubleIn,
  ): Promise<Answer>;
  withdraw(tend: Tend, ask: CallId, why: string): Promise<Answer>;
  close(
    tend: Tend,
    ask: CallId,
    why: string,
    answeredElsewhere: string | null,
  ): Promise<Answer>;
  sendCards(
    tend: Tend,
    by: TendyId,
    to: TendyId,
    names: readonly string[],
    words: string,
  ): Promise<Answer>;
  mail(
    tend: Tend,
    toolkit: ToolkitId | null,
    to: TendyId,
    body: string,
  ): Promise<Answer>;
  assign(
    tend: Tend,
    toolkit: ToolkitId,
    to: TendyId,
    words: string,
    about: Assignment | null,
  ): Promise<Answer>;
  settled(
    tend: Tend,
    toolkit: ToolkitId,
    to: TendyId,
    key: string,
  ): Promise<Answer>;
  promise(
    tend: Tend,
    toolkit: ToolkitId,
    to: TendyId,
    key: string,
    words: string,
    within: number,
    excuses: Excused,
  ): Promise<Answer>;
  unpromise(
    tend: Tend,
    toolkit: ToolkitId,
    to: TendyId,
    key: string,
    mail: string | null,
  ): Promise<Answer>;
  fyi(
    tend: Tend,
    toolkit: ToolkitId | null,
    to: TendyId,
    body: string,
  ): Promise<Answer>;
  unfyi(tend: Tend, to: TendyId, fyi: string): Promise<Answer>;
  draw(
    tend: Tend,
    toolkit: ToolkitId | null,
    region: RegionId,
    view: View,
  ): Promise<Answer>;
  page(
    tend: Tend,
    toolkit: ToolkitId | null,
    region: RegionId,
    page: PageId,
    body: PageGiven,
  ): Promise<Answer>;
  propose(tend: Tend, by: TendyId, edit: BoardEdit): Promise<Answer>;
  describe(
    tendy: TendyId,
    describing: Describing,
    writtenBy: WrittenBy,
  ): Promise<Answer>;
  erase(tendy: TendyId, card: Erased): Promise<Answer>;
  place(tendy: TendyId, place: CardPlace): Promise<Answer>;
  exportBoard(
    tendy: TendyId,
    format: BoardFormat,
    scope: BoardScope,
    signal: AbortSignal,
  ): Promise<Answer>;
  described(tendy: TendyId): Described;
  noteFacts(tendy: TendyId): NoteFacts;
  comment(by: Hand, letter: Letter): Promise<Answer>;
  reply(by: Hand, thread: ThreadId, body: string): Promise<Answer>;
  resolve(by: Hand, thread: ThreadId, resolved: boolean): Promise<Answer>;
  threads(tendy: TendyId): readonly Thread[];
  board(tend: Tend, tendy: TendyId): BoardRead;
  sources(tend: Tend): readonly PublishedSource[];
  code(tend: Tend): Promise<CodeHere>;
  listen(tend: Tend, listener: ListenerSource): Promise<Answer>;
  unlisten(tend: Tend, listener: ListenerId): Promise<Answer>;
  listeners(tend: Tend): readonly ListenerHeld[];
  push(tend: Tend, by: TendyId, push: Push): Promise<Answer>;
  squash(
    tend: Tend,
    by: TendyId,
    base: Branch,
    message: string,
    standing: BranchAt,
  ): Promise<Answer>;
  rebase(
    tend: Tend,
    by: TendyId,
    base: Branch,
    standing: BranchAt,
  ): Promise<Answer>;
  land(tend: Tend, by: TendyId): Promise<Answer>;
  worktree(tend: Tend): Promise<WorktreeHere>;
  fetched(tend: Tend): Promise<Fetched>;
  moveWorktree(
    tend: Tend,
    tendy: TendyId,
    to: WorktreeMove,
    leaving: WorktreeLeaving,
  ): Promise<Answer>;
  moveReading(tend: Tend, tendy: TendyId, at: ReadingAt): Promise<Answer>;
  readingOf(tend: Tend, tendy: TendyId): ReadingHere;
  give(
    tend: Tend,
    by: TendyId,
    path: string,
    label: string | null,
  ): Promise<Answer>;
  run(tend: Tend, by: TendyId, line: string, asked: RunAsked): Promise<Answer>;
  keptCommand(tend: Tend, toolkit: ToolkitId, kept: KeptAsked): Promise<Answer>;
  fetch(tend: Tend, by: TendyId, url: string): Promise<Answer>;
  setting(tend: Tend, id: SettingId): SettingValue | null;
  readonly computer: ComputerUse;
  lastWrote(tendy: TendyId): string;
  items(tend: Tend, id: SettingId): readonly ListItem[];
  roster(tend: Tend): Roster;
  linked(tend: Tend): readonly LinkedMachine[];
  readonly holds: Holding["holds"];
  startable(tend: Tend): readonly Startable[];
  opensRole(tend: Tend): boolean;
  covered(tend: Tend): readonly RosterEntry[];
  told(tendy: TendyId): Promise<Telling>;
  refused(tend: Tend): readonly RefusedCall[];
  supervises(toolkit: ToolkitId): boolean;
  pressable(call: CallName): boolean;
  calls(tend: Tend, tendy: TendyId): CallsRead;
  troubles(tend: Tend): readonly ReportedGroup[];
  openAsks(tend: Tend): readonly Call[];
  troubleOpen(tend: Tend, toolkit: ToolkitId): readonly Call[];
};

export type Opening = {
  readonly host: Host;
  readonly caller: Caller;
  readonly madeBy: MadeBy;
  readonly machine: MachineId;
  // Left out where the call was made on this machine.
  readonly sender?: MachineId;
  readonly build: BuildId;
  readonly builtFrom: BuiltFrom;
  readonly world: World;
  readonly folders: string;
  readonly store: Store;
  readonly resources?: ResourceClient;
  readonly toolkit: ToolkitId | null;
};

export type Opened = { readonly tend: Tend; end(): void };

const CALL_ENDED = "the call this was handed to has ended";

export const TOOL_DEADLINE_MS = 60_000;

const PERSON_ASKS_NOBODY =
  "the person does not ask themselves: what a tool would ask them, their own press has already said";

export const ASK_RAISED_BY_ITS_TENDY =
  "an ask is raised by a Tendy, as its own";

export const ASK_REVISED_BY_ITS_TENDY =
  "an ask is revised by the Tendy that raised it, as its own";

export const LOOK_SHOWN_BY_ITS_TENDY = "a look is shown by a Tendy, as its own";

export const ONLY_A_TENDY_LISTENS =
  "only a Tendy adds a listener, for itself: a toolkit and a role declare their own in listens";

const PERSON_LISTENS_TO_NOTHING =
  "the person keeps no listener: a Tendy adds one, and a toolkit or a role declares its own";

export const PERSON_HOLDS_NO_WORKTREE =
  "the person holds no worktree: a Tendy pushes, squashes and rebases, from its own";

const PERSON_PINS_NO_READING =
  "the person pins no checkout: a Tendy's checkout is put at a commit by that Tendy or the Tendy one level above it";

export const pinnedByWords = (kind: string): string =>
  `a ${kind} reads no checkout of its own; only a Tendy puts its checkout at a commit, or the checkout of a Tendy one level below it`;

export const notReadWords = (name: string): string =>
  `${name} is not you nor a Tendy one level below you: where a checkout stands is read by its own Tendy or the Tendy one level above it`;

export const notPinnedWords = (name: string): string =>
  `${name} is not you nor a Tendy one level below you: a checkout is put at a commit by its own Tendy or the Tendy one level above it`;

export const noWorktreeWords = (kind: Caller["kind"]): string =>
  `a ${kind} has no worktree of its own; only a Tendy pushes, squashes or rebases, from its worktree`;

export const AUTOMATIONS_OFF =
  "not until Automations is on in this garden: the Tendy heading it proposes that with settings.change, so mail it if it is not you";

export const ROLE_TAKEN_BY_ITS_TENDY =
  "a role is taken by a Tendy for itself, or changed by the Tendy one level above it: the person changes a Tendy's role from the list, and a supervisor and a toolkit's own hand change none";

export const FORKED_BY_ITS_TENDY =
  "a fork carries the conversation of the Tendy that asks for it, so a Tendy forks only in its own call: the person, a supervisor, a toolkit's own hand and a listener start a Tendy fresh with garden.start";

export const SENT_WITH_WORDS =
  "name the cards to send and say in words why you send them";

export const SENT_BY_ITS_TENDY =
  "a card is sent by the Tendy whose board holds it, in its own call";

export const SENT_TO_ITSELF = "those cards are on your board already";

export type DraftedBy = Extract<Hand, { readonly kind: "tendy" | "person" }>;

/** Whose draft it is: one the person presses is of the Tendy that drew the press. */
export const drafterOf = (asked: DraftedBy, madeBy: MadeBy): DraftedBy => {
  const drawer = madeBy.kind === "pressed" ? tendyDrawer(madeBy.pressed) : null;
  return drawer?.kind === "tendy" ? drawer : asked;
};

export const DRAFTED_BY_A_TENDY =
  "a draft stands in the garden of the Tendy that makes it, or on whose board the person presses, so nobody else makes one";

const WORDS_UNSAID = `a draw says whose words it draws, after its view: "own" when its toolkit made them from the input by its code, "caller" when they are its caller's`;

export const NAMED_AFTER_THE_PLACE =
  "a start takes, after its place, the name the person will know the new Tendy by, or null for a word Tend gives it";

export const OFFERED_SETTLES_NO_QUESTION =
  "a tool run from an option the person picked acts as the person, yet withdraws and closes no question: the answer settles the question it was picked on, and the person clears others on the card";

export const TROUBLE_SHOWN_BY_ITS_TOOLKIT =
  "trouble is shown by a toolkit's code, as the Tendy that code acts as: a Tendy's agent asks the person itself, and the person and a supervisor show none";

export const GARDEN_TROUBLE_BY_ITS_TOOLKIT =
  "trouble is shown in the garden's name by a toolkit's code, as the Tendy whose garden that code runs in: a Tendy's agent asks the person itself, and the person and a supervisor show none";

export const ASSIGNED_BY_A_TOOLKIT =
  "work is assigned by a toolkit's own code, which reopens the round its Tendy owes a result for: a Tendy mails, and the person says it";

export const PROMISED_BY_A_TOOLKIT =
  "mail is promised by a toolkit's own code, about work it finishes for a Tendy: a Tendy and the person promise none";

const PROMISE_MOST_MS = 24 * 24 * 60 * 60_000;

export const PROMISE_WITHIN =
  "a promise holds for a whole number of milliseconds above zero and at most 24 days, as long as the work may take: past it, its Tendy is judged as if nothing was promised";

export const RESULT_LEFT_BY_ITS_TENDY =
  "a result is left by a Tendy, as its own and nobody else's: the person, a supervisor and a toolkit's own hand leave none";

const KEEP_SAYS_SOMETHING =
  "keep says what you need after the compaction: what is done, where it is and what comes next, so it cannot be blank";

export const COMPACTED_BY_ITS_TENDY =
  "a Tendy compacts its own conversation alone: a supervisor and a toolkit's own hand compact none";

export const STANDING_SET_BY_ITS_TENDY =
  "a standing is set by a Tendy, for its own work alone: a supervisor and a toolkit's own hand set none";

export const NAME_PROPOSED_BY_ITS_TENDY =
  "a name is proposed by a Tendy, for its own garden alone: the person names a Tendy at its start or renames it, and a supervisor and a toolkit's own hand propose none";

export const OUTCOME_AT_MOST = 40;

export const RESULT_WORDS_AT_MOST = 4000;

const OUTCOME_WORDS = `an outcome is 1 to ${OUTCOME_AT_MOST} characters on one line, a label such as approved or changes wanted; say the rest in words`;

export const resultRefusal = (
  outcome: string,
  words: string,
): string | null => {
  const length = [...outcome].length;
  if (outcome.trim() === "") return `${OUTCOME_WORDS}: this one is empty`;
  if (/[\r\n]/.test(outcome))
    return `${OUTCOME_WORDS}: this one runs over more than one line`;
  if (length > OUTCOME_AT_MOST)
    return `${OUTCOME_WORDS}: this one has ${length}`;
  const said = [...words].length;
  if (said > RESULT_WORDS_AT_MOST)
    return `a result's words are at most 4,000 characters, and these have ${said}: say it shorter, since nothing is cut`;
  return null;
};

const unseenWords = (ref: TendyRef): string =>
  `you see no Tendy called ${ref}: you read your own result and those of the Tendies beside you in your garden and below you`;

const FOLDER_KEPT_BY_A_TOOLKIT =
  "only a toolkit's own code keeps a folder on a machine: a Tendy, a role and the person keep none of their own";

export const PROXIED_BY_A_TOOLKIT =
  "only the code of a toolkit that redefines an MCP server calls that server's real tools: a Tendy, a role and the person call the tools they are shown";

export const noToolWords = (call: string): string =>
  `no tool is called ${call}`;

export const RUN_BY_A_TOOLKIT =
  "only a toolkit's own code runs one of its tools on a machine: a Tendy, a role and the person call a tool instead";

export const REFUSALS_FOR_A_SUPERVISOR =
  "only a supervising toolkit's own code reads the calls refused at the gate: a Tendy, the person and a toolkit that supervises nothing do not";

export const TROUBLES_BY_A_TOOLKIT =
  "only a toolkit's own code reads Health's troubles on its machine: a Tendy, a role and the person do not";

export const notItsOwnWords = (toolkit: ToolkitId, call: CallName): string =>
  `${toolkit} runs only its own tools on a machine, and ${call} is ${toolkitOf(call)}'s`;

export const notForAMachineWords = (call: CallName): string =>
  `${call} is not run for another machine: a machine runs there only the tools a toolkit keeps for toolkits`;

export const GIVEN_BY_A_TENDY =
  "a file is given to the person by a Tendy, in its own call, its own listener, or the person's press of a card it drew: the person's own call, a press of a card no Tendy drew, a supervisor and a toolkit's own hand give none";

export const RUN_BY_ITS_TENDY =
  "a command is run by a Tendy in its own folder, in its own call, its own listener, or the person's press of a card it drew: the person's own call, a press of a card no Tendy drew, a supervisor and a toolkit's own hand run none";

export const FETCHED_BY_ITS_TENDY =
  "a web address is fetched by a Tendy, in its own call, its own listener, or the person's press of a card it drew: the person's own call, a press of a card no Tendy drew, a supervisor and a toolkit's own hand fetch none";

export const KEPT_COMMAND_BY_A_TOOLKIT =
  "a command kept in a setting is run by a toolkit's code, which asks before it runs it: a Tendy, a role and the person run commands of their own";

export const BLANK_COMMAND =
  "a command is one line of shell to run, so it cannot be blank";

export const fetchAddressWords = (url: string): string =>
  `a fetch takes a web address that starts with http:// or https://, not ${JSON.stringify(url)}`;

const isWebAddress = (url: string): boolean =>
  URL.canParse(url) && ["http:", "https:"].includes(new URL(url).protocol);

export const ERASED_BY_ITS_TENDY =
  "a Tendy erases a card of its own board, in its own call, its own listener, or the person's press of a card it drew; otherwise the person erases with Delete on the card's bar";

export const PLACED_BY_ITS_TENDY =
  "a Tendy places a card of its own board, in its own call, its own listener, or the person's press of a card it drew; otherwise the person drags the card by its bar";

export const DESCRIBED_BY_ITS_TENDY =
  "a garden's description is written and read by its own Tendy, in its own call, its own listener, or the person's press of a card it drew: the person's own call, a press of a card no Tendy drew, a supervisor and a toolkit's own hand neither write nor read it";

export const NO_DESCRIPTION =
  "your garden has no description yet: write one with board.describe";

export const LIVE_FACTS =
  "Tend reads each Fact from its source and redraws it with no turn of yours, so you never poll, redraw or forward it; a passage that may be stale keeps your words until you rewrite its note";

const descriptionAnswer = (
  described: Described,
  facts: () => NoteFacts,
): Answer => {
  if (described.kind === "none") return done("none", NO_DESCRIPTION);
  const live = factWords(facts());
  return doneAll({
    description: described.text,
    kit: described.kit,
    ...(live.length === 0 ? {} : { live: [...live], maintains: LIVE_FACTS }),
  });
};

export const PROPOSED_BY_ITS_TENDY =
  "a change to a board is proposed by its own Tendy, in its own hand: the person proposes their own on the board, and a supervisor and a toolkit's own hand propose none";

const editCodec: Decoder<BoardEdit> = {
  decode: (value, _where, refuse) => decodeEdit(value, "edit", refuse),
};

const closedStore = (store: Store, ended: AbortSignal): Store => {
  const closed: Promise<Written> = Promise.resolve({ kind: "closed" });
  return {
    get: (key) => store.get(key),
    keys: () => store.keys(),
    put: (key, value) => (ended.aborted ? closed : store.put(key, value)),
    remove: (key) => (ended.aborted ? closed : store.remove(key)),
    update: (key, change) =>
      ended.aborted ? closed : store.update(key, change),
    transact: (change) => (ended.aborted ? closed : store.transact(change)),
  };
};

const settingRead = <T>(
  id: SettingId,
  value: SettingValue,
  as: Decoder<T>,
): SettingRead<T> => {
  if (value.chosen === null) {
    const fallback = decodeWith(as, value.default);
    if (fallback.kind === "refused")
      throw new Error(
        `the setting ${id} is declared as another type: ${fallback.why}`,
      );
    return { kind: "value", value: fallback.value };
  }
  const chosen = decodeWith(as, value.chosen);
  if (chosen.kind === "decoded") return { kind: "value", value: chosen.value };
  const detail = typeof value.chosen === "string" ? "" : ` (${chosen.why})`;
  return {
    kind: "refused",
    refusal: refusal(
      "invalid",
      `the value chosen for ${id} does not read as that setting${detail}; choose it again in settings`,
    ),
  };
};

export const openTend = (opening: Opening): Opened => {
  const { host, caller, madeBy, world, toolkit } = opening;
  const isOwnCall = caller.kind === "tendy" && madeBy.kind === "caller";
  const ending = new AbortController();
  const store = closedStore(opening.store, ending.signal);
  const act = (verb: () => Promise<Answer>): Promise<Answer> =>
    ending.signal.aborted
      ? Promise.resolve(refused("gone", CALL_ENDED))
      : verb();
  const shown = (
    own: ToolkitId,
    as: TendyId,
    trouble: Trouble,
    named: TroubleIn,
  ): Promise<Answer> => {
    const uncalled = optionWithoutCall(trouble);
    if (uncalled !== null)
      return Promise.resolve(refused("invalid", callIsNeeded(uncalled)));
    if (!runsOneTool(trouble))
      return Promise.resolve(refused("invalid", RUNS_ONE_TOOL));
    const refusing = callsRefusal(
      own,
      callsOfTrouble(trouble),
      labelsOfTrouble(trouble),
      (tool) => host.pressable(tool as CallName),
    );
    return refusing === null
      ? act(() => host.trouble(tend, own, as, trouble, named))
      : Promise.resolve(refusing);
  };
  const spelled = <T>(
    kind: IdKind<T>,
    text: string,
    verb: (id: T) => Promise<Answer>,
  ): Promise<Answer> =>
    act(() => {
      const parsed = kind.parse(text);
      return parsed.kind === "id"
        ? verb(parsed.id)
        : Promise.resolve(refused("invalid", idRefusalWords(parsed.refusal)));
    });
  const describing = (change: Describing): Promise<Answer> =>
    byItsOwn(DESCRIBED_BY_ITS_TENDY, (by) =>
      act(() => host.describe(by, change, isOwnCall ? "its Tendy" : "code")),
    );
  const inItsOwnName = (verb: () => Promise<Answer>): Promise<Answer> => {
    const why = inItsOwnNameRefusal(caller);
    return why === null ? verb() : Promise.resolve(refused("denied", why));
  };
  const sendingEach = (
    names: readonly string[],
    verb: () => Promise<Answer>,
  ): Promise<Answer> => {
    const twice = cardsTwiceWords(names);
    return twice === null
      ? act(verb)
      : Promise.resolve(refused("invalid", twice));
  };
  const byATendy = (
    otherwise: Answer,
    verb: (by: TendyId) => Promise<Answer>,
  ): Promise<Answer> =>
    act(() =>
      caller.kind === "tendy"
        ? verb(caller.who.tendy)
        : Promise.resolve(otherwise),
    );
  const notThePerson = (
    words: string,
    verb: () => Promise<Answer>,
  ): Promise<Answer> =>
    caller.kind === "person"
      ? Promise.resolve(refused("invalid", words))
      : verb();
  const named = (
    name: string | null | undefined,
    verb: () => Promise<Answer>,
  ): Promise<Answer> =>
    typeof name === "string" || name === null
      ? verb()
      : Promise.resolve(refused("invalid", NAMED_AFTER_THE_PLACE));

  const fromOwnWorktree = (
    run: (by: TendyId) => Promise<Answer>,
  ): Promise<Answer> =>
    notThePerson(PERSON_HOLDS_NO_WORKTREE, () =>
      byATendy(refused("invalid", noWorktreeWords(caller.kind)), run),
    );

  const placed = (
    place: Place,
    verb: () => Promise<Answer>,
  ): Promise<Answer> => {
    if (place === "inside") return verb();
    if (caller.kind !== "tendy")
      return Promise.resolve(refused("invalid", BESIDE_NEEDS_A_TENDY));
    if (caller.garden === caller.who.tendy)
      return Promise.resolve(refused("invalid", HOME_STANDS_IN_NO_GARDEN));
    return verb();
  };
  const startDecoded = (
    given: StartAsked,
    verb: (asked: TendyStart) => Promise<Answer>,
  ): Promise<Answer> => {
    const read = procedureInput("tendies.start", given, "tend.start");
    return read.kind === "decoded"
      ? verb(read.value)
      : Promise.resolve(read.answer);
  };
  const listening = (listener: ListenerText): Promise<Answer> =>
    spelled(ListenerId, listener.id, (id) => {
      const often = Number.isInteger(listener.every) && listener.every > 0;
      if (!often)
        return Promise.resolve(
          refused(
            "invalid",
            `${id}: every must be a whole number of milliseconds above 0`,
          ),
        );
      if (listener.when.trim() === "" || listener.then.trim() === "")
        return Promise.resolve(
          refused(
            "invalid",
            `${id}: when and then must each hold the source of a function`,
          ),
        );
      return host.listen(tend, {
        id,
        every: listener.every,
        when: listener.when,
        then: listener.then,
      });
    });
  const leaving = (outcome: string, words: string): Promise<Answer> => {
    const why = resultRefusal(outcome, words);
    return why === null
      ? byATendy(refused("denied", RESULT_LEFT_BY_ITS_TENDY), (by) =>
          host.leaveResult(tend, toolkit, by, outcome, words),
        )
      : Promise.resolve(refused("invalid", why));
  };
  const withResultTarget = (
    ref: TendyRef,
    read: (id: TendyId) => Promise<Answer>,
  ): Promise<Answer> => {
    const seen = inReach(host.roster(tend), caller.who);
    const found = tendiesNamed(ref, seen);
    if (found.length === 1) return read(found[0]!);
    if (found.length > 1)
      return Promise.resolve(
        refused(
          "invalid",
          `${ref} names ${found.length} Tendies you see: name one by its full id`,
        ),
      );
    return Promise.resolve(
      refused(
        {
          kind: "unknown",
          closest: closest(
            ref,
            seen.map((entry) => entry.name),
          ),
        },
        unseenWords(ref),
      ),
    );
  };
  const ownGarden = isOwnCall ? caller.who.tendy : null;
  const itsTendy = (): TendyId | null => {
    const its = itsHand(caller, madeBy, null);
    return its.kind === "hand" && its.hand.kind === "tendy"
      ? its.hand.tendy
      : null;
  };
  const byItsOwn = (
    words: string,
    verb: (by: TendyId) => Promise<Answer>,
  ): Promise<Answer> =>
    asItsTendy(tend, { byToolkit: words, undrawn: words }, null, (by) =>
      by.kind === "tendy"
        ? verb(by.tendy)
        : Promise.resolve(refused("denied", words)),
    );
  const tend: Tend = {
    caller,
    madeBy,
    machine: opening.machine,
    sender: opening.sender ?? opening.machine,
    build: opening.build,
    builtFrom: opening.builtFrom,
    world,
    folder:
      toolkit === null
        ? { kind: "refused", why: FOLDER_KEPT_BY_A_TOOLKIT }
        : { kind: "folder", path: `${opening.folders}/${toolkit}` },
    store,
    resources:
      opening.resources &&
      ((name, args, context) => {
        if (ending.signal.aborted) throw new Error(CALL_ENDED);
        return opening.resources!(name, args, context);
      }),
    signal: ending.signal,
    call: (call, input) =>
      spelled(CallName, call, (name) => host.call(tend, toolkit, name, input)),
    onMachine: (machine, call, input) =>
      spelled(CallName, call, (name) => {
        if (toolkit === null)
          return Promise.resolve(refused("denied", RUN_BY_A_TOOLKIT));
        return host.onMachine(tend, toolkit, machine, name, input);
      }),
    proxied: (tool, input) =>
      act(() =>
        toolkit === null
          ? Promise.resolve(refused("denied", PROXIED_BY_A_TOOLKIT))
          : host.proxied(tend, toolkit, tool, input),
      ),
    start: (input) =>
      act(() => startDecoded(input, (asked) => host.start(tend, asked))),
    startForked: (role, brief, place, name) =>
      ownGarden === null
        ? Promise.resolve(refused("denied", FORKED_BY_ITS_TENDY))
        : named(name, () =>
            spelled(RoleId, role, (id) =>
              placed(place, () =>
                host.fork(tend, ownGarden, id, brief, place, name),
              ),
            ),
          ),
    draft: (role, name, place, cards) =>
      spelled(RoleId, role, (id) =>
        placed(place, () =>
          act(() =>
            caller.kind === "tendy" || caller.kind === "person"
              ? host.draft(tend, caller.who, id, name, place, cards)
              : Promise.resolve(refused("denied", DRAFTED_BY_A_TENDY)),
          ),
        ),
      ),
    begin: (tendy, brief) => act(() => host.begin(tend, tendy, brief)),
    draftCard: (tendy, card) => act(() => host.draftCard(tend, tendy, card)),
    end: (tendy, why) => act(() => host.end(tend, tendy, why)),
    rename: (tendy, name) => act(() => host.rename(tend, tendy, name)),
    repositories: () =>
      byATendy(refused("denied", REPOSITORY_BY_A_TENDY), (by) =>
        host.repositories(tend, by),
      ),
    chooseRepository: (garden, repository) => {
      const chosen = garden === "own" ? ownGarden : garden;
      return chosen === null
        ? Promise.resolve(refused("denied", REPOSITORY_BY_A_TENDY))
        : byATendy(refused("denied", REPOSITORY_BY_A_TENDY), (by) =>
            host.chooseRepository(tend, by, chosen, repository),
          );
    },
    archived: () => host.archived(tend),
    forkedFrom: (page) => {
      const paged = pageOf(page);
      return paged.kind === "refused"
        ? Promise.resolve(paged.answer)
        : act(async () => aboveAnswer(await host.above(tend, paged.at)));
    },
    takeRole: (role) =>
      spelled(RoleId, role, (id) =>
        byATendy(refused("denied", ROLE_TAKEN_BY_ITS_TENDY), (by) =>
          host.takeRole(tend, by, id),
        ),
      ),
    changeRole: (tendy, role) =>
      spelled(RoleId, role, (id) =>
        byATendy(refused("denied", ROLE_TAKEN_BY_ITS_TENDY), (by) =>
          host.changeRole(tend, by, tendy, id),
        ),
      ),
    leaveResult: leaving,
    resultOf: (ref) =>
      withResultTarget(ref, (id) => act(() => host.resultOf(tend, id))),
    waitForResult: (ref, after, stop = false) =>
      byATendy(refused("denied", "Only a Tendy waits for a result."), (by) =>
        withResultTarget(ref, (peer) =>
          Promise.resolve(host.waitForResult(by, peer, after ?? null, stop)),
        ),
      ),
    proposeName: (name) =>
      byATendy(refused("denied", NAME_PROPOSED_BY_ITS_TENDY), (by) =>
        host.proposeName(tend, by, name),
      ),
    stand: (line) =>
      byATendy(refused("denied", STANDING_SET_BY_ITS_TENDY), (by) =>
        host.stand(tend, by, line),
      ),
    compact: (keep) =>
      keep.trim() === ""
        ? Promise.resolve(refused("invalid", KEEP_SAYS_SOMETHING))
        : byATendy(refused("denied", COMPACTED_BY_ITS_TENDY), (by) =>
            host.compact(tend, by, keep),
          ),
    ask: (raising) =>
      notThePerson(PERSON_ASKS_NOBODY, () =>
        act(() => host.ask(tend, raising)),
      ),
    revise: (revision) =>
      notThePerson(PERSON_ASKS_NOBODY, () =>
        act(() => host.revise(tend, revision)),
      ),
    show: (look) =>
      notThePerson(PERSON_ASKS_NOBODY, () => act(() => host.show(tend, look))),
    trouble: (trouble) =>
      toolkit === null || caller.kind !== "tendy"
        ? Promise.resolve(refused("denied", TROUBLE_SHOWN_BY_ITS_TOOLKIT))
        : shown(toolkit, caller.who.tendy, trouble, "tendy"),
    gardenTrouble: (trouble) =>
      toolkit === null || (caller.kind !== "tendy" && caller.kind !== "toolkit")
        ? Promise.resolve(refused("denied", GARDEN_TROUBLE_BY_ITS_TOOLKIT))
        : shown(
            toolkit,
            caller.garden,
            trouble,
            tend.sender === tend.machine ? "garden" : "machine",
          ),
    withdraw: (ask, why) =>
      madeBy.kind === "offered"
        ? Promise.resolve(refused("denied", OFFERED_SETTLES_NO_QUESTION))
        : act(() => host.withdraw(tend, ask, why)),
    close: (ask, why, answeredElsewhere) =>
      madeBy.kind === "offered"
        ? Promise.resolve(refused("denied", OFFERED_SETTLES_NO_QUESTION))
        : act(() => host.close(tend, ask, why, answeredElsewhere)),
    mail: (to, body) => act(() => host.mail(tend, toolkit, to, body)),
    sendCards: (to, names, words) =>
      names.length === 0 || words.trim() === ""
        ? Promise.resolve(refused("invalid", SENT_WITH_WORDS))
        : byItsOwn(SENT_BY_ITS_TENDY, (by) =>
            by === to
              ? Promise.resolve(refused("invalid", SENT_TO_ITSELF))
              : sendingEach(names, () =>
                  host.sendCards(tend, by, to, names, words),
                ),
          ),
    assign: (to, words, about) =>
      toolkit === null
        ? Promise.resolve(refused("denied", ASSIGNED_BY_A_TOOLKIT))
        : act(() => host.assign(tend, toolkit, to, words, about)),
    settled: (to, key) =>
      toolkit === null
        ? Promise.resolve(refused("denied", ASSIGNED_BY_A_TOOLKIT))
        : act(() => host.settled(tend, toolkit, to, key)),
    promise: (to, key, words, within, excuses = "everything") =>
      toolkit === null
        ? Promise.resolve(refused("denied", PROMISED_BY_A_TOOLKIT))
        : !Number.isSafeInteger(within) ||
            within <= 0 ||
            within > PROMISE_MOST_MS
          ? Promise.resolve(refused("invalid", PROMISE_WITHIN))
          : act(() =>
              host.promise(tend, toolkit, to, key, words, within, excuses),
            ),
    unpromise: (to, key, mail) =>
      toolkit === null
        ? Promise.resolve(refused("denied", PROMISED_BY_A_TOOLKIT))
        : act(() => host.unpromise(tend, toolkit, to, key, mail)),
    draw: (region, view, words) => {
      if (words === "own")
        return spelled(RegionId, region, (id) =>
          host.draw(tend, toolkit, id, view),
        );
      if (words === "caller")
        return inItsOwnName(() =>
          spelled(RegionId, region, (id) => host.draw(tend, null, id, view)),
        );
      return Promise.resolve(refused("invalid", WORDS_UNSAID));
    },
    fyi: (to, body) => act(() => host.fyi(tend, toolkit, to, body)),
    unfyi: (to, fyi) => act(() => host.unfyi(tend, to, fyi)),
    page: (region, page, body) =>
      spelled(RegionId, region, (id) =>
        spelled(PageId, page, (pageId) =>
          host.page(tend, toolkit, id, pageId, body),
        ),
      ),
    pageAsCaller: (region, page, body) =>
      inItsOwnName(() =>
        spelled(RegionId, region, (id) =>
          spelled(PageId, page, (pageId) =>
            host.page(tend, null, id, pageId, body),
          ),
        ),
      ),
    propose: (edit) => {
      if (caller.kind !== "tendy")
        return Promise.resolve(refused("denied", PROPOSED_BY_ITS_TENDY));
      const read = decodeWith(editCodec, edit);
      return read.kind === "decoded"
        ? act(() => host.propose(tend, caller.who.tendy, read.value))
        : Promise.resolve(
            refused("invalid", `a board does not take this edit: ${read.why}`),
          );
    },
    describe: (statements) => describing({ kind: "statements", statements }),
    note: (name, title, statements) =>
      describing({ kind: "note", name, title, statements }),
    erase: (kind, name) =>
      byItsOwn(ERASED_BY_ITS_TENDY, (by) =>
        kind === "note"
          ? act(() => host.erase(by, { kind, name }))
          : spelled(RegionId, name, (region) =>
              host.erase(by, { kind, region }),
            ),
      ),
    place: (kind, name, x, y) =>
      byItsOwn(PLACED_BY_ITS_TENDY, (by) => {
        const read = decodeWith(cardPlace, {
          card: kind === "note" ? { kind, name } : { kind, region: name },
          x,
          y,
        });
        return read.kind === "decoded"
          ? act(() => host.place(by, read.value))
          : Promise.resolve(
              refused("invalid", `a card is not placed so: ${read.why}`),
            );
      }),
    exportBoard: (format, scope) =>
      byItsOwn("Only a Tendy can export its own board.", (by) =>
        act(() => host.exportBoard(by, format, scope, tend.signal)),
      ),
    description: () => {
      const by = itsTendy();
      return by === null
        ? refused("denied", DESCRIBED_BY_ITS_TENDY)
        : descriptionAnswer(host.described(by), () => host.noteFacts(by));
    },
    comment: (to, about, body) => {
      const read = decodeWith(letterCodec, {
        kind: "comments",
        to,
        comments: [{ about, body }],
      });
      if (read.kind !== "decoded")
        return Promise.resolve(
          refused("invalid", `a comment is not made of this: ${read.why}`),
        );
      const letter = read.value;
      return act(() =>
        asItsTendy(tend, COMMENTING, null, async (by) =>
          reaches(host.roster(tend), by, letter.to)
            ? host.comment(by, letter)
            : refused("denied", unseenCommentWords(letter.to)),
        ),
      );
    },
    reply: (thread, body) =>
      act(() =>
        asItsTendy(tend, COMMENTING, null, (by) =>
          host.reply(by, thread, body),
        ),
      ),
    resolve: (thread, resolved) =>
      act(() =>
        asItsTendy(tend, COMMENTING, null, (by) =>
          host.resolve(by, thread, resolved),
        ),
      ),
    threads: () => {
      const its = itsHand(caller, madeBy, null);
      if (its.kind === "refused") return { reader: caller.who, threads: [] };
      return {
        reader: its.hand,
        threads: its.hand.kind === "tendy" ? host.threads(its.hand.tendy) : [],
      };
    },
    board: (tendy) => host.board(tend, tendy),
    sources: () => host.sources(tend),
    code: () => host.code(tend),
    setting: (id, as) => {
      const setting = SettingId.spelled(id);
      const value = host.setting(tend, setting);
      if (value === null) throw new Error(`nothing declares the setting ${id}`);
      return settingRead(setting, value, as);
    },
    computer:
      toolkit === COMPUTER
        ? {
            allowApp: (app) =>
              answeredByThePerson(tend, COMPUTER)
                ? act(() => host.computer.allowApp(app))
                : Promise.resolve(refused("denied", APP_ALLOWED_BY_THE_PERSON)),
            freeKeyboard: () =>
              ending.signal.aborted
                ? Promise.resolve("used")
                : host.computer.freeKeyboard(),
            overlayTendy: (tendy, drawn) =>
              host.computer.overlayTendy(tendy, drawn),
          }
        : null,
    lastWrote: (tendy) => host.lastWrote(tendy),
    items: (id) => host.items(tend, SettingId.spelled(id)),
    listen: (listener) =>
      notThePerson(PERSON_LISTENS_TO_NOTHING, () => listening(listener)),
    unlisten: (id) =>
      notThePerson(PERSON_LISTENS_TO_NOTHING, () =>
        spelled(ListenerId, id, (listener) => host.unlisten(tend, listener)),
      ),
    listeners: () => host.listeners(tend),
    push: (push) => fromOwnWorktree((by) => host.push(tend, by, push)),
    squash: (base, message, standing) =>
      fromOwnWorktree((by) => host.squash(tend, by, base, message, standing)),
    rebase: (base, standing) =>
      fromOwnWorktree((by) => host.rebase(tend, by, base, standing)),
    land: () =>
      notThePerson(PERSON_LANDS_NOTHING, () => {
        const by = itsTendy();
        return by === null
          ? Promise.resolve(refused("invalid", LANDED_BY_ITS_TENDY))
          : act(() => host.land(tend, by));
      }),
    worktree: () =>
      caller.kind === "person"
        ? Promise.resolve({ kind: "none", why: PERSON_HOLDS_NO_WORKTREE })
        : host.worktree(tend),
    fetched: () =>
      ending.signal.aborted
        ? Promise.resolve({ kind: "refused", why: CALL_ENDED })
        : host.fetched(tend),
    moveWorktree: (tendy, to, leaving) =>
      notThePerson(PERSON_HOLDS_NO_WORKTREE, () =>
        act(() => host.moveWorktree(tend, tendy, to, leaving)),
      ),
    moveReading: (tendy, at) =>
      notThePerson(PERSON_PINS_NO_READING, () =>
        act(() => host.moveReading(tend, tendy, at)),
      ),
    readingOf: (tendy) =>
      caller.kind === "person"
        ? { kind: "refused", why: PERSON_PINS_NO_READING }
        : host.readingOf(tend, tendy),
    give: (path, label) =>
      byItsOwn(GIVEN_BY_A_TENDY, (by) =>
        act(() => host.give(tend, by, path, label)),
      ),
    run: (line, asked) =>
      byItsOwn(RUN_BY_ITS_TENDY, (by) =>
        line.trim() === ""
          ? Promise.resolve(refused("invalid", BLANK_COMMAND))
          : act(() => host.run(tend, by, line, asked ?? RUN_AS_IS)),
      ),
    keptCommand: (kept) =>
      spelled(SettingId, kept.setting, (setting) =>
        toolkit === null
          ? Promise.resolve(refused("denied", KEPT_COMMAND_BY_A_TOOLKIT))
          : host.keptCommand(tend, toolkit, { ...kept, setting }),
      ),
    fetch: (url) =>
      byItsOwn(FETCHED_BY_ITS_TENDY, (by) =>
        !isWebAddress(url)
          ? Promise.resolve(refused("invalid", fetchAddressWords(url)))
          : act(() => host.fetch(tend, by, url)),
      ),
    roster: () => host.roster(tend),
    linked: () => host.linked(tend),
    toolsOf: (tendy) => {
      const entry = inReach(host.roster(tend), caller.who).find(
        (one) => one.id === tendy,
      );
      if (!entry) return [];
      return host
        .holds(entry)
        .tools.flatMap(({ call, tool }) =>
          tool?.calledBy === "anyone" ? [call] : [],
        );
    },
    startable: () => host.startable(tend),
    opensRole: () => host.opensRole(tend),
    covered: () => host.covered(tend),
    told: (tendy) => host.told(tendy),
    refused: () =>
      toolkit !== null && host.supervises(toolkit)
        ? { kind: "refusals", refusals: host.refused(tend) }
        : { kind: "refused", why: REFUSALS_FOR_A_SUPERVISOR },
    calls: (tendy) => host.calls(tend, tendy),
    troubles: () =>
      toolkit === null
        ? { kind: "refused", why: TROUBLES_BY_A_TOOLKIT }
        : { kind: "troubles", groups: host.troubles(tend) },
    openAsks: () => openAsksOf(tend.caller, host.openAsks(tend)),
    sharedAsks: () =>
      sharedAsksOf(tend.caller, tend.roster(), host.openAsks(tend)),
    asksOpen: () =>
      toolkit === null
        ? { kind: "refused", why: ASKS_OPEN_READ_BY_A_TOOLKIT }
        : troublesOpen(host.troubleOpen(tend, toolkit)),
  };
  return { tend, end: () => ending.abort(new Error("the run ended")) };
};

export { wordsOf };

export const withTend = async <T>(
  opening: Opening,
  work: (tend: Tend) => Promise<T>,
): Promise<T> => {
  const opened = openTend(opening);
  try {
    return await work(opened.tend);
  } finally {
    opened.end();
  }
};

export const FAILURE_WORDS_KEPT = 300;

export const keptWords = (words: string): string =>
  words.length > FAILURE_WORDS_KEPT
    ? `${words.slice(0, FAILURE_WORDS_KEPT)}…`
    : words;

const LATE_READ_WORDS = `it did not answer within ${TOOL_DEADLINE_MS / 1000} s`;

export const readSource = (
  timers: Timers,
  opening: Opening,
  read: (tend: Tend) => Promise<Json>,
): Promise<ReadOutcome> =>
  within(
    timers,
    TOOL_DEADLINE_MS,
    withTend(opening, read).then(
      (value): ReadOutcome => ({ kind: "read", value }),
      (error: unknown): ReadOutcome => ({
        kind: "failed",
        why: keptWords(wordsOf(error)),
        rests: restsOf(error),
      }),
    ),
    (): ReadOutcome => ({ kind: "failed", why: LATE_READ_WORDS, rests: null }),
  );

export type Look =
  | { readonly kind: "nothing" }
  | { readonly kind: "seen"; readonly seen: unknown }
  | { readonly kind: "crashed"; readonly words: string };

export const runWhen = async (
  opening: Opening,
  when: (tend: Tend) => Promise<unknown>,
): Promise<Look> => {
  try {
    const seen = await withTend(opening, when);
    return seen === null || seen === false
      ? { kind: "nothing" }
      : { kind: "seen", seen };
  } catch (error) {
    return { kind: "crashed", words: wordsOf(error) };
  }
};

export const runThen = async (
  opening: Opening,
  then: (tend: Tend) => Promise<Outcome>,
): Promise<Outcome> => {
  try {
    return await withTend(opening, then);
  } catch (error) {
    return { kind: "crashed", words: wordsOf(error) };
  }
};

export const runRuling = async (
  opening: Opening,
  named: string,
  then: (tend: Tend) => Promise<Ruling>,
): Promise<Ruling> => {
  try {
    return rulingOf(named, await withTend(opening, then));
  } catch (error) {
    return {
      kind: "refuse",
      reason: `${named} crashed, so the call stays refused: ${wordsOf(error)}`,
      stands: "until the person speaks",
    };
  }
};

export const hear = async (
  over: readonly Over[],
  gated: GatedCall,
  supervisors: (toolkit: ToolkitId) => readonly Supervisor[],
  open: (over: Over) => Opening,
): Promise<Ruled[]> => {
  const rulings = await Promise.all(
    over.flatMap((one) =>
      supervisors(one.toolkit).map(
        async (supervisor): Promise<Ruled | null> => {
          const named = `${one.toolkit}.${supervisor.id}`;
          const on = open(one);
          const look = await runWhen(on, (tend) =>
            supervisor.when(tend, gated),
          );
          if (look.kind === "nothing") return null;
          if (look.kind === "crashed")
            return {
              by: one.toolkit,
              ruling: {
                kind: "refuse",
                reason: `${named} crashed while it looked: ${look.words}`,
                stands: "until the person speaks",
              },
            };
          return {
            by: one.toolkit,
            ruling: await runRuling(on, named, (tend) =>
              supervisor.then(tend, gated, look.seen),
            ),
          };
        },
      ),
    ),
  );
  return rulings.filter((one): one is Ruled => one !== null);
};

export const nobodyRuled = (over: readonly Over[], name: string): string => {
  if (over.length === 0)
    return `no toolkit supervises ${name}'s calls, so nobody judges what its program runs by itself: add a toolkit that supervises, and it can run`;
  const toolkits = [...new Set(over.map((one) => one.toolkit))];
  return `${toolkits.join(", ")} ${toolkits.length === 1 ? "supervises" : "supervise"} ${name}, but ${toolkits.length === 1 ? "rules" : "rule"} on nothing its program runs by itself, so nobody judged this`;
};

export const refusedBy = (
  by: ToolkitId,
  call: CallName,
  reason: string,
): Answer => refused("denied", `${by} refused ${call}: ${reason}`);
