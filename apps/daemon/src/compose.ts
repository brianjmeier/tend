import { freedBy, retireOrders, settleWaiting } from "./models/retire";
import { stampOf } from "../../../packages/world/src/index";
import type { SignIns } from "../../../packages/programs/src/auth";
import { programConnections, signInsListed } from "./models/providers";
import { budgetQuestions } from "./models/budget";
import { modelIssues } from "./models/issues";
import type { Mailing } from "../../../packages/protocol/src/procedures";
import { modelChoices } from "./models/choice";
import { ToolkitId } from "../../../packages/tend/src/ids";
import { toldSince } from "./settings/since";
import { openAllowedApps } from "./allowed-apps/index";
import { projectAnswers } from "./project-settings/index";
import {
  PROJECTS_ANSWERED,
  PROJECTS_ANSWERED_SETTING,
} from "./settings/projects";
import { allowedApps, appsFor } from "../../../packages/tend/src/allowed-apps";
import { writtenForIn } from "./runtime/written";
import {
  DIALING_MACHINE,
  doneWith,
  movedSinceRead,
  GATE_SAFETY,
  GATE_WORDS,
  typedIn,
  typesGateWords,
  pageFileGone,
  mediaIdsIn,
  type PageFilePiece,
  raisedInName,
  SAFETY_REVIEWER,
  SAVE_REVIEW,
  ROLE_LISTENERS,
  tendJobId,
  type Kept,
} from "../../../packages/protocol/src/index";
import { checkExplanation, readDraft, savingOn } from "./saving";
import { storeOver } from "./runtime/stores";
import {
  TEND_HAND,
  seenWords,
  takesIn,
  factWords,
  PERSON_ZONE,
  zoneOr,
  type YourFolder,
  type PluginLine,
  ABOUT_NOTHING,
  toldBy,
  placeWordsOf,
  closest,
  decodeWith,
  whole as wholeNumber,
  SayId,
  MCP_PROXY_SERVERS_LIST,
  mcpProxyServersIn,
  mcpProxyServersRefusal,
  type McpProxyServer,
  done as doneOf,
  doneLeaving,
  LISTENERS,
  type ListenerSwitch,
  type Looking,
  type Answering,
  type CallId,
  type KeptName,
  type ThreadId,
  type BuildId,
  SettingId,
  REVIEWER_CHOICE,
  providerChoice,
  MODEL_DEFAULTS,
  MODEL_FAMILIES,
  readModelFamilies,
  list,
  MODEL_MATCHES,
  modelDefault,
  providerDefaults,
  readModelMatches,
  type Answer,
  type Done,
  type Refusal,
  type GateAnswer,
  PERSON,
  type Hand,
  type InputOf,
  type AnswerOf,
  type ProcedureName,
  type ModelId,
  type ProgramName,
  type Json,
  type Pickable,
  type PickAccount,
  type PicksOf,
  type ProgramCall,
  type Download,
  RoleId,
  type TendyId,
  type TendyStart,
  startedBy,
  type Reading,
  type SourceBinding,
  type Subject,
  type AgainAnswer,
  isRecord,
  mcpProxyServersRead,
  sameMcpProxySignIn,
  type McpProxySignIn,
  TEND_SERVER,
  ON_THE_PHONE,
  type Seen,
} from "../../../packages/protocol/src/index";
import { SEAL_VERSION } from "../../../packages/protocol/src/seal";
import type { Judge } from "../../../packages/programs/src/acp/hook";
import {
  programOf,
  authOf,
  programsFound,
  shownNamesOf,
  type Adapters,
  type Made,
} from "../../../packages/programs/src/adapters";
import { NO_SIGNS } from "../../../packages/programs/src/spent";
import {
  chosenEntry,
  entriesIn,
  programsRefusal,
  PROGRAMS_LIST,
  type Chosen,
  type Here as ProgramsHere,
  type ProgramEntry,
} from "../../../packages/programs/src/entries";
import { onDaemon } from "../../../packages/programs/src/environment";
import {
  programToolsRefusal,
  servedOf,
  servedTitle,
} from "../../../packages/programs/src/index";
import type { Limits, Repo } from "../../../packages/repo/src/index";
import { checkBranch } from "../../../packages/tend/src/branch";
import type { CallName } from "../../../packages/tend/src/ids";
import {
  limitId,
  QUEUE,
  SETTINGS,
} from "../../../packages/tend/src/leases/kinds";
import { admission } from "../../../packages/tend/src/admission";
import {
  knownBySources,
  publishedSources,
  startingBoards,
} from "../../../packages/tend/src/starts";
import {
  done,
  doneAll,
  refusal as refusalWith,
  pagedFromFile,
  refused,
} from "../../../packages/tend/src/answers";
import {
  choiceRefusal,
  chooserRefusal,
  HERE,
  heldRefusal,
  repositoriesAnswer,
  type Works,
} from "../../../packages/tend/src/repository";
import { pressElsewhereWords } from "../../../packages/tend/src/press";
import { fetchedIn } from "../../../packages/tend/src/fetched";
import { keptText, notesIn } from "../../../packages/tend/src/describe";
import {
  cannotTake,
  refusesNothing,
  type SettingDecl,
} from "../../../packages/tend/src/declare";
import {
  gardenMembers,
  getTendy,
  standsIn,
  type Gated,
  type Roster,
  type RosterEntry,
} from "../../../packages/tend/src/ports";
import {
  appCredential,
  installUnder,
  leaseCredential,
  phoneDir,
} from "../../../packages/world/src/install";
import type { Data } from "../../../packages/view/src/index";
import { githubProjectAt } from "../../../packages/world/src/github";
import {
  nowAt,
  thrownWords,
  tokenOf,
  type BuiltFrom,
  type MachineId,
  type AgentProcesses,
  type World,
} from "../../../packages/world/src/index";
import {
  HIDDEN_ANSWER,
  approvingOf,
  openAsks,
  openQuestionsIn,
  unwrittenAnswer,
  SAID_INSTEAD,
  takenOf,
  type Asks,
  type InName,
} from "./asks/index";
import {
  decidedOf,
  DECISIONS,
  HOME_STOPPED,
  HOME_UNREACHED,
  REFUSED,
  refusalAsks,
  toolWordsIn,
} from "./gate/asked";
import { openPaletteRuns } from "./palette/index";
import { reviveCut } from "./boot/revive";
import { madeHere, refusedUnder } from "./boot/folder";
import { catalogs, type Catalogs } from "./catalogs/index";
import { exportBoard } from "./boards/export";
import {
  answerOf,
  boardShownOn,
  boards,
  boardsShown,
  catalogueOf,
  heldShown,
  type Place,
} from "./boards/index";
import { views } from "./boards/views";
import { comments } from "./comments/index";
import type { Diagnostics, LogGroup, Stamp } from "./diagnostics/index";
import {
  isStartPhase,
  reportedGroupsOf,
  reportOf,
  stepsOf,
  type Steps,
} from "./diagnostics/start-phases";
import { draws, drawnIn, forgotten } from "./draws/index";
import { pageFiles, type Pieced } from "./draws/files";
import { mediaFiles } from "./draws/media";
import { KIT_DESCRIBER, refusedIn } from "../../../packages/kit/src/index";
import {
  descriptions,
  describedMediaIn,
  type Descriptions,
} from "./descriptions/index";
import { takesSentCards } from "./descriptions/sent";
import { notes, withNoteSources } from "./notes/index";
import { isolate, type IsolateCommand } from "./isolate/index";
import { listeners, type Listeners } from "./listeners/index";
import {
  reachedAgain,
  type Link,
  type ListedAt,
  type Served,
} from "./link/index";
import { loadCode, type Build } from "./loader/index";
import { personalRefusals } from "./loader/personal";
import { yoursOf } from "./loader/yours";
import { appliedOn } from "./machines/applied";
import {
  callerOf,
  farServed,
  onceStarted,
  serveFar,
  ticksOf,
  type Procedure,
} from "./machines/far";
import { endedRefusal } from "./machines/forwarded";
import { asksItsMachine, farPages, type FarPages } from "./machines/far-pages";
import {
  doneHereWords,
  isFromHere,
  personHere,
  saidFrom,
  believed,
  standsUnderNoneLinked,
} from "./machines/from-here";
import {
  FAR_LISTED,
  farLine,
  listingFor,
  listingOf,
  listings,
  type Relayed,
} from "./machines/listings";
import { listingsSent } from "./machines/listing-changes";
import { knownByIn, type KnownByOf } from "./tendies/known-by";
import { farEntriesOf, shown } from "./machines/shown";
import {
  askedAgain,
  forPeers,
  hostingOf,
  route,
  type RouteOptions,
  type Unwritten,
} from "./machines/route";
import { writtenTo, wroteFromHere } from "./tendies/wrote";
import { heardKept } from "./machines/heard";
import {
  handedCredential,
  machineOf,
  machinesHere,
  type ThisMachine,
} from "./machines/here";
import { chooseThere, machinesHeld } from "../../../packages/tend/src/machines";
import {
  LINKED_SETTING,
  linkedTwiceRefusal,
  MACHINES_LINKED,
} from "./machines/linked";
import { ownPacked } from "./machines/own";
import { machineSignIns } from "./machines/sign-in";
import { handedAt, handedFolders, handedYours } from "./machines/handed";
import { ASKS_FIRST } from "./machines/asks-first";
import { FAR_BUILD } from "./machines/linking";
import { farLive, liveFollow } from "./machines/live";
import { FAR_LIVE } from "./machines/said-rows";
import type { CallOf } from "./turns/assembler";
import type { LiveNext } from "./turns/live";
import { sshHostsOf } from "./machines/ssh-hosts";
import { folderLooked, foldersUnder, knownFoldersOf } from "./folders/index";
import { openHere } from "./machines/take-over";
import { openWaits } from "./machines/waiting";
import {
  idleOffers,
  idleOffersChange,
  idleOffersIn,
} from "./idle-offers/index";
import { mail } from "./mail/index";
import { overlayOn, type HomeSees } from "./overlay/index";
import {
  homeSawOn,
  LATE,
  UNDROPPED,
  undroppedWords,
} from "./overlay/forgotten";
import { sightsOn } from "./overlay/sights";
import { homeOnHaiku, type HomeOnHaiku } from "./models/home-haiku";
import { LOOKING, lookingOn, NOT_SEEN_NOW } from "./overlay/look";
import { overlayPageOn } from "./overlay/page";
import { capturesHideOverlay } from "./overlay/captures";
import { errandsOn, PHONING } from "./phone/errands";
import {
  listedWords,
  type SpokenSaying,
} from "../../../packages/protocol/src/overlay";
import {
  accountOf,
  ANYTHING,
  models,
  type ModelsOptions,
  type Usable,
} from "./models/index";
import { accounts } from "./models/accounts";
import { providerKeys } from "./models/provider-keys";
import { signIns } from "./models/sign-in";
import {
  askedSignIns,
  programSigner,
  type Exchanged,
  PROGRAMS_SIGNED_IN,
} from "./secrets/sign-in";
import { mcpServerSigner } from "./mcp-proxy/signer";
import { recents } from "./models/recents";
import {
  findWords,
  openWord,
  pressWord,
  type Words,
} from "../../../packages/tend/src/live-words";
import {
  jobsHeld,
  listedOf,
  loadedCatalogue,
  mcpName,
  toolkitsInUse,
  type Listed,
  type Registry,
} from "./registry/index";
import { keepersHolding } from "./tendies/kept";
import { runs, TOKEN_VARIABLE, workFolder, type Helper } from "./runs/index";
import {
  guidanceHeld,
  launchedWith,
  releasedRead,
  type Heard,
} from "./launched-with/index";
import released from "./launched-with/released.json";
import { wordsHeld } from "../../../toolkits/garden/words";
import {
  claimKept,
  KEPT_COMMANDS,
  runtime as callRuntime,
  type Runtime,
} from "./runtime/index";
import { refusedValues } from "./gate/index";
import { outageGroups } from "./gate/outage";
import { rosterLookup } from "./runtime/ports";
import {
  callsOf,
  programToolsFor,
  programToolsOf,
  resultsHeld,
  roleHeld,
  type Held,
} from "../../../packages/tend/src/holding";
import type { DaemonRuntime } from "./scope/daemon-runtime";
import { leaseDoor } from "./leasehold";
import { sayWhoIsAtWork } from "./leasehold/at-work";
import { FULL, sayWhenFull, type HostClient } from "./leasehold/full";
import { warnLegacyLeases } from "./leasehold/legacy";
import { tellOlderGit } from "./older-git/index";
import { tellOwnLimits } from "./settings/carried-limits";
import type { Noticing } from "./upgrades/notice";
import { RENAMES, tellRenames } from "./settings/renamed-toolkits";
import { ownTask, type Report } from "./scope/task";
import { finishing, type Finished } from "./finishing/index";
import {
  PHONE_ON,
  PHONE_RELAY,
  PHONE_SETTINGS,
  phone,
  phoneTurnOf,
  UNPAIRS_ITSELF,
} from "./phone/index";
import {
  PHONE_RELAY_HERE,
  RELAY_HERE_PORT,
  relayRunner,
} from "./phone/relay-here";
import { phonePageOf } from "./phone/pages";
import { eraser } from "../../../packages/tend/src/erase";
import { placer } from "../../../packages/tend/src/place";
import {
  ASKED,
  claimOf,
  claimed,
  doorOf,
  handOf,
  madeBy,
  pressedBy,
  procedure,
  reading,
  serve,
  type Caller,
  type Handler,
  type Read as Answered,
} from "./serve/index";
import { eachChange, pulse } from "./serve/pulse";
import {
  answered,
  doneRead,
  linkWaited,
  outcomeIn,
  ranIn,
  toldIn,
  unread,
} from "./serve/answers";
import { firstHome } from "./settings/first-home";
import {
  chosenHere,
  declarationsOf,
  settingsOn,
  type Chosen as SettingChosen,
  type Declarations,
  type Moved,
  type SecretStore,
} from "./settings/index";
import { dropHeldLeases } from "./stored/held-leases";
import { UPGRADES, upgradedAtStart, type Upgrade } from "./upgrades/index";
import { openResources } from "./resources/index";
import { AGENT_TURNS, automaticTurns } from "./resources/turns";
import { openCommands } from "./commands/index";
import { tellKeptToolkits } from "./settings/kept-toolkits";
import {
  chosenAt,
  choseIn,
  SNOOZE_AT_ONCE,
  SNOOZE_AT_ONCE_SETTING,
  atOnceOf,
  type AtOnce,
  SNOOZE_ROLE,
  SNOOZE_ROLE_SETTING,
  snoozeRoleOf,
  APPEARANCE,
  appearanceOf,
  ANSWERED_BY_THE_PERSON,
  LISTENERS_SETTING,
  OVERLAY_ALLOWED,
  OVERLAY_EXCLUDED,
  OVERLAY_HERE,
  OVERLAY_ON,
  OVERLAY_OUT_OF_CAPTURES,
  OVERLAY_OUT_OF_CAPTURES_DECL,
  OVERLAY_SETTINGS,
  OVERLAY_WAKE_WORDS,
  listenerSwitchOf,
  CODE_OWN,
  CODE_OWN_SETTING,
  FIRST_RUN_SETTING,
  REBUILDABLE_FOLDERS,
  REBUILDABLE_FREE_UNDER,
  REBUILDABLE_SETTINGS,
  bannedIn,
  bansIn,
  gardenRefusal,
  gardenWrite,
  MODELS_BANNED,
  MODELS_BANNED_SETTING,
  REVIEWER_CHOICE_SETTING,
  MODEL_DEFAULTS_SETTING,
  MODEL_FAMILIES_SETTING,
  MODEL_MATCHES_SETTING,
  MODELS_SPENT,
  MODELS_SPENT_SETTING,
  AUTO_RESUME_SETTING,
  moveChanges,
  safetyMoved,
  spentSignsIn,
  offeredIn,
  GATE_SAFETY_SETTING,
  keptIn,
  ownFoldersOf,
  PROGRAMS,
  REPOSITORY,
  REPOSITORY_SETTING,
  repositoryOf,
  ROLES_BOARD,
  ROLES_BOARD_SETTING,
  ROLES_CARRY,
  lockedIn,
  ROLES_CARRY_SETTING,
  ROLE_LISTENERS_SETTING,
  rolesCarriedOf,
  rolesStartedOf,
  gatingOf,
  type SafetyReads,
  keptStarts,
  valueOf,
  writtenValue,
} from "./settings/tend";
import {
  fetchOver,
  MCP_PROXY_REDIRECT_URL,
  mcpProxy,
  targetedInput,
  type Proxying,
  type SecretCarrier,
} from "./mcp-proxy/index";
import {
  OFF_IN_PROGRAMS,
  PROGRAM_MCP_SETTING,
  programMcps,
} from "./mcp-proxy/programs";
import { holdingWithServers, redefining } from "./mcp-proxy/redefined";
import { providedToolkits } from "./registry/provided";
import { gitReach } from "./git-reach";
import { bringUp, settle } from "./porting/bring-up";
import { carriersIn } from "./plugins/carriers";
import { gitFetch, GIT_TRANSPORTS } from "./plugins/git";
import type { HeldRepositories } from "./tendies/place";
import {
  linesKept,
  NO_FOLDER_FOR_PLUGINS,
  pluginsOf,
  PLUGINS_WHERE_YOU_SIT,
  type HeldId,
  type Serving,
  type YourPlace,
} from "./plugins/index";
import { asItsTendy } from "../../../packages/tend/src/tend";
import { settingsChanging, type Changing } from "./settings/change";
import { settingsFollowers } from "./settings/followers";
import { secretHandles } from "./settings/handles";
import { openProposals } from "./proposals/index";
import { regionsProposed } from "./proposals/boards";
import { namesProposed } from "./proposals/tendies";
import { deletionCards } from "./tendies/deletions";
import { offeredPrograms } from "./settings/roles";
import { holderLine, holderWords, type Holder } from "./state/holder";
import {
  fellBackWords,
  importedWords,
  keptWords,
  namedLandings,
  lastUsedWith,
  openBuildWriter,
  openLinkedWriter,
  sectionVersion,
  writtenByNewer,
  type PartKey,
} from "./state/index";
import { openTendies, type Tendies } from "./tendies/index";
import { asksThePerson } from "./tendies/rests";
import { snoozesShown } from "./tendies/snoozes";
import { movesKept, movesOn } from "./tendies/moves";
import { recoverHomeInstall } from "./tendies/home-install";
import { homeCopy } from "./tendies/home-copy";
import {
  onceMedia,
  onceShared,
  receiveMedia,
  receiveShare,
} from "./phone/shares";
import { activity } from "./phone/notifications";
import { FAR_ZONE, zonesTold } from "./machines/zone";
import {
  FAR_HOME,
  FAR_HOME_BACK,
  FAR_HOME_COPY,
  homeGated,
  homeMoves,
  homeWritesGate,
  unlinkMovingWords,
} from "./tendies/home-move";
import { releaseMinutes, releasing } from "./tendies/release";
import { routing, type Routing } from "./tendies/routing";
import {
  conversations,
  recoveryRefusal,
  routeNamesOf,
  type RouteNames,
} from "./turns/index";
import { fenced, holdDoor, startingOn, updates } from "./update/index";
import { porting } from "./porting/service";
import { attached, sweepEvery as sweepFilesEvery } from "./attached/index";
import {
  downloads,
  localSource,
  whenEnded,
  remoteSource,
  type Asking,
  type Changed,
} from "./downloads/index";
import { gives } from "./gives/index";
import { listedQuestionsIn } from "./machines/kept-listings";
import { storedOn } from "./stored/index";
import { SNOOZING, snoozesOn } from "./snoozes/index";
import { pacedWords, pacing, type Pacer } from "./snoozes/pace";
import { worktreeActs } from "./worktrees/acts";
import { fetchedRepo } from "./worktrees/fetched";
import { faultWords, strays, sweepEvery, worktrees } from "./worktrees/index";
import {
  clearWhenLow,
  rebuildableOf,
  type Owned,
} from "./worktrees/rebuildable";
import { givenAnswer, strayGroups, UNSHOWN } from "./worktrees/give-up";
import { askedAgainAnswer } from "./catalogs/again";
import { terminals } from "./terminals/index";
import { terminalVerbs } from "./terminals/verbs";
import { terminalFollow } from "./terminals/stream";
import { loginShell } from "./terminals/login-shell";

export { refusedUnder } from "./boot/folder";
export { START_PHASES } from "./diagnostics/start-phases";
export { safetyOf } from "./settings/tend";

export type Composition = {
  readonly resourcePool?: (toolkit: string) => HostClient | undefined;
  readonly world: World & { readonly processes: AgentProcesses };
  readonly runtime: DaemonRuntime;
  readonly adapters: Adapters;
  readonly helper: Helper;
  readonly isolate: IsolateCommand;
  readonly build: Build;
  readonly report: Report;
  readonly repo: Repo;
  readonly worktrees: string;
  readonly holder: Holder;
  readonly machine: ThisMachine;
  readonly under: string;
  readonly code: string;
  readonly sdk: string;
  readonly home: string;
  readonly models: ModelSettings;
  readonly secrets: SecretStore;
  readonly mcpSecretCarrier: SecretCarrier;
  readonly buildId: BuildId;
  readonly builtFrom: BuiltFrom;
  readonly diagnostics: Pick<
    Diagnostics,
    "phase" | "held" | "stamps" | "log" | "groups"
  >;
};

export type ModelSettings = Pick<ModelsOptions, "fenceOf" | "credentials">;

export const NO_MODEL_SETTINGS: ModelSettings = {
  fenceOf: () => ANYTHING,
  credentials: () => [],
};

export type Composed =
  | {
      readonly kind: "running";
      readonly socket: string;
      readonly credential: string;
      readonly swapped: Promise<void>;
    }
  | { readonly kind: "refused"; readonly why: string }
  | { readonly kind: "outdated"; readonly why: string };

const DECISIONS_SETTING = SettingId.spelled(DECISIONS);

const CREDENTIAL_BYTES = 32;

const WORKTREE_LIMITS: Limits = { bytes: 100_000_000, entries: 1_000_000 };

export const MCP_PROXY_SERVERS = SettingId.spelled("mcpProxy.servers");

const MCP_PROXY_SERVERS_SETTING: SettingDecl = {
  shownOn: "page",
  job: tendJobId("machines"),
  id: MCP_PROXY_SERVERS,
  label: "MCP servers",
  default: [],
  control: MCP_PROXY_SERVERS_LIST,
  refuses: (value) => mcpProxyServersRefusal(value, []),
  critical: {
    why: "it runs programs and reaches addresses for every Tendy on this machine",
    runs: "never",
  },
};

export const TEND_SETTINGS: readonly SettingDecl[] = [
  GATE_SAFETY_SETTING,
  LISTENERS_SETTING,
  REPOSITORY_SETTING,
  ...REBUILDABLE_SETTINGS,
  {
    shownOn: "page",
    job: tendJobId("models"),
    id: PROGRAMS,
    label: "Programs",
    default: [],
    control: { kind: "programs", list: PROGRAMS_LIST },
    refuses: programsRefusal,
    critical: {
      why: "it decides which programs Tendies run on, on which of your seats",
      runs: "later",
    },
  },
  MODELS_BANNED_SETTING,
  REVIEWER_CHOICE_SETTING,
  MODEL_DEFAULTS_SETTING,
  MODEL_FAMILIES_SETTING,
  MODEL_MATCHES_SETTING,
  MODELS_SPENT_SETTING,
  AUTO_RESUME_SETTING,
  ROLES_CARRY_SETTING,
  ROLE_LISTENERS_SETTING,
  ROLES_BOARD_SETTING,
  FIRST_RUN_SETTING,
  LINKED_SETTING,
  {
    shownOn: "page",
    job: tendJobId("look"),
    id: APPEARANCE,
    label: "Appearance",
    default: "system",
    control: {
      kind: "select",
      options: [
        { value: "light", words: "Light" },
        { value: "dark", words: "Dark" },
        { value: "system", words: "System" },
      ],
    },
    refuses: refusesNothing,
    critical: null,
  },
  MCP_PROXY_SERVERS_SETTING,
  PROGRAM_MCP_SETTING,
  PROJECTS_ANSWERED_SETTING,
  CODE_OWN_SETTING,
  ...PHONE_SETTINGS,
  ...OVERLAY_SETTINGS,
  SNOOZE_ROLE_SETTING,
  SNOOZE_AT_ONCE_SETTING,
];

const KEY_BYTES = 16;

const unguessable = (world: World): string => tokenOf(world.random, KEY_BYTES);

const callIndexes = new WeakMap<
  readonly unknown[],
  ReadonlyMap<string, string>
>();

const callIndexOf = (
  toolkits: ReturnType<Registry["toolkits"]>,
): ReadonlyMap<string, string> => {
  const kept = callIndexes.get(toolkits);
  if (kept !== undefined) return kept;
  const index = new Map<string, string>();
  for (const call of toolkits.flatMap(callsOf)) {
    if (!index.has(call)) index.set(call, call);
    const mcp = mcpName(call);
    if (!index.has(mcp)) index.set(mcp, call);
  }
  callIndexes.set(toolkits, index);
  return index;
};

export const callOf =
  (registry: () => Pick<Registry, "toolkits">): CallOf =>
  (programTool) => {
    const served = servedOf(programTool);
    const spelled =
      served === null
        ? programTool
        : served.server === TEND_SERVER
          ? served.tool
          : null;
    const call =
      spelled === null
        ? undefined
        : callIndexOf(registry().toolkits()).get(spelled);
    return call ?? servedTitle(programTool);
  };

