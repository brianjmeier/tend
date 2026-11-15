import { expect, test } from "bun:test"

import type { TendyId } from "tend"

import { AT, callerIn, command, commands, HOME, programCall } from "./calls"
import { replacementRefusal, type Decision, type Grants, type Scope } from "./decisions"
import { DELEGATE, GIT_FILES, PLANTED, ruleOn, type Answered, type Rules } from "./rules"

const decision = (id: string, grants: Grants, scope: Scope): Decision => ({ id, says: "the person's words", grants, scope, until: "2026-02-01T00:00:00.000Z", savedAt: AT, replaces: [] })

const NO_RULES = commands([], [], [], [])

const rule = (line: string, rules: Rules, decisions: readonly Decision[], project: string | null = null, caller = callerIn("t-lead", "builder", "t-7")): Answered =>
  ruleOn(command(line, "/work/tend", caller), { rules, narrow: null, home: HOME, decisions, project })

const READ_ONLY_GIT = decision("dec-git", { kind: "readOnlyGit" }, { kind: "garden", garden: "t-lead" as TendyId })

test("R-623: read-only git passes under a saved decision that covers the Tendy, and only there", () => {
  for (const line of ["git log --oneline -5", "git --no-pager log FETCH_HEAD", "git show HEAD:README.md", "git status", "git diff", "git branch --show-current", "git rev-parse HEAD", "git worktree list"]) {
    expect(rule(line, NO_RULES, [READ_ONLY_GIT])).toEqual({ kind: "ruled", ruling: { kind: "allow", reason: "Decision dec-git: read-only git", words: null } })
    expect(rule(line, NO_RULES, []).kind).toBe("review")
    expect(rule(line, NO_RULES, [READ_ONLY_GIT], null, callerIn("t-other", "builder", "t-9")).kind).toBe("review")
  }
  expect(rule("git log --oneline -5", NO_RULES, [READ_ONLY_GIT], null, callerIn("t-1", "lead", "t-lead")).kind).toBe("ruled")
})

test("R-623: read-only git is the git the shell finds by name: a program called git at a path the call chose is not it", () => {
  for (const line of ["./git status", "/tmp/build/git log", "bin/git diff", "../git show HEAD", "~/git status"]) {
    expect(rule(line, NO_RULES, [READ_ONLY_GIT]).kind).toBe("review")
  }
})

test("a saved refusal judges a command with its quoting gone too", () => {
  const refusal = decision("dec-no", { kind: "refuse", on: "command", pattern: "deploy prod*" }, { kind: "everyone" })
  for (const line of ["deploy prod now", 'deploy pr"od" now', "de'ploy' prod", "deploy pro\\d"]) {
    expect(rule(line, NO_RULES, [refusal])).toEqual({ kind: "ruled", ruling: { kind: "refuse", reason: "Decision dec-no: Matched deploy prod*" } })
  }
})

test("R-623: read-only git under a decision is never a write, a chain, or a word the shell expands", () => {
  for (const line of [
    "git fetch origin",
    "git ls-remote origin",
    "git branch -D old",
    "git tag v1",
    "git diff a b",
    "git diff -- a b",
    "git diff ../outside",
    "git log --output=/tmp/x",
    "git log --outp=/tmp/x",
    "git log $REF",
    "git log *",
    "git log > /tmp/x",
    "git status && rm x",
    "git log | sh",
    "git -C /elsewhere status",
    "env git status",
    "git log .git/config",
  ]) {
    expect(rule(line, NO_RULES, [READ_ONLY_GIT]).kind).toBe("review")
  }
})

test("R-625: git never runs a program from a planted config, so no pattern or decision calls it read-only", () => {
  const anyGit = commands(["git *"], [], [], [])
  for (const line of [
    "git -c core.sshCommand=./evil fetch origin",
    "git -c core.fsmonitor=./evil status",
    "git -c alias.st=!./evil st",
    "git -c core.hooksPath=/tmp/hooks commit -m x",
    "git fetch --upload-pack=./evil origin",
    "git fetch --upload-p=./evil origin",
    "git clone -u ./evil https://example.com/x.git",
    "git push --receive-pack=./evil origin main",
    "git config core.fsmonitor ./evil",
    "git config --global alias.st '!./evil'",
    "git --config-env=core.pager=EVIL log",
    "git --exec-path=/tmp/x status",
    "GIT_SSH_COMMAND=./evil git fetch",
    "GIT_CONFIG_GLOBAL=/tmp/x git status",
  ]) {
    expect(rule(line, anyGit, []).kind).toBe("review")
    expect(rule(line, NO_RULES, [READ_ONLY_GIT]).kind).toBe("review")
  }
  expect(rule("git -c core.fsmonitor=./evil status", anyGit, [])).toEqual({ kind: "review", reason: PLANTED })
  expect(rule("git log --oneline", anyGit, []).kind).toBe("ruled")
})

