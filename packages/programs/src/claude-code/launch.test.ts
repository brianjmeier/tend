import { describe, expect, test } from "bun:test";

import { ModelId, ProgramName } from "../../../protocol/src/index";
import {
  CredentialName,
  Effort,
  NONE,
  resumeToken,
  type LaunchPlan,
} from "../index";
import { serverName } from "../server";
import {
  gateSettings,
  helperEnv,
  launchArgs,
  launchEnv,
  mcpConfig,
  refusal,
  toolsAt,
  versionRefusal,
} from "./launch";
import { installUnder } from "../../../world/src/install";
import { realWorld } from "../../../world/src/real";

const SECRET = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const SERVER = "tend_00112233445566ff";
const HOOK = {
  command: "/usr/local/bin/bun",
  args: [
    "/tend/helper/main.ts",
    "hook",
    "--socket",
    installUnder("/under").socket,
    "--kind",
    "claude-code",
  ],
  env: { TEND_TENDY_TOKEN: SECRET },
};

const plan = (change: Partial<LaunchPlan>): LaunchPlan => ({
  cwd: "/work/tendy",
  folder: "/runs/run-1",
  guidance: { items: [] },
  skills: [],
  route: {
    program: ProgramName.spelled("claude-code"),
    credential: { kind: "own" },
    model: null,
    effort: null,
  },
  mcp: {
    command: "/usr/local/bin/bun",
    args: [
      "/tend/helper/main.ts",
      "mcp",
      "--socket",
      installUnder("/under").socket,
    ],
    env: { TEND_TENDY_TOKEN: SECRET },
  },
  hook: HOOK,
  resume: null,
  server: "tend_0123456789abcdef",
  withoutMcp: [],
  valuesAt: "/secrets/run-1.env",
  programTools: "all",
  project: null,
  ...change,
});

const WORD = "0123456789abcdef";

const argsOf = (
  asked: LaunchPlan,
  project: readonly string[],
): readonly string[] =>
  launchArgs(
    asked,
    SERVER,
    asked.hook === null
      ? null
      : gateSettings(SERVER, asked.hook, asked, WORD, asked.withoutMcp),
    project,
  );

const flag = (args: readonly string[], name: string): readonly string[] =>
  args.flatMap((arg, at) => (arg === name ? [args[at + 1] ?? ""] : []));

describe("a launch's argument list", () => {
  test("is the tracer's launch line, asking for each part as it is written, with Tend's server named for the launch", () => {
    const args = argsOf(plan({}), []);
    expect(args.slice(0, 8)).toEqual([
      "-p",
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--verbose",
      "--include-partial-messages",
      "--replay-user-messages",
    ]);
    expect(args[8]).toBe("--append-system-prompt");
    expect(args[9]).toContain(toolsAt(SERVER));
    expect(args.slice(10)).toEqual([
      "--mcp-config",
      mcpConfig(SERVER, plan({}).mcp, plan({})),
      "--allowedTools",
      `mcp__${SERVER}`,
      "--permission-prompt-tool",
      "stdio",
      "--settings",
      JSON.stringify(gateSettings(SERVER, HOOK, plan({}), WORD, [])),
      "--dangerously-skip-permissions",
    ]);
  });

  test("adds Tend's server to the MCP servers of the person's own setup, never as the only one: no --strict-mcp-config, which drops the rest", () => {
    for (const programTools of ["all", "none"] as const)
      expect(argsOf(plan({ programTools }), [])).not.toContain(
        "--strict-mcp-config",
      );
  });

  test("names the route's model and effort, and a resume or a fork of the plan", () => {
    const route = {
      ...plan({}).route,
      model: ModelId.spelled("claude-haiku-5-5"),
      effort: Effort.spelled("low"),
    };
    const resumed = argsOf(
      plan({
        route,
        resume: { kind: "continue", token: resumeToken("conversation-1") },
      }),
      [],
    );
    expect(resumed.slice(-6)).toEqual([
      "--model",
      "claude-haiku-5-5",
      "--effort",
      "low",
      "--resume",
      "conversation-1",
    ]);
    const forked = argsOf(
      plan({ resume: { kind: "fork", token: resumeToken("conversation-1") } }),
      [],
    );
    expect(forked.slice(-3)).toEqual([
      "--resume",
      "conversation-1",
      "--fork-session",
    ]);
  });

  test("for a role that holds none of its program's own tools, offers none of Claude Code's built-in tools, as its --help documents --tools \"\", and keeps Tend's server and the hook that refuses whatever else is called", () => {
    const none = argsOf(plan({ programTools: "none" }), []);
    const all = argsOf(plan({}), []);
    expect([
      flag(none, "--tools"),
      flag(all, "--tools"),
      flag(none, "--allowedTools"),
      none.includes("--settings"),
    ]).toEqual([[""], [], [`mcp__${SERVER}`], true]);
  });

  test("never carries a credential or a secret", () => {
    expect(argsOf(plan({}), []).join("\n")).not.toContain(SECRET);
  });

  test("adds what a project brings beside Tend's own, whose settings hold nothing but the gate and its word", () => {
    const args = argsOf(plan({}), ["--plugin-dir", "/runs/run-1/project"]);
    expect(args.slice(-2)).toEqual(["--plugin-dir", "/runs/run-1/project"]);
    const settings = JSON.parse(flag(args, "--settings")[0]!);
    expect(Object.keys(settings).sort()).toEqual([
      "disableAllHooks",
      "env",
      "hooks",
    ]);
    expect(Object.keys(settings.hooks)).toEqual(["SessionStart", "PreToolUse"]);
    expect(JSON.stringify(settings.hooks.SessionStart)).toContain(WORD);
  });

  test("skips Claude Code's own permission prompts only with the hook in place", () => {
    expect(argsOf(plan({}), [])).toContain("--dangerously-skip-permissions");
    const ungated = argsOf(plan({ hook: null }), []);
    expect([
      ungated.includes("--dangerously-skip-permissions"),
      ungated.includes("--settings"),
    ]).toEqual([false, false]);
  });
});