type Read =
  | { readonly kind: "gated"; readonly gated: Gated }
  | { readonly kind: "refused"; readonly answer: GateAnswer };

export const gatedOf = (call: ProgramCall): Read => {
  if (call.call !== "command")
    return {
      kind: "gated",
      gated: {
        kind: "program",
        tool: call.tool,
        input: call.input,
        callKind: call.call,
        subject: call.subject,
        cwd: call.cwd,
      },
    };
  if (call.subject === null)
    return {
      kind: "refused",
      answer: {
        kind: "refuse",
        reason: `${call.tool} was sent as a command with no command line`,
      },
    };
  return {
    kind: "gated",
    gated: { kind: "command", line: call.subject, cwd: call.cwd },
  };
};

const keptDraft = (tendy: TendyId): Done => doneOf("kept", tendy);

const untold = (why: string): AnswerOf<"tendies.told"> => ({
  kind: "refused",
  refusal: refusalWith("denied", why),
});

const GIVES_IN_TENDS_HAND =
  "the files a machine gives are read in Tend's hand alone, by the daemon on the machine the person sits at";

const inTendsHand = (as: Caller): boolean =>
  as.kind === "runtime" && as.hand.kind === "tend";

const DOWNLOADS_HERE =
  "downloads run on the machine the person sits at, and this daemon is one it links";

const noShelf = <A>(): Answered<A> => ({
  kind: "refused",
  error: "invalid",
  why: DOWNLOADS_HERE,
});

const changedRead = (changed: Changed): Answered<Download> =>
  changed.kind === "download"
    ? answered(changed.download)
    : { kind: "refused", error: "invalid", why: changed.why };

const COMPUTER = ToolkitId.spelled("computer");

const RUN_IN_TENDS_HAND =
  "tools.run is asked in Tend's hand alone: a toolkit runs one of its own tools on a machine through its own code, never in a Tendy's hand";

const answeredRead = <A>(read: Proxying<A>): Answered<A> =>
  read.kind === "answered"
    ? answered(read.value)
    : { kind: "refused", error: "invalid", why: read.why };

const clientIdOf = (signIn: McpProxySignIn): string | null =>
  signIn.kind === "brought" ? signIn.clientId : null;

const mcpProxyDone = <A>(
  read: Proxying<A>,
  field: string,
  value: (answer: A) => Json,
): Answer =>
  read.kind === "answered"
    ? done(field, value(read.value))
    : refused("invalid", read.why);

const signedInFromSettings = (exchanged: Exchanged): Answer => {
  if (exchanged.kind === "refused") return refused("invalid", exchanged.why);
  return exchanged.signedIn
    ? done("signedIn", exchanged.named)
    : refused("unreachable", exchanged.words);
};

const gardenOfBoard = (
  board: Subject,
  root: TendyId | null,
): TendyId | null => {
  if (board.kind === "tendy") return board.tendy;
  return board.kind === "home" ? root : null;
};

export const compose = async (composition: Composition): Promise<Composed> => {
  const { diagnostics, world } = composition;
  const startedAt = world.clock.monotonic();
  const before = diagnostics.stamps().length;
  const steps = stepsOf(diagnostics.phase);
  const phases = (): readonly Stamp[] =>
    diagnostics
      .stamps()
      .slice(before)
      .filter((stamp) => isStartPhase(stamp.name));
  const composed = await composeIn(composition, steps, phases).finally(() =>
    steps.end(),
  );
  if (composed.kind !== "running") return composed;
  const stamped = phases();
  const words = `started in ${Math.round(world.clock.monotonic() - startedAt)} ms: ${stamped.map((stamp) => `${stamp.name} ${Math.round(stamp.ms)} ms`).join(", ")}`;
  diagnostics.log({
    kind: "start",
    reason: "started",
    subject: "the daemon",
    words,
  });
  return composed;
};

export const SIGN_IN_EXCHANGE_GRACE_MS = 30_000;

