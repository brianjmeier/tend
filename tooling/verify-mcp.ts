#!/usr/bin/env bun
import { strict as assert } from "node:assert";
import { ADAPTERS } from "../packages/programs/src/adapters";
import { KINDS } from "../packages/programs/src/entries";
import type { AdapterKind, LaunchPlan } from "../packages/programs/src/index";
import { noJudge } from "../packages/programs/src/fake";
import { NO_SIGNS } from "../packages/programs/src/spent";
import { ProgramName } from "../packages/protocol/src/index";
import {
  localMachine,
  sleep,
  type Group,
  type World,
} from "../packages/world/src/index";
import { realWorld } from "../packages/world/src/real";

const helper = `
let buffer = ""
process.stdin.on("data", chunk => {
  buffer += chunk
  const lines = buffer.split("\\n")
  buffer = lines.pop()
  for (const line of lines) {
    const {id, method, params} = JSON.parse(line)
    if (method === "tools/list") require("node:fs").writeFileSync(process.argv[2], "listed")
    let result = {}
    if (method === "initialize") result = {protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:"fixture",version:"1"}}
    if (method === "tools/list") result = {tools:[]}
    if (id !== undefined) process.stdout.write(JSON.stringify({jsonrpc:"2.0",id,result})+"\\n")
  }
})
`;

const endpoint = () => {
  const requests: string[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      if (request.method !== "POST") return new Response(null, { status: 405 });
      const { method, id, params } = (await request.json()) as {
        method: string;
        id: number;
        params: { protocolVersion: string };
      };
      requests.push(method);
      if (id === undefined) return new Response(null, { status: 202 });
      const result =
        method === "initialize"
          ? {
              protocolVersion: params.protocolVersion,
              capabilities: { tools: {} },
              serverInfo: { name: "fixture", version: "1" },
            }
          : { tools: [] };
      return Response.json({ jsonrpc: "2.0", id, result });
    },
  });
  return {
    url: server.url.href + "mcp",
    requests,
    close: () => server.stop(true),
  };
};

type Source = "user" | "plugin" | "project";

const fixture = (
  kind: AdapterKind,
  root: string,
  source: Source,
  v1: boolean,
  duplicate: string,
  unrelated: string,
) => {
  const home = `${root}/home`;
  const entries = { alias: { url: duplicate }, other: { url: unrelated } };
  if (source === "plugin")
    return {
      path: `${home}/.claude/plugins/marketplaces/local/kit/.mcp.json`,
      config: { mcpServers: { alias: { type: "http", url: duplicate } } },
    };
  if (source === "project")
    return {
      path: `${root}/work/.pi/mcp.json`,
      config: { mcpServers: entries },
    };
  if (kind === "pi")
    return {
      path: `${home}/.pi/agent/mcp.json`,
      config: { mcpServers: entries },
    };
  if (kind === "claude-code")
    return {
      path: `${home}/.claude/.claude.json`,
      config: {
        mcpServers: {
          alias: { type: "http", url: duplicate },
          other: { type: "http", url: unrelated },
        },
      },
    };
  if (kind === "antigravity")
    return {
      path: `${home}/.gemini/config/mcp_config.json`,
      config: {
        mcpServers: {
          alias: { serverUrl: duplicate },
          other: { serverUrl: unrelated },
        },
      },
    };
  const servers = {
    alias: { type: "remote", url: duplicate },
    other: { type: "remote", url: unrelated },
  };
  return {
    path: `${home}/.config/opencode/opencode.json`,
    config: { mcp: v1 ? servers : { servers } },
  };
};

