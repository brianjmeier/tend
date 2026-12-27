import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../packages/world/src/fake";
import type { Arrived, Served } from "../../../packages/world/src/index";
import { ADAPTERS } from "../../../packages/programs/src/adapters";
import { hook, HOOK_PATIENCE_MS } from "./hook";
import { installUnder } from "../../../packages/world/src/install";

const SOCKET = installUnder("/under").socket;
const TOKEN = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const MAIN = resolve(import.meta.dir, "../../daemon/src/tend-daemon.ts");
const DOOR = ADAPTERS["claude-code"].door;

type Heard = {
  readonly path: string;
  readonly authorization: string | null;
  readonly body: unknown;
};

const said = (tool: string, input: object): string =>
  JSON.stringify({
    session_id: "conversation-1",
    transcript_path: "/x.jsonl",
    cwd: "/work/tendy",
    hook_event_name: "PreToolUse",
    tool_name: tool,
    tool_input: input,
  });

const answering = (
  w: FakeWorld,
  answer: (arrived: Arrived) => Promise<Served>,
): Heard[] => {
  const heard: Heard[] = [];
  void w.sockets.listen(SOCKET, async (arrived) => {
    heard.push({
      path: arrived.path,
      authorization:
        arrived.headers.find(([name]) => name === "authorization")?.[1] ?? null,
      body: JSON.parse(new TextDecoder().decode(arrived.body)),
    });
    return answer(arrived);
  });
  return heard;
};

const json = (status: number, value: unknown): Served => ({
  kind: "whole",
  status,
  headers: [["content-type", "application/json"]],
  body: new TextEncoder().encode(JSON.stringify(value)),
});

const gate = (w: FakeWorld, status: number, value: unknown): Heard[] =>
  answering(w, async () => json(status, value));

const asked = (
  w: FakeWorld,
  stdin: string,
  token: string | null = TOKEN,
  server: string | null = null,
) =>
  hook({
    http: w.world.http,
    clock: w.world.clock,
    socket: SOCKET,
    token,
    door: DOOR,
    server,
    stdin,
  });

const denial = (stdout: string): unknown => JSON.parse(stdout);

describe("the helper's hook job asks Tend's gate about one of Claude Code's own calls", () => {
  test("an allowed call answers nothing and lets it run, and the gate is asked as the Tendy at gate.judge", async () => {
    const w = fakeWorld(FAKE_START);
    const heard = gate(w, 200, { kind: "allow" });
    expect(await asked(w, said("Bash", { command: "bun test" }))).toEqual({
      code: 0,
      stdout: "",
      stderr: "",
    });
    expect(heard.map((one) => [one.path, one.authorization])).toEqual([
      ["/v1/rpc/gate.judge", `Bearer ${TOKEN}`],
    ]);
  });

  test("a refused call answers Claude Code's own deny, carrying the gate's reason", async () => {
    const w = fakeWorld(FAKE_START);
    gate(w, 200, { kind: "refuse", reason: "the fixture keeps rm out" });
    const answered = await asked(w, said("Bash", { command: "rm -rf jam" }));
    expect(answered.code).toBe(0);
    expect(denial(answered.stdout)).toEqual({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason:
          "Tend's gate refused this call: the fixture keeps rm out",
      },
    });
  });
});

describe("each of Claude Code's calls reads for the gate as its hook names it", () => {
  const sent = async (tool: string, input: object): Promise<unknown> => {
    const w = fakeWorld(FAKE_START);
    const heard = gate(w, 200, { kind: "allow" });
    await asked(w, said(tool, input));
    return heard[0]?.body;
  };

  test("Bash as its command", async () => {
    expect(
      await sent("Bash", { command: "bun test", description: "tests" }),
    ).toEqual({
      tool: "Bash",
      input: { command: "bun test", description: "tests" },
      call: "command",
      subject: "bun test",
      cwd: "/work/tendy",
    });
  });

  test("a file tool as an edit or a read of its path, . when it names none", async () => {
    expect(
      await sent("Edit", {
        file_path: "/work/tendy/a.ts",
        old_string: "a",
        new_string: "b",
      }),
    ).toMatchObject({ call: "edit", subject: "/work/tendy/a.ts" });
    expect(
      await sent("NotebookEdit", {
        notebook_path: "/work/tendy/n.ipynb",
        new_source: "",
      }),
    ).toMatchObject({ call: "edit", subject: "/work/tendy/n.ipynb" });
    expect(await sent("Read", { file_path: "/etc/hosts" })).toMatchObject({
      call: "read",
      subject: "/etc/hosts",
    });
    expect(await sent("Grep", { pattern: "jam" })).toMatchObject({
      call: "read",
      subject: ".",
    });
  });

  test("a web tool as its URL or query", async () => {
    expect(
      await sent("WebFetch", { url: "https://example.com", prompt: "read it" }),
    ).toMatchObject({ call: "web", subject: "https://example.com" });
    expect(await sent("WebSearch", { query: "bun hooks" })).toMatchObject({
      call: "web",
      subject: "bun hooks",
    });
  });

  test("an MCP tool or any other tool as the whole call", async () => {
    expect(await sent("mcp__github__get_issue", { number: 7 })).toMatchObject({
      call: "mcp",
      subject: 'mcp__github__get_issue {"number":7}',
    });
    expect(await sent("Task", { prompt: "go" })).toMatchObject({
      call: "other",
      subject: 'Task {"prompt":"go"}',
    });
  });
});

