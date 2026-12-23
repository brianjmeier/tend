import {
  isRecord,
  listedWords,
  type Json,
  macHelperOf,
  nowAt,
  refused,
  text,
  thrownWords,
  type Answer,
  type Tend,
  type TendyId,
  type World,
} from "tend";
import {
  answerFor,
  appIn,
  askFor,
  CARD_NEEDED,
  listUnread,
  type AppHere,
} from "./allow";
import {
  missingGrants,
  NEEDS_MAC,
  openBar,
  pastRowOf,
  rowOf,
  type Act,
  type Bar,
  type Mode,
  type Said,
  type Use,
} from "./bar";
import { stopsIn, type Heard } from "./stops";
import {
  hasPanel,
  numbersIn,
  windowsIn,
  type Seen,
  type Spot,
  type Window,
} from "./seen";
import { inOurWords, onlyWhy, plain, tryAgain } from "./words";
import { LOST, openDriver, refusedFor, type Driver, type Told } from "./driver";
import { piecesOf, typesLong, type Sent } from "./typing";

const LAPSE_MS = 60_000;
const IDLE_MS = 5 * 60_000;
// A person needs this long to read a row and press Stop on it.
const SHOWN_MS = 4_000;
const SHOWN_AFTER_MS = 2_000;
// Most of the time that the reading after an action gets, and all others wait behind it.
const SLOW_MS = 1_500;

export type Who = {
  readonly tendy: TendyId;
  readonly name: string;
  readonly heard: Heard;
  // The colours it wears: its role's palette, or "home".
  readonly face: string;
};

/** A Tendy on the bar. Its row outlasts its use of the Mac by long enough to be read and pressed. */
type OnBar = Use & {
  /** False once it gave the Mac back, when its row says what it did. */
  readonly isHere: boolean;
  // The windows it acts in. Nobody else acts in them while it is here.
  readonly windows: ReadonlySet<number>;
  readonly bar: Bar | null;
  readonly since: number;
  readonly lastAct: number;
  /** Ends its use of the Mac, and after that its row. */
  readonly timer: unknown;
};

const GAVE_BACK = "You gave the person's computer back before this was done.";

const BAR_GONE = tryAgain(
  "The bar that shows the person who is using their computer closed",
);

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

const UNREAD_APPS = tryAgain(
  "The computer could not tell whose window that is",
);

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
  "No app of that name is installed on this computer, so nothing was opened.";

const PANEL =
  "An Open or Save panel of that app is up, or another panel that the system itself draws, and it can show any file. While it is there, nothing in that app's windows is seen or done. Ask the person to choose in it or close it, then look again.";

const PANEL_UNTOLD =
  "Tend could not tell whether an Open or Save panel is up in that app, so nothing was seen or done. Try again in a moment. If it stays so, ask the person to bring the window to the front.";

/** What to say of a reading after an action that was refused: only that a panel is up or may be, which the person has to see to. */
export const panelOver = (error: unknown): string | null =>
  error instanceof Held &&
  error.answer.kind === "refused" &&
  [PANEL, PANEL_UNTOLD].includes(error.answer.refusal.why)
    ? error.answer.refusal.why
    : null;

const SECURE =
  "A password field somewhere on the Mac has secure keyboard entry on, so nothing was typed. Let the person fill it in.";

const NOT_IN_FRONT =
  "That window could not be brought to the front, so nothing was sent. Work in it in the background, or try again.";

const COVERED =
  "Another window would catch the pointer there, so nothing was done. Look again, or choose another point.";

/** Why nobody but the person uses an app, or null. */
const neverUsed = (app: AppHere): Held | null => {
  if (app.tend) return held("gone", NO_WINDOW);
  if (app.left) return held("denied", LEFT_OUT);
  return app.service ? held("denied", PANEL) : null;
};

/** The apps the person leaves out, which they choose on their Mac. */
const leftOutOn = (tend: Tend): readonly string[] => {
  const read = tend.setting("overlay.excluded", text);
  if (read.kind === "refused")
    throw held("unreachable", listUnread("leaves out"));
  return listedWords(read.value);
};

