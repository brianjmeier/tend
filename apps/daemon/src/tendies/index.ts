import {
  SETTINGS_TOPICS,
  atRest,
  shaped,
  sameHand,
  sameJson,
  TEND_HAND,
  factsOf,
  PERSON,
  at as atCodec,
  type Above,
  type AboveAt,
  type FoundWords,
  closest,
  DIALING_MACHINE,
  placeWordsOf,
  type NoteFacts,
  type Reading,
  boardShownOf,
  type BoardShown,
  type ComponentId,
  type GardenBoard,
  type SourceBinding,
  lockedBoard,
  decodeWith,
  deletion as deletionCodec,
  flag,
  GARDENER,
  moveRefusal,
  replantRefusal,
  SNOOZED_BOARD,
  NOT_KEPT,
  type KeptGarden,
  type KeptPlace,
  type After,
  orderedAfter,
  orderRefusal,
  type Ordering,
  type Placed as InOrder,
  type Seat,
  hand,
  markOf,
  NO_STANDING,
  standing,
  standingRefusal,
  standingShown,
  tidiedStanding,
  droppedSince,
  filledSince,
  isRecord,
  type Standing,
  nameRefusal,
  tidiedName,
  list,
  ModelId,
  kindFilledSince,
  nullable,
  ProgramName,
  ResultId,
  RoleId,
  ToolkitId,
  struct,
  TendyId,
  tendyReach,
  tendyResult,
  text,
  union,
  whole,
  type Moving,
  type Answer,
  type Pressed,
  type PressKept,
  type ArchivedLine,
  type CallId,
  whenWords,
  type At,
  type Decoder,
  type Deletion,
  type Hand,
  type Json,
  type NameHolder,
  type PinnedOn,
  type Until,
  type Pinning,
  type Refusal,
  type Renaming,
  type RoleTaking,
  type RunsOn,
  type KeptFile,
  type Leaves,
  type SaidFrom,
  type SayId,
  type Pointed,
  type Saying,
  type SayOf,
  type TakenBack,
  type SettingId,
  REPOSITORY,
  type Stopping,
  type TendyHolds,
  type TendyHosting,
  type KeptProgram,
  type LadderStep,
  type TendyLine,
  type TendyReach,
  type TendyResult,
  type StartWorks,
  type Tells,
  type TendyStart,
  type PersonStart,
  type Revival,
  type WorkState,
  type AwayTo,
  type HomeAway,
  type NewHome,
  andJoined,
  orJoined,
  A_FREE_TURN,
  TO_BEGIN,
  type Seen,
  ABOUT_NOTHING,
  spokenWords,
  decodedOr,
  isOnTheRemote,
  cutStanding,
  refPlaceWords,
  THIS_MACHINE,
} from "../../../../packages/protocol/src/index";
import type { KnownByOf } from "./known-by";
import {
  CredentialName,
  sameProvider,
  routePick,
  Effort,
  resumeToken,
  type Credential,
  type Route,
  type TurnLimits,
} from "../../../../packages/programs/src/index";
import {
  done,
  doneAll,
  queued,
  refusal,
  refused,
} from "../../../../packages/tend/src/answers";
import { chooserRefusal } from "../../../../packages/tend/src/repository";
import {
  noRoleWords,
  startableOf,
  type Role,
  type RoleOffered,
} from "../../../../packages/tend/src/role";
import { helperStartWords } from "../../../../packages/tend/src/helpers";
import { startersOf } from "../../../../packages/tend/src/toolkit";
import type { ListenerId } from "../../../../packages/tend/src/ids";
import {
  programToolsOf,
  type Forking,
  type Held as Worn,
  type Holding,
} from "../../../../packages/tend/src/holding";
import { pressedIn, pressedWith } from "./pressed";
import {
  startedBoardShared,
  startedFrom,
  startsOf,
  templateOf,
  type KeptStart,
} from "../../../../packages/tend/src/starts";
import {
  tendiesNamed,
  tendyAbove,
  type ArchivedEntry,
  type MadeBy,
  type Roster,
  type RosterEntry,
  type Telling,
} from "../../../../packages/tend/src/ports";
import {
  tendyDrawer,
  type SettingValue,
} from "../../../../packages/tend/src/tend";
import type {
  BranchFrom,
  Remote,
  Worktree,
  RepoFault,
} from "../../../../packages/repo/src/index";
import type { Data, Tendy } from "../../../../packages/view/src/index";
import type { Cut, Revived } from "../boot/revive";
import { lookedUp, orUnread, type LookedThrough } from "../turns/look-up";
import { shownBoardOr, type Place as BoardPlace } from "../boards/index";
import {
  nowAt,
  parseBranch,
  parseRefName,
  sleep,
  within,
  stampOf,
  thrownWords,
  TIP,
  type Branch,
  type CommitId,
  type MachineId,
  type ReadingAt,
  type RefName,
  type World,
} from "../../../../packages/world/src/index";
import {
  accountOf,
  type Asker,
  type Chosen,
  type Models,
  type Spawn,
} from "../models/index";
import {
  heldByAll,
  jobsHeld,
  loadedCatalogue,
  type Registry,
} from "../registry/index";
import {
  opensRole,
  type History,
  type Launched,
  type Launching,
  type RunRecord,
  type Runs,
} from "../runs/index";
import type { ProjectAnswers } from "../project-settings/index";
import { answerNeeded } from "../project-settings/card";
import {
  cannotCarryWords,
  cannotForkWords,
  deletedWords,
  forkedFromIn,
  forkedFromKey,
  forkedWords,
  openAgainWords,
  forkIn,
  forkKey,
  unreadableWords,
  type ForkedFrom,
  freshFailedWords,
  freshWords,
  movedWords,
  otherProgramWords,
  STARTER_ENDED,
  STARTER_UNNAMED,
  turnToEnd,
  unbegunWords,
} from "./forks";
import {
  forkWaitingWords,
  notADraftWords,
  nothingToGoOnWords,
  preparerRefusal,
} from "../../../../packages/tend/src/starting";
import { partKey } from "../runtime/stores";
import type { Report } from "../scope/task";
import type { Entry } from "../diagnostics/index";
import {
  directKeysUnder,
  directKeysUnderIfIndexed,
  parsePartKey,
  sectionVersion,
  type Claim,
  type Doc,
  type PartKey,
  type Writer,
} from "../state/index";
import { RevisedMap, RevisedSet, revision } from "./revised";
import {
  CONTINUE_WORDS,
  limitsRefusal,
  ranOn,
  recoveryRefusal,
  type RouteNames,
  UNSETTLED_COMPACT,
  UNSETTLED_CONTINUE,
  type Conversation,
  type Conversations,
  type Delivered,
  type Delivery,
  type HeldWhy,
  type Offers,
  type Stopped,
} from "../turns/index";
import {
  changesWords,
  faultWords,
  givenOf,
  type Fate,
  type GaveUp,
  type GivenUp,
  type Reading as FolderRead,
  type Wanted,
  type Worktrees,
} from "../worktrees/index";
import { nameOf, PLANT_NAMES } from "./names";
import {
  BACKYARD,
  BACKYARD_NAME,
  backyardIn,
  earlierOf,
  placeBack,
  placeWithout,
  snoozesIn,
  snoozesPart,
  SNOOZES,
  WOKEN,
  wokenIn,
  wokenPart,
  type Grounds,
  type Replanted,
  type Snoozed,
  type Snoozes,
  type Awoke,
  type WakeTold,
  type WokenBy,
} from "./snoozes";
import {
  intoKeptWords,
  jobGoneClosedWords,
  jobGoneWords,
  keeperHoldsWords,
  keptGardenIn,
  keptStaysWords,
  SETTINGS_GARDENS,
  SETTINGS_NAME,
  SETTINGS_ROLE,
  settingsGardensIn,
  settingsGardensPart,
  TEND_GIVES_WORDS,
  TEND_PLANTS,
  UNPLANTED_WORDS,
  unreadKeptWords,
  type SettingsGardens,
} from "./kept";
import { HOME_INSTALL } from "./home-install";
import type { Descriptions, OpeningBoard } from "../descriptions/index";
import {
  begunCardWords,
  cardsAreTheBriefWords,
  cardsGoneWords,
  cardsHeldWords,
  draftIn,
  draftKey,
  draftPart,
  draftWords,
  stillDraftWords,
} from "./drafts";
import { givenFolderIn, folderPart } from "./folder";
import {
  couldNotBeginWords,
  notReadyWords,
  PREPARED_AGAIN_MS,
  personsCouldNotBeginWords,
  PREPARING_AFTER_MS,
  preparingIn,
  preparingKey,
  preparingPart,
  preparingWords,
  repositoryReady,
} from "./preparing";
import {
  folderPlace,
  givenPlace,
  placeOf,
  type HeldRepositories,
  type Place,
  type Placing,
  type Reader,
} from "./place";
import { KEPT_AUTOMATIONS } from "../settings/kept-automations";
import { KEPT_TOOLKITS } from "../settings/kept-toolkits";
import { withoutKeptBoards } from "../boards/lease-lists";
import { gardenHeldIn } from "../stored/held-leases";
import { gardenPart, HOME_PART, homeSettingsOn } from "../settings/index";
import type { FirstHome } from "../settings/first-home";
import { inFlight, serially, singleFlight } from "../scope/serial";
import { readsIn, readsKey, readsPart } from "./reads";
import {
  finishedOf,
  finishingIn,
  stallTold,
  owedWords,
  finishingKey,
  finishingPart,
  firstRound,
  isOver,
  promiseHolder,
  roundAhead,
  type Finishing,
  type PromiseHolder,
} from "./finishing";
import { restsOn, restState, type Approving, type RestsOf } from "./rests";

import {
  highest,
  RESTING,
  saidOf,
  stepHome,
  type About,
  type HomeEvent,
  type HomeHere,
  type HomeRefusal,
  type Homes,
  type Mark,
  type Said as HomeSaid,
  type Stamp,
  type Stepped,
} from "./home-rule";

type Spoken =
  | Saying
  | (Saying & { readonly shared: true })
  | (Saying & { readonly seen: Seen })
  | (Saying & { readonly spokenAt: Seen });

export type { HomeRefusal } from "./home-rule";

export type DraftStart = Pick<TendyStart, "name" | "role" | "parent">;

export type BriefFrom = {
  readonly by: Hand;
  readonly pressed: Pressed | null;
  readonly from: SaidFrom;
};

export type Opening = (doc: Doc, tendy: TendyId) => OpeningBoard;

export type TendiesOptions = {
  readonly cards: Descriptions["cards"];
  readonly world: Pick<World, "clock" | "ids">;
  readonly machine: MachineId;
  readonly writer: Writer;
  readonly own: Writer;
  readonly registry: () => Registry;
  readonly models: Pick<
    Models,
    | "resolveSpawn"
    | "providerStart"
    | "initialChoice"
    | "startSpawn"
    | "pin"
    | "forTurn"
    | "unpin"
    | "layOver"
    | "takeOff"
    | "pinned"
    | "pinnable"
    | "pickRefusal"
    | "limit"
    | "steps"
    | "startedAnew"
    | "signedOut"
  >;
  readonly repinned: (tendy: TendyId, restoreModel?: boolean) => void;
  readonly watchProviders: (tendy: TendyId) => void;
  readonly hasProgramIssue?: (tendy: TendyId) => boolean;
  /** Whose start waits for the person's answer about a project's own settings. */
  readonly projects: Pick<ProjectAnswers, "waitsFor" | "answered" | "wentOn">;
  readonly runs: Pick<
    Runs,
    | "launch"
    | "end"
    | "live"
    | "launching"
    | "programs"
    | "over"
    | "all"
    | "forks"
    | "accepting"
  >;
  readonly conversations: Pick<
    Conversations,
    | "of"
    | "resume"
    | "said"
    | "events"
    | "pages"
    | "edge"
    | "readEdges"
    | "stopPending"
    | "marked"
    | "wordsWaiting"
    | "whileReleased"
    | "forgetScreen"
    | "fyi"
    | "keepWords"
    | "note"
    | "startedOver"
    | "goBack"
    | "broughtBack"
    | "notify"
    | "forget"
    | "facts"
    | "widgets"
    | "usage"
  >;
  readonly forget: (tendy: TendyId) => Promise<void>;
  readonly childEnded: (starter: TendyId) => void;
  readonly elsewhere: () => readonly RosterEntry[];
  readonly rootElsewhere: () => Pick<TendyLine, "id" | "machine"> | null;
  readonly backyardsElsewhere: () => readonly TendyId[];
  readonly endedElsewhere: (tendy: TendyId) => string | null;
  readonly unanswered: () => readonly string[];
  readonly homeGoes: (tendy: TendyId, machine: MachineId) => Promise<void>;
  readonly setAside: (
    tendy: TendyId,
    by: Stamp,
    gardens: readonly TendyId[],
  ) => Promise<void>;
  readonly worktrees: Pick<
    Worktrees,
    | "checkout"
    | "giveUp"
    | "layBack"
    | "layBackCommits"
    | "saved"
    | "read"
    | "unread"
    | "standing"
    | "holds"
  >;
  readonly setting: (garden: TendyId, id: SettingId) => SettingValue | null;
  readonly repositoriesHeld: () => Promise<HeldRepositories>;
  readonly starts: (tendy: TendyId) => readonly KeptStart[];
  readonly touched: () => void;
  readonly touches: () => number;
  readonly waiting: (tendy: TendyId) => {
    readonly ask: CallId;
    readonly since: At;
    readonly program: boolean;
  } | null;
  readonly held: (tendy: TendyId) => Until | null;
  readonly approving: (tendy: TendyId) => Approving | null;
  readonly turnOwed: (tendy: TendyId) => boolean;
  readonly dismissAsks: (tendy: TendyId) => Promise<void>;
  readonly leaveAsks: (tendy: TendyId, why: string) => boolean;
  readonly stayAsks: (tendy: TendyId) => void;
  readonly background: (
    what: string,
    work: (signal: AbortSignal) => Promise<void>,
  ) => void;
  readonly holds: (entry: RosterEntry) => TendyHolds;
  readonly knownBy: () => KnownByOf;
  readonly holding: Pick<Holding, "starting" | "holds">;
  readonly owes: (
    role: RoleId,
    reach: TendyReach,
    under: RosterEntry | null,
  ) => boolean;
  readonly readings: (
    garden: TendyId,
    sources: readonly SourceBinding[],
  ) => readonly Reading[];
  readonly notes: (garden: TendyId) => NoteFacts;
  readonly keptPrograms: (garden: TendyId) => readonly KeptProgram[];
  readonly names: (garden: TendyId) => RouteNames;
  readonly zone: () => string;
  readonly fenced: () => string | null;
  /** Why this hand may not prepare the draft, or give it this brief, or null when it may. */
  readonly prepareRefusal: (
    by: Hand,
    draft: RosterEntry,
    brief: string | null,
  ) => Answer | null;
  readonly proposed: (tendy: TendyId) => void;
  readonly pointedLines: (
    to: TendyId,
    pointed: readonly Pointed[],
  ) => readonly string[];
  readonly pacedWords: (tendy: TendyId) => string;
  readonly mail: (to: TendyId, words: string, key: string) => Promise<Answer>;
  readonly report: Report;
  readonly log: (entry: Entry) => void;
};

type NameProposed = {
  readonly name: string;
  readonly proposed: string;
};

/** An ended Tendy the person has not yet deleted or kept, and the garden whose board asks them. */
export type DeletionWaiting = {
  readonly tendy: TendyId;
  readonly name: string;
  readonly garden: TendyId;
  readonly why: string;
  readonly result: TendyResult | null;
  readonly leaves: Leaves;
  readonly machine: string;
  readonly unchecked: boolean;
};

export type LeavesTo = { readonly garden: TendyId; readonly to: TendyId };

export type Tendies = {
  root(): TendyId | null;
  homeOn(): string | null;
  homeBlocked(): Answer | null;
  newHome(): NewHome;
  startHome(place: string | FirstHome, by: Hand): Promise<Answer>;
  homeStartedOn(home: TendyId, on: string): Promise<void>;
  homes(): Homes;
  homeMoving(): HomeMoving | null;
  homeHeld(): HomeHeld | null;
  homeStill(tendy: TendyId): string | null;
  withHome(id: string): boolean;
  homeStep(
    event: HomeEvent,
    taking: HomeTaking | null,
    keys: (tendy: TendyId) => readonly PartKey[],
  ): Promise<HomeStepped>;
  start(
    start: TendyStart,
    by: Hand,
    helping: ToolkitId | null,
  ): Promise<Answer>;
  startWith(
    start: TendyStart,
    by: Hand,
    helping: ToolkitId | null,
    pressed: Pressed | null,
    claim: Claim | null,
    fork: Forking,
  ): Promise<Answer>;
  startForked(start: TendyStart, starter: TendyId): Promise<Answer>;
  /** A garden on the roster that runs nothing and holds no folder until it begins. */
  startDraft(start: DraftStart, by: Hand, opening: Opening): Promise<Answer>;
  begin(tendy: TendyId, brief: string, asked: BriefFrom): Promise<Answer>;
  /** Why this hand may not write a card on the draft, or null when it may. */
  cardRefusal(tendy: TendyId, by: Hand, pressed: Pressed | null): Answer | null;
  isDraft(tendy: TendyId): boolean;
  /** Whether it is a draft or is only now beginning, so mail waits until it has heard its brief, or the words that began it. */
  waitsToBegin(tendy: TendyId): boolean;
  moveReading(
    tendy: TendyId,
    at: ReadingAt,
    signal: AbortSignal | null,
  ): Promise<Answer>;
  readingOf(tendy: TendyId): ReadingAt;
  /** Limits the reach of a live Tendy for good. Nothing gives it back. */
  limitReach(tendy: TendyId): Promise<void>;
  reloaded(): Promise<void>;
  finishing(tendy: TendyId): Finishing | "none";
  keepFinishing(tendy: TendyId, finishing: Finishing): Promise<void>;
  pressed(tendy: TendyId): readonly PressKept[];
  keepPressed(tendy: TendyId, press: PressKept): Promise<void>;
  say(
    saying: Spoken,
    files: readonly KeptFile[],
    from: SaidFrom,
  ): Promise<Answer>;
  sayPressed(
    tendy: TendyId,
    words: string,
    id: SayId,
    pressed: Pressed,
  ): Promise<Answer>;
  wake(tendy: TendyId): Promise<Woken>;
  /** Goes on with one that waited for the person's answer about a project. */
  goesOn(tendy: TendyId): Promise<void>;
  ended(ref: string): boolean;
  known(tendy: TendyId): boolean;
  /** Whether it helps another, also while it is being started. */
  helps(tendy: TendyId): boolean;
  nameTaken(name: string): boolean;
  restore(tendy: TendyId, by: Hand): Promise<Answer>;
  forget(tendy: TendyId, by: Hand): Promise<Answer>;
  sweep(): Promise<void>;
  end(tendy: TendyId, by: Hand, why: string): Promise<Answer>;
  /** As end, for a caller that cannot wait long: a slow end answers that it goes on. once hears how it ended, whenever that is. */
  endWithin(
    tendy: TendyId,
    by: Hand,
    why: string,
    once: (answer: Answer) => Promise<Answer>,
  ): Promise<Answer>;
  rename(renaming: Renaming, by: Hand): Promise<Answer>;
  keepEnded(tendy: TendyId, by: Hand): Promise<Answer>;
  proposeName(tendy: TendyId, name: string): Promise<Answer>;
  stand(tendy: TendyId, line: string): Promise<Answer>;
  keepName(tendy: TendyId, by: Hand): Promise<Answer>;
  dropName(tendy: TendyId, by: Hand): Promise<Answer>;
  startOver(tendy: TendyId, by: Hand): Promise<Answer>;
  goBack(tendy: TendyId, row: number, by: Hand): Promise<Answer>;
  bringBack(tendy: TendyId, by: Hand): Promise<Answer>;
  takeRole(taking: RoleTaking, by: Hand, madeBy: MadeBy): Promise<Answer>;
  startable(): readonly RoleOffered[];
  opensRole(tendy: TendyId): boolean;
  leaveResult(tendy: TendyId, outcome: string, words: string): Promise<Answer>;
  resultOf(tendy: TendyId): Answer;
  movable(growing: Growing): Answer | null;
  move(growing: Growing): Promise<Answer>;
  order(ordering: Ordering): Promise<Answer>;
  told(tendy: TendyId): Promise<Telling>;
  pin(pinning: Pinning, by: Hand, temporary?: boolean): Promise<Answer>;
  unpin(tendy: TendyId, by: Hand): Promise<Answer>;
  layOver(pinning: Pinning, by: Hand): Promise<Answer>;
  takeOff(tendy: TendyId, by: Hand): Promise<Answer>;
  hosting(tendy: TendyId): Hosted;
  boardPlace(tendy: TendyId): BoardPlace;
  template(tendy: TendyId): string | null;
  stop(tendy: TendyId, by: Hand): Promise<Stopping>;
  endRun(tendy: TendyId, waiting: readonly Delivery[]): void;
  withdraw(saying: SayOf, from: SaidFrom): Promise<TakenBack>;
  /** Nothing of the person's screen still waits to be read by this Tendy. */
  forgetScreen(tendy: TendyId): Promise<Answer>;
  steer(saying: SayOf): Promise<Answer>;
  compact(tendy: TendyId, by: Hand): Promise<Answer>;
  compactItself(tendy: TendyId, keep: string): Promise<Answer>;
  resume(tendy: TendyId, by: Hand): Promise<Answer>;
  carryOn(tendy: TendyId, by: Hand): Promise<Answer>;
  state(tendy: TendyId): WorkState;
  rests: RestsOf;
  promiseHeld: PromiseHolder;
  executing(tendy: TendyId): boolean;
  roster(): Roster;
  topologyRevision(): number;
  placedOf(tendy: TendyId): Placement;
  lines(): readonly TendyLine[];
  nameProposed(tendy: TendyId): NameProposed | null;
  deletionsWaiting(): readonly DeletionWaiting[];
  archived(): readonly ArchivedLine[];
  archivedEntries(): readonly ArchivedEntry[];
  endedBy(tendy: TendyId): Hand | null;
  fate(owner: TendyId): Fate;
  nameOf(tendy: TendyId): string | null;
  data(own?: Roster): Data;
  follow(signal: AbortSignal): Promise<void>;
  cut(): readonly Cut[];
  revive(tendy: TendyId): Promise<Revived>;
  wakeHeldForSignIn(): Promise<void>;
  release(tendy: TendyId): Promise<void>;
  readonly betweenTurns: Conversations["whileReleased"];
  atWork(): number;
  ready(tendy: TendyId): Promise<string | null>;
  forking(tendy: TendyId): boolean;
  above(tendy: TendyId, at: AboveAt | null): Promise<Above>;
  lookUp(tendy: TendyId, words: string): Promise<FoundWords>;
  waitsFor(tendy: TendyId, why: HeldWhy): string;
  backyard(): TendyId | null;
  keptHere(id: TendyId): KeptPlace;
  keptRefusal(id: TendyId, act: KeptAct): Refusal | null;
  plantKept(): Promise<void>;
  sleepers(): readonly Pick<Live, "id" | "helping">[];
  snoozes(): Snoozes;
  grewIn(tendy: TendyId): TendyId | null;
  /** The snoozed gardens that go back into this one, each with the garden it would go into instead once this one has ended. */
  leavesTo(ending: TendyId): readonly LeavesTo[];
  snoozeInto(snoozing: SnoozingInto): Promise<SnoozedInto>;
  wakeOut(
    garden: TendyId,
    told: (snoozed: Snoozed) => WakeTold,
    by: WokenBy,
  ): Promise<WokeOut>;
  woken(): readonly Awoke[];
  wokenTold(id: string): Promise<void>;
  backyardTakes(role: RoleId): Promise<Answer>;
};

export type SnoozingInto = {
  readonly garden: TendyId;
  readonly until: At;
  readonly by: Hand;
  readonly why: string;
  readonly above: readonly TendyId[];
  readonly role: RoleId;
};

export type KeptAct =
  | {
      readonly kind:
        "ended" | "snoozed" | "moved" | "ordered" | "role" | "renamed";
    }
  | {
      readonly kind: "startedIn";
      readonly by: Hand;
      readonly helping: ToolkitId | null;
    }
  | { readonly kind: "movedInto"; readonly tendy: TendyId };

export type SnoozedInto =
  { readonly kind: "snoozed" | "newEnd"; readonly snoozed: Snoozed } | Refused;

export type WokeOut =
  | { readonly kind: "woken"; readonly woken: Awoke }
  | { readonly kind: "awake" }
  /** The garden it grew in is not listed. Only the person at this computer puts it into the next one up. */
  | { readonly kind: "unheard"; readonly into: TendyId }
  | Refused;

export const BACKYARD_ROLE_LABEL = "The Backyard's role";

export const BACKYARD_ROLE_WORDS = `the Backyard's role is the Home setting ${BACKYARD_ROLE_LABEL}`;

export const backyardStaysWords = (act: string): string =>
  `The Backyard is never ${act} by a tool: it holds this machine's snoozed gardens, and garden.snooze snoozes or wakes a garden`;

export const intoBackyardWords = (name: string): string =>
  `${name} holds snoozed gardens and takes none by a move: garden.snooze snoozes a garden`;

export const snoozedMovesWords = (name: string): string =>
  `${name} is snoozed, so it does not move: garden.snooze with until awake wakes it first`;

export const snoozedWithMovesWords = (name: string, holder: string): string =>
  `${name} is snoozed with ${holder}, so it does not move: garden.snooze with until awake wakes ${holder} first`;

export const homeUnreachedWords = (name: string): string =>
  `${name} waits to wake: Home is not reachable from this machine yet, and a woken garden may go back under it, so Tend tries again in a few minutes`;

const PERSON_READS: Reader = { kind: "person" };

const READ_MS = 60_000;

const FORK_WAIT_MS = 30_000;

export type Growing = Pick<Moving, "tendy" | "parent">;

export type Placement =
  | { readonly kind: "live"; readonly parent: TendyId | null }
  | { readonly kind: "none" };

export type Hosted =
  { readonly kind: "hosting"; readonly hosting: TendyHosting } | Refused;

export type Woken =
  | { readonly kind: "awake" }
  /** It starts once the person has said what agents may use of this project, and what it is told is kept until then. */
  | {
      readonly kind: "waits";
      readonly project: string;
      readonly why: string;
      readonly limits: TurnLimits;
    }
  | { readonly kind: "asleep"; readonly why: string };

export type OpenedTendies =
  | { readonly kind: "opened"; readonly tendies: Tendies }
  | { readonly kind: "refused"; readonly why: string };

type Routes = { readonly home: Route; readonly on: Route };

type Preparing = {
  readonly remote: Remote;
  readonly asked: TendyStart | null;
  readonly stop: AbortController;
};

type Held = {
  readonly token: string;
  readonly program: ProgramName;
  readonly server: string | null;
};

export const AT_WORK: readonly WorkState["kind"][] = [
  "working",
  "waitingOnYou",
];

const IDLE: WorkState = { kind: "idle" };

const PACED: WorkState = { kind: "waits", forStep: A_FREE_TURN };

const OWED: WorkState = { kind: "working", verb: "working", silentFor: null };

export const BACKGROUND_WORK = "its background work";

export const BACK_PERSON =
  "Only the person takes a Tendy's conversation back to an earlier message.";

export const BACK_ASKED =
  "Answer what is asked of you before going back to an earlier message.";

export const CONTINUE_PERSON =
  "Only the person carries a Tendy's interrupted turn on.";

export const CONTINUE_ASKED =
  "Answer what is asked of you before carrying the interrupted turn on.";

export const RECORD_WAIT_MS = 30_000;

export const UNSTARTED_WRITE = `it waited ${RECORD_WAIT_MS / 1000} s behind another write to the Tendies' records that had not finished, so it never started; call it again`;

type Begun = "kept" | "unstarted";

const UNREAD_BOARD = {
  id: "board",
  title: "Board",
  component: "canvas",
  source: { name: "garden.canvas", params: {} },
} as const;

export const nothingInterrupted = (name: string): string =>
  `No turn of ${name} was interrupted, so there is nothing to continue.`;

type Live = {
  readonly kind: "live";
  readonly id: TendyId;
  readonly name: string;
  readonly role: RoleId;
  readonly parent: TendyId | null;
  readonly machine: string;
  readonly startedAt: At;
  readonly startedBy: Hand;
  readonly brief: string;
  readonly conversation: Held | null;
  readonly routes: Routes | null;
  readonly worktree: string | null;
  readonly helping: ToolkitId | null;
  readonly reach: TendyReach;
  readonly turns: number;
  readonly result: TendyResult | null;
  readonly proposedName: string | null;
  readonly standing: Standing;
  readonly generation: number;
};

type Life =
  | {
      readonly kind: "kept";
      readonly why: string;
      readonly machine: string;
      readonly startedBy: Hand;
      readonly brief: string;
      readonly conversation: Held | null;
      readonly routes: Routes | null;
      readonly helping: ToolkitId | null;
    }
  | { readonly kind: "lost" };

type Ended = {
  readonly kind: "ended";
  readonly id: TendyId;
  readonly name: string;
  readonly role: RoleId;
  readonly parent: TendyId | null;
  readonly startedAt: At;
  readonly endedAt: At;
  readonly endedBy: Hand;
  readonly worktree: GivenUp | null;
  readonly life: Life;
  readonly reach: TendyReach;
  readonly turns: number;
  readonly result: TendyResult | null;
  readonly proposedName: string | null;
  readonly standing: Standing;
  readonly deletion: Deletion | null;
  /** Whether Tend could not look for work of it that was never pushed. */
  readonly unchecked: boolean;
  readonly generation: number;
};

type Kept = Live | Ended;

type KeptLife = Extract<Life, { readonly kind: "kept" }>;

const liveAgain = (
  record: Ended,
  life: KeptLife,
  parent: TendyId,
  routes: Routes | null,
  worktree: string | null,
): Live => {
  const { kind: _kept, why: _why, ...was } = life;
  return {
    kind: "live",
    id: record.id,
    name: record.name,
    role: record.role,
    parent,
    startedAt: record.startedAt,
    ...was,
    routes,
    worktree,
    reach: record.reach,
    turns: record.turns,
    result: record.result,
    proposedName: record.proposedName,
    standing: record.standing,
    generation: record.generation,
  };
};

type Asked = {
  readonly helping: ToolkitId | null;
  readonly beside: boolean;
  readonly pressed: Pressed | null;
  readonly claim: Claim | null;
  readonly fork: Forking;
};

type Index = { readonly ids: readonly TendyId[] };

const chooserOf = (by: Hand, pressed: Pressed | null): Hand =>
  pressed === null ? by : (tendyDrawer(pressed) ?? by);

const TEND: Hand = { kind: "tend" };

const keptChoice = (on: PinnedOn | null): Chosen | null =>
  on === null ? null : { on, by: TEND };

const credential = union<Credential>({
  home: { name: CredentialName },
  tag: { name: CredentialName },
  own: {},
});

const routeFields = {
  program: ProgramName,
  credential,
  model: nullable(ModelId),
  effort: nullable(Effort),
};
const originalRoute = struct(routeFields);
const namedRoute = struct({ ...routeFields, instance: text });
const route = shaped<Route>(
  { either: [originalRoute.shape, namedRoute.shape] },
  (value, where, refuse) =>
    (isRecord(value) && "instance" in value
      ? namedRoute
      : originalRoute
    ).decode(value, where, refuse),
);

const routes = struct<Routes>({ home: route, on: route });

const runsOnOf = (on: Route | null, names: RouteNames): RunsOn | null =>
  on === null ? null : ranOn(on, names);

const held = filledSince(
  { server: null },
  struct<Held>({ token: text, program: ProgramName, server: nullable(text) }),
);

const refName: Decoder<RefName> = shaped("refName", (value, where, refuse) => {
  const parsed = typeof value === "string" ? parseRefName(value) : null;
  return typeof parsed === "string"
    ? parsed
    : refuse(`${where} must be a ref name`);
});

const givenUp = kindFilledSince(
  "removed",
  { changes: null },
  kindFilledSince(
    "archived",
    { changes: null },
    union<GivenUp>({
      removed: { changes: nullable(refName) },
      archived: { ref: refName, changes: nullable(refName) },
      kept: { at: text, why: text },
    }),
  ),
);

