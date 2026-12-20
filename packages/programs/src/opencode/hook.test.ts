import { describe, expect, test } from "bun:test";

import type { Json } from "../../../protocol/src/index";
import {
  allowed,
  hookAnswer,
  hookBlocked,
  hookCall,
  ownCall,
  question,
} from "./hook";

const asked = (
  tool: string,
  kind: string,
  input: { readonly [key: string]: Json },
): string => question({ tool, kind, input, cwd: "/work" });

describe("the hook's door for OpenCode", () => {
  test("reads each ask as the old transport read it: the command, the file or the address, and anything else whole", () => {
    expect(
      hookCall(
        asked("git push origin main", "execute", {
          command: "git push origin main",
        }),
      ),
    ).toEqual({
      kind: "call",
      call: {
        tool: "git push origin main",
        input: { command: "git push origin main" },
        call: "command",
        subject: "git push origin main",
        cwd: "/work",
      },
    });
    expect(
      hookCall(
        asked("/work/a.ts", "edit", { filepath: "/work/a.ts", diff: "+a" }),
      ),
    ).toMatchObject({ call: { call: "edit", subject: "/work/a.ts" } });
    expect(
      hookCall(asked("edit", "edit", { filePath: "/work/b.ts" })),
    ).toMatchObject({ call: { call: "edit", subject: "/work/b.ts" } });
    expect(
      hookCall(asked("read", "read", { path: "/work/c.ts" })),
    ).toMatchObject({ call: { call: "read", subject: "/work/c.ts" } });
    expect(hookCall(asked("grep", "search", { path: "/work" }))).toMatchObject({
      call: { call: "read", subject: "/work" },
    });
    expect(
      hookCall(asked("webfetch", "fetch", { url: "https://example.com" })),
    ).toMatchObject({ call: { call: "web", subject: "https://example.com" } });
    expect(hookCall(asked("todo", "other", { items: 1 }))).toMatchObject({
      call: { call: "other", subject: 'todo {"items":1}' },
    });
    expect(hookCall(asked("bash", "execute", { cwd: "/work" }))).toMatchObject({
      call: { call: "other", subject: 'bash {"cwd":"/work"}' },
    });
  });

  test("an ask it cannot read is unread, in words", () => {
    expect(hookCall("not json")).toEqual({
      kind: "unread",
      why: "Tend's OpenCode adapter sent no JSON object",
    });
    expect(
      hookCall(JSON.stringify({ kind: "execute", input: {}, cwd: "/work" })),
    ).toEqual({ kind: "unread", why: "Tend's OpenCode adapter named no tool" });
    expect(
      hookCall(JSON.stringify({ tool: "bash", input: {}, cwd: "/work" })),
    ).toEqual({
      kind: "unread",
      why: "Tend's OpenCode adapter named no kind of call for bash",
    });
    expect(
      hookCall(
        JSON.stringify({
          tool: "bash",
          kind: "execute",
          input: "ls",
          cwd: "/work",
        }),
      ),
    ).toEqual({
      kind: "unread",
      why: "Tend's OpenCode adapter sent no input object for bash",
    });
    expect(
      hookCall(
        JSON.stringify({
          tool: "bash",
          kind: "execute",
          input: {},
          cwd: "work",
        }),
      ),
    ).toEqual({
      kind: "unread",
      why: "Tend's OpenCode adapter named no folder bash runs in",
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

  test("a call OpenCode makes is read by its kind", () => {
    expect(ownCall("execute", { command: "ls" })).toEqual({
      kind: "command",
      line: "ls",
    });
    expect(ownCall("execute", { cmd: "pwd" })).toEqual({
      kind: "command",
      line: "pwd",
    });
    expect(ownCall("fetch", { url: "https://example.com" })).toEqual({
      kind: "tool",
      call: "web",
      subject: "https://example.com",
    });
    expect(ownCall("other", { a: 1 })).toEqual({
      kind: "tool",
      call: "other",
      subject: 'other {"a":1}',
    });
  });
});
