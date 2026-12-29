import {
  oldInputWords,
  undeclaredWords,
  unknownCallWords,
} from "../settings/old-calls";
import {
  TEND_HAND,
  CheckId,
  closest,
  SayId,
  type Above,
  type AboveAt,
  decodeWith,
  GARDEN_WORKS,
  readingAt,
  startedBy,
  startWorks,
  type StartWorks,
  filledSince,
  hand as handCodec,
  isRecord,
  shaped,
  list,
  nullable,
  pageToldRefusal,
  REPOSITORY,
  RoleId,
  struct,
  TendyId as TendyIdCodec,
  text,
  type Answer,
  type Call,
  type Raising,
  type Revision,
  type Showing,
  type Automations,
  type CallId,
  type Decoder,
  type At,
  type BuildId,
  type BoardEdit,
  type Described,
  type NoteFacts,
  type CardPlace,
  type Erased,
  type GateAnswer,
  type Hand,
  type OwnCode,
  type InputField,
  type Json,
  type MachineEntry,
  type ListItem,
  type Maker,
  type PageGiven,
  type PageId,
  type Pressed,
  type PressKept,
  type RegionId,
  type SettingId,
  type Subject,
  type TendyId,
  type TendyReach,
  type TendyStart,
  type View,
  type ReportedGroup,
  SAFETY_REVIEWER,
} from "../../../../packages/protocol/src/index";
import { growsFrom } from "../../../../packages/protocol/src/garden-tree";
import {
  cancelled,
  settleTool,
  type RunWatch,
} from "../../../../packages/tend/src/run";
import {
  done,
  doneAll,
  queued,
  refusal,
  refused,
} from "../../../../packages/tend/src/answers";
import type { Fetched } from "../../../../packages/tend/src/fetched";
import type { StoreChange } from "../../../../packages/tend/src/followed";
import { notAHelperWords } from "../../../../packages/tend/src/helpers";
import {
  CallName,
  toolkitOf,
  type ListenerId,
  type ToolkitId,
} from "../../../../packages/tend/src/ids";
import {
  coveredFor,
  getTendy,
  judgedAs,
  mailHandOf,
  personCaller,
  reaches,
  seenBy,
  standsIn,
  supervisorCaller,
  supervisorsOver,
  tendyCaller,
  toolkitCaller,
  wakesLists,
  type KeptBy,
  unheardWords,
  weigh,
  callOutcomeFrom,
  settledAnswer,
  type Admit,
  type Caller,
  type Settled,
  type Checker,
  type Gated,
  type GatedCall,
  type MadeBy,
  type Over,
  type Roster,
  type RosterEntry,
  type ArchivedEntry,
  type Obligated,
  type Promised,
  type TendyLookup,
  type Telling,
  tendyAbove,
  actsFor,
} from "../../../../packages/tend/src/ports";
import {
  AUTOMATIONS_OFF,
  awayCallsWords,
  hear,
  nobodyRuled,
  noToolWords,
  notForAMachineWords,
  notItsOwnWords,
  ONLY_A_TENDY_LISTENS,
  openTend,
  refusedBy,
  type Tend,
  TOOL_DEADLINE_MS,
  TOOLKIT_MOVES_OFF,
  notPinnedWords,
  notReadWords,
  pinnedByWords,
  type ReadingHere,
  unseenBoardWords,
  unseenCallsWords,
  wordsOf,
  type BoardRead,
  type CallsRead,
  type CodeHere,
  type Assignment,
  type ComputerUse,
  drafterOf,
  type DraftedBy,
  type Host,
  type PublishedSource,
  type Opening,
  type Place,
  type SettingValue,
  type Store,
} from "../../../../packages/tend/src/tend";
import {
  nowAt,
  sleep,
  stampOf,
  TIP,
  type BuiltFrom,
  type MachineId,
  type ReadingAt,
  type World,
} from "../../../../packages/world/src/index";
import type { Comments } from "../comments/index";
import type { Diagnostics } from "../diagnostics/index";
import {
  gate,
  keptRefusals,
  LATE_PASS_MS,
  refusedSeen,
  type Check,
  type KeptRefusal,
  type GateTurns,
  type Refusing,
  type Asking,
  type Heard,
  type Safety,
} from "../gate/index";
import { outages, type HeldOutage } from "../gate/outage";
import { toolkitsInUse, type Registry } from "../registry/index";
import { sameStanding } from "../tendies/standing";
import type { Report } from "../scope/task";
import {
  sectionVersion,
  type Claim,
  type PartKey,
  type Writer,
} from "../state/index";
import type { Tendies } from "../tendies/index";
import type { WorktreeActs } from "../worktrees/acts";
import { ASK_AGAIN_MS } from "../machines/waiting";
import {
  briefRefusal,
  type ListenerHeld,
  type ListenerSource,
} from "../../../../packages/tend/src/work";
import {
  givenRoleRefusal,
  limitedPressWords,
  limitedReachWords,
  othersAskWords,
  notOnRoster,
  programToolRefusal,
  resultOwedRefusal,
  resultsHeld,
  stillHeld,
  toolOfCall,
  type Forking,
  type Holding,
} from "../../../../packages/tend/src/holding";
import {
  chooserRefusal,
  repositoryOf,
} from "../../../../packages/tend/src/repository";
import type { RoleOffered } from "../../../../packages/tend/src/role";
import type { OfferedCall } from "../../../../packages/tend/src/offer";
import {
  DRAWN_BY_ITS_TENDY,
  drawerOf,
  drawnRefusal,
  fieldsTaken,
  pageRefusal,
  pressEndedOf,
  type InputOf,
  type PressHeld,
  type Sent,
} from "../../../../packages/tend/src/press";
import { callsPicked } from "./ports";
import {
  keptCommand,
  keptVerdictsCodec,
  type ChosenIn,
  type KeptActs,
} from "../../../../packages/tend/src/kept-command";
import { linkedMachines } from "../../../../packages/tend/src/machines";
import {
  ownCommand,
  ownFetch,
  type OwnActs,
  type OwnJudged,
} from "../../../../packages/tend/src/own-acts";
import {
  keptText,
  notesIn,
  type NewCard,
} from "../../../../packages/tend/src/describe";
import type { Trouble, TroubleIn } from "../../../../packages/tend/src/trouble";
import {
  helperParentRefusal,
  helperTellsRefusal,
  limitedStartRefusal,
  onceRefusal,
  tendyStartRefusal,
} from "../../../../packages/tend/src/starting";
import { ASKED, type Made } from "../serve/index";
import {
  onceOf,
  startedAgain,
  type Once,
  type StartedOnce,
} from "../../../../packages/tend/src/once";
import { partKey, storeOver, toldStoreOver } from "./stores";
import type { Fate } from "../worktrees/index";
import { serially } from "../scope/serial";
import { openRecentCalls } from "./calls";
import { SDK_INTERFACE } from "../../../../packages/tend/src/version";
import {
  LISTENERS_AT_MOST,
  LOOKS_AT_LEAST_MS,
  lookPart,
  tendyStoreScope,
  writtenBy,
  writtenPart,
} from "./written";

const unseenWords = (tendy: TendyId): string =>
  `a Tendy begins a draft or writes on it only while it stands on the roster, and ${tendy} does not stand on the one this machine knows`;

const noDraftWords = (tendy: TendyId): string =>
  `no Tendy ${tendy} is on the roster, so there is no draft to write on or begin`;

export type Assigned = Obligated & {
  readonly generation: Assignment["generation"];
  readonly quiet: boolean;
};

