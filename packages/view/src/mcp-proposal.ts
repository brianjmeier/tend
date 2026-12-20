import {
  mcpProxyServersIn,
  mcpProxyServersRead,
  sameJson,
  unseenEscaped,
  type Json,
  type McpProxyServer,
} from "../../protocol/src/index";

type Server = McpProxyServer;
type Field = readonly [label: string, value: string];

const field = (label: string, value: string): string =>
  `${label}\t${unseenEscaped(value)}`;

const details = ({ signIn, pinned }: Server): Field[] => {
  const fields: Field[] = [
    [
      "Sign-in",
      signIn.kind === "brought" ? "With a given client" : "Registers itself",
    ],
  ];
  if (signIn.kind === "brought")
    fields.push(
      ["Client ID", signIn.clientId],
      ["Callback address", signIn.callback],
    );
  if (pinned.length > 0)
    fields.push([
      "Pinned tools",
      pinned.map((name) => JSON.stringify(name)).join(", "),
    ]);
  return fields;
};

const summary = (action: "Add" | "Remove", server: Server): string[] => [
  `${action} ${server.name}`,
  field("Address", server.url),
  ...details(server).map(([label, value]) => field(label, value)),
];

const changed = (before: Server, after: Server): string[] => {
  const lines = [`Update ${after.name}`];
  const was = new Map(details(before));
  const next = new Map(details(after));
  if (before.url === after.url) lines.push(field("Address", after.url));
  else
    lines.push(
      field("Old address", before.url),
      field("New address", after.url),
    );
  for (const key of new Set([...was.keys(), ...next.keys()])) {
    const from = was.get(key);
    const to = next.get(key);
    if (from === undefined) lines.push(field(key, to!));
    else if (to === undefined) lines.push(field(key, from + " → Removed"));
    else if (from !== to) lines.push(field(key, from + " → " + to));
  }
  return lines;
};

const named = (servers: readonly Server[]) =>
  new Map(servers.map((one) => [one.name, one]));

// The question remains readable as plain text on older clients. Only labels introduce tabs.
export const mcpProposal = (
  before: Json,
  after: Json,
  reason: string | null,
): string | null => {
  const previous = mcpProxyServersIn(before ?? []);
  const current = mcpProxyServersIn(after ?? []);
  if (
    !sameJson(previous, mcpProxyServersRead(before ?? [])) ||
    !sameJson(current, mcpProxyServersRead(after ?? []))
  )
    return null;
  const was = named(previous);
  const next = named(current);
  const lines: string[] = [];
  if (after === null) lines.push("Reset MCP servers to the machine default");
  for (const one of previous) {
    if (!next.has(one.name)) lines.push(...summary("Remove", one));
  }
  let unchanged = 0;
  for (const one of current) {
    const old = was.get(one.name);
    if (!old) lines.push(...summary("Add", one));
    else if (!sameJson(old, one)) lines.push(...changed(old, one));
    else unchanged++;
  }
  const oldOrder = [...was.keys()].filter((name) => next.has(name));
  const nextOrder = [...next.keys()].filter((name) => was.has(name));
  if (!sameJson(oldOrder, nextOrder))
    lines.push(field("New order", [...next.keys()].join(", ")));
  else if (lines.length === 0) lines.push("No server details change");
  else if (unchanged > 0)
    lines.push(
      `${unchanged} other server${unchanged === 1 ? "" : "s"} unchanged`,
    );
  if (reason)
    lines.push(
      field(
        "Scope",
        reason[0]!.toUpperCase() + reason.slice(1).replace(/[.]$/, "") + ".",
      ),
    );
  return lines.join("\n");
};
