import { checkArgumentWith, sharedRefusal } from "../open-asks";
import {
  ALLOWED_APPS,
  allowedApps,
  isSameYes,
  isStanding,
} from "../allowed-apps";
import {
  askedFor,
  draftCardRefusal,
  drawnBy,
  knownOf as knownAskOf,
  raisingOf as drawnRaising,
  writtenAnswer,
  type AsksHere,
  type KnownAsk,
  type WrittenBy,
} from "../drawn-asks";
import {
  atRest,
  LISTENERS,
  LISTENERS_DEFAULT,
  LISTENERS_OPTIONS,
  sameJson,
  type TendyReach,
  type TendyStart,
  type Tells,
  pageToldRefusal,
  type ListenerSwitch,
  BOARD_COMPONENTS,
  BuildId,
  askerOf,
  lookRefusal,
  arguedPage,
  NO_ASK_KEYED,
  decodeWith,
  leftOptionOf,
  questionsOf,
  questionsRefusal,
  waitOf,
  type AskedBy,
  REVISE_THE_ASK,
  raisedQuestion,
  revised,
  closest,
  moveRefusal,
  NO_MOVES,
  orderedAfter,
  orderRefusal,
  type Moving,
  type Ordering,
  type Placed,
  type Refusal,
  type Seat,
  CORE_SOURCES,
  KNOWN_BY,
  takesIn,
  GARDENER,
  NOT_DESCRIBED,
  kindRefusal,
  listOf,
  letterRefusal,
  letterWords,
  inThread,
  threadToAct,
  toldOfReply,
  withReply,
  regionNameOf,
  titleOf,
  askKeptOf,
  shownRegions,
  nameRefusal,
  NO_STANDING,
  standingRefusal,
  standingShown,
  tidiedStanding,
  type Standing,
  readsOf,
  boardShownOf,
  type BoardShown,
  sourceKey,
  ThreadId,
  tidiedName,
  withProposal,
  withoutRegion,
  withPlace,
  withoutProposal,
  locked,
  ResultId,
  TendyId,
  writeAt,
  type Answer,
  type Described,
  type Call,
  type Raising,
  type Showing,
  type Wants,
  type AskKept,
  type CardNaming,
  type CallId,
  type CheckId,
  type ComponentId,
  type Control,
  type GardenBoard,
  type Erased,
  type CardPlace,
  type GardenPress,
  type GateAnswer,
  type YourFolder,
  type Reading,
  type ReportedGroup,
  type Hand,
  handKey,
  sameHand,
  type HeldPage,
  type Json,
  type ListItem,
  type Letter,
  type Maker,
  type PageGiven,
  type PageId,
  type Params,
  type Pressed,
  type PressKept,
  RegionId,
  REPOSITORY,
  type RoleId,
  type Setting,
  SettingId,
  type RaisedAs,
  type SourceCatalogue,
  type SourceBinding,
  type SourceRead,
  type AgainAnswer,
  type TendyResult,
  type Thread,
  type ThreadToAct,
  type View,
  pressesOf,
  type WordsFound,
  type WordDetail,
  askObserved,
  factWords,
  noteFactsOf,
  resolvedNoteFacts,
  type NoteFact,
  type NoteFacts,
  type NoteObserved,
  type AskStanding,
  type AuthoredWords,
  writtenAgainst,
  TO_BEGIN,
} from "../../../protocol/src/index";
import {
  fakeWorld,
  FAKE_START,
  type FakeWorld,
  type ManualClock,
} from "../../../world/src/fake";
import {
  commitsRead,
  branchRef,
  elsewhereWords,
  standsAt,
  FROM_UNKNOWN,
  parseBranch,
  parseCommitId,
  parseMachineId,
  stampOf,
  TIP,
  type Branch,
  type BuiltFrom,
  type CommitId,
  type MachineId,
  type Push,
  type ReadingAt,
  type RefName,
  type BranchAt,
} from "../../../world/src/index";
import { expandToJsonSchema, type ToolJsonSchema } from "../tool-schema";
import { admit } from "../admission";
import {
  helperParentRefusal,
  helperTellsRefusal,
  onceRefusal,
  startsByTheTool,
  limitedStartRefusal,
  notADraftWords,
  nothingToGoOnWords,
  preparerRefusal,
  tendyStartRefusal,
} from "../starting";
import { derivedIn, derivedToolkit } from "../derived";
import { chooseThere, linkedMachines, machinesHeld } from "../machines";
import {
  callsOf,
  toolOfCall,
  type Carried,
  carriedRefusal,
  ROLES_CARRY_TITLE,
  type Code,
  givenRoleRefusal,
  type Holding,
  holding,
  type KeptCarry,
  notOnRoster,
  programToolRefusal,
  resultOwedRefusal,
  resultsHeld,
  stillHeld,
} from "../holding";
import {
  done,
  doneAll,
  drawnAnswer,
  pagedAnswer,
  queued,
  refused,
  type Outcome,
} from "../answers";
import { agreedMoves, moveToolkits } from "../moves";
import {
  FYI_NOT_WAITING,
  FYI_SAYS_SOMETHING,
  gardenCalled,
  HOME_NAME,
  tendyAbove,
} from "../ports";
import {
  cannotTake,
  keptAs,
  olderOf,
  refusesNothing,
  type Listener,
  type OlderItems,
  type Refuses,
} from "../declare";
import {
  chooserRefusal,
  choiceRefusal,
  HERE,
  heldRefusal,
  repositoriesAnswer,
  REPOSITORY_SETTING,
  repositoryOf,
  projectWatches,
  type Works,
} from "../repository";
import {
  heldAnswer,
  linkedEntries,
  linkedHeld,
  neverAnswers,
  type Linked,
} from "./machines";
import { alreadyAnswer, landedAnswer, movedAnswer } from "../land";
import {
  fetchedIn,
  fetchesOf,
  UNREACHED_WORDS,
  type Fetching,
} from "../fetched";
import {
  defineRole,
  isOpening,
  noRoleWords,
  startableOf,
  type Role,
  type RoleOffered,
  type Startable,
} from "../role";
import { resultWaits, type ResultWait } from "../result-waits";
import { RevisedMap, revision } from "../revised";
import { checkBranch } from "../branch";
import { type Tool } from "../tool";
import {
  defineToolkit,
  startersOf,
  type Ending,
  type Published,
  type Toolkit,
} from "../toolkit";
import {
  callName,
  sourceName,
  toolkitOf,
  CallName,
  type ToolName,
  type ListenerId,
  type ToolkitId,
} from "../ids";
import {
  coveredFor,
  gardensAbove,
  gatedWords,
  getTendy,
  judgedAs,
  actsFor,
  mailHandOf,
  PERSON_MAILS_NOTHING,
  personCaller,
  reaches,
  seenBy,
  standsIn,
  supervisorCaller,
  tendiesNamed,
  supervisorsOver,
  unheardWords,
  tendyCaller,
  toolkitCaller,
  wakesLists,
  type KeptBy,
  weigh,
  callOutcomeFrom,
  CALLS_PER_TENDY,
  settledAnswer,
  type ArchivedEntry,
  type RecentCall,
  type Settled,
  type RefusedCall,
  type Caller,
  type Checked,
  type Gated,
  type GatedCall,
  type MadeBy,
  type Over,
  type Promised,
  type RoleBook,
  type Roster,
  type RosterEntry,
  type Ruled,
} from "../ports";
import {
  findWords,
  detailOfWord,
  pressChoice,
  type Words as WordSources,
} from "../live-words";
import {
  tendyDrawer,
  ASK_RAISED_BY_ITS_TENDY,
  ASK_REVISED_BY_ITS_TENDY,
  LISTENERS_OFF,
  LOOK_SHOWN_BY_ITS_TENDY,
  awayCallsWords,
  hear,
  notHeldWords,
  reservedBranchWords,
  nobodyRuled,
  noToolWords,
  notForAMachineWords,
  notItsOwnWords,
  notPinnedWords,
  notReadWords,
  ONLY_A_TENDY_LISTENS,
  openTend,
  pinnedByWords,
  refusedBy,
  TOOLKIT_MOVES_OFF,
  readSource,
  runThen,
  runWhen,
  TOOL_DEADLINE_MS,
  unseenBoardWords,
  unseenCallsWords,
  withTend,
  type CallsRead,
  type CodeHere,
  drafterOf,
  type DraftedBy,
  type Host,
  type Opening,
  type Place,
  type Store,
  type Tend,
  type WorktreeLeaving,
} from "../tend";
import { runTool, settleTool, UNWATCHED } from "../run";
import { keptCommand, keptVerdicts, type KeptActs } from "../kept-command";
import {
  ownCommand,
  ownFetch,
  type OwnActs,
  type OwnJudged,
} from "../own-acts";
import {
  briefRefusal,
  type LastLook,
  type ListenerHeld,
  type ListenerSource,
} from "../work";
import {
  heldAfter,
  mayReadAgain,
  nextReadAt,
  notShownWords,
  type HeldRead,
  changedReadAt,
} from "../source-reads";
import {
  boardRefusal,
  componentCatalogue,
  ROLES_BOARD_TITLE,
  startedBoard,
  startedFrom,
  startRefusal,
  startsOf,
  templateOf,
  publishedSources,
  toolkitSources,
  type KeptStart,
  type Starts,
} from "../starts";
import { ANSWER_UNDER_WAY, raisingOf, type Trouble } from "../trouble";
import type { OfferedCall } from "../offer";
import type { Acted, Looked } from "./contract";
import {
  fakeIsolate,
  fakeRoster,
  fakeWords,
  type FakeIsolate,
  type FakeRoster,
  type FakeWords,
} from "./fakes";
import {
  cardFrom,
  cardsFromAfter,
  cardsTwiceWords,
  landing,
  notesIn,
  notTakenWords,
  type CardFrom,
  sentCardsWords,
  type NewCard,
  describedBy,
  keptText,
  NO_FACTS,
  pressFoundIn,
  type Describer,
  type Describing,
  type TendyKept,
} from "../describe";
import type { ChatKeyboard } from "../../../protocol/src/overlay";
import { pageBodyRefusal } from "../../../protocol/src/page-check";
import type {
  Drawn as OverlayDrawn,
  OnScreen,
} from "../../../protocol/src/overlay";
import { drawnStaysWords, eraser, nothingDrawnWords } from "../erase";
import { placer } from "../place";
import {
  DRAWN_BY_ITS_TENDY,
  drawerOf,
  drawnRefusal,
  heldPress,
  pageRefusal,
  pagePresses,
  pressEndedOf,
  regionPresses,
  regionRefusal,
  tellWaitsWords,
  type Drawing,
  type InputOf,
  type Sent,
} from "../press";
import {
  basePickRefusal,
  helperStartWords,
  holdingBase,
  notAHelperWords,
} from "../helpers";
import { onceOf, startedAgain, type StartedOnce } from "../once";
import { memoryStore, toldStore, type MemoryStore } from "./store";
import { listReads } from "../followed";

export type Drawn = {
  readonly by: Hand;
  readonly on: TendyId;
  readonly region: RegionId;
  readonly view: View;
  readonly made: Maker;
};
export type Paged = {
  readonly by: Hand;
  readonly region: RegionId;
  readonly page: PageId;
  readonly body: PageGiven;
  readonly made: Maker;
};
export type Mailed = {
  readonly by: Hand;
  readonly to: TendyId;
  readonly body: string;
};
export type Fyied = {
  readonly id: string;
  readonly by: Hand;
  readonly to: TendyId;
  readonly body: string;
};
export type Breakable =
  | { readonly keep: string }
  | "mail"
  | "changeRole"
  | "end"
  | "onMachine"
  | "leaveResult";

const breakKey = (what: Breakable): string =>
  typeof what === "string" ? what : `keep:${what.keep}`;

const NEVER_BROKEN = (): boolean => false;
export type RoleChanged = {
  readonly tendy: TendyId;
  readonly role: RoleId;
  readonly by: Hand;
};
export type Started = {
  readonly by: Hand;
  readonly tendy: TendyId;
  readonly role: RoleId;
  readonly brief: string;
  readonly place: Place;
  readonly once: string | null;
  readonly tells: Tells;
};
export type Ended = { readonly tendy: TendyId; readonly why: string };
export type Closed = {
  readonly ask: CallId;
  readonly why: string;
  readonly answeredElsewhere: string | null;
};
export type Pushed = { readonly by: Hand; readonly push: Push };
export type Squashed = {
  readonly by: Hand;
  readonly base: Branch;
  readonly message: string;
};
export type Rebased = { readonly by: Hand; readonly base: Branch };
export type Moved = {
  readonly by: Hand;
  readonly tendy: TendyId;
  readonly to: Branch;
  readonly leaving: WorktreeLeaving;
};
export type Listened = {
  readonly by: TendyId;
  readonly listener: ListenerSource;
};
export type RanOn = {
  readonly machine: string;
  readonly call: CallName;
  readonly input: Json;
};
export type Gave = {
  readonly by: Hand;
  readonly path: string;
  readonly label: string | null;
};
export type Noted = { readonly tendy: TendyId; readonly words: string };
export type Compacted = { readonly tendy: TendyId; readonly keep: string };
export type PressedOn = { readonly garden: TendyId; readonly kept: PressKept };

export type Recorded = {
  readonly asks: readonly Call[];
  readonly closes: readonly Closed[];
  readonly mails: readonly Mailed[];
  readonly fyis: readonly Fyied[];
  readonly roleChanges: readonly RoleChanged[];
  readonly draws: readonly Drawn[];
  readonly pages: readonly Paged[];
  readonly threads: readonly Thread[];
  readonly starts: readonly Started[];
  readonly forks: readonly TendyId[];
  readonly ends: readonly Ended[];
  readonly pushes: readonly Pushed[];
  readonly squashes: readonly Squashed[];
  readonly rebases: readonly Rebased[];
  readonly moves: readonly Moved[];
  readonly ranOn: readonly RanOn[];
  readonly gives: readonly Gave[];
  readonly notes: readonly Noted[];
  readonly presses: readonly PressedOn[];
  readonly compactions: readonly Compacted[];
};

type Kept = { -readonly [Key in keyof Recorded]: Recorded[Key][number][] };

const FAKE_MAIN = ((): Branch => {
  const main = parseBranch("main");
  if (typeof main !== "string") throw new Error("main is no branch");
  return main;
})();

export type Garden = RoleBook &
  Holding & {
    readonly home: TendyId;
    readonly clock: ManualClock;
    readonly world: FakeWorld;
    readonly roster: FakeRoster;
    readonly words: FakeWords;
    readonly isolate: FakeIsolate;
    wear(role: string): Tend;
    worktree(tendy: TendyId, remote: string, checkedOut?: string | null): void;
    worktreeChanged(tendy: TendyId): void;
    commitIn(tendy: TendyId): CommitId;
    moveMain(remote: string): CommitId;
    mainOf(remote: string): CommitId | null;
    offer(remote: string): { readonly commit: CommitId; readonly ref: RefName };
    has(remote: string, commit: CommitId): void;
    standsAt(tendy: TendyId): CommitId | null;
    tendOf(tendy: TendyId): Tend;
    own(tendy: TendyId, gated: Gated): Promise<GateAnswer>;
    press(garden: TendyId): Tend;
    pressOn(tendy: TendyId, sent: Sent): Promise<Answer>;
    tellOn(tendy: TendyId, region: RegionId, words: string): Promise<Answer>;
    described(tendy: TendyId): Described;
    pressDescribed(press: GardenPress): Promise<Answer>;
    board(tendy: TendyId): GardenBoard;
    filled(tendy: TendyId): readonly RegionId[];
    erase(tendy: TendyId, card: Erased): Promise<Answer>;
    place(tendy: TendyId, place: CardPlace): Promise<Answer>;
    folder(yours: YourFolder): void;
    chat(asked: () => ChatKeyboard | Promise<ChatKeyboard>): void;
    lock(tendy: TendyId): Answer;
    drop(tendy: TendyId, proposal: string): Answer;
    proposedName(tendy: TendyId): string | null;
    standing(tendy: TendyId): Standing;
    advance(ms: number): Promise<readonly Looked[]>;
    settle(): Promise<void>;
    acted(): Promise<readonly Acted[]>;
    answer(ask: CallId, label: string): Promise<Answer>;
    dismiss(ask: CallId): Promise<void>;
    dropped(ask: CallId): void;
    comment(letter: Letter, key: string): Promise<Answer>;
    published(name: string): Json | null;
    reading(garden: TendyId, source: string, params: Params): SourceRead | null;
    liveWords(garden: TendyId, texts: readonly string[]): Promise<WordsFound>;
    wordDetail(garden: TendyId, said: string): Promise<WordDetail | null>;
    pressWord(
      garden: TendyId,
      said: string,
      label: string,
      body: string | null,
    ): Promise<Answer>;
    again(
      garden: TendyId,
      source: string,
      params: Params,
    ): Promise<AgainAnswer>;
    sources(): SourceCatalogue;
    choose(id: string, value: Json): void;
    chooseIn(garden: TendyId, id: string, value: Json): void;
    settingNow(id: string): Json | null;
    clone(remote: string): void;
    link(machine: string, linked: Linked): void;
    setListeners(garden: TendyId, value: ListenerSwitch): void;
    write(field: Setting, value: Json): void;
    leave(tendy: TendyId, by: Hand): Promise<void>;
    endTurn(tendy: TendyId): void;
    restart(): void;
    built(from: BuiltFrom): void;
    breakOnce(what: Breakable, after: number): void;
    carry(garden: TendyId, role: string, toolkit: string): Answer;
    startFrom(garden: TendyId, role: string, component: string): Answer;
    swap(
      declaration:
        | { readonly kind: "toolkit"; readonly toolkit: Toolkit }
        | { readonly kind: "role"; readonly role: Role },
    ): void;
    unload(role: string): void;
    record(): Recorded;
    promised(tendy: TendyId): readonly Promised[];
    owed(tendy: TendyId): readonly string[];
    keys(toolkit: string): Promise<readonly string[]>;
    trouble(group: ReportedGroup): void;
    proxying(real: Proxied): void;
    overlayShows(
      shows: { readonly tendy: TendyId; readonly stands: OnScreen } | null,
    ): void;
    overlayWaits(): () => void;
    overlayTold(): readonly {
      readonly tendy: TendyId;
      readonly drawn: OverlayDrawn;
    }[];
  };

export type Proxied = (
  toolkit: ToolkitId,
  tool: string,
  input: Json,
) => Promise<Answer>;

const NOTHING_PROXIED: Proxied = async (toolkit) =>
  refused(
    "unreachable",
    `${toolkit} asked for a real tool of an MCP server, and this garden has none: give it one with proxying`,
  );

export type Planted = {
  readonly resources?: (toolkit: string) => Opening["resources"];
  readonly toolkits: readonly Toolkit[];
  readonly roles: readonly Role[];
};

const HOST: MachineId = parseMachineId("mac") as MachineId;

