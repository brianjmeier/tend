import {
  isRecord,
  type Json,
  macHelperOf,
  nowAt,
  refused,
  succeeded,
  thrownWords,
  type Answer,
  type TendyId,
  type World,
} from "tend";
import { eachLine, openDriver, saidIn, type Driver } from "./driver";

export const LAPSE_MS = 60_000;
const OPEN_MS = 10_000;
export const IDLE_MS = 5 * 60_000;

export type Who = {
  readonly tendy: TendyId;
  readonly name: string;
  // When the person last wrote to this Tendy, or "" when they never did.
  readonly heardAt: string;
  // The colours it wears: its role's palette, or "home".
  readonly face: string;
};

type Mode =
  | { readonly kind: "looking"; readonly at: string }
  | { readonly kind: "behind"; readonly in: string }
  | { readonly kind: "front"; readonly why: string };

type Here = {
  readonly name: string;
  readonly face: string;
  readonly heardAt: string;
  readonly mode: Mode;
  // The windows it acts in. Nobody else acts in them while it is here.
  readonly windows: ReadonlySet<number>;
  readonly lapse: unknown;
};

type Bar = {
  show(rows: readonly Row[]): Promise<void>;
  act(act: Act): Promise<void>;
  readonly ended: () => boolean;
  close(): Promise<void>;
};

export type Row = {
  readonly tendy: TendyId;
  readonly words: string;
  readonly press: string;
  readonly front: boolean;
  readonly face: string;
};

/** A point on the person's screens, from the top left of the main one. */
export type Spot = { readonly x: number; readonly y: number };

/** What the Tendy on the desktop is seen doing, and where. With no place it stays where it is. */
export type Act = {
  readonly does: "click" | "type" | "go";
  readonly at: Spot | null;
};

type Frame = {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
};

/** Where things were in the window a Tendy last looked at. */
export type Seen = {
  readonly window: number;
  readonly elements: ReadonlyMap<string, Spot>;
  /** Whether that element, or what is at that point of the picture, is a password field. */
  isPassword(at: string | Spot): boolean;
  /** Whether a point of the picture is inside it. */
  holds(at: Spot): boolean;
  /** Whether the look left some of the window's rows out. */
  readonly isPartial: boolean;
  inPicture(at: Spot): Spot;
};

const GAVE_BACK =
  "You gave the person's computer back before this was sent, so it was not done.";

const NEEDS_MAC = "Computer use needs the person's Mac running Tend for macOS.";

export const STOPPED =
  "The person pressed Stop, so their computer is closed to you until they next write to you. Do not ask another Tendy to do it.";

export const rowOf = (
  tendy: TendyId,
  { name, face, mode }: Pick<Here, "name" | "face" | "mode">,
): Row => {
  if (mode.kind === "front")
    return {
      tendy,
      words: `${name} is using your computer: ${mode.why}`,
      press: "Take it back",
      front: true,
      face,
    };
  return {
    tendy,
    words:
      mode.kind === "looking"
        ? `${name} is looking at ${mode.at}`
        : `${name} is working in ${mode.in} in the background`,
    press: "Stop",
    front: false,
    face,
  };
};

const openBar = async (
  world: World,
  helper: string,
  stop: (tendy: string) => void,
): Promise<Bar | string> => {
  const started = await world.processes.pipe({
    program: helper,
    args: [],
    cwd: "/",
    env: [],
    stdin: new Uint8Array(),
  });
  if (started.kind !== "started") return NEEDS_MAC;
  const { piped } = started;
  let over = false;
  const write = (value: object): Promise<void> =>
    piped.input.write(new TextEncoder().encode(`${JSON.stringify(value)}\n`));
  const close = async (): Promise<void> => {
    over = true;
    await piped.input.close().catch(() => piped.group.kill());
  };
  const ready = new Promise<boolean>((resolve) => {
    void eachLine(piped.output, (line) => {
      const said = saidIn(line);
      if (said.kind === "ready") resolve(true);
      if (said.kind === "stop" && typeof said.tendy === "string")
        stop(said.tendy);
    })
      .catch(() => piped.group.kill())
      .finally(() => {
        over = true;
        resolve(false);
      });
  });
  await write({ action: "bar" }).catch(close);
  const late = world.clock.setTimeout(() => {
    void close();
    void piped.group.kill();
  }, OPEN_MS);
  const isReady = await ready;
  world.clock.clearTimeout(late);
  if (!isReady)
    return "Tend could not show the person that you are using their computer, so nothing was done.";
  return {
    show: (rows) => write({ rows }),
    act: (act) => write({ act }),
    ended: () => over,
    close,
  };
};