const kept: Decoder<Kept> = droppedSince(
  ["turn", "interrupted"],
  filledSince(
    { standing: NO_STANDING, generation: 0, reach: "all" },
    kindFilledSince(
      "ended",
      { unchecked: false },
      union<Kept>({
        live: {
          id: TendyId,
          name: text,
          role: RoleId,
          parent: nullable(TendyId),
          machine: text,
          startedAt: atCodec,
          startedBy: hand,
          brief: text,
          conversation: nullable(held),
          routes: nullable(routes),
          worktree: nullable(text),
          helping: nullable(ToolkitId),
          reach: tendyReach,
          turns: whole,
          result: nullable(tendyResult),
          proposedName: nullable(text),
          standing,
          generation: whole,
        },
        ended: {
          id: TendyId,
          name: text,
          role: RoleId,
          parent: nullable(TendyId),
          startedAt: atCodec,
          endedAt: atCodec,
          endedBy: hand,
          worktree: nullable(givenUp),
          life: union<Life>({
            kept: {
              why: text,
              machine: text,
              startedBy: hand,
              brief: text,
              conversation: nullable(held),
              routes: nullable(routes),
              helping: nullable(ToolkitId),
            },
            lost: {},
          }),
          reach: tendyReach,
          turns: whole,
          result: nullable(tendyResult),
          proposedName: nullable(text),
          standing,
          deletion: nullable(deletionCodec),
          unchecked: flag,
          generation: whole,
        },
      }),
    ),
  ),
);

const index = struct<Index>({ ids: list(TendyId) });

const sentHome = kept;

const legacyOpen = (doc: Doc, tendy: TendyId): boolean => {
  const raw = doc.part(keyOf(tendy));
  return isRecord(raw) && isRecord(raw.turn) && raw.turn.kind === "running";
};

const ROSTER = "roster";
const INDEX = partKey([ROSTER, "index"]);
const keyOf = (tendy: TendyId): PartKey => partKey([ROSTER, "tendies", tendy]);
const UNDER = `${ROSTER}/tendies/`;

export const ENDS_WITHIN_MS = 20_000;

export const MARKED_AGAIN_MS = 10_000;

type Ending = {
  readonly by: Hand;
  readonly why: string;
  readonly at: At;
  readonly gave: GivenUp | null;
  readonly failed: string | null;
};

const endingPart = struct<Ending>({
  by: hand,
  why: text,
  at: atCodec,
  gave: nullable(givenUp),
  failed: nullable(text),
});

const ENDING = "ending";
const ENDING_PREFIX = `${ENDING}/`;
const endingKeys = new Map<TendyId, PartKey>();
const endingKey = (tendy: TendyId): PartKey => {
  let key = endingKeys.get(tendy);
  if (key === undefined) {
    key = partKey([ENDING, tendy]);
    if (endingKeys.size > 4096) endingKeys.clear();
    endingKeys.set(tendy, key);
  }
  return key;
};

const endingIn = (doc: Doc, tendy: TendyId): Ending | null => {
  const existing = directKeysUnderIfIndexed(doc, ENDING_PREFIX);
  if (existing !== null && existing.length === 0) return null;
  return decodedOr(nullable(endingPart), doc.part(endingKey(tendy)), null);
};

const recordParts = (
  record: Kept,
): readonly (readonly [PartKey, Json | null])[] =>
  record.kind === "ended"
    ? [
        [keyOf(record.id), record],
        [endingKey(record.id), null],
      ]
    : [[keyOf(record.id), record]];

export const stillEndingWords = (name: string): string =>
  `${name} is still ending. Tend carries it through by itself, also when Tend restarts, and garden.archived lists ${name} once it has ended: do not end it again.`;

const MINTED =
  /^t-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const partsNaming = (
  doc: Doc,
  gone: (segment: string) => boolean,
): readonly PartKey[] =>
  doc
    .keys()
    .filter((key) => [...key.split("/"), gardenHeldIn(key) ?? ""].some(gone));

const HELD: Readonly<
  Record<Exclude<HeldWhy, "forking" | "paced">, (name: string) => string>
> = {
  stopped: (name) => `you to resume ${name}, which you stopped`,
  stopping: (name) => `${name}'s turn to finish stopping`,
  compacting: (name) => `${name} to finish compacting its conversation`,
  switching: (name) => `${name} to finish switching its program`,
  ended: (name) => `${name}'s program to start again`,
  signedOut: (name) =>
    `${name}'s account to be signed in again in Settings, ${SETTINGS_TOPICS.accounts}`,
};

type Refused = Extract<Answer, { readonly kind: "refused" }>;

const forkSteerWords = (starter: string, forks: readonly string[]): string => {
  if (forks.length === 1)
    return `${starter} started ${forks[0]} as a fork of its conversation, and ${forks[0]} has not begun yet: this message waits so that ${forks[0]} does not carry it, and goes to ${starter} once ${forks[0]} has begun or Tend stops waiting for ${forks[0]}.`;
  return `${starter} started ${andJoined(forks)} as forks of its conversation, and they have not all begun yet: this message waits so that none of them carries it, and goes to ${starter} once they have begun or Tend stops waiting for them.`;
};

const forkWaitWords = (starter: string, forks: readonly string[]): string =>
  `${andJoined(forks)} to start as ${forks.length === 1 ? "a fork" : "forks"} of ${starter}'s conversation`;

export type RoleChanger =
  | { readonly kind: "person" }
  | { readonly kind: "itself" }
  | { readonly kind: "listener"; readonly listener: ListenerId }
  | { readonly kind: "parent"; readonly name: string }
  | { readonly kind: "tend" };

const changerWords = (
  changer: Exclude<RoleChanger, { readonly kind: "tend" }>,
): string => {
  if (changer.kind === "person") return "The person";
  if (changer.kind === "itself") return "You";
  if (changer.kind === "parent") return `${changer.name}, the Tendy above you,`;
  return `Your listener ${changer.listener}`;
};

const changedWords = (
  changer: RoleChanger,
  from: RoleId,
  to: RoleId,
): string =>
  changer.kind === "tend"
    ? `Your role changed from ${from} to ${to}.`
    : `${changerWords(changer)} changed your role from ${from} to ${to}.`;

export const roleChangedWords = (
  changer: RoleChanger,
  from: RoleId,
  to: RoleId,
  opens: boolean,
): string => {
  const said = `${changedWords(changer, from, to)} Your tools and skills are now the ${to}'s.`;
  return opens ? `${said} ${openAgainWords(to)}` : said;
};

const changerOf = (
  entry: Live,
  parent: TendyId | null,
  by: Hand,
  madeBy: MadeBy,
  above: string | null,
): RoleChanger | null => {
  if (by.kind === "person") return { kind: "person" };
  if (by.kind !== "tendy") return null;
  if (by.tendy === parent && entry.helping === null && above !== null)
    return { kind: "parent", name: above };
  if (by.tendy !== entry.id) return null;
  return madeBy.kind === "listener" || madeBy.kind === "written"
    ? { kind: "listener", listener: madeBy.listener }
    : { kind: "itself" };
};

const NOTHING_OFFERED: Offers = {
  can: { steer: false, compact: false },
  commands: [],
};

const refusedWith = (
  kind: Parameters<typeof refusal>[0],
  why: string,
): Refused => ({ kind: "refused", refusal: refusal(kind, why) });

type Read<T> =
  | { readonly kind: "read"; readonly value: T }
  | { readonly kind: "refused"; readonly why: string };

const readPart = <T>(
  value: Json | null,
  decoder: Decoder<T>,
  what: string,
): Read<T> => {
  if (value === null) return { kind: "refused", why: `${what} is missing` };
  const decoded = decodeWith(decoder, value);
  return decoded.kind === "decoded"
    ? { kind: "read", value: decoded.value }
    : { kind: "refused", why: `${what} does not read: ${decoded.why}` };
};

type Found =
  | { readonly kind: "found"; readonly records: readonly Kept[] }
  | { readonly kind: "fresh" }
  | { readonly kind: "refused"; readonly why: string };

const found = (writer: Writer): Found => {
  const doc = writer.doc();
  const stray = directKeysUnder(doc, UNDER);
  const read = doc.part(INDEX);
  if (read === null)
    return stray.length === 0
      ? { kind: "fresh" }
      : {
          kind: "refused",
          why: `the roster has no index, but the state document holds Tendy records (${stray.join(", ")})`,
        };
  const indexed = readPart(read, index, "the roster's index");
  if (indexed.kind === "refused") return indexed;
  const records: Kept[] = [];
  for (const id of indexed.value.ids) {
    const record = readPart(
      doc.part(keyOf(id)),
      kept,
      `the record of the Tendy ${id}, which the roster's index names,`,
    );
    if (record.kind === "refused") return record;
    if (record.value.id !== id)
      return {
        kind: "refused",
        why: `the record kept for the Tendy ${id} names ${record.value.id}`,
      };
    records.push(record.value);
  }
  const named = new Set(indexed.value.ids.map(keyOf));
  const unnamed = stray.filter((key) => !named.has(key));
  if (unnamed.length > 0)
    return {
      kind: "refused",
      why: `the state document holds a Tendy record the roster's index does not name: ${unnamed.join(", ")}`,
    };
  return { kind: "found", records };
};

const workOf = (
  name: string,
  gave: GaveUp,
): { readonly [field: string]: Json } => {
  if (gave.kind === "removed" && gave.changes === null)
    return {
      work: `${name}'s folder is gone, and it held nothing that was not on a pushed branch.`,
    };
  if (gave.kind === "removed")
    return {
      work: `${name}'s folder is gone, and its changes that were not committed are kept in this machine's clone: they come back when the person restores ${name}.`,
      changes: gave.changes,
    };
  if (gave.kind === "missing")
    return {
      work: `${name}'s folder was already gone, so Tend could not check it for commits that were not pushed.`,
    };
  if (gave.kind === "unread")
    return { work: `${name}'s reading copy of the repository is gone.` };
  if (gave.kind === "archived" && gave.changes === null)
    return {
      work: `${name}'s folder is gone, and its commits that were on no pushed branch are kept in this machine's clone: restoring ${name} brings them back, unless its own branch there has other commits that were never pushed.`,
      ref: gave.ref,
    };
  if (gave.kind === "archived")
    return {
      work: `${name}'s folder is gone, its commits that were on no pushed branch and its changes that were not committed are kept in this machine's clone: restoring ${name} brings them back, unless its own branch there has other commits that were never pushed.`,
      ref: gave.ref,
      changes: gave.changes,
    };
  return {
    work: `${name}'s folder is kept, since Tend could not remove it.`,
    folder: gave.at,
    why: gave.why,
  };
};

const endedAnswer = (
  tendy: TendyId,
  name: string,
  gave: GaveUp | null,
): Answer =>
  gave === null
    ? done("ended", tendy)
    : doneAll({ ended: tendy, ...workOf(name, gave) });

const leavesOf = (given: GivenUp | null, folder: string | null): Leaves => {
  if (folder !== null)
    return {
      kind: "checkout",
      at: folder,
      why: "it was given this folder to work in, so it stays as it is",
    };
  if (given !== null && given.kind !== "kept" && given.changes !== null)
    return {
      kind: "changes",
      ref: given.changes,
      commits: given.kind === "archived" ? given.ref : null,
    };
  if (given?.kind === "archived") return { kind: "commits", ref: given.ref };
  if (given?.kind === "kept")
    return {
      kind: "checkout",
      at: given.at,
      why: `Tend could not remove it (${given.why}) and tries once more`,
    };
  return { kind: "nothing" };
};

const OLD_HOME_NAMES: readonly string[] = ["home", "Tendy"];

const homeNamedAnew = (records: readonly Kept[]): readonly Kept[] => {
  const home = records.find(
    (record) =>
      record.kind === "live" &&
      record.parent === null &&
      OLD_HOME_NAMES.includes(record.name),
  );
  if (home === undefined) return [];
  const others = records.filter((record) => record.id !== home.id);
  return [
    {
      ...home,
      name: nameOf(
        home.id,
        PLANT_NAMES,
        (name) => tendiesNamed(name, others).length > 0,
      ),
    },
  ];
};

const keptAnew = async (
  writer: Writer,
  records: readonly Kept[],
): Promise<readonly Kept[]> => {
  const renamed = homeNamedAnew(records);
  if (renamed.length === 0) return records;
  await writer.commit(
    () =>
      new Map<PartKey, Json | null>(
        renamed.map((record) => [keyOf(record.id), record]),
      ),
  );
  const byId = new Map(renamed.map((record) => [record.id, record]));
  return records.map((record) => byId.get(record.id) ?? record);
};

const NEW_HOME_OFFERED: NewHome = { kind: "offered" };

const homeWaitsWords = (machines: readonly string[]): string =>
  `no answer yet from ${machines.map(placeWordsOf).join(", ")} on whether it holds Home: wait for it, bring it back if it is out of reach, or unlink it in Settings, under ${SETTINGS_TOPICS.machines}`;

export const homeRunsWords = (machine: string): string =>
  `Home already runs on ${placeWordsOf(machine)}. To have it run on another machine, press Move Home here on that machine's row in Settings, under ${SETTINGS_TOPICS.machines}.`;

export const homeRunsThereWords = (machine: string): string =>
  `${homeRunsWords(machine)} If ${placeWordsOf(machine)} is out of reach, bring it back, or unlink it there.`;

export type HomeGarden = {
  readonly id: TendyId;
  readonly record: Json;
  readonly kept: KeptPlace;
};

export type HomeHeld = {
  readonly tendy: TendyId;
  readonly at: Stamp;
  readonly record: Json;
  readonly gardens: readonly HomeGarden[];
};

export type HomeMoving = HomeHeld & {
  readonly mark: "moving" | "chooses";
  readonly to: string;
  readonly keys: readonly string[];
};

export type HomeTaking = {
  readonly sent: Json;
  readonly from: string;
  readonly gardens: readonly HomeGarden[];
  readonly parts: ReadonlyMap<PartKey, Json>;
  readonly placed: (commit: () => Promise<void>) => Promise<void>;
};

export type HomeStepped =
  | {
      readonly kind: "stepped";
      readonly stepped: Stepped;
      readonly gave?: readonly TendyId[];
      readonly tendy: TendyId | null;
    }
  | {
      readonly kind: "refused";
      readonly why: HomeRefusal;
      readonly reply: About | null;
    };

type KeptMark =
  | { readonly kind: "rests" }
  | {
      readonly kind: "moving";
      readonly to: string;
      readonly generation: number;
      readonly keys: readonly string[];
    }
  | {
      readonly kind: "chooses";
      readonly to: string;
      readonly generation: number;
      readonly keys: readonly string[];
    }
  | { readonly kind: "arriving"; readonly from: string }
  | { readonly kind: "gave"; readonly to: string };

type KeptHome = { readonly seen: number; readonly mark: KeptMark };

type HomeClaim = { readonly epoch: number; readonly by: string };

type KeptOne = {
  readonly home: TendyId;
  readonly seen: number;
  readonly mark: KeptMark;
  readonly claim: HomeClaim;
  readonly seenClaim: HomeClaim;
};

const UNCLAIMED: HomeClaim = { epoch: 0, by: "" };

const claimOf = (stamp: Stamp): HomeClaim => ({
  epoch: stamp.epoch,
  by: stamp.by,
});

type KeptHomes = { readonly homes: readonly KeptOne[] };

const keptMarkCodec = union<KeptMark>({
  rests: {},
  moving: { to: text, generation: whole, keys: list(text) },
  chooses: { to: text, generation: whole, keys: list(text) },
  arriving: { from: text },
  gave: { to: text },
});

const KEPT_RESTING: KeptMark = { kind: "rests" };

const gaveOr = (before: KeptMark): KeptMark =>
  before.kind === "gave" ? before : KEPT_RESTING;

const keptHomeCodec = struct<KeptHome>({ seen: whole, mark: keptMarkCodec });

const claimCodec = struct<HomeClaim>({ epoch: whole, by: text });

const keptHomesCodec = struct<KeptHomes>({
  homes: list(
    filledSince(
      { claim: UNCLAIMED, seenClaim: UNCLAIMED },
      struct<KeptOne>({
        home: TendyId,
        seen: whole,
        mark: keptMarkCodec,
        claim: claimCodec,
        seenClaim: claimCodec,
      }),
    ),
  ),
});

export const HOME_IN_A_TURN =
  "Home is in a turn, so it was not moved: wait for the turn to end, or stop it, then move Home.";

export const homeThereWords = (machine: string): string =>
  `Home already runs on ${placeWordsOf(machine)}, so there is nothing to move.`;

export const homeMovingWords = (to: string): string =>
  `Home is moving to ${placeWordsOf(to)} and answers there once the move is done: say it again then.`;

export const homeWritesWaitWords = (to: string): string =>
  `Home is moving to ${placeWordsOf(to)}, so nothing is written to it here until it has arrived or the move is stopped: try again then.`;

export const homeChoosesWords = (to: string, here: string): string =>
  `Home waits for you to leave it on ${placeWordsOf(to)} or keep it on ${placeWordsOf(here)}: until you choose on its row in Settings, under ${SETTINGS_TOPICS.machines}, it takes no turn on either machine and nothing is written to it.`;

export const homeArrivingWords = (from: string): string =>
  `Home is arriving here from ${placeWordsOf(from)}, so nothing is written to it until ${placeWordsOf(from)} has let it go: try again then.`;

export const homeAlreadyMovingWords = (to: string): string =>
  `Home is already moving to ${placeWordsOf(to)}: wait for it to answer, or press Stop the move on its row in Settings, under ${SETTINGS_TOPICS.machines}.`;

const HOME = partKey([ROSTER, "home"]);

const keyIn = (key: string): readonly PartKey[] => {
  const parsed = parsePartKey(key);
  return typeof parsed === "string" ? [parsed] : [];
};

const movedKey = (tendy: TendyId): PartKey => partKey(["moved", tendy]);

const turnsRead = async (
  { conversations, machine, writer }: TendiesOptions,
  records: readonly Kept[],
): Promise<void> => {
  const here = records.flatMap((one) =>
    one.kind === "live" && one.machine === machine ? [one.id] : [],
  );
  const unmarked = await conversations.readEdges(here);
  for (const tendy of here) {
    if (conversations.edge(tendy) === null && legacyOpen(writer.doc(), tendy))
      await conversations.marked(tendy, "opened");
    else if (unmarked.includes(tendy) && !draftIn(writer.doc(), tendy))
      await conversations.marked(tendy, "ended");
  }
};

export const openTendies = async (
  options: TendiesOptions,
): Promise<OpenedTendies> => {
  const { writer, report } = options;
  const read = found(writer);
  const gardener = options.registry().role(GARDENER);
  if (gardener === null)
    return {
      kind: "refused",
      why: `the code folder holds no ${GARDENER}, so Home's Tendy has no role to wear`,
    };
  if (read.kind === "refused")
    return {
      kind: "refused",
      why: `${read.why}; Tend does not open a roster whose index and records disagree`,
    };
  if (read.kind === "found") await turnsRead(options, read.records);
  if (read.kind === "found") {
    const tendies = roster(
      options,
      await keptAnew(writer, read.records),
      report,
    );
    await tendies.plantKept();
    return { kind: "opened", tendies };
  }
  await writer.commit(
    () => new Map<PartKey, Json | null>([[INDEX, { ids: [] }]]),
  );
  return { kind: "opened", tendies: roster(options, [], report) };
};

