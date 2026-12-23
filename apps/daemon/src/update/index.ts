import {
  HOLD_PATHS,
  HOLD_POSTPONED,
  HOLD_PRIVATE,
  HOLD_TYPE,
  updateLineText,
  type Answer,
  type MachineLink,
  type UpdateLine,
} from "../../../../packages/protocol/src/index";
import { done, refusal, refused } from "../../../../packages/tend/src/answers";
import type { Conversation, Conversations } from "../turns/index";
import {
  sleep,
  type Arrived,
  type Clock,
  type Ids,
  type Served,
} from "../../../../packages/world/src/index";

export type AtWork = {
  tendies(): number;
  linked(): number;
  placing(): string | null;
};

/** The machine an update waits for. It puts its own build in place of one that is still on its way, so it does not wait for that. */
export const startingOn = (
  links: readonly Pick<MachineLink, "machine" | "start">[],
): string | null =>
  links.find(
    ({ start }) => start.kind === "asking" || start.kind === "starting",
  )?.machine ?? null;

export type Waiting = {
  readonly tendies: number;
  readonly linked: number;
  readonly placing: string | null;
};

export type Lease = { readonly lease: string; close(): boolean };

export type Held =
  | { readonly kind: "held"; readonly lease: Lease }
  | { readonly kind: "postponed"; readonly why: string };

export type Updates = {
  waiting(): Waiting;
  holdIfIdle(): Lease | null;
  hold(signal: AbortSignal): Promise<Held>;
  holdForced(signal: AbortSignal): Promise<Held>;
  commit(lease: string): Answer;
  fence(): string | null;
  committed(): Promise<void>;
};

export const HOLD_WAIT_MS = 30_000;

export const SETTLE_POLL_MS = 100;

export const IDLE_POLL_MS = 250;

export const WAIT_LINE_MS = 5_000;

export const FENCED =
  "Tend is waiting to install an update; send the next message after it finishes.";

export const NO_LONGER_HELD = "The update hold is no longer active.";

export const ANOTHER_HOLD =
  "Another update is already waiting for the Tendies at work.";

export const ENDED_BEFORE_SETTLED =
  "The update request ended before the Tendies at work settled.";

export const ENDED_BEFORE_FENCED =
  "The update request ended before the Tendies at work could be fenced.";

export const NOT_SETTLED =
  "A Tendy at work has not settled; the update was postponed.";

export const HOLD_IS_PRIVATE =
  "The update hold is the app's, with its own credential.";

export const HOLD_ENDED = "The update request ended.";

type Standing = { readonly id: string; committed: boolean };

export const updates = (atWork: AtWork, clock: Clock, ids: Ids): Updates => {
  let standing: Standing | null = null;
  const swapped = Promise.withResolvers<void>();

  const closeOf = (id: string) => (): boolean => {
    if (standing?.id !== id) return false;
    if (standing.committed) {
      swapped.resolve();
      return true;
    }
    standing = null;
    return false;
  };

  const taken = (): Lease => {
    const id = ids.mint();
    standing = { id, committed: false };
    return { lease: id, close: closeOf(id) };
  };

  const postponed = (lease: Lease, why: string): Held => {
    lease.close();
    return { kind: "postponed", why };
  };

  return {
    waiting: () => ({
      tendies: atWork.tendies(),
      linked: atWork.linked(),
      placing: atWork.placing(),
    }),
    holdIfIdle: () => {
      if (
        standing !== null ||
        atWork.tendies() !== 0 ||
        atWork.linked() !== 0 ||
        atWork.placing() !== null
      )
        return null;
      return taken();
    },
    hold: async (signal) => {
      if (standing !== null) return { kind: "postponed", why: ANOTHER_HOLD };
      if (signal.aborted)
        return { kind: "postponed", why: ENDED_BEFORE_SETTLED };
      const lease = taken();
      const deadline = clock.monotonic() + HOLD_WAIT_MS;
      while (atWork.tendies() !== 0) {
        if (clock.monotonic() >= deadline) return postponed(lease, NOT_SETTLED);
        const ended = await sleep(
          clock,
          Math.min(SETTLE_POLL_MS, deadline - clock.monotonic()),
          signal,
        ).then(
          () => false,
          () => true,
        );
        if (ended) return postponed(lease, ENDED_BEFORE_SETTLED);
      }
      return signal.aborted
        ? postponed(lease, ENDED_BEFORE_SETTLED)
        : { kind: "held", lease };
    },
    holdForced: async (signal) => {
      if (standing !== null) return { kind: "postponed", why: ANOTHER_HOLD };
      if (signal.aborted)
        return { kind: "postponed", why: ENDED_BEFORE_FENCED };
      return { kind: "held", lease: taken() };
    },
    commit: (lease) => {
      if (standing?.id !== lease) return refused("gone", NO_LONGER_HELD);
      standing.committed = true;
      return done("committed", lease);
    },
    fence: () => (standing === null ? null : FENCED),
    committed: () => swapped.promise,
  };
};

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text);

