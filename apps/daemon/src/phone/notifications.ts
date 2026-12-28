import {
  alertsCalling,
  alertsKnown,
  type Alert,
} from "../../../../packages/view/src/calls";
import { grouped, type Group } from "../../../../packages/view/src/asks";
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

  // What each push that still waits will tell of: a question joining its card goes with it.
  const waiting = new WeakMap<PushAddress, Map<string, Alert[]>>();

  const send = async (
    store: Devices,
    id: string,
    push: PushAddress,
    cards: Map<string, Alert[]>,
    told: [Alert, ...Alert[]],
    signal: AbortSignal,
  ) => {
    const { card } = told[0];
    const subscribed = () =>
      subscribers() === store &&
      store.list().some((device) => device.id === id && device.push === push);
    const needed = (): Alert | undefined =>
      !signal.aborted && subscribed() && providers.configured(push.kind)
        ? told.find(({ key }) => pending.has(key))
        : undefined;
    const whenAway = async (): Promise<Alert | undefined> => {
      while (needed() !== undefined && active())
        await sleep(world.clock, 5_000, signal);
      return needed();
    };
    const sealed = async (): Promise<string | null> => {
      for (;;) {
        const alert = await whenAway();
        if (alert === undefined) return null;
        const ticket = await sealTicket(world, push.key, alert.from);
        if ((await whenAway()) === alert) return ticket;
      }
    };
    for (const delay of [2_000, 10_000, 60_000]) {
      await sleep(world.clock, delay, signal);
      const ticket = await sealed();
      if (ticket === null) return;
      // The ticket can carry no more: what joins from here on gets a push of its own.
      cards.delete(card);
      const result = await providers.send(
        push.kind,
        push.token,
        ticket,
        signal,
      );
      if (result === "invalid" && subscribed())
        await store.subscribe(id, { kind: "off" });
      if (result !== "retry") return;
      const joined = cards.get(card);
      if (joined !== undefined) return void joined.push(...told);
      cards.set(card, told);
    }
    throw new Error(
      "A phone notification could not be delivered after three attempts.",
    );
  };

  const tell = (
    store: Devices,
    { id, push }: { readonly id: string; readonly push: PushAddress },
    alerts: Group<Alert>,
    own: Own,
  ): void => {
    const cards = waiting.get(push) ?? new Map<string, Alert[]>();
    waiting.set(push, cards);
    const { card } = alerts[0];
    const joins = cards.get(card);
    if (joins !== undefined) return void joins.push(...alerts);
    const told: [Alert, ...Alert[]] = [...alerts];
    cards.set(card, told);
    own((signal) =>
      send(store, id, push, cards, told, signal).finally(() => {
        if (cards.get(card) === told) cards.delete(card);
      }),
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
    const calling = alertsCalling(data);
    const fresh = grouped(
      calling.filter(({ key }) => !known.has(key)),
      ({ card }) => card,
    );
    // Waking a garden neither creates a new question nor revives an alert cancelled by snoozing.
    pending = new Set(
      calling
        .map(({ key }) => key)
        .filter((key) => !known.has(key) || pending.has(key)),
    );
    known = new Set(alertsKnown(data));
    const starting = previous !== store;
    previous = store;
    if (starting) return;
    for (const { id, push } of store.list()) {
      if (push.kind !== "off" && providers.configured(push.kind)) {
        for (const alerts of fresh) tell(store, { id, push }, alerts, own);
      }
    }
  };
};
