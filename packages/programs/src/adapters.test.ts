import { describe, expect, test } from "bun:test";
import { noJudge } from "./fake";
import { NO_SIGNS } from "./spent";

import { ProgramName } from "../../protocol/src/index";
import { FAKE_START, fakeWorld, memFiles } from "../../world/src/fake";
import { localMachine } from "../../world/src/index";
import { ADAPTERS, programsFound } from "./adapters";
import { planIn } from "./contract";
import { KINDS } from "./entries";

const PROGRAM = new TextEncoder().encode("#!/bin/sh\n");

describe("the accounts each adapter's program takes", () => {
  test("Claude Code takes an account home under its own folder variable, Pi a key, and OpenCode and Antigravity none", () => {
    expect(
      KINDS.map((kind) => {
        const takes = ADAPTERS[kind].auth.takes;
        return [kind, takes.kind === "home" ? takes.home.variable : takes.kind];
      }),
    ).toEqual([
      ["claude-code", "CLAUDE_CONFIG_DIR"],
      ["pi", "tag"],
      ["opencode", "none"],
      ["antigravity", "none"],
    ]);
  });

  test("a home says which of its files holds the sign-in, and Claude Code where a sign-in kept elsewhere is named", () => {
    const takes = ADAPTERS["claude-code"].auth.takes;
    expect(takes.kind === "home" ? takes.home.signedIn : null).toEqual({
      file: ".credentials.json",
      elsewhere: { file: ".claude.json", key: "oauthAccount" },
    });
  });
});

test.each([...KINDS])(
  "%s refuses the root as either launch folder, distinct from an overlap",
  async (kind) => {
    const made = {
      world: fakeWorld(FAKE_START).world,
      homes: "/homes",
      spent: NO_SIGNS,
      judge: noJudge,
    };
    const name = ProgramName.spelled(kind);
    const program = ADAPTERS[kind].make(made, {
      kind,
      name,
      machine: localMachine(),
      executable: `/bin/${kind}`,
      on: true,
    });
    const plan = planIn(
      program,
      { program: name, credential: { kind: "own" }, model: null, effort: null },
      "/tend",
    );
    const signal = new AbortController().signal;
    expect(await program.launch({ ...plan, folder: "/" }, signal)).toEqual({
      kind: "invalid",
      why: "the run folder cannot be the root (/). Ask Home to check the assigned folders.",
    });
    expect(await program.launch({ ...plan, cwd: "/" }, signal)).toEqual({
      kind: "invalid",
      why: "the working folder cannot be the root (/). Ask Home to check the assigned folders.",
    });
    expect(
      await program.launch({ ...plan, folder: `${plan.cwd}/run` }, signal),
    ).toEqual({
      kind: "invalid",
      why: "Tend can clear the run folder at launch. The run and working folders must be separate, with neither inside the other. Ask Home to check the assigned folders.",
    });
  },
);

describe("a role that holds none of its program's own tools", () => {
  test("runs on Claude Code and Pi, whose every own call waits on Tend's gate and whose built-in tools a launch leaves out, and not on OpenCode or Antigravity", () => {
    const made = {
      world: fakeWorld(FAKE_START).world,
      homes: "/homes",
      spent: NO_SIGNS,
      judge: noJudge,
    };
    expect(
      KINDS.map((kind) => [
        kind,
        ADAPTERS[kind]
          .make(made, {
            kind,
            name: ProgramName.spelled(kind),
            machine: localMachine(),
            executable: `/bin/${kind}`,
            on: true,
          })
          .can().holdsNone,
      ]),
    ).toEqual([
      ["claude-code", true],
      ["pi", true],
      ["opencode", false],
      ["antigravity", false],
    ]);
  });
});

describe("the programs found on a launch PATH", () => {
  test("each adapter says the command its program is installed under, one for each kind Tend has an adapter for", () => {
    expect(KINDS.map((kind) => [kind, ADAPTERS[kind].command])).toEqual([
      ["claude-code", "claude"],
      ["pi", "pi"],
      ["opencode", "opencode"],
      ["antigravity", "agy"],
    ]);
  });

  test("each kind is found at the first folder on the PATH that holds its command as a program, and the rest are missing, each called by the name its adapter knows it by", async () => {
    const files = memFiles();
    await files.writeProgram("/opt/tools/claude", PROGRAM);
    await files.writeProgram("/usr/local/bin/claude", PROGRAM);
    await files.writeProgram("/usr/local/bin/opencode", PROGRAM);
    expect(
      await programsFound(
        ADAPTERS,
        files,
        "/opt/tools/:/usr/local/bin:/usr/bin",
      ),
    ).toEqual([
      {
        kind: "found",
        adapter: "claude-code",
        called: "Claude Code",
        path: "/opt/tools/claude",
      },
      { kind: "missing", adapter: "pi", called: "Pi" },
      {
        kind: "found",
        adapter: "opencode",
        called: "OpenCode",
        path: "/usr/local/bin/opencode",
      },
      { kind: "missing", adapter: "antigravity", called: "Antigravity" },
    ]);
  });

  test("with no PATH, or one naming no folder that holds a program, every kind is missing", async () => {
    const files = memFiles();
    await files.writeProgram("/usr/local/bin/pi", PROGRAM);
    const missing = KINDS.map((adapter) => ({
      kind: "missing" as const,
      adapter,
      called: ADAPTERS[adapter].called,
    }));
    expect([
      await programsFound(ADAPTERS, files, null),
      await programsFound(ADAPTERS, files, ""),
      await programsFound(ADAPTERS, files, "/nowhere:relative/bin"),
    ]).toEqual([missing, missing, missing]);
  });

  test("a file under the command's name that is not a program, or a folder of that name, is passed over for the next folder", async () => {
    const files = memFiles();
    await files.writeAtomic("/first/opencode", PROGRAM);
    await files.createDirAll("/first/pi");
    await files.writeProgram("/second/opencode", PROGRAM);
    const found = await programsFound(ADAPTERS, files, "/first:/second");
    expect(
      found.filter((one) => one.adapter === "opencode" || one.adapter === "pi"),
    ).toEqual([
      { kind: "missing", adapter: "pi", called: "Pi" },
      {
        kind: "found",
        adapter: "opencode",
        called: "OpenCode",
        path: "/second/opencode",
      },
    ]);
  });
});
