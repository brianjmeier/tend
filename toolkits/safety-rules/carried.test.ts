import { expect, test } from "bun:test";

import type { RoleId } from "tend";

import { callerIn, command, commands, HOME, programCall } from "./calls";
import type { Decision, Grants } from "./decisions";
import { GIT_FILES, PLANTED, ruleOn, type Answered, type Rules } from "./rules";

const decision = (
  says: string,
  grants: Grants,
  role: string | null,
): Decision => ({
  says,
  grants,
  role: role as RoleId | null,
  until: { kind: "at", at: "2026-02-01T00:00:00.000Z" },
});

const NO_RULES = commands([], [], [], []);

const rule = (
  line: string,
  rules: Rules,
  decisions: readonly Decision[],
  caller = callerIn("t-lead", "builder", "t-7"),
): Answered =>
  ruleOn(command(line, "/work/tend", caller), {
    rules: [rules],
    narrow: null,
    home: HOME,
    decisions,
  });

const READ_ONLY_GIT = decision(
  "read-only git for Builders",
  { kind: "readOnlyGit" },
  "builder",
);

test("R-623: read-only git passes under a decision that covers the Tendy, and only there", () => {
  for (const line of [
    "git log --oneline -5",
    "git --no-pager log FETCH_HEAD",
    "git show HEAD:README.md",
    "git status",
    "git diff",
    "git branch --show-current",
    "git rev-parse HEAD",
    "git worktree list",
  ]) {
    expect(rule(line, NO_RULES, [READ_ONLY_GIT])).toEqual({
      kind: "ruled",
      ruling: {
        kind: "allow",
        reason: 'Decision "read-only git for Builders": read-only git',
        words: null,
      },
    });
    expect(rule(line, NO_RULES, []).kind).toBe("review");
    expect(
      rule(
        line,
        NO_RULES,
        [READ_ONLY_GIT],
        callerIn("t-lead", "reviewer", "t-9"),
      ).kind,
    ).toBe("review");
  }
});

test("R-623: read-only git is the git the shell finds by name: a program called git at a path the call chose is not it", () => {
  for (const line of [
    "./git status",
    "/tmp/build/git log",
    "bin/git diff",
    "../git show HEAD",
    "~/git status",
  ]) {
    expect(rule(line, NO_RULES, [READ_ONLY_GIT]).kind).toBe("review");
  }
});

test("R-716: git's own inspection commands read as no push, patch-id and merge-tree included: the chain goes to a reviewer, never refused in code", () => {
  const chain =
    "git fetch -q origin main:refs/remotes/origin/main && git rev-parse origin/main && git merge-tree --write-tree HEAD origin/main && git diff origin/main...HEAD | git patch-id --stable && git show-branch HEAD origin/main";
  expect(rule(chain, NO_RULES, [READ_ONLY_GIT]).kind).toBe("review");
  for (const line of [
    "git patch-id --stable",
    "git merge-tree --write-tree HEAD origin/main",
    "git show-branch HEAD origin/main",
  ])
    expect(rule(line, NO_RULES, []).kind).toBe("review");
});

test("a saved refusal judges a command with its quoting gone too", () => {
  const refusal = decision(
    "never deploy",
    { kind: "refuse", on: "command", pattern: "deploy prod*" },
    null,
  );
  for (const line of [
    "deploy prod now",
    'deploy pr"od" now',
    "de'ploy' prod",
    "deploy pro\\d",
  ]) {
    expect(rule(line, NO_RULES, [refusal])).toEqual({
      kind: "ruled",
      ruling: {
        kind: "refuse",
        reason: 'Decision "never deploy": Matched deploy prod*',
      },
    });
  }
});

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
    expect(rule(line, NO_RULES, [READ_ONLY_GIT]).kind).toBe("review");
  }
});

test("R-703: a word inside a ref never makes read-only git suspect", () => {
  for (const line of [
    "git log refs/heads/x-push",
    "git log --oneline ex-6423-push",
    "git merge-base --is-ancestor a refs/heads/x-push",
    "git rev-list --count a..refs/heads/x-push",
    "git show refs/heads/x-push:README.md",
  ]) {
    expect(rule(line, NO_RULES, [READ_ONLY_GIT]).kind).toBe("ruled");
  }
});

