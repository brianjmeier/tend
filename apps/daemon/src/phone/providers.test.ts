import { describe, expect, test } from "bun:test";
import { generateKeyPairSync, verify, type KeyObject } from "node:crypto";

import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import type { HttpAnswer } from "../../../../packages/world/src/index";
import {
  APNS_ALERT,
  APP_ID,
  BEARER_LIFE_MS,
  GOOGLE_TOKEN_URL,
  providers,
} from "./providers";

const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
const ec = generateKeyPairSync("ec", { namedCurve: "P-256" });
const pemOf = (key: KeyObject): string =>
  key.export({ type: "pkcs8", format: "pem" }).toString();

const bytes = (words: string): Uint8Array => new TextEncoder().encode(words);
const text = (body: Uint8Array): string => new TextDecoder().decode(body);
const answer = (status: number, body: unknown): HttpAnswer => ({
  kind: "response",
  status,
  headers: [],
  body: bytes(JSON.stringify(body)),
});
const live = (): AbortSignal => new AbortController().signal;

const FCM_TOKEN = "fcm-device-token";
const APNS_TOKEN = "ab".repeat(32);
const TICKET = "sealed-ticket-bytes";
const SEND_URL =
  "https://fcm.googleapis.com/v1/projects/tend-test/messages:send";

const jwtParts = (jwt: string, publicKey: KeyObject) => {
  const [header = "", claims = "", signature = ""] = jwt.split(".");
  const decoded = (part: string): unknown =>
    JSON.parse(Buffer.from(part, "base64url").toString());
  const signed = verify(
    "sha256",
    Buffer.from(`${header}.${claims}`),
    { key: publicKey, dsaEncoding: "ieee-p1363" },
    Buffer.from(signature, "base64url"),
  );
  return { header: decoded(header), claims: decoded(claims), signed };
};

const fcmSetUp = async (): Promise<FakeWorld> => {
  const fake = fakeWorld(FAKE_START);
  fake.env.set("TEND_FCM_CREDENTIALS", "/admin/fcm.json");
  await fake.files.writePrivate(
    "/admin/fcm.json",
    bytes(
      JSON.stringify({
        project_id: "tend-test",
        client_email: "push@tend-test.iam",
        private_key: pemOf(rsa.privateKey),
      }),
    ),
  );
  return fake;
};

const granted = (fake: FakeWorld, bearer: string): void =>
  fake.http.respond(
    "POST",
    GOOGLE_TOKEN_URL,
    answer(200, { access_token: bearer, expires_in: 3599 }),
  );
const fcmError = (status: number, errorCode: string): HttpAnswer =>
  answer(status, {
    error: {
      code: status,
      details: [
        {
          "@type": "type.googleapis.com/google.firebase.fcm.v1.FcmError",
          errorCode,
        },
      ],
    },
  });

const apnsSetUp = async (): Promise<FakeWorld> => {
  const fake = fakeWorld(FAKE_START);
  fake.env.set("TEND_APNS_TEAM_ID", "TEAM123456");
  fake.env.set("TEND_APNS_KEY_ID", "KEY1234567");
  fake.env.set("TEND_APNS_KEY_FILE", "/admin/apns.p8");
  await fake.files.writePrivate("/admin/apns.p8", bytes(pemOf(ec.privateKey)));
  return fake;
};

const apnsAnswers = (
  fake: FakeWorld,
  status: number,
  body: string,
  code = 0,
): void =>
  fake.processes.scriptOnce("curl", ["-q"], {
    kind: "ends",
    output: {
      exit: { kind: "code", code },
      stdout: bytes(`${body}\n${status}`),
      stderr: new Uint8Array(),
    },
  });

const curlConfigs = (fake: FakeWorld): string[] =>
  fake.processes.ran().map((ran) => text(ran.stdin));
const configValue = (config: string, key: string): string[] =>
  config
    .split("\n")
    .filter((line) => line.startsWith(`${key} = `))
    .map((line) => JSON.parse(line.slice(key.length + 3)) as string);

