import { expect, test } from "bun:test";

import {
  answersOf,
  CallId,
  TendyId,
} from "../../../../packages/protocol/src/index";
import {
  ACTIVE_FOR_MS,
  openTicket,
} from "../../../../packages/protocol/src/notifications";
import { fixture } from "../../../../packages/view/src/fake";
import type { Data } from "../../../../packages/view/src/index";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { base64UrlOf } from "../../../../packages/protocol/src/keys";
import { devices } from "./devices";
import type { Call } from "../../../../packages/protocol/src/index";
import { activity, notifications } from "./notifications";
import type { Providers } from "./providers";

type Changed = Pick<Call, "id" | "from" | "changes"> & {
  readonly overdue: boolean;
};

const overdueAs = (ask: Call, overdue: boolean): Call => {
  const answers = answersOf(ask.wants);
  return answers === null ? ask : { ...ask, wants: { ...answers, overdue } };
};

const moss = {
  id: CallId.spelled("ask-one"),
  from: TendyId.spelled("t-moss"),
  changes: [],
  overdue: false,
};
const wren = {
  ...moss,
  id: CallId.spelled("ask-two"),
  from: TendyId.spelled("t-wren"),
};
const key = "A".repeat(43);

const scene = async () => {
  const { world, clock } = fakeWorld(FAKE_START);
  const store = await devices(world, "/devbox");
  const pairing = await store.pair(
    store.start().code,
    base64UrlOf((await world.crypto.mint("sign")).public),
    "Android",
  );
  if (pairing.kind !== "paired") throw new Error(pairing.why);
  const id = pairing.device.id;
  await store.subscribe(id, { kind: "fcm", token: "phone", key });
  const presence = activity(clock);
  const delivered: (string | null)[] = [];
  const sending: Providers = {
    configured: () => true,
    send: async (_kind, _token, ticket) => {
      delivered.push(await openTicket(world.crypto, key, ticket));
      return "sent";
    },
  };
  const dispatch = notifications(world, () => store, presence.active, sending);
  const tasks: Array<(signal: AbortSignal) => Promise<void>> = [];
  const shown = (data: Data) =>
    dispatch(
      () => data,
      (job) => tasks.push(job),
    );
  const data = fixture();
  const changed = (asks: Changed[]) =>
    shown({
      ...data,
      asks: asks.map(({ overdue, ...ask }) =>
        overdueAs({ ...data.asks[0]!, ...ask }, overdue),
      ),
    });
  const start = () =>
    Promise.all(
      tasks.splice(0).map((job) => job(new AbortController().signal)),
    );
  const drain = async () => {
    const work = start();
    clock.advance(3000);
    await work;
  };
  return {
    start,
    changed,
    shown,
    drain,
    store,
    presence,
    delivered,
    clock,
    id,
    sending,
  };
};

test("a devbox pushes each fresh ask to the phone with no Mac, skips the opening set, and cancels answered questions", async () => {
  const s = await scene();
  s.changed([moss]);
  s.changed([moss, wren]);
  s.changed([moss, wren]);
  await s.drain();
  expect(s.delivered).toEqual([wren.from]);
  s.changed([moss, { ...wren, overdue: true }]);
  s.changed([moss]);
  await s.drain();
  expect(s.delivered).toEqual([wren.from]);
});

test("any local or linked active window suppresses push, a stale heartbeat expires and revocation wins during delivery", async () => {
  const s = await scene();
  s.changed([]);
  s.changed([moss]);
  s.presence.touch();
  s.changed([moss, wren]);
  const waiting = s.start();
  s.clock.advance(3000);
  await Promise.resolve();
  expect(s.delivered).toEqual([]);
  s.changed([moss]);
  s.clock.advance(ACTIVE_FOR_MS);
  await waiting;
  expect(s.delivered).toEqual([moss.from]);
  s.changed([
    { ...moss, overdue: true },
    { ...wren, overdue: true },
  ]);
  await s.store.revoke(s.id);
  await s.drain();
  expect(s.delivered).toEqual([moss.from]);
});

test("an identical registration during reconnect preserves a pending push but replacing it cancels the old one", async () => {
  const s = await scene();
  s.changed([]);
  s.changed([moss]);
  await s.store.subscribe(s.id, { kind: "fcm", token: "phone", key });
  await s.drain();
  s.changed([moss, wren]);
  await s.store.subscribe(s.id, { kind: "fcm", token: "another", key });
  await s.drain();
  expect(s.delivered).toEqual([moss.from]);
});

test("a token refused by the provider is retired, without revoking the device", async () => {
  const s = await scene();
  s.sending.send = async () => "invalid";
  s.changed([]);
  s.changed([moss]);
  await s.drain();
  expect(s.store.list().map((one) => one.push.kind)).toEqual(["off"]);
});

test("push honours the snooze of the asking Tendy’s parent, including deadlines and the wake itself", async () => {
  const s = await scene();
  const data = fixture();
  const ask = data.asks[0]!;
  const sleeping = [{ garden: moss.from, until: "2026-11-14T12:00:00.000Z" }];
  s.shown({ ...data, asks: [], snoozes: sleeping });
  s.shown({ ...data, asks: [ask], snoozes: sleeping });
  await s.drain();
  const overdue = overdueAs(ask, true);
  s.shown({ ...data, asks: [overdue], snoozes: sleeping });
  await s.drain();
  s.shown({ ...data, asks: [overdue], snoozes: [] });
  await s.drain();
  expect(s.delivered).toEqual([]);
  s.shown({ ...data, asks: [overdue, data.asks[1]!] });
  await s.drain();
  expect(s.delivered).toEqual([data.asks[1]!.from]);
});

test("snoozing during the push grace period cancels delivery even when the garden wakes before the timer fires", async () => {
  const s = await scene();
  const data = fixture();
  s.shown({ ...data, asks: [] });
  s.shown(data);
  const work = s.start();
  s.shown({
    ...data,
    snoozes: [{ garden: moss.from, until: "2026-11-14T12:00:00.000Z" }],
  });
  s.shown(data);
  s.clock.advance(3000);
  await work;
  await s.drain();
  expect(s.delivered).toEqual([]);
});

test("a Tendy that stalls with no Tendy told is pushed once, like a fresh ask; one owed to a Tendy, or in a muted garden, is not", async () => {
  const s = await scene();
  const data = fixture();
  const otter = TendyId.spelled("t-dusk-otter");
  const stalled = (owedTo: string | null, at: string) => ({
    ...data,
    tendies: data.tendies.map((tendy) =>
      tendy.id === otter
        ? {
            ...tendy,
            state: {
              kind: "missed" as const,
              owes: "garden.leaveResult",
              owedTo,
              failure: "it went idle again with no result after its reminder",
              at,
            },
          }
        : tendy,
    ),
  });
  s.shown(data);
  s.shown(stalled("Juniper", "2026-11-11T11:30:00.000Z"));
  await s.drain();
  expect(s.delivered).toEqual([]);
  s.shown(stalled(null, "2026-11-11T11:31:00.000Z"));
  s.shown(stalled(null, "2026-11-11T11:31:00.000Z"));
  await s.drain();
  expect(s.delivered).toEqual([otter]);
  const muted = [{ garden: moss.from, until: "2026-11-14T12:00:00.000Z" }];
  s.shown({ ...stalled(null, "2026-11-11T11:40:00.000Z"), snoozes: muted });
  await s.drain();
  s.shown(stalled(null, "2026-11-11T11:40:00.000Z"));
  await s.drain();
  expect(s.delivered).toEqual([otter]);
});
