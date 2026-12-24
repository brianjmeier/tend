import {
  eitherShape,
  flag,
  shaped,
  type Shaped,
  isRecord,
  list,
  nullable,
  struct,
  text,
  union,
  words,
  type Json,
} from "./decode";
import type { ListControl } from "./settings";

export const MCP_PROXY_REDIRECT_URL =
  "http://127.0.0.1:7253/tend/mcp-proxy/signed-in";

export type McpProxySignIn =
  | { readonly kind: "registers" }
  | {
      readonly kind: "brought";
      readonly clientId: string;
      readonly callback: string;
    };

export type McpProxyServer = {
  readonly name: string;
  readonly url: string;
  readonly pinned: readonly string[];
  readonly signIn: McpProxySignIn;
};

export type McpProxySecret =
  | { readonly kind: "unasked" }
  | { readonly kind: "missing" }
  | { readonly kind: "kept"; readonly sentTo: string | null };

export type McpProxyServerRow = McpProxyServer & {
  readonly signedIn: boolean;
  readonly secret: McpProxySecret;
};

export type McpProxySignInStarted = {
  readonly key: string;
  readonly url: string;
};

export type McpProxyToolListed = {
  readonly name: string;
  readonly description: string;
};

export type McpProxyOn = { readonly machine: string };

export type McpProxyServerOn = {
  readonly machine: string;
  readonly server: string;
};

/** Whether Settings' Sign in joins the sign-in already open for a server, or begins afresh, as Restart sign-in does. */
export type McpProxySignInStart = "join" | "afresh";

export type McpProxySignInBegin = McpProxyServerOn & {
  readonly start: McpProxySignInStart;
};

export type McpProxyLanding = {
  readonly machine: string;
  readonly key: string;
  readonly landing: string;
};

export const MCP_PROXY_REGISTERS: McpProxySignIn = { kind: "registers" };

export const sameMcpProxySignIn = (
  one: McpProxySignIn,
  other: McpProxySignIn,
): boolean => {
  if (one.kind === "registers" || other.kind === "registers")
    return one.kind === other.kind;
  return one.clientId === other.clientId && one.callback === other.callback;
};

const mcpProxySignIn = union<McpProxySignIn>({
  registers: {},
  brought: { clientId: text, callback: text },
});

export const mcpProxyServerRow = struct<McpProxyServerRow>({
  name: text,
  url: text,
  pinned: list(text),
  signIn: mcpProxySignIn,
  signedIn: flag,
  secret: union<McpProxySecret>({
    unasked: {},
    missing: {},
    kept: { sentTo: nullable(text) },
  }),
});

export const mcpProxyToolListed = struct<McpProxyToolListed>({
  name: text,
  description: text,
});

export const mcpProxySignInStarted = struct<McpProxySignInStarted>({
  key: text,
  url: text,
});

export const MCP_SIGN_IN_QUESTION =
  "The full address your browser landed on after you approved, even if that page did not load";

const LOOPBACK: readonly string[] = ["localhost", "127.0.0.1", "[::1]"];

/** Whether a sign-in address an MCP server gave is one Tend opens for the person. */
export const opensAsSignIn = (address: string): boolean => {
  const url = URL.parse(address);
  if (url === null || url.username !== "" || url.password !== "") return false;
  return (
    url.protocol === "https:" ||
    (url.protocol === "http:" && LOOPBACK.includes(url.hostname))
  );
};

export const mcpProxyOn = struct<McpProxyOn>({ machine: text });

export const mcpProxySignInBegin = struct<McpProxySignInBegin>({
  machine: text,
  server: text,
  start: words<McpProxySignInStart>(["join", "afresh"]),
});

export const mcpProxyServerOn = struct<McpProxyServerOn>({
  machine: text,
  server: text,
});

export const mcpProxyLanding = struct<McpProxyLanding>({
  machine: text,
  key: text,
  landing: text,
});

export type McpProxyClientTarget = Pick<McpProxyServer, "url" | "signIn">;