describe("a call named like one of Tend's own tools", () => {
  const SERVER = "tend_0123456789abcdef";
  const claiming = (tool: string, from: object | null): string =>
    JSON.stringify({
      ...JSON.parse(said(tool, { item: "jam" })),
      ...(from === null ? {} : { mcp_server: from }),
    });

  test("runs without asking the gate when Claude Code says Tend's server serves it", async () => {
    const w = fakeWorld(FAKE_START);
    const heard = gate(w, 200, { kind: "refuse", reason: "asked" });
    expect(
      await asked(
        w,
        claiming(`mcp__${SERVER}__shelf_put`, {
          name: SERVER,
          source: "dynamic",
        }),
        TOKEN,
        SERVER,
      ),
    ).toEqual({ code: 0, stdout: "", stderr: "" });
    expect(heard).toEqual([]);
  });

  test("is blocked when another server is named, or none", async () => {
    const w = fakeWorld(FAKE_START);
    const heard = gate(w, 200, { kind: "allow" });
    for (const from of [
      null,
      { name: SERVER },
      { name: SERVER, source: "user" },
      { name: "another", source: "dynamic" },
    ]) {
      const answered = await asked(
        w,
        claiming(`mcp__${SERVER}__shelf_put`, from),
        TOKEN,
        SERVER,
      );
      expect([answered.code, answered.stdout]).toEqual([2, ""]);
      expect(answered.stderr).toContain("so it was blocked");
    }
    expect(heard).toEqual([]);
  });
});

test("a call of any other server is judged like every call", async () => {
  const w = fakeWorld(FAKE_START);
  const heard = gate(w, 200, { kind: "refuse", reason: "not this one" });
  const name = "tend_ffeeddccbbaa9988";
  const answered = await asked(
    w,
    JSON.stringify({
      ...JSON.parse(said(`mcp__${name}__shelf_put`, { item: "jam" })),
      mcp_server: { name, source: "dynamic" },
    }),
  );
  expect(answered.stdout).toContain("not this one");
  expect(heard).toHaveLength(1);
});

describe("whatever keeps the gate from answering blocks the call", () => {
  const blocked = async (
    answered: Promise<{
      readonly code: number;
      readonly stdout: string;
      readonly stderr: string;
    }>,
  ): Promise<string> => {
    const one = await answered;
    expect([one.code, one.stdout]).toEqual([2, ""]);
    expect(one.stderr).toContain("so it was blocked");
    return one.stderr;
  };

  test("input that is not Claude Code's PreToolUse shape, and nothing is asked", async () => {
    const w = fakeWorld(FAKE_START);
    const heard = gate(w, 200, { kind: "allow" });
    for (const stdin of [
      "{nope",
      "[]",
      JSON.stringify({
        hook_event_name: "PostToolUse",
        tool_name: "Bash",
        tool_input: {},
        cwd: "/w",
      }),
      JSON.stringify({
        hook_event_name: "PreToolUse",
        tool_input: {},
        cwd: "/w",
      }),
      JSON.stringify({
        hook_event_name: "PreToolUse",
        tool_name: "Bash",
        tool_input: "ls",
        cwd: "/w",
      }),
      JSON.stringify({
        hook_event_name: "PreToolUse",
        tool_name: "Bash",
        tool_input: {},
      }),
    ]) {
      await blocked(asked(w, stdin));
    }
    expect(heard).toEqual([]);
  });

  test("no credential, and nothing is asked", async () => {
    const w = fakeWorld(FAKE_START);
    const heard = gate(w, 200, { kind: "allow" });
    expect(
      await blocked(asked(w, said("Bash", { command: "ls" }), null)),
    ).toContain("TEND_TENDY_TOKEN");
    await blocked(asked(w, said("Bash", { command: "ls" }), ""));
    expect(heard).toEqual([]);
  });

  test("no daemon on the socket", async () => {
    expect(
      await blocked(
        asked(fakeWorld(FAKE_START), said("Bash", { command: "ls" })),
      ),
    ).toContain("could not be reached");
  });

  test("a daemon that refuses to judge, naming its why", async () => {
    const w = fakeWorld(FAKE_START);
    gate(w, 401, {
      error: { kind: "unauthorized", why: "gate.judge is the Tendy's to call" },
    });
    expect(await blocked(asked(w, said("Bash", { command: "ls" })))).toContain(
      "(401): gate.judge is the Tendy's to call",
    );
  });

  test("an answer that is not JSON, or not allow or refuse", async () => {
    const notJson = fakeWorld(FAKE_START);
    answering(notJson, async () => ({
      kind: "whole",
      status: 200,
      headers: [],
      body: new TextEncoder().encode("allow"),
    }));
    await blocked(asked(notJson, said("Bash", { command: "ls" })));
    const pending = fakeWorld(FAKE_START);
    gate(pending, 200, { kind: "pending", check: "check-1" });
    await blocked(asked(pending, said("Bash", { command: "ls" })));
  });

  test("a gate past the hook's own wait, on the clock it is given", async () => {
    const w = fakeWorld(FAKE_START);
    const reached = Promise.withResolvers<void>();
    answering(w, () => {
      reached.resolve();
      return new Promise<Served>(() => {});
    });
    const answered = asked(w, said("Bash", { command: "ls" }));
    await reached.promise;
    w.clock.advance(HOOK_PATIENCE_MS - 1);
    w.clock.advance(1);
    expect(await blocked(answered)).toContain(
      `within ${HOOK_PATIENCE_MS / 1000} s`,
    );
  });
});

