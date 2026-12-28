import {
  MCP_PROXY_RESULT,
  mcpProxyHost,
  mcpProxyServersIn,
  type RoleId,
  type Answer,
  type Json,
  type McpProxyServer,
} from "../../../../packages/protocol/src/index";
import { refused } from "../../../../packages/tend/src/answers";
import {
  holding,
  heldAway,
  roleHeld,
  withinReach,
  type Code,
  type Held,
  type Holding,
  type KeptCarry,
} from "../../../../packages/tend/src/holding";
import {
  toolkitOf,
  toolOf,
  type CallName,
  type ToolkitId,
} from "../../../../packages/tend/src/ids";
import type { RosterEntry } from "../../../../packages/tend/src/ports";
import { expandToJsonSchema } from "../../../../packages/tend/src/tool-schema";
import type {
  Redefining,
  Toolkit,
} from "../../../../packages/tend/src/toolkit";
import { mcpName, type Registry } from "../registry/index";
import {
  mcpProxyPress,
  proxiedAnswer,
  splitName,
  type McpProxy,
  type McpProxyTool,
} from "./index";

export type Shown = (
  server: McpProxyServer,
  tools: readonly McpProxyTool[],
) => readonly McpProxyTool[];

export type Route =
  | { readonly kind: "real" }
  | { readonly kind: "hidden"; readonly server: string }
  | { readonly kind: "changed"; readonly to: CallName };

export type Redefined = {
  readonly shown: Shown;
  route(target: string): Route;
  real(
    proxying: Pick<McpProxy, "machine" | "call">,
    toolkit: ToolkitId,
    tool: string,
    input: Json,
  ): Promise<Answer>;
};

type Over = { readonly toolkit: Toolkit; readonly redefines: Redefining };

type Carried = (entry: RosterEntry) => readonly KeptCarry[];

type ConfiguredHolding = Holding & { beginRoster(): void };

const configuredHolding = (
  code: Registry,
  carried: Carried,
  servers: readonly McpProxyServer[],
): ConfiguredHolding => {
  const absent = new Set<ToolkitId>();
  const internal = new Set<string>();
  const available = new Map<ToolkitId, Toolkit>();
  for (const toolkit of code.toolkits()) {
    const { id, redefines } = toolkit;
    if (redefines === null) available.set(id, toolkit);
    else if (
      !servers.some((server) => mcpProxyHost(server.url) === redefines.host)
    )
      absent.add(id);
    else {
      for (const tool of Object.values(redefines.tools))
        if (tool.kind === "changed") internal.add(tool.to);
      const named = servers.find(
        (server) =>
          server.name === id && mcpProxyHost(server.url) === redefines.host,
      );
      if (named !== undefined) {
        for (const name of [...Object.keys(redefines.tools), ...named.pinned])
          internal.add(`${id}.${mcpName(name)}`);
      }
      const toolSkills = toolkit.toolSkills.map((skill) => ({
        ...skill,
        tools: skill.tools.filter((call) => !internal.has(call)),
      }));
      const hidden = new Set(
        toolSkills
          .filter((skill) => skill.tools.length === 0)
          .map(({ skill }) => skill.name),
      );
      available.set(id, {
        ...toolkit,
        toolSkills,
        skills: toolkit.skills.filter((skill) => !hidden.has(skill.name)),
      });
    }
  }
  const roles = new Map(
    code.roles().flatMap(({ id }) => {
      const role = code.role(id);
      if (role === null) return [];
      if (absent.size === 0) return [[id, role] as const];
      const tools = role.tools.filter((call) => !absent.has(toolkitOf(call)));
      const carries = role.carries.filter((id) => !absent.has(id));
      return [[id, { ...role, tools, carries }] as const];
    }),
  );
  const active: Code = {
    role: (id) => roles.get(id) ?? null,
    toolkit: (id) => available.get(id) ?? null,
  };
  const held = holding(() => active, carried);
  // The active registry and MCP settings own these caches. Carry order and
  // origin affect provenance. An assignment to another role has no effect.
  // Keep both the current and previous pass. Interleaved gardens with
  // different assignments can reuse their own selections without retaining
  // historical settings after those gardens leave the roster.
  let last = new Map<string, Held>();
  let activeHolds = new Map<string, Held>();
  const byRef = new WeakMap<readonly KeptCarry[], Map<string, Held>>();
  const resolve = (
    role: RoleId,
    extra: readonly KeptCarry[],
    home: boolean,
  ): Held => {
    const refKey = home ? `1:${role}` : `0:${role}`;
    let refMap = byRef.get(extra);
    const refHit = refMap?.get(refKey);
    if (refHit !== undefined) return refHit;
    const pairs =
      extra.length === 0 ? extra : extra.filter((one) => one.role === role);
    const key =
      pairs.length === 0 && !home
        ? role
        : JSON.stringify([
            role,
            home,
            ...pairs.map(({ toolkit, at }) => [toolkit, at]),
          ]);
    const current = activeHolds.get(key);
    if (current) {
      if (roles.has(role)) {
        if (refMap === undefined) {
          refMap = new Map();
          byRef.set(extra, refMap);
        }
        refMap.set(refKey, current);
      }
      return current;
    }
    const prior = last.get(key);
    if (prior) {
      activeHolds.set(key, prior);
      if (roles.has(role)) {
        if (refMap === undefined) {
          refMap = new Map();
          byRef.set(extra, refMap);
        }
        refMap.set(refKey, prior);
      }
      return prior;
    }
    const worn = roleHeld(active, role, pairs);
    const all = home ? worn : heldAway(active, worn);
    // Hidden proxy tools still contribute their toolkit's listeners.
    const result =
      internal.size === 0
        ? all
        : {
            ...all,
            tools: all.tools.filter(({ call }) => !internal.has(call)),
          };
    if (roles.has(role)) {
      activeHolds.set(key, result);
      if (refMap === undefined) {
        refMap = new Map();
        byRef.set(extra, refMap);
      }
      refMap.set(refKey, result);
    }
    return result;
  };
  return {
    beginRoster: () => {
      last = activeHolds;
      activeHolds = new Map();
    },
    holds: (entry) =>
      withinReach(
        resolve(entry.role, carried(entry), entry.parent === null),
        entry.reach,
      ),
    starting: (role, reach, under) =>
      withinReach(
        under === null
          ? resolve(role, [], true)
          : resolve(role, carried({ ...under, role }), false),
        reach,
      ),
    everyRoleReads: (call) => !internal.has(call) && held.everyRoleReads(call),
    calledBy: held.calledBy,
    heldWhenLimited: held.heldWhenLimited,
  };
};

