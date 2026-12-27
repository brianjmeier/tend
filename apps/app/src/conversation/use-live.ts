import { useEffect, useState, useSyncExternalStore } from "react";

import type { Client } from "../../../../packages/client/src/index";
import type { Cursor, TendyId } from "../../../../packages/protocol/src/index";
import { useTimers } from "../kit/timers";
import {
  following,
  NO_HISTORY,
  type Live,
  type LiveView,
  type Timers,
} from "./live";

export const KEPT_WARM_MS = 5 * 60_000;

type Owner = { readonly live: Live; users: number; expiry: unknown };

export type Held = { readonly live: Live; readonly release: () => void };

const owners = new WeakMap<Client, Map<TendyId, Owner>>();

export const holdLive = (
  client: Client,
  tendy: TendyId,
  timers: Timers,
): Held => {
  const kept = owners.get(client) ?? new Map<TendyId, Owner>();
  owners.set(client, kept);
  const owner = kept.get(tendy) ?? {
    live: following(client, tendy, timers),
    users: 0,
    expiry: null,
  };
  kept.set(tendy, owner);
  if (owner.expiry !== null) timers.clearTimeout(owner.expiry);
  owner.expiry = null;
  owner.users += 1;
  let released = false;
  return {
    live: owner.live,
    release: () => {
      if (released) return;
      released = true;
      owner.users -= 1;
      if (owner.users > 0) return;
      owner.expiry = timers.setTimeout(() => {
        owner.expiry = null;
        if (owner.users > 0) return;
        owner.live.stop();
        kept.delete(tendy);
      }, KEPT_WARM_MS);
    },
  };
};

export const wakeLives = (client: Client): void => {
  for (const { live } of owners.get(client)?.values() ?? []) live.wake();
};

const READING: LiveView = {
  transcript: { kind: "reading" },
  history: NO_HISTORY,
  open: [],
  queued: [],
  interrupted: false,
  lost: false,
  epoch: null,
};

const nothingHeard = (): (() => void) => () => {};

export type Followed = LiveView & {
  readonly redial: () => void;
  readonly earlier: () => Promise<void>;
  readonly read: (at: Cursor) => Promise<void>;
  readonly pin: (seen: readonly number[]) => void;
};

export const useLive = (client: Client, tendy: TendyId): Followed => {
  const timers = useTimers();
  const [live, setLive] = useState<Live | null>(null);
  useEffect(() => {
    const held = holdLive(client, tendy, timers);
    setLive(held.live);
    return () => {
      setLive(null);
      held.release();
    };
  }, [client, tendy, timers]);
  const view = useSyncExternalStore(
    live === null ? nothingHeard : live.heard,
    () => (live === null ? READING : live.view()),
  );
  return {
    ...view,
    redial: () => live?.redial(),
    earlier: async () => live?.earlier(),
    read: async (at) => live?.read(at),
    pin: (seen) => live?.pin(seen),
  };
};
