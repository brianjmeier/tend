import { withEffort } from "../kit/model-order";
import { shownNameOf } from "../../../../packages/view/src/index";
import { answersHere } from "../asks/answer-sheet";
import { useOnPhone, useTouched } from "../screen/on-screen";
import { AskLine } from "../talks/ask-line";
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import type {
  Client,
  Refused,
  Waits,
} from "../../../../packages/client/src/index";
import {
  SETTINGS_TOPICS,
  isDraftState,
  accountNamed,
  orderChange,
  modelIdentity,
  roleNameIn,
  providerId,
  sameModelAccount,
  type ProviderChoice,
  type ModelOrder,
  type ModelOptions,
  COMPACTING,
  factsOf,
  isCompacting,
  isImage,
  OWN_SIGN_IN,
  ranModelOf,
  untilWords,
  heldLimitWords,
  isLongMessage,
  longMessageFile,
  pointedLine,
  SayId,
  UploadId,
  type CallId,
  type Pointed,
  type Answer,
  type KeptProgram,
  type ModelOffer,
  type PickEntry,
  type Returned,
  type Effort,
  type Goes,
  type PickedCredential,
  type PinnedOn,
  type ProgramCan,
  type ProgramCommand,
  type ProgramWidget,
  type QueuedSay,
  type Row,
  type RunsOn,
  type TendyId,
  type Until,
  type WaitingCall,
} from "../../../../packages/protocol/src/index";
import {
  boxAnswerOf,
  clearAllsOf,
  tendyAsks,
  turnOpen,
} from "../../../../packages/view/src/asks";
import { isShown } from "../../../../packages/view/src/backyards";
import { machineWords } from "../../../../packages/view/src/machines";
import { MoveGarden } from "../spawn/move";
import { movableRow } from "../../../../packages/view/src/fill";
import {
  type Acts,
  type BoxAnswer,
  type Data,
  type Tendy,
} from "../../../../packages/view/src/index";
import { Begin } from "../kit/begin";
import { readsHomeCopy } from "../../../../packages/view/src/set-up";
import { stampOf, type Ids } from "../../../../packages/world/src/index";
import {
  isAboutTendy,
  isWaiting,
  procedureWords,
} from "../../../../packages/view/src/waiting";
import {
  admit,
  attachmentLabel,
  DRAFT_CHANGED,
  failureWords,
  FILES_CHANGED,
  keptSlots,
  MAX_ATTACHED_FILES,
  MESSAGE_NOT_ATTACHED,
  NO_ROOM_FOR_MESSAGE,
  pickedOf,
  slotMime,
  slotName,
  TOO_MANY_FILES,
  TOO_MANY_IMAGES,
  attaching,
  type Attaching,
  type FilePorts,
  type Slot,
} from "../composer/attachments";
import {
  type SavedDraft,
  quotePrefix,
  replyOf,
  restoredDraft,
  savedDraft,
  withQuotes,
} from "../composer/quotes";
import { isCommandLine, tendCommandsFor } from "../composer/commands";
import { namingIn } from "../comments/naming";
import { fallenOf, movedOf, type Shown } from "../composer/fallen";
import { kindIn, shownIn } from "../kit/program-mark";
import { providerWords } from "../kit/provider-picker";
import {
  earPortsOf,
  HEARD_NOTHING,
  STOPPED_HIDDEN,
  talkingOf,
  unseenWords,
  WENT_TO_HOME,
  type Sighting,
} from "../composer/talk";
import {
  Composer,
  FORKS_CLOSED,
  NO_CARRY_ON,
  type BoxCommand,
  type CarryOn,
  type Commands,
  type Forks,
  type Route,
  type RouteShown,
} from "../composer/composer";
import { skillsLineOf } from "../composer/skills";
import { historyStep, type HistoryBrowse } from "../composer/history";
import { useBoxCommands, type Boxes } from "./use-box-commands";
import type { ComposerCommand } from "../composer/keys";
import type { Platform } from "../shell/keys";
import { useSent } from "./use-sent";
import {
  loadStash,
  saveStash,
  stashDiscard,
  stashRestore,
  stashToggle,
} from "../composer/stash";
import type { Place } from "../shell/tabs";
import { placeholderOf } from "../composer/placeholder";
import {
  NO_PRINT_LINE,
  printLineOf,
  paidOn,
  type PrintLine,
} from "../composer/print-line";
import type { Notice } from "../kit/refusal";
import { FileChip } from "../kit/file-chip";
import { NoticePlace } from "../notice-place";
import { cx, Icon } from "../kit/icons";
import { FOCUS_RING, Press } from "../kit/primitives";
import { useEvery, useTimers } from "../kit/timers";
import { fromPress } from "../kit/dropdown";
import {
  NOT_STARTED,
  OPENS_ON_ROUTE,
  READING,
  RoutePicker,
  type PickerOpens,
  type RouteChoice,
  type RunsNow,
} from "../kit/route-picker";
import { noticeOf, outcomeOf, toldOf, pickModel } from "../outcome";
import {
  fileMachineOf,
  WordsContext,
  type Outside,
} from "../transcript/markdown";
import { useTendyRefs } from "../transcript/tendy-refs";
import type {
  Carried,
  LetterWaits,
  ProgramOf,
  SlotShown,
} from "../transcript/rows";
import { TailLoader, type Leaves } from "../transcript/tail-loader";
import {
  NO_BACK,
  TranscriptView,
  type Back,
  type Mine,
} from "../transcript/transcript";
import { RESTING, type Working } from "../transcript/work-stretch";
import { Guard, IN_PLACE } from "../descriptions/could-not-draw";
import { useSelection } from "../descriptions/selection";
import { useVisibility, useWhenShownAgain } from "../transcript/visibility";
import { WholesContext } from "../transcript/wholes";
import { NotesContext, type Note, type Notes } from "../transcript/diff";
import { PlacesContext } from "../transcript/places";
import { usePlaces } from "../comments/aim";
import { useCardsBeside } from "../transcript/cards";
import {
  ANSWER_FIRST,
  noted,
  notesIntoDraft,
  HeldNotes,
  withoutNote,
} from "./notes";
import { type Caption } from "../transcript/turns";
import { atWords, type ViewerClock } from "../transcript/turn-time";
import { lastRead, useHosting, type Hosting } from "./hosting";
import { modelPicks, type ModelPicks } from "./model-picks";
import { useReach } from "../kit/offered";
import {
  commandOffered,
  type Offered,
} from "../../../../packages/view/src/offered";
import { DropTarget, useFileDrop } from "./file-drop";
import {
  aheadOf,
  canTakeBack,
  nameOfAhead,
  standing,
  type Send,
  type Sends,
} from "./outgoing";
import { escStops, useStop, type Stops } from "./stop";
import { SharedContext } from "../phone/share";
import { draftWithout } from "./draft";
import { useKeptDraft, type BoxKeeper } from "./use-draft";
import { useLive } from "./use-live";
import { nameIn, useTendyWholes } from "./transcript";
import { starterOpener, useAbove } from "./above";
import { MakeRoom } from "../descriptions/seats";
import { FinderContext, useFinder } from "../transcript/finding";
import { useFolded, Widgets } from "./widgets";
import { useStartingOn } from "../use-machine-links";
import { discarded, waitsToStart } from "./upload";
import type { Outbox, TakenBack as BroughtBack } from "./outbox";
import {
  beforeThePoint,
  EDIT_AFTER_RUN,
  NO_FORK,
  pointsOf,
  pressed,
  refusedBack,
  restoredOf,
  RESTORING,
  settledBack,
  unsettled,
  waited,
  wentBack,
  type GoingBack,
  type Point,
} from "./go-back";
import { NewHome } from "../first-home";
import { SetupTour } from "../setup-tour";
import { Banner } from "../kit/banner";
import { MachineAwayBanner, retryOf, useMachineAway } from "../reach/away";
import { machineSignInCalls } from "../reach/sign-in";
import { CallCard } from "../asks/call-card";
import { SaidSettings } from "../asks/said-settings";
import { ClearPress, ClearTogether } from "../asks/clear-all";
import { WAITS } from "../kit/waits";

export type Held = {
  readonly draft: string;
  /** Keeps the draft on the computer. Null until the chat is first opened. */
  readonly keeper: BoxKeeper | null;
  readonly quotes: readonly string[];
  readonly files: readonly Slot[];
  readonly takenBack: BroughtBack | null;
  readonly goingBack: GoingBack | null;
  readonly notes: readonly Note[];
};

export const NOTHING_HELD: Held = {
  draft: "",
  keeper: null,
  quotes: [],
  files: [],
  takenBack: null,
  goingBack: null,
  notes: [],
};

const joined = (parts: readonly string[]): string =>
  parts.filter((part) => part.trim() !== "").join("\n\n");

const backTogether = (taken: readonly BroughtBack[]): BroughtBack => ({
  words: joined(taken.map((one) => one.words)),
  slots: taken.flatMap((one) => one.slots),
});

