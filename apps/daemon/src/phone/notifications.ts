import {
  alertsCalling,
  alertsKnown,
  type Alert,
} from "../../../../packages/view/src/calls";
import type { Data } from "../../../../packages/view/src/index";
import {
  ACTIVE_FOR_MS,
  sealTicket,
  type PushAddress,
} from "../../../../packages/protocol/src/notifications";
import {
  sleep,
  type Clock,
  type World,
} from "../../../../packages/world/src/index";
import type { Devices } from "./devices";
import type { Providers } from "./providers";

export const activity = (clock: Clock) => {
  let until = -Infinity;
  return {
    touch: () => {
      until = clock.monotonic() + ACTIVE_FOR_MS;
    },
    active: () => clock.monotonic() < until,
  };
};

export type Own = (task: (signal: AbortSignal) => Promise<void>) => void;

export const notifications = (
  world: Pick<World, "crypto" | "random" | "clock">,
  subscribers: () => Devices | null,
  active: () => boolean,
  providers: Providers,
) => {
  let known = new Set<string>();
  let pending = new Set<string>();
  let previous: Devices | null = null;

  const send = async (
    store: Devices,
    id: string,
    push: PushAddress,
    alert: Alert,
    signal: AbortSignal,
  ) => {
    const subscribed = () =>
      subscribers() === store &&
      store.list().some((device) => device.id === id && device.push === push);
    const needed = () =>
      !signal.aborted &&
      pending.has(alert.key) &&
      subscribed() &&
      providers.configured(push.kind);
    for (const delay of [2_000, 10_000, 60_000]) {
      await sleep(world.clock, delay, signal);
      while (needed() && active()) await sleep(world.clock, 5_000, signal);
      if (!needed()) return;
      const ticket = await sealTicket(world, push.key, alert.from);
      while (needed() && active()) await sleep(world.clock, 5_000, signal);
      if (!needed()) return;
      const result = await providers.send(
        push.kind,
        push.token,
        ticket,
        signal,
      );
      if (result === "invalid" && subscribed())
        await store.subscribe(id, { kind: "off" });
      if (result !== "retry") return;
    }
    throw new Error(
      "A phone notification could not be delivered after three attempts.",
    );
  };

  return (read: () => Data, own: Own): void => {
    const store = subscribers();
    if (
      store === null ||
      !store.list().some((device) => device.push.kind !== "off")
    ) {
      previous = null;
      known.clear();
      pending.clear();
      return;
    }
    const data = read();
    const calling = new Map(
      alertsCalling(data).map((alert) => [alert.key, alert]),
    );
    const fresh = [...calling].filter(([key]) => !known.has(key));
    // Waking a garden neither creates a new question nor revives an alert cancelled by snoozing.
    pending = new Set(
      [...calling.keys()].filter((key) => !known.has(key) || pending.has(key)),
    );
    known = new Set(alertsKnown(data).map((alert) => alert.key));
    const starting = previous !== store;
    previous = store;
    if (starting || fresh.length === 0) return;
    for (const { id, push } of store.list()) {
      if (push.kind !== "off" && providers.configured(push.kind)) {
        for (const [, alert] of fresh)
          own((signal) => send(store, id, push, alert, signal));
      }
    }
  };
};