type NamedSecret = {
  readonly machine: string;
  readonly server: string;
  readonly secret: string;
};
type TargetedSecret = NamedSecret & { readonly expected: McpProxyClientTarget };
export type McpProxyClientSecret = NamedSecret | TargetedSecret;

const target = struct<McpProxyClientTarget>({
  url: text,
  signIn: mcpProxySignIn,
});
const secretFields = { machine: text, server: text, secret: text };
const namedSecret = struct<NamedSecret>(secretFields);
const targetedSecret = struct<TargetedSecret>({
  ...secretFields,
  expected: target,
});

export const mcpProxyClientSecret: Shaped<McpProxyClientSecret> = shaped(
  eitherShape([targetedSecret, namedSecret]),
  (value, where, refuse) =>
    (isRecord(value) && Object.hasOwn(value, "expected")
      ? targetedSecret
      : namedSecret
    ).decode(value, where, refuse),
);

export const MCP_PROXY_RESULT = "mcpProxyResult";

export const MCP_PROXY_NAME_AT_MOST = 64;

const MCP_PROXY_NAME = /^[A-Za-z0-9_-]{1,64}$/;

const KEPT_FOR_TEND = ["tend", "mcp_proxy"];

const BROUGHT = { path: ["signIn", "kind"], is: ["brought"] };

export const MCP_PROXY_SERVERS_LIST: ListControl = {
  kind: "list",
  titledBy: "name",
  shows: [],
  starts: {
    name: "",
    url: "",
    pinned: [],
    signIn: { kind: "registers", clientId: "", callback: "" },
  },
  fields: [
    {
      path: ["name"],
      label: "Name",
      control: { kind: "text", trims: true },
      when: null,
    },
    {
      path: ["url"],
      label: "Address",
      control: { kind: "text", trims: true },
      when: null,
    },
    {
      path: ["signIn", "kind"],
      label: "Signs in",
      control: {
        kind: "select",
        options: [
          { value: "registers", words: "Registers itself" },
          { value: "brought", words: "With a given client" },
        ],
      },
      when: null,
    },
    {
      path: ["signIn", "clientId"],
      label: "Client id",
      control: { kind: "text", trims: true },
      when: BROUGHT,
    },
    {
      path: ["signIn", "callback"],
      label: "Callback address",
      control: { kind: "text", trims: true },
      when: BROUGHT,
    },
    {
      path: ["pinned"],
      label: "Pinned tools",
      control: { kind: "mcpTools", server: ["name"] },
      when: null,
    },
  ],
};

type ToolkitName = {
  readonly id: string;
  readonly redefines: { readonly host: string } | null;
};

export const mcpProxyHost = (url: unknown): string | null =>
  typeof url === "string" && URL.canParse(url) ? new URL(url).host : null;

const mcpProxyNameRefusal = (
  name: string,
  url: unknown,
  toolkits: readonly ToolkitName[],
): string | null => {
  if (!MCP_PROXY_NAME.test(name))
    return `an MCP server's name is letters, digits, - and _, at most ${MCP_PROXY_NAME_AT_MOST} characters, and "${name}" is not`;
  if (KEPT_FOR_TEND.includes(name.toLowerCase()))
    return `an MCP server cannot be named "${name}": Tend keeps that name for its own tools`;
  const toolkit = toolkits.find((one) => one.id === name);
  if (toolkit !== undefined && toolkit.redefines?.host !== mcpProxyHost(url))
    return `a toolkit already uses "${name}" for other tools`;
  return null;
};

const isHttp = (url: string): boolean => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
};

const urlRefusal = (name: string, url: unknown): string | null =>
  typeof url === "string" && isHttp(url)
    ? null
    : `the address of ${name} must be an http(s) address`;