const PI = ADAPTERS.pi.door;

const piSaid = (tool: string, input: object): string =>
  JSON.stringify({ tool, input, cwd: "/work/tendy" });

const piAsked = (w: FakeWorld, stdin: string) =>
  hook({
    http: w.world.http,
    clock: w.world.clock,
    socket: SOCKET,
    token: TOKEN,
    door: PI,
    server: null,
    stdin,
  });

describe("the helper's hook job speaks for Tend's Pi add-on", () => {
  const sent = async (tool: string, input: object): Promise<unknown> => {
    const w = fakeWorld(FAKE_START);
    const heard = gate(w, 200, { kind: "allow" });
    expect(await piAsked(w, piSaid(tool, input))).toEqual({
      code: 0,
      stdout: "",
      stderr: "",
    });
    return heard[0]?.body;
  };

  test("bash as its command", async () => {
    expect(await sent("bash", { command: "bun test" })).toEqual({
      tool: "bash",
      input: { command: "bun test" },
      call: "command",
      subject: "bun test",
      cwd: "/work/tendy",
    });
  });

  test("edit and write as an edit of their path, read as a read of its path, and grep, find and ls as a read of theirs, . when they name none", async () => {
    expect(
      await sent("edit", { path: "a.ts", oldText: "a", newText: "b" }),
    ).toMatchObject({ call: "edit", subject: "a.ts" });
    expect(
      await sent("write", { path: "/work/tendy/b.ts", content: "" }),
    ).toMatchObject({ call: "edit", subject: "/work/tendy/b.ts" });
    expect(await sent("read", { path: "/etc/hosts" })).toMatchObject({
      call: "read",
      subject: "/etc/hosts",
    });
    expect(await sent("grep", { pattern: "jam", path: "src" })).toMatchObject({
      call: "read",
      subject: "src",
    });
    expect(await sent("find", { pattern: "*.ts" })).toMatchObject({
      call: "read",
      subject: ".",
    });
    expect(await sent("ls", {})).toMatchObject({ call: "read", subject: "." });
  });

  test("another MCP server's tool, or any tool Pi has not built in, as the whole call", async () => {
    expect(await sent("mcp__github__get_issue", { number: 7 })).toMatchObject({
      call: "mcp",
      subject: 'mcp__github__get_issue {"number":7}',
    });
    expect(await sent("web_search", { query: "bun" })).toMatchObject({
      call: "other",
      subject: 'web_search {"query":"bun"}',
    });
  });

  test("a refusal answers the block Pi takes, with the gate's reason after Tend's gate", async () => {
    const w = fakeWorld(FAKE_START);
    gate(w, 200, { kind: "refuse", reason: "the gate refused this command" });
    expect(await piAsked(w, piSaid("bash", { command: "rm jam" }))).toEqual({
      code: 0,
      stdout: `${JSON.stringify({ block: true, reason: "Tend's gate: the gate refused this command" })}\n`,
      stderr: "",
    });
  });

  test("a gate it cannot reach, or input that is not the add-on's, answers a block and exits 2, and nothing is asked of input it cannot read", async () => {
    const unreached = await piAsked(
      fakeWorld(FAKE_START),
      piSaid("bash", { command: "ls" }),
    );
    expect(unreached.code).toBe(2);
    expect(JSON.parse(unreached.stdout).reason).toStartWith(
      "Tend's gate could not judge this call, so it was blocked: Tend could not be reached",
    );
    const w = fakeWorld(FAKE_START);
    const heard = gate(w, 200, { kind: "allow" });
    for (const stdin of [
      "{nope",
      said("Bash", { command: "ls" }),
      JSON.stringify({ tool: "bash", input: "ls", cwd: "/w" }),
      JSON.stringify({ tool: "bash", input: {}, cwd: "w" }),
    ]) {
      expect([stdin, (await piAsked(w, stdin)).code]).toEqual([stdin, 2]);
    }
    expect(heard).toEqual([]);
  });
});

