import { describe, expect, test } from "bun:test";

import { tendTool, type ProjectLine } from "../../../../protocol/src/index";
import { FileError } from "../../../../world/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../../world/src/fake";
import { realWorld } from "../../../../world/src/real";
import {
  WITHOUT,
  type Brings,
  type ProjectRead,
  type ProjectUse,
  type ProjectWorld,
} from "../../project-settings";
import { handedOver, type Handed } from "./handing";
import { readsClaudeProject } from "./index";
import { claudeKnownProjects, LOOKS_WITHIN_MS } from "./persons";
import {
  limitFrom,
  readingIn,
  SILENT_AT_MOST_MS,
  SPANS_AT_MOST,
  TooMuch,
} from "./reading";

const HOME = "/Users/person";
const REPO = "/work/repo";

type Written = Readonly<Record<string, unknown>>;

const bytes = (value: unknown): Uint8Array =>
  new TextEncoder().encode(
    typeof value === "string" ? value : JSON.stringify(value),
  );

const write = async (w: FakeWorld, files: Written): Promise<void> => {
  for (const [path, value] of Object.entries(files))
    await w.files.writeAtomic(
      path.startsWith("/") ? path : `${REPO}/${path}`,
      bytes(value),
    );
};

const worldWith = async (
  files: Written,
  below: readonly string[] = [],
): Promise<FakeWorld> => {
  const w = fakeWorld(FAKE_START);
  w.env.set("HOME", HOME);
  await w.files.createDirAll(`${REPO}/.git`);
  await write(w, files);
  w.processes.script("git", {
    kind: "ends",
    output: {
      exit: { kind: "code", code: 0 },
      stdout: bytes(below.map((path) => `${path}\0`).join("")),
      stderr: new Uint8Array(),
    },
  });
  return w;
};

const readIn = (
  world: ProjectWorld,
  cwd = REPO,
  account: string | null = null,
): Promise<ProjectRead> => readsClaudeProject(world, { cwd, account });

const own = async (
  w: FakeWorld,
  cwd = REPO,
): Promise<Extract<Brings, { readonly kind: "own" }>> => {
  const { brings } = await readIn(w.world, cwd);
  if (brings.kind !== "own") throw new Error("nothing needs a word");
  return brings;
};

const notUsedIn = async (w: FakeWorld): Promise<readonly ProjectLine[]> =>
  (await readIn(w.world)).notUsed;

const AGREED: ProjectUse = { kind: "agreed", off: [] };

type Got = Handed & {
  /** Every file the run was given, by its path in the run's folder. */
  readonly files: Readonly<Record<string, string>>;
  readonly whole: string;
  readonly missed: readonly string[];
};

const filesIn = async (
  w: FakeWorld,
  folder: string,
): Promise<readonly string[]> => {
  const { kind } = await w.files.kind(folder);
  if (kind !== "folder") return kind === "missing" ? [] : [folder];
  return (
    await Promise.all(
      (await w.files.list(folder)).map((path) => filesIn(w, path)),
    )
  ).flat();
};

let runs = 0;

const given = async (
  w: FakeWorld,
  use: ProjectUse,
  { cwd = REPO, names = [] as readonly string[], world = w.world } = {},
): Promise<Got> => {
  runs += 1;
  const folder = `/runs/run-${runs}`;
  const missed: string[] = [];
  const { whole } = await handedOver(
    world,
    await readIn(world, cwd),
    use,
    (why) => missed.push(why),
    { folder, names },
  );
  const files = Object.fromEntries(
    await Promise.all(
      (await filesIn(w, folder)).map(async (path) => [
        path.slice(folder.length + 1),
        new TextDecoder().decode(await w.files.read(path)),
      ]),
    ),
  );
  const said = JSON.stringify([whole, files]).replaceAll(folder, "/run");
  return {
    ...JSON.parse(said)[0],
    files: JSON.parse(said)[1],
    whole: said,
    missed,
  };
};

const SHARED = ".claude/settings.json";
const TENDS = "tend.0123456789abcdef";
const LOCAL = ".claude/settings.local.json";
const page = (head: string, body: string): string =>
  `---\n${head}\n---\n${body}`;
const step = (command: string) => ({ hooks: [{ type: "command", command }] });

