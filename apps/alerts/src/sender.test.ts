import { expect, test } from "bun:test";

import { sender } from "./sender";

const token = "phone:" + "p".repeat(156);
const challenge = "10b6936b-e92d-4611-9663-10621d115a3a";
const ticket = "T".repeat(208);
const key = "5a".repeat(32);
const registration = { token, challenge };

const bench = () => {
  const sent: {
    url: string;
    body: Record<string, unknown>;
    bearer: string | null;
  }[] = [];
  let result = Response.json({ name: "accepted" });
  let at = 10_000;
  const handle = sender({
    now: () => at,
    nonce: () => new Uint8Array(12).fill(9),
    key,
    post: async (url, body, bearer) => {
      sent.push({ url, body, bearer });
      if (url.startsWith("https://sts.googleapis.com/"))
        return Response.json({ access_token: "federated" });
      if (url.startsWith("https://iamcredentials.googleapis.com/"))
        return Response.json({ accessToken: "short-lived" });
      return result.clone();
    },
  });
  const send = async (value: unknown, identity = "production") =>
    handle(
      new Request("https://example.test/api/push", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(value),
      }),
      identity,
    );
  return {
    send,
    sent,
    advance: (ms: number) => {
      at += ms;
    },
    reply: (r: Response) => {
      result = r;
    },
  };
};

test("only Firebase delivers the address to the requesting phone and only that address can send a ticket", async () => {
  const { send, sent } = bench();
  const result = await send(registration);
  expect([result.status, await result.text()]).toEqual([202, ""]);
  expect(sent[0]?.body.subjectToken).toBe("production");
  expect(sent[1]?.bearer).toBe("federated");
  const first = sent[2]!;
  const { message } = first.body as {
    message: {
      data: { address: string; challenge: string };
      token: string;
      android: { priority: string; ttl: string };
    };
  };
  const { address } = message.data;
  expect(address).not.toContain(token);
  expect(first.bearer).toBe("short-lived");
  expect(message).toEqual({
    token,
    data: { address, challenge },
    android: { priority: "NORMAL", ttl: "300s" },
  });
  expect((await send({ address, ticket })).status).toBe(202);
  expect(sent).toHaveLength(4);
  expect(sent[3]!.body).toEqual({
    message: {
      token,
      data: { ticket },
      android: { priority: "HIGH", ttl: "300s" },
    },
  });
  expect(
    (await send({ address: "A".repeat(address.length), ticket })).status,
  ).toBe(410);
  expect(sent).toHaveLength(4);
});

test("the sender accepts no text, arbitrary notification, topic, unsealed token or malformed ticket", async () => {
  const { send, sent } = bench();
  for (const input of [
    { token, ticket },
    { ...registration, notification: { title: "hello" } },
    { token: "/topics/all", challenge },
    { token, challenge: "bad" },
    { address: token, ticket },
    { address: "a".repeat(250), ticket: "message" },
    null,
    { token: "p".repeat(5000), challenge },
  ])
    expect((await send(input)).status).toBe(400);
  expect((await send(registration, "")).status).toBe(503);
  expect(sent).toEqual([]);
});

test("rejects repeated registration for the same phone and releases it later", async () => {
  const { send, advance } = bench();
  expect((await send(registration)).status).toBe(202);
  expect((await send(registration)).status).toBe(429);
  advance(61_000);
  expect((await send(registration)).status).toBe(202);
});

test("sender failures are retryable and inactive phones are retired without leaking upstream errors", async () => {
  const { send, reply, advance } = bench();
  reply(Response.json({ error: { message: token } }, { status: 503 }));
  const failed = await send(registration);
  expect([failed.status, await failed.text()]).toEqual([503, ""]);
  advance(61_000);
  reply(
    Response.json(
      { error: { details: [{ errorCode: "UNREGISTERED" }] } },
      { status: 404 },
    ),
  );
  expect((await send(registration)).status).toBe(410);
});