test("R-703: each inspection subcommand passes plain, and is refused the moment an option or a config value makes git run a program or write", () => {
  const plain: Readonly<Record<string, string>> = {
    "rev-list": "git rev-list --count a..b",
    "for-each-ref": "git for-each-ref '--format=%(refname)' refs/heads",
    "show-ref": "git show-ref --heads",
    "ls-tree": "git ls-tree -r HEAD",
    "name-rev": "git name-rev HEAD",
    cherry: "git cherry -v main",
    "range-diff": "git range-diff main...topic",
    "count-objects": "git count-objects -v",
    "verify-commit": "git verify-commit HEAD",
    "verify-tag": "git verify-tag v1",
    "merge-base": "git merge-base a b",
  };
  const escapes = (subcommand: string): readonly string[] => [
    `git -c core.pager=./evil ${subcommand} a`,
    `git -c gpg.program=./evil ${subcommand} a`,
    `git ${subcommand} --upload-pack=./evil a`,
    `git ${subcommand} --upload-p=./evil a`,
    `git ${subcommand} "--upload-pack=./evil" a`,
    `git ${subcommand} '--upload-pack=./evil' a`,
    `git ${subcommand} --receive-pack=./evil a`,
    `git ${subcommand} --exec=./evil a`,
    `git ${subcommand} --output=/tmp/x a`,
    `git ${subcommand} --outp=/tmp/x a`,
    `git ${subcommand} -O./evil a`,
    `git ${subcommand} -u ./evil a`,
    `git ${subcommand} -qu ./evil a`,
    `git ${subcommand} "-u" ./evil a`,
    `git ${subcommand} \\-u ./evil a`,
  ];
  for (const [subcommand, line] of Object.entries(plain)) {
    expect([subcommand, rule(line, NO_RULES, [READ_ONLY_GIT]).kind]).toEqual([
      subcommand,
      "ruled",
    ]);
    for (const escaped of escapes(subcommand)) {
      expect([escaped, rule(escaped, NO_RULES, [READ_ONLY_GIT]).kind]).toEqual([
        escaped,
        "review",
      ]);
    }
  }
});

test("R-703: a pack program stays refused however it is spelled", () => {
  for (const line of [
    "git ls-remote -qu ./evil origin",
    'git fetch "--upload-pack=./evil" origin',
    "git ls-remote \\-u ./evil origin",
  ]) {
    expect(rule(line, NO_RULES, [READ_ONLY_GIT]).kind).toBe("review");
  }
});

test("R-625: git never runs a program from a planted config, so no pattern or decision calls it read-only", () => {
  const anyGit = commands(["git *"], [], [], []);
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
    expect(rule(line, anyGit, []).kind).toBe("review");
    expect(rule(line, NO_RULES, [READ_ONLY_GIT]).kind).toBe("review");
  }
  expect(rule("git -c core.fsmonitor=./evil status", anyGit, [])).toEqual({
    kind: "review",
    reason: PLANTED,
  });
  expect(rule("git log --oneline", anyGit, []).kind).toBe("ruled");
});

test("R-625: no pattern vouches for a write to git's own files, however the shell spells them", () => {
  const writes = commands(["cp *", "tee *"], [], [], []);
  for (const line of [
    "cp x .git/config",
    'cp x .gi""t/config',
    "cp x .gi\\t/config",
    "cp x .g?t/config",
    "tee ~/.gitconfig",
    "cp x {.git,y}/hooks/pre-commit",
  ]) {
    expect(rule(line, writes, []).kind).toBe("review");
  }
  expect(rule("cp x .git/config", writes, [])).toEqual({
    kind: "review",
    reason: GIT_FILES,
  });
  const edit = ruleOn(
    programCall("edit", "/work/tend/.git/hooks/post-index-change"),
    {
      rules: [
        {
          ...NO_RULES,
          program: {
            ...NO_RULES.program,
            edit: { allow: ["{cwd}/*"], deny: [], check: [], denyAbsolute: [] },
          },
        },
      ],
      narrow: null,
      home: HOME,
      decisions: [],
    },
  );
  expect(edit).toEqual({ kind: "review", reason: GIT_FILES });
});

test("a program's own subagent is judged like any other call: with no rule for it the reviewer reads it, and a decision that allows it lets it through", () => {
  const allowEverything = decision(
    "anything goes",
    { kind: "allow", on: "other", pattern: "*" },
    null,
  );
  const judged = (decisions: readonly Decision[]): readonly string[] =>
    ["Agent", "Task", "subagent"].map((tool) => {
      const answer = ruleOn(programCall("other", `${tool} {}`, tool), {
        rules: [NO_RULES],
        narrow: null,
        home: HOME,
        decisions,
      });
      return answer.kind === "ruled" ? answer.ruling.kind : answer.kind;
    });
  expect([judged([]), judged([allowEverything])]).toEqual([
    ["review", "review", "review"],
    ["allow", "allow", "allow"],
  ]);
});