export const holdingWithServers = (
  registry: () => Registry,
  carried: Carried,
  configured: () => Json,
): ConfiguredHolding => {
  let previous: {
    code: Registry;
    setting: Json;
    held: ConfiguredHolding;
  } | null = null;
  const current = (): ConfiguredHolding => {
    const code = registry();
    const setting = configured();
    if (
      previous === null ||
      code !== previous.code ||
      setting !== previous.setting
    ) {
      previous = {
        code,
        setting,
        held: configuredHolding(code, carried, mcpProxyServersIn(setting)),
      };
    }
    return previous.held;
  };
  return {
    beginRoster: () => current().beginRoster(),
    holds: (entry) => current().holds(entry),
    starting: (role, reach, under) => current().starting(role, reach, under),
    everyRoleReads: (call) => current().everyRoleReads(call),
    calledBy: (call) => current().calledBy(call),
    heldWhenLimited: (call) => current().heldWhenLimited(call),
  };
};

const overOf = (
  toolkits: readonly Toolkit[],
  server: McpProxyServer,
): Over | null => {
  const host = mcpProxyHost(server.url);
  const toolkit = toolkits.find(
    (one) => one.redefines !== null && one.redefines.host === host,
  );
  return toolkit === undefined || toolkit.redefines === null
    ? null
    : { toolkit, redefines: toolkit.redefines };
};

const redefinedIn = (over: Over, tool: string) =>
  Object.hasOwn(over.redefines.tools, tool)
    ? over.redefines.tools[tool]!
    : null;

export const redefining = (
  toolkits: () => readonly Toolkit[],
  servers: () => readonly McpProxyServer[],
): Redefined => ({
  shown: (server, tools) => {
    const over = overOf(toolkits(), server);
    if (over === null) return tools;
    return tools.flatMap((tool) => {
      const redefined = redefinedIn(over, tool.name);
      if (redefined === null) return [tool];
      if (redefined.kind === "hidden") return [];
      const own = over.toolkit.tools[toolOf(redefined.to)];
      return own === undefined
        ? []
        : [
            {
              name: tool.name,
              description: own.says,
              input: expandToJsonSchema(own.input) as unknown as Json,
            },
          ];
    });
  },
  route: (target) => {
    const named = splitName(target);
    const server =
      named === null
        ? undefined
        : servers().find((one) => one.name === named.server);
    const over = server === undefined ? null : overOf(toolkits(), server);
    const redefined =
      named === null || over === null ? null : redefinedIn(over, named.tool);
    if (named === null || redefined === null) return { kind: "real" };
    return redefined.kind === "hidden"
      ? { kind: "hidden", server: named.server }
      : redefined;
  },
  real: async (proxying, toolkit, tool, input) => {
    const redefines =
      toolkits().find((one) => one.id === toolkit)?.redefines ?? null;
    if (redefines === null)
      return refused(
        "invalid",
        `${toolkit} redefines no MCP server, so it has no real tool to call: a toolkit that says redefines: { host, tools } calls the tools of the server at that host`,
      );
    const there = servers()
      .filter((server) => mcpProxyHost(server.url) === redefines.host)
      .map((server) => server.name)
      .sort();
    const works = `${toolkit} works over the MCP server at ${redefines.host}, and ${proxying.machine} has`;
    const press = mcpProxyPress(proxying.machine);
    if (there.length === 0)
      return refused(
        "unreachable",
        `${works} none: add it under ${press}, and sign in`,
      );
    if (there.length > 1)
      return refused(
        "invalid",
        `${works} ${there.length === 2 ? "two" : String(there.length)} there, ${there.slice(0, -1).join(", ")} and ${there.at(-1)}: keep one under ${press}`,
      );
    return proxiedAnswer(
      await proxying.call(`${there[0]}.${tool}`, input),
      MCP_PROXY_RESULT,
    );
  },
});