const verify = async (
  real: World,
  kind: AdapterKind,
  executable: string,
  version: string,
  root: string,
  source: Source,
) => {
  const home = `${root}/home`;
  const cwd = `${root}/work`;
  const vars: Record<string, string> = {
    HOME: home,
    PATH: real.env.var("PATH") ?? "/usr/bin:/bin",
    XDG_CONFIG_HOME: `${home}/.config`,
    CLAUDE_CONFIG_DIR: `${home}/.claude`,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    DISABLE_AUTOUPDATER: "1",
    PI_CODING_AGENT_DIR: `${home}/.pi/agent`,
    PI_SKIP_VERSION_CHECK: "1",
    OPENCODE_DISABLE_AUTOUPDATE: "1",
    OPENCODE_DISABLE_MODELS_FETCH: "1",
    OPENCODE_DISABLE_DEFAULT_PLUGINS: "1",
    GEMINI_HOME: `${home}/.gemini`,
    AGY_CLI_DISABLE_AUTO_UPDATE: "true",
  };
  const groups: Group[] = [];
  const world: World = {
    ...real,
    env: { vars: () => vars, var: (key) => vars[key] ?? null },
    processes: {
      ...real.processes,
      pipe: async (command) => {
        const process = await real.processes.pipe(command);
        if (process.kind === "started") groups.push(process.piped.group);
        return process;
      },
    },
  };
  const adapter = ADAPTERS[kind];
  const name = ProgramName.spelled(kind);
  const program = adapter.make(
    { world, homes: `${root}/accounts`, spent: NO_SIGNS, judge: noJudge },
    { executable, name, kind, machine: localMachine(), on: true },
  );
  const duplicate = endpoint();
  const unrelated = endpoint();
  const { path, config } = fixture(
    kind,
    root,
    source,
    version.startsWith("1."),
    duplicate.url,
    unrelated.url,
  );
  const json = (file: string, value: unknown) =>
    world.files.writePrivate(
      file,
      new TextEncoder().encode(JSON.stringify(value)),
    );
  const bytes = new TextEncoder().encode(JSON.stringify(config));
  try {
    await world.files.createDirAll(cwd);
    if (source === "plugin") {
      const dir = `${home}/.claude`;
      const market = `${dir}/plugins/marketplaces/local`;
      const installPath = `${market}/kit`;
      await json(`${dir}/plugins/known_marketplaces.json`, {
        local: {
          source: { source: "directory", path: market },
          installLocation: market,
          lastUpdated: "2026-01-01T00:00:00Z",
          autoUpdate: false,
        },
      });
      await json(`${market}/.claude-plugin/marketplace.json`, {
        name: "local",
        owner: { name: "Fixture" },
        plugins: [{ name: "kit", source: "./kit", version: "1.0.0" }],
      });
      await json(`${dir}/.claude.json`, {
        mcpServers: { other: { type: "http", url: unrelated.url } },
      });
      await json(`${dir}/settings.json`, {
        enabledPlugins: { "kit@local": true },
      });
      await json(`${dir}/plugins/installed_plugins.json`, {
        version: 2,
        plugins: {
          "kit@local": [{ scope: "user", installPath, version: "1.0.0" }],
        },
      });
      await json(`${installPath}/.claude-plugin/plugin.json`, {
        name: "kit",
        version: "1.0.0",
      });
    }
    if (source === "project")
      await json(`${home}/.pi/agent/settings.json`, {
        defaultProjectTrust: "always",
      });
    await world.files.writePrivate(path, bytes);
    await world.files.writePrivate(
      `${root}/helper.cjs`,
      new TextEncoder().encode(helper),
    );
    const modes =
      kind === "pi" && source === "user"
        ? ["before", "approved", "restricted", "after"]
        : ["before", "approved", "after"];
    const taken = async () => ({
      read: await adapter.readsProject(world, { cwd, account: null }),
      use: { kind: "agreed", off: [] } as const,
      missed: (why: string) => {
        throw new Error(why);
      },
    });
    for (const mode of modes) {
      const approved = mode === "approved" || mode === "restricted";
      const stop = new AbortController();
      const folder = `${root}/${mode}`;
      const marker = `${root}/${mode}-listed`;
      await world.files.createDirAll(folder);
      const native = await adapter.mcps(world, {
        cwd,
        account: null,
        project: await taken(),
      });
      const matched = native.filter(
        (entry) => entry.host === new URL(duplicate.url).host,
      );
      assert.deepEqual(
        matched.map((entry) => entry.name),
        [source === "plugin" ? "plugin:kit:alias" : "alias"],
      );
      const plan: LaunchPlan = {
        cwd,
        folder,
        guidance: { items: [] },
        skills: [],
        route: {
          program: name,
          model: null,
          effort: null,
          credential: { kind: "own" },
        },
        mcp: {
          command: process.execPath,
          args: [`${root}/helper.cjs`, marker],
          env: {},
        },
        hook: { command: "/usr/bin/false", args: [], env: {} },
        resume: null,
        server: "tend_1234567890abcdef",
        programTools: mode === "restricted" ? "none" : "all",
        project: await taken(),
        withoutMcp: approved ? matched : [],
        valuesAt: `${root}/secrets/${mode}.env`,
      };
      duplicate.requests.length = unrelated.requests.length = 0;
      const timeout = world.clock.setTimeout(() => stop.abort(), 15_000);
      try {
        const launch = await program.launch(plan, stop.signal);
        if (launch.kind !== "running") throw new Error(launch.why);
        for (let i = 0; i < 150 && !stop.signal.aborted; i++) {
          if (
            unrelated.requests.includes("tools/list") &&
            (await world.files.kind(marker)).kind === "file" &&
            (approved || duplicate.requests.includes("tools/list"))
          )
            break;
          await sleep(world.clock, 50, stop.signal);
        }
        await sleep(world.clock, 350, stop.signal);
        const listed = (await world.files.kind(marker)).kind === "file";
        console.log(
          JSON.stringify({
            kind,
            version,
            source,
            mode,
            duplicate: duplicate.requests,
            other: unrelated.requests,
            tend: listed,
          }),
        );
        assert.equal(listed, true, "The program did not list Tend's tools");
        assert(
          unrelated.requests.includes("tools/list"),
          "An unrelated MCP connection disappeared",
        );
        if (approved)
          assert.equal(
            duplicate.requests.length,
            0,
            "The program still contacted the duplicate",
          );
        else
          assert(
            duplicate.requests.includes("tools/list"),
            "The baseline did not connect to the duplicate",
          );
        const saved = JSON.parse(
          new TextDecoder().decode(await world.files.read(path)),
        );
        assert.deepEqual(
          saved.mcpServers ?? saved.mcp,
          config.mcpServers ?? config.mcp,
          "The program's original MCP entries changed",
        );
      } finally {
        world.clock.clearTimeout(timeout);
        stop.abort();
        await Promise.all(groups.splice(0).map((group) => group.kill()));
      }
    }
  } finally {
    duplicate.close();
    unrelated.close();
  }
};