const refusedWith = (status: number, kind: string, why: string): Served => ({
  kind: "whole",
  status,
  headers: [["content-type", "application/json"]],
  body: encoded(JSON.stringify({ error: { kind, why } })),
});

const HOLD_HEADERS: readonly (readonly [string, string])[] = [
  ["cache-control", "no-store"],
  ["content-type", HOLD_TYPE],
];

type Wait = (
  say: (line: UpdateLine) => Uint8Array | null,
  pause: () => Promise<boolean>,
) => AsyncGenerator<Uint8Array, Lease | null>;

const ended = (signal: AbortSignal): Promise<void> =>
  new Promise<void>((resolve) => {
    if (signal.aborted) resolve();
    else signal.addEventListener("abort", () => resolve(), { once: true });
  });

const holdPaths: readonly string[] = Object.values(HOLD_PATHS);

export const isHoldPath = (path: string): boolean =>
  holdPaths.includes(path.split("?")[0]!);

export const holdDoor = (
  updates: Updates,
  clock: Clock,
  closing: AbortSignal,
): ((arrived: Arrived, fromApp: boolean) => Promise<Served>) => {
  const sayEvery = (): ((line: UpdateLine) => Uint8Array | null) => {
    let said: number | null = null;
    return (line) => {
      if (
        line.kind !== "ready" &&
        said !== null &&
        clock.monotonic() - said < WAIT_LINE_MS
      )
        return null;
      if (line.kind !== "ready") said = clock.monotonic();
      return encoded(`${updateLineText(line)}\n`);
    };
  };

  const untilIdle: Wait = async function* (say, pause) {
    while (true) {
      const lease = updates.holdIfIdle();
      if (lease !== null) return lease;
      const { tendies, linked, placing } = updates.waiting();
      const line = say({ kind: "waiting", tendies, linked, placing });
      if (line !== null) yield line;
      if (await pause()) return null;
    }
  };

  const placed = (lease: Lease): Wait =>
    async function* (say, pause) {
      for (
        let machine = updates.waiting().placing;
        machine !== null;
        machine = updates.waiting().placing
      ) {
        const line = say({ kind: "placing", machine });
        if (line !== null) yield line;
        if (await pause()) return lease;
      }
      return lease;
    };

  const lines = async function* (
    wait: Wait,
    held: Lease | null,
    signal: AbortSignal,
  ): AsyncGenerator<Uint8Array> {
    let lease = held;
    try {
      const say = sayEvery();
      const pause = (): Promise<boolean> =>
        sleep(clock, IDLE_POLL_MS, signal).then(
          () => false,
          () => true,
        );
      const waited = wait(say, pause);
      let step = await waited.next();
      while (step.done !== true) {
        yield step.value;
        step = await waited.next();
      }
      if (step.value === null || signal.aborted) return;
      lease = step.value;
      yield say({ kind: "ready", lease: lease.lease })!;
      await ended(signal);
    } finally {
      lease?.close();
    }
  };

  return async (arrived, fromApp) => {
    const path = arrived.path;
    if (arrived.method !== "GET" || !fromApp || path.includes("?"))
      return refusedWith(403, HOLD_PRIVATE, HOLD_IS_PRIVATE);
    const signal = AbortSignal.any([arrived.signal, closing]);
    const stream = (wait: Wait, held: Lease | null): Served => ({
      kind: "lines",
      status: 200,
      headers: HOLD_HEADERS,
      lines: lines(wait, held, signal),
    });
    if (path === HOLD_PATHS.whenIdle) return stream(untilIdle, null);
    const held =
      path === HOLD_PATHS.forced
        ? await updates.holdForced(signal)
        : await updates.hold(signal);
    if (held.kind === "postponed")
      return refusedWith(409, HOLD_POSTPONED, held.why);
    if (signal.aborted) {
      held.lease.close();
      return refusedWith(409, HOLD_POSTPONED, HOLD_ENDED);
    }
    if (path === HOLD_PATHS.now)
      return stream(async function* () {
        return held.lease;
      }, held.lease);
    return stream(placed(held.lease), held.lease);
  };
};

const fencedOne = (
  open: Conversation,
  fence: () => string | null,
): Conversation => ({
  ...open,
  deliver: (delivery) => {
    const why = fence();
    return why === null
      ? open.deliver(delivery)
      : Promise.resolve({ kind: "refused", refusal: refusal("invalid", why) });
  },
});

export const fenced = (
  talks: Conversations,
  fence: () => string | null,
): Conversations => ({
  ...talks,
  open: (tendy, running, can, limits, on) =>
    fencedOne(talks.open(tendy, running, can, limits, on), fence),
  of: (tendy) => {
    const open = talks.of(tendy);
    return open === null ? null : fencedOne(open, fence);
  },
});
