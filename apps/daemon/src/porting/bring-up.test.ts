import { afterEach, describe, expect, test } from "bun:test";
import {
  access,
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { SDK_INTERFACE } from "../../../../packages/tend/src/version";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { realWorld } from "../../../../packages/world/src/real";
import {
  BROUGHT_RECORD,
  bringUp,
  broughtSubject,
  broughtWords,
  settle,
  type Brought,
  type Told,
} from "./bring-up";
import { INTERFACE_MARK } from "./sdk-moves";

const made: string[] = [];

const GIT_ENV: readonly (readonly [string, string])[] = [
  ["PATH", process.env.PATH ?? "/usr/bin:/bin"],
  ["HOME", "/nonexistent"],
  ["GIT_CONFIG_NOSYSTEM", "1"],
  ["GIT_CONFIG_GLOBAL", "/dev/null"],
  ["GIT_AUTHOR_NAME", "Someone"],
  ["GIT_AUTHOR_EMAIL", "someone@example.com"],
  ["GIT_COMMITTER_NAME", "Someone"],
  ["GIT_COMMITTER_EMAIL", "someone@example.com"],
];

const reach = () => GIT_ENV;

const git = (args: readonly string[], cwd: string): string => {
  const ran = Bun.spawnSync(["git", ...args], {
    cwd,
    env: Object.fromEntries(GIT_ENV),
    stdout: "pipe",
    stderr: "pipe",
  });
  if (ran.exitCode !== 0)
    throw new Error(`git ${args.join(" ")}: ${ran.stderr.toString()}`);
  return ran.stdout.toString().trim();
};

const OLD = `import { defineToolkit, done } from "tend"

export default defineToolkit({
  id: "lantern", name: "Lantern", needs: "Needs nothing.",
  settings: [], secrets: [], listens: [], words: {}, publishes: {},
  tools: { read: { says: "Reads.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("read", 1) } },
  base: false, supervises: null, skills: [], components: {}, results: [], ended: async () => {},
})
`;

const PORTED = OLD.replace(
  "defineToolkit({\n",
  "defineToolkit({\n  jobs: [],\n",
);

const ENTRY = "toolkits/lantern.ts";

const folderWith = async (text: string, readied: boolean): Promise<string> => {
  const folder = await realpath(await mkdtemp(join(tmpdir(), "tend-bring-")));
  made.push(folder);
  await mkdir(join(folder, "toolkits"), { recursive: true });
  await writeFile(join(folder, ENTRY), text);
  if (readied) {
    await mkdir(join(folder, ".tend"));
    await writeFile(join(folder, ".tend", ".gitignore"), "*\n");
  }
  return folder;
};

const inGit = (folder: string): void => {
  git(["init", "--quiet", "--initial-branch=main"], folder);
  git(["add", "--all"], folder);
  git(["commit", "--quiet", "--message", "Start"], folder);
};

const entry = (folder: string): Promise<string> =>
  readFile(join(folder, ENTRY), "utf8");

afterEach(async () => {
  for (const dir of made.splice(0))
    await rm(dir, { recursive: true, force: true });
});

const CRITICAL = OLD.replace(
  "settings: [],",
  'settings: [{ shownOn: "page", job: "machines", id: "lantern.wick", label: "Wick", default: "wick", control: { kind: "text", trims: true }, refuses: () => null, critical: { why: "it names the program run" } }],',
);

type Settled = {
  readonly heard: "told" | "waiting";
  readonly logged: readonly string[];
  readonly told: readonly Told[];
};

const settled = async (
  brought: Brought,
  home: "here" | "away",
  world = realWorld(),
): Promise<Settled> => {
  const logged: string[] = [];
  const told: Told[] = [];
  const heard = await settle(
    world,
    brought,
    reach,
    (words) => logged.push(words),
    async (one) => {
      told.push(one);
      return home === "here" ? "told" : "waiting";
    },
  );
  return { heard, logged, told };
};

const there = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  );

