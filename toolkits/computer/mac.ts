import {
  atRest,
  flag,
  isRecord,
  listedWords,
  type Json,
  macHelperOf,
  nowAt,
  refused,
  sleep,
  text,
  thrownWords,
  type Answer,
  type Tend,
  type TendyId,
  type WorkState,
  type World,
} from "tend";
import {
  answerFor,
  appIn,
  askFor,
  CARD_NEEDED,
  duringLaunch,
  listUnread,
  onlyOurs,
  saidOf,
  type AppHere,
} from "./allow";
import {
  missingGrants,
  NEEDS_MAC,
  openBar,
  OUT_OF_CAPTURES,
  pastRowOf,
  rowOf,
  type Acting,
  type Bar,
  type Mode,
  type Said,
  type Use,
} from "./bar";
import { stopsIn, type Heard } from "./stops";
import type { Text } from "./page";
import {
  windowsOver,
  windowsIn,
  type Looked,
  type Seen,
  type Spot,
  type Window,
  hasPanel,
  PANEL_MARKS,
} from "./seen";
import {
  CURSOR_IN_PASSWORD,
  CURSOR_UNREAD,
  FIELD_UNREAD,
  inOurWords,
  NO_KEYBOARD,
  ONLY_OVER,
  OPEN_ALREADY,
  onlyWhy,
  PASSWORD,
  plain,
  TARGET_CHANGED,
  tryAgain,
  WEB_DROPDOWN,
} from "./words";
import { LOST, openDriver, refusedFor, type Driver, type Told } from "./driver";
import {
  isCut,
  movedTo,
  typesAll,
  type Moved,
  type Reading,
  type Sent,
  type Stopped,
} from "./typing";

const EVERY_MS = 100;
// How long a field stands still after it took something new until no more of it is expected.
const SETTLES_AFTER_MS = 500;
// How long a page may stand still in the middle of a text.
const STANDS_STILL_MS = 2_000;
/** An app can take a moment to show what was written. */
export const SHOWS_WITHIN_MS = 700;
// How soon a letter that went as a key is looked for once more.
const SHOWS_EVERY_MS = 20;
const LAPSE_MS = 60_000;
/** How long the bar and the driver stay up without a call, and a take-over in the middle of a turn. */
const IDLE_MS = 5 * 60_000;
// How soon it is noticed that a turn ended or that a Tendy's time is over.
const NOTICED_MS = 1_000;
// A person needs this long to read a row and press Stop on it.
const SHOWN_MS = 4_000;
const SHOWN_AFTER_MS = 2_000;
// Most of the time that the reading after an action gets, and all others wait behind it.
const SLOW_MS = 1_500;
/** What the search for a panel gets in a long window, where the driver would stop after one second. */
const SEARCH_MS = 10_000;
/** How long a look may take in all, with every wait and second reading in it. A machine that asks from afar gives up after 45 s. */
export const LOOKS_WITHIN_MS = 32_000;
/** What is left of that for what comes after the rows were read. */
const AFTER_ROWS_MS = 3_000;
// The driver takes this long for a window when nothing else is said.
const LEAST_MS = 1_000;

export type Who = {
  readonly tendy: TendyId;
  readonly name: string;
  readonly heard: Heard;
  // The colours it wears: its role's palette, or "home".
  readonly face: string;
  /** What it does now, whatever machine it runs on, or null once it is gone. */
  readonly state: () => WorkState | null;
};

/** A Tendy on the bar. Its row outlasts its use of the Mac by long enough to be read and pressed. */
type OnBar = Use & {
  /** False once it gave the Mac back, when its row says what it did. */
  readonly isHere: boolean;
  // The windows it acts in. Nobody else acts in them while it is here.
  readonly windows: ReadonlySet<number>;
  /** Its last action, when that was a click in front. */
  readonly lastClick: Click | null;
  readonly bar: Bar | null;
  readonly since: number;
  readonly lastAct: number;
  readonly state: Who["state"];
  /** Whether its turn was seen to run since its last call began. A program that runs outside Tend has none, and a linked machine can tell of one late. */
  readonly hasTurn: boolean;
  /** Ends its use of the Mac, and after that its row. */
  readonly timer: unknown;
};

const GAVE_BACK = "You gave the person's computer back before this was done.";

const BAR_GONE = tryAgain(
  "The bar that shows the person who is using their computer closed",
);

const EDGE_GONE =
  "The bar that shows the person who is using their computer closed before this was done, and your take-over ended with it. What was sent may have happened. Look, then take over again with computer.takeOver.";

const DRIVER_ANEW =
  "The Mac driver had to be started anew before this was sent, so nothing was done. Look again, then try once more.";

const STOPPED =
  "The person pressed Stop on you or on a garden you stand in, so their computer is closed to you until they next write to you or to that garden. Do not ask another Tendy to do it.";

const STOPS_UNREAD =
  "Tend could not read which Tendies the person stopped, so their computer is closed to you until they next write to you. Tell them so.";

/** Ends a call with an answer of its own, before anything is sent. */
class Held extends Error {
  constructor(readonly answer: Answer) {
    super("held");
  }
}

const held = (kind: Parameters<typeof refused>[0], why: string): Held =>
  new Held(refused(kind, why));

/** Before a letter of a text is sent: the cursor left its field. */
class Left extends Held {
  constructor(readonly moved: Moved) {
    super(refused("invalid", movedTo(moved)));
  }
}

const LIST_AGAIN =
  "so nothing was done. List the windows again with computer.windows.";
const UNREAD_APPS = `The Mac could not tell whose window that is, ${LIST_AGAIN}`;
const CLOSED = `That window is gone: it closed after it was listed, ${LIST_AGAIN}`;
const ANOTHERS = `That window was listed as another program's after you looked at it, ${LIST_AGAIN}`;

export const NO_WINDOW =
  "No window you can use has that number. List them again with computer.windows. Tend's own windows, and apps the person leaves out, are never yours to use.";

const LEFT_OUT =
  "The person leaves that app out of what Tendies see and use. Do not look for another way in.";

const CHANGED = "The person changed which apps Tendies see and use meanwhile";
const READ_DROPPED = `${CHANGED}, so what was read is dropped.`;
/** Says of an action only that it was sent, since the person closed the app meanwhile. */
export const SENT = `It was sent. ${CHANGED}, so you hear nothing more of it.`;
const MAYBE_SENT = `It may not have been done. ${CHANGED}, so you hear nothing more of it.`;

const TENDS_OWN =
  "That is Tend itself, and only the person uses Tend's own windows, so nothing was opened. Ask them for what you need there.";

const NO_APP =
  "No app of that name is installed on this Mac, so nothing was opened.";

const PANEL =
  "An Open or Save panel of that app is up, or another panel that macOS itself draws, and it can show any file. While it is there, nothing in that app's windows is seen or done. Ask the person to choose in it or close it, then look again.";

/** What a look says that could read nothing in its time. */
export const NOT_IN_TIME =
  "The Mac driver was busy with something else, or that app took too long to answer, so nothing was read. Try again in a moment.";

const PANEL_UNTOLD =
  "Tend could not tell whether an Open or Save panel is up in that app, so nothing was seen or done. Try again in a moment. If it stays so, ask the person to bring the window to the front.";

/** Why Tend itself ended a call, or null when something else did. */
export const heldWhy = (error: unknown): string | null =>
  error instanceof Held && error.answer.kind === "refused"
    ? error.answer.refusal.why
    : null;

/** What to say of a reading after an action that was refused: only that a panel is up or may be, which the person has to see to. */
export const panelOver = (error: unknown): string | null =>
  [PANEL, PANEL_UNTOLD].find((one) => one === heldWhy(error)) ?? null;

const SECURE =
  "An app has secure keyboard entry on, as while a password is typed, and nothing goes into any field until it is off, so nothing was done.";
const SECURE_FOR_OTHERS = `${SECURE} Let the person finish typing, and click nothing until then. If they type no password, ask them to quit the app that keeps it on.`;
/** For a Tendy that has taken over, whose click takes nobody out of a password. */
const SECURE_WHEN_OVER = `${SECURE} If the page you work in has its cursor in a password field, click the field you want with computer.click first, then try again. Otherwise leave it to the person.`;
const SECURE_LEFT = `${SECURE} This app was left with it on, and its page has the cursor in no field. Click the field you want with computer.click before you go on.`;

