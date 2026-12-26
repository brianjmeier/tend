import { isRecord, succeeded, type Json, type TendyId, type World } from "tend";
import { eachLine, saidIn } from "./driver";
import type { Spot } from "./seen";
import { desktopOf, systemOf, type System } from "./system";
import { tryAgain } from "./words";

const OPEN_MS = 10_000;

export type Mode =
  | { readonly kind: "looking"; readonly at: string }
  // With the window it acts in, which is then its own. Null while it only opens the app.
  | {
      readonly kind: "behind";
      readonly in: string;
      readonly window: number | null;
    }
  | { readonly kind: "front"; readonly why: string };

export type Use = {
  readonly name: string;
  readonly face: string;
  readonly mode: Mode;
  /** Where it comes out from to take over, and goes back to: where the overlay shows it. Null under the bar. */
  readonly stands: Spot | null;
  // The app it last acted in from behind, which a later look does not hide.
  readonly worked: string | null;
};

export type Said = { readonly [key: string]: unknown };

/** Each line the bar is sent says whether its windows are kept out of screen recordings and shares. One it is not told of shows in them. */
export type Bar = {
  /** The kind of desktop it stands on. */
  readonly system: System;
  show(rows: readonly Row[], outOfCaptures: boolean): Promise<void>;
  act(act: Act, outOfCaptures: boolean): Promise<void>;
  /** Asks the Mac one thing, read afresh once the rows shown so far are drawn. Null when it did not answer in time, or at all. */
  ask(question: { readonly [key: string]: Json }): Promise<Said | null>;
  readonly ended: () => boolean;
  close(): Promise<void>;
};

export type Row = {
  readonly tendy: TendyId;
  readonly words: string;
  readonly press: string;
  readonly front: boolean;
  readonly face: string;
  readonly stands: Spot | null;
};

/** What the Tendy on the desktop is seen doing, and where. With no place it stays where it is. */
export type Acting = {
  readonly does: "click" | "type" | "go";
  readonly at: Spot | null;
};

/** Once it is back where it came out from, it leaves. */
export type Act = Acting | { readonly does: "leave"; readonly at: null };

/** Tend's setting that keeps Home's Tendy, and the bar's windows with it, out of screen recordings and shares. Tend lists it only where macOS keeps such a window out. */
export const OUT_OF_CAPTURES = "overlay.outOfCaptures";

export const NEEDS_MAC =
  "Computer use needs the person's Mac running Tend for macOS.";

export const rowOf = (
  tendy: TendyId,
  { name, face, mode, stands }: Omit<Use, "worked">,
): Row => {
  if (mode.kind === "front")
    return {
      tendy,
      words: `${name} is using your computer: ${mode.why}`,
      press: "Take it back",
      front: true,
      face,
      stands,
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
    stands: null,
  };
};

/** What a Tendy that no longer uses the Mac did there. */
export const pastRowOf = (
  tendy: TendyId,
  { name, face, mode, worked }: Use,
): Row => {
  const did = (): string => {
    if (mode.kind === "front") return `used your computer: ${mode.why}`;
    if (worked !== null) return `worked in ${worked}`;
    return mode.kind === "looking"
      ? `looked at ${mode.at}`
      : `worked in ${mode.in}`;
  };
  return {
    tendy,
    words: `${name} ${did()}`,
    press: "Stop",
    front: false,
    face,
    stands: null,
  };
};

export const openBar = async (
  world: World,
  helper: string,
  stop: (tendy: TendyId) => void,
  ended: () => void,
): Promise<Bar | string> => {
  const started = await world.processes.pipe({
    program: helper,
    args: [],
    cwd: "/",
    env: desktopOf(world),
    stdin: new Uint8Array(),
  });
  if (started.kind !== "started") return NEEDS_MAC;
  const { piped } = started;
  let over = false;
  let asked = 0;
  const waiting = new Map<number, (said: Said | null) => void>();
  /** The questions that press a button of the person's mouse. */
  const pressing = new Set<number>();
  let stands: Said | null = null;
  const write = (value: object): Promise<void> =>
    piped.input.write(new TextEncoder().encode(`${JSON.stringify(value)}\n`));
  const close = async (): Promise<void> => {
    over = true;
    await piped.input.close().catch(() => piped.group.kill());
  };
  const ready = new Promise<boolean>((resolve) => {
    void eachLine(piped.output, (line) => {
      const said = saidIn(line);
      if (said.kind === "ready") {
        stands = said;
        resolve(true);
      }
      if (said.kind === "stop" && typeof said.tendy === "string")
        stop(said.tendy as TendyId);
      if (said.kind === "answer" && typeof said.ask === "number")
        waiting.get(said.ask)?.(isRecord(said.said) ? said.said : null);
    })
      .catch(() => piped.group.kill())
      .finally(() => {
        over = true;
        resolve(false);
        // It ended while it may have held the button, and no other program lets go of that.
        if (pressing.size > 0)
          void piped.group
            .wait()
            .then(() => asksOnce(world, helper, "release"));
        for (const settle of waiting.values()) settle(null);
        ended();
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
    return tryAgain(
      "Tend could not show the person that you are using their computer",
    );
  return {
    system: systemOf(world, stands),
    show: (rows, outOfCaptures) => write({ rows, outOfCaptures }),
    act: (act, outOfCaptures) => write({ act, outOfCaptures }),
    ask: (question) => {
      if (over) return Promise.resolve(null);
      asked += 1;
      const ask = asked;
      return new Promise((resolve) => {
        const settle = (said: Said | null): void => {
          waiting.delete(ask);
          pressing.delete(ask);
          world.clock.clearTimeout(tooLate);
          resolve(said);
        };
        // A Mac point check can wait up to ten seconds for a previous
        // renderer queue to drain before measuring the target afresh.
        const within =
          question.action === "window" && question.asks === true
            ? OPEN_MS + 10_000
            : OPEN_MS;
        const tooLate = world.clock.setTimeout(() => settle(null), within);
        waiting.set(ask, settle);
        if (question.action === "pointer") pressing.add(ask);
        write({ ask, ...question }).catch(() => settle(null));
      });
    },
    ended: () => over,
    close,
  };
};

const GRANTS_UNREAD = tryAgain("Tend could not tell what macOS allows it");

/** Starts the helper for one thing beside the bar. */
const asksOnce = async (
  world: World,
  helper: string,
  action: "grants" | "release",
) => {
  const late = new AbortController();
  const timer = world.clock.setTimeout(() => late.abort(), OPEN_MS);
  const output = await world.processes
    .run(
      {
        program: helper,
        args: [],
        cwd: "/",
        env: desktopOf(world),
        stdin: new TextEncoder().encode(JSON.stringify({ action })),
      },
      late.signal,
    )
    .catch(() => null);
  world.clock.clearTimeout(timer);
  return output;
};

/** What macOS has not allowed Tend and what the person does about it, in the helper's words, or null. */
export const missingGrants = async (
  world: World,
  helper: string,
): Promise<string | null> => {
  const output = await asksOnce(world, helper, "grants");
  if (output !== null && succeeded(output)) return null;
  return new TextDecoder().decode(output?.stderr).trim() || GRANTS_UNREAD;
};
