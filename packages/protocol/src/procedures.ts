import { optionsAsked, pickAsked } from "./model-choice";
import {
  DO_SAYS,
  errandAsked,
  errandEnded,
  errandsSeen,
  phoneErrands,
  phoneSaying,
} from "./phone-agent";
import { message, variants, type MessageOf } from "./message";
import { saveAsked, saveDecided, saveFrom } from "./saving";
import type { ReadingAt } from "../../world/src/index";
import {
  at,
  decodeWith,
  dict,
  eitherShape,
  empty,
  filledSince,
  flag,
  isRecord,
  json,
  keptSince,
  list,
  nullable,
  refined,
  shaped,
  struct,
  text,
  union,
  whole,
  words,
  type At,
  type Shaped,
  type Json,
  type Schemed,
} from "./decode";
import { readingAt } from "./reading-at";
import {
  answer,
  doneCodec,
  hand,
  refusal,
  refusalRecord,
  type Answer,
  type Hand,
  type Refusal,
} from "./answer";
import {
  answered,
  answering,
  ask,
  dismissing,
  type Answering,
  type Dismissing,
} from "./ask";
import { letter, mailAbout, pointed, type Letter } from "./comments";
import { letterFromCodec, type LetterFrom } from "./letter-from";
import { pageToldRefusal } from "./page-contract";
import { pageFileAsked, pageFilePiece } from "./page-file";
import { filter, boardFilter } from "./filters";
import { boardEdit, cardPlace, type CardPlace } from "./garden-board";
import type { BoardEdit } from "./garden-template";
import {
  CallId,
  CheckId,
  Effort,
  LadderName,
  ModelId,
  PageId,
  ProgramName,
  RegionId,
  RoleId,
  SayId,
  ThreadId,
  TendyId,
  ToolkitId,
} from "./ids";
import { boardLayout, gardenPress, layoutRequest } from "./described";
import { WHY_AT_MOST, type After } from "./garden-tree";
import { SNOOZE_SAYS, snoozing } from "./snooze";
import {
  signInAsked,
  SECRETS_ASK_SAYS,
  SECRETS_SIGN_IN_SAYS,
  secretsAsked,
  SETTINGS_CHANGE_SAYS,
  SETTINGS_READ_SAYS,
  SETTINGS_WITHDRAW_SAYS,
  settingsAsked,
  settingsChange,
} from "./settings-change";
import {
  daemonReport,
  DROP_SAYS,
  GIVE_UP_SAYS,
  reportAsked,
  SAVED_SAYS,
  worktreeDrop,
  worktreeGiveUp,
  worktreesSavedAsked,
} from "./health";
import { boardViewing, REVEAL_SAYS, type BoardViewing } from "./board-view";
import { landing } from "./landing";
import { againAnswer, boardAgain } from "./readings";
import {
  wordAsked,
  wordOpened,
  wordPressed,
  wordsAsked,
  wordsFound,
} from "./live-words";
import {
  fact,
  limitShown,
  usageReading,
  type Fact,
  type LimitShown,
  type UsageReading,
} from "./facts";
import {
  machineLink,
  machinePress,
  machineReports,
  memoryFloor,
  programFound,
  programsOf,
  sshHosts,
  storageLine,
} from "./machines";
import { machineResources, resourcePress, resourcesAsked } from "./resources";
import {
  listedSetting,
  rolesCarried,
  rolesStarted,
  secretGiving,
  secretNamed,
  settingAdded,
  settingChoice,
  settingChangedHere,
  settingChangedOn,
  settingHere,
} from "./settings";
import {
  mcpProxyClientSecret,
  mcpProxyLanding,
  mcpProxyOn,
  mcpProxyServerOn,
  mcpProxySignInBegin,
  mcpProxyServerRow,
  mcpProxySignInStarted,
  mcpProxyToolListed,
} from "./mcp-proxy";
import {
  accountOn,
  accountSchedule,
  accountsOn,
  programAccounts,
  settingOn,
  signInCodeOn,
  signInKeyOn,
  signInOn,
  signInOpen,
  signInStanding,
  signInStarted,
} from "./accounts";
import { yourFolder, yourFolderOn } from "./your-folder";
import { pluginAsking, pluginPressing } from "./plugins";
import {
  folderListing,
  folderLookAsked,
  folderLooked,
  foldersAsked,
  type FoldersOn,
} from "./folders";
import { workState } from "./state";
import { archivedLine, roleInfo, tendyLine } from "./tendies";
import {
  ASK_MODELS_AGAIN_SAYS,
  modelsAskedAgain,
  picked,
  pickable,
  pickedCredential,
  picksOf,
  hostingPin,
  pinnedOn,
  recentModel,
  startsAsked,
  startsOn,
  type ModelsAskedAgain,
  type Picked,
  type PicksOf,
  type HostingPin,
  type PinnedOn,
} from "./picks";
import {
  inputField,
  pageBody,
  pressKept,
  subject,
  view,
  crossedBody,
  type PageBody,
  type PressKept,
  type Subject,
} from "./view";
import {
  above,
  aboveRead,
  howSaid,
  runsOn,
  transcriptAt,
  transcriptPage,
  TYPED,
  wholeAt,
  wholeSegment,
  type HowSaid,
  type RunsOn,
} from "./transcript";
import { findWords, foundWords } from "./find-words";
import {
  runLine,
  runOf,
  workflowRun,
  workflowShape,
  type RunOf,
} from "./workflows";
import {
  appended,
  begun,
  completed,
  fileDiscarded,
  fileOf,
  FileId,
  keptFile,
  returned,
  shareStart,
  sharePiece,
  shareUpload,
  uploadOf,
  uploadPiece,
  uploadStart,
} from "./files";
import { DRAFT_BYTES, isLongMessage } from "./long-message";
import { paletteHistory, paletteRun } from "./palette-history";
import {
  download,
  downloadOf,
  givenAfter,
  givenListing,
  givenPiece,
  givenRead,
} from "./given";
import {
  terminalLease,
  terminalOpened,
  terminalOpening,
  terminalRead,
  terminalWriting,
} from "./terminals";
import { committing, portingBuild } from "./update";
import { pushChoice } from "./notifications";
import {
  askOn,
  deviceOn,
  pairing,
  phoneDevice,
  phoneOn,
  phoneShown,
} from "./phone";
import { DIALING_MACHINE } from "./garden-home";
import {
  allowAsked,
  allowed,
  glance,
  heardAfter,
  hearing,
  listening,
  LOOK_SAYS,
  lookAsked,
  sightSent,
  speaking,
  overlayChanges,
  overlayHere,
  overlayThere,
  screenSaying,
  spokenSaying,
} from "./overlay";
import {
  storedChange,
  storedFact,
  storedNext,
  storedOf,
  storedWrite,
} from "./stored";

export type NoInput = {};

export const noInput: Shaped<NoInput> = empty;

export type TendyOf = { readonly tendy: TendyId };
export const tendyOf = struct<TendyOf>({ tendy: TendyId });

// The person's two ways out of a stall: one more reminder, or rest until the work changes.
export type Unstall = "remind" | "rest";
export type Unstalling = { readonly tendy: TendyId; readonly how: Unstall };
export const unstalling = struct<Unstalling>({
  tendy: TendyId,
  how: words<Unstall>(["remind", "rest"]),
});

export type Said = {
  readonly line: string;
  readonly answered: string | null;
  readonly at: At;
  readonly how: HowSaid;
};

export type Told = {
  readonly brief: string | null;
  readonly said: readonly Said[];
  readonly pressed: readonly PressKept[];
};

const toldWithNonePressed: Shaped<Told> = filledSince(
  { pressed: [] },
  struct<Told>({
    brief: nullable(text),
    said: list(
      filledSince(
        { how: TYPED },
        struct<Said>({
          line: text,
          answered: nullable(text),
          at,
          how: howSaid,
        }),
      ),
    ),
    pressed: list(pressKept),
  }),
);

export type Telling =
  | { readonly kind: "told"; readonly told: Told }
  | { readonly kind: "refused"; readonly refusal: Refusal };
export const telling = union<Telling>({
  told: { told: toldWithNonePressed },
  refused: { refusal },
});

export type BoardOf = { readonly board: Subject };
export const boardOf = struct<BoardOf>({ board: subject });

export type RoleOf = { readonly role: RoleId };
export const roleOf = struct<RoleOf>({ role: RoleId });

export type CheckOf = { readonly check: CheckId };
export const checkOf = struct<CheckOf>({ check: CheckId });

export type AnsweredFrom = {
  readonly ask: CallId;
  readonly garden: TendyId;
};
export const answeredFrom = struct<AnsweredFrom>({
  ask: CallId,
  garden: TendyId,
});

