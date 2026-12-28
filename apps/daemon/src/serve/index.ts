import {
  isRecord,
  decodeWith,
  HEALTH_PATH,
  liveAsk,
  PROCEDURES,
  terminalLease,
  type AnswerOf,
  type DaemonHealth,
  type Hand,
  type InputOf,
  type LiveAsk,
  type LiveLine,
  type Pressed,
  type ProcedureName,
  type TendyId,
  type TerminalLease,
  type TerminalRead,
} from "../../../../packages/protocol/src/index";
import {
  DATA_STREAM,
  PACKED_DATA_STREAM,
} from "../../../../packages/protocol/src/phone";
import { WIRE_MARK } from "../../../../packages/protocol/src/wire";
import type { Data } from "../../../../packages/view/src/index";
import type {
  Arrived,
  Clock,
  MachineId,
  Serve,
  Served,
} from "../../../../packages/world/src/index";
import type { Diagnostics } from "../diagnostics/index";
import type { ToolkitId } from "../../../../packages/tend/src/ids";
import type { StartingBoard } from "../../../../packages/tend/src/starts";
import type { Claim } from "../state/index";
import { isHoldPath } from "../update/index";
import type { LeaseDoor } from "../leasehold";
import { dataLines, type FirstLine } from "./data-lines";
import { mcpMessage, type McpDoor } from "./mcp";
import type { Pulse } from "./pulse";

export type RuntimeHand = Extract<Hand, { readonly kind: "tendy" | "tend" }>;

export type Made =
  | { readonly kind: "asked" }
  | { readonly kind: "pressed"; readonly pressed: Pressed }
  | {
      readonly kind: "helping";
      readonly toolkit: ToolkitId;
      readonly owner: TendyId;
    };

/** This machine's own socket, or the machine at the other end of a link. */
export type CameFrom = "here" | { readonly machine: MachineId };

export type Caller =
  | {
      readonly kind: "app";
      readonly made: Made;
      readonly claim: Claim | null;
      readonly from: CameFrom;
    }
  | { readonly kind: "tendy"; readonly tendy: TendyId }
  | {
      readonly kind: "runtime";
      readonly hand: RuntimeHand;
      readonly made: Made;
      readonly claim: Claim | null;
      readonly from: CameFrom;
    };

export type Opens = Caller["kind"];

export const ASKED: Made = { kind: "asked" };

export const APP: Caller = {
  kind: "app",
  made: ASKED,
  claim: null,
  from: "here",
};

export const madeBy = (caller: Caller): Made =>
  caller.kind === "tendy" ? ASKED : caller.made;

export const pressedBy = (caller: Caller): Pressed | null => {
  const made = madeBy(caller);
  return made.kind === "pressed" ? made.pressed : null;
};

export const claimOf = (caller: Caller): Claim | null =>
  caller.kind === "tendy" ? null : caller.claim;

export const claimed = (caller: Caller, claim: Claim | null): Caller =>
  caller.kind === "tendy" ? caller : { ...caller, claim };

export const handOf = (caller: Caller): Hand => {
  if (caller.kind === "app") return { kind: "person" };
  return caller.kind === "tendy"
    ? { kind: "tendy", tendy: caller.tendy }
    : caller.hand;
};

// "machine" is a link that gave no answer. "failed" is a machine that did answer, and says why it did not read it.
export type ReadError = "unknown" | "gone" | "machine" | "failed" | "invalid";

export type Read<T> =
  | { readonly kind: "read"; readonly answer: T }
  | {
      readonly kind: "refused";
      readonly error: ReadError;
      readonly why: string;
    }
  | {
      readonly kind: "waits";
      readonly id: string;
      readonly machine: MachineId;
    };

export type Handler = {
  readonly name: ProcedureName;
  readonly opens: Opens;
  run(input: unknown, as: Caller, signal: AbortSignal): Promise<Read<unknown>>;
};

/** The runtime's door lets a Tendy's hand and Tend's in from any machine, so what changes something there says as what. */
export type OpensOf<N extends ProcedureName> =
  (typeof PROCEDURES)[N]["personAt"] extends "theirMachine"
    ? Exclude<Opens, "runtime">
    : Opens;