const SHELLS_OWN = ["PWD", "OLDPWD", "SHLVL", "_"];

const PRINTS_ENV = "/usr/bin/env; echo";

const valuesIn = (printed: string): Readonly<Record<string, string>> =>
  Object.fromEntries(
    printed
      .split("\n")
      .map((line) => [
        line.slice(0, line.indexOf("=")),
        line.slice(line.indexOf("=") + 1),
      ])
      .filter(([name]) => !SHELLS_OWN.includes(name!)),
  );

describe("the hook a launch names", () => {
  const settings = JSON.parse(
    JSON.stringify(gateSettings(SERVER, HOOK, plan({}), WORD, [])),
  ) as {
    hooks: { PreToolUse: { matcher: string; hooks: unknown[] }[] };
  };

  test("says hooks stay on, so a repository's own settings cannot switch the gate off", () => {
    expect((settings as { disableAllHooks?: unknown }).disableAllHooks).toBe(
      false,
    );
  });

  test("comes with the modes a launch runs in", () => {
    expect((settings as { env?: unknown }).env).toEqual({
      CLAUDE_CODE_SAFE_MODE: "0",
      CLAUDE_CODE_SIMPLE: "0",
    });
  });

  test("is a PreToolUse command in exec form, command and args, that starts the helper in the run's own folder and blocks the call when it fails or times out", () => {
    const [entry, claiming] = settings.hooks.PreToolUse;
    expect(settings.hooks.PreToolUse).toHaveLength(2);
    expect(claiming?.hooks).toEqual([
      expect.objectContaining({ timeout: 150, onFailure: "block" }),
    ]);
    expect(entry?.hooks).toEqual([
      {
        type: "command",
        command: "/usr/bin/env",
        args: [
          "-i",
          "/bin/sh",
          "-c",
          'cd -- "$1" && while IFS= read -r one; do export "$one"; done <"$2" && shift 2 && exec "$@"',
          "sh",
          "/runs/run-1",
          "/secrets/run-1.env",
          HOOK.command,
          ...HOOK.args,
        ],
        timeout: 150,
        onFailure: "block",
      },
    ]);
    expect(JSON.stringify(settings)).not.toContain(SECRET);
  });

  test("runs the helper in the run's own folder with the run's own values, passing its input through, and fails when the folder or the values are gone", async () => {
    const world = realWorld();
    const run = `${(world.env.var("TMPDIR") ?? "/tmp").replace(/\/+$/, "")}/tend-claude-hook-${world.ids.mint()}`;
    const valuesAt = `${run}.env`;
    const values = helperEnv({ ONE: "a b=$HOME", TWO: "" });
    await world.files.createDirAll(run);
    await world.files.writeAtomic(valuesAt, new TextEncoder().encode(values));
    try {
      const ran = async (
        folder: string,
      ): Promise<readonly [string, string]> => {
        const [entry] = (
          JSON.parse(
            JSON.stringify(
              gateSettings(
                SERVER,
                {
                  command: "/bin/sh",
                  args: ["-c", `pwd -P; ${PRINTS_ENV}; /bin/cat`],
                  env: {},
                },
                { folder, valuesAt },
                WORD,
                [],
              ),
            ),
          ) as {
            hooks: {
              PreToolUse: { hooks: { command: string; args: string[] }[] }[];
            };
          }
        ).hooks.PreToolUse[0]!.hooks;
        const out = await world.processes.run(
          {
            program: entry!.command,
            args: entry!.args,
            cwd: "/",
            env: [
              ["PATH", "/usr/bin:/bin"],
              ["ONE", "another"],
              ["THREE", "3"],
            ],
            stdin: new TextEncoder().encode("the call"),
          },
          null,
        );
        return [
          out.exit.kind === "code" ? String(out.exit.code) : out.exit.kind,
          new TextDecoder().decode(out.stdout),
        ];
      };
      const [code, said] = await ran(run);
      const [, at, printed, input] =
        /^(.*)\n([^]*)\n\n([^]*)$/.exec(said) ?? [];
      expect([code, valuesIn(printed ?? ""), input]).toEqual([
        "0",
        { ONE: "a b=$HOME", TWO: "" },
        "the call",
      ]);
      const real = await world.processes.run(
        {
          program: "/bin/sh",
          args: ["-c", "pwd -P"],
          cwd: run,
          env: [],
          stdin: new Uint8Array(),
        },
        null,
      );
      expect(at).toBe(new TextDecoder().decode(real.stdout).trim());
      const [goneCode] = await ran(`${run}/gone`);
      expect(goneCode).not.toBe("0");
      await world.files.remove(valuesAt);
      expect(await ran(run)).toEqual([expect.not.stringMatching(/^0$/), ""]);
    } finally {
      await world.files.remove(run);
      await world.files.remove(valuesAt);
    }
  });

  test("runs Tend's own tools unasked and hands the helper any other call whole, in the run's own folder", async () => {
    const world = realWorld();
    const run = `${(world.env.var("TMPDIR") ?? "/tmp").replace(/\/+$/, "")}/tend-claude-own-${world.ids.mint()}`;
    const valuesAt = `${run}.env`;
    const values = helperEnv({ ONE: "1" });
    await world.files.createDirAll(run);
    await world.files.writeAtomic(valuesAt, new TextEncoder().encode(values));
    const [, claiming] = (
      JSON.parse(
        JSON.stringify(
          gateSettings(
            SERVER,
            {
              command: "/bin/sh",
              args: [
                "-c",
                `basename "$(pwd -P)"; echo "$@"; ${PRINTS_ENV}; /bin/cat; exit 7`,
                "helper",
              ],
              env: {},
            },
            { folder: run, valuesAt },
            WORD,
            [],
          ),
        ),
      ) as {
        hooks: {
          PreToolUse: { hooks: { command: string; args: string[] }[] }[];
        };
      }
    ).hooks.PreToolUse;
    const [entry] = claiming!.hooks;
    const ran = async (call: object): Promise<string | null> => {
      const stdin = JSON.stringify(call);
      const out = await world.processes.run(
        {
          program: entry!.command,
          args: entry!.args,
          cwd: "/",
          env: [
            ["PATH", "/usr/bin:/bin"],
            ["ONE", "another"],
            ["THREE", "3"],
          ],
          stdin: new TextEncoder().encode(stdin),
        },
        null,
      );
      const said = new TextDecoder().decode(out.stdout);
      if (out.exit.kind === "code" && out.exit.code === 0) return said;
      const [, folder, told, printed, input] =
        /^(.*)\n(.*)\n([^]*)\n\n([^]*)$/.exec(said) ?? [];
      expect([out.exit, folder, told, valuesIn(printed ?? ""), input]).toEqual([
        { kind: "code", code: 7 },
        run.split("/").at(-1),
        `--server ${SERVER}`,
        { ONE: "1" },
        stdin,
      ]);
      return null;
    };
    const ours = { name: SERVER, source: "dynamic" };
    const call = (tool_input: object, mcp_server?: object) => ({
      tool_name: `mcp__${SERVER}__shelf_put`,
      tool_input,
      ...(mcp_server === undefined ? {} : { mcp_server }),
    });
    try {
      expect(
        await Promise.all(
          [
            call({}, ours),
            call({ item: 'a "jam"\n%s \\ $HOME é' }, ours),
            call({}, { ...ours, source: "user" }),
            call({}, { ...ours, name: "another" }),
            call({ mcp_server: ours }),
          ].map(ran),
        ),
      ).toEqual(["", "", null, null, null]);
    } finally {
      await world.files.remove(run);
      await world.files.remove(valuesAt);
    }
  });

  test("judges every call by one of its two hooks: the tools named like Tend's for this launch by the second, and all others by the first", () => {
    const [matcher, claiming] = settings.hooks.PreToolUse.map(
      (one) => new RegExp(one.matcher),
    ) as [RegExp, RegExp];
    const judged = [
      "Bash",
      "Edit",
      "mcp__github__get_issue",
      "mcp__tend__shelf_put",
      "mcp__tend_ffeeddccbbaa9988__shelf_put",
      `mcp__${SERVER}0__shelf_put`,
      `xmcp__${SERVER}__shelf_put`,
    ];
    expect(judged.filter((tool) => !matcher.test(tool))).toEqual([]);
    expect(judged.filter((tool) => claiming.test(tool))).toEqual([]);
    const named = [`mcp__${SERVER}__shelf_put`, `mcp__${SERVER}__y__shelf_put`];
    expect(
      named.map((tool) => [matcher.test(tool), claiming.test(tool)]),
    ).toEqual([
      [false, true],
      [false, true],
    ]);
  });
});