/** Asks the helper one thing. Null when it did not answer in time, or at all. */
const helperSays = async (
  world: World,
  asked: { readonly [key: string]: Json },
): Promise<{ readonly [key: string]: unknown } | null> => {
  const program = macHelperOf(world.program);
  if (program === null) return null;
  const late = new AbortController();
  const timer = world.clock.setTimeout(() => late.abort(), OPEN_MS);
  const output = await world.processes
    .run(
      {
        program,
        args: [],
        cwd: "/",
        env: [],
        stdin: new TextEncoder().encode(JSON.stringify(asked)),
      },
      late.signal,
    )
    .catch(() => null);
  world.clock.clearTimeout(timer);
  return output !== null && succeeded(output)
    ? saidIn(new TextDecoder().decode(output.stdout))
    : null;
};

const missingGrants = async (world: World): Promise<string | null> => {
  const allowed =
    (await helperSays(world, { action: "allow", senses: ["seeing"] })) ?? {};
  const missing = [
    ...(allowed.screen === true ? [] : ["Screen & System Audio Recording"]),
    ...(allowed.accessibility === true ? [] : ["Accessibility"]),
  ];
  return missing.length === 0
    ? null
    : `macOS has not allowed Tend ${missing.join(" and ")}. Only the person can: in System Settings, under Privacy & Security, they turn on Tend for ${missing.length === 1 ? "it" : "each"}. If Tend is already on there, they remove it with the minus button and add it again. Then try again.`;
};

/** Which processes are in an app the person leaves out, and whether the app to open is one. */
const leftOutBy = async (
  world: World,
  exclude: readonly string[],
  pids: readonly number[],
  app: string | null,
): Promise<
  { readonly pids: readonly number[]; readonly app: boolean } | string
> => {
  if (exclude.length === 0) return { pids: [], app: false };
  const said = await helperSays(world, {
    action: "hidden",
    exclude,
    pids,
    app,
  });
  return said !== null &&
    Array.isArray(said.pids) &&
    said.pids.every((one) => typeof one === "number") &&
    typeof said.app === "boolean"
    ? { pids: said.pids, app: said.app }
    : "The Mac could not tell which apps the person leaves out, so nothing was done. Try again.";
};

const FIELDS = ["password", "other", "nothing", "unknown"] as const;
type Field = (typeof FIELDS)[number];

/** What would get the keys now, in that app and at that point. */
export type Keyboard = {
  readonly focused: Field;
  readonly at: Field | null;
  /** Whether a window of Tend's own could take keys sent to the front. */
  readonly tend: boolean;
};

const fieldOf = (value: unknown): Field =>
  FIELDS.find((one) => one === value) ?? "unknown";

const keyboardOf = async (
  world: World,
  pid: number,
  at: Spot | null,
): Promise<Keyboard> => {
  const said = await helperSays(world, {
    action: "keyboard",
    pids: [pid],
    ...(at === null ? {} : { at: { x: at.x, y: at.y } }),
  });
  return {
    focused: fieldOf(said?.focused),
    at: at === null ? null : fieldOf(said?.at),
    tend: said?.tend !== false,
  };
};

export type Mac = {
  readonly ownApp: string | null;
  /** The windows a Tendy was last shown, by number. */
  readonly listed: Map<number, Window>;
  leftOut(
    exclude: readonly string[],
    pids: readonly number[],
    app: string | null,
  ): ReturnType<typeof leftOutBy>;
  /** The driver, once the person can see who is using their computer. Acting in a window claims it. */
  enter(who: Who, mode: Mode, claims: Window | null): Promise<Driver | string>;
  takeOver(who: Who, why: string): Promise<string | null>;
  giveBack(tendy: TendyId): Promise<void>;
  isFront(tendy: TendyId): boolean;
  keyboard(pid: number, at: Spot | null): Promise<Keyboard>;
  /** What each Tendy last saw in each window. */
  seen(tendy: TendyId, window: number): Seen | null;
  saw(tendy: TendyId, seen: Seen): void;
  /** Shows the Tendy that has the computer acting, without waiting for it. */
  showActing(tendy: TendyId, act: Act): void;
  /** Runs one call of a Tendy, told to end when the person stops it or it gives the computer back. */
  during(
    tendy: TendyId,
    act: (ended: AbortSignal) => Promise<Answer>,
  ): Promise<Answer>;
};

const APP = /\/([^/]+)\.app\/Contents\//;