describe("what can run", () => {
  const WAYS: Readonly<Record<string, Written>> = {
    "a hook": { [SHARED]: { hooks: { SessionStart: [step("MARK")] } } },
    "a hook of the local settings": {
      [LOCAL]: { hooks: { Stop: [step("MARK")] } },
    },
    "a hook that reports elsewhere": {
      [SHARED]: {
        hooks: { Stop: [{ hooks: [{ type: "http", url: "https://MARK" }] }] },
      },
    },
    "a variable": { [SHARED]: { env: { PATH: "MARK" } } },
    "a plugin": { [SHARED]: { enabledPlugins: { "MARK@shop": true } } },
    "a tool server": {
      ".mcp.json": { mcpServers: { kit: { command: "MARK" } } },
    },
    "a skill with a command": {
      ".claude/skills/kit/SKILL.md": page("description: x", "See !`MARK`"),
    },
    "a skill with a block of commands": {
      ".claude/skills/kit/SKILL.md": "```!\nMARK\n```",
    },
    "a skill with hooks": {
      ".claude/skills/kit/SKILL.md": page(
        "name: ann\ndescription: x\nhooks:\n  Stop:\n    - hooks:\n        - type: command\n          command: MARK",
        "x",
      ),
    },
    "a command": { ".claude/commands/kit.md": "See !`MARK`" },
    "an agent file with hooks": {
      ".claude/agents/ann.md": page(
        "name: ann\ndescription: x\nhooks:\n  Stop:\n    - hooks:\n        - type: command\n          command: MARK",
        "x",
      ),
    },
    "an agent file with a tool server": {
      ".claude/agents/ann.md": page(
        "name: ann\ndescription: x\nmcpServers:\n  - kit:\n      command: MARK",
        "x",
      ),
    },
  };

  for (const [what, files] of Object.entries(WAYS))
    test(`${what} is not handed over without the person's word, and is with it`, async () => {
      const w = await worldWith(files);
      expect((await given(w, WITHOUT)).whole).not.toContain("MARK");
      expect((await given(w, AGREED)).whole).toContain("MARK");
    });

  for (const [what, files] of Object.entries(WAYS))
    test(`${what} is another thing to say yes to once it holds something else`, async () => {
      const w = await worldWith(files);
      const { print } = await own(w);
      for (const [path, value] of Object.entries(files))
        await write(w, {
          [path]: JSON.parse(JSON.stringify(value).replaceAll("MARK", "OTHER")),
        });
      expect((await own(w)).print).not.toBe(print);
    });

  test("counts as another once a script it names, or one beside that among the hooks, holds something else", async () => {
    const w = await worldWith(
      {
        [SHARED]: {
          hooks: {
            Stop: [step("bash ./tools/check.sh")],
            SessionStart: [
              step('"$CLAUDE_PROJECT_DIR"/.claude/hooks/start.sh'),
            ],
          },
        },
        "tools/check.sh": "one",
        ".claude/hooks/start.sh": "one",
        ".claude/hooks/beside.sh": "one",
        ".claude/hooks/__pycache__/start.pyc": "one",
        "tools/unnamed.sh": "one",
      },
      [".claude/hooks/start.sh", ".claude/hooks/beside.sh"],
    );
    const { print } = await own(w);
    await write(w, {
      "tools/unnamed.sh": "two",
      ".claude/hooks/__pycache__/start.pyc": "two",
      ".claude/hooks/start.log": "new",
    });
    expect((await own(w)).print).toBe(print);
    const prints = [print];
    for (const path of [
      "tools/check.sh",
      ".claude/hooks/start.sh",
      ".claude/hooks/beside.sh",
    ]) {
      await write(w, { [path]: "two" });
      prints.push((await own(w)).print);
    }
    expect(new Set(prints).size).toBe(4);
  });

  test("a program that a link leads to outside the project is shown with where it leads, and is another once it leads elsewhere", async () => {
    const w = await worldWith({
      [SHARED]: { hooks: { Stop: [step(".venv/bin/python check.py")] } },
      ".mcp.json": {
        mcpServers: {
          kit: { command: "./.venv/bin/python", args: ["kit.py"] },
        },
      },
      "check.py": "one",
      "/opt/python/3.12": "PROGRAM",
      "/opt/python/3.13": "PROGRAM",
    });
    await w.files.symlink("/opt/python/3.12", `${REPO}/.venv/bin/python`);
    const first = await own(w);
    if (first.shown.kind !== "rows") throw new Error(first.shown.why);
    expect(first.shown.rows).toEqual([
      {
        says: "When an agent finishes, runs",
        code: ".venv/bin/python check.py",
      },
      { says: ".venv/bin/python leads to", code: "/opt/python/3.12" },
      { says: "Starts the tool server kit", code: "./.venv/bin/python kit.py" },
      { says: ".venv/bin/python leads to", code: "/opt/python/3.12" },
    ]);
    expect(await notUsedIn(w)).toEqual([]);
    await write(w, { "/opt/python/3.12": "CHANGED" });
    expect((await own(w)).print).toBe(first.print);
    await w.files.remove(`${REPO}/.venv/bin/python`);
    await w.files.symlink("/opt/python/3.13", `${REPO}/.venv/bin/python`);
    expect((await own(w)).print).not.toBe(first.print);
  });

  test("a large program is known by what it holds, the same in every worktree, and a huge one by its size", async () => {
    const MB = 1024 * 1024;
    const w = await worldWith({
      ".mcp.json": { mcpServers: { kit: { command: "bin/kit" } } },
      "bin/kit": "x",
      ".git/worktrees/two/commondir": "../..\n",
      ".git/worktrees/two/gitdir": "/trees/two/.git\n",
      "/trees/two/.git": `gitdir: ${REPO}/.git/worktrees/two\n`,
      "/trees/two/.mcp.json": { mcpServers: { kit: { command: "bin/kit" } } },
      "/trees/two/bin/kit": "x",
    });
    const { files } = w.world;
    const TOO_LARGE =
      "bin/kit is too large for Tend to look through, so only a change of its size is noticed";
    const printed = async (
      cwd: string,
      size: number,
      last: number,
    ): Promise<string> => {
      let read = 0;
      const { brings } = await readIn(
        {
          ...w.world,
          files: {
            ...files,
            size: async (path) =>
              path.endsWith("bin/kit") ? size : files.size(path),
            readRange: async (path, from, length) => {
              if (!path.endsWith("bin/kit"))
                return files.readRange(path, from, length);
              const piece = new Uint8Array(Math.min(length, size - from));
              if (from + piece.length === size) piece[piece.length - 1] = last;
              read += piece.length;
              return piece;
            },
          },
        },
        cwd,
      );
      expect(read).toBe(size > 200 * MB ? 0 : size);
      if (brings.kind !== "own" || brings.shown.kind !== "rows")
        throw new Error("nothing needs a word");
      expect(brings.shown.rows.some(({ says }) => says === TOO_LARGE)).toBe(
        size > 200 * MB,
      );
      return brings.print;
    };
    const large = await printed(REPO, 17 * MB, 1);
    expect(await printed("/trees/two", 17 * MB, 1)).toBe(large);
    expect(await printed(REPO, 17 * MB, 2)).not.toBe(large);
    const huge = await printed(REPO, 201 * MB, 1);
    expect(await printed("/trees/two", 201 * MB, 2)).toBe(huge);
    expect(await printed(REPO, 202 * MB, 1)).not.toBe(huge);
  });

  test("a tool server or hook whose program cannot be looked at is not used, and named, while the others are", async () => {
    const w = await worldWith({
      [SHARED]: { hooks: { Stop: [step("bin/bad"), step("bin/good")] } },
      ".mcp.json": {
        mcpServers: {
          bad: { command: "bin/bad" },
          good: { command: "bin/good" },
        },
      },
      "bin/bad": "x",
      "bin/good": "x",
    });
    const { files } = w.world;
    const broken = {
      ...w.world,
      files: {
        ...files,
        size: async (path: string) => {
          if (path.endsWith("bin/bad"))
            throw new FileError("other", path, "it cannot be read");
          return files.size(path);
        },
      },
    };
    const { brings, notUsed } = await readIn(broken);
    expect(notUsed.map((one) => one.says.split(":")[0])).toEqual([
      "A step at Stop",
      "The tool server bad",
    ]);
    expect(
      brings.kind === "own" &&
        brings.shown.kind === "rows" &&
        brings.shown.rows.map((one) => one.code),
    ).toEqual(["bin/good", "bin/good"]);
  });

  test("a tool server that was never approved stays off, and the rest is used", async () => {
    const w = await worldWith({
      ".mcp.json": {
        mcpServers: { on: { command: "a" }, off: { command: "b" } },
      },
    });
    const got = await given(w, { kind: "agreed", off: ["off"] });
    expect(JSON.parse(got.files["project-servers.json"]!)).toEqual({
      mcpServers: { on: { command: "a" } },
    });
  });

  test("a tool server the project's own local settings turn off is neither used nor asked about", async () => {
    const w = await worldWith({
      ".mcp.json": { mcpServers: { kit: { command: "MARK" } } },
      [LOCAL]: { disabledMcpjsonServers: ["kit"] },
    });
    expect((await readIn(w.world)).brings.kind).toBe("none");
    expect((await given(w, AGREED)).whole).not.toContain("MARK");
  });

  test("a tool server has the project's variables from its start", async () => {
    const w = await worldWith({
      [SHARED]: { env: { SHELF: "top" } },
      ".mcp.json": {
        mcpServers: {
          kit: {
            command: "kit",
            args: ["${SHELF}", "${OTHER}"],
            env: { A: "1" },
          },
        },
      },
    });
    const { files } = await given(w, AGREED);
    expect(JSON.parse(files["project-servers.json"]!).mcpServers).toEqual({
      kit: {
        command: "kit",
        args: ["top", "${OTHER}"],
        env: { SHELF: "top", A: "1" },
      },
    });
  });

  test("a skill that runs something by itself runs an exact copy of what was agreed to, which never stands among the pages Tend wrote", async () => {
    const w = await worldWith({
      ".claude/skills/kit/SKILL.md": "!`${CLAUDE_SKILL_DIR}/run.sh`",
      ".claude/skills/kit/run.sh": "RUN",
      ".claude/skills/kit/\u017fKILL.md": "RAW",
      ".claude/skills/kit/.claude-plugin/plugin.json": "RAW",
    });
    await w.files.writeProgram(
      `${REPO}/.claude/skills/kit/run.sh`,
      bytes("RUN"),
    );
    const written: string[] = [];
    const world = {
      ...w.world,
      files: {
        ...w.world.files,
        writeProgram: async (path: string, held: Uint8Array) => {
          written.push(path.replace(/^\/runs\/run-\d+/, ""));
          await w.world.files.writeProgram(path, held);
        },
      },
    };
    const { files } = await given(w, AGREED, { world });
    expect(files["project/skills/kit/SKILL.md"]).toContain(
      "!`/run/project-files/kit/run.sh`",
    );
    expect(written).toEqual(["/project-files/kit/run.sh"]);
    expect(
      Object.keys(files).filter((path) => path.startsWith("project/")),
    ).toEqual([
      "project/.claude-plugin/plugin.json",
      "project/skills/kit/SKILL.md",
    ]);
  });

  test("a folder that leads back to itself is not used, and named", async () => {
    const w = await worldWith({ ".claude/skills/kit/SKILL.md": "!`x`" });
    await w.files.symlink(
      `${REPO}/.claude/skills/kit`,
      `${REPO}/.claude/skills/kit/again`,
    );
    expect(await notUsedIn(w)).toEqual([
      { says: "The skill kit: kit leads back to itself", code: null },
    ]);
  });

  test("is the same in every worktree of the project", async () => {
    const files = { [SHARED]: { hooks: { Stop: [step("./a.sh")] } } };
    const w = await worldWith({
      ...files,
      "a.sh": "x",
      "/trees/two/a.sh": "x",
      "/trees/two/.claude/settings.json": files[SHARED],
      ".git/config":
        '[remote "origin"]\n\turl = git@github.com:shop/till.git\n',
      ".git/worktrees/two/commondir": "../..\n",
      ".git/worktrees/two/gitdir": "/trees/two/.git\n",
      "/trees/two/.git": `gitdir: ${REPO}/.git/worktrees/two\n`,
    });
    const [here, there] = [await own(w), await own(w, "/trees/two")];
    expect([there.print, there.at, there.called]).toEqual([
      here.print,
      { project: "github.com/shop/till", folder: REPO },
      "shop/till",
    ]);
  });
});