export type UndoOf = { readonly ask: CallId };
export const undoOf = struct<UndoOf>({ ask: CallId });

export type PageAsked = { readonly tendy: TendyId; readonly page: PageId };
export const pageAsked = struct<PageAsked>({ tendy: TendyId, page: PageId });

export type PageRead = { readonly revision: number; readonly body: PageBody };
export const pageRead = struct<PageRead>({ revision: whole, body: pageBody });

export type PhonePage = MessageOf<typeof phonePage>;
export const phonePage = variants({
  crossed: { revision: whole, body: crossedBody },
  notCrossed: { revision: whole },
});

export type Holdings = { readonly fills: number; readonly files: number };
export const holdings = struct<Holdings>({ fills: whole, files: whole });

export type CommandKind = "tendSkill" | "ownSkill" | "command" | "unsaid";
export const commandKind = words<CommandKind>([
  "tendSkill",
  "ownSkill",
  "command",
  "unsaid",
]);

export type ProgramCommand = MessageOf<typeof programCommand>;
export const programCommand = message({
  name: text,
  description: nullable(text),
  kind: commandKind,
});

export type WidgetPlacement = "above" | "below";

export type ProgramWidget = MessageOf<typeof programWidget>;
export const programWidget = message({
  key: text,
  placement: words<WidgetPlacement>(["above", "below"]),
  lines: list(text),
});

export type ProgramCan = { readonly steer: boolean; readonly compact: boolean };
export const programCan = struct<ProgramCan>({ steer: flag, compact: flag });

export type KeptProgram = MessageOf<typeof keptProgram>;
export const keptProgram = message({
  name: ProgramName,
  kind: text,
  shown: text,
});

export const STEP_STATES = ["now", "spent", "free", "elsewhere"] as const;

export type StepState = (typeof STEP_STATES)[number];

export type LadderStep = MessageOf<typeof ladderStep>;
export const ladderStep = message({
  program: ProgramName,
  credential: pickedCredential,
  model: nullable(ModelId),
  modelShown: nullable(text),
  effort: nullable(Effort),
  state: words(STEP_STATES),
  frees: nullable(at),
});

export type TendyHosting = {
  readonly displayName: string;
  readonly alive: boolean;
  readonly role: RoleId;
  readonly pinned: HostingPin | null;
  readonly ladders: readonly LadderName[];
  readonly steps: readonly LadderStep[];
  readonly worktree: boolean;
  readonly runsOn: RunsOn | null;
  readonly programs: readonly KeptProgram[];
  readonly facts: readonly Fact[];
  readonly limit: LimitShown | null;
  readonly usage: readonly UsageReading[];
  readonly can: ProgramCan;
  readonly commands: readonly ProgramCommand[];
  readonly widgets: readonly ProgramWidget[];
  readonly continues: boolean;
};

const hostingNow = filledSince(
  { usage: [] },
  struct<TendyHosting>({
    displayName: text,
    alive: flag,
    role: RoleId,
    pinned: nullable(hostingPin),
    ladders: list(LadderName),
    steps: list(ladderStep),
    worktree: flag,
    runsOn: nullable(runsOn),
    programs: list(keptProgram),
    facts: list(fact),
    limit: nullable(limitShown),
    usage: list(usageReading),
    can: programCan,
    commands: list(programCommand),
    widgets: list(programWidget),
    continues: flag,
  }),
);

const warningAsReading = (value: unknown): unknown => {
  if (
    !isRecord(value) ||
    !isRecord(value.limit) ||
    value.limit.kind !== "warning"
  )
    return value;
  const { window, utilization, resets } = value.limit;
  return { ...value, limit: null, usage: [{ window, utilization, resets }] };
};

export const tendyHosting: Shaped<TendyHosting> = keptSince(
  "a usage warning moved from limit into usage",
  hostingNow,
  (value, where, refuse) =>
    hostingNow.decode(warningAsReading(value), where, refuse),
);

export type Stopping = MessageOf<typeof stopping>;
export const stopping = variants({
  stopped: { withdrawn: list(returned) },
  refused: { refusal },
});

export type CaptureAsk = { readonly ask: string };
export const captureAsk = struct<CaptureAsk>({ ask: text });

export type Shot =
  | { readonly kind: "png"; readonly png: string }
  | { readonly kind: "refused"; readonly why: string };

export type Capture = { readonly ask: string; readonly shot: Shot };
export const capture = struct<Capture>({
  ask: text,
  shot: union<Shot>({ png: { png: text }, refused: { why: text } }),
});

export type TendyStart = {
  readonly role: RoleId;
  readonly parent: TendyId;
  readonly name: string | null;
  readonly brief: string;
  readonly machine: string | null;
  readonly route: Picked | null;
  readonly works: StartWorks;
  readonly once: string | null;
  readonly reads: ReadingAt;
  readonly tells: Tells;
  readonly reach: TendyReach;
};
export type StartWorks =
  | { readonly kind: "garden" }
  | { readonly kind: "repository"; readonly repository: string }
  | { readonly kind: "folder"; readonly at: string };
export const startWorks = union<StartWorks>({
  garden: {},
  repository: { repository: text },
  folder: { at: text },
});
export const GARDEN_WORKS: StartWorks = { kind: "garden" };
export type Tells = "starter" | "nobody";
export const TELLS: readonly Tells[] = ["starter", "nobody"];
const tells: Schemed<Tells> = {
  ...words(TELLS),
  schema: { type: "string", enum: [...TELLS] },
};
export type TendyReach = "all" | "limited";
export const REACHES: readonly TendyReach[] = ["all", "limited"];
export const tendyReach: Schemed<TendyReach> = {
  ...words(REACHES),
  schema: { type: "string", enum: [...REACHES] },
};
export type StartAsk = Omit<TendyStart, "reads" | "tells" | "reach">;
const asked = {
  role: RoleId,
  parent: TendyId,
  name: nullable(text),
  brief: text,
  machine: nullable(text),
  route: nullable(picked),
  works: startWorks,
  once: nullable(text),
};
export const startAsk = struct<StartAsk>(asked);
export const tendyStart = struct<TendyStart>({
  ...asked,
  reads: readingAt,
  tells,
  reach: tendyReach,
});
const startAddress = (input: TendyStart): Address =>
  input.machine === null ? caller() : itsMachine({ machine: input.machine });
const START_SAYS =
  "Starts a Tendy wearing the role named, with the brief you write yourself: what the work is for. Begin the brief with the person's own words in quotation marks, before anything of yours. The new Tendy works in a folder of its own that its role fixes: its own worktree of the repository chosen for the garden it starts in, when its role works in a worktree. Never name a folder or a path in the brief, and never say there where the work must stop unless the person said so: its role knows when its work ends. When a piece of work should be seen as its own, start a Tendy for it, not your program's own subagents, whose work nobody sees. parent is the id of the garden it starts in: your own id starts it inside your garden, working for you alone; the id of the garden you stand in starts it beside you, a peer on the same project. No other id is taken: the Tendy of a garden you start starts the Tendies inside it, so put that work in its brief. name is what the person will know it by, and its garden too: the project or the piece of work it is for, in 1 to 64 characters no other Tendy goes by. machine is null for your own, or a machine as `garden.machines` lists it: start a garden on the machine that holds the repository its work names, as `garden.machines` answers, not on yours by habit. A machine or a repository the person names by its name is named: no path is needed. `garden.about` with \"you\" gives your id, the id of the garden you stand in and your machine. route is null to run on what the garden's settings choose, or what it runs on instead: a program kept and turned on in that garden that fits its role, a credential of kind own for the program's own sign-in, or of kind home or tag with the name of an account or key the person added on the machine it runs on, and a model and an effort, each null for the program's own. The same check as the start form's refuses any other pick. works says where it works: of kind garden, where its role fixes in the garden it starts in; of kind repository, a repository the machine it starts on holds as `garden.machines` lists it or a folder on that machine that is a git repository, which the new Tendy's garden then works in as its own: a role that works in a worktree starts in one of it, and the Tendies started inside follow it; of kind folder, the folder at on that machine as it is, whatever its role, which Tend never empties or removes. once is null, or a key of your own for a start that may be asked twice: asked again with the same key and input, it answers the Tendy it started and starts none, and another input takes another key. You are woken once when it finishes: by the result it leaves, or by word that it went idle twice without one. So end your turn rather than wait in it; `garden.peers` shows its state meanwhile. Speak of a Tendy to the person by its name, as `garden.peers` gives it, never by its id.";