export const reading = <N extends ProcedureName>(
  name: N,
  opens: OpensOf<N>,
  run: (
    input: InputOf<N>,
    as: Caller,
    signal: AbortSignal,
  ) => Promise<Read<AnswerOf<N>>>,
): Handler => ({
  name,
  opens,
  run: (input, as, signal) => run(input as InputOf<N>, as, signal),
});

export const procedure = <N extends ProcedureName>(
  name: N,
  opens: OpensOf<N>,
  run: (
    input: InputOf<N>,
    as: Caller,
    signal: AbortSignal,
  ) => Promise<AnswerOf<N>>,
): Handler =>
  reading(name, opens, async (input, as, signal) => ({
    kind: "read",
    answer: await run(input, as, signal),
  }));

export type Door =
  | { readonly kind: "open"; readonly handler: Handler }
  | { readonly kind: "closed"; readonly why: string }
  | { readonly kind: "none" };

const WHOSE: Readonly<Record<Opens, string>> = {
  app: "the app's",
  tendy: "the Tendy's",
  runtime: "the runtime's",
};

const HOW: Readonly<Record<Opens, string>> = {
  app: "with its own credential",
  tendy: "with its own credential",
  runtime: "in a Tendy's hand or Tend's",
};

const closedWhy = (name: string, doors: readonly Handler[]): string => {
  const [first, ...rest] = doors.map((one) => one.opens);
  const others = rest
    .map((opens) => `, or ${WHOSE[opens]}, ${HOW[opens]}`)
    .join("");
  return `${name} is ${WHOSE[first!]} to call, ${HOW[first!]}${others}`;
};

const doorsByName = new WeakMap<
  readonly Handler[],
  ReadonlyMap<string, readonly Handler[]>
>();

const indexedDoors = (
  handlers: readonly Handler[],
): ReadonlyMap<string, readonly Handler[]> => {
  const kept = doorsByName.get(handlers);
  if (kept !== undefined) return kept;
  const byName = new Map<string, Handler[]>();
  for (let i = 0; i < handlers.length; i += 1) {
    const handler = handlers[i]!;
    const list = byName.get(handler.name);
    if (list === undefined) byName.set(handler.name, [handler]);
    else list.push(handler);
  }
  doorsByName.set(handlers, byName);
  return byName;
};

export const doorOf = (
  handlers: readonly Handler[],
  name: string,
  caller: Caller,
): Door => {
  const named = indexedDoors(handlers).get(name);
  if (named === undefined || named.length === 0) return { kind: "none" };
  for (let i = 0; i < named.length; i += 1) {
    const handler = named[i]!;
    if (handler.opens === caller.kind) return { kind: "open", handler };
  }
  return { kind: "closed", why: closedWhy(name, named) };
};

export {
  PHONE_CALLS,
  PHONE_STREAMS,
} from "../../../../packages/protocol/src/phone";

export type LiveFollow =
  | { readonly kind: "follows"; readonly lines: AsyncIterable<LiveLine> }
  | {
      readonly kind: "refused";
      readonly error: "unknown" | "gone" | "machine";
      readonly why: string;
    };

export type TerminalFollow =
  | { readonly kind: "follows"; readonly lines: AsyncIterable<TerminalRead> }
  | {
      readonly kind: "refused";
      readonly error: "invalid" | "unknown" | "gone" | "machine";
      readonly why: string;
    };

export type ServeOptions = {
  readonly health: DaemonHealth;
  readonly app: string;
  readonly holder: (credential: string) => TendyId | null;
  readonly procedures: readonly Handler[];
  readonly mcp: McpDoor;
  readonly leases?: LeaseDoor;
  readonly data: () => Data;
  readonly startingBoards: () => readonly StartingBoard[];
  readonly clock: Pick<Clock, "monotonic">;
  readonly drew: (tookMs: number) => void;
  readonly live: (ask: LiveAsk, signal: AbortSignal) => LiveFollow;
  readonly terminal: (
    ask: TerminalLease,
    signal: AbortSignal,
  ) => TerminalFollow;
  readonly pulse: Pulse;
  readonly closing: AbortSignal;
  readonly held: Diagnostics["held"];
  readonly holds: (arrived: Arrived, fromApp: boolean) => Promise<Served>;
};

