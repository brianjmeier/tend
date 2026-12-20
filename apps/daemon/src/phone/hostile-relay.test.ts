import { expect, test } from "bun:test";

import {
  LINE_REQUEST_BYTES_BOUND,
  lineControl,
} from "../../../../packages/protocol/src/phone";
import {
  ROUTE_PIPE_BACKLOG_CODE,
  ROUTE_PIPES_FULL_CODE,
  ROUTE_PIPES_PER_ROUTE,
  ROUTE_REFUSED_CODE,
  ROUTE_UNADMITTED_PIPES,
} from "../../../../packages/protocol/src/relay";
import { phoneHello } from "../../../../packages/protocol/src/seal";
import { BROKEN_CODE, REFUSED_CODE } from "./door";
import {
  dialledBy,
  greeted,
  sealedOn,
  type HostileRelay,
} from "./test-support/hostile-relay";
import { waitFor } from "./test-support/waits";

const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, at) => from + at);

const closedIds = (relay: HostileRelay, code: number): readonly number[] =>
  relay
    .closed()
    .filter((one) => one.code === code)
    .map((one) => one.id);

test("a relay that opens a pipe before its hello, or more strangers than a route holds, has each extra one closed at once, and the daemon seals only the ones it holds", async () => {
  const hostile = await dialledBy("sealed");
  hostile.relay.open(100);
  await waitFor(
    () => hostile.relay.closed().length,
    (length) => length === 1,
  );
  const beforeHello = [
    closedIds(hostile.relay, ROUTE_REFUSED_CODE),
    hostile.link.pipes(),
  ];
  await greeted(hostile);
  const { crypto } = hostile.fake.world;
  for (const id of range(1, 40)) {
    hostile.relay.open(id);
    hostile.relay.chunk(
      id,
      (await phoneHello(crypto, hostile.fingerprint)).hello,
    );
  }
  await waitFor(
    () =>
      range(1, ROUTE_UNADMITTED_PIPES).every(
        (id) => hostile.relay.toPipe(id).length >= 1,
      ),
    (all) => all,
  );
  await waitFor(
    () => hostile.relay.closed().length,
    (length) => length >= 33,
  );
  expect([
    beforeHello,
    closedIds(hostile.relay, ROUTE_PIPES_FULL_CODE),
    hostile.link.pipes(),
    range(ROUTE_UNADMITTED_PIPES + 1, 40).filter(
      (id) => hostile.relay.toPipe(id).length > 0,
    ),
  ]).toEqual([
    [[100], 0],
    range(ROUTE_UNADMITTED_PIPES + 1, 40),
    ROUTE_UNADMITTED_PIPES,
    [],
  ]);
});

test("a link holds at most as many pipes as a route has, however many the relay opens", async () => {
  const hostile = await dialledBy("admitting");
  await greeted(hostile);
  for (const id of range(1, 40)) hostile.relay.open(id);
  await waitFor(
    () => hostile.relay.closed().length,
    (length) => length >= 40 - ROUTE_PIPES_PER_ROUTE,
  );
  expect([
    hostile.link.pipes(),
    closedIds(hostile.relay, ROUTE_PIPES_FULL_CODE),
  ]).toEqual([ROUTE_PIPES_PER_ROUTE, range(ROUTE_PIPES_PER_ROUTE + 1, 40)]);
});

test("a stranger that declares a body is closed before a byte of it is held, and nothing is served", async () => {
  const hostile = await dialledBy("sealed");
  await greeted(hostile);
  hostile.relay.open(1);
  const seal = await sealedOn(hostile, 1);
  hostile.relay.chunk(
    1,
    await seal.seal(
      lineControl({
        kind: "request",
        id: 1,
        method: "POST",
        path: "/v1/rpc/tendies.list",
        bytes: LINE_REQUEST_BYTES_BOUND,
      }),
    ),
  );
  const closed = await waitFor(
    () => hostile.relay.closed(),
    (seen) => seen.length > 0,
  );
  expect([
    closed.map((one) => [one.id, one.code]),
    hostile.link.pipes(),
    hostile.served,
  ]).toEqual([[[1, REFUSED_CODE]], 0, []]);
});

test("a relay that replays a recorded line, its hello, its finish and its request, on a new pipe is welcomed afresh and has that pipe broken at the request, which is served once", async () => {
  const hostile = await dialledBy("sealed");
  await greeted(hostile);
  hostile.relay.open(1);
  const hello = await phoneHello(
    hostile.fake.world.crypto,
    hostile.fingerprint,
  );
  hostile.relay.chunk(1, hello.hello);
  const [welcome] = await waitFor(
    () => hostile.relay.toPipe(1),
    (sent) => sent.length >= 1,
  );
  const finished = await hello.finish(welcome!);
  hostile.relay.chunk(1, finished.finished);
  await waitFor(
    () => hostile.relay.toPipe(1),
    (sent) => sent.length >= 2,
  );
  const request = await finished.seal.seal(
    lineControl({
      kind: "request",
      id: 1,
      method: "GET",
      path: "/v1/health",
      bytes: 0,
    }),
  );
  hostile.relay.chunk(1, request);
  await waitFor(
    () => hostile.served.length,
    (served) => served === 1,
  );
  hostile.relay.open(2);
  hostile.relay.chunk(2, hello.hello);
  const [rewelcome] = await waitFor(
    () => hostile.relay.toPipe(2),
    (sent) => sent.length >= 1,
  );
  hostile.relay.chunk(2, finished.finished);
  hostile.relay.chunk(2, request);
  const closed = await waitFor(
    () => hostile.relay.closed(),
    (seen) => seen.length > 0,
  );
  expect([
    Buffer.from(rewelcome!).equals(Buffer.from(welcome!)),
    closed.map((one) => [one.id, one.code]),
    hostile.served,
  ]).toEqual([false, [[2, BROKEN_CODE]], ["/v1/health"]]);
});

test("a relay that sends frames without waiting for acks has the pipe closed once more than the backlog is unread", async () => {
  const hostile = await dialledBy("sealed");
  await greeted(hostile);
  hostile.relay.open(1);
  await sealedOn(hostile, 1);
  const frame = new Uint8Array(3 * 1024 * 1024);
  for (let at = 0; at < 3; at += 1) hostile.relay.chunk(1, frame);
  const closed = await waitFor(
    () => hostile.relay.closed(),
    (seen) => seen.length > 0,
  );
  expect([
    closed.map((one) => [one.id, one.code]),
    hostile.link.pipes(),
  ]).toEqual([[[1, ROUTE_PIPE_BACKLOG_CODE]], 0]);
});
