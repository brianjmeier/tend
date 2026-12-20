import { expect, test } from "bun:test";

import { FAKE_START, fakeWorld } from "../../world/src/fake";
import {
  SIGNATURE_BYTES,
  SIGN_PUBLIC_BYTES,
  type KeyPair,
} from "../../world/src/index";
import { base64UrlOf, fromBase64Url } from "./keys";
import {
  ROUTE_CONTROL_FRAME_BOUND,
  ROUTE_PIPE_ACK_BYTES,
  ROUTE_PIPE_BACKLOG_BOUND,
  ackBatcher,
  claimMessage,
  decodeChunk,
  encodeChunk,
  encodePipeAck,
  encodeRouteControl,
  isRouteId,
  isRouteNonce,
  parsePipeAck,
  parseRouteControl,
  parseRoutePath,
  routeBase,
  routeIdOf,
  routePath,
  signClaim,
  verifyClaim,
  type RouteClaim,
  type RouteControl,
} from "./relay";

const HOST = "relay.example";
const NONCE = "a".repeat(43);
const OTHER_NONCE = "b".repeat(43);

const world = () => fakeWorld(FAKE_START).world;

const routeOf = (
  crypto: ReturnType<typeof world>["crypto"],
  key: KeyPair,
): Promise<string> => routeIdOf(crypto, key.public);

test("a route id is 26 base32 letters, the same for a key and another for another key", async () => {
  const { crypto } = world();
  const first = await crypto.mint("sign");
  const second = await crypto.mint("sign");
  const id = await routeOf(crypto, first);
  expect(id).toMatch(/^[a-z2-7]{26}$/);
  expect(isRouteId(id)).toBe(true);
  expect(await routeOf(crypto, first)).toBe(id);
  expect(await routeOf(crypto, second)).not.toBe(id);
  expect(isRouteId("A".repeat(26))).toBe(false);
  expect(isRouteId("a".repeat(25))).toBe(false);
  expect(isRouteId(26)).toBe(false);
});

test("a fixed public key hashes to its known route id", async () => {
  const publicKey = Uint8Array.from(
    { length: SIGN_PUBLIC_BYTES },
    (_, at) => at % 251,
  );
  expect(await routeIdOf(world().crypto, publicKey)).toBe(
    "asrysykxulf4c4h2eoj2twdjnw",
  );
});

test("a claim message names the relay's host", () => {
  expect(claimMessage("relay.example", NONCE, "a".repeat(26))).toBe(
    `tend-route-claim/3.relay.example.${NONCE}.${"a".repeat(26)}`,
  );
});

test("a claim is signed and checked only over a 43-character base64url nonce", async () => {
  expect(isRouteNonce(NONCE)).toBe(true);
  expect(isRouteNonce("a".repeat(42))).toBe(false);
  expect(isRouteNonce("a".repeat(44))).toBe(false);
  for (const bad of [".", "=", "+", "/"])
    expect(isRouteNonce(`a${bad}${"a".repeat(41)}`)).toBe(false);
  const { crypto } = world();
  const key = await crypto.mint("sign");
  const route = await routeOf(crypto, key);
  const dotted = `a.${"a".repeat(41)}`;
  await expect(signClaim(crypto, key, HOST, dotted, route)).rejects.toThrow(
    "a nonce of the relay's shape",
  );
  const claim = await signClaim(crypto, key, HOST, NONCE, route);
  expect(await verifyClaim(crypto, HOST, route, dotted, claim)).toBe(false);
});

test("a claim signed by the route's own key holds, carries only the public half, and its signature is an ML-DSA-65 one", async () => {
  const { crypto } = world();
  const key = await crypto.mint("sign");
  const route = await routeOf(crypto, key);
  const claim = await signClaim(crypto, key, HOST, NONCE, route);
  expect(claim.publicKey).toBe(base64UrlOf(key.public));
  expect(fromBase64Url(claim.signature)?.length).toBe(SIGNATURE_BYTES);
  expect(encodeRouteControl(claim).length).toBeLessThan(
    ROUTE_CONTROL_FRAME_BOUND,
  );
  expect(await verifyClaim(crypto, HOST, route, NONCE, claim)).toBe(true);
});

