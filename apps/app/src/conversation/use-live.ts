import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import type { Client } from "../../../../packages/client/src/index";
import type { Cursor, TendyId } from "../../../../packages/protocol/src/index";
import { useTimers } from "../kit/timers";
import { useVisibility, type Visibility } from "../transcript/visibility";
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

const stopLongestLeft = (
  kept: Map<TendyId, Owner>,
  most: number,
  timers: Timers,
): void => {
  const left = [...kept].filter(([, { users }]) => users === 0);
  for (const [tendy, { live, expiry }] of left.slice(
    0,
    Math.max(0, left.length - most),
  )) {
    timers.clearTimeout(expiry);
    live.stop();
    kept.delete(tendy);
  }
};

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
  stopLongestLeft(kept, client.asksAtOnce / 2, timers);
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
      kept.delete(tendy);
      kept.set(tendy, owner);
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

const heardWhileSeen = (
  live: Live,
  visibility: Visibility,
  changed: () => void,
): (() => void) => {
  let hidden = false;
  let waiting = false;
  const tell = (): void => {
    waiting = false;
    changed();
  };
  const unheard = live.heard((told) => {
    if (hidden && told === "words") waiting = true;
    else tell();
  });
  const unwatched = visibility.watch((seen) => {
    hidden = seen === "hidden";
    if (!hidden && waiting) tell();
  });
  return () => {
    unheard();
    unwatched();
  };
};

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
  const visibility = useVisibility();
  const heard = useCallback(
    (changed: () => void) =>
      live === null
        ? nothingHeard()
        : heardWhileSeen(live, visibility, changed),
    [live, visibility],
  );
  const view = useSyncExternalStore(heard, () =>
    live === null ? READING : live.view(),
  );
  return {
    ...view,
    redial: () => live?.redial(),
    earlier: async () => live?.earlier(),
    read: async (at) => live?.read(at),
    pin: (seen) => live?.pin(seen),
  };
};
