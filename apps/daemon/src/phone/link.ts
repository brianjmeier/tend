import {
  ROUTE_PIPE_BACKLOG_BOUND,
  ROUTE_PIPE_BACKLOG_CODE,
  ROUTE_PIPES_FULL_CODE,
  ROUTE_PIPES_PER_ROUTE,
  ROUTE_REFUSED_CODE,
  ROUTE_REPLACED_CODE,
  ROUTE_UNADMITTED_PIPES,
  ackBatcher,
  decodeChunk,
  encodeChunk,
  encodeRouteControl,
  parseRouteControl,
  routePath,
  signClaim,
  type RouteControl,
} from "../../../../packages/protocol/src/relay";
import {
  thrownWords,
  type Clock,
  type Cryptography,
  type KeyPair,
  type Line,
  type Lines,
} from "../../../../packages/world/src/index";
import type { Report } from "../scope/task";
import { TOLD, type ToldCode, type ToldRelay } from "./told";

export const LINK_LADDER_MS = [
  1_000, 2_000, 4_000, 8_000, 16_000, 30_000,
] as const;
export const LINK_PING_MS = 25_000;
export const LINK_HELLO_MS = 20_000;
export const LINK_DIAL_MS = 10_000;
export const LINK_WORDS_KEPT = 300;

const STOPPING_CODE = 1001;
const SILENT_CODE = 4408;
const BROKEN_CODE = 4400;

export type LinkState =
  | {
      readonly kind: "dialling";
      readonly attempt: number;
      readonly why: string | null;
    }
  | { readonly kind: "refused"; readonly why: string }
  | { readonly kind: "up"; readonly pipes: string }
  | { readonly kind: "taken" }
  | { readonly kind: "stopped" };

export type PipeCarrier = {
  send(sealed: Uint8Array): Promise<boolean>;
  read(bytes: number): void;
  admit(): void;
  close(code: ToldCode, reason: ToldRelay): void;
};

export type PipeDoor = {
  heard(bytes: Uint8Array): void;
  ended(): void;
};

export type LinkOptions = {
  readonly relay: string;
  readonly key: KeyPair;
  readonly route: string;
  readonly lines: Lines;
  readonly clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">;
  readonly crypto: Cryptography;
  readonly door: (carrier: PipeCarrier) => PipeDoor;
  readonly changed: () => void;
  readonly report: Report;
};

export type RelayLink = {
  state(): LinkState;
  pipes(): number;
  retry(): void;
  stop(): void;
};

type Pipe = {
  door: PipeDoor;
  toPhone: number;
  fromPhone: number;
  admitted: boolean;
  ended: boolean;
  readonly waiting: Array<() => void>;
};

type DaemonSays = Extract<
  RouteControl,
  { readonly t: "claim" | "ping" | "pipe-admitted" | "pipe-ack" }
>;

type Current = {
  readonly line: Line;
  readonly pipes: Map<number, Pipe>;
  greeted: boolean;
  claimed: boolean;
};

export const keptWords = (words: string): string =>
  words.length > LINK_WORDS_KEPT
    ? `${words.slice(0, LINK_WORDS_KEPT)}…`
    : words;

const UNOPENED: PipeDoor = { heard: () => {}, ended: () => {} };

const dialAddressOf = (relay: string, route: string): string => {
  const url = new URL(relay);
  return `${url.protocol === "https:" ? "wss:" : "ws:"}//${url.host}${routePath(route, "endpoint")}`;
};