test("a claim signed for one relay is refused by another", async () => {
  const { crypto } = world();
  const key = await crypto.mint("sign");
  const route = await routeOf(crypto, key);
  const claim = await signClaim(crypto, key, "relay-a.example", NONCE, route);
  expect(
    await verifyClaim(crypto, "relay-a.example", route, NONCE, claim),
  ).toBe(true);
  expect(
    await verifyClaim(crypto, "relay-b.example", route, NONCE, claim),
  ).toBe(false);
});

test("a claim is refused for another route, another nonce, a key that does not hash to the route, a key that is not one, a bad signature, and a host that is not one", async () => {
  const { crypto } = world();
  const key = await crypto.mint("sign");
  const other = await crypto.mint("sign");
  const route = await routeOf(crypto, key);
  const otherRoute = await routeOf(crypto, other);
  const claim = await signClaim(crypto, key, HOST, NONCE, route);
  expect(await verifyClaim(crypto, HOST, otherRoute, NONCE, claim)).toBe(false);
  expect(await verifyClaim(crypto, HOST, route, OTHER_NONCE, claim)).toBe(
    false,
  );
  expect(
    await verifyClaim(
      crypto,
      HOST,
      route,
      NONCE,
      await signClaim(crypto, other, HOST, NONCE, otherRoute),
    ),
  ).toBe(false);
  const swapped: RouteClaim = {
    ...claim,
    publicKey: base64UrlOf(other.public),
  };
  expect(await verifyClaim(crypto, HOST, route, NONCE, swapped)).toBe(false);
  for (const publicKey of [
    claim.publicKey.slice(0, -2),
    `${claim.publicKey}A`,
    base64UrlOf(key.secret),
  ])
    expect(
      await verifyClaim(crypto, HOST, route, NONCE, { ...claim, publicKey }),
    ).toBe(false);
  for (const signature of [
    "not base64!!",
    "",
    "AAAA",
    "=",
    `${claim.signature}=`,
    claim.signature.slice(0, -2),
  ]) {
    expect(
      await verifyClaim(crypto, HOST, route, NONCE, { ...claim, signature }),
    ).toBe(false);
  }
  for (const host of ["", "/", "relay.example/other"])
    expect(await verifyClaim(crypto, host, route, NONCE, claim)).toBe(false);
});

test("route paths parse only in their exact forms", () => {
  const route = "a".repeat(26);
  expect(routePath(route, "endpoint")).toBe(`/r/${route}/endpoint`);
  expect(routePath(route, "pipe")).toBe(`/r/${route}/pipe`);
  expect(routeBase(route)).toBe(`/r/${route}`);
  expect(parseRoutePath(`/r/${route}/endpoint`)).toEqual({
    route,
    door: "endpoint",
  });
  expect(parseRoutePath(`/r/${route}/pipe`)).toEqual({ route, door: "pipe" });
  expect(parseRoutePath(`/r/${route}/`)).toEqual({ route, door: "page" });
  expect(parseRoutePath(`/r/${route}`)).toEqual({ route, door: "page" });
  const refused = [
    `/r/${"a".repeat(25)}/pipe`,
    `/r/${route}/pipe/`,
    `/h/${route}/pipe`,
    `/r/${route}/other`,
    `/r/${route}/pipe/extra`,
    `/r/${route.toUpperCase()}/pipe`,
    `/r/${route}/Endpoint`,
  ];
  for (const path of refused) expect(parseRoutePath(path)).toBeNull();
});

