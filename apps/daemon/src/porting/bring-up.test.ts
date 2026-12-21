import { afterEach, describe, expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { realWorld } from "../../../../packages/world/src/real";
import { bringUp, broughtSubject, broughtWords } from "./bring-up";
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

describe("the first start of a build with SDK 71 brings a folder written before it up to date", () => {
  test("in git, the added jobs are the person's own commit, which git revert undoes, and the words say so", async () => {
    const folder = await folderWith(OLD, true);
    inGit(folder);
    const brought = await bringUp(realWorld(), folder, reach);
    const head = git(["rev-parse", "HEAD"], folder);
    expect(brought).toEqual({
      folder,
      moved: [
        {
          file: ENTRY,
          moves: [{ line: 4, added: "jobs: [],", about: "jobs" }],
          text: PORTED,
        },
      ],
      kept: { kind: "committed", commit: head },
    });
    expect(await entry(folder)).toBe(PORTED);
    expect(git(["log", "-1", "--format=%s"], folder)).toBe(broughtSubject);
    expect(git(["status", "--porcelain"], folder)).toBe("");
    const words = broughtWords(brought!);
    expect(words).toContain(
      `Tend added ${ENTRY}: jobs: [], at line 4 in ${folder}`,
    );
    expect(words).toContain(`git revert ${head.slice(0, 12)} undoes it`);
    git(["revert", "--no-edit", head], folder);
    expect(await entry(folder)).toBe(OLD);
  });

  test("outside git, the folder is still brought up, and the words name each line added and how to undo it", async () => {
    const folder = await folderWith(OLD, true);
    const brought = await bringUp(realWorld(), folder, reach);
    expect(brought?.kept.kind).toBe("outside");
    expect(await entry(folder)).toBe(PORTED);
    const words = broughtWords(brought!);
    expect(words).toContain(`${ENTRY}: jobs: [], at line 4`);
    expect(words).toContain("is not in a git repository");
    expect(words).toContain("deleting the added text undoes it");
  });

  test("in git beside the person's own uncommitted edits, the addition is left uncommitted and said to be", async () => {
    const folder = await folderWith(OLD, true);
    inGit(folder);
    await writeFile(join(folder, "notes.md"), "mine\n");
    const brought = await bringUp(realWorld(), folder, reach);
    expect(brought?.kept.kind).toBe("beside");
    expect(git(["log", "--format=%s"], folder)).toBe("Start");
    expect(broughtWords(brought!)).toContain("notes.md");
  });

  test("once brought up, a folder is left alone: a later start changes nothing, even where jobs is missing again", async () => {
    const folder = await folderWith(OLD, true);
    await bringUp(realWorld(), folder, reach);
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
    expect(await readFile(join(folder, INTERFACE_MARK), "utf8")).toBe("71\n");
  });

  test("a folder Tend never loaded before is written for this SDK, so a missing jobs stays the SDK's refusal", async () => {
    const folder = await folderWith(OLD, false);
    expect(await bringUp(realWorld(), folder, reach)).toBeNull();
    expect(await entry(folder)).toBe(OLD);
    expect(await bringUp(realWorld(), folder, reach)).toBeNull();
  });
});