export const together = (taken: readonly Returned[]): BroughtBack =>
  backTogether(
    taken.map(({ words, files }) => ({ words, slots: keptSlots(files) })),
  );

export const intoBox = (held: Held, taken: BroughtBack): Held => {
  if (held.draft.trim() === "")
    return {
      ...held,
      draft: taken.words,
      files: [...held.files, ...taken.slots],
    };
  return {
    ...held,
    takenBack: backTogether([
      held.takenBack ?? { words: "", slots: [] },
      taken,
    ]),
  };
};

export const restored = (held: Held): Held => ({
  ...held,
  draft:
    quotePrefix(held.quotes) +
    joined([held.takenBack?.words ?? "", replyOf(held)]),
  files: [...held.files, ...(held.takenBack?.slots ?? [])],
  takenBack: null,
});

const shownSlot = (slot: Slot): SlotShown => ({
  key: slot.key,
  ...factsOf(slot.kind === "attached" ? slot.file : slot.picked),
  state:
    slot.kind === "attaching"
      ? {
          kind: "attaching",
          part: Math.floor((100 * slot.sent) / slot.picked.sizeBytes),
          stalled: slot.stalled,
        }
      : { kind: slot.kind },
});

const carriedOf = (slots: readonly Slot[]): Carried => ({
  kind: "slots",
  slots: slots.map(shownSlot),
});

const takenLabel = (slot: Slot): string =>
  slot.kind === "attached" ? attachmentLabel(slot.file) : slotName(slot);

const sameKeys = (left: readonly Slot[], right: readonly Slot[]): boolean =>
  left.length === right.length &&
  left.every((slot, at) => slot.key === right[at]?.key);

const staleOf = (
  at: Held,
  box: readonly Slot[],
  words: string,
): string | null => {
  if (!sameKeys(at.files, box)) return FILES_CHANGED;
  return at.draft.trim() !== words ? DRAFT_CHANGED : null;
};

const runsOnOf = (hosting: Hosting): RunsOn | null =>
  lastRead(hosting)?.runsOn ?? null;

const printedOf = (
  hosting: Hosting,
  now: number,
  clock: ViewerClock,
): PrintLine => {
  const read = lastRead(hosting);
  if (read === null) return NO_PRINT_LINE;
  const on = read.runsOn;
  const program =
    on === null ? "The program" : shownIn(read.programs, on.program);
  const account =
    on === null || on.credential === null ? null : accountNamed(on.credential);
  const kind = on === null ? null : kindIn(read.programs, on.program);
  return printLineOf(
    read.facts,
    read.usage,
    read.limit,
    {
      program,
      account,
      paid: paidOn(kind, on?.credential ?? null),
    },
    now,
    clock,
  );
};

export const waitingWords = (
  until: Until,
  now: number,
  zone: string,
  machine: string,
): string => {
  if (until.kind === "signIn")
    return `Waiting for a sign-in: ${until.account} is signed out on ${machine}. Settings › ${SETTINGS_TOPICS.accounts} signs it in.`;
  return `Waiting for an agent: ${untilWords(until, stampOf(now), zone)}`;
};

const steersOf = (hosting: Hosting): boolean =>
  lastRead(hosting)?.can.steer ?? true;

const FIND_LINE = /^\/find(?:\s+(.+))?$/s;

const NOTHING_KNOWN: ProgramCan = { steer: false, compact: false };

const commandsOf = (hosting: Hosting, offered: Offered): Commands => {
  const read = lastRead(hosting);
  const can = read?.can ?? NOTHING_KNOWN;
  const listed: readonly ProgramCommand[] = read?.commands ?? [];
  const on = read?.runsOn ?? null;
  const foot = on === null ? null : skillsLineOf(on.program, listed);
  return {
    tend: tendCommandsFor(can).filter((row) => commandOffered(row.id, offered)),
    program: listed.map((command) => ({
      id: command.name,
      description: command.description,
    })),
    foot,
  };
};

const widgetsOf = (hosting: Hosting): readonly ProgramWidget[] =>
  lastRead(hosting)?.widgets ?? [];

const STOPPED = "Tend stopped during this turn.";

type Continuing = {
  readonly going: boolean;
  readonly offered: boolean;
  readonly press: () => void;
};

const carryOnOf = (continuing: Continuing): CarryOn => {
  if (continuing.going) return { kind: "going" };
  return continuing.offered
    ? { kind: "offered", onContinue: continuing.press }
    : NO_CARRY_ON;
};

export const NO_EFFORT = "The program has not described its effort yet.";

export const COMPACT_AFTER_RUN = "Compact after the current run settles.";

export const NO_RELOAD = "The program declares no reload command.";

export const RELOAD_AFTER_RUN = "Reload after the current run settles.";

const reloadWaits = (busy: string): string =>
  `Wait for the program to finish ${busy} before reloading.`;

type Stepped = { readonly on: RunsOn; readonly effort: Effort };

const keptOf = (hosting: Hosting): readonly KeptProgram[] =>
  lastRead(hosting)?.programs ?? [];

const shownRoute = (
  on: RunsOn | null,
  kept: KeptProgram | null,
  stepped: Stepped | null,
  ran: string | null,
): Route | null => {
  if (on === null) return null;
  const shown = {
    ...on,
    program: kept?.shown ?? on.program,
    ran,
    kind: kept?.kind ?? null,
  };
  return stepped === null || stepped.on !== on
    ? shown
    : { ...shown, effort: stepped.effort };
};

const heldWords = (
  hosting: Hosting,
  now: number,
  zone: string,
): string | null => {
  const limit = lastRead(hosting)?.limit ?? null;
  if (limit === null) return null;
  return heldLimitWords(limit, stampOf(now), zone);
};

const runsNowOf = (
  on: RunsOn | null,
  route: Route | null,
  held: string | null,
): RunsNow =>
  on === null || route === null
    ? NOT_STARTED
    : {
        kind: "runs",
        program: on.program,
        credential: on.credential,
        model: route.model,
        ran: route.ran,
        effort: route.effort,
        held,
      };

// Reuse just the display label for the same connection, Tendy, role and
// machine until its new hosting read lands. Commands still use live data.
const recentRoutes = new WeakMap<ModelPicks, Route>();
const routeShownOf = (
  hosting: Hosting,
  route: Route | null,
  list: ModelPicks,
  options: ModelOptions | undefined,
): RouteShown => {
  if (hosting.kind === "reading") {
    const current = options?.current;
    const program = options?.catalog.entries.find(
      (e) => e.name === current?.program,
    );
    const kept =
      recentRoutes.get(list) ??
      shownRoute(current ?? null, program ?? null, null, null);
    return kept ? { kind: "chosen", route: kept } : { kind: "reading" };
  }
  if (hosting.kind === "unread") return { kind: "unread", why: hosting.why };
  if (route === null) return { kind: "none" };
  const on = runsOnOf(hosting);
  if (options?.providers && on) {
    const view = options.providers;
    const lock = view.personal?.lock ?? view.defaults.lock;
    const live = providerWords(options, {
      program: on.program,
      credential: on.credential ?? OWN_SIGN_IN,
    });
    const fixed = lock ? providerWords(options, lock.account) : null;
    route = {
      ...route,
      provider: live.name + (live.metered ? " · Metered" : ""),
      locked: fixed
        ? fixed.name + (fixed.endpoint ? " · " + fixed.endpoint : "")
        : null,
    };
  }
  return hosting.kind === "stale"
    ? { kind: "stale", route, why: hosting.why }
    : { kind: "chosen", route };
};

const offerIn = (
  entries: readonly PickEntry[],
  on: RunsOn,
  model: string,
  options?: ModelOptions,
): ModelOffer | null => {
  if (options?.providers) {
    const account = {
      program: on.program,
      credential: on.credential ?? OWN_SIGN_IN,
    };
    return (
      options.providers.connections
        .find((c) => sameModelAccount(account, c.account))
        ?.offers.find((m) => m.id === model) ?? null
    );
  }
  return (
    entries
      .find((entry) => entry.name === on.program)
      ?.models?.listed?.models.find((offer) => offer.id === model) ?? null
  );
};

export const effortStep = (
  levels: readonly Effort[],
  at: Effort | null,
  delta: 1 | -1,
): Effort | null => {
  if (at === null) return null;
  const from = levels.indexOf(at);
  return levels[(from + delta + levels.length) % levels.length] ?? null;
};

export type { BoxOrder, Boxes } from "./use-box-commands";

const forkLabel = (words: string): string => words.replace(/\s+/g, " ").trim();

const pending = (going: GoingBack | null): boolean =>
  going !== null && !going.answered;

const lastSaid = (rows: readonly Row[]): number =>
  rows.filter((one) => one.row.kind === "person").at(-1)?.n ?? -1;

const choiceOf = (on: PinnedOn | null): RouteChoice => {
  if (on === null || on.kind === "order" || on.kind === "choice")
    return { kind: "garden" };
  if (on.kind === "ladder") return { kind: "ladder", ladder: on.ladder };
  if (on.kind === "model")
    return { kind: "model", pool: on.pool, model: on.model, effort: on.effort };
  return { kind: "picked", picked: on.route };
};

