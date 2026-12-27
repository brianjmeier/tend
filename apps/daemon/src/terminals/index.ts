import {
  TERMINAL_INPUT_BOUND,
  TERMINAL_MOST_SIDE,
  TERMINAL_SIZE_WORDS,
  type TendyId,
  type TerminalRead,
} from "../../../../packages/protocol/src/index";
import {
  within,
  type Command,
  type Processes,
  type SpawnFault,
  type Terminal,
  type Timers,
} from "../../../../packages/world/src/index";
import type { DaemonScope } from "../scope/daemon-runtime";
import type { Report } from "../scope/task";
import { backlog, type Backlog } from "./backlog";

export const MOST_TERMINALS = 16;

export const MOST_PER_OWNER = 8;

export const LOOKUP_MS = 5_000;

export const READ_WAIT_MS = 20_000;

export const READER_GONE_MS = 20_000;

/** An open stream that takes no output may be a window that is asleep, covered or behind on a slow link. A terminal on a linked machine is read by asking, so READER_GONE_MS holds there. */
export const STREAM_STUCK_MS = 10 * 60_000;

export const UNAVAILABLE = "The terminal is unavailable.";

const LEASE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

const BASE64 =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export type Launch =
  | { readonly kind: "launch"; readonly command: Command }
  | { readonly kind: "refused"; readonly why: string };

export type Refused = { readonly kind: "refused"; readonly why: string };

export type Opened = { readonly kind: "opened" } | Refused;

export type Did = { readonly kind: "done" } | Refused;

export type Read = TerminalRead | Refused;

export type TerminalStream =
  | { readonly kind: "follows"; readonly lines: AsyncIterable<TerminalRead> }
  | Refused;

export type Opening = {
  readonly lease: string;
  readonly tendy: TendyId;
  readonly rows: number;
  readonly cols: number;
};

export type TerminalsOptions = {
  readonly scope: DaemonScope;
  readonly launch: (tendy: TendyId) => Promise<Launch>;
  readonly start: Processes["terminal"];
  readonly timers: Timers;
  readonly report: Report;
};

export type Terminals = {
  open(owner: string, input: Opening, signal: AbortSignal): Promise<Opened>;
  read(owner: string, lease: string, signal: AbortSignal): Promise<Read>;
  stream(owner: string, lease: string, signal: AbortSignal): TerminalStream;
  write(owner: string, lease: string, bytes: string): Did;
  resize(owner: string, lease: string, rows: number, cols: number): Did;
  close(owner: string, lease: string): Promise<void>;
  keepFor(live: (tendy: TendyId) => boolean): Promise<void>;
  stop(): Promise<void>;
};

type Final = Exclude<TerminalRead, { readonly kind: "output" }>;

type Outbox = {
  readonly key: string;
  readonly unread: Backlog;
  final: Final | null;
  waiter: ((read: Read) => void) | null;
  gone: unknown;
};

type Lease = {
  readonly owner: string;
  readonly tendy: TendyId;
  readonly outbox: Outbox;
  ended: boolean;
  terminal: Terminal | null;
  scope: DaemonScope;
  cancelLookup(): void;
  unlisten(): void;
};

const refused = (why: string): Refused => ({ kind: "refused", why });

const DONE: Did = { kind: "done" };

const EMPTY: Read = { kind: "output", chunks: [] };

const sized = (rows: number, cols: number): boolean =>
  [rows, cols].every(
    (side) => Number.isInteger(side) && side >= 1 && side <= TERMINAL_MOST_SIDE,
  );

const faultWords = (fault: SpawnFault): string => {
  if (fault.kind === "not-found")
    return `There is no shell at ${fault.program}, so the terminal did not open.`;
  if (fault.kind === "denied")
    return `${fault.program} may not be run, so the terminal did not open.`;
  return `The terminal did not open: ${fault.why}`;
};

const encoded = (chunks: readonly Uint8Array[]): readonly string[] =>
  chunks.map((chunk) => Buffer.from(chunk).toString("base64"));