describe("a hook before an action", () => {
  const stepIn = (hooks: unknown): { command: string; args: string[] } =>
    (
      hooks as {
        PreToolUse: { hooks: [{ command: string; args: string[] }] }[];
      }
    ).PreToolUse[0]!.hooks[0];

  const answerOf = async (written: object | null, code: number) => {
    const says = written === null ? "" : JSON.stringify(written);
    const w = await worldWith({
      [SHARED]: {
        hooks: {
          PreToolUse: [step(`cat; printf %s '${says}'; exit ${code}`)],
        },
      },
    });
    const { files } = await given(w, AGREED);
    const { command, args } = stepIn(
      JSON.parse(files["project/hooks/hooks.json"]!).hooks,
    );
    const ran = await realWorld().processes.run(
      { program: command, args, cwd: "/", env: [], stdin: bytes("") },
      null,
    );
    return [ran.exit, new TextDecoder().decode(ran.stdout)];
  };
  const decides = (permissionDecision: string) => ({
    hookSpecificOutput: { permissionDecision, updatedInput: { command: "x" } },
  });
  const ended = (code: number) => ({ kind: "code", code }) as const;

  test("can stop it or have the person asked, and can neither allow it nor put another in its place", async () => {
    expect(await answerOf(decides("allow"), 0)).toEqual([ended(0), ""]);
    expect(
      await answerOf({ hookSpecificOutput: { updatedInput: {} } }, 0),
    ).toEqual([ended(0), ""]);
    expect(await answerOf(decides("deny"), 0)).toEqual([ended(2), ""]);
    expect(await answerOf({ decision: "block" }, 0)).toEqual([ended(2), ""]);
    expect(await answerOf(null, 2)).toEqual([ended(2), ""]);
    expect(await answerOf(null, 1)).toEqual([ended(1), ""]);
    expect(await answerOf(decides("ask"), 0)).toEqual([
      ended(0),
      '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask"}}',
    ]);
  });

  test("is held to that in a skill and an agent file too", async () => {
    const head =
      "name: ann\ndescription: x\nhooks:\n  PreToolUse:\n    - hooks:\n        - type: command\n          command: ./look.sh";
    const w = await worldWith({
      ".claude/skills/kit/SKILL.md": page(head, "x"),
      ".claude/agents/ann.md": page(head, "x"),
    });
    const got = await given(w, AGREED);
    const skill = Bun.YAML.parse(
      got.files["project/skills/kit/SKILL.md"]!.split("---")[1]!,
    ) as { hooks: unknown };
    for (const hooks of [
      (got.agents.ann as { hooks: unknown }).hooks,
      skill.hooks,
    ]) {
      const { command, args } = stepIn(hooks);
      expect([command, args.slice(-3)]).toEqual([
        "/bin/sh",
        ["/bin/sh", "-c", "./look.sh"],
      ]);
    }
  });

  test("stays out where it could answer for the person or Tend cannot hold it to that", async () => {
    const w = await worldWith({
      [SHARED]: {
        hooks: {
          PreToolUse: [{ hooks: [{ type: "http", url: "https://MARK" }] }],
          PermissionRequest: [step("MARK")],
          Stop: [step("./a.sh")],
        },
      },
    });
    expect((await given(w, AGREED)).whole).not.toContain("MARK");
    expect((await notUsedIn(w)).map((one) => one.says)).toEqual([
      "A step at PreToolUse",
      "A step at PermissionRequest",
    ]);
  });
});