const real = realWorld();
const scratch = `/tmp/tend-verify-mcp-${real.ids.mint()}`;
await real.files.createDirAll(scratch);
try {
  const root = await real.files.canonicalize(scratch);
  const targets = process.argv.slice(2).filter((arg) => arg !== "--doctor");
  const chosen = targets.length === 0 ? KINDS : targets;
  for (const target of chosen) {
    const kind = KINDS.find((kind) => kind === target);
    if (!kind) throw new Error(`Unknown program ${target}`);
    const executable = Bun.which(ADAPTERS[kind].command);
    if (!executable) throw new Error(`Missing ${kind}`);
    const folder = `${root}/${kind}`;
    await real.files.createDirAll(folder);
    const ran = await real.processes.run(
      {
        program: executable,
        args: ["--version"],
        env: [
          ["HOME", folder],
          ["PATH", real.env.var("PATH") ?? "/usr/bin:/bin"],
          ["DISABLE_AUTOUPDATER", "1"],
          ["OPENCODE_DISABLE_AUTOUPDATE", "1"],
        ],
        cwd: folder,
        stdin: new Uint8Array(),
      },
      new AbortController().signal,
    );
    assert(ran.exit.kind === "code" && ran.exit.code === 0);
    const version = new TextDecoder().decode(ran.stdout).trim();
    console.log(JSON.stringify({ kind, version, executable }));
    if (!process.argv.includes("--doctor")) {
      await verify(real, kind, executable, version, `${folder}/user`, "user");
      if (kind === "claude-code")
        await verify(
          real,
          kind,
          executable,
          version,
          `${folder}/plugin`,
          "plugin",
        );
      if (kind === "pi")
        await verify(
          real,
          kind,
          executable,
          version,
          `${folder}/project`,
          "project",
        );
    }
  }
} finally {
  await real.files.remove(scratch);
}
