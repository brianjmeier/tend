import { isInteractionRequest } from "./asks";
import { describe, expect, test } from "bun:test";

import type { Json } from "../../../protocol/src/index";
import {
  allowed,
  hookAnswer,
  hookBlocked,
  hookCall,
  ownCall,
  question,
  tendToolOf,
} from "./hook";

const asked = (
  tool: string,
  kind: string,
  input: { readonly [key: string]: Json },
): string => question({ tool, kind, input, cwd: "/work" });

describe("the hook's door for Antigravity", () => {
  test("reads native Antigravity tools and ACP kinds by command, file, address, or MCP server", () => {
    expect(
      hookCall(asked("run_command", "execute", { CommandLine: "git status" })),
    ).toEqual({
      kind: "call",
      call: {
        tool: "run_command",
        input: { CommandLine: "git status" },
        call: "command",
        subject: "git status",
        cwd: "/work",
      },
    });
    expect(
      hookCall(
        asked("edit_file", "edit", {
          Path: "/work/a.ts",
          Target: "a",
          Replacement: "b",
        }),
      ),
    ).toMatchObject({ call: { call: "edit", subject: "/work/a.ts" } });
    expect(
      hookCall(
        asked("write_file", "edit", { Path: "/work/b.ts", Content: "x" }),
      ),
    ).toMatchObject({ call: { call: "edit", subject: "/work/b.ts" } });
    expect(
      hookCall(asked("read_file", "read", { Path: "/work/c.ts" })),
    ).toMatchObject({ call: { call: "read", subject: "/work/c.ts" } });
    expect(
      hookCall(asked("search_web", "fetch", { query: "acp protocol" })),
    ).toMatchObject({ call: { call: "web", subject: "acp protocol" } });
    expect(
      hookCall(
        asked("call_mcp_tool", "other", {
          ServerName: "linear",
          ToolName: "list_issues",
          Arguments: { team: "eng" },
        }),
      ),
    ).toMatchObject({
      call: { call: "mcp", subject: 'linear/list_issues {"team":"eng"}' },
    });
    expect(
      hookCall(asked("mcp_linear_list_issues", "other", { team: "eng" })),
    ).toMatchObject({
      call: { call: "mcp", subject: 'mcp_linear_list_issues {"team":"eng"}' },
    });
    expect(
      hookCall(asked("schedule", "other", { DurationSeconds: 10 })),
    ).toMatchObject({
      call: { call: "other", subject: 'schedule {"DurationSeconds":10}' },
    });
  });

  test("an ask it cannot read is unread, in words", () => {
    expect(hookCall("not json")).toEqual({
      kind: "unread",
      why: "Tend's Antigravity adapter sent no JSON object",
    });
    expect(
      hookCall(JSON.stringify({ kind: "execute", input: {}, cwd: "/work" })),
    ).toEqual({
      kind: "unread",
      why: "Tend's Antigravity adapter named no tool",
    });
    expect(
      hookCall(
        JSON.stringify({ tool: "run_command", input: {}, cwd: "/work" }),
      ),
    ).toEqual({
      kind: "unread",
      why: "Tend's Antigravity adapter named no kind of call for run_command",
    });
    expect(
      hookCall(
        JSON.stringify({
          tool: "run_command",
          kind: "execute",
          input: "ls",
          cwd: "/work",
        }),
      ),
    ).toEqual({
      kind: "unread",
      why: "Tend's Antigravity adapter sent no input object for run_command",
    });
    expect(
      hookCall(
        JSON.stringify({
          tool: "run_command",
          kind: "execute",
          input: {},
          cwd: "work",
        }),
      ),
    ).toEqual({
      kind: "unread",
      why: "Tend's Antigravity adapter named no folder run_command runs in",
    });
  });

  test("the gate's answer is allow or reject with its reason, and a hook that could not judge rejects and exits 2", () => {
    expect(
      allowed({
        exit: { kind: "code", code: 0 },
        stdout: new TextEncoder().encode(hookAnswer({ kind: "allow" }).stdout),
        stderr: new Uint8Array(),
      }),
    ).toBe(true);
    const refused = hookAnswer({ kind: "refuse", reason: "not today" });
    expect(JSON.parse(refused.stdout)).toEqual({
      decision: "reject",
      reason: "Tend's gate refused it: not today",
    });
    expect(
      allowed({
        exit: { kind: "code", code: 0 },
        stdout: new TextEncoder().encode(refused.stdout),
        stderr: new Uint8Array(),
      }),
    ).toBe(false);
    const blocked = hookBlocked("Tend could not be reached");
    expect([blocked.code, JSON.parse(blocked.stdout).decision]).toEqual([
      2,
      "reject",
    ]);
    expect(
      allowed({
        exit: { kind: "code", code: 2 },
        stdout: new TextEncoder().encode(hookAnswer({ kind: "allow" }).stdout),
        stderr: new Uint8Array(),
      }),
    ).toBe(false);
  });

  test("identifies Tend's own eager and proxied MCP tools without confusing external servers", () => {
    const server = "tend_0123456789abcdef";
    expect(tendToolOf(server, `mcp_${server}_shelf_put`, null, {})).toBe(
      "shelf_put",
    );
    expect(
      tendToolOf(server, "call_mcp_tool", null, {
        ServerName: server,
        ToolName: "shelf_put",
      }),
    ).toBe("shelf_put");
    expect(tendToolOf(server, null, `Run mcp_${server}_ping`, {})).toBe("ping");
    expect(
      tendToolOf(server, null, "MCP Tool ping?", {
        ServerName: server,
        ToolName: "ping",
      }),
    ).toBe("ping");
    expect(tendToolOf(server, "mcp_other_ping", null, {})).toBeNull();
    expect(
      tendToolOf(server, "call_mcp_tool", null, {
        ServerName: "other",
        ToolName: "ping",
      }),
    ).toBeNull();
    expect(
      tendToolOf(server, "run_command", "true", { CommandLine: "true" }),
    ).toBeNull();
  });

  test("ownCall classifies Antigravity calls directly", () => {
    expect(ownCall("run_command", { CommandLine: "ls -la" }, "other")).toEqual({
      kind: "command",
      line: "ls -la",
    });
    expect(ownCall("read_file", { Path: "/work/readme.md" }, "other")).toEqual({
      kind: "tool",
      call: "read",
      subject: "/work/readme.md",
    });
    expect(ownCall("other", { a: 1 }, "other")).toEqual({
      kind: "tool",
      call: "other",
      subject: 'other {"a":1}',
    });
  });
});

test("legacy choices are distinct from typed permission requests", () => {
  const toolCall = { toolCallId: "interaction_1", title: "Choose" };
  const options = [{ optionId: "one", name: "First" }];
  expect(isInteractionRequest({ toolCall, options })).toBe(true);
  expect(
    isInteractionRequest({
      toolCall,
      options: [{ ...options[0], kind: "allow_always" }],
    }),
  ).toBe(false);
  expect(
    isInteractionRequest({
      toolCall: { ...toolCall, kind: "read", rawInput: {} },
      options,
    }),
  ).toBe(false);
});