export type RuntimeOptions = {
  readonly resourcePool?: (toolkit: string) => Tend["resources"];
  readonly world: World;
  readonly folders: string;
  readonly machine: MachineId;
  readonly build: BuildId;
  readonly builtFrom: BuiltFrom;
  readonly registry: () => Registry;
  readonly lookup: TendyLookup;
  readonly admit: Admit;
  readonly turns: GateTurns;
  readonly programAdmission: (tendy: TendyId) => () => boolean;
  readonly safety: (garden: TendyId) => Safety;
  readonly refusing: (refused: Refusing) => Asking;
  readonly heard: (heard: Heard) => void;
  readonly writer: Writer;
  readonly betweenTurns: Tendies["betweenTurns"];
  readonly worktree: WorktreeActs;
  readonly fetched: (garden: TendyId) => Promise<Fetched>;
  readonly folderOf: (entry: RosterEntry) => Promise<string>;
  readonly report: Report;
  readonly holding: Holding;
  readonly start: (
    by: Hand,
    start: TendyStart,
    helping: ToolkitId | null,
    pressed: Pressed | null,
    claim: Claim | null,
    fork: Forking,
  ) => Promise<Answer>;
  readonly homeUnheard: (garden: TendyId) => Answer | null;
  readonly startIn: (
    by: Hand,
    made: Made,
    input: TendyStart,
    signal: AbortSignal,
  ) => Promise<Answer>;
  readonly fork: (
    starter: TendyId,
    parent: TendyId,
    role: RoleId,
    name: string | null,
    brief: string,
  ) => Promise<Answer>;
  readonly draft: (
    by: DraftedBy,
    parent: TendyId,
    role: RoleId,
    name: string | null,
    cards: readonly NewCard[],
  ) => Promise<Answer>;
  readonly begin: (
    by: Hand,
    made: Made,
    tendy: TendyId,
    brief: string,
    signal: AbortSignal,
  ) => Promise<Answer>;
  readonly draftCard: (
    by: Hand,
    made: Made,
    tendy: TendyId,
    card: NewCard,
    signal: AbortSignal,
  ) => Promise<Answer>;
  readonly sendCards: (
    by: TendyId,
    to: TendyId,
    names: readonly string[],
    words: string,
    signal: AbortSignal,
  ) => Promise<Answer>;
  readonly end: (by: Hand, tendy: TendyId, why: string) => Promise<Answer>;
  readonly moveReading: (
    tendy: TendyId,
    at: ReadingAt,
    signal: AbortSignal,
  ) => Promise<Answer>;
  readonly readingOf: (tendy: TendyId) => ReadingAt;
  readonly rename: (by: Hand, tendy: TendyId, name: string) => Promise<Answer>;
  readonly repositories: (garden: TendyId) => Promise<Answer>;
  readonly chooseRepository: (
    garden: TendyId,
    repository: string,
  ) => Promise<Answer>;
  readonly archived: () => readonly ArchivedEntry[];
  readonly above: (tendy: TendyId, at: AboveAt | null) => Promise<Above>;
  readonly endedBy: (tendy: TendyId) => Hand | null;
  readonly fate: (tendy: TendyId) => Fate;
  readonly takeRole: (
    tendy: TendyId,
    role: RoleId,
    by: Hand,
    madeBy: MadeBy,
  ) => Promise<Answer>;
  readonly leaveResult: (
    tendy: TendyId,
    outcome: string,
    words: string,
  ) => Promise<Answer>;
  readonly resultOf: (tendy: TendyId) => Promise<Answer>;
  readonly waitForResult: Host["waitForResult"];
  readonly proposeName: (tendy: TendyId, name: string) => Promise<Answer>;
  readonly stand: (tendy: TendyId, line: string) => Promise<Answer>;
  readonly compactItself: (tendy: TendyId, keep: string) => Promise<Answer>;
  readonly setting: (garden: TendyId, id: SettingId) => SettingValue | null;
  readonly chosen: (garden: TendyId, id: SettingId) => ChosenIn | null;
  readonly items: (garden: TendyId, id: SettingId) => readonly ListItem[];
  readonly mail: (
    from: Hand,
    to: TendyId,
    body: string,
    code: OwnCode | null,
  ) => Promise<Answer>;
  readonly assign: (
    from: Hand,
    to: TendyId,
    words: string,
    about: Assigned | null,
  ) => Promise<Answer>;
  readonly settled: (
    from: Hand,
    to: TendyId,
    obligation: Obligated,
  ) => Promise<Answer>;
  readonly promised: (to: TendyId, promise: Promised) => Answer;
  readonly unpromised: (
    to: TendyId,
    of: Obligated,
    how: "mailed" | "dropped",
  ) => void;
  readonly fyi: (
    from: Hand,
    to: TendyId,
    body: string,
    code: OwnCode | null,
  ) => Promise<Answer>;
  readonly unfyi: (by: Hand, to: TendyId, fyi: SayId) => Promise<Answer>;
  readonly told: (tendy: TendyId) => Promise<Telling>;
  readonly ask: (by: Hand, raising: Raising) => Promise<Answer>;
  readonly openAsks: () => readonly Call[];
  readonly linked: () => readonly MachineEntry[];
  readonly troubleOpen: (toolkit: ToolkitId) => readonly Call[];
  readonly revise: (by: Hand, revision: Revision) => Promise<Answer>;
  readonly show: (by: Hand, look: Showing) => Promise<Answer>;
  readonly withdraw: (by: Hand, ask: CallId, why: string) => Promise<Answer>;
  readonly askedBy: (ask: CallId) => TendyId | null;
  readonly close: (
    by: Hand,
    ask: CallId,
    why: string,
    answeredElsewhere: string | null,
  ) => Promise<Answer>;
  readonly draw: (
    tendy: TendyId,
    region: RegionId,
    view: View,
    made: Maker,
  ) => Promise<Answer>;
  readonly pressHeld: (
    tendy: TendyId,
    sent: Sent,
    inputOf: InputOf,
  ) => PressHeld;
  readonly pageTell: (
    tendy: TendyId,
    region: RegionId,
    words: string,
  ) => Promise<Answer>;
  readonly keepPressed: (tendy: TendyId, press: PressKept) => Promise<void>;
  readonly say: (
    to: TendyId,
    words: string,
    pressed: Pressed,
  ) => Promise<Answer>;
  readonly page: (
    tendy: TendyId,
    region: RegionId,
    page: PageId,
    body: PageGiven,
    made: Maker,
  ) => Promise<Answer>;
  readonly propose: (tendy: TendyId, edit: BoardEdit) => Promise<Answer>;
  readonly describe: Host["describe"];
  readonly erase: (tendy: TendyId, card: Erased, by: Hand) => Promise<Answer>;
  readonly place: (tendy: TendyId, place: CardPlace) => Promise<Answer>;
  readonly exportBoard: Host["exportBoard"];
  readonly described: (tendy: TendyId) => Described;
  readonly noteFacts: (tendy: TendyId) => NoteFacts;
  readonly board: (tendy: TendyId) => BoardRead;
  readonly sources: () => readonly PublishedSource[];
  readonly code: (caller: Caller) => Promise<CodeHere>;
  readonly comments: Pick<
    Comments,
    "deliver" | "reply" | "resolve" | "threads"
  >;
  readonly held: Diagnostics["held"];
  readonly listened: () => void;
  readonly stored: (toolkit: ToolkitId, change: StoreChange) => void;
  readonly locked?: (role: string, id: string) => boolean;
  readonly farVersion?: () => number;
  readonly listening: (tendy: TendyId) => readonly ListenerHeld[];
  readonly automations: (tendy: TendyId) => Automations;
  readonly root: () => TendyId | null;
  readonly startable: () => readonly RoleOffered[];
  readonly opensRole: (tendy: TendyId) => boolean;
  readonly onMachine: (
    machine: string,
    within: ToolkitId,
    call: CallName,
    input: Json,
    signal: AbortSignal,
  ) => Promise<Answer>;
  readonly proxied: (
    toolkit: ToolkitId,
    tool: string,
    input: Json,
  ) => Promise<Answer>;
  readonly give: (
    tendy: TendyId,
    path: string,
    label: string | null,
  ) => Promise<Answer>;
  readonly raiseOn: (
    toolkit: ToolkitId,
    owner: TendyId,
    trouble: Trouble,
    named: TroubleIn,
  ) => Promise<Answer>;
  readonly computer: ComputerUse;
  readonly lastWrote: (tendy: TendyId) => string;
  readonly troubles: () => readonly ReportedGroup[];
};

export type From =
  | { readonly kind: "role"; readonly role: RoleId }
  | { readonly kind: "toolkit"; readonly toolkit: ToolkitId }
  | { readonly kind: "written" };

export type LiveCall = {
  readonly check: CheckId;
  readonly caller: Caller;
  readonly call: string;
  readonly since: At;
};

export type Runtime = {
  start(
    by: Hand,
    made: Made,
    claim: Claim | null,
    input: TendyStart,
  ): Promise<Answer>;
  startKeyed(
    by: Hand,
    made: Made,
    input: TendyStart,
    run: (bare: TendyStart, claim: Claim | null) => Promise<Answer>,
  ): Promise<Answer>;
  startBy(tend: Tend, input: TendyStart): Promise<Answer>;
  /** What a start would refuse of beginning this draft with this brief, or of a card on it when brief is null. Asked where the draft is, with that machine's own record of it, whoever sent the call. */
  prepareRefusal(
    by: Hand,
    draft: RosterEntry,
    brief: string | null,
  ): Answer | null;
  call(
    tendy: TendyId,
    call: string,
    input: Json,
    signal: AbortSignal | null,
  ): Promise<Answer>;
  press(
    garden: TendyId,
    call: string,
    input: Json,
    signal: AbortSignal | null,
  ): Promise<Answer>;
  pickOffered(
    garden: TendyId,
    toolkit: ToolkitId,
    call: OfferedCall,
    by: TendyId | null,
    words: string,
  ): Promise<Answer>;
  pressOn(
    board: Subject,
    sent: Sent,
    signal: AbortSignal | null,
  ): Promise<Answer>;
  pressHeld(
    tendy: TendyId,
    region: RegionId,
    held: PressHeld,
    signal: AbortSignal | null,
  ): Promise<Answer>;
  tellOn(board: Subject, region: RegionId, words: string): Promise<Answer>;
  readonly inputOf: InputOf;
  fields(tool: string): readonly InputField[] | null;
  run(
    within: ToolkitId,
    call: string,
    input: Json,
    signal: AbortSignal | null,
    sender?: MachineId,
  ): Promise<Answer>;
  judge(
    tendy: TendyId,
    gated: Gated,
    signal: AbortSignal | null,
  ): Promise<GateAnswer>;
  notRun(tendy: TendyId, gated: Gated): void;
  live(): readonly LiveCall[];
  cancel(check: CheckId): boolean;
  journal(): readonly Check[];
  outages(): readonly HeldOutage[];
  allowOnce(check: CheckId, by: Hand): Answer;
  dismiss(check: CheckId, by: Hand): Answer;
  answerKept(value: string, allows: boolean, by: Hand): Answer;
  toolkitHand(garden: TendyId, toolkit: ToolkitId): Opening;
  tendyHand(entry: RosterEntry, from: From, madeBy: MadeBy): Opening;
  supervisorHand(over: Over, madeBy: MadeBy): Opening;
  endAgain(
    connected: (heard: () => void, signal: AbortSignal) => void,
    signal: AbortSignal,
  ): Promise<void>;
  stop(): Promise<void>;
};

type Known = {
  readonly entry: RosterEntry;
  readonly held: readonly ToolkitId[];
};

export const notInGardenWords = (tendy: TendyId, garden: TendyId): string =>
  `${tendy} is no longer a Tendy in ${garden}, so nothing ran: refresh the card`;

export const claimKept = async (
  writer: Pick<Writer, "commit">,
  claim: Claim | null,
  tendy: TendyId,
): Promise<void> => {
  if (claim === null) return;
  const [part, kept] = claim(tendy);
  await writer.commit((doc) =>
    doc.part(part) === null ? new Map([[part, kept]]) : new Map(),
  );
};

export const UNFINISHED = partKey(["endings", "unfinished"]);

export const UNFINISHED_AT_MOST = 256;