const NOT_IN_FRONT =
  "That window could not be brought to the front, so nothing was sent. Work in it in the background, or try again.";

const CLICK_FIRST =
  "The person went to another app or to the desktop, so that window is not in front any more, though it lies on top, and nothing was sent. Click its window with computer.click, which brings it to the front, then go on.";

const KEYBOARD_ELSEWHERE =
  "Something else has the keyboard over that app, such as a search of macOS that the person opened, so nothing was sent. Wait until it is closed, then try again, or leave it to the person.";

const WRITING =
  "The person is writing in Tend's chat, which has the keyboard, so nothing was sent. Give the computer back and go on in the background if you can. If not, wait until they have sent it.";
const CHAT_KEEPS =
  "Tend's chat did not let go of the keyboard, so nothing was sent. The person may be using it, or it did not answer in time. Try again in a few seconds. If it stays so, give the computer back and go on in the background if you can.";

const NOT_TOLD =
  "The page did not say in time what lies at that place, so nothing was done. Wait ten seconds. Look again and try once more. If the page still does not answer, leave it to the person.";
const ROW_COVERED =
  "Something else lies over the middle of that row, such as a header or another window of the app, or the row has moved, so nothing was done. Bring the row clear of a header with computer.scroll, or this window before another one with computer.takeOver. Then look again and use the row's new element.";

const COVERED =
  "Another window would catch the pointer there, so nothing was done. Look again, or choose another point.";

const UNDER_HOME =
  "Home's Tendy stands there over every app, alone or with its line or chat, and would catch the pointer, so nothing was done. Choose another point, or scroll until what you want is clear of it. If neither works, ask the person to put the line or chat away, or to drag Tendy aside. No Tendy can do that.";

/** Why nobody but the person uses an app, or null. */
const neverUsed = (app: AppHere): Held | null => {
  if (app.tend) return held("gone", NO_WINDOW);
  if (app.left) return held("denied", LEFT_OUT);
  return app.service ? held("denied", PANEL) : null;
};

/** Whether the person keeps Tend out of screen recordings and shares here: Tend lists that setting only where macOS keeps such a window out, and it is on. */
const keptOutOn = (tend: Tend): boolean => {
  try {
    const read = tend.setting(OUT_OF_CAPTURES, flag);
    return read.kind === "value" && read.value;
  } catch {
    return false;
  }
};

/** The apps the person leaves out, which they choose on their Mac. */
const leftOutOn = (tend: Tend): readonly string[] => {
  const read = tend.setting("overlay.excluded", text);
  if (read.kind === "refused")
    throw held("unreachable", listUnread("leaves out"));
  // The set of apps matters when a setting changes during a window read.
  return [...new Set(listedWords(read.value))].sort();
};

const checkExclusions = (tend: Tend, exclude: readonly string[]): void => {
  if (leftOutOn(tend).join() !== exclude.join())
    throw held("denied", `${CHANGED}, so nothing was sent.`);
};

const KEYS = ["here", "over", "away", "unknown"] as const;
type Keys = (typeof KEYS)[number];
const keysIn = (said: unknown): Keys =>
  KEYS.find((one) => one === said) ?? "unknown";

/** A window as the Mac reads it right before something is done there. */
type Standing = {
  readonly pid: number;
  readonly app: AppHere;
  /** Whether macOS keeps the keys secret, or was only left so by this app, whose page has the cursor in no field any more. */
  readonly secure: "off" | "left" | "on";
  /** Whether an Open or Save panel of the app is up, or that the Mac cannot tell. */
  readonly panel: "none" | "up" | "unsure";
  /** Whether its app is in front, whether a pointer would reach it, and whether Home's Tendy is what would catch it. Null when no points were asked about. */
  readonly pointer: {
    readonly front: boolean;
    readonly lands: boolean;
    readonly home: boolean;
  } | null;
  /** Whether the app confirmed the place it was asked about. */
  readonly isTold: boolean;
  /** Whether the helper confirmed what the look showed there. */
  readonly isThere: boolean;
  /** Whether the row that was asked about still shows at its middle, with nothing over it. */
  readonly row: boolean;
  /** What became of the field that was asked about since the look. Null when none was. */
  readonly field: FieldNow | null;
  /** Whether what the person types may go to that app. It may unless the Mac says that it does not. */
  readonly persons: boolean;
  /** Who has the keyboard: that app, something over the app in front, such as Home's chat, another app the person went to, or nobody can tell. */
  readonly keys: Keys;
  /** Whether that field has the keyboard of its page, where it was to be given that, or `front` when its window has to come to the front first. */
  readonly keyboard: "has" | "none" | "front";
  /** Where a letter would go. A plain field was identified but its position could not be compared. */
  readonly cursor: Cursor;
  /** What that field holds. Null when it was not asked or cannot be read. */
  readonly holds: string | null;
};
type Cursor =
  | { readonly is: "there" | "plain" | "unread" }
  | ({ readonly is: "moved" } & Moved);
const cursorIn = (said: unknown): Cursor => {
  if (!isRecord(said)) return { is: "unread" };
  const { is, role, name, isPassword } = said;
  if (is === "there" || is === "plain") return { is };
  return is === "moved" &&
    typeof role === "string" &&
    (isPassword === true || role.trim() !== "") &&
    typeof name === "string" &&
    typeof isPassword === "boolean"
    ? { is, role, name, isPassword }
    : { is: "unread" };
};
/** How a field stands to its row in the look. Renamed is one of the same kind under another name. */
const FIELD_NOW = ["same", "renamed", "secure", "unread", "changed"] as const;
type FieldNow = (typeof FIELD_NOW)[number];
const isFieldNow = (said: unknown): said is FieldNow =>
  FIELD_NOW.includes(said as FieldNow);

const standingIn = (said: Said | null): Standing | null => {
  const app = appIn(said?.app);
  const { pid, secure, panel, pointer, field = null } = said ?? {};
  if (
    app === null ||
    typeof pid !== "number" ||
    (secure !== "off" && secure !== "left" && secure !== "on") ||
    (panel !== "none" && panel !== "up" && panel !== "unsure") ||
    (field !== null && !isFieldNow(field))
  )
    return null;
  const { front, lands, home }: Said = isRecord(pointer) ? pointer : {};
  return {
    pid,
    app,
    secure,
    panel,
    pointer:
      typeof front === "boolean" && typeof lands === "boolean"
        ? { front, lands, home: home === true }
        : null,
    isTold: said?.isTold === true,
    isThere: said?.isThere === true,
    row: said?.row === true,
    field,
    persons: said?.persons !== false,
    keys: keysIn(said?.keys),
    keyboard:
      said?.keyboard === "has" || said?.keyboard === "front"
        ? said.keyboard
        : "none",
    cursor: cursorIn(said?.cursor),
    // Only of a field that is still the one that was looked at, and that the app does not mark as a password field.
    holds:
      (field === "same" || field === "renamed") &&
      typeof said?.holds === "string"
        ? said.holds
        : null,
  };
};

export type Doing = {
  readonly tend: Tend;
  readonly who: Who;
  /** Whether a card may ask the person for an app they have not allowed. Else the answer says that one is needed. */
  readonly mayRaise: boolean;
  readonly signal: AbortSignal;
  /** When a look has to have ended. */
  readonly until: number;
};

/** How long the driver may still read the rows of a window for a look. */
export const timeForRows = ({ tend, until }: Doing): number =>
  until - tend.world.clock.now() - AFTER_ROWS_MS;

/** A window of the list. Its title is told only when the person allowed its app. */
export type Listed = Window & {
  readonly allowed: boolean;
  /** The app as its signature has it, since another developer's may bear the same name. */
  readonly signed: string;
};

type Fields = { readonly [key: string]: Json };

/** A place inside a window, as a click is aimed at it. */
export type Place = Spot & { readonly window: number };

/** A click in front, as it was made. */
export type Click = {
  readonly place: Place;
  readonly button: Json;
  readonly count: Json;
  /** The rows that changed after it. None when no change was seen, and null when it changed more than rows. */
  readonly rows: ReadonlySet<string> | null;
};

/** A window an answer showed a Tendy. */
type Shown = {
  readonly pid: number;
  /** Its latest look, or null when it has none since the driver started. */
  readonly seen: Seen | null;
  /** The text it reads part by part, or null when it reads none. */
  readonly text: Text | null;
};
const UNSEEN = { seen: null, text: null } as const;