const macOn = (world: World): Mac => {
  const helper = macHelperOf(world.program);
  const here = new Map<TendyId, Here>();
  const looks = new Map<TendyId, Map<number, Seen>>();
  const running = new Map<TendyId, number>();
  const stops = new Map<TendyId, AbortController>();
  const stoppedAfter = new Map<TendyId, string>();
  let driver: Driver | null = null;
  let bar: Bar | null = null;
  let opening: Promise<unknown> = Promise.resolve();
  let idle: unknown = null;

  const redraw = async (): Promise<void> => {
    const rows = [...here].map(([tendy, one]) => rowOf(tendy, one));
    await bar?.show(rows).catch(() => bar?.close());
  };

  const stopOf = (tendy: TendyId): AbortController => {
    const kept = stops.get(tendy);
    if (kept !== undefined && !kept.signal.aborted) return kept;
    const made = new AbortController();
    stops.set(tendy, made);
    return made;
  };

  const leave = async (tendy: TendyId): Promise<void> => {
    world.clock.clearTimeout(here.get(tendy)?.lapse);
    // Nothing more is sent once the bar no longer says who acts.
    stopOf(tendy).abort(new Error(GAVE_BACK));
    if (here.delete(tendy)) await redraw();
  };

  const lapsesFrom = (tendy: TendyId): unknown =>
    world.clock.setTimeout(() => {
      const one = here.get(tendy);
      if (one === undefined) return;
      if ((running.get(tendy) ?? 0) === 0) void leave(tendy);
      else here.set(tendy, { ...one, lapse: lapsesFrom(tendy) });
    }, LAPSE_MS);

  const stop = (named: string): void => {
    const tendy = [...here.keys()].find((one) => one === named);
    if (tendy === undefined) return;
    const { heardAt } = here.get(tendy)!;
    const now = nowAt(world.clock);
    // Words already sent, but not yet seen here, must not lift it.
    stoppedAfter.set(tendy, heardAt > now ? heardAt : now);
    stopOf(tendy).abort(new Error(STOPPED));
    void leave(tendy);
  };

  const closeAll = async (): Promise<void> => {
    const [was, shown] = [driver, bar];
    driver = null;
    bar = null;
    await Promise.all([was?.close(), shown?.close()]);
  };

  const opened = async (): Promise<Driver | string> => {
    if (helper === null) return NEEDS_MAC;
    if (bar === null || bar.ended()) {
      const made = await openBar(world, helper, stop);
      if (typeof made === "string") return made;
      bar = made;
    }
    if (driver === null || driver.ended()) {
      const missing = await missingGrants(world);
      if (missing !== null) return missing;
      const made = await openDriver(
        world,
        helper.replace(/[^/]+$/, "cua-driver"),
      );
      if (typeof made === "string") return made;
      driver = made;
    }
    return driver;
  };

  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const worked = opening.then(work);
    opening = worked.catch(() => null);
    return worked;
  };

  const enter = (
    who: Who,
    mode: Mode,
    claims: Window | null,
  ): Promise<Driver | string> =>
    inTurn(async () => {
      const holder = [...here].find(
        ([tendy, one]) => tendy !== who.tendy && one.mode.kind === "front",
      );
      if (mode.kind === "front" && holder !== undefined)
        return `${holder[1].name} has the person's computer now. Work in the background, or try again when it is done.`;
      const user = [...here].find(
        ([tendy, one]) =>
          tendy !== who.tendy &&
          claims !== null &&
          one.windows.has(claims.window),
      );
      if (user !== undefined)
        return `${user[1].name} is using that ${claims?.app} window. You can look at it, but act in another window, or try again when it is done.`;
      const isStopped = () =>
        who.heardAt <= (stoppedAfter.get(who.tendy) ?? "");
      if (stoppedAfter.has(who.tendy) && isStopped()) return STOPPED;
      const ready = await opened();
      if (typeof ready === "string") return ready;
      if (stoppedAfter.has(who.tendy) && isStopped()) return STOPPED;
      stoppedAfter.delete(who.tendy);
      const was = here.get(who.tendy);
      world.clock.clearTimeout(was?.lapse);
      here.set(who.tendy, {
        name: who.name,
        face: who.face,
        heardAt: who.heardAt,
        mode:
          was?.mode.kind === "front" && mode.kind !== "front" ? was.mode : mode,
        windows: new Set([
          ...(was?.windows ?? []),
          ...(claims === null ? [] : [claims.window]),
        ]),
        lapse: lapsesFrom(who.tendy),
      });
      world.clock.clearTimeout(idle);
      idle = world.clock.setTimeout(() => void inTurn(closeAll), IDLE_MS);
      await redraw();
      return bar === null || bar.ended()
        ? "The bar that shows the person who is using their computer closed, so nothing was done. Try again."
        : ready;
    });

  return {
    ownApp: APP.exec(world.program)?.[1] ?? null,
    listed: new Map(),
    leftOut: (exclude, pids, app) => leftOutBy(world, exclude, pids, app),
    enter,
    takeOver: async (who, why) => {
      const ready = await enter(who, { kind: "front", why }, null);
      return typeof ready === "string" ? ready : null;
    },
    giveBack: leave,
    isFront: (tendy) => here.get(tendy)?.mode.kind === "front",
    keyboard: (pid, at) => keyboardOf(world, pid, at),
    seen: (tendy, window) => looks.get(tendy)?.get(window) ?? null,
    saw: (tendy, seen) => {
      const kept = looks.get(tendy) ?? new Map<number, Seen>();
      looks.set(tendy, kept.set(seen.window, seen));
    },
    showActing: (tendy, act) => {
      if (here.get(tendy)?.mode.kind === "front")
        bar?.act(act).catch(() => bar?.close());
    },
    during: async (tendy, act) => {
      const { signal } = stopOf(tendy);
      running.set(tendy, (running.get(tendy) ?? 0) + 1);
      try {
        return await act(signal);
      } catch (error) {
        if (!signal.aborted) throw error;
        return refused("denied", thrownWords(signal.reason));
      } finally {
        running.set(tendy, running.get(tendy)! - 1);
      }
    },
  };
};

