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
  // The app it last acted in from behind, which a later look does not hide.
  readonly worked: string | null;
};

export type Said = { readonly [key: string]: unknown };

export type Bar = {
  /** The kind of desktop it stands on. */
  readonly system: System;
  show(rows: readonly Row[]): Promise<void>;
  act(act: Act): Promise<void>;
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
};

/** What the Tendy on the desktop is seen doing, and where. With no place it stays where it is. */
export type Act = {
  readonly does: "click" | "type" | "go";
  readonly at: Spot | null;
};

export const NEEDS_MAC =
  "Computer use needs the person's Mac running Tend for macOS.";

export const rowOf = (
  tendy: TendyId,
  { name, face, mode }: Omit<Use, "worked">,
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
  };
};

export const openBar = async (
  world: World,
  helper: string,
  stop: (tendy: TendyId) => void,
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
  let desktop: unknown = null;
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
        desktop = said.desktop;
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
    system: systemOf(world, desktop),
    show: (rows) => write({ rows }),
    act: (act) => write({ act }),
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
        const tooLate = world.clock.setTimeout(() => settle(null), OPEN_MS);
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