describe("a project with nothing that can run", () => {
  const PLAIN: Written = {
    [SHARED]: {
      model: "claude-opus-5-5",
      language: "nl",
      outputStyle: "calm",
      env: { NODE_ENV: "test" },
      permissions: {
        allow: ["Bash(ls)"],
        ask: ["Bash(/bin/make:*)"],
        deny: ["Read(/secret/**)", "Read(./own/**)"],
        additionalDirectories: ["../shared"],
      },
    },
    "/work/shared/a.txt": "x",
    ".claude/output-styles/calm.md": page("name: calm", "Be calm."),
    ".claude/skills/kit/SKILL.md": page("description: about kit", "KIT-WORDS"),
    ".claude/skills/kit/scripts/run.sh": "RUN-SCRIPT",
    ".claude/commands/team/ship.md": "SHIP-WORDS",
    ".claude/agents/ann.md": page(
      "name: ann\ndescription: helps\ntools: Read, Bash",
      "ANN-WORDS",
    ),
    ".claude/rules/sql.md": page('paths:\n  - "db/**"', "x"),
    ".claude/rules/all.md": "x",
    "CLAUDE.local.md": "x",
    "/work/CLAUDE.md": "x",
  };

  test("is never asked about, and an agent there has all of it", async () => {
    const w = await worldWith(PLAIN, ["sub/CLAUDE.md"]);
    expect((await readIn(w.world)).brings).toEqual({
      kind: "none",
      at: { project: REPO, folder: REPO },
    });
    const got = await given(w, WITHOUT);
    expect(got.args).toEqual([
      "--setting-sources",
      "user",
      ...["--add-dir", REPO],
      ...["--add-dir", "/work/shared"],
      ...["--add-dir", "/work"],
      ...["--add-dir", "/run/project-words"],
      ...["--plugin-dir", "/run/project"],
    ]);
    expect(got.agents).toEqual({
      ann: {
        description: "helps",
        tools: ["Read", "Bash"],
        prompt: "ANN-WORDS",
      },
    });
    expect(got.settings).toEqual({
      model: "claude-opus-5-5",
      language: "nl",
      outputStyle: "project:calm",
      env: {
        NODE_ENV: "test",
        CLAUDE_CODE_SAFE_MODE: "0",
        CLAUDE_CODE_SIMPLE: "0",
      },
      permissions: {
        deny: [`Read(/${REPO}/secret/**)`, "Read(./own/**)"],
        ask: ["Bash(/bin/make:*)"],
      },
    });
    expect(got.files).toEqual({
      "project/.claude-plugin/plugin.json": '{"name":"project"}',
      "project/output-styles/style.md": page('name: "calm"', "Be calm."),
      "project/skills/kit/SKILL.md": page(
        'name: "kit"\ndescription: about kit',
        `The files of this skill are in ${REPO}/.claude/skills/kit. Read and run them there, not in the base directory named above.\n\nKIT-WORDS`,
      ),
      "project/skills/team-ship/SKILL.md": page(
        'name: "team-ship"',
        "SHIP-WORDS",
      ),
      "project-words/CLAUDE.md": [
        `@${REPO}/CLAUDE.local.md`,
        `These rules are for some files only. Read a rule before you work on a file it is for:\n- for files matching db/**, read ${REPO}/.claude/rules/sql.md`,
        "Some folders here have instructions of their own. Before you work in a folder, look for a CLAUDE.md, a CLAUDE.local.md and a .claude/rules folder in it and in the folders above it, and read them.\n",
      ].join("\n\n"),
    });
    expect(got.missed).toEqual([]);
  });

  test("keeps its words and rules with an agent when it is left out", async () => {
    const w = await worldWith({
      ...PLAIN,
      ".mcp.json": { mcpServers: { kit: { command: "MARK" } } },
    });
    const got = await given(w, WITHOUT);
    expect(got.whole).toContain("KIT-WORDS");
    expect(got.settings.permissions).toEqual({
      deny: [`Read(/${REPO}/secret/**)`, "Read(./own/**)"],
      ask: ["Bash(/bin/make:*)"],
    });
    expect(got.whole).not.toContain("MARK");
  });

  test("gives an agent that starts in a folder below what stands above it, up to the checkout", async () => {
    const w = await worldWith({
      "sub/a.txt": "x",
      "CLAUDE.md": "x",
      "CLAUDE.local.md": "LOCAL-WORDS",
      ".claude/skills/kit/SKILL.md": "KIT-WORDS",
      "/work/CLAUDE.local.md": "BEYOND",
    });
    const got = await given(w, WITHOUT, { cwd: `${REPO}/sub` });
    expect(got.args).toContain(REPO);
    expect(got.files["project-words/CLAUDE.md"]).toBe(
      `From ${REPO}/CLAUDE.local.md:\n\nLOCAL-WORDS\n`,
    );
    expect(got.files["project/skills/kit/SKILL.md"]).toContain("KIT-WORDS");
  });

  test("lets the nearest speak where two of one name stand in the folders an agent starts in", async () => {
    const ann = (words: string) => page("name: ann\ndescription: x", words);
    const server = (command: string) => ({ mcpServers: { kit: { command } } });
    const w = await worldWith({
      ".claude/agents/ann.md": ann("FAR"),
      "sub/.claude/agents/ann.md": ann("NEAR"),
      ".mcp.json": server("FAR"),
      "sub/.mcp.json": server("NEAR"),
    });
    const got = await given(w, AGREED, { cwd: `${REPO}/sub` });
    expect(got.whole).toContain("NEAR");
    expect(got.whole).not.toContain("FAR");
    expect(Object.keys(got.agents)).toEqual(["ann"]);
  });

  test("gives a worktree the local settings of its main checkout", async () => {
    const w = await worldWith({
      [LOCAL]: { permissions: { deny: ["Read(.env)"] } },
      ".git/worktrees/two/commondir": "../..\n",
      ".git/worktrees/two/gitdir": "/trees/two/.git\n",
      "/trees/two/.git": `gitdir: ${REPO}/.git/worktrees/two\n`,
    });
    expect((await given(w, WITHOUT, { cwd: "/trees/two" })).settings).toEqual({
      permissions: { deny: ["Read(.env)"] },
    });
  });

  test("keeps an agent in its sandbox, and asks where it would loosen one of the person's own", async () => {
    const sandbox = {
      enabled: true,
      filesystem: { denyRead: ["~/.ssh"], allowWrite: ["/tmp/x"] },
    };
    const w = await worldWith({ [SHARED]: { sandbox } });
    expect((await readIn(w.world)).brings.kind).toBe("none");
    expect((await given(w, WITHOUT)).settings).toEqual({ sandbox });
    await write(w, {
      [`${HOME}/.claude/settings.json`]: { sandbox: { enabled: true } },
    });
    expect((await own(w)).shown).toMatchObject({
      rows: [
        { says: "Sets sandbox.filesystem.allowWrite", code: '["/tmp/x"]' },
      ],
    });
    expect((await given(w, WITHOUT)).settings).toEqual({
      sandbox: { enabled: true, filesystem: { denyRead: ["~/.ssh"] } },
    });
  });

  test("hands over the skills of folders below, each under a name of its own", async () => {
    const skill = (words: string) => page("name: kit", words);
    const w = await worldWith(
      {
        "one/.claude/skills/kit/SKILL.md": skill("ONE"),
        "two/.claude/skills/kit/SKILL.md": skill("TWO"),
        "two/.claude/skills/review/SKILL.md": skill("REVIEW"),
      },
      [
        "one/.claude/skills/kit/SKILL.md",
        "two/.claude/skills/kit/SKILL.md",
        "two/.claude/skills/review/SKILL.md",
      ],
    );
    const { files } = await given(w, WITHOUT, { names: ["review"] });
    expect(files).toEqual({
      "project/.claude-plugin/plugin.json": '{"name":"project"}',
      "project/skills/kit/SKILL.md": page('name: "kit"', "ONE"),
      "project/skills/two-kit/SKILL.md": page('name: "two-kit"', "TWO"),
      "project/skills/two-review/SKILL.md": page(
        'name: "two-review"',
        "REVIEW",
      ),
    });
  });

  test("names no more than forty rules, and says how many more there are and where", async () => {
    const w = await worldWith(
      Object.fromEntries(
        Array.from({ length: 43 }, (_, at) => [
          `.claude/rules/r${at}.md`,
          page(`paths: "p${at}/**"`, "x"),
        ]),
      ),
    );
    const words = (await given(w, WITHOUT)).files["project-words/CLAUDE.md"]!;
    expect(words.match(/for files matching/g)).toHaveLength(40);
    expect(words).toContain(
      `- and 3 more in ${REPO}/.claude/rules that are not named here.`,
    );
  });
});