export const relayLink = (options: LinkOptions): RelayLink => {
  const { clock } = options;
  let state: LinkState = { kind: "dialling", attempt: 1, why: null };
  let failures = 0;
  let stopped = false;
  let current: Current | null = null;
  let redial: unknown = null;
  let hello: unknown = null;
  let ticking: unknown = null;
  let pinged: number | null = null;
  let nonce = 0;
  let attempt = 0;

  const become = (next: LinkState): void => {
    state = next;
    options.changed();
  };

  const clear = (handle: unknown): null => {
    if (handle !== null) clock.clearTimeout(handle);
    return null;
  };

  const endPipe = (pipe: Pipe): void => {
    if (pipe.ended) return;
    pipe.ended = true;
    pipe.waiting.splice(0).forEach((wake) => wake());
    pipe.door.ended();
  };

  const retire = (): void => {
    hello = clear(hello);
    ticking = clear(ticking);
    pinged = null;
    const was = current;
    current = null;
    if (was === null) return;
    const pipes = [...was.pipes.values()];
    was.pipes.clear();
    pipes.forEach(endPipe);
  };

  const scheduleRedial = (): void => {
    if (stopped || redial !== null) return;
    const wait = LINK_LADDER_MS[Math.min(failures, LINK_LADDER_MS.length - 1)]!;
    failures += 1;
    redial = clock.setTimeout(() => {
      redial = null;
      start();
    }, wait);
  };

  const lose = (why: string): void => {
    retire();
    if (stopped || state.kind === "taken") return;
    if (state.kind !== "refused")
      become({ kind: "dialling", attempt: failures + 1, why: keptWords(why) });
    scheduleRedial();
  };

  const tell = (line: Line, control: DaemonSays): boolean =>
    line.send(encodeRouteControl(control));

  const refusePipe = (
    line: Line,
    id: number,
    code: ToldCode,
    reason: ToldRelay,
  ): void => {
    line.send(encodeRouteControl({ t: "pipe-close", id, code, reason }));
  };

  const hangUp = (line: Line, code: ToldCode, reason: ToldRelay): void =>
    line.close(code, reason);

  const closePipe = (
    here: Current,
    id: number,
    pipe: Pipe,
    code: ToldCode,
    reason: ToldRelay,
  ): void => {
    if (pipe.ended || here.pipes.get(id) !== pipe) return;
    here.pipes.delete(id);
    refusePipe(here.line, id, code, reason);
    endPipe(pipe);
  };

  const pipeCarrier = (here: Current, id: number, pipe: Pipe): PipeCarrier => {
    const { line } = here;
    const acknowledged = ackBatcher((bytes) => {
      if (!pipe.ended) tell(line, { t: "pipe-ack", id, bytes });
    });
    const roomFor = (bytes: number): Promise<boolean> =>
      new Promise((resolve) => {
        const check = (): void => {
          if (pipe.ended) resolve(false);
          else if (pipe.toPhone + bytes <= ROUTE_PIPE_BACKLOG_BOUND)
            resolve(true);
          else pipe.waiting.push(check);
        };
        check();
      });
    return {
      send: async (sealed) => {
        if (!(await roomFor(sealed.length))) return false;
        pipe.toPhone += sealed.length;
        return line.send(encodeChunk(id, sealed));
      },
      read: (bytes) => {
        pipe.fromPhone = Math.max(0, pipe.fromPhone - bytes);
        acknowledged(bytes);
      },
      admit: () => {
        if (pipe.ended) return;
        pipe.admitted = true;
        tell(line, { t: "pipe-admitted", id });
      },
      close: (code, reason) => closePipe(here, id, pipe, code, reason),
    };
  };

  const roomForPipe = (pipes: Map<number, Pipe>): boolean =>
    pipes.size < ROUTE_PIPES_PER_ROUTE &&
    [...pipes.values()].filter((pipe) => !pipe.admitted).length <
      ROUTE_UNADMITTED_PIPES;

  const openPipe = (here: Current, id: number): void => {
    const { line, pipes } = here;
    const was = pipes.get(id);
    if (was !== undefined) {
      pipes.delete(id);
      endPipe(was);
    }
    if (!here.greeted) {
      refusePipe(line, id, ROUTE_REFUSED_CODE, TOLD.unclaimed);
      return;
    }
    if (!roomForPipe(pipes)) {
      refusePipe(line, id, ROUTE_PIPES_FULL_CODE, TOLD.pipesFull);
      return;
    }
    const pipe: Pipe = {
      door: UNOPENED,
      toPhone: 0,
      fromPhone: 0,
      admitted: false,
      ended: false,
      waiting: [],
    };
    pipes.set(id, pipe);
    pipe.door = options.door(pipeCarrier(here, id, pipe));
  };

  const tick = (line: Line): void => {
    ticking = clock.setTimeout(() => {
      ticking = null;
      if (current?.line !== line) return;
      failures = 0;
      if (pinged !== null) {
        hangUp(line, SILENT_CODE, TOLD.relaySilent);
        lose(TOLD.relaySilent);
        return;
      }
      nonce += 1;
      pinged = nonce;
      tell(line, { t: "ping", nonce });
      tick(line);
    }, LINK_PING_MS);
  };

  const claim = (line: Line, relayNonce: string): void => {
    signClaim(
      options.crypto,
      options.key,
      new URL(options.relay).host,
      relayNonce,
      options.route,
    ).then(
      (signed) => {
        tell(line, signed);
      },
      (error: unknown) => {
        options.report("signing the claim of the phone's route", error);
        hangUp(line, STOPPING_CODE, TOLD.claimUnsigned);
      },
    );
  };

  const heardText = (here: Current, message: string): void => {
    const { line, pipes } = here;
    const control = parseRouteControl(message);
    if (control === null) return;
    if (control.t === "challenge" && here.claimed) {
      hangUp(line, BROKEN_CODE, TOLD.challengedTwice);
      lose(TOLD.challengedTwice);
    } else if (control.t === "challenge") {
      here.claimed = true;
      claim(line, control.nonce);
    } else if (control.t === "hello") {
      hello = clear(hello);
      here.greeted = true;
      become({ kind: "up", pipes: `${control.origin}${control.base}` });
      tick(line);
    } else if (control.t === "pong" && control.nonce === pinged) pinged = null;
    else if (control.t === "pipe-open") openPipe(here, control.id);
    else if (control.t === "pipe-close") {
      const pipe = pipes.get(control.id);
      pipes.delete(control.id);
      if (pipe !== undefined) endPipe(pipe);
    } else if (control.t === "pipe-ack") {
      const pipe = pipes.get(control.id);
      if (pipe === undefined) return;
      pipe.toPhone = Math.max(0, pipe.toPhone - control.bytes);
      pipe.waiting.splice(0).forEach((wake) => wake());
    } else if (control.t === "refused")
      become({ kind: "refused", why: keptWords(control.reason) });
  };

  const heardBytes = (here: Current, message: Uint8Array): void => {
    const chunk = decodeChunk(message);
    const pipe = chunk === null ? undefined : here.pipes.get(chunk.id);
    if (chunk === null || pipe === undefined) return;
    pipe.fromPhone += chunk.data.length;
    if (pipe.fromPhone > ROUTE_PIPE_BACKLOG_BOUND)
      closePipe(here, chunk.id, pipe, ROUTE_PIPE_BACKLOG_CODE, TOLD.unread);
    else pipe.door.heard(chunk.data);
  };

  const open = async (): Promise<void> => {
    if (stopped || current !== null) return;
    attempt += 1;
    const mine = attempt;
    const late = clock.setTimeout(() => {
      if (mine !== attempt || current !== null || stopped) return;
      attempt += 1;
      lose(`the relay did not answer within ${LINK_DIAL_MS / 1000} s`);
    }, LINK_DIAL_MS);
    let here: Current | null = null;
    const early: ((now: Current) => void)[] = [];
    const dialing = await options.lines.dial(
      dialAddressOf(options.relay, options.route),
      {
        text: (message) => {
          if (here === null) early.push((now) => heardText(now, message));
          else if (current === here) heardText(here, message);
        },
        bytes: (message) => {
          if (here === null) early.push((now) => heardBytes(now, message));
          else if (current === here) heardBytes(here, message);
        },
        closed: (code, reason) => {
          if (here === null || current !== here) return;
          if (code === ROUTE_REPLACED_CODE) {
            retire();
            become({ kind: "taken" });
            return;
          }
          lose(reason === "" ? `the relay closed the line (${code})` : reason);
        },
      },
    );
    clock.clearTimeout(late);
    if (dialing.kind === "unreachable") {
      if (mine === attempt) lose(dialing.why);
      return;
    }
    if (stopped) {
      hangUp(dialing.line, STOPPING_CODE, TOLD.phoneOff);
      return;
    }
    if (mine !== attempt || current !== null) {
      hangUp(dialing.line, STOPPING_CODE, TOLD.anotherLine);
      return;
    }
    const now: Current = {
      line: dialing.line,
      pipes: new Map<number, Pipe>(),
      greeted: false,
      claimed: false,
    };
    here = now;
    current = now;
    hello = clock.setTimeout(() => {
      hello = null;
      if (current !== now) return;
      hangUp(now.line, SILENT_CODE, TOLD.greetLate);
      lose(TOLD.greetLate);
    }, LINK_HELLO_MS);
    early.splice(0).forEach((hear) => hear(now));
  };

  const start = (): void => {
    void open().catch((error: unknown) => {
      options.report("dialling the relay", error);
      lose(thrownWords(error));
    });
  };

  start();

  return {
    state: () => state,
    pipes: () => current?.pipes.size ?? 0,
    retry: () => {
      if (stopped || current !== null) return;
      redial = clear(redial);
      failures = 0;
      become({ kind: "dialling", attempt: 1, why: null });
      start();
    },
    stop: () => {
      if (stopped) return;
      stopped = true;
      redial = clear(redial);
      const line = current?.line ?? null;
      retire();
      if (line !== null) hangUp(line, STOPPING_CODE, TOLD.phoneOff);
      become({ kind: "stopped" });
    },
  };
};
