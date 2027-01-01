import {
  ANDROID_SENDER,
  FCM_SCOPE,
  fcmMessage,
  fcmUrl,
  retiredByFcm,
} from "../../../../packages/protocol/src/android-alerts";
import type { HttpAnswer, World } from "../../../../packages/world/src/index";
import { signedJwt } from "../../../../packages/world/src/push-sign";

export type Provider = "apns" | "fcm" | "hosted";
export type Delivery = "sent" | "invalid" | "retry";

export type Providers = {
  configured(kind: Provider): boolean;
  send(
    provider: Provider,
    token: string,
    ticket: string,
    signal: AbortSignal,
  ): Promise<Delivery>;
};

type ProviderWorld = Pick<
  World,
  "files" | "env" | "clock" | "http" | "processes"
>;

export const APP_ID = "dev.tend.window";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const APNS_HOSTS = {
  production: "https://api.push.apple.com",
  sandbox: "https://api.sandbox.push.apple.com",
} as const;
export const APNS_ALERT = {
  title: "Tend",
  body: "A Tendy has a question.",
} as const;
export const BEARER_LIFE_MS = 50 * 60_000;

const APNS_STALE: readonly string[] = [
  "BadDeviceToken",
  "DeviceTokenNotForTopic",
  "Unregistered",
];
const APNS_TOKEN = /^(?:[a-f0-9]{2}){1,512}$/;

type ApnsHost = keyof typeof APNS_HOSTS;
type ApnsSetup = {
  readonly team: string;
  readonly key: string;
  readonly keyFile: string;
  readonly host: ApnsHost;
};
type FcmBearer = { readonly bearer: string; readonly project: string };

const utf8 = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
const asJson = (bytes: Uint8Array): unknown => {
  try {
    return JSON.parse(utf8(bytes));
  } catch {
    return null;
  }
};
const field = (value: unknown, name: string): unknown =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)[name]
    : undefined;
const textField = (value: unknown, name: string): string => {
  const found = field(value, name);
  if (typeof found !== "string" || found === "") throw new Error(`no ${name}`);
  return found;
};

const kept = <T>(
  clock: ProviderWorld["clock"],
  mint: (signal: AbortSignal) => Promise<T>,
) => {
  let held: { readonly value: T; readonly until: number } | null = null;
  return {
    get: async (signal: AbortSignal): Promise<T> => {
      if (held !== null && clock.now() < held.until) return held.value;
      const value = await mint(signal);
      held = { value, until: clock.now() + BEARER_LIFE_MS };
      return value;
    },
    drop: (): void => {
      held = null;
    },
  };
};

const apnsSetup = (env: ProviderWorld["env"]): ApnsSetup | null => {
  const [team, key, keyFile] = [
    env.var("TEND_APNS_TEAM_ID"),
    env.var("TEND_APNS_KEY_ID"),
    env.var("TEND_APNS_KEY_FILE"),
  ];
  const host = env.var("TEND_APNS_ENVIRONMENT") ?? "production";
  if (!team || !key || !keyFile || !Object.hasOwn(APNS_HOSTS, host))
    return null;
  return { team, key, keyFile, host: host as ApnsHost };
};

