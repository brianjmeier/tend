import { drawStaticNote } from "./descriptions/description";
import { SavingCalls } from "./asks/save-review";
import {
  Activity,
  lazy,
  memo,
  Suspense,
  useContext,
  type ComponentType,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { namingIn } from "./comments/naming";
import { TouchSheets, useTouchBack } from "./screen/back";
import { PressesIn } from "./descriptions/presses";
import { DrawEvidence } from "./asks/ask-content";
import { askIn, LiveData, waitersIn } from "./descriptions/live";
import {
  AnswerSheetHost,
  answersHere,
  useAnswerSheet,
} from "./asks/answer-sheet";

import {
  type Client,
  type Refused,
  type Waits,
} from "../../../packages/client/src/index";
import {
  askedIn,
  DIALING_MACHINE,
  SayId,
  shownRegions,
  startedBy,
  tendJobId,
  whenWords,
  type Answer,
  type At,
  type CallId,
  type Picked,
  type StartWorks,
  type Answered,
  type BoardChanged,
  type KeptName,
  type RoleId,
  type SettingId,
  type Subject,
  TendyId,
} from "../../../packages/protocol/src/index";
import { onCanvas } from "../../../packages/kit/src/presses";
import { movableRow } from "../../../packages/view/src/fill";
import { asksCalling } from "../../../packages/view/src/calls";
import {
  machineChoices,
  machineWords,
} from "../../../packages/view/src/machines";
import { HomeOutScreen } from "./home-out";
import {
  homeElsewhereShown,
  homeKnownOf,
  type HomeElsewhere as HomeElsewhereWords,
  type HomeKnown,
  type HomeOut,
} from "../../../packages/view/src/set-up";
import {
  actOffered,
  DONE_ON_THE_COMPUTER,
} from "../../../packages/view/src/offered";
import {
  type AskView,
  boardOf,
  HOME_NAME,
  NEW_TENDY,
  homeOf,
  isListed,
  offeredOn,
  shownNameOf,
  type Act,
  type AskOpen,
  type Data,
  type Tendy,
} from "../../../packages/view/src/index";
import { nameIn, procedureWords } from "../../../packages/view/src/waiting";
import { isBackyard, snoozeOf } from "../../../packages/view/src/snooze";
import {
  paletteView,
  type Arrange,
  type PaletteRow,
} from "../../../packages/view/src/palette";
import { spawnRepositoryOf } from "../../../packages/view/src/repository";
import {
  stampOf,
  type Clock,
  type Ids,
} from "../../../packages/world/src/index";
import type { Alerts } from "./asks/alerts";
import { AskNotices } from "./asks/notices";
import { NoticesElsewhere } from "./notice-place";
import { NotesBlocked } from "./asks/system-notes-view";
import { SignInPages } from "./asks/sign-in-pages";
import { Skipping, type Skips } from "./asks/skip";
import "./shell/held-key";
import {
  answeredAsks,
  cardOfAsk,
  tendyAsks,
  turnOpen,
} from "../../../packages/view/src/asks";
import {
  footOf,
  GARDEN_IN_VIEW,
  helpersOf,
  inViewOf,
  useLive,
  type InView,
  type Live,
  type Moment,
} from "./descriptions/live";
import {
  NOTHING_BESIDE,
  type Beside,
  type Seats,
  type Shown,
  type Talking,
} from "./descriptions/seats";
import {
  AT_THE_TOP,
  gardenOpening,
  NO_KEEPERS,
  NO_SETTINGS,
  openedFor,
  openingAt,
  sectionKeptBy,
  sectionCallsOf,
  Surface,
  type Keepers,
  type OpensAt,
  type FrameHeld,
  type SettingsPort,
  type Ports,
  type Pressed,
  type Writer,
} from "./descriptions/description";
import { BoardHolds } from "./descriptions/canvas-holds";
import {
  coveredBy,
  namesHead,
  NOTHING_COVERED,
  standardAfter,
  type Covered,
} from "./descriptions/covered";
import { IN_THE_GARDEN, IN_THE_WINDOW, type Place } from "./descriptions/place";
import { frameFor } from "./shipped/frame";
import { HEALTH } from "./shipped/health";
import { ARCHIVE } from "./shipped/archive";
import { GARDEN, GARDEN_WITHOUT_ASKS, HEAD_ALONE } from "./shipped/garden";
import { MACHINE_SETTINGS, SETTINGS } from "./shipped/settings";
import { useDrafting, type Drafting } from "./comments/book";
import { useDownloadsFeed, type Reveal } from "./files/downloads";
import type { Aim, Commenting } from "./comments/context";
import type { StartNotes } from "./descriptions/starts";
import { pressesOf, type Presses, type Send } from "./descriptions/acts";
import { answersOn } from "./answers";
import { usePageBook } from "./pages/context";
import type { PageBook } from "./pages/book";
import { useFolds, type Listing } from "./descriptions/listing";
import {
  windowOf,
  WindowGiven,
  type WindowFacts,
  type WindowPorts,
} from "./descriptions/window";
import { Guard, IN_PLACE } from "./descriptions/could-not-draw";
import {
  OutOfReachBanners,
  OutOfReachNotes,
  reconnect,
  type Naming,
} from "./reach/out-of-reach";
import { machineSignInCalls } from "./reach/sign-in";
import { restoreTendy } from "./archive/restore";
import type { FilePorts } from "./composer/attachments";
import { draftsKey, stashKey, type Stashes } from "./composer/stash";
import type { Outbox } from "./conversation/outbox";
import { useOutbox } from "./conversation/use-outbox";
import { becomes, type Stored } from "./stored/stored";
import { seenKey } from "./descriptions/seen-key";
import {
  intoBox,
  NOTHING_HELD,
  PointingTalk,
  together,
  type BoxOrder,
  type Boxes,
  type Held,
} from "./conversation/conversation";
import { escStops, stopsOf, useStop, type Stops } from "./conversation/stop";
import { askView, showsOf, type Shows } from "./descriptions/shows";
import { EndedOr, EndedTalk } from "./conversation/ended";
import type { Every } from "./conversation/transcript";
import { cx, Icon } from "./kit/icons";
import { WAITS_HERE, WAITS_THERE } from "./start/opening";
import { WindowShows, WindowWaits } from "./start/opening-view";
import { EmptyState, pressClass } from "./kit/primitives";
import { RefusalStrip, type Notice, type ToastPress } from "./kit/refusal";
import { asked, FAILED } from "./asked";
import {
  failureOf,
  noticeOf,
  outcomeOf,
  pickerHostOf,
  readPicks,
  toldOf,
  waitsForOf,
} from "./outcome";
import { TimersContext } from "./kit/timers";
import { PhoneAsks, phoneMachinesOf } from "./frame/phone-ask";
import type { Platform } from "./shell/keys";
import {
  keptReach,
  ReachContext,
  useReach,
  type GardenReach,
} from "./kit/offered";
import {
  CURRENT,
  Current,
  WhenCurrent,
  type Standing,
} from "./reach/when-current";
import { CornerStands } from "./reach/corner-stands";
import type { Appearances, Face } from "./settings/appearance";
import {
  JumpPalette,
  useSettingsWhileOpen,
  type Opens,
} from "./palette/palette";
import { HEAD_SPOT, type Renaming } from "./descriptions/name-in-place";
import { folderLookedOn, foldersOnMachine } from "./kit/folder-picker";
import { FirstPage } from "./first-page";
import { AboveTheFrame, WindowRoom } from "./window-room";
import {
  FirstHome,
  FirstWindow,
  NewHome,
  OpenTour,
  useFirstHome,
} from "./first-home";
import { SetupTourPlace } from "./setup-tour";
import { homeNeedsSetUp } from "./use-set-up";
import type { ShellCommand } from "./shell/keys";
import { rowTendyOf, useShellCommands } from "./shell/use-shell-commands";
import {
  alongFrom,
  askersDrawn,
  callAt,
  callNamed,
  enterCall,
  firstNeed,
  moveFrom,
  nextNeedFrom,
  openStop,
  passCall,
  roundFrom,
} from "./frame/reach";
import { useFrameActs, useFrameState } from "./descriptions/frame-state";
import {
  NONE_DRAWN,
  nextWaiting,
  waitingHere,
  type Waiting,
} from "./frame/next";
import { NextDialog, type Here } from "./frame/next-dialog";
import { ThemePress } from "./frame/theme-press";
import { QuietLinesGiven } from "./quiet-lines";
import { dataOf, ShownAsOf, useDaemon } from "./use-daemon";
import { NOW_EVERY_MS, useNow } from "./use-now";
import { FindSeatContext, type FindSeat } from "./screen/find-seat";
import { usePaletteHistory } from "./palette/use-palette-history";
import { useArchivedWhileOpen } from "./archive/use-archived-while-open";
import {
  besideFocused,
  closedIn,
  focusedAt,
  focusedLeaf,
  HOME,
  leaves as panesOf,
  sameTab,
  split,
  tabsOf,
  tabKey,
  steppedFrom,
  tabStepped,
  walked,
  type BehindTheStart,
  type Leaf,
  type PaneId,
} from "./shell/layout";
import {
  FocusedSteps,
  focusPane,
  GardenPanel,
  GardenShell,
  KEYED_STEPS,
  UNKEYED_STEPS,
  NARROW_WORDS,
  roomOf,
  SAFE_EDGES,
  type StepsPlace,
} from "./shell/shell";
import { useLeaving, type Archiving } from "./shell/leaving";
import { useOrdering, type Ordering } from "./shell/ordering";
import { openingOf, useTabs, type HeldTabs, type Opening } from "./shell/tabs";
import { chatKey } from "./shell/pane-id";
import { ArchiveSearchKept, keptSearch } from "./shell/archive-search";
import { GardenDraft, FailedStart } from "./shell/garden-draft";
import {
  PEEK,
  SpawnComposer,
  NOTHING_GIVEN,
  type Draft,
  type ReadPicks,
  type Unstarted,
} from "./spawn/spawn";
import {
  ArrivingTendy,
  entrancesIn,
  type Arriving,
  type Entrance,
} from "./descriptions/arriving";
import type { MovedBy } from "./screen/moved-by";
import { TerminalKeep, TerminalSeat, useTerminalHosts } from "./terminal/keep";
import type { TerminalOutside } from "./terminal/panel";
import {
  couldNotOpen,
  fileMachineOf,
  noHostFor,
  opensFromTheDesktop,
  type FileOpened,
  type Outside,
} from "./transcript/markdown";
import { outsideWith, type OutsideSaying } from "./transcript/words-context";
import { terminalPort } from "./terminal/port";
import type { Leaves } from "./transcript/tail-loader";
import { instantWords, type ViewerClock } from "./transcript/turn-time";
import { useScroll, type Scroll } from "./transcript/scroll";
import type { Visibility } from "./transcript/visibility";
import {
  DESKTOP,
  type Layout,
  type ScreenKind,
  type Screens,
} from "./screen/screen";
import { ScreenContext, useOnPhone, useTouched } from "./screen/on-screen";
import { TALK_PAGE, TALKS } from "./shipped/talks";
import { Flights } from "./talks/flight";
import { TalksContext, type TalksHeld, type Unsent } from "./talks/held";
import { LOOKED_KEY, useTalks } from "./talks/use-talks";
import { BuildsGate, UpdateSlot } from "./updates/update-settings";
import { useRefreshing } from "./updates/refreshing";
import type { UpdatesPort } from "./updates/updates";
import type { OverlaySwitch } from "./overlay/switch";
import { readingKey } from "./transcript/reading";

export { NOW_EVERY_MS } from "./use-now";

export const HOME_OPENING: Opening = openingOf([], { kind: "home" });

export type Lost = { readonly since: number; readonly redial: () => void };

function LostLine({
  lost,
  now,
  viewer,
}: {
  readonly lost: Lost;
  readonly now: number;
  readonly viewer: ViewerClock;
}) {
  return (
    <div
      data-board-lost=""
      className="flex flex-none items-center justify-center gap-3 border-t border-line bg-surface px-3 py-1.5 text-ui text-muted"
    >
      <span role="status">
        Tend has not been reachable since{" "}
        {instantWords(lost.since, now, viewer)}. Trying again.
      </span>
      <button
        type="button"
        className={pressClass("quiet")}
        onClick={lost.redial}
      >
        <Icon name="retry" size={14} />
        Try now
      </button>
    </div>
  );
}

const changeNoticeOf = (
  called: BoardChanged | Refused | Waits,
  what: string,
): Notice | null => {
  const outcome = outcomeOf(called);
  if (outcome.kind === "waits")
    return {
      words: `${what} waits for the link to ${outcome.machine}.`,
      tone: "info",
    };
  if (outcome.kind === "refused") return { words: outcome.why, tone: "error" };
  return outcome.answer.kind === "refused"
    ? { words: outcome.answer.reasons.join(" "), tone: "error" }
    : null;
};

export type GardenAppProps = {
  readonly practice: ComponentType<{ readonly onReturn: () => void }> | null;
  readonly stashes: Stashes;
  readonly stored: Stored;
  readonly starts: StartNotes;
  readonly client: Client;
  readonly clock: Clock;
  readonly every: Every;
  readonly opening: Opening;
  readonly viewer: ViewerClock;
  readonly outside: OutsideSaying;
  readonly leaves: Leaves;
  readonly turn: (change: () => void) => Promise<void>;
  readonly appearance: Appearances;
  readonly ids: Ids;
  readonly scroll: Scroll;
  readonly visibility: Visibility;
  readonly files: FilePorts;
  readonly reveal: Reveal;
  readonly alerts: Alerts;
  readonly updates: UpdatesPort | null;
  readonly overlay: OverlaySwitch | null;
  readonly screens: Screens;
  readonly reach: GardenReach;
  readonly platform: Platform;
};

type HoldStore = {
  readonly get: (tendy: TendyId) => Held;
  readonly subscribe: (tendy: TendyId, listener: () => void) => () => void;
  readonly update: (tendy: TendyId, change: (held: Held) => Held) => void;
};

const createHoldStore = (): HoldStore => {
  const held = new Map<TendyId, Held>();
  const listeners = new Map<TendyId, Set<() => void>>();
  return {
    get: (tendy) => held.get(tendy) ?? NOTHING_HELD,
    subscribe: (tendy, listener) => {
      let set = listeners.get(tendy);
      if (set === undefined) {
        set = new Set();
        listeners.set(tendy, set);
      }
      set.add(listener);
      return () => {
        set.delete(listener);
        if (set.size === 0) listeners.delete(tendy);
      };
    },
    update: (tendy, change) => {
      const prev = held.get(tendy) ?? NOTHING_HELD;
      const next = change(prev);
      if (next === prev) return;
      held.set(tendy, next);
      const set = listeners.get(tendy);
      if (set !== undefined) set.forEach((listener) => listener());
    },
  };
};

function HeldTalk({
  store,
  tendy,
  ...rest
}: Omit<Parameters<typeof PointingTalk>[0], "held" | "onHeld"> & {
  readonly store: HoldStore;
}) {
  const tendyId = tendy.id;
  const subscribe = useCallback(
    (listener: () => void) => store.subscribe(tendyId, listener),
    [store, tendyId],
  );
  const getSnapshot = useCallback(() => store.get(tendyId), [store, tendyId]);
  const held = useSyncExternalStore(subscribe, getSnapshot);
  const onHeld = useCallback(
    (change: (was: Held) => Held) => store.update(tendyId, change),
    [store, tendyId],
  );
  return <PointingTalk {...rest} tendy={tendy} held={held} onHeld={onHeld} />;
}

const NOTHING_SHOWN = (): (() => void) => () => {};

const NO_TENDIES: Data["tendies"] = [];

const NO_QUESTIONS: readonly AskView[] = [];

const NO_PAGES: Data["pages"] = [];

/** A question to open once the gardens are current; null for whichever one its Tendy asks. */
type AskWaiting = {
  readonly tendy: TendyId;
  readonly ask: AskOpen | null;
};

const shownTendy = (tab: Subject, home: TendyId): readonly TendyId[] => {
  if (tab.kind === "home") return [home];
  return tab.kind === "tendy" ? [tab.tendy] : [];
};

const NOTHING_TOLD = (): void => {};

type Nexting =
  | { readonly kind: "closed" }
  | {
      readonly kind: "open";
      readonly waiting: Waiting | null;
      readonly here: Here;
    };

const NOT_NEXTING: Nexting = { kind: "closed" };

const NOTHING_ELSE = "Nothing else needs you.";

type Undo =
  | {
      readonly kind: "openStarted";
      readonly tendy: TendyId;
      readonly name: string;
    }
  | { readonly kind: "callBack"; readonly tendy: TendyId }
  | { readonly kind: "restore"; readonly tendy: TendyId; readonly name: string }
  | { readonly kind: "bringBack"; readonly tendy: TendyId }
  | {
      readonly kind: "takeBack";
      readonly targets: readonly {
        readonly asker: TendyId;
        readonly question: string;
      }[];
    };

type Toasted = { readonly notice: Notice; readonly undo: Undo | null };
const SEATS_NOTHING = (): ReactNode => null;

export const ARRIVED_ELSEWHERE =
  "That alert came for another pairing of this phone, so it opens nothing here.";

export const ASK_CLOSED = "That question is no longer open.";

export const ARRIVED_GONE =
  "That Tendy is no longer in the garden, so nothing was opened.";

const ASKS_REGION = "asks";

const INERT_SEATS: Seats = {
  update: null,
  beside: NOTHING_BESIDE,
  outlet: SEATS_NOTHING,
  theme: SEATS_NOTHING,
  steps: SEATS_NOTHING,
  toast: SEATS_NOTHING,
};

type Screen = {
  readonly reach: GardenReach;
  readonly data: Data;
  readonly now: number;
  readonly drafting: Drafting;
  readonly pages: PageBook;
  readonly face: Face;
  readonly stops: Stops;
  readonly shows: Shows;
};

type CommentMeta = Pick<Commenting, "whoOf" | "naming">;

const windowFactsOf = (
  app: GardenAppProps,
  screen: Screen,
  own: Pick<WindowFacts, "outside" | "notice" | "aims" | "downloads">,
  meta: CommentMeta | null,
): WindowFacts => ({
  platform: app.platform,
  granted: screen.reach,
  timers: app.clock,
  outside: own.outside,
  notice: own.notice,
  comments: {
    drafting: screen.drafting,
    threads: screen.data.threads,
    waiting: screen.data.waiting,
    whoOf: meta === null ? whoIn(screen.data) : meta.whoOf,
    naming: meta === null ? namingIn(screen.data) : meta.naming,
    now: screen.now,
  },
  viewer: app.viewer,
  aims: own.aims,
  downloads: own.downloads,
  scroll: app.scroll,
  visibility: app.visibility,
  pages: screen.pages,
  startNotes: app.starts,
  stashes: app.stashes,
  stored: app.stored,
  face: screen.face,
  stops: screen.stops,
  shows: screen.shows,
});

type Drawing = {
  readonly window: WindowPorts;
  readonly presses: Presses;
  readonly renaming: Renaming | null;
};

const portsOf = (
  drawing: Drawing,
  writer: Writer,
  live: Moment,
  toTendy: (pressed: Pressed) => void,
  seated: Seats,
  place: Place,
  covered: Covered,
  held: FrameHeld,
  listing: Listing,
  settings: SettingsPort,
): Ports => ({
  writer,
  window: drawing.window,
  live,
  presses: drawing.presses,
  toTendy,
  seats: seated,
  place,
  covered,
  frame: held,
  listing,
  renaming: drawing.renaming,
  settings,
});

const shippedPortsOf = (
  drawing: Drawing,
  live: Moment,
  place: Place,
  held: FrameHeld,
  listing: Listing,
  settings: SettingsPort,
): Ports =>
  portsOf(
    drawing,
    "tend",
    live,
    NOTHING_TOLD,
    INERT_SEATS,
    place,
    NOTHING_COVERED,
    held,
    listing,
    settings,
  );

const arrangeOf = (layout: Layout, shown: Subject): Arrange => ({
  split: layout === "panes",
  window:
    layout === "panes" && (shown.kind === "home" || shown.kind === "tendy"),
});

const BESIDE_NARROW = "This pane is too narrow to open beside.";

type Holding = (tendy: TendyId) => (change: (held: Held) => Held) => void;

type ShellProps = GardenAppProps & {
  readonly pages: PageBook;
  readonly drafting: Drafting;
  readonly data: Data;
  readonly home: Tendy;
  readonly tabs: HeldTabs;
  readonly holdStore: HoldStore;
  readonly outbox: Outbox;
  readonly holding: Holding;
  readonly lost: Lost | null;
  readonly caughtUp: boolean;
  readonly archiving: Archiving;
  readonly ordering: Ordering;
  readonly layout: Layout;
  readonly steps: StepsPlace;
  readonly behind: BehindTheStart;
};

const EMPTY_TERMINALS: readonly TendyId[] = [];

const KitPage = lazy(() =>
  import("./kit-page/kit-page").then((mod) => ({ default: mod.KitPage })),
);

const TerminalPanel = lazy(() =>
  import("./terminal/panel").then((mod) => ({ default: mod.TerminalPanel })),
);

const seatIn = (data: Data, tendy: TendyId, seat: "chat" | "board"): string =>
  data.tendies.some((one) => one.id === tendy)
    ? `${nameIn(data, tendy)}’s ${seat}`
    : `This ${seat}`;

type BoardSurfaceProps = {
  readonly tendy: TendyId;
  readonly tab: Subject;
  readonly listing: Listing;
  readonly drawing: Drawing;
  readonly insideFrame: FrameHeld;
  readonly talkingSeats: Seats;
  readonly sections: Extract<
    SettingsPort,
    { readonly kind: "open" }
  >["sections"];
  readonly appearance: Appearances;
  readonly updates: UpdatesPort | null;
  readonly overlay: OverlaySwitch | null;
  readonly canvasOf: (tendy: TendyId, text: string) => string;
  readonly onPress: (tendy: TendyId, pressed: Pressed) => void;
};

const BoardSurface = memo(function BoardSurface({
  tendy,
  tab,
  listing,
  drawing,
  insideFrame,
  talkingSeats,
  sections,
  appearance,
  updates,
  overlay,
  canvasOf,
  onPress,
}: BoardSurfaceProps) {
  const { data, now } = useLive();
  const standing = useContext(Current);
  const garden = boardOf(data, tab);
  const holdsAsks =
    garden !== null &&
    shownRegions(garden).some((region) => region.id === ASKS_REGION);
  const shipped = holdsAsks ? GARDEN : GARDEN_WITHOUT_ASKS;
  const text =
    data.descriptions.find((one) => one.tendy === tendy)?.text ??
    (garden === null ? null : shipped);
  const settings = useMemo<SettingsPort>(
    () => ({
      kind: "open",
      sections,
      appearance,
      updates,
      overlay,
      opensAt: AT_THE_TOP,
      lands: null,
      asked: 0,
      onShown: NOTHING_TOLD,
      garden: tendy,
      critical: "asks first",
      keepers: NO_KEEPERS,
    }),
    [sections, appearance, updates, overlay, tendy],
  );
  const pressForTendy = useCallback(
    (pressed: Pressed) => onPress(tendy, pressed),
    [onPress, tendy],
  );
  if (standing.kind === "kept")
    return (
      <>
        <WhenCurrent tendy={tendy} opens={seatIn(data, tendy, "board")}>
          {() => null}
        </WhenCurrent>
        {talkingSeats.beside.talk === null ? null : (
          <CornerStands data={data} tendy={tendy} />
        )}
      </>
    );
  if (text === null) return null;
  const after = standardAfter(text, holdsAsks);
  const live: Moment = { data, now, here: tendy, inView: GARDEN_IN_VIEW };
  const covered = coveredBy(text);
  return (
    <BoardHolds>
      {namesHead(text) ? null : (
        <Surface
          text={HEAD_ALONE}
          ports={portsOf(
            drawing,
            "tend",
            live,
            NOTHING_TOLD,
            INERT_SEATS,
            IN_THE_GARDEN,
            covered,
            insideFrame,
            listing,
            settings,
          )}
        />
      )}
      <Surface
        text={canvasOf(tendy, text)}
        ports={portsOf(
          drawing,
          "garden",
          live,
          pressForTendy,
          talkingSeats,
          IN_THE_GARDEN,
          covered,
          insideFrame,
          listing,
          settings,
        )}
      />
      {after === null ? null : (
        <Surface
          text={after}
          ports={portsOf(
            drawing,
            "tend",
            live,
            NOTHING_TOLD,
            INERT_SEATS,
            IN_THE_GARDEN,
            covered,
            insideFrame,
            listing,
            settings,
          )}
        />
      )}
    </BoardHolds>
  );
});

type ShippedSurfaceProps = {
  readonly text: string;
  readonly homeId: TendyId;
  readonly drawing: Drawing;
  readonly insideFrame: FrameHeld;
  readonly frameListing: Listing;
  readonly settings: SettingsPort;
  readonly besideHome: Beside;
};

const ShippedSurface = memo(function ShippedSurface({
  text,
  homeId,
  drawing,
  insideFrame,
  frameListing,
  settings,
  besideHome,
}: ShippedSurfaceProps) {
  const { data, now } = useLive();
  const base = shippedPortsOf(
    drawing,
    { data, now, here: homeId, inView: GARDEN_IN_VIEW },
    IN_THE_GARDEN,
    insideFrame,
    frameListing,
    settings,
  );
  const seats = useMemo<Seats>(
    () =>
      settings.kind !== "open"
        ? base.seats
        : { ...base.seats, beside: besideHome },
    [settings.kind, base.seats, besideHome],
  );
  return (
    <Surface
      text={text}
      ports={settings.kind !== "open" ? base : { ...base, seats }}
    />
  );
});

const TalksSurface = memo(function TalksSurface({
  here,
  text,
  drawing,
  insideFrame,
  listing,
  seats,
  label,
  still,
}: {
  readonly here: TendyId;
  readonly text: string;
  readonly label: string;
  readonly drawing: Drawing;
  readonly insideFrame: FrameHeld;
  readonly listing: Listing;
  readonly seats: Seats;
  readonly still: () => boolean;
}) {
  const { data, now } = useLive();
  const scroll = useScroll();
  const ports = shippedPortsOf(
    drawing,
    { data, now, here, inView: GARDEN_IN_VIEW },
    IN_THE_GARDEN,
    insideFrame,
    listing,
    NO_SETTINGS,
  );
  return (
    <div
      role="tabpanel"
      aria-label={label}
      data-layout="one"
      className="flex min-h-0 flex-1 flex-col bg-paper text-ink [&_div:has([data-talks],[data-talk-page])]:h-full"
    >
      <Flights at={text} scroll={scroll} still={still}>
        <Surface text={text} ports={{ ...ports, seats }} />
      </Flights>
    </div>
  );
});

const tendyNamesKey = (tendies: readonly Tendy[]): string => {
  let key = "";
  for (let i = 0; i < tendies.length; i += 1) {
    const one = tendies[i]!;
    key += `${one.id}\u0000${one.name}\u0001`;
  }
  return key;
};

const tendyRegionsKey = (tendies: readonly Tendy[]): string => {
  let key = "";
  for (const one of tendies) {
    key += `${one.id}\u0001`;
    for (const region of shownRegions(one.board))
      key += `${region.id}\u0000${region.title}\u0000`;
  }
  return key;
};

const whoIn =
  (data: Data): Commenting["whoOf"] =>
  (hand) => {
    if (hand.kind === "person") return "you";
    if (hand.kind === "tend") return "Tend";
    return (
      data.tendies.find((each) => each.id === hand.tendy)?.name ?? hand.tendy
    );
  };

const useBoxes = (
  current: PaneId | null,
): {
  readonly boxes: Boxes;
  readonly run: (tendy: TendyId, order: BoxOrder) => boolean;
  readonly runOnceDrawn: (tendy: TendyId, order: BoxOrder) => void;
} => {
  const waiting = useRef<{
    readonly key: string;
    readonly order: BoxOrder;
  } | null>(null);
  const held = useRef(new Map<string, (order: BoxOrder) => boolean>());
  const boxes = useMemo<Boxes>(
    () => ({
      hold: (tendy, run, pane) => {
        const key = chatKey(pane, tendy);
        held.current.set(key, run);
        const waited = waiting.current;
        if (waited?.key === key) {
          waiting.current = null;
          run(waited.order);
        }
        return () => {
          if (held.current.get(key) === run) held.current.delete(key);
        };
      },
    }),
    [],
  );
  return {
    boxes,
    run: (tendy, command) => {
      waiting.current = null;
      return held.current.get(chatKey(current, tendy))?.(command) ?? false;
    },
    runOnceDrawn: (tendy, order) => {
      waiting.current = { key: chatKey(current, tendy), order };
    },
  };
};

const ended = (called: Answer | Refused | Waits): boolean => {
  const outcome = outcomeOf(called);
  return outcome.kind === "answer" && outcome.answer.kind === "done";
};

const setAsideBy = (called: Answer | Refused | Waits): boolean => {
  const outcome = outcomeOf(called);
  return (
    outcome.kind === "answer" &&
    outcome.answer.kind === "done" &&
    outcome.answer.done["setAside"] === true
  );
};

const NOTHING_TYPED = { query: "" } as const;

type Walking = { readonly steps: StepsPlace; readonly behind: BehindTheStart };

const WALKING_ON: Readonly<Record<ScreenKind, Walking>> = {
  phone: { steps: "in the bar", behind: "Home" },
  tablet: { steps: "in each pane", behind: "nothing" },
  desktop: { steps: "in each pane", behind: "nothing" },
};

function Shell(props: ShellProps) {
  const {
    client,
    ids,
    clock,
    every,
    opening,
    viewer,
    outside: handedOutside,
    leaves,
    turn,
    appearance,
    stashes,
    stored,
    files,
    reveal,
    alerts,
    updates,
    overlay,
    scroll,
    visibility,
    starts,
    pages,
    drafting,
    data,
    home,
    tabs,
    holdStore,
    outbox,
    holding,
    lost,
    caughtUp,
    archiving,
    ordering,
    layout,
    steps,
    behind,
    platform,
  } = props;
  const reach = useReach();
  const { offered, tellsTheLine, arrivals } = reach;
  const reached = lost === null;
  const phoneMachineKey = phoneMachinesOf(data.machines).join("\n");
  const phoneMachines = useMemo(
    () => phoneMachinesOf(data.machines),
    [phoneMachineKey],
  );
  const frame = useMemo(() => frameFor(offered, reached), [offered, reached]);
  const calling = useMemo(
    () => new Set(asksCalling(data).map((ask) => ask.id)),
    [data],
  );
  const frameState = useFrameState(layout === "panes" ? "window" : "touch");
  const frameActs = useFrameActs();
  const currentPane =
    layout === "panes" ? focusedLeaf(tabs.tabs.workspace).id : null;
  const { boxes, run: runInBox, runOnceDrawn } = useBoxes(currentPane);
  const terminalHosts = useTerminalHosts();
  const now = useNow(clock, every, NOW_EVERY_MS);
  const [toast, setToast] = useState<Toasted | null>(null);
  const setNotice = useCallback(
    (notice: Notice | null): void =>
      setToast(notice === null ? null : { notice, undo: null }),
    [],
  );
  const outside = useMemo(
    () => outsideWith(handedOutside, setNotice),
    [handedOutside, setNotice],
  );
  const offer = (notice: Notice, undo: Undo): void =>
    setToast({ notice, undo });
  const downloads = useDownloadsFeed({
    call: client.call,
    timers: clock,
    changed: data,
    reveal,
    told: setNotice,
    reads: offered.readDownloads,
  });
  const setRefusal = (words: string | null): void =>
    setNotice(words === null ? null : { words, tone: "error" });
  const [starting, setStarting] = useState<{
    readonly parent: TendyId;
    readonly unstarted: Unstarted | null;
    readonly visible: boolean;
    readonly pending: Draft | null;
  } | null>(null);
  const [archiveSearch] = useState(keptSearch);
  const startInFlight = useRef<symbol | null>(null);
  const [failedStart, setFailedStart] = useState<Notice | null>(null);
  const draftShowing = useRef(false);
  draftShowing.current = starting?.visible === true;
  const entrances = useMemo(() => entrancesIn(stashes), [stashes]);
  const startingBrief = useRef<HTMLParagraphElement | null>(null);
  const startingPeek = useRef<HTMLImageElement | null>(null);
  const [arriving, setArriving] = useState<Arriving | null>(null);
  const hideDraft = (): void =>
    setStarting((held) =>
      held === null || !held.visible ? held : { ...held, visible: false },
    );
  const parents = data.tendies.filter(
    (one) => isListed(one) && !isBackyard(data, one.id),
  );
  const openDraft = (requested: TendyId): void => {
    setFailedStart(null);
    const parent = parents.find((one) => one.id === requested)?.id ?? home.id;
    setStarting((held) =>
      held === null
        ? { parent, unstarted: null, visible: true, pending: null }
        : { ...held, visible: true },
    );
  };
  const rememberDraft = useCallback((draft: Draft) => {
    setStarting((held) =>
      held === null || held.pending !== null
        ? held
        : {
            ...held,
            unstarted: { draft, notice: held.unstarted?.notice ?? null },
          },
    );
  }, []);
  const moveDraft = (parent: TendyId) =>
    setStarting((held) => {
      if (held === null || held.parent === parent) return held;
      const prior = held.unstarted?.draft;
      const machine =
        parents.find((one) => one.id === parent)?.machine ?? home.machine;
      const offered = offeredOn(data, machine);
      const role =
        offered.roles.find((one) => one.value === prior?.role)?.value ??
        offered.first;
      const draft =
        prior === undefined
          ? null
          : { ...prior, machine, role, given: NOTHING_GIVEN, choice: null };
      return {
        ...held,
        parent,
        unstarted: draft === null ? null : { draft, notice: null },
      };
    });
  const [renaming, setRenaming] = useState<Renaming | null>(null);
  const sendingName = useRef(false);
  const [jumpAsked, setJumping] = useState<{ readonly query: string } | null>(
    null,
  );
  const onPhone = useOnPhone();
  const [findSlot, holdFindSlot] = useState<HTMLElement | null>(null);
  const jumping =
    findSlot === null
      ? jumpAsked
      : frameState.side === "turned"
        ? (jumpAsked ?? NOTHING_TYPED)
        : null;
  const typedInFind =
    findSlot !== null && jumping !== null && jumping.query !== "";
  const findSeat = useMemo<FindSeat>(
    () => ({ hold: holdFindSlot, typed: typedInFind }),
    [typedInFind],
  );
  const { restSide } = frameState;
  const jumped = (): void => {
    setJumping(null);
    if (findSlot !== null) restSide("press");
  };
  useEffect(() => {
    if (findSlot !== null && frameState.side !== "turned") setJumping(null);
  }, [findSlot, frameState.side]);
  const [nexting, setNexting] = useState<Nexting>(NOT_NEXTING);
  const [settingsAt, setSettingsAt] = useState<{
    readonly first: OpensAt;
    readonly times: number;
    readonly lands: SettingId | null;
  }>({ first: AT_THE_TOP, times: 0, lands: null });
  const [aim, setAim] = useState<Aim | null>(null);
  const frameListing = useFolds(null);
  const sections = useMemo(() => sectionCallsOf(client.call), [client]);
  const archived = useArchivedWhileOpen(
    client,
    jumping !== null && offered.readArchive,
  );
  const phoneApp = reach.settings.kind === "own";
  const questions = useAnswerSheet(stored);
  const touched = useTouched();
  const findable = useSettingsWhileOpen(
    client,
    home.id,
    jumping !== null && (offered.readSettings || phoneApp),
    phoneApp ? "phone" : "every",
  );
  const remembered = usePaletteHistory(
    client,
    jumping !== null,
    setRefusal,
    offered.rememberJumps,
  );
  const boardInfoFor = (
    subject: Subject,
  ): { readonly of: TendyId; readonly holdsAsks: boolean } | null => {
    const garden = boardOf(data, subject);
    if (garden === null) return null;
    let of: TendyId | null = null;
    if (subject.kind === "home") of = home.id;
    else if (subject.kind === "tendy") of = subject.tendy;
    if (of === null) return null;
    return {
      of,
      holdsAsks: shownRegions(garden).some(
        (region) => region.id === ASKS_REGION,
      ),
    };
  };
  const board = boardInfoFor(tabs.tabs.active);
  const onScreen = board === null ? home.id : board.of;
  const inView: InView = inViewOf(tabs.tabs.active, board !== null);
  const foot = footOf({ data, now, here: onScreen, inView });
  const footLive = foot !== null && offered.stopTurns && turnOpen(data, foot);
  const [stops] = useState(stopsOf);
  const [shows] = useState(showsOf);
  useEffect(
    () => shows.keepOnly(shownTendy(tabs.tabs.active, home.id)),
    [tabs.tabs.workspace],
  );
  const [toldViews] = useState(() => new Set<string>());
  const heardMachines = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!caughtUp) return;
    const machineOf = new Map(data.tendies.map((one) => [one.id, one.machine]));
    data.views
      .filter((one) => !toldViews.has(one.id))
      .forEach((one) => {
        toldViews.add(one.id);
        if (
          one.by.kind !== "person" &&
          heardMachines.current.has(machineOf.get(one.garden) ?? "")
        )
          shows.want({ tendy: one.garden, view: one.view });
      });
    heardMachines.current = new Set([
      ...heardMachines.current,
      ...machineOf.values(),
    ]);
  }, [data, caughtUp]);
  const [canvases] = useState(
    () => new Map<TendyId, { readonly text: string; readonly drawn: string }>(),
  );
  const canvasOf = useCallback(
    (tendy: TendyId, text: string): string => {
      const kept = canvases.get(tendy);
      if (kept !== undefined && kept.text === text) return kept.drawn;
      const drawn = onCanvas(text);
      canvases.set(tendy, { text, drawn });
      return drawn;
    },
    [canvases],
  );
  const footStop = useStop(
    stops,
    client,
    foot ?? home.id,
    footLive,
    outbox.stop,
    (withdrawn) =>
      foot === null
        ? undefined
        : holding(foot)((was) => intoBox(was, together(withdrawn))),
    setRefusal,
  );
  const [besides, setBesides] = useState<ReadonlyMap<string, Talking>>(
    new Map(),
  );
  const drawnBeside = useCallback(
    (tendy: TendyId, talking: Talking, pane: PaneId | null): (() => void) => {
      const key = chatKey(pane, tendy);
      setBesides((was) => new Map(was).set(key, talking));
      return () =>
        setBesides((was) => {
          if (was.get(key) !== talking) return was;
          const left = new Map(was);
          left.delete(key);
          return left;
        });
    },
    [],
  );
  const talkToRef = useRef<(tendy: TendyId) => void>(() => {});
  const conversationRef = useRef<(tendy: TendyId, asked: Shown) => ReactNode>(
    () => null,
  );
  const beside = useMemo<Beside>(
    () => ({
      open: (tendy) => talkToRef.current(tendy),
      talk: (tendy, asked) => (
        <WhenCurrent
          tendy={tendy}
          opens={seatIn(dataRef.current, tendy, "chat")}
        >
          {() => conversationRef.current(tendy, asked)}
        </WhenCurrent>
      ),
      drawn: drawnBeside,
    }),
    [drawnBeside],
  );
  const talkingSeats = useMemo<Seats>(
    () => ({ ...INERT_SEATS, beside }),
    [beside],
  );
  const fresh = useContext(NewHome);
  const Practice = props.practice;
  const [tour, setTour] = useState(false);
  const practicing = Practice !== null && tour;
  const returnTo = useRef<HTMLElement | null>(null);
  const takeTour = useCallback((button: HTMLButtonElement) => {
    returnTo.current =
      button
        .closest("[data-conversation-surface]")
        ?.querySelector<HTMLElement>("[data-composer] textarea") ?? button;
    setTour(true);
  }, []);
  const leaveTour = useCallback(() => setTour(false), []);
  useLayoutEffect(() => {
    if (practicing || returnTo.current === null) return;
    returnTo.current.focus({ preventScroll: true });
    returnTo.current = null;
    setTour(false);
  }, [practicing]);
  const [talkWanted, setTalkWanted] = useState<TendyId | null>(null);
  useLayoutEffect(() => {
    if (fresh === null) return;
    tabs.open(HOME);
    setTalkWanted(fresh.home);
  }, [fresh]);
  const chatInView = (id: TendyId) => besides.get(chatKey(currentPane, id));
  const wantedTalk = talkWanted === null ? undefined : chatInView(talkWanted);
  useLayoutEffect(() => {
    if (wantedTalk === undefined) return;
    setTalkWanted(null);
    wantedTalk.open();
  }, [wantedTalk]);
  const talksOverRef = useRef<(tendy: TendyId) => void>(() => {});
  const standsAt = useRef<(tendy: TendyId) => boolean>(() => false);
  const openFromNotice = (
    tendy: TendyId,
    purpose: "question" | "talk" | "tendy",
  ): void => {
    const kept = sectionKeptBy(data, tendy, phoneApp);
    if (kept === "computer") {
      setNotice({
        words: "Open Settings on your computer to see this message.",
        tone: "info",
      });
      return;
    }
    hideDraft();
    if (kept !== null) {
      setTalkWanted(kept.keeper);
      return settingsOn(kept.opensAt);
    }
    if (purpose === "question" && !caughtUp) return waitsFor(tendy, null);
    if (purpose === "question") {
      const questions = data.asks.filter((one) => one.from === tendy);
      const ask = questions.length === 1 ? questions[0] : null;
      if (ask) return openAsk({ kind: "ask", tendy, ask: ask.id });
    }
    if (purpose === "talk") setTalkWanted(tendy);
    tabs.open(tendy === home.id ? HOME : { kind: "tendy", tendy });
  };
  const arrived = useSyncExternalStore(arrivals.watch, arrivals.next);
  const [askWaiting, setAskWaiting] = useState<AskWaiting | null>(null);
  const waitsFor = (tendy: TendyId, ask: AskOpen | null): void => {
    setAskWaiting({ tendy, ask });
    if (onPhone) talksOverRef.current(tendy);
    else tabs.open(tendy === home.id ? HOME : { kind: "tendy", tendy });
  };
  useEffect(() => {
    if (!caughtUp || askWaiting === null) return;
    setAskWaiting(null);
    if (!standsAt.current(askWaiting.tendy)) return;
    const { ask, tendy } = askWaiting;
    if (ask === null) return openFromNotice(tendy, "question");
    if (data.asks.some((one) => one.id === ask.ask)) return openAsk(ask);
    setNotice({ words: ASK_CLOSED, tone: "info" });
  }, [caughtUp, askWaiting]);
  const arrivedKnown =
    arrived !== null &&
    "tendy" in arrived &&
    data.tendies.some((one) => one.id === arrived.tendy);
  // Only the computer can say that a Tendy is gone.
  const mayBeNew =
    !caughtUp && arrived !== null && "tendy" in arrived && !arrivedKnown;
  useEffect(() => {
    if (arrived === null || mayBeNew) return;
    arrivals.taken(arrived);
    if (arrived.kind === "share") {
      setTalkWanted(home.id);
      return openFromNotice(home.id, "tendy");
    }
    if (arrived.kind === "home") return openFromNotice(home.id, "tendy");
    if (arrived.kind === "elsewhere")
      return setNotice({ words: ARRIVED_ELSEWHERE, tone: "info" });
    if (!arrivedKnown) return setNotice({ words: ARRIVED_GONE, tone: "info" });
    openFromNotice(arrived.tendy, arrived.kind);
  }, [arrived, mayBeNew]);
  const startingIn =
    starting === null
      ? null
      : (parents.find((each) => each.id === starting.parent) ?? null);
  const draftingGarden = starting?.visible === true;
  const draftTitle = starting?.unstarted?.draft.name.trim() || NEW_TENDY;
  // A section is selected even when its chat is folded. Count only mounted
  // conversations, and keep separate registrations for split panes.
  const [shownKeepers, setShownKeepers] = useState<
    readonly { readonly id: TendyId }[]
  >([]);
  const showingKeeper = useCallback((id: TendyId) => {
    const entry = { id };
    setShownKeepers((was) => [...was, entry]);
    return () => setShownKeepers((was) => was.filter((one) => one !== entry));
  }, []);
  const seatedKeepers = useMemo<Keepers>(
    () => ({
      kind: "seated",
      shown: alerts.kind === "main" ? showingKeeper : NOTHING_SHOWN,
    }),
    [alerts.kind, showingKeeper],
  );
  const visibleGardens = useMemo(
    () =>
      new Set(
        draftingGarden
          ? []
          : panesOf(tabs.tabs.workspace.panes).flatMap((leaf) =>
              shownTendy(leaf.active, home.id),
            ),
      ),
    [draftingGarden, tabs.tabs.workspace.panes, home.id],
  );
  useLayoutEffect(() => {
    if (arriving !== null && !visibleGardens.has(arriving.tendy))
      arriving.landed();
  }, [arriving, visibleGardens]);

  const said = (called: Answer | Refused | Waits): void =>
    setRefusal(noticeOf(called));

  const naming: Naming = {
    nameOf: (machine) => machineWords(machine),
    now,
    viewer,
  };

  const redial = (machine: string): Promise<string | null> =>
    reconnect(client.call, machine);

  const wordsOf = (procedure: KeptName, tendy: TendyId): string =>
    procedureWords(procedure, nameIn(data, tendy));

  const told =
    (procedure: KeptName, tendy: TendyId) =>
    (called: Answer | Refused | Waits): void =>
      setNotice(toldOf(called, wordsOf(procedure, tendy)));

  const saidOrThrown = (called: Answer | Refused | Waits): void => {
    const why = noticeOf(called);
    setRefusal(why);
    if (why !== null) throw new Error(why);
  };

  const pressRef = useRef<(tendy: TendyId, pressed: Pressed) => void>(() => {});
  pressRef.current = (tendy: TendyId, pressed: Pressed): void =>
    void client.call("gardens.press", { tendy, ...pressed }).then(said);
  const stablePress = useCallback(
    (tendy: TendyId, pressed: Pressed): void =>
      pressRef.current(tendy, pressed),
    [],
  );

  const openFromNoticeRef = useRef(openFromNotice);
  openFromNoticeRef.current = openFromNotice;
  const besideHome = useMemo<Beside>(
    () => ({
      ...beside,
      open: (tendy) => openFromNoticeRef.current(tendy, "talk"),
    }),
    [beside],
  );

  const insideFrame = useMemo<FrameHeld>(
    () => ({ kind: "inside", acts: frameActs, screen: frameState.screen }),
    [frameActs, frameState.screen],
  );
  const sharedFrame = useMemo<FrameHeld>(
    () => ({ kind: "shared", acts: frameActs, state: frameState }),
    [frameActs, frameState],
  );

  const changed =
    (tendy: TendyId) =>
    (called: BoardChanged | Refused | Waits): void =>
      setNotice(changeNoticeOf(called, wordsOf("boards.drop", tendy)));

  const typedTo = useRef<(tendy: TendyId) => string>(() => "");
  const boardSeen = useRef<(tendy: TendyId) => void>(() => {});
  const openAsk = (act: AskOpen): void => {
    if (!caughtUp) return waitsFor(act.tendy, act);
    const view = askIn({ data, now }, act.ask);
    if (touched && view !== null && answersHere(data, view))
      return questions.show(view, typedTo.current(act.tendy));
    questions.close();
    shows.want({ tendy: act.tendy, view: { kind: "ask", ask: act.ask } });
    if (onPhone) {
      hideDraft();
      return boardSeen.current(act.tendy);
    }
    gardenOpened(act.tendy);
  };
  const skipRef = useRef<Skips>(() => {});
  const skips = useCallback<Skips>((call) => skipRef.current(call), []);
  let currentLive: Live | undefined;
  const nextLive = () =>
    (currentLive ??= {
      data,
      now,
      here:
        data.asks.find((one) => one.id === questions.opened)?.from ??
        foot ??
        onScreen,
      inView,
      act: onAct,
    });
  const doing = (act: Act): Promise<void> | void => {
    if (!actOffered(act, offered)) return setRefusal(DONE_ON_THE_COMPUTER);
    if (act.kind === "ask") return openAsk(act);
    if (
      act.kind === "open" ||
      act.kind === "settings" ||
      act.kind === "show" ||
      act.kind === "readEnded"
    )
      hideDraft();
    if (act.kind === "open") return openPlace(act.subject);
    if (act.kind === "show") {
      askView(shows, presses.ask, {
        tendy: act.tendy,
        view: { kind: "bring", region: act.region },
      });
      if (onPhone) {
        questions.close();
        return boardSeen.current(act.tendy);
      }
      return tabs.open(
        act.tendy === home.id
          ? { kind: "home" }
          : { kind: "tendy", tendy: act.tendy },
      );
    }
    if (act.kind === "close") return tabs.close(act.subject);
    if (act.kind === "readEnded") return tabs.openNamed(act.tendy, act.name);
    setRefusal(null);
    if (act.kind === "spawn") return openDraft(act.parent);
    if (act.kind === "jump") {
      toggle.current();
      return;
    }
    if (act.kind === "next") return nextThatNeedsYou(null);
    if (act.kind === "rename")
      return setRenaming({ tendy: act.tendy, spot: act.spot, refusal: null });
    if (act.kind === "name") return nameTendy(act.tendy, act.name);
    if (act.kind === "takeRole")
      return client
        .call("tendies.takeRole", { tendy: act.tendy, role: act.role })
        .then(told("tendies.takeRole", act.tendy));
    if (act.kind === "move")
      return client
        .call("tendies.move", {
          tendy: act.tendy,
          parent: act.parent,
          why: act.why,
        })
        .then(told("tendies.move", act.tendy));
    if (act.kind === "order") {
      const answer = client.call("tendies.order", {
        tendy: act.tendy,
        after: act.after,
      });
      ordering(
        act.tendy,
        act.after,
        answer.then(
          (called) =>
            toldOf(called, wordsOf("tendies.order", act.tendy)) === null,
        ),
      );
      return answer.then(told("tendies.order", act.tendy));
    }
    if (act.kind === "snooze")
      return client
        .call("tendies.snooze", { of: act.tendy, until: act.until, why: "" })
        .then(told("tendies.snooze", act.tendy));
    if (act.kind === "wakeInto")
      return wakeInto(act.tendy, act.parent, act.why);
    if (act.kind === "answerMove")
      return client
        .call("tendies.answerMove", {
          tendy: act.tendy,
          head: act.head,
          answer: act.answer,
          words: act.words,
        })
        .then(told("tendies.answerMove", act.tendy));
    if (act.kind === "restart") return startOver(act.tendy);
    if (act.kind === "archive")
      return archive(act.tendy, "Archived from its row's menu.");
    if (act.kind === "answer") {
      const elsewhere =
        data.asks.find((one) => one.id === act.ask)?.from !== onScreen;
      return client
        .call("asks.answer", {
          ask: act.ask,
          version: act.version,
          replies: act.replies,
          ...(act.together === undefined ? {} : { together: act.together }),
        })
        .then((called) => {
          answeredWithUndo(act, called);
          if (outcomeOf(called).kind !== "answer") return;
          for (const one of answeredAsks(data, act))
            drafting.sendOn({ kind: "ask", ask: one.id });
          if (elsewhere && act.together === undefined)
            void client.call("asks.answeredFrom", {
              ask: act.ask,
              garden: onScreen,
            });
        });
    }
    if (act.kind === "dismiss")
      return client
        .call("asks.dismiss", { ask: act.ask })
        .then(answeredOrRefused);
    if (act.kind === "forget")
      return client
        .call("tendies.forget", { tendy: act.tendy })
        .then(saidOrThrown);
    if (act.kind === "dropWaiting")
      return client
        .call("waiting.drop", { id: act.waiting })
        .then(saidOrThrown);
    if (act.kind === "unstall")
      return client
        .call("tendies.unstall", { tendy: act.tendy, how: act.how })
        .then(saidOrThrown);
    if (act.kind === "erase")
      return client
        .call("boards.erase", { tendy: act.tendy, card: act.card })
        .then(saidOrThrown);
    if (act.kind === "place")
      return client
        .call("boards.place", { tendy: act.tendy, place: act.place })
        .then(saidOrThrown);
    if (act.kind === "settings")
      return settingsOn(gardenOpening(act.garden, home.id));
    const board = { kind: "tendy", tendy: act.tendy } as const;
    if (act.kind === "discard")
      return client.call("boards.discard", { board }).then(changed(act.tendy));
    act.kind satisfies "lock";
    return client.call("boards.lock", { board }).then(changed(act.tendy));
  };

  const doingRef = useRef(doing);
  doingRef.current = doing;
  const answers = useMemo(() => answersOn(client.call), [client.call]);
  const presses = useMemo(
    () => pressesOf((act) => doingRef.current(act), answers, ids),
    [answers, ids],
  );

  const onAct: Send = presses.send;

  const settingsOn = (first: OpensAt): void => {
    setSettingsAt((was) => ({
      first,
      times: was.times + 1,
      lands: null,
    }));
    tabs.open({ kind: "settings" });
  };

  const settingLanded = (id: SettingId): void => {
    setSettingsAt((was) => ({
      first: AT_THE_TOP,
      times: was.times + 1,
      lands: id,
    }));
    tabs.open({ kind: "settings" });
  };

  const programsOf = (garden: TendyId): void => {
    if (!actOffered({ kind: "settings", garden }, offered))
      return setRefusal(DONE_ON_THE_COMPUTER);
    settingsOn({
      kind: "section",
      section: tendJobId("models"),
      topic: "models",
      garden,
    });
  };

  const archive = (tendy: TendyId, why: string): Promise<void> => {
    const words = wordsOf("tendies.end", tendy);
    const name = nameIn(data, tendy);
    tabs.archived(
      tendy,
      data.tendies.find((each) => each.id === tendy)?.parent ?? null,
    );
    const answer = client.call("tendies.end", { tendy, why });
    archiving(tendy, answer.then(ended));
    return answer.then((called) => {
      const told = toldOf(called, words);
      if (told !== null) return setNotice(told);
      void stored.change(seenKey(tendy), () => becomes(null), "once");
      offer(
        { words: `${name} is archived.`, tone: "info" },
        { kind: "restore", tendy, name },
      );
    });
  };

  const wakeInto = async (
    tendy: TendyId,
    parent: TendyId,
    why: string,
  ): Promise<void> => {
    if (data.snoozes.some((one) => one.garden === tendy)) {
      const woke = await client.call("tendies.snooze", {
        of: tendy,
        until: { kind: "awake" },
        why: "",
      });
      const outcome = outcomeOf(woke);
      if (outcome.kind !== "answer" || outcome.answer.kind !== "done")
        return told("tendies.snooze", tendy)(woke);
      const done = outcome.answer.done;
      const woken = data.tendies.find((one) => one.id === done["woken"]);
      if (woken?.id === parent) return;
      const holder = woken === undefined ? null : snoozeOf(data, woken.id);
      if (woken !== undefined && holder !== null)
        return setNotice({
          words: `${nameIn(data, tendy)} woke back inside ${woken.name}, which is snoozed until ${whenWords(holder.until, stampOf(now) as At, viewer.timeZone)}.`,
          tone: "info",
        });
    }
    return client
      .call("tendies.move", { tendy, parent, why })
      .then(told("tendies.move", tendy));
  };

  const startOver = (tendy: TendyId): Promise<void> => {
    const name = nameIn(data, tendy);
    return client.call("tendies.startOver", { tendy }).then((called) => {
      const why = noticeOf(called);
      if (why !== null) return setRefusal(why);
      const notice: Notice = {
        words: `${name} started over in a new conversation.`,
        tone: "info",
      };
      if (!setAsideBy(called)) return setNotice(notice);
      offer(notice, { kind: "bringBack", tendy });
    });
  };

  const answeredWithUndo = (
    answer: Extract<Act, { kind: "answer" }>,
    called: Answered | Refused | Waits,
  ): void => {
    answeredOrRefused(called);
    const all = answeredAsks(data, answer);
    const [found] = all;
    if (found === undefined || outcomeOf(called).kind !== "answer") return;
    const words: Notice = {
      words:
        found.map === undefined
          ? `You answered ${nameIn(data, found.from)}.`
          : `You answered “${found.map.name}”.`,
      tone: "info",
    };
    if (found.askedBy === "program") return setNotice(words);
    offer(words, {
      kind: "takeBack",
      targets: all.map((one) => ({
        asker: one.from,
        question: askedIn(one).join(" "),
      })),
    });
  };

  const takeBack = (asker: TendyId, question: string): void => {
    const words = `I take back my answer to "${question}". Treat it as unanswered, and ask me again if you still need it.`;
    const name = nameIn(data, asker);
    void client
      .call("tendies.say", {
        tendy: asker,
        words,
        id: SayId.spelled(ids.mint()),
        goes: "now",
        files: [],
        pointed: [],
      })
      .then((called) =>
        setNotice(
          toldOf(called, wordsOf("tendies.say", asker)) ?? {
            words: `Told ${name} you took the answer back.`,
            tone: "info",
          },
        ),
      );
  };

  const pressOf = (undo: Undo): ToastPress => {
    if (undo.kind === "openStarted")
      return {
        word: "Open",
        glyph: "arrow_ur",
        onPress: () => {
          hideDraft();
          tabs.openStarted(undo.tendy, undo.name);
        },
      };
    if (undo.kind === "callBack")
      return {
        word: "Call back",
        glyph: "archive",
        onPress: () =>
          void archive(
            undo.tendy,
            "Called back from the toast after it started.",
          ),
      };
    if (undo.kind === "restore")
      return {
        word: "Restore",
        glyph: "restore",
        onPress: () => restoreFrom(undo.tendy, undo.name, () => {}),
      };
    if (undo.kind === "bringBack")
      return {
        word: "Bring back the earlier conversation",
        glyph: "restore",
        onPress: () =>
          void client
            .call("tendies.bringBack", { tendy: undo.tendy })
            .then(said),
      };
    return {
      word: "Take back",
      glyph: "undo",
      onPress: () =>
        undo.targets.forEach(({ asker, question }) =>
          takeBack(asker, question),
        ),
    };
  };

  const toggle = useRef(() => {});
  toggle.current = () =>
    findSlot !== null
      ? frameState.turnSide("press")
      : setJumping((was) => (was === null ? NOTHING_TYPED : null));

  const live = (tab: Subject): boolean =>
    (tab.kind !== "tendy" && tab.kind !== "terminal") ||
    data.tendies.some((each) => each.id === tab.tendy);
  const stepOf = (leaf: Leaf, delta: -1 | 1): Subject | null =>
    steppedFrom(leaf, delta, live, behind)?.entry ?? null;
  const tendyHere = (target: EventTarget | null): TendyId | null => {
    const row = rowTendyOf(target);
    if (row !== null) return row;
    const shown = focusedLeaf(tabs.tabs.workspace).active;
    return shown.kind === "tendy" && live(shown) ? shown.tendy : null;
  };
  const openBeside = (subject: Subject): void => {
    const beside = besideFocused(
      tabs.tabs.workspace,
      subject,
      roomOf(focusedLeaf(tabs.tabs.workspace).id),
    );
    if (beside.kind === "narrow") setRefusal(BESIDE_NARROW);
    tabs.change(() => beside.workspace);
  };
  const command = (order: ShellCommand, target: EventTarget | null): void => {
    const workspace = tabs.tabs.workspace;
    const leaf = focusedLeaf(workspace);
    if (draftingGarden && (order.kind === "out" || order.kind === "close-tab"))
      return hideDraft();
    if (draftingGarden && order.kind === "settings") {
      hideDraft();
      return tabs.open({ kind: "settings" });
    }
    if (
      draftingGarden &&
      order.kind !== "palette" &&
      order.kind !== "sidebar" &&
      order.kind !== "start"
    )
      return;
    if (order.kind === "palette")
      return void onAct({ kind: "jump", tendy: onScreen });
    if (order.kind === "close-tab")
      return tabs.change((held) => closedIn(held, leaf.id, leaf.active));
    if (order.kind === "new-tab")
      return sameTab(leaf.active, HOME)
        ? setNotice({
            words: "Home is already open in this tab.",
            tone: "info",
          })
        : tabs.openNew(HOME);
    if (order.kind === "focus-pane") {
      const next = panesOf(workspace.panes)[order.index];
      if (!next || next.id === leaf.id) return;
      const composing =
        target instanceof Element && target.matches("[data-composer] textarea");
      tabs.change((held) => focusedAt(held, order.index));
      // Do not leave a live input in the previous pane while the destination mounts.
      focusPane(next.id);
      const [to] = shownTendy(next.active, home.id);
      if (composing && to !== undefined)
        besides.get(chatKey(next.id, to))?.open();
      return;
    }
    if (order.kind === "tab") {
      if (leaf.tabs.length < 2) return;
      const next = tabStepped(workspace, order.delta);
      tabs.change(() => next);
      focusPane(leaf.id, tabKey(focusedLeaf(next).active));
      return;
    }
    if (order.kind === "history")
      return tabs.change((held) => walked(held, order.delta, live, behind));
    if (order.kind === "settings") return tabs.open({ kind: "settings" });
    if (order.kind === "reload") return opening.reload();
    if (order.kind === "split") {
      const splitting = split(workspace, order.edge, roomOf(leaf.id));
      if (splitting.kind === "narrow") return setRefusal(NARROW_WORDS);
      return tabs.change(() => splitting.workspace);
    }
    if (order.kind === "find") {
      const [chat] = shownTendy(leaf.active, home.id);
      if (chat === undefined) return;
      if (runInBox(chat, order)) return;
      const talking = chatInView(chat);
      if (talking === undefined) return;
      runOnceDrawn(chat, order);
      return talking.open();
    }
    if (order.kind === "talk") return foot === null ? undefined : talkTo(foot);
    if (order.kind === "start") return startFrom(order.noGarden);
    if (order.kind === "kit")
      return offered.readKit
        ? tabs.open({ kind: "kit" })
        : setRefusal("The kit is unavailable in this preview.");
    if (order.kind === "sidebar") return frameState.turnSide("keys");
    if (order.kind === "move") return moveFrom(target, order.direction);
    if (order.kind === "open") return openStop(target, frameActs);
    if (order.kind === "along") return alongFrom(target, frameActs);
    if (order.kind === "next")
      return foot === null ? undefined : nextThatNeedsYou(target);
    if (order.kind === "skip")
      return foot === null ? undefined : skipCall(callAt(target));
    if (order.kind === "out") return stepOut();
    const tendy = tendyHere(target);
    if (order.kind === "composer")
      return tendy === null ? undefined : void runInBox(tendy, order.command);
    if (order.kind === "beside")
      return tendy === null ? undefined : openBeside({ kind: "tendy", tendy });
    if (order.kind === "rename") return renameHere(target);
    if (tendy === null) return;
    if (
      order.kind === "archive" &&
      tendy !== home.id &&
      !isBackyard(data, tendy)
    )
      void onAct({ kind: "archive", tendy });
  };
  const startFrom = (noGarden: "home" | "nothing"): void => {
    const parent = foot ?? (noGarden === "home" ? home.id : null);
    if (parent !== null) void onAct({ kind: "spawn", parent });
  };
  const talkTo = (tendy: TendyId): void => {
    const talking = chatInView(tendy);
    if (talking !== undefined) return talking.open();
    setTalkWanted(tendy);
    gardenOpened(tendy);
  };
  talkToRef.current = talkTo;
  const renameHere = (target: EventTarget | null): void => {
    const row = rowTendyOf(target);
    const spot =
      target instanceof Element
        ? (target.closest("[data-name-spot]")?.getAttribute("data-name-spot") ??
          null)
        : null;
    if (row !== null && spot !== null)
      return isBackyard(data, row)
        ? undefined
        : void onAct({ kind: "rename", tendy: row, spot });
    if (board !== null && !isBackyard(data, board.of))
      void onAct({ kind: "rename", tendy: board.of, spot: HEAD_SPOT });
  };
  const gardenOpened = (tendy: TendyId): void =>
    void onAct({
      kind: "open",
      subject: tendy === home.id ? { kind: "home" } : { kind: "tendy", tendy },
    });
  const askerOpened = (tendy: TendyId): void => {
    const ask = tendyAsks(data, tendy, now)[0];
    if (ask !== undefined) return openAsk(ask.open);
    questions.close();
    gardenOpened(tendy);
  };
  const nextThatNeedsYou = (target: EventTarget | null): void => {
    const step = touched ? "none here" : nextNeedFrom(target);
    if (step === "went") return;
    const live = nextLive();
    if (step === "at the last") {
      const beyond = elsewhere();
      if (beyond === null) return firstNeed();
      return beyond.inside
        ? askerOpened(beyond.asker.id)
        : setNexting({ kind: "open", waiting: beyond, here: { kind: "last" } });
    }
    const waiting = nextWaiting(live, NONE_DRAWN);
    if (waiting !== null && (waiting.inside || touched))
      return askerOpened(waiting.asker.id);
    const own = waitingHere(live);
    setNexting({
      kind: "open",
      waiting,
      here:
        own === null ? { kind: "nothing" } : { kind: "only", name: own.name },
    });
  };
  const nothingElse = (): void =>
    setNotice({ words: NOTHING_ELSE, tone: "info" });
  // Back on the question, never left on what answers it, where the next Enter would pick.
  const staysOn = (passed: HTMLElement | null): void => {
    if (passed !== null) enterCall(passed);
    nothingElse();
  };
  const elsewhere = (): Waiting | null => {
    const live = nextLive();
    return nextWaiting(
      live,
      new Set([...askersDrawn(), ...helpersOf(data, live.here)]),
    );
  };
  const skipCall = (passed: HTMLElement | null): void => {
    if (passCall(passed) === "at the last") skipOn(passed);
  };
  const skipOn = (passed: HTMLElement | null): void => {
    const beyond = elsewhere();
    if (beyond === null) return roundFrom(passed) ? undefined : staysOn(passed);
    return beyond.inside || touched
      ? askerOpened(beyond.asker.id)
      : setNexting({ kind: "open", waiting: beyond, here: { kind: "last" } });
  };
  // The phone's card stands over the board, so the next one is found in the data: the asker's own first, then T's round.
  const skipOpened = (opened: CallId): void => {
    const asker = data.asks.find((one) => one.id === opened)?.from;
    if (asker === undefined) return;
    const own = tendyAsks(data, asker, now);
    const at = own.findIndex(
      (one) =>
        one.ask === opened ||
        one.shared?.together.some((member) => member.ask === opened),
    );
    const after = own[at + 1];
    if (after !== undefined) return openAsk(after.open);
    // A map several Tendies share is passed as one, not again at each of them.
    const map = own[at]?.shared;
    const besideMap = (tendy: TendyId): AskView | undefined =>
      tendyAsks(data, tendy, now).find(
        (one) => map === undefined || one.shared?.key !== map.key,
      );
    const onlyOnMap = (map?.sources ?? [])
      .map((one) => one.open.tendy)
      .filter((tendy) => besideMap(tendy) === undefined);
    const beyond = nextWaiting(nextLive(), new Set<string>(onlyOnMap));
    const next = beyond === null ? undefined : besideMap(beyond.asker.id);
    if (next !== undefined) return openAsk(next.open);
    if (beyond !== null) return askerOpened(beyond.asker.id);
    return at > 0 ? openAsk(own[0]!.open) : nothingElse();
  };
  skipRef.current = (call) => {
    if (questions.opened !== null) return skipOpened(questions.opened);
    const drawn = callNamed(call);
    return drawn === null ? skipOn(null) : skipCall(drawn);
  };
  const stepOut = (): void => {
    if (foot !== null && runInBox(foot, { kind: "abort" })) return;
    if (
      foot !== null &&
      escStops(offered.stopTurns, data, foot, stops.now(foot))
    )
      return footStop.press();
    const fold = foot === null ? null : (chatInView(foot)?.fold ?? null);
    if (fold !== null) return fold();
    const around =
      data.tendies.find((one) => one.id === onScreen)?.parent ?? null;
    if (around !== null) gardenOpened(around);
  };
  useShellCommands(platform, command, !practicing);

  const activeSubject = focusedLeaf(tabs.tabs.workspace).active;
  const lookedPlace = useMemo(() => stashes(LOOKED_KEY), [stashes]);
  const { standing: talksAt, held: talksOver } = useTalks({
    visibility,
    data,
    home: home.id,
    active: activeSubject,
    current: caughtUp,
    keep: lookedPlace,
    openSubject: tabs.open,
  });
  const openPlace = (subject: Subject): void =>
    onPhone && subject.kind === "home" ? talksOver.leave() : tabs.open(subject);
  const openBubbleFold =
    foot === null ? null : (chatInView(foot)?.fold ?? null);
  // Words go along only from the field they were typed in, while it is in view.
  typedTo.current = (tendy) => {
    const inView =
      talksAt.kind === "page"
        ? talksAt.tendy === tendy
        : (chatInView(tendy)?.fold ?? null) !== null;
    return inView ? holdStore.get(tendy).draft : "";
  };
  talksOverRef.current = (tendy) => talksOver.open(tendy, false);
  standsAt.current = (tendy) =>
    onPhone
      ? talksAt.kind === "page" && talksAt.tendy === tendy
      : shownTendy(tabs.tabs.active, home.id).includes(tendy);
  boardSeen.current = (tendy) => {
    talksOver.open(tendy, false);
    talksOver.showBoard(tendy);
  };
  const layersOpen =
    Number(draftingGarden) +
    Number(frameState.side === "turned") +
    Number(openBubbleFold !== null) +
    Number(!sameTab(activeSubject, HOME) || talksAt.kind === "page");
  const sheets = useTouchBack(layout !== "panes", layersOpen, () => {
    if (draftingGarden) return hideDraft();
    if (frameState.side === "turned") return frameState.restSide("press");
    if (talksAt.kind === "page") return talksOver.leave();
    if (openBubbleFold !== null) return openBubbleFold();
    const back = stepOf(focusedLeaf(tabs.tabs.workspace), -1);
    if (back !== null) return command({ kind: "history", delta: -1 }, null);
    if (!sameTab(activeSubject, HOME)) tabs.open(HOME);
  });

  const openFrom = (subject: Subject, opens: Opens): void =>
    opens === "beside" ? openBeside(subject) : openPlace(subject);

  type Jump =
    | { readonly row: PaletteRow; readonly opens: Opens }
    | { readonly order: ShellCommand };
  const afterDraft = useRef<Jump | null>(null);
  const chooseJump = (choice: Jump): void => {
    jumped();
    if ("row" in choice) remembered.record(choice.row.id, jumping?.query ?? "");
    if (
      draftingGarden &&
      ("row" in choice
        ? choice.row.run.kind !== "spawn"
        : choice.order.kind === "split")
    ) {
      afterDraft.current = choice;
      hideDraft();
      return;
    }
    followJump(choice);
  };
  useLayoutEffect(() => {
    const jump = afterDraft.current;
    if (draftingGarden || jump === null) return;
    afterDraft.current = null;
    followJump(jump);
  }, [draftingGarden]);
  const followJump = (choice: Jump): void => {
    if ("order" in choice) return command(choice.order, null);
    const { row, opens } = choice;
    const { run } = row;
    if (run.kind === "open") return openFrom(run.subject, opens);
    if (run.kind === "spawn")
      return void onAct({ kind: "spawn", parent: run.parent });
    if (run.kind === "split")
      return command({ kind: "split", edge: "right" }, null);
    if (run.kind === "setting") return settingLanded(run.id);
    if (run.kind === "move") return void runInBox(run.tendy, { kind: "move" });
    const focused = focusedLeaf(tabs.tabs.workspace);
    if (run.kind === "window") return openWindow(focused.active, focused.id);
    restoreFrom(run.tendy, run.name, () => {
      if (opens === "beside") openBeside({ kind: "tendy", tendy: run.tendy });
    });
  };

  const restoreFrom = (
    tendy: TendyId,
    name: string,
    then: () => void,
  ): void => {
    setRefusal(null);
    void restoreTendy(client, tendy).then((refusal) => {
      if (refusal !== null) return setRefusal(refusal);
      tabs.openNamed(tendy, name);
      then();
    });
  };

  const openWindow = (subject: Subject, from: PaneId): void =>
    void opening.windows
      .open(subject, tabs.tabs.labelOf(subject))
      .then((refusal) => {
        setRefusal(refusal);
        if (refusal === null)
          tabs.change((held) => closedIn(held, from, subject));
      });

  const answeredOrRefused = <A,>(called: A | Refused | Waits): void => {
    const outcome = outcomeOf(called);
    if (outcome.kind !== "refused") return;
    setRefusal(outcome.why);
    throw failureOf(outcome);
  };

  const startingId = startingIn?.id ?? null;
  const readStartPicks = useCallback<ReadPicks>(
    async (role, machine) =>
      startingId === null
        ? { kind: "reading" }
        : readPicks(client.call, {
            kind: "start",
            parent: startingId,
            role,
            machine,
          }),
    [client, startingId],
  );

  const started = async (
    parent: Tendy,
    role: RoleId,
    name: string | null,
    brief: string,
    machine: string,
    route: Picked | null,
    works: StartWorks,
    entrance: Entrance,
    turned: Promise<void>,
    modelChoice: Draft["modelChoice"],
  ): Promise<Notice | null> => {
    const outcome = outcomeOf(
      await client.call("tendies.start", {
        ...(modelChoice ? { choice: modelChoice } : {}),
        role,
        parent: parent.id,
        name,
        brief,
        machine,
        route,
        works,
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    );
    if (outcome.kind === "refused")
      return { words: outcome.why, tone: "error" };
    if (outcome.kind === "answer" && outcome.answer.kind === "refused")
      return { words: outcome.answer.refusal.why, tone: "error" };
    const waitsFor = waitsForOf(outcome);
    if (waitsFor !== null) {
      setRefusal(`The new Tendy waits for ${waitsFor}.`);
      return null;
    }
    const tendy = outcome.kind === "answer" ? startedBy(outcome.answer) : null;
    if (tendy === null)
      return {
        words:
          "Tend could not confirm the new Tendy. Check the sidebar before trying again.",
        tone: "error",
      };
    const kind = await entrances.confirmed(entrance);
    await turned;
    const where = nameIn(data, parent.id);
    const success: Notice = {
      words:
        name === null
          ? `Started a Tendy in ${where}.`
          : `Started ${name} in ${where}.`,
      tone: "info",
    };
    if (!draftShowing.current) {
      offer(success, { kind: "openStarted", tendy, name: name ?? NEW_TENDY });
      return null;
    }
    const card = startingBrief.current?.getBoundingClientRect() ?? null;
    const peek = startingPeek.current?.getBoundingClientRect() ?? null;
    setStarting(null);
    const landed = () =>
      setArriving((current) => (current?.landed === landed ? null : current));
    setArriving(
      kind === "instant"
        ? null
        : {
            tendy,
            kind,
            from: card === null || peek === null ? null : { card, peek },
            landed,
          },
    );
    tabs.openStarted(tendy, name ?? NEW_TENDY);
    offer(success, { kind: "callBack", tendy });
    return null;
  };

  const start = (
    parent: Tendy,
    role: RoleId,
    name: string | null,
    brief: string,
    machine: string,
    route: Picked | null,
    works: StartWorks,
    draft: Draft,
    by: MovedBy,
  ): void => {
    if (startInFlight.current !== null) return;
    const attempt = Symbol();
    startInFlight.current = attempt;
    const entrance = entrances.next(by, leaves.still());
    const pending = () => {
      // The view transition can run after a refusal has restored the draft.
      if (startInFlight.current === attempt)
        setStarting((now) =>
          now === null ? null : { ...now, pending: draft },
        );
    };
    const turned =
      entrance === "rappel" ? turn(pending) : Promise.resolve(pending());
    void asked(
      () =>
        started(
          parent,
          role,
          name,
          brief,
          machine,
          route,
          works,
          entrance,
          turned,
          draft.modelChoice,
        ),
      (notice) => notice,
      (why): Notice => ({
        words: `Nothing was started: ${FAILED}: ${why}`,
        tone: "error",
      }),
    ).then((notice) => {
      startInFlight.current = null;
      if (notice !== null && !draftShowing.current) setFailedStart(notice);
      setStarting((now) =>
        notice === null || now === null
          ? null
          : { ...now, unstarted: { draft, notice }, pending: null },
      );
    });
  };

  const refusalOf = (called: Answer | Refused | Waits): string | null => {
    const outcome = outcomeOf(called);
    if (outcome.kind === "refused") return outcome.why;
    if (outcome.kind === "answer" && outcome.answer.kind === "refused")
      return outcome.answer.refusal.why;
    return null;
  };

  const nameTendy = async (tendy: TendyId, name: string): Promise<void> => {
    if (renaming === null || renaming.tendy !== tendy || sendingName.current)
      return;
    if (data.tendies.some((one) => one.id === tendy && one.name === name))
      return setRenaming(null);
    sendingName.current = true;
    const shown = await asked(
      () => client.call("tendies.rename", { tendy, name }),
      (called) => ({
        refusal: refusalOf(called),
        notice: toldOf(called, wordsOf("tendies.rename", renaming.tendy)),
      }),
      (why) => ({
        refusal: `The name was not sent: ${FAILED}: ${why}`,
        notice: null,
      }),
    );
    sendingName.current = false;
    const refusal = shown.refusal;
    const sentFrom = (now: Renaming | null): now is Renaming =>
      now !== null && now.tendy === tendy && now.spot === renaming.spot;
    if (refusal !== null)
      return setRenaming((now) => (sentFrom(now) ? { ...now, refusal } : now));
    setNotice(shown.notice);
    setRenaming((now) => (sentFrom(now) ? null : now));
  };

  const conversation = (tendy: TendyId, shown: Shown): ReactNode => {
    const found = data.tendies.find((each) => each.id === tendy);
    if (found === undefined) return null;
    return (
      <HeldTalk
        key={tendy}
        store={holdStore}
        platform={platform}
        asked={shown.asks}
        transcript={shown.transcript}
        client={client}
        ids={ids}
        data={data}
        tendy={found}
        now={now}
        viewer={viewer}
        outside={outside}
        leaves={leaves}
        notice={setNotice}
        onSettings={programsOf}
        stashAt={stashes(stashKey(tendy))}
        outbox={outbox}
        readingAt={stashes(readingKey(tendy))}
        boxes={boxes}
        stops={stops}
        onAct={onAct}
        files={files}
        sighting={null}
        lostKeyboard={false}
      />
    );
  };
  conversationRef.current = conversation;

  const face = useSyncExternalStore(appearance.watch, appearance.face);
  const namesKey = tendyNamesKey(data.tendies);
  const regionsKey = tendyRegionsKey(data.tendies);
  const commentMeta = useMemo(
    () => ({ whoOf: whoIn(data), naming: namingIn(data) }),
    [namesKey, regionsKey, data.drawn, data.asks, data.answered],
  );
  const aims = useMemo(
    () => ({ kind: "kept" as const, aim, keep: setAim }),
    [aim],
  );
  const windowPorts = useMemo(
    () =>
      windowOf(
        windowFactsOf(
          props,
          { reach, data, now, drafting, pages, face, stops, shows },
          { outside, notice: setNotice, aims, downloads },
          commentMeta,
        ),
      ),
    [
      platform,
      reach,
      clock,
      outside,
      setNotice,
      drafting,
      data.threads,
      data.waiting,
      commentMeta,
      now,
      viewer,
      aims,
      downloads,
      scroll,
      visibility,
      pages,
      starts,
      stashes,
      stored,
      face,
      stops,
      shows,
    ],
  );
  const drawing = useMemo<Drawing>(
    () => ({ window: windowPorts, presses, renaming }),
    [windowPorts, presses, renaming],
  );
  const settingsPagePort = useMemo<SettingsPort>(
    () => ({
      kind: "open",
      sections,
      appearance,
      updates,
      overlay,
      layout: "topics",
      opensAt: settingsAt.first,
      lands: settingsAt.lands,
      asked: settingsAt.times,
      onShown: (first) =>
        setSettingsAt((was) => ({ ...was, first, lands: null })),
      garden: openedFor(settingsAt.first),
      critical: phoneApp ? "asks first" : "writes at once",
      keepers: seatedKeepers,
    }),
    [
      phoneApp,
      sections,
      appearance,
      updates,
      overlay,
      seatedKeepers,
      settingsAt.first,
      settingsAt.lands,
      settingsAt.times,
    ],
  );
  const liveBoardIds = useMemo(() => {
    const ids = new Set<TendyId>();
    for (const one of data.tendies) ids.add(one.id);
    for (const one of data.descriptions) ids.add(one.tendy);
    return ids;
  }, [namesKey, data.descriptions]);
  const tabDrawn = useCallback(
    (tab: Subject, listing: Listing): ReactNode | null => {
      if (tab.kind === "settings")
        return (
          <ShippedSurface
            text={SETTINGS}
            homeId={home.id}
            drawing={drawing}
            insideFrame={insideFrame}
            frameListing={frameListing}
            settings={settingsPagePort}
            besideHome={besideHome}
          />
        );
      if (tab.kind === "archive")
        return (
          <ArchiveSearchKept.Provider value={archiveSearch}>
            <ShippedSurface
              text={ARCHIVE}
              homeId={home.id}
              drawing={drawing}
              insideFrame={insideFrame}
              frameListing={frameListing}
              settings={NO_SETTINGS}
              besideHome={besideHome}
            />
          </ArchiveSearchKept.Provider>
        );
      if (tab.kind === "health")
        return (
          <ShippedSurface
            text={HEALTH}
            homeId={home.id}
            drawing={drawing}
            insideFrame={insideFrame}
            frameListing={frameListing}
            settings={NO_SETTINGS}
            besideHome={besideHome}
          />
        );
      if (tab.kind === "kit")
        return (
          <Suspense fallback={null}>
            <KitPage />
          </Suspense>
        );
      if (tab.kind === "terminal")
        return <TerminalSeat hosts={terminalHosts} tendy={tab.tendy} />;
      const [tendy] = shownTendy(tab, home.id);
      if (tendy === undefined) return null;
      if (caughtUp && !liveBoardIds.has(tendy)) return null;
      return (
        <BoardSurface
          tendy={tendy}
          tab={tab}
          listing={listing}
          drawing={drawing}
          insideFrame={insideFrame}
          talkingSeats={talkingSeats}
          sections={sections}
          appearance={appearance}
          updates={updates}
          overlay={overlay}
          canvasOf={canvasOf}
          onPress={stablePress}
        />
      );
    },
    [
      home.id,
      drawing,
      insideFrame,
      frameListing,
      settingsPagePort,
      besideHome,
      archiveSearch,
      terminalHosts,
      liveBoardIds,
      caughtUp,
      talkingSeats,
      sections,
      appearance,
      updates,
      overlay,
      canvasOf,
      stablePress,
    ],
  );

  const unsent = useMemo<TalksHeld["unsent"]>(() => {
    const shown = new WeakMap<Held, Unsent>();
    return {
      watch: holdStore.subscribe,
      now: (tendy) => {
        const held = holdStore.get(tendy);
        const kept = shown.get(held);
        if (kept !== undefined) return kept;
        const now = { words: held.draft, files: held.files.length };
        shown.set(held, now);
        return now;
      },
    };
  }, [holdStore]);
  const boardBehind = useCallback(
    (tendy: TendyId): ReactNode => (
      <GardenPanel label={nameIn(dataRef.current, tendy)}>
        <BoardSurface
          tendy={tendy}
          tab={tendy === home.id ? HOME : { kind: "tendy", tendy }}
          listing={frameListing}
          drawing={drawing}
          insideFrame={insideFrame}
          talkingSeats={INERT_SEATS}
          sections={sections}
          appearance={appearance}
          updates={updates}
          overlay={overlay}
          canvasOf={canvasOf}
          onPress={stablePress}
        />
      </GardenPanel>
    ),
    [
      home.id,
      frameListing,
      drawing,
      insideFrame,
      sections,
      appearance,
      updates,
      overlay,
      canvasOf,
      stablePress,
    ],
  );

  const stepOfRef = useRef(stepOf);
  stepOfRef.current = stepOf;
  const stableStepOf = useCallback(
    (leaf: Leaf, delta: -1 | 1) => stepOfRef.current(leaf, delta),
    [],
  );

  const commandRef = useRef(command);
  commandRef.current = command;
  const runCommand = useCallback(
    (order: ShellCommand) => commandRef.current(order, null),
    [],
  );

  const openWindowRef = useRef(openWindow);
  openWindowRef.current = openWindow;
  const stableOpenWindow = useCallback(
    (subject: Subject, from: PaneId) => openWindowRef.current(subject, from),
    [],
  );

  const stableSetRefusal = useCallback(
    (words: string | null): void =>
      setNotice(words === null ? null : { words, tone: "error" }),
    [setNotice],
  );

  const dataRef = useRef(data);
  dataRef.current = data;
  const restoreFromRef = useRef(restoreFrom);
  restoreFromRef.current = restoreFrom;
  const endedTab = useCallback(
    (tendy: TendyId, gone: ReactNode) => (
      <EndedOr
        key={tendy}
        client={client}
        tendy={tendy}
        gone={gone}
        shown={(line) => (
          <div
            role="tabpanel"
            aria-label={line.name}
            className="flex min-h-0 flex-1 flex-col"
          >
            <EndedTalk
              client={client}
              line={line}
              data={dataRef.current}
              now={now}
              viewer={viewer}
              onRestore={() =>
                restoreFromRef.current(line.id, line.name, () => {})
              }
              onAct={onAct}
              boxes={boxes}
            />
          </div>
        )}
      />
    ),
    [client, now, viewer, onAct, boxes],
  );

  const draftPage = (): ReactNode => {
    if (starting === null || !starting.visible) return null;
    if (starting.pending !== null)
      return (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-paper px-5 py-6">
          <div className="mx-auto my-auto flex w-full max-w-reading flex-col gap-5">
            <p
              role="status"
              aria-label={`Starting ${draftTitle}`}
              className="m-0 text-center text-pane-title font-semibold wrap-anywhere"
            >{`Starting ${draftTitle}…`}</p>
            <div className="relative">
              <img
                ref={startingPeek}
                src={PEEK}
                alt=""
                draggable={false}
                className="pointer-events-none absolute right-[1%] bottom-full z-10 w-[24%] max-w-44 translate-y-[16%] select-none [view-transition-name:new-peek]"
              />
              <p
                ref={startingBrief}
                className="m-0 rounded-card border border-line bg-surface px-5 py-4 text-prose whitespace-pre-wrap wrap-anywhere [view-transition-name:new-brief]"
              >
                {starting.pending.brief}
              </p>
            </div>
          </div>
        </div>
      );
    const named = reach.machineWords(data);
    if (startingIn === null)
      return (
        <div role="alert" className="m-auto flex flex-col items-center gap-3">
          That garden is no longer available.
          <button
            type="button"
            className={pressClass("quiet")}
            onClick={() => moveDraft(home.id)}
          >
            Use Home
          </button>
        </div>
      );
    return (
      <SpawnComposer
        key={startingIn.id}
        location={{
          parent: startingIn.id,
          options: parents.map((one) => ({
            value: one.id,
            label: nameIn(data, one.id),
          })),
          change: moveDraft,
        }}
        onDraft={rememberDraft}
        onHide={hideDraft}
        garden={startingIn.id === home.id ? HOME_NAME : startingIn.name}
        rolesOf={(machine) => offeredOn(data, machine)}
        machines={machineChoices(data, now, named)}
        machineNamed={named}
        machine={startingIn.machine}
        unstarted={starting.unstarted}
        readPicks={readStartPicks}
        host={pickerHostOf(client.call)}
        repositoryOf={(on) => spawnRepositoryOf(data, startingIn.id, on)}
        foldersOn={(machine) =>
          foldersOnMachine(client.call, machine, named(machine))
        }
        lookFolder={(machine, at) =>
          folderLookedOn(client.call, machine, named(machine), at)
        }
        onSettings={() => {
          hideDraft();
          programsOf(startingIn.id);
        }}
        onStart={(...args) => start(startingIn, ...args)}
        onCancel={() => setStarting(null)}
      />
    );
  };

  const draftPageRef = useRef(draftPage);
  draftPageRef.current = draftPage;
  const draftPendingFlag = starting?.pending === null ? "0" : "1";
  const draftStateKey = draftingGarden
    ? `${starting?.parent ?? ""}:${draftPendingFlag}:${draftTitle}:${starting?.unstarted?.notice?.words ?? ""}`
    : "";
  const pressOfRef = useRef(pressOf);
  pressOfRef.current = pressOf;
  const noticeSeat = useCallback(
    () => (
      <RefusalStrip
        still={leaves.still()}
        notice={toast === null ? null : toast.notice}
        press={
          toast === null || toast.undo === null
            ? null
            : pressOfRef.current(toast.undo)
        }
        onGone={() => setNotice(null)}
      />
    ),
    [toast, leaves, setNotice],
  );
  const talksHeld = useMemo<TalksHeld>(() => {
    const held = {
      ...talksOver,
      unsent,
      board: boardBehind,
      notice: noticeSeat,
      list: () => null,
      under: true,
    };
    return {
      ...held,
      under: false,
      list: () => (
        <TalksContext.Provider value={held}>
          <TalksSurface
            label={HOME_NAME}
            here={home.id}
            text={TALKS}
            drawing={drawing}
            insideFrame={insideFrame}
            listing={frameListing}
            seats={talkingSeats}
            still={leaves.still}
          />
        </TalksContext.Provider>
      ),
    };
  }, [
    talksOver,
    unsent,
    boardBehind,
    noticeSeat,
    home.id,
    drawing,
    insideFrame,
    frameListing,
    talkingSeats,
    leaves,
  ]);
  const gardensSeat = useCallback(
    (): ReactNode => (
      <ArrivingTendy.Provider value={draftingGarden ? null : arriving}>
        <NoticesElsewhere when={draftingGarden} above={null}>
          <div
            className={draftingGarden ? "hidden" : "contents"}
            hidden={draftingGarden}
          >
            {talksAt.kind === "elsewhere" ? null : (
              <TalksContext.Provider value={talksHeld}>
                <TalksSurface
                  label={tabs.tabs.labelOf(activeSubject)}
                  here={talksAt.kind === "page" ? talksAt.tendy : home.id}
                  text={talksAt.kind === "page" ? TALK_PAGE : TALKS}
                  drawing={drawing}
                  insideFrame={insideFrame}
                  listing={frameListing}
                  seats={talkingSeats}
                  still={leaves.still}
                />
              </TalksContext.Provider>
            )}
            {talksAt.kind !== "elsewhere" ? null : (
              <GardenShell
                layout={layout}
                held={tabs}
                drawnOf={tabDrawn}
                presses={presses}
                onWindow={stableOpenWindow}
                onNotice={stableSetRefusal}
                stepOf={stableStepOf}
                onCommand={runCommand}
                steps={steps}
                ended={endedTab}
              />
            )}
          </div>
        </NoticesElsewhere>
        <div
          className={
            draftingGarden ? "flex min-h-0 min-w-0 flex-1 flex-col" : "hidden"
          }
          hidden={!draftingGarden}
        >
          {draftingGarden ? draftPageRef.current() : null}
        </div>
      </ArrivingTendy.Provider>
    ),
    [
      arriving,
      draftingGarden,
      draftStateKey,
      layout,
      tabs,
      tabDrawn,
      presses,
      stableOpenWindow,
      stableSetRefusal,
      stableStepOf,
      runCommand,
      steps,
      endedTab,
      talksAt,
      talksHeld,
      home.id,
      drawing,
      insideFrame,
      frameListing,
      talkingSeats,
    ],
  );

  const themeSeat = useCallback(
    () => <ThemePress appearance={appearance} onRefused={stableSetRefusal} />,
    [appearance, stableSetRefusal],
  );
  const stepsSeat = useCallback(
    (at: "folded" | "peeking") =>
      at === "folded" && steps !== "in the bar" ? null : (
        <FocusedSteps
          held={tabs}
          stepOf={stableStepOf}
          onCommand={runCommand}
          printed={at === "peeking" ? KEYED_STEPS : UNKEYED_STEPS}
        />
      ),
    [steps, tabs, stableStepOf, runCommand],
  );
  const openHomeDraftRef = useRef<() => void>(() => {});
  openHomeDraftRef.current = () => openDraft(home.id);
  const openHomeDraft = useCallback(() => openHomeDraftRef.current(), []);
  const toastSeat = useCallback(
    () => (
      <>
        {noticeSeat()}
        {failedStart !== null && !draftingGarden ? (
          <FailedStart
            title={draftTitle}
            reason={failedStart.words}
            still={leaves.still()}
            onResume={openHomeDraft}
            onDismiss={() => setFailedStart(null)}
          />
        ) : null}
        {alerts.kind === "none" || phoneApp ? null : (
          <SignInPages
            asks={dataRef.current.asks}
            connected={lost === null}
            focus={alerts.focus}
            open={outside.open}
          />
        )}
        <NotesBlocked still={leaves.still()} />
        {alerts.kind === "none" ? null : (
          <AskNotices
            asks={dataRef.current.asks}
            quiet={(ask) => !calling.has(ask.id)}
            cardOf={(ask) => cardOfAsk(dataRef.current, ask)}
            connected={lost === null}
            nameOf={(tendy) => nameIn(dataRef.current, tendy)}
            inView={visibleGardens}
            inSettings={
              draftingGarden
                ? []
                : shownKeepers.flatMap(({ id }) => [
                    id,
                    ...helpersOf(dataRef.current, id),
                  ])
            }
            notifier={alerts.notifier}
            focus={alerts.focus}
            still={leaves.still()}
            onOpenTendy={(tendy) => openFromNoticeRef.current(tendy, "tendy")}
            onOpenAll={() => openFromNoticeRef.current(home.id, "tendy")}
          />
        )}
      </>
    ),
    [
      noticeSeat,
      failedStart,
      draftTitle,
      draftingGarden,
      openHomeDraft,
      alerts,
      data.asks,
      calling,
      lost,
      namesKey,
      visibleGardens,
      shownKeepers,
      home.id,
      leaves,
      setNotice,
      outside,
    ],
  );

  const update = useMemo(
    () =>
      updates === null ? null : (
        <Guard name="The sidebar update" given={[updates]} failing={IN_PLACE}>
          <UpdateSlot port={updates} daemon="up" />
        </Guard>
      ),
    [updates],
  );

  const frameSeats = useMemo<Seats>(
    () => ({
      beside: NOTHING_BESIDE,
      outlet: gardensSeat,
      theme: themeSeat,
      steps: stepsSeat,
      toast: toastSeat,
      update,
    }),
    [gardensSeat, themeSeat, stepsSeat, toastSeat, update],
  );

  const draftVisible = starting?.visible ?? false;
  const draftBusy = starting !== null && starting.pending !== null;
  const draftFailed =
    !!starting?.unstarted?.notice && !draftBusy && !draftVisible;
  const hasStarting = starting !== null;
  const gardenDraftValue = useMemo(
    () =>
      offered.startTendies
        ? {
            open: openHomeDraft,
            draft: hasStarting
              ? {
                  title: draftTitle,
                  busy: draftBusy,
                  visible: draftVisible,
                  failed: draftFailed,
                }
              : null,
          }
        : null,
    [
      offered.startTendies,
      openHomeDraft,
      hasStarting,
      draftTitle,
      draftBusy,
      draftFailed,
      draftVisible,
    ],
  );

  const { drafts: comments } = drafting.book;
  const standing = useMemo<Standing>(
    () => (caughtUp ? CURRENT : { kind: "kept", outbox, comments }),
    [caughtUp, outbox, comments],
  );

  const workspace = (
    <Current.Provider value={standing}>
      <Skipping.Provider value={skips}>
        <WindowGiven window={windowPorts}>
          <AnswerSheetHost
            sheet={questions}
            data={data}
            now={now}
            nextWaits={
              questions.opened !== null &&
              nextWaiting(nextLive(), NONE_DRAWN) !== null
            }
            questions={
              questions.opened === null
                ? NO_QUESTIONS
                : waitersIn(nextLive())
                    .flatMap((one) => tendyAsks(data, one, now))
                    .filter(
                      (one) => one.waitsFor === null && answersHere(data, one),
                    )
            }
            onAnswered={({ tendy, words }) =>
              holding(tendy)((was) =>
                was.draft.trim() === words ? { ...was, draft: "" } : was,
              )
            }
            act={onAct}
          >
            <div
              className={cx(
                "relative flex h-full flex-col",
                layout === "panes" ? "" : SAFE_EDGES,
              )}
              data-app=""
            >
              <AboveTheFrame
                at={layout === "panes" ? "in the strip" : "in the page"}
              >
                {lost === null ? (
                  <OutOfReachBanners
                    machines={data.machines}
                    naming={naming}
                    redial={offered.reconnectMachines ? redial : null}
                    signIn={
                      offered.signInMachines
                        ? (machine) => machineSignInCalls(client.call, machine)
                        : null
                    }
                    onRefuse={setRefusal}
                  />
                ) : null}
              </AboveTheFrame>
              <FindSeatContext.Provider value={findSeat}>
                <GardenDraft.Provider value={gardenDraftValue}>
                  <div
                    data-frame-host=""
                    className="flex min-h-0 flex-1 flex-col [&_div:has([data-shell])]:h-full"
                  >
                    <Surface
                      text={frame}
                      ports={portsOf(
                        drawing,
                        "tend",
                        { data, now, here: onScreen, inView },
                        NOTHING_TOLD,
                        frameSeats,
                        IN_THE_WINDOW,
                        NOTHING_COVERED,
                        sharedFrame,
                        frameListing,
                        NO_SETTINGS,
                      )}
                    />
                  </div>
                </GardenDraft.Provider>
              </FindSeatContext.Provider>
              {jumping === null ? null : (
                <JumpPalette
                  find={findSlot}
                  platform={platform}
                  layout={layout}
                  offered={offered}
                  view={paletteView(jumping.query, {
                    data,
                    home,
                    onScreen,
                    history: remembered.history,
                    archived,
                    now,
                    offered,
                    arrange: arrangeOf(
                      layout,
                      focusedLeaf(tabs.tabs.workspace).active,
                    ),
                    moves:
                      foot !== null &&
                      offered.tendTendies &&
                      movableRow(data, now, foot) !== null
                        ? foot
                        : null,
                    settings: findable,
                  })}
                  query={jumping.query}
                  onQuery={(query) => setJumping({ query })}
                  draftingGarden={draftingGarden}
                  onRun={(row, opens) => chooseJump({ row, opens })}
                  onCommand={(order) => chooseJump({ order })}
                  onClose={jumped}
                />
              )}
              {nexting.kind === "closed" ? null : (
                <NextDialog
                  waiting={nexting.waiting}
                  here={nexting.here}
                  onGo={(waiting) => {
                    setNexting(NOT_NEXTING);
                    askerOpened(waiting.asker.id);
                  }}
                  onStay={() => setNexting(NOT_NEXTING)}
                />
              )}
              {lost === null || !tellsTheLine ? null : (
                <LostLine lost={lost} now={now} viewer={viewer} />
              )}
              {alerts.kind === "none" ? null : (
                <OutOfReachNotes
                  machines={data.machines}
                  notifier={alerts.notifier}
                  naming={naming}
                />
              )}
              {alerts.kind === "none" || !offered.readSettings ? null : (
                <PhoneAsks
                  call={client.call}
                  machines={phoneMachines}
                  notifier={alerts.pairing}
                  focus={alerts.focus}
                  onRefuse={setRefusal}
                />
              )}
            </div>
          </AnswerSheetHost>
        </WindowGiven>
      </Skipping.Provider>
    </Current.Provider>
  );
  return (
    <>
      {practicing && (
        <div data-practice="" className="absolute inset-0">
          <Guard
            name="The practice garden"
            given={[Practice]}
            failing={{ kind: "the window", home: leaveTour }}
          >
            <Practice onReturn={leaveTour} />
          </Guard>
        </div>
      )}
      <Activity mode={practicing ? "hidden" : "visible"}>
        <OpenTour.Provider value={Practice ? takeTour : null}>
          <TouchSheets.Provider value={sheets}>
            <SavingCalls.Provider
              value={
                offered.saveCode
                  ? { call: client.call, draw: drawStaticNote }
                  : null
              }
            >
              <DrawEvidence.Provider
                value={(text) => (
                  <LiveData live={nextLive()}>
                    <PressesIn presses={presses}>
                      {drawStaticNote(text)}
                    </PressesIn>
                  </LiveData>
                )}
              >
                {workspace}
              </DrawEvidence.Provider>
            </SavingCalls.Provider>
          </TouchSheets.Provider>
        </OpenTour.Provider>
      </Activity>
      <TerminalKeep
        hosts={terminalHosts}
        open={terminalsOpen(tabsOf(tabs.tabs.workspace))}
        panel={(tendy) => (
          <TendyTerminal
            client={client}
            ids={ids}
            data={data}
            tendy={tendy}
            appearance={appearance}
            still={leaves.still()}
            outside={outside}
            notice={setNotice}
            opensFiles={offered.openFiles}
          />
        )}
      />
    </>
  );
}

const terminalsOpen = (tabs: readonly Subject[]): readonly TendyId[] => {
  const found = tabs.flatMap((tab) =>
    tab.kind === "terminal" ? [tab.tendy] : [],
  );
  return found.length === 0 ? EMPTY_TERMINALS : [...new Set(found)];
};

const GONE_MACHINE = "the machine it ran on";

const fileOpenNotice = (
  machine: string,
  path: string,
  opened: FileOpened,
): Notice | null => {
  if (opened.kind === "desktop")
    return { words: opensFromTheDesktop(machine), tone: "info" };
  if (opened.kind === "refused")
    return {
      words: opened.why === "" ? couldNotOpen(path) : opened.why,
      tone: "error",
    };
  return null;
};

function TendyTerminal({
  client,
  ids,
  data,
  tendy,
  appearance,
  still,
  outside,
  notice,
  opensFiles,
}: {
  readonly client: Client;
  readonly ids: Ids;
  readonly data: Data;
  readonly tendy: TendyId;
  readonly appearance: Appearances;
  readonly still: boolean;
  readonly outside: Outside;
  readonly notice: (note: Notice) => void;
  readonly opensFiles: boolean;
}) {
  const port = useMemo(() => terminalPort(client, tendy), [client, tendy]);
  const lease = useCallback(() => ids.mint(), [ids]);
  const found = data.tendies.find((each) => each.id === tendy);
  const machineId = found?.machine ?? null;
  const here =
    machineId !== null &&
    data.machines.some(
      (one) => one.kind === "here" && one.machine === machineId,
    );
  const fileMachine = useMemo(
    () =>
      opensFiles && machineId !== null
        ? fileMachineOf(machineId, here, async () => {
            const outcome = outcomeOf(await client.call("machines.links", {}));
            return outcome.kind === "answer" ? outcome.answer : [];
          })
        : null,
    [client, machineId, here, opensFiles],
  );
  const terminalOutside = useMemo<TerminalOutside>(
    () => ({
      open: outside.open,
      copy: outside.copy,
      readClipboard: () => navigator.clipboard.readText(),
      openFile: async (file) => {
        if (fileMachine === null) return;
        const host = await fileMachine.host();
        if (host === null)
          return notice({
            words: noHostFor(fileMachine.name, file.path),
            tone: "error",
          });
        const opened = await outside.file({
          machine: fileMachine.name,
          host,
          path: file.path,
          position: file.position,
        });
        const note = fileOpenNotice(fileMachine.name, file.path, opened);
        if (note !== null) notice(note);
      },
      notice,
    }),
    [outside, fileMachine, notice],
  );
  return (
    <Suspense fallback={null}>
      <TerminalPanel
        port={port}
        lease={lease}
        appearance={appearance}
        still={still}
        machine={
          found === undefined ? GONE_MACHINE : machineWords(found.machine)
        }
        outside={terminalOutside}
      />
    </Suspense>
  );
}

type SetUp = "unseen" | "shown" | "again" | "left";

type SetUpEvent = "needed" | "again" | "left";

const setUpAfter = (was: SetUp, event: SetUpEvent): SetUp => {
  if (event !== "needed") return event;
  return was === "unseen" ? "shown" : was;
};

function HomeElsewhere({ shown }: { readonly shown: HomeElsewhereWords }) {
  return (
    <main
      data-app=""
      data-home-elsewhere=""
      className="flex h-full flex-col justify-center gap-3 bg-paper pt-[max(var(--safe-area-inset-top),24px)] pr-[max(var(--safe-area-inset-right),20px)] pb-[max(var(--safe-area-inset-bottom),24px)] pl-[max(var(--safe-area-inset-left),20px)] text-ink"
    >
      <h1 className="m-0 text-page-heading font-semibold">{shown.title}</h1>
      <p className="m-0 text-ui">{shown.words}</p>
    </main>
  );
}

const NO_GARDEN_OUT = TendyId.spelled("t-home-out");

const SETTINGS_IN_VIEW: InView = { kind: "page", page: "settings" };

function OutSettings({
  app,
  data,
  now,
  drafting,
  pages,
  onOpen,
}: {
  readonly app: GardenAppProps;
  readonly data: Data;
  readonly now: number;
  readonly drafting: Drafting;
  readonly pages: PageBook;
  readonly onOpen: (subject: Subject) => void;
}) {
  const { client, appearance } = app;
  const face = useSyncExternalStore(appearance.watch, appearance.face);
  const [stops] = useState(stopsOf);
  const [shows] = useState(showsOf);
  const [notice, setNotice] = useState<Notice | null>(null);
  const listing = useFolds(null);
  const sections = useMemo(() => sectionCallsOf(client.call), [client]);
  const window = windowOf(
    windowFactsOf(
      app,
      { reach: useReach(), data, now, drafting, pages, face, stops, shows },
      {
        outside: outsideWith(app.outside, setNotice),
        notice: setNotice,
        aims: { kind: "none" },
        downloads: null,
      },
      null,
    ),
  );
  const presses = pressesOf(
    (act) => (act.kind === "open" ? onOpen(act.subject) : undefined),
    answersOn(client.call),
    app.ids,
  );
  const settings: SettingsPort = {
    kind: "open",
    sections,
    appearance,
    updates: app.updates,
    overlay: app.overlay,
    opensAt: openingAt(tendJobId("machines")),
    lands: null,
    asked: 0,
    onShown: () => {},
    garden: null,
    critical: "writes at once",
    keepers: NO_KEEPERS,
  };
  return (
    <>
      <Surface
        text={MACHINE_SETTINGS}
        ports={shippedPortsOf(
          { window, presses, renaming: null },
          { data, now, here: NO_GARDEN_OUT, inView: SETTINGS_IN_VIEW },
          IN_THE_WINDOW,
          { kind: "own", screen: "window" },
          listing,
          settings,
        )}
      />
      <RefusalStrip
        still={app.leaves.still()}
        notice={notice}
        press={null}
        onGone={() => setNotice(null)}
      />
    </>
  );
}

type HomeShown =
  | { readonly kind: "shell"; readonly home: Tendy }
  | { readonly kind: "out"; readonly out: HomeOut };

const shownOf = (
  known: Exclude<HomeKnown, { readonly kind: "place" }>,
  data: Data,
  active: Subject,
): HomeShown => {
  if (known.kind === "home") return { kind: "shell", home: known.home };
  const home = homeOf(data);
  return known.kind === "unreached" &&
    home !== null &&
    (known.movable || active.kind !== "home")
    ? { kind: "shell", home }
    : { kind: "out", out: known };
};

const WAITING_FRAME =
  "flex h-full min-h-dvh items-center justify-center bg-paper px-5 text-center text-ink";

export function GardenApp(props: GardenAppProps) {
  const { daemon, redial, older, quiet } = useDaemon(
    props.client,
    props.clock,
    props.reach.last,
  );
  const [caughtUp, setCaughtUp] = useState(false);
  if (daemon.kind === "ready" && !caughtUp) setCaughtUp(true);
  const reach = useMemo(
    () => (caughtUp ? props.reach : keptReach(props.reach)),
    [caughtUp, props.reach],
  );
  const refreshing = useRefreshing(props.updates, props.clock);
  const screen = useSyncExternalStore(props.screens.watch, props.screens.now);
  const now = useNow(props.clock, props.every, NOW_EVERY_MS);
  const listed = dataOf(daemon);
  const { shown: ordered, ordering } = useOrdering(listed);
  const { shown: data, archiving } = useLeaving(ordered);
  const tendies = listed === null ? NO_TENDIES : listed.tendies;
  const listedRef = useRef(listed);
  listedRef.current = listed;
  const listedNamesKey = useMemo(() => {
    if (listed === null) return "";
    let key = "";
    for (let i = 0; i < listed.tendies.length; i += 1) {
      const one = listed.tendies[i]!;
      key += `${one.id}\u0000${one.name}\u0000${one.parent ?? ""}\u0000${one.helping ?? ""}\u0000${one.role}\u0000${one.machine}\u0001`;
    }
    return key;
  }, [listed]);
  const listedMachineRoles = listed?.machineRoles ?? null;
  const nameOf = useCallback(
    (tendy: TendyId): string | null => {
      const current = listedRef.current;
      const named =
        current === null
          ? undefined
          : current.tendies.find((each) => each.id === tendy);
      return current === null || named === undefined
        ? null
        : shownNameOf(current, named);
    },
    [listedNamesKey, listedMachineRoles],
  );
  const tabs = useTabs(
    props.opening,
    nameOf,
    tendies.find((tendy) => tendy.parent === null)?.id ?? null,
    caughtUp,
    screen === null ? null : screen.layout,
    reach.offered,
  );
  const [holdStore] = useState(createHoldStore);
  const outbox = useOutbox({
    call: props.client.call,
    timers: props.clock,
    stashes: props.stashes,
    from: "window",
    files: props.files,
  });
  const draftsAt = useMemo(
    () => props.stashes(draftsKey("window")),
    [props.stashes],
  );
  const drafting = useDrafting(
    props.client.call,
    props.ids,
    caughtUp ? data : null,
    draftsAt,
  );
  const pages = usePageBook(
    props.client.call,
    props.reach.pages,
    data === null ? NO_PAGES : data.pages,
  );
  const [setUp, setUpBy] = useReducer(setUpAfter, "unseen");
  const firstWindow = useContext(FirstWindow);
  const [reviewMachines, setReviewMachines] = useState(false);
  const [unfinished, setUnfinished] = useState<TendyId | null>(null);
  const [completedSetup, setCompletedSetup] = useState<TendyId | null>(null);
  const launch = useFirstHome(props.client);
  const { attempt } = launch;
  const homeId = listed === null ? null : (homeOf(listed)?.id ?? null);
  const known = data === null ? null : homeKnownOf(data);
  const returned =
    known?.kind === "home" &&
    data !== null &&
    data.homesAway.some((away) => away.home === known.home.id);
  useEffect(() => {
    if (
      firstWindow === "manual" &&
      known?.kind === "place" &&
      props.reach.homeElsewhere === null
    )
      setUpBy("needed");
    if (returned && setUp === "again") setUpBy("left");
  }, [known?.kind, returned, setUp, props.reach.homeElsewhere, firstWindow]);
  const recoverSetup =
    firstWindow === "manual"
      ? setUp === "unseen"
      : firstWindow === "main" &&
        known?.kind === "home" &&
        homeId !== completedSetup &&
        attempt.kind !== "starting" &&
        (attempt.kind !== "kept" || attempt.home !== homeId);
  useEffect(() => {
    if (!recoverSetup || homeId === null || props.reach.homeElsewhere !== null)
      return;
    let live = true;
    void homeNeedsSetUp(props.client).then((needs) => {
      if (!live) return;
      if (firstWindow === "main") setUnfinished(needs ? homeId : null);
      else if (needs) setUpBy("needed");
    });
    return () => {
      live = false;
    };
  }, [
    homeId,
    recoverSetup,
    props.client,
    props.reach.homeElsewhere,
    firstWindow,
  ]);
  const holding: Holding = useCallback(
    (tendy: TendyId) => (change: (held: Held) => Held) =>
      holdStore.update(tendy, change),
    [holdStore],
  );
  const page = (): ReactNode => {
    if (daemon.kind === "down" || daemon.kind === "waiting")
      return (
        <div
          className="fades-in flex h-full flex-col items-center justify-center gap-3 bg-paper px-5 text-center text-ink"
          data-app=""
        >
          <WindowShows kind="notice" />
          {props.updates === null ? null : (
            <UpdateSlot port={props.updates} daemon="down" />
          )}
          <h1 className="m-0 text-pane-title font-semibold">
            {daemon.kind === "waiting"
              ? "Still waiting for the gardens"
              : refreshing.kind === "late"
                ? "The new Tend did not start"
                : "The daemon is not reachable"}
          </h1>
          <p
            role={daemon.kind === "waiting" ? undefined : "alert"}
            className="m-0 max-w-reading text-ui text-muted wrap-anywhere"
          >
            {daemon.why}
          </p>
          <p role="status" className="m-0 text-ui text-muted">
            Trying again.
          </p>
          <button
            type="button"
            className={pressClass("quiet")}
            onClick={redial}
          >
            <Icon name="retry" size={14} />
            Try now
          </button>
        </div>
      );
    if (data === null || known === null || screen === null) {
      const waitsFor =
        props.reach.settings.kind === "own" ? WAITS_THERE : WAITS_HERE;
      return (
        <div className={WAITING_FRAME} data-app="">
          <WindowWaits waits={waitsFor}>
            <EmptyState icon="sprout">{waitsFor.words}</EmptyState>
          </WindowWaits>
        </div>
      );
    }
    const elsewhere =
      props.reach.homeElsewhere === null
        ? null
        : homeElsewhereShown(data, props.reach.homeElsewhere);
    if (elsewhere !== null) return <HomeElsewhere shown={elsewhere} />;
    const finishSetup = () => {
      setCompletedSetup(homeId);
      setUnfinished(null);
      setUpBy("left");
    };
    const first = (
      <FirstPage
        client={props.client}
        data={data}
        now={now}
        every={props.every}
        onOpen={finishSetup}
      />
    );
    if (known.kind === "place" && firstWindow === "board")
      return (
        <div className={WAITING_FRAME}>Open the main window to start Home.</div>
      );
    const startingHere =
      known.kind === "place" ||
      (known.kind === "home" && attempt.kind === "starting" && !returned);
    if (
      firstWindow === "main" &&
      props.reach.settings.kind === "every" &&
      !reviewMachines &&
      setUp === "unseen" &&
      startingHere
    ) {
      const offered =
        daemon.kind === "ready" &&
        data.machines.some(
          (one) =>
            one.kind === "here" &&
            one.machine === DIALING_MACHINE &&
            one.newHome.kind === "offered",
        );
      return (
        <FirstHome
          client={props.client}
          launch={launch}
          offered={offered}
          manual={() => setReviewMachines(true)}
        />
      );
    }
    if (known.kind === "place") return first;
    const shown = shownOf(known, data, tabs.tabs.active);
    if (shown.kind === "out")
      return setUp === "again" ? (
        first
      ) : (
        <HomeOutScreen
          client={props.client}
          data={data}
          out={shown.out}
          now={now}
          every={props.every}
          settings={
            <OutSettings
              app={props}
              data={data}
              now={now}
              drafting={drafting}
              pages={pages}
              onOpen={tabs.open}
            />
          }
          outside={props.outside}
          onSetUp={() => setUpBy("again")}
          onOpen={(tendy) => tabs.open({ kind: "tendy", tendy })}
        />
      );
    if (firstWindow === "main" && recoverSetup && unfinished === shown.home.id)
      return first;
    if (
      firstWindow === "manual" &&
      (setUp === "shown" || setUp === "again") &&
      !returned
    )
      return first;
    const lost =
      daemon.kind === "lost" ? { since: daemon.since, redial } : null;
    const fresh =
      attempt.kind === "kept" && attempt.home === shown.home.id && !returned
        ? attempt
        : null;
    const canPractice =
      firstWindow === "main" &&
      screen.kind === "desktop" &&
      props.reach.settings.kind === "every" &&
      known.kind === "home" &&
      lost === null &&
      !fresh?.failure;
    return (
      <NewHome.Provider value={fresh}>
        <SetupTourPlace>
          <WindowShows kind="garden" />
          <Shell
            {...props}
            reach={reach}
            practice={canPractice ? props.practice : null}
            pages={pages}
            drafting={drafting}
            data={data}
            home={shown.home}
            tabs={tabs}
            holdStore={holdStore}
            outbox={outbox}
            holding={holding}
            lost={lost}
            caughtUp={caughtUp}
            archiving={archiving}
            ordering={ordering}
            layout={screen.layout}
            {...WALKING_ON[screen.kind]}
          />
        </SetupTourPlace>
      </NewHome.Provider>
    );
  };
  return (
    <ReachContext.Provider value={reach}>
      <ScreenContext.Provider value={screen ?? DESKTOP}>
        <TimersContext.Provider value={props.clock}>
          <QuietLinesGiven lines={quiet} data={data}>
            <ShownAsOf.Provider
              value={daemon.kind === "lost" ? daemon.since : null}
            >
              <WindowRoom>
                {props.updates === null ? (
                  page()
                ) : (
                  <BuildsGate
                    port={props.updates}
                    clock={props.clock}
                    again={older}
                    refreshing={refreshing}
                    reached={
                      daemon.kind === "ready" ||
                      daemon.kind === "lost" ||
                      daemon.kind === "waiting"
                    }
                  >
                    {page()}
                  </BuildsGate>
                )}
              </WindowRoom>
            </ShownAsOf.Provider>
          </QuietLinesGiven>
        </TimersContext.Provider>
      </ScreenContext.Provider>
    </ReachContext.Provider>
  );
}