const heldInput = struct<NoInput>({});
const MACHINES_SAYS =
  "The machines the person has linked, each by the name the person reads it by: whether it answers now, as answers with the repositories it holds as held, or silent with why; and yours true for the one you run on. machine is what garden.start takes for it. A garden stands on the machine that holds the repository its work names: read this before you start one, and start it there, asking nothing. When two machines hold that repository and nothing the person said picks one, or no machine holds it, start nothing and choose nothing: raise one ask that says what each machine holds. No machine is ever left out.";

type PlacedHome = { readonly machine: string };
type LocalHome = { readonly machine: "local"; readonly program: string };
export type HomeStart = PlacedHome | LocalHome;

const placedHome = struct<PlacedHome>({ machine: text });
const localHome = struct<LocalHome>({
  machine: words(["local"]),
  program: text,
});
export const homeStart: Shaped<HomeStart> = shaped(
  eitherShape([localHome, placedHome]),
  (value, where, refuse) =>
    (isRecord(value) && Object.hasOwn(value, "program")
      ? localHome
      : placedHome
    ).decode(value, where, refuse),
);

export type HomeMove = { readonly machine: string };

export const homeMove = struct<HomeMove>({ machine: text });

export type MoveChoice = "ask" | "keep" | "leave";

export type HomeMoveStop = { readonly choice: MoveChoice };

export const homeMoveStop = struct<HomeMoveStop>({
  choice: words<MoveChoice>(["ask", "keep", "leave"]),
});

export const startedBy = (answer: Answer): TendyId | null => {
  if (answer.kind !== "done") return null;
  const read = decodeWith(TendyId, answer.done.started);
  return read.kind === "decoded" ? read.value : null;
};

export type TendyEnding = { readonly tendy: TendyId; readonly why: string };
export const tendyEnding = struct<TendyEnding>({ tendy: TendyId, why: text });

export type Renaming = { readonly tendy: TendyId; readonly name: string };
export const renaming = struct<Renaming>({ tendy: TendyId, name: text });

export type Moving = MessageOf<typeof moving>;
export const moving = message({
  tendy: TendyId,
  parent: TendyId,
  why: text,
});

const MOVE_SAYS = `Asks to move a Tendy, with every Tendy in its garden, to grow in another garden, for the organisation's reason you give. tendy is the id of any Tendy on this machine; parent is the id of the Tendy whose garden it joins, Home's Tendy or any Tendy outside the moved one's own garden; why is one line of at most ${WHY_AT_MOST} characters. The Tendy whose garden it leaves and the Tendy whose garden it joins each agree or refuse, and a side you head is agreed by your asking. Nothing moves until both agree, and a move nobody answers within a day lapses. You are told how it ends. Its worktree stays checked out where it is, and nothing is started or ended.`;

export type MoveAnswer = "agree" | "refuse";
const moveAnswer: Schemed<MoveAnswer> = {
  ...words<MoveAnswer>(["agree", "refuse"]),
  schema: { type: "string", enum: ["agree", "refuse"] },
};
export type MoveAnswering = MessageOf<typeof moveAnswering>;
export const moveAnswering = message({
  tendy: TendyId,
  head: TendyId,
  answer: moveAnswer,
  words: text,
});

const ANSWER_MOVE_SAYS = `Agrees to or refuses a move asked of your garden. tendy is the id of the Tendy asked to move; head is your own id, the side you answer for; words is your reason: a refusal gives one, in one line of at most ${WHY_AT_MOST} characters, and the asker reads it.`;

export type Ordering = { readonly tendy: TendyId; readonly after: After };
const after: Schemed<After> = {
  shape: { either: [{ words: ["first"] }, TendyId.shape] },
  decode: (value, where, refuse) =>
    value === "first" ? "first" : TendyId.decode(value, where, refuse),
  schema: {
    type: "string",
    description: "first, or the id of a Tendy in the same garden",
  },
};
export const ordering = struct<Ordering>({ tendy: TendyId, after });

const ORDER_SAYS =
  "Places a Tendy among the Tendies beside it in its garden: first, or right after the one named. tendy is its id, anywhere on the roster; after is first, or the id of a Tendy in the same garden. `garden.peers` gives the ids of the Tendies beside you and below you. Nobody is asked or told.";

export type Pinning = { readonly tendy: TendyId; readonly on: PinnedOn };
export const pinning = struct<Pinning>({ tendy: TendyId, on: pinnedOn });

export type HomeHaiku = {
  readonly on: boolean;
  readonly why: string | null;
};
export const homeHaiku = struct<HomeHaiku>({ on: flag, why: nullable(text) });

export type PuttingOnHaiku = { readonly on: boolean };
export const puttingOnHaiku = struct<PuttingOnHaiku>({ on: flag });

export type RoleWords = MessageOf<typeof roleWords>;
export const roleWords = message({
  tools: list(text),
  listens: list(text),
});

export type BoardPress = MessageOf<typeof boardPress>;
export const boardPress = message({
  board: subject,
  region: RegionId,
  at: whole,
  label: text,
  tool: text,
  input: json,
});

export type BoardTell = MessageOf<typeof boardTell>;
export const boardTell = message({
  board: subject,
  region: RegionId,
  words: refined(text, pageToldRefusal),
});

export type FieldsAsked = { readonly board: Subject; readonly tool: string };
export const fieldsAsked = struct<FieldsAsked>({ board: subject, tool: text });

export type FileWrite = MessageOf<typeof fileWrite>;
export const fileWrite = message({
  tendy: TendyId,
  path: text,
  text,
});

export const SEND_KEY_CHARS = 128;

const sendKey = refined(text, (key) =>
  key.trim() === "" || key.length > SEND_KEY_CHARS
    ? `a send's key is the page's own, 1 to ${SEND_KEY_CHARS} characters that are not all blank`
    : null,
);

export type Sending = { readonly letter: Letter; readonly key: string };
export const sending = struct<Sending>({ letter, key: sendKey });

export type Resolving = MessageOf<typeof resolving>;
export const resolving = message({
  thread: ThreadId,
  resolved: flag,
});

export type ThreadOf = { readonly thread: ThreadId };
export const threadOf = struct<ThreadOf>({ thread: ThreadId });

export type ReplyOn = { readonly thread: ThreadId; readonly body: string };
export const replyOn = struct<ReplyOn>({ thread: ThreadId, body: text });

export type Goes = "now" | "after";
export const goes = words<Goes>(["now", "after"]);

export const SHARED_TEXT_LIMIT = 32768;

export const SHARED_FILES_LIMIT = 8;

export type SharedMedia = MessageOf<typeof sharedMedia>;
export const sharedMedia = message({
  id: SayId,
  text: refined(text, (value) =>
    value.length <= SHARED_TEXT_LIMIT
      ? null
      : `shared words are at most ${SHARED_TEXT_LIMIT} characters`,
  ),
  files: refined(list(FileId), (files) =>
    files.length >= 1 &&
    files.length <= SHARED_FILES_LIMIT &&
    new Set(files).size === files.length
      ? null
      : `a share carries 1 to ${SHARED_FILES_LIMIT} different files`,
  ),
});

export type Saying = MessageOf<typeof saying>;
export const saying = message({
  tendy: TendyId,
  words: text,
  id: SayId,
  goes,
  files: list(FileId),
  pointed: list(pointed),
});

export { DRAFT_BYTES };

export const DRAFT_TOO_LARGE = `A conversation draft may be at most ${DRAFT_BYTES} bytes once written as JSON.`;

const draftText = refined(text, (draft) =>
  isLongMessage(draft) ? DRAFT_TOO_LARGE : null,
);

/** A draft and which writing of it this is: every write makes a new version, also one of the same words. */
export type DraftHeld = { readonly version: string; readonly draft: string };
export const draftHeld = struct<DraftHeld>({ version: text, draft: text });

/** Taken only while the computer still holds that version. The answer is what it then holds. */
export type DraftReplacing = {
  readonly tendy: TendyId;
  readonly version: string;
  readonly draft: string;
};
export const draftReplacing = struct<DraftReplacing>({
  tendy: TendyId,
  version: text,
  draft: draftText,
});

export type DraftWriting = { readonly tendy: TendyId; readonly draft: string };
export const draftWriting = struct<DraftWriting>({
  tendy: TendyId,
  draft: draftText,
});

export type SayOf = { readonly tendy: TendyId; readonly id: SayId };
export const sayOf = struct<SayOf>({ tendy: TendyId, id: SayId });

export type TakenBack = MessageOf<typeof takenBack>;
export const takenBack = variants({
  taken: { words: text, files: list(keptFile) },
  refused: { refusal },
});

