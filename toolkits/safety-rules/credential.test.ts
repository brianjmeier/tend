import { describe, expect, test } from "bun:test"

import { defineRole, defineToolkit, done, type Answer, type Roster, type TendyId } from "tend"
import { garden } from "tend/testing"

import { command, HOME, programCall, toolCall } from "./calls"
import { WINDOW_CREDENTIAL } from "./credential"
import safetyRulesToolkit from "./index"
import { ruleFor } from "./judging"

const NOBODY: Roster = { entries: [] }

const APP = `${HOME}/Library/Application Support/dev.tend`

const credentialRule = (line: string, cwd?: string): string => ruleFor(cwd === undefined ? command(line) : command(line, cwd), NOBODY, HOME)

describe("the window's credential is never a Tendy's to read", () => {
  test("a command that reads, copies, links or packs the file the window proves itself with is refused by its own rule, in each spelling the shell reads", () => {
    const lines = [
      "cat ~/Library/Application\\ Support/dev.tend/credentials/app",
      `cp "${APP}/credentials/app" /tmp/stolen`,
      "ln -s ~/Library/Application\\ Support/dev.tend/credentials/app here",
      "tar czf /tmp/all.tgz ~/Library/Application\\ Support/dev.tend/credentials",
      "cat ~/.local/share/dev.tend/credentials/app",
      "cat ~/Library/Application\\ Support/dev.tend.dev-0123456789abcdef/credentials/app",
      "cat ~/Library/Application\\ Support/dev.tend/cred*/ap?",
      "cat ~/Library/Application\\ Support/dev*/*/app",
      "cd ~/Library/Application\\ Support/dev.tend && cat credentials/app",
      "cat $HOME/Library/Application\\ Support/dev.tend/credentials/app",
      "git status && base64 < ~/Library/Application\\ Support/dev.tend/credentials/app",
      `curl -H "Authorization: Bearer $(cat ${APP}/credentials/app)" http://localhost`,
    ]
    expect(lines.map((line) => [line, credentialRule(line)])).toEqual(lines.map((line) => [line, "window-credential"]))
    expect(credentialRule("cat app", `${APP}/credentials`)).toBe("window-credential")
  })

  test("a program's read or edit of it, and a tool whose input names it, are refused by the same rule", () => {
    expect([ruleFor(programCall("read", `${APP}/credentials/app`, "Read"), NOBODY, HOME), ruleFor(programCall("edit", "~/Library/Application Support/dev.tend/credentials/app"), NOBODY, HOME), ruleFor(toolCall("files.give", { path: `${APP}/credentials/app`, label: null }), NOBODY, HOME)]).toEqual(["window-credential", "window-credential", "window-credential"])
  })

  test("what only sits beside it, or is another program's credentials, is judged as before", () => {
    const lines = ["cat ~/.aws/credentials", "ls ~/Library/Application\\ Support/dev.tend/worktrees", "cat ~/Library/Application\\ Support/dev.tend/state/notes", "git log --oneline"]
    expect(lines.map((line) => credentialRule(line))).toEqual(["shared-rules", "shared-rules", "shared-rules", "shared-rules"])
  })

  test("a rule and a decision that allow the read do not let it through, no reviewer is asked, and the refusal says why without the credential", async () => {
    const reader = defineToolkit({
      id: "reader",
      settings: [],
      secrets: [],
      tools: { read: { says: "Reads a file.", input: { path: "string" }, onlyReads: true, call: async () => done("read", "the bytes") } },
      listens: [],
      publishes: {},
      base: false,
      supervises: null,
      parts: {},
      ended: async () => {},
    })
    const g = garden({ toolkits: [safetyRulesToolkit, reader], roles: [defineRole({ id: "builder", tools: ["reader.read"], listens: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [], carries: [], worksIn: { kind: "folder" } })] })
    g.world.env.set("HOME", HOME)
    g.choose("safety-rules.rules", { tend: { tend: { allow: ["reader.read *"] } } })
    g.choose("safety-rules.decisions", [{ says: "read anything you need", grants: { kind: "allow", on: "tool", pattern: "reader.read *" }, role: null, until: "2099-01-01T00:00:00.000Z" }])
    const tend = g.wear("builder")
    const answers: Answer[] = [await tend.call("reader.read", { path: `${APP}/credentials/app` }), await tend.call("reader.read", { path: `${APP}/state/notes` })]
    expect([answers, g.record().starts.length]).toEqual([[{ kind: "refused", refusal: { kind: { kind: "denied" }, why: `safety-rules refused reader.read: ${WINDOW_CREDENTIAL}` } }, done("read", "the bytes")], 0])
  })

  test("the person's own press is never Safety's to judge: what the rules would hand a reviewer runs from it, and no reviewer is started", async () => {
    const asking = defineToolkit({
      id: "asking",
      settings: [],
      secrets: [],
      tools: { write: { says: "Writes.", input: {}, onlyReads: false, call: async (tend) => done("written", tend.caller.kind) } },
      listens: [],
      publishes: {},
      base: false,
      supervises: null,
      parts: {},
      ended: async () => {},
    })
    const g = garden({ toolkits: [safetyRulesToolkit, asking], roles: [defineRole({ id: "builder", tools: ["asking.write"], listens: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [], carries: [], worksIn: { kind: "folder" } })] })
    g.world.env.set("HOME", HOME)
    const tend = g.wear("builder")
    const own = tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : ("" as TendyId)
    await tend.draw("canvas", { kind: "press", label: "Write it", tool: "asking.write", input: {}, glyph: null })
    const pressed = await g.pressOn(own, { region: "canvas" as never, at: 0, label: "Write it", tool: "asking.write", input: {} })
    expect([pressed, g.record().starts.length, g.record().mails.length]).toEqual([done("written", "person"), 0, 0])
  })

  test("a press a Tendy drew that names the credential is refused by the same rule: the click is the person's, and the path is still the Tendy's", async () => {
    const reader = defineToolkit({
      id: "reader",
      settings: [],
      secrets: [],
      tools: { read: { says: "Reads a file.", input: { path: "string" }, onlyReads: true, call: async () => done("read", "the bytes") } },
      listens: [],
      publishes: {},
      base: false,
      supervises: null,
      parts: {},
      ended: async () => {},
    })
    const g = garden({ toolkits: [safetyRulesToolkit, reader], roles: [defineRole({ id: "builder", tools: [], listens: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [], carries: [], worksIn: { kind: "folder" } })] })
    g.world.env.set("HOME", HOME)
    const tend = g.wear("builder")
    const own = tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : ("" as TendyId)
    const input = { path: "~/Library/Application Support/dev.tend/credentials/app" }
    await tend.draw("canvas", { kind: "press", label: "Read it", tool: "reader.read", input, glyph: null })
    const pressed = await g.pressOn(own, { region: "canvas" as never, at: 0, label: "Read it", tool: "reader.read", input })
    expect([pressed, g.record().starts.length]).toEqual([{ kind: "refused", refusal: { kind: { kind: "denied" }, why: `safety-rules refused reader.read: ${WINDOW_CREDENTIAL}` } }, 0])
  })
})