const composeIn = async (
  composition: Composition,
  steps: Steps,
  phases: () => readonly Stamp[],
): Promise<Composed> => {
  const {
    world,
    runtime,
    adapters,
    helper,
    build,
    report,
    repo: heldRepo,
    holder,
    machine: here,
    under,
    code,
    sdk,
    home,
    models: modelSettings,
    secrets,
    buildId,
    builtFrom,
    diagnostics,
  } = composition;
  const workIn = workFolder(world.files, under);
  const machine = machineOf(here);
  const { repo, fetches } = fetchedRepo(heldRepo, world.clock, diagnostics.log);
  await steps.next("the folder");
  const refusal = await refusedUnder(world, under, home);
  if (refusal !== null) return { kind: "refused", why: refusal };
  await madeHere(world, under);
  const check = checkBranch(
    (name) => registry().tool(name) !== null,
    (within, name, input, signal) => running.run(within, name, input, signal),
  );
  const trees = worktrees(
    repo,
    world.files,
    composition.worktrees,
    WORKTREE_LIMITS,
    check,
  );
  if ("kind" in trees) return { kind: "refused", why: trees.why };
  const state = `${under}/state`;
  await steps.next("the state document");
  const opened = await openHere(
    here,
    () =>
      (here.kind === "linked" ? openLinkedWriter : openBuildWriter)(
        {
          files: world.files,
          clock: world.clock,
          databases: namedLandings(world.databases, diagnostics.held),
        },
        state,
        holderLine(holder),
        buildId,
      ),
    diagnostics.log,
    world.clock,
  );
  if (opened.kind === "held")
    return {
      kind: "refused",
      why: `${state} is held by ${holderWords(opened.holder)}: another daemon runs on this folder`,
    };
  if (opened.kind === "still-held")
    return {
      kind: "refused",
      why: `${state} is still held by ${holderWords(opened.holder)}, which was asked to stop and did not let go`,
    };
  if (opened.kind === "newer")
    return {
      kind: "outdated",
      why: writtenByNewer(state, opened.version),
    };
  if (opened.kind === "newer-build")
    return { kind: "outdated", why: lastUsedWith(opened.build, buildId) };
  const own = opened.writer;
  let homeGate: (
    key: PartKey,
    value: Json | null,
    was: Json | null,
  ) => string | null = () => null;
  const writer = homeGated(own, (key, value, was) => homeGate(key, value, was));
  const upgradedAt = (runs: Upgrade["runs"]) =>
    upgradedAtStart(writer, UPGRADES, runs, report);
  const onOpening = await upgradedAt("as the state opens");
  if (onOpening.kind === "refused") return onOpening;
  if (opened.kept !== null)
    diagnostics.log({
      kind: "start",
      reason: "kept the state document",
      subject: state,
      words: keptWords(opened.kept),
    });
  if (opened.fellBack !== null)
    diagnostics.log({
      kind: "start",
      reason: "fell back on older state",
      subject: state,
      words: fellBackWords(opened.fellBack),
    });
  if (opened.imported !== null)
    diagnostics.log({
      kind: "start",
      reason: "brought the old state document in",
      subject: state,
      words: importedWords(opened.imported, state),
    });
  let calls: Runtime | null = null;
  let schedule: Listeners | null = null;
  let changing: Changing;
  const againOn = async (
    board: Subject,
    source: SourceBinding,
  ): Promise<AgainAnswer> => {
    const garden = gardenOfBoard(board, roster.root());
    if (garden === null || schedule === null)
      return {
        kind: "refused",
        words: `Again reads a source on Home's board or a Tendy's, and the ${board.kind} page has none`,
      };
    return schedule.again(garden, source);
  };
  const readingsFor = (
    garden: TendyId,
    sources: readonly SourceBinding[],
  ): readonly Reading[] =>
    schedule === null ? [] : schedule.readings(garden, sources);
  const knownByNow = (): KnownByOf =>
    knownByIn(
      schedule === null ? [] : schedule.published(),
      knownBySources(registry().toolkits()),
    );
  let asking: Asks | null = null;
  let routed: Routing | null = null;
  let pacer: Pacer | null = null;
  let agents: ReturnType<typeof automaticTurns> | null = null;
  let commandReady: (id: TendyId, words: string) => boolean = () => false;
  let finishedLater: Finished | null = null;
  const atOnceNow = (): AtOnce => {
    const home = roster.root();
    return atOnceOf(home === null ? null : settings.read(home, SNOOZE_AT_ONCE));
  };
  let catalogued: Catalogs | null = null;
  let followed: Promise<void> = Promise.resolve();
  let strayed: Promise<void> = Promise.resolve();
  let ported: Promise<void> = Promise.resolve();
  let drainTalks: (() => Promise<void>) | null = null;
  const unrouting = new AbortController();
  runtime.scope("serve").own(async () => {
    schedule?.stop();
    unrouting.abort();
    await followed;
    await strayed;
    await ported.catch(() => undefined);
    await catalogued?.stop();
    await calls?.stop();
    await asking?.stop();
    await drainTalks?.();
    await writer.close();
  });
  const hashing = { files: world.files, digest: world.crypto.digest };
  const keptPages = pageFiles(hashing, `${under}/pages`, report);
  const keptMedia = mediaFiles(
    hashing,
    `${under}/media`,
    () => {
      const doc = writer.doc();
      return new Set([
        ...describedMediaIn(doc),
        ...mediaIdsIn(JSON.stringify(openQuestionsIn(doc))),
      ]);
    },
    report,
  );
  await recoverHomeInstall({
    writer: own,
    files: world.files,
    ids: world.ids,
    conversations: `${under}/conversations`,
    pages: `${under}/pages`,
    holdingPages: keptPages.holding,
    report,
  }).catch((error) =>
    report("recovering an interrupted Home installation", error),
  );
  const loading = new AbortController();
  runtime.scope("serve").own(() => loading.abort());
  await steps.next("the code");
  const configuredServers = () => chosenHere(writer.doc(), MCP_PROXY_SERVERS);
  const mcpProxyServersHere = (): readonly McpProxyServer[] =>
    mcpProxyServersIn(configuredServers());
  const redefined = redefining(
    () => registry().toolkits(),
    mcpProxyServersHere,
  );
  const proxying = mcpProxy({
    machine,
    servers: mcpProxyServersHere,
    shown: redefined.shown,
    secrets,
    fetch: fetchOver(world.http),
    secretCarrier: composition.mcpSecretCarrier,
    randomKey: () => unguessable(world),
    redirectUrl: MCP_PROXY_REDIRECT_URL,
    clientVersion: buildId,
  });
  const named = (): readonly string[] =>
    ownFoldersOf(chosenHere(writer.doc(), CODE_OWN));
  const codeAsked = async (): Promise<readonly string[]> => [
    code,
    ...(here.kind === "linked"
      ? handedFolders(await handedAt(world.files, here.own))
      : named()),
  ];
  const pluginPlace = async (): Promise<YourPlace> => {
    if (here.kind === "linked")
      return { kind: "refused", why: PLUGINS_WHERE_YOU_SIT };
    const [folder] = named();
    return folder === undefined
      ? { kind: "refused", why: NO_FOLDER_FOR_PLUGINS }
      : { kind: "named", folder };
  };
  const pluginIdsHeld = (): readonly HeldId[] => {
    const yours =
      loaded.kind === "loaded"
        ? loaded.code
            .state()
            .folders.filter((line) => line.folder.kind === "yours")
        : [];
    const toolkits = yours.flatMap((line) => line.toolkits);
    const roles = yours.flatMap((line) => line.holds.roles);
    return [
      ...registry()
        .toolkits()
        .map((toolkit): HeldId => ({
          kind: "toolkit",
          id: toolkit.id,
          name: toolkit.name,
          yours: toolkits.includes(toolkit.id),
        })),
      ...registry()
        .roles()
        .map((role): HeldId => ({
          kind: "role",
          id: role.id,
          name: role.name,
          yours: roles.includes(role.id),
        })),
    ];
  };
  const pluginServed = async (folder: string): Promise<Serving> => {
    if (loaded.kind !== "loaded") return { kind: "refused", why: loaded.why };
    await loaded.code.reread();
    const line = loaded.code
      .state()
      .folders.find((one) => one.folder.path === folder);
    if (line === undefined)
      return {
        kind: "refused",
        why: `${folder} is not among the folders Tend loads`,
      };
    return line.kind === "refused"
      ? { kind: "refused", why: line.why }
      : {
          kind: "served",
          toolkits: line.toolkits,
          roles: line.holds.roles,
          refused: line.refused,
        };
  };
  const plugins = pluginsOf({
    hashing,
    files: world.files,
    ids: world.ids,
    fetch: gitFetch(
      world,
      `${under}/plugins`,
      () => gitReach(world.env),
      GIT_TRANSPORTS,
    ),
    place: pluginPlace,
    held: pluginIdsHeld,
    carriers: (line) =>
      carriersIn(
        registry(),
        roster.roster().entries.map((entry) => ({
          entry,
          kept: keptIn(settings.items(entry.id, ROLES_CARRY), registry()),
        })),
        line,
      ),
    served: pluginServed,
  });
  const modelHand = {
    byToolkit: "A toolkit cannot pick a program on its own.",
    undrawn: "Only the person or a Tendy above this one can choose.",
  };
  const provided = providedToolkits({
    modelOptions: (tend, input) =>
      asItsTendy(tend, modelHand, null, async (by) =>
        linkWaited(
          outcomeIn(await askedIn("tendy.options", input, by, tend.signal)),
        ),
      ),
    modelPick: (tend, input) =>
      asItsTendy(tend, modelHand, null, async (by) =>
        linkWaited(
          outcomeIn(await askedIn("tendy.pick", input, by, tend.signal)),
        ),
      ),
    proxying,
    route: redefined.route,
    plugins,
    start: (tend, input) => running.startBy(tend, input),
    order: (_tend, input) => roster.order(input),
    snooze: (tend, input) =>
      asItsTendy(tend, SNOOZING, null, (by) =>
        snoozing.act(input, by, "anyoneElse"),
      ),
    moves: () => agreed,
    machines: (tend) =>
      machinesListed(AbortSignal.any([unrouting.signal, tend.signal])),
    changing: () => changing,
    strays: () => unowned,
    saving: () => trees,
    naming: (tendy) => roster.nameOf(tendy),
    machine,
    again: async (input) =>
      linkWaited(outcomeIn(await asked("models.askAgain", input, PERSON))),
    views: () => viewing,
    signIn: () => askedSigning,
    look: (tend, input) =>
      asItsTendy(tend, LOOKING, null, async (by) =>
        linkWaited(outcomeIn(await asked("overlay.look", input, by))),
      ),
    phone: (tend, errand) =>
      asItsTendy(tend, PHONING, null, async (by) =>
        linkWaited(
          outcomeIn(
            await askedIn(
              "phone.do",
              { errand },
              by,
              AbortSignal.any([unrouting.signal, tend.signal]),
            ),
          ),
        ),
      ),
  });
  const [ownFolder] = here.kind === "dialing" ? named() : [];
  const brought =
    ownFolder === undefined
      ? null
      : await bringUp(world, ownFolder, () => gitReach(world.env)).catch(
          (error: unknown) => {
            report("bringing your toolkit folder up to the SDK", error);
            return null;
          },
        );
  const loaded = await loadCode(
    world,
    build,
    codeAsked,
    provided,
    loading.signal,
  );
  if (loaded.kind === "refused") return { kind: "refused", why: loaded.why };
  const pluginLines = linesKept(hashing);
  const pluginsIn = async (
    folders: readonly string[],
  ): Promise<readonly PluginLine[]> =>
    folders[0] === undefined ? [] : pluginLines(folders[0]);
  const yoursHere = async (): Promise<YourFolder> => {
    if (here.kind !== "linked")
      return yoursOf(
        await codeAsked(),
        loaded.code.state(),
        "here",
        await pluginsIn(named()),
      );
    const handed = await handedAt(world.files, here.own);
    return handedYours(
      handed,
      code,
      loaded.code.state(),
      await pluginsIn(handedFolders(handed)),
    );
  };
  const registry = (): Registry => loaded.code.now();
  const held = keepersHolding(
    holdingWithServers(
      registry,
      (entry) => keptIn(settings.items(entry.id, ROLES_CARRY), registry()),
      configuredServers,
    ),
    (job) => jobsHeld(registry().toolkits()).skills.get(job) ?? null,
  );
  const tendSettings = (await capturesHideOverlay(world.processes, diagnostics))
    ? [...TEND_SETTINGS, OVERLAY_OUT_OF_CAPTURES_DECL]
    : TEND_SETTINGS;
  const declared = declarationsOf(registry(), tendSettings);
  if (declared.kind === "refused")
    return { kind: "refused", why: declared.why };
  let declarations: Declarations = declared.declarations;
  loaded.code.watch((next) => {
    const read = declarationsOf(next, tendSettings);
    if (read.kind === "refused") {
      report(
        "the reloaded code's settings were refused, so the settings before it are kept",
        new Error(read.why),
      );
      return;
    }
    declarations = read.declarations;
  }, loading.signal);
  const placed = installUnder(under);
  const { socket, linkSocket } = placed;
  const credential = appCredential(placed);
  const app = tokenOf(world.random, CREDENTIAL_BYTES);

  const changes = pulse();
  const boardText = (garden: TendyId): string =>
    keptText(describing.read(garden));
  const viewing = views(world.ids, changes.touch, {
    board: (garden) => layouts.read(garden),
    notes: (garden) => notesIn(boardText(garden)),
    asks: (garden) => [
      ...new Set([
        ...KIT_DESCRIBER.askedIn(boardText(garden)),
        ...(asking?.open() ?? [])
          .filter((one) => one.from === garden)
          .map((one) => one.id),
      ]),
    ],
    page: (garden, region) => drawing.pageIn(garden, region),
    roster: () => roster.roster(),
  });
  const life = new AbortController();
  runtime.scope("runs").own(() => life.abort());
  let drawingTook = 0;
  let pagesNearby: FarPages | null = null;
  let homeModelsHeard: (() => void) | null = null;
  const farListings = listings({
    writer,
    clock: world.clock,
    ids: world.ids,
    report,
    touched: () => {
      changes.touch();
      catalogued?.heard();
      if (!unrouting.signal.aborted) {
        pagesNearby?.heard();
        homeModelsHeard?.();
      }
    },
    drawing: () => drawingTook,
    stopping: unrouting.signal,
    holdsRoot: (listed) =>
      roster.homeOn() === machine && roster.root() !== listed,
    answersFor: (garden) =>
      here.kind === "dialing" &&
      (roster.known(garden) || garden === roster.root()),
  });
  const farEntries = farEntriesOf(farListings);
  const satAt = (tendy: TendyId): boolean =>
    here.kind === "linked" &&
    farListings
      .tendies()
      .some((one) => one.id === tendy && one.machine === DIALING_MACHINE);
  const seatAnswersFor = (garden: TendyId): boolean =>
    satAt(garden) || (here.kind === "linked" && garden === roster.root());
  const judged = async (
    tendy: TendyId,
    call: ProgramCall,
    signal: AbortSignal,
    saysWhy: boolean,
  ): Promise<GateAnswer> => {
    const read = gatedOf(call);
    if (read.kind === "refused") return read.answer;
    const ruled = await running.judge(tendy, read.gated, signal);
    if (!saysWhy || ruled.kind !== "allow" || read.gated.kind !== "command")
      return ruled;
    const placed = await commandsInLine.take(tendy, read.gated.line, signal);
    if (placed.kind !== "allow") running.notRun(tendy, read.gated);
    return placed;
  };
  const toolsOf = async (
    tendy: TendyId,
    requested?: string,
  ): Promise<readonly Listed[]> => {
    const entry = getTendy(roster.roster(), tendy);
    if (entry === null) return [];
    const holds = held.holds(entry);
    const local = listedOf(holds);
    if (requested !== undefined && local.some((one) => one.mcp === requested))
      return local;
    return [
      ...local,
      ...(await proxying.listedFor(holds.tools.map((one) => one.call))),
    ];
  };
  let upward: Link | null = null;
  let started = false;
  const instance = world.ids.mint();
  const listedAt = (): ListedAt => ({ instance, revision: changes.sequence() });
  const fromPeers: Served = {
    call: (id, by, procedure, input, signal, from, listed) =>
      peersServed.call(id, by, procedure, input, signal, from, listed),
    frames: (from, signal) => peersServed.frames(from, signal),
    listedAt,
  };
  const machines = machinesHere(here, {
    world,
    own: ownPacked(world, named),
    report,
    life: life.signal,
    listings: farListings,
    heard: heardKept(writer, report),
    serves: fromPeers,
    upward: () => upward,
    build: buildId,
    log: diagnostics.log,
    touched: changes.touch,
    newHome: () => roster.newHome(),
    unreached: (others) => copy.unreached(others),
  });
  const signing = signIns({
    processes: world.processes,
    clock: world.clock,
    scope: runtime.scope("programs"),
    report,
    key: () => unguessable(world),
    home: world.env.var("HOME"),
  });
  const machineSigning = machineSignIns({
    signing,
    link: machines.link,
    reaches: machines.reaches,
    env: () => onDaemon(world.env.vars()),
  });
  const askedSigning = askedSignIns({
    signers: {
      program: programSigner({
        signing,
        programs: PROGRAMS_SIGNED_IN,
        env: () => onDaemon(world.env.vars()),
      }),
      mcpServer: mcpServerSigner(proxying),
    },
    asks: () => asks,
    clock: world.clock,
    exchangeGraceMs: SIGN_IN_EXCHANGE_GRACE_MS,
    scope: runtime.scope("programs"),
    report,
  });
  const programsIn = (garden: TendyId): readonly ProgramEntry[] =>
    entriesIn(valueOf(settings.read(garden, PROGRAMS)));
  const judge: Judge = async (hook, call, signal) => {
    const tendy = ran.holder(hook.env[TOKEN_VARIABLE] ?? "");
    return tendy === null
      ? {
          kind: "refuse",
          reason: "the run that asked is over, so it speaks for no one",
        }
      : diagnostics.held("gate.judge", () =>
          judged(tendy, call, signal, false),
        );
  };
  const made: Made = {
    world,
    homes: `${under}/homes`,
    spent: NO_SIGNS,
    judge,
    api: (entry, name) => keysHere.read(entry, name),
  };
  const signedIn = new Map<ProgramName, SignIns>();
  const signInsRead = async ({ name, kind }: ProgramEntry): Promise<void> => {
    const { providers } = adapters[kind].auth;
    if (providers.kind === "many")
      signedIn.set(name, await providers.signIns(world));
  };
  const keptCatalogs: Catalogs = catalogs({
    writer,
    clock: world.clock,
    machine,
    gardens: () => showing.roster().entries.map((entry) => entry.id),
    entries: (garden) =>
      programsIn(garden).flatMap((entry) => [
        entry,
        ...choices.connections().flatMap(({ account, instance, api }) =>
          account.program === entry.name &&
          (api || adapters[entry.kind].auth.providers.kind === "one")
            ? [
                {
                  ...entry,
                  credential: account.credential,
                  ...(instance ? { instance } : {}),
                },
              ]
            : [],
        ),
      ]),
    ask: async (entry, signal) => {
      await signInsRead(entry);
      return programOf(adapters, made, entry).models(signal, entry.credential);
    },
    updated: () => providersHeard(),
    report,
  });
  catalogued = keptCatalogs;
  const standing = (tendy: TendyId): TendyId => {
    const entry = getTendy(roster.roster(), tendy);
    return entry === null ? tendy : standsIn(entry);
  };
  const underNoneLinked = (garden: TendyId): boolean =>
    standsUnderNoneLinked(garden, {
      gardenOf: (one) => showing.gardenOf(one),
      above: (one) => showing.grownAbove(one),
      hosts: (one) => roster.known(one),
      satAt,
    });
  const gatingFrom = (
    accountsOf: (garden: TendyId) => TendyId,
    reads: Pick<SafetyReads, "safety" | "unreviewed">,
  ) =>
    gatingOf({
      ...reads,
      reviewer: (garden) =>
        settings.taken(accountsOf(garden), REVIEWER_CHOICE)?.from ?? null,
      served: (garden) =>
        ["runs", "refused"].includes(
          choices.startsOn(accountsOf(garden), SAFETY_REVIEWER).kind,
        ),
    });
  const gating = gatingFrom(standing, {
    safety: (garden) => settings.taken(garden, GATE_SAFETY),
    unreviewed: underNoneLinked,
  });
  const gatingIn = gatingFrom((garden) => garden, {
    safety: (garden) => settings.shownAt(garden, GATE_SAFETY),
    unreviewed: (garden) => !roster.known(garden) || underNoneLinked(garden),
  });
  const machineWords = (one: MachineId): string => placeWordsOf(one);
  const programsHere: ProgramsHere = {
    machine,
    words: machineWords,
    called: (kind) => adapters[kind].called,
  };
  const chosenIn = (garden: TendyId, program: ProgramName): Chosen =>
    chosenEntry(programsIn(garden), programsHere, program);
  const usable = (garden: TendyId, program: ProgramName): Usable => {
    const chosen = chosenIn(garden, program);
    return chosen.kind === "chosen" ? { kind: "here" } : chosen;
  };
  const toolsRefusal = (
    garden: TendyId,
    role: RoleId,
    program: ProgramName,
  ): string | null => {
    const chosen = chosenIn(garden, program);
    return chosen.kind === "chosen"
      ? programToolsRefusal(
          programToolsOf(registry(), role),
          programOf(adapters, made, chosen.entry),
        )
      : null;
  };
  const bannedFor = (garden: TendyId): readonly ModelId[] =>
    bannedIn(valueOf(settings.read(garden, MODELS_BANNED)));
  const bansFor = (garden: TendyId) =>
    bansIn(valueOf(settings.read(garden, MODELS_BANNED)));
  const choices = models({
    world,
    writer,
    providers: {
      machine,
      entries: (garden, accounts) =>
        programsIn(garden)
          .filter((e) => e.machine === machine && e.on)
          .flatMap((entry) => {
            const { billing, providers } = adapters[entry.kind].auth;

            const named = accounts.some(
              ({ account }) => account.program === entry.name,
            );
            return programConnections(
              entry.name,
              providers.kind === "one"
                ? { kind: "one", billing: billing(world.env.vars()) }
                : {
                    kind: "many",
                    how: (provider) =>
                      signedIn.get(entry.name)?.get(provider) ?? "unknown",
                  },
              accounts,
              ({ credential }) => {
                const kept = keptCatalogs.kept(garden, entry.name, credential);
                if (kept?.failed) return null;
                if (kept?.listed) return kept.listed.models;
                return credential.kind === "own" && !named ? [] : null;
              },
            );
          }),
      defaults: (garden) => {
        const read = decodeWith(
          list(modelDefault),
          valueOf(settings.read(garden, MODEL_DEFAULTS)),
        );
        const reviewer = decodeWith(
          providerChoice,
          valueOf(settings.read(garden, REVIEWER_CHOICE)),
        );
        const rows = read.kind === "decoded" ? read.value : [];
        return reviewer.kind === "decoded"
          ? [...rows, { ...reviewer.value, role: SAFETY_REVIEWER }]
          : rows;
      },
      families: (garden) => {
        const rows = readModelFamilies(
          valueOf(settings.read(garden, MODEL_FAMILIES)),
        );
        return rows.kind === "decoded" ? rows.value : [];
      },
      matches: (garden) => {
        const read = readModelMatches(
          valueOf(settings.read(garden, MODEL_MATCHES)),
        );
        return read.kind === "decoded" ? read.value : [];
      },
    },

    bans: bansFor,
    gardenOf: standing,
    usable,
    toolsRefusal,
    listings: keptCatalogs.listings,
    words: {
      here: () => machineWords(machine),
      role: (role) =>
        role === SAFETY_REVIEWER ? "the reviewer" : `the role ${role}`,
      program: (garden, program) =>
        shownNamesOf(adapters, programsIn(garden))(program),
    },
    ...modelSettings,
  });
  const reviewerProgram = (garden: TendyId): string | null => {
    const { next, providers } = choices.options(
      standing(garden),
      null,
      SAFETY_REVIEWER,
    );
    if (next) return next.program;
    const choice = providers.defaults;
    if (!("routes" in choice)) return choice.lock?.account.program ?? null;
    const provider = choice.routes[0]!.provider;
    return providers.catalog.find((c) => c.id === provider)?.program ?? null;
  };
  const listedHere = (): readonly ProgramEntry[] => {
    const all = showing
      .roster()
      .entries.flatMap((entry) => programsIn(entry.id))
      .filter((entry) => entry.machine === machine);
    return all.filter(
      (entry, at) => all.findIndex((one) => one.name === entry.name) === at,
    );
  };
  const keysHere = providerKeys(
    world,
    adapters,
    secrets,
    choices,
    listedHere,
    () => unguessable(world),
  );
  const gardenRunning = (program: ProgramName): TendyId | null =>
    showing
      .roster()
      .entries.find((one) =>
        programsIn(one.id).some(
          (entry) => entry.name === program && entry.machine === machine,
        ),
      )?.id ?? null;
  const accountsHere = accounts({
    world,
    homes: made.homes,
    programs: listedHere,
    adapters,
    models: {
      ...choices,
      signedIn: async (account) => {
        await choices.signedIn(account);
        keptCatalogs.heard();
        const garden = gardenRunning(account.program);
        if (garden) await keptCatalogs.again(garden, account.program);
        providersHeard();
      },
      removeAccount: async (account) => {
        const removed = await choices.removeAccount(account);
        keptCatalogs.heard();
        checkLiveProviders();
        return removed;
      },
    },
    signIns: (program) => {
      const garden = gardenRunning(program);
      const listed =
        garden === null
          ? null
          : (keptCatalogs.kept(garden, program)?.listed ?? null);
      const entry = listedHere().find((one) => one.name === program);
      return entry && adapters[entry.kind].auth.providers.kind === "many"
        ? signInsListed(listed?.models ?? []).map(([id, models]) => ({
            id,
            how: signedIn.get(program)?.get(id) ?? "unknown",
            models,
          }))
        : [];
    },
    scope: runtime.scope("programs"),
    report,
    key: () => unguessable(world),
  });
  const picked = recents(writer);
  const gardenNames = (garden: TendyId): RouteNames =>
    routeNamesOf(
      shownNamesOf(adapters, programsIn(garden)),
      (program) => keptCatalogs.kept(garden, program),
      keysHere.label,
    );
  const routeNames = (tendy: TendyId): RouteNames =>
    gardenNames(standing(tendy));
  const exportsFolder = `${under}/board-exports`;
  const handed = attached(world, `${under}/conversations`);
  const given = gives({ world, under: `${under}/conversations`, writer });
  const stored = storedOn(writer, world.clock, (doc) => [
    openQuestionsIn(doc),
    ...listedQuestionsIn(doc),
  ]);
  const personZone = (): string => {
    const told = stored.read(PERSON_ZONE);
    return zoneOr(
      told.kind === "read" ? told.answer.value : null,
      world.clock.zone(),
    );
  };
  const overlay = overlayOn({
    processes: world.processes,
    program: world.program,
    clock: world.clock,
    wakeWords: () => listedWords(valueOf(settings.here(OVERLAY_WAKE_WORDS))),
  });
  const overlayPage = overlayPageOn(world.clock, overlay.unheard);
  const homeSees = (): HomeSees | null => {
    const left = valueOf(settings.here(OVERLAY_EXCLUDED));
    const kept = decodeWith(
      allowedApps,
      valueOf(settings.here(OVERLAY_ALLOWED)),
    );
    if (typeof left !== "string" || kept.kind === "refused") return null;
    const home = roster.root();
    return {
      allowed:
        home === null
          ? []
          : appsFor(lookup.now(), kept.value, home).map(({ bundle, team }) => ({
              bundle,
              team,
            })),
      exclude: listedWords(left),
    };
  };
  const homeSaw = homeSawOn({
    writer,
    clock: world.clock,
    isHome: () =>
      roster.root() !== null &&
      (here.kind !== "linked" || roster.homeOn() === machine),
    sees: homeSees,
    forget: async () => {
      const read = await asked("overlay.forget", {}, PERSON);
      if (read.kind === "refused") return read.why;
      if (read.kind === "waits") return LATE;
      return read.answer.kind === "refused" ? read.answer.refusal.why : null;
    },
    report,
  });
  const sights = sightsOn({
    overlay,
    clock: world.clock,
    sees: homeSees,
    saw: homeSaw,
  });
  const lookAtScreen = lookingOn({
    root: () => roster.root(),
    on: () => valueOf(settings.here(OVERLAY_ON)),
    shown: overlayPage.shown,
    sees: homeSees,
    stopped: async (home) => {
      const answer = await running.run(
        COMPUTER,
        "computer.stopped",
        { tendy: home },
        null,
      );
      return answer.kind === "done" ? null : answer;
    },
    ask: (home, app) =>
      running.run(COMPUTER, "computer.askApp", { tendy: home, app }, null),
    overlay,
  });
  const errands = errandsOn({
    root: () => roster.root(),
    clock: world.clock,
    ids: world.ids,
  });
  const zones = zonesTold({
    stored,
    link: (on) => machines.link(on),
    reaches: () => (here.kind === "dialing" ? machines.reaches() : []),
    ids: world.ids,
    report,
  });
  await given.start();
  const checkProvider = (
    tendy: TendyId,
    on: import("../../../packages/programs/src/index").Route,
    steering: boolean,
  ) => {
    if (!routed) return false;
    const role = lookup.get(tendy)?.role;
    if (!role) return false;
    if (choices.canDeliver(tendy, role, on, steering)) return false;
    routed.reconsider(tendy);
    return true;
  };
  const defaultsFor = (garden: TendyId, role: RoleId | null) => {
    const rows = decodeWith(
      list(modelDefault),
      valueOf(settings.read(garden, MODEL_DEFAULTS)),
    );
    return rows.kind === "decoded" ? providerDefaults(rows.value, role) : null;
  };
  const waitingSettled = (doc: ReturnType<typeof writer.doc>) =>
    settleWaiting(doc, {
      garden: (garden) => {
        const at = garden ?? roster.root();
        return at !== null && defaultsFor(at, null)?.settled === true;
      },
      tendy: (tendy) => {
        const entry = lookup.get(tendy);
        return (
          entry !== null &&
          entry !== undefined &&
          defaultsFor(standing(entry.id), entry.role)?.waits === false
        );
      },
      isDefault: (model) => {
        const root = roster.root();
        return root !== null && choices.isDefault(root, model);
      },
    });
  const settleWaitingNow = async (): Promise<readonly TendyId[]> => {
    const change = waitingSettled(writer.doc());
    if (change.size === 0) return [];
    const freed = freedBy(change);
    const tendies = roster
      .roster()
      .entries.filter(({ id }) => freed(id, standing(id)))
      .map(({ id }) => id);
    await writer.commit(waitingSettled);
    changes.touch();
    return tendies;
  };
  const checkLiveProviders = () => {
    if (!routed) return;
    for (const run of ran.all())
      if (!run.ended && !checkProvider(run.tendy, run.plan.route, false))
        routed.watch(run.tendy);
    providersHeard();
  };
  const providersHeard = () => {
    if (!routed) return;
    void settleWaitingNow()
      .catch((error: unknown): readonly TendyId[] => {
        report("going on with what waited for a model choice", error);
        return [];
      })
      .then((freed) => {
        routed?.released();
        roster.provided(freed);
      })
      .catch((error: unknown) =>
        report("going on with what waited for a provider", error),
      );
  };
  const homeModels = (): string => {
    const root = roster.root();
    return root === null
      ? ""
      : JSON.stringify(
          [MODEL_DEFAULTS, MODEL_FAMILIES].map((id) =>
            valueOf(settings.read(root, id)),
          ),
        );
  };
  let homeModelsWere: string | null = null;
  homeModelsHeard = () => {
    const now = homeModels();
    if (now === homeModelsWere) return;
    homeModelsWere = now;
    checkLiveProviders();
  };
  const talks = conversations(
    world,
    `${under}/conversations`,
    handed,
    (tendy) => roster.ready(tendy),
    {
      reminded: (tendy, round) => finished.reminded(tendy, round),
      forking: (tendy) => roster.forking(tendy),
      signedOut: (on) => choices.signedOut(accountOf(on)),
      providerChanged: checkProvider,
      paced: (tendy) => {
        if (pacer?.paced(tendy)) return true;
        const line = agents;
        if (!line) return false;
        let waits: boolean | undefined;
        return (delivery) => {
          if (
            delivery.by.kind === "tend" &&
            delivery.letter &&
            commandReady(tendy, delivery.letter.words)
          )
            return false;
          return (waits ??= line.paced(tendy));
        };
      },
      waitsFor: (tendy, why) => roster.waitsFor(tendy, why),
    },
    callOf(registry),
    unrouting.signal,
    changes.touch,
    async (tendy, to, handover) => {
      const moved = await ran.replace(tendy, to, handover);
      return moved.kind === "launched" ? null : moved.why;
    },
    (tendy, waiting) => roster.endRun(tendy, waiting),
    report,
    routeNames,
    diagnostics.held,
  );
  drainTalks = talks.drain;
  const updating = updates(
    {
      tendies: () => roster.atWork(),
      linked: () => applied.running(),
      placing: () => startingOn(machines.links()),
      hastenCompactions: talks.hastenCompactions,
    },
    world.clock,
    world.ids,
  );
  const fencedTalks = fenced(talks, updating.fence);
  const programAsks = talks.events.subscribe(life.signal);
  const projects = projectAnswers({
    world,
    machine,
    adapters,
    writer,
    settings: () => settings,
    hasEnded: (tendy) => lookup.ended(tendy),
    helps: (tendy) => roster.helps(tendy),
    goesOn: (tendy) => roster.goesOn(tendy),
    note: (tendy, words) => fencedTalks.note(tendy, words),
    touched: changes.touch,
    report,
  });
  const ran = runs({
    api: made.api,
    withoutMcp: (tendy, program, place) =>
      nativeMcps.forLaunch(tendy, program, place),
    project: projects.forLaunch,
    world,
    adapters,
    here: programsHere,
    entries: (tendy) => programsIn(standing(tendy)),
    spent: (tendy) =>
      spentSignsIn(valueOf(settings.read(standing(tendy), MODELS_SPENT))),
    scope: runtime.scope("programs"),
    report,
    under,
    socket,
    helper,
    judge,
    opened: (tendy, run, running, can, limits, on) => {
      talks.open(tendy, running, can, limits, on);
      heardAgain(
        tendy,
        ran.all().find((one) => one.id === run)?.plan.resume?.kind ===
          "continue"
          ? { kind: "launched" }
          : { kind: "fresh" },
      );
    },
    fresh: (tendy, why, folder) => talks.handOff(tendy, why, folder),
    carry: (tendy) =>
      void talks
        .of(tendy)
        ?.carry()
        .catch((error: unknown) =>
          report(`carrying ${tendy} on after a new conversation`, error),
        ),
    answer: (tendy) => programToolsFor(registry(), roster.roster(), tendy),
    noSignIn: (route) => accountsHere.noSignIn(accountOf(route)),
  });
  await steps.next("the Tendies");
  const sourceTakes = (name: string): readonly string[] | null =>
    takesIn(loadedCatalogue(registry().toolkits()).sources, name);
  const describing = descriptions({
    describer: KIT_DESCRIBER,
    unread: refusedIn,
    writer,
    place: (tendy) => placeOf(tendy),
    touched: changes.touch,
    tell: (tendy, words, key) =>
      letters.send(TEND_HAND, tendy, words, key, ABOUT_NOTHING),
    template: (tendy) => roster.template(tendy),
    kept: () => roster.roster().entries,
    asks: {
      known: (tendy, ask) => asks.known(tendy, ask),
      draw: (tendy, drawn, shown, title) =>
        asks.draw(tendy, drawn, shown, title),
    },
    takes: sourceTakes,
    written: (doc, tendy, after, describing) =>
      noting.written(doc, tendy, after, describing),
  });
  const noting = notes({
    describer: KIT_DESCRIBER,
    writer,
    described: (tendy) => describing.read(tendy),
    readings: readingsFor,
    ask: (id) => (asking === null ? null : asking.standing(id)),
    takes: sourceTakes,
  });
  let rosterOpened: Tendies | null = null;
  const opening = await openTendies({
    world,
    machine,
    zone: personZone,
    writer,
    own,
    registry,
    models: choices,
    runs: ran,
    projects,
    conversations: {
      ...fencedTalks,
      forget: async (tendy) => {
        await talks.forget(tendy);
        await given.forgotten(tendy);
        await world.files.remove(`${exportsFolder}/${tendy}`);
      },
    },
    repinned: (tendy) => following.repinned(tendy),
    watchProviders: (tendy) => routed?.watch(tendy),
    hasProgramIssue: (tendy) => following.issue(tendy) !== null,
    childEnded: (starter) => finishedLater?.childEnded(starter),
    forget: async (tendy) => {
      following.forget(tendy);
      releaser.forget(tendy);
      finished.forget(tendy);
      await choices.forget(tendy);
      await settings.forget(tendy);
    },
    elsewhere: farEntries,
    rootElsewhere: farListings.root,
    backyardsElsewhere: () => farListings.backyards().map((one) => one.garden),
    endedElsewhere: (tendy) => farListings.ended(tendy)?.name ?? null,
    cards: (tendy) => describing.cards(tendy),
    unanswered: () =>
      machines.reaches().filter((one) => !farListings.homeAnswered(one)),
    setAside: (tendy, by, gardens) => copy.setAside(tendy, by, gardens),
    homeGoes: async (tendy, to) => {
      const entry = roster.roster().entries.find((one) => one.id === tendy);
      const line = roster.data().tendies.find((one) => one.id === tendy);
      if (entry === undefined || line === undefined) return;
      await farListings.placed(to, {
        line: { ...farLine(line, entry), machine: to },
        settings:
          settings.listing([tendy]).find((one) => one.garden === tendy)
            ?.values ?? [],
      });
    },
    worktrees: trees,
    setting: (garden, id) => settings.read(garden, id),
    starts: (() => {
      let ver = -1;
      let topo = -1;
      let farVer = -1;
      let startsCache = new Map<
        TendyId,
        readonly ReturnType<typeof keptStarts>[number][]
      >();
      return (tendy: TendyId) => {
        const sVer = sectionVersion(writer.doc(), "settings/");
        const tRev = rosterOpened?.topologyRevision?.() ?? -1;
        const fVer = farListings.version();
        if (sVer === null || tRev < 0)
          return keptStarts(settings.items(tendy, ROLES_BOARD));
        if (sVer !== ver || tRev !== topo || fVer !== farVer) {
          startsCache = new Map();
          ver = sVer;
          topo = tRev;
          farVer = fVer;
        }
        let cached = startsCache.get(tendy);
        if (cached === undefined) {
          cached = keptStarts(settings.items(tendy, ROLES_BOARD));
          startsCache.set(tendy, cached);
        }
        return cached;
      };
    })(),
    touched: changes.touch,
    touches: changes.sequence,
    waiting: (tendy) => (asking === null ? null : asking.waiting(tendy)),
    held: (tendy) => (routed === null ? null : routed.held(tendy)),
    approving: (tendy) => approvingOf(asking, tendy),
    turnOwed: (tendy) => routed !== null && routed.owes(tendy),
    dismissAsks: async (tendy) => {
      await asking?.dismissAll(tendy, SAID_INSTEAD);
    },
    leaveAsks: (tendy, why) => {
      if (asking === null) return false;
      asking.leaving(tendy, why);
      return true;
    },
    stayAsks: (tendy) => asking?.stays(tendy),
    background: (what, work) =>
      ownTask(runtime.scope("runs"), what, report, work),
    mail: (to, words, key) =>
      letters.send(TEND_HAND, to, words, key, ABOUT_NOTHING),
    holding: held,
    owes: (role, reach, under) =>
      resultsHeld(held.starting(role, reach, under)).length > 0,
    holds: (() => {
      const EMPTY_RAN: readonly ReturnType<Listeners["ran"]>[number][] = [];
      const holdsCache = new Map<
        TendyId,
        {
          readonly entry: RosterEntry;
          readonly code: Registry;
          readonly sVer: number;
          readonly tRev: number;
          readonly fVer: number;
          readonly ran: readonly ReturnType<Listeners["ran"]>[number][];
          readonly value: ReturnType<typeof heldShown>;
        }
      >();
      return (entry: RosterEntry) => {
        const code = registry();
        const ran = schedule === null ? EMPTY_RAN : schedule.ran(entry.id);
        const sVer = sectionVersion(writer.doc(), "settings/");
        const tRev = rosterOpened?.topologyRevision?.() ?? -1;
        const fVer = farListings.version();
        if (sVer !== null && tRev >= 0) {
          const prev = holdsCache.get(entry.id);
          if (
            prev !== undefined &&
            prev.entry === entry &&
            prev.code === code &&
            prev.sVer === sVer &&
            prev.tRev === tRev &&
            prev.fVer === fVer &&
            prev.ran === ran
          )
            return prev.value;
          const value = heldShown(
            code,
            held.holds(entry),
            ran,
            lookingFor(entry.id),
          );
          if (holdsCache.size > 4096) holdsCache.clear();
          holdsCache.set(entry.id, {
            entry,
            code,
            sVer,
            tRev,
            fVer,
            ran,
            value,
          });
          return value;
        }
        return heldShown(code, held.holds(entry), ran, lookingFor(entry.id));
      };
    })(),
    readings: readingsFor,
    notes: (garden) => noting.facts(garden),
    knownBy: knownByNow,
    repositoriesHeld: () => heldHere(),
    keptPrograms: (garden) => {
      const entries = programsIn(garden);
      const shown = shownNamesOf(adapters, entries);
      return entries.map((entry) => ({
        name: entry.name,
        kind: entry.kind,
        shown: shown(entry.name),
      }));
    },
    names: gardenNames,
    fenced: () => updating.fence(),
    prepareRefusal: (by, draft, brief) =>
      running.prepareRefusal(by, draft, brief),
    proposed: (tendy) => proposals.later(tendy),
    pointedLines: (to, pointed) => commenting.pointedLines(to, pointed),
    pacedWords: (tendy) =>
      agents?.waiting(tendy)
        ? "a free turn on this machine"
        : pacedWords(atOnceNow()),
    log: diagnostics.log,
    report,
  });
  if (opening.kind === "refused")
    return { kind: "refused", why: `${state}: ${opening.why}` };
  rosterOpened = opening.tendies;
  const roster: Tendies = {
    ...opening.tendies,
    roster: () => diagnostics.held("the roster", opening.tendies.roster),
  };
  if (roster.homeOn() === machine && roster.root() !== null) {
    const upgraded = await upgradedAt("once the roster opens, where Home is");
    if (upgraded.kind === "refused") return upgraded;
  }
  await steps.next("the modules");
  ownTask(
    runtime.scope("runs"),
    "sweeping the files given to Tendies",
    report,
    (signal) => sweepFilesEvery(handed, world.clock, report, signal),
  );
  const unowned = strays(trees, roster.fate, world.clock);
  const showing = shown({
    machine,
    tendies: roster,
    far: farListings,
    elsewhere: farEntries,
    report,
  });
  const movesBook = movesKept(writer, changes.touch);
  const placeOf = (tendy: TendyId): Place => roster.boardPlace(tendy);
  const readingsOn = boardShownOn(registry, readingsFor);
  const heldIds = (): readonly TendyId[] =>
    roster.roster().entries.map((entry) => entry.id);
  const drawing = draws({
    writer,
    clock: world.clock,
    place: placeOf,
    live: heldIds,
    touched: changes.touch,
    report,
    shownOn: readingsOn,
  });
  await keptPages.sweep(drawing.files());
  await keptMedia.sweep();
  if (here.kind === "dialing") {
    pagesNearby = farPages({
      files: pageFiles(hashing, `${under}/far-pages`, report),
      pages: farListings.pages,
      ask: asksItsMachine({
        host: showing.host,
        link: machines.link,
        clock: world.clock,
        ids: world.ids,
      }),
      report,
      own: (what, work) => ownTask(runtime.scope("runs"), what, report, work),
    });
    pagesNearby.heard();
  }
  let lastDataOwn: Roster | null = null;
  let lastDataOwnIds: readonly TendyId[] = [];
  let lastAppearanceKey: ReturnType<typeof appearanceOf> | null = null;
  let lastAppearances: Data["appearances"] = [];
  let dataSettingsVer = -1;
  let dataTopoRev = -1;
  let dataFarVer = -1;
  let listenerCache = new Map<TendyId, ReturnType<typeof listenerSwitchOf>>();
  let repoCache = new Map<TendyId, ReturnType<typeof repositoryOf>>();
  const joinedData = (): Data => {
    const own = roster.roster();
    if (own !== lastDataOwn) {
      lastDataOwn = own;
      lastDataOwnIds = own.entries.map((entry) => entry.id);
    }
    const appearance = appearanceOf(settings.here(APPEARANCE));
    if (appearance !== lastAppearanceKey) {
      lastAppearanceKey = appearance;
      lastAppearances = [{ machine, appearance }];
    }
    const sVer = sectionVersion(writer.doc(), "settings/");
    const tRev = roster.topologyRevision?.() ?? -1;
    const fVer = farListings.version();
    const canCacheGardenSettings = sVer !== null && tRev >= 0;
    if (
      canCacheGardenSettings &&
      (sVer !== dataSettingsVer || tRev !== dataTopoRev || fVer !== dataFarVer)
    ) {
      listenerCache = new Map();
      repoCache = new Map();
      dataSettingsVer = sVer;
      dataTopoRev = tRev;
      dataFarVer = fVer;
    }
    return showing.data(
      {
        asks: asking === null ? [] : asking.open(),
        answered: asking === null ? [] : asking.answered(),
        drawn: drawing.drawn(),
        pages: drawing.pages(),
        threads: commenting.shown(),
        descriptions: describing.shown(lastDataOwnIds),
        views: viewing.asked(),
        waiting: waits.listed(),
        machines: machines.entries(),
        appearances: lastAppearances,
        moves: movesBook.read().waiting,
        listenerSwitchOf: (garden) => {
          if (!canCacheGardenSettings)
            return listenerSwitchOf(settings.shownAt(garden, LISTENERS));
          let cached = listenerCache.get(garden);
          if (cached === undefined) {
            cached = listenerSwitchOf(settings.shownAt(garden, LISTENERS));
            listenerCache.set(garden, cached);
          }
          return cached;
        },
        repositoryOf: (garden) => {
          if (!canCacheGardenSettings)
            return repositoryOf(garden, settings.one(garden, REPOSITORY));
          let cached = repoCache.get(garden);
          if (cached === undefined) {
            cached = repositoryOf(garden, settings.one(garden, REPOSITORY));
            repoCache.set(garden, cached);
          }
          return cached;
        },
      },
      own,
    );
  };
  let mcpSettingsChanged = true;
  const atUpgrade = stampOf(world.clock.now());
  if (retireOrders(writer.doc(), atUpgrade).size) {
    try {
      await writer.commit((doc) => retireOrders(doc, atUpgrade));
    } catch (error) {
      return {
        kind: "refused",
        why: "Could not retire old model settings: " + thrownWords(error),
      };
    }
  }
  const settingsOpening = await settingsOn({
    writer,
    declarations: () => declarations,
    above: (garden) => showing.grownAbove(garden),
    root: roster.root,
    secrets,
    thisMachine: [
      MACHINES_LINKED,
      APPEARANCE,
      MCP_PROXY_SERVERS,
      OFF_IN_PROGRAMS,
      PROJECTS_ANSWERED,
      CODE_OWN,
      PHONE_ON,
      PHONE_RELAY,
      PHONE_RELAY_HERE,
      ...SETTINGS.map(({ id }) => SettingId.spelled(id)),
      ...OVERLAY_HERE,
    ],
    chosenElsewhere:
      here.kind === "linked"
        ? new Map([
            [
              CODE_OWN,
              `your folder is named on the machine you sit at, and handed to ${here.machine}: ask a Tendy there, such as Home's, to propose it`,
            ],
          ])
        : new Map(),
    gardenAlone: [ROLE_LISTENERS],
    onlyShrink: ANSWERED_BY_THE_PERSON,
    inUse: () =>
      new Set(toolkitsInUse(registry(), held, roster.roster().entries)),
    hosts: (garden) => roster.known(garden),
    satAt,
    sitsHere: here.kind === "dialing",
    far: (garden) => farListings.settings(garden),
    farSafety: (garden) => farListings.safety(garden),
    safety: (garden) => gatingIn.safety(garden),
    touched: (ids) => {
      mcpSettingsChanged = true;
      changes.touch();
      catalogued?.heard();
      if (
        ids?.some(
          (id) =>
            id === PROGRAMS ||
            id === REVIEWER_CHOICE ||
            id.startsWith("models."),
        )
      )
        checkLiveProviders();
    },
    report,
  });
  if (settingsOpening.kind === "refused")
    return { kind: "refused", why: settingsOpening.why };
  const settings = settingsOpening.settings;
  const queueSetting = SettingId.spelled(QUEUE);
  const queues = (): boolean => valueOf(settings.here(queueSetting)) === true;
  const resourcePool =
    composition.resourcePool && sayWhenFull(composition.resourcePool, queues);
  const mostAtOnce = (kind: "agents" | "commands") => {
    const id = SettingId.spelled(limitId(kind, "maxRunning"));
    return () => {
      const read = decodeWith(wholeNumber, valueOf(settings.here(id)));
      if (read.kind === "refused") throw new Error(read.why);
      return read.value;
    };
  };
  const turnsPort = resourcePool?.(AGENT_TURNS);
  if (turnsPort) {
    const line = automaticTurns({
      clock: world.clock,
      client: turnsPort,
      enabled: queues,
      most: mostAtOnce("agents"),
      talk: talks.of,
      report,
    });
    agents = line;
    ownTask(
      runtime.scope("serve"),
      "waiting for automatic turns",
      report,
      line.follow,
    );
  }
  const lookingFor = (tendy: TendyId): Looking => {
    const standing = showing.gardenOf(tendy);
    if (standing.kind === "off") return { kind: "stopped", garden: tendy };
    return listenerSwitchOf(settings.taken(standing.garden, LISTENERS)) === "on"
      ? { kind: "looks" }
      : { kind: "stopped", garden: standing.garden };
  };
  const listenerSwitchFor = (tendy: TendyId): ListenerSwitch =>
    lookingFor(tendy).kind === "looks" ? "on" : "off";
  const startsByItself = async (tendy: TendyId): Promise<boolean> =>
    !roster.sleepsUnprovided(tendy) && (await talks.wordsWaiting(tendy));
  const paced = pacing({
    sleepers: () => roster.sleepers(),
    cut: () => new Set(roster.cut().map((one) => one.tendy)),
    atOnce: atOnceNow,
    talk: (tendy) => talks.of(tendy),
    live: (tendy) => ran.live(tendy) !== null,
    heldByProgram: (tendy) => asking?.waiting(tendy)?.program === true,
    wordsWaiting: startsByItself,
    wake: async (tendy) =>
      projects.waitsFor(tendy) === null &&
      (await roster.wake(tendy)).kind === "awake"
        ? "awake"
        : "asleep",
    report,
  });
  pacer = paced;
  const layouts = boards({
    writer,
    world,
    root: roster.root,
    place: placeOf,
    catalogue: () =>
      catalogueOf(
        registry(),
        toolkitsInUse(registry(), held, roster.roster().entries),
      ),
    touched: changes.touch,
    forget: forgotten,
    drawnIn,
    proposed: (tendies) => tendies.forEach(proposals.later),
  });
  const describe: Descriptions["write"] = (tendy, asked, writtenBy) =>
    keptMedia.describing(asked, (kept) =>
      describing.write(tendy, kept, writtenBy),
    );
  const erasing = eraser({
    describe,
    boards: layouts,
    draws: drawing,
    roster: roster.roster,
    note: talks.note,
  });
  const placing = placer({ boards: layouts, described: describing.read });
  const commenting = comments({
    world,
    writer,
    place: placeOf,
    pages: () => drawing.pages(),
    regionName: drawing.regionName,
    regions: drawing.regions,
    asked: (ask) => (asking === null ? null : asking.kept(ask)),
    mail: (from, to, body, key, about) =>
      letters.send(from, to, body, key, about),
    touched: changes.touch,
    report,
    seen: (tendy, name) => factWords(noting.about(tendy, name)),
  });
  const lookup = rosterLookup(
    showing.roster,
    (ref) => roster.ended(ref) || farListings.endedNamed(ref),
    changes,
    report,
    life.signal,
  );
  lookup.watch(held.beginRoster, life.signal);
  const letters = mail({
    world,
    lookup,
    roles: {
      roles: () =>
        registry()
          .roles()
          .map((info) => info.id),
    },
    conversations: fencedTalks,
    wake: roster.wake,
    waitsToBegin: roster.waitsToBegin,
    asked: async (by, letter) =>
      outcomeIn(await asked("mail.deliver", letter, by)),
    under: `${under}/mail`,
    machine,
    life: life.signal,
    report,
  });
  runtime.scope("writes").own(async () => {
    await letters.drain();
    await talks.drain();
  });
  const agreed = movesOn({
    world,
    roster: showing.roster,
    tendies: roster,
    settings,
    safety: gating.safety,
    book: movesBook,
    letters,
    asking: () => asking,
    lookup,
    report,
    life: life.signal,
  });
  const toldByTend = (tendy: TendyId, words: string): Promise<Answer> =>
    letters.send(TEND_HAND, tendy, words, null, ABOUT_NOTHING);
  const followers = settingsFollowers({
    writer,
    turns: talks.events,
    tell: toldByTend,
    named: (tendy) => tendyNamed(tendy),
    keeps: (tendy) => roster.keptHere(tendy).kind !== "none",
    home: roster.root,
    waits: (tendy) =>
      asking
        ?.open()
        .some(
          (ask) =>
            ask.from === tendy &&
            ask.wants.kind !== "look" &&
            raisedInName(ask.askedBy) === null,
        ) ?? false,
    report,
  });
  const tell = async (
    tendy: TendyId,
    words: string,
    key: string | null,
  ): Promise<void> => {
    const told = await letters.send(
      TEND_HAND,
      tendy,
      words,
      key,
      ABOUT_NOTHING,
    );
    if (told.kind === "refused") throw new Error(told.refusal.why);
  };
  const inform = async (tendy: TendyId, words: string): Promise<void> => {
    const told = await letters.fyi(TEND_HAND, tendy, words, null);
    if (told.kind === "refused") throw new Error(told.refusal.why);
  };
  const readAtLaunch = launchedWith({
    files: world.files,
    under: `${under}/launched-with`,
    released: releasedRead(released),
    tell: inform,
  });
  const heardAgain = (tendy: TendyId, how: Heard): void => {
    const entry = getTendy(roster.roster(), tendy);
    if (entry === null) return;
    ownTask(
      runtime.scope("runs"),
      `telling ${entry.name} what changed in what it read when it started`,
      report,
      async () => {
        const programTools = programToolsFor(
          registry(),
          roster.roster(),
          tendy,
        );
        const readOf = (holding: Held) =>
          guidanceHeld(
            holding,
            programTools,
            wordsHeld(holding.tools.map((one) => one.call)),
          );
        const shipped = loaded.code.shipped();
        await readAtLaunch.heard(
          tendy,
          entry.role,
          {
            held: readOf(held.holds(entry)),
            shipped: () =>
              shipped.role(entry.role) === null
                ? null
                : readOf(roleHeld(shipped, entry.role)),
          },
          how,
        );
      },
    );
  };
  const tendyNamed = (tendy: TendyId): string =>
    getTendy(showing.roster(), tendy)?.name ??
    farListings.ended(tendy)?.name ??
    roster.archived().find((one) => one.id === tendy)?.name ??
    "a Tendy no longer listed";
  const ownedTree = (owner: TendyId): Owned | null => {
    if (roster.fate(owner) !== "live") return null;
    const garden = standing(owner);
    return {
      name: tendyNamed(owner),
      head: garden,
      working: roster.executing(owner),
      rebuildable: rebuildableOf(
        valueOf(settings.read(garden, REBUILDABLE_FOLDERS)),
        valueOf(settings.read(garden, REBUILDABLE_FREE_UNDER)),
      ),
    };
  };
  ownTask(runtime.scope("runs"), "sweeping worktrees", report, (signal) =>
    sweepEvery(
      trees,
      roster.fate,
      world.clock,
      report,
      diagnostics.log,
      unowned.found,
      (clearing) =>
        clearWhenLow(
          {
            kept: trees,
            repo,
            files: world.files,
            owned: ownedTree,
            inform,
            report,
          },
          clearing,
        ),
      signal,
    ),
  );
  const snoozing = snoozesOn({
    clock: world.clock,
    ids: world.ids,
    writer,
    roster,
    joined: showing.roster,
    named: tendyNamed,
    hasEnded: (tendy) =>
      roster.endedBy(tendy) !== null || farListings.ended(tendy) !== null,
    safetyMoves: (from, to) =>
      from === to || roster.endedBy(from) !== null
        ? null
        : safetyMoved(gating.safety(from), gating.safety(to)),
    asks: () => asking?.open() ?? [],
    show: (tendy, look) =>
      asking === null
        ? Promise.resolve(refused("unreachable", "the asks are not open yet"))
        : asking.showAs(tendy, look, "reminder"),
    grownAbove: showing.grownAbove,
    zone: personZone,
    role: () => {
      const home = roster.root();
      return snoozeRoleOf(
        home === null ? null : settings.read(home, SNOOZE_ROLE),
      );
    },
    fyi: (to, body) => letters.fyi(TEND_HAND, to, body, null),
    mail: toldByTend,
    own: (what, work) => ownTask(runtime.scope("runs"), what, report, work),
    proposed: (tendy) => proposals.later(tendy),
    woke: (tendy) => {
      finishedLater?.woke(tendy);
      if (routed?.held(tendy)) routed.reconsider(tendy);
    },
    report,
  });
  const wrote = wroteFromHere(
    writer,
    (tendy) =>
      roster.known(tendy) ||
      getTendy(lookup.now(), tendy) !== null ||
      farListings.archived().some((one) => one.id === tendy),
    report,
  );
  const apps = openAllowedApps({ lookup, settings });
  lookup.watch(() => {
    void apps
      .giveBack()
      .catch((error: unknown) =>
        report(
          "the apps allowed to an ended garden were not given back",
          error,
        ),
      );
  }, life.signal);
  const nativeMcps = programMcps({
    world,
    machine,
    adapters,
    settings,
    programs: listedHere,
    servers: mcpProxyServersHere,
  });
  lookup.watch((current) => {
    nativeMcps.observed(current, mcpSettingsChanged);
    mcpSettingsChanged = false;
    projects.observed(current);
  }, life.signal);
  const proposals = openProposals({
    sources: [
      namesProposed(roster),
      snoozing.proposals,
      (tendy) => changing.choices(tendy),
      regionsProposed(layouts, () => roster.roster().entries, writer.doc),
    ],
    asks: () => asking,
    tendies: heldIds,
    tell: (tendy, words) => tell(tendy, words, null),
    clock: world.clock,
    report,
  });
  const deletions = deletionCards({
    roster,
    named: tendyNamed,
    asks: () => asking,
    clock: world.clock,
    report,
  });
  const waits = openWaits({
    writer,
    clock: world.clock,
    ids: world.ids,
    link: machines.link,
    started: (on) => farListings.startOn(on) === "started",
    named: tendyNamed,
    tell,
    touched: changes.touch,
    report,
  });
  const refusedHeld: InName = {
    answering: async (ask, chose) =>
      takenOf(
        await refusals.answering(
          ask,
          chose.flatMap((one) => one.labels),
        ),
      ),
    clearing: (ask) => {
      refusals.cleared(ask);
      schedule?.readShown(REFUSED);
    },
    ended: () => {},
  };
  const porter = porting({
    world,
    writer,
    under,
    sdk,
    reach: () => gitReach(world.env),
    folder: () => (here.kind === "dialing" ? (named()[0] ?? null) : null),
    home: () =>
      here.kind === "dialing" && roster.homeOn() === machine
        ? roster.root()
        : null,
    nameTaken: (name) => roster.nameTaken(name),
    start: (start) => roster.start(start, PERSON, null),
    resultOf: (tendy) => roster.resultOf(tendy),
    hasEnded: (tendy) => roster.endedBy(tendy) !== null,
    limit: (tendy) => roster.limitReach(tendy),
    end: (tendy, home, why) =>
      roster.end(tendy, { kind: "tendy", tendy: home }, why),
    asks: () => asking,
    say: (tendy, words, id) =>
      roster.say(
        { tendy, words, id, goes: "after", files: [], pointed: [] },
        [],
        "here",
      ),
    report,
  });
  const personal = personalRefusals({
    world,
    writer,
    code: loaded.code,
    home: () =>
      here.kind === "dialing" && roster.homeOn() === machine
        ? roster.root()
        : null,
    folder: () => (here.kind === "dialing" ? (named()[0] ?? null) : null),
    say: (input) => roster.say(input, [], "here"),
  });
  const typedSecrets = secretHandles(world);
  runtime.scope("serve").own(() => typedSecrets.stop());
  const budget = budgetQuestions({
    world,
    asks: () => asking,
    scope: runtime.scope("runs"),
    report,
    nameOf: tendyNamed,
    automatic: (tendy) =>
      valueOf(settings.read(standing(tendy), AUTO_RESUME_SETTING.id)) === true,
  });
  const asks = await openAsks({
    machine,
    world,
    writer,
    lookup,
    mail: (from, to, body, key, about) =>
      letters.send(from, to, body, key, about),
    fyi: (garden, words) => letters.fyi(TEND_HAND, garden, words, null),
    hold: (tendy, garden, id, words) =>
      typedSecrets.hold({ tendy, garden, id }, words),
    signIn: async (at, words, ask) => {
      const exchanged = await askedSigning.given(at, words, ask);
      return exchanged.kind === "ended"
        ? { kind: "told", words: exchanged.words }
        : exchanged;
    },
    signInEnded: (key, otherCards) => askedSigning.ended(key, otherCards),
    picked: (tendy, picks, at) => talks.picked(tendy, picks, at),
    resume: (tendy) => roster.resume(tendy, PERSON),
    holdsPage: (tendy, region) => drawing.holdsPage(tendy, region),
    pageWords: (tendy, region) => drawing.pageWords(tendy, region),
    program: (tendy, asked, answer) => talks.answer(tendy, asked, answer),
    programAsks,
    wakes: (tendy) => snoozing.wakes(tendy),
    touched: changes.touch,
    pick: (tendy, toolkit, call, words) =>
      running.pickOffered(tendy, toolkit, call, null, words),
    hasLeft: (tendy, on) =>
      lookup.ended(tendy) ||
      on === machine ||
      !machines.reaches().includes(on as MachineId) ||
      farListings.lacks(on as MachineId, tendy),
    gone: (toolkit, call) => running.run(toolkit, call.tool, call.input, null),
    inName: {
      proposal: proposals,
      safety: refusedHeld,
      reminder: nativeMcps.reminders(
        personal.reminders(
          porter.reminders(
            budget.reminders(
              deletions.reminders(projects.reminders(refusedHeld)),
            ),
          ),
        ),
      ),
    },
    overdue: (ask) => {
      if (ask.askedBy !== "proposal") return;
      void changing
        .late(ask.from)
        .catch((error: unknown) =>
          report(`the proposal of ${ask.from} was not told as waiting`, error),
        );
    },
    report,
    life: life.signal,
  });
  asking = asks;
  budget.closeStale(asks);
  if (brought !== null)
    ownTask(
      runtime.scope("runs"),
      "telling what Tend added to your toolkit folder",
      report,
      async () => {
        await settle(
          world,
          brought,
          () => gitReach(world.env),
          (words) =>
            diagnostics.log({
              kind: "start",
              reason: "brought your toolkit folder up to the SDK",
              subject: brought.folder,
              words,
            }),
          (told) => porter.told(told),
        );
      },
    );
  homeGate = homeWritesGate(roster, machine);
  const copy = homeCopy({
    machine,
    roster,
    entries: () => [...roster.roster().entries, ...farEntries()],
    writer,
    asks: () => asking,
    files: world.files,
    clock: world.clock,
    conversations: `${under}/conversations`,
    pages: `${under}/pages`,
    state,
    drain: async (id) => {
      await talks.draft(id);
    },
    secrets: () => settings.secretsGiven(),
  });
  await copy.read();
  const moves = homeMoves({
    writer: own,
    machine,
    roster,
    copy,
    asks: () => asking,
    listed: farListings.readAfter,
    files: world.files,
    conversations: `${under}/conversations`,
    pages: `${under}/pages`,
    holdingPages: keptPages.holding,
    link: machines.link,
    linked: machines.reaches,
    secrets: () => settings.secretsGiven(),
    ids: world.ids,
    clock: world.clock,
    report,
  });
  const paletteRuns = openPaletteRuns(writer, world.clock);
  const following = routing({
    budget: budget.ask,
    sleeping: roster.sleepsUnprovided,
    held: (tendy, held) => roster.heldForProvider(tendy, held),
    ...modelIssues({
      asks,
      machine,
      ids: world.ids,
      scope: runtime.scope("runs"),
      report,
      nameOf: tendyNamed,
      helperOf: (tendy) => {
        const entries = showing.roster();
        return showing.grownAbove(tendy).find((id) => {
          const entry = getTendy(entries, id);
          return (
            entry !== null &&
            held.holds(entry).tools.some((t) => t.call === "tendy.pick")
          );
        });
      },
      tell,
    }),
    world,
    models: choices,
    turns: talks.events,
    runs: ran,
    conversations: talks,
    roleOf: (tendy) =>
      roster.roster().entries.find((entry) => entry.id === tendy)?.role ?? null,
    nothingFollows: (tendy) => finishedLater?.nothingFollows(tendy),
    touched: changes.touch,
    report,
    names: routeNames,
  });
  routed = following;
  const finished = finishing({
    turns: talks.events,
    roster: () => ({ entries: [...roster.roster().entries, ...farEntries()] }),
    rests: roster.rests,
    kept: (tendy) => roster.finishing(tendy),
    keep: (tendy, kept) => roster.keepFinishing(tendy, kept),
    send: (to, words, key) =>
      letters.send(TEND_HAND, to, words, key, ABOUT_NOTHING),
    show: (tendy, look) => asks.showAs(tendy, look, "reminder"),
    owes: (entry) => resultsHeld(held.holds(entry)),
    own: (what, work) => ownTask(runtime.scope("runs"), what, report, work),
    clock: world.clock,
    report,
  });
  finishedLater = finished;
  lookup.watch(finished.observed, life.signal);
  const offers = idleOffers({
    machine,
    clock: world.clock,
    data: joinedData,
    goesOn: async (tendy) => {
      const edge = talks.edge(tendy)?.edge;
      return (
        edge === "stopped" ||
        edge === "opened" ||
        (await talks.keepsWords(tendy)) ||
        (await letters.keeps(tendy))
      );
    },
    offered: () => idleOffersIn(writer.doc()),
    keep: async (offered) => {
      await writer.commit(() => idleOffersChange(offered));
    },
    send: (to, words, key) =>
      letters.send(TEND_HAND, to, words, key, ABOUT_NOTHING),
    own: (what, work) => ownTask(runtime.scope("runs"), what, report, work),
    report,
  });
  writer.watch(offers.observed, life.signal);
  lookup.watch(offers.observed, life.signal);
  life.signal.addEventListener("abort", offers.close, { once: true });
  const agentIdle = SettingId.spelled(limitId("agents", "idleLimit"));
  const releaser = releasing({
    world,
    turns: talks.events,
    live: (tendy) => ran.live(tendy) !== null,
    underMemoryPressure: () => {
      if (!queues()) return false;
      const free = world.gauges.memoryFreeBytes();
      return free !== null && free < FULL.memoryFreeMb * 2 ** 20;
    },
    minutesOf: () => releaseMinutes(valueOf(settings.here(agentIdle))),
    release: (tendy) => roster.release(tendy),
    report,
  });
  followed = Promise.all([
    following
      .follow(unrouting.signal)
      .catch((error: unknown) => report("routing Tendies", error)),
    releaser
      .follow(unrouting.signal)
      .catch((error: unknown) => report("releasing idle Tendies", error)),
    finished
      .follow(unrouting.signal)
      .catch((error: unknown) =>
        report("telling starters how the Tendies they started finished", error),
      ),
    followers
      .follow(unrouting.signal)
      .catch((error: unknown) =>
        report("telling who asked for a setting what became of it", error),
      ),
    roster
      .follow(unrouting.signal)
      .catch((error: unknown) => report("keeping Tendies' records", error)),
  ]).then(() => undefined);
  const running = callRuntime({
    resourcePool:
      agents && resourcePool
        ? agents.withInventory(resourcePool)
        : resourcePool,
    world,
    folders: `${under}/toolkits`,
    machine,
    build: buildId,
    builtFrom,
    registry,
    lookup,
    admit: admission(showing.roster, () => held),
    turns: talks.events,
    betweenTurns: roster.betweenTurns,
    programAdmission: (tendy) => {
      const ownerless = talks.of(tendy) === null;
      const eligible = () =>
        ran.launching(tendy) === null &&
        (!ownerless || ran.live(tendy) === null);
      if (!eligible()) return () => false;
      const permitted = talks.programAdmission(tendy);
      return () => eligible() && permitted();
    },
    safety: (garden) => gating.safety(garden),
    refusing: (refused) => {
      schedule?.readShown(REFUSED);
      return refusals.refused(refused);
    },
    heard: (heard) => {
      refusals.heard(heard);
      if (heard.kind === "spoke")
        void asks
          .wroteTo(heard.tendy)
          .catch((error: unknown) =>
            report(
              `clearing the looks on ${heard.tendy}, whom the person wrote to`,
              error,
            ),
          );
    },
    writer,
    worktree: worktreeActs(lookup, repo, check),
    fetched: (garden) =>
      fetchedIn(worksOf(garden), standsOn(garden), machine, fetches),
    folderOf: (entry) => workIn(entry.id, entry.worktree),
    report,
    holding: held,
    start: (by, begun, helping, pressed, claim, fork) =>
      roster.startWith(begun, by, helping, pressed, claim, fork),
    homeUnheard: (garden) => gating.started(garden),
    startIn: async (by, made, input, signal) =>
      linkWaited(
        outcomeIn(
          await askedAs(
            "tendies.start",
            input,
            callerOf(by, made, null, "here"),
            signal,
          ),
        ),
      ),
    fork: async (starter, parent, role, name, brief) =>
      gating.started(parent) ??
      roster.startForked(
        {
          name,
          role,
          parent,
          brief,
          machine,
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "starter",
          reach: "all",
        },
        starter,
      ),
    draft: async (by, parent, role, name, cards) =>
      keptMedia.cards(
        cards,
        (kept) =>
          roster.startDraft(
            { name, role, parent },
            by,
            describing.opening(kept),
          ),
        (answer) => answer,
      ),
    begin: async (by, made, tendy, brief, signal) =>
      linkWaited(
        outcomeIn(
          await askedAs(
            "tendies.begin",
            { tendy, brief },
            callerOf(by, made, null, "here"),
            signal,
          ),
        ),
      ),
    draftCard: async (by, made, tendy, card, signal) =>
      linkWaited(
        outcomeIn(
          await askedAs(
            "tendies.card",
            { tendy, ...card },
            callerOf(by, made, null, "here"),
            signal,
          ),
        ),
      ),
    sendCards: async (by, to, names, words, signal) => {
      const lifted = describing.lift(by, names);
      if (lifted.kind === "refused") return lifted.answer;
      const sender: Hand = { kind: "tendy", tendy: by };
      return linkWaited(
        outcomeIn(
          await askedAs(
            "tendies.takeCards",
            { to, words, cards: lifted.cards },
            callerOf(sender, ASKED, null, "here"),
            signal,
          ),
        ),
      );
    },
    end: async (by, tendy, why) =>
      linkWaited(outcomeIn(await asked("tendies.end", { tendy, why }, by))),
    moveReading: (tendy, at, signal) => roster.moveReading(tendy, at, signal),
    readingOf: (tendy) => roster.readingOf(tendy),
    takeRole: (tendy, role, by, madeBy) =>
      roster.takeRole({ tendy, role }, by, madeBy),
    startable: () => roster.startable(),
    opensRole: (tendy) => roster.opensRole(tendy),
    leaveResult: async (tendy, outcome, words) => {
      const left = await roster.leaveResult(tendy, outcome, words);
      if (left.kind === "done") {
        finished.resulted(tendy);
        porter.resulted();
      }
      return left;
    },
    proposeName: (tendy, name) => roster.proposeName(tendy, name),
    stand: async (tendy, line) => roster.stand(tendy, line),
    compactItself: (tendy, keep) => roster.compactItself(tendy, keep),
    rename: (by, tendy, name) => roster.rename({ tendy, name }, by),
    repositories: (garden) =>
      withHeld((held) => doneAll(repositoriesAnswer(held, worksOf(garden)))),
    chooseRepository: (garden, repository) =>
      chooseRepositoryFor(garden, repository),
    archived: () => roster.archivedEntries(),
    above: (tendy, at) => roster.above(tendy, at),
    endedBy: (tendy) => roster.endedBy(tendy),
    fate: (tendy) => roster.fate(tendy),
    waitForResult: finished.waitForResult,
    resultOf: async (tendy) => {
      const listed =
        showing.host(tendy).kind === "away"
          ? farListings.tendies().find((one) => one.id === tendy)
          : undefined;
      if (listed === undefined) return roster.resultOf(tendy);
      return listed.result === null
        ? done("none", `${listed.name} has left no result`)
        : done("result", listed.result as unknown as Json);
    },
    setting: (garden, id) => settings.secret(id) ?? settings.read(garden, id),
    chosen: chosenAt(settings, showing.roster),
    items: (garden, id) => settings.items(garden, id),
    mail: async (from, to, body, code) => {
      const sent = await letters.send(
        from,
        to,
        body,
        null,
        toldBy(code, "mail"),
      );
      if (from.kind === "tendy" && sent.kind !== "refused")
        await followers.answered(from.tendy, to);
      return sent;
    },
    assign: async (from, to, words, about) => {
      const assigning =
        about === null
          ? null
          : {
              toolkit: about.toolkit,
              key: about.key,
              generation: about.generation,
              words,
            };
      if (assigning !== null && finished.again(to, assigning))
        return done("held", {
          to,
          key: assigning.key,
          generation: assigning.generation,
        });
      if (assigning !== null && about !== null && about.quiet) {
        if (getTendy(roster.roster(), to) === null)
          return refused("invalid", `no Tendy ${to} is on the roster`);
        finished.assigned(to, from, assigning);
        return done("assigned", {
          to,
          key: assigning.key,
          generation: assigning.generation,
        });
      }
      const sent = await letters.send(from, to, words, null, ABOUT_NOTHING);
      if (sent.kind !== "refused") finished.assigned(to, from, assigning);
      return sent;
    },
    settled: async (_from, to, obligation) => {
      finished.settled(to, obligation);
      return done("settled", { to, key: obligation.key });
    },
    promised: (to, promise) => {
      const entry = getTendy(roster.roster(), to);
      if (entry === null)
        return refused("invalid", `no Tendy ${to} is on the roster`);
      if (roster.promiseHeld(entry, promise.toolkit) !== "held")
        return refused(
          "denied",
          `${entry.name} does not hold ${promise.toolkit}, so ${promise.toolkit} promises it nothing`,
        );
      finished.promised(to, promise);
      return done("promised", { to, key: promise.key });
    },
    unpromised: (to, of, how) => finished.unpromised(to, of, how),
    fyi: (from, to, body, code) => letters.fyi(from, to, body, code),
    unfyi: (by, to, id) => letters.unfyi(by, to, id),
    told: async (tendy) => {
      const telling = toldIn(
        outcomeIn(await asked("tendies.told", { tendy }, TEND_HAND)),
      );
      return roster.known(tendy)
        ? telling
        : believed(standsOn(tendy) as MachineId, telling);
    },
    ask: (by, ask) => keptMedia.asking(ask, (kept) => asks.raise(by, kept)),
    revise: (by, revision) =>
      keptMedia.asking(revision, (kept) => asks.revise(by, kept)),
    show: async (by, look) => {
      if (by.kind === "tendy" && look.key === SAVE_REVIEW) {
        const invalid = await checkExplanation(drafts, by.tendy, look.context);
        if (invalid) return invalid;
      }
      return asks.show(by, look);
    },
    withdraw: (by, ask, why) => asks.withdraw(by, ask, why),
    askedBy: (ask) => asks.belongsTo(ask),
    close: (by, ask, why, answeredElsewhere) =>
      asks.close(by, ask, why, answeredElsewhere),
    draw: (tendy, region, view, made) =>
      drawing.draw(tendy, region, view, made),
    pressHeld: (tendy, sent, inputOf) => drawing.press(tendy, sent, inputOf),
    pageTell: async (tendy, region, words) => {
      const told = drawing.told(tendy, region);
      return told.kind === "refused"
        ? told.answer
        : letters.send(TEND_HAND, tendy, words, null, {
            kind: "page",
            page: told.page,
            region,
          });
    },
    keepPressed: (tendy, pressed) => roster.keepPressed(tendy, pressed),
    say: async (to, words, pressed) =>
      roster.known(to)
        ? roster.sayPressed(
            to,
            words,
            SayId.spelled(`press-${world.ids.mint()}`),
            pressed,
          )
        : refused("unreachable", pressElsewhereWords(to)),
    page: async (tendy, region, page, body, made) => {
      if (body.kind !== "file")
        return drawing.page(tendy, region, page, body, made);
      const drawn = await keptPages.drawFrom(
        await workIn(tendy, getTendy(roster.roster(), tendy)?.worktree ?? null),
        body,
        (kept) => drawing.page(tendy, region, page, kept, made),
        drawing.files,
      );
      if (drawn.kind === "refused") return refused("invalid", drawn.why);
      return drawn.answer.kind === "done"
        ? pagedFromFile(page, region, drawn.outside)
        : drawn.answer;
    },
    propose: async (tendy, edit) =>
      answerOf(
        await layouts.propose({ kind: "tendy", tendy }, edit, {
          kind: "tendy",
          tendy,
        }),
      ),
    describe,
    exportBoard: (by, format, scope, signal) =>
      exportBoard(
        world,
        exportsFolder,
        joinedData(),
        drawing.pageIn,
        keptPages.html,
        () => resources.kinds(by),
        by,
        format,
        scope,
        signal,
      ),
    erase: erasing,
    place: placing,
    described: describing.read,
    noteFacts: (tendy) => noting.facts(tendy),
    board: (tendy) => layouts.read(tendy),
    sources: () =>
      publishedSources(
        toolkitsInUse(registry(), held, roster.roster().entries).flatMap(
          (id) => registry().toolkit(id) ?? [],
        ),
      ),
    code: async (caller) => {
      const entry =
        caller.kind === "tendy"
          ? getTendy(roster.roster(), caller.who.tendy)
          : null;
      const active =
        entry === null
          ? {}
          : {
              active: {
                garden: caller.garden,
                role: entry.role,
                safety: gating.safety(caller.garden),
                listenerSwitch: listenerSwitchFor(entry.id),
                toolkits: heldShown(
                  registry(),
                  held.holds(entry),
                  [],
                  lookingFor(entry.id),
                ).toolkits,
                listeners:
                  schedule
                    ?.ran(entry.id)
                    .filter((one) => one.of.kind !== "written") ?? [],
              },
            };
      if (here.kind !== "linked")
        return { sdk, ...active, yours: await yoursHere() };
      const handed = await handedAt(world.files, here.own);
      return {
        sdk,
        ...active,
        ...(handed.kind === "handed" ? { copy: handed.at } : {}),
        yours: handedYours(
          handed,
          code,
          loaded.code.state(),
          await pluginsIn(handedFolders(handed)),
        ),
      };
    },
    comments: commenting,
    held: diagnostics.held,
    listened: () => schedule?.changed(),
    stored: (toolkit, change) => schedule?.stored(toolkit, change),
    locked: (role, id) =>
      lockedListeners().some((l) => l.role === role && l.id === id),
    farVersion: farListings.version,
    listening: (tendy) => (schedule === null ? [] : schedule.written(tendy)),
    listenerSwitch: listenerSwitchFor,
    root: roster.root,
    onMachine: async (on, within, call, input, signal) =>
      ranIn(
        outcomeIn(
          await askedIn(
            "tools.run",
            { machine: on, within, call, input },
            TEND_HAND,
            signal,
          ),
        ),
      ),
    proxied: (toolkit, tool, input) =>
      redefined.real(proxying, toolkit, tool, input),
    give: async (tendy, path, label) => {
      const entry = getTendy(roster.roster(), tendy);
      return entry === null
        ? refused(
            { kind: "unknown", closest: [] },
            `no Tendy ${tendy} is kept on ${machine}, so it gives nothing from here`,
          )
        : given.give(tendy, entry.name, path, label);
    },
    raiseOn: (toolkit, owner, trouble, named) =>
      trouble.visual === undefined
        ? asks.raiseFor(toolkit, owner, trouble, named)
        : keptMedia.visual(trouble.visual, (visual) =>
            asks.raiseFor(toolkit, owner, { ...trouble, visual }, named),
          ),
    computer: {
      allowApp: apps.allow,
      freeKeyboard: overlayPage.letGo,
      overlayTendy: async (tendy, drawn) =>
        tendy === roster.root() ? overlayPage.draws(drawn) : null,
    },
    lastWrote: (tendy) => wrote.at(tendy),
    troubles: () => troubleGroups(),
    openAsks: () => asks.open(),
    linked: () => machines.entries(),
    troubleOpen: (toolkit) => asks.troubleOpen(toolkit),
  });
  const healthGroups = (): readonly LogGroup[] => [
    ...outageGroups(running.outages(), {
      garden: (garden) =>
        getTendy(roster.roster(), garden)?.name ?? "a garden no longer listed",
      program: reviewerProgram,
      machine: machineWords(machine),
    }),
    ...diagnostics.groups(),
  ];
  const troubleGroups = () => [
    ...reportedGroupsOf(healthGroups()),
    ...strayGroups(unowned.shown(), (tendy) => roster.nameOf(tendy)),
  ];
  calls = running;
  const presses: Words["presses"] = new Set();
  const wordsFor = (garden: TendyId): Words => ({
    presses,
    timers: world.clock,
    toolkits: () => {
      const members = gardenMembers(roster.roster(), garden);
      if (members.length === 0) return [];
      return toolkitsInUse(registry(), held, members).flatMap(
        (id) => registry().toolkit(id) ?? [],
      );
    },
    hand: (toolkit) => running.toolkitHand(garden, toolkit),
    report,
  });
  const lockedListeners = () => {
    const home = roster.root();
    return home === null
      ? []
      : lockedIn(valueOf(settings.read(home, ROLE_LISTENERS)));
  };
  const looking = listeners({
    locked: lockedListeners,
    farVersion: farListings.version,
    world,
    root: roster.root,
    registry,
    holding: held,
    lookup,
    hosts: (tendy) => roster.placedOf(tendy).kind === "live",
    moving: (tendy) => roster.homeStill(tendy) !== null,
    hands: { toolkit: running.toolkitHand, tendy: running.tendyHand },
    writer,
    report,
    tell: toldByTend,
    touched: changes.touch,
    held: diagnostics.held,
    isolate: isolate(world.processes, composition.isolate),
    listenerSwitch: listenerSwitchFor,
    shows: () =>
      withNoteSources(
        boardsShown(
          writer.doc(),
          roster.roster().entries.map((entry) => entry.id),
          (tendy) => roster.boardPlace(tendy),
          loadedCatalogue(registry().toolkits()),
        ),
        noting,
      ),
  });
  schedule = looking;
  const commandsInLine = openCommands({
    world,
    socket,
    client: resourcePool?.("resources"),
    holds: queues,
    mostAtOnce: mostAtOnce("commands"),
    running,
    programs: () => ran.programs(),
    living: (owner) => {
      const entry = getTendy(roster.roster(), owner as TendyId);
      return entry?.machine === machine ? entry.id : null;
    },
    promised: () =>
      roster
        .roster()
        .entries.filter((entry) => entry.machine === machine)
        .map((entry) => {
          const part = roster.finishing(entry.id);
          return {
            tendy: entry.id,
            promised: part === "none" ? [] : part.promised,
          };
        }),
    report,
  });
  commandReady = commandsInLine.called;
  ownTask(
    runtime.scope("serve"),
    "taking a stopped Tendy out of the line",
    report,
    async (signal) => {
      for await (const { tendy, event } of talks.events.subscribe(signal))
        if (event.kind === "stopped" && event.by.kind === "person")
          await commandsInLine.stopped(tendy);
    },
  );
  const resources = openResources({
    world,
    under,
    toolkits: () => registry().toolkits(),
    hand: running.toolkitHand,
    inputOf: running.inputOf,
    press: running.pressHeld,
    report,
  });
  loaded.code.watch(() => looking.reload(), loading.signal);
  loaded.code.watch(() => machines.codeReloaded(), loading.signal);
  loaded.code.watch(
    () =>
      void roster
        .reloaded()
        .catch((error: unknown) =>
          report(
            "holding each live run to its role's answer after the code was loaded again",
            error,
          ),
        ),
    loading.signal,
  );
  loaded.code.watch(
    () =>
      ran
        .all()
        .filter((run) => run.ended === null)
        .forEach((run) => heardAgain(run.tendy, { kind: "reloaded" })),
    loading.signal,
  );
  loaded.code.watchLoads((load) => {
    personal.loaded(load);
    changes.touch();
  }, loading.signal);

  const gardenChecks = {
    settings,
    registry,
    root: roster.root,
  };
  const writeSetting = gardenWrite(gardenChecks);
  let firstSafety: { readonly home: TendyId; readonly was: Json } | null = null;
  const beginSafety = (home: TendyId) => {
    firstSafety = { home, was: chosenHere(writer.doc(), GATE_SAFETY) };
  };
  writer.watch((doc) => {
    if (
      firstSafety !== null &&
      (!roster.known(firstSafety.home) ||
        chosenHere(doc, GATE_SAFETY) !== firstSafety.was)
    )
      firstSafety = null;
  }, life.signal);
  changing = settingsChanging({
    settings,
    gardenRefusal: gardenRefusal(gardenChecks),
    bans: bansFor,
    root: roster.root,
    hosting: (garden, about) =>
      hostingOf(about, garden, {
        machine,
        host: showing.host,
        link: machines.link,
      }),
    changeThere: async (input) =>
      linkWaited(outcomeIn(await asked("settings.change", input, PERSON))),
    above: (garden) => showing.grownAbove(garden),
    kept: (tendy) => roster.keptHere(tendy),
    named: (garden) => getTendy(showing.roster(), garden)?.name ?? garden,
    gardens: () => showing.roster().entries,
    offered: (garden) => {
      const hosting = hostingOf("settings.read", garden, {
        machine,
        host: showing.host,
        link: machines.link,
      });
      return hosting.kind === "away"
        ? (farListings.offered(hosting.machine) ?? {
            roles: [],
            toolkits: [],
            boards: [],
          })
        : offeredIn(registry());
    },
    writer,
    proposed: (tendy) => proposals.changed(tendy),
    followers,
    handles: typedSecrets,
    ask: (tendy, asking) => asks.raiseSecrets(tendy, asking),
    machine: String(machine),
    writeAllHere: (chosen, moved) => writeAllHere(chosen, moved),
    repositoryRefusal: (chooser, garden) =>
      chooserRefusal(showing.roster(), chooser, garden) ??
      choiceRefusal(
        getTendy(showing.roster(), garden)?.name ?? garden,
        worksOf(garden),
        garden === roster.root(),
      ),
    hereRefusal: (id, value) => hereRefusal(id, value),
    catalogs: async (garden) => {
      const machines = [
        ...new Set([
          machine,
          ...programsIn(garden).map((entry) => entry.machine),
        ]),
      ];
      return Promise.all(
        machines.map(async (on) =>
          offeredPrograms(
            on,
            await asked(
              "tendy.options",
              { of: { kind: "garden", garden, machine: on } },
              PERSON,
            ),
          ),
        ),
      );
    },
  });
  const heldHere = async (): Promise<HeldRepositories> => {
    const cloned = await repo.clones();
    if (cloned.kind !== "clones")
      return {
        kind: "refused",
        why: `the repositories this machine holds cannot be listed: ${faultWords(cloned)}`,
      };
    const gardens = [
      roster.root(),
      ...roster
        .roster()
        .entries.filter((entry) => entry.machine === machine)
        .map((entry) => entry.id),
    ].flatMap((one) => (one === null ? [] : [one]));
    const chosen = gardens
      .map(
        (garden) =>
          repositoryOf(garden, settings.one(garden, REPOSITORY)).repository,
      )
      .filter((one) => one !== "");
    return {
      kind: "held",
      held: [
        ...new Set([
          ...cloned.clones.map((one) => String(one.remote)),
          ...chosen,
        ]),
      ],
    };
  };
  const withHeld = async (
    work: (held: readonly string[]) => Answer | Promise<Answer>,
  ): Promise<Answer> => {
    const held = await heldHere();
    return held.kind === "held"
      ? work(held.held)
      : refused("unreachable", held.why);
  };
  const worksOf = (garden: TendyId): Works => {
    const seen = repositoryOf(garden, settings.one(garden, REPOSITORY));
    if (seen.repository === "") return { kind: "none" };
    return seen.from.kind === "chosen" && seen.from.at === garden
      ? { kind: "own", repository: seen.repository }
      : { kind: "above", repository: seen.repository };
  };
  const standsOn = (garden: TendyId): string => {
    const entry = getTendy(showing.roster(), garden);
    return entry === null ? machine : entry.machine;
  };
  const chooseHeld = async (
    garden: TendyId,
    repository: string,
    held: readonly string[],
  ): Promise<Answer> => {
    const unheld = heldRefusal(repository, held, HERE);
    if (unheld !== null) return refused("invalid", unheld);
    const written = await writeSetting(garden, REPOSITORY, [], repository);
    return written.kind === "done" ? done("chosen", repository) : written;
  };
  const heldOn = async (on: string, signal: AbortSignal): Promise<Answer> =>
    on === machine
      ? withHeld((held) => done("held", held))
      : linkWaited(
          outcomeIn(
            await askedIn(
              "machines.repositories",
              { machine: on },
              PERSON,
              signal,
            ),
          ),
        );
  const machinesListed = (signal: AbortSignal): Promise<Answer> =>
    machinesHeld(world.clock, machines.entries(), (on) => heldOn(on, signal));
  const chooseRepositoryFor = (
    garden: TendyId,
    repository: string,
  ): Promise<Answer> => {
    const entry = getTendy(showing.roster(), garden);
    const name = entry?.name ?? garden;
    if (entry !== null && entry.machine !== machine)
      return chooseThere(
        {
          timers: world.clock,
          works: worksOf(garden),
          heldOn: (on) => heldOn(on, unrouting.signal),
          write: async () =>
            linkWaited(
              outcomeIn(
                await asked(
                  "settings.write",
                  {
                    tendy: garden,
                    id: REPOSITORY,
                    path: [],
                    value: repository,
                  },
                  PERSON,
                ),
              ),
            ),
        },
        name,
        entry.machine,
        repository,
      );
    const chosenAlready = choiceRefusal(
      name,
      worksOf(garden),
      garden === roster.root(),
    );
    if (chosenAlready !== null)
      return Promise.resolve(refused("denied", chosenAlready));
    return withHeld((held) => chooseHeld(garden, repository, held));
  };
  const atHome = (
    write: (home: TendyId) => Promise<Answer>,
  ): Promise<Answer> => {
    const home = roster.root();
    return home === null
      ? Promise.resolve(
          refused(
            "unreachable",
            "this daemon holds no Home, where the person's decisions are kept",
          ),
        )
      : write(home);
  };
  const homeReached = (): boolean => {
    const on = roster.homeOn() as MachineId | null;
    const reached = on === null ? null : machines.link(on);
    return (
      on !== null &&
      reached !== null &&
      reached.state().kind === "connected" &&
      !waits.holds(on)
    );
  };
  const decidedAtHome = async (
    home: TendyId,
    decision: Json,
  ): Promise<Answer> => {
    if (!hostedHere(home) && !homeReached())
      return refused("unreachable", HOME_UNREACHED);
    const added = outcomeIn(
      await asked(
        "settings.add",
        { tendy: home, id: DECISIONS_SETTING, item: decision },
        PERSON,
      ),
    );
    return added.kind === "waits" ||
      (added.kind === "refused" && added.refusal.kind.kind === "machine")
      ? refused("unreachable", HOME_STOPPED)
      : added;
  };
  const refusals = refusalAsks({
    world,
    told: (call) => toolWordsIn(registry(), call),
    entry: (tendy) => lookup.get(tendy),
    raise: (tendy, trouble) => asks.raiseAs(tendy, trouble, "safety"),
    open: () => asks.open(),
    allowOnce: (check, by) => running.allowOnce(check, by),
    dismiss: (check, by) => running.dismiss(check, by),
    answerKept: (value, allows, by) => running.answerKept(value, allows, by),
    clear: (ask, how) => asks.cleared(ask, how),
    decided: decidedOf((garden, call, input) =>
      running.press(garden, call, input, null),
    ),
    keptOn: settings.alwaysAllowKeptOn,
    keep: (decision) =>
      settings.alwaysAllowKeptOn() === "home"
        ? atHome((home) => decidedAtHome(home, decision))
        : settings.add({ kind: "machine" }, DECISIONS_SETTING, decision),
    chose: choseIn(settings),
    report,
  });
  refusedValues(writer.doc().part(KEPT_COMMANDS)).forEach(refusals.heard);
  writer.watch(refusals.moved, life.signal);

  const proxyRefusal = (whole: Json): string | null => {
    const servers = mcpProxyServersRead(whole);
    if (servers === null) return null;
    const code = registry();
    const used = toolkitsInUse(code, held, roster.roster().entries);
    const why = mcpProxyServersRefusal(
      servers,
      used.flatMap((id) => code.toolkit(id) ?? []),
    );
    return why === null
      ? null
      : cannotTake(MCP_PROXY_SERVERS, MCP_PROXY_SERVERS_SETTING, why);
  };

  const linkedRefusal = (whole: Json): string | null => {
    const why =
      machines.refusal(whole) ??
      linkedTwiceRefusal(whole, valueOf(settings.here(MACHINES_LINKED)));
    if (why !== null) return why;
    const moving = roster.homeMoving();
    return moving !== null &&
      !(isRecord(whole) && Object.hasOwn(whole, moving.to))
      ? unlinkMovingWords(moving.to)
      : null;
  };

  const folderRefusal = async (path: string): Promise<string | null> => {
    const kind = await world.files.canonicalize(path).then(
      (real) => world.files.kind(real),
      () => ({ kind: "missing" }) as const,
    );
    return kind.kind === "folder"
      ? null
      : `${path} is not a folder on ${machine}`;
  };

  const hereRefusal = async (
    id: SettingId,
    whole: Json | null,
  ): Promise<string | null> => {
    if (whole === null) return null;
    if (id === CODE_OWN) {
      const [folder] = ownFoldersOf(whole);
      return folder === undefined ? null : folderRefusal(folder);
    }
    if (id === MACHINES_LINKED) return linkedRefusal(whole);
    return id === MCP_PROXY_SERVERS ? proxyRefusal(whole) : null;
  };

  const proxyFollowed = async (
    before: readonly McpProxyServer[],
  ): Promise<void> => {
    const kept = mcpProxyServersHere();
    const now = (one: McpProxyServer): McpProxyServer | null =>
      kept.find((server) => server.name === one.name) ?? null;
    const forgotten = before.filter((one) => {
      const after = now(one);
      return (
        after === null ||
        after.url !== one.url ||
        clientIdOf(after.signIn) !== clientIdOf(one.signIn)
      );
    });
    const moved = before.filter((one) => {
      const after = now(one);
      return (
        after !== null &&
        !forgotten.includes(one) &&
        !sameMcpProxySignIn(after.signIn, one.signIn)
      );
    });
    for (const server of forgotten) await proxying.forget(server.name);
    for (const server of moved) await proxying.signOut(server.name);
  };

  const hereFollowed = async (
    written: Answer,
    ids: readonly SettingId[],
    before: readonly McpProxyServer[],
  ): Promise<Answer> => {
    if (ids.includes(MCP_PROXY_SERVERS)) await proxyFollowed(before);
    if (ids.some((id) => OVERLAY_HERE.includes(id)))
      overlayPage.changed(
        ids.includes(OVERLAY_OUT_OF_CAPTURES) ? "captures" : "others",
      );
    if (ids.includes(OVERLAY_ON) && valueOf(settings.here(OVERLAY_ON)) !== "on")
      await overlay.listen(false);
    if (ids.includes(OVERLAY_WAKE_WORDS)) await overlay.rehear();
    const followed = ids.includes(MACHINES_LINKED)
      ? await machines.follow(valueOf(settings.here(MACHINES_LINKED)))
      : null;
    const undropped =
      ids.includes(OVERLAY_ALLOWED) || ids.includes(OVERLAY_EXCLUDED)
        ? await homeSaw.soon()
        : null;
    const left = [
      ...(followed?.kind === "refused" ? [followed.refusal.why] : []),
      ...(undropped === null ? [] : [undroppedWords(undropped)]),
    ];
    return doneLeaving(written, left.length === 0 ? null : left.join(" "));
  };

  const writeHere = async (
    id: SettingId,
    path: readonly string[],
    value: Json | null,
  ): Promise<Answer> => {
    if (id === GATE_SAFETY)
      return refused(
        "invalid",
        "Change Safety for this computer in Settings, where you confirm the change.",
      );
    const asked = writtenValue(settings.here(id), path, value);
    const why =
      id === MACHINES_LINKED || id === MCP_PROXY_SERVERS
        ? await hereRefusal(id, asked)
        : null;
    if (why !== null) return refused("invalid", why);
    const whole =
      id === MCP_PROXY_SERVERS && asked !== null
        ? mcpProxyServersRead(asked)
        : null;
    const before = mcpProxyServersHere();
    const clears =
      id !== MCP_PROXY_SERVERS ||
      whole === null ||
      (path.length === 0 && value === null);
    const written = await settings.write(
      { kind: "machine" },
      id,
      clears ? path : [],
      clears ? value : whole,
    );
    return written.kind === "done"
      ? hereFollowed(written, [id], before)
      : written;
  };

  const changeHere = async (
    input: InputOf<"settings.changeHere">,
    as: Caller,
  ): Promise<Answer> => {
    const { id, value, was } = input;
    if (id === GATE_SAFETY && !isFromHere(as))
      return refused(
        "denied",
        "Only the person at their computer or on a paired phone can change Safety.",
      );
    if (
      id === GATE_SAFETY &&
      value === "yolo" &&
      !typesGateWords(typedIn(input))
    )
      return refused(
        "invalid",
        `Letting every call through on this computer takes the person's typed words, "${GATE_WORDS}", so nothing was changed`,
      );
    const why =
      id === MACHINES_LINKED || id === MCP_PROXY_SERVERS
        ? await hereRefusal(id, writtenValue(settings.here(id), [], value))
        : null;
    if (why !== null) return refused("invalid", why);
    const whole =
      id === MCP_PROXY_SERVERS && value !== null
        ? mcpProxyServersRead(value)
        : value;
    const before = mcpProxyServersHere();
    const written = await settings.writeAll(
      { kind: "machine" },
      [{ id, value: whole, was }],
      movedSinceRead,
    );
    return written.kind === "done"
      ? hereFollowed(written, [id], before)
      : written;
  };

  const writeAllHere = async (
    chosen: readonly SettingChosen[],
    moved: Moved,
  ): Promise<Answer> => {
    const before = mcpProxyServersHere();
    const written = await settings.writeAll({ kind: "machine" }, chosen, moved);
    return written.kind === "done"
      ? hereFollowed(
          written,
          chosen.map((one) => one.id),
          before,
        )
      : written;
  };

  const accountsOf = (program: ProgramName): readonly PickAccount[] =>
    choices
      .connections()
      .flatMap(({ account }) =>
        account.program === program && account.credential.kind !== "own"
          ? [{ kind: account.credential.kind, name: account.credential.name }]
          : [],
      );
  const picksFor = (garden: TendyId): Pickable => {
    const listed = programsIn(garden);
    const shown = shownNamesOf(adapters, listed);
    return {
      entries: listed
        .filter((entry) => entry.machine === machine)
        .map((entry) => ({
          name: entry.name,
          kind: entry.kind,
          shown: shown(entry.name),
          on: entry.on,
          models: catalogued?.kept(garden, entry.name) ?? null,
          accounts: accountsOf(entry.name),
        })),

      banned: bannedFor(garden),
      bans: bansFor(garden),
    };
  };

  const farRead = (named: string) =>
    ({
      kind: "refused",
      error: "invalid",
      why: `this read names ${named}, and it reached ${machine}, which reads only what its own programs offer`,
    }) as const;

  const gardenPicked = (of: PicksOf) => {
    if (of.kind === "tendy") {
      const read = roster.hosting(of.tendy);
      return read.kind === "hosting"
        ? ({
            kind: "garden",
            garden: standing(of.tendy),
            role: read.hosting.role,
          } as const)
        : ({
            kind: "refused",
            error: read.refusal.kind.kind === "gone" ? "gone" : "unknown",
            why: read.refusal.why,
          } as const);
    }
    return of.machine === machine
      ? ({
          kind: "garden",
          garden: of.kind === "garden" ? of.garden : of.parent,
          role: null,
        } as const)
      : farRead(of.machine);
  };

  const readCatalog = (input: PicksOf): Answered<Pickable> => {
    const at = gardenPicked(input);
    if (at.kind === "refused") return at;
    if (input.kind === "start" && registry().role(input.role) === null)
      return {
        kind: "refused",
        error: "unknown",
        why: `no role is called ${input.role}`,
      };
    return answered(picksFor(at.garden));
  };
  const picker = modelChoices({
    machine,
    models: choices,
    live: (tendy) => ran.live(tendy)?.plan.route ?? null,
    roster,
    standing,
    above: (id) => showing.grownAbove(id),
    catalog: picksFor,
    issue: (tendy) => following.issue(tendy),
  });
  const changeByPerson = async (
    input: InputOf<"settings.change">,
    as: Caller,
  ): Promise<Answer> => {
    const result =
      person.writeRefusal(as, { kind: "set", input }) ??
      (await changing.change({ kind: "page" }, input));
    if (
      result.kind !== "done" ||
      as.kind !== "app" ||
      as.from === "here" ||
      as.from.machine !== DIALING_MACHINE ||
      roster.root() !== input.garden
    )
      return result;
    return {
      kind: "done",
      done: doneWith(result.done, "savedHome", {
        listed: listedAt(),
        settings: settings.listing([input.garden])[0]!,
      }),
    };
  };
  const launchOf = loginShell({
    env: world.env,
    files: world.files,
    hosting: roster.hosting,
    folderOf: (tendy) =>
      workIn(tendy, getTendy(roster.roster(), tendy)?.worktree ?? null),
  });
  const shells = terminals({
    scope: runtime.scope("programs"),
    launch: launchOf,
    start: world.processes.terminal,
    timers: world.clock,
    report,
  });
  const hostedHere = (tendy: TendyId): boolean =>
    roster.hosting(tendy).kind === "hosting";
  ownTask(
    runtime.scope("runs"),
    "ending the terminals of Tendies that ended",
    report,
    (signal) => eachChange(changes, () => shells.keepFor(hostedHere), signal),
  );

  const notHere = (tendy: TendyId) =>
    ({
      kind: "refused",
      refusal: {
        kind: { kind: "unknown", closest: [] },
        why: `no Tendy ${tendy} is kept here`,
      },
    }) as const;
  const keptFor = async <A>(
    tendy: TendyId,
    work: () => Promise<A>,
  ): Promise<A | ReturnType<typeof notHere>> =>
    roster.known(tendy) ? work() : notHere(tendy);
  const readKept = async <A>(
    tendy: TendyId,
    read: () => Promise<Answered<A>>,
  ): Promise<Answered<A>> =>
    roster.known(tendy)
      ? read()
      : {
          kind: "refused",
          error: "unknown",
          why: `no Tendy ${tendy} is kept here`,
        };

  const pieceAnswer = (read: Pieced): Answered<PageFilePiece> =>
    read.kind === "piece"
      ? answered(read.piece)
      : unread(refusalWith("unreachable", read.why));

  const mailedBy = (by: Hand, letter: Mailing): Promise<Answer> => {
    const deliver = () => letters.deliver(by, letter).catch(recoveryRefusal);
    return by.kind === "tendy" && letter.about.kind === "nothing"
      ? followers.mailed(by.tendy, letter.to, letter.body, deliver)
      : deliver();
  };

  const takesSent = takesSentCards({
    get: (tendy) => getTendy(showing.roster(), tendy),
    refusing: (by, to) =>
      roster.isDraft(to)
        ? roster.cardRefusal(to, { kind: "tendy", tendy: by }, null)
        : null,
    take: (tendy, sender, cards, refusing) =>
      keptMedia.cards(
        cards,
        (kept) => describing.take(tendy, sender, kept, refusing),
        (answer) => ({ kind: "refused", answer }),
      ),
    mail: mailedBy,
  });

  const endedBy = async (
    tendy: TendyId,
    as: Caller,
    why: string,
  ): Promise<Answer> => {
    const moved = roster.leavesTo(tendy).flatMap(({ garden, to }) => {
      const changes = changesOfMove(tendy, to).filter((one) => one.critical);
      return changes.length === 0 ? [] : [{ garden, changes }];
    });
    const refusing = person.moveRefusal(
      as,
      moved.flatMap((one) => one.changes),
    );
    if (refusing !== null) return refusing;
    const name = tendyNamed(tendy);
    return roster.endWithin(tendy, handOf(as), why, (answer) =>
      toldSince(
        answer,
        { tendy, name },
        moved.map((one) => ({ ...one, called: tendyNamed(one.garden) })),
        (garden, look) => asks.showAs(garden, look, "reminder"),
      ),
    );
  };

  const tendyVerbs: readonly Handler[] = [
    procedure("tendies.say", "app", async (input, as) => {
      const held = await handed.held(input.tendy, input.files);
      if (held.kind === "refused") return refused("invalid", held.why);
      if (roster.isDraft(input.tendy) && !isFromHere(as))
        return refused("denied", doneHereWords("tendies.begin"));
      const answer = await roster.say(
        input,
        held.files.map((file) => ({
          id: file.id,
          name: file.name,
          mimeType: file.mimeType,
          sizeBytes: file.sizeBytes,
        })),
        saidFrom(as),
      );
      if (answer.kind !== "refused")
        await handed.mark(input.tendy, input.files, "sent");
      return answer;
    }),
    procedure("files.begin", "app", (input) =>
      keptFor(input.tendy, () =>
        handed.begin(input.tendy, input.upload, {
          name: input.name,
          mimeType: input.mimeType,
          sizeBytes: input.sizeBytes,
        }),
      ),
    ),
    procedure("files.append", "app", (input) =>
      keptFor(input.tendy, () =>
        handed.append(
          input.tendy,
          input.upload,
          input.offset,
          new Uint8Array(Buffer.from(input.data, "base64")),
        ),
      ),
    ),
    procedure("files.complete", "app", (input) =>
      keptFor(input.tendy, () => handed.complete(input.tendy, input.upload)),
    ),
    procedure("files.stop", "app", (input) =>
      keptFor(input.tendy, () => handed.stop(input.tendy, input.upload)),
    ),
    procedure("files.discard", "app", (input) =>
      keptFor(input.tendy, () => handed.discard(input.tendy, input.file)),
    ),
    reading("tendies.transcript", "app", (input) =>
      readKept(input.tendy, async () =>
        answered(await talks.pages(input.tendy).page(input.at)),
      ),
    ),
    reading("tendies.above", "app", (input) =>
      readKept(input.tendy, async () =>
        answered(await roster.above(input.tendy, input.at)),
      ),
    ),
    reading("tendies.find", "app", (input) =>
      readKept(input.tendy, async () =>
        answered(await roster.lookUp(input.tendy, input.words)),
      ),
    ),
    reading("tendies.whole", "app", (input) =>
      readKept(input.tendy, async () => {
        const read = await talks
          .pages(input.tendy)
          .whole(input.row, input.part, input.from);
        return read.kind === "read"
          ? answered(read.segment)
          : { kind: "refused", error: "invalid", why: read.why };
      }),
    ),
    reading("tendies.draft", "app", (input) =>
      readKept(input.tendy, async () =>
        answered(await talks.draft(input.tendy)),
      ),
    ),
    reading("tendies.keepDraft", "app", (input) =>
      readKept(input.tendy, async () => {
        await talks.keepDraft(input.tendy, input.draft);
        return answered(keptDraft(input.tendy));
      }),
    ),
    reading("tendies.heldDraft", "app", (input) =>
      readKept(input.tendy, async () =>
        answered(await talks.heldDraft(input.tendy)),
      ),
    ),
    reading("tendies.replaceDraft", "app", (input) =>
      readKept(input.tendy, async () =>
        answered(
          await talks.replaceDraft(input.tendy, input.version, input.draft),
        ),
      ),
    ),
    reading("tendies.sent", "app", (input) =>
      readKept(input.tendy, async () =>
        answered(await talks.sent(input.tendy)),
      ),
    ),
    procedure("tendies.state", "app", async (input) =>
      roster.state(input.tendy),
    ),
    ...(["app", "runtime"] as const).flatMap((opens) => [
      procedure("tendies.begin", opens, async (input, as) =>
        roster.begin(input.tendy, input.brief, {
          by: handOf(as),
          pressed: pressedBy(as),
          from: saidFrom(as),
        }),
      ),
      procedure("tendies.card", opens, async ({ tendy, ...card }, as) => {
        const refusing = (): Answer | null =>
          roster.cardRefusal(tendy, handOf(as), pressedBy(as));
        return (
          refusing() ??
          keptMedia.cards(
            [card],
            ([kept]) => describing.card(tendy, kept!, refusing),
            (answer) => answer,
          )
        );
      }),
    ]),
    ...(["app", "runtime"] as const).map((opens) =>
      procedure("tendies.end", opens, (input, as) =>
        endedBy(input.tendy, as, input.why),
      ),
    ),
    procedure("tendies.told", "runtime", async (input, as) =>
      as.kind === "runtime" && as.hand.kind === "tend"
        ? roster.told(input.tendy)
        : untold(`what ${input.tendy} was told is read in Tend's hand alone`),
    ),
    procedure("tendies.stop", "app", async (input, as) => {
      const stopped = await roster.stop(input.tendy, handOf(as));
      if (stopped.kind === "stopped")
        await handed.mark(
          input.tendy,
          stopped.withdrawn.flatMap((back) =>
            back.files.map((file) => file.id),
          ),
          "back",
        );
      return stopped;
    }),
    procedure("tendies.withdraw", "app", async (input, as) => {
      const taken = await roster.withdraw(input, saidFrom(as));
      if (taken.kind === "taken")
        await handed.mark(
          input.tendy,
          taken.files.map((file) => file.id),
          "back",
        );
      return taken;
    }),
    procedure("tendies.steer", "app", (input) => roster.steer(input)),
    procedure("tendies.compact", "app", (input, as) =>
      roster.compact(input.tendy, handOf(as)),
    ),
    procedure("tendies.resume", "app", (input, as) =>
      roster.resume(input.tendy, handOf(as)),
    ),
    procedure("tendies.continue", "app", (input, as) =>
      roster.carryOn(input.tendy, handOf(as)),
    ),
    procedure("tendies.pin", "app", (input, as) =>
      roster.pin(input, handOf(as)),
    ),
    procedure("tendies.unpin", "app", (input, as) =>
      roster.unpin(input.tendy, handOf(as)),
    ),
    reading("tendies.homeOnHaiku", "app", async (_input, as) =>
      answered(haikuFor(handOf(as)).seen()),
    ),
    procedure("tendies.putHomeOnHaiku", "app", (input, as) =>
      haikuFor(handOf(as)).put(input.on),
    ),
    procedure("tendies.rename", "app", (input, as) =>
      roster.rename(input, handOf(as)),
    ),
    procedure("tendies.startOver", "app", (input, as) =>
      roster.startOver(input.tendy, handOf(as)),
    ),
    procedure("tendies.bringBack", "app", (input, as) =>
      roster.bringBack(input.tendy, handOf(as)),
    ),
    procedure("tendies.goBack", "app", (input, as) =>
      roster.goBack(input.tendy, input.row, handOf(as)),
    ),
    procedure("tendies.takeRole", "app", (input, as) =>
      roster.takeRole(input, handOf(as), { kind: "caller" }),
    ),
    procedure("tendies.move", "app", async (input, as) => {
      const from = getTendy(showing.roster(), input.tendy)?.parent ?? null;
      return (
        person.moveRefusal(
          as,
          from === null ? [] : changesOfMove(from, input.parent),
        ) ?? agreed.ask(handOf(as), input)
      );
    }),
    procedure("tendies.answerMove", "app", async (input, as) => {
      const move = movesBook
        .read()
        .waiting.find((one) => one.tendy === input.tendy);
      return (
        person.moveRefusal(
          as,
          input.answer === "agree" ? (move?.changes ?? []) : [],
        ) ?? agreed.answer(handOf(as), input)
      );
    }),
    procedure("tendies.order", "app", (input) => roster.order(input)),
    procedure("tendies.snooze", "app", (input, as) =>
      snoozing.act(
        input,
        handOf(as),
        isFromHere(as) ? "personHere" : "anyoneElse",
      ),
    ),
    reading("tendies.hosting", "app", async (input) => {
      const read = roster.hosting(input.tendy);
      if (read.kind === "hosting") return answered(read.hosting);
      return {
        kind: "refused",
        error: read.refusal.kind.kind === "gone" ? "gone" : "unknown",
        why: read.refusal.why,
      };
    }),
  ];

  const yoursNow = () =>
    loaded.code
      .state()
      .folders.flatMap((line) =>
        line.folder.kind === "yours" ? line.toolkits : [],
      );
  const listedSettings = (tendy: TendyId) =>
    getTendy(showing.roster(), tendy) === null
      ? []
      : settings.listed(tendy, null);
  const endedAt = (tendy: TendyId): Refusal | null => {
    const at = showing.host(tendy);
    return at.kind === "ended" ? endedRefusal(at.name, at.machine) : null;
  };
  const unrostered = (tendy: TendyId): Answer | null => {
    const held = showing.roster();
    if (getTendy(held, tendy) !== null) return null;
    const ended = endedAt(tendy);
    if (ended !== null) return { kind: "refused", refusal: ended };
    return refused(
      {
        kind: "unknown",
        closest: closest(
          tendy,
          held.entries.map((entry) => entry.id),
        ),
      },
      `no Tendy ${tendy} is on the roster`,
    );
  };
  const gardenSettings: readonly Handler[] = [
    reading("tendies.settings", "app", async (input) => {
      const ended = endedAt(input.tendy);
      return ended === null
        ? answered(
            getTendy(showing.roster(), input.tendy) === null
              ? []
              : settings.shown(input.tendy, "page", null),
          )
        : unread(ended);
    }),
    reading("tendies.carried", "app", async (input) => {
      const ended = endedAt(input.tendy);
      return ended === null
        ? answered(
            rolesCarriedOf(registry(), yoursNow(), listedSettings(input.tendy)),
          )
        : unread(ended);
    }),
    reading("tendies.starts", "app", async (input) => {
      const ended = endedAt(input.tendy);
      return ended === null
        ? answered(
            rolesStartedOf(registry(), yoursNow(), listedSettings(input.tendy)),
          )
        : unread(ended);
    }),
    reading("settings.write", "app", async (input, as) => {
      const refusal =
        person.writeRefusal(as, {
          kind: "value",
          garden: input.tendy,
          id: input.id,
        }) ?? unrostered(input.tendy);
      if (refusal !== null) return answered(refusal);
      const { tendy, id, path, value } = input;
      if ("firstRun" in input) {
        if (
          !input.firstRun ||
          tendy !== firstSafety?.home ||
          !roster.known(tendy) ||
          tendy !== roster.root() ||
          id !== GATE_SAFETY ||
          path.length !== 0 ||
          value !== "yolo"
        )
          return answered(
            refused(
              "invalid",
              "The initial Safety choice is no longer available. Change Safety in Settings.",
            ),
          );
        const { was } = firstSafety;
        firstSafety = null;
        return answered(
          await settings.writeAll(
            { kind: "home" },
            [{ id, value, was }],
            movedSinceRead,
          ),
        );
      }
      if (
        id === GATE_SAFETY &&
        tendy === firstSafety?.home &&
        value === "reviewing"
      )
        firstSafety = null;
      return answered(
        await writeSetting(
          tendy,
          id,
          path,
          value,
          "typed" in input ? input.typed : "",
        ),
      );
    }),
    procedure("settings.read", "app", async (input) =>
      changing.read({ kind: "page" }, input),
    ),
    procedure("settings.change", "app", async (input, as) =>
      changeByPerson(input, as),
    ),
    procedure("settings.add", "runtime", async (input, as) => {
      if (
        !inTendsHand(as) ||
        input.id !== ROLE_LISTENERS ||
        input.tendy !== roster.root()
      )
        return refused(
          "denied",
          "Only a reviewed listener can be locked at Home.",
        );
      return (
        person.writeRefusal(as, {
          kind: "value",
          garden: input.tendy,
          id: input.id,
        }) ?? settings.add({ kind: "home" }, ROLE_LISTENERS, input.item)
      );
    }),
    reading("settings.add", "app", async (input, as) => {
      if (input.id !== DECISIONS_SETTING)
        return answered(
          refused(
            "invalid",
            `settings.add only adds a decision the person's Always allow made to ${DECISIONS}, so it adds nothing to ${input.id}: change that setting with settings.write`,
          ),
        );
      const refusal =
        person.writeRefusal(as, {
          kind: "decision",
          garden: input.tendy,
          id: input.id,
          item: input.item,
        }) ?? unrostered(input.tendy);
      if (refusal !== null) return answered(refusal);
      return answered(
        await settings.add(
          input.tendy === roster.root()
            ? { kind: "home" }
            : { kind: "garden", garden: input.tendy },
          input.id,
          input.item,
        ),
      );
    }),
  ];

  const keptHere = (what: Kept, id: string): TendyId | null =>
    what === "ask"
      ? asks.belongsTo(id as CallId)
      : commenting.belongsTo(id as ThreadId);
  const keeps = (what: Kept, id: string): MachineId | null =>
    keptHere(what, id) === null ? farListings.keeping(what, id) : machine;

  strayed = showing.followStrays(changes, unrouting.signal);

  const lettingThrough = async (started: Answer): Promise<Answer> => {
    const chosen = await settings.write(
      { kind: "home" },
      GATE_SAFETY,
      [],
      "yolo",
    );
    return chosen.kind === "refused" ? chosen : started;
  };
  const fencedStart = async (start: () => Promise<Answer>): Promise<Answer> => {
    const why = updating.fence();
    return why === null ? start() : refused("invalid", why);
  };
  const relayHere = relayRunner({
    processes: world.processes,
    program: world.program,
    code: sdk,
    port: RELAY_HERE_PORT,
    changed: () => changes.touch(),
    report,
  });
  const shareReceipts = appliedOn({
    files: world.files,
    under: `${phoneDir(under)}/shares`,
    report,
    machine,
  });
  const shareOnce = onceShared(shareReceipts, machine, world.crypto);
  const mediaOnce = onceMedia(
    shareReceipts,
    machine,
    world.crypto,
    world.files,
  );
  const homeEntry = () => {
    const home = roster.root();
    return home === null ? null : getTendy(roster.roster(), home);
  };
  const saidToHome = async (
    spoken: Pick<SpokenSaying, "id" | "words" | "pointed">,
    seen: Seen | null,
  ): Promise<Answer> => {
    const entry = homeEntry();
    if (entry === null) return refused("unreachable", HOME_NOT_HERE);
    const saying = {
      ...spoken,
      tendy: entry.id,
      goes: "now" as const,
      files: [],
    };
    return roster.say(
      seen === null ? saying : { ...saying, spokenAt: seen },
      [],
      "here",
    );
  };
  const haikuFor = (by: Hand): HomeOnHaiku =>
    homeOnHaiku({
      home: () => homeEntry()?.id ?? null,
      here: () => machineWords(machine),
      catalog: (home) => {
        const garden = standing(home);
        const { providers } = choices.options(
          garden,
          home,
          homeEntry()?.role ?? null,
        );
        const claudes = new Set(
          programsIn(garden)
            .filter(
              (entry) =>
                entry.machine === machine && entry.kind === "claude-code",
            )
            .map((entry) => entry.name),
        );
        return {
          providers,
          claude: (program) => claudes.has(program),
        };
      },
      laidOver: choices.laidOver,
      layOver: (home, choice) =>
        roster.layOver({ tendy: home, on: { kind: "choice", ...choice } }, by),
      takeOff: (home) => roster.takeOff(home, by),
    });
  const HOME_AWAY =
    "Home is not available yet. Try sharing again when Home is connected.";
  const HOME_NOT_HERE =
    "Home is not available yet, so nobody heard what the screen showed.";
  const homeAway = {
    kind: "refused",
    refusal: { kind: { kind: "unreachable" }, why: HOME_AWAY },
  } as const;
  const goingOn = async (
    home: TendyId,
    stops: number | null,
    hand: () => Promise<Answer>,
  ): Promise<Answer> => {
    const answer = await hand();
    if (answer.kind !== "refused" && stops !== null)
      await talks.of(home)?.resumeSent(stops);
    return answer;
  };
  const forHome = async <A>(
    work: (home: TendyId) => Promise<A>,
  ): Promise<A | typeof homeAway> => {
    const entry = homeEntry();
    return entry === null ? homeAway : work(entry.id);
  };
  const presence = activity(world.clock);
  const elsewhere = activity(world.clock);
  const activeHere = async (
    signal: AbortSignal,
    from: MachineId | null,
  ): Promise<void> => {
    await Promise.all(
      machines.reaches().map(async (on) => {
        const link = machines.link(on);
        if (on !== from && link !== null && link.state().kind === "connected")
          await link.request(
            world.ids.mint(),
            TEND_HAND,
            "person.active",
            null,
            signal,
          );
      }),
    );
  };
  const phoneHere = phone({
    world,
    folder: `${phoneDir(under)}/seal-${SEAL_VERSION}`,
    serve: (arrived) => door(arrived),
    app,
    relayHere,
    reach: {
      home: () => roster.root(),
      declared: (id) => settings.declared(id),
    },
    changed: () => changes.touch(),
    report,
  });
  const drafts = storeOver(writer, ["tools", "saving"]);
  const saves = savingOn({
    world,
    folder: () => (here.kind === "dialing" ? (named()[0] ?? null) : null),
    asks: () => [...asks.open(), ...farListings.asks()],
    machine: (id) => getTendy(showing.roster(), id)?.machine ?? null,
    served: pluginServed,
    lock: async (listener, signal) => {
      const tendy = roster.root();
      if (tendy === null) return refused("unreachable", HOME_UNREACHED);
      return readOrThrown(
        await askedIn(
          "settings.add",
          { tendy, id: ROLE_LISTENERS, item: listener },
          TEND_HAND,
          signal,
        ),
      );
    },
    fetch: async (input, signal) =>
      readOrThrown(await askedIn("code.draft", input, TEND_HAND, signal)),
    close: async (input, words) => {
      readOrThrown(await asked("asks.dismiss", { ask: input.ask }, PERSON));
      await tell(input.tendy, words, null);
    },
  });
  const person = personHere({
    asks,
    afar: farListings.asks,
    settings,
    root: roster.root,
  });
  const changesOfMove = moveChanges(settings, showing.roster, gating.safety);

  const table: readonly Handler[] = [
    procedure("roles.list", "app", async () => registry().roles()),
    reading("roles.words", "app", async (input) => {
      const role = registry().role(input.role);
      if (role === null)
        return {
          kind: "refused",
          error: "unknown",
          why: `no role is called ${input.role}: the code folder holds ${registry()
            .roles()
            .map((one) => one.id)
            .join(", ")}`,
        };
      const worn = held.starting(role.id, "all", null);
      return answered({
        tools: worn.tools.map((one) => one.call),
        listens: [
          ...role.listens.map((one) => one.id),
          ...worn.listens.map((one) => one.listener.id),
        ],
      });
    }),
    procedure("settings.compare", "app", async ({ ids }) => {
      const home = roster.root();
      if (home === null) return [];
      const asked = new Set(ids);
      const fields = settings
        .shown(home, "page", null)
        .filter(
          ({ setting }) =>
            asked.has(setting.id) &&
            ["toggle", "text", "select"].includes(setting.control.kind),
        )
        .map(({ setting }) => setting.id);
      const github = SettingId.spelled("repository.github");
      const projects = new Map<string, Promise<string | null>>();
      const projectOf = async (address: string) => {
        const found = await githubProjectAt(world, address, life.signal);
        return found && found !== "delayed"
          ? `${found.owner}/${found.name}`
          : null;
      };
      return Promise.all(
        showing.roster().entries.map(async ({ id: garden, machine: on }) => {
          const values = fields.flatMap((id) => {
            const current = settings.shownAt(garden, id);
            return current
              ? [{ id, from: current.from, value: current.value }]
              : [];
          });
          if (asked.has(github) && on === machine) {
            const repo = settings.shownAt(garden, REPOSITORY);
            if (
              repo &&
              repo.from.kind !== "unheard" &&
              typeof repo.value === "string" &&
              repo.value.startsWith("/")
            ) {
              const address = repo.value;
              const project = projects.get(address) ?? projectOf(address);
              projects.set(address, project);
              values.push({
                id: github,
                from: repo.from,
                value: { address, project: await project },
              });
            }
          }
          return { garden, values };
        }),
      );
    }),
    procedure("settings.list", "app", async () => {
      const root = roster.root();
      return root === null ? [] : settings.shown(root, "page", null);
    }),
    procedure("settings.listHere", "app", async () => settings.listedHere()),
    procedure("settings.writeHere", "app", (input) =>
      writeHere(input.id, input.path, input.value),
    ),
    procedure("settings.changeHere", "app", changeHere),
    procedure("settings.secret", "app", (input) =>
      settings.keepSecret(input.id, input.value),
    ),
    procedure("settings.removeSecret", "app", (input) =>
      settings.removeSecret(input.id),
    ),
    reading("palette.history", "app", async () => {
      const read = paletteRuns.read();
      return read.kind === "read"
        ? answered(read.history)
        : { kind: "refused", error: "invalid", why: read.why };
    }),
    procedure("updates.commit", "app", async (input) =>
      updating.commit(input.lease),
    ),
    procedure("updates.port", "app", (input) => porter.port(input.build)),
    reading("palette.record", "app", async (input) => {
      const recorded = await paletteRuns.record(input);
      return recorded.kind === "recorded"
        ? answered(doneOf("recorded", input.row))
        : { kind: "refused", error: "invalid", why: recorded.why };
    }),
    procedure("machines.links", "app", async () =>
      machines
        .links()
        .map((one) =>
          one.start.kind === "steady" &&
          farListings.startOn(one.machine as MachineId) === "starting"
            ? { ...one, start: { kind: "starting" as const } }
            : one,
        ),
    ),
    procedure("machines.held", "app", (_input, _as, signal) =>
      machinesListed(signal),
    ),
    procedure("machines.repositories", "app", () =>
      withHeld((held) => done("held", held)),
    ),
    procedure("daemon.report", "app", async () =>
      reportOf(buildId, startedAt, phases(), troubleGroups()),
    ),
    procedure("resources.read", "app", (input) => resources.read(input.garden)),
    procedure("resources.press", "app", (input, _as, signal) =>
      resources.press(input, signal),
    ),
    procedure("worktrees.giveUp", "app", async (input) =>
      input.shown === null
        ? refused("invalid", UNSHOWN)
        : givenAnswer(await unowned.release(input.owner, input.shown, null)),
    ),
    procedure("machines.press", "app", (input) => machines.press(input)),
    reading("machines.signIn.begin", "app", async (input) =>
      answeredRead(await machineSigning.begin(input.machine)),
    ),
    reading("machines.signIn.complete", "app", async (input) =>
      answeredRead(await machineSigning.complete(input.key, input.code)),
    ),
    reading("machines.signIn.status", "app", async (input) =>
      answeredRead(machineSigning.status(input.key)),
    ),
    reading("machines.signIn.cancel", "app", async (input) =>
      answeredRead(await machineSigning.cancel(input.key)),
    ),
    reading("machines.signIn.underWay", "app", async (input) =>
      answered(machineSigning.underWay(input.machine)),
    ),
    reading("machines.hosts", "app", async () =>
      here.kind === "linked"
        ? {
            kind: "refused",
            error: "invalid",
            why: `the ssh hosts are read on the machine you sit at, and ${machine} is a machine it links`,
          }
        : answered(await sshHostsOf(world)),
    ),
    procedure("machines.programs", "app", async () =>
      programsFound(adapters, world.files, world.env.var("PATH")),
    ),
    procedure("settings.listOn", "app", async () => settings.listedHere()),
    procedure("settings.writeOn", "app", (input) =>
      writeHere(input.id, input.path, input.value),
    ),
    procedure("settings.changeOn", "app", changeHere),
    procedure("accounts.list", "app", async (_input, as) => {
      const listed = await accountsHere.list();
      return isFromHere(as)
        ? listed
        : listed.map((one) => ({ ...one, underWay: [] }));
    }),
    procedure("accounts.add", "app", async (input) => {
      const answer = await accountsHere.add(input.program, input.name);
      if (answer.kind === "done") keptCatalogs.heard();
      return answer;
    }),
    procedure("accounts.providers", "app", async (input) =>
      accountsHere.providers(input.program),
    ),
    procedure("accounts.addKey", "app", async (input, as) => {
      if (as.kind !== "app" || as.from !== "here" || input.machine !== machine)
        return refused("denied", "Add an API key on its own machine.");
      const answer = await keysHere.add(input);
      if (answer.kind === "done") {
        keptCatalogs.heard();
        checkLiveProviders();
      }
      return answer;
    }),
    procedure("accounts.remove", "app", async (input) => {
      if (!keysHere.has(input.program, input.name))
        return accountsHere.remove(input.program, input.name);
      const answer = await keysHere.remove(input.program, input.name);
      keptCatalogs.heard();
      checkLiveProviders();
      return answer;
    }),
    procedure("accounts.retryable", "app", async () =>
      accountsHere.retryable(),
    ),
    procedure("accounts.retry", "app", async (input) => {
      const result = await accountsHere.retry(
        input.program,
        input.account,
        input.spent,
      );
      if (result.kind === "done") providersHeard();
      return result;
    }),
    procedure("accounts.schedule", "app", (input) =>
      accountsHere.schedule(input.program, input.name, input.reset),
    ),
    reading("accounts.signIn.begin", "app", async (input) =>
      answeredRead(await accountsHere.signIn(input.program, input.account)),
    ),
    reading("accounts.signIn.complete", "app", async (input) =>
      answeredRead(await accountsHere.finishSignIn(input.key, input.code)),
    ),
    reading("accounts.signIn.status", "app", async (input) =>
      answeredRead(accountsHere.signInStatus(input.key)),
    ),
    reading("accounts.signIn.cancel", "app", async (input) =>
      answeredRead(await accountsHere.cancelSignIn(input.key)),
    ),
    reading("mcpProxy.list", "app", async () =>
      answeredRead(await proxying.rows()),
    ),
    reading("mcpProxy.tools", "app", async (input) =>
      answeredRead(await proxying.listing(input.server)),
    ),
    reading("mcpProxy.signIn.begin", "app", async (input) =>
      answeredRead(
        await askedSigning.open("mcpServer", input.server, input.start),
      ),
    ),
    procedure("mcpProxy.signIn.complete", "app", async (input) =>
      signedInFromSettings(await askedSigning.typed(input.key, input.landing)),
    ),
    procedure("mcpProxy.signOut", "app", async (input) =>
      mcpProxyDone(
        await proxying.signOut(input.server),
        "signedOut",
        (server) => server,
      ),
    ),
    procedure("mcpProxy.client.keep", "app", async (input) =>
      mcpProxyDone(
        await proxying.keepSecret(
          input.server,
          input.secret,
          "expected" in input ? input.expected : null,
        ),
        "kept",
        (server) => server,
      ),
    ),
    procedure("phone.state", "app", () => phoneHere.shown()),
    reading("phone.pair", "app", () => phoneHere.pair()),
    procedure("phone.devices", "app", () => phoneHere.devices()),
    procedure("phone.revoke", "app", (input) => phoneHere.revoke(input.device)),
    procedure("phone.approve", "app", (input) => phoneHere.approve(input.ask)),
    procedure("phone.decline", "app", (input) => phoneHere.decline(input.ask)),
    procedure("phone.rekey", "app", () => phoneHere.rekey()),
    procedure("person.activity", "app", async (input, _as, signal) => {
      if (input.kind === "check") return { active: elsewhere.active() };
      presence.touch();
      if (input.kind === "phone") elsewhere.touch();
      await activeHere(signal, null);
      return { active: true };
    }),
    procedure("phone.push", "app", async () =>
      refused(
        "invalid",
        "A phone registers notifications on its own paired line.",
      ),
    ),
    procedure("shares.receive", "app", async (input, _as, signal) => {
      const entry = homeEntry();
      if (entry === null) return refused("unreachable", HOME_AWAY);
      const stops = talks.stops(entry.id);
      return shareOnce(input, () =>
        receiveShare(
          input,
          held.holds(entry).tools,
          (toolkit, call, data) => running.run(toolkit, call, data, signal),
          (body, key) =>
            goingOn(entry.id, stops, () =>
              letters.send(TEND_HAND, entry.id, body, key, {
                kind: "shared",
                files: [],
              }),
            ),
        ),
      );
    }),
    procedure("shares.begin", "app", (input) =>
      forHome(async (home) => {
        const stops = talks.stops(home);
        const begun = await handed.begin(home, input.upload, {
          name: input.name,
          mimeType: input.mimeType,
          sizeBytes: input.sizeBytes,
        });
        if (begun.kind === "refused") return begun;
        await handed.sending(home, input.upload, stops);
        ownTask(
          runtime.scope("runs"),
          "telling Home that files are on their way",
          report,
          async () => talks.of(home)?.tellComing(),
        );
        return begun;
      }),
    ),
    procedure("shares.append", "app", (input) =>
      forHome((home) =>
        handed.append(
          home,
          input.upload,
          input.offset,
          new Uint8Array(Buffer.from(input.data, "base64")),
        ),
      ),
    ),
    procedure("shares.complete", "app", (input) =>
      forHome((home) => handed.complete(home, input.upload)),
    ),
    procedure("shares.stop", "app", (input) =>
      forHome((home) => handed.stop(home, input.upload)),
    ),
    procedure("shares.media", "app", async (input, _as, signal) => {
      const entry = homeEntry();
      if (entry === null) return refused("unreachable", HOME_AWAY);
      handed.arrived(input.files);
      const stops = handed.stopsWhenSent(input.files);
      const kept = await handed.held(entry.id, input.files);
      if (kept.kind === "refused") return refused("invalid", kept.why);
      const media = { id: input.id, text: input.text, files: kept.files };
      return mediaOnce(media, async () => {
        const answer = await receiveMedia(
          media,
          held.holds(entry).tools,
          (toolkit, call, data) => running.run(toolkit, call, data, signal),
          (words, id, files) =>
            goingOn(entry.id, stops, () =>
              roster.say(
                {
                  tendy: entry.id,
                  words,
                  shared: true,
                  id,
                  goes: "now",
                  files: files.map((file) => file.id),
                  pointed: [],
                },
                files,
                "here",
              ),
            ),
        );
        if (answer.kind !== "refused")
          await handed.mark(entry.id, input.files, "sent");
        return answer;
      });
    }),
    procedure("phone.unpair", "app", async () =>
      refused("invalid", UNPAIRS_ITSELF),
    ),
    reading("stored.read", "app", async (input) => stored.read(input.key)),
    procedure("stored.write", "app", (input) =>
      stored.write(input.key, input.value),
    ),
    reading("stored.next", "app", (input, _as, signal) =>
      stored.next(input.follower, input.held, signal),
    ),
    reading("overlay.glance", "app", (_input, _as, signal) =>
      sights.glance(signal),
    ),
    reading("overlay.tell", "app", ({ id, sight }, _as, signal) =>
      sights.sending(sight, signal, async (seen, undropped) =>
        seen === null || (seen.title === "" && seen.text === "")
          ? answered(
              refused(
                "denied",
                undropped === null ? NOT_SEEN_NOW : undroppedWords(undropped),
              ),
            )
          : asked("overlay.screen", { ...seen, id, files: [] }, PERSON),
      ),
    ),
    reading("overlay.speak", "app", ({ sight, ...spoken }, _as, signal) =>
      sights.sending(sight, signal, async (seen) => {
        const tendy = roster.root();
        if (seen !== null)
          return asked("overlay.say", { ...spoken, seen }, PERSON);
        return tendy === null
          ? answered(refused("unreachable", HOME_NOT_HERE))
          : asked(
              "tendies.say",
              { ...spoken, tendy, goes: "now", files: [] },
              PERSON,
            );
      }),
    ),
    reading("overlay.allow", "app", (input, _as, signal) =>
      overlay.allow(input.senses, signal),
    ),
    procedure("overlay.listen", "app", (input) =>
      overlay.listen(input.listening),
    ),
    reading("overlay.heard", "app", (input, _as, signal) =>
      overlay.heard(input.after, input.seen, signal),
    ),
    reading("overlay.here", "app", async (input, _as, signal) =>
      answered(await overlayPage.here(input, signal)),
    ),
    reading("overlay.there", "app", async () =>
      answered({ there: overlayPage.shown() }),
    ),
    procedure("overlay.screen", "app", async ({ id, files, ...seen }) => {
      const entry = homeEntry();
      if (entry === null) return refused("unreachable", HOME_NOT_HERE);
      const kept = await handed.held(entry.id, files);
      if (kept.kind === "refused") return refused("invalid", kept.why);
      const answer = await roster.say(
        {
          tendy: entry.id,
          words: seenWords(seen, nowAt(world.clock)),
          id,
          goes: "after",
          files,
          pointed: [],
          seen,
        },
        kept.files.map((file) => ({
          id: file.id,
          name: file.name,
          mimeType: file.mimeType,
          sizeBytes: file.sizeBytes,
        })),
        "here",
      );
      if (answer.kind !== "refused") await handed.mark(entry.id, files, "sent");
      return answer;
    }),
    procedure("overlay.forget", "app", async () => {
      const entry = homeEntry();
      return entry === null
        ? refused("unreachable", HOME_NOT_HERE)
        : roster.forgetScreen(entry.id);
    }),
    procedure("overlay.look", "runtime", (input, as, signal) =>
      lookAtScreen(input, handOf(as), signal),
    ),
    procedure("overlay.say", "app", ({ seen, ...spoken }) =>
      saidToHome(spoken, seen),
    ),
    procedure("phone.say", "app", ({ id, words, seen }) =>
      saidToHome(
        { id, words, pointed: [] },
        seen === null
          ? null
          : { app: seen.app, title: ON_THE_PHONE, text: seen.text },
      ),
    ),
    procedure("phone.do", "runtime", ({ errand }, as, signal) =>
      errands.ask(handOf(as), errand, signal),
    ),
    reading("phone.errands", "app", async (input, _as, signal) =>
      answered(await errands.next(input, signal)),
    ),
    procedure("phone.errandEnded", "app", async (input) =>
      errands.ended(input),
    ),
    procedure("code.yours", "app", yoursHere),
    procedure("code.draft", "runtime", async (input, as) =>
      inTendsHand(as) && isFromHere(as)
        ? readDraft(drafts, asks.open(), input, (listener) => {
            if (getTendy(roster.roster(), input.tendy)?.role !== listener.role)
              return null;
            const live = looking
              .written(input.tendy)
              .find((l) => l.id === listener.id);
            if (
              !live ||
              live.when !== listener.when ||
              live.then !== listener.then ||
              live.every !== listener.every ||
              !live.last ||
              live.last.answered === "threw" ||
              live.next === null
            )
              return null;
            return writtenForIn(writer.doc(), input.tendy, live.id);
          })
        : refused("denied", "Only Tend reads a draft from a linked machine."),
    ),
    procedure("code.review", "app", async (input, _as, signal) =>
      here.kind === "dialing"
        ? saves.review(input, signal)
        : refused("denied", "Review on the computer you sit at."),
    ),
    procedure("code.decide", "app", async (input, _as, signal) =>
      here.kind === "dialing"
        ? saves.decide(input, signal)
        : refused("denied", "Save on the computer you sit at."),
    ),
    procedure("plugins.look", "app", (input, _as, signal) =>
      plugins.look(input, signal),
    ),
    procedure("plugins.press", "app", (input, _as, signal) =>
      plugins.press(input, signal),
    ),
    reading("folders.list", "app", async (input) => {
      const known = () =>
        knownFoldersOf({
          machine,
          worktrees: composition.worktrees,
          entries: roster.roster().entries,
          here: settings.listedHere(),
          listed: (garden) => settings.listed(garden, null),
        });
      const read = await foldersUnder(
        { files: world.files, home: world.env.var("HOME"), known },
        input.at,
      );
      return read.kind === "listed"
        ? answered(read.listing)
        : { kind: "refused", error: "invalid", why: read.why };
    }),
    reading("folders.look", "app", async (input) => {
      const look = await folderLooked(world.files, input.at);
      return look.kind === "looked"
        ? answered(look.folder)
        : { kind: "refused", error: "invalid", why: look.why };
    }),
    procedure("boards.propose", "app", (input) =>
      layouts.propose(input.board, input.edit, { kind: "person" }),
    ),
    procedure("boards.drop", "app", (input) =>
      layouts.drop(input.board, input.proposal),
    ),
    procedure("boards.keep", "app", (input) =>
      layouts.keep(input.board, input.proposal),
    ),
    procedure("boards.erase", "app", (input, as) =>
      erasing(input.tendy, input.card, handOf(as)),
    ),
    procedure("boards.layout", "app", (input) => describing.layout(input)),
    procedure("boards.place", "app", (input) =>
      placing(input.tendy, input.place),
    ),
    procedure("boards.discard", "app", (input) => layouts.discard(input.board)),
    procedure("boards.lock", "app", (input) => layouts.lock(input.board)),
    procedure("boards.press", "app", (input, _as, signal) =>
      running.pressOn(input.board, input, signal),
    ),
    procedure("boards.tell", "app", (input) =>
      running.tellOn(input.board, input.region, input.words),
    ),
    procedure("boards.again", "app", (input) =>
      againOn(input.board, input.source),
    ),
    procedure("words.find", "app", (input) =>
      findWords(wordsFor(input.garden), input.texts),
    ),
    procedure("words.open", "app", (input) =>
      openWord(wordsFor(input.garden), input),
    ),
    procedure("words.press", "app", (input, _as, signal) =>
      pressWord(wordsFor(input.garden), input, (toolkit, call, by) => {
        signal.throwIfAborted();
        return running.pickOffered(input.garden, toolkit, call, by, "");
      }),
    ),
    procedure("gardens.press", "app", (input) => describing.press(input)),
    procedure("boards.view", "app", async (input) =>
      viewing.ask(input.garden, input.view, PERSON),
    ),
    procedure("boards.fields", "app", async (input) =>
      running.fields(input.tool),
    ),
    reading("boards.page", "app", async (input) => {
      const held = drawing.read(input.tendy, input.page);
      return held.kind === "held" ? answered(held.read) : unread(held.refusal);
    }),
    reading("boards.pageFile", "app", async (input) => {
      const held = drawing.read(input.tendy, input.page);
      if (held.kind === "refused") return unread(held.refusal);
      const body = held.read.body;
      if (body.kind !== "file" || body.hash !== input.hash)
        return unread(refusalWith("invalid", pageFileGone(input.page)));
      return pieceAnswer(await keptPages.piece(input.hash, input.at));
    }),
    reading("boards.media", "app", async (input) =>
      pieceAnswer(await keptMedia.piece(input.media, input.at)),
    ),
    reading("boards.phonePage", "app", async (input) => {
      const held = drawing.read(input.tendy, input.page);
      return held.kind === "held"
        ? answered(phonePageOf(held.read))
        : unread(held.refusal);
    }),
    procedure("tendies.list", "app", async () => showing.lines()),
    procedure("tendies.archived", "app", async () =>
      [...roster.archived(), ...farListings.archived()].sort((one, other) =>
        other.endedAt.localeCompare(one.endedAt),
      ),
    ),
    procedure("tendies.restore", "app", (input, as) =>
      roster.restore(input.tendy, handOf(as)),
    ),
    procedure("tendies.forget", "app", (input, as) =>
      roster.forget(input.tendy, handOf(as)),
    ),
    procedure("tendies.unstall", "app", async (input) =>
      finished.unstall(input.tendy, input.how),
    ),
    procedure("asks.list", "app", async () => asks.open()),
    reading("asks.answer", "app", async (input, as) => {
      const afar = person.answerRefusal(as, input.ask);
      if (afar !== null) return unread(afar);
      const read = await asks.answer(
        input,
        saidFrom(as),
        as.kind === "app" && as.from === "here" ? wrote.note : undefined,
      );
      return read.kind === "answered"
        ? answered(read.answered)
        : unread(read.refusal);
    }),
    reading("asks.answeredFrom", "app", async (input) =>
      doneRead(await asks.answeredFrom(input.ask, input.garden)),
    ),
    reading("asks.dismiss", "app", async (input, as) => {
      const afar = person.answerRefusal(as, input.ask);
      return afar === null
        ? doneRead(await asks.dismiss(input.ask, saidFrom(as)))
        : unread(afar);
    }),
    reading("comments.send", "app", async (input) =>
      doneRead(await commenting.deliver(PERSON, input.letter, input.key)),
    ),
    reading("comments.reply", "app", async (input) =>
      doneRead(await commenting.reply(PERSON, input.thread, input.body)),
    ),
    reading("comments.resolve", "app", async (input) =>
      doneRead(await commenting.resolve(PERSON, input.thread, input.resolved)),
    ),
    reading("comments.delete", "app", async (input) =>
      doneRead(await commenting.delete(input.thread)),
    ),
    reading("comments.clear", "app", async (input) =>
      doneRead(await commenting.clear(input.tendy)),
    ),
    ...(["app", "runtime"] as const).map((opens) =>
      procedure("tendies.start", opens, (input, as) =>
        running.start(handOf(as), madeBy(as), claimOf(as), input),
      ),
    ),
    procedure("tendies.moveHome", "app", (input, _as, signal) =>
      moves.move(input.machine, signal),
    ),
    procedure("tendies.stopMove", "app", (input, _as, signal) =>
      moves.stop(input.choice, signal),
    ),
    procedure("tendies.claimHome", "app", () => moves.claim()),
    procedure("tendies.startHome", "app", (input, as) =>
      fencedStart(async () => {
        if ("program" in input) {
          if (here.kind !== "dialing")
            return refused(
              "invalid",
              "Start Home with a program on the computer you are using.",
            );
          const found = await programsFound(
            adapters,
            world.files,
            world.env.var("PATH"),
          );
          const prepared = firstHome(
            found,
            input.program,
            authOf(adapters, input.program)?.billing(world.env.vars()) ??
              "managed",
          );
          if (prepared.kind === "refused")
            return refused("invalid", prepared.why);
          const answer = await roster.startHome(prepared.home, handOf(as));
          const id = startedBy(answer);
          if (id === null) return answer;
          beginSafety(id);
          keptCatalogs.heard();
          try {
            const ready = await roster.wake(id);
            return ready.kind === "awake"
              ? answer
              : doneAll({ started: id, launchFailure: ready.why });
          } catch (error) {
            return doneAll({ started: id, launchFailure: thrownWords(error) });
          }
        }
        const started = await roster.startHome(input.machine, handOf(as));
        if (started.kind !== "done") return started;
        const result = await lettingThrough(started);
        const id = startedBy(result);
        if (id !== null) beginSafety(id);
        return result;
      }),
    ),
    reading("tendies.picks", "app", async (input) => readCatalog(input)),
    ...(["app", "runtime"] as const).flatMap((opens) => [
      procedure("tendy.options", opens, async ({ of }, as) => {
        const by = handOf(as);
        if (of.kind === "tendy") return picker.options(of.tendy, by);
        if (by.kind !== "person") return refused("denied", "Name a Tendy.");
        const read = readCatalog(of);
        return read.kind === "read"
          ? done("options", {
              catalog: read.answer,
              machine,
              current: null,
              custom: false,
              temporary: false,
              ...choices.options(
                of.kind === "garden" ? of.garden : of.parent,
                null,
                of.kind === "start" ? of.role : null,
              ),
              issue: null,
            })
          : refused(
              "invalid",
              read.kind === "refused" ? read.why : "Waiting on a machine.",
            );
      }),
      procedure("tendy.pick", opens, async ({ tendy, change }, as) =>
        picker.pick(tendy, change, handOf(as)),
      ),
    ]),
    procedure("models.askAgain", "app", async (input) => {
      const at = gardenPicked(input.of);
      return at.kind === "garden"
        ? askedAgainAnswer(await keptCatalogs.again(at.garden, input.program))
        : refused(
            at.error === "unknown"
              ? { kind: "unknown", closest: [] }
              : at.error,
            at.why,
          );
    }),
    reading("models.startsOn", "app", async (input) => {
      if (input.machine !== machine) return farRead(input.machine);
      if (registry().role(input.role) === null)
        return {
          kind: "refused",
          error: "unknown",
          why: `no role is called ${input.role}`,
        };
      return answered(choices.startsOn(input.parent, input.role));
    }),
    procedure("models.recents", "app", async () => picked.list()),
    procedure("models.recent", "app", async (input) => {
      await picked.note(input);
      return doneOf("kept", `${input.program} ${input.model}`);
    }),
    ...tendyVerbs,
    ...gardenSettings,
    ...terminalVerbs(shells, machine),
    procedure(
      "gate.judge",
      "tendy",
      async (input, as, signal): Promise<GateAnswer> =>
        as.kind === "tendy"
          ? judged(as.tendy, input, signal, true)
          : {
              kind: "refuse",
              reason:
                "the gate judges a Tendy's own call, by the credential its run was given",
            },
    ),
    procedure("tools.published", "app", async () => looking.published()),
    procedure("tools.call", "tendy", async (input, as, signal) =>
      as.kind === "tendy"
        ? running.call(as.tendy, input.call, input.input, signal)
        : refused("denied", "a tool is called by a Tendy"),
    ),
    procedure("tools.run", "runtime", async (input, as, signal) =>
      as.kind === "runtime" && as.hand.kind === "tend"
        ? running.run(
            input.within,
            input.call,
            input.input,
            signal,
            as.from === "here" ? undefined : as.from.machine,
          )
        : refused("denied", RUN_IN_TENDS_HAND),
    ),
    procedure("tendies.takeCards", "runtime", (input, as) =>
      takesSent(handOf(as), input),
    ),
    procedure("mail.deliver", "runtime", (input, as) =>
      mailedBy(handOf(as), input),
    ),
    procedure("waiting.drop", "app", (input) => waits.drop(input.id)),
    reading("files.given", "runtime", async (input, as, signal) =>
      inTendsHand(as)
        ? answered(await given.waitFor(input.after, input.waitMs, signal))
        : { kind: "refused", error: "invalid", why: GIVES_IN_TENDS_HAND },
    ),
    reading("files.read", "runtime", async (input, as) => {
      if (!inTendsHand(as))
        return { kind: "refused", error: "invalid", why: GIVES_IN_TENDS_HAND };
      const piece = await given.read(input.id, input.offset, input.length);
      return piece.kind === "read"
        ? answered({ data: Buffer.from(piece.bytes).toString("base64") })
        : { kind: "refused", error: "invalid", why: piece.why };
    }),
    reading("downloads.list", "app", async () =>
      shelf === null ? noShelf() : answered(shelf.list()),
    ),
    reading("downloads.retry", "app", async (input) =>
      shelf === null ? noShelf() : changedRead(await shelf.retry(input.id)),
    ),
    reading("downloads.again", "app", async (input) =>
      shelf === null ? noShelf() : changedRead(await shelf.again(input.id)),
    ),
  ];
  const neverWritten = (name: KeptName, input: unknown): Unwritten | null => {
    if (name !== "asks.answer") return null;
    const verdict = unwrittenAnswer(farListings.asks(), input as Answering);
    if (verdict === "hidden") return { kind: "hidden", what: HIDDEN_ANSWER };
    return verdict === "unlisted" ? { kind: "unlisted" } : null;
  };
  const tableRoute: RouteOptions = {
    jobOf: (id) => settings.declared(id)?.job ?? null,
    machine,
    host: showing.host,
    keeps,
    root: roster.root,
    link: (to) => person.relaying(to, machines.link(to)),
    linked: machines.reaches,
    clock: world.clock,
    ids: world.ids,
    waits,
    neverWritten,
    readAfter: farListings.readAfter,
    savedHome: farListings.savedHome,
    toolChangesNoneOfIt: (call) => {
      const tool = registry().tool(call as CallName);
      return tool?.onlyReads === true || tool?.changesOutsideTend === true;
    },
    keepStarted: async (name, on, answer, as) => {
      if (name !== "tendies.start" && name !== "tendies.startHome") return;
      const started = startedBy(answer as Answer);
      if (started === null) return;
      if (name === "tendies.startHome") await roster.homeStartedOn(started, on);
      else await claimKept(writer, claimOf(as), started);
    },
    report,
    keptFor: keptHere,
    moving: (tendy) => roster.homeStill(tendy),
    heldHere: async (name, input, link) =>
      (await pagesNearby?.read(name, input)) ??
      (link === "cut" ? copy.reads(name, input) : null),
    life: unrouting.signal,
  };
  let placingHome = false;
  const homeKnownFirst = (handler: Handler): Handler => {
    if (handler.name !== "tendies.startHome") return handler;
    return {
      ...handler,
      run: async (input, as, signal) => {
        if (placingHome)
          return answered(
            refused(
              "invalid",
              "Home is already starting. Wait for it to finish before trying again.",
            ),
          );
        placingHome = true;
        try {
          const blocked = roster.homeBlocked();
          if (blocked !== null) return answered(blocked);
          return await handler.run(input, as, signal);
        } finally {
          placingHome = false;
        }
      },
    };
  };
  const startsKept = (handler: Handler): Handler => {
    if (handler.name !== "tendies.start") return handler;
    return {
      ...handler,
      run: async (input, as, signal) => {
        const asked = input as TendyStart;
        if (asked.once === null) return handler.run(input, as, signal);
        return {
          kind: "read",
          answer: await running.startKeyed(
            handOf(as),
            madeBy(as),
            asked,
            async (bare, claim) =>
              linkWaited(
                outcomeIn(
                  (await handler.run(
                    bare,
                    claimed(as, claim),
                    signal,
                  )) as Answered<Answer>,
                ),
              ),
          ),
        };
      },
    };
  };
  const writingNoted = (handler: Handler): Handler => ({
    ...handler,
    run: async (input, as, signal) => {
      const to =
        as.kind === "app" && as.from === "here"
          ? writtenTo(handler.name, input, {
              asks: () => [...asks.open(), ...farListings.asks()],
              root: roster.root,
            })
          : null;
      if (to !== null) {
        const id =
          handler.name === "tendies.say" || handler.name === "overlay.say"
            ? (input as { id: SayId }).id
            : null;
        await wrote.note(to, nowAt(world.clock), id);
      }
      return handler.run(input, as, signal);
    },
  });
  const handlers = route(table, tableRoute)
    .map(homeKnownFirst)
    .map(startsKept)
    .map(writingNoted);

  const askedIn = <N extends ProcedureName>(
    name: N,
    input: InputOf<N>,
    by: Hand,
    signal: AbortSignal,
  ): Promise<Answered<AnswerOf<N>>> =>
    askedAs(name, input, callerOf(by, ASKED, null, "here"), signal);

  const askedAs = async <N extends ProcedureName>(
    name: N,
    input: InputOf<N>,
    as: Caller,
    signal: AbortSignal,
  ): Promise<Answered<AnswerOf<N>>> => {
    const door = doorOf(handlers, name, as);
    if (door.kind === "open")
      return (await door.handler.run(
        input,
        as,
        AbortSignal.any([unrouting.signal, signal]),
      )) as Answered<AnswerOf<N>>;
    return {
      kind: "refused",
      error: "invalid",
      why:
        door.kind === "closed"
          ? door.why
          : `${name} is not served by this daemon`,
    };
  };

  const asked = <N extends ProcedureName>(
    name: N,
    input: InputOf<N>,
    by: Hand,
  ): Promise<Answered<AnswerOf<N>>> =>
    askedIn(name, input, by, unrouting.signal);

  const gated = await upgradedAt("once Home's writes are gated");
  if (gated.kind === "refused") return gated;

  if (roster.homeOn() === machine) {
    await (here.kind === "linked" ? homeSaw.went(null) : homeSaw.followed());
    if (roster.root() !== null) {
      const home = await upgradedAt(
        "once Home's writes are gated, where Home is",
      );
      if (home.kind === "refused") return home;
    }
    try {
      await tellKeptToolkits({ writer, root: roster.root, tell: inform });
      await tellRenames({ writer, root: roster.root, tell: inform }, RENAMES);
    } catch (error) {
      report(
        "Home's notices of its toolkit upgrades could not be given; Tend will retry on restart",
        error,
      );
    }
  }

  ownTask(
    runtime.scope("serve"),
    "keeping heavy commands in line",
    report,
    (signal) => commandsInLine.keep(signal),
  );
  if (resourcePool !== undefined)
    ownTask(
      runtime.scope("serve"),
      "telling Leasehold who is at work",
      report,
      (signal) =>
        sayWhoIsAtWork(
          world,
          resourcePool,
          {
            living: (owner) =>
              getTendy(roster.roster(), owner as TendyId)?.id ?? null,
            atWork: (tendy) => roster.rests(tendy, roster.finishing).atWork,
            asksThePerson: (tendy) =>
              asksThePerson(roster.rests(tendy, roster.finishing)),
          },
          report,
          signal,
        ),
    );
  const noticing = (signal: AbortSignal): Noticing => ({
    writer,
    home: () =>
      roster.homeOn() === machine || homeReached() ? roster.root() : null,
    tell: inform,
    changes,
    signal,
  });
  ownTask(
    runtime.scope("serve"),
    "notifying Home about older leases",
    report,
    (signal) => warnLegacyLeases(noticing(signal), machine),
  );
  ownTask(
    runtime.scope("serve"),
    "telling Home which gardens held limits of their own",
    report,
    (signal) =>
      tellOwnLimits(
        noticing(signal),
        machine,
        (garden) => getTendy(roster.roster(), garden as TendyId)?.name ?? null,
      ),
  );
  ownTask(
    runtime.scope("serve"),
    "telling Home that Git here is older than 2.41",
    report,
    (signal) =>
      tellOlderGit(noticing(signal), machine, (until) => repo.olderGit(until)),
  );

  const readOrThrown = <A>(read: Answered<A>): A => {
    if (read.kind === "read") return read.answer;
    throw new Error(
      read.kind === "waits"
        ? `the link to ${read.machine} gave no answer`
        : read.why,
    );
  };
  const reaching: Asking = {
    given: async (on, after, waitMs, signal) =>
      readOrThrown(
        await askedIn(
          "files.given",
          { machine: on, after, waitMs },
          TEND_HAND,
          signal,
        ),
      ),
    read: async (on, id, offset, length, signal) =>
      readOrThrown(
        await askedIn(
          "files.read",
          { machine: on, id, offset, length },
          TEND_HAND,
          signal,
        ),
      ).data,
    back: (on, signal) => {
      const reached = machines.link(on as MachineId);
      return reached === null
        ? whenEnded(signal)
        : reachedAgain(reached, signal);
    },
  };
  const linksMoved = async (signal: AbortSignal): Promise<void> => {
    const was = machines.reaches().join(" ");
    let seen = changes.sequence();
    let moved = false;
    while (!moved && !signal.aborted) {
      const next = await changes.after(seen, signal);
      seen = next ?? seen;
      moved = machines.reaches().join(" ") !== was;
    }
  };
  const shelf =
    here.kind === "dialing"
      ? downloads({
          world,
          writer,
          root: `${home}/Downloads/Tend`,
          sources: {
            machines: () => [machine, ...machines.reaches()],
            of: (on) => {
              if (on === machine) return localSource(given, world.files);
              return machines.link(on as MachineId) === null
                ? null
                : remoteSource(on, reaching, world.files);
            },
          },
          own: (what, work) =>
            ownTask(runtime.scope("runs"), what, report, work),
          log: diagnostics.log,
          report,
          touched: changes.touch,
          rewatch: linksMoved,
        })
      : null;

  const peers = {
    machine,
    hosts: (tendy: TendyId) => roster.known(tendy),
    root: roster.root,
  };
  const relayedTo = (to: MachineId): Relayed | null => {
    const relaying = farListings.relayable();
    return relaying === null || relaying.line.machine === to ? null : relaying;
  };
  const liveHere = (tendy: TendyId): LiveNext | null =>
    roster.known(tendy) ? talks.live(tendy) : null;
  const sentListings = listingsSent(instance);
  const takesZone: Procedure = async (_by, input) => ({
    kind: "answered",
    value: await zones.take(input),
  });
  const servedBoth: Readonly<Record<string, Procedure>> = {
    [FAR_LIVE]: farLive(liveHere),
    [FAR_HOME]: async (_by, input, _signal, from) => ({
      kind: "answered",
      value: await moves.take(input, from),
    }),
    [FAR_HOME_BACK]: async (_by, input, _signal, from) => ({
      kind: "answered",
      value: await moves.callBack(input, from),
    }),
    [FAR_HOME_COPY]: async (_by, input, _signal, from) => ({
      kind: "answered",
      value: await copy.keep(input, from),
    }),
    "person.active": async (_by, _input, signal, from) => {
      presence.touch();
      elsewhere.touch();
      if (here.kind === "dialing") await activeHere(signal, from);
      return { kind: "answered", value: null };
    },
    [FAR_ZONE]: takesZone,
    [FAR_LISTED]: async (_by, input, _signal, from) => {
      const listed = listedAt();
      const snapshot = roster.roster().entries;
      const entries = new Map(snapshot.map((entry) => [entry.id, entry]));
      const ids = snapshot.map((entry) => entry.id);
      const live = roster.data().tendies.flatMap((one) => {
        const entry = entries.get(one.id);
        return entry === undefined ? [] : [farLine(one, entry)];
      });
      const values = settings.listing(ids);
      const localSafety = ids.flatMap((garden) => {
        const taken = settings.taken(garden, GATE_SAFETY);
        return taken === null
          ? []
          : [{ garden, value: taken.value, from: taken.from }];
      });
      const listing = listingFor(
        input,
        listingOf(
          {
            live,
            archived: roster.archived(),
            settings: values,
            localSafety,
            asks: asks.open(),
            answered: asks.answered(),
            drawn: drawing.drawn(),
            pages: drawing.pages(),
            threads: commenting.shown(),
            descriptions: describing.shown(ids),
            views: viewing.asked(),
            roles: registry().roles(),
            offered: offeredIn(registry()),
            relayed: relayedTo(from),
            backyard: roster.backyard(),
            snoozes: snoozesShown(roster.snoozes()),
            listed,
          },
          (garden) => from === DIALING_MACHINE && seatAnswersFor(garden),
        ),
      );
      return {
        kind: "snapshot",
        value: sentListings.answer(
          from,
          input,
          listing as unknown as { readonly [key: string]: Json },
        ),
      };
    },
  };
  const readyAtOnce: Readonly<Record<string, Procedure>> = {
    [ASKS_FIRST]: async () => ({ kind: "answered", value: true }),
    ...(here.kind === "dialing"
      ? {}
      : {
          [FAR_BUILD]: async () => ({ kind: "answered", value: buildId }),
          [FAR_ZONE]: takesZone,
        }),
  };
  const applied = appliedOn({
    files: world.files,
    under: `${under}/applied`,
    report,
    machine,
  });
  const peersServed = onceStarted(
    farServed(
      servedBoth,
      forPeers(handlers, {
        ...peers,
        satAt: seatAnswersFor,
        keptFor: keptHere,
        helper: (tendy) =>
          (getTendy(roster.roster(), tendy)?.helping ?? null) !== null,
      }),
      ticksOf(changes),
      showing.runsOn,
      applied,
      {
        machine,
        at: listedAt,
        caughtUp: farListings.caughtUp,
        homeHere: () => (roster.homeOn() === machine ? roster.root() : null),
      },
    ),
    () => started,
    readyAtOnce,
  );

  const farLife = new AbortController();
  runtime.scope("serve").own(() => farLife.abort());
  const far = await serveFar(
    {
      machine,
      credential: handedCredential(here),
      socket: linkSocket,
      served: peersServed,
    },
    world,
    report,
    farLife.signal,
  );
  if (far.kind === "refused")
    return {
      kind: "refused",
      why: `the link socket ${linkSocket}: ${far.why}`,
    };
  if (here.kind === "linked" && far.kind !== "serving")
    return {
      kind: "refused",
      why: `${machine} serves no link to the machine you sit at, so that machine cannot reach it or the Tendies it hosts: ${far.why}`,
    };
  if (far.kind === "serving") upward = far.link;
  await machines.start(valueOf(settings.here(MACHINES_LINKED)));

  await steps.next("the socket");
  const startedAt = nowAt(world.clock);
  const closing = new AbortController();
  const leaseToken = tokenOf(world.random, CREDENTIAL_BYTES);
  const door = serve({
    leases: leaseDoor({
      world,
      running,
      root: roster.root,
      available: (id) => registry().toolkit(id) !== null,
      granted: (id, tool) => {
        const entry = getTendy(roster.roster(), id);
        return (
          entry !== null &&
          held.holds(entry).tools.some((one) => one.call === tool)
        );
      },
      report,
      own: (name, work) => ownTask(runtime.scope("serve"), name, report, work),
      credential: leaseToken,
    }),
    health: { status: "ready", instance, build: buildId, startedAt },
    app,
    holder: ran.holder,
    procedures: handlers,
    mcp: {
      list: toolsOf,
      call: (tendy, listed, input, signal) =>
        running.call(tendy, listed.call, targetedInput(listed, input), signal),
      coming: (tendy) => talks.of(tendy)?.coming() ?? null,
    },
    data: joinedData,
    startingBoards: () => startingBoards(registry().toolkits()),
    clock: world.clock,
    drew: (tookMs) => {
      drawingTook = tookMs;
    },
    live: liveFollow({
      local: liveHere,
      host: showing.host,
      link: machines.link,
      copied: copy.stand,
      ids: world.ids,
    }),
    terminal: terminalFollow({
      shells,
      host: showing.host,
      link: machines.link,
      ids: world.ids,
      clock: world.clock,
    }),
    pulse: changes,
    closing: closing.signal,
    held: diagnostics.held,
    holds: holdDoor(updating, world.clock, closing.signal),
  });
  const listening = await world.sockets.listen(socket, door);
  if (listening.kind === "refused")
    return { kind: "refused", why: listening.why };
  runtime.scope("serve").own(async () => {
    closing.abort();
    await listening.listener.close();
  });
  await world.files.writePrivate(credential, new TextEncoder().encode(app));
  await world.files.writePrivate(
    leaseCredential(under),
    new TextEncoder().encode(leaseToken),
  );
  runtime.scope("serve").own(async () => phoneHere.stop());
  runtime.scope("serve").own(() => relayHere.stop());
  ownTask(
    runtime.scope("serve"),
    "following whether the phone is on",
    report,
    (signal) =>
      eachChange(
        changes,
        () =>
          phoneHere.turn(
            phoneTurnOf(
              valueOf(settings.here(PHONE_ON)),
              valueOf(settings.here(PHONE_RELAY)),
              valueOf(settings.here(PHONE_RELAY_HERE)),
            ),
          ),
        signal,
      ),
  );
  const notify = phoneHere.notifyWhenIdle(presence.active);
  ownTask(
    runtime.scope("serve"),
    "following questions for paired phones",
    report,
    (signal) =>
      eachChange(
        changes,
        async () => {
          notify(joinedData, (task) =>
            ownTask(
              runtime.scope("serve"),
              "notifying a phone of a question",
              report,
              task,
            ),
          );
        },
        signal,
      ),
  );
  await asks.resume();
  await proposals.resume();
  lookup.watch(deletions.changed, life.signal);
  ownTask(
    runtime.scope("serve"),
    "checking for duplicate MCP connections",
    report,
    (signal) =>
      eachChange(
        nativeMcps.changes,
        () =>
          nativeMcps
            .reconcile(asks)
            .catch((error: unknown) =>
              report("checking MCP connections", error),
            ),
        signal,
      ),
  );
  ownTask(
    runtime.scope("serve"),
    "asking about projects' own settings",
    report,
    (signal) =>
      eachChange(
        changes,
        () =>
          projects
            .reconcile(asks)
            .catch((error: unknown) =>
              report("asking about a project's own settings", error),
            ),
        signal,
      ),
  );
  ownTask(
    runtime.scope("serve"),
    "following refused personal code",
    report,
    (signal) =>
      eachChange(
        changes,
        () =>
          personal
            .reconcile(asks)
            .catch((error: unknown) =>
              report("checking personal code for this notice", error),
            ),
        signal,
      ),
  );
  await Promise.all(
    listedHere().map((entry) =>
      signInsRead(entry).catch((error: unknown) =>
        report(`reading what ${entry.name} is signed in to`, error),
      ),
    ),
  );
  await steps.next("the revive");
  await roster.plantKept();
  await shelf?.start();
  await snoozing.wakeDue();
  ownTask(runtime.scope("serve"), "waking snoozed gardens", report, (signal) =>
    snoozing.follow(signal),
  );
  ownTask(
    runtime.scope("serve"),
    "starting snoozed turns as turns come free",
    report,
    (signal) => paced.follow(changes, signal),
  );
  ownTask(
    runtime.scope("serve"),
    "giving the Backyard the role its setting chooses",
    report,
    (signal) => eachChange(changes, () => snoozing.roleFollows(), signal),
  );
  ownTask(
    runtime.scope("serve"),
    "dropping what archived gardens were last known to lease",
    report,
    (signal) =>
      eachChange(
        changes,
        () => {
          const archived = new Set<string>(
            [...roster.archived(), ...farListings.archived()].map(
              (one) => one.id,
            ),
          );
          return dropHeldLeases(writer, (garden) => archived.has(garden));
        },
        signal,
      ),
  );
  ownTask(
    runtime.scope("serve"),
    "dropping the parts no Tendy holds",
    report,
    () => roster.sweep(),
  );
  const recover = new Map(talks.recovered);
  const restartedAt = nowAt(world.clock);
  ownTask(
    runtime.scope("serve"),
    "reviving the Tendies a restart cut off",
    report,
    (signal) =>
      reviveCut(
        {
          cut: () => [
            ...roster.cut(),
            ...Array.from(recover, ([tendy, mark]) => ({
              tendy,
              since: mark?.at ?? restartedAt,
              name: tendy,
            })),
          ],
          revive: async (tendy) => {
            if (recover.has(tendy)) {
              const mark = recover.get(tendy);
              recover.delete(tendy);
              if (talks.edge(tendy) !== mark || !(await startsByItself(tendy)))
                return { kind: "untouched" };
              const ready = await roster.wake(tendy);
              if (ready.kind === "waits") return { kind: "untouched" };
              if (ready.kind === "asleep")
                return { kind: "refused", why: ready.why };
              await talks.of(tendy)?.carry();
              return { kind: "revived" };
            }
            const revived = await roster.revive(tendy);
            if (revived.kind === "refused") finished.unrevived(tendy);
            return revived;
          },
        },
        world.clock,
        report,
        signal,
      ),
  );
  ownTask(
    runtime.scope("serve"),
    "telling starters what was not yet sent when this daemon last stopped",
    report,
    async () => {
      finished.resume();
      offers.observed();
    },
  );
  ownTask(
    runtime.scope("serve"),
    "porting your toolkit folder to a new SDK",
    report,
    (signal) => (ported = porter.follow(changes, signal)),
  );
  ownTask(
    runtime.scope("serve"),
    "waking the Tendies whose words wait on a signed-out account",
    report,
    () => roster.wakeHeldForSignIn(),
  );
  ownTask(
    runtime.scope("serve"),
    "telling the Tendies whose kept description no longer reads",
    report,
    async () => {
      for (const told of await describing.unreadTold(heldIds()))
        if (told.answer.kind === "refused")
          report(
            `${told.tendy} was not told its description no longer reads`,
            new Error(told.answer.refusal.why),
          );
    },
  );
  ownTask(
    runtime.scope("serve"),
    "asking again the calls a link could not carry",
    report,
    (signal) => waits.follow(askedAgain(table, tableRoute), signal),
  );
  ownTask(
    runtime.scope("serve"),
    "running again the toolkits' ended hooks that did not finish",
    report,
    (signal) => running.endAgain(machines.connected, signal),
  );
  ownTask(
    runtime.scope("serve"),
    "moving Home on once the machine it moves to answers",
    report,
    (signal) => moves.follow(machines.connected, signal),
  );
  ownTask(runtime.scope("serve"), UNDROPPED, report, (signal) =>
    homeSaw.follow(machines.connected, signal),
  );
  const zoneTold = (): void =>
    ownTask(
      runtime.scope("serve"),
      "telling the linked machines the person's time zone",
      report,
      () => zones.connected(),
    );
  machines.connected(zoneTold, farLife.signal);
  ownTask(
    runtime.scope("serve"),
    "following the person's time zone for the linked machines",
    report,
    (signal) => zones.follow(signal),
  );
  started = true;
  keptCatalogs.start();
  checkLiveProviders();
  changes.touch();
  return { kind: "running", socket, credential, swapped: updating.committed() };
};