const roster = (
  options: TendiesOptions,
  first: readonly Kept[],
  report: Report,
): Tendies => {
  const {
    world,
    writer,
    own,
    registry,
    models,
    runs,
    conversations,
    forget,
    touched,
    machine,
    worktrees,
    setting,
    starts,
    waiting,
    held,
    turnOwed,
    dismissAsks,
    repinned,
    fenced,
    holding: wearing,
  } = options;
  const elsewhere = (): readonly RosterEntry[] =>
    options.elsewhere().filter((one) => find(one.id) === null);
  const at = (): At => nowAt(world.clock);
  const rosterRevision = revision();
  const revised = rosterRevision.revise;
  const records = new RevisedMap<TendyId, Kept>(
    first.map((record) => [record.id, record]),
    revised,
  );
  const order: TendyId[] = first.map((record) => record.id);
  const launching = new RevisedMap<TendyId, Live>([], revised);
  const preparing = new RevisedMap<TendyId, Preparing>([], revised);
  const preparesFor = (id: TendyId): Remote | null =>
    conversations.edge(id) === null
      ? (preparing.get(id)?.remote ?? preparingIn(writer.doc(), id))
      : null;
  const beginning = singleFlight<TendyId, Answer | null>();
  // An older Tend may have woken one: a conversation means it has begun.
  const isDraft = (id: TendyId): boolean =>
    conversations.edge(id) === null && draftIn(writer.doc(), id);
  const asksAbout = (id: TendyId): string | null =>
    runs.live(id) === null ? options.projects.waitsFor(id) : null;
  const waitsWoken = (
    entry: Live,
    { project, limits }: Extract<Launched, { readonly kind: "waits" }>,
  ): Extract<Woken, { readonly kind: "waits" }> => ({
    kind: "waits",
    project,
    limits,
    why: notReadyWords(entry.name, answerNeeded(project)),
  });
  const stillStarting = (id: TendyId): boolean =>
    launching.has(id) || beginning.pending.has(id) || preparesFor(id) !== null;
  const archiveAfterLaunch = new Set<TendyId>();
  const launchEnded = (id: TendyId): void => {
    launching.delete(id);
    if (archiveAfterLaunch.delete(id))
      options.background(
        "archiving the garden of a job no loaded toolkit declares once its helper has launched",
        plantKept,
      );
  };
  const { pending: relaunching, run: launchOnce } = singleFlight<
    TendyId,
    Taken
  >();
  const relaunched = async (tendy: TendyId): Promise<void> => {
    await relaunching.get(tendy)?.catch(() => undefined);
  };
  const { pending: awaiting, run: awaitOnce } = singleFlight<TendyId, void>();
  const called = new Map<TendyId, readonly TendyId[]>();
  const calledFork = (starter: TendyId, fork: TendyId): void => {
    called.set(starter, [...(called.get(starter) ?? []), fork]);
  };
  const keepCalled = (
    starter: TendyId,
    keeps: (fork: TendyId) => boolean,
  ): void => {
    const left = (called.get(starter) ?? []).filter(keeps);
    if (left.length === 0) called.delete(starter);
    else called.set(starter, left);
  };
  const uncall = (starter: TendyId | null, fork: TendyId): void => {
    if (starter !== null) keepCalled(starter, (one) => one !== fork);
  };
  const ending = new RevisedSet<TendyId>(revised);
  const unrevived = new RevisedMap<TendyId, string>([], revised);
  const startingOver = singleFlight<TendyId, Answer>();
  const goingBack = serially<TendyId>();
  const setAside = new Map<TendyId, Held>();
  const startedOverFrom = new Map<TendyId, RunRecord["id"]>();
  const { pending: changing, track: trackChange } = inFlight<TendyId, void>();
  const owed = new Set<TendyId>();
  const snoozed = new RevisedMap(snoozesIn(writer.doc()), revised);
  let woke = wokenIn(writer.doc());
  let backyardId = backyardIn(writer.doc());
  const firstKept = settingsGardensIn(writer.doc());
  let settingsKept = firstKept.kind === "read" ? firstKept.gardens : null;
  let keptUnread = firstKept.kind === "unread" ? firstKept.why : null;
  const keptHere = (id: TendyId): KeptPlace =>
    keptGardenIn(settingsKept, id) ?? NOT_KEPT;
  const keptElsewhere = (id: TendyId): KeptPlace =>
    options.elsewhere().find((one) => one.id === id)?.kept ?? NOT_KEPT;
  let hostedRoot =
    first.find((record) => record.kind === "live" && record.parent === null)
      ?.id ?? null;
  const withHome = (id: string): boolean =>
    hostedRoot !== null &&
    (id === hostedRoot ||
      settingsKept?.settings === id ||
      settingsKept?.jobs.some((one) => one.garden === id) === true);
  const root = (): TendyId | null =>
    hostedRoot ?? options.rootElsewhere()?.id ?? null;
  const homeOn = (): string | null =>
    hostedRoot === null ? (options.rootElsewhere()?.machine ?? null) : machine;

  const grewInto = (tendy: TendyId): TendyId | null => {
    const one = snoozed.get(tendy);
    const home = root();
    if (one === undefined) return null;
    return home === null
      ? one.place.parent
      : placeBack(one.place, grounds(home)).parent;
  };

  const aboveLive = (entry: Pick<Live, "id" | "parent">): TendyId | null =>
    grewInto(entry.id) ?? entry.parent;

  const gardenOf = (entry: Live): TendyId => aboveLive(entry) ?? entry.id;

  let liveCache: {
    readonly revision: number;
    readonly entries: readonly Live[];
  } | null = null;

  const alive = (): readonly Live[] => {
    const now = rosterRevision.now();
    if (liveCache?.revision === now) return liveCache.entries;
    const entries: Live[] = [];
    for (let i = 0; i < order.length; i += 1) {
      const record = records.get(order[i]!);
      if (record !== undefined && record.kind === "live") entries.push(record);
    }
    for (const one of launching.values()) entries.push(one);
    liveCache = { revision: now, entries };
    return entries;
  };

  const find = (id: TendyId): Kept | null =>
    records.get(id) ?? launching.get(id) ?? null;

  const unknown = (id: TendyId): Refused =>
    refusedWith(
      {
        kind: "unknown",
        closest: closest(
          id,
          alive().map((one) => one.id),
        ),
      },
      `no Tendy ${id} is on the roster`,
    );

  const live = (id: TendyId): Live | Refused => {
    const record = find(id);
    if (record === null) return unknown(id);
    if (record.kind === "ended")
      return refusedWith("gone", `${record.name} has ended`);
    if (ending.has(id)) return refusedWith("gone", `${record.name} is ending`);
    return record;
  };

  const isLive = (read: Live | Refused): read is Live => read.kind === "live";

  const partAtStart = (
    placed: Live,
    tells: Tells,
    by: Hand,
  ): readonly (readonly [PartKey, Json])[] => {
    if (tells === "starter" && by.kind === "tendy")
      return [
        finishingPart(
          placed.id,
          firstRound(
            by.tendy,
            roundAhead(finishingIn(writer.doc(), by.tendy)),
            { kind: "start", by },
          ),
        ),
      ];
    const parent = placed.parent === null ? null : live(placed.parent);
    return options.owes(
      placed.role,
      placed.reach,
      parent !== null && isLive(parent) ? rosterEntry(parent) : null,
    )
      ? [
          finishingPart(
            placed.id,
            firstRound(null, null, { kind: "start", by }),
          ),
        ]
      : [];
  };

  const startingHeld = (entry: Live): Worn => {
    const above = aboveLive(entry);
    const parent = above === null ? null : live(above);
    const there = elsewhere().find((one) => one.id === above) ?? null;
    return wearing.starting(
      entry.role,
      entry.reach,
      parent !== null && isLive(parent) ? rosterEntry(parent) : there,
    );
  };

  const callsOf = (held: Worn): readonly string[] =>
    held.tools.map((one) => one.call);

  const heldAsLaunched = (entry: Live, run: RunRecord): boolean => {
    const now = wearing.holds(rosterEntry(entry));
    return (
      JSON.stringify([callsOf(now), now.skills]) ===
      JSON.stringify([run.built.tools, run.built.skills])
    );
  };

  const holding = (name: string, self: TendyId | null): NameHolder | null => {
    const here = [...records.values(), ...launching.values()].map((record) => ({
      id: record.id,
      name: record.name,
      ended: record.kind === "ended",
    }));
    const there = elsewhere().map((one) => ({
      id: one.id,
      name: one.name,
      ended: false,
    }));
    const others = [...here, ...there].filter((one) => one.id !== self);
    const id = tendiesNamed(name, others)[0];
    return others.find((one) => one.id === id) ?? null;
  };

  const nameTaken = (name: string): boolean => holding(name, null) !== null;

  const minted = (id: TendyId): string => nameOf(id, PLANT_NAMES, nameTaken);

  const refusedName = (
    name: string,
    goesBy: string,
    self: TendyId | null,
  ): string | null => nameRefusal(name, goesBy, holding(name, self));

  const inTurn = serially<TendyId>();
  const onRecord = inTurn.on;
  const following = serially();

  const kept = async (record: Kept): Promise<void> => {
    await writer.commit(
      () => new Map<PartKey, Json | null>(recordParts(record)),
    );
    records.set(record.id, record);
    touched();
  };

  const write = (record: Kept): Promise<void> => inTurn(() => kept(record));

  const changedRecord =
    (tendy: TendyId, change: (was: Live) => Live) =>
    async (): Promise<void> => {
      const record = records.get(tendy);
      if (record === undefined || record.kind === "ended") return;
      const changed = change(record);
      if (changed !== record) await kept(changed);
    };

  const keep = async (
    tendy: TendyId,
    change: (was: Live) => Live,
  ): Promise<void> => {
    const pending = launching.get(tendy);
    if (pending !== undefined) {
      launching.set(tendy, change(pending));
      return;
    }
    await onRecord(tendy, changedRecord(tendy, change));
  };

  const startedWithin = (
    tendy: TendyId,
    work: () => Promise<void>,
  ): Promise<Begun> =>
    new Promise((resolve, reject) => {
      let begun: Begun | "queued" = "queued";
      const timer = world.clock.setTimeout(() => {
        if (begun !== "queued") return;
        begun = "unstarted";
        resolve(begun);
      }, RECORD_WAIT_MS);
      onRecord(tendy, async () => {
        if (begun === "unstarted") return;
        begun = "kept";
        world.clock.clearTimeout(timer);
        await work();
        resolve(begun);
      }).catch(reject);
    });

  const keepWithin = async (
    tendy: TendyId,
    change: (was: Live) => Live,
  ): Promise<Begun> => {
    const pending = launching.get(tendy);
    if (pending === undefined)
      return startedWithin(tendy, changedRecord(tendy, change));
    launching.set(tendy, change(pending));
    return "kept";
  };

  const cutHere = (record: Kept | null): record is Live =>
    record !== null &&
    record.kind === "live" &&
    record.machine === machine &&
    conversations.edge(record.id)?.edge === "opened" &&
    conversations.of(record.id) === null &&
    runs.live(record.id) === null;

  const revivalOf = (tendy: TendyId): Revival => {
    const why = unrevived.get(tendy);
    return why === undefined ? { kind: "untried" } : { kind: "refused", why };
  };

  const turnState = (tendy: TendyId): WorkState => {
    const mark = withHome(tendy) ? heldMark() : RESTING;
    if (mark.kind === "moving") return { kind: "moving", to: mark.to };
    if (mark.kind === "chooses") return { kind: "chooses", to: mark.to };
    if (mark.kind === "arriving") return { kind: "moving", to: machine };
    const project = asksAbout(tendy);
    if (project !== null)
      return { kind: "waits", forStep: answerNeeded(project) };
    const of = forkIn(writer.doc(), tendy);
    if (of !== null)
      return { kind: "waits", forStep: turnToEnd(starterName(of)) };
    if (isDraft(tendy)) return { kind: "waits", forStep: TO_BEGIN };
    const open = conversations.of(tendy);
    const remote = preparesFor(tendy);
    if (remote !== null)
      return { kind: "waits", forStep: repositoryReady(remote) };
    if (open === null && cutHere(find(tendy)))
      return { kind: "stoppedByDaemon", revival: revivalOf(tendy) };
    const now = open?.state() ?? { kind: "idle" };
    const asked = waiting(tendy);
    if (asked !== null && (now.kind === "idle" || asked.program))
      return { kind: "waitingOnYou", ask: asked.ask, since: asked.since };
    if (now.kind !== "idle") return now;
    const holding = held(tendy);
    if (holding !== null) return { kind: "held", until: holding };
    return turnOwed(tendy) ? OWED : now;
  };

  let starters: {
    readonly doc: Doc | null;
    readonly revision: number;
    readonly finishingVer: number | null;
    readonly of: ReadonlyMap<TendyId, readonly TendyId[]>;
  } | null = null;

  const EMPTY_TENDIES: readonly TendyId[] = [];

  const startedBy = (tendy: TendyId): readonly TendyId[] => {
    const doc = writer.doc();
    const rev = rosterRevision.now();
    const finishingKeys = directKeysUnderIfIndexed(doc, "finishing/");
    if (finishingKeys !== null && finishingKeys.length === 0) {
      starters = null;
      return EMPTY_TENDIES;
    }
    const finishingVer = sectionVersion(doc, "finishing/");
    if (
      starters !== null &&
      starters.revision === rev &&
      (finishingVer !== null
        ? starters.finishingVer === finishingVer
        : starters.doc === doc)
    ) {
      return starters.of.get(tendy) ?? EMPTY_TENDIES;
    }
    const of = new Map<TendyId, TendyId[]>();
    if (finishingKeys !== null) {
      for (let i = 0; i < finishingKeys.length; i += 1) {
        const key = finishingKeys[i]!;
        const id = key.slice("finishing/".length) as TendyId;
        const record = find(id);
        if (record === null || record.kind !== "live") continue;
        const part = finishingIn(doc, id);
        if (part !== "none" && part.starter !== null) {
          const list = of.get(part.starter);
          if (list === undefined) of.set(part.starter, [id]);
          else list.push(id);
        }
      }
    } else {
      const liveList = alive();
      for (let i = 0; i < liveList.length; i += 1) {
        const one = liveList[i]!;
        const part = finishingIn(doc, one.id);
        if (part !== "none" && part.starter !== null) {
          const list = of.get(part.starter);
          if (list === undefined) of.set(part.starter, [one.id]);
          else list.push(one.id);
        }
      }
    }
    starters = {
      doc: finishingVer === null ? doc : null,
      revision: rev,
      finishingVer,
      of,
    };
    return starters.of.get(tendy) ?? EMPTY_TENDIES;
  };

  const worksInBackground = (tendy: TendyId): boolean =>
    conversations.of(tendy)?.background() === "running";

  const ownWork = (tendy: TendyId): WorkState | null => {
    const now = turnState(tendy);
    if (now.kind !== "idle") return now;
    if (conversations.of(tendy)?.pace().kind === "waits") return PACED;
    return worksInBackground(tendy)
      ? { kind: "waits", forStep: BACKGROUND_WORK }
      : null;
  };

  const executing = (tendy: TendyId): boolean => ownWork(tendy) !== null;

  const missedOf = (tendy: TendyId): WorkState | null => {
    const kept = finishingIn(writer.doc(), tendy);
    const stall = finishedOf(kept).stall;
    if (kept === "none" || stall === null) return null;
    const starter =
      kept.starter === null || (stall.of !== null && !stallTold(kept))
        ? null
        : find(kept.starter);
    const owedTo = starter?.kind === "live" ? starter.name : null;
    return {
      kind: "missed",
      owes: owedWords(kept, stall),
      owedTo,
      failure: stall.failure,
      at: stall.at,
    };
  };

  const promiseHeld = promiseHolder(
    (toolkit) => options.registry().toolkit(toolkit) !== null,
    (entry) => [
      ...options.holding.holds(entry).toolkits,
      ...heldByAll(options.registry()),
    ],
  );

  const rests = restsOn({
    entry: (tendy) => {
      const record = find(tendy);
      return record === null || record.kind !== "live"
        ? null
        : rosterEntryWith(record, writer.doc(), IDLE, options.names);
    },
    snooze: (tendy) => {
      const record = find(tendy);
      return record === null || record.kind !== "live"
        ? null
        : snoozeOf(record);
    },
    name: (tendy) => {
      const record = find(tendy);
      return record === null || record.kind !== "live" ? null : record.name;
    },
    own: ownWork,
    background: worksInBackground,
    approving: options.approving,
    started: startedBy,
    holder: promiseHeld,
    when: (until) =>
      whenWords(until, stampOf(world.clock.now()), options.zone()),
    now: () => world.clock.now(),
  });

  const keptPart = (tendy: TendyId): Finishing | "none" =>
    finishingIn(writer.doc(), tendy);

  const state = (tendy: TendyId): WorkState =>
    restState(rests(tendy, keptPart), missedOf(tendy)) ?? IDLE;

  let cachedMachineRoles: {
    readonly roles: ReturnType<Registry["roles"]>;
    readonly value: Data["machineRoles"];
  } | null = null;

  const machineRolesOf = (
    roles: ReturnType<Registry["roles"]>,
  ): Data["machineRoles"] => {
    if (cachedMachineRoles?.roles === roles) return cachedMachineRoles.value;
    const value: Data["machineRoles"] = [{ machine, roles }];
    cachedMachineRoles = { roles, value };
    return value;
  };

  const line = (entry: Live): TendyLine => ({
    id: entry.id,
    name: entry.name,
    role: entry.role,
    parent: entry.parent,
    machine: entry.machine,
    helping: entry.helping,
    kept: keptHere(entry.id),
    state: state(entry.id),
    turns: entry.turns,
    result: markOf(entry.result),
  });

  const startRefusal = (
    start: TendyStart,
    by: Hand,
    asked: Asked,
  ): Refusal | null => {
    if (start.machine !== null && start.machine !== machine)
      return refusal(
        "invalid",
        `this start names ${start.machine}, and it reached ${machine}, which starts only the Tendies that run on it: the router sends a start to the machine it names, so this is the router's fault, and nothing was started`,
      );
    const role = registry().role(start.role);
    if (role === null)
      return refusal(
        {
          kind: "unknown",
          closest: closest(
            start.role,
            registry()
              .roles()
              .map((one) => one.id),
          ),
        },
        noRoleWords(start.role, startable()),
      );
    const starters =
      asked.helping !== null
        ? []
        : startersOf(registry().supervising(), start.role);
    if (starters.length > 0)
      return refusal("denied", helperStartWords(start.role, starters));
    if (TEND_PLANTS.includes(start.role))
      return refusal(
        "denied",
        `${start.role} ${TEND_GIVES_WORDS}: a Tendy or the person never starts it`,
      );
    return parentRefusal(start.parent, by, asked);
  };

  const helperParent = (name: string, helping: ToolkitId): Refusal =>
    refusal(
      "denied",
      `${name} is a helper of ${helping}, and a helper has no Tendies under it: start it in another garden`,
    );

  const farParentRefusal = (
    far: RosterEntry,
    by: Hand,
    stands: boolean,
  ): Refusal | null => {
    if (by.kind !== "person" && !stands)
      return refusal(
        "denied",
        `${far.name} runs on ${far.machine}, so a Tendy under it starts on ${far.machine}: on ${machine} only a Tendy that stands under it starts one beside itself, or a supervisor's helper starts`,
      );
    return far.helping === null ? null : helperParent(far.name, far.helping);
  };

  const startElsewhereWords = (by: Hand): string => {
    if (by.kind !== "tendy") return "start it in a garden";
    const own = find(by.tendy);
    const far = elsewhere().find((one) => one.id === by.tendy);
    const stands =
      own !== null
        ? aboveLive(own)
        : far === undefined
          ? undefined
          : tendyAbove(far);
    if (stands === undefined) return "start it in a garden";
    if (stands === null)
      return `start it inside your own garden, under your own id ${by.tendy}`;
    return `start it beside you in the garden you stand in, ${find(stands)?.name ?? elsewhere().find((one) => one.id === stands)?.name ?? stands} (${stands})`;
  };

  const keptGardenRefusal = (
    name: string,
    garden: KeptGarden,
    act: KeptAct,
  ): Refusal | null => {
    if (act.kind === "startedIn" && act.helping !== null) return null;
    if (act.kind === "startedIn")
      return refusal(
        "invalid",
        `${intoKeptWords(name, garden)}: ${startElsewhereWords(act.by)}`,
      );
    if (act.kind === "movedInto")
      return refusal(
        "invalid",
        `${intoKeptWords(name, garden)}: give ${parentName(act.tendy)} another garden`,
      );
    return refusal(
      "denied",
      keptStaysWords(
        name,
        garden,
        act.kind === "role" ? "given another role" : act.kind,
      ),
    );
  };

  const keptPlace = (id: TendyId): KeptPlace =>
    find(id) === null ? keptElsewhere(id) : keptHere(id);

  const keptRefusal = (id: TendyId, act: KeptAct): Refusal | null => {
    const place = keptPlace(id);
    if (place.kind !== "none")
      return keptGardenRefusal(parentName(id), place, act);
    const far =
      act.kind === "startedIn" && options.backyardsElsewhere().includes(id);
    if ((id !== backyardId && !far) || act.kind === "renamed") return null;
    if (act.kind === "startedIn")
      return refusal(
        "invalid",
        `${intoBackyardWords(BACKYARD_NAME)}: ${startElsewhereWords(act.by)}`,
      );
    if (act.kind === "movedInto")
      return refusal("invalid", intoBackyardWords(BACKYARD_NAME));
    if (act.kind === "role")
      return refusal(
        "denied",
        `${parentName(id)} is this machine's Backyard: ${BACKYARD_ROLE_WORDS}`,
      );
    return refusal("denied", backyardStaysWords(act.kind));
  };

  const parentRefusal = (
    id: TendyId,
    by: Hand,
    asked: Asked,
  ): Refusal | null => {
    const moving = homeStill(id);
    if (moving !== null) return refusal("invalid", moving);
    const kept = keptRefusal(id, {
      kind: "startedIn",
      by,
      helping: asked.helping,
    });
    if (kept !== null) return kept;
    const own = find(id);
    const stands = asked.helping !== null || asked.beside;
    const far =
      own === null ? elsewhere().find((one) => one.id === id) : undefined;
    if (
      far !== undefined &&
      far.role === SETTINGS_ROLE &&
      asked.helping === null
    )
      return refusal(
        "invalid",
        `${keeperHoldsWords(far.name)}: ${startElsewhereWords(by)}`,
      );
    if (far !== undefined) return farParentRefusal(far, by, stands);
    const underPeer = own === null && alive().some((one) => one.parent === id);
    if (underPeer && stands) return null;
    if (underPeer && by.kind !== "person")
      return refusal(
        "denied",
        `${id} is hosted on another machine, so a Tendy under it starts there: on ${machine} only a Tendy that stands under it starts one beside itself, or a supervisor's helper starts`,
      );
    const parent = live(id);
    if (!isLive(parent)) return parent.refusal;
    return parent.helping === null
      ? null
      : helperParent(parent.name, parent.helping);
  };

  const gardenName = (garden: TendyId): string | null => {
    if (garden === root()) return null;
    return (
      find(garden)?.name ??
      elsewhere().find((one) => one.id === garden)?.name ??
      null
    );
  };

  const unplaced = (): readonly string[] =>
    registry()
      .roles()
      .filter((info) => info.pickable && info.worksIn === "folder")
      .map((info) => info.id);

  const choosesFor = (chooser: TendyId, garden: TendyId): string | null => {
    if (garden === root()) return null;
    if (garden === chooser) return "own";
    const found = find(garden);
    return found !== null && aboveLive(found) === chooser ? found.name : null;
  };

  const readerOf = (by: Hand, garden: TendyId): Reader =>
    by.kind === "tendy"
      ? {
          kind: "tendy",
          chooses: choosesFor(by.tendy, garden),
          roles: unplaced(),
        }
      : PERSON_READS;

  const placeIn = (role: Role, garden: TendyId, reader: Reader): Placing =>
    placeOf(role, garden, setting, gardenName, reader);

  type CheckedOut =
    { readonly kind: "checked-out"; readonly at: string | null } | Refused;

  const reads = (role: RoleId): boolean =>
    registry().role(role)?.worksIn.kind === "reading";

  const freshlyPinned = new Map<
    TendyId,
    { readonly remote: Remote; readonly commit: CommitId }
  >();

  const pinnedOut = async (
    entry: Kept,
    remote: Remote | null,
    reads: ReadingAt,
    signal: AbortSignal | null,
  ): Promise<CheckedOut> => {
    if (reads.kind === "commit" && remote === null)
      return refusedWith(
        "invalid",
        `${entry.name} was not started at ${reads.commit}, as its garden has no repository`,
      );
    const read = await worktrees.read(entry.id, remote, reads, signal);
    if (
      reads.kind === "commit" &&
      remote !== null &&
      (read.kind === "placed" || read.kind === "refreshed")
    )
      freshlyPinned.set(entry.id, { remote, commit: reads.commit });
    if (
      reads.kind === "tip" ||
      read.kind === "placed" ||
      read.kind === "refreshed"
    )
      return { kind: "checked-out", at: read.at };
    await unreading(entry);
    return refusedWith(
      "unreachable",
      `${entry.name} was not started, as its checkout of ${remote} could not be put at ${reads.commit}: ${read.kind === "folder" ? "its folder was left empty" : read.why}`,
    );
  };

  const checkedOut = async (
    entry: Kept,
    place: Place,
    failed: (remote: Remote, why: string) => string,
    from: BranchFrom,
    reads: ReadingAt,
    signal: AbortSignal | null,
  ): Promise<CheckedOut> => {
    if (reads.kind === "commit" && place.kind !== "reading")
      return refusedWith(
        "invalid",
        `${entry.name} reads no checkout of its own, so there is none to put at a commit`,
      );
    if (place.kind === "reading")
      return pinnedOut(entry, place.remote, reads, signal);
    if (place.kind === "given") return { kind: "checked-out", at: place.at };
    if (place.kind !== "worktree") return { kind: "checked-out", at: null };
    const branch = parseBranch(entry.id);
    if (typeof branch !== "string")
      return refusedWith(
        "invalid",
        failed(place.remote, `its id ${entry.id} cannot name a branch`),
      );
    const answer = await worktrees
      .checkout(entry.id, { remote: place.remote, branch, from }, signal)
      .catch(
        (error: unknown) =>
          ({ kind: "refused", why: thrownWords(error) }) as const,
      );
    if (answer.kind === "checked-out")
      return { kind: "checked-out", at: answer.worktree.at };
    const why =
      answer.kind === "branch-held"
        ? `its branch is checked out for ${answer.by}`
        : faultWords(answer);
    return refusedWith(
      answer.kind === "branch-held" ? "invalid" : "unreachable",
      failed(place.remote, why),
    );
  };

  const notStarted =
    (entry: Live) =>
    (remote: Remote, why: string): string =>
      `${entry.name} was not started, as its worktree of ${remote} could not be checked out: ${why}`;

  const heldAt = (at: string, tendy: TendyId): Worktree => ({
    at,
    branch: parseBranch(tendy) as Branch,
  });

  const unreading = async (entry: Kept): Promise<GaveUp> => {
    freshlyPinned.delete(entry.id);
    const gave = await worktrees.unread(entry.id);
    if (gave.kind === "failed")
      report(
        `giving back the checkout ${gave.at} of ${entry.name}`,
        new Error(gave.why),
      );
    return gave;
  };

  const ownFolder = (entry: Kept): boolean =>
    givenFolderIn(writer.doc(), entry.id) !== null;

  const givingUp = async (entry: Kept, at: string): Promise<GaveUp> => {
    if (reads(entry.role)) return unreading(entry);
    const gave = await worktrees.giveUp(
      heldAt(at, entry.id),
      "refuse",
      null,
      () => true,
    );
    if (
      gave.kind === "failed" ||
      gave.kind === "oversized" ||
      gave.kind === "nested"
    )
      report(
        `giving up the worktree ${at} of ${entry.name}`,
        new Error(gave.why),
      );
    const given = givenOf(gave);
    if (given.kind !== "kept" && given.changes !== null)
      options.log({
        kind: "worktree",
        reason: "kept",
        subject: at,
        words: `${at} of ${entry.name} removed: ${changesWords(given.changes)}`,
      });
    return gave;
  };

  const releasing = async (entry: Live): Promise<void> => {
    if (entry.worktree === null || ownFolder(entry)) return;
    await givingUp(entry, entry.worktree);
  };

  const NOT_STARTED = "The new Tendy was not started";

  const placeGiven = async (
    role: Role,
    works: Exclude<StartWorks, { readonly kind: "garden" }>,
  ): Promise<Placing> =>
    works.kind === "folder"
      ? folderPlace(works.at, worktrees, NOT_STARTED)
      : givenPlace(
          role,
          works.repository,
          await options.repositoriesHeld(),
          worktrees,
          NOT_STARTED,
        );

  const answeredPreparing = (entry: Live, forStep: string): Answer =>
    doneAll({
      started: entry.id,
      preparing: preparingWords(entry.name, forStep),
    });

  const askedAgain = (start: TendyStart, by: Hand): Answer | null => {
    if (start.name === null) return null;
    for (const [id, { asked, remote }] of preparing) {
      const entry = records.get(id);
      if (
        entry?.kind === "live" &&
        asked !== null &&
        sameHand(entry.startedBy, by) &&
        sameJson(asked as unknown as Json, start as unknown as Json)
      )
        return answeredPreparing(entry, repositoryReady(remote));
    }
    return null;
  };

  const fetchedFor = (place: Place): Remote | null =>
    place.kind === "worktree" || place.kind === "reading" ? place.remote : null;

  type Admitted = {
    readonly kind: "admitted";
    readonly role: Role;
    readonly given: string | null;
  };

  const admittedStart = (
    start: TendyStart,
    by: Hand,
    asked: Asked,
  ): Admitted | Answer => {
    const fence = fenced();
    if (fence !== null) return refused("invalid", fence);
    const refusing = startRefusal(start, by, asked);
    if (refusing !== null) return { kind: "refused", refusal: refusing };
    const chooser = chooserOf(by, asked.pressed);
    const choosing =
      start.works.kind !== "repository" ||
      chooser.kind !== "tendy" ||
      besideOf(start, chooser)
        ? null
        : chooserRefusal(rosterNow(), chooser.tendy, start.parent);
    if (choosing !== null) return refused("denied", choosing);
    const same = askedAgain(start, by);
    if (same !== null) return same;
    const given = start.name === null ? null : tidiedName(start.name);
    const misnamed =
      given === null ? null : refusedName(given, "the new Tendy", null);
    if (misnamed !== null) return refused("invalid", misnamed);
    return { kind: "admitted", role: registry().role(start.role)!, given };
  };

  const started = async (
    start: PersonStart,
    by: Hand,
    asked: Asked,
  ): Promise<Answer> => {
    const admitted = admittedStart(start, by, asked);
    if (admitted.kind !== "admitted") return admitted;
    const { role, given } = admitted;
    const place =
      start.works.kind === "garden"
        ? placeIn(role, start.parent, readerOf(by, start.parent))
        : await placeGiven(role, start.works);
    if (place.kind === "refused") return place;
    if (start.choice && (by.kind !== "person" || start.route !== null))
      return refused(
        "denied",
        "A model choice belongs to the person starting this Tendy.",
      );
    const picked: PinnedOn | null = start.choice
      ? { kind: "choice", ...start.choice }
      : start.route === null
        ? null
        : { kind: "route", route: start.route };
    const spawn = models.startSpawn(
      start.parent,
      start.role,
      picked === null ? null : { on: picked, by: chooserOf(by, asked.pressed) },
      askerOf(by),
    );
    if (spawn.kind === "refused")
      return { kind: "refused", refusal: spawn.refusal };
    const forking =
      asked.fork === null
        ? null
        : forkRefusal(asked.fork.starter, spawn.route, start.role);
    if (forking !== null) return forking;
    const id = TendyId.spelled(`t-${world.ids.mint()}`);
    const entry: Live = {
      kind: "live",
      id,
      name: given ?? minted(id),
      role: start.role,
      parent: start.parent,
      machine: start.machine ?? machine,
      startedAt: at(),
      startedBy: by,
      brief: start.brief,
      conversation: null,
      routes: { home: spawn.route, on: spawn.route },
      worktree: null,
      helping: asked.helping,
      reach: start.reach,
      turns: 0,
      result: null,
      proposedName: null,
      standing: NO_STANDING,
      generation: 0,
    };
    launching.set(entry.id, entry);
    if (asked.fork !== null) calledFork(asked.fork.starter, entry.id);
    const remote = fetchedFor(place);
    const stop = new AbortController();
    if (remote !== null)
      preparing.set(entry.id, { remote, asked: start, stop });
    const checkingOut = checkedOut(
      entry,
      place,
      notStarted(entry),
      "kept-or-default",
      start.reads,
      stop.signal,
    );
    // A supervisor speaks to its helper as soon as the start answers, so a helper's start waits for its folder.
    const checkout =
      remote === null || asked.helping !== null
        ? await checkingOut
        : await within<CheckedOut | { readonly kind: "preparing" }>(
            world.clock,
            PREPARING_AFTER_MS,
            checkingOut,
            () => ({ kind: "preparing" }),
          );
    const waitsFor = checkout.kind === "preparing" ? remote : null;
    if (waitsFor === null) preparing.delete(entry.id);
    if (checkout.kind === "refused") {
      launchEnded(entry.id);
      uncall(asked.fork === null ? null : asked.fork.starter, entry.id);
      return checkout;
    }
    const placed = {
      ...launching.get(entry.id)!,
      worktree: checkout.kind === "preparing" ? null : checkout.at,
    };
    launching.set(entry.id, placed);
    const held = startingHeld(placed);
    const launched =
      asked.fork === null && waitsFor === null
        ? await runs.launch({
            tendy: entry.id,
            tools: callsOf(held),
            worktree: placed.worktree,
            skills: held.skills,
            brief: entry.brief,
            route: spawn.route,
            home: spawn.route,
            resume: null,
            history: "new",
          })
        : null;
    if (launched !== null && launched.kind === "refused") {
      if (place.kind !== "given") await releasing(placed);
      launchEnded(entry.id);
      return {
        kind: "refused",
        refusal: refusal(
          "unreachable",
          `${entry.name} was not started in the role ${role.id}: ${launched.why}`,
        ),
      };
    }
    const listed = await inTurn(async () => {
      const written = launching.get(entry.id)!;
      await writer.commit(
        () =>
          new Map<PartKey, Json | null>([
            [INDEX, { ids: [...order, entry.id] }],
            [keyOf(entry.id), written],
            ...(picked?.kind === "choice"
              ? models.initialChoice(entry.id, picked, by, spawn.route)
              : []),
            readsPart(entry.id, start.reads),
            folderPart(entry.id, place.kind === "given" ? place.at : null),
            ...(start.works.kind === "repository"
              ? [
                  [
                    gardenPart(entry.id),
                    { [REPOSITORY]: start.works.repository },
                  ] as const,
                ]
              : []),
            ...partAtStart(written, start.tells, by),
            ...(asked.claim === null ? [] : [asked.claim(entry.id)]),
            ...(asked.fork === null
              ? []
              : [[forkKey(entry.id), { of: asked.fork.starter }] as const]),
            ...(waitsFor === null ? [] : [preparingPart(entry.id, waitsFor)]),
          ]),
      );
      const latest = launching.get(entry.id)!;
      records.set(entry.id, latest);
      order.push(entry.id);
      revised();
      launchEnded(entry.id);
      return { written, latest };
    }).catch((error: unknown) => thrownWords(error));
    if (typeof listed === "string") {
      preparing.delete(entry.id);
      if (waitsFor !== null)
        options.background(
          `giving back the worktree of ${entry.name}, which was not started`,
          async () => {
            const late = await checkingOut;
            if (late.kind !== "refused")
              await releasing({ ...placed, worktree: late.at });
          },
        );
      await runs.end(entry.id, { kind: "tend" });
      if (place.kind !== "given") await releasing(placed);
      launchEnded(entry.id);
      uncall(asked.fork === null ? null : asked.fork.starter, entry.id);
      return refused(
        "unreachable",
        `${entry.name} was not started: its record could not be kept, so its run was stopped (${listed})`,
      );
    }
    const { written, latest } = listed;
    if (picked !== null && picked.kind !== "choice")
      await pinnedAtStart(latest, picked, by);
    // A process can open before its Tendy and personal lock are committed.
    // Only the committed choice can schedule a return to a subscription.
    if (launched?.kind === "launched") options.watchProviders(entry.id);
    if (latest !== written)
      await write(latest).catch((error: unknown) =>
        report(`keeping the record of ${entry.name}`, error),
      );
    touched();
    if (waitsFor !== null) {
      beginsOnceReady(
        latest,
        { remote: waitsFor, asked: start, stop },
        checkingOut,
        asked.pressed,
      );
      return answeredPreparing(latest, repositoryReady(waitsFor));
    }
    if (asked.fork === null)
      await briefed(
        latest,
        { by, pressed: asked.pressed, from: "here" },
        launched?.kind === "waits",
      );
    else if (!turnRuns(asked.fork.starter)) waitForForks(asked.fork.starter);
    if (launched?.kind === "waits")
      return answeredPreparing(latest, answerNeeded(launched.project));
    return done("started", entry.id);
  };

  const startDraft = async (
    { name: asked, role, parent }: DraftStart,
    by: Hand,
    opening: Opening,
  ): Promise<Answer> => {
    const start: TendyStart = {
      name: asked,
      role,
      parent,
      brief: "",
      machine,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: TIP,
      tells: "starter",
      reach: "all",
    };
    const admitted = admittedStart(start, by, {
      helping: null,
      pressed: null,
      claim: null,
      beside: besideOf(start, by),
      fork: null,
    });
    if (admitted.kind !== "admitted") return admitted;
    const place = placeIn(admitted.role, parent, readerOf(by, parent));
    if (place.kind === "refused") return place;
    const id = TendyId.spelled(`t-${world.ids.mint()}`);
    const name = admitted.given ?? minted(id);
    const entry: Live = {
      kind: "live",
      id,
      name,
      role,
      parent,
      machine,
      startedAt: at(),
      startedBy: by,
      brief: "",
      conversation: null,
      routes: null,
      worktree: null,
      helping: null,
      reach: start.reach,
      turns: 0,
      result: null,
      proposedName: null,
      standing: NO_STANDING,
      generation: 0,
    };
    launching.set(id, entry);
    const outcome: { refusing: Answer | null } = { refusing: null };
    const failed = await inTurn(async () => {
      await writer.commit((doc) => {
        const board = opening(doc, id);
        if (board.kind === "refused") {
          outcome.refusing = board.answer;
          return new Map();
        }
        return new Map<PartKey, Json | null>([
          [INDEX, { ids: [...order, id] }],
          [keyOf(id), entry],
          draftPart(id),
          ...board.parts,
        ]);
      });
      if (outcome.refusing !== null) return null;
      records.set(id, launching.get(id)!);
      order.push(id);
      revised();
      return null;
    }).catch((error: unknown) => thrownWords(error));
    launchEnded(id);
    if (failed !== null)
      return refused(
        "unreachable",
        `${name} was not started: its record could not be kept (${failed})`,
      );
    if (outcome.refusing !== null) return outcome.refusing;
    touched();
    return done("started", id);
  };

  const notBegun = (tendy: TendyId): boolean =>
    beginning.pending.has(tendy) || isDraft(tendy);

  // Drafts whose first words are the person's, until those words are heard.
  const firstWords = new Map<TendyId, number>();

  const waitsToBegin = (tendy: TendyId): boolean =>
    notBegun(tendy) || firstWords.has(tendy);

  // A null brief asks only who may write on it.
  const prepareRefusal = (
    entry: Live,
    asked: Pick<BriefFrom, "by" | "pressed">,
    brief: string | null,
  ): Answer | null => {
    const by = chooserOf(asked.by, asked.pressed);
    const above = aboveLive(entry);
    return (
      options.prepareRefusal(by, rosterEntry(entry), brief) ??
      preparerRefusal(
        {
          name: entry.name,
          startedBy: entry.startedBy,
          above: above === null ? null : { id: above, name: parentName(above) },
        },
        by,
      )
    );
  };

  const cardRefusal: Tendies["cardRefusal"] = (tendy, by, pressed) => {
    const entry = live(tendy);
    if (!isLive(entry)) return entry;
    return isDraft(tendy)
      ? prepareRefusal(entry, { by, pressed }, null)
      : refused("invalid", begunCardWords(entry.name));
  };

  const boardTold = async (tendy: TendyId): Promise<void> => {
    const cards = options.cards(tendy);
    if (cards.length > 0)
      await conversations.fyi(tendy, {
        by: TEND_HAND,
        words: cardsHeldWords(cards),
        kind: "fyi",
        id: null,
        goes: "after",
        files: [],
        pointed: [],
        letter: null,
        pressed: null,
        from: "here",
        seen: null,
      });
  };

  const beganBy = ({ by, pressed }: BriefFrom): string => {
    const hand = chooserOf(by, pressed);
    if (hand.kind === "tendy") return parentName(hand.tendy);
    return hand.kind === "person" ? "The person" : "Tend";
  };

  /** Tells one that is awake, or keeps it for one that waits for an answer. */
  const toldOrKept = async (
    entry: Live,
    delivery: Delivery,
    waits: boolean,
    unheard: string,
  ): Promise<Delivered> => {
    if (!waits)
      return (
        conversations.of(entry.id)?.deliver(delivery) ??
        refusedWith("gone", unheard)
      );
    const kept = await conversations.keepWords(entry.id, delivery);
    // The answer may have come before there was anything to go on with.
    if (asksAbout(entry.id) === null)
      options.background(`going on with ${entry.name}`, () => goesOn(entry.id));
    return kept;
  };

  const cardsBriefed = async (
    entry: Live,
    asked: BriefFrom,
    waits: boolean,
  ): Promise<void> => {
    const cards = options.cards(entry.id);
    if (cards.length === 0)
      return conversations.note(entry.id, cardsGoneWords(entry.name));
    const words = cardsAreTheBriefWords(beganBy(asked), cards);
    const delivered = await toldOrKept(
      entry,
      {
        by: TEND_HAND,
        words,
        kind: "mail",
        id: null,
        goes: "now",
        files: [],
        pointed: [],
        letter: { words, about: ABOUT_NOTHING },
        pressed: null,
        from: "here",
        seen: null,
      },
      waits,
      "its program ended before its cards reached it",
    );
    if (delivered.kind === "refused")
      await conversations.note(
        entry.id,
        `Tend did not tell ${entry.name} to do what its cards say, so it rests until it is told something: ${delivered.refusal.why}`,
      );
  };

  // A null brief is followed by the person's own words.
  const leavesDraft = async (
    entry: Live,
    brief: string | null,
    asked: BriefFrom,
  ): Promise<Answer | null> =>
    beginning.run(entry.id, async () => {
      const fence = fenced();
      if (fence !== null) return refused("invalid", fence);
      const refusing = await begunNow(entry, brief ?? "").catch(
        (error: unknown) =>
          refusedWith(
            "unreachable",
            stillDraftWords(
              entry.name,
              `its record could not be kept (${thrownWords(error)})`,
            ),
          ),
      );
      if (refusing?.kind === "refused") return refusing;
      const waits = refusing !== null;
      const begun = live(entry.id);
      if (!isLive(begun)) return begun;
      if (brief?.trim() === "") {
        await cardsBriefed(begun, asked, waits);
      } else {
        await boardTold(entry.id);
        await briefed(begun, asked, waits);
      }
      return waits && brief !== null
        ? answeredPreparing(begun, answerNeeded(refusing.project))
        : null;
    });

  const begunNow = async (
    entry: Live,
    brief: string,
  ): Promise<Refused | Extract<Woken, { readonly kind: "waits" }> | null> => {
    const { id } = entry;
    if (!draftIn(writer.doc(), id)) return null;
    const role = registry().role(entry.role);
    if (role === null)
      return refusedWith("invalid", noRoleWords(entry.role, startable()));
    const garden = gardenOf(entry);
    const place = placeIn(role, garden, readerOf(entry.startedBy, garden));
    if (place.kind === "refused") return place;
    const checkout = await checkedOut(
      entry,
      place,
      notStarted(entry),
      "kept-or-default",
      TIP,
      null,
    );
    if (checkout.kind === "refused") return checkout;
    const placed: Live = { ...entry, brief, worktree: checkout.at };
    const draftAgain = async (): Promise<void> => {
      await releasing(placed);
      await keep(id, (was) => ({
        ...was,
        brief: "",
        routes: null,
        worktree: null,
      }));
    };
    try {
      await keep(id, (was) => ({
        ...was,
        brief,
        routes: null,
        worktree: checkout.at,
      }));
      const now = live(id);
      if (!isLive(now)) {
        await releasing(placed);
        return now;
      }
      const woken = await relaunch(now, "new");
      const after = live(id);
      if (!isLive(after)) return after;
      // A daemon that is stopping leaves it a draft for the next.
      if (!runs.accepting())
        return refusedWith(
          "unreachable",
          stillDraftWords(entry.name, "Tend is stopping"),
        );
      if (woken.kind === "asleep") {
        await draftAgain();
        return refusedWith(
          "unreachable",
          stillDraftWords(entry.name, woken.why),
        );
      }
      await writer.commit(() =>
        isLive(live(id))
          ? new Map<PartKey, Json | null>([
              ...partAtStart(after, "starter", after.startedBy),
              [draftKey(id), null],
            ])
          : new Map(),
      );
      return woken.kind === "waits" ? woken : null;
    } catch (error) {
      if (isLive(live(id))) {
        await runs.end(id, TEND_HAND);
        await draftAgain();
      }
      throw error;
    }
  };

  const begin = async (
    tendy: TendyId,
    brief: string,
    asked: BriefFrom,
  ): Promise<Answer> => {
    const entry = live(tendy);
    if (!isLive(entry)) return entry;
    const begun = (): Answer => refused("invalid", notADraftWords(entry.name));
    if (!notBegun(tendy)) return begun();
    const refusing = prepareRefusal(entry, asked, brief);
    if (refusing !== null) return refusing;
    const first = beginning.pending.get(tendy);
    if (first !== undefined) return (await first) ?? begun();
    if (brief.trim() === "" && options.cards(tendy).length === 0)
      return refused("invalid", nothingToGoOnWords(entry.name));
    const held = await leavesDraft(entry, brief, asked);
    // Lets in the mail that waited for it to begin.
    touched();
    return held ?? done("begun", tendy);
  };

  const placedOnceReady = (
    entry: Live,
    remote: Remote,
    signal: AbortSignal,
  ): Promise<CheckedOut> =>
    checkedOut(
      entry,
      { kind: reads(entry.role) ? "reading" : "worktree", remote },
      notStarted(entry),
      "kept-or-default",
      readsIn(writer.doc(), entry.id),
      signal,
    );

  const beginsOnceReady = (
    entry: Live,
    { remote, stop }: Preparing,
    checkingOut: Promise<CheckedOut>,
    pressed: Pressed | null,
  ): void =>
    options.background(`starting ${entry.name}`, async (signal) => {
      const stopping = (): void => stop.abort(signal.reason);
      signal.addEventListener("abort", stopping, { once: true });
      if (signal.aborted) stopping();
      const begins = async (
        placing: Promise<CheckedOut>,
      ): Promise<"over" | "again"> =>
        begunWhenReady(entry, await placing, pressed);
      try {
        let placing = checkingOut;
        while (
          (await begins(placing).catch((error: unknown) => {
            report(`starting ${entry.name} once ${remote} is ready`, error);
            return "again";
          })) === "again"
        ) {
          await sleep(world.clock, PREPARED_AGAIN_MS, stop.signal);
          placing = placedOnceReady(entry, remote, stop.signal);
        }
      } catch (error) {
        if (!stop.signal.aborted) throw error;
      } finally {
        signal.removeEventListener("abort", stopping);
        preparing.delete(entry.id);
        touched();
      }
    });

  const begunWhenReady = async (
    asked: Live,
    checkout: CheckedOut,
    pressed: Pressed | null,
  ): Promise<"over" | "again"> => {
    const { id } = asked;
    const giveBack = async (): Promise<"over"> => {
      if (checkout.kind !== "refused")
        await releasing({ ...asked, worktree: checkout.at });
      return "over";
    };
    // A daemon that is stopping leaves it to the next, which finds its part.
    if (!runs.accepting()) return "over";
    if (!isLive(live(id))) return giveBack();
    if (preparingIn(writer.doc(), id) === null) return "over";
    if (conversations.edge(id) !== null) return preparedNow(id);
    if (checkout.kind === "refused")
      return couldNotBegin(asked, checkout.refusal.why);
    await keep(id, (was) => ({ ...was, worktree: checkout.at }));
    const entry = live(id);
    if (!isLive(entry)) return giveBack();
    const starter = forkIn(writer.doc(), id);
    if (starter !== null) {
      await preparedNow(id);
      preparing.delete(id);
      if (!turnRuns(starter)) waitForForks(starter);
      return "over";
    }
    let waits = false;
    if (runs.live(id) === null) {
      const woken = await relaunch(entry, "new");
      if (!runs.accepting()) return "over";
      waits = woken.kind === "waits";
      if (woken.kind === "asleep") return couldNotBegin(entry, woken.why);
    }
    // Cleared first, so its brief is sent once at most, and mail that came meanwhile never stands in for it.
    await preparedNow(id);
    await briefed(entry, { by: entry.startedBy, pressed, from: "here" }, waits);
    return "over";
  };

  const preparedNow = async (id: TendyId): Promise<"over"> => {
    await writer.commit(() => new Map([[preparingKey(id), null]]));
    return "over";
  };

  const couldNotBegin = async (
    entry: Live,
    why: string,
  ): Promise<"over" | "again"> => {
    const ended = await end(entry.id, TEND_HAND, why);
    if (ended.kind === "refused") {
      report(
        `ending ${entry.name}, which could not begin, so Tend tries again`,
        new Error(ended.refusal.why),
      );
      return "again";
    }
    const { startedBy: by } = entry;
    const own = by.kind === "tendy";
    const tells = own ? by.tendy : entry.parent;
    if (tells === null) return "over";
    const words = own
      ? couldNotBeginWords(entry.role, why)
      : personsCouldNotBeginWords(entry.role, why);
    const told = await options
      .mail(tells, words, `unbegun/${entry.id}`)
      .catch((error: unknown) => refused("unreachable", thrownWords(error)));
    if (told.kind === "refused")
      report(
        `telling ${tells} that ${entry.name} could not begin`,
        new Error(told.refusal.why),
      );
    return "over";
  };

  const goesOnPreparing = (): void =>
    alive().forEach((entry) => {
      const remote = preparingIn(writer.doc(), entry.id);
      if (remote === null || preparing.has(entry.id) || ending.has(entry.id))
        return;
      const own = { remote, asked: null, stop: new AbortController() };
      preparing.set(entry.id, own);
      beginsOnceReady(
        entry,
        own,
        conversations.edge(entry.id) === null
          ? placedOnceReady(entry, remote, own.stop.signal)
          : Promise.resolve({ kind: "checked-out", at: entry.worktree }),
        null,
      );
    });

  const pinnedAtStart = async (
    entry: Live,
    on: PinnedOn,
    by: Hand,
  ): Promise<void> => {
    const pinned = await models
      .pin(entry.id, entry.role, on, by)
      .catch((error: unknown): Answer =>
        refused("unreachable", thrownWords(error)),
      );
    if (pinned.kind === "refused")
      report(
        `pinning ${entry.name} on the route it was started on`,
        new Error(pinned.refusal.why),
      );
  };

  const briefed = async (
    entry: Live,
    { by, pressed, from }: BriefFrom,
    waits: boolean,
  ): Promise<void> => {
    if (entry.helping !== null) return;
    // Delivering a brief already waits for the initial read. An empty start
    // must not report success earlier while its first tool would be refused.
    if (entry.brief.trim() === "") {
      await conversations.of(entry.id)?.initialRead;
      return;
    }
    const delivered = await toldOrKept(
      entry,
      {
        by,
        words: entry.brief,
        kind: "words",
        id: null,
        goes: "now",
        files: [],
        pointed: [],
        letter: null,
        pressed,
        from,
        seen: null,
      },
      waits,
      "its program ended before its brief reached it",
    );
    if (delivered.kind !== "refused") return;
    await conversations.note(
      entry.id,
      `Tend did not send ${entry.name} its brief, so it rests until it is told something: ${delivered.refusal.why}`,
    );
  };

  const askerOf = (by: Hand): Asker => {
    if (by.kind !== "tendy") return { kind: "person" };
    const own = find(by.tendy);
    return {
      kind: "tendy",
      runsOn:
        own?.kind === "live"
          ? (own.conversation?.program ?? own.routes?.on.program ?? null)
          : null,
    };
  };

  const startWith = (
    start: TendyStart,
    by: Hand,
    helping: ToolkitId | null,
    pressed: Pressed | null,
    claim: Claim | null,
    fork: Forking,
  ): Promise<Answer> =>
    started(start, by, {
      helping,
      pressed,
      claim,
      beside: besideOf(start, by),
      fork,
    });

  const besideOf = (start: TendyStart, by: Hand): boolean =>
    by.kind === "tendy" &&
    (start.parent === by.tendy ||
      alive().some(
        (one) => one.id === by.tendy && aboveLive(one) === start.parent,
      ) ||
      elsewhere().some(
        (one) => one.id === by.tendy && tendyAbove(one) === start.parent,
      ));

  const startForked = (
    start: TendyStart,
    starter: TendyId,
  ): Promise<Answer> => {
    const by: Hand = { kind: "tendy", tendy: starter };
    return started(start, by, {
      helping: null,
      pressed: null,
      claim: null,
      beside: besideOf(start, by),
      fork: { starter },
    });
  };

  const forkRefusal = (
    of: TendyId,
    runsOn: Route,
    role: RoleId,
  ): Refused | null => {
    const starter = live(of);
    if (!isLive(starter)) return starter;
    const held =
      starter.conversation?.program ??
      starter.routes?.on.program ??
      runsOn.program;
    if (held !== runsOn.program)
      return refusedWith(
        "invalid",
        otherProgramWords(starter.name, held, role, runsOn.program),
      );
    return runs.forks(of, runsOn)
      ? null
      : refusedWith("invalid", cannotForkWords(held, role, starter.name));
  };

  type Source =
    | { readonly kind: "fork"; readonly held: Held }
    | { readonly kind: "fresh"; readonly why: string };

  const sourceOf = (of: TendyId, on: Route, role: RoleId): Source => {
    const starter = live(of);
    if (!isLive(starter)) return { kind: "fresh", why: STARTER_ENDED };
    if (starter.conversation === null)
      return { kind: "fresh", why: STARTER_UNNAMED };
    if (starter.conversation.program !== on.program)
      return {
        kind: "fresh",
        why: movedWords(starter.conversation.program, role, on.program),
      };
    if (
      (starter.routes && !sameProvider(starter.routes.on, on)) ||
      !runs.forks(of, on)
    )
      return {
        kind: "fresh",
        why: cannotCarryWords(starter.conversation.program),
      };
    return { kind: "fork", held: starter.conversation };
  };

  const starterName = (of: TendyId): string => find(of)?.name ?? "its starter";

  const forkLaunched = (
    launching: Omit<Launching, "resume" | "history">,
    source: Source,
  ): Promise<Launched> =>
    runs.launch(
      source.kind === "fork"
        ? {
            ...launching,
            resume: {
              token: resumeToken(source.held.token),
              program: source.held.program,
              server: source.held.server,
            },
            history: "forked",
          }
        : { ...launching, resume: null, history: "new" },
    );

  type Taken =
    | Woken
    | { readonly kind: "unbegun"; readonly why: string; readonly note: string };

  const forkTaken = async (asked: Live, of: TendyId): Promise<Taken> => {
    await following.drain();
    const entry = live(asked.id);
    if (!isLive(entry) || forkIn(writer.doc(), entry.id) !== of)
      return { kind: "asleep", why: `${asked.name} no longer waits to start` };
    const role = registry().role(entry.role);
    if (role === null)
      return {
        kind: "asleep",
        why: `${entry.name} wears the role ${entry.role}, which is no longer in the code folder`,
      };
    const route = await routed(entry);
    if (route.kind !== "routed") return route;
    const starter = starterName(of);
    const source = sourceOf(of, route.routes.on, entry.role);
    const held = wearing.holds(rosterEntry(entry));
    const from: ForkedFrom | null =
      source.kind === "fork"
        ? { of, before: await conversations.pages(of).mark(), at: at() }
        : null;
    const launched = await forkLaunched(
      {
        tendy: entry.id,
        tools: callsOf(held),
        worktree: entry.worktree,
        skills: held.skills,
        brief: entry.brief,
        route: route.routes.on,
        home: route.routes.home,
      },
      source,
    );
    if (launched.kind === "waits") return waitsWoken(entry, launched);
    const run = runs.live(entry.id);
    if (launched.kind === "refused" || run === null) {
      const why =
        launched.kind === "refused" ? launched.why : "its run ended at once";
      const note =
        source.kind === "fresh"
          ? freshFailedWords(entry.name, starter, source.why, why)
          : `Tend did not start ${entry.name} as a fork of ${starter}: ${why}`;
      await conversations.note(entry.id, note);
      return launched.kind === "refused" && run === null && runs.accepting()
        ? { kind: "unbegun", why, note }
        : { kind: "asleep", why };
    }
    await keepHeld(entry.id);
    options.watchProviders(entry.id);
    const becoming = {
      name: entry.name,
      role: entry.role,
      opens: opensRole(run.plan.skills, run.plan.programTools),
      folder: run.plan.cwd,
      starter,
      brief: entry.brief,
    };
    const words =
      source.kind === "fork"
        ? forkedWords(becoming)
        : freshWords(becoming, source.why);
    const conversation = conversations.of(entry.id);
    const delivered =
      conversation === null
        ? refusedWith("gone", "its program ended before it heard")
        : await conversation.deliver({
            by: TEND_HAND,
            words,
            kind: "words",
            id: null,
            goes: "now",
            files: [],
            pointed: [],
            letter: null,
            pressed: null,
            from: "here",
            seen: null,
          });
    if (delivered.kind === "refused") {
      await runs.end(entry.id, TEND_HAND);
      await conversations.note(
        entry.id,
        `Tend did not send ${entry.name} its first words, so it starts again as a fork of ${starter} when ${starter}'s next turn ends or the daemon starts again: ${delivered.refusal.why}`,
      );
      return { kind: "asleep", why: delivered.refusal.why };
    }
    await writer.commit(
      () =>
        new Map<PartKey, Json | null>([
          [forkKey(entry.id), null],
          ...(from === null ? [] : [[forkedFromKey(entry.id), from] as const]),
        ]),
    );
    touched();
    return { kind: "awake" };
  };

  const takeForks = (of: TendyId): void => void takenForks(of);

  const takenForks = async (of: TendyId): Promise<void> => {
    const waiting = alive().filter(
      (one) =>
        one.machine === machine &&
        !relaunching.has(one.id) &&
        preparesFor(one.id) === null &&
        forkIn(writer.doc(), one.id) === of,
    );
    await Promise.all(
      waiting.map((entry) =>
        launchOnce(entry.id, () => forkTaken(entry, of))
          .then((taken) =>
            taken.kind === "unbegun" ? unbegun(entry.id, of, taken) : undefined,
          )
          .catch((error: unknown) =>
            report(`starting ${entry.name} as a fork of ${of}`, error),
          ),
      ),
    );
  };

  const unbegun = async (
    tendy: TendyId,
    of: TendyId,
    taken: Extract<Taken, { readonly kind: "unbegun" }>,
  ): Promise<void> => {
    const entry = live(tendy);
    if (!isLive(entry)) return;
    const ended = await end(tendy, TEND_HAND, taken.note);
    if (ended.kind === "refused")
      return report(
        `ending ${entry.name}, which could not begin`,
        new Error(ended.refusal.why),
      );
    const conversation = conversations.of(of);
    const told =
      conversation === null
        ? refusedWith("gone", "its program ended")
        : await conversation.deliver({
            by: TEND_HAND,
            words: unbegunWords(entry.name, entry.role, taken.why),
            kind: "words",
            id: null,
            goes: "now",
            files: [],
            pointed: [],
            letter: null,
            pressed: null,
            from: "here",
            seen: null,
          });
    if (told.kind === "refused")
      report(
        `telling ${starterName(of)} that ${entry.name} could not begin`,
        new Error(told.refusal.why),
      );
  };

  const start = (
    start: TendyStart,
    by: Hand,
    helping: ToolkitId | null,
  ): Promise<Answer> => startWith(start, by, helping, null, null, null);

  const finishingWhileEnding = new Map<TendyId, Finishing>();

  const keepFinishing = async (
    tendy: TendyId,
    finishing: Finishing,
  ): Promise<void> => {
    if (ending.has(tendy)) {
      finishingWhileEnding.set(tendy, finishing);
      return;
    }
    if (!isLive(live(tendy))) return;
    await writer.commit(() => new Map([finishingPart(tendy, finishing)]));
  };

  const keptAfterEnding = (tendy: TendyId): void => {
    const held = finishingWhileEnding.get(tendy);
    finishingWhileEnding.delete(tendy);
    if (held !== undefined && isLive(live(tendy)))
      options.background(`keeping how ${tendy} finished`, () =>
        keepFinishing(tendy, held),
      );
  };

  const keepPressed = async (
    tendy: TendyId,
    press: PressKept,
  ): Promise<void> => {
    if (!isLive(live(tendy)) || ending.has(tendy)) return;
    await writer.commit((doc) => pressedWith(doc, tendy, press));
  };

  const newHome = (): NewHome => {
    const runsOn = homeOn();
    if (runsOn !== null) return { kind: "runs", machine: runsOn };
    const machines = options.unanswered();
    return machines.length === 0
      ? NEW_HOME_OFFERED
      : { kind: "waiting", machines };
  };

  const homeBlocked = (): Answer | null => {
    const now = newHome();
    if (now.kind === "runs")
      return refused(
        "invalid",
        machine === DIALING_MACHINE && now.machine !== machine
          ? homeRunsThereWords(now.machine)
          : homeRunsWords(now.machine),
      );
    return now.kind === "waiting"
      ? refused("invalid", homeWaitsWords(now.machines))
      : null;
  };

  const homeStarted = async (
    by: Hand,
    initial: FirstHome | null,
  ): Promise<Answer> => {
    const blocked = homeBlocked();
    if (blocked !== null) return blocked;
    if (initial !== null && keptHomes().length > 0)
      return refused(
        "invalid",
        "This computer remembers an existing Home. Review its machines before starting another.",
      );
    const id = TendyId.spelled(`t-${world.ids.mint()}`);
    const home: Live = {
      kind: "live",
      id,
      name: minted(id),
      role: GARDENER,
      parent: null,
      machine,
      startedAt: at(),
      startedBy: by,
      brief: "",
      conversation: null,
      routes: null,
      worktree: null,
      helping: null,
      reach: "all",
      turns: 0,
      result: null,
      proposedName: null,
      standing: NO_STANDING,
      generation: 0,
    };
    try {
      await writer.commit((doc) => {
        const parts = new Map<PartKey, Json | null>([
          [INDEX, { ids: [...order, home.id] }],
          [keyOf(home.id), home],
        ]);
        parts.set(KEPT_AUTOMATIONS, true);
        parts.set(KEPT_TOOLKITS, true);
        if (initial !== null) {
          if (doc.part(HOME_PART) !== null)
            throw new Error(
              "Home already has settings. Start it manually to keep them.",
            );
          for (const [key, value] of homeSettingsOn(doc, initial.settings))
            parts.set(key, value);
        }
        return parts;
      });
    } catch (error) {
      return refused(
        "unreachable",
        `Home was not started on ${machine}: its record could not be kept (${thrownWords(error)})`,
      );
    }
    records.set(home.id, home);
    order.push(home.id);
    hostedRoot = home.id;
    revised();
    touched();
    await settingsPlanted().catch((error: unknown) =>
      report("planting the gardens Tend keeps for Settings under Home", error),
    );
    return done("started", home.id);
  };

  let cachedHomes: {
    readonly raw: Json | null;
    readonly root: TendyId | null;
    readonly homes: readonly KeptOne[];
    readonly mark: KeptMark;
    readonly away: readonly HomeAway[];
  } | null = null;

  const readKeptHomes = () => {
    const read = writer.doc().part(HOME);
    if (
      cachedHomes !== null &&
      cachedHomes.raw === read &&
      cachedHomes.root === hostedRoot
    )
      return cachedHomes;
    let homes: readonly KeptOne[];
    const each = read === null ? null : decodeWith(keptHomesCodec, read);
    if (each?.kind === "decoded") {
      homes = each.value.homes;
    } else {
      const one = read === null ? null : decodeWith(keptHomeCodec, read);
      homes =
        one?.kind === "decoded" && hostedRoot !== null
          ? [
              {
                home: hostedRoot,
                ...one.value,
                claim: UNCLAIMED,
                seenClaim: UNCLAIMED,
              },
            ]
          : [];
    }
    const mark =
      homes.find((one) => one.home === hostedRoot)?.mark ?? KEPT_RESTING;
    const away: readonly HomeAway[] = homes
      .filter((one) => one.home !== hostedRoot)
      .map((one) => ({ home: one.home, to: awayOf(one.mark) }));
    cachedHomes = { raw: read, root: hostedRoot, homes, mark, away };
    return cachedHomes;
  };

  const keptHomes = (): readonly KeptOne[] => readKeptHomes().homes;

  const keptOne = (home: TendyId): KeptOne =>
    keptHomes().find((one) => one.home === home) ?? {
      home,
      seen: 0,
      mark: KEPT_RESTING,
      claim: UNCLAIMED,
      seenClaim: UNCLAIMED,
    };

  const heldMark = (): KeptMark => readKeptHomes().mark;

  const hostedHome = (): Live | null => {
    const record =
      hostedRoot === null ? null : (records.get(hostedRoot) ?? null);
    return record?.kind === "live" ? record : null;
  };

  const markFrom = (mark: KeptMark): Mark => {
    if (mark.kind === "moving" || mark.kind === "chooses")
      return { kind: mark.kind, to: mark.to, generation: mark.generation };
    if (mark.kind === "gave") return { kind: "rests" };
    return mark;
  };

  const awayOf = (mark: KeptMark): AwayTo =>
    mark.kind === "gave"
      ? { kind: "machine", machine: mark.to }
      : { kind: "unnamed" };

  const homesAway = (): readonly HomeAway[] => readKeptHomes().away;

  const homes = (): Homes => {
    const home = hostedHome();
    const remembered = Object.fromEntries(
      keptHomes()
        .filter((one) => one.home !== home?.id)
        .map((one): [string, HomeHere] => [
          one.home,
          { kind: "none", seen: { ...one.seenClaim, generation: one.seen } },
        ]),
    );
    if (home === null) return remembered;
    const kept = keptOne(home.id);
    const at = { ...kept.claim, generation: home.generation };
    return {
      ...remembered,
      [home.id]: {
        kind: "holds",
        at,
        seen: highest({ ...kept.seenClaim, generation: kept.seen }, at),
        mark: markFrom(kept.mark),
      },
    };
  };

  const portable = (one: Live): Live => ({
    ...one,
    conversation: null,
    routes: null,
    worktree: null,
  });
  const portableEnded = (one: Ended): Ended => ({
    ...one,
    worktree: null,
    life:
      one.life.kind === "kept"
        ? { ...one.life, conversation: null, routes: null }
        : one.life,
  });
  const companions = (): readonly HomeGarden[] => [
    ...settingsHere().map((one) => ({
      id: one.id,
      record: portable(one),
      kept: keptHere(one.id),
    })),
    ...settingsArchived().map((one) => ({
      id: one.id,
      record: portableEnded(one),
      kept: keptHere(one.id),
    })),
  ];

  const homeMoving = (): HomeMoving | null => {
    const home = hostedHome();
    const mark = heldMark();
    if (home === null || (mark.kind !== "moving" && mark.kind !== "chooses"))
      return null;
    return {
      tendy: home.id,
      mark: mark.kind,
      to: mark.to,
      at: { ...keptOne(home.id).claim, generation: mark.generation },
      keys: mark.keys,
      gardens: companions(),
      record: portable({ ...home, generation: mark.generation }),
    };
  };

  const homeHeld = (): HomeHeld | null => {
    const home = hostedHome();
    return home === null
      ? null
      : {
          tendy: home.id,
          at: { ...keptOne(home.id).claim, generation: home.generation },
          record: portable(home),
          gardens: companions(),
        };
  };

  const homeStill = (tendy: TendyId): string | null => {
    if (!withHome(tendy)) return null;
    const mark = heldMark();
    if (mark.kind === "moving") return homeWritesWaitWords(mark.to);
    if (mark.kind === "chooses") return homeChoosesWords(mark.to, machine);
    return mark.kind === "arriving" ? homeArrivingWords(mark.from) : null;
  };

  const markKept = (
    mark: Mark,
    was: KeptMark,
    keys: () => readonly PartKey[],
  ): KeptMark => {
    if (mark.kind !== "moving" && mark.kind !== "chooses") return mark;
    return (was.kind === "moving" || was.kind === "chooses") &&
      was.generation === mark.generation
      ? { ...mark, keys: was.keys }
      : { ...mark, keys: [...keys()] };
  };

  const keptOf = (
    after: Homes,
    was: readonly KeptOne[],
    keys: () => readonly PartKey[],
  ): KeptHomes => ({
    homes: Object.keys(after).map((home): KeptOne => {
      const here = after[home]!;
      const before = was.find((one) => one.home === home)?.mark ?? KEPT_RESTING;
      const mark =
        here.kind === "holds"
          ? markKept(here.mark, before, keys)
          : gaveOr(before);
      return {
        home: home as TendyId,
        seen: here.seen.generation,
        mark,
        claim: claimOf(here.kind === "holds" ? here.at : here.seen),
        seenClaim: claimOf(here.seen),
      };
    }),
  });

  type Incoming = {
    home: Live;
    gardens: readonly Kept[];
    mapping: SettingsGardens | null;
  };

  const incoming = (taking: HomeTaking): Incoming | "another" | "unread" => {
    const root = readPart(taking.sent, sentHome, "the Home that was sent");
    if (
      root.kind === "refused" ||
      root.value.kind !== "live" ||
      root.value.parent !== null ||
      !root.value.id.startsWith("t-") ||
      root.value.role !== GARDENER ||
      root.value.helping !== null ||
      root.value.machine !== taking.from
    )
      return "unread";
    const home = root.value;
    if (hostedRoot !== home.id && find(home.id) !== null) return "another";
    const sent = taking.gardens;
    if (!sent.length) return { home, gardens: [], mapping: null };
    const settings = sent.find((one) => one.kept.kind === "settings");
    const jobs = sent.flatMap((one) =>
      one.kept.kind === "job" ? [{ job: one.kept.job, garden: one.id }] : [],
    );
    if (
      !settings ||
      jobs.length !== sent.length - 1 ||
      new Set(jobs.map((one) => one.job)).size !== jobs.length ||
      registry().role(SETTINGS_ROLE) === null
    )
      return "unread";
    const ids = new Set([home.id]);
    const gardens: Kept[] = [];
    for (const member of [
      settings,
      ...sent.filter((one) => one !== settings),
    ]) {
      const read = readPart(member.record, sentHome, "a garden of Home");
      if (read.kind === "refused") return "unread";
      const one = read.value;
      const life =
        one.kind === "live"
          ? one
          : one.life.kind === "kept" && member !== settings
            ? one.life
            : null;
      if (
        life === null ||
        one.id !== member.id ||
        !MINTED.test(one.id) ||
        ids.has(one.id) ||
        life.helping !== null ||
        one.role !== SETTINGS_ROLE ||
        life.startedBy.kind !== "tend" ||
        life.machine !== taking.from ||
        one.parent !== (member === settings ? home.id : settings.id)
      )
        return "unread";
      if (
        find(one.id) !== null &&
        (hostedRoot !== home.id || keptHere(one.id).kind === "none")
      )
        return "another";
      ids.add(one.id);
      gardens.push(one);
    }
    return { home, gardens, mapping: { settings: settings.id, jobs } };
  };

  const tookHome = async (
    group: Incoming,
    taking: HomeTaking,
    after: Homes,
    was: readonly KeptOne[],
    keys: () => readonly PartKey[],
  ): Promise<TendyId> => {
    const { home, gardens, mapping } = group;
    const held = after[home.id];
    const generationOf = (one: Kept): number =>
      held?.kind === "holds" ? held.at.generation : one.generation;
    const taken = [home, ...gardens].map((one): Kept => {
      if (one.kind === "live")
        return { ...portable(one), machine, generation: generationOf(one) };
      const ended = portableEnded(one);
      return {
        ...ended,
        life:
          ended.life.kind === "kept" ? { ...ended.life, machine } : ended.life,
        generation: generationOf(one),
      };
    });
    const ids = [
      ...order.filter((id) => !taken.some((one) => one.id === id)),
      ...taken.map((one) => one.id),
    ];
    await taking.placed(async () => {
      await own.commit(
        () =>
          new Map<PartKey, Json | null>([
            ...taking.parts,
            [INDEX, { ids }],
            ...taken.map((one) => [keyOf(one.id), one] as const),
            ...taken.map((one) => [movedKey(one.id), true] as const),
            ...(mapping
              ? [[SETTINGS_GARDENS, settingsGardensPart(mapping)] as const]
              : []),
            [HOME, keptOf(after, was, keys)],
            [HOME_INSTALL, null],
          ]),
      );
    });
    for (const one of taken) records.set(one.id, one);
    order.splice(0, order.length, ...ids);
    hostedRoot = home.id;
    if (mapping) {
      settingsKept = mapping;
      keptUnread = null;
    }
    revised();
    await settingsPlanted().catch((error: unknown) =>
      report("planting the gardens Tend keeps for Settings under Home", error),
    );
    return home.id;
  };

  const endedRecord = (
    entry: Live,
    parent: TendyId | null,
    by: Hand,
    why: string,
    worktree: GivenUp | null,
  ): Ended => {
    const {
      kind: _live,
      worktree: _held,
      id,
      name,
      role,
      parent: _parent,
      startedAt,
      turns,
      result,
      proposedName,
      standing,
      generation,
      reach,
      ...life
    } = entry;
    const endedAt = at();
    const said = why.trim();
    return {
      kind: "ended",
      id,
      name,
      role,
      parent,
      startedAt,
      endedAt,
      endedBy: by,
      worktree,
      life: { kind: "kept", why: said, ...life },
      reach,
      turns,
      result,
      proposedName,
      standing,
      deletion:
        by.kind === "tendy" && life.helping === null
          ? { by: by.tendy, why: said, at: endedAt }
          : null,
      unchecked: false,
      generation,
    };
  };

  const keeperHelpers = () =>
    alive().filter(
      (one) =>
        one.helping !== null &&
        one.parent !== null &&
        keptHere(one.parent).kind !== "none",
    );
  const groupBusy = (home: Live) =>
    [home, ...settingsHere(), ...keeperHelpers()].some(
      ({ id }) =>
        turnRuns(id) ||
        state(id).kind === "held" ||
        launching.has(id) ||
        relaunching.has(id) ||
        changing.has(id) ||
        startingOver.pending.has(id) ||
        goingBack.pending(id) !== undefined,
    );

  const droppedHome = async (
    entry: Live,
    holder: string | null,
    after: Homes,
    was: readonly KeptOne[],
    keys: () => readonly PartKey[],
  ): Promise<{ settings: readonly Kept[]; helpers: readonly Live[] }> => {
    const mark = was.find((one) => one.home === entry.id)?.mark ?? KEPT_RESTING;
    const settings = [...settingsHere(), ...settingsArchived()];
    const helpers = keeperHelpers();
    const archived = helpers.map((one) =>
      endedRecord(
        one,
        one.parent,
        TEND_HAND,
        "Its garden moved with Home",
        one.worktree === null
          ? null
          : {
              kind: "kept",
              at: one.worktree,
              why: "Its garden moved with Home",
            },
      ),
    );
    const gone = new Set([entry.id, ...settings.map((one) => one.id)]);
    const parts =
      mark.kind === "moving" || mark.kind === "chooses"
        ? mark.keys.flatMap((key) => keyIn(key))
        : keys();
    const kept = keptOf(after, was, keys);
    const gave: KeptHomes = {
      homes: kept.homes.map((one) =>
        one.home === entry.id && holder !== null
          ? { ...one, mark: { kind: "gave", to: holder } }
          : one,
      ),
    };
    const ids = order.filter((id) => !gone.has(id));
    await own.commit(
      () =>
        new Map<PartKey, Json | null>([
          [INDEX, { ids }],
          ...[...gone].map((id) => [keyOf(id), null] as const),
          ...archived.flatMap((record) => [
            [keyOf(record.id), record] as const,
            [forkKey(record.id), null] as const,
            [preparingKey(record.id), null] as const,
            [draftKey(record.id), null] as const,
            [readsKey(record.id), null] as const,
            [finishingKey(record.id), null] as const,
          ]),
          ...parts.map((part) => [part, null] as const),
          [SETTINGS_GARDENS, null],
          [HOME, gave],
        ]),
    );
    gone.forEach((id) => records.delete(id));
    for (const one of archived) records.set(one.id, one);
    order.splice(0, order.length, ...ids);
    hostedRoot = null;
    settingsKept = null;
    revised();
    return { settings, helpers };
  };

  const keptAfter = async (
    after: Homes,
    was: readonly KeptOne[],
    keys: () => readonly PartKey[],
  ): Promise<boolean> => {
    const home = hostedHome();
    const kept = keptOf(after, was, keys);
    const held = home === null ? null : (after[home.id] ?? null);
    const raised =
      home !== null &&
      held?.kind === "holds" &&
      held.at.generation !== home.generation
        ? { ...home, generation: held.at.generation }
        : null;
    if (
      raised === null &&
      JSON.stringify(kept) === JSON.stringify(writer.doc().part(HOME))
    )
      return false;
    await own.commit(
      () =>
        new Map<PartKey, Json | null>([
          [HOME, kept],
          ...(raised === null ? [] : [[keyOf(raised.id), raised] as const]),
        ]),
    );
    if (raised !== null) records.set(raised.id, raised);
    return true;
  };

  const saidIn = (event: HomeEvent): HomeSaid | null => {
    if (event.kind === "received" && event.message.kind === "hello")
      return event.message.said;
    return event.kind === "answered" ? event.reply.said : null;
  };

  const outrankedBy = (
    event: HomeEvent,
    was: HomeHere | undefined,
  ): Stamp | null => {
    const said = saidIn(event);
    if (said === null || was?.kind !== "holds") return null;
    const by = said.kind === "holds" ? said.at : said.seen;
    return by.epoch === was.at.epoch && by.by === was.at.by ? null : was.at;
  };

  const homeHolderOf = (event: HomeEvent): string | null => {
    if (
      event.kind === "received" &&
      event.message.kind === "hello" &&
      event.message.said.kind === "holds"
    )
      return event.from;
    if (event.kind === "answered" && event.reply.said.kind === "holds")
      return event.to;
    return null;
  };

  const homeStep = async (
    event: HomeEvent,
    taking: HomeTaking | null,
    keysOf: (tendy: TendyId) => readonly PartKey[],
  ): Promise<HomeStepped> => {
    const keys = (): readonly PartKey[] =>
      hostedRoot === null ? [] : keysOf(hostedRoot);
    const decided = await inTurn(
      async (): Promise<
        | HomeStepped
        | {
            readonly kind: "left";
            readonly stepped: Stepped;
            readonly left: Live;
            readonly settings: readonly Kept[];
            readonly helpers: readonly Live[];
            readonly aside: Stamp | null;
          }
        | {
            readonly kind: "kept";
            readonly stepped: Stepped;
            readonly tendy: TendyId | null;
            readonly changed: boolean;
          }
      > => {
        const home = hostedHome();
        const before = homes();
        const sent = taking === null ? null : incoming(taking);
        const stepped = stepHome(before, event, {
          turn: event.kind === "press" && home !== null && groupBusy(home),
          carried:
            typeof sent === "string"
              ? sent
              : sent === null
                ? "none"
                : "payload",
        });
        if (typeof sent === "string")
          return { kind: "refused", why: sent, reply: stepped.reply };
        if (
          stepped.told === "turn" ||
          stepped.told === "another" ||
          stepped.told === "unread"
        )
          return { kind: "refused", why: stepped.told, reply: stepped.reply };
        const was = keptHomes();
        if (
          stepped.effect === "took" &&
          sent !== null &&
          taking !== null &&
          sent.home.id === stepped.home
        ) {
          if (home !== null) {
            return {
              kind: "refused",
              why: groupBusy(home) ? "turn" : "another",
              reply: { home: home.id, said: saidOf(before[home.id]!) },
            };
          }
          const tendy = await tookHome(sent, taking, stepped.homes, was, keys);
          return { kind: "stepped", stepped, tendy };
        }
        if (
          stepped.effect === "dropped" &&
          home !== null &&
          home.id === stepped.home
        ) {
          const holder = homeHolderOf(event);
          const aside = outrankedBy(event, before[home.id]);
          if (aside !== null)
            await options.setAside(
              home.id,
              aside,
              settingsHere().map((one) => one.id),
            );
          if (holder !== null)
            for (const member of [home, ...settingsHere()])
              await options.homeGoes(member.id, holder as MachineId);
          const { settings, helpers } = await droppedHome(
            home,
            holder,
            stepped.homes,
            was,
            keys,
          );
          return {
            kind: "left",
            stepped,
            left: home,
            settings,
            helpers,
            aside,
          };
        }
        const changed = await keptAfter(stepped.homes, was, keys);
        return { kind: "kept", stepped, tendy: hostedRoot, changed };
      },
    );
    if (decided.kind === "refused") return decided;
    if (decided.kind !== "kept" || decided.changed) touched();
    if (decided.kind === "stepped") return decided;
    if (decided.kind === "kept") {
      if (decided.changed) await plantKept();
      const moving = homeMoving();
      if (event.kind === "press" && moving !== null)
        for (const id of [moving.tendy, ...moving.gardens.map((one) => one.id)])
          if (runs.live(id) !== null) await runs.end(id, TEND_HAND);
      return {
        kind: "stepped",
        stepped: decided.stepped,
        tendy: decided.tendy,
      };
    }
    for (const one of [decided.left, ...decided.settings])
      if (runs.live(one.id) !== null) await runs.end(one.id, TEND_HAND);
    if (decided.aside !== null)
      await options.setAside(
        decided.left.id,
        decided.aside,
        decided.settings.map((one) => one.id),
      );
    await homeLeft(decided.left);
    for (const garden of decided.settings) await homeLeft(garden);
    for (const helper of decided.helpers) {
      await runs.end(helper.id, TEND_HAND);
      await forget(helper.id);
      clearEnded(helper.id);
    }
    return {
      kind: "stepped",
      stepped: decided.stepped,
      tendy: decided.left.id,
      gave: decided.settings.map((garden) => garden.id),
    };
  };

  const homeLeft = async (entry: Kept): Promise<void> => {
    touched();
    if (entry.kind === "live") await releasing(entry);
    await conversations
      .forget(entry.id)
      .catch((error: unknown) =>
        report(
          `forgetting ${entry.name}'s conversation after Home left this machine`,
          error,
        ),
      );
    await forget(entry.id);
  };

  const startHome = (place: string | FirstHome, by: Hand): Promise<Answer> => {
    const on = typeof place === "string" ? place : place.machine;
    if (by.kind !== "person")
      return Promise.resolve(
        refused("denied", "Home is started by the person alone"),
      );
    if (on !== machine)
      return Promise.resolve(
        refused(
          "invalid",
          `this start of Home names ${on}, and it reached ${machine}, which starts Home only on itself: the router sends a start to the machine it names, so this is the router's fault, and nothing was started`,
        ),
      );
    return inTurn(() =>
      homeStarted(by, typeof place === "string" ? null : place),
    );
  };

  const homeStartedOn = async (home: TendyId, on: string): Promise<void> => {
    const placed: KeptHomes = {
      homes: [
        ...keptHomes().filter((one) => one.home !== home),
        {
          home,
          seen: 0,
          mark: { kind: "gave", to: on },
          claim: UNCLAIMED,
          seenClaim: UNCLAIMED,
        },
      ],
    };
    await own.commit(() => new Map<PartKey, Json | null>([[HOME, placed]]));
  };

  const spawnOf = (entry: Live): Spawn =>
    models.resolveSpawn(
      gardenOf(entry),
      entry.role,
      keptChoice(models.pinned(entry.id)?.on ?? null),
    );

  const nextOn = (entry: Live): Route | null => {
    if (entry.routes !== null) return entry.routes.on;
    const spawn = spawnOf(entry);
    return spawn.kind === "route" ? spawn.route : null;
  };

  const routed = async (
    entry: Live,
  ): Promise<{ readonly kind: "routed"; readonly routes: Routes } | Woken> => {
    const fresh = models.providerStart(entry.id, entry.role);
    if (fresh === null && entry.routes !== null)
      return { kind: "routed", routes: entry.routes };
    const spawn = fresh ?? spawnOf(entry);
    if (spawn.kind === "refused")
      return { kind: "asleep", why: spawn.refusal.why };
    const routes: Routes = { home: spawn.route, on: spawn.route };
    try {
      await keep(entry.id, (was) => ({
        ...was,
        routes,
        conversation:
          was.routes && !sameProvider(was.routes.on, routes.on)
            ? null
            : was.conversation,
      }));
    } catch (error) {
      return {
        kind: "asleep",
        why: `${entry.name} was not launched: its route could not be kept (${thrownWords(error)})`,
      };
    }
    return { kind: "routed", routes };
  };

  const heldBy = (run: RunRecord): Held | null =>
    run.token === null
      ? null
      : {
          token: run.token,
          program: run.plan.route.program,
          server: run.plan.server,
        };

  const sameHeld = (a: Held | null, b: Held | null): boolean =>
    a?.token === b?.token &&
    a?.program === b?.program &&
    a?.server === b?.server;

  const keepHeld = (tendy: TendyId): Promise<void> => {
    const run = runs.live(tendy);
    if (run === null || run.plan.resume !== null) return Promise.resolve();
    const conversation = heldBy(run);
    return keep(tendy, (was) =>
      sameHeld(was.conversation, conversation) ? was : { ...was, conversation },
    );
  };

  const placedReading = async (entry: Live, role: Role): Promise<string> => {
    const place = placeIn(role, entry.id, PERSON_READS);
    const read = await worktrees.read(
      entry.id,
      place.kind === "reading" ? place.remote : null,
      readsIn(writer.doc(), entry.id),
      null,
    );
    await keep(entry.id, (was) => ({ ...was, worktree: read.at }));
    return read.at;
  };

  const readingFolder = async (
    entry: Live,
    role: Role,
  ): Promise<string | null> => {
    if (
      entry.worktree !== null ||
      entry.conversation !== null ||
      role.worksIn.kind !== "reading"
    )
      return entry.worktree;
    return placedReading(entry, role);
  };

  const goneWords = (entry: Live, at: string, why: string): string =>
    `${entry.name}'s folder ${at} is gone, and Tend could not make it again: ${why}`;

  const madeAgain = async (
    entry: Live,
    role: Role,
    at: string,
  ): Promise<CheckedOut | null> => {
    if (ownFolder(entry) || (await worktrees.standing(at))) return null;
    if (role.worksIn.kind === "reading") {
      return placedReading(entry, role).then(
        (made): CheckedOut => ({ kind: "checked-out", at: made }),
        (error: unknown) =>
          refusedWith("unreachable", goneWords(entry, at, thrownWords(error))),
      );
    }
    const place = placeIn(role, gardenOf(entry), PERSON_READS);
    return place.kind === "worktree"
      ? checkedOut(
          entry,
          place,
          (_remote, why) => goneWords(entry, at, why),
          "kept",
          TIP,
          null,
        )
      : null;
  };

  const movedHere = (entry: Live): boolean =>
    entry.conversation === null &&
    writer.doc().part(movedKey(entry.id)) !== null;

  const launchAgain = async (asked: Live, history: History): Promise<Woken> => {
    await following.drain();
    const kept = find(asked.id);
    const entry = kept?.kind === "live" ? kept : asked;
    const role = registry().role(entry.role);
    if (role === null)
      return {
        kind: "asleep",
        why: `${entry.name} wears the role ${entry.role}, which is no longer in the code folder`,
      };
    const route = await routed(entry);
    if (route.kind !== "routed") return route;
    const worktree = await readingFolder(entry, role).catch(
      (error: unknown) =>
        ({
          kind: "asleep",
          why: `${entry.name} was not launched: Tend could not make its folder or record it (${thrownWords(error)})`,
        }) as const,
    );
    if (typeof worktree !== "string" && worktree !== null) return worktree;
    const held = wearing.holds(rosterEntry(entry));
    const launchIn = (folder: string | null): Promise<Launched> =>
      runs.launch({
        tendy: entry.id,
        tools: callsOf(held),
        worktree: folder,
        skills: held.skills,
        brief: entry.brief,
        route: route.routes.on,
        home: route.routes.home,
        resume:
          entry.conversation === null ||
          (entry.routes !== null &&
            !sameProvider(entry.routes.on, route.routes.on))
            ? null
            : {
                token: resumeToken(entry.conversation.token),
                program: entry.conversation.program,
                server: entry.conversation.server,
              },
        history: movedHere(entry) ? "moved" : history,
      });
    const first = await launchIn(worktree);
    const again =
      first.kind === "refused" && worktree !== null
        ? await madeAgain(entry, role, worktree)
        : null;
    if (again?.kind === "refused")
      return { kind: "asleep", why: again.refusal.why };
    const launched = again === null ? first : await launchIn(again.at);
    if (launched.kind === "waits") return waitsWoken(entry, launched);
    if (launched.kind === "refused")
      return {
        kind: "asleep",
        why: `${entry.name} could not be launched again: ${launched.why}`,
      };
    if (writer.doc().part(movedKey(entry.id)) !== null)
      await writer.commit(
        () => new Map<PartKey, Json | null>([[movedKey(entry.id), null]]),
      );
    await keepHeld(entry.id);
    options.watchProviders(entry.id);
    if (owed.delete(entry.id)) await continued(entry);
    return { kind: "awake" };
  };

  const continued = async (entry: Live): Promise<void> => {
    const conversation = conversations.of(entry.id);
    const delivered =
      conversation === null
        ? null
        : await conversation.deliver({
            by: TEND_HAND,
            words: CONTINUE_WORDS,
            kind: "wake",
            id: null,
            goes: "now",
            files: [],
            pointed: [],
            letter: null,
            pressed: null,
            from: "here",
            seen: null,
          });
    if (delivered !== null && delivered.kind !== "refused") return;
    owed.add(entry.id);
    if (runs.accepting())
      report(
        `telling ${entry.name} to continue its interrupted work`,
        new Error(
          delivered === null
            ? "its program ended before it heard"
            : delivered.refusal.why,
        ),
      );
  };

  const relaunch = async (entry: Live, history: History): Promise<Woken> => {
    const taken = await launchOnce(entry.id, () => {
      const launch = launchAgain(entry, history);
      setAside.delete(entry.id);
      return launch;
    });
    return taken.kind === "unbegun"
      ? { kind: "asleep", why: taken.why }
      : taken;
  };

  const answered = (entry: Live, delivered: Delivered): Answer => {
    if (delivered.kind === "started" || delivered.kind === "steered")
      return done("said", entry.id);
    if (delivered.kind === "queued")
      return queued(`${entry.name}'s turn running now to end`, "delivery");
    if (delivered.kind === "refused")
      return { kind: "refused", refusal: delivered.refusal };
    return queued(heldWords(entry.name, entry.id, delivered.why), "delivery");
  };

  const wake = async (tendy: TendyId): Promise<Woken> => {
    const over = startingOver.pending.get(tendy);
    if (over !== undefined) await over.catch(() => undefined);
    const back = goingBack.pending(tendy);
    if (back !== undefined) await back;
    const change = changing.get(tendy);
    if (change !== undefined) await change;
    const entry = live(tendy);
    if (!isLive(entry)) return { kind: "asleep", why: entry.refusal.why };
    const mark = withHome(entry.id) ? heldMark() : RESTING;
    if (mark.kind === "moving")
      return { kind: "asleep", why: homeMovingWords(mark.to) };
    if (mark.kind === "chooses")
      return { kind: "asleep", why: homeChoosesWords(mark.to, machine) };
    if (mark.kind === "arriving")
      return { kind: "asleep", why: homeArrivingWords(mark.from) };
    const forkOf = forkIn(writer.doc(), entry.id);
    if (forkOf !== null) {
      const project = asksAbout(entry.id);
      return {
        kind: "asleep",
        why:
          project === null
            ? forkWaitingWords(entry.name, starterName(forkOf))
            : notReadyWords(entry.name, answerNeeded(project)),
      };
    }
    const remote = preparesFor(entry.id);
    if (remote !== null)
      return {
        kind: "asleep",
        why: notReadyWords(entry.name, repositoryReady(remote)),
      };
    if (notBegun(entry.id))
      return { kind: "asleep", why: draftWords(entry.name) };
    const launching = runs.launching(entry.id);
    if (launching !== null) await launching;
    if (needsRefresh(entry)) await changed(entry.id, retire(entry.id));
    if (runs.live(entry.id) !== null && conversations.of(entry.id) !== null)
      return { kind: "awake" };
    return relaunch(entry, "kept");
  };

  /** Whether it still has all it was told, since it never began. */
  const neverBegan = async (tendy: TendyId): Promise<boolean> =>
    conversations.edge(tendy) === null &&
    !isDraft(tendy) &&
    preparesFor(tendy) === null &&
    (await conversations.wordsWaiting(tendy));

  const goesOn = async (tendy: TendyId): Promise<void> => {
    const starter = forkIn(writer.doc(), tendy);
    if (starter !== null) {
      // One whose starter is at work is taken when that turn ends.
      if (turnRuns(starter)) return;
      await takenForks(starter);
    } else {
      const woken = await wake(tendy);
      if (woken.kind === "awake") await conversations.of(tendy)?.carry();
      if (woken.kind === "asleep" && runs.accepting() && isLive(live(tendy)))
        await conversations.note(
          tendy,
          `Tend could not start this agent, so what it was told waits until you next send it something: ${woken.why}`,
        );
    }
    if (runs.accepting()) await options.projects.wentOn(tendy);
  };

  // Stop must also reach requests still waiting for a program or an ask.
  // Drop the group on Stop. Later requests get a new group even if the
  // previous launch is still resolving. Delivery itself belongs to the owner.
  const submitting = new Map<TendyId, { count: number }>();
  const beforeDelivery = async (
    tendy: TendyId | null,
    work: (stopped: () => boolean) => Promise<Answer>,
  ): Promise<Answer> => {
    if (tendy === null) return work(() => false).catch(recoveryRefusal);
    const group = submitting.get(tendy) ?? { count: 0 };
    submitting.set(tendy, group);
    group.count++;
    const stopped = () => submitting.get(tendy) !== group;
    try {
      return await work(stopped).catch(recoveryRefusal);
    } finally {
      group.count--;
      if (group.count === 0 && !stopped()) submitting.delete(tendy);
    }
  };

  const interruptedRequest = (): Answer =>
    refused(
      "denied",
      "This request was stopped before it reached the program.",
    );

  const asFirstWords = async (
    tendy: TendyId,
    saying: () => Promise<Answer>,
  ): Promise<Answer> => {
    firstWords.set(tendy, (firstWords.get(tendy) ?? 0) + 1);
    try {
      return await saying();
    } finally {
      const left = firstWords.get(tendy)! - 1;
      if (left > 0) firstWords.set(tendy, left);
      else firstWords.delete(tendy);
      touched();
    }
  };

  const sayAs = (
    saying: Spoken,
    files: readonly KeptFile[],
    pointed: readonly string[],
    pressed: Pressed | null,
    from: SaidFrom,
  ): Promise<Answer> =>
    beforeDelivery(
      "shared" in saying || "seen" in saying ? null : saying.tendy,
      async (stopped) => {
        const attempt = () =>
          sayOnce(saying, files, pointed, pressed, from, stopped);
        const heard = async (): Promise<Answer> => {
          const answer = await attempt();
          if (answer.kind !== "replaced") return answer.answer;
          return stopped() ? interruptedRequest() : (await attempt()).answer;
        };
        return !("seen" in saying) && waitsToBegin(saying.tendy)
          ? asFirstWords(saying.tendy, heard)
          : heard();
      },
    );

  const say = (
    saying: Spoken,
    files: readonly KeptFile[],
    from: SaidFrom,
  ): Promise<Answer> =>
    sayAs(
      saying,
      files,
      options.pointedLines(saying.tendy, saying.pointed),
      null,
      from,
    );

  const sayPressed = (
    tendy: TendyId,
    words: string,
    id: SayId,
    pressed: Pressed,
  ): Promise<Answer> =>
    sayAs(
      { tendy, words, id, goes: "after", files: [], pointed: [] },
      [],
      [],
      pressed,
      "here",
    );

  type Said = { readonly kind: "said" | "replaced"; readonly answer: Answer };

  const sayOnce = async (
    saying: Spoken,
    files: readonly KeptFile[],
    pointed: readonly string[],
    pressed: Pressed | null,
    from: SaidFrom,
    stopped: () => boolean,
  ): Promise<Said> => {
    const said = (answer: Answer): Said => ({ kind: "said", answer });
    const entry = live(saying.tendy);
    if (!isLive(entry)) return said(entry);
    const shared = "shared" in saying;
    const speaksNow = saying.goes === "now" && !shared;
    if (notBegun(entry.id) && !("seen" in saying)) {
      const asked = { by: PERSON, pressed, from };
      const refusing = prepareRefusal(entry, asked, "");
      if (refusing !== null) return said(refusing);
      const held = await leavesDraft(entry, null, asked);
      if (held !== null) return said(held);
    }
    if (speaksNow) owed.delete(entry.id);
    const woken = await wake(entry.id).catch((error: unknown): Woken => ({
      kind: "asleep",
      why: `Tend could not open ${entry.name}'s conversation (${thrownWords(error)})`,
    }));
    if (stopped()) return said(interruptedRequest());
    if (woken.kind === "asleep" || (woken.kind === "waits" && "seen" in saying))
      return said(refused("unreachable", woken.why));
    const still = live(saying.tendy);
    if (!isLive(still)) return said(still);
    const conversation = conversations.of(entry.id);
    if (conversation === null && woken.kind === "awake")
      return said(
        refused("gone", `${entry.name}'s run ended before it heard you`),
      );
    // A retry can arrive after the program has asked a question about
    // these very words. Let delivery reconcile it without answering for the person.
    if (speaksNow && from === "here" && conversation !== null) {
      const known = await conversation
        .knowsSay(saying.id)
        .catch((error: unknown) =>
          refusedWith(
            "unreachable",
            `Tend could not check ${entry.name}'s conversation (${thrownWords(error)})`,
          ),
        );
      if (typeof known !== "boolean") return said(known);
      if (!known && !stopped()) await dismissAsks(entry.id);
    }
    const run = runs.live(entry.id);
    const spokenAt = "spokenAt" in saying ? saying.spokenAt : null;
    const watched = "seen" in saying ? saying.seen : null;
    const letter =
      shared || spokenAt !== null
        ? {
            words: saying.words,
            about: shared
              ? { kind: "shared" as const, files: files.map(factsOf) }
              : ABOUT_NOTHING,
          }
        : null;
    const fromPerson = !shared && watched === null;
    if (stopped()) return said(interruptedRequest());
    const delivery: Delivery = {
      by: fromPerson ? PERSON : TEND_HAND,
      words:
        spokenAt === null ? saying.words : spokenWords(saying.words, spokenAt),
      kind: fromPerson ? "words" : "mail",
      id: saying.id,
      goes: saying.goes,
      files,
      pointed,
      letter,
      pressed,
      from,
      seen: watched ?? spokenAt,
    };
    if (woken.kind === "waits") {
      const overLimits = limitsRefusal(files, woken.limits);
      if (overLimits !== null) return said(refused("invalid", overLimits));
      const kept = await toldOrKept(entry, delivery, true, "");
      return said(
        kept.kind === "queued"
          ? queued(answerNeeded(woken.project), "delivery")
          : answered(entry, kept),
      );
    }
    const delivered = await toldOrKept(
      entry,
      delivery,
      false,
      `${entry.name}'s run ended before it heard you`,
    );
    const gone =
      delivered.kind === "refused" && delivered.refusal.kind.kind === "gone";
    if (gone && run !== null) await runs.over(run.id);
    const replaced =
      delivered.kind === "refused" &&
      (conversations.of(entry.id) !== conversation ||
        (gone && runs.launching(entry.id) !== null));
    return {
      kind: replaced ? "replaced" : "said",
      answer: answered(entry, delivered),
    };
  };

  const parentName = (parent: TendyId): string =>
    find(parent)?.name ??
    elsewhere().find((one) => one.id === parent)?.name ??
    parent;

  const outOfReach = (entry: Live, by: Hand, done: string): string | null => {
    const above = aboveLive(entry);
    if (by.kind === "person" || (by.kind === "tendy" && above === by.tendy))
      return null;
    return above === null
      ? `${entry.name} grows in no garden`
      : `${entry.name} may be ${done} by the person or by ${parentName(above)}, the Tendy whose garden it grows in`;
  };

  const mayEnd = (entry: Live, by: Hand): string | null => {
    if (entry.parent === null) return "Home's Tendy is never ended";
    const kept = keptRefusal(entry.id, { kind: "ended" });
    if (kept !== null) return kept.why;
    if (
      by.kind === "tend" &&
      (entry.helping !== null ||
        forkIn(writer.doc(), entry.id) !== null ||
        preparesFor(entry.id) !== null)
    )
      return null;
    if (by.kind === "tendy" && entry.helping !== null)
      return `${entry.name} is a helper of ${entry.helping}, and ${entry.helping} ends its own helpers`;
    return outOfReach(entry, by, "ended");
  };

  const mayRename = (entry: Live, by: Hand): string | null => {
    const kept = keptRefusal(entry.id, { kind: "renamed" });
    if (kept !== null) return kept.why;
    if (by.kind === "person") return null;
    if (entry.parent === null)
      return `${entry.name} is Home's Tendy, and is renamed by the person alone`;
    if (by.kind === "tendy" && entry.helping !== null)
      return `${entry.name} is a helper of ${entry.helping}, and keeps the name ${entry.helping} gave it`;
    return outOfReach(entry, by, "renamed");
  };

  const end = async (
    tendy: TendyId,
    by: Hand,
    why: string,
  ): Promise<Answer> => {
    const going = endings.get(tendy);
    if (going !== undefined) {
      const denied = mayEnd(going.entry, by);
      return denied === null ? going.answer : refused("denied", denied);
    }
    const entry = live(tendy);
    if (!isLive(entry)) return entry;
    const denied = mayEnd(entry, by);
    if (denied !== null) return refused("denied", denied);
    if (why.trim() === "")
      return refused(
        "invalid",
        `say why ${entry.name} ends: an end keeps its why`,
      );
    const under = [...alive(), ...elsewhere()].filter(
      (one) => one.parent === tendy && one.helping === null,
    );
    if (under.length > 0)
      return refused(
        "invalid",
        `${entry.name} has Tendies under it that have not ended: ${under.map((one) => one.name).join(", ")}`,
      );
    if (launching.has(tendy))
      return refused(
        "invalid",
        `${entry.name} is still starting: end it once it has started`,
      );
    return carriedThrough(entry, {
      by,
      why: why.trim(),
      at: at(),
      gave: endingOf(tendy)?.gave ?? null,
      failed: null,
    });
  };

  const endings = new Map<
    TendyId,
    { readonly entry: Live; readonly answer: Promise<Answer> }
  >();

  // Ends that failed while their record could not be written either.
  const unmarked = new Map<TendyId, Ending>();

  const endingOf = (tendy: TendyId): Ending | null =>
    unmarked.get(tendy) ?? endingIn(writer.doc(), tendy);

  const marksFailed = async (
    { id, name }: Live,
    failed: Ending,
  ): Promise<void> => {
    unmarked.set(id, failed);
    let said = false;
    const marked = (): Promise<boolean> =>
      keepEnding(id, failed).then(
        () => {
          if (unmarked.get(id) === failed) unmarked.delete(id);
          return true;
        },
        (error: unknown) => {
          if (!said) report(`keeping why ${name} was not ended`, error);
          said = true;
          return false;
        },
      );
    if (await marked()) return;
    options.background(`keeping why ${name} was not ended`, async (life) => {
      do await sleep(world.clock, MARKED_AGAIN_MS, life);
      while (unmarked.get(id) === failed && !(await marked()));
    });
  };

  const keepEnding = (tendy: TendyId, asked: Ending): Promise<unknown> =>
    writer.commit(() => new Map([[endingKey(tendy), asked]]));

  const carriedThrough = (entry: Live, asked: Ending): Promise<Answer> => {
    ending.add(entry.id);
    unmarked.delete(entry.id);
    const answer = keepEnding(entry.id, asked)
      .then(
        () => endingNow(entry, asked),
        (error: unknown) =>
          refused(
            "unreachable",
            `${entry.name} was not ended, and nothing changed: its end could not be kept (${thrownWords(error)})`,
          ),
      )
      .finally(() => {
        endings.delete(entry.id);
        ending.delete(entry.id);
        keptAfterEnding(entry.id);
        touched();
        if (archiveAfterEnd.delete(entry.id))
          options.background(
            "archiving the garden of a job no loaded toolkit declares once its helper has ended",
            plantKept,
          );
      });
    endings.set(entry.id, { entry, answer });
    return answer;
  };

  const endingNow = async (entry: Live, asked: Ending): Promise<Answer> => {
    const { id: tendy } = entry;
    const { by, why } = asked;
    const owedFor = finishingIn(writer.doc(), tendy);
    let mark = asked;
    const notEnded = async (
      kind: "invalid" | "unreachable",
      said: string,
    ): Promise<Answer> => {
      if (!runs.accepting())
        return refused(
          "unreachable",
          `${entry.name} is still ending: Tend stopped before that was done, and takes it up again when it starts`,
        );
      await marksFailed(entry, { ...mark, at: at(), failed: said });
      return refused(kind, said);
    };
    const helpers = alive().filter(
      (one) => one.parent === tendy && one.helping !== null,
    );
    for (const helper of helpers) {
      const helperEnded = await end(
        helper.id,
        TEND_HAND,
        `${entry.name}, which it helped in, ended`,
      );
      if (helperEnded.kind === "refused")
        return notEnded(
          "invalid",
          `${entry.name} was not ended: its helper ${helper.name} did not end (${helperEnded.refusal.why})`,
        );
    }
    preparing.delete(tendy);
    let gave: GaveUp | null = null;
    try {
      await relaunched(tendy);
      await runs.end(tendy, by);
      const found = await givenUp(entry, async (going) => {
        mark = { ...mark, gave: going };
        await keepEnding(tendy, mark);
        return true;
      });
      gave =
        found?.kind === "missing" &&
        mark.gave !== null &&
        mark.gave.kind !== "kept"
          ? mark.gave
          : found;
      await forget(tendy);
      uncall(forkIn(writer.doc(), tendy), tendy);
      await writer.commit(
        () =>
          new Map<PartKey, Json | null>([
            [forkKey(tendy), null],
            [readsKey(tendy), null],
            [finishingKey(tendy), null],
          ]),
      );
      await inTurn(async () => {
        const now = records.get(tendy);
        const asleep = snoozed.get(tendy);
        const parent =
          grewInto(tendy) ?? (now?.kind === "live" ? now.parent : entry.parent);
        const ended: Ended = {
          ...endedRecord(
            entry,
            parent,
            by,
            why,
            gave === null ? null : givenOf(gave),
          ),
          unchecked: gave?.kind === "missing",
        };
        await (asleep === undefined ? kept(ended) : endedAsleep(ended, asleep));
      });
      // Last, so that one whose end was not kept is still begun or ended again.
      if (preparingIn(writer.doc(), tendy) !== null) await preparedNow(tendy);
    } catch (error) {
      return notEnded(
        "unreachable",
        `${entry.name} was not ended: its run is stopped, but its record could not be kept (${thrownWords(error)})`,
      );
    }
    clearEnded(tendy);
    if (
      owedFor !== "none" &&
      owedFor.starter !== null &&
      !isOver(owedFor.round)
    )
      options.childEnded(owedFor.starter);
    return endedAnswer(tendy, entry.name, gave);
  };

  const tellsIfNotEnded = (
    { id, name }: Live,
    { by, at: since }: Pick<Ending, "by" | "at">,
    answer: Promise<Answer>,
  ): void =>
    options.background(
      `telling who ended ${name} if it does not end`,
      async (life) => {
        const stopped = Promise.withResolvers<null>();
        life.addEventListener("abort", () => stopped.resolve(null), {
          once: true,
        });
        const ended = await Promise.race([answer, stopped.promise]);
        if (ended?.kind !== "refused" || !runs.accepting()) return;
        report(`ending ${name}`, new Error(ended.refusal.why));
        if (by.kind === "tendy")
          await options.mail(
            by.tendy,
            `${ended.refusal.why}. End it again.`,
            `unended/${id}/${since}`,
          );
      },
    );

  const endWithin = async (
    tendy: TendyId,
    by: Hand,
    why: string,
    once: (answer: Answer) => Promise<Answer>,
  ): Promise<Answer> => {
    const answer = end(tendy, by, why).then(once);
    return within(world.clock, ENDS_WITHIN_MS, answer, () => {
      const going = endings.get(tendy);
      if (going === undefined)
        return refused("gone", `${tendy} was ending just now: look again`);
      tellsIfNotEnded(going.entry, { by, at: at() }, answer);
      return doneAll({
        ending: tendy,
        work: stillEndingWords(going.entry.name),
      });
    });
  };

  const goesOnEnding = (): void =>
    alive().forEach((entry) => {
      const asked = endingIn(writer.doc(), entry.id);
      if (asked === null || asked.failed !== null || endings.has(entry.id))
        return;
      tellsIfNotEnded(entry, asked, carriedThrough(entry, asked));
    });

  const standingOf = (entry: Live): Standing => {
    const asked = endingOf(entry.id);
    if (asked === null) return entry.standing;
    if (asked.failed === null)
      return { kind: "set", line: "Ending", at: asked.at };
    return entry.standing.kind === "set" && entry.standing.at > asked.at
      ? entry.standing
      : { kind: "set", line: cutStanding(asked.failed), at: asked.at };
  };

  const clearEnded = (tendy: TendyId) => {
    setAside.delete(tendy);
    startedOverFrom.delete(tendy);
    keptSaid.delete(tendy);
    unrevived.delete(tendy);
    freshlyPinned.delete(tendy);
    owed.delete(tendy);
    takeForks(tendy);
  };

  const liveParentOf = (id: TendyId): TendyId | null => {
    const record = find(id);
    if (record !== null)
      return record.kind === "live" && !ending.has(id) ? record.parent : null;
    return elsewhere().find((one) => one.id === id)?.parent ?? null;
  };

  const asleepAbove = (tendy: TendyId): Live | null => {
    if (snoozed.size === 0) return null;
    const seen = new Set<TendyId>();
    let at: TendyId | null = tendy;
    while (at !== null && at !== backyardId && !seen.has(at)) {
      seen.add(at);
      const record = find(at);
      if (snoozed.has(at) && record !== null && record.kind === "live")
        return record;
      at = liveParentOf(at);
    }
    return null;
  };

  const snoozeOf = (entry: Live): RosterEntry["snooze"] => {
    const holder = asleepAbove(entry.id);
    const one = holder === null ? undefined : snoozed.get(holder.id);
    return holder === null || one === undefined
      ? { kind: "awake" }
      : {
          kind: "snoozed",
          until: one.until,
          with: holder.id,
          grewIn: gardenOf(entry),
        };
  };

  const listed = (id: TendyId): boolean => {
    const record = find(id);
    if (record !== null) return record.kind === "live" && !ending.has(id);
    return elsewhere().some((one) => one.id === id);
  };

  const grounds = (home: TendyId): Grounds => ({
    ended: (id) => find(id) !== null && !listed(id),
    backyard: (id) => id === backyardId,
    parentOf: liveParentOf,
    home,
  });

  const leavesTo = (leaving: TendyId): readonly LeavesTo[] => {
    const home = root();
    if (home === null) return [];
    const now = grounds(home);
    const without: Grounds = {
      ...now,
      ended: (id) => id === leaving || now.ended(id),
    };
    return [...snoozed]
      .filter(([, { place }]) => placeBack(place, now).parent === leaving)
      .map(([garden, { place }]) => ({
        garden,
        to: placeBack(place, without).parent,
      }));
  };

  const lastUnder = (parent: TendyId, tendy: TendyId): After =>
    order.filter((id) => id !== tendy && liveParentOf(id) === parent).at(-1) ??
    "first";

  const placedBack = (tendy: TendyId, back: Replanted): readonly TendyId[] => {
    const after =
      back.after === "last" ? lastUnder(back.parent, tendy) : back.after;
    return orderedAfter(
      order,
      tendy,
      after,
      (id) => id !== tendy && liveParentOf(id) === back.parent,
    );
  };

  const commitRoster = async (
    next: Snoozes,
    yard: TendyId | null,
    ids: readonly TendyId[],
    changed: readonly Kept[],
    waking: Awoke | null,
  ): Promise<void> => {
    const yardParts: [PartKey, Json][] =
      yard === null || yard === backyardId ? [] : [[BACKYARD, yard]];
    const notices = waking === null ? woke : [...woke, waking];
    const wokeParts: [PartKey, Json][] =
      waking === null ? [] : [[WOKEN, wokenPart(notices)]];
    await writer.commit(
      () =>
        new Map<PartKey, Json | null>([
          [INDEX, { ids: [...ids] }],
          [SNOOZES, snoozesPart(next)],
          ...yardParts,
          ...wokeParts,
          ...changed.flatMap(recordParts),
        ]),
    );
    woke = notices;
    order.splice(0, order.length, ...ids);
    changed.forEach((record) => records.set(record.id, record));
    snoozed.clear();
    next.forEach((one, garden) => snoozed.set(garden, one));
    if (yard !== null) backyardId = yard;
    revised();
    touched();
  };

  const endedAsleep = async (ended: Ended, asleep: Snoozed): Promise<void> => {
    const home = root();
    const back = home === null ? null : placeBack(asleep.place, grounds(home));
    const ids =
      back !== null && back.parent === asleep.place.parent
        ? placedBack(ended.id, back)
        : order;
    const rest = new Map(snoozed);
    rest.delete(ended.id);
    await commitRoster(rest, null, ids, [ended], null);
  };

  const jobsGardened = () => [...jobsHeld(registry().toolkits()).jobs.values()];

  const plantedOf = (name: string, parent: TendyId, role: RoleId): Live => {
    const id = TendyId.spelled(`t-${world.ids.mint()}`);
    return {
      kind: "live",
      id,
      name,
      role,
      parent,
      machine,
      startedAt: at(),
      startedBy: TEND_HAND,
      brief: "",
      conversation: null,
      routes: null,
      worktree: null,
      helping: null,
      reach: "all",
      turns: 0,
      result: null,
      proposedName: null,
      standing: NO_STANDING,
      generation: 0,
    };
  };

  const archiveBusy = (id: TendyId): boolean =>
    launching.has(id) ||
    relaunching.has(id) ||
    changing.has(id) ||
    ending.has(id) ||
    startingOver.pending.has(id) ||
    goingBack.pending(id) !== undefined;

  type Leaving = { readonly entry: Live; readonly why: string };

  const settling = new Set<TendyId>();

  const archiveAfterEnd = new Set<TendyId>();

  const archivedOnceSettled = (
    garden: TendyId,
    group: readonly Live[],
  ): void => {
    group
      .filter(({ id }) => ending.has(id))
      .forEach(({ id }) => archiveAfterEnd.add(id));
    group
      .filter(({ id }) => launching.has(id))
      .forEach(({ id }) => archiveAfterLaunch.add(id));
    const busy = group.flatMap(({ id }) =>
      [
        relaunching.get(id),
        changing.get(id),
        startingOver.pending.get(id),
        goingBack.pending(id),
      ].filter((one) => one !== undefined),
    );
    if (busy.length === 0 || settling.has(garden)) return;
    settling.add(garden);
    options.background(
      "archiving the garden of a job no loaded toolkit declares once it settles",
      async () => {
        await Promise.allSettled(busy);
        settling.delete(garden);
        await plantKept();
      },
    );
  };

  const leavingOf = (garden: TendyId): readonly Leaving[] => {
    const record = records.get(garden);
    if (record?.kind !== "live") return [];
    const group = [
      record,
      ...alive().filter((one) => one.parent === garden && one.helping !== null),
    ];
    if (group.some(({ id }) => archiveBusy(id))) {
      archivedOnceSettled(garden, group);
      return [];
    }
    const why = jobGoneWords(record.name);
    const closed = jobGoneClosedWords(record.name);
    return group.every((one) => options.leaveAsks(one.id, closed))
      ? group.map((entry) => ({ entry, why }))
      : [];
  };

  const archivedHolding = new Map<TendyId, string | null>();

  const archivedAfter = async (left: readonly Live[]): Promise<void> => {
    const stillArchived = (id: TendyId): boolean =>
      records.get(id)?.kind === "ended";
    for (const entry of left) {
      if (stillArchived(entry.id) && runs.live(entry.id) !== null)
        await runs.end(entry.id, TEND_HAND);
      archivedHolding.delete(entry.id);
      if (stillArchived(entry.id) && entry.helping === null)
        await releasing(entry);
      if (stillArchived(entry.id)) await forget(entry.id);
      if (stillArchived(entry.id)) clearEnded(entry.id);
    }
  };

  const settingsPlanted = async (): Promise<void> => {
    const home = hostedHome();
    if (home === null || homeMoving() !== null) return;
    if (registry().role(SETTINGS_ROLE) === null)
      return options.log({
        kind: "error",
        reason: "not planted",
        subject: SETTINGS_NAME,
        words: UNPLANTED_WORDS,
      });
    const planted: Live[] = [];
    const placed: Live[] = [];
    const keepers = order.flatMap((id) => {
      const record = records.get(id);
      return record?.kind === "live" && record.role === SETTINGS_ROLE
        ? [record]
        : [];
    });
    const declared = jobsGardened();
    const gone = (settingsKept?.jobs ?? []).filter(
      (one) =>
        !declared.some(({ id }) => id === one.job) && records.has(one.garden),
    );
    const taken = new Set<TendyId>(gone.map((one) => one.garden));
    const held = new Set<TendyId>(
      (settingsKept?.jobs ?? [])
        .filter((one) => declared.some(({ id }) => id === one.job))
        .map((one) => one.garden),
    );
    const leaving =
      homeStill(home.id) === null
        ? gone.flatMap(({ garden }) => leavingOf(garden))
        : [];
    const standing = (
      id: TendyId | null,
      name: string,
      parent: TendyId,
    ): TendyId => {
      const archived = id === null ? undefined : records.get(id);
      if (
        archived?.kind === "ended" &&
        archived.role === SETTINGS_ROLE &&
        archived.life.kind === "kept"
      ) {
        placed.push({
          ...liveAgain(
            archived,
            archived.life,
            parent,
            archived.life.routes,
            archivedHolding.get(archived.id) ?? null,
          ),
          name,
        });
        archivedHolding.delete(archived.id);
        options.stayAsks(archived.id);
        taken.add(archived.id);
        return archived.id;
      }
      const free = keepers.filter((one) => !taken.has(one.id));
      const found =
        free.find((one) => one.id === id) ??
        free.find((one) => one.name === name && !held.has(one.id));
      if (found === undefined) {
        const made = plantedOf(name, parent, SETTINGS_ROLE);
        planted.push(made);
        return made.id;
      }
      taken.add(found.id);
      if (found.parent !== parent || found.name !== name)
        placed.push({ ...found, parent, name });
      return found.id;
    };
    const settings = standing(
      settingsKept?.settings ?? null,
      SETTINGS_NAME,
      home.id,
    );
    const jobs = [
      ...declared.map(({ id, name }) => ({
        job: id,
        garden: standing(
          settingsKept?.jobs.find((one) => one.job === id)?.garden ?? null,
          name,
          settings,
        ),
      })),
      ...gone,
    ];
    const kept: SettingsGardens = { settings, jobs };
    if (
      planted.length === 0 &&
      placed.length === 0 &&
      leaving.length === 0 &&
      keptUnread === null &&
      JSON.stringify(kept) === JSON.stringify(settingsKept)
    )
      return;
    const ids = [...order, ...planted.map((one) => one.id)];
    const archived = leaving.map(({ entry, why }) =>
      endedRecord(
        entry,
        entry.parent,
        TEND_HAND,
        why,
        entry.helping === null || entry.worktree === null
          ? null
          : { kind: "kept", at: entry.worktree, why },
      ),
    );
    await writer
      .commit(
        () =>
          new Map<PartKey, Json | null>([
            [INDEX, { ids }],
            [SETTINGS_GARDENS, settingsGardensPart(kept)],
            ...[...planted, ...placed, ...archived].map(
              (one): [PartKey, Json] => [keyOf(one.id), one],
            ),
            ...archived.flatMap((one) => [
              [forkKey(one.id), null] as const,
              [preparingKey(one.id), null] as const,
              [readsKey(one.id), null] as const,
              [finishingKey(one.id), null] as const,
            ]),
          ]),
      )
      .catch((error: unknown) => {
        leaving.forEach(({ entry }) => options.stayAsks(entry.id));
        throw error;
      });
    order.splice(0, order.length, ...ids);
    [...planted, ...placed, ...archived].forEach((one) =>
      records.set(one.id, one),
    );
    leaving.forEach(({ entry }) =>
      archivedHolding.set(entry.id, entry.worktree),
    );
    if (leaving.length > 0)
      options.background(
        "stopping the gardens archived because no loaded toolkit declares their job",
        () => archivedAfter(leaving.map(({ entry }) => entry)),
      );
    settingsKept = kept;
    if (keptUnread !== null)
      options.log({
        kind: "error",
        reason: "planted again",
        subject: SETTINGS_NAME,
        words: unreadKeptWords(keptUnread),
      });
    keptUnread = null;
    revised();
    touched();
  };

  const plantKept = (): Promise<void> =>
    inTurn(async () => {
      try {
        await settingsPlanted();
      } catch (error) {
        report(
          "planting the gardens Tend keeps for Settings under Home",
          error,
        );
      }
    });

  const settingsArchived = (): readonly Ended[] =>
    (settingsKept?.jobs ?? []).flatMap(({ garden }) => {
      const record = records.get(garden);
      return record?.kind === "ended" &&
        record.role === SETTINGS_ROLE &&
        record.life.kind === "kept"
        ? [record]
        : [];
    });

  const settingsHere = (): readonly Live[] =>
    settingsKept === null
      ? []
      : [
          settingsKept.settings,
          ...settingsKept.jobs.map((one) => one.garden),
        ].flatMap((id) => {
          const record = records.get(id);
          return record?.kind === "live" ? [record] : [];
        });

  const newEnd = async (
    garden: TendyId,
    was: Snoozed,
    until: At,
  ): Promise<SnoozedInto> => {
    const one: Snoozed = { ...was, until };
    await writer.commit(
      () =>
        new Map<PartKey, Json | null>([
          [SNOOZES, snoozesPart(new Map(snoozed).set(garden, one))],
        ]),
    );
    snoozed.set(garden, one);
    touched();
    return { kind: "newEnd", snoozed: one };
  };

  const snoozeInto = (asked: SnoozingInto): Promise<SnoozedInto> =>
    inTurn(async () => {
      const entry = live(asked.garden);
      if (!isLive(entry)) return entry;
      const was = snoozed.get(entry.id);
      if (was !== undefined) return newEnd(entry.id, was, asked.until);
      const home = root();
      if (entry.parent === null || home === null)
        return refusedWith(
          "denied",
          "Home is never snoozed: it is the root garden",
        );
      const kept = keptRefusal(entry.id, { kind: "snoozed" });
      if (kept !== null) return { kind: "refused", refusal: kept };
      if (entry.helping !== null)
        return refusedWith(
          "denied",
          `${entry.name} is a helper of ${entry.helping} and stands under the Tendy it helps: it is snoozed with that garden, never alone`,
        );
      if (stillStarting(entry.id))
        return refusedWith(
          "invalid",
          `${entry.name} is still starting: snooze it once it has started`,
        );
      const made =
        backyardId === null ? plantedOf(BACKYARD_NAME, home, asked.role) : null;
      const yard = made?.id ?? backyardId!;
      const one: Snoozed = {
        id: `s-${world.ids.mint()}`,
        until: asked.until,
        at: at(),
        by: asked.by,
        why: asked.why,
        place: {
          parent: entry.parent,
          earlier: earlierOf(order, entry.id, entry.parent, liveParentOf),
          above: asked.above,
        },
      };
      const next = new Map(snoozed).set(entry.id, one);
      const ids = [
        ...order.filter((id) => id !== entry.id),
        ...(made === null ? [] : [made.id]),
        entry.id,
      ];
      await commitRoster(
        next,
        yard,
        ids,
        [...(made === null ? [] : [made]), { ...entry, parent: yard }],
        null,
      );
      return { kind: "snoozed", snoozed: one };
    });

  const wakeOut = (
    garden: TendyId,
    told: (snoozed: Snoozed) => WakeTold,
    by: WokenBy,
  ): Promise<WokeOut> =>
    inTurn(async () => {
      const one = snoozed.get(garden);
      const entry = find(garden);
      const home = root();
      if (one === undefined || entry === null || entry.kind === "ended")
        return { kind: "awake" };
      if (home === null)
        return refusedWith("unreachable", homeUnreachedWords(entry.name));
      const known = grounds(home);
      const grewIn = placeBack(one.place, known).parent;
      const back = placeBack(one.place, {
        ...known,
        ended: (id) => !listed(id),
      });
      const unheard = grewIn !== back.parent;
      if (unheard && by !== "personHere")
        return { kind: "unheard", into: back.parent };
      const refusing = replantRefusal({
        tendy: entry,
        parent: back.parent,
        here: machine,
        seatOf,
        live: alive(),
      });
      if (refusing !== null) return refusedWith(refusing.kind, refusing.why);
      const rest = new Map(snoozed);
      rest.delete(garden);
      const ids = placedBack(garden, back);
      const after =
        earlierOf(ids, garden, back.parent, liveParentOf).find(
          (id) => id !== backyardId,
        ) ?? null;
      const waking: Awoke = {
        grown: garden,
        id: one.id,
        until: one.until,
        woke: at(),
        parent: back.parent,
        after,
        grewIn: unheard ? grewIn : one.place.parent,
        ...told(one),
      };
      await commitRoster(
        rest,
        null,
        ids,
        [{ ...entry, parent: back.parent }],
        waking,
      );
      return { kind: "woken", woken: waking };
    });

  const wokenTold = (id: string): Promise<void> =>
    inTurn(async () => {
      if (!woke.some((one) => one.id === id)) return;
      const rest = woke.filter((one) => one.id !== id);
      await writer.commit(
        () => new Map<PartKey, Json | null>([[WOKEN, wokenPart(rest)]]),
      );
      woke = rest;
    });

  const backyardTakes = async (role: RoleId): Promise<Answer> => {
    const yard = backyardId === null ? null : live(backyardId);
    if (yard === null || !isLive(yard) || yard.role === role)
      return done("role", role);
    return changed(
      yard.id,
      roleBecomes(yard, role, { kind: "tend" }, TEND_HAND),
    );
  };

  const givenUp = (entry: Live, wanted: Wanted): Promise<GaveUp | null> => {
    if (entry.worktree === null || ownFolder(entry))
      return Promise.resolve(null);
    return reads(entry.role)
      ? unreading(entry)
      : worktrees.giveUp(
          heldAt(entry.worktree, entry.id),
          "refuse",
          null,
          wanted,
        );
  };

  const oneAtATime = serially<TendyId>().on;

  const unkept = (tendy: TendyId): Refused => {
    const ended = [...records.values()]
      .filter((record) => record.kind === "ended")
      .map((record) => record.id);
    return refusedWith(
      { kind: "unknown", closest: closest(tendy, ended) },
      `no Tendy ${tendy} is kept here`,
    );
  };

  type Restorable =
    | {
        readonly kind: "restorable";
        readonly record: Ended;
        readonly life: KeptLife;
      }
    | Refused;

  const restorable = (tendy: TendyId, by: Hand): Restorable => {
    const record = find(tendy);
    if (record === null) return unkept(tendy);
    if (by.kind !== "person")
      return refusedWith(
        "denied",
        `${record.name} is restored by the person alone`,
      );
    if (record.kind === "live")
      return refusedWith(
        "invalid",
        `${record.name} has not ended, so there is nothing to restore`,
      );
    if (record.life.kind === "lost")
      return refusedWith(
        "invalid",
        `${record.name} ended before Tend kept what a Tendy was, so it cannot be restored`,
      );
    if (record.life.helping !== null)
      return refusedWith(
        "denied",
        `${record.name} was a helper of ${record.life.helping}, and ${record.life.helping} starts its own helpers: it is not restored`,
      );
    return { kind: "restorable", record, life: record.life };
  };

  const wearRefusal = (record: Ended): Refused | null => {
    const role = registry().role(record.role);
    if (role !== null && takeable().includes(record.role)) return null;
    const why =
      role === null ? "is no longer in the code folder" : unworn(role);
    return refusedWith(
      "invalid",
      `${record.name} wore the role ${record.role}, which ${why}: it cannot be restored until a Tendy can wear ${record.role}`,
    );
  };

  type Placed = { readonly kind: "placed"; readonly parent: TendyId } | Refused;

  const underRoot = (record: Ended): Placed => {
    const above = root();
    if (above === null)
      return refusedWith(
        { kind: "unknown", closest: [] },
        `${record.name} grew in a garden this daemon does not hold, and no Home is known to it yet: start Home, or restore it once the machine Home runs on has listed it`,
      );
    return { kind: "placed", parent: above };
  };

  const grewInEnded = (record: Ended, parent: string): Refused =>
    refusedWith(
      "invalid",
      `${record.name} grew in ${parent}, which has ended: restore ${parent} first`,
    );

  const placedElsewhere = (record: Ended, parent: TendyId): Placed => {
    if (elsewhere().some((one) => one.id === parent))
      return { kind: "placed", parent };
    const ended = options.endedElsewhere(parent);
    return ended === null ? underRoot(record) : grewInEnded(record, ended);
  };

  const placedUnder = (record: Ended): Placed => {
    if (record.parent === null) return underRoot(record);
    const parent = find(record.parent);
    if (parent === null) return placedElsewhere(record, record.parent);
    if (parent.kind === "ended") return grewInEnded(record, parent.name);
    return { kind: "placed", parent: parent.id };
  };

  const notRestored =
    (record: Ended) =>
    (remote: Remote, why: string): string => {
      const given = record.worktree;
      if (given?.kind === "archived")
        return `${record.name} was not restored, as its worktree of ${remote} could not be checked out again (its commits are kept ${refPlaceWords(given.ref, THIS_MACHINE)}): ${why}`;
      if (given?.kind === "kept")
        return `${record.name} was not restored, as its worktree kept at ${given.at} could not be taken back: ${why}`;
      return `${record.name} was not restored, as its worktree of ${remote} could not be checked out: ${why}`;
    };

  const newestSave = async (tendy: TendyId): Promise<RefName | null> => {
    const listed = await worktrees.saved().catch(() => null);
    if (listed === null || listed.kind !== "saved") return null;
    const own = listed.saved
      .filter((one) => one.tendy === tendy && one.branch === tendy)
      .sort((one, other) => other.save - one.save);
    return own[0]?.ref ?? null;
  };

  const restoreNow = async (tendy: TendyId, by: Hand): Promise<Answer> => {
    const found = restorable(tendy, by);
    if (found.kind === "refused") return found;
    const { record, life } = found;
    // The begin its end cut off has to see that it ended.
    if (beginning.pending.has(tendy))
      return refused(
        "invalid",
        `${record.name} was still starting when it ended: bring it back once that has stopped`,
      );
    const wearing = wearRefusal(record);
    if (wearing !== null) return wearing;
    const placed = placedUnder(record);
    if (placed.kind === "refused") return placed;
    if (isDraft(record.id)) {
      await write(liveAgain(record, life, placed.parent, null, null));
      return done("restored", record.id);
    }
    const role = registry().role(record.role)!;
    const folder = givenFolderIn(writer.doc(), record.id);
    const place =
      folder === null
        ? placeIn(role, placed.parent, readerOf(by, placed.parent))
        : await folderPlace(
            folder,
            worktrees,
            `${record.name} was not restored`,
          );
    if (place.kind === "refused") return place;
    const spawn = models.resolveSpawn(placed.parent, record.role, null);
    if (spawn.kind === "refused")
      return { kind: "refused", refusal: spawn.refusal };
    const given = record.worktree;
    const goneSince =
      given?.kind === "kept" && !(await worktrees.standing(given.at));
    const checkout = await checkedOut(
      record,
      place,
      notRestored(record),
      "kept-or-default",
      TIP,
      null,
    );
    if (checkout.kind === "refused") return checkout;
    const back = liveAgain(
      record,
      life,
      placed.parent,
      { home: spawn.route, on: spawn.route },
      checkout.at,
    );
    try {
      await write(back);
    } catch (error) {
      await releasing(back);
      return refused(
        "unreachable",
        `${record.name} was not restored: its record could not be kept (${thrownWords(error)})`,
      );
    }
    if (place.kind !== "worktree" || checkout.at === null)
      return done("restored", record.id);
    const at = heldAt(checkout.at, record.id);
    const refusedBy = (error: unknown): RepoFault => ({
      kind: "refused",
      why: thrownWords(error),
    });
    const commits =
      given?.kind === "archived"
        ? await worktrees.layBackCommits(at, given.ref).catch(refusedBy)
        : null;
    const changes =
      given === null
        ? null
        : given.kind !== "kept"
          ? given.changes
          : goneSince
            ? await newestSave(record.id)
            : null;
    // Changes go back only on the commit they were made on, so once they are
    // back the commits under them are too.
    const laid =
      changes === null
        ? commits
        : await worktrees.layBack(at, changes).catch(refusedBy);
    if (laid === null || laid.kind === "laid-back")
      return done("restored", record.id);
    if (
      given?.kind === "archived" &&
      commits !== null &&
      commits.kind !== "laid-back"
    )
      return doneAll({
        restored: record.id,
        work: `${record.name}'s branch is as Tend found it: what was kept for it was not laid back.`,
        ref: given.ref,
        ...(changes === null ? {} : { changes }),
        why: faultWords(commits),
      });
    return doneAll({
      restored: record.id,
      work: `${record.name}'s changes that were not committed were not laid back in its worktree, and stay in this machine's clone.`,
      changes,
      why: faultWords(laid),
    });
  };

  const restore = (tendy: TendyId, by: Hand): Promise<Answer> =>
    oneAtATime(tendy, async () => {
      const answer = await restoreNow(tendy, by);
      // One that never began still has its brief, and goes on to its start or to the wait for it.
      if (answer.kind === "done" && (await neverBegan(tendy)))
        options.background(`going on with ${tendy}, which was restored`, () =>
          goesOn(tendy),
        );
      return answer;
    });

  const leftBehind = async (record: Ended): Promise<void> => {
    const given = record.worktree;
    if (given?.kind === "archived" && isOnTheRemote(given.ref))
      report(
        `forgetting ${record.name}: its archived commits stay ${refPlaceWords(given.ref, THIS_MACHINE)}`,
        new Error("Tend has no way to remove a ref from a remote yet"),
      );
    if (given?.kind === "kept") await givingUp(record, given.at);
  };

  const placesWithout = (gone: TendyId): Snoozes =>
    new Map(
      [...snoozed].map(([garden, one]) => [
        garden,
        {
          ...one,
          place: placeWithout(one.place, gone, root() ?? gone, (parent) =>
            order
              .filter((id) => id !== garden && liveParentOf(id) === parent)
              .reverse(),
          ),
        },
      ]),
    );

  const forgetNow = async (tendy: TendyId, by: Hand): Promise<Answer> => {
    const record = find(tendy);
    if (record === null) return unkept(tendy);
    if (by.kind !== "person")
      return refused(
        "denied",
        `${record.name} is forgotten by the person alone`,
      );
    if (record.kind === "live")
      return refused(
        "invalid",
        `${record.name} has not ended: end it first, then forget it`,
      );
    try {
      await inTurn(async () => {
        const left = placesWithout(tendy);
        await writer.commit(
          (doc) =>
            new Map<PartKey, Json | null>([
              [INDEX, { ids: order.filter((id) => id !== tendy) }],
              ...(left.size === 0
                ? []
                : [[SNOOZES, snoozesPart(left)] as const]),
              ...partsNaming(doc, (segment) => segment === tendy).map(
                (part) => [part, null] as const,
              ),
              ...withoutKeptBoards(doc, (segment) => segment === tendy),
            ]),
        );
        records.delete(tendy);
        left.forEach((one, garden) => snoozed.set(garden, one));
        order.splice(order.indexOf(tendy), 1);
        revised();
        keptSaid.delete(tendy);
        unrevived.delete(tendy);
        startedOverFrom.delete(tendy);
        freshlyPinned.delete(tendy);
        setAside.delete(tendy);
        called.delete(tendy);
        owed.delete(tendy);
        touched();
      });
    } catch (error) {
      return refused(
        "unreachable",
        `${record.name} was not forgotten: its record could not be removed (${thrownWords(error)})`,
      );
    }
    await conversations
      .forget(tendy)
      .catch((error: unknown) =>
        report(
          `forgetting ${record.name}: its transcript and held words stay`,
          error,
        ),
      );
    await leftBehind(record);
    return done("forgotten", tendy);
  };

  const forgetEnded = (tendy: TendyId, by: Hand): Promise<Answer> =>
    oneAtATime(tendy, () => forgetNow(tendy, by));

  const named = (id: TendyId): boolean =>
    find(id) !== null ||
    id === backyardId ||
    options.backyardsElsewhere().includes(id) ||
    options.elsewhere().some((one) => one.id === id) ||
    options.endedElsewhere(id) !== null ||
    keptHomes().some((one) => one.home === id);

  const sweep = (): Promise<void> =>
    inTurn(async () => {
      const unnamed = (segment: string) =>
        MINTED.test(segment) && !named(TendyId.spelled(segment));
      const orphans = new Map<PartKey, Json | null>([
        ...partsNaming(writer.doc(), unnamed).map(
          (part) => [part, null] as const,
        ),
        ...withoutKeptBoards(writer.doc(), unnamed),
      ]);
      if (orphans.size === 0) return;
      await writer.commit(() => orphans);
      touched();
    });

  const renamedTo = async (entry: Live, name: string): Promise<Answer> => {
    try {
      await keep(entry.id, (was) => ({ ...was, name, proposedName: null }));
    } catch (error) {
      return refused(
        "unreachable",
        `${entry.name} was not renamed: its record could not be kept (${thrownWords(error)})`,
      );
    }
    if (entry.proposedName !== null) options.proposed(entry.id);
    return done("name", name);
  };

  const rename = async (renaming: Renaming, by: Hand): Promise<Answer> => {
    const entry = live(renaming.tendy);
    if (!isLive(entry)) return entry;
    const denied = mayRename(entry, by);
    if (denied !== null) return refused("denied", denied);
    const name = tidiedName(renaming.name);
    const refusing = refusedName(name, entry.name, entry.id);
    if (refusing !== null) return refused("invalid", refusing);
    if (name === entry.name) return done("name", name);
    return renamedTo(entry, name);
  };

  const keptEnded = (
    record: Ended,
    change: (was: Ended) => Ended,
  ): Promise<void> =>
    inTurn(async () => {
      const now = records.get(record.id);
      if (now?.kind === "ended") await kept(change(now));
    });

  const keepEnded = async (tendy: TendyId, by: Hand): Promise<Answer> => {
    const record = find(tendy);
    if (record === null) return unkept(tendy);
    if (by.kind !== "person")
      return refused(
        "denied",
        `${record.name} is deleted or kept by the person alone`,
      );
    if (record.kind === "live" || record.deletion === null)
      return refused(
        "invalid",
        `${record.name} does not wait to be deleted or kept`,
      );
    try {
      await keptEnded(record, (was) => ({ ...was, deletion: null }));
    } catch (error) {
      return refused(
        "unreachable",
        `${record.name} still waits to be deleted or kept: its record could not be kept (${thrownWords(error)})`,
      );
    }
    return done("kept", record.id);
  };

  const livingAbove = (record: Ended): TendyId | null => {
    let above = record.parent;
    while (above !== null) {
      const parent = find(above);
      if (parent === null)
        return elsewhere().some((one) => one.id === above) ? above : root();
      if (parent.kind === "live") return above;
      above = parent.parent;
    }
    return root();
  };

  const proposeName = async (
    tendy: TendyId,
    asked: string,
  ): Promise<Answer> => {
    const entry = live(tendy);
    if (!isLive(entry)) return entry;
    if (entry.parent === null)
      return refused(
        "denied",
        "Home's Tendy is named by the person alone, and proposes no name",
      );
    const kept = keptRefusal(entry.id, { kind: "renamed" });
    if (kept !== null) return { kind: "refused", refusal: kept };
    const name = tidiedName(asked);
    const refusing = refusedName(name, entry.name, entry.id);
    if (refusing !== null) return refused("invalid", refusing);
    if (name === entry.name) return done("name", name);
    try {
      await keep(entry.id, (was) =>
        was.proposedName === name ? was : { ...was, proposedName: name },
      );
    } catch (error) {
      return refused(
        "unreachable",
        `${entry.name}'s name was not proposed: its record could not be kept (${thrownWords(error)})`,
      );
    }
    options.proposed(entry.id);
    return done("proposed", name);
  };

  const stand = async (tendy: TendyId, said: string): Promise<Answer> => {
    const entry = live(tendy);
    if (!isLive(entry)) return entry;
    const line = tidiedStanding(said);
    const refusing = standingRefusal(line);
    if (refusing !== null) return refused("invalid", refusing);
    try {
      const begun = await keepWithin(entry.id, (was) => ({
        ...was,
        standing: { kind: "set", line, at: at() },
      }));
      if (begun === "unstarted")
        return refused(
          "unreachable",
          `${entry.name}'s standing was not set, and nothing changed: ${UNSTARTED_WRITE}`,
        );
    } catch (error) {
      return refused(
        "unreachable",
        `${entry.name}'s standing was not set: its record could not be kept (${thrownWords(error)})`,
      );
    }
    return done("standing", standingShown(line));
  };

  type Proposal =
    | { readonly kind: "proposal"; readonly entry: Live; readonly name: string }
    | Refused;

  const proposalOf = (tendy: TendyId, by: Hand): Proposal => {
    const entry = live(tendy);
    if (!isLive(entry)) return entry;
    if (entry.proposedName === null)
      return refusedWith("invalid", `${entry.name} has proposed no name`);
    if (by.kind !== "person")
      return refusedWith(
        "denied",
        `${entry.name}'s proposed name is kept or dropped by the person alone`,
      );
    return { kind: "proposal", entry, name: entry.proposedName };
  };

  const keepName = async (tendy: TendyId, by: Hand): Promise<Answer> => {
    const proposal = proposalOf(tendy, by);
    if (proposal.kind === "refused") return proposal;
    const { entry, name } = proposal;
    const refusing = refusedName(name, entry.name, entry.id);
    if (refusing !== null) return refused("invalid", refusing);
    return renamedTo(entry, name);
  };

  const dropName = async (tendy: TendyId, by: Hand): Promise<Answer> => {
    const proposal = proposalOf(tendy, by);
    if (proposal.kind === "refused") return proposal;
    try {
      await keep(proposal.entry.id, (was) => ({ ...was, proposedName: null }));
    } catch (error) {
      return refused(
        "unreachable",
        `${proposal.entry.name}'s proposed name was not dropped: its record could not be kept (${thrownWords(error)})`,
      );
    }
    options.proposed(proposal.entry.id);
    return done("dropped", proposal.name);
  };

  const overNow = async (entry: Live, by: Hand): Promise<Answer> => {
    await relaunched(entry.id);
    const before = runs.live(entry.id);
    try {
      await conversations.of(entry.id)?.rest(by);
    } catch (error) {
      // A final write can fail after the conversation has retired. Its
      // orphaned run would block the next launch even after storage recovers.
      if (
        before !== null &&
        runs.live(entry.id)?.id === before.id &&
        conversations.of(entry.id) === null
      )
        await runs
          .end(entry.id, by)
          .catch((failure: unknown) =>
            report(
              `ending ${entry.name}'s run after Start Over failed`,
              failure,
            ),
          );
      throw error;
    }
    const run = runs.live(entry.id);
    await runs.end(entry.id, by);
    await following.drain();
    if (run !== null) startedOverFrom.set(entry.id, run.id);
    const now = find(entry.id);
    const had =
      (run === null ? null : heldBy(run)) ??
      (now?.kind === "live" ? now.conversation : null);
    try {
      await keep(entry.id, (was) => ({ ...was, conversation: null }));
    } catch (error) {
      return refused(
        "unreachable",
        `${entry.name} was not started over: its run is stopped, but its record could not be kept (${thrownWords(error)})`,
      );
    }
    if (had !== null) setAside.set(entry.id, had);
    await conversations.startedOver(entry.id);
    await models.startedAnew(entry.id);
    return doneAll({ startedOver: entry.id, setAside: setAside.has(entry.id) });
  };

  const startOver = async (tendy: TendyId, by: Hand): Promise<Answer> => {
    const entry = live(tendy);
    if (!isLive(entry)) return entry;
    if (by.kind !== "person")
      return refused(
        "denied",
        `${entry.name} is started over by the person alone`,
      );
    if (stillStarting(tendy))
      return refused(
        "invalid",
        `${entry.name} is still starting: start it over once it has started`,
      );
    return startingOver.run(tendy, () =>
      overNow(entry, by).catch((error: unknown) =>
        refused(
          "unreachable",
          `Start Over for ${entry.name} could not finish (${thrownWords(error)})`,
        ),
      ),
    );
  };

  const backNow = async (
    entry: Live,
    row: number,
    by: Hand,
  ): Promise<Answer> => {
    if (waiting(entry.id) !== null) return refused("invalid", BACK_ASKED);
    await relaunched(entry.id);
    const gone = await conversations.goBack(entry.id, row, async () => {
      await runs.end(entry.id, by);
      try {
        await keep(entry.id, (was) => ({ ...was, conversation: null }));
        return null;
      } catch (error) {
        return refusal(
          "unreachable",
          `${entry.name} did not go back to an earlier message: its run is stopped, but its record could not be kept (${thrownWords(error)})`,
        );
      }
    });
    if (gone.kind === "refused") return gone;
    const woken = await relaunch(entry, "wentBack");
    if (woken.kind === "asleep")
      report(
        `launching ${entry.name} after it went back to an earlier message`,
        new Error(woken.why),
      );
    return doneAll({ wentBack: gone.words, replaced: gone.replaced });
  };

  const noneKept = (name: string): string =>
    `${name} has no earlier conversation to bring back: Tend keeps the one it started over from until something is said in the new one, and not across a restart of Tend`;

  const broughtBackNow = async (tendy: TendyId): Promise<Answer> => {
    await startingOver.pending.get(tendy)?.catch(() => undefined);
    const entry = live(tendy);
    if (!isLive(entry)) return entry;
    const held = setAside.get(tendy);
    if (held === undefined) return refused("invalid", noneKept(entry.name));
    const back = await conversations.broughtBack(tendy, async () => {
      if (setAside.get(tendy) !== held)
        return refusal("invalid", noneKept(entry.name));
      try {
        await keep(tendy, (was) => ({ ...was, conversation: held }));
      } catch (error) {
        return refusal(
          "unreachable",
          `${entry.name}'s earlier conversation was not brought back: its record could not be kept (${thrownWords(error)})`,
        );
      }
      setAside.delete(tendy);
      return null;
    });
    if (back.kind === "holds")
      return refused(
        "invalid",
        `${entry.name}'s earlier conversation was not brought back: the new one already holds something, and bringing the earlier one back would lose it`,
      );
    if (back.kind === "refused")
      return { kind: "refused", refusal: back.refusal };
    return done("broughtBack", tendy);
  };

  const bringBack = (tendy: TendyId, by: Hand): Promise<Answer> => {
    if (by.kind !== "person")
      return Promise.resolve(
        refused(
          "denied",
          "Only the person brings back a conversation a Tendy started over from.",
        ),
      );
    return goingBack.on(tendy, () => broughtBackNow(tendy));
  };

  const goBack = async (
    tendy: TendyId,
    row: number,
    by: Hand,
  ): Promise<Answer> => {
    if (by.kind !== "person") return refused("denied", BACK_PERSON);
    const entry = live(tendy);
    if (!isLive(entry)) return entry;
    if (stillStarting(tendy))
      return refused(
        "invalid",
        `${entry.name} is still starting: go back once it has started`,
      );
    return goingBack.on(tendy, () => backNow(entry, row, by));
  };

  const takeable = (): readonly RoleId[] =>
    registry()
      .roles()
      .filter((info) => info.pickable)
      .map((info) => info.id);

  const startable = (): readonly RoleOffered[] =>
    takeable().flatMap((id) => {
      const role = registry().role(id);
      return role === null ? [] : [startableOf(role)];
    });

  const unworn = (role: Role): string =>
    TEND_PLANTS.includes(role.id)
      ? TEND_GIVES_WORDS
      : `is a helper ${orJoined(startersOf(registry().supervising(), role.id))} starts`;

  const roleRefusal = (entry: Live, wanted: RoleId): Refused | null => {
    const can = takeable();
    if (can.includes(wanted)) return null;
    const choices = `${entry.name} can take ${orJoined(can)}`;
    const role = registry().role(wanted);
    if (role === null)
      return refusedWith(
        { kind: "unknown", closest: closest(wanted, can) },
        `no role is called ${wanted}: ${choices}`,
      );
    return refusedWith("denied", `${wanted} ${unworn(role)}: ${choices}`);
  };

  const leave = async (
    tendy: TendyId,
    retired: Promise<readonly Delivery[]>,
    by: Hand,
    asleep: (entry: Live, why: string) => Promise<void>,
  ): Promise<void> => {
    const queued = await retired;
    await runs.end(tendy, by);
    const entry = live(tendy);
    if (!isLive(entry) || (queued.length === 0 && held(tendy) === null)) return;
    const woken = await relaunch(entry, "kept");
    if (woken.kind === "asleep") await asleep(entry, woken.why);
    if (queued.length > 0) await conversations.of(tendy)?.carry();
  };

  const forNewRole = async (entry: Live, why: string): Promise<void> => {
    report(`launching ${entry.name} for its new role`, new Error(why));
  };

  const afterStop = async (entry: Live, why: string): Promise<void> => {
    report(
      `starting ${entry.name} again after you stopped it; the words that wait go when you next send it something`,
      new Error(why),
    );
    await conversations.note(
      entry.id,
      `Tend could not start ${entry.name} again after you stopped it, so the words that wait go when you next send it something: ${why}`,
    );
  };

  const endRun = (tendy: TendyId, waiting: readonly Delivery[]): void => {
    void leave(tendy, Promise.resolve(waiting), TEND_HAND, afterStop).catch(
      (error: unknown) =>
        report(
          `ending the run of ${find(tendy)?.name ?? "a Tendy"}'s program, which went on after you stopped it`,
          error,
        ),
    );
  };

  const retiring = new WeakSet<Conversation>();

  const retire = async (tendy: TendyId): Promise<void> => {
    await relaunched(tendy);
    const conversation = conversations.of(tendy);
    if (conversation === null || retiring.has(conversation)) return;
    retiring.add(conversation);
    const resting = conversation.state().kind === "idle";
    const left = leave(
      tendy,
      conversation.retire(),
      TEND_HAND,
      forNewRole,
    ).catch((error: unknown) =>
      report(`ending the run of ${tendy} for its new role`, error),
    );
    if (resting) await left;
  };

  const retireNow = async (tendy: TendyId, by: Hand): Promise<void> => {
    await relaunched(tendy);
    const conversation = conversations.of(tendy);
    if (conversation === null) return;
    await leave(tendy, conversation.rest(by), by, forNewRole).catch(
      (error: unknown) =>
        report(
          `ending the run of ${tendy} for a role that holds none of its program's own tools`,
          error,
        ),
    );
  };

  const toAnswer = async (tendy: TendyId, by: Hand): Promise<boolean> => {
    await relaunched(tendy);
    const entry = live(tendy);
    const run = runs.live(tendy);
    if (!isLive(entry) || run === null) return false;
    const now = programToolsOf(registry(), entry.role);
    if (run.plan.programTools === now) return false;
    await changed(tendy, now === "none" ? retireNow(tendy, by) : retire(tendy));
    return true;
  };

  const resting = (tendy: TendyId, conversation: Conversation): boolean =>
    turnState(tendy).kind === "idle" &&
    conversation.background() !== "running" &&
    conversation.settled();

  const needsRefresh = (entry: Live): boolean => {
    const run = runs.live(entry.id);
    const conversation = conversations.of(entry.id);
    if (
      run === null ||
      conversation === null ||
      retiring.has(conversation) ||
      held(entry.id) !== null ||
      turnOwed(entry.id)
    )
      return false;
    if (conversation.background() === "running" || heldAsLaunched(entry, run))
      return false;
    return (
      turnState(entry.id).kind === "working" || resting(entry.id, conversation)
    );
  };

  const reloaded = async (): Promise<void> => {
    await Promise.all(alive().map((entry) => toAnswer(entry.id, TEND_HAND)));
    await plantKept();
  };

  const release = async (tendy: TendyId): Promise<void> => {
    const entry = live(tendy);
    const conversation = conversations.of(tendy);
    if (
      !isLive(entry) ||
      conversation === null ||
      launching.has(tendy) ||
      relaunching.has(tendy) ||
      ending.has(tendy) ||
      changing.has(tendy)
    )
      return;
    if (held(tendy) !== null || !resting(tendy, conversation)) return;
    await leave(tendy, conversation.retire(), TEND_HAND, forNewRole);
  };

  const changed = <Done>(
    tendy: TendyId,
    work: Promise<Done>,
  ): Promise<Done> => {
    trackChange(
      tendy,
      Promise.allSettled([changing.get(tendy), work]).then(() => undefined),
    );
    return work;
  };

  const takeRole = (
    taking: RoleTaking,
    by: Hand,
    madeBy: MadeBy,
  ): Promise<Answer> => changed(taking.tendy, roleTaken(taking, by, madeBy));

  const nameAbove = (entry: Live): string | null => {
    const parent = aboveLive(entry);
    if (parent === null) return null;
    return (
      find(parent)?.name ??
      elsewhere().find((one) => one.id === parent)?.name ??
      null
    );
  };

  const roleTaken = async (
    taking: RoleTaking,
    by: Hand,
    madeBy: MadeBy,
  ): Promise<Answer> => {
    const entry = live(taking.tendy);
    if (!isLive(entry)) return entry;
    const changer = changerOf(
      entry,
      aboveLive(entry),
      by,
      madeBy,
      nameAbove(entry),
    );
    if (changer === null)
      return refused(
        "denied",
        `${entry.name}'s role is changed by the person, by ${entry.name} itself or by the Tendy one level above it`,
      );
    if (entry.parent === null)
      return refused("denied", "Home's Tendy is the Gardener and stays it");
    const kept = keptRefusal(entry.id, { kind: "role" });
    if (kept !== null) return { kind: "refused", refusal: kept };
    if (entry.helping !== null)
      return refused(
        "denied",
        `${entry.name} is a helper of ${entry.helping} and keeps the role ${entry.helping} started it in`,
      );
    if (stillStarting(entry.id))
      return refused(
        "invalid",
        `${entry.name} is still starting: change its role once it has started`,
      );
    if (taking.role === entry.role) return done("role", entry.role);
    return roleBecomes(entry, taking.role, changer, by);
  };

  const roleBecomes = async (
    entry: Live,
    role: RoleId,
    changer: RoleChanger,
    by: Hand,
  ): Promise<Answer> => {
    const refusing = roleRefusal(entry, role);
    if (refusing !== null) return refusing;
    const pinned = models.pinned(entry.id)?.on ?? null;
    const dropped =
      pinned !== null && !takes(entry, role, pinned) ? pinned : null;
    const spawn = models.resolveSpawn(
      gardenOf(entry),
      role,
      dropped === null ? keptChoice(pinned) : null,
    );
    if (spawn.kind === "refused")
      return { kind: "refused", refusal: spawn.refusal };
    try {
      const begun = await keepWithin(entry.id, (was) => ({
        ...was,
        role,
        routes: { home: spawn.route, on: spawn.route },
      }));
      if (begun === "unstarted")
        return refused(
          "unreachable",
          `${entry.name}'s role was not changed, and nothing changed: ${UNSTARTED_WRITE}`,
        );
      if (dropped !== null) await models.unpin(entry.id, role, by);
    } catch (error) {
      return refused(
        "unreachable",
        `${entry.name}'s role was not changed: its record could not be kept (${thrownWords(error)})`,
      );
    }
    if (dropped !== null)
      await conversations.note(
        entry.id,
        `Tend dropped ${entry.name}'s pin on ${pinWords(dropped)}: the role ${role} may not take it.`,
      );
    const next = registry().role(role);
    await conversations.notify(
      entry.id,
      roleChangedWords(
        changer,
        entry.role,
        role,
        next !== null && opensRole(next.skills, next.programTools),
      ),
    );
    if (!(await toAnswer(entry.id, by))) await retire(entry.id);
    return done("role", role);
  };

  const takes = (entry: Live, role: RoleId, on: PinnedOn): boolean =>
    on.kind === "ladder"
      ? models.pinnable(gardenOf(entry), role).includes(on.ladder)
      : on.kind === "model" || on.kind === "order" || on.kind === "choice"
        ? models.resolveSpawn(gardenOf(entry), role, { on, by: TEND }).kind ===
          "route"
        : models.pickRefusal(gardenOf(entry), role, on.route, TEND) === null;

  const pinWords = (on: PinnedOn): string =>
    on.kind === "ladder"
      ? `the fallback pool ${on.ladder}`
      : on.kind === "choice"
        ? (on.model ?? "the selected provider")
        : on.kind === "order"
          ? "its model and account order"
          : on.kind === "model"
            ? `${on.model}${on.pool === null ? "" : ` on ${on.pool}`}`
            : on.route.program;

  const seatOf = (id: TendyId): Seat | null => {
    const record = find(id);
    if (record !== null)
      return {
        name: record.name,
        machine,
        helping: record.kind === "live" ? record.helping : null,
        ended: record.kind === "ended",
      };
    const far = elsewhere().find((one) => one.id === id) ?? null;
    return far === null
      ? null
      : {
          name: far.name,
          machine: far.machine,
          helping: far.helping,
          ended: false,
        };
  };

  const placeRefusal = (entry: Live, parent: TendyId): Refused | null => {
    const refusing = moveRefusal({
      tendy: entry,
      parent,
      here: machine,
      seatOf,
      live: alive(),
    });
    return refusing === null ? null : refusedWith(refusing.kind, refusing.why);
  };

  const movable = ({ tendy, parent }: Growing): Answer | null => {
    const entry = live(tendy);
    if (!isLive(entry)) return entry;
    if (stillStarting(entry.id))
      return refused(
        "invalid",
        `${entry.name} is still starting: give it a new parent once it has started`,
      );
    const kept = keptRefusal(entry.id, { kind: "moved" });
    if (kept !== null) return { kind: "refused", refusal: kept };
    const holder = asleepAbove(entry.id);
    if (holder !== null)
      return refused(
        "invalid",
        holder.id === entry.id
          ? snoozedMovesWords(entry.name)
          : snoozedWithMovesWords(entry.name, holder.name),
      );
    const into = keptRefusal(parent, { kind: "movedInto", tendy: entry.id });
    if (into !== null) return { kind: "refused", refusal: into };
    const asleep = asleepAbove(parent);
    if (asleep !== null)
      return refused(
        "invalid",
        `${seatOf(parent)?.name ?? parent} is snoozed with ${asleep.name}, so nothing moves into it: garden.snooze with until awake wakes ${asleep.name} first`,
      );
    return placeRefusal(entry, parent);
  };

  const move = (growing: Growing): Promise<Answer> =>
    inTurn(async () => {
      const refusing = movable(growing);
      if (refusing !== null) return refusing;
      const was = live(growing.tendy);
      if (!isLive(was)) return was;
      const moved: Live = { ...was, parent: growing.parent };
      const ids = [
        ...order.filter((id) => id !== growing.tendy),
        growing.tendy,
      ];
      try {
        await writer.commit(
          () =>
            new Map<PartKey, Json | null>([
              [INDEX, { ids }],
              [keyOf(growing.tendy), moved],
            ]),
        );
      } catch (error) {
        return refused(
          "unreachable",
          `${was.name} was not moved: its record could not be kept (${thrownWords(error)})`,
        );
      }
      order.splice(0, order.length, ...ids);
      revised();
      records.set(growing.tendy, moved);
      touched();
      return done("parent", growing.parent);
    });

  const placedHere = (id: TendyId): InOrder | Refused => {
    const far = elsewhere().find((one) => one.id === id);
    if (far !== undefined)
      return { id, name: far.name, parent: far.parent, machine: far.machine };
    const entry = live(id);
    if (!isLive(entry)) return entry;
    return order.includes(id)
      ? { id, name: entry.name, parent: entry.parent, machine }
      : refusedWith(
          "invalid",
          `${entry.name} is still starting: place it once it has started`,
        );
  };

  const isPlaced = (read: InOrder | Refused): read is InOrder =>
    !("refusal" in read);

  const orderNow = (ordering: Ordering): Promise<Answer> =>
    inTurn(async () => {
      const tendy = placedHere(ordering.tendy);
      if (!isPlaced(tendy)) return tendy;
      const kept = keptRefusal(tendy.id, { kind: "ordered" });
      if (kept !== null) return { kind: "refused", refusal: kept };
      const after =
        ordering.after === "first" ? "first" : placedHere(ordering.after);
      if (after !== "first" && !isPlaced(after)) return after;
      const refusing = orderRefusal(tendy, after, machine);
      if (refusing !== null) return refusedWith(refusing.kind, refusing.why);
      const ids = orderedAfter(
        order,
        tendy.id,
        ordering.after,
        (id) => records.get(id)?.parent === tendy.parent,
      );
      try {
        await writer.commit(
          () => new Map<PartKey, Json | null>([[INDEX, { ids: [...ids] }]]),
        );
      } catch (error) {
        return refused(
          "unreachable",
          `${tendy.name} was not placed: the roster's order could not be kept (${thrownWords(error)})`,
        );
      }
      order.splice(0, order.length, ...ids);
      revised();
      touched();
      return done("after", ordering.after);
    });

  const movedNow = async (
    entry: Live,
    answer: Answer,
    restoreModel = false,
  ): Promise<Answer> => {
    if (answer.kind !== "done") return answer;
    if (runs.live(entry.id) !== null) {
      repinned(entry.id, restoreModel);
      return answer;
    }
    const spawn = spawnOf(entry);
    const routes =
      spawn.kind === "route" ? { home: spawn.route, on: spawn.route } : null;
    try {
      await keep(entry.id, (was) => ({
        ...was,
        routes,
        conversation:
          was.routes && routes && !sameProvider(was.routes.on, routes.on)
            ? null
            : was.conversation,
      }));
    } catch (error) {
      return refused(
        "unreachable",
        `${entry.name}'s pin is kept, but its next route could not be (${thrownWords(error)})`,
      );
    }
    // A failed launch can leave a reminder without a live run to move.
    if (options.hasProgramIssue?.(entry.id)) repinned(entry.id, restoreModel);
    return answer;
  };

  const pin = async (
    pinning: Pinning,
    by: Hand,
    temporary = false,
  ): Promise<Answer> => {
    const entry = live(pinning.tendy);
    if (!isLive(entry)) return entry;
    return movedNow(
      entry,
      await (temporary ? models.forTurn : models.pin)(
        entry.id,
        entry.role,
        pinning.on,
        by,
      ),
    );
  };

  const unpin = async (tendy: TendyId, by: Hand): Promise<Answer> => {
    const entry = live(tendy);
    if (!isLive(entry)) return entry;
    const restoreModel = models.pinned(entry.id)?.on.kind === "order";
    return movedNow(
      entry,
      await models.unpin(entry.id, entry.role, by),
      restoreModel,
    );
  };

  const layOver = async (pinning: Pinning, by: Hand): Promise<Answer> => {
    const entry = live(pinning.tendy);
    if (!isLive(entry)) return entry;
    return movedNow(
      entry,
      await models.layOver(entry.id, entry.role, pinning.on, by),
    );
  };

  const takeOff = async (tendy: TendyId, by: Hand): Promise<Answer> => {
    const entry = live(tendy);
    if (!isLive(entry)) return entry;
    const restoreModel = models.pinned(entry.id)?.on.kind === "order";
    return movedNow(
      entry,
      await models.takeOff(entry.id, entry.role, by),
      restoreModel,
    );
  };

  const hosting = (tendy: TendyId): Hosted => {
    const entry = live(tendy);
    if (!isLive(entry)) return entry;
    const on = nextOn(entry);
    const pin = models.pinned(entry.id)?.on ?? null;
    const offers = conversations.of(entry.id)?.offers() ?? NOTHING_OFFERED;
    const programs = options.keptPrograms(gardenOf(entry));
    const names = options.names(gardenOf(entry));
    return {
      kind: "hosting",
      hosting: {
        displayName: entry.name,
        alive: runs.live(entry.id) !== null,
        role: entry.role,
        pinned:
          pin?.kind !== "order" && pin?.kind !== "choice"
            ? pin
            : on === null
              ? null
              : { kind: "route", route: routePick(on) },
        ladders: models.pinnable(gardenOf(entry), entry.role),
        steps: stepsOf(entry, on, programs, names),
        worktree: entry.worktree !== null,
        runsOn: runsOnOf(on, names),
        programs,
        facts: conversations.facts(entry.id, on),
        limit: on === null ? null : models.limit(entry.id, on),
        usage: on === null ? [] : conversations.usage(on),
        can: offers.can,
        commands: offers.commands,
        widgets: conversations.widgets(entry.id),
        continues: continues(entry),
      },
    };
  };

  const stepsOf = (
    entry: Live,
    on: Route | null,
    programs: readonly KeptProgram[],
    names: RouteNames,
  ): readonly LadderStep[] =>
    models
      .steps(entry.id, entry.role, on)
      .filter(({ route }) => programs.some((one) => one.name === route.program))
      .map(({ route, state, frees }) => ({
        program: route.program,
        credential: route.credential,
        model: route.model,
        modelShown:
          route.model === null ? null : names.model(route.program, route.model),
        effort: route.effort,
        state,
        frees,
      }));

  const withRun = async <A>(
    tendy: TendyId,
    noRun: (entry: Live) => A,
    work: (entry: Live, conversation: Conversation) => Promise<A>,
  ): Promise<A | Refused> => {
    const entry = live(tendy);
    if (!isLive(entry)) return entry;
    const conversation = conversations.of(entry.id);
    return conversation === null ? noRun(entry) : work(entry, conversation);
  };

  const stoppingBeforeLaunch = new Map<TendyId, Promise<Stopping>>();
  const stop = async (tendy: TendyId, by: Hand): Promise<Stopping> => {
    const entry = live(tendy);
    if (!isLive(entry)) return entry;
    const owner = conversations.of(tendy);
    if (by.kind === "person") {
      submitting.delete(tendy);
      // A launch already in flight must not inject its automatic Continue.
      owed.delete(tendy);
      unrevived.delete(tendy);
    }
    const stopped = (result: Stopped): Stopping => ({
      kind: "stopped",
      ...result,
    });
    if (owner) return owner.stop(by).then(stopped, recoveryRefusal);
    if (by.kind !== "person" || entry.machine !== machine)
      return { kind: "stopped", withdrawn: [] };
    const pending = conversations
      .stopPending(tendy)
      .then(stopped, recoveryRefusal);
    stoppingBeforeLaunch.set(tendy, pending);
    try {
      return await pending;
    } finally {
      if (stoppingBeforeLaunch.get(tendy) === pending)
        stoppingBeforeLaunch.delete(tendy);
    }
  };

  const withdraw = (saying: SayOf, from: SaidFrom): Promise<TakenBack> =>
    withRun<TakenBack>(
      saying.tendy,
      (entry) =>
        refusedWith(
          "gone",
          `${entry.name} has no run, so nothing of yours waits queued for it`,
        ),
      (_entry, conversation) => conversation.withdraw(saying.id, from),
    );

  const forgetScreen = async (tendy: TendyId): Promise<Answer> => {
    const entry = live(tendy);
    if (!isLive(entry)) return entry;
    await conversations.forgetScreen(entry.id);
    return done("forgotten", entry.id);
  };

  const steer = (saying: SayOf): Promise<Answer> =>
    withRun<Answer>(
      saying.tendy,
      (entry) =>
        refused(
          "gone",
          `${entry.name} has no run, so nothing is live to steer into`,
        ),
      async (entry, conversation) => {
        const delivered = await conversation.steer(saying.id);
        if (delivered.kind === "held")
          return refused(
            "invalid",
            forkSteerWords(entry.name, forkNames(entry.id)),
          );
        return delivered.kind === "refused"
          ? { kind: "refused", refusal: delivered.refusal }
          : done("steered", entry.id);
      },
    );

  const compact = async (tendy: TendyId, by: Hand): Promise<Answer> => {
    if (by.kind !== "person")
      return refused(
        "denied",
        "Only the person compacts a Tendy's conversation.",
      );
    return withRun<Answer>(
      tendy,
      (entry) =>
        refused(
          "gone",
          `${entry.name} has no run, so there is no conversation to compact`,
        ),
      async (entry, conversation) => {
        if (waiting(entry.id) !== null)
          return refused("invalid", UNSETTLED_COMPACT);
        const refusal = await conversation.compact();
        return refusal === null
          ? done("compacting", entry.id)
          : { kind: "refused", refusal };
      },
    );
  };

  const compactItself = (tendy: TendyId, keep: string): Promise<Answer> =>
    withRun<Answer>(
      tendy,
      (entry) =>
        refused(
          "gone",
          `${entry.name} has no run, so there is no conversation to compact`,
        ),
      async (entry, conversation) => {
        const refusal = await conversation.compactWhenSettled(keep);
        return refusal === null
          ? done("compactsWhenTurnEnds", entry.id)
          : { kind: "refused", refusal };
      },
    );

  const resume = async (tendy: TendyId, by: Hand): Promise<Answer> => {
    const entry = live(tendy);
    if (!isLive(entry)) return entry;
    return conversations
      .resume(entry.id, by)
      .then(() => done("resumed", entry.id), recoveryRefusal);
  };

  const continues = (entry: Live): boolean => {
    const now = turnState(entry.id).kind;
    const edge = conversations.edge(entry.id)?.edge;
    return (
      now === "stoppedByDaemon" ||
      (now === "idle" &&
        (edge === "stopped" ||
          (edge === "opened" && runs.live(entry.id) === null)))
    );
  };

  const carryRefusal = (entry: Live, by: Hand): Answer | null => {
    if (by.kind !== "person") return refused("denied", CONTINUE_PERSON);
    if (waiting(entry.id) !== null) return refused("invalid", CONTINUE_ASKED);
    const now = turnState(entry.id).kind;
    if (now !== "idle" && now !== "stoppedByDaemon")
      return refused("invalid", UNSETTLED_CONTINUE);
    return continues(entry)
      ? null
      : refused("invalid", nothingInterrupted(entry.name));
  };

  const carryOn = async (tendy: TendyId, by: Hand): Promise<Answer> => {
    const entry = live(tendy);
    if (!isLive(entry)) return entry;
    const refusing = carryRefusal(entry, by);
    if (refusing !== null) return refusing;
    return beforeDelivery(tendy, async (stopped) => {
      const woken = await wake(entry.id);
      if (stopped()) return interruptedRequest();
      if (woken.kind !== "awake") return refused("unreachable", woken.why);
      const conversation = conversations.of(entry.id);
      if (conversation === null)
        return refused("gone", `${entry.name}'s run ended before it heard`);
      const delivered = await conversation.carryOn(CONTINUE_WORDS);
      return delivered.kind === "refused"
        ? { kind: "refused", refusal: delivered.refusal }
        : done("continued", entry.id);
    });
  };

  const follow = async (signal: AbortSignal): Promise<void> => {
    const inOrder = (work: () => Promise<void>): void => {
      void following(work).catch((error: unknown) =>
        report("keeping a Tendy's record", error),
      );
    };
    const kept = alive().flatMap((one) => {
      const of = forkIn(writer.doc(), one.id);
      return of === null ? [] : [[of, one.id] as const];
    });
    kept.forEach(([of, fork]) => calledFork(of, fork));
    goesOnEnding();
    goesOnPreparing();
    for (const tendy of options.projects.answered())
      options.background(`going on with ${tendy}`, () => goesOn(tendy));
    options.background("going on with those that never began", async () => {
      for (const { id } of alive())
        if (
          asleepAbove(id) === null &&
          asksAbout(id) === null &&
          (await neverBegan(id))
        )
          await goesOn(id);
    });
    inOrder(async () => new Set(kept.map(([of]) => of)).forEach(waitForForks));
    for await (const { tendy, event } of conversations.events.subscribe(
      signal,
    )) {
      if (event.kind === "resumable") {
        const run =
          runs
            .all()
            .filter((one) => one.tendy === tendy && one.token === event.token)
            .at(-1) ?? null;
        if (run !== null)
          inOrder(async () => {
            if (startedOverFrom.get(tendy) !== run.id)
              await keep(tendy, (was) => {
                // The new process can name its conversation before the switch
                // arrives. Never pair its token with the previous provider.
                if (was.routes && !sameProvider(was.routes.on, run.plan.route))
                  return was;
                return {
                  ...was,
                  conversation: {
                    token: event.token,
                    program: run.plan.route.program,
                    server: run.plan.server,
                  },
                };
              });
          });
      }
      if (event.kind === "switched") {
        inOrder(() =>
          keep(tendy, (was) => {
            // A restart must see the route and its resumable session together.
            const run = runs.live(tendy);
            const here = run && sameProvider(run.plan.route, event.route);
            const keepPrior =
              was.routes && sameProvider(was.routes.on, event.route);
            return {
              ...was,
              routes:
                was.routes === null ? null : { ...was.routes, on: event.route },
              conversation:
                here && run.plan.resume === null
                  ? heldBy(run)
                  : keepPrior
                    ? was.conversation
                    : null,
            };
          }),
        );
      }
      if (event.kind === "ended" && event.of === "work")
        inOrder(() => keep(tendy, (was) => ({ ...was, turns: was.turns + 1 })));
      if (event.kind === "ended" && event.of === "work")
        inOrder(async () => waitForForks(tendy));
    }
    await following.drain();
  };

  const atWork = (): number =>
    alive().filter((entry) => {
      if (entry.machine !== machine) return false;
      return (
        stillStarting(entry.id) ||
        relaunching.has(entry.id) ||
        AT_WORK.includes(ownWork(entry.id)?.kind ?? "idle")
      );
    }).length;

  const cut = (): readonly Cut[] =>
    alive().flatMap((entry) => {
      const edge = conversations.edge(entry.id);
      return cutHere(entry) && edge !== null
        ? [{ tendy: entry.id, name: entry.name, since: edge.at }]
        : [];
    });

  const revive = async (tendy: TendyId): Promise<Revived> => {
    const entry = find(tendy);
    if (
      !cutHere(entry) ||
      stoppingBeforeLaunch.has(tendy) ||
      ending.has(tendy) ||
      runs.live(tendy) !== null ||
      relaunching.has(tendy)
    )
      return { kind: "untouched" };
    owed.add(tendy);
    const woken = await relaunch(entry, "kept");
    if (woken.kind === "awake") return { kind: "revived" };
    if (woken.kind === "waits") return { kind: "untouched" };
    unrevived.set(tendy, woken.why);
    touched();
    return { kind: "refused", why: woken.why };
  };

  const wakeHeldForSignIn = async (): Promise<void> => {
    for (const entry of alive().filter(
      (one) =>
        one.machine === machine &&
        one.routes !== null &&
        models.signedOut(accountOf(one.routes.on)),
    )) {
      if (await conversations.wordsWaiting(entry.id)) await wake(entry.id);
    }
  };

  const namesOnce = (): ((garden: TendyId) => RouteNames) => {
    const read = new Map<TendyId, RouteNames>();
    return (garden) => {
      const kept = read.get(garden) ?? options.names(garden);
      read.set(garden, kept);
      return kept;
    };
  };

  const rosterEntryWith = (
    entry: Live,
    doc: Doc,
    state: WorkState,
    names: (garden: TendyId) => RouteNames,
  ): RosterEntry => ({
    id: entry.id,
    name: entry.name,
    role: entry.role,
    parent: entry.parent,
    machine: entry.machine as MachineId,
    worktree: entry.worktree,
    state,
    helping: entry.helping,
    reach: entry.reach,
    kept: keptHere(entry.id),
    turns: entry.turns,
    result: entry.result,
    runsOn: runsOnOf(entry.routes?.on ?? null, names(gardenOf(entry))),
    snooze: snoozeOf(entry),
    ...finishedOf(finishingIn(doc, entry.id)),
  });

  const rosterEntryOf =
    (names: (garden: TendyId) => RouteNames) =>
    (entry: Live): RosterEntry =>
      rosterEntryWith(entry, writer.doc(), state(entry.id), names);

  const rosterEntry = rosterEntryOf(options.names);

  const told = async (tendy: TendyId): Promise<Telling> => {
    const entry = live(tendy);
    if (!isLive(entry)) return entry;
    const lines = await conversations.pages(tendy).personLines();
    return {
      kind: "told",
      told: {
        brief: entry.brief === "" ? null : entry.brief,
        said: lines.map((one) => ({
          line: one.line,
          answered: one.answered,
          at: one.at,
          how: one.how,
        })),
        pressed: pressedIn(writer.doc(), tendy),
      },
    };
  };

  const archivedAs = (record: Ended, folder: string | null): ArchivedLine => ({
    id: record.id,
    name: record.name,
    role: record.role,
    parent: record.parent,
    startedAt: record.startedAt,
    endedAt: record.endedAt,
    endedBy: record.endedBy,
    why: record.life.kind === "kept" ? record.life.why : null,
    kept: record.life.kind === "kept",
    machine,
    deletion: record.deletion,
    leaves: leavesOf(record.worktree, folder),
  });

  const archivedLineCache = new WeakMap<
    Ended,
    { readonly folder: string | null; readonly line: ArchivedLine }
  >();

  const archivedLine = (record: Ended, doc: Doc): ArchivedLine => {
    const folder = givenFolderIn(doc, record.id);
    const known = archivedLineCache.get(record);
    if (known !== undefined && known.folder === folder) return known.line;
    const line = archivedAs(record, folder);
    archivedLineCache.set(record, { folder, line });
    return line;
  };

  let shelfCache: {
    readonly revision: number;
    readonly records: readonly Ended[];
  } | null = null;

  const shelved = (): readonly Ended[] => {
    const now = rosterRevision.now();
    if (shelfCache?.revision !== now) {
      const list: Ended[] = [];
      for (const record of records.values()) {
        if (
          record.kind === "ended" &&
          (record.life.kind === "lost" || record.life.helping === null)
        )
          list.push(record);
      }
      list.sort((one, other) => other.endedAt.localeCompare(one.endedAt));
      shelfCache = { revision: now, records: list };
    }
    return shelfCache.records;
  };

  let archivedCache: {
    readonly revision: number;
    readonly folderVer: number;
    readonly lines: readonly ArchivedLine[];
  } | null = null;

  const archived = (): readonly ArchivedLine[] => {
    const doc = writer.doc();
    const rev = rosterRevision.now();
    const folderVer = sectionVersion(doc, "folder/");
    if (
      archivedCache !== null &&
      archivedCache.revision === rev &&
      folderVer !== null &&
      archivedCache.folderVer === folderVer
    ) {
      return archivedCache.lines;
    }
    const items = shelved();
    const lines = new Array<ArchivedLine>(items.length);
    for (let i = 0; i < items.length; i += 1)
      lines[i] = archivedLine(items[i]!, doc);
    archivedCache =
      folderVer !== null ? { revision: rev, folderVer, lines } : null;
    return lines;
  };

  const deletionsWaiting = (): readonly DeletionWaiting[] =>
    [...records.values()]
      .flatMap((record) =>
        record.kind === "ended" && record.deletion !== null
          ? [
              {
                record,
                why:
                  record.life.kind === "kept"
                    ? record.life.why
                    : record.deletion.why,
              },
            ]
          : [],
      )
      .sort((one, other) =>
        one.record.endedAt.localeCompare(other.record.endedAt),
      )
      .flatMap(({ record, why }) => {
        const garden = livingAbove(record);
        const folder = givenFolderIn(writer.doc(), record.id);
        return garden === null
          ? []
          : [
              {
                tendy: record.id,
                name: record.name,
                garden,
                why,
                result: record.result,
                leaves: leavesOf(record.worktree, folder),
                machine,
                unchecked: record.unchecked || folder !== null,
              },
            ];
      });

  const archivedEntries = (): readonly ArchivedEntry[] =>
    shelved().map((record) => ({
      id: record.id,
      name: record.name,
      role: record.role,
      parent: record.parent,
      endedAt: record.endedAt,
      endedBy: record.endedBy,
      why: record.life.kind === "kept" ? record.life.why : null,
      result: record.result,
    }));

  const endedBy = (tendy: TendyId): Hand | null => {
    const record = records.get(tendy);
    return record?.kind === "ended" ? record.endedBy : null;
  };

  const fate = (owner: TendyId): Fate => {
    const record = find(owner);
    if (record === null) return "unknown";
    return record.kind === "ended" ? "ended" : "live";
  };

  type Built = {
    readonly doc: Doc;
    readonly touches: number;
    readonly revision: number;
    readonly roster: Roster;
  };

  let built: Built | null = null;
  let lastBuiltRoster: Roster | null = null;
  const rosterEntryCache = new Map<
    TendyId,
    {
      readonly entry: Live;
      readonly finishing: Finishing | "none";
      readonly rosterEntry: RosterEntry;
    }
  >();

  const sameSnooze = (
    one: RosterEntry["snooze"],
    other: RosterEntry["snooze"],
  ): boolean => {
    if (one === other) return true;
    if (one.kind !== other.kind) return false;
    if (one.kind === "awake") return true;
    const o = other as typeof one;
    return (
      one.until === o.until && one.with === o.with && one.grewIn === o.grewIn
    );
  };

  const sameRunsOn = (
    one: RosterEntry["runsOn"],
    other: RosterEntry["runsOn"],
  ): boolean => {
    if (one === other) return true;
    if (one === null || other === null) return false;
    return (
      one.program === other.program &&
      one.model === other.model &&
      one.modelShown === other.modelShown &&
      one.effort === other.effort &&
      sameJson(one.credential, other.credential)
    );
  };

  const rosterEntryCached = (
    entry: Live,
    doc: Doc,
    names: (garden: TendyId) => RouteNames,
  ): RosterEntry => {
    const currentState = state(entry.id);
    const kept = keptHere(entry.id);
    const runsOn = runsOnOf(entry.routes?.on ?? null, names(gardenOf(entry)));
    const snooze = snoozeOf(entry);
    const finishing = finishingIn(doc, entry.id);
    const prev = rosterEntryCache.get(entry.id);
    if (
      prev !== undefined &&
      prev.entry === entry &&
      prev.finishing === finishing &&
      sameKeptPlace(prev.rosterEntry.kept, kept) &&
      sameWorkState(prev.rosterEntry.state, currentState) &&
      sameSnooze(prev.rosterEntry.snooze, snooze) &&
      sameRunsOn(prev.rosterEntry.runsOn, runsOn)
    ) {
      return prev.rosterEntry;
    }
    const next: RosterEntry = {
      id: entry.id,
      name: entry.name,
      role: entry.role,
      parent: entry.parent,
      machine: entry.machine as MachineId,
      worktree: entry.worktree,
      state: currentState,
      helping: entry.helping,
      reach: entry.reach,
      kept,
      turns: entry.turns,
      result: entry.result,
      runsOn,
      snooze,
      ...finishedOf(finishing),
    };
    if (rosterEntryCache.size > 4096) rosterEntryCache.clear();
    rosterEntryCache.set(entry.id, { entry, finishing, rosterEntry: next });
    return next;
  };

  const rosterNow = (): Roster => {
    const doc = writer.doc();
    const touches = options.touches();
    const now = rosterRevision.now();
    if (
      built !== null &&
      built.doc === doc &&
      built.touches === touches &&
      built.revision === now
    )
      return built.roster;
    const names = namesOnce();
    const liveEntries = alive();
    const entries = new Array<RosterEntry>(liveEntries.length);
    let sameAsLast =
      lastBuiltRoster !== null &&
      lastBuiltRoster.entries.length === liveEntries.length;
    for (let i = 0; i < liveEntries.length; i += 1) {
      const one = rosterEntryCached(liveEntries[i]!, doc, names);
      entries[i] = one;
      if (sameAsLast && lastBuiltRoster!.entries[i] !== one) sameAsLast = false;
    }
    const roster: Roster = sameAsLast ? lastBuiltRoster! : { entries };
    lastBuiltRoster = roster;
    built = { doc, touches, revision: now, roster };
    world.clock.setTimeout(() => {
      if (built?.roster === roster) built = null;
    }, 0);
    return roster;
  };

  const boardShown = (
    entry: Live,
    code: Registry,
    doc: Doc,
    catalogue: ReturnType<typeof loadedCatalogue>,
  ): BoardShown => {
    try {
      const board = shownBoardOr(doc, entry.id, () => starterFor(entry));
      return boardShownOf(board, catalogue, (sources) =>
        options.readings(entry.id, sources),
      );
    } catch (error) {
      return {
        board: lockedBoard({ id: UNREAD_BOARD.id, regions: [UNREAD_BOARD] }),
        troubles: [
          {
            region: UNREAD_BOARD.id,
            why: `${entry.name}'s board could not be read: ${thrownWords(error)}`,
          },
        ],
        components: [],
        readings: [],
      };
    }
  };

  const activeOf = (state: WorkState, entry: Live): string => {
    if (state.kind === "waitingOnYou") return state.since;
    if (state.kind === "missed") return state.at;
    return conversations.edge(entry.id)?.at ?? entry.startedAt;
  };

  const sameWorkState = (one: WorkState, other: WorkState): boolean => {
    if (one === other) return true;
    if (one.kind !== other.kind) return false;
    switch (one.kind) {
      case "idle":
        return true;
      case "working": {
        const o = other as typeof one;
        return one.verb === o.verb && one.silentFor === o.silentFor;
      }
      case "waits":
        return one.forStep === (other as typeof one).forStep;
      case "waitingOnYou":
        return (
          one.ask === (other as typeof one).ask &&
          one.since === (other as typeof one).since
        );
      case "held":
        return sameJson(one.until, (other as typeof one).until);
      case "missed": {
        const o = other as typeof one;
        return (
          one.owes === o.owes &&
          one.owedTo === o.owedTo &&
          one.failure === o.failure &&
          one.at === o.at
        );
      }
      case "stoppedByDaemon":
        return sameJson(one.revival, (other as typeof one).revival);
      case "moving":
      case "chooses":
        return one.to === (other as typeof one).to;
    }
  };

  const sameStanding = (one: Standing, other: Standing): boolean => {
    if (one === other) return true;
    if (one.kind !== other.kind) return false;
    if (one.kind === "none") return true;
    const o = other as typeof one;
    return one.line === o.line && one.at === o.at;
  };

  const sameKeptPlace = (one: KeptPlace, other: KeptPlace): boolean => {
    if (one === other) return true;
    if (one.kind !== other.kind) return false;
    if (one.kind === "job") return one.job === (other as typeof one).job;
    return true;
  };

  const sameStrings = (
    one: readonly string[],
    other: readonly string[],
  ): boolean => {
    if (one === other) return true;
    if (one.length !== other.length) return false;
    for (let i = 0; i < one.length; i += 1)
      if (one[i] !== other[i]) return false;
    return true;
  };

  const sameReadings = (
    one: Tendy["readings"],
    other: BoardShown["readings"],
  ): boolean => {
    if (one === other) return true;
    if (one === null || one.length !== other.length) return false;
    for (let i = 0; i < one.length; i += 1) {
      const a = one[i]!;
      const b = other[i]!;
      if (
        a !== b &&
        (a.every !== b.every ||
          a.read !== b.read ||
          (a.source !== b.source &&
            (a.source.name !== b.source.name ||
              !sameJson(
                a.source.params as unknown as Json,
                b.source.params as unknown as Json,
              ))))
      )
        return false;
    }
    return true;
  };

  const sameNoteFacts = (one: NoteFacts, other: NoteFacts): boolean => {
    if (one === other) return true;
    if (
      one.facts.length === 0 &&
      other.facts.length === 0 &&
      one.cited.length === 0 &&
      other.cited.length === 0
    )
      return true;
    return sameJson(one as unknown as Json, other as unknown as Json);
  };

  const sameHolds = (one: Tendy["holds"], other: Tendy["holds"]): boolean => {
    if (one === other) return true;
    if (one === null || other === null) return false;
    if (one.toolkits !== other.toolkits) return false;
    if (one.looking.kind !== other.looking.kind) return false;
    if (
      one.looking.kind === "stopped" &&
      one.looking.garden !== (other.looking as typeof one.looking).garden
    )
      return false;
    if (one.listeners === other.listeners) return true;
    if (one.listeners.length !== other.listeners.length) return false;
    for (let i = 0; i < one.listeners.length; i += 1) {
      const a = one.listeners[i]!;
      const b = other.listeners[i]!;
      if (
        a.every !== b.every ||
        a.looked !== b.looked ||
        a.acted !== b.acted ||
        a.of.kind !== b.of.kind ||
        a.of.id !== b.of.id ||
        (a.failed === null) !== (b.failed === null) ||
        (a.failed !== null &&
          b.failed !== null &&
          (a.failed.at !== b.failed.at ||
            a.failed.what !== b.failed.what ||
            a.failed.why !== b.failed.why))
      )
        return false;
    }
    return true;
  };

  type CachedTendy = {
    readonly entry: Live;
    readonly tendy: Tendy;
  };
  const tendyCache = new Map<TendyId, CachedTendy>();
  let lastDataTendies: readonly Tendy[] | null = null;

  const tendyOf =
    (
      knownBy: KnownByOf,
      names: (garden: TendyId) => RouteNames,
      code: Registry,
      doc: Doc,
      catalogue: ReturnType<typeof loadedCatalogue>,
      entriesById: ReadonlyMap<TendyId, RosterEntry>,
    ) =>
    (entry: Live): Tendy => {
      const existingRoster = entriesById.get(entry.id);
      const currentState =
        existingRoster !== undefined ? existingRoster.state : state(entry.id);
      const kept =
        existingRoster !== undefined ? existingRoster.kept : keptHere(entry.id);
      const lineText = conversations.said(entry.id);
      const standing = standingOf(entry);
      const activeAt = activeOf(currentState, entry);
      const board = boardShown(entry, code, doc, catalogue);
      const rosterEntry =
        existingRoster ?? rosterEntryWith(entry, doc, currentState, names);
      const holds = options.holds(rosterEntry);
      const known = knownBy(entry.id);
      const notes = options.notes(entry.id);
      const prev = tendyCache.get(entry.id);
      if (
        prev !== undefined &&
        prev.entry === entry &&
        prev.tendy.line === lineText &&
        prev.tendy.activeAt === activeAt &&
        sameKeptPlace(prev.tendy.kept, kept) &&
        sameWorkState(prev.tendy.state, currentState) &&
        sameStanding(prev.tendy.standing, standing) &&
        prev.tendy.board === board.board &&
        prev.tendy.troubles === board.troubles &&
        prev.tendy.components === board.components &&
        sameReadings(prev.tendy.readings, board.readings) &&
        sameHolds(prev.tendy.holds, holds) &&
        sameStrings(prev.tendy.knownBy, known) &&
        sameNoteFacts(prev.tendy.notes, notes)
      ) {
        return prev.tendy;
      }
      const next: Tendy = {
        id: entry.id,
        name: entry.name,
        role: entry.role,
        parent: entry.parent,
        machine: entry.machine,
        helping: entry.helping,
        kept,
        state: currentState,
        line: lineText,
        standing,
        startedAt: entry.startedAt,
        activeAt,
        ...board,
        holds,
        knownBy: known,
        notes,
      };
      if (tendyCache.size > 4096) tendyCache.clear();
      tendyCache.set(entry.id, { entry, tendy: next });
      return next;
    };

  const leaveResult = async (
    tendy: TendyId,
    outcome: string,
    words: string,
  ): Promise<Answer> => {
    const entry = live(tendy);
    if (!isLive(entry)) return entry;
    const result: TendyResult = {
      id: ResultId.spelled(`r-${world.ids.mint()}`),
      outcome,
      words,
      at: at(),
    };
    try {
      const begun = await keepWithin(entry.id, (was) => ({ ...was, result }));
      if (begun === "unstarted")
        return refused(
          "unreachable",
          `${entry.name}'s result was not left, and nothing changed: ${UNSTARTED_WRITE}`,
        );
    } catch (error) {
      return refused(
        "unreachable",
        `${entry.name}'s result was not left: its record could not be kept (${thrownWords(error)})`,
      );
    }
    return done("left", { id: result.id, outcome, at: result.at });
  };

  const resultOf = (tendy: TendyId): Answer => {
    const record = find(tendy);
    if (record === null) return unknown(tendy);
    return record.result === null
      ? done("none", `${record.name} has left no result`)
      : done("result", record.result);
  };

  // The same component starts many boards. Select it afresh for inherited
  // settings, and discard all templates when the loaded code changes.
  let starterCode: Registry | null = null;
  const starterBoards = new Map<ComponentId | null, GardenBoard>();
  const starterTemplates = new Map<ComponentId | null, string | null>();
  const starterByTendy = new Map<
    TendyId,
    {
      readonly role: RoleId;
      readonly parent: TendyId | null;
      readonly isBackyard: boolean;
      readonly rawStarts: readonly KeptStart[];
      readonly id: ComponentId | null;
      readonly board: GardenBoard;
      readonly template: string | null;
    }
  >();
  const starterResolved = (record: Live) => {
    const code = registry();
    if (starterCode !== code) {
      starterBoards.clear();
      starterTemplates.clear();
      starterByTendy.clear();
      starterCode = code;
    }
    const rawStarts = starts(record.id);
    const isBackyard = record.id === backyardId;
    const prev = starterByTendy.get(record.id);
    if (
      prev !== undefined &&
      prev.role === record.role &&
      prev.parent === record.parent &&
      prev.isBackyard === isBackyard &&
      prev.rawStarts === rawStarts
    )
      return prev;
    const kept = startsOf(record, rawStarts);
    const all = isBackyard
      ? [
          ...kept,
          { role: record.role, component: SNOOZED_BOARD, at: record.id },
        ]
      : kept;
    const id = startedFrom(code, record.role, all);
    let board = starterBoards.get(id);
    if (!board) {
      board = startedBoardShared(code, record.role, all);
      starterBoards.set(id, board);
    }
    let tmpl = starterTemplates.get(id);
    if (tmpl === undefined) {
      tmpl = templateOf(code, id);
      starterTemplates.set(id, tmpl);
    }
    const resolved = {
      role: record.role,
      parent: record.parent,
      isBackyard,
      rawStarts,
      id,
      board,
      template: tmpl,
    };
    if (starterByTendy.size > 4096) starterByTendy.clear();
    starterByTendy.set(record.id, resolved);
    return resolved;
  };
  const starterFor = (record: Live): GardenBoard =>
    starterResolved(record).board;

  const boardPlace = (tendy: TendyId): BoardPlace => {
    const record = find(tendy);
    if (record === null) return { kind: "unknown" };
    if (record.kind === "ended") return { kind: "ended", name: record.name };
    return {
      kind: "here",
      name: record.name,
      starter: starterFor(record),
    };
  };

  const template = (tendy: TendyId): string | null => {
    const record = find(tendy);
    if (record === null || record.kind === "ended") return null;
    return starterResolved(record).template;
  };

  const keptSaid = new Map<TendyId, string>();

  const readWords = (
    read: FolderRead,
    remote: Remote | null,
    pin: ReadingAt,
  ): string | null => {
    if (read.kind === "placed" && pin.kind === "commit")
      return `Your folder ${read.at} is now a checkout of ${read.remote}, on no branch of its own, at the commit ${read.commit}. Tend puts it back there before each of your turns. Read the code there and do not change it: start a Tendy that works in a worktree for a change.`;
    if (read.kind === "placed")
      return `Your folder ${read.at} is now a checkout of ${read.remote}, on no branch of its own, at its default branch. Tend brings it up to date before each of your turns. Read the code there and do not change it: start a Tendy that works in a worktree for a change.`;
    if (read.kind === "folder" && read.cleared)
      return `Your garden has no repository now, so your folder ${read.at} is an empty folder again.`;
    if (read.kind !== "kept" && read.kind !== "emptied") return null;
    if (remote === null)
      return `Your garden has no repository now, and Tend could not empty your folder ${read.at} before this turn, so it stays as it was: ${read.why}`;
    if (read.kind === "emptied")
      return `Tend could not make your folder ${read.at} a checkout of ${remote} before this turn, so it is empty until Tend can: ${read.why}`;
    return `Tend could not bring your folder ${read.at} up to date with ${remote} before this turn, so it stays as it was: ${read.why}`;
  };

  const saidOnce = (
    tendy: TendyId,
    read: FolderRead,
    words: string | null,
  ): string | null => {
    if ((read.kind !== "kept" && read.kind !== "emptied") || words === null) {
      keptSaid.delete(tendy);
      return words;
    }
    if (keptSaid.get(tendy) === words) return null;
    keptSaid.set(tendy, words);
    return words;
  };

  const readIn = async (
    entry: Live,
    at: string,
    signal: AbortSignal,
  ): Promise<string | null> => {
    const place = placeIn(registry().role(entry.role)!, entry.id, PERSON_READS);
    const remote = place.kind === "reading" ? place.remote : null;
    const pin = readsIn(writer.doc(), entry.id);
    const fresh = freshlyPinned.get(entry.id);
    freshlyPinned.delete(entry.id);
    if (
      fresh !== undefined &&
      fresh.remote === remote &&
      pin.kind === "commit" &&
      fresh.commit === pin.commit
    )
      return null;
    const read: FolderRead =
      place.kind === "refused"
        ? { kind: "kept", at, why: place.refusal.why }
        : await worktrees.read(entry.id, remote, pin, signal);
    return saidOnce(entry.id, read, readWords(read, remote, pin));
  };

  const moveReading = async (
    tendy: TendyId,
    at: ReadingAt,
    signal: AbortSignal | null,
  ): Promise<Answer> => {
    const entry = live(tendy);
    if (!isLive(entry)) return entry;
    if (!reads(entry.role) || entry.worktree === null || ownFolder(entry))
      return refused(
        "invalid",
        `${entry.name} reads no checkout of its own, so there is none to put at a commit`,
      );
    const place = placeIn(registry().role(entry.role)!, entry.id, PERSON_READS);
    const remote = place.kind === "reading" ? place.remote : null;
    if (remote === null)
      return refused(
        "invalid",
        `${entry.name}'s garden has no repository, so there is no checkout to put at a commit`,
      );
    const was = readsIn(writer.doc(), tendy);
    freshlyPinned.delete(tendy);
    await writer.commit(() => new Map([readsPart(tendy, at)]));
    const read = await worktrees.read(tendy, remote, at, signal);
    if (read.kind === "placed" || read.kind === "refreshed")
      return done("at", read.commit);
    await writer.commit(() => new Map([readsPart(tendy, was)]));
    return refused(
      "unreachable",
      `${entry.name}'s checkout of ${remote} stays where it was: ${read.kind === "folder" ? "its folder was left empty" : read.why}`,
    );
  };

  const unread = (fork: TendyId): boolean => {
    const run = runs.live(fork);
    return (
      run !== null && run.plan.resume?.kind === "fork" && run.token === null
    );
  };

  const read = async (fork: TendyId, signal: AbortSignal): Promise<void> => {
    const heard = conversations.events.subscribe(signal);
    if (!unread(fork)) return;
    for await (const told of heard)
      if (told.tendy === fork && !unread(fork)) return;
  };

  const forking = (tendy: TendyId): boolean => called.has(tendy);

  const chainOf = (
    tendy: TendyId,
    seen: readonly TendyId[],
  ): readonly TendyId[] => {
    const from = forkedFromIn(writer.doc(), tendy);
    return from === null || seen.includes(from.of)
      ? [...seen, tendy]
      : chainOf(from.of, [...seen, tendy]);
  };

  const olderLink = (starter: TendyId): AboveAt | null => {
    const next = forkedFromIn(writer.doc(), starter);
    return next === null ? null : { fork: starter, row: next.before };
  };

  const aboveFrom = async (
    fork: TendyId,
    from: ForkedFrom,
    before: number,
  ): Promise<Above> => {
    const forkName = find(fork)?.name ?? "this Tendy";
    const starter = find(from.of);
    if (starter === null)
      return { kind: "unreadable", why: deletedWords(forkName) };
    const page = await orUnread(
      conversations.pages(from.of).upTo(from.before, before),
    );
    if (page === null)
      return {
        kind: "unreadable",
        why: unreadableWords(starter.name, forkName),
      };
    const older =
      page.older === null ? olderLink(from.of) : { fork, row: page.older.row };
    return {
      kind: "read",
      starter: from.of,
      name: starter.name,
      at: from.at,
      rows: page.rows,
      older,
    };
  };

  const above = async (
    tendy: TendyId,
    asked: AboveAt | null,
  ): Promise<Above> => {
    const fork = asked === null ? tendy : asked.fork;
    const from = chainOf(tendy, []).includes(fork)
      ? forkedFromIn(writer.doc(), fork)
      : null;
    if (from === null) return { kind: "none" };
    return aboveFrom(fork, from, asked === null ? from.before : asked.row);
  };

  const lookUp = (tendy: TendyId, words: string): Promise<FoundWords> => {
    const through: LookedThrough[] = [
      { tendy, pages: conversations.pages(tendy), point: null },
    ];
    for (const fork of chainOf(tendy, []).slice(0, -1)) {
      const from = forkedFromIn(writer.doc(), fork);
      if (from === null || find(from.of) === null) break;
      through.push({
        tendy: from.of,
        pages: conversations.pages(from.of),
        point: from.before,
      });
    }
    return lookedUp(words, through);
  };

  const forkNames = (starter: TendyId): readonly string[] =>
    (called.get(starter) ?? []).flatMap((fork) => find(fork)?.name ?? []);

  const heldWords = (name: string, tendy: TendyId, why: HeldWhy): string => {
    if (why === "forking") return forkWaitWords(name, forkNames(tendy));
    return why === "paced" ? options.pacedWords(tendy) : HELD[why](name);
  };

  const turnRuns = (tendy: TendyId): boolean =>
    (conversations.of(tendy)?.state().kind ?? "idle") !== "idle";

  const awaited = async (
    tendy: TendyId,
    forks: readonly TendyId[],
    taking: readonly Promise<Taken>[],
  ): Promise<void> => {
    const bound = new AbortController();
    const readAll = Promise.allSettled(taking).then(() =>
      Promise.all(forks.map((fork) => read(fork, bound.signal))),
    );
    await Promise.race([
      readAll,
      sleep(world.clock, FORK_WAIT_MS, bound.signal).catch(() => undefined),
    ]);
    bound.abort();
    keepCalled(tendy, stillStarting);
  };

  const forksTaken = (tendy: TendyId): Promise<void> => {
    takeForks(tendy);
    const already = awaiting.get(tendy);
    if (already !== undefined) return already;
    const forks = alive()
      .filter((one) => forkIn(writer.doc(), one.id) === tendy)
      .map((one) => one.id);
    const taking = forks.flatMap((fork) => relaunching.get(fork) ?? []);
    if (taking.length === 0) {
      keepCalled(tendy, stillStarting);
      return Promise.resolve();
    }
    called.set(tendy, [...new Set([...(called.get(tendy) ?? []), ...forks])]);
    return awaitOnce(tendy, () => awaited(tendy, forks, taking)).then(() => {
      void conversations
        .of(tendy)
        ?.carry()
        .catch((error: unknown) =>
          report(`carrying on ${tendy} after its forks`, error),
        );
    });
  };

  const waitForForks = (tendy: TendyId): void => {
    forksTaken(tendy).catch((error: unknown) =>
      report(`waiting for the forks of ${tendy} before its next turn`, error),
    );
  };

  const ready = async (tendy: TendyId): Promise<string | null> => {
    await forksTaken(tendy);
    const entry = find(tendy);
    if (entry === null || entry.kind !== "live") return null;
    const run = runs.live(tendy);
    const talk = conversations.of(tendy);
    if (
      run !== null &&
      talk !== null &&
      !retiring.has(talk) &&
      talk.background() !== "running" &&
      !heldAsLaunched(entry, run)
    ) {
      retiring.add(talk);
      void changed(
        tendy,
        leave(tendy, talk.retire(), TEND_HAND, forNewRole),
      ).catch((error: unknown) =>
        report(`refreshing the tools of ${entry.name}`, error),
      );
      return null;
    }
    if (entry.worktree === null || !reads(entry.role) || ownFolder(entry))
      return null;
    const bounded = new AbortController();
    const timer = world.clock.setTimeout(
      () =>
        bounded.abort(
          new Error(`it took longer than ${READ_MS / 1000} seconds`),
        ),
      READ_MS,
    );
    try {
      return await readIn(entry, entry.worktree, bounded.signal);
    } finally {
      world.clock.clearTimeout(timer);
    }
  };

  return {
    backyard: () => backyardId,
    keptHere,
    keptRefusal,
    plantKept,
    sleepers: () => alive().filter((entry) => asleepAbove(entry.id) !== null),
    snoozes: () => snoozed,
    leavesTo,
    grewIn: grewInto,
    snoozeInto,
    wakeOut,
    woken: () => woke,
    wokenTold,
    backyardTakes,
    ready,
    forking,
    above,
    lookUp,
    waitsFor: (tendy, why) =>
      heldWords(find(tendy)?.name ?? "this Tendy", tendy, why),
    root,
    homeOn,
    homeBlocked,
    newHome,
    startHome,
    homeStartedOn,
    homes,
    homeMoving,
    homeHeld,
    homeStill,
    withHome,
    homeStep,
    start,
    startWith,
    startForked,
    startDraft,
    begin,
    cardRefusal,
    isDraft,
    waitsToBegin,
    moveReading,
    readingOf: (tendy) => readsIn(writer.doc(), tendy),
    limitReach: (tendy) =>
      keep(tendy, (was) =>
        was.reach === "limited" ? was : { ...was, reach: "limited" },
      ),
    finishing: (tendy) => finishingIn(writer.doc(), tendy),
    keepFinishing,
    pressed: (tendy) => pressedIn(writer.doc(), tendy),
    keepPressed,
    say,
    sayPressed,
    wake,
    goesOn,
    ended: (ref) =>
      tendiesNamed(
        ref,
        [...records.values()].filter((record) => record.kind === "ended"),
      ).length > 0,
    known: (tendy) => find(tendy) !== null,
    restore,
    forget: forgetEnded,
    sweep,
    end,
    endWithin,
    rename,
    keepEnded,
    proposeName,
    stand,
    keepName,
    dropName,
    startOver,
    goBack,
    bringBack,
    takeRole,
    startable,
    opensRole: (tendy) => {
      const run = runs.live(tendy);
      return run !== null && opensRole(run.plan.skills, run.plan.programTools);
    },
    reloaded,
    leaveResult,
    resultOf,
    movable,
    move,
    order: orderNow,
    told,
    pin,
    unpin,
    layOver,
    takeOff,
    hosting,
    boardPlace,
    template,
    stop,
    endRun,
    withdraw,
    forgetScreen,
    steer,
    compact,
    compactItself,
    resume,
    carryOn,
    state,
    rests,
    promiseHeld,
    executing,
    roster: rosterNow,
    topologyRevision: () => rosterRevision.now(),
    placedOf: (tendy) => {
      const kept = find(tendy);
      return kept === null || kept.kind === "ended"
        ? { kind: "none" }
        : { kind: "live", parent: kept.parent };
    },
    lines: () => alive().map(line),
    deletionsWaiting,
    nameProposed: (tendy) => {
      const entry = find(tendy);
      return entry?.kind === "live" && entry.proposedName !== null
        ? { name: entry.name, proposed: entry.proposedName }
        : null;
    },
    archived,
    archivedEntries,
    helps: (tendy) => {
      const entry = find(tendy);
      return entry?.kind === "live" && entry.helping !== null;
    },
    nameTaken,
    endedBy,
    fate,
    nameOf: (tendy) => find(tendy)?.name ?? null,
    data: (ownRoster?: Roster) => {
      const code = registry();
      const roles = code.roles();
      const doc = writer.doc();
      const catalogue = loadedCatalogue(code.toolkits());
      const entriesById = new Map<TendyId, RosterEntry>();
      if (ownRoster !== undefined) {
        for (let i = 0; i < ownRoster.entries.length; i += 1) {
          const one = ownRoster.entries[i]!;
          entriesById.set(one.id, one);
        }
      }
      const builtTendies = alive().map(
        tendyOf(
          options.knownBy(),
          namesOnce(),
          code,
          doc,
          catalogue,
          entriesById,
        ),
      );
      let tendiesList: readonly Tendy[] = builtTendies;
      if (
        lastDataTendies !== null &&
        lastDataTendies.length === builtTendies.length
      ) {
        let same = true;
        for (let i = 0; i < builtTendies.length; i += 1) {
          if (lastDataTendies[i] !== builtTendies[i]) {
            same = false;
            break;
          }
        }
        if (same) tendiesList = lastDataTendies;
      }
      lastDataTendies = tendiesList;
      return {
        roles,
        tendies: tendiesList,
        asks: [],
        answered: [],
        drawn: [],
        pages: [],
        threads: [],
        waiting: [],
        machines: [],
        automations: [],
        repositories: [],
        descriptions: [],
        views: [],
        appearances: [],
        homesAway: homesAway(),
        moves: [],
        snoozes: [],
        backyards: [],
        machineRoles: machineRolesOf(roles),
      };
    },
    follow,
    cut,
    revive,
    wakeHeldForSignIn,
    release,
    betweenTurns: (tendy, words, change) => {
      const entry = live(tendy);
      if (!isLive(entry)) return Promise.resolve(entry);
      const busy = () =>
        refused(
          "denied",
          `${entry.name} has work in progress. Try again when it is idle.`,
        );
      if (archiveBusy(tendy) || submitting.has(tendy) || !atRest(state(tendy)))
        return Promise.resolve(busy());
      const move = async () => {
        await release(tendy);
        if (
          runs.live(tendy) ||
          runs.launching(tendy) ||
          !isLive(live(tendy)) ||
          !atRest(state(tendy))
        )
          return busy();
        if (runs.programs().has(tendy))
          return refused(
            "denied",
            `${entry.name}’s program is still stopping. The branch hasn’t changed. Try again after it stops.`,
          );
        return conversations.whileReleased(tendy, words, change);
      };
      return changed(tendy, move());
    },
    atWork,
  };
};