const signInRefusal = (name: string, signIn: unknown): string | null => {
  const how = `${name} says how it signs in: it registers itself, or it brings a client`;
  if (
    !isRecord(signIn) ||
    (signIn.kind !== "registers" && signIn.kind !== "brought")
  )
    return how;
  if (Object.hasOwn(signIn, "secret"))
    return `a client's secret is never kept in the settings: keep it beside ${name}'s row under MCP servers`;
  const keys =
    signIn.kind === "registers" ? ["kind"] : ["kind", "clientId", "callback"];
  const unknown = Object.keys(signIn).find((key) => !keys.includes(key));
  if (unknown !== undefined)
    return `${name}'s sign-in does not know the key "${unknown}"`;
  if (signIn.kind === "registers") return null;
  if (typeof signIn.clientId !== "string" || signIn.clientId === "")
    return `the client ${name} brings has an id`;
  return typeof signIn.callback === "string" && isHttp(signIn.callback)
    ? null
    : `the callback address of the client ${name} brings must be an http(s) address`;
};

const serverRefusal = (
  value: unknown,
  toolkits: readonly ToolkitName[],
): string | null => {
  if (!isRecord(value))
    return "each MCP server is a name, an address, how it signs in and its pinned tools";
  const unknown = Object.keys(value).find(
    (key) => !["name", "url", "pinned", "signIn"].includes(key),
  );
  if (unknown !== undefined)
    return `an MCP server does not know the key "${unknown}"`;
  if (typeof value.name !== "string") return "each MCP server has a name";
  const named = mcpProxyNameRefusal(value.name, value.url, toolkits);
  if (named !== null) return named;
  const url = urlRefusal(value.name, value.url);
  if (url !== null) return url;
  const pinned = value.pinned;
  if (
    !Array.isArray(pinned) ||
    !pinned.every((tool) => typeof tool === "string" && tool !== "")
  )
    return `the pinned tools of ${value.name} are a list of its tools' names`;
  return signInRefusal(value.name, value.signIn);
};

const serversShapeRefusal = (
  value: Json,
  toolkits: readonly ToolkitName[],
): string | null => {
  if (!Array.isArray(value)) return "the MCP servers are a list";
  const named = value.flatMap((one) =>
    isRecord(one) && typeof one.name === "string" ? [one.name] : [],
  );
  const twice = named.find((name, at) => named.indexOf(name) !== at);
  if (twice !== undefined) return `two MCP servers are named ${twice}`;
  return (
    value
      .map((one) => serverRefusal(one, toolkits))
      .find((refusal) => refusal !== null) ?? null
  );
};

export const mcpProxyServersRefusal = (
  value: Json,
  toolkits: readonly ToolkitName[],
): string | null => {
  const why = serversShapeRefusal(value, toolkits);
  if (why !== null) return why;
  const names = new Map<string, string>();
  for (const server of value as readonly McpProxyServer[]) {
    const host = new URL(server.url).host;
    const first = names.get(host);
    if (first !== undefined)
      return `${first} and ${server.name} both use ${host}. Keep one MCP server per host`;
    names.set(host, server.name);
  }
  return null;
};

const signInRead = (signIn: Json | undefined): Json => {
  if (signIn === undefined) return MCP_PROXY_REGISTERS;
  if (!isRecord(signIn) || signIn.kind !== "registers") return signIn;
  return Object.fromEntries(
    Object.entries(signIn).filter(
      ([key]) => !["clientId", "callback"].includes(key),
    ),
  );
};

export const mcpProxyServersRead = (value: Json): Json =>
  Array.isArray(value)
    ? value.map((one) =>
        isRecord(one)
          ? { ...one, signIn: signInRead(one.signIn as Json | undefined) }
          : one,
      )
    : value;

export const mcpProxyServersIn = (value: Json): readonly McpProxyServer[] => {
  const read = mcpProxyServersRead(value);
  return Array.isArray(read) && serversShapeRefusal(read, []) === null
    ? read.map((one) => one as McpProxyServer)
    : [];
};

export const pinnedToolsOf = (
  servers: readonly McpProxyServer[],
): readonly string[] =>
  servers.flatMap((server) =>
    server.pinned.map((tool) => `${server.name}.${tool}`),
  );
