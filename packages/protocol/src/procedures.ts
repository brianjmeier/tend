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
  SECRETS_ASK_SAYS,
  secretsAsked,
  SETTINGS_CHANGE_SAYS,
  SETTINGS_READ_SAYS,
  SETTINGS_WITHDRAW_SAYS,
  settingsAsked,
  settingsChange,
} from "./settings-change";
import {
  daemonReport,
  GIVE_UP_SAYS,
  reportAsked,
  worktreeGiveUp,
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
  pinnedOn,
  recentModel,
  startsAsked,
  startsOn,
  type ModelsAskedAgain,
  type Picked,
  type PicksOf,
  type PinnedOn,
} from "./picks";
import {
  inputField,
  pageBody,
  pressKept,
  subject,
  view,
  wordsBody,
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
  glanceAsked,
  heardAfter,
  hearing,
  listening,
  LOOK_SAYS,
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
  crossed: { revision: whole, body: wordsBody },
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
  readonly pinned: PinnedOn | null;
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
    pinned: nullable(pinnedOn),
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
export type StartAsk = Omit<TendyStart, "reads" | "tells">;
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

// Where a call in the person's hand is believed from. What acts for the person on a machine itself, such as its settings, accounts, phones and terminals, or presses what a window draws, counts only from the machine they sit at. A linked machine can say anything in their hand.
export type PersonAt = "theirMachine" | "anyMachine";

export type ToolOf = {
  readonly calls: readonly string[];
  readonly says: string;
  readonly onlyReads: boolean;
};

export type Procedure<I, A, S extends Silent> = {
  readonly input: Shaped<I>;
  readonly answer: Shaped<A>;
  readonly addresses: (input: I) => Addressing;
  readonly silent: S;
  readonly changes: Changes;
  readonly personAt: PersonAt;
  readonly tool: ToolOf | null;
};

export type ToolProcedure<I, A, S extends Silent, T extends ToolOf> = Procedure<
  I,
  A,
  S
> & { readonly input: Schemed<I>; readonly tool: T };

const procedure = <I, A, S extends Silent>(
  input: Shaped<I>,
  answer: Shaped<A>,
  addresses: (input: I) => Addressing,
  silent: S,
): Procedure<I, A, S> => ({
  input,
  answer,
  addresses,
  silent,
  changes: "whatTheNextCallReads",
  personAt: "anyMachine",
  tool: null,
});

const refusedThat =
  (changes: Changes) =>
  <I, A>(
    input: Shaped<I>,
    answer: Shaped<A>,
    addresses: (input: I) => Addressing,
  ): Procedure<I, A, "refused"> => ({
    ...procedure(input, answer, addresses, "refused"),
    changes,
  });

const reading = refusedThat("nothing");
const runsTool = refusedThat("asItsTool");

const withTool = <I, A, S extends Silent, const T extends ToolOf>(
  input: Schemed<I>,
  answer: Shaped<A>,
  addresses: (input: I) => Addressing,
  silent: S,
  tool: T,
): ToolProcedure<I, A, S, T> => ({
  input,
  answer,
  addresses,
  silent,
  changes: tool.onlyReads ? "nothing" : "whatTheNextCallReads",
  personAt: "anyMachine",
  tool,
});

const unreadNext = <P extends { readonly changes: Changes }>(one: P): P => ({
  ...one,
  changes: "nothingTheNextCallReads",
});

const fromTheirMachine = <P extends { readonly personAt: PersonAt }>(
  one: P,
): P => ({ ...one, personAt: "theirMachine" });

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
  "settings.list": reading(noInput, list(listedSetting), daemon),
  "settings.write": procedure(settingChoice, answer, itsTendy, "kept"),
  "settings.read": withTool(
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
  "settings.withdraw": withTool(heldInput, answer, caller, unkept, {
    calls: ["settings.withdraw"],
    says: SETTINGS_WITHDRAW_SAYS,
    onlyReads: false,
  }),
  "secrets.ask": withTool(
    secretsAsked,
    answer,
    (input: { readonly garden: TendyId }): Address => ({
      kind: "tendy",
      tendy: input.garden,
    }),
    unkept,
    { calls: ["secrets.ask"], says: SECRETS_ASK_SAYS, onlyReads: false },
  ),
  "settings.add": procedure(settingAdded, answer, itsTendy, "refused"),
  "settings.listHere": reading(noInput, list(listedSetting), daemon),
  "settings.writeHere": procedure(settingHere, answer, daemon, unkept),
  "settings.changeHere": procedure(settingChangedHere, answer, daemon, unkept),
  "settings.secret": procedure(secretGiving, answer, daemon, unkept),
  "settings.removeSecret": procedure(secretNamed, answer, daemon, unkept),
  "palette.history": reading(noInput, paletteHistory, daemon),
  "palette.record": procedure(paletteRun, doneCodec, daemon, unkept),
  "updates.commit": procedure(committing, answer, daemon, unkept),
  "updates.port": procedure(portingBuild, answer, daemon, unkept),
  "machines.links": reading(noInput, list(machineLink), daemon),
  "machines.held": withTool(heldInput, answer, caller, unkept, {
    calls: ["garden.machines"],
    says: MACHINES_SAYS,
    onlyReads: true,
  }),
  "machines.repositories": reading(accountsOn, answer, itsMachine),
  "machines.press": procedure(machinePress, answer, daemon, unkept),
  "machines.hosts": reading(noInput, sshHosts, daemon),
  "machines.signIn.begin": procedure(accountsOn, signInStarted, daemon, unkept),
  "machines.signIn.complete": procedure(
    signInCodeOn,
    signInStanding,
    daemon,
    unkept,
  ),
  "machines.signIn.status": reading(signInKeyOn, signInStanding, daemon),
  "machines.signIn.cancel": procedure(
    signInKeyOn,
    signInStanding,
    daemon,
    unkept,
  ),
  "machines.signIn.underWay": reading(accountsOn, nullable(signInOpen), daemon),
  "machines.programs": reading(programsOf, list(programFound), itsMachine),
  "settings.listOn": reading(accountsOn, list(listedSetting), itsMachine),
  "settings.writeOn": fromTheirMachine(
    procedure(settingOn, answer, itsMachine, unkept),
  ),
  "settings.changeOn": fromTheirMachine(
    procedure(settingChangedOn, answer, itsMachine, unkept),
  ),
  "accounts.list": reading(accountsOn, list(programAccounts), itsMachine),
  "accounts.add": fromTheirMachine(
    procedure(accountOn, answer, itsMachine, unkept),
  ),
  "accounts.remove": fromTheirMachine(
    procedure(accountOn, answer, itsMachine, unkept),
  ),
  "accounts.schedule": fromTheirMachine(
    procedure(accountSchedule, answer, itsMachine, unkept),
  ),
  "accounts.signIn.begin": fromTheirMachine(
    unreadNext(procedure(signInOn, signInStarted, itsMachine, unkept)),
  ),
  "accounts.signIn.complete": fromTheirMachine(
    procedure(signInCodeOn, signInStanding, itsMachine, unkept),
  ),
  "accounts.signIn.status": reading(signInKeyOn, signInStanding, itsMachine),
  "accounts.signIn.cancel": fromTheirMachine(
    unreadNext(procedure(signInKeyOn, signInStanding, itsMachine, unkept)),
  ),
  "mcpProxy.list": reading(mcpProxyOn, list(mcpProxyServerRow), itsMachine),
  "mcpProxy.tools": reading(
    mcpProxyServerOn,
    list(mcpProxyToolListed),
    itsMachine,
  ),
  "mcpProxy.signIn.begin": fromTheirMachine(
    unreadNext(
      procedure(mcpProxyServerOn, mcpProxySignInStarted, itsMachine, unkept),
    ),
  ),
  "mcpProxy.signIn.complete": fromTheirMachine(
    unreadNext(procedure(mcpProxyLanding, answer, itsMachine, unkept)),
  ),
  "mcpProxy.signOut": fromTheirMachine(
    unreadNext(procedure(mcpProxyServerOn, answer, itsMachine, unkept)),
  ),
  "mcpProxy.client.keep": fromTheirMachine(
    unreadNext(procedure(mcpProxyClientSecret, answer, itsMachine, unkept)),
  ),
  "overlay.glance": reading(glanceAsked, glance, daemon),
  "overlay.allow": procedure(allowAsked, allowed, daemon, unkept),
  "overlay.listen": procedure(listening, answer, daemon, unkept),
  "overlay.heard": reading(heardAfter, hearing, daemon),
  "overlay.here": procedure(overlayHere, overlayChanges, daemon, unkept),
  "overlay.there": reading(noInput, overlayThere, daemon),
  "overlay.screen": fromTheirMachine(
    unreadNext(procedure(screenSaying, answer, theRoot, unkept)),
  ),
  "overlay.look": withTool(heldInput, answer, whereThePersonSits, unkept, {
    calls: ["overlay.look"],
    says: LOOK_SAYS,
    onlyReads: true,
  }),
  "overlay.say": fromTheirMachine(
    unreadNext(procedure(spokenSaying, answer, theRoot, "kept")),
  ),
  "code.draft": reading(saveFrom, answer, itsTendy),
  "code.review": procedure(saveAsked, answer, daemon, unkept),
  "code.decide": procedure(saveDecided, answer, daemon, unkept),
  "code.yours": reading(yourFolderOn, yourFolder, itsMachine),
  "plugins.look": procedure(pluginAsking, answer, daemon, unkept),
  "plugins.press": procedure(pluginPressing, answer, daemon, unkept),
  "phone.state": fromTheirMachine(reading(phoneOn, phoneShown, itsMachine)),
  "phone.pair": fromTheirMachine(
    unreadNext(procedure(phoneOn, pairing, itsMachine, unkept)),
  ),
  "phone.devices": reading(phoneOn, list(phoneDevice), itsMachine),
  "phone.revoke": fromTheirMachine(
    unreadNext(procedure(deviceOn, answer, itsMachine, unkept)),
  ),
  "phone.rekey": fromTheirMachine(
    unreadNext(procedure(phoneOn, answer, itsMachine, unkept)),
  ),
  "phone.approve": fromTheirMachine(
    unreadNext(procedure(askOn, answer, itsMachine, unkept)),
  ),
  "phone.decline": fromTheirMachine(
    unreadNext(procedure(askOn, answer, itsMachine, unkept)),
  ),
  "phone.push": procedure(pushChoice, answer, daemon, unkept),
  "person.activity": procedure(
    struct({
      kind: words<"phone" | "window" | "check">(["phone", "window", "check"]),
    }),
    struct({ active: flag }),
    daemon,
    unkept,
  ),
  "shares.receive": procedure(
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
  "shares.begin": unreadNext(procedure(shareStart, begun, theRoot, unkept)),
  "shares.append": unreadNext(procedure(sharePiece, appended, theRoot, unkept)),
  "shares.complete": unreadNext(
    procedure(shareUpload, completed, theRoot, unkept),
  ),
  "shares.media": procedure(sharedMedia, answer, theRoot, unkept),
  "phone.unpair": procedure(noInput, answer, daemon, unkept),
  "stored.read": reading(storedOf, storedFact, daemon),
  "stored.write": procedure(storedWrite, answer, daemon, unkept),
  "stored.next": reading(storedNext, storedChange, daemon),
  "folders.list": reading(foldersAsked, folderListing, foldersAddress),
  "folders.look": reading(folderLookAsked, folderLooked, foldersAddress),
  "memory.configure": fromTheirMachine(
    procedure(memoryFloor, doneCodec, itsMachine, unkept),
  ),
  "boards.saveFilter": unreadNext(
    procedure(boardFilter, doneCodec, itsBoard, unkept),
  ),
  "boards.filter": reading(boardOf, nullable(filter), itsBoard),
  "boards.drawn": reading(boardOf, dict(RegionId, view), itsBoard),
  "boards.presence": reading(boardOf, list(hand), itsBoard),
  "boards.look": procedure(boardOf, doneCodec, itsBoard, unkept),
  "boards.captureListen": reading(boardOf, nullable(captureAsk), itsBoard),
  "boards.captureAnswer": procedure(
    capture,
    doneCodec,
    keptBy("capture", (input: Capture) => input.ask),
    unkept,
  ),
  "boards.page": reading(pageAsked, pageRead, itsTendy),
  "boards.phonePage": reading(pageAsked, phonePage, itsTendy),
  "boards.press": fromTheirMachine(
    procedure(boardPress, answer, itsBoard, unkept),
  ),
  "boards.tell": fromTheirMachine(
    unreadNext(procedure(boardTell, answer, itsBoard, unkept)),
  ),
  "boards.again": fromTheirMachine(
    unreadNext(procedure(boardAgain, againAnswer, itsBoard, unkept)),
  ),
  "words.open": fromTheirMachine(
    reading(
      wordAsked,
      wordOpened,
      (input: { readonly garden: TendyId }): Address => ({
        kind: "tendy",
        tendy: input.garden,
      }),
    ),
  ),
  "words.press": fromTheirMachine(
    procedure(
      wordPressed,
      answer,
      (input: { readonly garden: TendyId }): Address => ({
        kind: "tendy",
        tendy: input.garden,
      }),
      unkept,
    ),
  ),
  "words.find": reading(
    wordsAsked,
    wordsFound,
    (input: { readonly garden: TendyId }): Address => ({
      kind: "tendy",
      tendy: input.garden,
    }),
  ),
  "gardens.press": fromTheirMachine(
    unreadNext(procedure(gardenPress, answer, itsTendy, unkept)),
  ),
  "boards.fields": reading(fieldsAsked, nullable(list(inputField)), itsBoard),
  "boards.view": unreadNext(
    withTool(
      boardViewing,
      answer,
      (input: BoardViewing): Address => ({
        kind: "tendy",
        tendy: input.garden,
      }),
      unkept,
      { calls: ["board.reveal"], says: REVEAL_SAYS, onlyReads: false },
    ),
  ),
  "boards.propose": unreadNext(
    procedure(proposing, proposed, itsBoard, "kept"),
  ),
  "boards.drop": unreadNext(
    procedure(dropping, boardChanged, itsBoard, "kept"),
  ),
  "boards.keep": unreadNext(
    procedure(dropping, boardChanged, itsBoard, "kept"),
  ),
  "boards.erase": unreadNext(procedure(erasing, answer, itsTendy, unkept)),
  "boards.layout": fromTheirMachine(
    unreadNext(procedure(layoutRequest, boardLayout, itsTendy, unkept)),
  ),
  "boards.place": unreadNext(procedure(placing, answer, itsTendy, unkept)),
  "boards.discard": unreadNext(
    procedure(boardOf, boardChanged, itsBoard, unkept),
  ),
  "boards.lock": unreadNext(procedure(boardOf, boardChanged, itsBoard, unkept)),
  "roles.list": reading(noInput, list(roleInfo), daemon),
  "roles.words": reading(roleOf, roleWords, daemon),
  "tendies.list": reading(noInput, list(tendyLine), daemon),
  "tendies.archived": reading(noInput, list(archivedLine), daemon),
  "tendies.restore": procedure(tendyOf, answer, itsTendy, unkept),
  "tendies.forget": procedure(tendyOf, answer, itsTendy, unkept),
  "tendies.unstall": unreadNext(
    procedure(unstalling, answer, itsTendy, unkept),
  ),
  "tendies.start": withTool(tendyStart, answer, startAddress, unkept, {
    calls: ["garden.start", "garden.startOnce"],
    says: START_SAYS,
    onlyReads: false,
  }),
  "tendies.startHome": fromTheirMachine(
    procedure(homeStart, answer, itsMachine, unkept),
  ),
  "tendies.moveHome": fromTheirMachine(
    procedure(homeMove, answer, theRoot, unkept),
  ),
  "tendies.stopMove": fromTheirMachine(
    procedure(homeMoveStop, answer, theRoot, unkept),
  ),
  "tendies.claimHome": fromTheirMachine(
    procedure(heldInput, answer, daemon, unkept),
  ),
  "tendies.end": procedure(tendyEnding, answer, itsTendy, "kept"),
  "tendies.say": unreadNext(procedure(saying, answer, itsTendy, "kept")),
  "tendies.draft": reading(tendyOf, text, itsTendy),
  "tendies.keepDraft": unreadNext(
    procedure(draftWriting, doneCodec, itsTendy, unkept),
  ),
  "tendies.sent": reading(tendyOf, list(text), itsTendy),
  "tendies.transcript": reading(transcriptAt, transcriptPage, itsTendy),
  "tendies.whole": reading(wholeAt, wholeSegment, itsTendy),
  "tendies.above": reading(aboveRead, above, itsTendy),
  "tendies.takeRole": procedure(roleTaking, answer, itsTendy, "kept"),
  "tendies.rename": procedure(renaming, answer, itsTendy, "kept"),
  "tendies.move": withTool(moving, answer, itsTendy, "kept", {
    calls: ["garden.move"],
    says: MOVE_SAYS,
    onlyReads: false,
  }),
  "tendies.answerMove": withTool(moveAnswering, answer, itsTendy, "kept", {
    calls: ["garden.answerMove"],
    says: ANSWER_MOVE_SAYS,
    onlyReads: false,
  }),
  "tendies.order": unreadNext(
    withTool(ordering, answer, itsTendy, "kept", {
      calls: ["garden.order"],
      says: ORDER_SAYS,
      onlyReads: false,
    }),
  ),
  "tendies.snooze": withTool(snoozing, answer, itsGarden, "kept", {
    calls: ["garden.snooze"],
    says: SNOOZE_SAYS,
    onlyReads: false,
  }),
  "tendies.startOver": unreadNext(procedure(tendyOf, answer, itsTendy, unkept)),
  "tendies.bringBack": unreadNext(procedure(tendyOf, answer, itsTendy, unkept)),
  "tendies.goBack": unreadNext(procedure(goingBack, answer, itsTendy, unkept)),
  "tendies.pin": unreadNext(procedure(pinning, answer, itsTendy, "kept")),
  "tendies.unpin": unreadNext(procedure(tendyOf, answer, itsTendy, "kept")),
  "tendies.homeOnHaiku": reading(noInput, homeHaiku, theRoot),
  "tendies.putHomeOnHaiku": fromTheirMachine(
    procedure(puttingOnHaiku, answer, theRoot, unkept),
  ),
  "tendies.stop": unreadNext(procedure(tendyOf, stopping, itsTendy, unkept)),
  "tendies.withdraw": unreadNext(procedure(sayOf, takenBack, itsTendy, unkept)),
  "tendies.steer": unreadNext(procedure(sayOf, answer, itsTendy, unkept)),
  "tendies.compact": unreadNext(procedure(tendyOf, answer, itsTendy, unkept)),
  "tendies.resume": unreadNext(procedure(tendyOf, answer, itsTendy, unkept)),
  "tendies.continue": unreadNext(procedure(tendyOf, answer, itsTendy, unkept)),
  "tendies.state": reading(tendyOf, workState, itsTendy),
  "tendies.told": reading(tendyOf, telling, itsTendy),
  "tendies.landed": reading(tendyOf, landing, itsTendy),
  "tendies.hosting": reading(tendyOf, tendyHosting, itsTendy),
  "tendies.picks": reading(picksOf, pickable, picksAddress),
  "models.startsOn": reading(startsAsked, startsOn, itsMachine),
  "models.askAgain": withTool(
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
  "models.recents": reading(noInput, list(recentModel), daemon),
  "models.recent": procedure(recentModel, doneCodec, daemon, unkept),
  "tendies.holdings": reading(tendyOf, holdings, itsTendy),
  "tendies.settings": reading(tendyOf, list(listedSetting), itsTendy),
  "tendies.carried": reading(tendyOf, rolesCarried, itsTendy),
  "tendies.starts": reading(tendyOf, rolesStarted, itsTendy),
  "tendies.storage": reading(noInput, list(storageLine), daemon),
  "reports.kept": reading(noInput, list(machineReports), daemon),
  "asks.list": reading(noInput, list(ask), daemon),
  "asks.answer": procedure(
    answering,
    answered,
    keptBy("ask", (input: Answering) => input.ask),
    "kept",
  ),
  "asks.answeredFrom": unreadNext(
    procedure(
      answeredFrom,
      doneCodec,
      keptBy("ask", (input: AnsweredFrom) => input.ask),
      unkept,
    ),
  ),
  "asks.dismiss": procedure(
    dismissing,
    doneCodec,
    keptBy("ask", (input: Dismissing) => input.ask),
    "kept",
  ),
  "asks.undo": procedure(
    undoOf,
    doneCodec,
    keptBy("ask", (input: UndoOf) => input.ask),
    unkept,
  ),
  "refusals.list": reading(noInput, list(refusalRecord), daemon),
  "refusals.dismiss": procedure(
    checkOf,
    doneCodec,
    keptBy("check", (input: CheckOf) => input.check),
    unkept,
  ),
  "files.write": unreadNext(procedure(fileWrite, doneCodec, itsTendy, unkept)),
  "files.begin": unreadNext(procedure(uploadStart, begun, itsTendy, unkept)),
  "files.append": unreadNext(
    procedure(uploadPiece, appended, itsTendy, unkept),
  ),
  "files.complete": unreadNext(
    procedure(uploadOf, completed, itsTendy, unkept),
  ),
  "files.discard": unreadNext(
    procedure(fileOf, fileDiscarded, itsTendy, unkept),
  ),
  "files.given": reading(givenAfter, givenListing, itsMachine),
  "files.read": reading(givenRead, givenPiece, itsMachine),
  "downloads.list": reading(noInput, list(download), daemon),
  "downloads.retry": procedure(downloadOf, download, daemon, unkept),
  "downloads.again": procedure(downloadOf, download, daemon, unkept),
  "runs.list": reading(noInput, list(runLine), daemon),
  "runs.cancel": procedure(
    runOf,
    doneCodec,
    keptBy("run", (input: RunOf) => input.run),
    unkept,
  ),
  "workflows.run": procedure(workflowRun, answer, daemon, unkept),
  "workflows.view": reading(
    runOf,
    workflowShape,
    keptBy("run", (input: RunOf) => input.run),
  ),
  "comments.send": unreadNext(
    procedure(
      sending,
      doneCodec,
      (input: Sending): Address => ({ kind: "tendy", tendy: input.letter.to }),
      "kept",
    ),
  ),
  "comments.reply": unreadNext(
    procedure(
      replyOn,
      doneCodec,
      keptBy("thread", (input: ReplyOn) => input.thread),
      "kept",
    ),
  ),
  "comments.resolve": unreadNext(
    procedure(
      resolving,
      doneCodec,
      keptBy("thread", (input: Resolving) => input.thread),
      "kept",
    ),
  ),
  "comments.delete": unreadNext(
    procedure(
      threadOf,
      doneCodec,
      keptBy("thread", (input: ThreadOf) => input.thread),
      "kept",
    ),
  ),
  "comments.clear": unreadNext(procedure(tendyOf, doneCodec, itsTendy, "kept")),
  "tools.call": procedure(toolCall, answer, caller, unkept),
  "tools.run": runsTool(toolRun, answer, itsMachine),
  "gate.judge": procedure(programCall, gateAnswer, caller, unkept),
  "tools.published": reading(noInput, list(published), daemon),
  "daemon.report": reading(reportAsked, daemonReport, itsMachine),
  "resources.read": reading(resourcesAsked, machineResources, itsMachine),
  "resources.press": fromTheirMachine(
    procedure(resourcePress, answer, itsMachine, unkept),
  ),
  "worktrees.giveUp": fromTheirMachine(
    withTool(worktreeGiveUp, answer, itsMachine, unkept, {
      calls: ["worktrees.giveUp"],
      says: GIVE_UP_SAYS,
      onlyReads: false,
    }),
  ),
  "mail.deliver": unreadNext(
    procedure(
      mailing,
      answer,
      (input: Mailing): Address => ({ kind: "tendy", tendy: input.to }),
      "kept",
    ),
  ),
  "waiting.drop": procedure(waitingOf, answer, daemon, unkept),
  "terminals.open": fromTheirMachine(
    unreadNext(procedure(terminalOpening, terminalOpened, itsTendy, unkept)),
  ),
  "terminals.read": fromTheirMachine(
    reading(terminalLease, terminalRead, itsTendy),
  ),
  "terminals.write": fromTheirMachine(
    unreadNext(procedure(terminalWriting, doneCodec, itsTendy, unkept)),
  ),
  "terminals.resize": fromTheirMachine(
    unreadNext(procedure(terminalOpening, doneCodec, itsTendy, unkept)),
  ),
  "terminals.close": fromTheirMachine(
    unreadNext(procedure(terminalLease, doneCodec, itsTendy, unkept)),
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
