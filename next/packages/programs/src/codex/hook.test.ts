import { describe, expect, test } from "bun:test"

import type { Output } from "../../../world/src/index"
import { accepted, hookAnswer, hookBlocked, hookCall, ownCall, question } from "./hook"

const said = (code: number, stdout: string): Output => ({ exit: { kind: "code", code }, stdout: new TextEncoder().encode(stdout), stderr: new Uint8Array() })

describe("Codex's own calls", () => {
  test("a command is a shell line, and each file a patch changes is an edit of its path, as the old transport asked the gate", () => {
    expect(ownCall("shell", { command: "ls -la" })).toEqual({ kind: "command", line: "ls -la" })
    expect(ownCall("apply_patch", { path: "/work/a.ts", kind: "update", diff: "+a" })).toEqual({ kind: "tool", call: "edit", subject: "/work/a.ts" })
    expect(ownCall("apply_patch", { diff: "+a" })).toEqual({ kind: "tool", call: "edit", subject: null })
    expect(ownCall("shell", { cmd: "ls" })).toEqual({ kind: "tool", call: "other", subject: null })
  })
})

describe("the hook's door for Codex, which Tend's adapter writes and reads on both sides", () => {
  test("the question the adapter writes reads back as the call the gate judges", () => {
    expect(hookCall(question({ tool: "shell", input: { command: "touch a" }, cwd: "/work" }))).toEqual({ kind: "call", call: { tool: "shell", input: { command: "touch a" }, call: "command", subject: "touch a", cwd: "/work" } })
    expect(hookCall(question({ tool: "apply_patch", input: { path: "/work/a.ts", diff: "+a" }, cwd: "/work" }))).toEqual({
      kind: "call",
      call: { tool: "apply_patch", input: { path: "/work/a.ts", diff: "+a" }, call: "edit", subject: "/work/a.ts", cwd: "/work" },
    })
  })

  test("a question that does not read is unread, saying what is missing", () => {
    expect(hookCall("not json")).toEqual({ kind: "unread", why: "Tend's Codex adapter sent no JSON object" })
    expect(hookCall(JSON.stringify({ input: {}, cwd: "/work" }))).toEqual({ kind: "unread", why: "Tend's Codex adapter named no tool" })
    expect(hookCall(JSON.stringify({ tool: "shell", input: [], cwd: "/work" }))).toEqual({ kind: "unread", why: "Tend's Codex adapter sent no input object for shell" })
    expect(hookCall(JSON.stringify({ tool: "shell", input: {}, cwd: "work" }))).toEqual({ kind: "unread", why: "Tend's Codex adapter named no folder shell runs in" })
  })

  test("only the gate's allow, said by a hook that ended well, accepts; a refusal, a block, a failure or words it cannot read decline", () => {
    expect(accepted(said(0, hookAnswer({ kind: "allow" }).stdout))).toBe(true)
    const refused = hookAnswer({ kind: "refuse", reason: "not today" })
    expect([refused.code, JSON.parse(refused.stdout)]).toEqual([0, { decision: "decline", reason: "Tend's gate refused it: not today" }])
    expect(accepted(said(refused.code, refused.stdout))).toBe(false)
    const blocked = hookBlocked("Tend could not be reached")
    expect([blocked.code, JSON.parse(blocked.stdout), blocked.stderr]).toEqual([2, { decision: "decline", reason: "Tend's gate could not judge it, so it was declined: Tend could not be reached" }, "Tend's gate could not judge it, so it was declined: Tend could not be reached\n"])
    expect(accepted(said(blocked.code, blocked.stdout))).toBe(false)
    expect(accepted(said(1, hookAnswer({ kind: "allow" }).stdout))).toBe(false)
    expect(accepted(said(0, ""))).toBe(false)
    expect(accepted(said(0, "accept"))).toBe(false)
    expect(accepted({ exit: { kind: "signal", signal: 9 }, stdout: new TextEncoder().encode(hookAnswer({ kind: "allow" }).stdout), stderr: new Uint8Array() })).toBe(false)
    expect(accepted({ exit: { kind: "not-started", why: "no such file" }, stdout: new Uint8Array(), stderr: new Uint8Array() })).toBe(false)
  })
})
