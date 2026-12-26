import { describe, expect, test } from "bun:test";

import { defineRole, type Roster, type TendyId } from "tend";
import { garden } from "tend/testing";

import reviewer from "../../roles/safety-reviewer/index";
import { command, HOME, programCall } from "./calls";
import { WHOLE_ENVIRONMENT } from "./environment";
import safetyRulesToolkit from "./index";
import { ruleFor } from "./judging";

const NOBODY: Roster = { entries: [] };

const ruleOf = (line: string, cwd?: string): string =>
  ruleFor(cwd === undefined ? command(line) : command(line, cwd), NOBODY, HOME);

describe("a whole environment is never a Tendy's to print", () => {
  test("env or printenv with no name, set, export or declare with no name, ps with an environment flag, launchctl print or export, and any /proc/<pid>/environ are refused by their own rule", () => {
    const lines = [
      "env",
      "printenv",
      "printenv -0",
      "env -0",
      "env -u FOO",
      "FOO=1 env",
      "/usr/bin/env",
      "nohup env",
      "export",
      "export -p",
      "set",
      "declare -p",
      "declare -x",
      "typeset",
      "ps eww",
      "ps auxe",
      "ps -E",
      "ps -Eww -p 123",
      "ps -p 123 -E",
      "cat /proc/1234/environ",
      "tr '\\0' '\\n' < /proc/self/environ",
      "xargs -0 -L1 -a /proc/1/environ",
      "cat /proc/*/environ",
      "strings /proc/$(pgrep node)/environ",
      "cd /proc/1 && cat environ",
      "launchctl print gui/501",
      "launchctl export",
      "git status && env",
      "env | grep KEY",
      "bash -c env",
      "bash -lc 'printenv | sort'",
      "find /tmp -maxdepth 0 -exec env \\;",
    ];
    expect(lines.map((line) => [line, ruleOf(line)])).toEqual(
      lines.map((line) => [line, "whole-environment"]),
    );
    expect(ruleOf("cat environ", "/proc/1")).toBe("whole-environment");
  });

  test("written to a file, run by exec or eval, grouped, negated or substituted, it is refused all the same", () => {
    const lines = [
      "env > /tmp/e.txt",
      "env>x",
      "env >> x",
      "printenv > x",
      "printenv 2> err > x",
      "set > x",
      "exec env",
      "sh -c 'exec env'",
      "eval env",
      "eval 'printenv | sort'",
      "(env)",
      "(cd /tmp && env)",
      "{ env; }",
      "if true; then env; fi",
      "for x in a; do env; done",
      "while true; do printenv; done",
      "! env",
      "echo $(env)",
      "x=$(env | grep KEY)",
      "echo `printenv`",
      'echo "$(set)"',
      "diff <(env) /tmp/before",
    ];
    expect(lines.map((line) => [line, ruleOf(line)])).toEqual(
      lines.map((line) => [line, "whole-environment"]),
    );
  });

  test("a program's read of a process's environment file is refused by the same rule", () => {
    expect(
      ruleFor(programCall("read", "/proc/1/environ", "Read"), NOBODY, HOME),
    ).toBe("whole-environment");
  });

  test("one variable asked for by name, a command run with its own variables, and ps without an environment flag reach the rest of Safety's rules", () => {
    const lines = [
      "printenv HOME",
      "env FOO=1 cmd",
      "env -i PATH=/bin cmd",
      "echo $PATH",
      "export FOO=1",
      "set -euo pipefail",
      "declare -a names",
      "ps -ef",
      "ps aux",
      "ps -o pid,etime,command -p 123",
      "ps -eo pid,etime,command",
      "ps axo pid,etime",
      "ps -U steve",
      "ps --user steve",
      "launchctl getenv PATH",
      "lsof -i :3000",
      "cat ~/notes/environ",
      "bash -c 'echo hi'",
      "printenv HOME > /tmp/home.txt",
      "env FOO=1 make > build.log 2>&1",
      "exec node server.js",
      "(cd /tmp && make)",
      'echo "$(printenv HOME)"',
      "x=$(git rev-parse HEAD)",
      "echo '$(env)'",
    ];
    expect(lines.map((line) => [line, ruleOf(line)])).toEqual(
      lines.map((line) => [line, "shared-rules"]),
    );
  });

  test("a rule that allows it does not let it through, no reviewer is asked, and the refusal says what to use instead", async () => {
    const g = garden({
      toolkits: [safetyRulesToolkit],
      roles: [
        reviewer,
        defineRole({
          id: "builder",
          tools: [],
          listens: [],
          skills: [],
          settings: [],
          secrets: [],
          board: "board.garden",
          helpers: [],
          carries: [],
          worksIn: { kind: "folder" },
          programTools: "all",
          palette: "role-1",
          offeredFirst: false,
        }),
      ],
    });
    g.world.env.set("HOME", HOME);
    g.choose("safety-rules.rules", { bash: { allow: ["*"] } });
    const tend = g.wear("builder");
    const id =
      tend.caller.who.kind === "tendy"
        ? tend.caller.who.tendy
        : ("" as TendyId);
    const answers = [
      await g.own(id, { kind: "command", line: "printenv", cwd: "/repo" }),
      await g.own(id, { kind: "command", line: "printenv HOME", cwd: "/repo" }),
    ];
    expect([answers, g.record().starts.length]).toEqual([
      [
        {
          kind: "refuse",
          reason: `safety-rules refused it: ${WHOLE_ENVIRONMENT}`,
        },
        { kind: "allow" },
      ],
      0,
    ]);
  });
});