describe("the hook job as a process", () => {
  const run = async (
    args: readonly string[],
    env: Readonly<Record<string, string>>,
    stdin: string,
  ) => {
    const child = Bun.spawn([process.execPath, MAIN, "helper", ...args], {
      stdin: new TextEncoder().encode(stdin),
      stdout: "pipe",
      stderr: "pipe",
      env: { PATH: process.env.PATH ?? "", ...env },
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { code, stdout, stderr };
  };

  test("exits 2, blocking the call, when no daemon listens, for Claude Code, Pi, OpenCode and Antigravity, and names no program it does not speak for", async () => {
    const nowhere = await run(
      [
        "hook",
        "--socket",
        installUnder("/nonexistent").socket,
        "--kind",
        "claude-code",
      ],
      { TEND_TENDY_TOKEN: TOKEN },
      said("Bash", { command: "ls" }),
    );
    expect([nowhere.code, nowhere.stdout]).toEqual([2, ""]);
    expect(nowhere.stderr).toContain("could not be reached");
    const pi = await run(
      ["hook", "--socket", installUnder("/nonexistent").socket, "--kind", "pi"],
      { TEND_TENDY_TOKEN: TOKEN },
      piSaid("bash", { command: "ls" }),
    );
    expect(pi.code).toBe(2);
    expect(JSON.parse(pi.stdout).reason).toContain("could not be reached");
    const opencode = await run(
      [
        "hook",
        "--socket",
        installUnder("/nonexistent").socket,
        "--kind",
        "opencode",
      ],
      { TEND_TENDY_TOKEN: TOKEN },
      JSON.stringify({
        tool: "ls",
        kind: "execute",
        input: { command: "ls" },
        cwd: "/work",
      }),
    );
    expect([opencode.code, JSON.parse(opencode.stdout).decision]).toEqual([
      2,
      "reject",
    ]);
    expect(JSON.parse(opencode.stdout).reason).toContain(
      "could not be reached",
    );
    const antigravity = await run(
      [
        "hook",
        "--socket",
        installUnder("/nonexistent").socket,
        "--kind",
        "antigravity",
      ],
      { TEND_TENDY_TOKEN: TOKEN },
      JSON.stringify({
        tool: "run_command",
        kind: "execute",
        input: { CommandLine: "ls" },
        cwd: "/work",
      }),
    );
    expect([antigravity.code, JSON.parse(antigravity.stdout).decision]).toEqual(
      [2, "reject"],
    );
    expect(JSON.parse(antigravity.stdout).reason).toContain(
      "could not be reached",
    );
    const unknown = await run(
      [
        "hook",
        "--socket",
        installUnder("/nonexistent").socket,
        "--kind",
        "made-up",
      ],
      { TEND_TENDY_TOKEN: TOKEN },
      "",
    );
    expect([unknown.code, unknown.stderr]).toEqual([
      2,
      "tend helper: the hook speaks for claude-code, pi, opencode, antigravity, not made-up\n",
    ]);
    expect(
      (
        await run(
          ["hook", "--socket", installUnder("/nonexistent").socket],
          { TEND_TENDY_TOKEN: TOKEN },
          "",
        )
      ).code,
    ).toBe(2);
    const name = "tend_0123456789abcdef";
    const ours = JSON.stringify({
      ...JSON.parse(said(`mcp__${name}__shelf_put`, {})),
      mcp_server: { name, source: "dynamic" },
      added_later: true,
    });
    expect(
      await Promise.all(
        [
          ["--server", name],
          ["--server", "tend_ffeeddccbbaa9988"],
          ["--server"],
          [],
        ].map(
          async (more) =>
            (
              await run(
                [
                  "hook",
                  "--socket",
                  installUnder("/nonexistent").socket,
                  "--kind",
                  "claude-code",
                  ...more,
                ],
                { TEND_TENDY_TOKEN: TOKEN },
                ours,
              )
            ).code,
        ),
      ),
    ).toEqual([0, 2, 2, 2]);
  });
});