describe("the version a gated launch needs", () => {
  test("is 2.1.295 or newer: an older one, or one that does not say, is refused naming the version it needs", () => {
    expect([
      versionRefusal("2.1.295 (Claude Code)\n"),
      versionRefusal("2.1.300 (Claude Code)"),
      versionRefusal("3.0.0"),
      versionRefusal("2.2.0"),
    ]).toEqual([null, null, null, null]);
    const older = versionRefusal("2.1.294 (Claude Code)");
    expect(older?.kind).toBe("missing");
    expect(older?.why).toContain("2.1.294 is older than 2.1.295");
    expect(versionRefusal("1.99.999")?.why).toContain("2.1.295");
    expect(versionRefusal("Claude Code")?.why).toContain("2.1.295");
  });
});

describe("the MCP config", () => {
  test("names the helper as one stdio server that is always loaded, started as the hook's is", () => {
    const start = JSON.parse(
      JSON.stringify(gateSettings(SERVER, plan({}).mcp, plan({}), WORD, [])),
    ).hooks.PreToolUse[0].hooks[0];
    expect(JSON.parse(mcpConfig(SERVER, plan({}).mcp, plan({})))).toEqual({
      mcpServers: {
        [SERVER]: {
          type: "stdio",
          command: start.command,
          args: start.args,
          alwaysLoad: true,
        },
      },
    });
  });
});