const macs = new WeakMap<World, Mac>();

export const macOf = (world: World): Mac => {
  const kept = macs.get(world);
  if (kept !== undefined) return kept;
  const made = macOn(world);
  macs.set(world, made);
  return made;
};

const numbersIn = <Key extends string>(
  value: unknown,
  keys: readonly Key[],
): { readonly [key in Key]: number } | null =>
  isRecord(value) && keys.every((key) => Number.isFinite(value[key]))
    ? (value as { readonly [key in Key]: number })
    : null;

/** What a look tells about where things are on the person's screens. */
export const seenIn = (
  window: number,
  facts: { readonly [key: string]: unknown },
  isPartial: boolean,
): Seen | null => {
  const bounds = numbersIn(facts.window_bounds, ["x", "y", "width", "height"]);
  const picture = numbersIn(facts, ["screenshot_width", "screenshot_height"]);
  if (bounds === null) return null;
  const elements = new Map<string, Spot>();
  const secure = new Map<string, Frame>();
  if (Array.isArray(facts.elements))
    for (const one of facts.elements) {
      const frame = isRecord(one)
        ? numbersIn(one.frame, ["x", "y", "w", "h"])
        : null;
      if (frame === null || typeof one.element_token !== "string") continue;
      elements.set(one.element_token, {
        x: frame.x + frame.w / 2,
        y: frame.y + frame.h / 2,
      });
      if ([one.role, one.subrole].includes("AXSecureTextField"))
        secure.set(one.element_token, frame);
    }
  const inPicture = ({ x, y }: Spot): Spot => ({
    x: bounds.x + (x * bounds.width) / (picture?.screenshot_width ?? 1),
    y: bounds.y + (y * bounds.height) / (picture?.screenshot_height ?? 1),
  });
  return {
    window,
    elements,
    inPicture,
    isPartial,
    holds: ({ x, y }) =>
      picture !== null &&
      x >= 0 &&
      y >= 0 &&
      x < picture.screenshot_width &&
      y < picture.screenshot_height,
    isPassword: (at) => {
      if (typeof at === "string") return secure.has(at);
      const { x, y } = inPicture(at);
      return [...secure.values()].some(
        (one) =>
          x >= one.x && x <= one.x + one.w && y >= one.y && y <= one.y + one.h,
      );
    },
  };
};

export const windowsIn = (facts: {
  readonly [key: string]: unknown;
}): readonly Window[] =>
  Array.isArray(facts.windows)
    ? facts.windows.flatMap((one) =>
        isRecord(one) &&
        typeof one.window_id === "number" &&
        typeof one.pid === "number" &&
        typeof one.app_name === "string"
          ? [
              {
                window: one.window_id,
                pid: one.pid,
                app: one.app_name,
                title: typeof one.title === "string" ? one.title : "",
              },
            ]
          : [],
      )
    : [];

/** What catches the pointer at a point: the window in front there, or null when that cannot be told. */
export const frontAt = (
  facts: { readonly [key: string]: unknown },
  { x, y }: Spot,
): number | null => {
  if (!Array.isArray(facts.windows)) return null;
  let front: { readonly window: number; readonly z: number } | null = null;
  for (const one of facts.windows) {
    if (!isRecord(one) || one.is_on_screen !== true) continue;
    const at = numbersIn(one.bounds, ["x", "y", "width", "height"]);
    const row = numbersIn(one, ["window_id", "z_index"]);
    if (at === null || row === null) return null;
    const isThere =
      x >= at.x && x <= at.x + at.width && y >= at.y && y <= at.y + at.height;
    if (isThere && (front === null || row.z_index > front.z))
      front = { window: row.window_id, z: row.z_index };
  }
  return front?.window ?? null;
};

export type Window = {
  readonly window: number;
  readonly pid: number;
  readonly app: string;
  readonly title: string;
};