export const REFUSED = partKey(["gate", "refusals"]);

export const KEPT_COMMANDS = partKey(["gate", "kept-commands"]);

type Unfinished = {
  readonly tool: ToolkitId;
  readonly tendy: TendyId;
  readonly garden: TendyId;
  readonly by: Hand;
};

type KeptUnfinished = Omit<Unfinished, "by"> & { readonly by: Hand | null };

const unfinishedOne = struct<KeptUnfinished>({
  tool: shaped(
    text.shape,
    (value, where, refuse) => text.decode(value, where, refuse) as ToolkitId,
  ),
  tendy: TendyIdCodec,
  garden: TendyIdCodec,
  by: nullable(handCodec),
});

const unfinishedCodec = list<KeptUnfinished>(
  filledSince({ by: null }, unfinishedOne),
);

const sameEnding = (one: Unfinished, other: Unfinished): boolean =>
  one.tool === other.tool && one.tendy === other.tendy;

type Live = {
  readonly line: LiveCall;
  readonly stop: AbortController;
  readonly settled: Promise<Answer>;
};

const UNWORN = RoleId.spelled("unworn");

const notWired = (verb: string): Answer =>
  refused("unreachable", `${verb} is not wired in the daemon yet`);

const NOT_ITS_TENDY = refused("denied", DRAWN_BY_ITS_TENDY);

const ownCodeOf = (
  tend: Tend,
  toolkit: ToolkitId | null,
  to: TendyId,
): OwnCode | null => {
  if (tend.caller.kind !== "tendy" || tend.caller.who.tendy !== to) return null;
  if (tend.madeBy.kind === "written") return { kind: "written" };
  if (tend.madeBy.kind !== "listener") return null;
  return toolkit === null
    ? { kind: "role", role: tend.caller.role }
    : { kind: "toolkit", toolkit };
};

const asTendy = <A>(
  caller: Caller,
  otherwise: NoInfer<Awaited<A>>,
  work: (tendy: TendyId) => A,
): A | Awaited<A> =>
  caller.kind === "tendy" ? work(caller.who.tendy) : otherwise;

const readsKept = (reads: Json | undefined): ReadingAt | null => {
  if (reads === undefined) return TIP;
  const read = decodeWith(readingAt, reads);
  return read.kind === "decoded" ? read.value : null;
};

const worksKept = (works: Json | undefined): StartWorks | null => {
  if (works === undefined) return GARDEN_WORKS;
  const read = decodeWith(startWorks, works);
  return read.kind === "decoded" ? read.value : null;
};

const keptOf = (part: Json | null): StartedOnce | null => {
  if (
    !isRecord(part) ||
    typeof part.tendy !== "string" ||
    typeof part.role !== "string" ||
    typeof part.brief !== "string"
  )
    return null;
  const tendy = part.tendy as TendyId;
  if (typeof part.parent !== "string" || typeof part.machine !== "string")
    return {
      kind: "before",
      tendy,
      before: {
        role: part.role,
        name: typeof part.name === "string" ? part.name : null,
        brief: part.brief,
      },
    };
  const reads = readsKept(part.reads);
  const works = worksKept(part.works);
  if (reads === null || works === null) return null;
  return {
    kind: "asked",
    tendy,
    asked: {
      role: part.role,
      parent: part.parent,
      name: typeof part.name === "string" ? part.name : null,
      brief: part.brief,
      machine: part.machine,
      route: part.route ?? null,
      reads,
      works,
    },
  };
};