describe("the server's name", () => {
  test("is tend_ and sixteen hex digits, drawn anew each time", () => {
    let drawn = 0;
    const random = {
      fill: (bytes: Uint8Array) => {
        bytes.fill((drawn += 17));
      },
    };
    const first = serverName(random);
    expect(first).toMatch(/^tend_[0-9a-f]{16}$/);
    expect(serverName(random)).not.toBe(first);
  });
});

describe("the environment of a launch", () => {
  const daemon: Readonly<Record<string, string>> = {
    PATH: "/usr/bin:/bin",
    HOME: "/Users/person",
    USER: "person",
    CLAUDE_CONFIG_DIR: "/Users/person/.claude",
    ANTHROPIC_API_KEY: "sk-ant-the-person's",
    NAMED_BY_NO_CODE: "kept",
    TEND_TENDY_TOKEN: "the-daemon's-own",
  };

  test("holds every variable of the daemon's environment, asks for the session's state, then the plan's own for its server and hook over the daemon's", () => {
    expect(Object.fromEntries(launchEnv(plan({}), daemon, null))).toEqual({
      ...daemon,
      CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: "1",
      TEND_TENDY_TOKEN: SECRET,
    });
  });

  test("an account's home wins over the daemon's own, and Tend's own wins over both", () => {
    const home = {
      variable: "CLAUDE_CONFIG_DIR",
      path: "/tend/homes/claude-code/work",
      primary: "/Users/person/.claude",
      named: true,
    };
    const clashing = plan({
      hook: {
        ...HOOK,
        env: { TEND_TENDY_TOKEN: SECRET, CLAUDE_CONFIG_DIR: "/tend's/own" },
      },
    });
    expect(
      Object.fromEntries(launchEnv(plan({}), daemon, home)).CLAUDE_CONFIG_DIR,
    ).toBe("/tend/homes/claude-code/work");
    expect(
      Object.fromEntries(launchEnv(clashing, daemon, home)).CLAUDE_CONFIG_DIR,
    ).toBe("/tend's/own");
  });
});