/** Where in a window something goes. */
export type Aimed = {
  readonly points: readonly Spot[];
  /** The row whose middle that is, where the driver is given the place and not the row. It has to show there. */
  readonly row: Looked | null;
  /** The smallest thing the look showed at a place the Tendy chose, or null for a bare one. */
  readonly was: Looked | null;
};

const NOWHERE: Aimed = { points: [], row: null, was: null };

/** How something is sent while the Tendy has taken over. */
export type Front = "app" | "pointer";

/** The driver's tools that press keys, beside typing. They always go to one process, never to the front. */
const TYPES = ["press_key", "hotkey"];
const WRITES = ["type_text", "set_value", ...TYPES];
/** A character, paste, or yank can put text wherever the cursor is. */
const writesAtCursor = (tool: string, { key, keys }: Fields): boolean => {
  const chord = tool === "hotkey" && Array.isArray(keys) ? keys : [];
  const pressed = tool === "press_key" ? key : chord.at(-1);
  if (typeof pressed !== "string") return false;
  if (chord.includes("cmd")) return pressed === "v";
  if (chord.includes("ctrl")) return pressed === "y";
  return pressed.length === 1 || pressed === "space";
};

export type Mac = {
  /** The window of that number, when a Tendy was shown it. */
  listed(window: number): Window | null;
  /** The windows open now, one for each app the person has not allowed. */
  windows(doing: Doing): Promise<readonly Listed[]>;
  /** Ends the call unless the person allowed the app of that window, which asks them. */
  clears(doing: Doing, target: Window): Promise<void>;
  /** Reads a window, and drops what was read when its app was closed to the Tendy meanwhile. */
  look(doing: Doing, target: Window, input: Fields): Promise<Told>;
  /** Reads a window beside the look, whose elements stay as they are. */
  reads(doing: Doing, target: Window, input: Fields): Promise<Told>;
  /** Sends one action. It is the only way to act on this Mac. */
  act(
    doing: Doing,
    target: Window,
    tool: string,
    input: Fields,
    /** By what the latest look showed. Null for a menu, which goes by its names. */
    aimed: Aimed | null,
    front: Front | null,
  ): Promise<Told>;
  /** What the field a look showed holds once that is as wanted, or a moment later, or null when it cannot be read. */
  holds(
    doing: Doing,
    target: Window,
    element: string,
    isWanted: (text: string) => boolean,
    /** How long it is read at most, and has settled when nothing changed in all that time. */
    forMs: number,
    readCursor?: boolean,
  ): Promise<Reading | null>;
  /** Reads a window after an action, in a session of its own. */
  after(
    doing: Doing,
    target: Window,
    input: Fields,
    /** Called once the reading waits behind no other call. */
    begins: () => void,
  ): Promise<Told>;
  /** Whether reading that window after an action would hold everyone up. */
  isSlow(window: number): boolean;
  /** The windows the app of that one shows that no Tendy was shown before. */
  openedBy(doing: Doing, target: Window): Promise<readonly Window[]>;
  /** The windows its app has over that one at a place on the screen, such as a Find bar, the front one first. */
  over(doing: Doing, target: Window, spot: Spot): Promise<readonly Window[]>;
  /** Opens an app, and lists its windows, or null when they could not be listed after it was opened. */
  opens(
    doing: Doing,
    app: string,
  ): Promise<{
    readonly app: string;
    readonly windows: readonly Listed[] | null;
  }>;
  /** Comes back once the person can see who is using their computer, and what it does now. That is as it was when null is given. */
  enter(who: Who, mode: Mode | null): Promise<void>;
  giveBack(tendy: TendyId): Promise<void>;
  /** Why the person's Stop closes this Mac to a Tendy, or null. */
  stopped(heard: Heard): Promise<Answer | null>;
  isFront(tendy: TendyId): boolean;
  lastClick(tendy: TendyId): Click | null;
  clicked(tendy: TendyId, click: Click | null): void;
  /** The titles of an app's menus from the left, the Apple menu first, or null when they cannot be read. */
  menus(window: Window): Promise<readonly string[] | null>;
  /** Whether an answer showed that window to that Tendy. */
  isShown(tendy: TendyId, window: Window): boolean;
  showed(tendy: TendyId, windows: readonly Window[]): void;
  /** What each Tendy last saw in each window. */
  seen(tendy: TendyId, window: number): Seen | null;
  saw(tendy: TendyId, window: Window, seen: Seen): void;
  /** The text of a window that a Tendy reads part by part. It is kept until that Tendy gives the Mac back, is stopped or nobody uses the Mac for five minutes. */
  text(tendy: TendyId, window: number): Text | null;
  readText(tendy: TendyId, window: Window, text: Text): void;
  /** Keeps a newer reading for the next comparison, unless the Tendy looked again meanwhile. */
  readAfter(tendy: TendyId, seen: Seen, now: Pick<Seen, "reading">): void;
  /** Shows the Tendy that has the computer acting, without waiting for it. */
  showActing(tendy: TendyId, act: Acting): void;
  /** Runs one call of a Tendy, told to end when the person stops it or it gives the computer back. */
  during(
    tendy: TendyId,
    act: (ended: AbortSignal) => Promise<Answer>,
  ): Promise<Answer>;
};