/** A window as the Mac reads it right before something is done there. */
type Standing = {
  readonly pid: number;
  readonly app: AppHere;
  readonly secure: boolean;
  /** Whether an Open or Save panel of the app is up, or that the Mac cannot tell. */
  readonly panel: "none" | "up" | "unsure";
  /** Whether its app is in front and a pointer would reach it. Null when no points were asked about. */
  readonly pointer: { readonly front: boolean; readonly lands: boolean } | null;
};

const standingIn = (said: Said | null): Standing | null => {
  const app = appIn(said?.app);
  const { pid, secure, panel, pointer } = said ?? {};
  if (
    app === null ||
    typeof pid !== "number" ||
    typeof secure !== "boolean" ||
    (panel !== "none" && panel !== "up" && panel !== "unsure")
  )
    return null;
  const { front, lands }: Said = isRecord(pointer) ? pointer : {};
  return {
    pid,
    app,
    secure,
    panel,
    pointer:
      typeof front === "boolean" && typeof lands === "boolean"
        ? { front, lands }
        : null,
  };
};

export type Doing = {
  readonly tend: Tend;
  readonly who: Who;
  /** Whether a card may ask the person for an app they have not allowed. Else the answer says that one is needed. */
  readonly mayRaise: boolean;
  readonly signal: AbortSignal;
};

/** A window of the list. Its title is told only when the person allowed its app. */
export type Listed = Window & {
  readonly allowed: boolean;
  /** The app as its signature has it, since another developer's may bear the same name. */
  readonly signed: string;
};

type Fields = { readonly [key: string]: Json };

/** The driver's tools that press keys, beside typing. They always go to one process, never to the front. */
const TYPES = ["press_key", "hotkey"];

export type Mac = {
  /** The window of that number, when a Tendy was shown it. */
  listed(window: number): Window | null;
  /** The windows open now, one for each app the person has not allowed. */
  windows(doing: Doing): Promise<readonly Listed[]>;
  /** Ends the call unless the person allowed the app of that window, which asks them. */
  clears(doing: Doing, target: Window): Promise<void>;
  /** Reads a window, and drops what was read when its app was closed to the Tendy meanwhile. */
  look(doing: Doing, target: Window, input: Fields): Promise<Told>;
  /** Sends one action. It is the only way to act on this Mac. */
  act(
    doing: Doing,
    target: Window,
    tool: string,
    input: Fields,
    /** Set where the person's own pointer is used, with the points inside the window it must reach. */
    front: { readonly points: readonly Spot[] } | null,
  ): Promise<Told>;
  /** Reads a window after an action, in a session of its own. */
  after(doing: Doing, target: Window, input: Fields): Promise<Told>;
  /** Whether reading that window after an action would hold everyone up. */
  isSlow(window: number): boolean;
  /** The windows the app of that one shows that no Tendy was shown before. */
  openedBy(doing: Doing, target: Window): Promise<readonly Window[]>;
  opens(doing: Doing, app: string): Promise<readonly Listed[]>;
  /** Comes back once the person can see who is using their computer, and what it does now. That is as it was when null is given. */
  enter(who: Who, mode: Mode | null): Promise<void>;
  giveBack(tendy: TendyId): Promise<void>;
  isFront(tendy: TendyId): boolean;
  /** Whether it is judged here, right before a value is set, that several lines go only into a text area. */
  judgesLines(): boolean;
  /** The titles of an app's menus from the left, the Apple menu first, or null when they cannot be read. */
  menus(window: Window): Promise<readonly string[] | null>;
  /** What each Tendy last saw in each window. */
  seen(tendy: TendyId, window: number): Seen | null;
  saw(tendy: TendyId, seen: Seen): void;
  /** Keeps a newer reading for the next comparison, unless the Tendy looked again meanwhile. */
  readAfter(
    tendy: TendyId,
    seen: Seen,
    now: Pick<Seen, "reading" | "secrets">,
  ): void;
  /** Shows the Tendy that has the computer acting, without waiting for it. */
  showActing(tendy: TendyId, act: Act): void;
  /** Runs one call of a Tendy, told to end when the person stops it or it gives the computer back. */
  during(
    tendy: TendyId,
    act: (ended: AbortSignal) => Promise<Answer>,
  ): Promise<Answer>;
};

