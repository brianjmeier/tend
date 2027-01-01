import { createCipheriv, createDecipheriv, createHash } from "node:crypto";

import {
  ANDROID_ADDRESS,
  ANDROID_PROJECT,
  FCM_SCOPE,
  fcmMessage,
  fcmUrl,
  retiredByFcm,
} from "../../../packages/protocol/src/android-alerts";

type Ports = {
  readonly key: string;
  readonly now: () => number;
  readonly nonce: () => Uint8Array;
  readonly post: (
    url: string,
    body: Record<string, unknown>,
    bearer: string | null,
  ) => Promise<Response>;
};

const AUDIENCE =
  "//iam.googleapis.com/projects/602754262978/locations/global/workloadIdentityPools/tend-host/providers/vercel";
const ACCOUNT = "alerts@" + ANDROID_PROJECT + ".iam.gserviceaccount.com";
const IAM =
  "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/" +
  ACCOUNT +
  ":generateAccessToken";
const TOKEN = /^[A-Za-z0-9_:.-]{64,1024}$/;
const CHALLENGE = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const TICKET = /^[A-Za-z0-9_-]{208}$/;

const response = (status: number) =>
  new Response(null, { status, headers: { "cache-control": "no-store" } });

const read = async (res: Response, key: string): Promise<string> => {
  if (!res.ok) throw new Error("Google could not authorize this sender");
  const data = await res.json();
  const value = data?.[key];
  if (typeof value !== "string" || !value)
    throw new Error("Missing access token");
  return value;
};

const exchange = async (post: Ports["post"], subjectToken: string) => {
  const federated = await read(
    await post(
      "https://sts.googleapis.com/v1/token",
      {
        audience: AUDIENCE,
        grantType: "urn:ietf:params:oauth:grant-type:token-exchange",
        requestedTokenType: "urn:ietf:params:oauth:token-type:access_token",
        scope: "https://www.googleapis.com/auth/cloud-platform",
        subjectTokenType: "urn:ietf:params:oauth:token-type:jwt",
        subjectToken,
      },
      null,
    ),
    "access_token",
  );
  return read(
    await post(IAM, { scope: [FCM_SCOPE], lifetime: "900s" }, federated),
    "accessToken",
  );
};

const addressOf = (key: Buffer, nonce: Uint8Array, token: string) => {
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  return Buffer.concat([
    nonce,
    cipher.update(token, "utf8"),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64url");
};

const open = (key: Buffer, address: string): string | null => {
  try {
    const data = Buffer.from(address, "base64url");
    if (data.toString("base64url") !== address) return null;
    const cipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
    cipher.setAuthTag(data.subarray(-16));
    const token = Buffer.concat([
      cipher.update(data.subarray(12, -16)),
      cipher.final(),
    ]).toString("utf8");
    return TOKEN.test(token) ? token : null;
  } catch {
    return null;
  }
};

export const sender = ({ key, now, nonce, post }: Ports) => {
  const secret = Buffer.from(key, "hex");
  let expires = 0;
  let authorization: Promise<string> | null = null;
  let minute = 0;
  const counts = new Map<string, number>();
  const limited = (token: string, register: boolean) => {
    if (now() >= minute) {
      counts.clear();
      minute = now() + 60_000;
    }
    const id =
      createHash("sha256").update(token).digest("hex") +
      (register ? "register" : "send");
    const n = counts.get(id) ?? 0;
    if (n >= (register ? 1 : 60) || counts.size >= 2048) return true;
    counts.set(id, n + 1);
    return false;
  };

  return async (request: Request, identity: string): Promise<Response> => {
    if (request.method !== "POST") return response(405);
    if (!identity || secret.length !== 32) return response(503);
    if (
      request.headers.get("content-type")?.split(";")[0] !==
        "application/json" ||
      Number(request.headers.get("content-length")) > 2048
    )
      return response(400);
    const raw = await request.text().catch(() => "");
    if (raw.length > 2048) return response(400);
    let input: unknown;
    try {
      input = JSON.parse(raw);
    } catch {
      return response(400);
    }
    if (!input || typeof input !== "object" || Object.keys(input).length !== 2)
      return response(400);
    let message: ReturnType<typeof fcmMessage>;
    if (
      "token" in input &&
      typeof input.token === "string" &&
      TOKEN.test(input.token) &&
      "challenge" in input &&
      typeof input.challenge === "string" &&
      CHALLENGE.test(input.challenge)
    ) {
      if (limited(input.token, true)) return response(429);
      message = fcmMessage(input.token, {
        address: addressOf(secret, nonce(), input.token),
        challenge: input.challenge,
      });
    } else if (
      "address" in input &&
      typeof input.address === "string" &&
      ANDROID_ADDRESS.test(input.address) &&
      "ticket" in input &&
      typeof input.ticket === "string" &&
      TICKET.test(input.ticket)
    ) {
      const token = open(secret, input.address);
      if (token === null) return response(410);
      if (limited(token, false)) return response(429);
      message = fcmMessage(token, { ticket: input.ticket });
    } else return response(400);
    if (!authorization || now() >= expires) {
      expires = now() + 14 * 60_000;
      authorization = exchange(post, identity);
    }
    const active = authorization;
    try {
      const answer = await post(fcmUrl(ANDROID_PROJECT), message, await active);
      if (answer.ok) return response(202);
      if (answer.status === 401 && authorization === active)
        authorization = null;
      return response(
        retiredByFcm(await answer.json().catch(() => null)) ? 410 : 503,
      );
    } catch {
      if (active === authorization) authorization = null;
      return response(503);
    }
  };
};