test("route controls parse only in their exact shapes", async () => {
  const { crypto } = world();
  const key = await crypto.mint("sign");
  const route = await routeOf(crypto, key);
  const claim = await signClaim(crypto, key, HOST, NONCE, route);
  const accepted: RouteControl[] = [
    { t: "challenge", nonce: NONCE },
    claim,
    { t: "hello", origin: "https://relay.example", base: `/r/${route}` },
    { t: "ping", nonce: 3 },
    { t: "pong", nonce: 3 },
    { t: "pipe-open", id: 7 },
    { t: "pipe-close", id: 7, code: 1000, reason: "done" },
    { t: "pipe-ack", id: 3, bytes: 10 },
    { t: "pipe-admitted", id: 3 },
    { t: "refused", reason: "no room" },
  ];
  for (const control of accepted) {
    expect(parseRouteControl(encodeRouteControl(control))).toEqual(control);
    expect(
      parseRouteControl(JSON.stringify({ ...control, extra: 1 })),
    ).toBeNull();
  }
  const refused = [
    { t: "ping", nonce: 1.5 },
    { t: "pong", nonce: Number.MAX_SAFE_INTEGER + 1 },
    { t: "pipe-open", id: -1 },
    { t: "pipe-open", id: 2 ** 32 },
    { t: "pipe-close", id: 1, code: 999, reason: "x" },
    { t: "pipe-close", id: 1, code: 5000, reason: "x" },
    { t: "pipe-ack", id: 3, bytes: 0 },
    { t: "hello", origin: "o", base: "b", version: "v" },
    { t: "challenge", nonce: "n".repeat(4097) },
    { t: "refused", reason: "r".repeat(4097) },
    { t: "claim", publicKey: claim.publicKey, signature: "s", extra: 1 },
    {
      t: "claim",
      publicKey: claim.publicKey.slice(1),
      signature: claim.signature,
    },
    {
      t: "claim",
      publicKey: claim.publicKey,
      signature: claim.signature.slice(1),
    },
    { t: "unknown" },
  ];
  for (const control of refused)
    expect(parseRouteControl(JSON.stringify(control))).toBeNull();
  expect(parseRouteControl("not json")).toBeNull();
  expect(parseRouteControl("[]")).toBeNull();
  expect(
    parseRouteControl("x".repeat(ROUTE_CONTROL_FRAME_BOUND + 1)),
  ).toBeNull();
});

test("a pipe acknowledgement is one positive count within the backlog bound, in either key order", () => {
  expect(parsePipeAck(encodePipeAck(65_620))).toBe(65_620);
  expect(parsePipeAck('{"bytes":65620,"t":"ack"}')).toBe(65_620);
  for (const text of [
    '{"t":"ack","bytes":0}',
    `{"t":"ack","bytes":${ROUTE_PIPE_BACKLOG_BOUND + 1}}`,
    '{"t":"ack","bytes":1,"id":2}',
    '{"t":"nak","bytes":1}',
    "ack",
    '{"t":"ack","bytes":1.5}',
  ]) {
    expect(parsePipeAck(text)).toBeNull();
  }
});

test("a chunk toward an endpoint is its pipe's id in four bytes, then the bytes", () => {
  const chunk = encodeChunk(258, Uint8Array.from([9, 8]));
  expect([...chunk]).toEqual([0, 0, 1, 2, 9, 8]);
  expect(decodeChunk(chunk)).toEqual({
    id: 258,
    data: Uint8Array.from([9, 8]),
  });
  expect(decodeChunk(chunk.subarray(1))).toEqual({
    id: 0x00010209,
    data: Uint8Array.from([8]),
  });
  expect(decodeChunk(Uint8Array.from([0, 0, 1]))).toBeNull();
});

test("acks are sent in batches of at least 64 KiB, carrying every byte read, so a pipe never holds more than its bound unacknowledged", () => {
  const sent: number[] = [];
  const read = ackBatcher((bytes) => sent.push(bytes));
  read(ROUTE_PIPE_ACK_BYTES - 1);
  expect(sent).toEqual([]);
  read(2);
  read(ROUTE_PIPE_ACK_BYTES * 3);
  expect(sent).toEqual([ROUTE_PIPE_ACK_BYTES + 1, ROUTE_PIPE_ACK_BYTES * 3]);
  expect(sent.every((bytes) => bytes <= ROUTE_PIPE_BACKLOG_BOUND)).toBe(true);
});