export type ErrorKind =
  | "invalid"
  | "unauthorized"
  | "unknown"
  | "unwired"
  | "gone"
  | "machine"
  | "failed";

const STATUS: Readonly<Record<ErrorKind, number>> = {
  invalid: 400,
  unauthorized: 401,
  unknown: 404,
  unwired: 404,
  gone: 410,
  machine: 503,
  failed: 502,
};

const JSON_TYPE: readonly (readonly [string, string])[] = [
  ["content-type", "application/json"],
];

const encoder = new TextEncoder();

const decoder = new TextDecoder();

const encoded = (value: unknown): Uint8Array =>
  encoder.encode(JSON.stringify(value));

const whole = (status: number, value: unknown): Served => ({
  kind: "whole",
  status,
  headers: JSON_TYPE,
  body: encoded(value),
});

const refusedWith = (kind: ErrorKind, why: string): Served =>
  whole(STATUS[kind], { error: { kind, why } });

const NDJSON: readonly (readonly [string, string])[] = [
  ["content-type", "application/x-ndjson"],
];

const WAITS_STATUS = 202;

const answered = (ran: Read<unknown>): Served => {
  if (ran.kind === "read") return whole(200, ran.answer);
  if (ran.kind === "waits")
    return whole(WAITS_STATUS, { waits: { id: ran.id, machine: ran.machine } });
  return refusedWith(ran.error, ran.why);
};

const BEARER = "Bearer ";

const credentialOf = (arrived: Arrived): string | null => {
  const header =
    arrived.headers.find(
      ([name]) => name.toLowerCase() === "authorization",
    )?.[1] ?? null;
  if (header === null || !header.startsWith(BEARER)) return null;
  return header.slice(BEARER.length).trim();
};

type Parsed =
  | { readonly kind: "read"; readonly value: unknown }
  | { readonly kind: "unread" };

const parsedBody = (arrived: Arrived): Parsed => {
  try {
    return { kind: "read", value: JSON.parse(decoder.decode(arrived.body)) };
  } catch {
    return { kind: "unread" };
  }
};

const isProcedure = (name: string): name is ProcedureName =>
  Object.hasOwn(PROCEDURES, name);

const RPC = "/v1/rpc/";

