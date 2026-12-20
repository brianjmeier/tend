import type { Http, HttpAnswer } from "../../../packages/world/src/index";

export const MCP_URL = "http://tend/v1/mcp";

export type Relay = {
  readonly http: Http;
  readonly socket: string;
  readonly token: string;
  readonly lines: AsyncIterable<string>;
  readonly write: (line: string) => Promise<void>;
};

type Id = string | number | null;

type Read =
  | { readonly kind: "request"; readonly id: Id; readonly method: string }
  | { readonly kind: "other" }
  | { readonly kind: "unreadable" };

const PARSE_ERROR = -32700;
const UNANSWERED = -32603;

const readOf = (line: string): Read => {
  try {
    const message: unknown = JSON.parse(line);
    if (
      typeof message !== "object" ||
      message === null ||
      Array.isArray(message)
    )
      return { kind: "unreadable" };
    const fields = message as {
      readonly id?: unknown;
      readonly method?: unknown;
    };
    const id = fields.id;
    const named = typeof id === "string" || typeof id === "number";
    if (named && typeof fields.method === "string")
      return { kind: "request", id, method: fields.method };
    return { kind: "other" };
  } catch {
    return { kind: "unreadable" };
  }
};

const failure = (id: Id, code: number, message: string): string =>
  JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } });

const unreachedWhy = (method: string): string =>
  method === "tools/call"
    ? "Tend could not be reached, so the call did not run."
    : "Tend could not be reached.";

const brokenWhy = (method: string): string =>
  method === "tools/call"
    ? "The connection to Tend dropped during the call: it may or may not have run, and it was not sent again."
    : "The connection to Tend dropped before it answered.";

export const whyOf = (body: string): string | null => {
  try {
    const why = (
      JSON.parse(body) as { readonly error?: { readonly why?: unknown } }
    ).error?.why;
    return typeof why === "string" ? why : null;
  } catch {
    return null;
  }
};

const daemonWhy = (status: number, body: string): string => {
  const why = whyOf(body);
  return why === null
    ? `Tend refused it (${status})`
    : `Tend refused it (${status}): ${why}`;
};

const oneLine = (body: string): string | null => {
  try {
    return JSON.stringify(JSON.parse(body));
  } catch {
    return null;
  }
};

const answerLine = (read: Read, answer: HttpAnswer): string | null => {
  if (read.kind !== "request") return null;
  if (answer.kind === "unreachable")
    return failure(read.id, UNANSWERED, unreachedWhy(read.method));
  if (answer.kind === "broken")
    return failure(read.id, UNANSWERED, brokenWhy(read.method));
  const body = new TextDecoder().decode(answer.body);
  if (answer.status !== 200)
    return failure(read.id, UNANSWERED, daemonWhy(answer.status, body));
  return (
    oneLine(body) ??
    failure(
      read.id,
      UNANSWERED,
      "Tend answered with something that is not JSON",
    )
  );
};

export const relay = async (plan: Relay): Promise<void> => {
  let written = Promise.resolve();
  const answers: Promise<void>[] = [];
  const send = (line: string): void => {
    written = written.then(() => plan.write(line));
  };
  const relayed = async (line: string): Promise<void> => {
    const read = readOf(line);
    if (read.kind === "unreadable") {
      send(failure(null, PARSE_ERROR, "the line is not a JSON-RPC message"));
      return;
    }
    const answer = await plan.http.send(
      {
        method: "POST",
        url: MCP_URL,
        redirects: "follow",
        socket: plan.socket,
        headers: [
          ["authorization", `Bearer ${plan.token}`],
          ["content-type", "application/json"],
        ],
        body: new TextEncoder().encode(line),
      },
      null,
    );
    const back = answerLine(read, answer);
    if (back !== null) send(back);
  };
  for await (const line of plan.lines) {
    if (line.trim() !== "") answers.push(relayed(line));
  }
  await Promise.all(answers);
  await written;
};
