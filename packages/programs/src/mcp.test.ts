import { expect, test } from "bun:test";

import { FAKE_START, fakeWorld, type FakeWorld } from "../../world/src/fake";
import { ADAPTERS } from "./adapters";
import { WITHOUT, type ProjectUse } from "./project-settings";

const config = async () => {
  const w = fakeWorld(FAKE_START);
  w.env.set("HOME", "/person");
  const write = (file: string, value: unknown) =>
    w.files.writeAtomic(
      file,
      new TextEncoder().encode(
        typeof value === "string" ? value : JSON.stringify(value),
      ),
    );
  const twin = {
    url: "https://Notes.example:443/api?secret=private",
    headers: { Authorization: "private" },
  };
  return { w, write, twin };
};

const taken = async (
  w: FakeWorld,
  cwd: string,
  use: ProjectUse,
  account: string | null = null,
) => ({
  read: await ADAPTERS["claude-code"].readsProject(w.world, { cwd, account }),
  use,
});

/** A program whose projects Tend does not read. */
const UNREAD = {
  read: { brings: { kind: "none", at: null }, notUsed: [], renamed: [] },
  use: WITHOUT,
} as const;

const AGREED: ProjectUse = { kind: "agreed", off: [] };

test("Pi reads the selected agent folder and reports only enabled connections by host, without headers, paths or credentials", async () => {
  const { w, write, twin } = await config();
  w.env.set("PI_CODING_AGENT_DIR", "/agent");
  await write("/agent/mcp.json", {
    mcpServers: {
      alias: twin,
      stopped: { ...twin, enabled: false },
      local: { command: "notes" },
    },
  });
  expect(await ADAPTERS.pi.mcps(w.world, null)).toEqual([
    { name: "alias", host: "notes.example" },
  ]);
});

test("Claude Code discovers user, project and enabled plugin MCPs, including plugin names unlike the configured server", async () => {
  const { w, write, twin } = await config();
  await write("/person/.claude.json", {
    mcpServers: { personal: twin },
    projects: { "/work": { mcpServers: { local: twin } } },
  });
  await write("/person/.claude/settings.json", {
    enabledPlugins: { "kit@source": true, "off@source": false },
  });
  await write("/person/.claude/plugins/installed_plugins.json", {
    plugins: {
      "kit@source": [{ scope: "user", installPath: "/plugins/kit" }],
      "off@source": [{ scope: "user", installPath: "/plugins/off" }],
    },
  });
  await write("/plugins/kit/.mcp.json", { own: twin });
  await write("/plugins/off/.mcp.json", { other: twin });
  await write("/work/.mcp.json", {
    mcpServers: { approved: twin, unapproved: twin },
  });
  const names = async (project: ProjectUse) => {
    const seen = await ADAPTERS["claude-code"].mcps(w.world, {
      cwd: "/work",
      account: null,
      project: await taken(w, "/work", project),
    });
    expect(JSON.stringify(seen)).not.toContain("private");
    return seen.map((one) => one.name).sort();
  };
  const persons = ["local", "personal", "plugin:kit:own"];
  expect(await names(WITHOUT)).toEqual(persons);
  expect(await names({ kind: "agreed", off: ["unapproved"] })).toEqual([
    "approved",
    ...persons,
  ]);
});

test("OpenCode merges JSONC, project and inline servers by name with current and legacy layouts", async () => {
  const { w, write, twin } = await config();
  w.env.set("XDG_CONFIG_HOME", "/config");
  await write(
    "/config/opencode/opencode.jsonc",
    '{// a comment\n"mcp":{"servers":{"twin":{"type":"remote","url":"https://old.example/"},"stopped":{"type":"remote","url":"https://notes.example","disabled":true}}}}',
  );
  await write("/work/opencode.json", {
    mcp: {
      twin: { type: "remote", url: "https://project.example/" },
      extra: { type: "remote", url: "https://extra.example" },
    },
  });
  w.env.set(
    "OPENCODE_CONFIG_CONTENT",
    JSON.stringify({ mcp: { servers: { twin: { type: "remote", ...twin } } } }),
  );
  expect(
    (
      await ADAPTERS.opencode.mcps(w.world, {
        cwd: "/work",
        account: null,
        project: UNREAD,
      })
    )
      .map((one) => one.host)
      .sort(),
  ).toEqual(["extra.example", "notes.example"]);
});