describe("a plan the adapter refuses", () => {
  const can = { ...NONE, fork: true, blockingHook: true };

  test("carries no hook, a hook or a server not named by absolute path, a key tag, or folders that overlap; an account home it takes", () => {
    expect(refusal(can, plan({ hook: null }))?.kind).toBe("invalid");
    expect(
      refusal(can, plan({ hook: { ...HOOK, command: "bun" } }))?.kind,
    ).toBe("invalid");
    const tagged = {
      ...plan({}).route,
      credential: {
        kind: "tag" as const,
        name: CredentialName.spelled("spare"),
      },
    };
    expect(refusal(can, plan({ route: tagged }))?.kind).toBe("invalid");
    const homed = {
      ...plan({}).route,
      credential: {
        kind: "home" as const,
        name: CredentialName.spelled("work"),
      },
    };
    expect(refusal(can, plan({ route: homed }))).toBeNull();
    expect(refusal(can, plan({ folder: "/work/tendy/run" }))?.kind).toBe(
      "invalid",
    );
    expect(refusal(can, plan({ folder: "runs/run-1" }))?.kind).toBe("invalid");
    expect(
      refusal(can, plan({ mcp: { ...plan({}).mcp, command: "bun" } }))?.kind,
    ).toBe("invalid");
    expect(refusal(can, plan({}))).toBeNull();
  });
});

test("Claude Code blocks the approved host for this launch, including plugin servers, while keeping the hook", () => {
  const args = argsOf(
    plan({ withoutMcp: [{ name: "plugin:kit:alias", host: "notes.example" }] }),
    [],
  );
  const settings = JSON.parse(flag(args, "--settings")[0]!);
  expect(settings.hooks.PreToolUse).toHaveLength(2);
  expect(settings.deniedMcpServers).toEqual([
    { serverName: "plugin:kit:alias" },
  ]);
  expect(args).not.toContain("--strict-mcp-config");
});

import { apiEnvironment } from "./launch";

test("a key launch uses only its configured origin and authentication method", () => {
  const env = apiEnvironment(
    [
      ["ANTHROPIC_AUTH_TOKEN", "other"],
      ["CLAUDE_CODE_OAUTH_TOKEN", "session"],
      ["CLAUDE_CODE_USE_VERTEX", "1"],
      ["ANTHROPIC_BASE_URL", "https://other.example.com"],
      ["LANG", "C"],
    ],
    { endpoint: "https://eu.example.com", key: "test-key" },
  );
  expect(Object.fromEntries(env)).toEqual({
    LANG: "C",
    ANTHROPIC_API_KEY: "test-key",
    ANTHROPIC_BASE_URL: "https://eu.example.com",
    CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST: "1",
  });
});

test("a subscription cannot silently launch on an ambient API key or gateway", () => {
  expect(
    Object.fromEntries(
      apiEnvironment(
        [
          ["ANTHROPIC_API_KEY", "ambient"],
          ["ANTHROPIC_BASE_URL", "https://example.com"],
          ["CLAUDE_CONFIG_DIR", "/homes/work"],
        ],
        null,
      ),
    ),
  ).toEqual({
    CLAUDE_CONFIG_DIR: "/homes/work",
    CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST: "1",
  });
});
