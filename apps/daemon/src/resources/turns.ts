import {
  isRecord,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import type { ResourceClient } from "../../../../packages/tend/src/tend";
import {
  sleep,
  within,
  type Clock,
} from "../../../../packages/world/src/index";
import { leaseAnswer } from "../leasehold/answer";
import type { Report } from "../scope/task";
import { pulse } from "../serve/pulse";
import type { Conversation } from "../turns/index";

export const AGENT_TURNS = "resources/agents";
const CHECK_MS = 2_000;

type Options = {
  readonly clock: Clock;
  readonly client: ResourceClient;
  readonly enabled: () => boolean;
  readonly most: () => number;
  readonly talk: (id: TendyId) => Pick<Conversation, "pace" | "carry"> | null;
  readonly report: Report;
};

type Place = "new" | "queued" | "granted" | "running" | "returning" | "yielded";

/** Conversation owns the words, including Stop and the person's priority. The host owns only permission for one automatic turn. */
export const automaticTurns = ({
  clock,
  client,
  enabled,
  most,
  talk,
  report,
}: Options) => {
  const places = new Map<TendyId, Place>();
  const changed = pulse();
  const paced = (id: TendyId): boolean => {
    if (!enabled()) return false;
    const place = places.get(id);
    if (place === "granted") {
      places.set(id, "running");
      return false;
    }
    if (place === undefined) places.set(id, "new");
    // A second delivery can be waiting before we see the previous turn end.
    if (place === "running" || place === "yielded") places.set(id, "returning");
    if (place === undefined || place === "running" || place === "yielded")
      changed.touch();
    return true;
  };

  const follow = async (signal: AbortSignal) => {
    const ask: ResourceClient = (name, args, context) =>
      leaseAnswer(clock, signal, client(name, args, context), 0);
    const delivering = new Set<TendyId>();
    // A turn let through while the worker was unavailable may have no lease there.
    const admit = (id: TendyId) => {
      const busy = [...places.values()].filter(
        (place) => place === "running" || place === "granted",
      ).length;
      if (busy < most()) resume(id);
    };
    const resume = (id: TendyId) => {
      const conversation = talk(id);
      if (
        signal.aborted ||
        delivering.has(id) ||
        conversation?.pace().kind !== "waits"
      )
        return;
      if (enabled()) places.set(id, "granted");
      delivering.add(id);
      // Each conversation owns and drains its own handoff. A slow program must not stall the others.
      void conversation
        .carry()
        .catch((error: unknown) => report("starting an automatic turn", error))
        .finally(async () => {
          // The program did not take the words. They stay queued for the next check.
          if (
            places.get(id) === "running" &&
            conversation.pace().kind === "waits"
          )
            await sleep(clock, CHECK_MS, signal).catch(() => undefined);
          delivering.delete(id);
          // Another gate kept the words. Only its wake should ask for a slot again.
          if (places.get(id) === "granted") places.set(id, "yielded");
          changed.touch();
        });
    };
    const reconcile = async () => {
      const ready = enabled();
      const returning = [...places].filter(([id, place]) => {
        if (delivering.has(id)) return false;
        const state = talk(id)?.pace();
        if (place === "running")
          return state?.kind !== "runs" || !state.automatic;
        return (
          !ready ||
          place === "returning" ||
          place === "yielded" ||
          state?.kind !== "waits"
        );
      });
      await Promise.all(
        returning.map(async ([id, place]) => {
          if (place !== "yielded") places.set(id, "returning");
          if (place !== "new")
            await ask("release", { all: true }, { owner: id });
          const yielded = places.get(id) === "yielded";
          places.delete(id);
          if (!yielded && talk(id)?.pace().kind === "waits") {
            if (enabled()) places.set(id, "new");
            else resume(id);
          }
        }),
      );
      if (!enabled() || signal.aborted) return;
      const waiting = [...places].filter(([, place]) => place === "queued");
      if (waiting.length) {
        const found = await ask(
          "held",
          {},
          { owner: "board", summary: true, limit: most() },
        );
        if (!Array.isArray(found))
          throw new Error("Expected a list of agent turns");
        const states = new Map(
          found.filter(isRecord).map((row) => [row.owner, row.state]),
        );
        for (const [id] of waiting) {
          const state = states.get(id);
          if (state === "ready") admit(id);
          else if (state !== "queued" && state !== "starting")
            places.set(id, "new");
        }
      }
      for (const [id, place] of [...places]) {
        if (place !== "new" || !enabled() || signal.aborted) continue;
        places.set(id, "queued");
        const row = await ask(
          "lease",
          { variant: "slot", waitMs: 0 },
          {
            owner: id,
            limit: most(),
            launch: { workspace: "/", idleMs: 86_400_000 },
          },
        );
        if (!isRecord(row) || row.state === "failed")
          throw new Error("Leasehold could not grant a turn");
        if (row.state === "ready") admit(id);
      }
    };
    while (!signal.aborted) {
      const before = changed.sequence();
      if (places.size) {
        try {
          await reconcile();
        } catch (error) {
          if (signal.aborted) break;
          report("waiting for automatic turns", error);
          for (const [id, place] of [...places]) {
            if (place !== "running" && place !== "yielded") {
              resume(id);
              if (!delivering.has(id)) places.set(id, "returning");
            }
          }
        }
      }
      const stop = new AbortController();
      try {
        const wake = changed.after(
          before,
          AbortSignal.any([stop.signal, signal]),
        );
        if (places.size) await within(clock, CHECK_MS, wake, () => null);
        else await wake;
      } finally {
        stop.abort();
      }
    }
  };
  const inventory = () =>
    [...places].flatMap(([owner, place]) => {
      if (place === "returning" || place === "yielded") return [];
      const state = talk(owner)?.pace();
      const waiting = state?.kind === "waits";
      if (
        !waiting &&
        (state?.kind !== "runs" || !state.automatic || place !== "running")
      )
        return [];
      return [{ owner, turn: true, state: waiting ? "queued" : "ready" }];
    });
  type Pools = (toolkit: string) => ResourceClient | undefined;
  const withInventory =
    (port: Pools): Pools =>
    (toolkit) => {
      const pool = port(toolkit);
      if (toolkit !== "resources" || !pool) return pool;
      return async (name, args, context) => {
        const result = await pool(name, args, context);
        return name === "held" &&
          context.summary &&
          context.owner === "board" &&
          Array.isArray(result)
          ? [...result, ...inventory()]
          : result;
      };
    };
  return {
    paced,
    follow,
    withInventory,
    waiting: (id: TendyId) => places.has(id),
  };
};