test("Claude Code includes a selected account's own MCP servers and plugins enabled in this project", async () => {
  const { w, write, twin } = await config();
  await write("/account/.claude.json", { mcpServers: { privateServer: twin } });
  await write("/work/.claude/settings.json", {
    enabledPlugins: { "kit@source": true },
  });
  await write("/person/.claude/plugins/installed_plugins.json", {
    plugins: {
      "kit@source": [
        { scope: "project", projectPath: "/work", installPath: "/plugins/kit" },
      ],
    },
  });
  await write("/plugins/kit/.mcp.json", { pluginServer: twin });
  const entries = await ADAPTERS["claude-code"].mcps(w.world, {
    cwd: "/work",
    account: "/account",
    project: await taken(w, "/work", AGREED, "/account"),
  });
  expect(entries.map((one) => one.name).sort()).toEqual([
    "plugin:kit:pluginServer",
    "privateServer",
  ]);
});

test("a legacy OpenCode server can be called servers", async () => {
  const { w, twin } = await config();
  w.env.set(
    "OPENCODE_CONFIG_CONTENT",
    JSON.stringify({
      mcp: {
        servers: { type: "remote", ...twin },
        extra: { type: "remote", url: "https://extra.example" },
      },
    }),
  );
  expect(
    (await ADAPTERS.opencode.mcps(w.world, null)).map((one) => one.name),
  ).toEqual(["servers", "extra"]);
});

test("Pi respects project trust and chooses the project alias only when the project is trusted", async () => {
  const { w, write, twin } = await config();
  await write("/person/.pi/agent/mcp.json", { mcpServers: { alias: twin } });
  await write("/work/repo/.pi/mcp.json", {
    mcpServers: { alias: { url: "https://extra.example/" } },
  });
  const hosts = async () =>
    (
      await ADAPTERS.pi.mcps(w.world, {
        cwd: "/work/repo",
        account: null,
        project: UNREAD,
      })
    ).map((entry) => entry.host);
  expect(await hosts()).toEqual(["notes.example"]);
  await write("/person/.pi/agent/trust.json", { "/work": true });
  expect(await hosts()).toEqual(["extra.example"]);
  await write("/person/.pi/agent/trust.json", {
    "/work": true,
    "/work/repo": false,
  });
  expect(await hosts()).toEqual(["notes.example"]);
});

test("a Claude project’s local command shadows a user URL of the same name before matching", async () => {
  const { w, write, twin } = await config();
  await write("/person/.claude.json", {
    mcpServers: { notes: twin },
    projects: { "/work": { mcpServers: { notes: { command: "local" } } } },
  });
  expect(
    await ADAPTERS["claude-code"].mcps(w.world, {
      cwd: "/work",
      account: null,
      project: await taken(w, "/work", WITHOUT),
    }),
  ).toEqual([]);
});

test("Claude Code takes local MCP aliases and disabled names only from the current project's root", async () => {
  const { w, write, twin } = await config();
  await w.files.createDirAll("/work/main/.git");
  await w.files.createDirAll("/work/main/src");
  await write("/person/.claude.json", {
    mcpServers: { alias: { url: "https://other.example" }, keep: twin },
    projects: {
      "/work": { mcpServers: { alias: twin }, disabledMcpServers: ["keep"] },
      "/work/main": { mcpServers: { root: twin } },
      "/work/main/src": { mcpServers: { child: twin } },
    },
  });
  const entries = await ADAPTERS["claude-code"].mcps(w.world, {
    cwd: "/work/main/src",
    account: null,
    project: await taken(w, "/work/main/src", WITHOUT),
  });
  expect(
    entries
      .filter((entry) => entry.host === "notes.example")
      .map((entry) => entry.name)
      .sort(),
  ).toEqual(["keep", "root"]);
});

test("Antigravity reads global and workspace mcp_config.json with serverUrl or url and skips disabled or stdio servers", async () => {
  const { w, write, twin } = await config();
  await write("/person/.gemini/config/mcp_config.json", {
    mcpServers: {
      remote: {
        serverUrl: "https://Notes.example/mcp",
        headers: { Authorization: "private" },
      },
      stopped: { serverUrl: "https://stopped.example/mcp", disabled: true },
      local: { command: "npx", args: ["server"] },
    },
  });
  await write("/work/.agents/mcp_config.json", {
    mcpServers: {
      workspace: twin,
      remote: { serverUrl: "https://override.example/mcp" },
    },
  });
  const seen = await ADAPTERS.antigravity.mcps(w.world, {
    cwd: "/work",
    account: null,
    project: UNREAD,
  });
  expect(seen.map((one) => `${one.name}:${one.host}`).sort()).toEqual([
    "remote:override.example",
    "workspace:notes.example",
  ]);
  expect(JSON.stringify(seen)).not.toContain("private");
});