const chosenOf = (hosting: Hosting): RouteChoice | null => {
  const read = lastRead(hosting);
  return read === null ? null : choiceOf(read.pinned);
};

const pinnedCredential = (hosting: Hosting, on: RunsOn): PickedCredential => {
  if (on.credential !== null) return on.credential;
  const chosen = chosenOf(hosting);
  return chosen !== null &&
    chosen.kind === "picked" &&
    chosen.picked.program === on.program
    ? chosen.picked.credential
    : OWN_SIGN_IN;
};

const saysWaiting = (
  waiting: readonly WaitingCall[],
  tendy: TendyId,
): readonly WaitingCall[] =>
  waiting.filter(
    (call) =>
      (call.procedure === "tendies.say" || call.procedure === "overlay.say") &&
      isWaiting(call) &&
      isAboutTendy(call, tendy),
  );

const heldCall = (sends: Sends, call: WaitingCall): boolean =>
  sends.some(
    (send) => send.travel.kind === "waits" && send.travel.call === call.id,
  );

const inLine = (queued: readonly QueuedSay[]): readonly QueuedSay[] => [
  ...queued.filter((one) => one.waits.kind === "steering"),
  ...queued.filter((one) => one.waits.kind !== "steering"),
];

const messagesWords = (
  count: number,
  machine: string,
  starting: boolean,
): string =>
  `${count === 1 ? "1 message waits" : `${count} messages wait`} for ${starting ? `${machine} to start` : `the link to ${machine}`}.`;

function SaysWaiting({
  count,
  machine,
  starting,
}: {
  readonly count: number;
  readonly machine: string;
  readonly starting: boolean;
}) {
  return (
    <p
      role="status"
      data-waiting-says=""
      className="m-0 flex items-center gap-[6px] pt-2 text-meta text-muted"
    >
      <span className="text-faint">
        <Icon name="clock" size={14} />
      </span>
      {messagesWords(count, machine, starting)}
    </p>
  );
}

function TakenBack({
  taken,
  onRestore,
}: {
  readonly taken: BroughtBack;
  readonly onRestore: () => void;
}) {
  return (
    <div
      role="status"
      data-taken-back=""
      className="flex min-w-0 flex-col gap-1 px-[6px] pt-2 text-meta text-muted"
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 truncate">Taken back: “{taken.words}”</span>
        <Press kind="ghost" icon="restore" onClick={onRestore}>
          Restore
        </Press>
      </div>
      {taken.slots.length === 0 ? null : (
        <div className="flex flex-wrap gap-1" data-taken-files="">
          {taken.slots.map((slot) => (
            <FileChip key={slot.key} icon="paperclip" label={takenLabel(slot)}>
              {takenLabel(slot)}
            </FileChip>
          ))}
        </div>
      )}
    </div>
  );
}

export const LOST_WORDS = "The connection dropped — reconnecting";

export const ANSWER_TAKES_WORDS =
  "This answer accepts text only. Remove the attachments before answering.";

export type Asked =
  | "shown"
  | "left to the garden"
  /** Those named stand somewhere else in the same window. */
  | { readonly shownBut: readonly CallId[] };

export type Transcript = "shown" | "hidden";

export type TalkProps = {
  readonly asked: Asked;
  readonly transcript: Transcript;
  readonly client: Client;
  readonly ids: Ids;
  readonly data: Data;
  readonly tendy: Tendy;
  readonly now: number;
  readonly viewer: ViewerClock;
  readonly outside: Outside;
  readonly leaves: Leaves;
  readonly notice: (notice: Notice) => void;
  readonly held: Held;
  readonly onHeld: (change: (held: Held) => Held) => void;
  readonly onSettings: (garden: TendyId) => void;
  readonly stashAt: Place;
  readonly outbox: Outbox;
  readonly readingAt: Place;
  readonly boxes: Boxes;
  readonly stops: Stops;
  readonly onAct: Acts;
  readonly files: FilePorts;
  readonly platform: Platform;
  readonly pointing: Pointing;
  readonly sighting: Sighting | null;
  /** Whether the chat looks open while what the person types goes to another app. */
  readonly lostKeyboard: boolean;
};