export type GoingBack = { readonly tendy: TendyId; readonly row: number };
export const goingBack = struct<GoingBack>({ tendy: TendyId, row: whole });

export type RoleTaking = { readonly tendy: TendyId; readonly role: RoleId };
export const roleTaking = struct<RoleTaking>({ tendy: TendyId, role: RoleId });

export type ToolCall = { readonly call: string; readonly input: Json };
export const toolCall = struct<ToolCall>({ call: text, input: json });

export type ToolRun = MessageOf<typeof toolRun>;
export const toolRun = message({
  machine: text,
  within: ToolkitId,
  call: text,
  input: json,
});

export type Proposing = { readonly board: Subject; readonly edit: BoardEdit };
export const proposing = struct<Proposing>({ board: subject, edit: boardEdit });

export type Proposed = MessageOf<typeof proposed>;
export const proposed = variants({
  proposed: { proposal: text },
  refused: { reasons: list(text) },
});

export type Dropping = { readonly board: Subject; readonly proposal: string };
export const dropping = struct<Dropping>({ board: subject, proposal: text });

export type Erased =
  | { readonly kind: "note"; readonly name: string }
  | { readonly kind: "drawn"; readonly region: RegionId }
  | { readonly kind: "region"; readonly region: RegionId };
export const erased = union<Erased>({
  note: { name: text },
  drawn: { region: RegionId },
  region: { region: RegionId },
});

export type Erasing = { readonly tendy: TendyId; readonly card: Erased };
export const erasing = struct<Erasing>({ tendy: TendyId, card: erased });

export type Placing = { readonly tendy: TendyId; readonly place: CardPlace };
export const placing = struct<Placing>({ tendy: TendyId, place: cardPlace });

export type BoardChanged = MessageOf<typeof boardChanged>;
export const boardChanged = variants({
  changed: {},
  refused: { reasons: list(text) },
});

export type ProgramCallKind =
  "command" | "edit" | "read" | "mcp" | "web" | "other";

export type ProgramCall = MessageOf<typeof programCall>;
export const programCall = message({
  tool: text,
  input: json,
  call: words<ProgramCallKind>([
    "command",
    "edit",
    "read",
    "mcp",
    "web",
    "other",
  ]),
  subject: nullable(text),
  cwd: text,
});

export type GateAnswer = MessageOf<typeof gateAnswer>;
export const gateAnswer = variants({
  allow: {},
  refuse: { reason: text },
});

export type Published = MessageOf<typeof published>;
export const published = message({ name: text, value: json, at });

export type Kept = "ask" | "thread" | "run" | "check" | "capture";

export type Address =
  | { readonly kind: "daemon" }
  | { readonly kind: "tendy"; readonly tendy: TendyId }
  | { readonly kind: "machine"; readonly machine: string }
  | { readonly kind: "caller" }
  | { readonly kind: "kept"; readonly what: Kept; readonly id: string };

export type Addressing = Address | { readonly kind: "root" };

export const keptWhat = words<Kept>([
  "ask",
  "thread",
  "run",
  "check",
  "capture",
]);

export const about = union<Address>({
  daemon: {},
  tendy: { tendy: TendyId },
  machine: { machine: text },
  caller: {},
  kept: { what: keptWhat, id: text },
});

export type Silent = "refused" | "kept";

// What a call changes on the machine that answers it, judged by what the next call reads of that machine here: where a Tendy runs, its name, its garden, its role, its settings, whether it has ended, whether an ask is still open. A call that changes one of those is answered once this machine has listed the change.
export type Changes =
  "nothing" | "nothingTheNextCallReads" | "whatTheNextCallReads" | "asItsTool";

/** What a call that changes something does, where the person's hand counts for it from any machine. */
export type AnyMachineAs =
  // The machine it lands on looks at where it came from.
  | "judgedWhereItLands"
  // Hands a Tendy words or files, kept with where they came from.
  | "talks"
  // Ends, stops or resumes work and gives none.
  | "stopsOrResumes"
  // Names, orders or shows what is there.
  | "arranges"
  // Takes something off a board, or closes or deletes a comment.
  | "removes"
  // Chooses among what the settings of the Tendy's own machine offer.
  | "picksWhatIsOffered";

/** What a call that changes something does in a Tendy's hand or Tend's, from any machine, where the person's own counts only from the machine they sit at. */
export type OtherHandsAs =
  // Hands a Tendy a letter, kept with who wrote it.
  | "mailsATendy"
  // Runs a tool that only toolkits call.
  | "runsAToolkitsTool"
  // Starts a Tendy that goes by the settings of the machine it lands on.
  | "startsATendyHere";

export const OTHER_HANDS_AS: readonly OtherHandsAs[] = [
  "mailsATendy",
  "runsAToolkitsTool",
  "startsATendyHere",
];

// Where a call in the person's hand counts from: only the machine they sit at, or any machine. One that changes something says as what.
export type PersonAt =
  "theirMachine" | "anyMachine" | AnyMachineAs | OtherHandsAs;

export const onlyWhereTheySit = (at: PersonAt): boolean =>
  at === "theirMachine" || OTHER_HANDS_AS.some((one) => one === at);

type ReadsAt = "theirMachine" | "anyMachine";

type ChangesAt = "theirMachine" | AnyMachineAs | OtherHandsAs;

export type ToolOf = {
  readonly calls: readonly string[];
  readonly says: string;
  readonly onlyReads: boolean;
  /** Whether it can carry words to another Tendy or start one. A Tendy started with limited reach holds a changing tool only when it says false. */
  readonly reachesTendies?: boolean;
};

export type Procedure<I, A, S extends Silent, P extends PersonAt = PersonAt> = {
  readonly input: Shaped<I>;
  readonly answer: Shaped<A>;
  readonly addresses: (input: I) => Addressing;
  readonly silent: S;
  readonly changes: Changes;
  /** Whether it is a read answered only once something happens. Each ask is then its asker's own, and may end the one before it. */
  readonly listens: boolean;
  readonly personAt: P;
  readonly tool: ToolOf | null;
};

export type ToolProcedure<
  I,
  A,
  S extends Silent,
  T extends ToolOf,
  P extends PersonAt = PersonAt,
> = Procedure<I, A, S, P> & { readonly input: Schemed<I>; readonly tool: T };

const procedure = <I, A, S extends Silent, const P extends ChangesAt>(
  personAt: P,
  input: Shaped<I>,
  answer: Shaped<A>,
  addresses: (input: I) => Addressing,
  silent: S,
): Procedure<I, A, S, P> => ({
  input,
  answer,
  addresses,
  silent,
  changes: "whatTheNextCallReads",
  listens: false,
  personAt,
  tool: null,
});

const reading = <I, A, const P extends ReadsAt>(
  personAt: P,
  input: Shaped<I>,
  answer: Shaped<A>,
  addresses: (input: I) => Addressing,
): Procedure<I, A, "refused", P> => ({
  ...procedure("theirMachine", input, answer, addresses, "refused"),
  changes: "nothing",
  personAt,
});

const listeningRead = <I, A, const P extends ReadsAt>(
  ...read: Parameters<typeof reading<I, A, P>>
): Procedure<I, A, "refused", P> => ({ ...reading(...read), listens: true });

const runsTool = <I, A, const P extends ChangesAt>(
  personAt: P,
  input: Shaped<I>,
  answer: Shaped<A>,
  addresses: (input: I) => Addressing,
): Procedure<I, A, "refused", P> => ({
  ...procedure(personAt, input, answer, addresses, "refused"),
  changes: "asItsTool",
});

const withTool = <
  I,
  A,
  S extends Silent,
  const T extends ToolOf,
  const P extends (T["onlyReads"] extends true ? ReadsAt : ChangesAt),
>(
  personAt: P,
  input: Schemed<I>,
  answer: Shaped<A>,
  addresses: (input: I) => Addressing,
  silent: S,
  tool: T,
): ToolProcedure<I, A, S, T, P> => ({
  input,
  answer,
  addresses,
  silent,
  changes: tool.onlyReads ? "nothing" : "whatTheNextCallReads",
  listens: false,
  personAt,
  tool,
});

const unreadNext = <P extends { readonly changes: Changes }>(one: P): P => ({
  ...one,
  changes: "nothingTheNextCallReads",
});

const unkept = "refused";

export type Mailing = MessageOf<typeof mailing>;
export const mailing = message({
  to: TendyId,
  from: text,
  body: text,
  key: nullable(text),
  about: mailAbout,
});

export type WaitingOf = { readonly id: string };
export const waitingOf = struct<WaitingOf>({ id: text });

const daemon = (): Address => ({ kind: "daemon" });

const caller = (): Address => ({ kind: "caller" });