const BUILT: BuildId = BuildId.spelled("garden.1");

const HOME = TendyId.spelled("t-home");
const UNWORN = "unworn" as RoleId;

const ENDED_BY_TEND: Hand = { kind: "tend" };

export const FAKE_SDK = "/opt/tend/code";

const BOARD_TOOLKIT = defineToolkit({
  id: "board",
  name: "Board",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {},
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: BOARD_COMPONENTS,
  results: [],
  ended: async () => {},
});

export const withBoards = (toolkits: readonly Toolkit[]): readonly Toolkit[] =>
  toolkits.some((toolkit) => toolkit.id === BOARD_TOOLKIT.id)
    ? toolkits
    : [...toolkits, BOARD_TOOLKIT];

const BARE_GARDENER = defineRole({
  id: GARDENER,
  tools: [],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.home",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "home",
  offeredFirst: false,
});

const BROKE: Answer = refused(
  "unreachable",
  "the fake garden broke this once, as it was told to",
);

const memStore = (broken: () => boolean): MemoryStore =>
  memoryStore({}, broken);

const emptyRecord = (): Kept => ({
  asks: [],
  closes: [],
  mails: [],
  fyis: [],
  roleChanges: [],
  draws: [],
  pages: [],
  threads: [],
  starts: [],
  forks: [],
  ends: [],
  pushes: [],
  squashes: [],
  rebases: [],
  moves: [],
  ranOn: [],
  gives: [],
  notes: [],
  presses: [],
  compactions: [],
});

const unique = <T extends { readonly id: string }>(
  what: string,
  declared: readonly T[],
): Map<T["id"], T> => {
  const byId = new Map<T["id"], T>();
  declared.forEach((one) => {
    if (byId.has(one.id))
      throw new Error(`the garden was given two ${what}s called ${one.id}`);
    byId.set(one.id, one);
  });
  return byId;
};

type Unit =
  | {
      readonly kind: "listener";
      readonly key: string;
      readonly since: number;
      readonly every: number;
      readonly listener: ListenerId;
      readonly opening: Opening;
      readonly when: (tend: Tend) => Promise<unknown>;
      readonly then: (tend: Tend, seen: unknown) => Promise<Outcome>;
    }
  | {
      readonly kind: "publish";
      readonly key: string;
      readonly since: number;
      readonly every: number;
      readonly name: string;
      readonly shape: Published["shape"];
      readonly opening: Opening;
      readonly read: (tend: Tend) => Promise<Json>;
    }
  | {
      readonly kind: "reading";
      readonly key: string;
      readonly since: number;
      readonly every: number;
      readonly name: string;
      readonly shape: Published["shape"];
      readonly opening: Opening;
      readonly read: (tend: Tend) => Promise<Json>;
    };

type ListUnit = Exclude<Unit, { readonly kind: "listener" }>;

type Held = {
  readonly check: CheckId;
  readonly call: CallName;
  readonly tool: Tool;
  readonly toolkit: ToolkitId;
  readonly input: Json;
  readonly caller: Caller;
  readonly madeBy: MadeBy;
  readonly machine: MachineId;
};

const MICROTASKS = 50;

const settledSoon = async (work: Promise<void>): Promise<void> => {
  let settled = false;
  void work.then(() => {
    settled = true;
  });
  for (let turn = 0; turn < MICROTASKS && !settled; turn += 1)
    await Promise.resolve();
};

export const KEEPS_NO_DESCRIPTION =
  "this fake garden carries no kit to check a description with, so it keeps none: the daemon checks and keeps a garden's description";

const NO_KIT: Describer = {
  merged: () => ({ kind: "refused", reasons: [KEEPS_NO_DESCRIPTION] }),
  factsIn: () => NO_FACTS,
  noteHolding: () => null,
  pressesIn: () => [],
  tendiesIn: () => [],
  prepareNote: () => ({ kind: "refused", reasons: [KEEPS_NO_DESCRIPTION] }),
  staticNote: () => ({ kind: "refused", why: KEEPS_NO_DESCRIPTION }),
  drawnAsksIn: () => ({ kind: "drawn", asks: [] }),
  askedIn: () => [],
  boundIn: (statements) => statements,
  valueChars: 0,
  kit: 0,
};

export const garden = (planted: Planted): Garden =>
  gardenDescribedBy(planted, NO_KIT);

const OFF_ITS_BRANCH = "The worktree is no longer on its assigned branch.";