test("R-625: no pattern vouches for a write to git's own files, however the shell spells them", () => {
  const writes = commands(["cp *", "tee *"], [], [], [])
  for (const line of ["cp x .git/config", 'cp x .gi""t/config', "cp x .gi\\t/config", "cp x .g?t/config", "tee ~/.gitconfig", "cp x {.git,y}/hooks/pre-commit"]) {
    expect(rule(line, writes, []).kind).toBe("review")
  }
  expect(rule("cp x .git/config", writes, [])).toEqual({ kind: "review", reason: GIT_FILES })
  const edit = ruleOn(programCall("edit", "/work/tend/.git/hooks/post-index-change"), {
    rules: { ...NO_RULES, program: { ...NO_RULES.program, edit: { allow: ["{cwd}/*"], deny: [], check: [], denyAbsolute: [] } } },
    narrow: null,
    home: HOME,
    decisions: [],
    project: null,
  })
  expect(edit).toEqual({ kind: "review", reason: GIT_FILES })
})

test("R-665: a project's decision covers only calls whose ticket is in that project", () => {
  const push = decision("dec-rls", { kind: "allow", on: "command", pattern: "git push origin *" }, { kind: "project", project: "RLS fail-closed" })
  expect(rule("git push origin person/rls-1", NO_RULES, [push], "RLS fail-closed")).toEqual({ kind: "ruled", ruling: { kind: "allow", reason: "Decision dec-rls: Matched git push origin *", words: null } })
  expect(rule("git push origin person/rls-1", NO_RULES, [push], "Billing").kind).toBe("review")
  expect(rule("git push origin person/rls-1", NO_RULES, [push], null).kind).toBe("review")
})

test("R-665: a decision replaces only decisions that exist, and a project's only that project's", () => {
  const project: Scope = { kind: "project", project: "RLS fail-closed" }
  const stored = [decision("dec-a", { kind: "readOnlyGit" }, project), decision("dec-b", { kind: "readOnlyGit" }, { kind: "project", project: "Billing" }), decision("dec-c", { kind: "readOnlyGit" }, { kind: "everyone" })]
  expect(replacementRefusal(project, ["dec-a"], stored)).toBeNull()
  expect(replacementRefusal(project, ["dec-b"], stored)).toBe("dec-b is not a decision of the project RLS fail-closed: a project's decision replaces only that project's")
  expect(replacementRefusal(project, ["dec-c"], stored)).toBe("dec-c is not a decision of the project RLS fail-closed: a project's decision replaces only that project's")
  expect(replacementRefusal({ kind: "everyone" }, ["dec-b", "dec-c"], stored)).toBeNull()
  expect(replacementRefusal({ kind: "everyone" }, ["dec-z"], stored)).toBe("dec-z is no saved decision: read them with safety-rules.decisions")
})

test("R-615: a program's own subagents are refused and pointed at delegate, whatever a rule or decision allows", () => {
  const allowEverything = decision("dec-all", { kind: "allow", on: "other", pattern: "*" }, { kind: "everyone" })
  for (const tool of ["Agent", "Task", "subagent"]) {
    const answer = ruleOn(programCall("other", `${tool} {}`, tool), { rules: NO_RULES, narrow: null, home: HOME, decisions: [allowEverything], project: null })
    expect(answer).toEqual({ kind: "ruled", ruling: { kind: "refuse", reason: DELEGATE } })
  }
  expect(DELEGATE).toContain("delegate")
  const todo = ruleOn(programCall("other", "TodoWrite {}", "TodoWrite"), { rules: NO_RULES, narrow: null, home: HOME, decisions: [allowEverything], project: null })
  expect(todo.kind).toBe("ruled")
})