export const serve = (options: ServeOptions): Serve => {
  const { health, app, holder, pulse, closing } = options;

  const callerOf = (arrived: Arrived): Caller | null => {
    const credential = credentialOf(arrived);
    if (credential === null) return null;
    if (credential === app) return APP;
    const tendy = holder(credential);
    return tendy === null ? null : { kind: "tendy", tendy };
  };

  const unheld = (): Served =>
    refusedWith(
      "unauthorized",
      "no credential, or one this daemon did not draw",
    );

  const rpc = async (arrived: Arrived, name: string): Promise<Served> => {
    if (!isProcedure(name))
      return refusedWith("unknown", `no procedure is called ${name}`);
    const caller = callerOf(arrived);
    if (caller === null) return unheld();
    const door = doorOf(options.procedures, name, caller);
    if (door.kind === "none")
      return refusedWith("unwired", `${name} is not served by the daemon yet`);
    if (door.kind === "closed") return refusedWith("unauthorized", door.why);
    const handler = door.handler;
    const read = parsedBody(arrived);
    if (read.kind === "unread")
      return refusedWith("invalid", `the body of ${name} is not JSON`);
    const input = decodeWith(PROCEDURES[name].input, read.value);
    if (input.kind === "refused") return refusedWith("invalid", input.why);
    return answered(
      await options.held(name, () =>
        handler.run(input.value, caller, arrived.signal),
      ),
    );
  };

  const lines = dataLines(
    pulse,
    () => options.held("the window's data", options.data),
    options.startingBoards,
    options.clock,
    options.drew,
  );

  const stream = (arrived: Arrived, first: FirstLine): Served => {
    const caller = callerOf(arrived);
    if (caller === null) return unheld();
    if (caller.kind !== "app")
      return refusedWith(
        "unauthorized",
        "the data stream is the app's, with its own credential",
      );
    return {
      kind: "lines",
      status: 200,
      headers: NDJSON,
      lines: lines(first, AbortSignal.any([arrived.signal, closing])),
    };
  };

  const encodedLines = async function* (
    lines: AsyncIterable<unknown>,
  ): AsyncGenerator<Uint8Array> {
    for await (const line of lines)
      yield encoder.encode(`${JSON.stringify(line)}\n`);
  };

  const live = (arrived: Arrived): Served => {
    const caller = callerOf(arrived);
    if (caller === null) return unheld();
    if (caller.kind !== "app")
      return refusedWith(
        "unauthorized",
        "a Tendy's line of changes is the app's, with its own credential",
      );
    const body = parsedBody(arrived);
    if (body.kind === "unread")
      return refusedWith(
        "invalid",
        "the body of a line of changes is not JSON",
      );
    const ask = decodeWith(liveAsk, body.value);
    if (ask.kind === "refused") return refusedWith("invalid", ask.why);
    const follow = options.live(
      ask.value,
      AbortSignal.any([arrived.signal, closing]),
    );
    if (follow.kind === "refused") return refusedWith(follow.error, follow.why);
    return {
      kind: "lines",
      status: 200,
      headers: NDJSON,
      lines: encodedLines(follow.lines),
    };
  };

  const terminal = (arrived: Arrived): Served => {
    const caller = callerOf(arrived);
    if (caller === null) return unheld();
    if (caller.kind !== "app")
      return refusedWith(
        "unauthorized",
        "a Tendy's terminal stream is the app's, with its own credential",
      );
    const body = parsedBody(arrived);
    if (body.kind === "unread")
      return refusedWith(
        "invalid",
        "the body of a terminal stream is not JSON",
      );
    const ask = decodeWith(terminalLease, body.value);
    if (ask.kind === "refused") return refusedWith("invalid", ask.why);
    const follow = options.terminal(
      ask.value,
      AbortSignal.any([arrived.signal, closing]),
    );
    if (follow.kind === "refused") return refusedWith(follow.error, follow.why);
    return {
      kind: "lines",
      status: 200,
      headers: NDJSON,
      lines: encodedLines(follow.lines),
    };
  };

  const mcp = async (arrived: Arrived): Promise<Served> => {
    const caller = callerOf(arrived);
    if (caller === null) return unheld();
    if (caller.kind !== "tendy")
      return refusedWith(
        "unauthorized",
        "Tend's MCP endpoint speaks only for a Tendy, by the credential its run was given",
      );
    const reply = await mcpMessage(
      options.mcp,
      caller.tendy,
      decoder.decode(arrived.body),
      arrived.signal,
    );
    if (reply.kind === "accepted")
      return {
        kind: "whole",
        status: 202,
        headers: [],
        body: new Uint8Array(),
      };
    return whole(200, reply.message);
  };

  return async (arrived) => {
    const { method, path } = arrived;
    if (method === "GET" && path === HEALTH_PATH)
      return whole(200, { ...health, wire: WIRE_MARK });
    if (isHoldPath(path))
      return options.holds(arrived, callerOf(arrived)?.kind === "app");
    if (method === "POST" && path.startsWith(RPC))
      return rpc(arrived, path.slice(RPC.length));
    if (method === "GET" && path === DATA_STREAM)
      return stream(arrived, "plain");
    if (method === "GET" && path === PACKED_DATA_STREAM)
      return stream(arrived, "packed");
    if (method === "POST" && path === "/v1/mcp") {
      if (options.leases) {
        const read = parsedBody(arrived);
        const message = read.kind === "unread" ? null : read.value;
        if (
          isRecord(message) &&
          isRecord(message.params) &&
          isRecord(message.params._meta) &&
          message.params._meta["leasehold.dev/session"] === true
        ) {
          const token = credentialOf(arrived);
          if (!token || token === app) return unheld();
          const reply = await options.leases(
            token,
            holder(token),
            message,
            arrived.signal,
          );
          return whole(reply.status, reply.body);
        }
      }
      return mcp(arrived);
    }
    if (method === "POST" && path === "/v1/live") return live(arrived);
    if (method === "POST" && path === "/v1/terminals/stream")
      return terminal(arrived);
    return refusedWith("unknown", `nothing is served at ${method} ${path}`);
  };
};