export const runtime = (options: RuntimeOptions): Runtime => {
  const {
    world,
    folders,
    machine,
    build,
    builtFrom,
    registry,
    lookup,
    admit,
    turns,
    safety,
    refusing,
    heard,
    writer,
    worktree,
    fetched,
    report,
    holding,
    start,
    homeUnheard,
    end,
    moveReading,
    readingOf,
    rename,
    archived,
    above,
    endedBy,
    fate,
    takeRole,
    startable,
    opensRole,
    leaveResult,
    resultOf,
    proposeName,
    stand,
    compactItself,
    setting,
    items,
    mail,
    assign,
    fyi,
    unfyi,
    told,
    ask,
    revise,
    show,
    withdraw,
    close,
    draw,
    pressHeld,
    pageTell,
    keepPressed,
    say,
    page,
    propose,
    describe,
    erase,
    place,
    described,
    board,
    sources,
    code,
    comments,
    held,
    listened,
    stored,
    listening,
    automations,
    root,
    onMachine,
    give,
    raiseOn,
    troubles,
    openAsks,
    linked,
    settled,
    promised,
    unpromised,
    troubleOpen,
    noteFacts,
  } = options;
  const life = new AbortController();
  const live = new Map<CheckId, Live>();
  const endings = new Set<Promise<void>>();
  const starting = serially<string>().on;

  const wakingStore = (toolkit: ToolkitId): Store =>
    toldStoreOver(writer, ["tools", toolkit], (change) =>
      stored(toolkit, change),
    );
  const tendyStore = (tendy: TendyId): Store =>
    storeOver(writer, tendyStoreScope(tendy));
  const opening = (
    caller: Caller,
    madeBy: MadeBy,
    store: Store,
    toolkit: ToolkitId | null,
    permitted?: () => boolean,
  ): Opening => ({
    host: permitted ? { ...host, ...nested(permitted) } : host,
    caller,
    madeBy,
    machine,
    build,
    builtFrom,
    world,
    folders,
    store,
    toolkit,
    resources: toolkit ? options.resourcePool?.(toolkit) : undefined,
  });
  const openingKeptBy = (
    keptBy: KeptBy,
    toolkit: ToolkitId,
    caller: Caller,
    madeBy: MadeBy,
    permitted?: () => boolean,
  ): Opening =>
    opening(
      caller,
      madeBy,
      wakesLists(keptBy)
        ? wakingStore(toolkit)
        : storeOver(writer, ["tools", toolkit]),
      toolkit,
      permitted,
    );
  const openingIn = (
    toolkit: ToolkitId,
    caller: Caller,
    madeBy: MadeBy,
    permitted?: () => boolean,
  ): Opening => openingKeptBy(caller.kind, toolkit, caller, madeBy, permitted);
  const toolkitHand = (garden: TendyId, toolkit: ToolkitId): Opening =>
    openingIn(toolkit, toolkitCaller(garden), { kind: "toolkit", toolkit });
  const endingHand = (garden: TendyId, toolkit: ToolkitId): Opening =>
    openingKeptBy("ending", toolkit, toolkitCaller(garden), {
      kind: "toolkit",
      toolkit,
    });
  const selfOrBelow = (
    me: TendyId,
    tendy: TendyId,
  ): { readonly reached: boolean; readonly name: string } => {
    const entry = getTendy(lookup.now(), tendy);
    return {
      reached: tendy === me || (entry !== null && tendyAbove(entry) === me),
      name: entry?.name ?? tendy,
    };
  };

  const supervisorHand = (over: Over, madeBy: MadeBy): Opening =>
    openingIn(over.toolkit, supervisorCaller(lookup.now(), over), madeBy);

  const reviews = outages(world.clock, {
    gardenOf: (subject) => {
      const entry = getTendy(lookup.now(), subject);
      return entry === null ? subject : standsIn(entry);
    },
    isSafety: (toolkit) =>
      (registry().role(SAFETY_REVIEWER)?.tools ?? []).some(
        (call) => toolkitOf(call) === toolkit,
      ),
  });
  const checker: Checker = {
    check: async (gated) => {
      const subject = judgedAs(gated.caller, gated.madeBy)?.tendy ?? null;
      if (subject === null) return { kind: "allowed", allowed: [] };
      const code = registry();
      const over = supervisorsOver(lookup.now(), code.supervising(), subject);
      const heard = await hear(
        over,
        gated,
        (toolkit) => code.toolkit(toolkit)?.supervises?.supervisors ?? [],
        (one) => supervisorHand(one, { kind: "caller" }),
      );
      if (
        gated.gated.kind !== "tool" &&
        gated.caller.kind !== "person" &&
        heard.length === 0
      )
        return {
          kind: "refused",
          reason: nobodyRuled(
            over,
            getTendy(lookup.now(), subject)?.name ?? subject,
          ),
          by: null,
          stands: "until the person speaks",
          unjudged: true,
        };
      reviews.heard(subject, heard);
      return weigh(heard);
    },
  };
  const readList = <T>(
    decoder: Decoder<readonly T[]>,
    part: PartKey,
    words: string,
  ): readonly T[] => {
    const read = decodeWith(decoder, writer.doc().part(part) ?? []);
    if (read.kind === "decoded") return read.value;
    report(words, new Error(read.why));
    return [];
  };
  const keepList = (
    part: PartKey,
    kept: readonly Json[],
    words: string,
  ): Promise<void> =>
    writer
      .commit(
        () =>
          new Map<PartKey, Json | null>([
            [part, kept.length === 0 ? null : kept],
          ]),
      )
      .then(
        () => undefined,
        (error: unknown) => report(words, error),
      );
  const readRefused = (): readonly KeptRefusal[] =>
    readList(
      keptRefusals,
      REFUSED,
      `the calls Safety refused, kept at ${REFUSED}, do not read, so the list of refused calls starts empty`,
    );
  const keepRefused = (refusals: readonly KeptRefusal[]): Promise<void> =>
    keepList(
      REFUSED,
      refusals,
      "a call Safety refused was not kept in this daemon's state, so a restart does not list it",
    );
  const judged = gate(
    checker,
    safety,
    lookup,
    turns,
    world,
    life.signal,
    refusing,
    heard,
    { before: readRefused(), keep: keepRefused },
    {
      before: readList(
        keptVerdictsCodec,
        KEPT_COMMANDS,
        `what Safety said of commands kept in settings, at ${KEPT_COMMANDS}, does not read, so Safety judges each again when it is next needed`,
      ),
      keep: (verdicts) =>
        keepList(
          KEPT_COMMANDS,
          verdicts,
          "what Safety said of a command kept in a setting was not kept in this daemon's state, so a restart judges it again",
        ),
    },
  );
  const recentCalls = openRecentCalls(
    writer,
    world.clock,
    () => new Set(lookup.now().entries.map((entry) => entry.id)),
    report,
  );

  const answered = (answer: Answer): Settled => ({ kind: "answered", answer });

  const unreached = (why: string): Settled => ({
    kind: "failed",
    refusal: refusal("unreachable", why),
  });

  const watched = (
    signal: AbortSignal,
    permitted?: () => boolean,
  ): RunWatch => ({
    kind: "watched",
    signal,
    stopping: life.signal,
    beforeRun: () =>
      permitted && !permitted() ? refusal("denied", paused) : null,
    span: held,
    report,
  });

  const paused =
    "The program is starting, stopped, or no longer current. Wait for an active turn before making a new call.";
  const through = async (
    check: CheckId,
    claimed: Caller,
    within: ToolkitId | null,
    name: string,
    input: Json,
    madeBy: MadeBy,
    signal: AbortSignal,
    permitted: (() => boolean) | undefined,
  ): Promise<Settled> => {
    if (signal.aborted) return cancelled(signal, life.signal);
    const parsed = CallName.parse(name);
    if (parsed.kind === "refused")
      return answered(
        refused("invalid", `${name} is not a call: name it toolkit.tool`),
      );
    const call = parsed.id;
    if (permitted && !permitted()) return answered(refused("denied", paused));
    const admission = admit.admit({ caller: claimed, within, call, input });
    if (admission.kind === "refused")
      return answered({ kind: "refused", refusal: admission.refusal });
    if (signal.aborted) return cancelled(signal, life.signal);
    const caller = admission.admitted.caller;
    const code = registry();
    const tool = code.tool(call);
    if (tool === null)
      return answered(
        refused(
          {
            kind: "unknown",
            closest: closest(
              call,
              caller.role === null ? [] : (code.role(caller.role)?.tools ?? []),
            ),
          },
          unknownCallWords(call, noToolWords(call)),
        ),
      );
    const old = oldInputWords(call, input);
    if (old !== null) return answered(refused("invalid", old));
    const toolkit = toolkitOf(call);
    const ruled = await judging(
      {
        check,
        caller,
        gated: { kind: "tool", call, input, onlyReads: tool.onlyReads },
        at: nowAt(world.clock),
        madeBy,
      },
      call,
      signal,
    );
    if (ruled !== null) return ruled;
    if (permitted && !permitted()) return answered(refused("denied", paused));
    return settleTool(
      openingIn(toolkit, caller, madeBy, permitted),
      call,
      tool,
      input,
      watched(signal, permitted),
    );
  };

  const judging = async (
    gated: GatedCall,
    call: CallName,
    signal: AbortSignal,
  ): Promise<Settled | null> => {
    const judgment = await judged
      .judge(gated, signal)
      .catch((error: unknown) => {
        if (signal.aborted) return null;
        throw error;
      });
    if (judgment === null || signal.aborted)
      return cancelled(signal, life.signal);
    if (judgment.kind === "pending")
      return answered(queued(`the gate to decide ${gated.check}`, "gate"));
    if (judgment.kind === "refused")
      return answered(
        judgment.by === null
          ? refused("denied", `${call} was refused: ${judgment.reason}`)
          : refusedBy(judgment.by, call, judgment.reason),
      );
    return null;
  };

  const ruledOnMachine = async (
    tend: Tend,
    within: ToolkitId,
    machine: string,
    call: CallName,
    input: Json,
    permitted?: () => boolean,
  ): Promise<Answer> => {
    if (permitted && !permitted()) return refused("denied", paused);
    const tool = registry().tool(call);
    if (tool === null)
      return refused(
        { kind: "unknown", closest: [] },
        unknownCallWords(call, noToolWords(call)),
      );
    const check = CheckId.spelled(`check-${world.ids.mint()}`);
    const ruled = await judging(
      {
        check,
        caller: tend.caller,
        gated: { kind: "tool", call, input, onlyReads: tool.onlyReads },
        at: nowAt(world.clock),
        madeBy: tend.madeBy,
      },
      call,
      tend.signal,
    );
    if (ruled !== null) return settledAnswer(ruled);
    if (permitted && !permitted()) return refused("denied", paused);
    return onMachine(machine, within, call, input, tend.signal);
  };

  const called = async (
    caller: Caller,
    within: ToolkitId | null,
    name: string,
    input: Json,
    madeBy: MadeBy,
    from: AbortSignal | null,
    permitted?: () => boolean,
  ): Promise<Answer> => {
    const check = CheckId.spelled(`check-${world.ids.mint()}`);
    const stop = new AbortController();
    const startedAt = nowAt(world.clock);
    const signal = AbortSignal.any(
      from === null
        ? [life.signal, stop.signal]
        : [life.signal, stop.signal, from],
    );
    const settled = through(
      check,
      caller,
      within,
      name,
      input,
      madeBy,
      signal,
      permitted,
    ).catch((error: unknown): Settled => {
      report(`${name} failed in the runtime`, error);
      return unreached(`${name} failed: ${wordsOf(error)}`);
    });
    live.set(check, {
      line: { check, caller, call: name, since: startedAt },
      stop,
      settled: settled.then(settledAnswer),
    });
    try {
      const result = await settled;
      if (
        caller.who.kind === "tendy" &&
        getTendy(lookup.now(), caller.who.tendy) !== null
      ) {
        recentCalls.record(caller.who.tendy, {
          call: name,
          at: startedAt,
          outcome: callOutcomeFrom(result),
        });
      }
      return settledAnswer(result);
    } finally {
      live.delete(check);
    }
  };

  const alive = (first: StartedOnce): boolean => {
    const now = fate(first.tendy);
    return (
      now === "live" ||
      (now === "unknown" &&
        (first.kind === "before" || first.asked.machine !== machine))
    );
  };

  const startKept = async (
    scope: readonly string[],
    asked: Once,
    key: string,
    run: (claim: Claim | null) => Promise<Answer>,
  ): Promise<Answer> => {
    const part = partKey(["starts", ...scope, key]);
    const first = keptOf(writer.doc().part(part));
    if (first !== null) return startedAgain(key, first, asked, alive(first));
    return run((tendy) => [part, { tendy, ...asked }]);
  };

  const startOnce = (
    scope: readonly string[],
    asked: Once,
    key: string,
    run: (claim: Claim | null) => Promise<Answer>,
  ): Promise<Answer> => {
    const named = [...scope, key].join(" ");
    return starting(named, () => startKept(scope, asked, key, run));
  };

  const gatedStart = async (
    by: Hand,
    begun: TendyStart,
    helping: ToolkitId | null,
    pressed: Pressed | null,
    claim: Claim | null,
    fork: Forking,
  ): Promise<Answer> =>
    (begun.route === null ? homeUnheard(begun.parent) : null) ??
    start(by, begun, helping, pressed, claim, fork);

  const scopeOf = (by: Hand, made: Made): readonly string[] => {
    if (made.kind === "helping")
      return ["supervisor", made.owner, made.toolkit];
    return by.kind === "tendy" ? [by.tendy] : [by.kind];
  };

  const startKeyed = (
    by: Hand,
    made: Made,
    input: TendyStart,
    run: (bare: TendyStart, claim: Claim | null) => Promise<Answer>,
  ): Promise<Answer> => {
    const unkeyed = onceRefusal(input);
    if (unkeyed !== null) return Promise.resolve(unkeyed);
    if (input.once === null) return run(input, null);
    const bare: TendyStart = { ...input, once: null };
    return startOnce(
      scopeOf(by, made),
      onceOf(input, machine),
      input.once,
      async (claim) => {
        const answer = await run(bare, claim);
        const tendy = startedBy(answer);
        if (tendy !== null) await claimKept(writer, claim, tendy);
        return answer;
      },
    );
  };

  const helperStart = async (
    made: Extract<Made, { readonly kind: "helping" }>,
    input: TendyStart,
    claim: Claim | null,
  ): Promise<Answer> => {
    const own = registry().toolkit(made.toolkit);
    if (own === null)
      return refused(
        { kind: "unknown", closest: [] },
        `no toolkit is called ${made.toolkit}`,
      );
    if (own.supervises?.helpers.includes(input.role) !== true)
      return refused("denied", notAHelperWords(own, input.role));
    const helper: TendyStart =
      getTendy(lookup.now(), made.owner)?.reach === "limited"
        ? { ...input, reach: "limited" }
        : input;
    return (
      helperTellsRefusal(helper) ??
      helperParentRefusal(made.toolkit, made.owner, helper) ??
      briefed(helper.role, helper.reach, helper.brief, made.owner) ??
      gatedStart(TEND_HAND, helper, made.toolkit, null, claim, null)
    );
  };

  const briefed = (
    role: RoleId,
    reach: TendyReach,
    brief: string,
    under: TendyId,
  ): Answer | null => {
    const code = registry();
    if (code.role(role) === null) return null;
    return briefRefusal(
      callsPicked(code),
      holding
        .starting(role, reach, getTendy(lookup.now(), under))
        .tools.map((one) => one.call),
      role,
      brief,
    );
  };

  const unheard = (caller: Caller, to: TendyId): Answer | null => {
    if (caller.kind !== "supervisor") return null;
    const roster = lookup.now();
    if (getTendy(roster, to)?.helping === caller.toolkit) return null;
    if (
      !supervisorsOver(roster, registry().supervising(), to).some(
        (one) => one.toolkit === caller.toolkit,
      )
    )
      return null;
    return refused("denied", unheardWords(roster, caller.toolkit, to));
  };

  const mailed = async (
    tend: Tend,
    toolkit: ToolkitId | null,
    to: TendyId,
    body: string,
  ): Promise<Answer> => {
    const { caller, madeBy } = tend;
    const sent = await mail(
      mailHandOf(caller, madeBy),
      to,
      body,
      ownCodeOf(tend, toolkit, to),
    );
    // Only Tend reads what the tool of a picked option answers.
    if (madeBy.kind === "offered" && sent.kind === "refused")
      report(
        `${madeBy.toolkit} could not tell ${to} what became of a card`,
        new Error(sent.refusal.why),
      );
    return sent;
  };

  const listen = async (
    caller: Caller,
    source: ListenerSource,
  ): Promise<Answer> => {
    if (caller.kind !== "tendy") return refused("denied", ONLY_A_TENDY_LISTENS);
    const tendy = caller.who.tendy;
    if (options.locked?.(caller.role, source.id))
      return refused(
        "invalid",
        source.id +
          " is locked for all Builders. Ask the person to remove it under Locked Builder listeners in Home settings before refining it.",
      );
    if (source.every < LOOKS_AT_LEAST_MS)
      return refused(
        "invalid",
        `${source.id}: every is at least ${LOOKS_AT_LEAST_MS} ms, the shortest a listener may wait between looks, and this one is ${source.every} ms`,
      );
    const written = world.clock.now();
    let answer =
      automations(tendy) === "on"
        ? doneAll({
            listening: source.id,
            firstLook: stampOf(written + source.every),
          })
        : doneAll({ kept: source.id, looks: AUTOMATIONS_OFF });
    await writer.commit((doc) => {
      const own = writtenBy(doc, tendy);
      if (
        own.length < LISTENERS_AT_MOST ||
        own.some((one) => one.id === source.id)
      )
        return new Map<PartKey, Json | null>([
          [
            writtenPart(tendy, source.id),
            {
              every: source.every,
              when: source.when,
              then: source.then,
              sdk: SDK_INTERFACE,
            },
          ],
          [lookPart(tendy, source.id), written],
        ]);
      answer = refused(
        "invalid",
        `a Tendy holds at most ${LISTENERS_AT_MOST} listeners, and you hold ${own.length}: remove one with unlisten before you add ${source.id}`,
      );
      return new Map();
    });
    if (answer.kind === "done") listened();
    return answer;
  };

  const unlisten = async (caller: Caller, id: ListenerId): Promise<Answer> => {
    if (caller.kind !== "tendy") return refused("denied", ONLY_A_TENDY_LISTENS);
    const tendy = caller.who.tendy;
    const own = writtenBy(writer.doc(), tendy);
    if (!own.some((one) => one.id === id))
      return refused(
        {
          kind: "unknown",
          closest: closest(
            id,
            own.map((one) => one.id),
          ),
        },
        `no listener of yours is called ${id}`,
      );
    await writer.commit(
      () =>
        new Map<PartKey, Json | null>([
          [writtenPart(tendy, id), null],
          [lookPart(tendy, id), null],
        ]),
    );
    listened();
    return done("unlistened", id);
  };

  const ownRun = async (
    within: ToolkitId,
    name: string,
    input: Json,
    from: AbortSignal | null,
    sender: MachineId = machine,
  ): Promise<Answer> => {
    const parsed = CallName.parse(name);
    if (parsed.kind === "refused")
      return refused("invalid", `${name} is not a call: name it toolkit.tool`);
    const call = parsed.id;
    if (toolkitOf(call) !== within)
      return refused("denied", notItsOwnWords(within, call));
    const over = root();
    if (over === null)
      return refused(
        { kind: "unknown", closest: [] },
        `${call} is run over the root's garden, and no Home is known to this daemon yet: start Home, or ask again once the machine it runs on has listed it`,
      );
    const tool = registry().tool(call);
    if (tool === null)
      return refused(
        {
          kind: "unknown",
          closest: closest(
            call,
            Object.keys(registry().toolkit(toolkitOf(call))?.tools ?? {}).map(
              (one) => `${toolkitOf(call)}.${one}`,
            ),
          ),
        },
        unknownCallWords(call, noToolWords(call)),
      );
    // The caller below stands for Home, which another machine may never speak as.
    if (sender !== machine && tool.calledBy !== "toolkits")
      return refused("denied", notForAMachineWords(call));
    const signal = AbortSignal.any(
      from === null ? [life.signal] : [life.signal, from],
    );
    return settledAnswer(
      await settleTool(
        { ...toolkitHand(over, within), sender },
        call,
        tool,
        input,
        watched(signal),
      ),
    );
  };

  const limitedToward = (by: Hand, to: TendyId): RosterEntry | null => {
    if (by.kind !== "tendy" || by.tendy === to) return null;
    const own = getTendy(lookup.now(), by.tendy);
    return own?.reach === "limited" ? own : null;
  };

  const replyRefusal = (by: Hand): Answer | null => {
    const own = by.kind === "tendy" ? getTendy(lookup.now(), by.tendy) : null;
    return own?.reach === "limited"
      ? refused("denied", limitedReachWords(own.name, "this reply"))
      : null;
  };

  const reachRefusal = (by: Hand, to: TendyId, what: string): Answer | null => {
    const own = limitedToward(by, to);
    return own === null
      ? null
      : refused("denied", limitedReachWords(own.name, what));
  };

  const closeRefusal = (by: Hand, ask: CallId): Answer | null => {
    const asker = options.askedBy(ask);
    const own = asker === null ? null : limitedToward(by, asker);
    return own === null
      ? null
      : refused("denied", othersAskWords(own.name, ask));
  };

  const roleNow = (tendy: TendyId): RoleId =>
    getTendy(lookup.now(), tendy)?.role ?? UNWORN;

  const ownStart = (
    by: TendyId,
    garden: TendyId,
    role: RoleId,
    place: Place,
  ): TendyId | Answer => {
    const own = getTendy(lookup.now(), by);
    return (
      (own === null ? null : limitedStartRefusal(own)) ??
      givenRoleRefusal(registry(), roleNow(by), role) ??
      (place === "beside" ? garden : by)
    );
  };

  const prepareRefusal: Runtime["prepareRefusal"] = (by, draft, brief) => {
    if (by.kind === "tendy") {
      if (getTendy(lookup.now(), by.tendy) === null)
        return refused("denied", unseenWords(by.tendy));
      const ungiven = ownStart(by.tendy, by.tendy, draft.role, "inside");
      if (typeof ungiven !== "string") return ungiven;
    }
    if (brief === null) return null;
    const above = tendyAbove(draft) ?? draft.id;
    return briefed(draft.role, draft.reach, brief, above) ?? homeUnheard(above);
  };

  // The link carries whose hand it is, not who drew the press.
  const farPressRefusal = (tend: Tend, tendy: TendyId): Answer | null => {
    const entry = getTendy(lookup.now(), tendy);
    if (entry === null) return refused("gone", noDraftWords(tendy));
    return madeOf(tend).kind === "pressed" && entry.machine !== machine
      ? refused(
          "invalid",
          `a press reaches only a draft on the machine its board is on, ${machine}, and ${entry.name} is on ${entry.machine}`,
        )
      : null;
  };

  const startAs = async (
    by: Hand,
    made: Made,
    claim: Claim | null,
    input: TendyStart,
  ): Promise<Answer> => {
    const drawn =
      made.kind === "pressed"
        ? briefed(input.role, input.reach, input.brief, input.parent)
        : null;
    if (drawn !== null) return drawn;
    if (made.kind === "helping") return helperStart(made, input, claim);
    if (by.kind === "person")
      return gatedStart(
        by,
        { ...input, tells: "nobody" },
        null,
        made.kind === "pressed" ? made.pressed : null,
        claim,
        null,
      );
    if (by.kind !== "tendy")
      return notWired(
        "a start through tendies.start made by anyone but the person, a Tendy or a supervisor",
      );
    const place = tendyStartRefusal(
      lookup.now(),
      registry(),
      by.tendy,
      input,
      briefed,
    );
    if (typeof place !== "string") return place;
    return gatedStart(
      by,
      made.kind === "pressed" ? { ...input, tells: "nobody" } : input,
      null,
      null,
      claim,
      null,
    );
  };

  const madeOf = (tend: Tend): Made => {
    const caller = tend.caller;
    if (caller.kind === "supervisor")
      return { kind: "helping", toolkit: caller.toolkit, owner: caller.owner };
    return tend.madeBy.kind === "pressed"
      ? { kind: "pressed", pressed: tend.madeBy.pressed }
      : ASKED;
  };

  const startBy = async (tend: Tend, input: TendyStart): Promise<Answer> => {
    const made = madeOf(tend);
    const elsewhere = input.machine !== null && input.machine !== machine;
    if (elsewhere && made.kind === "helping")
      return refused(
        "invalid",
        `a helper runs on this machine, ${machine}, beside the toolkit that starts it: name ${machine} or no machine`,
      );
    if (elsewhere && made.kind === "pressed")
      return refused(
        "invalid",
        `a press starts its Tendy on the machine its board is on, ${machine}: draw it naming ${machine} or no machine, or on the board of a Tendy on ${input.machine} to start it there`,
      );
    return options.startIn(tend.caller.who, made, input, tend.signal);
  };

  // Each nested tool has its own admission, even if the outer action
  // already started. Carry the original permit across awaits and Resume.
  const nested = (
    permitted?: () => boolean,
  ): Pick<Host, "call" | "onMachine" | "run" | "fetch" | "keptCommand"> => {
    const beforeRun = () =>
      permitted && !permitted() ? refused("denied", paused) : null;
    return {
      call: (tend, within, call, input) =>
        called(
          tend.caller,
          within,
          call,
          input,
          tend.madeBy,
          tend.signal,
          permitted,
        ),
      onMachine: (tend, within, machine, call, input) =>
        ruledOnMachine(tend, within, machine, call, input, permitted),
      run: (tend, by, line, asked) =>
        ownCommand({ ...acts, beforeRun }, tend, by, line, asked),
      fetch: (tend, by, url) => ownFetch({ ...acts, beforeRun }, tend, by, url),
      keptCommand: async (tend, toolkit, kept) => {
        const denied = beforeRun();
        if (denied) return denied;
        const answer = await keptCommand(keptActs, tend, toolkit, kept);
        return beforeRun() ?? answer;
      },
    };
  };

  const host: Host = {
    ...nested(),
    proxied: (_tend, toolkit, tool, input) =>
      options.proxied(toolkit, tool, input),
    start: startBy,
    fork: async (tend, by, role, brief, place, name) => {
      const refusing = briefed(
        role,
        "all",
        brief,
        place === "beside" ? tend.caller.garden : by,
      );
      if (refusing !== null) return refusing;
      const parent = ownStart(by, tend.caller.garden, role, place);
      return typeof parent === "string"
        ? options.fork(by, parent, role, name, brief)
        : parent;
    },
    draft: async (tend, asked, role, name, place, cards) => {
      const by = drafterOf(asked, tend.madeBy);
      const parent =
        by.kind === "person"
          ? tend.caller.garden
          : ownStart(
              by.tendy,
              tend.caller.garden,
              role,
              asked.kind === "person" ? "beside" : place,
            );
      return typeof parent === "string"
        ? options.draft(by, parent, role, name, cards)
        : parent;
    },
    begin: async (tend, tendy, brief) =>
      farPressRefusal(tend, tendy) ??
      options.begin(tend.caller.who, madeOf(tend), tendy, brief, tend.signal),
    draftCard: async (tend, tendy, card) =>
      farPressRefusal(tend, tendy) ??
      options.draftCard(
        tend.caller.who,
        madeOf(tend),
        tendy,
        card,
        tend.signal,
      ),
    end: (tend, tendy, why) =>
      end(
        tend.caller.who,
        tendy,
        tend.caller.kind === "supervisor"
          ? `${tend.caller.toolkit} ended it: ${why}`
          : why,
      ),
    rename: (tend, tendy, name) => rename(tend.caller.who, tendy, name),
    repositories: async (_tend, by) => options.repositories(by),
    chooseRepository: async (_tend, by, garden, repository) => {
      const why = chooserRefusal(lookup.now(), by, garden);
      return why === null
        ? options.chooseRepository(garden, repository)
        : refused("denied", why);
    },
    archived: (tend) => {
      const own = actsFor(tend.caller);
      return archived().filter((one) => one.parent === own);
    },
    above: (tend, at) => above(actsFor(tend.caller), at),
    takeRole: async (tend, by, role) =>
      givenRoleRefusal(registry(), roleNow(by), role) ??
      takeRole(by, role, tend.caller.who, tend.madeBy),
    changeRole: async (tend, by, tendy, role) =>
      reachRefusal(tend.caller.who, tendy, "this change of role") ??
      givenRoleRefusal(registry(), roleNow(by), role) ??
      takeRole(tendy, role, tend.caller.who, tend.madeBy),
    leaveResult: async (_tend, within, by, outcome, words) => {
      const entry = getTendy(lookup.now(), by);
      const owed =
        entry === null
          ? null
          : resultOwedRefusal(resultsHeld(holding.holds(entry)), within);
      return owed === null
        ? leaveResult(by, outcome, words)
        : refused("denied", owed);
    },
    resultOf: (_tend, tendy) => resultOf(tendy),
    waitForResult: options.waitForResult,
    proposeName: async (_tend, by, name) => proposeName(by, name),
    stand: async (_tend, by, line) => stand(by, line),
    compact: async (_tend, by, keep) => compactItself(by, keep),
    ask: (tend, raised) => ask(tend.caller.who, raised),
    revise: (tend, revision) => revise(tend.caller.who, revision),
    show: (tend, look) => show(tend.caller.who, look),
    trouble: (_tend, toolkit, by, trouble, named) =>
      raiseOn(toolkit, by, trouble, named),
    withdraw: (tend, id, why) => withdraw(tend.caller.who, id, why),
    close: async (tend, id, why, answeredElsewhere) =>
      closeRefusal(tend.caller.who, id) ??
      close(tend.caller.who, id, why, answeredElsewhere),
    sendCards: async (tend, by, to, names, words) =>
      reachRefusal(tend.caller.who, to, "these cards") ??
      options.sendCards(by, to, names, words, tend.signal),
    mail: async (tend, toolkit, to, body) =>
      tend.caller.kind === "person" && tend.madeBy.kind === "pressed"
        ? say(to, body, tend.madeBy.pressed)
        : (reachRefusal(tend.caller.who, to, "this mail") ??
          unheard(tend.caller, to) ??
          mailed(tend, toolkit, to, body)),
    assign: async (tend, toolkit, to, words, about) =>
      reachRefusal(tend.caller.who, to, "this hand-off") ??
      unheard(tend.caller, to) ??
      assign(
        mailHandOf(tend.caller, tend.madeBy),
        to,
        words,
        about === null
          ? null
          : {
              toolkit,
              key: about.key,
              generation: about.generation,
              quiet: about.quiet === true,
            },
      ),
    settled: (tend, toolkit, to, key) =>
      settled(tend.caller.who, to, { toolkit, key }),
    promise: async (tend, toolkit, to, key, words, within, excuses) =>
      reachRefusal(tend.caller.who, to, "this promise") ??
      promised(to, {
        toolkit,
        key,
        words,
        until: stampOf(world.clock.now() + within),
        excuses,
      }),
    unpromise: async (tend, toolkit, to, key, mail) => {
      const sent =
        mail === null
          ? done("unpromised", { to, key })
          : (reachRefusal(tend.caller.who, to, "this mail") ??
            unheard(tend.caller, to) ??
            (await mailed(tend, toolkit, to, mail)));
      unpromised(
        to,
        { toolkit, key },
        mail === null || sent.kind === "refused" ? "dropped" : "mailed",
      );
      return sent;
    },
    fyi: async (tend, toolkit, to, body) =>
      reachRefusal(tend.caller.who, to, "this fyi") ??
      unheard(tend.caller, to) ??
      fyi(tend.caller.who, to, body, ownCodeOf(tend, toolkit, to)),
    unfyi: async (tend, to, id) => {
      const parsed = SayId.parse(id);
      return parsed.kind === "id"
        ? unfyi(tend.caller.who, to, parsed.id)
        : refused(
            "invalid",
            `${id} is not the id of an fyi: give the id messages.fyi answered`,
          );
    },
    draw: async (tend, toolkit, region, view) => {
      const wrong = drawnRefusal(view, inputOf);
      if (wrong !== null) return refused("invalid", wrong);
      const drawer = drawerOf(tend.caller, tend.madeBy, toolkit);
      return drawer === null
        ? NOT_ITS_TENDY
        : draw(drawer.board, region, view, drawer.made);
    },
    page: async (tend, toolkit, region, id, body) => {
      const wrong = pageRefusal(body, inputOf);
      if (wrong !== null) return refused("invalid", wrong);
      const drawer =
        tend.caller.kind === "tendy"
          ? drawerOf(tend.caller, tend.madeBy, toolkit)
          : null;
      return drawer === null
        ? NOT_ITS_TENDY
        : page(drawer.board, region, id, body, drawer.made);
    },
    propose: async (_tend, by, edit) => propose(by, edit),
    describe,
    exportBoard: options.exportBoard,
    erase: (tendy, card) => erase(tendy, card, { kind: "tendy", tendy }),
    place,
    described,
    noteFacts,
    comment: async (by, letter) =>
      reachRefusal(by, letter.to, "this comment") ??
      comments.deliver(by, letter, `tool-${world.ids.mint()}`),
    reply: async (by, thread, body) =>
      replyRefusal(by) ?? comments.reply(by, thread, body),
    resolve: comments.resolve,
    threads: comments.threads,
    board: (tend, tendy) => {
      if (!reaches(lookup.now(), tend.caller.who, tendy))
        return { kind: "refused", why: unseenBoardWords(tendy) };
      const read = board(tendy);
      return read.kind === "board"
        ? { ...read, notes: notesIn(keptText(described(tendy))) }
        : read;
    },
    sources: () => sources(),
    code: (tend) => code(tend.caller),
    listen: (tend, source) => listen(tend.caller, source),
    unlisten: (tend, id) => unlisten(tend.caller, id),
    listeners: (tend) => asTendy(tend.caller, [], listening),
    push: async (tend, by, push) => worktree.push(by, push, tend.signal),
    squash: async (tend, by, base, message, standing) =>
      worktree.squash(by, base, message, standing, tend.signal),
    rebase: async (tend, by, base, standing) =>
      worktree.rebase(by, base, standing, tend.signal),
    land: async (tend, by) => worktree.land(by, tend.signal),
    worktree: async (tend) =>
      asTendy(
        tend.caller,
        {
          kind: "none",
          why: `a ${tend.caller.kind} has no worktree of its own`,
        },
        (tendy) => worktree.here(tendy),
      ),
    fetched: (tend) => fetched(tend.caller.garden),
    moveWorktree: async (tend, tendy, to, leaving) => {
      if (tend.caller.kind === "toolkit")
        return to.kind === "off"
          ? worktree.move(tendy, to, leaving, tend.signal)
          : refused("invalid", TOOLKIT_MOVES_OFF);
      return asTendy(
        tend.caller,
        refused(
          "invalid",
          `a ${tend.caller.kind} has no worktree of its own; only a Tendy moves its worktree, or the worktree of a Tendy one level below it`,
        ),
        (me) => {
          const moved = selfOrBelow(me, tendy);
          if (moved.reached) {
            const move = () => worktree.move(tendy, to, leaving, tend.signal);
            if (tend.madeBy.kind !== "offered" || to.kind !== "branch")
              return move();
            return options.betweenTurns(
              tendy,
              `A card switched your worktree to branch ${JSON.stringify(to.branch)}.`,
              async () =>
                tend.signal.aborted
                  ? refused("gone", "The card action was cancelled.")
                  : move(),
            );
          }
          return refused(
            "denied",
            `${moved.name} is not you nor a Tendy one level below you: a worktree is moved by its own Tendy or the Tendy one level above it`,
          );
        },
      );
    },
    moveReading: async (tend, tendy, at) =>
      asTendy(
        tend.caller,
        refused("invalid", pinnedByWords(tend.caller.kind)),
        (me) => {
          const moved = selfOrBelow(me, tendy);
          return moved.reached
            ? moveReading(tendy, at, tend.signal)
            : refused("denied", notPinnedWords(moved.name));
        },
      ),
    readingOf: (tend, tendy) =>
      asTendy(
        tend.caller,
        { kind: "refused", why: pinnedByWords(tend.caller.kind) },
        (me): ReadingHere => {
          const read = selfOrBelow(me, tendy);
          return read.reached
            ? readingOf(tendy)
            : { kind: "refused", why: notReadWords(read.name) };
        },
      ),
    give: async (_tend, by, path, label) => give(by, path, label),
    setting: (tend, id) => {
      const value = setting(tend.caller.garden, id);
      if (value === null) throw new Error(undeclaredWords(id));
      return value;
    },
    computer: options.computer,
    lastWrote: (tendy) => options.lastWrote(tendy),
    items: (tend, id) => items(tend.caller.garden, id),
    roster: (tend) => seenBy(lookup.now(), tend.caller.who),
    linked: () => linkedMachines(linked()),
    holds: holding.holds,
    startable: (tend) => {
      const own = getTendy(lookup.now(), actsFor(tend.caller));
      return startable().map((one) => ({
        ...one,
        holds: holding
          .starting(one.role, own?.role === one.role ? own.reach : "all", own)
          .tools.map((tool) => tool.call),
      }));
    },
    opensRole: (tend) =>
      asTendy(tend.caller, false, (tendy) => opensRole(tendy)),
    covered: (tend) => coveredFor(lookup.now(), tend.caller),
    told: (tendy) => told(tendy),
    refused: (tend) =>
      refusedSeen(judged.refusals(), seenBy(lookup.now(), tend.caller.who)),
    supervises: (toolkit) =>
      (registry().toolkit(toolkit)?.supervises ?? null) !== null,
    pressable: (call) => toolOfCall(registry(), call)?.calledBy === "anyone",
    calls: (tend, tendy): CallsRead => {
      const entry = getTendy(lookup.now(), tendy);
      if (entry === null || !reaches(lookup.now(), tend.caller.who, tendy))
        return { kind: "refused", why: unseenCallsWords(tendy) };
      if (entry.machine !== machine)
        return { kind: "refused", why: awayCallsWords(entry, machine) };
      return { kind: "calls", calls: recentCalls.of(tendy) };
    },
    troubles: () => troubles(),
    openAsks: () => openAsks(),
    troubleOpen: (_tend, toolkit) => troubleOpen(toolkit),
  };

  const boardOf = (board: Subject): TendyId | null => {
    if (board.kind === "tendy") return board.tendy;
    return board.kind === "home" ? root() : null;
  };

  const inputOf: InputOf = (tool) => {
    const parsed = CallName.parse(tool);
    return parsed.kind === "refused"
      ? null
      : (registry().tool(parsed.id)?.input ?? null);
  };

  const pressOn = async (
    board: Subject,
    sent: Sent,
    from: AbortSignal | null,
  ): Promise<Answer> => {
    const tendy = boardOf(board);
    if (tendy === null)
      return refused(
        "invalid",
        `a press is made on a Tendy's board, and the ${board.kind} board ${board.kind === "home" ? "has no Home known to this daemon yet" : "holds none"}`,
      );
    return pressedHeld(
      tendy,
      sent.region,
      pressHeld(tendy, sent, inputOf),
      from,
    );
  };

  const drawnLimited = (drawnBy: Maker, tool: string): Answer | null => {
    if (drawnBy.kind !== "tendy") return null;
    const drawer = getTendy(lookup.now(), drawnBy.tendy);
    const call = CallName.parse(tool);
    return drawer?.reach !== "limited" ||
      (call.kind !== "refused" && holding.heldWhenLimited(call.id))
      ? null
      : refused("denied", limitedPressWords(drawer.name, tool));
  };

  const pressedHeld = async (
    tendy: TendyId,
    region: RegionId,
    held: PressHeld,
    from: AbortSignal | null,
  ): Promise<Answer> => {
    if (held.kind === "refused") return held.answer;
    const { label, tool } = held.press;
    const limited = drawnLimited(held.drawnBy, tool);
    if (limited !== null) return limited;
    const input = held.input;
    const pressed: Pressed = {
      label,
      tool,
      input,
      region,
      drawnBy: held.drawnBy,
      at: nowAt(world.clock),
    };
    const answer = await called(
      personCaller(tendy),
      null,
      tool,
      input,
      { kind: "pressed", pressed },
      from,
    );
    const ended = pressEndedOf(answer);
    await keepPressed(tendy, { pressed, ended });
    if (ended.kind === "ran") judged.pressed(tendy);
    return answer;
  };

  const tellOn = async (
    board: Subject,
    region: RegionId,
    words: string,
  ): Promise<Answer> => {
    const tendy = boardOf(board);
    if (tendy === null)
      return refused(
        "invalid",
        `a page sends words to the Tendy whose board it is on, and the ${board.kind} board ${board.kind === "home" ? "has no Home known to this daemon yet" : "holds none"}`,
      );
    const over = pageToldRefusal(words);
    return over === null
      ? pageTell(tendy, region, words)
      : refused("invalid", over);
  };

  const repositoryChosen = (garden: TendyId): boolean =>
    repositoryOf(setting(garden, REPOSITORY)) !== "";

  const ownJudged = async (
    entry: RosterEntry,
    gated: Gated,
    madeBy: MadeBy,
    signal: AbortSignal,
  ): Promise<OwnJudged> => {
    const holdsNone = programToolRefusal(
      registry(),
      entry,
      gated,
      repositoryChosen,
    );
    if (holdsNone !== null) return { kind: "refused", reason: holdsNone };
    const check = CheckId.spelled(`check-${world.ids.mint()}`);
    const call: GatedCall = {
      check,
      caller: tendyCaller(entry),
      gated,
      at: nowAt(world.clock),
      madeBy,
    };
    const judgment = await judged
      .judge(call, signal)
      .catch((error: unknown) => {
        if (signal.aborted) return null;
        throw error;
      });
    if (judgment === null) return { kind: "cancelled" };
    if (judgment.kind === "pending") return { kind: "pending", check };
    if (judgment.kind === "refused")
      return {
        kind: "refused",
        reason:
          judgment.by === null
            ? judgment.reason
            : `${judgment.by} refused it: ${judgment.reason}`,
      };
    const still = stillHeld(
      registry(),
      lookup.now(),
      entry.id,
      gated,
      repositoryChosen,
    );
    return still.kind === "allow"
      ? { kind: "allowed" }
      : { kind: "refused", reason: still.reason };
  };

  const judgeOwn = async (
    tendy: TendyId,
    gated: Gated,
    from: AbortSignal | null,
  ): Promise<GateAnswer> => {
    const entry = getTendy(lookup.now(), tendy);
    if (entry === null) return { kind: "refuse", reason: notOnRoster(tendy) };
    const signal = AbortSignal.any(
      from === null ? [life.signal] : [life.signal, from],
    );
    const permitted = options.programAdmission(tendy);
    if (!permitted()) return { kind: "refuse", reason: paused };
    const own = await ownJudged(entry, gated, { kind: "caller" }, signal);
    if (signal.aborted || own.kind === "cancelled")
      return {
        kind: "refuse",
        reason: `the call was cancelled: ${wordsOf(signal.reason)}`,
      };
    if (own.kind === "allowed")
      return permitted()
        ? { kind: "allow" }
        : { kind: "refuse", reason: paused };
    if (own.kind === "refused") return { kind: "refuse", reason: own.reason };
    return {
      kind: "refuse",
      reason: `the gate had not decided ${own.check} when it stopped waiting, so the call did not run. Safety keeps judging it: make the same call again to wait on that judgment. Once Safety allows it, the same call runs at once for the next ${LATE_PASS_MS / 60_000} minutes, unless the person speaks first`,
    };
  };

  const acts: OwnActs = {
    stopped: life.signal,
    entry: (tendy) => getTendy(lookup.now(), tendy),
    folder: options.folderOf,
    judged: ownJudged,
  };

  const keptActs: KeptActs = {
    stopped: life.signal,
    mint: () => world.ids.mint(),
    at: () => nowAt(world.clock),
    entry: acts.entry,
    chosen: options.chosen,
    judged: judged.kept,
  };

  const readUnfinished = (): readonly Unfinished[] =>
    readList(
      unfinishedCodec,
      UNFINISHED,
      `the toolkits' ended hooks that did not finish, kept at ${UNFINISHED}, do not read, so this daemon runs none of them again`,
    ).map((one) => ({ ...one, by: one.by ?? endedBy(one.tendy) ?? TEND_HAND }));
  let unfinished = readUnfinished();
  const runningEnds = new Set<string>();
  const saidOfEnds = new Map<string, string>();

  const keptUnfinished = (
    next: readonly Unfinished[],
    words: string,
  ): Promise<void> => {
    unfinished = next;
    return keepList(
      UNFINISHED,
      unfinished as unknown as readonly Json[],
      words,
    );
  };

  const finished = async (one: Unfinished): Promise<void> => {
    if (!unfinished.some((kept) => sameEnding(kept, one))) return;
    await keptUnfinished(
      unfinished.filter((kept) => !sameEnding(kept, one)),
      `${one.tool}.ended for ${one.tendy} finished, and this daemon's state document still keeps it to run again`,
    );
  };

  const unfinishedAgain = async (one: Unfinished): Promise<void> => {
    if (unfinished.some((kept) => sameEnding(kept, one))) return;
    const next = [...unfinished, one];
    const dropped = next.slice(
      0,
      Math.max(0, next.length - UNFINISHED_AT_MOST),
    );
    dropped.forEach((old) =>
      report(
        `${old.tool}.ended for ${old.tendy} is no longer run again: ${UNFINISHED_AT_MOST} ended hooks that did not finish are kept, as many as this daemon keeps`,
        new Error(`${one.tool}.ended for ${one.tendy} did not finish after it`),
      ),
    );
    await keptUnfinished(
      next.slice(dropped.length),
      `${one.tool}.ended for ${one.tendy} did not finish, and this daemon's state document did not keep it, so a restart does not run it again`,
    );
  };

  const endOnce = async (one: Unfinished): Promise<void> => {
    const key = `${one.tool}/${one.tendy}`;
    if (runningEnds.has(key)) return;
    const toolkit = registry().toolkit(one.tool);
    if (toolkit === null) {
      report(
        `${one.tool}.ended for ${one.tendy} is not run again: no toolkit ${one.tool} is loaded`,
        new Error("its toolkit is no longer in the code"),
      );
      await finished(one);
      return;
    }
    runningEnds.add(key);
    const opened = openTend(endingHand(one.garden, one.tool));
    const over = new AbortController();
    const late = sleep(
      world.clock,
      TOOL_DEADLINE_MS,
      AbortSignal.any([over.signal, life.signal]),
    ).then(
      () =>
        Promise.reject(
          new Error(`it was still running after ${TOOL_DEADLINE_MS / 1000} s`),
        ),
      () =>
        life.signal.aborted
          ? Promise.reject(life.signal.reason)
          : new Promise<never>(() => {}),
    );
    const running = Promise.resolve().then(() =>
      toolkit.ended(opened.tend, { tendy: one.tendy, by: one.by }),
    );
    void running.finally(() => runningEnds.delete(key)).catch(() => undefined);
    try {
      await Promise.race([running, late]);
      saidOfEnds.delete(key);
      await finished(one);
    } catch (error) {
      const why = String(error);
      if (saidOfEnds.get(key) !== why)
        report(
          `What ${toolkit.name} does when ${archived().find((left) => left.id === one.tendy)?.name ?? "a Tendy"} ends did not finish, and Tend runs it again when a link connects`,
          error,
        );
      saidOfEnds.set(key, why);
      await unfinishedAgain(one);
    } finally {
      over.abort();
      opened.end();
    }
  };

  const trackedEnd = (ran: Promise<void>): void => {
    endings.add(ran);
    void ran.finally(() => endings.delete(ran)).catch(() => undefined);
  };

  const tracked = (one: Unfinished): void => trackedEnd(endOnce(one));

  // A helper this machine runs for a Tendy on another one, such as the reviewer of a command that runs here, leaves the roster with that Tendy and would go on running with nothing above it.
  const endStranded = (left: readonly Known[]): void => {
    const far = new Set(
      left
        .filter((one) => one.entry.machine !== machine)
        .map((one) => one.entry.id),
    );
    left
      .map((one) => one.entry)
      .filter(
        ({ machine: on, helping, parent }) =>
          on === machine &&
          helping !== null &&
          parent !== null &&
          far.has(parent),
      )
      .forEach((helper) => {
        const what = `ending ${helper.name}, whose Tendy ended on another machine`;
        trackedEnd(
          options.end(TEND_HAND, helper.id, "The Tendy it helped ended").then(
            (answer) => {
              if (
                answer.kind === "refused" &&
                answer.refusal.kind.kind !== "gone"
              )
                report(what, new Error(answer.refusal.why));
            },
            (error: unknown) => report(what, error),
          ),
        );
      });
  };

  const ending = (left: Known): void => {
    const code = registry();
    const by = endedBy(left.entry.id) ?? TEND_HAND;
    new Set([
      ...left.held,
      ...toolkitsInUse(code, holding, lookup.now().entries),
    ]).forEach((id) => {
      if (code.toolkit(id) !== null)
        tracked({
          tool: id,
          tendy: left.entry.id,
          garden: standsIn(left.entry),
          by,
        });
    });
  };

  const endAllAgain = (): void => {
    unfinished.forEach(tracked);
  };

  let known = new Map<TendyId, Known>();
  let lastWatchedRoster: Roster | null = null;
  let lastWatchedCode: Registry | null = null;
  let lastWatchedSettingsVer: number | null = null;
  let lastWatchedFarVer: number | null = null;
  lookup.watch((roster) => {
    const code = registry();
    const settingsVer = sectionVersion(writer.doc(), "settings/");
    const farVer = options.farVersion?.() ?? 0;
    if (
      roster === lastWatchedRoster &&
      code === lastWatchedCode &&
      settingsVer !== null &&
      settingsVer === lastWatchedSettingsVer &&
      farVer === lastWatchedFarVer
    )
      return;
    const reuseHeld =
      code === lastWatchedCode &&
      settingsVer !== null &&
      settingsVer === lastWatchedSettingsVer &&
      farVer === lastWatchedFarVer;
    const before = known;
    // What a Tendy holds also depends on the gardens above it, so when one moves or changes its role nothing is taken over.
    const moved =
      reuseHeld &&
      roster.entries.some((entry) => {
        const prev = before.get(entry.id);
        return prev !== undefined && !sameStanding(prev.entry, entry);
      });
    const nextKnown = new Map<TendyId, Known>();
    for (let i = 0; i < roster.entries.length; i += 1) {
      const entry = roster.entries[i]!;
      const prev = before.get(entry.id);
      if (reuseHeld && !moved && prev !== undefined) {
        nextKnown.set(
          entry.id,
          prev.entry === entry ? prev : { entry, held: prev.held },
        );
      } else {
        nextKnown.set(entry.id, {
          entry,
          held: holding.holds(entry).toolkits,
        });
      }
    }
    known = nextKnown;
    lastWatchedRoster = roster;
    lastWatchedCode = code;
    lastWatchedSettingsVer = settingsVer;
    lastWatchedFarVer = farVer;
    if (before.size === 0) return;
    const left: Known[] = [];
    for (const one of before.values()) {
      if (!known.has(one.entry.id)) left.push(one);
    }
    if (left.length === 0) return;
    for (const one of left) {
      if (one.entry.machine === machine) ending(one);
    }
    endStranded(left);
  }, life.signal);

  return {
    start: (by, made, claim, input) => startAs(by, made, claim, input),
    prepareRefusal,
    startKeyed,
    startBy,
    call: (tendy, call, input, signal) => {
      const entry = getTendy(lookup.now(), tendy);
      const claimed: Caller =
        entry === null
          ? {
              kind: "tendy",
              who: { kind: "tendy", tendy },
              role: UNWORN,
              garden: tendy,
            }
          : tendyCaller(entry);
      // A provider can read a delivered prompt after Stop. Gate its MCP and
      // tools.call requests independently of the person's presses and SDK work.
      return called(
        claimed,
        null,
        call,
        input,
        { kind: "caller" },
        signal,
        options.programAdmission(tendy),
      );
    },
    press: (garden, call, input, signal) => {
      const roster = lookup.now();
      if (getTendy(roster, garden) === null)
        return Promise.resolve(
          refused(
            {
              kind: "unknown",
              closest: closest(
                garden,
                roster.entries.map((entry) => entry.id),
              ),
            },
            `no garden ${garden} is on the roster`,
          ),
        );
      return called(
        personCaller(garden),
        null,
        call,
        input,
        { kind: "caller" },
        signal,
      );
    },
    pickOffered: (garden, toolkit, call, by, words) => {
      const roster = lookup.now();
      if (getTendy(roster, garden) === null)
        return Promise.resolve(
          refused("gone", `no garden ${garden} is on the roster`),
        );
      const entry = by === null ? null : getTendy(roster, by);
      const parentOf = (id: string): string | undefined =>
        getTendy(roster, id as TendyId)?.parent ?? undefined;
      if (by !== null && (entry === null || !growsFrom(parentOf, by, garden)))
        return Promise.resolve(refused("gone", notInGardenWords(by, garden)));
      return called(
        entry === null ? personCaller(garden) : tendyCaller(entry),
        null,
        call.tool,
        call.input,
        { kind: "offered", toolkit, by: garden, words },
        null,
      );
    },
    pressOn,
    pressHeld: pressedHeld,
    inputOf,
    tellOn,
    fields: (tool) => {
      const schema = inputOf(tool);
      return schema === null ? null : fieldsTaken(schema);
    },
    run: ownRun,
    judge: judgeOwn,
    notRun: judged.notRun,
    live: () => [...live.values()].map((one) => one.line),
    cancel: (check) => {
      const found = live.get(check);
      if (found === undefined) return false;
      found.stop.abort(new Error(`${check} was cancelled by its id`));
      return true;
    },
    journal: () => judged.journal(),
    outages: () => reviews.now((subject) => safety(subject) === "reviewing"),
    allowOnce: (check, by) => judged.allowOnce(check, by),
    answerKept: (value, allows, by) => judged.answerKept(value, allows, by),
    dismiss: (check, by) => judged.dismiss(check, by),
    toolkitHand: toolkitHand,
    supervisorHand,
    tendyHand: (entry, from, madeBy) =>
      from.kind === "toolkit"
        ? openingIn(from.toolkit, tendyCaller(entry), madeBy)
        : opening(tendyCaller(entry), madeBy, tendyStore(entry.id), null),
    endAgain: async (connected, signal) => {
      connected(endAllAgain, signal);
      endAllAgain();
      while (!signal.aborted) {
        await sleep(world.clock, ASK_AGAIN_MS, signal).catch(() => undefined);
        if (!signal.aborted) endAllAgain();
      }
    },
    stop: async () => {
      life.abort(new Error("the daemon is stopping"));
      await Promise.allSettled([
        ...[...live.values()].map((one) => one.settled),
        ...endings,
      ]);
      await recentCalls.end();
    },
  };
};