const macOn = (tend: Tend): Mac => {
  const { world, folder } = tend;
  const helper = macHelperOf(world.program);
  const onBar = new Map<TendyId, OnBar>();
  /** The windows as the driver listed them last. */
  const listed = new Map<number, Window>();
  const shown = new Map<TendyId, Map<number, Shown>>();
  /** What a Tendy was shown of a window, as long as the window belongs to the process it was shown in. */
  const shownTo = (tendy: TendyId, window: number): Shown | null => {
    const kept = shown.get(tendy)?.get(window);
    return kept !== undefined && kept.pid === listed.get(window)?.pid
      ? kept
      : null;
  };
  const seenBy = (tendy: TendyId, window: number): Seen | null =>
    shownTo(tendy, window)?.seen ?? null;
  const shows = (
    tendy: TendyId,
    { window, pid }: Pick<Window, "window" | "pid">,
    more: Partial<Shown>,
  ): void => {
    const windows = shown.get(tendy) ?? new Map<number, Shown>();
    const kept = windows.get(window);
    const was = kept?.pid === pid ? kept : { ...UNSEEN, pid };
    shown.set(tendy, windows.set(window, { ...was, ...more }));
  };
  const forgets = (tendy: TendyId, what: Partial<typeof UNSEEN>): void => {
    for (const [window, { pid }] of shown.get(tendy) ?? [])
      shows(tendy, { window, pid }, what);
  };
  /** The windows whose reading after an action was slow, given up or refused, and none quick since. */
  const slow = new Set<number>();
  const running = new Map<TendyId, number>();
  const stops = new Map<TendyId, AbortController>();
  /** Which gardens each Tendy that used the Mac stands in, itself among them. */
  const standsIn = new Map<TendyId, Heard>();
  const stopped = stopsIn(world, folder);
  let driver: Driver | null = null;
  let bar: Bar | null = null;
  let opening: Promise<unknown> = Promise.resolve();
  let idle: unknown = null;
  /** The Tendy that came out of the overlay to take over, while it is out. */
  let lent: TendyId | null = null;
  let moving: Promise<void> = Promise.resolve();

  /** Moves the overlay's Tendy out or back once it is done moving, so the overlay is told in the order it moves. */
  const move = (work: () => Promise<void>): Promise<void> => {
    const moved = moving.then(work);
    moving = moved.catch(() => {});
    return moved;
  };

  const overlayTendy = (
    tendy: TendyId,
    drawn: "shown" | "hidden",
  ): Promise<Spot | null> =>
    onlyOurs(tend)
      .overlayTendy(tendy, drawn)
      .catch(() => null);

  const hereNow = (tendy: TendyId): OnBar | null => {
    const one = onBar.get(tendy);
    return one?.isHere === true ? one : null;
  };

  /** The bar's Tendy goes back to where the overlay shows it, the overlay shows its own again, then the bar's leaves. */
  const sendBack = (): void => {
    const tendy = lent;
    if (tendy === null) return;
    lent = null;
    const up = bar;
    void move(async () => {
      await up?.ask({ action: "arrived" });
      await overlayTendy(tendy, "shown");
      await up
        ?.act({ does: "leave", at: null }, keptOutOn(tend))
        .catch(() => up.close());
    });
  };

  const redraw = async (): Promise<void> => {
    const rows = [...onBar].map(([tendy, one]) =>
      one.isHere ? rowOf(tendy, one) : pastRowOf(tendy, one),
    );
    await bar?.show(rows, keptOutOn(tend)).catch(() => bar?.close());
    if (lent !== null && hereNow(lent)?.mode.kind !== "front") sendBack();
  };

  const stopOf = (tendy: TendyId): AbortController => {
    const kept = stops.get(tendy);
    if (kept !== undefined && !kept.signal.aborted) return kept;
    const made = new AbortController();
    stops.set(tendy, made);
    return made;
  };

  const hide = (tendy: TendyId): Promise<void> => {
    world.clock.clearTimeout(onBar.get(tendy)?.timer);
    onBar.delete(tendy);
    return redraw();
  };

  const leave = async (tendy: TendyId): Promise<void> => {
    // Nothing more is sent once the bar no longer says who acts.
    stopOf(tendy).abort(new Error(GAVE_BACK));
    const one = hereNow(tendy);
    if (one === null) return;
    const stays =
      Math.max(one.since + SHOWN_MS, one.lastAct + SHOWN_AFTER_MS) -
      world.clock.now();
    if (stays <= 0) return hide(tendy);
    world.clock.clearTimeout(one.timer);
    onBar.set(tendy, {
      ...one,
      isHere: false,
      timer: world.clock.setTimeout(() => void hide(tendy), stays),
    });
    await redraw();
  };

  const acts = (tendy: TendyId): void => {
    const one = hereNow(tendy);
    if (one !== null) onBar.set(tendy, { ...one, lastAct: world.clock.now() });
  };

  /** How long after its last action a Tendy still has the Mac. Taking over lasts for the job, which its turn tells, and what waits for somebody is no work on the Mac. */
  const staysFor = (
    { mode, hasTurn }: OnBar,
    state: WorkState | null,
  ): number => {
    if (mode.kind !== "front") return LAPSE_MS;
    if (state?.kind === "working") return IDLE_MS;
    return hasTurn && (state === null || atRest(state)) ? 0 : LAPSE_MS;
  };

  const lapsesFrom = (tendy: TendyId): unknown =>
    world.clock.setTimeout(() => {
      const one = hereNow(tendy);
      if (one === null) return;
      const state = one.state();
      const isOver =
        (running.get(tendy) ?? 0) === 0 &&
        world.clock.now() - one.lastAct >= staysFor(one, state);
      if (isOver) void leave(tendy);
      else
        onBar.set(tendy, {
          ...one,
          hasTurn: one.hasTurn || state?.kind === "working",
          timer: lapsesFrom(tendy),
        });
    }, NOTICED_MS);

  // The bar names only Tendies it showed. A press counts even when its row has just left.
  const stop = (tendy: TendyId): void => {
    stopped.stop(tendy, nowAt(world.clock));
    const inside = [...standsIn].flatMap(([one, heard]) =>
      heard.some((garden) => garden.tendy === tendy) ? [one] : [],
    );
    for (const one of new Set([tendy, ...inside])) {
      stopOf(one).abort(new Error(STOPPED));
      forgets(one, { text: null });
      void hide(one);
    }
  };

  /** Nobody has the computer without the edge that shows it, so taking over ends with its bar. */
  const barEnded = (): void => {
    for (const [tendy, one] of onBar)
      if (one.mode.kind === "front") {
        stopOf(tendy).abort(new Error(EDGE_GONE));
        void hide(tendy);
      }
  };

  const closeAll = async (): Promise<void> => {
    const [was, up] = [driver, bar];
    driver = null;
    bar = null;
    for (const tendy of shown.keys()) forgets(tendy, { text: null });
    await Promise.all([was?.close(), up?.close()]);
  };

  /** Opens the bar and the driver, or says why they are not up. */
  const opened = async (): Promise<string | null> => {
    if (helper === null) return NEEDS_MAC;
    const [up, missing] = await Promise.all([
      bar === null || bar.ended()
        ? openBar(world, helper, stop, barEnded)
        : bar,
      driver === null || driver.ended() ? missingGrants(world, helper) : null,
    ]);
    if (typeof up === "string") return up;
    bar = up;
    if (missing !== null) return missing;
    if (driver === null || driver.ended()) {
      const made = await openDriver(
        world,
        helper.replace(/[^/]+$/, "cua-driver"),
        () => void bar?.ask({ action: "release" }),
      );
      if (typeof made === "string") return made;
      driver = made;
      // It numbers its looks from the start again.
      for (const tendy of shown.keys()) forgets(tendy, { seen: null });
    }
    return null;
  };

  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const worked = opening.then(work);
    opening = worked.catch(() => null);
    return worked;
  };

  let turn: Promise<unknown> = Promise.resolve();
  /** Does what needs the driver once it runs nothing else, so that what is judged first still holds when it is sent. One that is stopped meanwhile hears so at once. */
  const inDriversTurn = <T>(
    { tend, signal }: Doing,
    work: () => Promise<T>,
  ): Promise<T> => {
    const ending = AbortSignal.any([tend.signal, signal]);
    const worked = turn.then(async () => {
      await driver?.free();
      ending.throwIfAborted();
      if (driver?.ended()) {
        const closed = await inTurn(opened);
        if (closed !== null) throw held("unreachable", closed);
      }
      return work();
    });
    turn = worked.catch(() => null);
    return new Promise((resolve, reject) => {
      const giveUp = (): void => reject(ending.reason);
      if (ending.aborted) giveUp();
      ending.addEventListener("abort", giveUp, { once: true });
      worked
        .then(resolve, reject)
        .finally(() => ending.removeEventListener("abort", giveUp));
    });
  };

  const whyStopped = async (heard: Heard): Promise<Answer | null> => {
    const by = await stopped.holds(heard);
    return by === null
      ? null
      : refused("denied", by === "stopped" ? STOPPED : STOPS_UNREAD);
  };

  const notStopped = async (who: Who): Promise<void> => {
    standsIn.set(who.tendy, who.heard);
    const why = await whyStopped(who.heard);
    if (why !== null) throw new Held(why);
  };

  /** Why another Tendy keeps this one from what it is about to do, or null. */
  const takenFrom = (tendy: TendyId, mode: Mode | null): string | null => {
    const others = [...onBar].flatMap(([one, use]) =>
      one === tendy || !use.isHere ? [] : [use],
    );
    if (mode?.kind === "front") {
      const holder = others.find((one) => one.mode.kind === "front");
      if (holder !== undefined)
        return `${holder.name} has the person's computer now. Work in the background, or try again when it is done.`;
    }
    if (mode?.kind === "behind" && mode.window !== null) {
      const { window } = mode;
      const user = others.find((one) => one.windows.has(window));
      if (user !== undefined)
        return `${user.name} is using that ${mode.in} window. You can look at it, but act in another window, or try again when it is done.`;
    }
    return null;
  };

  const modeAfter = (was: Mode | undefined, mode: Mode | null): Mode => {
    const next = mode ?? was ?? { kind: "looking", at: "your windows" };
    // Only giving the computer back ends taking over.
    return was?.kind === "front" && next.kind !== "front" ? was : next;
  };

  const uses = (who: Who, mode: Mode | null, place: Spot | null): void => {
    const kept = onBar.get(who.tendy);
    const was = hereNow(who.tendy);
    world.clock.clearTimeout(kept?.timer);
    const now = world.clock.now();
    onBar.set(who.tendy, {
      name: who.name,
      face: who.face,
      isHere: true,
      mode: modeAfter(was?.mode, mode),
      stands: place ?? was?.stands ?? null,
      worked: mode?.kind === "behind" ? mode.in : (was?.worked ?? null),
      windows: new Set([
        ...(was?.windows ?? []),
        ...(mode?.kind === "behind" && mode.window !== null
          ? [mode.window]
          : []),
      ]),
      lastClick: was?.lastClick ?? null,
      bar,
      since: kept !== undefined && kept.bar === bar ? kept.since : now,
      lastAct: now,
      state: who.state,
      hasTurn: who.state()?.kind === "working",
      timer: lapsesFrom(who.tendy),
    });
  };

  const enter = (who: Who, mode: Mode | null): Promise<void> =>
    inTurn(async () => {
      const stopping = stopOf(who.tendy).signal;
      const taken = takenFrom(who.tendy, mode);
      if (taken !== null) throw held("unreachable", taken);
      await notStopped(who);
      const closed = await opened();
      if (closed !== null) throw held("unreachable", closed);
      const comesOut =
        mode?.kind === "front" && hereNow(who.tendy)?.mode.kind !== "front";
      if (comesOut) await moving;
      const place = comesOut ? await overlayTendy(who.tendy, "shown") : null;
      /** Ends the call in the Stop's words once the person pressed it, and sends back what came out meanwhile. */
      const stillHolds = (): void => {
        if (!stopping.aborted) return;
        if (lent === who.tendy) sendBack();
        throw held("denied", thrownWords(stopping.reason));
      };
      // The person may have pressed Stop while the bar opened, the overlay was asked or the Stops were read.
      await notStopped(who);
      stillHolds();
      if (bar?.ended() !== false) throw held("unreachable", BAR_GONE);
      uses(who, mode, place);
      // Out from here on, so a Stop while the bar draws it sends it back.
      if (place !== null) lent = who.tendy;
      world.clock.clearTimeout(idle);
      idle = world.clock.setTimeout(() => void inTurn(closeAll), IDLE_MS);
      await redraw();
      const up = bar;
      if (up === null || up.ended()) throw held("unreachable", BAR_GONE);
      stillHolds();
      if (place === null) return;
      // The bar draws it where the overlay shows it, and only then does the overlay hide its own.
      await move(async () => {
        const drawn = await up.ask({ action: "arrived" });
        if (drawn !== null && lent === who.tendy)
          await overlayTendy(who.tendy, "hidden");
      });
      stillHolds();
    });

  const call = async (
    { tend, who, signal }: Doing,
    session: string,
    tool: string,
    input: Fields,
  ): Promise<Told> => {
    // The last thing before it is sent: the person must be able to see and stop it.
    const ending = AbortSignal.any([tend.signal, signal]);
    ending.throwIfAborted();
    if (bar === null || bar.ended() || driver === null)
      throw held("unreachable", BAR_GONE);
    if (driver.ended()) throw held("unreachable", DRIVER_ANEW);
    return driver.call(
      tool,
      { ...input, session },
      ending,
      stopOf(who.tendy).signal,
    );
  };

  // One at a time, so that two Tendies who need the same app raise one card.
  let asking: Promise<unknown> = Promise.resolve();
  const judged = async (
    { tend, who, mayRaise }: Doing,
    app: AppHere,
    purpose: "ask" | "recheck" = "ask",
  ): Promise<() => boolean> => {
    const never = neverUsed(app);
    if (never !== null) throw never;
    const said = await saidOf(tend, who.tendy, app);
    if (said.answer === "allowed") return said.still;
    // Only the initial request may raise a card. Revocation ends this launch.
    if (purpose === "recheck") throw held("denied", CHANGED);
    const asked = asking.then(() => askFor(tend, who, app, mayRaise));
    asking = asked.catch(() => null);
    throw new Held(await asked);
  };

  /** Asks the driver, which also reads windows on other spaces, when the Mac could not tell. */
  const hasNoPanel = async (doing: Doing, target: Window): Promise<void> => {
    const told = await call(
      doing,
      `${doing.who.tendy}-panel`,
      "get_window_state",
      {
        pid: target.pid,
        window_id: target.window,
        query: PANEL_MARKS,
        include_screenshot: false,
        tree_format: "both",
        timeout_ms: SEARCH_MS,
      },
    );
    if (told.kind === "told" && hasPanel(told.facts))
      throw held("denied", PANEL);
    if (
      told.kind === "refused" ||
      told.facts.degraded === true ||
      told.facts.truncated === true ||
      typeof told.facts.tree_markdown !== "string"
    )
      throw held("unreachable", PANEL_UNTOLD);
  };

  /** Those of the windows that are open now, each with whose it is. */
  const ownersOf = async (
    windows: readonly Window[],
    exclude: readonly string[],
  ) => {
    const said = await bar?.ask({
      action: "owners",
      windows: windows.map((one) => one.window),
      exclude,
    });
    if (!Array.isArray(said?.owners)) throw held("unreachable", UNREAD_APPS);
    const owners = said.owners.filter(isRecord);
    return windows.flatMap((window) => {
      const owner = owners.find(
        (one) => one.window === window.window && one.pid === window.pid,
      );
      return owner === undefined
        ? []
        : [{ window, app: appIn(owner.app), panel: owner.panel }];
    });
  };

  /** Whose each window was when it was last asked about. */
  const apps = new Map<number, AppHere>();

  /** A window as the Mac reads it now, in an app the Tendy may use. */
  const asked = async (
    doing: Doing,
    target: Window,
    more: Fields,
  ): Promise<Standing> => {
    const last = apps.get(target.window);
    // This asks for more than a reading, and the person may have closed the app to the Tendy since.
    if (more.gives !== undefined && last !== undefined)
      await judged(doing, last);
    const exclude = leftOutOn(doing.tend);
    const said = await bar?.ask({
      action: "window",
      tendy: doing.who.tendy,
      window: target.window,
      exclude,
      ...more,
    });
    const now = standingIn(said ?? null);
    const isGone =
      now === null
        ? said != null && (await ownersOf([target], exclude)).length === 0
        : now.pid !== target.pid;
    if (isGone) throw held("gone", CLOSED);
    if (now === null) throw held("unreachable", UNREAD_APPS);
    checkExclusions(doing.tend, exclude);
    await judged(doing, now.app);
    checkExclusions(doing.tend, exclude);
    // Its files are no part of the app, whoever's program draws it.
    if (now.panel === "up") throw held("denied", PANEL);
    if (more.asks === true && !now.isTold) throw held("unreachable", NOT_TOLD);
    if (more.was !== undefined && !now.isThere)
      throw held("invalid", TARGET_CHANGED);
    if (more.row !== undefined && !now.row) throw held("invalid", ROW_COVERED);
    apps.set(target.window, now.app);
    // It may have been stopped, or have given the Mac back, while the Mac answered.
    doing.signal.throwIfAborted();
    return now;
  };

  /** The same with no panel up, which the driver is asked about when the Mac cannot tell. */
  const stands = async (
    doing: Doing,
    target: Window,
    more: Fields,
  ): Promise<Standing> => {
    const now = await asked(doing, target, more);
    if (now.panel !== "unsure") return now;
    await hasNoPanel(doing, target);
    // That takes the driver a while.
    return asked(doing, target, { ...more, sure: true });
  };

  /** Makes one call to the driver about an app, and says whether the person may have closed that app to the Tendy meanwhile. */
  const watched = async (
    doing: Doing,
    app: AppHere,
    session: string,
    tool: string,
    input: Fields,
  ): Promise<{ readonly told: Told; readonly closed: boolean }> => {
    const { tend, who } = doing;
    const left = leftOutOn(tend).join();
    const told = await call(doing, session, tool, input);
    return {
      told,
      closed:
        leftOutOn(tend).join() !== left ||
        (await answerFor(tend, who.tendy, app)) !== "allowed",
    };
  };

  /** What is read is dropped when the person closed the app to this Tendy meanwhile. */
  const reads = async (
    { signal, ...rest }: Doing,
    target: Window,
    /** The look keeps its elements only while nothing else is read in its session. */
    session: "look" | "after" | "text",
    tool: string,
    input: Fields,
    begins: () => void,
  ): Promise<Told> => {
    const late = new AbortController();
    const doing = { ...rest, signal: AbortSignal.any([signal, late.signal]) };
    const isLook = session !== "after";
    const timer = isLook
      ? world.clock.setTimeout(
          () => late.abort(held("unreachable", NOT_IN_TIME)),
          Math.max(0, doing.until - world.clock.now()),
        )
      : null;
    return inDriversTurn(doing, async () => {
      begins();
      const { tendy } = doing.who;
      // What is asked about a panel first holds the others up as well.
      const began = world.clock.now();
      const tookLong = () => world.clock.now() - began >= SLOW_MS;
      const marks = (isQuick: boolean): void => {
        if (tool !== "get_window_state") return;
        if (isQuick) slow.delete(target.window);
        // The first look at an app is slow by itself, so none sets this.
        else if (session === "after") slow.add(target.window);
      };
      const { app } = await stands(doing, target, {}).catch((error) => {
        if (tookLong() || doing.signal.aborted) marks(false);
        throw error;
      });
      const left = timeForRows(doing);
      if (isLook && left < LEAST_MS) throw held("unreachable", NOT_IN_TIME);
      const { timeout_ms: wanted } = input;
      const given: Fields =
        isLook && typeof wanted === "number"
          ? { timeout_ms: Math.min(wanted, left) }
          : {};
      let isQuick = false;
      const { told, closed } = await watched(
        doing,
        app,
        session === "look" ? tendy : `${tendy}-${session}`,
        tool,
        { pid: target.pid, ...input, ...given },
      )
        .then((read) => {
          isQuick = read.told.kind === "told" && !tookLong();
          return read;
        })
        .finally(() => marks(isQuick));
      if (closed) throw held("denied", READ_DROPPED);
      if (told.kind === "refused") return told;
      // One may have come up between the check and the reading.
      if (hasPanel(told.facts)) throw held("denied", PANEL);
      await stands(doing, target, {});
      return told;
    }).finally(() => world.clock.clearTimeout(timer));
  };

  /** What the driver says of an action may quote the app, so that is dropped when the person closed the app meanwhile. */
  const unlessClosed = ({
    told,
    closed,
  }: {
    readonly told: Told;
    readonly closed: boolean;
  }): Told => {
    if (!closed) return told;
    return told.kind === "refused"
      ? refusedFor(MAYBE_SENT)
      : { kind: "told", facts: {}, pieces: [{ type: "text", text: SENT }] };
  };

  const sent = async (
    doing: Doing,
    app: AppHere,
    tool: string,
    input: Fields,
  ): Promise<Told> =>
    unlessClosed(await watched(doing, app, doing.who.tendy, tool, input));

  /** Has Home's chat let the keyboard go, which it does unless the person uses it there, and says whether it had it. The chat holds it while the app beneath stays in front, so no way to raise a window takes it back. */
  const chatLetsGo = async (doing: Doing): Promise<boolean> => {
    const chat = await onlyOurs(doing.tend).freeKeyboard();
    doing.signal.throwIfAborted();
    if (chat === "writing") throw held("unreachable", WRITING);
    if (chat === "used") throw held("unreachable", CHAT_KEEPS);
    return chat === "let-go";
  };

  /** Reads who has the keyboard, and reads anew once the chat was asked to let it go. Anything else that lies over the app in front with the keyboard, such as a search of macOS, keeps it. */
  const withKeyboard = async <Now extends Pick<Standing, "keys">>(
    doing: Doing,
    /** Whether what is to be done could take the keyboard from there. */
    matters: (now: Now) => boolean,
    read: (isAsked: boolean) => Promise<Now>,
  ): Promise<Now> => {
    const now = await read(false);
    // While Tend's own window is in front, macOS names Tend as another app the person went to, also when they write in the chat over it.
    if (now.keys === "here" || !matters(now)) return now;
    await chatLetsGo(doing);
    const after = await read(true);
    if (after.keys === "over" && matters(after))
      throw held("unreachable", KEYBOARD_ELSEWHERE);
    return after;
  };

  /** Brings a window to the front, and says whether a pointer reaches these points in it now. */
  const raised = async (doing: Doing, target: Window, aims: Fields) => {
    await withKeyboard(
      doing,
      () => true,
      () => stands(doing, target, {}),
    );
    let now = await stands(doing, target, { raise: true, ...aims });
    // The person may have gone to the chat since.
    if (now.pointer?.front === false && (await chatLetsGo(doing)))
      now = await stands(doing, target, { raise: true, ...aims });
    if (now.pointer?.front === false) {
      // The driver knows more ways to raise a window, and takes a second over each.
      await call(doing, doing.who.tendy, "bring_to_front", {
        pid: target.pid,
        window_id: target.window,
      });
      now = await stands(doing, target, aims);
    }
    if (now.pointer === null) throw held("unreachable", UNREAD_APPS);
    if (!now.pointer.front) throw held("unreachable", NOT_IN_FRONT);
    return {
      app: now.app,
      pointer: now.pointer,
    };
  };

  /** The latest look, while an action may go by it. It is forgotten when the driver starts anew, since that gives the same numbers again. */
  const stillSeen = ({ who }: Doing, { window, pid }: Window): Seen => {
    if (listed.get(window)?.pid !== pid) throw held("gone", ANOTHERS);
    const seen = seenBy(who.tendy, window);
    if (seen === null) throw held("unreachable", DRIVER_ANEW);
    return seen;
  };

  /** Lets nothing through but the field of the look. */
  const isAsLooked = (field: unknown, isBegun: boolean): void => {
    if (field === "secure") throw held("denied", PASSWORD);
    if (field === "unread") throw held("unreachable", FIELD_UNREAD);
    if (field !== "same" && !(isBegun && field === "renamed"))
      throw held("invalid", TARGET_CHANGED);
  };

  /** Lets a letter go only where the cursor is known to be in no password field. The driver gives a field the cursor for the first one, so until then any other field may have it. */
  const letsType = (cursor: Cursor): void => {
    if (cursor.is === "unread") throw held("unreachable", CURSOR_UNREAD);
    if (cursor.is !== "moved") return;
    if (cursor.isPassword) throw held("denied", CURSOR_IN_PASSWORD);
  };

  const isOver = (tendy: TendyId): boolean =>
    hereNow(tendy)?.mode.kind === "front";

  /** Keeps a Tendy out of the person's way: out of the app they may be typing in until it has taken over, but for a scroll, and from writing anywhere while a password is typed. */
  const staysOutOfTheWay = (
    tool: string,
    { secure, persons }: Pick<Standing, "secure" | "persons">,
    tendy: TendyId,
  ): void => {
    if (secure === "on" && WRITES.includes(tool))
      throw held(
        "denied",
        isOver(tendy) ? SECURE_WHEN_OVER : SECURE_FOR_OTHERS,
      );
    if (persons && tool !== "scroll" && !isOver(tendy))
      throw held("denied", tool === "launch_app" ? OPEN_ALREADY : ONLY_OVER);
    // Its click is let through now, and that ends it.
    if (secure === "left" && WRITES.includes(tool))
      throw held("denied", SECURE_LEFT);
  };

  /** A window right before something goes to it from behind. */
  const standsClear = async (
    doing: Doing,
    target: Window,
    more: (isAsked: boolean) => Fields,
    judges: (now: Standing) => void,
  ): Promise<Standing> => {
    const isTheirs = ({ persons }: Standing): boolean =>
      persons && isOver(doing.who.tendy);
    const now = await withKeyboard(doing, isTheirs, async (isAsked) => {
      const now = await stands(doing, target, more(isAsked));
      judges(now);
      return now;
    });
    // Its window lies on top, but the person went to another app, or to the desktop.
    if (now.keys === "away" && isTheirs(now))
      throw held("unreachable", CLICK_FIRST);
    return now;
  };

  /** The window as it stands right before the driver writes into a field or presses a key there, with that field held against the look. A field of a web page gets the keyboard of its page in the same step, before its value is set. Some apps do that only in front, and only a Tendy that has taken over brings a window there. */
  const standsAsLooked = async (
    doing: Doing,
    target: Window,
    tool: string,
    element: string,
    /** Whether a part of the text is in already. */
    isBegun: boolean,
    /** Whether the driver types it by keys, which go wherever the cursor is. */
    isByKeys: boolean,
  ): Promise<Standing> => {
    const seen = stillSeen(doing, target);
    const isDropdown = !TYPES.includes(tool) && seen.isWebDropdown(element);
    const read = (gives: (isAsked: boolean) => string | null) =>
      standsClear(
        doing,
        target,
        (isAsked) => {
          const step = gives(isAsked);
          return {
            field: seen.fieldOf(element),
            ...(isBegun ? { begun: true } : {}),
            ...(isByKeys ? { cursor: true } : {}),
            ...(tool === "type_text" && (!isBegun || isByKeys)
              ? { reads: true }
              : {}),
            ...(isDropdown ? { points: [] } : {}),
            ...(step === null ? {} : { gives: step }),
          };
        },
        (now) => {
          if (isByKeys && isBegun && now.cursor.is === "moved")
            throw new Left(now.cursor);
          if (now.field === "secure") throw held("denied", PASSWORD);
          staysOutOfTheWay(tool, now, doing.who.tendy);
          isAsLooked(now.field, isBegun);
          if (isByKeys) letsType(now.cursor);
        },
      );
    if (tool === "set_value" && seen.needsKeyboard(element)) {
      const isFront = isOver(doing.who.tendy);
      let now = await read((isAsked) =>
        !isFront ? "behind" : isAsked ? "asked" : "over",
      );
      if (now.keyboard === "front") {
        if (!isFront) throw held("denied", ONLY_OVER);
        await raised(doing, target, { points: [] });
        now = await read(() => "raised");
        if (now.keyboard === "front") throw held("unreachable", NOT_IN_FRONT);
      }
      if (now.keyboard !== "has") throw held("unreachable", NO_KEYBOARD);
      return now;
    }
    const now = await read(() => null);
    if (isDropdown && now.pointer?.front !== true)
      throw held("denied", WEB_DROPDOWN);
    return now;
  };

  /** What a field holds once that is as wanted, or a moment later, or null when it cannot be read. The driver is not asked for it, since others may have their turn. What was written was sent, so nothing that ends the reading makes it undone. */
  const holds: Mac["holds"] = async (
    doing,
    target,
    element,
    isWanted,
    forMs,
    readCursor = false,
  ) => {
    const { clock } = world;
    const ending = AbortSignal.any([doing.tend.signal, doing.signal]);
    const field =
      seenBy(doing.who.tendy, target.window)?.fieldOf(element) ?? null;
    let last: string | null | undefined;
    let changedAt: number | null = null;
    for (const began = clock.now(); ;) {
      const now = await asked({ ...doing, mayRaise: false }, target, {
        field,
        // Its page may have scrolled to it since.
        begun: true,
        reads: true,
        ...(readCursor ? { cursor: true } : {}),
      }).catch(() => null);
      const text = now?.panel === "none" ? now.holds : null;
      const at = clock.now();
      if (last !== undefined && text !== last) changedAt = at;
      last = text;
      const isOver = at - began >= forMs;
      const isSettled =
        (text !== null && isWanted(text)) ||
        (changedAt === null ? isOver : at - changedAt >= SETTLES_AFTER_MS);
      if (isSettled || isOver || ending.aborted)
        return text === null
          ? null
          : {
              ...{ text, isSettled },
              moved: now?.cursor.is === "moved" ? now.cursor : null,
            };
      await sleep(clock, EVERY_MS, ending).catch(() => {});
    }
  };

  /** Types a text piece by piece, each judged anew, so that it ends when the person stops it or closes the app. */
  const types = async (
    doing: Doing,
    target: Window,
    input: Fields,
  ): Promise<Told> => {
    const element = String(input.element_token);
    let isBegun = false;
    /** What the field held before the text, and with all of it that was sent since. Null when it could not be read. */
    let before: string | null = null;
    let sofar = "";
    /** What the field held right before the last letter that went as a key. */
    let last: string | null = null;
    /** The field once that letter shows, or a moment later where it never does. The page moves its cursor only then, and the driver takes a letter that comes in late for its own next one. */
    const onceShown = async (
      doing: Doing,
      isByKeys: boolean,
    ): Promise<Standing> => {
      const { clock } = world;
      for (const began = clock.now(); ;) {
        const now = await standsAsLooked(
          doing,
          target,
          "type_text",
          element,
          isBegun,
          isByKeys,
        );
        if (
          last === null ||
          now.holds !== last ||
          clock.now() - began >= SHOWS_WITHIN_MS
        )
          return now;
        await sleep(clock, SHOWS_EVERY_MS, doing.signal);
      }
    };
    const once = (piece: string, doing: Doing, isByKeys: boolean) =>
      inDriversTurn(doing, async () => {
        const { app, holds } = await onceShown(doing, isByKeys);
        if (!isBegun) before = holds;
        last = isByKeys ? holds : null;
        sofar += piece;
        return watched(doing, app, doing.who.tendy, "type_text", {
          pid: target.pid,
          window_id: target.window,
          ...input,
          text: piece,
        });
      });
    let stopped: Stopped | null = null;
    /** Whether the field holds all that was sent, when the driver counted less. Its count can be late. */
    const isAllThere = async (isByKeys: boolean): Promise<boolean> => {
      if (before === null) return false;
      const all = before + sofar;
      const now = await holds(
        doing,
        target,
        element,
        (text) => text === all,
        STANDS_STILL_MS,
        isByKeys,
      );
      stopped = now === null ? null : { before, now };
      return now?.text === all;
    };
    const withStop = (told: Told): Told => ({
      ...told,
      facts: { ...told.facts, stopped },
    });
    const send = async (piece: string, isByKeys: boolean): Promise<Sent> => {
      const isFirst = !isBegun;
      try {
        const { told, closed } = await once(
          piece,
          {
            ...doing,
            // No card asks for an app the person closed in the middle of a text.
            mayRaise: doing.mayRaise && isFirst,
          },
          isByKeys,
        );
        isBegun = true;
        if (closed)
          return {
            kind: "ended",
            why: `${CHANGED}, so you hear nothing more of it.`,
            piece: told.kind === "told" ? "sent" : "not known",
          };
        if (told.kind === "refused" && told.why === LOST)
          return { kind: "ended", why: LOST, piece: "not known" };
        // It wrote into the field itself after a letter that went as a key, so it may have taken that one for this.
        const isUnsure =
          !isFirst && isByKeys && told.facts.route === "accessibility";
        const isShort = isUnsure || isCut(told.facts);
        // Nothing went in when it refused the first piece whole.
        const isThere =
          (isShort || (told.kind === "refused" && !isFirst)) &&
          (await isAllThere(!isFirst && isByKeys));
        if (isThere && isShort)
          return {
            kind: "sent",
            told: { kind: "told", facts: { verified: true }, pieces: [] },
          };
        return {
          kind: "sent",
          told: isUnsure
            ? { ...refusedFor(MAYBE_SENT), facts: { isCut: true } }
            : told,
        };
      } catch (error) {
        if (error instanceof Left && isBegun) {
          await isAllThere(true);
          return { kind: "moved", moved: error.moved, stopped };
        }
        const refusal = heldWhy(error);
        if (refusal !== null && isBegun)
          return {
            kind: "ended",
            why: refusal === CARD_NEEDED ? `${CHANGED}.` : onlyWhy(refusal),
            piece: "not sent",
          };
        if (refusal !== null || !doing.signal.aborted) throw error;
        return {
          kind: "ended",
          why: thrownWords(doing.signal.reason),
          piece: "not known",
        };
      }
    };
    const typed = await typesAll(
      String(input.text),
      () => world.clock.now(),
      send,
    );
    if (typed.kind === "ended") throw held("denied", typed.why);
    return withStop(typed.told);
  };

  /** Whose each window is, with those nobody but the person uses left out. */
  const known = async (
    doing: Doing,
    windows: readonly Window[],
  ): Promise<readonly Listed[]> => {
    if (windows.length === 0) return [];
    const owned = await ownersOf(windows, leftOutOn(doing.tend));
    const found = owned.map(
      async ({ window, app, panel }): Promise<readonly Listed[]> => {
        if (app === null || panel !== false || neverUsed(app) !== null)
          return [];
        return [
          {
            ...window,
            app: plain(app.name, 60),
            allowed:
              (await answerFor(doing.tend, doing.who.tendy, app)) === "allowed",
            signed: `${app.team} ${app.bundle}`,
          },
        ];
      },
    );
    return (await Promise.all(found)).flat();
  };

  /** What the driver says of windows, in its turn. */
  const toldOf = async (
    doing: Doing,
    asks: () => Promise<Told>,
  ): Promise<Told["facts"]> => {
    const told = await inDriversTurn(doing, asks);
    if (told.kind === "refused")
      throw held("unreachable", inOurWords(told.why));
    return told.facts;
  };

  const windowsNow = async (
    doing: Doing,
    picks: (open: readonly Window[]) => readonly Window[],
  ): Promise<readonly Listed[]> => {
    const facts = await toldOf(doing, () =>
      call(doing, doing.who.tendy, "list_windows", {}),
    );
    const all = await known(doing, picks(windowsIn(facts)));
    for (const { window, pid, app, title } of all)
      listed.set(window, { window, pid, app, title });
    return all.filter(
      (one, at) =>
        one.allowed ||
        all.findIndex(
          (other) => other.signed === one.signed && !other.allowed,
        ) === at,
    );
  };

  const after = (
    doing: Doing,
    target: Window,
    tool: string,
    input: Fields,
    begins: () => void,
  ): Promise<Told> =>
    reads({ ...doing, mayRaise: false }, target, "after", tool, input, begins);

  const readsWindow = (
    doing: Doing,
    target: Window,
    session: "look" | "text",
    input: Fields,
  ): Promise<Told> =>
    reads(
      doing,
      target,
      session,
      "get_window_state",
      { window_id: target.window, ...input },
      () => {},
    );

  /** The ordinary windows and dialogs that app shows now, as the driver lists them. */
  const shownBy = async (doing: Doing, target: Window) => {
    const told = await after(doing, target, "list_windows", {}, () => {});
    return told.kind === "told" ? onScreenIn(told.facts, [0, 8]) : [];
  };

  return {
    listed: (window) => listed.get(window) ?? null,
    enter,
    stopped: whyStopped,
    windows: (doing) => windowsNow(doing, (open) => open),
    clears: async (doing, target) => {
      await inDriversTurn(doing, () => stands(doing, target, {}));
    },
    look: (doing, target, input) => readsWindow(doing, target, "look", input),
    reads: (doing, target, input) => readsWindow(doing, target, "text", input),
    act: (doing, target, tool, input, aimed, front) =>
      tool === "type_text"
        ? types(doing, target, input)
        : inDriversTurn(doing, async () => {
            const at = { pid: target.pid, window_id: target.window };
            if (aimed !== null) stillSeen(doing, target);
            else if (seenBy(doing.who.tendy, target.window) === null) {
              await stands(doing, target, {});
              await hasNoPanel(doing, target);
            }
            const { points, row, was } = aimed ?? NOWHERE;
            const { element_token: element } = input;
            const isAtPlace = typeof element !== "string";
            const aims = (isByPointer: boolean): Fields => ({
              points: points.map(({ x, y }) => ({ x, y })),
              // The driver goes by what the app shows there then.
              ...(tool === "click" && (isAtPlace || isByPointer)
                ? { asks: true, ...(was === null ? {} : { was }) }
                : {}),
              ...(row === null ? {} : { row }),
            });
            if (front !== null) {
              const now = await raised(
                doing,
                target,
                aims(front === "pointer"),
              );
              if (front === "app")
                return sent(doing, now.app, tool, { ...at, ...input });
              if (!now.pointer.lands)
                throw held("denied", now.pointer.home ? UNDER_HOME : COVERED);
              return sent(doing, now.app, tool, {
                ...at,
                ...input,
                delivery_mode: "foreground",
              });
            }
            const isLetter = writesAtCursor(tool, input);
            const now = await (WRITES.includes(tool) &&
            typeof element === "string"
              ? standsAsLooked(doing, target, tool, element, false, isLetter)
              : standsClear(
                  doing,
                  target,
                  () => ({
                    ...(tool === "click" && isAtPlace ? aims(false) : {}),
                    ...(isLetter ? { cursor: true } : {}),
                  }),
                  (now) => {
                    staysOutOfTheWay(tool, now, doing.who.tendy);
                    if (isLetter) letsType(now.cursor);
                  },
                ));
            return sent(doing, now.app, tool, { ...at, ...input });
          }),
    holds,
    after: (doing, target, input, begins) =>
      after(
        doing,
        target,
        "get_window_state",
        { window_id: target.window, ...input },
        begins,
      ),
    isSlow: (window) => slow.has(window),
    openedBy: async (doing, target) => {
      const opened = windowsIn({
        windows: await shownBy(doing, target),
      }).filter((one) => one.pid === target.pid && !listed.has(one.window));
      for (const one of opened) listed.set(one.window, one);
      return opened;
    },
    over: async (doing, target, spot) =>
      windowsOver(await shownBy(doing, target), target, spot),
    opens: async (doing, wanted) => {
      const { tendy } = doing.who;
      const exclude = leftOutOn(doing.tend);
      const read = async () => {
        const said = await bar?.ask({
          action: "app",
          app: wanted,
          exclude,
        });
        checkExclusions(doing.tend, exclude);
        return said;
      };
      const said = await read();
      const app = appIn(said?.app);
      const path = said?.path;
      if (app === null || typeof path !== "string")
        throw held("invalid", NO_APP);
      if (app.tend) throw held("denied", TENDS_OWN);
      await judged(doing, app);
      await enter(doing.who, {
        kind: "behind",
        in: plain(app.name, 60),
        window: null,
      });
      doing.signal.throwIfAborted();
      const launch = async () => {
        const { still } = await withKeyboard(
          doing,
          ({ persons }) => persons,
          async () => {
            const said = await read();
            const current = appIn(said?.app);
            if (
              current === null ||
              current.bundle !== app.bundle ||
              current.team !== app.team ||
              said?.path !== path
            )
              throw held("invalid", NO_APP);
            const still = await judged(doing, current, "recheck");
            const now = {
              secure: "off" as const,
              persons: said?.persons !== false,
              keys: keysIn(said?.keys),
            };
            staysOutOfTheWay("launch_app", now, tendy);
            return { ...now, still };
          },
        );
        if (!still() || leftOutOn(doing.tend).join() !== exclude.join())
          throw held("denied", `${CHANGED}, so nothing was sent.`);
        return call(doing, tendy, "launch_app", { name: path });
      };
      const launched = await toldOf(doing, () =>
        duringLaunch(doing.tend, launch),
      );
      // The list of all leaves out a window that floats over the others. The launch names that one, and hidden ones of the app's own that no tool can read.
      const onScreen = windowsIn({ windows: onScreenIn(launched, "any") });
      const windows = await windowsNow(doing, (open) => {
        const its = open.filter((one) => one.pid === launched.pid);
        return [
          ...its,
          ...onScreen.filter(
            (one) => !its.some((other) => other.window === one.window),
          ),
        ];
      }).catch((error: unknown) => {
        if (error instanceof Held) return null;
        throw error;
      });
      return { app: plain(app.name, 60), windows };
    },
    giveBack: (tendy) => {
      forgets(tendy, { text: null });
      acts(tendy);
      return leave(tendy);
    },
    isFront: (tendy) => hereNow(tendy)?.mode.kind === "front",
    lastClick: (tendy) => hereNow(tendy)?.lastClick ?? null,
    clicked: (tendy, click) => {
      const one = hereNow(tendy);
      if (one !== null) onBar.set(tendy, { ...one, lastClick: click });
    },
    menus: async ({ pid }) => {
      const said = await bar?.ask({ action: "menus", pid });
      return Array.isArray(said?.titles) && said.titles.length > 0
        ? said.titles.map(String)
        : null;
    },
    isShown: (tendy, { window }) => shownTo(tendy, window) !== null,
    showed: (tendy, windows) => {
      for (const window of windows) shows(tendy, window, {});
    },
    seen: seenBy,
    saw: (tendy, window, seen) => shows(tendy, window, { seen }),
    text: (tendy, window) => shownTo(tendy, window)?.text ?? null,
    readText: (tendy, window, text) => shows(tendy, window, { text }),
    readAfter: (tendy, seen, now) => {
      const kept = shown.get(tendy)?.get(seen.window);
      // What it may act on stays what its look showed.
      if (kept?.seen?.elements === seen.elements)
        shows(
          tendy,
          { window: seen.window, pid: kept.pid },
          { seen: { ...kept.seen, ...now } },
        );
    },
    showActing: (tendy, act) => {
      if (hereNow(tendy)?.mode.kind === "front")
        bar?.act(act, keptOutOn(tend)).catch(() => bar?.close());
    },
    during: async (tendy, act) => {
      const { signal } = stopOf(tendy);
      running.set(tendy, (running.get(tendy) ?? 0) + 1);
      try {
        return await act(signal);
      } catch (error) {
        if (error instanceof Held) return error.answer;
        if (!signal.aborted) throw error;
        return refused("denied", thrownWords(signal.reason));
      } finally {
        running.set(tendy, running.get(tendy)! - 1);
        acts(tendy);
      }
    },
  };
};

const macs = new WeakMap<World, Mac>();

export const macOf = (tend: Tend): Mac => {
  const kept = macs.get(tend.world);
  if (kept !== undefined) return kept;
  const made = macOn(tend);
  macs.set(tend.world, made);
  return made;
};

const onScreenIn = (
  { windows }: Told["facts"],
  layers: readonly number[] | "any",
): readonly { readonly [key: string]: unknown }[] =>
  Array.isArray(windows)
    ? windows
        .filter(isRecord)
        .filter(
          (one) =>
            one.is_on_screen === true &&
            (layers === "any" || layers.includes(Number(one.layer))),
        )
    : [];