export const terminals = (options: TerminalsOptions): Terminals => {
  const { timers, report } = options;
  const scope = options.scope.child(() => outboxes.forEach(dropped));
  const leases = new Map<string, Lease>();
  const outboxes = new Map<string, Outbox>();
  const keyOf = (owner: string, lease: string): string =>
    JSON.stringify([owner, lease]);

  const answer = (outbox: Outbox, read: Read): void => {
    const waiter = outbox.waiter;
    outbox.waiter = null;
    waiter?.(read);
  };

  const taken = (outbox: Outbox): Read => {
    if (!outbox.unread.isEmpty())
      return { kind: "output", chunks: encoded(outbox.unread.take()) };
    const final = outbox.final;
    if (final === null) return EMPTY;
    timers.clearTimeout(outbox.gone);
    outboxes.delete(outbox.key);
    return final;
  };

  const dropped = (outbox: Outbox): void => {
    timers.clearTimeout(outbox.gone);
    outboxes.delete(outbox.key);
    outbox.unread.take();
    answer(outbox, { kind: "closed" });
  };

  const endOutput = (lease: Lease, final: Final | null): void => {
    if (lease.ended) return;
    lease.ended = true;
    lease.cancelLookup();
    lease.unlisten();
    const { outbox } = lease;
    timers.clearTimeout(outbox.gone);
    if (final === null) {
      dropped(outbox);
      return;
    }
    outbox.final = final;
    outbox.gone = timers.setTimeout(() => dropped(outbox), STREAM_STUCK_MS);
    if (outbox.waiter !== null) answer(outbox, taken(outbox));
  };

  const retire = (lease: Lease, final: Final | null): Promise<void> => {
    endOutput(lease, final);
    return lease.scope.close();
  };

  const retiring = (lease: Lease, final: Final | null): void => {
    retire(lease, final).catch((error: unknown) => {
      try {
        report("a terminal did not stop", error);
      } catch {
        return;
      }
    });
  };

  const goneAfter = (lease: Lease, ms: number): void => {
    const { outbox } = lease;
    timers.clearTimeout(outbox.gone);
    outbox.gone = timers.setTimeout(() => {
      retiring(lease, null);
    }, ms);
  };

  const push = (lease: Lease, bytes: Uint8Array): void => {
    const { outbox } = lease;
    if (lease.ended) return;
    outbox.unread.add(bytes);
    if (outbox.waiter !== null && !outbox.unread.isEmpty())
      answer(outbox, taken(outbox));
  };

  const alive = (owner: string, lease: string): Lease | null => {
    const found = leases.get(keyOf(owner, lease));
    return found === undefined || found.ended || found.terminal === null
      ? null
      : found;
  };

  const ownedBy = (owner: string): number =>
    [...leases.values()].filter((lease) => lease.owner === owner).length;

  const admitted = (owner: string, key: string, signal: AbortSignal): boolean =>
    scope.accepting &&
    !signal.aborted &&
    !leases.has(key) &&
    !outboxes.has(key) &&
    leases.size < MOST_TERMINALS &&
    ownedBy(owner) < MOST_PER_OWNER;

  const open = async (
    owner: string,
    input: Opening,
    signal: AbortSignal,
  ): Promise<Opened> => {
    const { lease: id, tendy, rows, cols } = input;
    if (!sized(rows, cols)) return refused(TERMINAL_SIZE_WORDS);
    const key = keyOf(owner, id);
    if (!LEASE.test(id) || !admitted(owner, key, signal))
      return refused(UNAVAILABLE);
    const acquired = Promise.withResolvers<Terminal | null>();
    const cancelled = Promise.withResolvers<never>();
    void cancelled.promise.catch(() => undefined);
    const outbox: Outbox = {
      key,
      unread: backlog(),
      final: null,
      waiter: null,
      gone: null,
    };
    const lease: Lease = {
      owner,
      tendy,
      outbox,
      ended: false,
      terminal: null,
      scope,
      unlisten: () => {},
      cancelLookup: () => cancelled.reject(new Error(UNAVAILABLE)),
    };
    lease.scope = scope.child(() => endOutput(lease, null));
    lease.scope.own(async () => {
      const terminal = await acquired.promise;
      await terminal?.stop();
      leases.delete(key);
    });
    leases.set(key, lease);
    outboxes.set(key, outbox);
    const abort = (): void => {
      retiring(lease, null);
    };
    signal.addEventListener("abort", abort, { once: true });
    lease.unlisten = () => signal.removeEventListener("abort", abort);
    try {
      const launch = await within(
        timers,
        LOOKUP_MS,
        Promise.race([options.launch(tendy), cancelled.promise]),
        (): Launch => refused(UNAVAILABLE),
      );
      if (launch.kind === "refused") {
        retiring(lease, null);
        return refused(launch.why);
      }
      if (lease.ended || !scope.accepting || signal.aborted)
        throw new Error(UNAVAILABLE);
      const started = await options.start(
        launch.command,
        { rows, cols },
        {
          data: (bytes) => push(lease, bytes),
          end: () => retiring(lease, { kind: "closed" }),
        },
      );
      if (started.kind !== "started") {
        retiring(lease, null);
        return refused(faultWords(started));
      }
      lease.terminal = started.terminal;
      acquired.resolve(started.terminal);
      if (lease.ended) await retire(lease, null);
      else {
        lease.unlisten();
        goneAfter(lease, READER_GONE_MS);
      }
      return outboxes.has(key) ? { kind: "opened" } : refused(UNAVAILABLE);
    } catch {
      retiring(lease, null);
      return refused(UNAVAILABLE);
    } finally {
      acquired.resolve(lease.terminal);
    }
  };

  const read = async (
    owner: string,
    id: string,
    signal: AbortSignal,
  ): Promise<Read> => {
    const key = keyOf(owner, id);
    const outbox = outboxes.get(key);
    if (outbox === undefined) return refused(UNAVAILABLE);
    const lease = leases.get(key);
    const live = lease !== undefined && !lease.ended ? lease : null;
    const now = taken(outbox);
    if (live === null) return now;
    if (now !== EMPTY) {
      goneAfter(live, READER_GONE_MS);
      return now;
    }
    answer(outbox, EMPTY);
    timers.clearTimeout(outbox.gone);
    const waited = await new Promise<Read>((resolve) => {
      const quiet = timers.setTimeout(
        () => answer(outbox, EMPTY),
        READ_WAIT_MS,
      );
      const deliver = (read: Read): void => {
        timers.clearTimeout(quiet);
        signal.removeEventListener("abort", left);
        resolve(read);
      };
      const left = (): void => {
        timers.clearTimeout(quiet);
        if (outbox.waiter === deliver) outbox.waiter = null;
        resolve(EMPTY);
        retiring(live, null);
      };
      signal.addEventListener("abort", left, { once: true });
      outbox.waiter = deliver;
      if (signal.aborted) left();
    });
    if (!live.ended && outbox.waiter === null) goneAfter(live, READER_GONE_MS);
    return waited;
  };

  const stream = (
    owner: string,
    id: string,
    signal: AbortSignal,
  ): TerminalStream => {
    const key = keyOf(owner, id);
    const outbox = outboxes.get(key);
    if (outbox === undefined) return refused(UNAVAILABLE);
    const lease = leases.get(key);
    const live = lease !== undefined && !lease.ended ? lease : null;
    answer(outbox, EMPTY);
    if (live !== null) timers.clearTimeout(outbox.gone);
    const handed = async function* (
      read: TerminalRead,
    ): AsyncGenerator<TerminalRead> {
      if (live !== null && !live.ended) goneAfter(live, STREAM_STUCK_MS);
      yield read;
      if (live !== null && !live.ended) timers.clearTimeout(outbox.gone);
    };
    const lines = async function* (): AsyncGenerator<TerminalRead> {
      try {
        while (!signal.aborted) {
          const now = taken(outbox);
          if (now !== EMPTY) {
            if (now.kind === "refused") return;
            yield* handed(now);
            if (now.kind !== "output") return;
          } else if (live === null || live.ended) {
            return;
          } else {
            const next = await new Promise<Read>((resolve) => {
              const left = (): void => {
                if (outbox.waiter === deliver) outbox.waiter = null;
                resolve(EMPTY);
                retiring(live, null);
              };
              const deliver = (heard: Read): void => {
                signal.removeEventListener("abort", left);
                resolve(heard);
              };
              signal.addEventListener("abort", left, { once: true });
              outbox.waiter = deliver;
              if (signal.aborted) left();
            });
            if (next.kind === "refused") return;
            if (next.kind !== "output" || next.chunks.length > 0) {
              yield* handed(next);
              if (next.kind !== "output") return;
            }
          }
        }
      } finally {
        if (live !== null && !live.ended) {
          if (signal.aborted) retiring(live, null);
          else if (outbox.waiter === null) goneAfter(live, READER_GONE_MS);
        }
      }
    };
    return { kind: "follows", lines: lines() };
  };

  const write = (owner: string, id: string, bytes: string): Did => {
    const lease = alive(owner, id);
    if (lease === null || !BASE64.test(bytes)) return refused(UNAVAILABLE);
    const decoded = new Uint8Array(Buffer.from(bytes, "base64"));
    if (decoded.length > TERMINAL_INPUT_BOUND) return refused(UNAVAILABLE);
    if (lease.terminal!.write(decoded)) return DONE;
    retiring(lease, null);
    return refused(UNAVAILABLE);
  };

  const resize = (
    owner: string,
    id: string,
    rows: number,
    cols: number,
  ): Did => {
    if (!sized(rows, cols)) return refused(TERMINAL_SIZE_WORDS);
    const lease = alive(owner, id);
    if (lease === null) return refused(UNAVAILABLE);
    if (lease.terminal!.resize({ rows, cols })) return DONE;
    retiring(lease, null);
    return refused(UNAVAILABLE);
  };

  const close = async (owner: string, id: string): Promise<void> => {
    const key = keyOf(owner, id);
    const outbox = outboxes.get(key);
    if (outbox !== undefined) dropped(outbox);
    const lease = leases.get(key);
    if (lease !== undefined) await retire(lease, null);
  };

  const keepFor = async (live: (tendy: TendyId) => boolean): Promise<void> => {
    await Promise.all(
      [...leases.values()]
        .filter((lease) => !lease.ended && !live(lease.tendy))
        .map((lease) => retire(lease, { kind: "closed" })),
    );
  };

  return {
    open,
    read,
    stream,
    write,
    resize,
    close,
    keepFor,
    stop: () => scope.close(),
  };
};