describe("the first start of a build with SDK 71 brings a folder written before it up to date", () => {
  test("in git, the start edits the files and commits nothing; the background step commits them as the person's own commit, which git revert undoes", async () => {
    const folder = await folderWith(OLD, true);
    inGit(folder);
    const brought = await bringUp(realWorld(), folder, reach);
    expect(brought).toEqual({
      folder,
      moved: [
        {
          file: ENTRY,
          moves: [{ line: 4, added: "jobs: [],", about: "jobs" }],
          digest: expect.any(String),
        },
      ],
      kept: { kind: "uncommitted" },
    });
    expect(await entry(folder)).toBe(PORTED);
    expect(git(["log", "--format=%s"], folder)).toBe("Start");
    const { heard, logged, told } = await settled(brought!, "here");
    const head = git(["rev-parse", "HEAD"], folder);
    expect(heard).toBe("told");
    expect(told[0]!.kept).toEqual({ kind: "committed", commit: head });
    expect(git(["log", "-1", "--format=%s"], folder)).toBe(broughtSubject);
    expect(git(["status", "--porcelain"], folder)).toBe("");
    expect(logged).toEqual([broughtWords(told[0]!)]);
    expect(logged[0]).toContain(
      `Tend added ${ENTRY}: jobs: [], at line 4 in ${folder}`,
    );
    expect(logged[0]).toContain(`git revert ${head.slice(0, 12)} undoes it`);
    expect(await there(join(folder, BROUGHT_RECORD))).toBe(false);
    git(["revert", "--no-edit", head], folder);
    expect(await entry(folder)).toBe(OLD);
  });

  test("a commit that hangs on a hook is left running after a minute, and the change stays uncommitted and is said to be", async () => {
    const folder = await folderWith(OLD, true);
    inGit(folder);
    const started = join(folder, ".git", "hook-started");
    const hook = join(folder, ".git", "hooks", "pre-commit");
    await writeFile(
      hook,
      `#!/bin/sh\ntouch "${started}"\nwhile [ -e "${started}" ]; do sleep 0.02; done\n`,
    );
    await chmod(hook, 0o755);
    const brought = await bringUp(realWorld(), folder, reach);
    const fake = fakeWorld(FAKE_START);
    const running = settled(brought!, "here", {
      ...realWorld(),
      clock: fake.clock,
    });
    while (!(await there(started))) await Bun.sleep(10);
    fake.clock.advance(60_000);
    const { told, logged } = await running;
    expect(told[0]!.kept.kind).toBe("beside");
    expect(logged[0]).toContain(
      "git commit had not finished after 1 minute, perhaps waiting on a commit hook or a signing prompt, so Tend left it running",
    );
    expect(logged[0]).toContain("Tend did not commit it");
    expect(git(["log", "--format=%s"], folder)).toBe("Start");
    expect(await entry(folder)).toBe(PORTED);
  });

  test("a commit that landed after Tend ended is told as Tend's own on the next start, and one the person made of the same lines is not", async () => {
    for (const subject of [broughtSubject, "My evening's work"]) {
      const folder = await folderWith(OLD, true);
      inGit(folder);
      await bringUp(realWorld(), folder, reach);
      git(["commit", "--quiet", "--all", "--message", subject], folder);
      const commit = git(["rev-parse", "HEAD"], folder);
      await writeFile(join(folder, "notes.md"), "mine\n");
      git(["add", "--all"], folder);
      git(["commit", "--quiet", "--message", "Notes"], folder);
      const { told } = await settled(
        (await bringUp(realWorld(), folder, reach))!,
        "here",
      );
      expect(told[0]!.kept).toEqual(
        subject === broughtSubject
          ? { kind: "committed", commit }
          : {
              kind: "beside",
              why: expect.stringContaining("nothing to commit"),
            },
      );
    }
  });

  test("outside git, the folder is still brought up, and the words name each line added, how to undo it, and what an older build refuses", async () => {
    const folder = await folderWith(CRITICAL, true);
    const brought = await bringUp(realWorld(), folder, reach);
    expect(brought?.kept.kind).toBe("outside");
    const { logged } = await settled(brought!, "here");
    expect(logged[0]).toContain(
      `${ENTRY}: jobs: [], at line 4, runs: "later" at line 6`,
    );
    expect(logged[0]).toContain("is not in a git repository");
    expect(logged[0]).toContain("deleting the added text undoes it");
    expect(logged[0]).toContain(
      'Tend 0.0.20 and earlier refuse a critical setting that says runs, so before going back to such a build, or handing this folder to a machine still on one, delete each runs: "later" Tend added.',
    );
  });

  test("while Home cannot take the words, they are logged and kept, and told on a later start", async () => {
    const folder = await folderWith(OLD, true);
    const brought = await bringUp(realWorld(), folder, reach);
    const away = await settled(brought!, "away");
    expect(away.heard).toBe("waiting");
    expect(away.logged).toHaveLength(1);
    expect(await there(join(folder, BROUGHT_RECORD))).toBe(true);
    const again = await bringUp(realWorld(), folder, reach);
    expect(again?.moved).toEqual(brought!.moved);
    expect(await entry(folder)).toBe(PORTED);
    const back = await settled(again!, "here");
    expect(back.heard).toBe("told");
    expect(back.told[0]!.moved).toEqual(brought!.moved);
    expect(await there(join(folder, BROUGHT_RECORD))).toBe(false);
    expect(await bringUp(realWorld(), folder, reach)).toBeNull();
  });

  test("a start stopped between the record and the edit finishes the edit next time, named once", async () => {
    const folder = await folderWith(OLD, true);
    const brought = await bringUp(realWorld(), folder, reach);
    await writeFile(join(folder, ENTRY), OLD);
    await rm(join(folder, INTERFACE_MARK));
    const again = await bringUp(realWorld(), folder, reach);
    expect(again?.moved).toEqual(brought!.moved);
    expect(await entry(folder)).toBe(PORTED);
  });

  test("in git beside the person's own uncommitted edits, the addition is left uncommitted and said to be", async () => {
    const folder = await folderWith(OLD, true);
    inGit(folder);
    await writeFile(join(folder, "notes.md"), "mine\n");
    const brought = await bringUp(realWorld(), folder, reach);
    expect(brought?.kept.kind).toBe("beside");
    const { logged } = await settled(brought!, "here");
    expect(git(["log", "--format=%s"], folder)).toBe("Start");
    expect(logged[0]).toContain("notes.md");
  });

  test("once brought up and told, a folder is left alone: a later start changes nothing, even where jobs is missing again", async () => {
    const folder = await folderWith(OLD, true);
    await settled((await bringUp(realWorld(), folder, reach))!, "here");
    await writeFile(join(folder, ENTRY), OLD);
    expect(await bringUp(realWorld(), folder, reach)).toBeNull();
    expect(await entry(folder)).toBe(OLD);
  });

  test("a folder that already fits the SDK is not touched, and nothing is said", async () => {
    const folder = await folderWith(PORTED, true);
    inGit(folder);
    expect(await bringUp(realWorld(), folder, reach)).toBeNull();
    expect(await entry(folder)).toBe(PORTED);
    expect(git(["status", "--porcelain"], folder)).toBe("");
    expect(await readFile(join(folder, INTERFACE_MARK), "utf8")).toBe(
      `${SDK_INTERFACE}\n`,
    );
  });

  test("a folder Tend never loaded before is written for this SDK, so a missing jobs stays the SDK's refusal", async () => {
    const folder = await folderWith(OLD, false);
    expect(await bringUp(realWorld(), folder, reach)).toBeNull();
    expect(await entry(folder)).toBe(OLD);
    expect(await bringUp(realWorld(), folder, reach)).toBeNull();
  });

  test("a byte order mark and Windows line ends survive the edit", async () => {
    const folder = await folderWith(
      `\uFEFF${OLD.replaceAll("\n", "\r\n")}`,
      true,
    );
    await bringUp(realWorld(), folder, reach);
    expect(await readFile(join(folder, ENTRY))).toEqual(
      Buffer.from(`\uFEFF${PORTED.replaceAll("\n", "\r\n")}`),
    );
  });

  test("a critical setting in a file the toolkit imports is brought up too, as the check reaches it", async () => {
    const folder = await folderWith(OLD, true);
    await rm(join(folder, ENTRY));
    await mkdir(join(folder, "toolkits", "lantern"));
    await writeFile(
      join(folder, "toolkits", "lantern", "index.ts"),
      OLD.replace(
        'import { defineToolkit, done } from "tend"',
        'import { defineToolkit, done } from "tend"\nimport { wick } from "./wick"',
      ).replace("settings: [],", "settings: [wick],"),
    );
    await writeFile(
      join(folder, "toolkits", "lantern", "wick.ts"),
      'export const wick = { shownOn: "page", job: "machines", id: "lantern.wick", label: "Wick", default: "wick", control: { kind: "text", trims: true }, refuses: () => null, critical: { why: "it names the program run" } } as const\n',
    );
    await writeFile(
      join(folder, "toolkits", "lantern", "unreached.ts"),
      'export const other = { critical: { why: "not imported" } }\n',
    );
    const brought = await bringUp(realWorld(), folder, reach);
    expect(
      brought?.moved.map((one) => [
        one.file,
        one.moves.map((move) => move.about),
      ]),
    ).toEqual([
      ["toolkits/lantern/index.ts", ["jobs"]],
      ["toolkits/lantern/wick.ts", ["runs"]],
    ]);
    expect(
      await readFile(join(folder, "toolkits", "lantern", "wick.ts"), "utf8"),
    ).toContain('critical: { why: "it names the program run", runs: "later" }');
    expect(
      await readFile(
        join(folder, "toolkits", "lantern", "unreached.ts"),
        "utf8",
      ),
    ).toBe('export const other = { critical: { why: "not imported" } }\n');
  });

  test("a file the person changed after Tend edited it is never committed, so git revert cannot undo their work", async () => {
    const folder = await folderWith(OLD, true);
    await writeFile(
      join(folder, "toolkits", "other.ts"),
      OLD.replace('"lantern"', '"other"'),
    );
    inGit(folder);
    const brought = await bringUp(realWorld(), folder, reach);
    const mine = `${PORTED}// the person's own line\n`;
    await writeFile(join(folder, ENTRY), mine);
    const { told, logged } = await settled(brought!, "here");
    const head = git(["rev-parse", "HEAD"], folder);
    expect(told[0]!.kept).toEqual({
      kind: "changed",
      commit: head,
      changed: [ENTRY],
    });
    expect(git(["show", "--name-only", "--format=", "HEAD"], folder)).toBe(
      "toolkits/other.ts",
    );
    expect(await entry(folder)).toBe(mine);
    expect(logged[0]).toContain(
      `Tend did not commit ${ENTRY}, because you changed it since Tend edited it`,
    );
  });

  test("when the person changed every file Tend edited, nothing is committed", async () => {
    const folder = await folderWith(OLD, true);
    inGit(folder);
    const brought = await bringUp(realWorld(), folder, reach);
    await writeFile(join(folder, ENTRY), `${PORTED}// mine\n`);
    const { told } = await settled(brought!, "here");
    expect(told[0]!.kept).toEqual({
      kind: "changed",
      commit: null,
      changed: [ENTRY],
    });
    expect(git(["log", "--format=%s"], folder)).toBe("Start");
  });
});