const macOn = ({ world, folder }: Tend): Mac => {
  const helper = macHelperOf(world.program);
  const onBar = new Map<TendyId, OnBar>();
  const looks = new Map<TendyId, Map<number, Seen>>();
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

  const hereNow = (tendy: TendyId): OnBar | null => {
    const one = onBar.get(tendy);
    return one?.isHere === true ? one : null;
  };

  const redraw = async (): Promise<void> => {
    const rows = [...onBar].map(([tendy, one]) =>
      one.isHere ? rowOf(tendy, one) : pastRowOf(tendy, one),
    );
    await bar?.show(rows).catch(() => bar?.close());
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

  const lapsesFrom = (tendy: TendyId): unknown =>
    world.clock.setTimeout(() => {
      const one = hereNow(tendy);
      if (one === null) return;
      if ((running.get(tendy) ?? 0) === 0) void leave(tendy);
      else onBar.set(tendy, { ...one, timer: lapsesFrom(tendy) });
    }, LAPSE_MS);

  // The bar names only Tendies it showed. A press counts even when its row has just left.
  const stop = (tendy: TendyId): void => {
    stopped.stop(tendy, nowAt(world.clock));
    const inside = [...standsIn].flatMap(([one, heard]) =>
      heard.some((garden) => garden.tendy === tendy) ? [one] : [],
    );
    for (const one of new Set([tendy, ...inside])) {
      stopOf(one).abort(new Error(STOPPED));
      void hide(one);
    }
  };

  const closeAll = async (): Promise<void> => {
    const [was, up] = [driver, bar];
    driver = null;
    bar = null;
    await Promise.all([was?.close(), up?.close()]);
  };

  /** Opens the bar and the driver, or says why they are not up. */
  const opened = async (): Promise<string | null> => {
    if (helper === null) return NEEDS_MAC;
    const [up, missing] = await Promise.all([
      bar === null || bar.ended() ? openBar(world, helper, stop) : bar,
      driver === null || driver.ended() ? missingGrants(world, helper) : null,
    ]);
    if (typeof up !== "string") bar = up;
    // It says what the person can do, and a bar that did not come up often lacks the same.
    if (missing !== null) return missing;
    if (typeof up === "string") return up;
    if (driver === null || driver.ended()) {
      const made = await openDriver(
        world,
        helper.replace(/[^/]+$/, "cua-driver"),
        up.system.driver,
        () => void bar?.ask({ action: "release" }),
      );
      if (typeof made === "string") return made;
      driver = made;
      // It numbers its looks from the start again.
      looks.clear();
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

  const notStopped = async (who: Who): Promise<void> => {
    standsIn.set(who.tendy, who.heard);
    const by = await stopped.holds(who.heard);
    if (by !== null)
      throw held("denied", by === "stopped" ? STOPPED : STOPS_UNREAD);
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

  const uses = (who: Who, mode: Mode | null): void => {
    const kept = onBar.get(who.tendy);
    const was = hereNow(who.tendy);
    world.clock.clearTimeout(kept?.timer);
    const now = world.clock.now();
    onBar.set(who.tendy, {
      name: who.name,
      face: who.face,
      isHere: true,
      mode: modeAfter(was?.mode, mode),
      worked: mode?.kind === "behind" ? mode.in : (was?.worked ?? null),
      windows: new Set([
        ...(was?.windows ?? []),
        ...(mode?.kind === "behind" && mode.window !== null
          ? [mode.window]
          : []),
      ]),
      bar,
      since: kept !== undefined && kept.bar === bar ? kept.since : now,
      lastAct: now,
      timer: lapsesFrom(who.tendy),
    });
  };

  const enter = (who: Who, mode: Mode | null): Promise<void> =>
    inTurn(async () => {
      const taken = takenFrom(who.tendy, mode);
      if (taken !== null) throw held("unreachable", taken);
      await notStopped(who);
      const closed = await opened();
      if (closed !== null) throw held("unreachable", closed);
      await notStopped(who);
      uses(who, mode);
      world.clock.clearTimeout(idle);
      idle = world.clock.setTimeout(() => void inTurn(closeAll), IDLE_MS);
      await redraw();
      if (bar === null || bar.ended()) throw held("unreachable", BAR_GONE);
    });

  /** Where in the window an action goes, from the Tendy's own look at it: one point, or both ends of a drag. */
  const insideOf = (
    session: string,
    { window_id: window, element_token: element, ...input }: Fields,
  ): readonly Spot[] => {
    const seen = looks.get(session as TendyId)?.get(window as number);
    const spots = [
      { x: input.x, y: input.y },
      { x: input.from_x, y: input.from_y },
      { x: input.to_x, y: input.to_y },
    ].flatMap((spot) => numbersIn(spot, ["x", "y"]) ?? []);
    const aims = typeof element === "string" ? [element] : spots;
    // In front a row can be in a menu that hangs over the window's edge.
    const isFront = input.delivery_mode === "foreground";
    return aims.flatMap(
      (aim) => (isFront ? seen?.fromCorner(aim) : seen?.pointsAt(aim)[0]) ?? [],
    );
  };

  const call = async (
    { tend, who, signal }: Doing,
    session: string,
    tool: string,
    input: Fields,
    app: AppHere | null,
  ): Promise<Told> => {
    // The last thing before it is sent: the person must be able to see and stop it.
    const ending = AbortSignal.any([tend.signal, signal]);
    ending.throwIfAborted();
    if (bar === null || bar.ended() || driver === null)
      throw held("unreachable", BAR_GONE);
    if (driver.ended()) throw held("unreachable", DRIVER_ANEW);
    const { system } = bar;
    const own =
      app === null
        ? null
        : system.first(tool, input, insideOf(session, input), app);
    const said = own === null ? null : await bar.ask(own);
    if (own !== null) {
      const told = system.heard(said);
      if (told !== null) return told;
      ending.throwIfAborted();
    }
    const told = await driver.call(
      tool,
      { ...system.taken(input, said), session },
      ending,
      stopOf(who.tendy).signal,
    );
    ending.throwIfAborted();
    return system.shown({ tool, input }, app, told, bar.ask);
  };

  // One at a time, so that two Tendies who need the same app raise one card.
  let asking: Promise<unknown> = Promise.resolve();
  const judged = async (
    { tend, who, mayRaise }: Doing,
    app: AppHere,
  ): Promise<void> => {
    const never = neverUsed(app);
    if (never !== null) throw never;
    if ((await answerFor(tend, who.tendy, app)) === "allowed") return;
    const asked = asking.then(() =>
      askFor(tend, who, app, mayRaise, bar!.system),
    );
    asking = asked.catch(() => null);
    throw new Held(await asked);
  };

  /** Asks the driver, which also reads windows on other spaces, when the Mac could not tell. */
  const hasNoPanel = async (doing: Doing, target: Window): Promise<void> => {
    const marks = bar?.system.panelMarks ?? null;
    if (marks === null) throw held("unreachable", PANEL_UNTOLD);
    const told = await call(
      doing,
      `${doing.who.tendy}-panel`,
      "get_window_state",
      {
        pid: target.pid,
        window_id: target.window,
        query: marks,
        include_screenshot: false,
        tree_format: "both",
      },
      null,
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

  const stands = async (
    doing: Doing,
    target: Window,
    more: Fields,
  ): Promise<Standing> => {
    const said = await bar?.ask({
      action: "window",
      window: target.window,
      exclude: leftOutOn(doing.tend),
      ...more,
    });
    const now = standingIn(said ?? null);
    if (now === null) throw held("unreachable", UNREAD_APPS);
    if (now.pid !== target.pid) throw held("gone", NO_WINDOW);
    await judged(doing, now.app);
    // Its files are no part of the app, whoever's program draws it.
    if (now.panel === "up") throw held("denied", PANEL);
    if (now.panel === "unsure") await hasNoPanel(doing, target);
    // It may have been stopped, or have given the Mac back, while the Mac answered.
    doing.signal.throwIfAborted();
    return now;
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
    const told = await call(doing, session, tool, input, app);
    return {
      told,
      closed:
        leftOutOn(tend).join() !== left ||
        (await answerFor(tend, who.tendy, app)) !== "allowed",
    };
  };

  /** What is read is dropped when the person closed the app to this Tendy meanwhile. */
  const reads = async (
    doing: Doing,
    target: Window,
    /** Reads what an action did, in a session of its own. */
    isAfter: boolean,
    tool: string,
    input: Fields,
  ): Promise<Told> =>
    inDriversTurn(doing, async () => {
      const { app } = await stands(doing, target, {});
      const { tendy } = doing.who;
      const began = world.clock.now();
      let isQuick = false;
      const { told, closed } = await watched(
        doing,
        app,
        isAfter ? `${tendy}-after` : tendy,
        tool,
        { pid: target.pid, ...input },
      )
        .then((read) => {
          isQuick =
            read.told.kind === "told" && world.clock.now() - began < SLOW_MS;
          return read;
        })
        .finally(() => {
          if (tool !== "get_window_state") return;
          if (isQuick) slow.delete(target.window);
          // The first look at an app is slow by itself, so none sets this.
          else if (isAfter) slow.add(target.window);
        });
      if (closed) throw held("denied", READ_DROPPED);
      if (told.kind === "refused") return told;
      // One may have come up between the check and the reading.
      if (hasPanel(told.facts)) throw held("denied", PANEL);
      await stands(doing, target, {});
      return told;
    });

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

  /** What was seen is forgotten when the driver starts anew, since it gives the same numbers again. */
  const stillSeen = ({ who }: Doing, { window }: Window): void => {
    if (!looks.get(who.tendy)?.has(window))
      throw held("unreachable", DRIVER_ANEW);
  };

  /** Types a text piece by piece, each judged anew, so that it ends when the person stops it or closes the app. */
  const types = async (
    doing: Doing,
    target: Window,
    input: Fields,
  ): Promise<Told> => {
    const once = (piece: string, doing: Doing) =>
      inDriversTurn(doing, async () => {
        stillSeen(doing, target);
        const { secure, app } = await stands(doing, target, {});
        if (secure) throw held("denied", SECURE);
        return watched(doing, app, doing.who.tendy, "type_text", {
          pid: target.pid,
          window_id: target.window,
          ...input,
          text: piece,
        });
      });
    const pieces = piecesOf(String(input.text));
    if (pieces.length === 1) return unlessClosed(await once(pieces[0]!, doing));
    let isBegun = false;
    const send = async (piece: string): Promise<Sent> => {
      try {
        const { told, closed } = await once(piece, {
          ...doing,
          // No card asks for an app the person closed in the middle of a text.
          mayRaise: doing.mayRaise && !isBegun,
        });
        isBegun = true;
        if (closed)
          return {
            kind: "ended",
            why: `${CHANGED}, so you hear nothing more of it.`,
            piece: told.kind === "told" ? "sent" : "not known",
          };
        return told.kind === "refused" && told.why === LOST
          ? { kind: "ended", why: LOST, piece: "not known" }
          : { kind: "sent", told };
      } catch (error) {
        const refusal =
          error instanceof Held && error.answer.kind === "refused"
            ? error.answer.refusal.why
            : null;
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
    const typed = await typesLong(pieces, () => world.clock.now(), send);
    if (typed.kind === "ended") throw held("denied", typed.why);
    return typed.told;
  };

  /** Whose each window is, with those nobody but the person uses left out. */
  const known = async (
    doing: Doing,
    windows: readonly Window[],
  ): Promise<readonly Listed[]> => {
    if (windows.length === 0) return [];
    const said = await bar?.ask({
      action: "owners",
      windows: windows.map((one) => one.window),
      exclude: leftOutOn(doing.tend),
    });
    if (!Array.isArray(said?.owners)) throw held("unreachable", UNREAD_APPS);
    const owners = said.owners.filter(isRecord);
    const found = windows.map(async (one): Promise<readonly Listed[]> => {
      const owner = owners.find((other) => other.window === one.window);
      const app = appIn(owner?.app);
      if (
        app === null ||
        owner?.pid !== one.pid ||
        owner.panel !== false ||
        neverUsed(app) !== null
      )
        return [];
      return [
        {
          ...one,
          app: plain(app.name, 60),
          allowed:
            (await answerFor(doing.tend, doing.who.tendy, app)) === "allowed",
          signed: `${app.team} ${app.bundle}`,
        },
      ];
    });
    return (await Promise.all(found)).flat();
  };

  const windowsNow = async (
    doing: Doing,
    tool: string,
    input: Fields,
  ): Promise<readonly Listed[]> => {
    const told = await inDriversTurn(doing, () =>
      call(doing, doing.who.tendy, tool, input, null),
    );
    if (told.kind === "refused")
      throw held("unreachable", inOurWords(told.why));
    const all = await known(doing, windowsIn(told.facts));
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

  const listed = new Map<number, Window>();

  const after = (
    doing: Doing,
    target: Window,
    tool: string,
    input: Fields,
  ): Promise<Told> =>
    reads({ ...doing, mayRaise: false }, target, true, tool, input);

  return {
    listed: (window) => listed.get(window) ?? null,
    enter,
    windows: (doing) => windowsNow(doing, "list_windows", {}),
    clears: async (doing, target) => {
      await inDriversTurn(doing, () => stands(doing, target, {}));
    },
    look: (doing, target, input) =>
      reads(doing, target, false, "get_window_state", {
        window_id: target.window,
        ...input,
      }),
    act: (doing, target, tool, input, front) =>
      tool === "type_text"
        ? types(doing, target, input)
        : inDriversTurn(doing, async () => {
            const at = { pid: target.pid, window_id: target.window };
            stillSeen(doing, target);
            if (front !== null) {
              const points = front.points.map(({ x, y }) => ({ x, y }));
              let now = await stands(doing, target, { raise: true, points });
              if (now.pointer?.front === false) {
                // The driver knows more ways to raise a window, and takes a second over each.
                await call(doing, doing.who.tendy, "bring_to_front", at, null);
                now = await stands(doing, target, { points });
              }
              if (now.pointer === null) throw held("unreachable", UNREAD_APPS);
              if (!now.pointer.front) throw held("unreachable", NOT_IN_FRONT);
              if (!now.pointer.lands) throw held("denied", COVERED);
              return sent(doing, now.app, tool, {
                ...at,
                ...input,
                delivery_mode: "foreground",
              });
            }
            const now = await stands(doing, target, {});
            if (now.secure && TYPES.includes(tool))
              throw held("denied", SECURE);
            return sent(doing, now.app, tool, { ...at, ...input });
          }),
    after: (doing, target, input) =>
      after(doing, target, "get_window_state", {
        window_id: target.window,
        ...input,
      }),
    isSlow: (window) => slow.has(window),
    openedBy: async (doing, target) => {
      const opened = openedIn(
        await after(doing, target, "list_windows", {}),
      ).filter((one) => one.pid === target.pid && !listed.has(one.window));
      for (const one of opened) listed.set(one.window, one);
      return opened;
    },
    opens: async (doing, wanted) => {
      const said = await bar?.ask({
        action: "app",
        app: wanted,
        exclude: leftOutOn(doing.tend),
      });
      const app = appIn(said?.app);
      if (app === null || typeof said?.path !== "string")
        throw held("invalid", NO_APP);
      if (app.tend) throw held("denied", TENDS_OWN);
      await judged(doing, app);
      await enter(doing.who, {
        kind: "behind",
        in: plain(app.name, 60),
        window: null,
      });
      doing.signal.throwIfAborted();
      return windowsNow(doing, "launch_app", bar!.system.opens(said.path));
    },
    giveBack: (tendy) => {
      acts(tendy);
      return leave(tendy);
    },
    isFront: (tendy) => hereNow(tendy)?.mode.kind === "front",
    judgesLines: () => bar?.system.judgesLines === true,
    menus: async ({ pid }) => {
      const said = await bar?.ask({ action: "menus", pid });
      return Array.isArray(said?.titles) && said.titles.length > 0
        ? said.titles.map(String)
        : null;
    },
    seen: (tendy, window) => looks.get(tendy)?.get(window) ?? null,
    saw: (tendy, seen) => {
      const kept = looks.get(tendy) ?? new Map<number, Seen>();
      looks.set(tendy, kept.set(seen.window, seen));
    },
    readAfter: (tendy, seen, now) => {
      const kept = looks.get(tendy)?.get(seen.window);
      // What it may act on stays what its look showed.
      if (kept?.elements === seen.elements)
        looks.get(tendy)!.set(seen.window, { ...kept, ...now });
    },
    showActing: (tendy, act) => {
      if (hereNow(tendy)?.mode.kind === "front")
        bar?.act(act).catch(() => bar?.close());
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

/** The ordinary windows and dialogs an app shows now. */
const openedIn = (all: Told): readonly Window[] =>
  all.kind === "told" && Array.isArray(all.facts.windows)
    ? windowsIn({
        windows: all.facts.windows.filter(
          (one) =>
            isRecord(one) &&
            one.is_on_screen === true &&
            // Linux knows no layers.
            [0, 8].includes(Number(one.layer ?? 0)),
        ),
      })
    : [];