describe("push providers", () => {
  test("a provider is configured only when every setting it needs is set, and an unknown APNs environment is not configured", async () => {
    const bare = fakeWorld(FAKE_START);
    expect([
      providers(bare.world).configured("fcm"),
      providers(bare.world).configured("apns"),
    ]).toEqual([false, false]);
    const fcm = await fcmSetUp();
    expect([
      providers(fcm.world).configured("fcm"),
      providers(fcm.world).configured("apns"),
    ]).toEqual([true, false]);
    const partial = fakeWorld(FAKE_START);
    partial.env.set("TEND_APNS_TEAM_ID", "TEAM123456");
    partial.env.set("TEND_APNS_KEY_ID", "KEY1234567");
    expect(providers(partial.world).configured("apns")).toBe(false);
    const apns = await apnsSetUp();
    expect(providers(apns.world).configured("apns")).toBe(true);
    apns.env.set("TEND_APNS_ENVIRONMENT", "staging");
    expect(providers(apns.world).configured("apns")).toBe(false);
  });

  test("FCM exchanges a signed service-account assertion once, then sends only the ticket as high-priority data with no notification", async () => {
    const fake = await fcmSetUp();
    granted(fake, "google-bearer");
    fake.http.respond(
      "POST",
      SEND_URL,
      answer(200, { name: "projects/tend-test/messages/1" }),
    );
    fake.http.respond(
      "POST",
      SEND_URL,
      answer(200, { name: "projects/tend-test/messages/2" }),
    );
    const push = providers(fake.world);
    expect([
      await push.send("fcm", FCM_TOKEN, TICKET, live()),
      await push.send("fcm", FCM_TOKEN, TICKET, live()),
    ]).toEqual(["sent", "sent"]);
    const [exchange, ...sends] = fake.http.sent();
    expect(exchange?.url).toBe(GOOGLE_TOKEN_URL);
    const assertion =
      new URLSearchParams(text(exchange?.body ?? new Uint8Array())).get(
        "assertion",
      ) ?? "";
    const issued = FAKE_START / 1000;
    expect(jwtParts(assertion, rsa.publicKey)).toEqual({
      header: { alg: "RS256", typ: "JWT" },
      claims: {
        iss: "push@tend-test.iam",
        scope: "https://www.googleapis.com/auth/firebase.messaging",
        aud: GOOGLE_TOKEN_URL,
        iat: issued,
        exp: issued + 3600,
      },
      signed: true,
    });
    expect(
      sends.map((sent) => [
        sent.url,
        sent.headers.find(([name]) => name === "authorization")?.[1],
        JSON.parse(text(sent.body)),
      ]),
    ).toEqual(
      [1, 2].map(() => [
        SEND_URL,
        "Bearer google-bearer",
        {
          message: {
            token: FCM_TOKEN,
            data: { ticket: TICKET },
            android: { priority: "HIGH", ttl: "300s" },
          },
        },
      ]),
    );
  });

  test("FCM mints a new bearer once the kept one ages out, and after a 401", async () => {
    const fake = await fcmSetUp();
    granted(fake, "first");
    granted(fake, "second");
    granted(fake, "third");
    fake.http.respond("POST", SEND_URL, answer(200, {}));
    fake.http.respond("POST", SEND_URL, answer(401, { error: { code: 401 } }));
    fake.http.respond("POST", SEND_URL, answer(200, {}));
    const push = providers(fake.world);
    expect(await push.send("fcm", FCM_TOKEN, TICKET, live())).toBe("sent");
    fake.clock.advance(BEARER_LIFE_MS);
    expect(await push.send("fcm", FCM_TOKEN, TICKET, live())).toBe("retry");
    expect(await push.send("fcm", FCM_TOKEN, TICKET, live())).toBe("sent");
    const bearers = fake.http
      .sent()
      .filter((sent) => sent.url === SEND_URL)
      .map(
        (sent) => sent.headers.find(([name]) => name === "authorization")?.[1],
      );
    expect(bearers).toEqual(["Bearer first", "Bearer second", "Bearer third"]);
  });

  test("FCM calls a stale, malformed or foreign token invalid, and anything else a retry", async () => {
    const fake = await fcmSetUp();
    granted(fake, "google-bearer");
    const answers: HttpAnswer[] = [
      fcmError(404, "UNREGISTERED"),
      fcmError(400, "INVALID_ARGUMENT"),
      fcmError(403, "SENDER_ID_MISMATCH"),
      answer(403, { error: { code: 403, status: "PERMISSION_DENIED" } }),
      fcmError(429, "QUOTA_EXCEEDED"),
      fcmError(503, "UNAVAILABLE"),
      { kind: "response", status: 500, headers: [], body: bytes("not json") },
      { kind: "broken", why: "reset" },
    ];
    answers.forEach((one) => fake.http.respond("POST", SEND_URL, one));
    const push = providers(fake.world);
    const results = [];
    for (const _ of answers)
      results.push(await push.send("fcm", FCM_TOKEN, TICKET, live()));
    expect(results).toEqual([
      "invalid",
      "invalid",
      "invalid",
      "retry",
      "retry",
      "retry",
      "retry",
      "retry",
    ]);
  });

  test("FCM retries when it is not configured, its credentials are unreadable, or Google refuses them", async () => {
    expect(
      await providers(fakeWorld(FAKE_START).world).send(
        "fcm",
        FCM_TOKEN,
        TICKET,
        live(),
      ),
    ).toBe("retry");
    const unreadable = await fcmSetUp();
    await unreadable.files.writePrivate("/admin/fcm.json", bytes("{ not json"));
    const refused = await fcmSetUp();
    refused.http.respond(
      "POST",
      GOOGLE_TOKEN_URL,
      answer(400, { error: "invalid_grant" }),
    );
    expect([
      await providers(unreadable.world).send("fcm", FCM_TOKEN, TICKET, live()),
      await providers(refused.world).send("fcm", FCM_TOKEN, TICKET, live()),
    ]).toEqual(["retry", "retry"]);
    expect(refused.http.sent().map((sent) => sent.url)).toEqual([
      GOOGLE_TOKEN_URL,
    ]);
  });

  test("a send whose signal aborts rejects with its reason instead of answering", async () => {
    const fake = await fcmSetUp();
    granted(fake, "google-bearer");
    fake.http.respondNever("POST", SEND_URL);
    const stop = new AbortController();
    const sending = providers(fake.world).send(
      "fcm",
      FCM_TOKEN,
      TICKET,
      stop.signal,
    );
    stop.abort("shutting down");
    await expect(sending).rejects.toBe("shutting down");
  });

  test("APNs posts the alert and ticket over HTTP/2 through curl's stdin, keeping the token and the signed bearer out of argv", async () => {
    const fake = await apnsSetUp();
    apnsAnswers(fake, 200, "");
    expect(
      await providers(fake.world).send("apns", APNS_TOKEN, TICKET, live()),
    ).toBe("sent");
    const [ran] = fake.processes.ran();
    expect([ran?.program, ran?.args, ran?.env]).toEqual([
      "curl",
      ["-q", "--config", "-"],
      [],
    ]);
    const [config = ""] = curlConfigs(fake);
    expect(config.split("\n")).toContain("http2");
    expect(configValue(config, "url")).toEqual([
      `https://api.push.apple.com/3/device/${APNS_TOKEN}`,
    ]);
    expect(JSON.parse(configValue(config, "data-raw")[0] ?? "")).toEqual({
      aps: { alert: APNS_ALERT, sound: "default" },
      ticket: TICKET,
    });
    const headers = configValue(config, "header");
    expect(headers.slice(1)).toEqual([
      `apns-topic: ${APP_ID}`,
      "apns-push-type: alert",
      "apns-priority: 10",
      `apns-expiration: ${FAKE_START / 1000 + 300}`,
    ]);
    const bearer = headers[0]?.replace("authorization: bearer ", "") ?? "";
    expect(jwtParts(bearer, ec.publicKey)).toEqual({
      header: { kid: "KEY1234567", alg: "ES256", typ: "JWT" },
      claims: { iss: "TEAM123456", iat: FAKE_START / 1000 },
      signed: true,
    });
  });

  test("APNs reaches the sandbox host when the environment says so", async () => {
    const fake = await apnsSetUp();
    fake.env.set("TEND_APNS_ENVIRONMENT", "sandbox");
    apnsAnswers(fake, 200, "");
    await providers(fake.world).send("apns", APNS_TOKEN, TICKET, live());
    expect(configValue(curlConfigs(fake)[0] ?? "", "url")).toEqual([
      `https://api.sandbox.push.apple.com/3/device/${APNS_TOKEN}`,
    ]);
  });

  test("APNs calls a gone or bad token invalid, signs again after a refused bearer, and retries the rest", async () => {
    const fake = await apnsSetUp();
    apnsAnswers(
      fake,
      410,
      JSON.stringify({ reason: "Unregistered", timestamp: 1 }),
    );
    apnsAnswers(fake, 400, JSON.stringify({ reason: "BadDeviceToken" }));
    apnsAnswers(
      fake,
      400,
      JSON.stringify({ reason: "DeviceTokenNotForTopic" }),
    );
    apnsAnswers(fake, 400, JSON.stringify({ reason: "PayloadTooLarge" }));
    apnsAnswers(fake, 403, JSON.stringify({ reason: "ExpiredProviderToken" }));
    apnsAnswers(fake, 429, JSON.stringify({ reason: "TooManyRequests" }));
    apnsAnswers(fake, 0, "", 6);
    const push = providers(fake.world);
    const results = [];
    for (const _ of Array.from({ length: 7 }))
      results.push(await push.send("apns", APNS_TOKEN, TICKET, live()));
    expect(results).toEqual([
      "invalid",
      "invalid",
      "invalid",
      "retry",
      "retry",
      "retry",
      "retry",
    ]);
    const bearers = curlConfigs(fake).map(
      (config) => configValue(config, "header")[0],
    );
    expect([
      new Set(bearers.slice(0, 5)).size,
      bearers[5] === bearers[4],
    ]).toEqual([1, false]);
  });

  test("APNs never hands curl a token that is not one, and retries without its key", async () => {
    const fake = await apnsSetUp();
    const push = providers(fake.world);
    expect(
      await push.send(
        "apns",
        `${APNS_TOKEN}"\nurl = "https://elsewhere`,
        TICKET,
        live(),
      ),
    ).toBe("invalid");
    await fake.files.remove("/admin/apns.p8");
    expect(await push.send("apns", APNS_TOKEN, TICKET, live())).toBe("retry");
    expect(fake.processes.ran()).toEqual([]);
  });
});

test("an installed daemon sends an Android address and its encrypted ticket without a Firebase account or a redirect", async () => {
  const { http, world } = fakeWorld(FAKE_START);
  const push = providers(world);
  expect(push.configured("hosted")).toBe(true);
  const url = "https://tend-alerts-f764d0cb.vercel.app/api/push";
  const address = "a".repeat(240);
  const ticket = "t".repeat(208);
  for (const [code, delivery] of [
    [202, "sent"],
    [410, "invalid"],
    [503, "retry"],
    [302, "retry"],
  ] as const) {
    http.respond("POST", url, answer(code, {}));
    expect(await push.send("hosted", address, ticket, live())).toBe(delivery);
  }
  for (const request of http.sent()) {
    expect(request.url).toBe(url);
    expect(request.redirects).toBe("answer");
    expect(JSON.parse(text(request.body))).toEqual({ address, ticket });
  }
});
