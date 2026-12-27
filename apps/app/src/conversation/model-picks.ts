import {
  isRefused,
  isWaits,
  refusal,
  type Call,
} from "../../../../packages/client/src/index";
import { UNREACHABLE } from "../../../../packages/client/src/real";
import type { TendyId } from "../../../../packages/protocol/src/index";
import type { Tendy } from "../../../../packages/view/src/index";
import { READING, type Picks, type PickerHost } from "../kit/route-picker";
import { readModelOptions, askAgainOf, picksOf, recentsOf } from "../outcome";
import type { Timers } from "./live";
import { KEPT_WARM_MS } from "./use-live";

type Scope = Pick<Tendy, "id" | "parent" | "machine" | "role">;

export type ModelPicks = {
  readonly last: () => Picks;
  readonly read: () => Promise<Picks>;
  readonly refresh: () => Promise<Picks>;
  readonly watch: (changed: () => void) => () => void;
  readonly host: PickerHost;
};

type Entry = Scope & ModelPicks;

const connections = new WeakMap<Call, Map<TendyId, Entry>>();

// A Tendy's programs, accounts and restrictions can change when it moves or changes roles.
export const modelPicks = (
  call: Call,
  { id, parent, machine, role }: Scope,
  timers: Timers,
): ModelPicks => {
  let kept = connections.get(call);
  if (kept === undefined) {
    kept = new Map<TendyId, Entry>();
    connections.set(call, kept);
  }
  const was = kept.get(id);
  if (
    was !== undefined &&
    was.parent === parent &&
    was.machine === machine &&
    was.role === role
  )
    return was;

  const of = { kind: "tendy", tendy: id } as const;
  const listeners = new Set<() => void>();
  let expiry: unknown = null;
  let last: Picks = READING;
  let pending: Promise<Picks> | null = null;

  // A save or a manual refresh must read past any list requested before it.
  const fresh = (): Promise<Picks> => {
    const reading: Promise<Picks> = readModelOptions(call, of)
      .catch(() => refusal("unreachable", UNREACHABLE))
      .then((reply) => {
        if (pending !== reading) return pending ?? last;
        pending = null;
        if (kept.get(id) !== entry) return READING;
        const result = picksOf(reply, of);
        const disconnected =
          isWaits(reply) || (isRefused(reply) && reply.kind === "unreachable");
        if (!disconnected || last.kind !== "read") {
          last = result;
          for (const changed of listeners) changed();
        }
        return result;
      });
    pending = reading;
    return reading;
  };

  const entry: Entry = {
    id,
    parent,
    machine,
    role,
    last: () => last,
    read: () => pending ?? fresh(),
    refresh: fresh,
    host: { recents: recentsOf(call), askAgain: askAgainOf(call, fresh) },
    watch: (changed) => {
      if (expiry !== null) timers.clearTimeout(expiry);
      expiry = null;
      listeners.add(changed);
      return () => {
        listeners.delete(changed);
        if (listeners.size !== 0) return;
        expiry = timers.setTimeout(() => {
          if (kept.get(id) === entry) kept.delete(id);
        }, KEPT_WARM_MS);
      };
    },
  };
  kept.set(id, entry);
  return entry;
};