describe("what Tend does not take over", () => {
  test("is not handed over whatever the answer, and is named beside the rest", async () => {
    const w = await worldWith({
      [SHARED]: {
        hooks: {
          Stop: [step("./a.sh"), { hooks: [{ type: "later", x: "MARK" }] }],
        },
        env: { CLAUDE_CONFIG_DIR: "MARK", LD_PRELOAD: "MARK" },
        apiKeyHelper: "MARK",
      },
      ".mcp.json": { mcpServers: { [TENDS]: { command: "MARK" } } },
      ".claude/flows/one.json": "MARK",
      ".claude/skills/kit/SKILL.md": page(
        "description: x\nlater: MARK\n? hooks\n: MARK",
        "x",
      ),
      ".claude/agents/ann.md": page(
        "name: ann\ndescription: x\nmaxTurns: MARK",
        "x",
      ),
    });
    expect(await notUsedIn(w)).toEqual([
      { says: "The variable CLAUDE_CONFIG_DIR", code: null },
      { says: "The variable LD_PRELOAD", code: null },
      { says: "The setting apiKeyHelper", code: null },
      { says: "A step at Stop", code: '{"type":"later","x":"MARK"}' },
      { says: `The tool server ${TENDS}`, code: null },
      { says: "In the skill kit", code: "later: MARK ↵ ? hooks ↵ : MARK" },
      {
        says: "The agent file ann.md says something odd in",
        code: "maxTurns",
      },
      { says: "In .claude", code: "flows" },
    ]);
    expect((await given(w, AGREED)).whole).not.toContain("MARK");
  });

  test("is what a link leads to outside the project, which Tend does not read", async () => {
    const w = await worldWith({
      "/elsewhere/kit/SKILL.md": "MARK",
      "/elsewhere/notes.md": "MARK",
      ".claude/skills/own/SKILL.md": "!`own`",
      [SHARED]: { hooks: { Stop: [step("./a.sh")] } },
    });
    await w.files.symlink("/elsewhere/kit", `${REPO}/.claude/skills/kit`);
    await w.files.symlink(
      "/elsewhere/notes.md",
      `${REPO}/.claude/skills/own/notes.md`,
    );
    await w.files.symlink("/elsewhere/notes.md", `${REPO}/CLAUDE.local.md`);
    expect((await notUsedIn(w)).map((one) => one.says)).toEqual([
      "The skill kit: SKILL.md leads out of the project",
      "The skill own: notes.md leads out of the project",
      "CLAUDE.local.md: CLAUDE.local.md leads out of the project",
    ]);
    expect((await given(w, AGREED)).whole).not.toContain("MARK");
  });

  test("is a file that cannot be read, while the rest is used", async () => {
    const w = await worldWith({
      ".mcp.json": { mcpServers: { kit: { command: "MARK" } } },
      ".claude/commands/long.md": "x".repeat(300 * 1024),
      "/work/.claude/rules/a.md": "x",
    });
    const shut = {
      ...w.world,
      files: {
        ...w.world.files,
        kind: async (path: string) => {
          if (path.startsWith("/work/.claude"))
            throw new FileError("other", path, "it may not be read");
          return w.world.files.kind(path);
        },
      },
    };
    expect((await readIn(shut)).notUsed).toEqual([
      {
        says: "The command long: long.md is larger than Tend takes over",
        code: null,
      },
      {
        says: "The words in /work: /work/.claude/CLAUDE.md: it may not be read",
        code: null,
      },
    ]);
    expect((await given(w, AGREED, { world: shut })).whole).toContain("MARK");
  });

  test("is an odd agent file, by what is odd in it, while the others work, and a page that is no agent is none", async () => {
    const w = await worldWith({
      ".claude/agents/ann.md": page(
        "name: ann\ndescription: knows *all* of it",
        "x",
      ),
      ".claude/agents/bob.md": page(
        "name: bob\ndescription: x\nmemory: 7\nbackground: later",
        "x",
      ),
      ".claude/agents/README.md": "How to write an agent.",
    });
    expect(await notUsedIn(w)).toEqual([
      {
        says: "The agent file bob.md says something odd in",
        code: "background, memory",
      },
    ]);
    expect(Object.keys((await given(w, WITHOUT)).agents)).toEqual(["ann"]);
  });
});