export function Talk({
  asked,
  transcript: drawsTranscript,
  client,
  ids,
  data,
  tendy,
  now,
  viewer,
  outside,
  leaves,
  notice,
  held: heldHere,
  onHeld: hold,
  onSettings,
  stashAt,
  outbox,
  readingAt,
  boxes,
  stops,
  onAct,
  files,
  platform,
  pointing,
  sighting,
  lostKeyboard,
}: TalkProps) {
  const onHeld = useCallback<TalkProps["onHeld"]>(
    (change) =>
      hold((was) => {
        const next = change(was);
        if (next.quotes.length === 0 || next.draft === was.draft) return next;
        return next.draft.startsWith(quotePrefix(next.quotes))
          ? next
          : { ...next, quotes: [] };
      }),
    [hold],
  );
  const {
    transcript,
    open,
    queued,
    interrupted,
    lost,
    redial,
    history,
    earlier,
    read: readPage,
    pin,
    epoch,
  } = useLive(client, tendy.id);
  const above = useAbove(
    client,
    tendy.id,
    transcript.kind === "read" && !history.earlier,
    starterOpener(data, onAct),
  );
  const finder = useFinder(client, tendy.id, transcript);
  const makeRoom = useContext(MakeRoom);
  const find = (words: string | null): void => {
    finder.open(words);
    makeRoom();
  };
  const wholes = useTendyWholes(client, tendy.id);
  const {
    offered: offers,
    tellsTheLine,
    machineWords: machineWordsHere,
  } = useReach();
  const [moving, setMoving] = useState(false);
  const movable = useMemo(
    () => (offers.tendTendies ? movableRow(data, now, tendy.id) : null),
    [offers.tendTendies, tendy.id, data, now],
  );
  const incoming = useContext(SharedContext)?.draft ?? null;
  const shared = tendy.parent === null ? incoming : null;
  const timers = useTimers();
  const list = modelPicks(client.call, tendy, timers);
  const [opened, setOpened] = useState<ModelPicks | null>(null);
  const latestModels = useSyncExternalStore(list.watch, list.last);
  const picking = opened === list ? latestModels : null;
  const canPick = offers.pickPrograms && shared === null;
  useLayoutEffect(() => {
    if (canPick && list.last().kind !== "read") void list.read();
  }, [canPick, list]);
  const { hosting, again: hostAgain } = useHosting(
    client,
    tendy.id,
    data,
    offers.readHosting,
  );
  const rows = transcript.kind === "read" ? transcript.rows : [];
  useEffect(() => outbox.open(tendy.id), [outbox, tendy.id]);
  const version = useSyncExternalStore(outbox.watch, outbox.version);
  const held = useMemo<Held>(
    () => ({ ...heldHere, files: heldHere.files.map(outbox.slotNow) }),
    [heldHere, outbox, version],
  );
  const settling = standing(rows, queued, data.waiting);
  const lane = outbox.lane(tendy.id);
  const sends = settling(lane);
  const moved = sends !== lane;
  const says = saysWaiting(data.waiting, tendy.id);
  const unheld = says.filter((call) => !heldCall(sends, call));
  const waitsOn = says[0]?.machine ?? null;
  const waitsLinked =
    offers.openFiles &&
    data.machines.some(
      (one) => one.kind === "connected" && one.machine === waitsOn,
    );
  const starting = useStartingOn(
    client.call,
    useEvery(),
    waitsLinked ? waitsOn : null,
  );

  useEffect(() => {
    if (moved) outbox.settle(tendy.id, standing(rows, queued, data.waiting));
  }, [moved, rows, queued, data.waiting, outbox, tendy.id]);

  const refused = (why: string) => notice({ words: why, tone: "error" });

  const drafting = useKeptDraft(client, tendy.id, lost, {
    draft: held.draft,
    keeper: held.keeper,
    changed: (draft) => onHeld((now) => ({ ...now, ...restoredDraft(draft) })),
    holds: (one) => onHeld((now) => ({ ...now, keeper: one })),
    refused,
  });
  const sentBefore = useSent(client, tendy.id, lastSaid(rows));
  const browse = useRef<HistoryBrowse | null>(null);
  const [stash, setStashHeld] = useState<readonly SavedDraft[]>(() =>
    loadStash(stashAt),
  );
  const setStash = (next: readonly SavedDraft[]): void => {
    setStashHeld(next);
    saveStash(stashAt, next);
  };

  const asks = tendyAsks(data, tendy.id, now);
  const onPhone = useOnPhone();
  const touched = useTouched();
  // On a phone every ask is a line over the field. An iPad draws what no sheet can answer as its card.
  const lined = asks.filter(
    (ask) =>
      (onPhone && asked === "left to the garden") ||
      (touched && answersHere(data, ask)),
  );
  const unlined = asks.filter((ask) => !lined.includes(ask));
  const asksHere =
    typeof asked === "string"
      ? unlined
      : unlined.filter(({ ask }) => !asked.shownBut.includes(ask));
  const clearTogether = clearAllsOf(asksHere);
  const boxAnswer = touched ? null : boxAnswerOf(data, tendy.id);

  const typedFor = useRef<BoxAnswer | null>(null);
  useEffect(() => {
    if (held.draft === "") typedFor.current = null;
    else if (typedFor.current === null) typedFor.current = boxAnswer;
  });

  const answerFromBox = (answer: BoxAnswer, words: string): void => {
    const shown =
      typedFor.current?.ask === answer.ask ? typedFor.current : answer;
    typedFor.current = null;
    const answering = Promise.resolve(
      onAct({
        kind: "answer",
        ask: answer.ask,
        version: shown.version,
        replies: [{ kind: "words", words }],
      }),
    );
    void answering.then(
      () =>
        onHeld((now) => ({
          ...now,
          draft: draftWithout(now.draft, words),
        })),
      () => undefined,
    );
  };

  const latest = useRef(held);
  latest.current = held;

  const attachSlot = async (slot: Attaching): Promise<void> => {
    const ended = await outbox.attach(tendy.id, slot);
    const boxed = latest.current.files.some((one) => one.key === slot.key);
    if (ended?.kind !== "failed" || !boxed) return;
    refused(ended.why);
    onHeld((was) => ({
      ...was,
      files: was.files.filter((one) => one.key !== slot.key),
    }));
  };

  const attach = (chosen: readonly File[]): void => {
    const box = latest.current.files;
    const {
      chosen: admitted,
      refusedImages,
      refusedFiles,
    } = admit(chosen, {
      files: box.length,
      images: box.filter((slot) => isImage({ mimeType: slotMime(slot) }))
        .length,
    });
    if (refusedImages > 0) refused(TOO_MANY_IMAGES);
    if (refusedFiles > 0) refused(TOO_MANY_FILES);
    const started = admitted.flatMap((file) => {
      const read = pickedOf(file, files.read);
      if (read.kind === "refused") {
        refused(read.why);
        return [];
      }
      return [attaching(UploadId.spelled(ids.mint()), read.picked)];
    });
    if (started.length === 0) return;
    onHeld((was) => ({ ...was, files: [...was.files, ...started] }));
    started.forEach((slot) => void attachSlot(slot));
  };

  const remove = (key: string): void => {
    const boxed = latest.current.files.find((one) => one.key === key);
    onHeld((was) => ({
      ...was,
      files: was.files.filter((one) => one.key !== key),
    }));
    if (boxed === undefined) return;
    const slot = outbox.slotNow(boxed);
    if (slot.kind !== "attached") return outbox.unattach(tendy.id, slot);
    void discarded(client.call, tendy.id, slot.file).then((why) => {
      if (why !== null) refused(why);
    });
  };

  const dispatch = (
    words: string,
    goes: Goes,
    pointed: readonly Pointed[],
    sight: number | null,
    slots: readonly Slot[],
  ): void => {
    outbox.send(tendy.id, {
      id: SayId.spelled(ids.mint()),
      way: "talk",
      words,
      goes,
      pointed,
      sight,
      slots,
    });
  };

  const backing = useRef(false);

  const sendOff = (
    words: string,
    goes: Goes,
    slots: readonly Slot[],
    clears: boolean,
    sight: number | null,
  ): void => {
    browse.current = null;
    setBackRefusal(null);
    const cards = isCommandLine(words) ? [] : pointing.cards;
    if (backing.current || pending(latest.current.goingBack))
      return onHeld((was) =>
        waited(was, {
          key: ids.mint(),
          words,
          goes,
          pointed: cards,
          sight,
          slots,
        }),
      );
    if (clears) onHeld((was) => ({ ...was, draft: "", files: [] }));
    dispatch(words, goes, cards, sight, slots);
  };

  const go = (words: string, goes: Goes, slots: readonly Slot[]): void =>
    sendOff(words, goes, slots, true, null);

  const talking = useMemo(
    () => talkingOf(earPortsOf(client.call), timers),
    [client, timers],
  );
  const listening = useSyncExternalStore(talking.watch, talking.listening);
  const visibility = useVisibility();
  // A notice runs out on the clock, also while nobody can see it.
  useWhenShownAgain(listening, () =>
    notice({ words: STOPPED_HIDDEN, tone: "info" }),
  );
  const quiet = useCallback(() => {
    if (talking.listening()) void talking.press();
  }, [talking]);
  useEffect(() => {
    const unwatch = visibility.watch((seen) => {
      if (seen === "hidden") quiet();
    });
    return () => {
      unwatch();
      quiet();
    };
  }, [quiet, visibility]);
  const speak = async (): Promise<void> => {
    const preparing = outbox.untilStop(tendy.id);
    preparing.addEventListener("abort", quiet, { once: true });
    const heard = await talking.press();
    preparing.removeEventListener("abort", quiet);
    if (preparing.aborted) return;
    if (heard.kind === "refused") return refused(heard.why);
    if (heard.kind === "silent")
      return notice({ words: HEARD_NOTHING, tone: "info" });
    if (heard.kind === "home")
      return notice({ words: WENT_TO_HOME, tone: "info" });
    if (heard.kind !== "said") return;
    const sight = sighting === null ? null : await sighting();
    if (preparing.aborted) return;
    if (sight?.kind === "refused")
      notice({ words: unseenWords(sight.why), tone: "info" });
    sendOff(
      heard.words,
      "now",
      [],
      false,
      sight?.kind === "seen" ? sight.n : null,
    );
  };

  const sendLong = async (words: string, goes: Goes): Promise<void> => {
    const box = latest.current.files;
    if (box.length >= MAX_ATTACHED_FILES) return refused(NO_ROOM_FOR_MESSAGE);
    const folded = longMessageFile(words, ids.mint());
    const { bytes, name, mimeType } = folded;
    const read = pickedOf(
      new File([bytes.slice()], name, { type: mimeType }),
      files.read,
    );
    if (read.kind === "refused") return refused(MESSAGE_NOT_ATTACHED);
    // The generated file is part of this send. Other files belong to the draft.
    const preparing = outbox.untilStop(tendy.id);
    const file = attaching(UploadId.spelled(ids.mint()), read.picked);
    const cancel = () => outbox.unattach(tendy.id, file);
    preparing.addEventListener("abort", cancel, { once: true });
    const slot = await outbox.attach(tendy.id, file);
    preparing.removeEventListener("abort", cancel);
    if (preparing.aborted) return;
    if (slot?.kind !== "attached") return refused(MESSAGE_NOT_ATTACHED);
    const at = latest.current;
    const stale = staleOf(at, box, words);
    if (stale !== null) {
      outbox.unattach(tendy.id, slot);
      return refused(stale);
    }
    go(folded.words, goes, [...at.files, slot]);
  };

  const send = (goes: Goes) => {
    if (foundFromBox()) return;
    const words = held.draft.trim();
    if (words.length === 0 && held.files.length === 0) return;
    if (held.files.length === 0 && ranHere(words)) return;
    if (boxAnswer !== null && goes === "now") {
      if (held.quotes.length > 0)
        return refused(
          "Remove the quote or stash this reply before answering the question.",
        );
      if (held.files.length > 0) return refused(ANSWER_TAKES_WORDS);
      return answerFromBox(boxAnswer, held.draft);
    }
    if (isLongMessage(words)) return void sendLong(words, goes);
    go(words, goes, held.files);
  };

  const sendShared = (): void => {
    const given = shared?.handOver() ?? null;
    if (given === null) return;
    outbox.send(tendy.id, {
      ...given,
      way: "share",
      goes: "after",
      pointed: [],
      sight: null,
    });
  };

  const bringBack = (send: Send): void => {
    const taken = outbox.takeBack(tendy.id, send.id);
    if (taken === null) return;
    onHeld((was) => intoBox(was, taken));
    // Stop paused these uploads. Take back makes them draft files again.
    if (send.travel.kind === "failed")
      for (const slot of taken.slots)
        if (slot.kind === "attaching") void attachSlot(slot);
  };

  const [backRefusal, setBackRefusal] = useState<string | null>(null);
  const [forking, setForking] = useState(false);
  const settled = !unsettled(tendy.state, queued.length);
  const going = held.goingBack;
  const pointed =
    transcript.kind === "read" && epoch !== null && settled && going === null
      ? pointsOf(rows)
      : [];

  useEffect(() => {
    if (going !== null && settledBack(going, epoch))
      onHeld((was) => ({ ...was, goingBack: null }));
  }, [going, epoch, onHeld]);

  const stashed = (words: string): void =>
    setStash([...loadStash(stashAt), words]);

  const answeredBack = (at: GoingBack, words: string): void => {
    onHeld((was) => wentBack(was, at, words));
    if (at.was.trim() !== "") stashed(at.was.trim());
    at.waiting.forEach((one) =>
      dispatch(one.words, one.goes, one.pointed, one.sight, one.slots),
    );
  };

  const goBack = async (row: number, words: string): Promise<void> => {
    if (backing.current || pending(latest.current.goingBack) || epoch === null)
      return;
    if (!settled) return refused(EDIT_AFTER_RUN);
    backing.current = true;
    browse.current = null;
    setBackRefusal(null);
    onHeld((was) => pressed(was, row, words, epoch));
    const going = client
      .call("tendies.goBack", { tendy: tendy.id, row })
      .then(restoredOf);
    const unseen = await drafting.replacing(
      words,
      going.then((one) => {
        if (one.kind === "wentBack") return one;
        return one.mayBeDone ? "no answer" : "refused";
      }),
    );
    const restored = await going;
    if (unseen !== null) stashed(unseen);
    backing.current = false;
    const at = latest.current;
    const now = at.goingBack;
    if (now === null) return;
    if (restored.kind === "wentBack") return answeredBack(now, restored.words);
    onHeld((was) => refusedBack(was, now));
    setBackRefusal(restored.why);
  };

  const goBackRef = useRef(goBack);
  goBackRef.current = goBack;
  const pointedKey = pointed.map((one) => one.n).join(",");
  const back: Back = useMemo(
    () =>
      offers.editSent
        ? {
            points: new Set(pointed.map((one) => one.n)),
            press: (row, words) => void goBackRef.current(row, words),
          }
        : NO_BACK,
    [offers.editSent, pointedKey],
  );

  const forkRows = (points: readonly Point[]) =>
    [...points].reverse().map((one) => ({
      key: String(one.n),
      label: forkLabel(one.words),
      choose: () => {
        setForking(false);
        void goBack(one.n, one.words);
      },
    }));

  const forks: Forks = forking
    ? {
        kind: "open",
        rows: forkRows(pointed),
        onClose: () => setForking(false),
      }
    : FORKS_CLOSED;

  const fork = (): void => {
    if (!settled || pending(latest.current.goingBack))
      return refused(EDIT_AFTER_RUN);
    if (pointed.length === 0) return refused(NO_FORK);
    setForking(true);
  };

  const steer = async (id: SayId): Promise<void> => {
    const why = noticeOf(
      await client.call("tendies.steer", { tendy: tendy.id, id }),
    );
    if (why !== null) refused(why);
  };

  const takeBack = async (id: SayId): Promise<void> => {
    const outcome = outcomeOf(
      await client.call("tendies.withdraw", { tendy: tendy.id, id }),
    );
    if (outcome.kind !== "answer") return refused(outcome.why);
    if (outcome.answer.kind === "refused")
      return refused(outcome.answer.refusal.why);
    const taken = together([outcome.answer]);
    onHeld((was) => intoBox(was, taken));
  };

  const captionOf = (send: Send): Caption => {
    const { id, slots, travel } = send;
    const onTakeBack = canTakeBack(send) ? () => bringBack(send) : null;
    const onRetry = () => outbox.retry(tendy.id, id);
    const onDelete =
      onTakeBack === null ? () => outbox.forget(tendy.id, id) : null;
    if (travel.kind === "failed")
      return {
        kind: "failed",
        why: travel.why,
        unconfirmed: send.handed,
        onRetry,
        onTakeBack,
        onDelete,
      };
    if (travel.kind === "paused")
      return { kind: "paused", onResume: onRetry, onTakeBack };
    if (travel.kind === "sending") return { kind: "sending" };
    if (travel.kind === "accepted") return { kind: "none" };
    if (travel.kind === "waits")
      return {
        kind: "waits",
        words: starting
          ? waitsToStart(travel.machine)
          : `Waits for the link to ${travel.machine}`,
      };
    if (travel.kind === "retrying")
      return { kind: "retrying", holdup: travel.holdup, onTakeBack };
    if (slots.some((slot) => slot.kind === "failed"))
      return {
        kind: "unattached",
        why: failureWords(slots),
        onRetry,
        onWithout: () => outbox.sendWithout(tendy.id, id),
        onTakeBack,
        onDelete,
      };
    const coming = slots.flatMap((slot) =>
      slot.kind === "attaching" ? [slot.stalled] : [],
    );
    const holdup = coming.find((one) => one !== null) ?? null;
    if (holdup !== null) return { kind: "retrying", holdup, onTakeBack };
    if (coming.length > 0) return { kind: "attaching", onTakeBack };
    const ahead = aheadOf(sends, id);
    if (ahead === null) return { kind: "sending" };
    return {
      kind: "behind",
      waitsFor: nameOfAhead(ahead),
      onNow: () => outbox.sendNow(tendy.id, id),
      onTakeBack,
    };
  };

  const steers = steersOf(hosting);

  const queuedCaption = (one: QueuedSay): Caption => {
    if (one.waits.kind === "steering") return { kind: "steering" };
    const onTakeBack = offers.editSent ? () => void takeBack(one.id) : null;
    if (one.waits.kind === "held")
      return {
        kind: "held",
        holds: { kind: "waits", waitsFor: one.waits.waitsFor },
        onTakeBack,
      };
    if (one.waits.kind === "fyi")
      return { kind: "held", holds: { kind: "unread" }, onTakeBack };
    return {
      kind: "queued",
      onSteer: steers ? () => void steer(one.id) : null,
      onTakeBack,
    };
  };

  const letterWaits = (one: QueuedSay): LetterWaits => {
    if (one.waits.kind === "steering") return { kind: "steering" };
    if (one.waits.kind === "fyi") return { kind: "fyi" };
    return {
      kind: "waiting",
      onSteer:
        steers && one.waits.kind === "queued" ? () => void steer(one.id) : null,
    };
  };

  const queuedMine = (one: QueuedSay): Mine =>
    one.from.kind === "person"
      ? {
          kind: "words",
          key: one.id,
          words: one.words,
          carried: { kind: "sent", files: one.files },
          pointed: one.pointed,
          caption: queuedCaption(one),
        }
      : {
          kind: "letter",
          key: one.id,
          from: one.from,
          words: one.words,
          about: one.about,
          waits: letterWaits(one),
        };

  const mineRef = useRef({ queuedMine, captionOf });
  mineRef.current = { queuedMine, captionOf };
  const sentMeanwhile = going?.waiting;
  const waitingGoing = useMemo(
    () =>
      sentMeanwhile?.map((one) => ({
        ...one,
        slots: one.slots.map(outbox.slotNow),
      })),
    [sentMeanwhile, outbox, version],
  );
  const mine: readonly Mine[] = useMemo(
    () => [
      ...inLine(queued).map((one) => mineRef.current.queuedMine(one)),
      ...sends.map((one): Mine => ({
        kind: "words",
        key: one.id,
        words: one.words,
        carried: carriedOf(one.slots),
        pointed: [],
        caption: mineRef.current.captionOf(one),
      })),
      ...(waitingGoing ?? []).map((one): Mine => ({
        kind: "words",
        key: one.key,
        words: one.words,
        carried: carriedOf(one.slots),
        pointed: [],
        caption: { kind: "sending" },
      })),
    ],
    [queued, sends, waitingGoing, steers, offers.editSent, starting],
  );

  const [opens, setOpens] = useState<PickerOpens>(OPENS_ON_ROUTE);
  const [routeRefusal, setRouteRefusal] = useState<string | null>(null);
  const [stepped, setStepped] = useState<Stepped | null>(null);
  const runsOn = runsOnOf(hosting);
  const kept = keptOf(hosting);
  const programOf: ProgramOf = useCallback(
    (program) => kept.find((one) => one.name === program) ?? null,
    [kept],
  );
  const read = lastRead(hosting);
  const route = shownRoute(
    runsOn,
    runsOn === null ? null : programOf(runsOn.program),
    stepped,
    ranModelOf(read?.facts ?? []),
  );
  useEffect(() => {
    if (hosting.kind === "reading") return;
    if (canPick && hosting.kind === "read" && route !== null)
      recentRoutes.set(list, route);
    else recentRoutes.delete(list);
  }, [canPick, hosting, list, route]);
  const programShown: Shown = {
    name: (program) => programOf(program)?.shown ?? program,
    kind: (program) => programOf(program)?.kind ?? null,
  };
  const [seenUpTo, setSeenUpTo] = useState<number | null>(null);
  if (seenUpTo === null && transcript.kind === "read")
    setSeenUpTo(rows.at(-1)?.n ?? -1);
  const fallen = fallenOf(
    read?.steps ?? [],
    read?.limit ?? null,
    movedOf(rows, seenUpTo, programShown),
    now,
    viewer,
    programShown,
  );

  const openPicker = (): void => {
    setOpens(OPENS_ON_ROUTE);
    setOpened(list);
    setRouteRefusal(null);
    void list.read();
  };

  const pinned = async (
    call: Promise<Answer | Refused | Waits>,
    what: string,
  ): Promise<void> => {
    const told = toldOf(await call, what);
    if (told !== null && told.tone === "error")
      return setRouteRefusal(told.words);
    if (told !== null) return notice(told);
    hostAgain();
  };

  const applyProvider = async (value: ProviderChoice | null) => {
    const result = await pickModel(client.call, {
      tendy: tendy.id,
      change: value ? { kind: "choice", ...value } : { kind: "inherit" },
    });
    const told = toldOf(result, "Changing the model for " + tendy.name);
    if (!told) {
      hostAgain();
      void list.refresh();
    }
    return told;
  };
  const applyOrder = async (
    order: ModelOrder | null,
    options: ModelOptions,
  ) => {
    const result = await pickModel(client.call, {
      tendy: tendy.id,
      change: orderChange(order, options.inherited),
    });
    const told = toldOf(result, "Changing what " + tendy.name + " runs on");
    if (told !== null) return told;
    if (
      order?.models?.[0]?.model &&
      order.models[0].model !== options.order.models?.[0]?.model
    ) {
      const model = order.models[0].model;
      const entry = options.catalog.entries.find((e) =>
        e.models?.listed?.models.some((m) => m.id === model),
      );
      if (entry) list.host.recents.note({ model, program: entry.name });
    }
    hostAgain();
    void list.refresh();
    return null;
  };
  const stepEffort = async (delta: 1 | -1): Promise<void> => {
    if (hosting.kind === "stale") return refused(NO_EFFORT);
    if (runsOn === null || route === null || route.model === null) return;
    const picks = await list.read();
    if (picks.kind !== "read") return;
    const offer = offerIn(
      picks.pickable.entries,
      runsOn,
      route.model,
      picks.options,
    );
    if (offer === null) return;
    const next = effortStep(
      offer.efforts,
      offer.efforts.find((level) => level === route.effort) ??
        offer.defaultEffort,
      delta,
    );
    if (next === null) return;
    setStepped({ on: runsOn, effort: next });
    setRouteRefusal(null);
    const providers = picks.options?.providers;
    if (providers && !(providers.legacy && picks.options?.custom)) {
      const connection = providers.connections.find((c) =>
        sameModelAccount(c.account, {
          program: runsOn.program,
          credential: runsOn.credential ?? OWN_SIGN_IN,
        }),
      );
      if (!connection) return;
      const result = await applyProvider({
        model: modelIdentity(
          runsOn.program,
          offer,
          providers.matches,
          providerId(picks.options!.machine, connection),
        ),
        effort: next,
        lock: providers.personal?.lock ?? null,
      });
      if (result) {
        setStepped(null);
        return setRouteRefusal(result.words);
      }
      return;
    }
    const nextOrder =
      picks.options &&
      withEffort(
        picks.options.order,
        picks.pickable.entries,
        { program: runsOn.program, model: offer.id, effort: route.effort },
        next,
      );
    if (typeof nextOrder === "string") {
      setStepped(null);
      return setRouteRefusal(nextOrder);
    }
    const told =
      picks.options && nextOrder
        ? await applyOrder(nextOrder, picks.options)
        : toldOf(
            await client.call("tendies.pin", {
              tendy: tendy.id,
              on: {
                kind: "route",
                route: {
                  program: runsOn.program,
                  credential: pinnedCredential(hosting, runsOn),
                  model: offer.id,
                  effort: next,
                },
              },
            }),
            procedureWords("tendies.pin", tendy.name),
          );
    if (told !== null && told.tone === "error") {
      setStepped(null);
      return setRouteRefusal(told.words);
    }
    if (told !== null) notice(told);
    if (!picks.options) hostAgain();
  };

  const openEffort = async (): Promise<void> => {
    if (runsOn === null || route === null || route.model === null)
      return refused(NO_EFFORT);
    const picks = await list.read();
    const offer =
      picks.kind === "read"
        ? offerIn(picks.pickable.entries, runsOn, route.model, picks.options)
        : null;
    if (offer === null || offer.efforts.length === 0) return refused(NO_EFFORT);
    setRouteRefusal(null);
    setOpens({
      kind: "effort",
      program: runsOn.program,
      model: offer.id,
      effort: offer.efforts.find((level) => level === route.effort) ?? null,
    });
    setOpened(list);
  };

  const compact = async (): Promise<void> => {
    if (tendy.state.kind === "working" && !isCompacting(tendy.state))
      return refused(COMPACT_AFTER_RUN);
    const why = noticeOf(
      await client.call("tendies.compact", { tendy: tendy.id }),
    );
    if (why !== null) refused(why);
  };

  const reload = (): void => {
    if (
      !(lastRead(hosting)?.commands ?? []).some(
        (command) => command.name === "reload",
      )
    )
      return refused(NO_RELOAD);
    if (isCompacting(tendy.state)) return refused(reloadWaits(COMPACTING));
    if (tendy.state.kind === "working") return refused(RELOAD_AFTER_RUN);
    go("/reload", "after", []);
  };

  const local: Readonly<Record<string, () => void>> = {
    "/compact": () => void compact(),
    "/reload": reload,
    "/model": () => {
      if (picking === null) openPicker();
    },
    "/effort": () => void openEffort(),
    "/fork": fork,
  };

  // It is never the Tendy's to read, so what else the box holds stays there for the next message.
  const foundFromBox = (): boolean => {
    const finds = FIND_LINE.exec(replyOf(held).trim());
    if (finds === null) return false;
    browse.current = null;
    onHeld((was) => ({ ...was, draft: quotePrefix(was.quotes) }));
    find(finds[1]?.replace(/\s+/g, " ") ?? null);
    return true;
  };

  const ranHere = (words: string): boolean => {
    const run = local[words];
    if (run === undefined || !commandOffered(words.slice(1), offers))
      return false;
    browse.current = null;
    onHeld((was) => ({ ...was, draft: "" }));
    run();
    return true;
  };

  const onBox = (command: BoxCommand): boolean => {
    if (command.kind === "effort") {
      if (offers.pickPrograms) void stepEffort(command.delta);
      return true;
    }
    if (command.kind === "stash") {
      const next = stashToggle(savedDraft(held), stash);
      browse.current = null;
      onHeld((now) => ({ ...now, ...restoredDraft(next.draft) }));
      setStash(next.stash);
      return true;
    }
    const recalled = historyStep(
      sentBefore,
      browse.current,
      savedDraft(held),
      command.delta,
    );
    if (recalled === null) return false;
    browse.current = recalled.browse;
    onHeld((now) => ({ ...now, ...restoredDraft(recalled.draft) }));
    return true;
  };

  const restore = (index: number): void => {
    const next = stashRestore(savedDraft(held), stash, index);
    browse.current = null;
    onHeld((now) => ({ ...now, ...restoredDraft(next.draft) }));
    setStash(next.stash);
  };

  const choose = (choice: RouteChoice): void => {
    setOpened(null);
    if (choice.kind === "garden")
      return void pinned(
        client.call("tendies.unpin", { tendy: tendy.id }),
        procedureWords("tendies.unpin", tendy.name),
      );
    const on: PinnedOn =
      choice.kind === "ladder"
        ? { kind: "ladder", ladder: choice.ladder }
        : choice.kind === "model"
          ? {
              kind: "model",
              pool: choice.pool,
              model: choice.model,
              effort: choice.effort,
            }
          : { kind: "route", route: choice.picked };
    void pinned(
      client.call("tendies.pin", { tendy: tendy.id, on }),
      procedureWords("tendies.pin", tendy.name),
    );
  };

  const surface = useRef<HTMLElement | null>(null);
  const places = usePlaces(data, tendy.id);
  const focusMessage = (): void => {
    const field = surface.current?.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Message"]',
    );
    if (!field) return;
    field.focus({ preventScroll: true });
    field.setSelectionRange(field.value.length, field.value.length);
  };
  const notes = useMemo(
    (): Notes => ({
      quote:
        boxAnswer !== null || shared !== null
          ? null
          : (words) => {
              const at = latest.current;
              if (!at.quotes.includes(words)) {
                const next = withQuotes(at, [...at.quotes, words]);
                if (isLongMessage(next.draft)) {
                  refused(
                    "This quote would exceed the 16 KiB draft limit. Select a shorter passage.",
                  );
                  return false;
                }
                browse.current = null;
                onHeld((was) => ({ ...was, ...next }));
              }
              focusMessage();
              return true;
            },
      collect: (note) => {
        onHeld((was) => ({ ...was, notes: noted(was.notes, note) }));
        return true;
      },
    }),
    [onHeld, boxAnswer, shared, notice],
  );

  const removeQuote = (index: number): void => {
    onHeld((was) => ({
      ...was,
      ...withQuotes(
        was,
        was.quotes.filter((_, at) => at !== index),
      ),
    }));
    focusMessage();
  };

  const notesIntoBox = (): void => {
    const at = latest.current;
    if (at.notes.length === 0 || boxAnswer !== null) return;
    const made = notesIntoDraft(at.draft, at.notes);
    if (made.kind === "refused") return refused(made.why);
    browse.current = null;
    onHeld((was) => ({ ...was, draft: made.draft, notes: [] }));
    focusMessage();
  };

  const working = tendy.state.kind === "working";
  const compacting = isCompacting(tendy.state);
  const turnLive = turnOpen(data, tendy.id);
  const stopper = useStop(
    stops,
    client,
    tendy.id,
    turnLive,
    outbox.stop,
    (withdrawn) => onHeld((was) => intoBox(was, together(withdrawn))),
    refused,
  );
  const stoppable = turnLive || queued.length > 0;
  const escapeStops = escStops(
    offers.stopTurns,
    data,
    tendy.id,
    stops.now(tendy.id),
  );

  const folded = useFolded();
  const [goingOn, setGoingOn] = useState(false);
  const carryOn = async (): Promise<void> => {
    setGoingOn(true);
    const why = noticeOf(
      await client.call("tendies.continue", { tendy: tendy.id }),
    );
    setGoingOn(false);
    if (why !== null) refused(why);
    hostAgain();
  };
  const nothingOnTheWay =
    sends.length === 0 &&
    queued.length === 0 &&
    unheld.length === 0 &&
    !pending(going);
  const cutOff = lastRead(hosting)?.continues ?? false;
  const fresh = useContext(NewHome);
  const firstTalk =
    fresh !== null && fresh.home === tendy.id && drawsTranscript === "shown";
  const invited =
    firstTalk &&
    fresh.failure === null &&
    transcript.kind === "read" &&
    rows.length === 0 &&
    !history.earlier &&
    !working &&
    open.length === 0 &&
    asks.length === 0 &&
    nothingOnTheWay &&
    !lost;
  const offered =
    offers.continueTurns &&
    cutOff &&
    !working &&
    asks.length === 0 &&
    boxAnswer === null &&
    nothingOnTheWay;
  const carriedOn = carryOnOf({
    going: goingOn,
    offered,
    press: () => void carryOn(),
  });

  const boxed = (
    command: Exclude<ComposerCommand, { readonly kind: "mark" }>,
  ) => {
    if (shared !== null) {
      if (
        command.kind === "send" ||
        command.kind === "follow-up" ||
        command.kind === "queue"
      )
        sendShared();
      return;
    }
    if (command.kind === "send") return send("now");
    if (command.kind === "follow-up" || command.kind === "queue")
      return send(working ? "after" : "now");
    if (command.kind === "abort") return stopper.press();
    onBox(command);
  };
  useBoxCommands(boxes, tendy.id, (command) => {
    if (command.kind === "find") {
      find(null);
      return true;
    }
    if (command.kind === "move") {
      if (movable === null) return false;
      setMoving(true);
      return true;
    }
    if (command.kind === "mark" || (command.kind === "abort" && !escapeStops))
      return false;
    boxed(command);
    return true;
  });
  const { isDraggingFiles, dropHandlers } = useFileDrop(
    offers.attachFiles && shared === null ? attach : () => {},
  );
  const cards = useCardsBeside();
  const goToAsk = (ask: (typeof asks)[number]): void => {
    if (cards !== null) return cards.goAsk(ask.ask);
    const root = surface.current?.closest('[role="tabpanel"]') ?? document;
    const card = root.querySelector<HTMLElement>(`[data-call="${ask.key}"]`);
    if (card === null) return;
    card.tabIndex = -1;
    card.scrollIntoView?.({ block: "nearest" });
    card.focus({ preventScroll: true });
  };
  const tendyRefs = useTendyRefs(data.tendies, onAct);
  const here = data.machines.some(
    (one) => one.kind === "here" && one.machine === tendy.machine,
  );
  const away = useMachineAway(data.machines, tendy.machine);
  const moveHome = (): void =>
    void client.call("tendies.claimHome", {}).then((called) => {
      const why = noticeOf(called);
      if (why !== null) notice({ words: why, tone: "error" });
    });
  const opensFiles = offers.openFiles;
  const machine = useMemo(
    () =>
      opensFiles
        ? fileMachineOf(tendy.machine, here, async () => {
            const outcome = outcomeOf(await client.call("machines.links", {}));
            return outcome.kind === "answer" ? outcome.answer : [];
          })
        : null,
    [client, tendy.machine, here, opensFiles],
  );
  const wordsContext = useMemo(
    () => ({ ...outside, notice, tendies: tendyRefs, machine }),
    [outside, notice, tendyRefs, machine],
  );
  const nameOf = useMemo(() => nameIn(data), [data]);
  const paging = useMemo(
    () => ({ history, earlier, read: readPage, pin }),
    [history, earlier, readPage, pin],
  );
  const shownTranscript = useMemo(
    () =>
      transcript.kind === "read" && going !== null
        ? { kind: "read" as const, rows: beforeThePoint(rows, going) }
        : transcript,
    [transcript, going, rows],
  );
  const transcriptGiven = useMemo(
    () => [transcript, rows, going],
    [transcript, rows, going],
  );
  const transcriptWorking: Working = useMemo(
    () => (working && !compacting ? { kind: "working", leaves } : RESTING),
    [working, compacting, leaves],
  );
  return (
    <WordsContext.Provider value={wordsContext}>
      <section
        ref={surface}
        aria-label={`Conversation with ${tendy.name}`}
        className="relative grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)_fit-content(50%)_auto] touch:grid-rows-[minmax(0,1fr)_fit-content(68%)_auto]"
        data-conversation-surface=""
        {...dropHandlers}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !escapeStops || event.defaultPrevented)
            return;
          event.preventDefault();
          stopper.press();
        }}
      >
        {isDraggingFiles && offers.attachFiles ? <DropTarget /> : null}
        <div className="flex min-h-0 flex-col">
          {away === null ? null : (
            <MachineAwayBanner
              away={away}
              name={machineWords(tendy.machine)}
              retry={
                offers.reconnectMachines
                  ? retryOf(
                      client.call,
                      data.machines,
                      tendy.machine,
                      (words) => notice({ words, tone: "error" }),
                    )
                  : null
              }
              signIn={
                offers.signInMachines
                  ? machineSignInCalls(client.call, tendy.machine)
                  : null
              }
              moveHome={
                offers.moveHome && readsHomeCopy(data, tendy.id)
                  ? moveHome
                  : null
              }
            />
          )}
          {lost && away === null && tellsTheLine ? (
            <Banner press={{ label: "Retry", icon: "retry", onPress: redial }}>
              {LOST_WORDS}
            </Banner>
          ) : null}
          {firstTalk && fresh.failure !== null && rows.length === 0 ? (
            <Banner
              press={{
                label: "Open settings",
                icon: "settings",
                onPress: () => onSettings(tendy.id),
              }}
            >
              {fresh.failure}
            </Banner>
          ) : null}
          {invited ? (
            <SetupTour
              client={client}
              data={data}
              home={tendy}
              asksSenses={offers.senses && platform === "mac"}
              onYours={focusMessage}
              onAsk={(words) => dispatch(words, "now", [], null, [])}
            />
          ) : null}
          <WholesContext.Provider value={wholes}>
            <NotesContext.Provider value={notes}>
              <PlacesContext.Provider value={places}>
                {drawsTranscript === "hidden" ? null : (
                  <Guard
                    name="The transcript"
                    given={transcriptGiven}
                    failing={IN_PLACE}
                  >
                    <FinderContext.Provider value={finder.finding}>
                      <TranscriptView
                        label={`Transcript with ${tendy.name}`}
                        transcript={shownTranscript}
                        open={open}
                        working={transcriptWorking}
                        interrupted={interrupted}
                        mine={mine}
                        nameOf={nameOf}
                        programOf={programOf}
                        now={now}
                        viewer={viewer}
                        paging={paging}
                        above={above}
                        back={back}
                        kept={readingAt}
                      />
                    </FinderContext.Provider>
                  </Guard>
                )}
              </PlacesContext.Provider>
            </NotesContext.Provider>
          </WholesContext.Provider>
        </div>
        {drawsTranscript === "hidden" ? null : (
          <NoticePlace
            stands="beside a message box"
            className="absolute inset-x-4 inset-y-0 z-[4] row-start-1 row-end-2 mx-auto max-w-[800px] justify-end *:max-h-44"
          />
        )}
        <div
          className="row-span-2 grid min-h-0 grid-cols-[minmax(0,1fr)] grid-rows-subgrid px-5 touch:px-4"
          data-composer-column=""
        >
          <div className="mx-auto min-h-0 w-full max-w-[800px] overflow-y-auto">
            {unlined.length > 0 &&
            asked === "left to the garden" &&
            drawsTranscript !== "hidden" ? (
              <Guard name="The asks" given={[unlined]} failing={IN_PLACE}>
                <div
                  data-conversation-ask-links=""
                  className="flex min-w-0 flex-col gap-1.5 pt-2"
                >
                  <ClearTogether
                    alls={clearTogether}
                    said="press"
                    onAct={onAct}
                  />
                  {unlined.map((ask) => (
                    <div
                      key={ask.key}
                      className="flex min-w-0 flex-wrap items-start gap-1.5"
                    >
                      <button
                        type="button"
                        data-ask-link={ask.key}
                        className={cx(
                          "flex min-w-0 flex-1 cursor-pointer items-start gap-2 rounded-press border-0 px-2.5 py-1.5 text-left touch:min-h-11 touch:items-center text-ui font-medium hover:bg-hover",
                          WAITS.line,
                          FOCUS_RING,
                        )}
                        onClick={() => goToAsk(ask)}
                      >
                        <span className={cx("mt-[2px] flex-none", WAITS.glyph)}>
                          <Icon name="arrow_ur" size={14} />
                        </span>
                        <span className="min-w-0 [overflow-wrap:anywhere]">
                          {ask.title}
                        </span>
                      </button>
                      <ClearPress
                        clear={ask.clear}
                        run={() => void onAct(ask.clear.act)}
                        disabled={false}
                      />
                    </div>
                  ))}
                </div>
              </Guard>
            ) : null}
            {asksHere.length > 0 && asked !== "left to the garden" ? (
              <Guard name="The asks" given={[asksHere]} failing={IN_PLACE}>
                <div
                  data-conversation-asks=""
                  className="min-h-0 divide-y divide-line overflow-y-auto pt-2"
                >
                  <ClearTogether
                    alls={clearTogether}
                    said="press"
                    onAct={onAct}
                  />
                  {asksHere.map((ask) => (
                    <CallCard
                      key={ask.key}
                      call={ask}
                      onAct={onAct}
                      opens={false}
                      rows={SaidSettings}
                    />
                  ))}
                </div>
              </Guard>
            ) : null}
            {unheld.length > 0 ? (
              <SaysWaiting
                count={unheld.length}
                machine={unheld[0]!.machine}
                starting={starting}
              />
            ) : null}
            {compacting || (!working && queued.length > 0) ? (
              <div className="pt-2 @container">
                <TailLoader
                  word={
                    compacting && tendy.state.kind === "working"
                      ? tendy.state.verb
                      : "working"
                  }
                  still={compacting}
                  leaves={leaves}
                />
              </div>
            ) : null}
            {pending(going) ? (
              <p
                role="status"
                data-going-back=""
                className="m-0 pt-2 text-meta text-muted"
              >
                {RESTORING}
              </p>
            ) : null}
            {backRefusal === null ? null : (
              <p
                role="alert"
                data-back-refusal=""
                className="m-0 pt-2 text-meta text-red"
              >
                {backRefusal}
              </p>
            )}
            <HeldNotes
              notes={held.notes}
              waits={boxAnswer === null ? null : ANSWER_FIRST}
              onRemove={(at) =>
                onHeld((was) => ({ ...was, notes: withoutNote(was.notes, at) }))
              }
              onDiscard={() => onHeld((was) => ({ ...was, notes: [] }))}
              onDraft={notesIntoBox}
            />
            {held.takenBack === null ? null : (
              <TakenBack
                taken={held.takenBack}
                onRestore={() => onHeld(restored)}
              />
            )}
            {tendy.state.kind === "held" ? (
              <p
                role="status"
                data-waiting-for-agent=""
                className="m-0 pt-2 text-meta text-muted"
              >
                {waitingWords(
                  tendy.state.until,
                  now,
                  viewer.timeZone,
                  machineWords(tendy.machine),
                )}
              </p>
            ) : null}
            {isDraftState(tendy.state) ? (
              <div className="pt-2">
                <Begin
                  tendy={tendy.id}
                  name={shownNameOf(data, tendy)}
                  data={data}
                />
              </div>
            ) : null}
            {tendy.state.kind === "stoppedByDaemon" ? (
              <p
                role="status"
                data-stopped-by-daemon=""
                className="m-0 pt-2 text-meta text-muted"
              >
                {STOPPED}
              </p>
            ) : null}
            <Widgets
              widgets={widgetsOf(hosting)}
              placement="above"
              folded={folded}
            />
            {moving && movable !== null ? (
              <MoveGarden
                key={movable.id}
                row={movable}
                act={onAct}
                close={() => setMoving(false)}
              />
            ) : null}
          </div>
          <div
            className="mx-auto flex w-full max-w-[800px] flex-col"
            {...drafting.field}
          >
            {lined.length > 0 ? (
              <Guard name="The asks" given={[lined]} failing={IN_PLACE}>
                <div className="-mx-4 flex-none">
                  <AskLine
                    asks={lined}
                    answers={(ask) => answersHere(data, ask)}
                    onOpen={(ask) => void onAct(ask.open)}
                  />
                </div>
              </Guard>
            ) : null}
            <Composer
              to={touched ? shownNameOf(data, tendy) : null}
              shared={shared === null ? null : { ...shared, send: sendShared }}
              platform={platform}
              placeholder={placeholderOf({
                lostKeyboard,
                needsYou: tendy.state.kind === "waitingOnYou",
                boxAnswers:
                  asked === "left to the garden"
                    ? null
                    : (boxAnswer?.placeholder ?? null),
                to: touched ? shownNameOf(data, tendy) : null,
              })}
              draft={
                held.quotes.length === 0
                  ? held.draft
                  : {
                      message: held.draft,
                      quotes: held.quotes,
                      remove: removeQuote,
                    }
              }
              onDraft={(draft) => onHeld((now) => ({ ...now, draft }))}
              working={working}
              route={routeShownOf(
                hosting,
                route,
                list,
                canPick && latestModels.kind === "read"
                  ? latestModels.options
                  : undefined,
              )}
              fallen={fallen}
              routing={
                offers.pickPrograms
                  ? {
                      open: picking !== null,
                      pick: () => {
                        if (picking === null) openPicker();
                      },
                      drops: (press) => (
                        <RoutePicker
                          title={`What ${tendy.name} runs on`}
                          titleRow="said by its press"
                          machineNamed={machineWordsHere(data)(tendy.machine)}
                          from={fromPress(press)}
                          open={picking !== null}
                          onOpenChange={(open) =>
                            open ? openPicker() : setOpened(null)
                          }
                          picks={picking ?? READING}
                          chosen={chosenOf(hosting)}
                          now={runsNowOf(
                            runsOn,
                            route,
                            heldWords(hosting, now, viewer.timeZone),
                          )}
                          ladders="each"
                          ladder={{
                            steps: read?.steps ?? [],
                            when: (at) => atWords(at, now, viewer),
                          }}
                          opens={opens}
                          host={list.host}
                          onModel={null}
                          onOrder={applyOrder}
                          onProvider={applyProvider}
                          roleName={roleNameIn(data.roles, tendy.role)}
                          onChoose={choose}
                          onSettings={
                            offers.readSettings
                              ? () => {
                                  setOpened(null);
                                  onSettings(tendy.parent ?? tendy.id);
                                }
                              : null
                          }
                        />
                      ),
                    }
                  : null
              }
              routeRefusal={routeRefusal}
              stop={stopper.stop}
              carryOn={carriedOn}
              commands={commandsOf(hosting, offers)}
              tendies={data.tendies.filter((one) => isShown(data, one))}
              own={tendy.id}
              onSend={send}
              onBox={onBox}
              stash={stash.map((entry) => restoredDraft(entry).draft)}
              onRestore={restore}
              onDiscard={(index) => setStash(stashDiscard(stash, index))}
              onStop={offers.stopTurns && stoppable ? stopper.press : null}
              files={held.files}
              cards={cardLinesOf(pointing.cards, data, tendy.id)}
              onPutBack={pointing.putBack}
              onAttach={
                offers.attachFiles ? () => void files.pick().then(attach) : null
              }
              onFiles={offers.attachFiles ? attach : null}
              onRemove={remove}
              printLine={printedOf(hosting, now, viewer)}
              forks={forks}
              garden={{ name: tendy.name, escStops: escapeStops }}
              talk={
                offers.listen
                  ? {
                      listening,
                      onPress: () => void speak(),
                    }
                  : null
              }
            />
            <Widgets
              widgets={widgetsOf(hosting)}
              placement="below"
              folded={folded}
            />
          </div>
        </div>
      </section>
    </WordsContext.Provider>
  );
}

const cardLinesOf = (
  cards: readonly Pointed[],
  data: Data,
  here: TendyId,
): readonly string[] => {
  const naming = namingIn(data);
  return cards.map((one) =>
    pointedLine(
      one,
      naming(one.tendy),
      one.tendy === here
        ? { kind: "own" }
        : {
            kind: "other",
            name:
              data.tendies.find((each) => each.id === one.tendy)?.name ??
              one.tendy,
          },
    ),
  );
};

export type Pointing = {
  readonly cards: readonly Pointed[];
  readonly putBack: (at: number) => void;
};

export const NOT_POINTING: Pointing = { cards: [], putBack: () => {} };

export function PointingTalk(props: Omit<TalkProps, "pointing">) {
  const { pointed, putBack } = useSelection();
  return <Talk {...props} pointing={{ cards: pointed, putBack }} />;
}
