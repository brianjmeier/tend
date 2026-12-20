import { describe, expect, test } from "bun:test";

import { temporaryPaths, uncleanness, type Identity } from "./clean";

const SERVER = "tend_00112233445566ff";
const ME: Identity = { home: "/Users/person", user: "person", host: "desk-7" };

const init = (fields: object): string =>
  JSON.stringify({
    type: "system",
    subtype: "init",
    session_id: "s-1",
    mcp_servers: [{ name: SERVER, status: "connected" }],
    skills: [],
    slash_commands: [],
    plugins: [{ name: "cc-plugin-privacy", path: "builtin" }],
    ...fields,
  });

const SAID = JSON.stringify({
  type: "assistant",
  message: { role: "assistant", content: [{ type: "text", text: "READY" }] },
});

describe("a recording kept clean of the person's setup", () => {
  test("passes when its init lists only the stand-in server, no skill, command or installed plugin, and no line names the person", () => {
    expect(uncleanness([init({}), SAID], [SERVER], ME)).toEqual([]);
  });

  test("is refused without an init line, since nothing then shows what loaded", () => {
    expect(uncleanness([SAID], [SERVER], ME)).toEqual([
      "no init line shows what Claude Code loaded",
    ]);
  });

  test("is refused for every other server, skill, command and installed plugin its init lists", () => {
    const loaded = init({
      mcp_servers: [
        { name: SERVER, status: "connected" },
        { name: "github", status: "failed" },
      ],
      skills: ["deploy"],
      slash_commands: ["deploy", "compact"],
      plugins: [
        { name: "cc-plugin-privacy", path: "builtin" },
        { name: "linear", path: "/Users/person/.claude/plugins/linear" },
      ],
    });
    expect(
      uncleanness([loaded], [SERVER], {
        home: "/nowhere",
        user: "nobody",
        host: "nohost",
      }),
    ).toEqual([
      "the init line lists MCP server github",
      "the init line lists skill deploy",
      "the init line lists slash command deploy",
      "the init line lists slash command compact",
      "the init line lists installed plugin linear",
    ]);
  });

  test("is refused for a line naming the home folder, the user, the host, an e-mail address or an instructions file", () => {
    const named = [
      JSON.stringify({
        type: "system",
        subtype: "status",
        cwd: "/Users/person/work",
      }),
      JSON.stringify({ text: "hello desk-7" }),
      JSON.stringify({ text: "mail me at someone@example.org" }),
      JSON.stringify({ text: "read CLAUDE.md and AGENTS.md" }),
    ];
    expect(uncleanness([init({}), ...named], [SERVER], ME)).toEqual([
      "line 2 names the home folder",
      "line 2 names the user name",
      "line 3 names the host name",
      "line 4 names an e-mail address",
      "line 5 names CLAUDE.md",
      "line 5 names AGENTS.md",
    ]);
  });

  test("is refused for a temporary path left unredacted, in either spelling", () => {
    const left = [
      JSON.stringify({ cwd: "/private/tmp/tend-record-1/work" }),
      JSON.stringify({
        memory:
          "[redacted]/.claude/projects/-private-tmp-tend-record-1-work/memory/",
      }),
    ];
    expect(uncleanness([init({}), ...left], [SERVER], ME)).toEqual([
      "line 2 names a temporary path",
      "line 3 names a temporary path",
    ]);
  });
});

describe("the temporary paths a run names", () => {
  test("are every distinct one, slashed or flattened into a folder name, so the recorder can redact them", () => {
    const lines = [
      JSON.stringify({
        cwd: "/private/tmp/tend-record-1/work",
        socket: "/tmp/cc-socks/42.sock",
      }),
      JSON.stringify({
        out: "/var/folders/xy/T/claude-1/task.output",
        again: "/private/tmp/tend-record-1/work",
      }),
      JSON.stringify({
        memory:
          "/Users/person/.claude/projects/-private-tmp-tend-record-1-work/memory/",
      }),
    ];
    expect([...temporaryPaths(lines)].sort()).toEqual([
      "-private-tmp-tend-record-1-work",
      "/private/tmp/tend-record-1/work",
      "/tmp/cc-socks/42.sock",
      "/var/folders/xy/T/claude-1/task.output",
    ]);
  });
});