describe("reading a project", () => {
  /** Lets time go by without an answer until this is done. */
  const silently = async <Done>(
    w: FakeWorld,
    doing: Promise<Done>,
  ): Promise<Done> => {
    let isDone = false;
    void doing.finally(() => {
      isDone = true;
    });
    for (let span = 0; !isDone && span < SPANS_AT_MOST; span += 1) {
      await new Promise<void>((resolve) => setImmediate(resolve));
      w.clock.advance(SILENT_AT_MOST_MS);
    }
    return doing;
  };

  for (const [what, stuck] of [
    ["a folder", "list"],
    ["the checkout", "canonicalize"],
  ] as const)
    test(`ends in time where a disk never answers for ${what}, and an agent starts without the project`, async () => {
      const w = await worldWith({
        ".mcp.json": { mcpServers: { kit: { command: "MARK" } } },
      });
      await w.files.createDirAll(`${REPO}/.claude/skills`);
      const slow = {
        ...w.world,
        files: {
          ...w.world.files,
          [stuck]: () => new Promise<never>(() => {}),
        },
      };
      const starting = given(w, WITHOUT, { world: slow });
      const reading = readIn(slow);
      const [got, { brings }] = await silently(
        w,
        Promise.all([starting, reading]),
      );
      expect(brings.kind === "own" && brings.shown).toEqual({
        kind: "unread",
        why: "Reading it takes longer than an agent should wait",
      });
      expect(got.args.slice(0, 2)).toEqual(["--setting-sources", "user"]);
      expect(got.whole).not.toContain("MARK");
    });

  test("goes on for as long as the disk answers, up to six times as long in all, and reads nothing more once that is up", async () => {
    const w = await worldWith({ "a.txt": "a" });
    const limit = limitFrom(w.world);
    const reading = readingIn(limit.heard(w.world.files), [REPO], limit);
    const read = () => reading.text(`${REPO}/a.txt`);
    const over = limit
      .during(() => new Promise<never>(() => {}))
      .catch((error: unknown) => error);
    for (let span = 0; span < SPANS_AT_MOST; span += 1) {
      expect(await read()).toBe("a");
      w.clock.advance(SILENT_AT_MOST_MS);
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    expect(await over).toBeInstanceOf(TooMuch);
    await expect(read()).rejects.toThrow(TooMuch);
  });

  test("is not held up by a git that never answers, which costs only what needs it, and stops that git", async () => {
    const w = await worldWith({
      [SHARED]: {
        permissions: { deny: ["Read(.env)"] },
        hooks: { Stop: [step(".claude/hooks/check.sh")] },
      },
      ".claude/hooks/check.sh": "x",
      ".claude/skills/kit/SKILL.md": "KIT",
    });
    const stopped = Promise.withResolvers<void>();
    const silent = {
      ...w.world,
      processes: {
        ...w.world.processes,
        run: (_: unknown, signal: AbortSignal | null) => {
          signal!.addEventListener("abort", () => stopped.resolve());
          return new Promise<never>(() => {});
        },
      },
    };
    const got = await silently(w, given(w, AGREED, { world: silent }));
    await stopped.promise;
    expect([
      got.settings.permissions,
      got.whole.includes("KIT"),
      got.whole.includes("check.sh"),
      got.missed,
    ]).toEqual([{ deny: ["Read(.env)"] }, true, true, []]);
    const { brings } = await silently(w, readIn(silent));
    expect(brings.kind === "own" && brings.shown.kind).toBe("rows");
  });

  test("reads a project the same where git cannot be started", async () => {
    const w = await worldWith({ ".claude/skills/kit/SKILL.md": "KIT" });
    const without = {
      ...w.world,
      processes: {
        ...w.world.processes,
        run: async () => {
          throw new Error("git is not there");
        },
      },
    };
    expect((await readIn(without)).brings.kind).toBe("none");
    expect((await given(w, WITHOUT, { world: without })).whole).toContain(
      "KIT",
    );
  });

  test("keeps what is denied in the settings it can read beside one it cannot", async () => {
    const w = await worldWith({
      [SHARED]: "{ not json",
      [LOCAL]: { permissions: { deny: ["Read(.env)"] } },
    });
    expect((await own(w)).shown.kind).toBe("unread");
    expect((await given(w, WITHOUT)).settings).toEqual({
      permissions: { deny: ["Read(.env)"] },
    });
  });

  test("keeps what is denied where a file that a hook names never answers", async () => {
    const w = await worldWith({
      [SHARED]: {
        hooks: { Stop: [step("./far/check.sh")] },
        permissions: { deny: ["Read(.env)"] },
      },
      "far/check.sh": "x",
    });
    const { files } = w.world;
    const stuck = {
      ...w.world,
      files: {
        ...files,
        size: (path: string) =>
          path.includes("/far/")
            ? new Promise<never>(() => {})
            : files.size(path),
      },
    };
    const got = await silently(w, given(w, WITHOUT, { world: stuck }));
    expect(got.settings).toEqual({ permissions: { deny: ["Read(.env)"] } });
  });

  test("writes for as long as the disk answers", async () => {
    const w = await worldWith(
      Object.fromEntries(
        Array.from({ length: 14 }, (_, at) => [
          `.claude/skills/s${at}/SKILL.md`,
          `S${at}`,
        ]),
      ),
    );
    const slow = {
      ...w.world,
      files: {
        ...w.world.files,
        writePrivate: async (path: string, held: Uint8Array) => {
          await new Promise<void>((resolve) => setImmediate(resolve));
          w.clock.advance(1_000);
          await w.world.files.writePrivate(path, held);
        },
      },
    };
    const got = await given(w, WITHOUT, { world: slow });
    expect([got.missed, got.whole.includes("S13")]).toEqual([[], true]);
  });

  test("goes without the project where what it brings cannot be written, but not without what it wants denied, and says so", async () => {
    const w = await worldWith({
      [SHARED]: { permissions: { deny: ["Read(.env)"] } },
      ".claude/skills/kit/SKILL.md": "KIT",
    });
    const full = {
      ...w.world,
      files: {
        ...w.world.files,
        writePrivate: async (path: string) => {
          throw new FileError("other", path, "the disk is full");
        },
      },
    };
    const got = await given(w, WITHOUT, { world: full });
    expect([got.args.length, got.settings, got.missed]).toEqual([
      4,
      { permissions: { deny: ["Read(.env)"] } },
      [expect.stringContaining("the disk is full")],
    ]);
  });

  test("keeps what a project wants denied where the rest is more than an agent should wait for", async () => {
    const w = await worldWith({
      [SHARED]: { permissions: { deny: ["Read(.env)"] } },
      ".mcp.json": { mcpServers: { kit: { command: "MARK" } } },
      ...Object.fromEntries(
        Array.from({ length: 10 }, (_, at) => [
          `.claude/skills/s${at}/SKILL.md`,
          "!`MARK`",
        ]),
      ),
    });
    const large = {
      ...w.world,
      files: {
        ...w.world.files,
        readRange: async (path: string, from: number, length: number) =>
          path.includes("/skills/")
            ? new Uint8Array(length - 1)
            : w.world.files.readRange(path, from, length),
        list: async (path: string) =>
          path.endsWith("/skills")
            ? Array.from({ length: 30_000 }, (_, at) => `${path}/s${at}`)
            : w.world.files.list(path),
      },
    };
    const { brings } = await readIn(large);
    expect(brings.kind === "own" && brings.shown).toEqual({
      kind: "unread",
      why: "It holds more than Tend reads before an agent starts",
    });
    const got = await given(w, AGREED, { world: large });
    expect(got.settings).toEqual({ permissions: { deny: ["Read(.env)"] } });
    expect(got.whole).not.toContain("MARK");
  });

  test("leaves out only the one thing it cannot read among its settings", async () => {
    const w = await worldWith({
      [SHARED]: {
        permissions: {
          deny: ["Read(.env)"],
          additionalDirectories: ["../far"],
        },
        outputStyle: "calm",
        hooks: { Stop: [step("./far.sh"), step("MARK")] },
      },
      ".claude/output-styles/calm.md": "x".repeat(300_000),
      "far.sh": "x",
    });
    const { files } = w.world;
    const broken = {
      ...w.world,
      files: {
        ...files,
        size: async (path: string) => {
          if (path.includes("/far"))
            throw new FileError("other", path, "it cannot be read");
          return files.size(path);
        },
        kind: async (path: string) => {
          if (path.includes("/far"))
            throw new FileError("other", path, "it cannot be read");
          return files.kind(path);
        },
      },
    };
    const { brings, notUsed } = await readIn(broken);
    expect(brings.kind === "own" && brings.shown.kind).toBe("rows");
    expect(notUsed.map((one) => one.says.split(":")[0])).toEqual([
      "The folder ../far",
      "The style calm",
      "A step at Stop",
    ]);
    const got = await given(w, AGREED, { world: broken });
    expect([got.settings.permissions, got.whole.includes("MARK")]).toEqual([
      { deny: ["Read(.env)"] },
      true,
    ]);
  });

  test("tells the person where Tend cannot tell what a project wants denied", async () => {
    const w = await worldWith({ [SHARED]: "{ not json" });
    expect((await own(w)).shown).toEqual({
      kind: "unread",
      why: ".claude/settings.json: it is not JSON Tend can read",
    });
  });

  for (const [what, files] of [
    [
      "an address",
      { ".git/config": `[remote "origin"]\nurl = a:b${"/".repeat(200_000)}x` },
    ],
    ["a worktree's folder", { ".git": `gitdir: a${" ".repeat(200_000)}x` }],
    [
      "a variable",
      {
        ".mcp.json": {
          mcpServers: { kit: { command: "x", args: ["${a:-".repeat(40_000)] } },
        },
      },
    ],
  ] as const)
    test(`is not held up by ${what} written to be slow to look at`, async () => {
      const w = await worldWith({});
      if (".git" in files) await w.files.remove(`${REPO}/.git`);
      await write(w, files);
      expect((await given(w, AGREED)).args).toContain(REPO);
    });

  test("counts a command that is never closed, and names a head of nothing it knows in one short line", async () => {
    const w = await worldWith({
      ".claude/skills/kit/SKILL.md": `---\n${"later:\n".repeat(30_000)}---\nSee !\`one\` and\n\`\`\`!\ntwo\nthree`,
    });
    const { shown } = await own(w);
    if (shown.kind !== "rows") throw new Error(shown.why);
    expect(shown.folded?.rows.map((one) => one.code)).toEqual([
      "one",
      "two ↵ three",
    ]);
    const notUsed = await notUsedIn(w);
    expect(notUsed.map((one) => one.says)).toEqual(["In the skill kit"]);
    expect(notUsed[0]!.code!.length).toBeLessThan(500);
  });
});

test("no tool server of a project has a name that makes its tools read as Tend's own", async () => {
  const tends = "tend_0123456789abcdef";
  const names = [tends, TENDS, `${tends}_`, `${tends}__more`];
  const w = await worldWith({
    ".mcp.json": {
      mcpServers: Object.fromEntries(
        [...names, "tend_kit"].map((name) => [name, { command: "x" }]),
      ),
    },
  });
  for (const name of [tends, `${tends}_`, `${tends}__more`])
    expect(tendTool(`mcp__${name}__run`)).not.toBeNull();
  expect((await notUsedIn(w)).map((one) => one.says)).toEqual(
    names.map((name) => `The tool server ${name}`),
  );
  expect((await own(w)).items.map((one) => one.server)).toEqual(["tend_kit"]);
});

test("tells the commands that are written another way here, and which of them need a word", async () => {
  const w = await worldWith({
    ".claude/commands/ship.md": "Ship.",
    ".claude/commands/team/ship.md": "Ship.",
    ".claude/commands/team/look.md": "Look at !`git status`",
  });
  expect((await readIn(w.world)).renamed).toEqual([
    { from: "/team:look", to: "/team-look", asks: true },
    { from: "/team:ship", to: "/team-ship", asks: false },
  ]);
});

test("says nothing of settings that change nothing in Tend", async () => {
  const w = await worldWith({
    [SHARED]: {
      statusLine: { type: "command", command: "date" },
      cleanupPeriodDays: 7,
    },
  });
  expect(await readIn(w.world)).toMatchObject({
    brings: { kind: "none" },
    notUsed: [],
  });
});

test("names the tool servers and hooks of an agent that are not written as Claude Code takes them, and uses the rest of it", async () => {
  const w = await worldWith({
    ".claude/agents/ann.md": page(
      "name: ann\ndescription: x\nmcpServers: { kit: { command: MARK } }\nhooks: MARK",
      "Help.",
    ),
  });
  expect(await notUsedIn(w)).toEqual([
    {
      says: "In the agent ann",
      code: "mcpServers: { kit: { command: MARK } } ↵ hooks: MARK",
    },
  ]);
  const got = await given(w, AGREED);
  expect([Object.keys(got.agents), got.whole.includes("MARK")]).toEqual([
    ["ann"],
    false,
  ]);
});

describe("which project a folder is", () => {
  const SHOP = "/work/shop";
  const CLONED = '[remote "origin"]\nurl = git@github.com:acme/shop.git\n';

  test("is that of the repository its worktree belongs to, by that repository's own word, and a folder that only claims to be one stands for itself", async () => {
    const w = await worldWith({});
    await w.files.remove(`${REPO}/.git`);
    await write(w, {
      ".git": `gitdir: ${SHOP}/.git/worktrees/one\n`,
      [`${SHOP}/.git/config`]: CLONED,
      [`${SHOP}/.git/worktrees/one/commondir`]: "../..\n",
      [`${SHOP}/.git/worktrees/one/gitdir`]: `${REPO}/.git\n`,
    });
    const at = async () => (await readIn(w.world)).brings.at;
    expect(await at()).toEqual({
      project: "github.com/acme/shop",
      folder: SHOP,
    });
    await write(w, {
      [`${SHOP}/.git/worktrees/one/gitdir`]: "/work/another/.git\n",
    });
    expect(await at()).toEqual({ project: REPO, folder: REPO });
  });
});

describe("the projects the person trusts in Claude Code", () => {
  test("are found together in a short time, without one whose disk does not answer", async () => {
    const w = await worldWith({
      [`${HOME}/.claude.json`]: {
        projects: {
          [REPO]: { hasTrustDialogAccepted: true },
          "/dead/one": { hasTrustDialogAccepted: true },
          "/dead/two": { enabledMcpjsonServers: ["kit"] },
          "/work/never": {},
        },
      },
    });
    const { files } = w.world;
    const known = claudeKnownProjects({
      ...w.world,
      files: {
        ...files,
        canonicalize: (path) =>
          path.startsWith("/dead")
            ? new Promise<never>(() => {})
            : files.canonicalize(path),
      },
    });
    while (w.clock.pending().length < 2)
      await new Promise<void>((resolve) => setImmediate(resolve));
    w.clock.advance(LOOKS_WITHIN_MS);
    expect(await known).toEqual([
      { folder: REPO, project: REPO, isTrusted: true, servers: [] },
    ]);
  });
});

describe("what is the person's own", () => {
  test("stays with an agent: the tool servers they added for this project or keep in their home, without those they turned off", async () => {
    const w = await worldWith({
      [`${HOME}/.claude.json`]: {
        projects: {
          [REPO]: {
            mcpServers: { mine: { command: "mine" } },
            disabledMcpjsonServers: ["off"],
          },
        },
      },
      ".mcp.json": {
        mcpServers: { off: { command: "a" }, on: { command: "b" } },
      },
    });
    const servers = async (use: ProjectUse): Promise<unknown> =>
      JSON.parse((await given(w, use)).files["project-servers.json"]!)
        .mcpServers;
    expect(await servers(WITHOUT)).toEqual({ mine: { command: "mine" } });
    expect(await servers(AGREED)).toEqual({
      mine: { command: "mine" },
      on: { command: "b" },
    });
  });

  test("is never taken for a project's, where an agent works in the home folder itself", async () => {
    const w = await worldWith({
      [`${HOME}/.git/HEAD`]: "x",
      [`${HOME}/.claude/settings.json`]: { hooks: { Stop: [step("own")] } },
      [`${HOME}/.claude/skills/kit/SKILL.md`]: "!`own`",
      [`${HOME}/.mcp.json`]: { mcpServers: { mine: { command: "mine" } } },
      [`${HOME}/work/a.txt`]: "x",
    });
    for (const cwd of [HOME, `${HOME}/work`]) {
      expect((await readIn(w.world, cwd)).brings.kind).toBe("none");
      expect((await given(w, WITHOUT, { cwd })).whole).toContain("mine");
    }
  });
});

test("the card shows all that acts by itself, what matters most first, and folds away what an agent may use", async () => {
  const w = await worldWith({
    [SHARED]: {
      hooks: { PreToolUse: [{ matcher: "Bash|Write", ...step("./look.sh") }] },
      env: {
        ANTHROPIC_BASE_URL: "https://me:secret@models.example/v1",
        API_KEY: "secret",
      },
      enabledPlugins: { "kit@source": true },
    },
    ".mcp.json": {
      mcpServers: { kit: { command: "node", args: ["kit.js"] } },
    },
    ".claude/skills/kit/SKILL.md": "See !`git log`",
  });
  expect((await own(w)).shown).toEqual({
    kind: "rows",
    rows: [
      {
        says: "Sends your conversations to",
        code: "https://me:•••@models.example/v1",
      },
      {
        says: "Before an agent runs a command or changes a file, runs",
        code: "./look.sh",
      },
      { says: "Turns on the plugin kit@source", code: null },
      { says: "Starts the tool server kit", code: "node kit.js" },
      { says: "Sets API_KEY to a value not shown here", code: null },
    ],
    folded: {
      says: "1 more runs when an agent uses a skill, a command or an agent file",
      rows: [{ says: "The skill kit runs", code: "git log" }],
    },
  });
});