const whereThePersonSits = (): Address => ({
  kind: "machine",
  machine: DIALING_MACHINE,
});

const itsTendy = (input: { readonly tendy: TendyId }): Address => ({
  kind: "tendy",
  tendy: input.tendy,
});

const itsGarden = (input: { readonly of: TendyId }): Address => ({
  kind: "tendy",
  tendy: input.of,
});

const itsMachine = (input: { readonly machine: string }): Address => ({
  kind: "machine",
  machine: input.machine,
});

const picksAddress = (input: PicksOf): Address =>
  input.kind === "tendy" ? itsTendy(input) : itsMachine(input);

const foldersAddress = (input: { readonly on: FoldersOn }): Address =>
  input.on.kind === "garden"
    ? itsTendy({ tendy: input.on.garden })
    : itsMachine(input.on);

const theRoot = (): Addressing => ({ kind: "root" });

const itsBoard = (input: { readonly board: Subject }): Addressing => {
  if (input.board.kind === "tendy")
    return { kind: "tendy", tendy: input.board.tendy };
  return input.board.kind === "home" ? theRoot() : daemon();
};

const keptBy =
  <I>(what: Kept, id: (input: I) => string) =>
  (input: I): Address => ({ kind: "kept", what, id: id(input) });

export const PROCEDURES = {
  "settings.list": reading("anyMachine", noInput, list(listedSetting), daemon),
  "settings.write": procedure(
    "judgedWhereItLands",
    settingChoice,
    answer,
    itsTendy,
    "kept",
  ),
  "settings.read": withTool(
    "anyMachine",
    settingsAsked,
    answer,
    (input: { readonly garden: TendyId }): Address => ({
      kind: "tendy",
      tendy: input.garden,
    }),
    unkept,
    { calls: ["settings.read"], says: SETTINGS_READ_SAYS, onlyReads: true },
  ),
  "settings.change": withTool(
    "judgedWhereItLands",
    settingsChange,
    answer,
    (input: { readonly garden: TendyId }): Address => ({
      kind: "tendy",
      tendy: input.garden,
    }),
    unkept,
    {
      calls: ["settings.change"],
      says: SETTINGS_CHANGE_SAYS,
      onlyReads: false,
    },
  ),
  "settings.carry": withTool(
    "theirMachine",
    message({ toolkit: ToolkitId, role: text }),
    answer,
    caller,
    unkept,
    {
      calls: ["settings.carry"],
      onlyReads: false,
      says: "Propose one toolkit assignment across all gardens. Call from Home with the toolkit ID and a role ID such as builder for all Builders. Use * only when the person asks for every role, including future roles. Existing assignments stay. The person sees one question and must Save before anything changes.",
    },
  ),
  "settings.withdraw": withTool(
    "theirMachine",
    heldInput,
    answer,
    caller,
    unkept,
    {
      calls: ["settings.withdraw"],
      says: SETTINGS_WITHDRAW_SAYS,
      onlyReads: false,
    },
  ),
  "secrets.ask": withTool(
    "theirMachine",
    secretsAsked,
    answer,
    (input: { readonly garden: TendyId }): Address => ({
      kind: "tendy",
      tendy: input.garden,
    }),
    unkept,
    { calls: ["secrets.ask"], says: SECRETS_ASK_SAYS, onlyReads: false },
  ),
  "secrets.signIn": withTool(
    "theirMachine",
    signInAsked,
    answer,
    caller,
    unkept,
    {
      calls: ["secrets.signIn"],
      says: SECRETS_SIGN_IN_SAYS,
      onlyReads: false,
    },
  ),
  "settings.add": procedure(
    "judgedWhereItLands",
    settingAdded,
    answer,
    itsTendy,
    "refused",
  ),
  "settings.listHere": reading(
    "anyMachine",
    noInput,
    list(listedSetting),
    daemon,
  ),
  "settings.writeHere": procedure(
    "theirMachine",
    settingHere,
    answer,
    daemon,
    unkept,
  ),
  "settings.changeHere": procedure(
    "theirMachine",
    settingChangedHere,
    answer,
    daemon,
    unkept,
  ),
  "settings.secret": procedure(
    "theirMachine",
    secretGiving,
    answer,
    daemon,
    unkept,
  ),
  "settings.removeSecret": procedure(
    "theirMachine",
    secretNamed,
    answer,
    daemon,
    unkept,
  ),
  "palette.history": reading("anyMachine", noInput, paletteHistory, daemon),
  "palette.record": procedure(
    "theirMachine",
    paletteRun,
    doneCodec,
    daemon,
    unkept,
  ),
  "updates.commit": procedure(
    "theirMachine",
    committing,
    answer,
    daemon,
    unkept,
  ),
  "updates.port": procedure(
    "theirMachine",
    portingBuild,
    answer,
    daemon,
    unkept,
  ),
  "machines.links": reading("anyMachine", noInput, list(machineLink), daemon),
  "machines.held": withTool("anyMachine", heldInput, answer, caller, unkept, {
    calls: ["garden.machines"],
    says: MACHINES_SAYS,
    onlyReads: true,
  }),
  "machines.repositories": reading(
    "anyMachine",
    accountsOn,
    answer,
    itsMachine,
  ),
  "machines.press": procedure(
    "theirMachine",
    machinePress,
    answer,
    daemon,
    unkept,
  ),
  "machines.hosts": reading("anyMachine", noInput, sshHosts, daemon),
  "machines.signIn.begin": procedure(
    "theirMachine",
    accountsOn,
    signInStarted,
    daemon,
    unkept,
  ),
  "machines.signIn.complete": procedure(
    "theirMachine",
    signInCodeOn,
    signInStanding,
    daemon,
    unkept,
  ),
  "machines.signIn.status": reading(
    "anyMachine",
    signInKeyOn,
    signInStanding,
    daemon,
  ),
  "machines.signIn.cancel": procedure(
    "theirMachine",
    signInKeyOn,
    signInStanding,
    daemon,
    unkept,
  ),
  "machines.signIn.underWay": reading(
    "anyMachine",
    accountsOn,
    nullable(signInOpen),
    daemon,
  ),
  "machines.programs": reading(
    "anyMachine",
    programsOf,
    list(programFound),
    itsMachine,
  ),
  "settings.listOn": reading(
    "anyMachine",
    accountsOn,
    list(listedSetting),
    itsMachine,
  ),
  "settings.writeOn": procedure(
    "theirMachine",
    settingOn,
    answer,
    itsMachine,
    unkept,
  ),
  "settings.changeOn": procedure(
    "theirMachine",
    settingChangedOn,
    answer,
    itsMachine,
    unkept,
  ),
  "accounts.list": reading(
    "anyMachine",
    accountsOn,
    list(programAccounts),
    itsMachine,
  ),
  "accounts.add": procedure(
    "theirMachine",
    accountOn,
    answer,
    itsMachine,
    unkept,
  ),
  "accounts.remove": procedure(
    "theirMachine",
    accountOn,
    answer,
    itsMachine,
    unkept,
  ),
  "accounts.schedule": procedure(
    "theirMachine",
    accountSchedule,
    answer,
    itsMachine,
    unkept,
  ),
  "accounts.signIn.begin": unreadNext(
    procedure("theirMachine", signInOn, signInStarted, itsMachine, unkept),
  ),
  "accounts.signIn.complete": procedure(
    "theirMachine",
    signInCodeOn,
    signInStanding,
    itsMachine,
    unkept,
  ),
  "accounts.signIn.status": reading(
    "anyMachine",
    signInKeyOn,
    signInStanding,
    itsMachine,
  ),
  "accounts.signIn.cancel": unreadNext(
    procedure("theirMachine", signInKeyOn, signInStanding, itsMachine, unkept),
  ),
  "mcpProxy.list": reading(
    "anyMachine",
    mcpProxyOn,
    list(mcpProxyServerRow),
    itsMachine,
  ),
  "mcpProxy.tools": reading(
    "anyMachine",
    mcpProxyServerOn,
    list(mcpProxyToolListed),
    itsMachine,
  ),
  "mcpProxy.signIn.begin": unreadNext(
    procedure(
      "theirMachine",
      mcpProxySignInBegin,
      mcpProxySignInStarted,
      itsMachine,
      unkept,
    ),
  ),
  "mcpProxy.signIn.complete": unreadNext(
    procedure("theirMachine", mcpProxyLanding, answer, itsMachine, unkept),
  ),
  "mcpProxy.signOut": unreadNext(
    procedure("theirMachine", mcpProxyServerOn, answer, itsMachine, unkept),
  ),
  "mcpProxy.client.keep": unreadNext(
    procedure("theirMachine", mcpProxyClientSecret, answer, itsMachine, unkept),
  ),
  "overlay.glance": reading("theirMachine", noInput, glance, daemon),
  "overlay.tell": procedure("theirMachine", sightSent, answer, daemon, unkept),
  "overlay.speak": procedure("theirMachine", speaking, answer, daemon, unkept),
  "overlay.allow": procedure(
    "theirMachine",
    allowAsked,
    allowed,
    daemon,
    unkept,
  ),
  "overlay.listen": procedure(
    "theirMachine",
    listening,
    answer,
    daemon,
    unkept,
  ),
  "overlay.heard": listeningRead("theirMachine", heardAfter, hearing, daemon),
  "overlay.here": procedure(
    "theirMachine",
    overlayHere,
    overlayChanges,
    daemon,
    unkept,
  ),
  "overlay.there": reading("theirMachine", noInput, overlayThere, daemon),
  "overlay.screen": unreadNext(
    procedure("theirMachine", screenSaying, answer, theRoot, unkept),
  ),
  "overlay.forget": unreadNext(
    procedure("theirMachine", noInput, answer, theRoot, unkept),
  ),
  "overlay.look": withTool(
    "anyMachine",
    lookAsked,
    answer,
    whereThePersonSits,
    unkept,
    {
      calls: ["overlay.look"],
      says: LOOK_SAYS,
      onlyReads: true,
    },
  ),
  "overlay.say": unreadNext(
    procedure("theirMachine", spokenSaying, answer, theRoot, "kept"),
  ),
  "code.draft": reading("anyMachine", saveFrom, answer, itsTendy),
  "code.review": procedure("theirMachine", saveAsked, answer, daemon, unkept),
  "code.decide": procedure("theirMachine", saveDecided, answer, daemon, unkept),
  "code.yours": reading("anyMachine", yourFolderOn, yourFolder, itsMachine),
  "plugins.look": procedure(
    "theirMachine",
    pluginAsking,
    answer,
    daemon,
    unkept,
  ),
  "plugins.press": procedure(
    "theirMachine",
    pluginPressing,
    answer,
    daemon,
    unkept,
  ),
  "phone.state": reading("theirMachine", phoneOn, phoneShown, itsMachine),
  "phone.pair": unreadNext(
    procedure("theirMachine", phoneOn, pairing, itsMachine, unkept),
  ),
  "phone.devices": reading(
    "anyMachine",
    phoneOn,
    list(phoneDevice),
    itsMachine,
  ),
  "phone.revoke": unreadNext(
    procedure("theirMachine", deviceOn, answer, itsMachine, unkept),
  ),
  "phone.rekey": unreadNext(
    procedure("theirMachine", phoneOn, answer, itsMachine, unkept),
  ),
  "phone.approve": unreadNext(
    procedure("theirMachine", askOn, answer, itsMachine, unkept),
  ),
  "phone.decline": unreadNext(
    procedure("theirMachine", askOn, answer, itsMachine, unkept),
  ),
  "phone.push": procedure("theirMachine", pushChoice, answer, daemon, unkept),
  "phone.say": unreadNext(
    procedure("theirMachine", phoneSaying, answer, theRoot, "kept"),
  ),
  "phone.do": withTool(
    "judgedWhereItLands",
    errandAsked,
    answer,
    theRoot,
    unkept,
    {
      calls: ["phone.do"],
      says: DO_SAYS,
      onlyReads: false,
      reachesTendies: false,
    },
  ),
  "phone.errands": listeningRead(
    "theirMachine",
    errandsSeen,
    phoneErrands,
    theRoot,
  ),
  "phone.errandEnded": unreadNext(
    procedure("theirMachine", errandEnded, answer, theRoot, unkept),
  ),
  "person.activity": procedure(
    "theirMachine",
    struct({
      kind: words<"phone" | "window" | "check">(["phone", "window", "check"]),
    }),
    struct({ active: flag }),
    daemon,
    unkept,
  ),
  "shares.receive": procedure(
    "theirMachine",
    struct({
      id: SayId,
      text: refined(text, (value) =>
        value.trim() !== "" && value.length <= 32768
          ? null
          : "share between 1 and 32768 characters",
      ),
    }),
    answer,
    theRoot,
    unkept,
  ),
  "shares.begin": unreadNext(
    procedure("theirMachine", shareStart, begun, theRoot, unkept),
  ),
  "shares.append": unreadNext(
    procedure("theirMachine", sharePiece, appended, theRoot, unkept),
  ),
  "shares.complete": unreadNext(
    procedure("theirMachine", shareUpload, completed, theRoot, unkept),
  ),
  "shares.stop": unreadNext(
    procedure("theirMachine", shareUpload, fileDiscarded, theRoot, unkept),
  ),
  "shares.media": procedure(
    "theirMachine",
    sharedMedia,
    answer,
    theRoot,
    unkept,
  ),
  "phone.unpair": procedure("theirMachine", noInput, answer, daemon, unkept),
  "stored.read": reading("anyMachine", storedOf, storedFact, daemon),
  "stored.write": procedure(
    "theirMachine",
    storedWrite,
    answer,
    daemon,
    unkept,
  ),
  "stored.next": listeningRead("anyMachine", storedNext, storedChange, daemon),
  "folders.list": reading(
    "anyMachine",
    foldersAsked,
    folderListing,
    foldersAddress,
  ),
  "folders.look": reading(
    "anyMachine",
    folderLookAsked,
    folderLooked,
    foldersAddress,
  ),
  "memory.configure": procedure(
    "theirMachine",
    memoryFloor,
    doneCodec,
    itsMachine,
    unkept,
  ),
  "boards.saveFilter": unreadNext(
    procedure("arranges", boardFilter, doneCodec, itsBoard, unkept),
  ),
  "boards.filter": reading("anyMachine", boardOf, nullable(filter), itsBoard),
  "boards.drawn": reading(
    "anyMachine",
    boardOf,
    dict(RegionId, view),
    itsBoard,
  ),
  "boards.presence": reading("anyMachine", boardOf, list(hand), itsBoard),
  "boards.look": procedure("arranges", boardOf, doneCodec, itsBoard, unkept),
  "boards.captureListen": listeningRead(
    "anyMachine",
    boardOf,
    nullable(captureAsk),
    itsBoard,
  ),
  "boards.captureAnswer": procedure(
    "theirMachine",
    capture,
    doneCodec,
    keptBy("capture", (input: Capture) => input.ask),
    unkept,
  ),
  "boards.page": reading("anyMachine", pageAsked, pageRead, itsTendy),
  "boards.phonePage": reading("anyMachine", pageAsked, phonePage, itsTendy),
  "boards.pageFile": reading(
    "anyMachine",
    pageFileAsked,
    pageFilePiece,
    itsTendy,
  ),
  "boards.press": procedure(
    "theirMachine",
    boardPress,
    answer,
    itsBoard,
    unkept,
  ),
  "boards.tell": unreadNext(
    procedure("theirMachine", boardTell, answer, itsBoard, unkept),
  ),
  "boards.again": unreadNext(
    procedure("theirMachine", boardAgain, againAnswer, itsBoard, unkept),
  ),
  "words.open": reading(
    "theirMachine",
    wordAsked,
    wordOpened,
    (input: { readonly garden: TendyId }): Address => ({
      kind: "tendy",
      tendy: input.garden,
    }),
  ),
  "words.press": procedure(
    "theirMachine",
    wordPressed,
    answer,
    (input: { readonly garden: TendyId }): Address => ({
      kind: "tendy",
      tendy: input.garden,
    }),
    unkept,
  ),
  "words.find": reading(
    "anyMachine",
    wordsAsked,
    wordsFound,
    (input: { readonly garden: TendyId }): Address => ({
      kind: "tendy",
      tendy: input.garden,
    }),
  ),
  "gardens.press": unreadNext(
    procedure("theirMachine", gardenPress, answer, itsTendy, unkept),
  ),
  "boards.fields": reading(
    "anyMachine",
    fieldsAsked,
    nullable(list(inputField)),
    itsBoard,
  ),
  "boards.view": unreadNext(
    withTool(
      "arranges",
      boardViewing,
      answer,
      (input: BoardViewing): Address => ({
        kind: "tendy",
        tendy: input.garden,
      }),
      unkept,
      {
        calls: ["board.reveal"],
        says: REVEAL_SAYS,
        onlyReads: false,
        reachesTendies: false,
      },
    ),
  ),
  "boards.propose": unreadNext(
    procedure("theirMachine", proposing, proposed, itsBoard, "kept"),
  ),
  "boards.drop": unreadNext(
    procedure("removes", dropping, boardChanged, itsBoard, "kept"),
  ),
  "boards.keep": unreadNext(
    procedure("theirMachine", dropping, boardChanged, itsBoard, "kept"),
  ),
  "boards.erase": unreadNext(
    procedure("removes", erasing, answer, itsTendy, unkept),
  ),
  "boards.layout": unreadNext(
    procedure("theirMachine", layoutRequest, boardLayout, itsTendy, unkept),
  ),
  "boards.place": unreadNext(
    procedure("arranges", placing, answer, itsTendy, unkept),
  ),
  "boards.discard": unreadNext(
    procedure("removes", boardOf, boardChanged, itsBoard, unkept),
  ),
  "boards.lock": unreadNext(
    procedure("theirMachine", boardOf, boardChanged, itsBoard, unkept),
  ),
  "roles.list": reading("anyMachine", noInput, list(roleInfo), daemon),
  "roles.words": reading("anyMachine", roleOf, roleWords, daemon),
  "tendies.list": reading("anyMachine", noInput, list(tendyLine), daemon),
  "tendies.archived": reading(
    "anyMachine",
    noInput,
    list(archivedLine),
    daemon,
  ),
  "tendies.restore": procedure(
    "theirMachine",
    tendyOf,
    answer,
    itsTendy,
    unkept,
  ),
  "tendies.forget": procedure(
    "theirMachine",
    tendyOf,
    answer,
    itsTendy,
    unkept,
  ),
  "tendies.unstall": unreadNext(
    procedure("stopsOrResumes", unstalling, answer, itsTendy, unkept),
  ),
  "tendies.start": withTool(
    "startsATendyHere",
    tendyStart,
    answer,
    startAddress,
    unkept,
    {
      calls: ["garden.start", "garden.startOnce"],
      says: START_SAYS,
      onlyReads: false,
      reachesTendies: true,
    },
  ),
  "tendies.startHome": procedure(
    "theirMachine",
    homeStart,
    answer,
    itsMachine,
    unkept,
  ),
  "tendies.moveHome": procedure(
    "theirMachine",
    homeMove,
    answer,
    theRoot,
    unkept,
  ),
  "tendies.stopMove": procedure(
    "theirMachine",
    homeMoveStop,
    answer,
    theRoot,
    unkept,
  ),
  "tendies.claimHome": procedure(
    "theirMachine",
    heldInput,
    answer,
    daemon,
    unkept,
  ),
  "tendies.end": procedure(
    "judgedWhereItLands",
    tendyEnding,
    answer,
    itsTendy,
    "kept",
  ),
  "tendies.say": unreadNext(
    procedure("talks", saying, answer, itsTendy, "kept"),
  ),
  "tendies.draft": reading("anyMachine", tendyOf, text, itsTendy),
  "tendies.keepDraft": unreadNext(
    procedure("talks", draftWriting, doneCodec, itsTendy, unkept),
  ),
  "tendies.heldDraft": reading("anyMachine", tendyOf, draftHeld, itsTendy),
  "tendies.replaceDraft": unreadNext(
    procedure("talks", draftReplacing, draftHeld, itsTendy, unkept),
  ),
  "tendies.sent": reading("anyMachine", tendyOf, list(text), itsTendy),
  "tendies.transcript": reading(
    "anyMachine",
    transcriptAt,
    transcriptPage,
    itsTendy,
  ),
  "tendies.find": reading("anyMachine", findWords, foundWords, itsTendy),
  "tendies.whole": reading("anyMachine", wholeAt, wholeSegment, itsTendy),
  "tendies.above": reading("anyMachine", aboveRead, above, itsTendy),
  "tendies.takeRole": procedure(
    "theirMachine",
    roleTaking,
    answer,
    itsTendy,
    "kept",
  ),
  "tendies.rename": procedure("arranges", renaming, answer, itsTendy, "kept"),
  "tendies.move": withTool(
    "judgedWhereItLands",
    moving,
    answer,
    itsTendy,
    "kept",
    {
      calls: ["garden.move"],
      says: MOVE_SAYS,
      onlyReads: false,
      reachesTendies: true,
    },
  ),
  "tendies.answerMove": withTool(
    "judgedWhereItLands",
    moveAnswering,
    answer,
    itsTendy,
    "kept",
    {
      calls: ["garden.answerMove"],
      says: ANSWER_MOVE_SAYS,
      onlyReads: false,
      reachesTendies: true,
    },
  ),
  "tendies.order": unreadNext(
    withTool("arranges", ordering, answer, itsTendy, "kept", {
      calls: ["garden.order"],
      says: ORDER_SAYS,
      onlyReads: false,
      reachesTendies: true,
    }),
  ),
  "tendies.snooze": withTool(
    "stopsOrResumes",
    snoozing,
    answer,
    itsGarden,
    "kept",
    {
      calls: ["garden.snooze"],
      says: SNOOZE_SAYS,
      onlyReads: false,
      reachesTendies: true,
    },
  ),
  "tendies.startOver": unreadNext(
    procedure("theirMachine", tendyOf, answer, itsTendy, unkept),
  ),
  "tendies.bringBack": unreadNext(
    procedure("theirMachine", tendyOf, answer, itsTendy, unkept),
  ),
  "tendies.goBack": unreadNext(
    procedure("theirMachine", goingBack, answer, itsTendy, unkept),
  ),
  "tendy.options": withTool(
    "anyMachine",
    optionsAsked,
    answer,
    ({ of }) => picksAddress(of),
    unkept,
    {
      calls: ["tendy.options"],
      onlyReads: true,
      says: "Shows what a Tendy runs on, its inherited and chosen model and account order, what is available on its machine, limits and any current issue. Give the Tendy id from garden.peers. Reading never changes its choice.",
    },
  ),
  "tendy.pick": unreadNext(
    withTool("picksWhatIsOffered", pickAsked, answer, itsTendy, unkept, {
      calls: ["tendy.pick"],
      onlyReads: false,
      reachesTendies: true,
      says: "Choose a model, program, account or effort for one Tendy below you. Read tendy.options first. Use approved when present, otherwise order. Choose a ready account there and, when specific models are configured, a model from that list. Omit unchanged fields. The choice lasts one turn by default. Use duration tendy for an ongoing choice, or inherit alone to restore the original choice. Only the person can remove their own choice. Shared changes use settings.change and wait for the person.",
    }),
  ),
  "tendies.pin": unreadNext(
    procedure("picksWhatIsOffered", pinning, answer, itsTendy, "kept"),
  ),
  "tendies.unpin": unreadNext(
    procedure("picksWhatIsOffered", tendyOf, answer, itsTendy, "kept"),
  ),
  "tendies.homeOnHaiku": reading("anyMachine", noInput, homeHaiku, theRoot),
  "tendies.putHomeOnHaiku": procedure(
    "theirMachine",
    puttingOnHaiku,
    answer,
    theRoot,
    unkept,
  ),
  "tendies.stop": unreadNext(
    procedure("stopsOrResumes", tendyOf, stopping, itsTendy, unkept),
  ),
  "tendies.withdraw": unreadNext(
    procedure("judgedWhereItLands", sayOf, takenBack, itsTendy, unkept),
  ),
  "tendies.steer": unreadNext(
    procedure("talks", sayOf, answer, itsTendy, unkept),
  ),
  "tendies.compact": unreadNext(
    procedure("stopsOrResumes", tendyOf, answer, itsTendy, unkept),
  ),
  "tendies.resume": unreadNext(
    procedure("stopsOrResumes", tendyOf, answer, itsTendy, unkept),
  ),
  "tendies.continue": unreadNext(
    procedure("stopsOrResumes", tendyOf, answer, itsTendy, unkept),
  ),
  "tendies.state": reading("anyMachine", tendyOf, workState, itsTendy),
  "tendies.told": reading("anyMachine", tendyOf, telling, itsTendy),
  "tendies.landed": reading("anyMachine", tendyOf, landing, itsTendy),
  "tendies.hosting": reading("anyMachine", tendyOf, tendyHosting, itsTendy),
  "tendies.picks": reading("anyMachine", picksOf, pickable, picksAddress),
  "models.startsOn": reading("anyMachine", startsAsked, startsOn, itsMachine),
  "models.askAgain": withTool(
    "picksWhatIsOffered",
    modelsAskedAgain,
    answer,
    (input: ModelsAskedAgain): Address => picksAddress(input.of),
    unkept,
    {
      calls: ["models.askAgain"],
      says: ASK_MODELS_AGAIN_SAYS,
      onlyReads: false,
    },
  ),
  "models.recents": reading("anyMachine", noInput, list(recentModel), daemon),
  "models.recent": procedure(
    "theirMachine",
    recentModel,
    doneCodec,
    daemon,
    unkept,
  ),
  "tendies.holdings": reading("anyMachine", tendyOf, holdings, itsTendy),
  "tendies.settings": reading(
    "anyMachine",
    tendyOf,
    list(listedSetting),
    itsTendy,
  ),
  "tendies.carried": reading("anyMachine", tendyOf, rolesCarried, itsTendy),
  "tendies.starts": reading("anyMachine", tendyOf, rolesStarted, itsTendy),
  "tendies.storage": reading("anyMachine", noInput, list(storageLine), daemon),
  "reports.kept": reading("anyMachine", noInput, list(machineReports), daemon),
  "asks.list": reading("anyMachine", noInput, list(ask), daemon),
  "asks.answer": procedure(
    "judgedWhereItLands",
    answering,
    answered,
    keptBy("ask", (input: Answering) => input.ask),
    "kept",
  ),
  "asks.answeredFrom": unreadNext(
    procedure(
      "talks",
      answeredFrom,
      doneCodec,
      keptBy("ask", (input: AnsweredFrom) => input.ask),
      unkept,
    ),
  ),
  "asks.dismiss": procedure(
    "judgedWhereItLands",
    dismissing,
    doneCodec,
    keptBy("ask", (input: Dismissing) => input.ask),
    "kept",
  ),
  "asks.undo": procedure(
    "talks",
    undoOf,
    doneCodec,
    keptBy("ask", (input: UndoOf) => input.ask),
    unkept,
  ),
  "refusals.list": reading("anyMachine", noInput, list(refusalRecord), daemon),
  "refusals.dismiss": procedure(
    "theirMachine",
    checkOf,
    doneCodec,
    keptBy("check", (input: CheckOf) => input.check),
    unkept,
  ),
  "files.write": unreadNext(
    procedure("talks", fileWrite, doneCodec, itsTendy, unkept),
  ),
  "files.begin": unreadNext(
    procedure("talks", uploadStart, begun, itsTendy, unkept),
  ),
  "files.append": unreadNext(
    procedure("talks", uploadPiece, appended, itsTendy, unkept),
  ),
  "files.complete": unreadNext(
    procedure("talks", uploadOf, completed, itsTendy, unkept),
  ),
  "files.stop": unreadNext(
    procedure("removes", uploadOf, fileDiscarded, itsTendy, unkept),
  ),
  "files.discard": unreadNext(
    procedure("removes", fileOf, fileDiscarded, itsTendy, unkept),
  ),
  "files.given": listeningRead(
    "anyMachine",
    givenAfter,
    givenListing,
    itsMachine,
  ),
  "files.read": reading("anyMachine", givenRead, givenPiece, itsMachine),
  "downloads.list": reading("anyMachine", noInput, list(download), daemon),
  "downloads.retry": procedure(
    "theirMachine",
    downloadOf,
    download,
    daemon,
    unkept,
  ),
  "downloads.again": procedure(
    "theirMachine",
    downloadOf,
    download,
    daemon,
    unkept,
  ),
  "runs.list": reading("anyMachine", noInput, list(runLine), daemon),
  "runs.cancel": procedure(
    "theirMachine",
    runOf,
    doneCodec,
    keptBy("run", (input: RunOf) => input.run),
    unkept,
  ),
  "workflows.run": procedure(
    "theirMachine",
    workflowRun,
    answer,
    daemon,
    unkept,
  ),
  "workflows.view": reading(
    "anyMachine",
    runOf,
    workflowShape,
    keptBy("run", (input: RunOf) => input.run),
  ),
  "comments.send": unreadNext(
    procedure(
      "talks",
      sending,
      doneCodec,
      (input: Sending): Address => ({ kind: "tendy", tendy: input.letter.to }),
      "kept",
    ),
  ),
  "comments.reply": unreadNext(
    procedure(
      "talks",
      replyOn,
      doneCodec,
      keptBy("thread", (input: ReplyOn) => input.thread),
      "kept",
    ),
  ),
  "comments.resolve": unreadNext(
    procedure(
      "removes",
      resolving,
      doneCodec,
      keptBy("thread", (input: Resolving) => input.thread),
      "kept",
    ),
  ),
  "comments.delete": unreadNext(
    procedure(
      "removes",
      threadOf,
      doneCodec,
      keptBy("thread", (input: ThreadOf) => input.thread),
      "kept",
    ),
  ),
  "comments.clear": unreadNext(
    procedure("removes", tendyOf, doneCodec, itsTendy, "kept"),
  ),
  "tools.call": procedure("theirMachine", toolCall, answer, caller, unkept),
  "tools.run": runsTool("runsAToolkitsTool", toolRun, answer, itsMachine),
  "gate.judge": procedure(
    "theirMachine",
    programCall,
    gateAnswer,
    caller,
    unkept,
  ),
  "tools.published": reading("anyMachine", noInput, list(published), daemon),
  "daemon.report": reading("anyMachine", reportAsked, daemonReport, itsMachine),
  "resources.read": reading(
    "anyMachine",
    resourcesAsked,
    machineResources,
    itsMachine,
  ),
  "resources.press": procedure(
    "theirMachine",
    resourcePress,
    answer,
    itsMachine,
    unkept,
  ),
  "worktrees.giveUp": withTool(
    "theirMachine",
    worktreeGiveUp,
    answer,
    itsMachine,
    unkept,
    {
      calls: ["worktrees.giveUp"],
      says: GIVE_UP_SAYS,
      onlyReads: false,
    },
  ),
  "worktrees.saved": withTool(
    "anyMachine",
    worktreesSavedAsked,
    answer,
    itsMachine,
    unkept,
    {
      calls: ["worktrees.saved"],
      says: SAVED_SAYS,
      onlyReads: true,
    },
  ),
  "worktrees.drop": withTool(
    "theirMachine",
    worktreeDrop,
    answer,
    itsMachine,
    unkept,
    {
      calls: ["worktrees.drop"],
      says: DROP_SAYS,
      onlyReads: false,
    },
  ),
  "mail.deliver": unreadNext(
    procedure(
      "mailsATendy",
      mailing,
      answer,
      (input: Mailing): Address => ({ kind: "tendy", tendy: input.to }),
      "kept",
    ),
  ),
  "waiting.drop": procedure("theirMachine", waitingOf, answer, daemon, unkept),
  "terminals.open": unreadNext(
    procedure(
      "theirMachine",
      terminalOpening,
      terminalOpened,
      itsTendy,
      unkept,
    ),
  ),
  "terminals.read": listeningRead(
    "theirMachine",
    terminalLease,
    terminalRead,
    itsTendy,
  ),
  "terminals.write": unreadNext(
    procedure("theirMachine", terminalWriting, doneCodec, itsTendy, unkept),
  ),
  "terminals.resize": unreadNext(
    procedure("theirMachine", terminalOpening, doneCodec, itsTendy, unkept),
  ),
  "terminals.close": unreadNext(
    procedure("theirMachine", terminalLease, doneCodec, itsTendy, unkept),
  ),
} as const;