export const gardenDescribedBy = (
  planted: Planted,
  describer: Describer,
): Garden => {
  const fake = fakeWorld(FAKE_START);
  const daemonBuilt: { from: BuiltFrom } = { from: FROM_UNKNOWN };
  const definition = revision();
  const starts = startsByTheTool(async (tend, input) => startFrom(tend, input));
  const machinesRead = derivedToolkit(
    "machines.held",
    "Garden",
    "anyRole",
    async (tend) =>
      machinesHeld(
        fake.world.clock,
        linkedEntries(tend.machine, links, HOST),
        heldOn,
      ),
  );
  const orders = derivedToolkit(
    "tendies.order",
    "Garden",
    "anyRole",
    async (tend, input) => orderNow(tend, input),
  );
  const toolkits = new RevisedMap(
    unique(
      "toolkit",
      withBoards(
        [orders, ...moveToolkits(() => agreed)].reduce(
          derivedIn,
          derivedIn(derivedIn(planted.toolkits, starts), machinesRead),
        ),
      ),
    ) as Map<ToolkitId, Toolkit>,
    definition.revise,
  );
  const given = unique("role", planted.roles) as Map<RoleId, Role>;
  if (!given.has(GARDENER)) given.set(GARDENER, BARE_GARDENER);
  given.forEach((role) =>
    role.tools.forEach((call) => {
      const why = basePickRefusal(role, call, toolkits.get(toolkitOf(call)));
      if (why !== null) throw new Error(why);
    }),
  );
  given.forEach((role) => {
    const unstarted = boardRefusal(role, componentCatalogue(toolkits.values()));
    if (unstarted !== null) throw new Error(unstarted);
  });
  const roles = new RevisedMap(
    [...given].map(
      ([id, role]) => [id, holdingBase(role, toolkits.values())] as const,
    ),
    definition.revise,
  );
  const declaredSettings = (): Map<
    SettingId,
    {
      readonly label: string;
      readonly default: Json;
      readonly control: Control;
      readonly refuses: Refuses;
      readonly older: OlderItems | null;
      readonly why: string | null;
    }
  > =>
    new Map([
      [
        LISTENERS,
        {
          label: "Listeners",
          default: LISTENERS_DEFAULT,
          control: { kind: "select", options: LISTENERS_OPTIONS },
          refuses: refusesNothing,
          older: null,
          why: null,
        },
      ] as const,
      [
        REPOSITORY_SETTING.id,
        {
          label: REPOSITORY_SETTING.label,
          default: REPOSITORY_SETTING.default,
          control: REPOSITORY_SETTING.control,
          refuses: REPOSITORY_SETTING.refuses,
          older: null,
          why: null,
        },
      ] as const,
      ...[...toolkits.values(), ...roles.values()].flatMap((owner) => [
        ...owner.settings.map(
          (setting) =>
            [
              setting.id,
              {
                label: setting.label,
                default: setting.default,
                control: setting.control,
                refuses: setting.refuses,
                older: olderOf(setting),
                why: setting.critical?.why ?? null,
              },
            ] as const,
        ),
        ...owner.secrets.map(
          (secret) =>
            [
              secret.id,
              {
                label: secret.label,
                default: null,
                control: { kind: "secret" } as Control,
                refuses: refusesNothing,
                older: null,
                why: null,
              },
            ] as const,
        ),
      ]),
    ]);
  let settings = declaredSettings();
  const roster = fakeRoster([
    {
      id: HOME,
      name: "Yarrow",
      role: GARDENER,
      parent: null,
      machine: HOST,
      worktree: null,
      state: { kind: "idle" },
      helping: null,
      reach: "all",
      kept: { kind: "none" },
      turns: 0,
      result: null,
      runsOn: null,
      snooze: { kind: "awake" },
      owing: "nothing",
      generation: 0,
      stall: null,
    },
  ]);
  const words = fakeWords(roster);
  const isolate = fakeIsolate();
  const stores = new Map<string, MemoryStore>();
  const broken = new Map<string, number>();
  const brokeOnce = (what: Breakable): boolean => {
    const key = breakKey(what);
    const left = broken.get(key);
    if (left === undefined) return false;
    if (left > 0) broken.set(key, left - 1);
    else broken.delete(key);
    return left === 0;
  };
  const chosen = new Map<SettingId, Json>();
  const chosenIn = new Map<TendyId, Map<SettingId, Json>>();
  const choiceAt = (id: TendyId, field: SettingId) =>
    chosenIn.get(id)?.get(field) ?? chosen.get(field) ?? null;
  let overlay: { readonly tendy: TendyId; readonly stands: OnScreen } | null =
    null;
  let overlayHeld: (() => void)[] | null = null;
  const overlayTold: {
    readonly tendy: TendyId;
    readonly drawn: OverlayDrawn;
  }[] = [];
  const switches = new Map<TendyId, ListenerSwitch>();
  const listenerSwitchIn = (garden: TendyId): Json | null =>
    switches.get(garden) ?? choiceAt(garden, LISTENERS) ?? LISTENERS_DEFAULT;
  const openAsks = new Map<CallId, Hand>();
  const askEnds = new Map<CallId, AskStanding>();
  const authored = new Map<TendyId, AuthoredWords>();
  const blockingOn = (tendy: TendyId) => {
    const mine = kept.asks.filter(
      (raised) =>
        raised.from === tendy &&
        openAsks.has(raised.id) &&
        waitOf(raised).kind === "blocks",
    );
    return (
      mine.find((raised) => raised.askedBy === "program") ?? mine[0] ?? null
    );
  };
  const waitingIn = (seen: Roster): Roster => ({
    entries: seen.entries.map((entry) => {
      const open = blockingOn(entry.id);
      const waits =
        open !== null && (atRest(entry.state) || open.askedBy === "program");
      return waits
        ? {
            ...entry,
            state: { kind: "waitingOnYou", ask: open.id, since: open.raisedAt },
          }
        : entry;
    }),
  });
  const refusals: RefusedCall[] = [];
  const recentCalls = new Map<TendyId, RecentCall[]>();
  const troubles: ReportedGroup[] = [];
  const refusedAt = (call: GatedCall, reason: string): void => {
    const judged = judgedAs(call.caller, call.madeBy);
    if (judged !== null)
      refusals.unshift({
        tendy: judged.tendy,
        by: judged.by,
        call: gatedWords(call.gated),
        reason,
        at: call.at,
      });
  };
  const sources = new RevisedMap<string, Listened>([], definition.revise);
  const since = new RevisedMap<string, number>(
    [[`tendy:${HOME}`, FAKE_START]],
    definition.revise,
  );
  const lastLook = new Map<string, number>();
  const looksOf = new Map<
    string,
    { readonly looks: number; readonly last: LastLook | null }
  >();
  const running = new Map<string, Promise<void>>();
  const everyone = new Map<string, HeldRead>();
  const readings = new Map<string, HeldRead>();
  const lists = listReads<ListUnit>();
  const soon = new Map<string, number>();
  const showings = new Map<string, object>();
  const inFlight = new Map<object, Promise<void>>();
  const kept = emptyRecord();
  const fills = new Map<string, Drawing>();
  const tellers = new Map<string, PageId | null>();
  const pagesShown = new Map<string, PageId | null>();
  const toldAt = new Map<string, number>();
  const boards = new RevisedMap<TendyId, GardenBoard>([], definition.revise);
  const descriptions = new Map<TendyId, Described>();
  const keyed = new Map<string, StartedOnce>();
  const sends = new Map<string, Answer>();
  const acts: Acted[] = [];
  let minted = 0;

  const now = (): number => fake.clock.now();
  const runningSince = fake.clock.now() - fake.clock.monotonic();
  const ticks = (): number => runningSince + fake.clock.monotonic();
  const at = (): string => stampOf(now());
  const mint = (): number => {
    minted += 1;
    return minted;
  };
  const storeOf = (scope: string, breaks: () => boolean): MemoryStore => {
    const found = stores.get(scope);
    if (found !== undefined) return found;
    const made = memStore(breaks);
    stores.set(scope, made);
    return made;
  };
  const toolkitScope = (toolkit: ToolkitId | null, machine: MachineId) =>
    `tool:${machine}:${toolkit}`;
  const toolkitStore = (toolkit: ToolkitId, machine: MachineId): MemoryStore =>
    storeOf(toolkitScope(toolkit, machine), () => brokeOnce({ keep: toolkit }));
  const wakingStore = (toolkit: ToolkitId, machine: MachineId): Store =>
    toldStore(toolkitStore(toolkit, machine), (change) =>
      lists
        .outdatedBy(toolkitScope(toolkit, machine), change)
        .forEach(readSoon),
    );
  const tendyStore = (tendy: TendyId): Store =>
    storeOf(`tendy:${tendy}`, NEVER_BROKEN);
  const calls = (): CallName[] =>
    [...toolkits.values()].flatMap((toolkit) =>
      Object.keys(toolkit.tools).map((tool) =>
        callName(toolkit.id, tool as ToolName),
      ),
    );
  const toolAt = (call: CallName): Tool | null =>
    toolOfCall({ toolkit: (id) => toolkits.get(id) ?? null }, call);
  const inputAt: InputOf = (tool) => {
    const parsed = CallName.parse(tool);
    return parsed.kind === "refused"
      ? null
      : (toolAt(parsed.id)?.input ?? null);
  };
  const heldOfSource = (source: Listened, looking: boolean): ListenerHeld => {
    const key = `source:${source.by}:${source.listener.id}`;
    const kept = looksOf.get(key) ?? { looks: 0, last: null };
    const from = lastLook.get(key) ?? since.get(key) ?? ticks();
    return {
      ...source.listener,
      looks: kept.looks,
      last: kept.last,
      next: looking ? stampOf(from + source.listener.every) : null,
    };
  };
  const looking = (key: string, last: LastLook): void => {
    looksOf.set(key, { looks: (looksOf.get(key)?.looks ?? 0) + 1, last });
  };
  const lookEnded = (key: string, outcome: Outcome): void => {
    const was = looksOf.get(key);
    if (was === undefined || was.last === null) return;
    if (outcome.kind === "crashed")
      looksOf.set(key, {
        ...was,
        last: {
          answered: "threw",
          at: was.last.at,
          error: `crashed: ${outcome.words}`,
        },
      });
    if (outcome.kind === "failed")
      looksOf.set(key, {
        ...was,
        last: {
          answered: "threw",
          at: was.last.at,
          error: `failed: ${outcome.refusal.why}`,
        },
      });
  };
  const ownSources = (who: Hand): Listened[] =>
    [...sources.values()].filter(
      (source) => who.kind === "tendy" && source.by === who.tendy,
    );
  const dropKeys = (
    from: Map<string, unknown>,
    starts: readonly string[],
  ): void =>
    [...from.keys()]
      .filter((key) => starts.some((start) => key.startsWith(start)))
      .forEach((key) => from.delete(key));
  const forget = (tendy: TendyId): void => {
    since.delete(`tendy:${tendy}`);
    stores.delete(`tendy:${tendy}`);
    dropKeys(sources, [`${tendy}:`]);
    dropKeys(since, [`source:${tendy}:`]);
    dropKeys(lastLook, [
      `role:${tendy}:`,
      `tool:${tendy}:`,
      `source:${tendy}:`,
    ]);
    dropKeys(looksOf, [`source:${tendy}:`]);
  };
  const roleOf = (role: string): Role => {
    const found = roles.get(role as RoleId);
    if (found === undefined)
      throw new Error(
        `no role is called ${role}; the closest are ${closest(role, roles.keys()).join(", ")}`,
      );
    return found;
  };
  const aboveTendy = (tendy: TendyId): TendyId | null | undefined => {
    const entry = getTendy(roster.roster(), tendy);
    return entry === null ? undefined : tendyAbove(entry);
  };
  const entryOf = (tendy: TendyId): RosterEntry => {
    const found = getTendy(roster.roster(), tendy);
    if (found === null) throw new Error(`no Tendy ${tendy} is on the roster`);
    return found;
  };

  const whileDefined = <T>(derive: () => T): (() => T) => {
    let last: {
      readonly at: number;
      readonly of: Roster;
      readonly derived: T;
    } | null = null;
    return () => {
      const at = definition.now();
      const of = roster.roster();
      if (last === null || last.at !== at || last.of !== of)
        last = { at, of, derived: derive() };
      return last.derived;
    };
  };

  const code: Code = {
    role: (id) => roles.get(id) ?? null,
    toolkit: (id) => toolkits.get(id) ?? null,
  };
  const carried = new RevisedMap<TendyId, readonly Carried[]>(
    [],
    definition.revise,
  );
  const carriedOver = (entry: RosterEntry): readonly KeptCarry[] =>
    [entry.id, ...gardensAbove(roster.roster(), entry.id)].flatMap((at) =>
      (carried.get(at) ?? []).map((pair) => ({ ...pair, at })),
    );
  const started = new RevisedMap<TendyId, readonly Starts[]>(
    [],
    definition.revise,
  );
  const startsOver = (tendy: TendyId): readonly KeptStart[] =>
    [tendy, ...gardensAbove(roster.roster(), tendy)].flatMap((at) =>
      (started.get(at) ?? []).map((pair) => ({ ...pair, at })),
    );
  const held = holding(() => code, carriedOver);
  const ownAsks = new Set<CallId>();
  const argumentRefusal = checkArgumentWith(
    (tendy, region) =>
      (pagesShown.get(`${tendy}\u0000${region}`) ?? null) !== null,
    describer,
  );
  const openKeyed = (tendy: TendyId, key: string): Call | undefined =>
    kept.asks.find(
      (one) =>
        one.from === tendy &&
        one.key === key &&
        openAsks.has(one.id) &&
        ownAsks.has(one.id),
    );
  const raisedCall = (
    { questions, wait, holdsUp, answerBy, argument, ...raising }: Raising,
    id: CallId,
    from: TendyId,
    askedBy: AskedBy,
  ): Call => ({
    ...raising,
    wants: {
      kind: "answer",
      questions: questions.map(raisedQuestion),
      wait,
      holdsUp,
      answerBy,
      argument,
      overdue: false,
    },
    id,
    from,
    askedBy,
    raisedAt: at(),
    version: 1,
    changes: [],
  });
  const raisedId = (
    tendy: TendyId,
    raising: Raising,
    askedBy: RaisedAs,
  ): CallId => {
    const id = `ask-${mint()}` as CallId;
    openAsks.set(id, { kind: "tendy", tendy });
    kept.asks.push(raisedCall(raising, id, tendy, askedBy));
    return id;
  };
  const showAs = (tendy: TendyId, look: Showing, askedBy: RaisedAs): Answer => {
    const unopened = lookRefusal(look.at);
    if (unopened !== null) return refused("invalid", unopened);
    const wants: Wants = { kind: "look", what: look.what, at: look.at };
    const open = kept.asks.find(
      (one) =>
        one.from === tendy &&
        one.askedBy === askedBy &&
        one.key === look.key &&
        one.wants.kind === "look" &&
        openAsks.has(one.id),
    );
    if (open !== undefined) {
      kept.asks[kept.asks.indexOf(open)] = {
        ...open,
        context: look.context,
        wants,
        version: open.version + 1,
      };
      return done("shown", open.id);
    }
    const id = `ask-${mint()}` as CallId;
    openAsks.set(id, { kind: "tendy", tendy });
    kept.asks.push({
      id,
      from: tendy,
      askedBy,
      key: look.key,
      version: 1,
      changes: [],
      context: look.context,
      raisedAt: at(),
      wants,
    });
    return done("shown", id);
  };
  type PicksRun = {
    readonly tendy: TendyId;
    readonly toolkit: ToolkitId;
    readonly calls: ReadonlyMap<string, OfferedCall | null>;
  };
  const picksRun = new Map<CallId, PicksRun>();
  const whomFor = new Map<
    CallId,
    {
      readonly toolkit: ToolkitId;
      readonly call: OfferedCall;
      readonly raisedFor: TendyId;
      readonly tendies: readonly (readonly [TendyId, MachineId])[];
    }
  >();
  const answering = new Set<CallId>();
  const openTrouble = (
    toolkit: ToolkitId,
    tendy: TendyId,
    key: string,
  ): Call | undefined =>
    kept.asks.find(
      (one) =>
        one.from === tendy &&
        one.key === key &&
        openAsks.has(one.id) &&
        picksRun.get(one.id)?.toolkit === toolkit,
    );
  const raisedRunning = (
    tendy: TendyId,
    toolkit: ToolkitId,
    trouble: Trouble,
    raised: Raising,
  ): CallId => {
    const id = raisedId(tendy, raised, "tendy");
    if (trouble.whenGone !== undefined)
      whomFor.set(id, {
        toolkit,
        call: trouble.whenGone.call,
        raisedFor: tendy,
        tendies: trouble.whenGone.tendies.map(
          (one) => [one, machineOf(one)] as const,
        ),
      });
    picksRun.set(id, {
      tendy,
      toolkit,
      calls: new Map(
        trouble.questions.flatMap((one) =>
          one.options.map((option) => [option.label, option.call] as const),
        ),
      ),
    });
    return id;
  };
  const pickRan = async (
    ask: CallId,
    label: string,
  ): Promise<Answer | null> => {
    const held = picksRun.get(ask);
    const call = held?.calls.get(label) ?? null;
    if (held === undefined || call === null) return null;
    return openTend(
      opening(
        personCaller(held.tendy),
        { kind: "offered", toolkit: held.toolkit, by: held.tendy, words: "" },
        memStore(NEVER_BROKEN),
        null,
        machineOf(held.tendy),
      ),
    ).tend.call(call.tool, call.input);
  };
  const carryNow = (garden: TendyId, role: string, toolkit: string): Answer => {
    entryOf(garden);
    const pair = { role: role as RoleId, toolkit: toolkit as ToolkitId };
    const refusing = carriedRefusal(
      [...roles.values()],
      [...toolkits.values()],
      pair,
    );
    if (refusing !== null)
      return refused(
        "invalid",
        cannotTake(
          SettingId.spelled("roles.carry"),
          { label: ROLES_CARRY_TITLE },
          refusing,
        ),
      );
    carried.set(garden, [...(carried.get(garden) ?? []), pair]);
    return done("written", "roles.carry");
  };
  const startFromNow = (
    garden: TendyId,
    role: string,
    component: string,
  ): Answer => {
    entryOf(garden);
    const pair = { role: role as RoleId, component: component as ComponentId };
    const refusing = startRefusal(
      [...roles.keys()],
      [...toolkits.values()],
      pair,
    );
    if (refusing !== null)
      return refused(
        "invalid",
        cannotTake(
          SettingId.spelled("roles.board"),
          { label: ROLES_BOARD_TITLE },
          refusing,
        ),
      );
    started.set(garden, [...(started.get(garden) ?? []), pair]);
    return done("written", "roles.board");
  };
  const briefFor = (
    to: RoleId,
    reach: TendyReach,
    brief: string,
    under: TendyId,
  ): Answer | null =>
    briefRefusal(
      [...toolkits.values()].flatMap(callsOf),
      held
        .starting(to, reach, getTendy(roster.roster(), under))
        .tools.map((one) => one.call),
      to,
      brief,
    );

  const machineOf = (tendy: TendyId): MachineId =>
    getTendy(roster.roster(), tendy)?.machine ?? HOST;
  const opening = (
    caller: Caller,
    madeBy: MadeBy,
    store: Store,
    toolkit: ToolkitId | null,
    machine: MachineId,
  ): Opening => ({
    host,
    caller,
    madeBy,
    machine,
    build: BUILT,
    get builtFrom() {
      return daemonBuilt.from;
    },
    world: fake.world,
    folders: `/machines/${machine}/toolkits`,
    store,
    toolkit,
    get resources() {
      return toolkit ? planted.resources?.(toolkit) : undefined;
    },
  });
  const openingKeptBy = (
    keptBy: KeptBy,
    toolkit: ToolkitId,
    caller: Caller,
    madeBy: MadeBy,
    machine: MachineId,
  ): Opening =>
    opening(
      caller,
      madeBy,
      wakesLists(keptBy)
        ? wakingStore(toolkit, machine)
        : toolkitStore(toolkit, machine),
      toolkit,
      machine,
    );
  const openingIn = (
    toolkit: ToolkitId,
    caller: Caller,
    madeBy: MadeBy,
    machine: MachineId,
  ): Opening => openingKeptBy(caller.kind, toolkit, caller, madeBy, machine);
  const endingOpening = (
    garden: TendyId,
    toolkit: ToolkitId,
    machine: MachineId,
  ): Opening =>
    openingKeptBy(
      "ending",
      toolkit,
      toolkitCaller(garden),
      { kind: "toolkit", toolkit },
      machine,
    );
  const toolkitOpening = (
    garden: TendyId,
    toolkit: ToolkitId,
    machine: MachineId,
  ): Opening =>
    openingIn(
      toolkit,
      toolkitCaller(garden),
      { kind: "toolkit", toolkit },
      machine,
    );
  const startable = (): readonly RoleOffered[] =>
    [...roles.values()]
      .filter((one) => startersOf(toolkits.values(), one.id).length === 0)
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .map(startableOf);
  const startableBy = whileDefined(
    () => new Map<TendyId, readonly Startable[]>(),
  );
  const startableIn = (garden: TendyId): readonly Startable[] => {
    const known = startableBy();
    const told = known.get(garden);
    if (told !== undefined) return told;
    const own = getTendy(roster.roster(), garden);
    const offered = startable().map((one) => ({
      ...one,
      holds: held
        .starting(one.role, own?.role === one.role ? own.reach : "all", own)
        .tools.map((tool) => tool.call),
    }));
    known.set(garden, offered);
    return offered;
  };

  const owesAt = (
    role: RoleId,
    reach: TendyReach,
    under: RosterEntry | null,
  ): Pick<RosterEntry, "owing" | "generation"> =>
    resultsHeld(held.starting(role, reach, under)).length > 0
      ? { owing: "open", generation: 1 }
      : { owing: "nothing", generation: 0 };

  const plant = (
    role: RoleId,
    parent: TendyId,
    helping: ToolkitId | null,
    reach: TendyReach,
    name: string | null,
    machine: string | null,
  ): TendyId => {
    const n = mint();
    const tendy = TendyId.spelled(`t-${n}`);
    roster.put({
      id: tendy,
      name: name ?? `sprout ${n}`,
      role,
      parent,
      machine: (machine ?? HOST) as MachineId,
      worktree:
        code.role(role)?.worksIn.kind === "reading"
          ? `/worktrees/${tendy}`
          : null,
      state: { kind: "idle" },
      helping,
      reach,
      kept: { kind: "none" },
      turns: 0,
      result: null,
      runsOn: null,
      snooze: { kind: "awake" },
      ...owesAt(role, reach, getTendy(roster.roster(), parent)),
      stall: null,
    });
    since.set(`tendy:${tendy}`, ticks());
    return tendy;
  };

  const scopeOf = (caller: Caller): string =>
    caller.kind === "supervisor"
      ? `supervisor:${caller.owner}:${caller.toolkit}`
      : handKey(caller.who);

  const supervising = (): Toolkit[] =>
    [...toolkits.values()].filter((toolkit) => toolkit.supervises !== null);

  const helperRefusal = (caller: Caller, role: RoleId): Answer | null => {
    if (caller.kind === "supervisor") {
      const own = toolkits.get(caller.toolkit);
      if (own === undefined)
        return refused(
          { kind: "unknown", closest: [] },
          `no tool is called ${caller.toolkit}`,
        );
      return own.supervises?.helpers.includes(role) === true
        ? null
        : refused("denied", notAHelperWords(own, role));
    }
    const starters = startersOf(toolkits.values(), role);
    return starters.length === 0
      ? null
      : refused("denied", helperStartWords(role, starters));
  };

  const parentOf = (caller: Caller, place: Place): TendyId => {
    if (caller.kind === "supervisor") return caller.owner;
    return place === "beside"
      ? caller.garden
      : (askerOf(caller.who) ?? caller.garden);
  };

  const roleNow = (tendy: TendyId): RoleId =>
    getTendy(roster.roster(), tendy)?.role ?? UNWORN;

  const startFrom = (tend: Tend, input: TendyStart): Answer => {
    const unkeyed = onceRefusal(input);
    if (unkeyed !== null) return unkeyed;
    const by = tend.caller.who;
    const briefed = (
      role: RoleId,
      reach: TendyReach,
      brief: string,
      parent: TendyId,
    ): Answer | null =>
      roles.has(role) ? briefFor(role, reach, brief, parent) : null;
    const wrong =
      tend.caller.kind === "supervisor"
        ? helperParentRefusal(tend.caller.toolkit, tend.caller.owner, input)
        : null;
    if (wrong !== null) return wrong;
    const place =
      by.kind === "tendy"
        ? tendyStartRefusal(roster.roster(), code, by.tendy, input, briefed)
        : (briefed(input.role, input.reach, input.brief, input.parent) ??
          "inside");
    return typeof place === "string" ? startedWith(tend, input, place) : place;
  };

  const startedWith = (tend: Tend, input: TendyStart, place: Place): Answer => {
    const { role, name, brief, once, parent } = input;
    const by = tend.caller.who;
    const key = once === null ? null : `${scopeOf(tend.caller)}\u0000${once}`;
    const asked = onceOf(input, tend.machine);
    const first = key === null ? undefined : keyed.get(key);
    if (first !== undefined && once !== null)
      return startedAgain(once, first, asked, !archive.has(first.tendy));
    if (!roles.has(role))
      return refused(
        { kind: "unknown", closest: closest(role, roles.keys()) },
        noRoleWords(role, startable()),
      );
    const helper =
      helperRefusal(tend.caller, role) ??
      (tend.caller.kind === "supervisor" ? helperTellsRefusal(input) : null);
    if (helper !== null) return helper;
    const tidied = name === null ? null : tidiedName(name);
    const misnamed =
      tidied === null ? null : nameRefused(tidied, "the new Tendy", null);
    if (misnamed !== null) return refused("invalid", misnamed);
    const unpinned = pinRefusal(
      role,
      parent,
      tidied ?? "the new Tendy",
      input.reads,
    );
    if (unpinned !== null) return unpinned;
    const helping =
      tend.caller.kind === "supervisor" ? tend.caller.toolkit : null;
    const tendy = plant(
      role,
      parent,
      helping,
      input.reach,
      tidied,
      input.machine,
    );
    if (input.reads.kind === "commit") pins.set(tendy, input.reads);
    const started: Started = {
      by,
      tendy,
      role,
      brief,
      place,
      once,
      tells: input.tells,
    };
    kept.starts.push(started);
    words.brief(tendy, brief);
    if (key !== null) keyed.set(key, { kind: "asked", tendy, asked });
    return done("started", tendy);
  };

  const drafts = new Map<TendyId, DraftedBy>();

  const cardsFrom = new Map<TendyId, readonly CardFrom[]>();

  const ownStartRefusal = (by: TendyId, role: RoleId): Answer | null => {
    const own = getTendy(roster.roster(), by);
    return (
      (own === null ? null : limitedStartRefusal(own)) ??
      givenRoleRefusal(code, roleNow(by), role)
    );
  };

  const preparingRefusal = (tend: Tend, tendy: TendyId): Answer | null => {
    const entry = getTendy(roster.roster(), tendy);
    if (entry === null) return refused("gone", `${tendy} has ended already`);
    const starter = drafts.get(tendy);
    if (starter === undefined)
      return refused("invalid", notADraftWords(entry.name));
    const { who } = tend.caller;
    const pressed =
      tend.madeBy.kind === "pressed" ? tendyDrawer(tend.madeBy.pressed) : null;
    const above = tendyAbove(entry);
    return (
      (who.kind === "tendy" ? ownStartRefusal(who.tendy, entry.role) : null) ??
      preparerRefusal(
        {
          name: entry.name,
          startedBy: starter,
          above:
            above === null ? null : { id: above, name: entryOf(above).name },
        },
        pressed ?? who,
      )
    );
  };

  const oneLevelDown = (
    who: Hand,
    target: Pick<RosterEntry, "parent" | "snooze" | "helping">,
  ): boolean =>
    who.kind === "tendy" &&
    tendyAbove(target) === who.tendy &&
    target.helping === null;

  const mayEnd = (tend: Tend, tendy: TendyId): boolean => {
    const entry = getTendy(roster.roster(), tendy);
    const helper = entry?.helping ?? null;
    if (helper !== null)
      return (
        tend.caller.kind === "supervisor" || tend.caller.kind === "toolkit"
      );
    const who = tend.caller.who;
    if (who.kind === "tendy") return entry !== null && oneLevelDown(who, entry);
    return kept.starts.some(
      (start) => start.tendy === tendy && sameHand(start.by, who),
    );
  };

  const archive = new Map<
    TendyId,
    { readonly entry: ArchivedEntry; readonly helping: ToolkitId | null }
  >();

  const archiveNow = (tendy: TendyId, why: string, by: Hand): void => {
    const entry = entryOf(tendy);
    archive.set(tendy, {
      entry: {
        id: entry.id,
        name: entry.name,
        role: entry.role,
        parent: tendyAbove(entry),
        endedAt: at(),
        endedBy: by,
        why,
        result: entry.result,
      },
      helping: entry.helping,
    });
  };

  const helpersEnded = (tendy: TendyId, why: string): readonly Ending[] =>
    roster
      .roster()
      .entries.filter(
        (entry) => entry.parent === tendy && entry.helping !== null,
      )
      .flatMap((helper) => endNow(helper.id, why, ENDED_BY_TEND));

  const endNow = (tendy: TendyId, why: string, by: Hand): readonly Ending[] => {
    const helpers = helpersEnded(
      tendy,
      `${tendy}, which it stands under, ended`,
    );
    archiveNow(tendy, why, by);
    roster.remove(tendy);
    pins.delete(tendy);
    forget(tendy);
    kept.ends.push({ tendy, why });
    return [...helpers, { tendy, by }];
  };

  const hearEnded = async (
    gone: readonly Ending[],
    garden: TendyId,
    machine: MachineId,
  ): Promise<void> => {
    await agreed.seen();
    await Promise.all(
      gone.flatMap((ending) =>
        [...toolkits.values()].map((toolkit) =>
          withTend(endingOpening(garden, toolkit.id, machine), (tend) =>
            toolkit.ended(tend, ending),
          ),
        ),
      ),
    );
  };

  const nameRefused = (
    name: string,
    goesBy: string,
    self: TendyId | null,
  ): string | null => {
    const holder = tendiesNamed(
      name,
      [
        ...roster.roster().entries,
        ...[...archive.values()].map((one) => one.entry),
      ].filter((one) => one.id !== self),
    )[0];
    const held =
      holder === undefined
        ? null
        : (getTendy(roster.roster(), holder) ??
          archive.get(holder)?.entry ??
          null);
    return nameRefusal(
      name,
      goesBy,
      held === null ? null : { name: held.name, ended: archive.has(held.id) },
    );
  };

  const reachWords = (entry: RosterEntry, done: string): string =>
    tendyAbove(entry) === null
      ? `${entry.name} grows in no garden`
      : `${entry.name} may be ${done} by the person or by ${getTendy(roster.roster(), tendyAbove(entry)!)?.name ?? tendyAbove(entry)}, the Tendy whose garden it grows in`;

  const seatOf =
    (here: MachineId) =>
    (id: TendyId): Seat | null => {
      const live = getTendy(roster.roster(), id);
      if (live !== null)
        return {
          name: live.name,
          machine: live.machine,
          helping: live.helping,
          ended: false,
        };
      const ended = archive.get(id);
      return ended === undefined
        ? null
        : {
            name: ended.entry.name,
            machine: here,
            helping: ended.helping,
            ended: true,
          };
    };

  const renameNow = (tend: Tend, tendy: TendyId, asked: string): Answer => {
    const entry = getTendy(roster.roster(), tendy);
    if (entry === null)
      return refused("gone", `${tendy} has ended or never was`);
    const who = tend.caller.who;
    if (who.kind !== "person" && entry.parent === null)
      return refused(
        "denied",
        `${entry.name} is Home's Tendy, and is renamed by the person alone`,
      );
    if (who.kind !== "person" && !oneLevelDown(who, entry))
      return refused("denied", reachWords(entry, "renamed"));
    const name = tidiedName(asked);
    const refusing = nameRefused(name, entry.name, entry.id);
    if (refusing !== null) return refused("invalid", refusing);
    roster.put({ ...entry, name });
    return done("name", name);
  };

  const movable = ({ tendy, parent }: Moving): Answer | null => {
    const entry = getTendy(roster.roster(), tendy);
    if (entry === null)
      return refused("gone", `${tendy} has ended or never was`);
    if (entry.snooze.kind === "snoozed")
      return refused(
        "invalid",
        `${entry.name} is snoozed, so it does not move: garden.snooze with until awake wakes it first`,
      );
    const refusing = moveRefusal({
      tendy: entry,
      parent,
      here: HOST,
      seatOf: seatOf(HOST),
      live: roster.roster().entries,
    });
    return refusing === null ? null : refused(refusing.kind, refusing.why);
  };

  const move = async (moving: Moving): Promise<Answer> => {
    const refusing = movable(moving);
    if (refusing !== null) return refusing;
    roster.put({ ...entryOf(moving.tendy), parent: moving.parent });
    roster.arrange([
      ...roster
        .roster()
        .entries.map((entry) => entry.id)
        .filter((id) => id !== moving.tendy),
      moving.tendy,
    ]);
    return done("parent", moving.parent);
  };

  let moveBook = NO_MOVES;
  const agreed = agreedMoves({
    clock: fake.clock,
    ids: { mint: () => String(mint()) },
    roster: () => roster.roster(),
    ended: (tendy) => archive.get(tendy)?.entry.name ?? null,
    movable,
    changes: (from, to) => {
      const source = (garden: TendyId): string => {
        const at = [garden, ...gardensAbove(roster.roster(), garden)].find(
          (one) => (carried.get(one) ?? []).length > 0,
        );
        return at === undefined
          ? "its default"
          : `from ${gardenCalled(entryOf(at))}`;
      };
      const [was, becomes] = [source(from), source(to)];
      return was === becomes
        ? []
        : [
            {
              id: "roles.carry",
              label: ROLES_CARRY_TITLE,
              critical: true,
              was,
              becomes,
            },
          ];
    },
    move,
    read: () => moveBook,
    write: async (book) => {
      moveBook = book;
    },
    mail: async (from, to, body) => {
      kept.mails.push({ by: from, to, body });
      return done("mailed", to);
    },
    fyi: async (to, body) => {
      const id = `fyi-${mint()}`;
      kept.fyis.push({ id, by: { kind: "tend" }, to, body });
      return done("fyi", id);
    },
    show: async (tendy, look) => showAs(tendy, look, "reminder"),
    report: (what, error) => {
      throw new Error(`${what}: ${String(error)}`);
    },
    life: new AbortController().signal,
  });

  const placedNow = (id: TendyId): Placed | Refusal => {
    const entry = getTendy(roster.roster(), id);
    return entry === null
      ? roster.live(id)!
      : { id, name: entry.name, parent: entry.parent, machine: entry.machine };
  };

  const orderNow = (tend: Tend, { tendy, after }: Ordering): Answer => {
    const own = placedNow(tendy);
    if ("why" in own) return { kind: "refused", refusal: own };
    const before = after === "first" ? "first" : placedNow(after);
    if (before !== "first" && "why" in before)
      return { kind: "refused", refusal: before };
    const refusing = orderRefusal(own, before, tend.machine);
    if (refusing !== null) return refused(refusing.kind, refusing.why);
    roster.arrange(
      orderedAfter(
        roster.roster().entries.map((entry) => entry.id),
        tendy,
        after,
        (id) => getTendy(roster.roster(), id)?.parent === own.parent,
      ),
    );
    return done("after", after);
  };

  const standingOf = (id: string): TendyKept => {
    if (roster.roster().entries.some((entry) => entry.id === id)) return "here";
    return [...archive.keys()].some((ended) => ended === id)
      ? "ended"
      : "unknown";
  };

  const archivedFor = (tend: Tend): readonly ArchivedEntry[] => {
    const own = actsFor(tend.caller);
    return [...archive.values()]
      .filter((one) => one.helping === null && one.entry.parent === own)
      .map((one) => one.entry);
  };

  const takeRoleNow = (
    tend: Tend,
    by: TendyId,
    tendy: TendyId | null,
    role: RoleId,
  ): Answer => {
    const who = tend.caller.who;
    const given = givenRoleRefusal(code, roleNow(by), role);
    if (given !== null) return given;
    const asked = getTendy(roster.roster(), tendy ?? by);
    if (asked === null)
      return refused("gone", `${tendy} has ended or never was`);
    if (asked.id !== by && !oneLevelDown(who, asked))
      return refused(
        "denied",
        `${asked.name}'s role is changed by the person, by ${asked.name} itself or by the Tendy one level above it`,
      );
    const entry = asked;
    if (entry.parent === null)
      return refused("denied", "Home's Tendy is the Gardener and stays it");
    if (entry.helping !== null)
      return refused(
        "denied",
        `${entry.name} is a helper of ${entry.helping} and keeps the role ${entry.helping} started it in`,
      );
    if (role === entry.role) return done("role", role);
    const can = startable().map((one) => one.role);
    if (!roles.has(role))
      return refused(
        { kind: "unknown", closest: closest(role, can) },
        `no role is called ${role}: ${entry.name} can take ${can.join(", ")}`,
      );
    if (!can.includes(role))
      return refused(
        "denied",
        `${role} cannot be worn: ${entry.name} can take ${can.join(", ")}`,
      );
    roster.put({ ...entry, role });
    kept.roleChanges.push({ tendy: entry.id, role, by: who });
    return done("role", role);
  };

  const leaveNow = (by: TendyId, outcome: string, words: string): Answer => {
    const result: TendyResult = {
      id: ResultId.spelled(`r-${fake.world.ids.mint()}`),
      outcome,
      words,
      at: at(),
    };
    roster.put({ ...entryOf(by), result, owing: "nothing" });
    return done("left", { id: result.id, outcome, at: result.at });
  };

  const proposals = new Map<TendyId, string>();

  const proposeNow = (by: TendyId, asked: string): Answer => {
    const entry = entryOf(by);
    if (entry.parent === null)
      return refused(
        "denied",
        "Home's Tendy is named by the person alone, and proposes no name",
      );
    const name = tidiedName(asked);
    const others = roster.roster().entries.filter((one) => one.id !== entry.id);
    const holder = tendiesNamed(name, others)[0];
    const held =
      holder === undefined ? null : getTendy(roster.roster(), holder);
    const refusing = nameRefusal(
      name,
      entry.name,
      held === null ? null : { name: held.name, ended: false },
    );
    if (refusing !== null) return refused("invalid", refusing);
    if (name === entry.name) return done("name", name);
    proposals.set(entry.id, name);
    return done("proposed", name);
  };

  const compactNow = (by: TendyId, keep: string): Answer => {
    kept.compactions.push({ tendy: by, keep });
    return done("compactsWhenTurnEnds", by);
  };

  const standings = new Map<TendyId, Standing>();

  const standNow = (by: TendyId, said: string): Answer => {
    const line = tidiedStanding(said);
    const refusing = standingRefusal(line);
    if (refusing !== null) return refused("invalid", refusing);
    standings.set(by, { kind: "set", line, at: at() });
    return done("standing", standingShown(line));
  };

  const resultNow = (tendy: TendyId): Answer => {
    const entry = entryOf(tendy);
    return entry.result === null
      ? done("none", `${entry.name} has left no result`)
      : done("result", entry.result);
  };

  const closeDependants = (id: CallId) => {
    const gone = new Set([id]);
    for (const parent of gone) {
      for (const one of kept.asks) {
        if (one.map?.after?.ask !== parent || !openAsks.delete(one.id))
          continue;
        askEnds.set(one.id, "closed");
        gone.add(one.id);
      }
    }
  };

  const withdrawNow = (tend: Tend, ask: CallId): Answer => {
    if (answering.has(ask)) return refused("invalid", ANSWER_UNDER_WAY);
    const raiser = openAsks.get(ask);
    if (raiser !== undefined && sameHand(raiser, tend.caller.who)) {
      openAsks.delete(ask);
      askEnds.set(ask, "withdrawn");
      closeDependants(ask);
      return done("withdrawn", ask);
    }
    if (raiser !== undefined)
      return refused("denied", `${ask} is its raiser's to withdraw`);
    if (kept.asks.some((raised) => raised.id === ask))
      return refused("gone", `${ask} is already answered or withdrawn`);
    return refused(
      { kind: "unknown", closest: closest(ask, openAsks.keys()) },
      `no ask ${ask} is open`,
    );
  };

  const release = (held: Held): Promise<Settled> =>
    settleTool(
      openingIn(held.toolkit, held.caller, held.madeBy, held.machine),
      held.call,
      held.tool,
      held.input,
      UNWATCHED,
    );

  const heardOver = (
    over: readonly Over[],
    gated: GatedCall,
    machine: MachineId,
  ): Promise<Ruled[]> =>
    hear(
      over,
      gated,
      (toolkit) => toolkits.get(toolkit)?.supervises?.supervisors ?? [],
      (one) =>
        openingIn(
          one.toolkit,
          supervisorCaller(roster.roster(), one),
          { kind: "caller" },
          machine,
        ),
    );

  const overOf = (caller: Caller, madeBy: MadeBy): readonly Over[] => {
    const subject = judgedAs(caller, madeBy);
    return subject === null
      ? []
      : supervisorsOver(roster.roster(), supervising(), subject.tendy);
  };

  const refusedOver = async (
    over: readonly Over[],
    caller: Caller,
    madeBy: MadeBy,
    call: CallName,
    tool: Tool,
    input: Json,
    machine: MachineId,
    check: CheckId = `check-${mint()}` as CheckId,
  ): Promise<Answer | null> => {
    const gated: GatedCall = {
      check,
      caller,
      gated: { kind: "tool", call, input, onlyReads: tool.onlyReads },
      at: at(),
      madeBy,
    };
    const weighed = weigh(await heardOver(over, gated, machine));
    if (weighed.kind !== "refused") return null;
    refusedAt(gated, weighed.reason);
    return refusedBy(weighed.by, call, weighed.reason);
  };

  const supervised = async (
    check: CheckId,
    caller: Caller,
    madeBy: MadeBy,
    call: CallName,
    tool: Tool,
    input: Json,
    machine: MachineId,
  ): Promise<Settled> => {
    const over = overOf(caller, madeBy);
    const refusal =
      over.length === 0
        ? null
        : await refusedOver(
            over,
            caller,
            madeBy,
            call,
            tool,
            input,
            machine,
            check,
          );
    if (refusal !== null) return { kind: "answered", answer: refusal };
    return release({
      check,
      call,
      tool,
      toolkit: toolkitOf(call),
      input,
      caller,
      madeBy,
      machine,
    });
  };

  const ownRepositories = new Map<TendyId, string>();
  const homeRepository = (): string | null => {
    const atHome = chosen.get(REPOSITORY);
    return typeof atHome === "string" && atHome !== "" ? atHome : null;
  };
  const ownRepository = (garden: TendyId): string | null =>
    garden === HOME ? homeRepository() : (ownRepositories.get(garden) ?? null);
  const chosenOn = (machine: string): readonly string[] =>
    [...ownRepositories]
      .filter(([garden]) => machineOf(garden) === machine)
      .map(([, repository]) => repository);
  const heldHere = (): readonly string[] => [
    ...clones,
    ...chosenOn(HOST),
    ...[homeRepository()].flatMap((one) => one ?? []),
  ];
  const heldOn = async (machine: string): Promise<Answer> =>
    machine === HOST
      ? heldAnswer(heldHere())
      : linkedHeld(links, machine, chosenOn(machine));
  const chosenFor = async (
    garden: TendyId,
    repository: string,
  ): Promise<Answer> => {
    ownRepositories.set(garden, repository);
    return done("chosen", repository);
  };
  const worksIn = (garden: TendyId): Works => {
    const own = ownRepository(garden);
    if (own !== null) return { kind: "own", repository: own };
    const above =
      [...gardensAbove(roster.roster(), garden), HOME]
        .map(ownRepository)
        .find((one) => one !== null) ?? null;
    return above === null
      ? { kind: "none" }
      : { kind: "above", repository: above };
  };
  const repositoryAt = (garden: TendyId): string | null => {
    const works = worksIn(garden);
    return works.kind === "none" ? null : works.repository;
  };
  const repositoryChosen = (): boolean =>
    repositoryOf({
      chosen: chosen.get(REPOSITORY) ?? null,
      default: REPOSITORY_SETTING.default,
    }) !== "";

  const ownJudged = async (
    entry: RosterEntry,
    gated: Gated,
    madeBy: MadeBy,
  ): Promise<Extract<OwnJudged, { readonly kind: "allowed" | "refused" }>> => {
    const holdsNone = programToolRefusal(code, entry, gated, repositoryChosen);
    if (holdsNone !== null) return { kind: "refused", reason: holdsNone };
    const over = supervisorsOver(roster.roster(), supervising(), entry.id);
    const call: GatedCall = {
      check: `check-${mint()}` as CheckId,
      caller: tendyCaller(entry),
      gated,
      at: at(),
      madeBy,
    };
    const heard = await heardOver(over, call, entry.machine);
    if (heard.length === 0)
      return { kind: "refused", reason: nobodyRuled(over, entry.name) };
    const weighed = weigh(heard);
    if (weighed.kind === "refused") {
      refusedAt(call, weighed.reason);
      return {
        kind: "refused",
        reason: `${weighed.by} refused it: ${weighed.reason}`,
      };
    }
    const still = stillHeld(
      code,
      roster.roster(),
      entry.id,
      gated,
      repositoryChosen,
    );
    return still.kind === "allow"
      ? { kind: "allowed" }
      : { kind: "refused", reason: still.reason };
  };

  const own = async (tendy: TendyId, gated: Gated): Promise<GateAnswer> => {
    const entry = getTendy(roster.roster(), tendy);
    if (entry === null) return { kind: "refuse", reason: notOnRoster(tendy) };
    const judged = await ownJudged(entry, gated, { kind: "caller" });
    return judged.kind === "allowed"
      ? { kind: "allow" }
      : { kind: "refuse", reason: judged.reason };
  };

  const ownActs: OwnActs = {
    stopped: new AbortController().signal,
    entry: (tendy) => getTendy(roster.roster(), tendy),
    folder: async (entry) =>
      entry.worktree ?? `/machines/${entry.machine}/work/${entry.id}`,
    judged: ownJudged,
  };

  const heardKept = async (call: GatedCall): Promise<Checked> => {
    const over = overOf(call.caller, call.madeBy);
    const heard = await heardOver(over, call, HOST);
    const who = call.caller.who;
    if (heard.length > 0 || who.kind !== "tendy") return weigh(heard);
    return {
      kind: "refused",
      reason: nobodyRuled(
        over,
        getTendy(roster.roster(), who.tendy)?.name ?? who.tendy,
      ),
      by: null,
      stands: "until the person speaks",
      unjudged: true,
    };
  };

  const verdicts = keptVerdicts({
    before: [],
    keep: () => {},
    at,
    review: async (call) => {
      const weighed = await heardKept(call);
      if (weighed.kind === "refused") refusedAt(call, weighed.reason);
      return weighed;
    },
    ask: () => false,
    allowed: () => {},
  });

  const keptActs: KeptActs = {
    stopped: ownActs.stopped,
    mint: () => String(mint()),
    at,
    entry: ownActs.entry,
    chosen: (_garden, setting) => {
      const declared = settings.get(setting);
      if (declared === undefined) return null;
      const value = chosen.get(setting);
      const home = {
        setting,
        label: declared.label,
        why: declared.why,
        garden: HOME,
        gardenName: HOME_NAME,
      };
      return {
        at:
          value === undefined || sameJson(value, declared.default)
            ? null
            : home,
        way: [home],
      };
    },
    judged: async (call) => {
      if (call.caller.kind !== "person") return verdicts.judge(call);
      const weighed = await heardKept(call);
      return weighed.kind === "allowed"
        ? { kind: "allowed" }
        : {
            kind: "refused",
            by: "safety",
            reason: weighed.reason,
            asked: false,
          };
    },
  };

  const supervisorOf = (tend: Tend, to: TendyId): ToolkitId | null => {
    if (tend.caller.kind !== "supervisor") return null;
    const toolkit = tend.caller.toolkit;
    return supervisorsOver(roster.roster(), supervising(), to).some(
      (one) => one.toolkit === toolkit,
    )
      ? toolkit
      : null;
  };

  const toolSources = (): SourceCatalogue => toolkitSources(toolkits.values());
  const catalogueNow = () => ({
    sources: { ...toolSources(), ...CORE_SOURCES },
    components: componentCatalogue(toolkits.values()),
  });
  const checkFor = (by: TendyId) =>
    checkBranch(
      (name) => toolAt(name) !== null,
      (within, name, input) =>
        runTool(
          toolkitOpening(HOME, within, machineOf(by)),
          name,
          toolAt(name)!,
          input,
        ),
    );
  const worktrees = new Map<
    TendyId,
    {
      readonly remote: string;
      readonly branch: Branch;
      readonly on: string | null;
      readonly changed: boolean;
      readonly head: CommitId;
    }
  >();

  const commitIn = (tendy: TendyId): CommitId => {
    const own = worktrees.get(tendy);
    if (own === undefined)
      throw new Error(`${tendy} has no worktree to commit in`);
    const head = commitOn(own.head);
    worktrees.set(tendy, { ...own, head, changed: false });
    return head;
  };
  const standsElsewhere = (by: TendyId, asked: BranchAt): Answer | null => {
    const own = worktrees.get(by);
    if (own === undefined)
      return refused("invalid", `${worktreeName(by)} has no worktree`);
    if (own.on !== own.branch) return refused("invalid", OFF_ITS_BRANCH);
    return standsAt(own.branch, own.head, asked)
      ? null
      : refused("invalid", elsewhereWords(own.branch, own.head, asked));
  };
  const parents = new Map<CommitId, CommitId | null>();
  const mains = new Map<string, CommitId>();
  const strandedOntoWords = (
    branch: Branch,
    onto: Branch,
    count: number,
  ): string =>
    count === 1
      ? `${branch} has 1 commit that is on no remote branch and ${onto} already exists, so the worktree stays on ${branch}, and so does the commit: branch.stand a branch name no one has, and the commit comes along`
      : `${branch} has ${count} commits that are on no remote branch and ${onto} already exists, so the worktree stays on ${branch}, and so do they: branch.stand a branch name no one has, and they come along`;
  const pushed = new Map<string, Map<Branch, CommitId>>();
  const pushedOn = (remote: string): Map<Branch, CommitId> => {
    const on = pushed.get(remote) ?? new Map<Branch, CommitId>();
    pushed.set(remote, on);
    return on;
  };
  const commitOn = (parent: CommitId | null): CommitId => {
    const commit = parseCommitId(mint().toString(16).padStart(40, "0"));
    if (typeof commit !== "string")
      throw new Error(
        `the fake garden minted ${commit.text}, which is no commit id`,
      );
    parents.set(commit, parent);
    return commit;
  };
  const lineOf = (tip: CommitId): readonly CommitId[] => {
    const parent = parents.get(tip) ?? null;
    return parent === null ? [tip] : [tip, ...lineOf(parent)];
  };
  const mainTip = (remote: string): CommitId => {
    const tip = mains.get(remote) ?? commitOn(null);
    mains.set(remote, tip);
    return tip;
  };
  const offers = new Map<string, Map<RefName, CommitId>>();
  const offeredOn = (remote: string): Map<RefName, CommitId> => {
    const on = offers.get(remote) ?? new Map<RefName, CommitId>();
    offers.set(remote, on);
    return on;
  };
  const hadOn = new Map<string, CommitId[]>();
  const pins = new Map<TendyId, ReadingAt>();
  const reachedOn = (remote: string, commit: CommitId): boolean =>
    [
      mainTip(remote),
      ...pushedOn(remote).values(),
      ...offeredOn(remote).values(),
      ...(hadOn.get(remote) ?? []),
      ...[...worktrees.values()]
        .filter((one) => one.remote === remote)
        .map((one) => one.head),
    ].some((tip) => lineOf(tip).includes(commit));
  const unheldWords = (remote: string, commit: CommitId): string =>
    `${commit} is not a commit ${remote} holds`;
  const pinRefusal = (
    role: RoleId,
    garden: TendyId,
    name: string,
    at: ReadingAt,
  ): Answer | null => {
    if (at.kind === "tip") return null;
    if (code.role(role)?.worksIn.kind !== "reading")
      return refused(
        "invalid",
        `${name} reads no checkout of its own, so there is none to put at a commit`,
      );
    const remote = repositoryAt(garden);
    if (remote === null)
      return refused(
        "invalid",
        `${name} was not started at ${at.commit}, as its garden has no repository`,
      );
    const lacking = commitsRead(at).find((one) => !reachedOn(remote, one));
    return lacking === undefined
      ? null
      : refused(
          "unreachable",
          `${name} was not started, as its checkout of ${remote} could not be put at ${at.commit}: ${unheldWords(remote, lacking)}`,
        );
  };
  const worktreeName = (tendy: TendyId): string =>
    getTendy(roster.roster(), tendy)?.name ?? tendy;
  let chatAsked: Parameters<Garden["chat"]>[0] = () => "elsewhere";
  const codeHere: { now: CodeHere } = {
    now: { sdk: FAKE_SDK, yours: { kind: "unnamed", from: "here" } },
  };
  const boardOf = (tendy: TendyId): GardenBoard =>
    boards.get(tendy) ??
    startedBoard(
      code,
      entryOf(tendy).role,
      startsOf(entryOf(tendy), startsOver(tendy)),
    );

  const raiseOwn = async (
    tendy: TendyId,
    raising: Raising,
  ): Promise<Answer> => {
    const same = openKeyed(tendy, raising.key);
    if (same !== undefined)
      return refused("invalid", REVISE_THE_ASK(raising.key, same.id));
    const unasked = questionsRefusal(raising.questions);
    if (unasked !== null) return refused("invalid", unasked);
    if (raising.map !== undefined) {
      const wrong = sharedRefusal(
        entryOf(tendy),
        raising.map,
        kept.asks.filter((one) => openAsks.has(one.id)),
      );
      if (wrong !== null) return refused("invalid", wrong);
    }
    const invalidArgument = argumentRefusal(tendy, raising.argument);
    if (invalidArgument !== null) return invalidArgument;
    const id = `ask-${mint()}` as CallId;
    openAsks.set(id, { kind: "tendy", tendy });
    ownAsks.add(id);
    kept.asks.push(raisedCall(raising, id, tendy, "tendy"));
    return queued("the person to answer", { kind: "asks", asks: [id] });
  };
  const knownHere = (one: Call): KnownAsk =>
    knownAskOf(one, openAsks.has(one.id));
  const asksHere: AsksHere = {
    known: (tendy, ask) => {
      const one = kept.asks.find(
        (raised) =>
          raised.id === ask && raised.from === tendy && ownAsks.has(raised.id),
      );
      return one === undefined ? null : knownHere(one);
    },
    draw: (tendy, drawn, shown, title) =>
      drawnBy(
        drawn,
        shown,
        (key) => {
          const one = openKeyed(tendy, key);
          return one === undefined ? null : knownHere(one);
        },
        (one) => raiseOwn(tendy, drawnRaising(one, title, now())),
      ),
  };

  const describeOn = async (
    tendy: TendyId,
    asked: Describing,
    writtenBy: WrittenBy,
  ): Promise<Answer> => {
    const tendies = { standingOf, kept: () => roster.roster().entries };
    const takes = (name: string) => takesIn(toolSources(), name);
    const wouldWrite = (describing: Describing): Answer | null => {
      const would = describedBy(
        describer,
        keptText(gardenShows(tendy)),
        describing,
        tendies,
        takes,
      );
      return would.described === null ? would.answer : null;
    };
    const read = await askedFor(
      tendy,
      asked,
      describer,
      keptText(gardenShows(tendy)),
      asksHere,
      wouldWrite,
      writtenBy,
    );
    if (read.kind === "refused") return read.answer;
    const written = describedBy(
      describer,
      keptText(gardenShows(tendy)),
      read.describing,
      tendies,
      takes,
    );
    if (written.described !== null) {
      const declared = describer.factsIn(keptText(written.described));
      authored.set(
        tendy,
        writtenAgainst(
          authored.get(tendy) ?? {},
          declared.facts,
          declared.cited,
          read.describing.kind === "note" ? read.describing.name : null,
          noteObserver(tendy),
        ),
      );
      descriptions.set(tendy, written.described);
      cardsFrom.set(
        tendy,
        cardsFromAfter(
          cardsFrom.get(tendy) ?? [],
          notesIn(keptText(written.described)),
          read.describing,
        ),
      );
    }
    return writtenAnswer(written.answer, read.raised);
  };

  const erasedBy = eraser({
    describe: describeOn,
    draws: {
      erase: async (tendy, region) => {
        const key = `${tendy}\u0000${region}`;
        if (!fills.has(key))
          return refused("invalid", nothingDrawnWords(region));
        for (const held of [fills, tellers, pagesShown]) held.delete(key);
        return done("erased", tendy);
      },
    },
    boards: {
      remove: async (tendy, region) => {
        if (fills.has(`${tendy}\u0000${region}`))
          return { kind: "refused", reasons: [drawnStaysWords(region)] };
        const changed = withoutRegion(boardOf(tendy), region, catalogueNow());
        if (changed.kind === "refused") return changed;
        boards.set(tendy, changed.board);
        return { kind: "changed" };
      },
    },
    roster: () => roster.roster(),
    note: async (tendy, words) => {
      kept.notes.push({ tendy, words });
    },
  });

  const placedOn = placer({
    described: (tendy) => gardenShows(tendy),
    boards: {
      place: async (tendy, place, notes) => {
        const changed = withPlace(boardOf(tendy), place, notes);
        if (changed.kind === "refused") return changed;
        boards.set(tendy, changed.board);
        return { kind: "changed" };
      },
    },
  });

  const book: RoleBook = {
    role: (role) => roles.get(role) ?? null,
    roles: () => [...roles.keys()].sort(),
    input: (call): ToolJsonSchema | null => {
      const tool = toolAt(call);
      return tool === null ? null : expandToJsonSchema(tool.input);
    },
  };

  const recordedCall = (
    id: CheckId,
    startedAt: string,
    caller: Caller,
    call: CallName,
    settled: Settled,
  ): Answer => {
    if (caller.who.kind === "tendy") {
      const prior = recentCalls.get(caller.who.tendy) ?? [];
      recentCalls.set(
        caller.who.tendy,
        [
          ...prior,
          { id, call, at: startedAt, outcome: callOutcomeFrom(settled) },
        ].slice(-CALLS_PER_TENDY),
      );
    }
    return settledAnswer(settled);
  };

  const readCalls = (tend: Tend, tendy: TendyId): CallsRead => {
    const entry = getTendy(roster.roster(), tendy);
    if (entry === null || !reaches(roster.roster(), tend.caller.who, tendy))
      return { kind: "refused", why: unseenCallsWords(tendy) };
    if (entry.machine !== tend.machine)
      return { kind: "refused", why: awayCallsWords(entry, tend.machine) };
    return { kind: "calls", calls: recentCalls.get(tendy) ?? [] };
  };

  const fetchOnly = async (
    remote: string,
    signal: AbortSignal,
    started: () => void,
  ): Promise<Fetching> => {
    started();
    if (!clones.has(remote)) return { kind: "uncloned" };
    const ran = await fake.world.processes.run(
      {
        program: "git",
        args: ["fetch", "--quiet", "--", remote],
        cwd: "/",
        env: [],
        stdin: new Uint8Array(),
      },
      signal,
    );
    return ran.exit.kind === "code" && ran.exit.code === 0
      ? { kind: "fetched" }
      : { kind: "failed", why: UNREACHED_WORDS };
  };
  const fetches = fetchesOf(fake.world.clock, fetchOnly);

  let proxied = NOTHING_PROXIED;
  const obligations = new Map<string, string>();
  const promises = new Map<TendyId, readonly Promised[]>();
  const unpromised = (to: TendyId, toolkit: ToolkitId, key: string): void => {
    promises.set(
      to,
      (promises.get(to) ?? []).filter(
        (one) => one.toolkit !== toolkit || one.key !== key,
      ),
    );
  };
  const pendingResults = new Map<TendyId, readonly ResultWait[]>();
  const peers = resultWaits({
    waiting: (who) => pendingResults.get(who) ?? [],
    starter: (peer) => {
      const start = kept.starts.find((one) => one.tendy === peer);
      return start?.tells === "starter" && start.by.kind === "tendy"
        ? start.by.tendy
        : null;
    },
    save: (to, waits, news) => {
      pendingResults.set(to, waits);
      for (const one of news)
        kept.mails.push({ by: { kind: "tend" }, to, body: one.words });
    },
  });
  roster.watch(peers.observed, new AbortController().signal);
  const host: Host = {
    call: async (tend, within, call, input) => {
      const check = `check-${mint()}` as CheckId;
      const startedAt = at();
      const admission = admit(
        { caller: tend.caller, within, call, input },
        roster.roster(),
        held,
      );
      if (admission.kind === "refused")
        return recordedCall(check, startedAt, tend.caller, call, {
          kind: "answered",
          answer: { kind: "refused", refusal: admission.refusal },
        });
      const caller = admission.admitted.caller;
      const found = toolAt(call);
      if (found === null) {
        const picks =
          caller.role === null ? [] : (code.role(caller.role)?.tools ?? []);
        return recordedCall(check, startedAt, caller, call, {
          kind: "answered",
          answer: refused(
            { kind: "unknown", closest: closest(call, picks) },
            noToolWords(call),
          ),
        });
      }
      const outcome = await supervised(
        check,
        caller,
        tend.madeBy,
        call,
        found,
        input,
        tend.machine,
      );
      return recordedCall(check, startedAt, caller, call, outcome);
    },
    proxied: (_tend, toolkit, tool, input) => proxied(toolkit, tool, input),
    onMachine: async (tend, within, machine, call, input) => {
      if (brokeOnce("onMachine")) return BROKE;
      const linked = links.get(machine);
      if (linked?.kind === "hangs") return neverAnswers();
      const lacks = linked?.kind === "answers" ? linked.lacks : [];
      const tool = lacks.includes(call) ? null : toolAt(call);
      if (tool === null)
        return refused(
          {
            kind: "unknown",
            closest: closest(
              call,
              calls().filter((one) => !lacks.includes(one)),
            ),
          },
          noToolWords(call),
        );
      const over = overOf(tend.caller, tend.madeBy);
      const refusal =
        over.length === 0
          ? null
          : await refusedOver(
              over,
              tend.caller,
              tend.madeBy,
              call,
              tool,
              input,
              tend.machine,
            );
      if (refusal !== null) return refusal;
      if (toolkitOf(call) !== within)
        return refused("denied", notItsOwnWords(within, call));
      if (machine !== tend.machine && tool.calledBy !== "toolkits")
        return refused("denied", notForAMachineWords(call));
      kept.ranOn.push({ machine, call, input });
      return runTool(
        {
          ...toolkitOpening(HOME, within, machine as MachineId),
          sender: tend.machine,
        },
        call,
        tool,
        input,
      );
    },
    start: async (tend, input) => startFrom(tend, input),
    fork: async (tend, _by, role, brief, place, name) => {
      const started = startFrom(tend, {
        role,
        parent: parentOf(tend.caller, place),
        name,
        brief,
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "starter",
        reach: "all",
      });
      if (started.kind === "done")
        kept.forks.push(started.done.started as TendyId);
      return started;
    },
    draft: async (tend, asked, role, name, place, cards) => {
      const by = drafterOf(asked, tend.madeBy);
      const parent = parentOf(tend.caller, place);
      if (!roles.has(role))
        return refused(
          { kind: "unknown", closest: closest(role, roles.keys()) },
          noRoleWords(role, startable()),
        );
      const ungiven =
        by.kind === "person" ? null : ownStartRefusal(by.tendy, role);
      if (ungiven !== null) return ungiven;
      const twice = cardsTwiceWords(cards.map((card) => card.name));
      if (twice !== null) return refused("invalid", twice);
      const asking = cards
        .map((card) => draftCardRefusal(describer, card.statements))
        .find((why) => why !== null);
      if (asking !== undefined && asking !== null)
        return refused("invalid", asking);
      const tidied = name === null ? null : tidiedName(name);
      const misnamed =
        tidied === null ? null : nameRefused(tidied, "the new Tendy", null);
      if (misnamed !== null) return refused("invalid", misnamed);
      const tendy = plant(role, parent, null, "all", tidied, null);
      for (const card of [...cards].reverse()) {
        const written = await describeOn(
          tendy,
          { kind: "note", ...card },
          "its Tendy",
        );
        if (written.kind === "refused") {
          roster.remove(tendy);
          forget(tendy);
          return written;
        }
      }
      drafts.set(tendy, by);
      roster.put({
        ...entryOf(tendy),
        state: { kind: "waits", forStep: TO_BEGIN },
      });
      return done("started", tendy);
    },
    begin: async (tend, tendy, brief) => {
      const refusing = preparingRefusal(tend, tendy);
      if (refusing !== null) return refusing;
      const entry = entryOf(tendy);
      const wrong = briefFor(
        entry.role,
        entry.reach,
        brief,
        tendyAbove(entry) ?? tendy,
      );
      if (wrong !== null) return wrong;
      if (
        brief.trim() === "" &&
        notesIn(keptText(describedOf(tendy))).length === 0
      )
        return refused("invalid", nothingToGoOnWords(entry.name));
      const by = drafts.get(tendy)!;
      drafts.delete(tendy);
      roster.put({ ...entry, state: { kind: "idle" } });
      kept.starts.push({
        by,
        tendy,
        role: entry.role,
        brief,
        place:
          by.kind === "tendy" && tendyAbove(entry) !== by.tendy
            ? "beside"
            : "inside",
        once: null,
        tells: "starter",
      });
      words.brief(tendy, brief);
      return done("begun", tendy);
    },
    draftCard: async (tend, tendy, card) => {
      const refusing = preparingRefusal(tend, tendy);
      if (refusing !== null) return refusing;
      const asking = draftCardRefusal(describer, card.statements);
      return asking === null
        ? describeOn(tendy, { kind: "note", ...card }, "its Tendy")
        : refused("invalid", asking);
    },
    end: async (tend, tendy, why) => {
      if (brokeOnce("end")) return BROKE;
      if (getTendy(roster.roster(), tendy) === null)
        return refused("gone", `${tendy} has ended already`);
      if (!mayEnd(tend, tendy))
        return refused(
          "denied",
          `${tendy} stands outside the caller's own garden`,
        );
      const garden = standsIn(entryOf(tendy));
      const on = machineOf(tendy);
      await hearEnded(endNow(tendy, why, tend.caller.who), garden, on);
      return done("ended", tendy);
    },
    rename: async (tend, tendy, name) => renameNow(tend, tendy, name),
    repositories: async (tend, by) => {
      const held = await heldOn(tend.machine);
      return held.kind === "done"
        ? doneAll(
            repositoriesAnswer(
              held.done["held"] as readonly string[],
              worksIn(by),
            ),
          )
        : held;
    },
    chooseRepository: async (_tend, by, garden, repository) => {
      const why = chooserRefusal(roster.roster(), by, garden);
      if (why !== null) return refused("denied", why);
      const name = getTendy(roster.roster(), garden)?.name ?? garden;
      const on = machineOf(garden);
      if (on !== HOST)
        return chooseThere(
          {
            timers: fake.world.clock,
            works: worksIn(garden),
            heldOn,
            write: () => chosenFor(garden, repository),
          },
          name,
          on,
          repository,
        );
      const chosenAlready = choiceRefusal(
        name,
        worksIn(garden),
        garden === HOME,
      );
      if (chosenAlready !== null) return refused("denied", chosenAlready);
      const unheld = heldRefusal(repository, heldHere(), HERE);
      return unheld === null
        ? chosenFor(garden, repository)
        : refused("invalid", unheld);
    },
    archived: (tend) => archivedFor(tend),
    above: async () => ({ kind: "none" }),
    takeRole: async (tend, by, role) => takeRoleNow(tend, by, null, role),
    changeRole: async (tend, by, tendy, role) =>
      brokeOnce("changeRole") ? BROKE : takeRoleNow(tend, by, tendy, role),
    leaveResult: async (_tend, within, by, outcome, words) => {
      if (brokeOnce("leaveResult")) return BROKE;
      const owed = resultOwedRefusal(
        resultsHeld(held.holds(entryOf(by))),
        within,
      );
      return owed === null
        ? leaveNow(by, outcome, words)
        : refused("denied", owed);
    },
    resultOf: async (_tend, tendy) => resultNow(tendy),
    waitForResult: (by, peer, after, stop) =>
      peers.wait(roster.roster(), by, peer, after, stop),
    proposeName: async (_tend, by, name) => proposeNow(by, name),
    stand: async (_tend, by, line) => standNow(by, line),
    compact: async (_tend, by, keep) => compactNow(by, keep),
    ask: async (tend, raising) => {
      const who = tend.caller.who;
      return who.kind === "tendy"
        ? raiseOwn(who.tendy, raising)
        : refused("denied", ASK_RAISED_BY_ITS_TENDY);
    },
    show: async (tend, look) => {
      const who = tend.caller.who;
      if (who.kind !== "tendy")
        return refused("denied", LOOK_SHOWN_BY_ITS_TENDY);
      return (
        (look.at.kind === "page"
          ? argumentRefusal(who.tendy, { kind: "page", region: look.at.region })
          : null) ?? showAs(who.tendy, look, "tendy")
      );
    },
    revise: async (tend, revision) => {
      const who = tend.caller.who;
      if (who.kind !== "tendy")
        return refused("denied", ASK_REVISED_BY_ITS_TENDY);
      const was = openKeyed(who.tendy, revision.key);
      if (was === undefined)
        return refused("invalid", NO_ASK_KEYED(revision.key));
      const unasked = questionsRefusal(revision.questions);
      if (unasked !== null) return refused("invalid", unasked);
      if (revision.map !== undefined) {
        const wrong = sharedRefusal(
          entryOf(who.tendy),
          revision.map,
          kept.asks.filter((one) => openAsks.has(one.id)),
          was.id,
        );
        if (wrong !== null) return refused("invalid", wrong);
      }
      const invalidArgument = argumentRefusal(who.tendy, revision.argument);
      if (invalidArgument !== null) return invalidArgument;
      kept.asks[kept.asks.indexOf(was)] = revised(was, revision, at());
      closeDependants(was.id);
      return queued("the person to answer the changed question", {
        kind: "asks",
        asks: [was.id],
      });
    },
    trouble: async (_tend, toolkit, by, trouble, named) => {
      const raised = raisingOf(trouble);
      const invalidArgument = argumentRefusal(by, raised.argument);
      if (invalidArgument !== null) return invalidArgument;
      const unasked = questionsRefusal(trouble.questions);
      return unasked !== null
        ? refused("invalid", unasked)
        : queued("the person to answer", {
            kind: "asks",
            asks: [
              (named === "tendy"
                ? undefined
                : openTrouble(toolkit, by, trouble.key)?.id) ??
                raisedRunning(by, toolkit, trouble, raised),
            ],
          });
    },
    withdraw: async (tend, ask) => withdrawNow(tend, ask),
    close: async (tend, ask, why, answeredElsewhere) => {
      if (answering.has(ask)) return refused("invalid", ANSWER_UNDER_WAY);
      const raiser = openAsks.get(ask);
      const who = tend.caller.who;
      const another =
        raiser !== undefined &&
        raiser.kind === "tendy" &&
        who.kind !== "tend" &&
        !sameHand(raiser, who);
      if (!another) return withdrawNow(tend, ask);
      openAsks.delete(ask);
      askEnds.set(ask, "closed");
      closeDependants(ask);
      kept.closes.push({ ask, why, answeredElsewhere });
      return done("closed", ask);
    },
    sendCards: async (tend, by, to, names, words) => {
      const gone = roster.live(to);
      if (gone !== null) return { kind: "refused", refusal: gone };
      const own = getTendy(roster.roster(), by);
      const limited = own === null ? null : limitedStartRefusal(own);
      if (limited !== null) return limited;
      if (drafts.has(to)) {
        const refusing = preparingRefusal(tend, to);
        if (refusing !== null) return refusing;
      }
      const lifted: NewCard[] = [];
      for (const name of names) {
        const card = cardFrom(describer, keptText(gardenShows(by)), name);
        if (card.kind === "refused") return card.answer;
        lifted.push(card.card);
      }
      const from = entryOf(by).name;
      const before = descriptions.get(to);
      const { cards, after } = landing(
        { by, from },
        lifted,
        notesIn(keptText(gardenShows(to))),
        cardsFrom.get(to) ?? [],
      );
      for (const card of [...cards].reverse()) {
        const written = await describeOn(to, { kind: "note", ...card }, "code");
        if (written.kind === "refused") {
          if (before === undefined) descriptions.delete(to);
          else descriptions.set(to, before);
          return refused(
            "invalid",
            notTakenWords(entryOf(to).name, written.refusal.why),
          );
        }
      }
      cardsFrom.set(to, after);
      kept.mails.push({
        by: { kind: "tendy", tendy: by },
        to,
        body: sentCardsWords(from, words, cards),
      });
      return drafts.has(to)
        ? queued(`${to} to begin`, "tendy")
        : done("mailed", to);
    },
    mail: async (tend, _toolkit, to, body) => {
      if (brokeOnce("mail")) return BROKE;
      const refusing = roster.live(to);
      if (refusing !== null) return { kind: "refused", refusal: refusing };
      if (tend.caller.kind === "person" && tend.madeBy.kind === "pressed") {
        words.say(to, {
          line: body,
          answered: null,
          at: at(),
          how: { kind: "pressed", pressed: tend.madeBy.pressed },
        });
        return done("said", to);
      }
      const supervisor = supervisorOf(tend, to);
      const ownHelper = getTendy(roster.roster(), to)?.helping === supervisor;
      if (supervisor !== null && !ownHelper)
        return refused("denied", unheardWords(roster.roster(), supervisor, to));
      const by = mailHandOf(tend.caller, tend.madeBy);
      if (by.kind === "person") return refused("invalid", PERSON_MAILS_NOTHING);
      kept.mails.push({ by, to, body });
      return drafts.has(to)
        ? queued(`${to} to begin`, "tendy")
        : done("mailed", to);
    },
    assign: async (tend, toolkit, to, words, about) => {
      const held = about === null ? null : `${to} ${toolkit} ${about.key}`;
      if (
        held !== null &&
        about !== null &&
        obligations.get(held) === about.generation
      )
        return done("held", {
          to,
          key: about.key,
          generation: about.generation,
        });
      if (held !== null && about !== null && about.quiet) {
        if (getTendy(roster.roster(), to) === null)
          return refused("invalid", `no Tendy ${to} is on the roster`);
        obligations.set(held, about.generation);
        return done("assigned", {
          to,
          key: about.key,
          generation: about.generation,
        });
      }
      const mailed = await host.mail(tend, null, to, words);
      if (mailed.kind === "done" && held !== null && about !== null)
        obligations.set(held, about.generation);
      if (mailed.kind === "done" && about === null)
        roster.put({
          ...entryOf(to),
          owing: "open",
          generation: entryOf(to).generation + 1,
        });
      return mailed;
    },
    settled: async (_tend, toolkit, to, key) => {
      obligations.delete(`${to} ${toolkit} ${key}`);
      return done("settled", { to, key });
    },
    promise: async (_tend, toolkit, to, key, words, within, excuses) => {
      const promisedTo = getTendy(roster.roster(), to);
      if (promisedTo === null)
        return refused("invalid", `no Tendy ${to} is on the roster`);
      if (!held.holds(promisedTo).toolkits.includes(toolkit))
        return refused(
          "denied",
          `${promisedTo.name} does not hold ${toolkit}, so ${toolkit} promises it nothing`,
        );
      unpromised(to, toolkit, key);
      promises.set(to, [
        ...(promises.get(to) ?? []),
        {
          toolkit,
          key,
          words,
          until: new Date(fake.world.clock.now() + within).toISOString(),
          excuses,
        },
      ]);
      return done("promised", { to, key });
    },
    unpromise: async (tend, toolkit, to, key, mail) => {
      const sent =
        mail === null
          ? done("unpromised", { to, key })
          : await host.mail(tend, toolkit, to, mail);
      unpromised(to, toolkit, key);
      return sent;
    },
    fyi: async (tend, _toolkit, to, body) => {
      if (body.trim() === "") return refused("invalid", FYI_SAYS_SOMETHING);
      const refusing = roster.live(to);
      if (refusing !== null) return { kind: "refused", refusal: refusing };
      const id = `fyi-${mint()}`;
      kept.fyis.push({ id, by: tend.caller.who, to, body });
      return done("fyi", id);
    },
    unfyi: async (tend, to, id) => {
      const by = tend.caller.who;
      const found = kept.fyis.findIndex(
        (one) =>
          one.id === id &&
          one.to === to &&
          (by.kind === "person" || sameHand(one.by, by)),
      );
      if (found === -1) return refused("invalid", FYI_NOT_WAITING);
      kept.fyis.splice(found, 1);
      return done("unfyied", id);
    },
    draw: async (tend, toolkit, region, view) => {
      const wrong = drawnRefusal(view, inputAt);
      if (wrong !== null) return refused("invalid", wrong);
      const drawer = drawerOf(tend.caller, tend.madeBy, toolkit);
      if (drawer === null) return refused("denied", DRAWN_BY_ITS_TENDY);
      const offBoard = regionRefusal(
        entryOf(drawer.board).name,
        boardOf(drawer.board),
        drawer.board,
        region,
        drawer.made,
      );
      if (offBoard !== null) return refused("invalid", offBoard);
      kept.draws.push({
        by: tend.caller.who,
        on: drawer.board,
        region,
        view,
        made: drawer.made,
      });
      fills.set(`${drawer.board}\u0000${region}`, {
        presses: pressesOf(view),
        drawnBy: drawer.made,
      });
      tellers.set(`${drawer.board}\u0000${region}`, null);
      pagesShown.set(
        `${drawer.board}\u0000${region}`,
        view.kind === "page" && view.tendy === drawer.board ? view.page : null,
      );
      return drawnAnswer(region);
    },
    page: async (tend, toolkit, region, page, body) => {
      const wrong = pageRefusal(body, inputAt);
      if (wrong !== null) return refused("invalid", wrong);
      const drawer =
        tend.caller.kind === "tendy"
          ? drawerOf(tend.caller, tend.madeBy, toolkit)
          : null;
      if (drawer === null) return refused("denied", DRAWN_BY_ITS_TENDY);
      const offLook = pageBodyRefusal(page, body);
      if (offLook !== null) return refused("invalid", offLook);
      const offBoard = regionRefusal(
        entryOf(drawer.board).name,
        boardOf(drawer.board),
        drawer.board,
        region,
        drawer.made,
      );
      if (offBoard !== null) return refused("invalid", offBoard);
      kept.pages.push({
        by: tend.caller.who,
        region,
        page,
        body,
        made: drawer.made,
      });
      fills.set(`${drawer.board}\u0000${region}`, {
        presses: pagePresses(body),
        drawnBy: drawer.made,
      });
      tellers.set(
        `${drawer.board}\u0000${region}`,
        body.kind === "scripted" && body.tells ? page : null,
      );
      pagesShown.set(`${drawer.board}\u0000${region}`, page);
      return pagedAnswer(page, region);
    },
    describe: describeOn,
    exportBoard: async () =>
      refused("unreachable", "The test garden has no board renderer."),
    described: (tendy) => gardenShows(tendy),
    noteFacts: (tendy) => noteFactsOn(tendy),
    erase: (tendy, card) => erasedBy(tendy, card, { kind: "tendy", tendy }),
    place: placedOn,
    propose: async (_tend, by, edit) => {
      const held = boardOf(by);
      const changed = withProposal(
        held,
        edit,
        {
          id: `proposal-${mint()}`,
          by: { kind: "tendy", tendy: by },
          at: at(),
        },
        catalogueNow(),
      );
      if (changed.kind === "refused")
        return refused("invalid", changed.reasons.join(" "));
      boards.set(by, changed.board);
      return done("proposed", changed.board.proposals.at(-1)!.id);
    },
    comment: (by, letter) => commentAs(by, letter, `tool-${mint()}`),
    reply: async (by, id, body) => {
      const found = threadFor(by, id);
      if (found.kind === "refused")
        return { kind: "refused", refusal: found.refusal };
      const next = withReply(found.thread, by, body, at());
      if (typeof next === "string") return refused("invalid", next);
      if (next === found.thread) return done("replied", id);
      kept.threads[kept.threads.indexOf(found.thread)] = next;
      toldOfReply(
        found.thread,
        by,
        body,
        namingOf(found.thread.tendy),
        nameOf,
      ).forEach(({ to, words }) =>
        kept.mails.push({ by: { kind: "tend" }, to, body: words }),
      );
      return done("replied", id);
    },
    resolve: async (by, id, resolved) => {
      const found = threadFor(by, id);
      if (found.kind === "refused")
        return { kind: "refused", refusal: found.refusal };
      const answer = done(resolved ? "resolved" : "reopened", id);
      if ((found.thread.resolved !== null) === resolved) return answer;
      kept.threads[kept.threads.indexOf(found.thread)] = {
        ...found.thread,
        resolved: resolved ? { by, at: at() } : null,
      };
      return answer;
    },
    board: (tend, tendy) =>
      reaches(roster.roster(), tend.caller.who, tendy)
        ? {
            kind: "board",
            kept: boardOf(tendy).template.regions,
            shown: shownRegions(boardOf(tendy)),
            notes: notesIn(keptText(gardenShows(tendy))),
          }
        : { kind: "refused", why: unseenBoardWords(tendy) },
    sources: () => publishedSources(toolkits.values()),
    code: async () => codeHere.now,
    threads: (tendy) =>
      kept.threads.filter((one) => inThread(one, { kind: "tendy", tendy })),
    listen: async (tend, listener) => {
      const who = tend.caller.who;
      if (who.kind !== "tendy") return refused("denied", ONLY_A_TENDY_LISTENS);
      const key = `${who.tendy}:${listener.id}`;
      sources.set(key, { by: who.tendy, listener });
      since.set(`source:${key}`, ticks());
      lastLook.delete(`source:${key}`);
      looksOf.delete(`source:${key}`);
      return listenerSwitchIn(tend.caller.garden) === "on"
        ? doneAll({
            listening: listener.id,
            firstLook: stampOf(now() + listener.every),
          })
        : doneAll({ kept: listener.id, looks: LISTENERS_OFF });
    },
    unlisten: async (tend, listener) => {
      const own = ownSources(tend.caller.who);
      const found = own.find((source) => source.listener.id === listener);
      if (found === undefined)
        return refused(
          {
            kind: "unknown",
            closest: closest(
              listener,
              own.map((source) => source.listener.id),
            ),
          },
          `no listener of yours is called ${listener}`,
        );
      const key = `${found.by}:${listener}`;
      sources.delete(key);
      since.delete(`source:${key}`);
      lastLook.delete(`source:${key}`);
      looksOf.delete(`source:${key}`);
      return done("unlistened", listener);
    },
    listeners: (tend) =>
      ownSources(tend.caller.who).map((source) =>
        heldOfSource(source, listenerSwitchIn(tend.caller.garden) === "on"),
      ),
    push: async (tend, by, push) => {
      const own = worktrees.get(by);
      if (own === undefined)
        return refused("invalid", `${worktreeName(by)} has no worktree`);
      if (own.on !== own.branch) return refused("denied", OFF_ITS_BRANCH);
      const branch = branchRef(own.branch);
      if (push.to !== branch)
        return refused("denied", notHeldWords(branch, push.to));
      if ("standing" in push) {
        const elsewhere = standsElsewhere(by, push.standing);
        if (elsewhere !== null) return elsewhere;
      }
      const held = pushedOn(own.remote).has(own.branch);
      if (push.lease === "absent" && held)
        return refused(
          "invalid",
          `${push.to} was rejected: the remote has it, so a push leased on its absence does not go`,
        );
      const sent: Push =
        push.lease === null && !held ? { ...push, lease: "absent" } : push;
      const conflict = await checkFor(by)(
        by,
        own.remote,
        own.branch,
        sent.lease === "absent" ? "creates" : "writes",
        tend.signal,
      );
      if (conflict) return refused("denied", conflict);
      pushedOn(own.remote).set(own.branch, own.head);
      kept.pushes.push({ by: tend.caller.who, push });
      return done("pushed", push.to);
    },
    squash: async (tend, by, base, message, standing) => {
      const elsewhere = standsElsewhere(by, standing);
      if (elsewhere !== null) return elsewhere;
      kept.squashes.push({ by: tend.caller.who, base, message });
      return done("squashed", commitIn(by));
    },
    rebase: async (tend, by, base, standing) => {
      const elsewhere = standsElsewhere(by, standing);
      if (elsewhere !== null) return elsewhere;
      kept.rebases.push({ by: tend.caller.who, base });
      return done("rebased", commitIn(by));
    },
    land: async (_tend, by) => {
      const own = worktrees.get(by);
      if (own === undefined)
        return refused("invalid", `${worktreeName(by)} has no worktree`);
      const main = mainTip(own.remote);
      if (lineOf(main).includes(own.head))
        return alreadyAnswer(FAKE_MAIN, own.head);
      if (!lineOf(own.head).includes(main)) return movedAnswer(FAKE_MAIN);
      mains.set(own.remote, own.head);
      return landedAnswer(FAKE_MAIN, own.head);
    },
    fetched: (tend) =>
      fetchedIn(
        worksIn(tend.caller.garden),
        machineOf(tend.caller.garden),
        HOST,
        fetches,
      ),
    worktree: async (tend) => {
      if (tend.caller.who.kind !== "tendy")
        return {
          kind: "none",
          why: `a ${tend.caller.kind} has no worktree of its own`,
        };
      const own = worktrees.get(tend.caller.who.tendy);
      if (own && own.on !== own.branch)
        return {
          kind: "none",
          why: OFF_ITS_BRANCH,
        };
      return own === undefined
        ? {
            kind: "none",
            why: `${worktreeName(tend.caller.who.tendy)} has no worktree`,
          }
        : { kind: "worktree", remote: own.remote, branch: own.branch };
    },
    moveWorktree: async (tend, tendy, to, leaving) => {
      if (tend.caller.kind === "toolkit" && to.kind !== "off")
        return refused("invalid", TOOLKIT_MOVES_OFF);
      if (tend.caller.kind !== "toolkit" && tend.caller.who.kind !== "tendy")
        return refused(
          "invalid",
          `a ${tend.caller.kind} has no worktree of its own; only a Tendy moves its worktree, or the worktree of a Tendy one level below it`,
        );
      const me =
        tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null;
      if (me !== null && tendy !== me && aboveTendy(tendy) !== me)
        return refused(
          "denied",
          `${worktreeName(tendy)} is not you nor a Tendy one level below you: a worktree is moved by its own Tendy or the Tendy one level above it`,
        );
      const target =
        to.kind === "branch" || to.kind === "make"
          ? to.branch
          : (tendy as string as Branch);
      const own = worktrees.get(tendy);
      if (own === undefined)
        return to.kind === "branch" || to.kind === "make"
          ? refused("invalid", `${worktreeName(tendy)} has no worktree`)
          : done("on", target);
      if (to.kind === "off" && own.on !== to.branch)
        return done("off", to.branch);
      if (own.on === null)
        return refused("denied", "The worktree is detached.");
      if (to.kind === "off" && own.branch !== to.branch)
        return done("on", own.branch);
      if (own.changed)
        return refused(
          "invalid",
          `${worktreeName(tendy)}'s worktree has changes that are not committed, so it stays on ${own.branch}: commit them or drop them first`,
        );
      if (target === FAKE_MAIN)
        return refused(
          "denied",
          `${target} is the default branch of ${own.remote}, and a worktree is never moved onto it`,
        );
      const holder = [...worktrees.entries()].find(
        ([other, one]) =>
          other !== tendy &&
          machineOf(other) === machineOf(tendy) &&
          one.remote === own.remote &&
          one.on === target,
      );
      if (holder !== undefined)
        return refused(
          "denied",
          reservedBranchWords(target, `${worktreeName(holder[0])}'s worktree`),
        );
      const conflict = await checkFor(tendy)(
        tendy,
        own.remote,
        target,
        "moves",
        tend.signal,
      );
      if (conflict) return refused("denied", conflict);
      const remoteLines = [
        mainTip(own.remote),
        ...pushedOn(own.remote).values(),
      ].flatMap(lineOf);
      const left = lineOf(own.head).filter(
        (commit) => !remoteLines.includes(commit),
      ).length;
      const switching = to.kind === "branch" && own.branch !== target;
      if (
        left > 0 &&
        ((switching && leaving === "open") ||
          (to.kind === "make" && pushedOn(own.remote).has(target)))
      )
        return refused("denied", strandedOntoWords(own.branch, target, left));
      const head = switching
        ? (pushedOn(own.remote).get(target) ?? mainTip(own.remote))
        : own.head;
      worktrees.set(tendy, { ...own, branch: target, on: target, head });
      kept.moves.push({ by: tend.caller.who, tendy, to: target, leaving });
      return done("on", target);
    },
    moveReading: async (tend, tendy, at) => {
      if (tend.caller.who.kind !== "tendy")
        return refused("invalid", pinnedByWords(tend.caller.kind));
      const moved = getTendy(roster.roster(), tendy);
      if (
        tendy !== tend.caller.who.tendy &&
        aboveTendy(tendy) !== tend.caller.who.tendy
      )
        return refused("denied", notPinnedWords(moved?.name ?? tendy));
      if (moved === null || moved.worktree === null)
        return refused(
          "invalid",
          `${worktreeName(tendy)} reads no checkout of its own, so there is none to put at a commit`,
        );
      const remote = repositoryAt(tendy);
      if (remote === null)
        return refused(
          "invalid",
          `${moved.name}'s garden has no repository, so there is no checkout to put at a commit`,
        );
      if (at.kind === "tip") {
        pins.delete(tendy);
        return done("at", mainTip(remote));
      }
      if (!reachedOn(remote, at.commit))
        return refused(
          "unreachable",
          `${moved.name}'s checkout of ${remote} stays where it was: ${unheldWords(remote, at.commit)}`,
        );
      pins.set(tendy, at);
      return done("at", at.commit);
    },
    readingOf: (tend, tendy) => {
      if (tend.caller.who.kind !== "tendy")
        return { kind: "refused", why: pinnedByWords(tend.caller.kind) };
      const read = getTendy(roster.roster(), tendy);
      if (
        tendy !== tend.caller.who.tendy &&
        aboveTendy(tendy) !== tend.caller.who.tendy
      )
        return { kind: "refused", why: notReadWords(read?.name ?? tendy) };
      return pins.get(tendy) ?? TIP;
    },
    give: async (tend, _by, path, label) => {
      const bytes = await tend.world.files.size(path);
      if (bytes === null)
        return refused(
          "invalid",
          `No file at ${path}: check the path, then give it again.`,
        );
      kept.gives.push({ by: tend.caller.who, path, label });
      return doneAll({
        id: `g-${mint()}`,
        name: path.slice(path.lastIndexOf("/") + 1),
        bytes,
      });
    },
    run: (tend, by, line, asked) => ownCommand(ownActs, tend, by, line, asked),
    keptCommand: (tend, toolkit, kept) =>
      keptCommand(keptActs, tend, toolkit, kept),
    fetch: (tend, by, url) => ownFetch(ownActs, tend, by, url),
    lastWrote: (tendy) => words.lastWrote(tendy),
    computer: {
      allowApp: async (app) => {
        if (!isStanding(roster.roster(), app))
          return refused("gone", `${app.in} has ended or moved`);
        const id = ALLOWED_APPS as SettingId;
        const kept = chosen.get(id);
        const had = decodeWith(allowedApps, kept ?? []);
        if (
          had.kind === "decoded" &&
          !had.value.some((one) => isSameYes(one, app))
        )
          choose(ALLOWED_APPS, [
            ...(Array.isArray(kept) ? kept : []),
            app as unknown as Json,
          ]);
        return done("written", ALLOWED_APPS);
      },
      freeKeyboard: async () => chatAsked(),
      overlayTendy: async (tendy, drawn) => {
        overlayTold.push({ tendy, drawn });
        const stands = overlay?.tendy === tendy ? overlay.stands : null;
        const held = overlayHeld;
        return held === null
          ? stands
          : new Promise((answer) => held.push(() => answer(stands)));
      },
    },
    projectWatches: (tend, toolkit, project, watch, permission) =>
      projectWatches(
        tend,
        toolkits.get(toolkit) ?? null,
        project,
        watch,
        permission,
        (id, field) =>
          field === REPOSITORY ? repositoryAt(id) : choiceAt(id, field),
        (id) => {
          const entry = getTendy(roster.roster(), id);
          return (
            entry !== null &&
            listenerSwitchIn(standsIn(entry)) === "on" &&
            held.holds(entry).toolkits.includes(toolkit)
          );
        },
      ),
    setting: (tend, setting) => {
      const declared = settings.get(setting);
      if (declared === undefined) return null;
      if (setting === REPOSITORY)
        return {
          chosen: repositoryAt(tend.caller.garden),
          default: declared.default,
        };
      const own =
        setting === LISTENERS
          ? listenerSwitchIn(tend.caller.garden)
          : choiceAt(tend.caller.garden, setting);
      if (
        own === null ||
        listOf(declared.control) === null ||
        !Array.isArray(own) ||
        !Array.isArray(declared.default)
      )
        return { chosen: own, default: declared.default };
      return {
        chosen: [...own, ...declared.default],
        default: declared.default,
      };
    },
    items: (_tend, setting) => {
      const declared = settings.get(setting);
      if (declared === undefined)
        throw new Error(`nothing declares the setting ${setting}`);
      const kept = keptAs(declared.older, chosen.get(setting) ?? []);
      const fallen =
        kept.kind === "replaces"
          ? []
          : keptAs(declared.older, declared.default).items;
      const items = (
        values: readonly Json[],
        from: ListItem["from"],
      ): readonly ListItem[] => values.map((value) => ({ value, from }));
      return [
        ...items(kept.items, { kind: "chosen", at: HOME }),
        ...items(fallen, { kind: "default" }),
      ];
    },
    roster: (tend) => seenBy(waitingIn(roster.roster()), tend.caller.who),
    linked: (tend) => linkedMachines(linkedEntries(tend.machine, links, HOST)),
    holds: held.holds,
    startable: (tend) => startableIn(actsFor(tend.caller)),
    opensRole: (tend) => {
      const own =
        tend.caller.kind === "tendy" ? roles.get(tend.caller.role) : undefined;
      return (
        own !== undefined &&
        own.programTools !== "none" &&
        own.skills.some(isOpening)
      );
    },
    covered: (tend) => coveredFor(roster.roster(), tend.caller),
    told: (tendy) => words.told(tendy),
    refused: (tend) => {
      const seen = new Set(
        seenBy(roster.roster(), tend.caller.who).entries.map(
          (entry) => entry.id,
        ),
      );
      return refusals.filter((one) => seen.has(one.tendy));
    },
    supervises: (toolkit) =>
      (toolkits.get(toolkit)?.supervises ?? null) !== null,
    hasTool: (call) => toolAt(call) !== null,
    pressable: (call) => toolAt(call)?.calledBy === "anyone",
    calls: readCalls,
    troubles: () => [...troubles],
    openAsks: () => kept.asks.filter((one) => openAsks.has(one.id)),
    troubleOpen: (_tend, toolkit) =>
      kept.asks.filter(
        (one) =>
          openAsks.has(one.id) && picksRun.get(one.id)?.toolkit === toolkit,
      ),
  };

  const heldPages = (tendy: TendyId): HeldPage[] => {
    const latest = new Map(
      kept.pages
        .filter((one) => one.by.kind === "tendy" && one.by.tendy === tendy)
        .map((one) => [one.page, one.body.kind] as const),
    );
    return [...latest].map(([page, kind]) => ({ page, kind }));
  };

  const threadFor = (by: Hand, id: ThreadId): ThreadToAct =>
    threadToAct(
      kept.threads,
      id,
      by,
      nameOf,
      (tendy) => roster.live(tendy) !== null,
    );

  const regionName = (tendy: TendyId, page: PageId): string => {
    const regions = boardOf(tendy).template.regions;
    return regionNameOf(
      regions,
      regions
        .filter((one) => pagesShown.get(`${tendy}\u0000${one.id}`) === page)
        .map((one) => one.id),
      page,
    );
  };

  const askedHere = (ask: CallId): AskKept | null => {
    const raised = kept.asks.find((one) => one.id === ask);
    return raised === undefined ? null : askKeptOf(raised, openAsks.has(ask));
  };

  const nameOf = (tendy: TendyId): string =>
    getTendy(roster.roster(), tendy)?.name ?? tendy;

  const namingOf = (tendy: TendyId): CardNaming => ({
    page: (page) => regionName(tendy, page),
    region: (region) => titleOf(shownRegions(boardOf(tendy)), region),
    ask: askedHere,
  });

  const commentAs = async (
    by: Hand,
    letter: Letter,
    key: string,
  ): Promise<Answer> => {
    const sent = `${letter.to}\u0000${key}`;
    const first = sends.get(sent);
    if (first !== undefined) return first;
    const refusing = roster.live(letter.to);
    if (refusing !== null) return { kind: "refused", refusal: refusing };
    const wrong = letterRefusal(
      letter,
      {
        pages: heldPages(letter.to),
        regions: shownRegions(boardOf(letter.to)).map((one) =>
          RegionId.spelled(one.id),
        ),
        asks: askedHere,
      },
      entryOf(letter.to).name,
      kept.threads.filter((one) => one.tendy === letter.to).length,
    );
    if (wrong !== null) return refused("invalid", wrong);
    const minted = letter.comments.map((one): Thread => ({
      id: ThreadId.spelled(`th-${mint()}`),
      tendy: letter.to,
      from: by,
      about: one.about,
      body: one.body,
      at: at(),
      replies: [],
      resolved: null,
    }));
    kept.threads.push(...minted);
    kept.mails.push({
      by: { kind: "tend" },
      to: letter.to,
      body: letterWords(minted, namingOf(letter.to), by, nameOf, (thread) =>
        thread.about.kind === "part"
          ? noteSeen(letter.to, thread.about.name)
          : [],
      ),
    });
    const answer = done("sent", minted.length);
    sends.set(sent, answer);
    return answer;
  };

  const tendOf = (tendy: TendyId): Tend => {
    const entry = entryOf(tendy);
    return openTend(
      opening(
        tendyCaller(entry),
        { kind: "caller" },
        tendyStore(entry.id),
        null,
        entry.machine,
      ),
    ).tend;
  };

  const press = (garden: TendyId): Tend => {
    entryOf(garden);
    return openTend(
      opening(
        personCaller(garden),
        { kind: "caller" },
        memStore(NEVER_BROKEN),
        null,
        machineOf(garden),
      ),
    ).tend;
  };

  const drawnIn = (tendy: TendyId, region: RegionId): Drawing =>
    fills.get(`${tendy}\u0000${region}`) ?? null;

  const everyOf = (name: string): readonly number[] =>
    [...toolkits.values()].flatMap((toolkit) =>
      toolkit.publishes
        .filter((one) => sourceName(toolkit.id, one.name) === name)
        .map((one) => one.every),
    );

  const heldFor = (garden: TendyId, source: SourceBinding): HeldRead | null =>
    readings.get(`read:${garden}:${sourceKey(source)}`) ??
    everyone.get(source.name) ??
    null;

  const shownOf = (tendy: TendyId): BoardShown =>
    boardShownOf(boardOf(tendy), catalogueNow(), (sources) =>
      sources.flatMap((source): readonly Reading[] => {
        const held = heldFor(tendy, source);
        return held === null
          ? []
          : everyOf(source.name).map((every) => ({
              source,
              every,
              read: held.read,
            }));
      }),
    );

  const pressOn = async (tendy: TendyId, sent: Sent): Promise<Answer> => {
    const entry = entryOf(tendy);
    const held = heldPress(
      entry.name,
      regionPresses(shownOf(tendy), sent.region, drawnIn(tendy, sent.region)),
      sent,
      inputAt,
    );
    if (held.kind === "refused") return held.answer;
    const pressed: Pressed = {
      label: held.press.label,
      tool: held.press.tool,
      input: held.input,
      region: sent.region,
      drawnBy: held.drawnBy,
      at: at(),
    };
    const answer = await openTend(
      opening(
        personCaller(tendy),
        { kind: "pressed", pressed },
        memStore(NEVER_BROKEN),
        null,
        entry.machine,
      ),
    ).tend.call(held.press.tool, held.input);
    const made: PressKept = { pressed, ended: pressEndedOf(answer) };
    kept.presses.push({ garden: tendy, kept: made });
    words.press(tendy, made);
    return answer;
  };

  const describedOf = (tendy: TendyId): Described =>
    descriptions.get(tendy) ?? NOT_DESCRIBED;

  const gardenShows = (tendy: TendyId): Described => {
    const kept = describedOf(tendy);
    if (kept.kind === "described") return kept;
    const entry = entryOf(tendy);
    const template = templateOf(
      code,
      startedFrom(code, entry.role, startsOf(entry, startsOver(tendy))),
    );
    return template === null
      ? NOT_DESCRIBED
      : { kind: "described", text: template, kit: describer.kit };
  };

  const askStanding = (ask: CallId): AskStanding =>
    openAsks.has(ask) ? "open" : (askEnds.get(ask) ?? "answered");

  const noteObserver =
    (tendy: TendyId) =>
    (fact: NoteFact): NoteObserved => {
      const source = fact.source;
      if (source.kind === "source")
        return {
          kind: "unavailable",
          why: "the test garden reads no sources for notes",
        };
      const asked = kept.asks.find((one) => one.id === source.ask);
      return askObserved(
        asked === undefined
          ? null
          : { from: asked.from, state: askStanding(asked.id) },
        source.ask,
        tendy,
      );
    };

  const noteFactsOn = (tendy: TendyId): NoteFacts => {
    const declared = describer.factsIn(keptText(gardenShows(tendy)));
    return resolvedNoteFacts(
      declared.facts,
      declared.cited,
      authored.get(tendy) ?? {},
      noteObserver(tendy),
    );
  };

  const noteSeen = (tendy: TendyId, name: string): readonly string[] => {
    const note = describer.noteHolding(keptText(gardenShows(tendy)), name);
    return note === null
      ? []
      : factWords(noteFactsOf(noteFactsOn(tendy), note));
  };

  const pressDescribed = async ({
    tendy,
    ...pressing
  }: GardenPress): Promise<Answer> => {
    const found = pressFoundIn(
      describer,
      entryOf(tendy).name,
      gardenShows(tendy),
      pressing,
    );
    if (found.kind === "refused") return found.answer;
    kept.mails.push({ by: { kind: "tend" }, to: tendy, body: found.words });
    return done("told", tendy);
  };

  const tellOn = async (
    tendy: TendyId,
    region: RegionId,
    words: string,
  ): Promise<Answer> => {
    const entry = entryOf(tendy);
    const page = tellers.get(`${tendy}\u0000${region}`) ?? null;
    if (page === null)
      return refused(
        "denied",
        `${region} on ${entry.name}'s board holds no page drawn to send it words, so nothing was sent`,
      );
    const over = pageToldRefusal(words);
    if (over !== null) return refused("invalid", over);
    if (toldAt.get(`${tendy}\u0000${region}`) === entry.turns)
      return refused("denied", tellWaitsWords(entry.name, region));
    toldAt.set(`${tendy}\u0000${region}`, entry.turns);
    kept.mails.push({ by: { kind: "tend" }, to: tendy, body: words });
    return done("mailed", tendy);
  };

  const listenerUnit = (
    key: string,
    from: number,
    listener: Listener,
    on: Opening,
  ): Unit => ({
    kind: "listener",
    key,
    since: from,
    every: listener.every,
    listener: listener.id,
    opening: on,
    when: (tend) => listener.when(tend),
    then: (tend, seen) => listener.then(tend, seen),
  });

  const isolated = async (
    source: string,
    tend: Tend,
    args: readonly Json[],
  ): Promise<Json> => {
    const ran = await isolate.run(source, tend, args, TOOL_DEADLINE_MS);
    if (ran.kind === "refused") throw new Error(ran.refusal.why);
    return ran.value;
  };

  const sourceUnit = (key: string, source: Listened): Unit | null => {
    const entry = getTendy(roster.roster(), source.by);
    if (entry === null) return null;
    const { id, every, when, then } = source.listener;
    const on = opening(
      tendyCaller(entry),
      { kind: "written", listener: id },
      tendyStore(entry.id),
      null,
      entry.machine,
    );
    return {
      kind: "listener",
      key: `source:${key}`,
      since: since.get(`source:${key}`) ?? now(),
      every,
      listener: id,
      opening: on,
      when: (tend) => isolated(when, tend, []),
      then: async (tend, seen) => {
        await isolated(then, tend, [seen as Json]);
        return { kind: "settled" };
      },
    };
  };

  const units = whileDefined((): readonly Unit[] => {
    const entries = roster.roster().entries;
    const ofToolkits = [...toolkits.values()].flatMap((toolkit) =>
      toolkit.publishes
        .filter((one) => one.readsFor.kind === "everyone")
        .map((one): Unit => ({
          kind: "publish",
          key: `publish:${toolkit.id}:${one.name}`,
          since: FAKE_START,
          every: one.every,
          name: sourceName(toolkit.id, one.name),
          shape: one.shape,
          opening: toolkitOpening(HOME, toolkit.id, machineOf(HOME)),
          read: (tend) => one.read(tend, {}),
        })),
    );
    const catalogue = catalogueNow();
    const ofReadings = entries.flatMap((entry) =>
      readsOf(boardOf(entry.id), catalogue).flatMap((source) =>
        [...toolkits.values()].flatMap((toolkit) =>
          toolkit.publishes
            .filter(
              (one) =>
                one.readsFor.kind === "garden" &&
                sourceName(toolkit.id, one.name) === source.name,
            )
            .map((one): Unit => ({
              kind: "reading",
              key: `read:${entry.id}:${sourceKey(source)}`,
              since: FAKE_START,
              every: one.every,
              name: source.name,
              shape: one.shape,
              opening: toolkitOpening(entry.id, toolkit.id, entry.machine),
              read: (tend) => one.read(tend, source.params),
            })),
        ),
      ),
    );
    const ofWearers = entries.flatMap((entry) =>
      (roles.get(entry.role)?.listens ?? []).map((listener) =>
        listenerUnit(
          `role:${entry.id}:${listener.id}`,
          since.get(`tendy:${entry.id}`) ?? FAKE_START,
          listener,
          opening(
            tendyCaller(entry),
            { kind: "listener", listener: listener.id, toolkit: null },
            tendyStore(entry.id),
            null,
            entry.machine,
          ),
        ),
      ),
    );
    const ofPicked = entries.flatMap((entry) =>
      held.holds(entry).listens.map((one) =>
        listenerUnit(
          `tool:${entry.id}:${one.toolkit}:${one.listener.id}`,
          since.get(`tendy:${entry.id}`) ?? FAKE_START,
          one.listener,
          openingIn(
            one.toolkit,
            tendyCaller(entry),
            {
              kind: "listener",
              listener: one.listener.id,
              toolkit: one.toolkit,
            },
            entry.machine,
          ),
        ),
      ),
    );
    const ofSources = [...sources].flatMap(([key, source]) => {
      const unit = sourceUnit(key, source);
      return unit === null ? [] : [unit];
    });
    return [
      ...ofToolkits,
      ...ofReadings,
      ...ofWearers,
      ...ofPicked,
      ...ofSources,
    ];
  });

  const heldOf = (unit: Unit): HeldRead | null => {
    if (unit.kind === "publish") return everyone.get(unit.name) ?? null;
    if (unit.kind === "reading") return readings.get(unit.key) ?? null;
    return null;
  };

  const dueAt = (unit: Unit): number => {
    const last = lastLook.get(unit.key) ?? unit.since;
    if (unit.kind === "listener") return last + unit.every;
    return Math.min(
      soon.get(unit.key) ?? Infinity,
      nextReadAt(heldOf(unit), unit.every, last),
    );
  };

  const sharingOf = (unit: ListUnit): number => {
    if (unit.shape === KNOWN_BY) return 1;
    const catalogue = catalogueNow();
    const shown = roster
      .roster()
      .entries.flatMap((entry) => readsOf(boardOf(entry.id), catalogue))
      .filter((one) => one.name === unit.name).length;
    return unit.kind === "publish" ? Math.min(1, shown) : shown;
  };

  const readSoon = (unit: ListUnit): void => {
    const at = changedReadAt(heldOf(unit), dueAt(unit), now(), sharingOf(unit));
    if (at !== null) soon.set(unit.key, at);
  };

  const readUnit = async (unit: ListUnit) => {
    const { opening: on } = unit;
    const listRead = lists.begin(
      unit,
      toolkitScope(on.toolkit, on.machine),
      on,
    );
    soon.delete(unit.key);
    const outcome = await readSource(fake.clock, listRead.opening, unit.read);
    return { outcome, listRead };
  };

  const againFor = async (
    garden: TendyId,
    source: string,
    params: Params,
  ): Promise<AgainAnswer> => {
    await showing();
    const binding = { name: source, params };
    const catalogue = catalogueNow();
    const shown = readsOf(boardOf(garden), catalogue).some(
      (one) => sourceKey(one) === sourceKey(binding),
    );
    const unit = units().find(
      (one) =>
        (one.kind === "reading" &&
          one.key === `read:${garden}:${sourceKey(binding)}`) ||
        (one.kind === "publish" && one.name === source),
    );
    if (!shown || unit === undefined)
      return notShownWords(binding, entryOf(garden).name);
    const may = mayReadAgain(heldOf(unit), now());
    if (may.kind !== "read") return may;
    lastLook.set(unit.key, ticks());
    await lookAt(unit);
    return may;
  };

  const lookAt = async (unit: Unit): Promise<Looked | null> => {
    if (unit.kind === "publish") {
      const { outcome, listRead } = await readUnit(unit);
      everyone.set(
        unit.name,
        heldAfter(everyone.get(unit.name) ?? null, outcome, now()),
      );
      if (listRead.landed() === "outdated") readSoon(unit);
      return null;
    }
    if (unit.kind === "reading") {
      const showing = showings.get(unit.key);
      if (showing === undefined || inFlight.has(showing)) return null;
      const landing = readUnit(unit).then(({ outcome, listRead }) => {
        inFlight.delete(showing);
        if (showings.get(unit.key) !== showing) return;
        readings.set(
          unit.key,
          heldAfter(readings.get(unit.key) ?? null, outcome, now()),
        );
        if (listRead.landed() === "outdated") readSoon(unit);
      });
      inFlight.set(showing, landing);
      await settledSoon(landing);
      return null;
    }
    const by = unit.opening.caller.who;
    if (
      running.has(unit.key) ||
      listenerSwitchIn(unit.opening.caller.garden) !== "on"
    )
      return { listener: unit.listener, for: by, seen: "skipped" };
    const look = await runWhen(unit.opening, unit.when);
    const lookedAt = at();
    if (look.kind === "nothing") {
      looking(unit.key, { answered: "nothing", at: lookedAt });
      return { listener: unit.listener, for: by, seen: "nothing" };
    }
    if (look.kind === "crashed") {
      looking(unit.key, {
        answered: "threw",
        at: lookedAt,
        error: `crashed while it looked: ${look.words}`,
      });
      acts.push({
        listener: unit.listener,
        for: by,
        outcome: { kind: "crashed", words: look.words },
      });
      return { listener: unit.listener, for: by, seen: "crashed" };
    }
    looking(unit.key, { answered: "fired", at: lookedAt, thenRan: lookedAt });
    const acting = runThen(unit.opening, (tend) =>
      unit.then(tend, look.seen),
    ).then((outcome) => {
      lookEnded(unit.key, outcome);
      acts.push({ listener: unit.listener, for: by, outcome });
      running.delete(unit.key);
    });
    running.set(unit.key, acting);
    await settledSoon(acting);
    return { listener: unit.listener, for: by, seen: "acting" };
  };

  const showing = async (): Promise<void> => {
    const reads = new Map(
      units().flatMap((unit) =>
        unit.kind === "reading" ? [[unit.key, unit] as const] : [],
      ),
    );
    const unshown = [...showings.keys()].filter((key) => !reads.has(key));
    unshown.forEach((key) => {
      showings.delete(key);
      readings.delete(key);
      lists.forget(key);
      soon.delete(key);
      lastLook.delete(key);
    });
    const fresh = [...reads.values()].filter((unit) => !showings.has(unit.key));
    fresh.forEach((unit) => {
      showings.set(unit.key, {});
      lastLook.set(unit.key, ticks());
    });
    await Promise.all(fresh.map(lookAt));
  };

  const settle = async (): Promise<void> => {
    await showing();
    await Promise.all([...inFlight.values()].map(settledSoon));
  };

  const advance = async (ms: number): Promise<readonly Looked[]> => {
    const target = ticks() + ms;
    const looked: Looked[] = [];
    await showing();
    let due = units().filter((unit) => dueAt(unit) <= target);
    while (due.length > 0) {
      const next = Math.min(...due.map(dueAt));
      await Promise.all([...running.values()].map(settledSoon));
      fake.clock.advance(next - ticks());
      for (const unit of due.filter((one) => dueAt(one) === next)) {
        const from =
          soon.get(unit.key) === next
            ? (lastLook.get(unit.key) ?? unit.since)
            : next;
        const missed = Math.floor((ticks() - from) / unit.every);
        lastLook.set(unit.key, from + missed * unit.every);
        const seen = await lookAt(unit);
        if (seen !== null) looked.push(seen);
      }
      await showing();
      due = units().filter((unit) => dueAt(unit) <= target);
    }
    fake.clock.advance(target - ticks());
    await settle();
    return looked;
  };

  const acted = async (): Promise<readonly Acted[]> => {
    while (running.size > 0) await Promise.all(running.values());
    return structuredClone(acts);
  };

  const ownLabels = (ask: CallId): readonly string[] => {
    const found = kept.asks.find((raised) => raised.id === ask);
    const questions = found === undefined ? [] : questionsOf(found);
    return questions.length === 1
      ? questions[0]!.options.map((one) => one.label)
      : [];
  };

  const dropped = (ask: CallId): void => {
    openAsks.delete(ask);
    picksRun.delete(ask);
  };
  roster.watch((now) => {
    for (const [ask, { toolkit, call, raisedFor, tendies }] of whomFor) {
      if (!openAsks.has(ask) || answering.has(ask)) continue;
      if (
        getTendy(now, raisedFor) !== null &&
        tendies.every(([one, on]) => getTendy(now, one)?.machine === on)
      )
        continue;
      dropped(ask);
      whomFor.delete(ask);
      void runTool(
        toolkitOpening(HOME, toolkit, machineOf(HOME)),
        call.tool as CallName,
        toolkits.get(toolkit)!.tools[call.tool.split(".")[1]!]!,
        call.input,
      );
    }
  }, new AbortController().signal);
  const dismiss = async (ask: CallId): Promise<void> => {
    const raised = kept.asks.find((one) => one.id === ask);
    const left = raised === undefined ? null : leftOptionOf(raised);
    if (left === null) dropped(ask);
    else await answer(ask, left.label);
  };

  const answer = async (ask: CallId, label: string): Promise<Answer> => {
    if (!openAsks.has(ask))
      return refused(
        { kind: "unknown", closest: closest(ask, openAsks.keys()) },
        `no ask ${ask} is open`,
      );
    const labels = ownLabels(ask);
    if (!labels.includes(label))
      return refused(
        "invalid",
        `${ask} offers ${labels.join(", ")}, not ${label}`,
      );
    if (answering.has(ask)) return refused("invalid", ANSWER_UNDER_WAY);
    answering.add(ask);
    const acted = await pickRan(ask, label).finally(() =>
      answering.delete(ask),
    );
    if (acted !== null && acted.kind === "refused") return acted;
    openAsks.delete(ask);
    picksRun.delete(ask);
    const raised = kept.asks.find((one) => one.id === ask);
    const region = raised === undefined ? null : arguedPage(raised);
    if (raised !== undefined)
      words.say(raised.from, {
        line: label,
        answered: null,
        at: at(),
        how: {
          kind: "answered",
          from: "here",
          ask,
          context: raised.context,
          question: questionsOf(raised)[0]!.question,
          options: questionsOf(raised)[0]!.options.map((one) => ({
            label: one.label,
            consequence: one.consequence,
          })),
          picked: [label],
          words: "",
          page: region === null ? { kind: "none" } : { kind: "unkept", region },
        },
      });
    return done("answered", ask);
  };

  const clones = new Set<string>();
  const links = new Map<string, Linked>();
  const keepChoice = (
    choices: Map<SettingId, Json>,
    setting: string,
    value: Json,
  ): void => {
    const declared = settings.get(setting as SettingId);
    if (declared === undefined)
      throw new Error(`nothing declares the setting ${setting}`);
    if (value === null) {
      choices.delete(setting as SettingId);
      return;
    }
    const unwritable =
      keptAs(declared.older, value).kind === "replaces"
        ? null
        : kindRefusal(declared.control, value);
    if (unwritable !== null)
      throw new Error(
        `the setting ${setting} is edited with a ${declared.control.kind} field, which cannot write ${JSON.stringify(value)}: ${unwritable}`,
      );
    choices.set(setting as SettingId, value);
  };
  const choose = (setting: string, value: Json) =>
    keepChoice(chosen, setting, value);

  const presses: WordSources["presses"] = new Set();
  const wordSources = (garden: TendyId): WordSources => ({
    presses,
    timers: fake.clock,
    toolkits: () => [...toolkits.values()],
    hand: (toolkit) => toolkitOpening(garden, toolkit, machineOf(garden)),
    report: (what, error) => {
      throw new Error(`${what}: ${String(error)}`);
    },
  });

  return {
    home: HOME,
    clock: fake.clock,
    world: fake,
    roster,
    words,
    isolate,
    wear: (role) => {
      const worn = roleOf(role);
      if (worn.id === GARDENER)
        throw new Error(
          "exactly one Tendy is the Gardener, and the garden planted it",
        );
      return tendOf(plant(worn.id, HOME, null, "all", null, null));
    },
    worktree: (tendy, remote, checkedOut = tendy) => {
      worktrees.set(tendy, {
        remote,
        branch: tendy as string as Branch,
        on: checkedOut,
        changed: false,
        head: mainTip(remote),
      });
    },
    commitIn,
    moveMain: (remote) => {
      const tip = commitOn(mainTip(remote));
      mains.set(remote, tip);
      return tip;
    },
    mainOf: (remote) => mains.get(remote) ?? null,
    offer: (remote) => {
      const on = offeredOn(remote);
      const commit = commitOn(mainTip(remote));
      const ref = `refs/pull/${on.size + 1}/head` as RefName;
      on.set(ref, commit);
      return { commit, ref };
    },
    has: (remote, commit) => {
      hadOn.set(remote, [...(hadOn.get(remote) ?? []), commit]);
    },
    standsAt: (tendy) => {
      const remote =
        getTendy(roster.roster(), tendy)?.worktree === null
          ? null
          : repositoryAt(tendy);
      const pin = pins.get(tendy);
      return remote === null
        ? null
        : pin?.kind === "commit"
          ? pin.commit
          : mainTip(remote);
    },
    worktreeChanged: (tendy) => {
      const own = worktrees.get(tendy);
      if (own === undefined)
        throw new Error(`${tendy} has no worktree to change`);
      worktrees.set(tendy, { ...own, changed: true });
    },
    tendOf,
    own,
    press,
    pressOn,
    tellOn,
    described: gardenShows,
    pressDescribed,
    board: boardOf,
    filled: (tendy) =>
      [...fills.keys()].flatMap((key) =>
        key.startsWith(`${tendy}\u0000`)
          ? [RegionId.spelled(key.slice(tendy.length + 1))]
          : [],
      ),
    erase: (tendy, card) => erasedBy(tendy, card, { kind: "person" }),
    place: placedOn,
    folder: (yours) => {
      codeHere.now = { ...codeHere.now, yours };
    },
    chat: (asked) => {
      chatAsked = asked;
    },
    lock: (tendy) => {
      const changed = locked(boardOf(tendy), catalogueNow());
      if (changed.kind === "refused")
        return refused("invalid", changed.reasons.join(" "));
      boards.set(tendy, changed.board);
      return done("locked", tendy);
    },
    drop: (tendy, proposal) => {
      const changed = withoutProposal(boardOf(tendy), proposal, {
        kind: "person",
      });
      if (changed.kind === "refused")
        return refused("invalid", changed.reasons.join(" "));
      boards.set(tendy, changed.board);
      return done("dropped", proposal);
    },
    proposedName: (tendy) => proposals.get(tendy) ?? null,
    standing: (tendy) => standings.get(tendy) ?? NO_STANDING,
    advance,
    settle,
    acted,
    answer,
    dismiss,
    dropped,
    comment: (letter: Letter, key: string) =>
      commentAs({ kind: "person" }, letter, key),
    published: (name) => {
      const held = everyone.get(name)?.read ?? null;
      return held === null || held.kind === "failed" ? null : held.value;
    },
    reading: (garden, source, params) => {
      const key = `read:${garden}:${sourceKey({ name: source, params })}`;
      if (units().some((unit) => unit.key === key))
        return readings.get(key)?.read ?? null;
      return everyone.get(source)?.read ?? null;
    },
    liveWords: (garden, texts) => findWords(wordSources(garden), texts),
    wordDetail: async (garden, said) =>
      (await detailOfWord(wordSources(garden), said))?.detail ?? null,
    pressWord: (garden, said, label, body) =>
      pressChoice(
        wordSources(garden),
        { garden, said },
        body,
        (_, action) => action.label === label,
        async (toolkit, call, by) => {
          const entry = by === null ? null : getTendy(roster.roster(), by);
          if (by !== null && entry === null)
            return refused("gone", `${by} is not on the roster`);
          const madeBy: MadeBy = {
            kind: "offered",
            toolkit,
            by: garden,
            words: "",
          };
          const tend = openTend(
            entry === null
              ? opening(
                  personCaller(garden),
                  madeBy,
                  memStore(NEVER_BROKEN),
                  null,
                  machineOf(garden),
                )
              : opening(
                  tendyCaller(entry),
                  madeBy,
                  tendyStore(entry.id),
                  null,
                  entry.machine,
                ),
          ).tend;
          return tend.call(call.tool, call.input);
        },
      ),
    again: againFor,
    sources: toolSources,
    choose,
    chooseIn: (garden, id, value) => {
      const choices = chosenIn.get(garden) ?? new Map<SettingId, Json>();
      keepChoice(choices, id, value);
      chosenIn.set(garden, choices);
    },
    settingNow: (id) => chosen.get(id as SettingId) ?? null,
    clone: (remote) => void clones.add(remote),
    link: (machine, linked) => void links.set(machine, linked),
    setListeners: (garden, value) => {
      switches.set(garden, value);
    },
    write: (field, value) => {
      const declared = settings.get(field.id);
      if (declared === undefined)
        throw new Error(`nothing declares the setting ${field.id}`);
      const unwritable = kindRefusal(field.control, value);
      if (unwritable !== null)
        throw new Error(
          `the field on ${field.id} at ${JSON.stringify(field.path)} is a ${field.control.kind} field, which cannot write ${JSON.stringify(value)}: ${unwritable}`,
        );
      const written = writeAt(
        chosen.get(field.id) ?? declared.default,
        field.path,
        value,
      );
      if (written === null)
        throw new Error(
          `the setting ${field.id} holds no place ${JSON.stringify(field.path)}`,
        );
      const refusal = declared.refuses(written);
      if (refusal !== null)
        throw new Error(cannotTake(field.id, declared, refusal));
      choose(field.id, written);
    },
    leave: async (tendy, by) => {
      const left = getTendy(roster.roster(), tendy);
      if (left === null) return;
      const helpers = helpersEnded(
        tendy,
        `${left.name}, which it stands under, ended`,
      );
      archiveNow(tendy, "it left", by);
      roster.remove(tendy);
      forget(tendy);
      await hearEnded(
        [...helpers, { tendy, by }],
        standsIn(left),
        left.machine,
      );
    },
    endTurn: (tendy) => {
      const entry = entryOf(tendy);
      roster.put({ ...entry, turns: entry.turns + 1, state: { kind: "idle" } });
    },
    restart: () => {
      fake.files.dropLocks();
      refusals.length = 0;
      running.clear();
    },
    built: (from) => {
      daemonBuilt.from = from;
    },
    breakOnce: (what, after) => {
      if (typeof what !== "string" && !toolkits.has(what.keep as ToolkitId))
        throw new Error(
          `the garden holds no toolkit ${what.keep} whose store could break`,
        );
      broken.set(breakKey(what), after);
    },
    swap: (declaration) => {
      if (declaration.kind === "toolkit") {
        if (!toolkits.has(declaration.toolkit.id))
          throw new Error(
            `the garden holds no toolkit ${declaration.toolkit.id} to swap`,
          );
        toolkits.set(declaration.toolkit.id, declaration.toolkit);
      }
      if (declaration.kind === "role") {
        if (!roles.has(declaration.role.id))
          throw new Error(
            `the garden holds no role ${declaration.role.id} to swap`,
          );
        roles.set(declaration.role.id, declaration.role);
      }
      settings = declaredSettings();
    },
    unload: (role) => {
      if (!roles.delete(role as RoleId))
        throw new Error(`the garden holds no role ${role} to unload`);
      settings = declaredSettings();
    },
    record: () => structuredClone(kept),
    promised: (tendy) => promises.get(tendy) ?? [],
    owed: (tendy) =>
      [...obligations.keys()]
        .filter((one) => one.startsWith(`${tendy} `))
        .map((one) => one.slice(tendy.length + 1)),
    trouble: (group) => {
      troubles.push(group);
    },
    keys: async (toolkit) =>
      [
        ...new Set(
          (
            await Promise.all(
              [...stores]
                .filter(
                  ([scope]) =>
                    scope.startsWith("tool:") && scope.endsWith(`:${toolkit}`),
                )
                .map(([, store]) => store.keys()),
            )
          ).flat(),
        ),
      ].sort(),
    ...book,
    holds: held.holds,
    starting: held.starting,
    everyRoleReads: held.everyRoleReads,
    calledBy: held.calledBy,
    heldWhenLimited: held.heldWhenLimited,
    proxying: (real) => {
      proxied = real;
    },
    overlayShows: (shows) => {
      overlay = shows;
    },
    overlayWaits: () => {
      overlayHeld = [];
      return () => {
        for (const answer of overlayHeld?.splice(0) ?? []) answer();
        overlayHeld = null;
      };
    },
    overlayTold: () => [...overlayTold],
    carry: carryNow,
    startFrom: startFromNow,
  };
};