const configString = (value: string): string =>
  `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;

export const providers = (world: ProviderWorld): Providers => {
  const fcm = kept<FcmBearer>(world.clock, async (signal) => {
    const path = world.env.var("TEND_FCM_CREDENTIALS");
    if (path === null) throw new Error("fcm is not configured");
    const account = asJson(await world.files.read(path));
    const issued = Math.floor(world.clock.now() / 1000);
    const assertion = signedJwt(
      "RS256",
      textField(account, "private_key"),
      {},
      {
        iss: textField(account, "client_email"),
        scope: FCM_SCOPE,
        aud: GOOGLE_TOKEN_URL,
        iat: issued,
        exp: issued + 3600,
      },
    );
    const body = new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }).toString();
    const answer = await world.http.send(
      {
        method: "POST",
        url: GOOGLE_TOKEN_URL,
        socket: null,
        redirects: "answer",
        headers: [["content-type", "application/x-www-form-urlencoded"]],
        body: new TextEncoder().encode(body),
      },
      signal,
    );
    if (answer.kind !== "response" || answer.status !== 200)
      throw new Error("google refused the service account");
    return {
      bearer: textField(asJson(answer.body), "access_token"),
      project: textField(account, "project_id"),
    };
  });

  const apns = kept<string>(world.clock, async () => {
    const setup = apnsSetup(world.env);
    if (setup === null) throw new Error("apns is not configured");
    const pem = utf8(await world.files.read(setup.keyFile));
    return signedJwt(
      "ES256",
      pem,
      { kid: setup.key },
      { iss: setup.team, iat: Math.floor(world.clock.now() / 1000) },
    );
  });

  const toFcm = async (
    token: string,
    ticket: string,
    signal: AbortSignal,
  ): Promise<Delivery> => {
    const { bearer, project } = await fcm.get(signal);
    const message = fcmMessage(token, { ticket });
    const answer: HttpAnswer = await world.http.send(
      {
        method: "POST",
        url: fcmUrl(project),
        socket: null,
        redirects: "answer",
        headers: [
          ["authorization", `Bearer ${bearer}`],
          ["content-type", "application/json"],
        ],
        body: new TextEncoder().encode(JSON.stringify(message)),
      },
      signal,
    );
    if (answer.kind !== "response") return "retry";
    if (answer.status === 200) return "sent";
    if (retiredByFcm(asJson(answer.body))) return "invalid";
    if (answer.status === 401) fcm.drop();
    return "retry";
  };

  const toHosted = async (
    address: string,
    ticket: string,
    signal: AbortSignal,
  ): Promise<Delivery> => {
    const answer = await world.http.send(
      {
        method: "POST",
        url: ANDROID_SENDER,
        socket: null,
        redirects: "answer",
        headers: [["content-type", "application/json"]],
        body: new TextEncoder().encode(JSON.stringify({ address, ticket })),
      },
      signal,
    );
    if (answer.kind !== "response") return "retry";
    if (answer.status === 410) return "invalid";
    return answer.status === 202 ? "sent" : "retry";
  };

  const toApns = async (
    token: string,
    ticket: string,
    signal: AbortSignal,
  ): Promise<Delivery> => {
    const setup = apnsSetup(world.env);
    if (setup === null) return "retry";
    if (!APNS_TOKEN.test(token)) return "invalid";
    const bearer = await apns.get(signal);
    const payload = JSON.stringify({
      aps: { alert: APNS_ALERT, sound: "default" },
      ticket,
    });
    const config = [
      `url = ${configString(`${APNS_HOSTS[setup.host]}/3/device/${token}`)}`,
      "http2",
      "silent",
      "max-time = 20",
      `header = ${configString(`authorization: bearer ${bearer}`)}`,
      `header = ${configString(`apns-topic: ${APP_ID}`)}`,
      `header = ${configString("apns-push-type: alert")}`,
      `header = ${configString("apns-priority: 10")}`,
      `header = ${configString(`apns-expiration: ${Math.floor(world.clock.now() / 1000) + 300}`)}`,
      `data-raw = ${configString(payload)}`,
      `write-out = ${configString("\\n%{http_code}")}`,
    ].join("\n");
    const ran = await world.processes.run(
      {
        program: "curl",
        args: ["-q", "--config", "-"],
        cwd: "/",
        env: [],
        stdin: new TextEncoder().encode(`${config}\n`),
      },
      signal,
    );
    if (ran.exit.kind !== "code" || ran.exit.code !== 0) return "retry";
    const said = utf8(ran.stdout);
    const status = Number(said.slice(said.lastIndexOf("\n") + 1));
    const reason = field(
      asJson(new TextEncoder().encode(said.slice(0, said.lastIndexOf("\n")))),
      "reason",
    );
    if (status === 200) return "sent";
    if (
      status === 410 ||
      (typeof reason === "string" && APNS_STALE.includes(reason))
    )
      return "invalid";
    if (status === 403) apns.drop();
    return "retry";
  };

  return {
    configured: (kind) =>
      kind === "hosted"
        ? true
        : kind === "fcm"
          ? Boolean(world.env.var("TEND_FCM_CREDENTIALS"))
          : apnsSetup(world.env) !== null,
    send: async (provider, token, ticket, signal) => {
      try {
        return await { fcm: toFcm, apns: toApns, hosted: toHosted }[provider](
          token,
          ticket,
          signal,
        );
      } catch (error) {
        if (signal.aborted) throw error;
        return "retry";
      }
    },
  };
};