export type ProcedureName = keyof typeof PROCEDURES;

export type ToolProcedureName = {
  readonly [N in ProcedureName]: (typeof PROCEDURES)[N] extends ToolProcedure<
    infer _I,
    Answer,
    Silent,
    ToolOf
  >
    ? N
    : never;
}[ProcedureName];

export type KeptName = {
  readonly [N in ProcedureName]: (typeof PROCEDURES)[N]["silent"] extends "kept"
    ? N
    : never;
}[ProcedureName];

export const KEPT_NAMES: readonly KeptName[] = (
  Object.keys(PROCEDURES) as ProcedureName[]
).filter((name): name is KeptName => PROCEDURES[name].silent === "kept");

export type WaitingCall = {
  readonly id: string;
  readonly procedure: KeptName;
  readonly about: Address;
  readonly machine: string;
  readonly at: At;
  readonly hand: Hand;
  readonly from: LetterFrom;
  readonly refused: Refusal | null;
};

export const waitingCall = struct<WaitingCall>({
  id: text,
  procedure: words<KeptName>(KEPT_NAMES),
  about,
  machine: text,
  at,
  hand,
  from: letterFromCodec,
  refused: nullable(refusal),
});

export type InputOf<N extends ProcedureName> = (typeof PROCEDURES)[N] extends {
  readonly input: Shaped<infer I>;
}
  ? I
  : never;

export type AnswerOf<N extends ProcedureName> = (typeof PROCEDURES)[N] extends {
  readonly answer: Shaped<infer A>;
}
  ? A
  : never;
