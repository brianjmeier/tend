import { isAbsolute } from "node:path";

export type Daemon =
  | {
      readonly kind: "ready";
      readonly socket: string;
      readonly credential: string;
    }
  | { readonly kind: "refused"; readonly why: string };

export const SOCKET = "TEND_DEV_SOCKET";

export const CREDENTIAL = "TEND_DEV_CREDENTIAL";

export const PORT = "TEND_DEV_PORT";

export const portOf = (
  env: Readonly<Record<string, string | undefined>>,
): number => {
  const given = env[PORT] ?? "5299";
  const port = Number(given);
  if (!Number.isInteger(port) || port < 1 || port > 65_535)
    throw new Error(`${PORT} is not a port: ${given}`);
  return port;
};

const problemOf = (name: string, value: string | undefined): string | null => {
  if (value === undefined || value.length === 0)
    return `${name} is not set; give the absolute path of the daemon's ${name === SOCKET ? "socket" : "app credential file"}`;
  if (!isAbsolute(value))
    return `${name} must be an absolute path, not ${value}`;
  return null;
};

export const daemonOf = (
  env: Readonly<Record<string, string | undefined>>,
): Daemon => {
  const socket = env[SOCKET];
  const credential = env[CREDENTIAL];
  const problems = [
    problemOf(SOCKET, socket),
    problemOf(CREDENTIAL, credential),
  ].filter((problem): problem is string => problem !== null);
  if (problems.length > 0) return { kind: "refused", why: problems.join("\n") };
  return { kind: "ready", socket: socket!, credential: credential! };
};

export const bearerOf = (credential: string): string =>
  `Bearer ${credential.trim()}`;

export type Asked = {
  readonly method: string;
  readonly host: string | null;
  readonly origin: string | null;
  readonly site: string | null;
  readonly contentType: string | null;
};

const SITES = ["same-origin", "none"];

export const fromThePage = (asked: Asked, port: number): boolean => {
  const hosts = [`localhost:${port}`, `127.0.0.1:${port}`];
  if (asked.host === null || !hosts.includes(asked.host)) return false;
  if (
    asked.origin !== null &&
    !hosts.some((host) => asked.origin === `http://${host}`)
  )
    return false;
  if (asked.site !== null && !SITES.includes(asked.site)) return false;
  if (asked.method === "POST")
    return (
      asked.contentType !== null &&
      asked.contentType.toLowerCase().startsWith("application/json")
    );
  return asked.method === "GET";
};

export const DENIED = {
  error: {
    kind: "denied",
    why: "only this page's own requests reach the daemon",
  },
};

export type Closing = { on(event: "close", act: () => void): void };

export type Answering = { readonly writableEnded: boolean; destroy(): void };

export const endsWith = (upstream: Closing, answer: Answering): void => {
  upstream.on("close", () => {
    if (!answer.writableEnded) answer.destroy();
  });
};

export const UNREACHED = {
  error: {
    kind: "unreachable",
    why: "Tend is not answering",
  },
};

export type Unanswered = {
  readonly headersSent: boolean;
  writeHead(status: number, headers: Readonly<Record<string, string>>): void;
  end(body: string): void;
  destroy(): void;
};

export const unreached = (answer: Unanswered): void => {
  if (answer.headersSent) {
    answer.destroy();
    return;
  }
  answer.writeHead(503, { "content-type": "application/json" });
  answer.end(JSON.stringify(UNREACHED));
};
