import { afterEach, describe, expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { realWorld } from "../../../../packages/world/src/real";
import { pointsAt, POINTER_TEXT } from "../loader/sdk";
import { gitFolder, sdkChange, SDK_SOURCE } from "./git";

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

const COMMITS = `
import { gitFolder } from ${JSON.stringify(join(import.meta.dir, "git.ts"))}
import { realWorld } from ${JSON.stringify(join(import.meta.dir, "../../../../packages/world/src/real.ts"))}
await gitFolder(realWorld(), process.argv[1], () => ${JSON.stringify(GIT_ENV)}).commit("Port", ["toolkits/orchard.ts"], null)
`;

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

const scratch = async (): Promise<string> => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "tend-porting-")));
  made.push(dir);
  return dir;
};

const repositoryWithFolder = async (): Promise<{
  readonly root: string;
  readonly folder: string;
}> => {
  const root = await scratch();
  const folder = join(root, "setup", "gardens");
  await mkdir(join(folder, "toolkits"), { recursive: true });
  await writeFile(
    join(folder, "toolkits", "orchard.ts"),
    "export const field = 1\n",
  );
  await writeFile(join(root, "elsewhere.md"), "kept\n");
  git(["init", "--quiet", "--initial-branch=main"], root);
  git(["add", "--all"], root);
  git(["commit", "--quiet", "--message", "Start"], root);
  return { root, folder };
};

afterEach(async () => {
  for (const dir of made.splice(0))
    await rm(dir, { recursive: true, force: true });
});

describe("the person's folder, through git", () => {
  test("what Tend is still writing in its own part of the folder is nobody's edit", async () => {
    const { root, folder } = await repositoryWithFolder();
    const at = gitFolder(realWorld(), folder, reach);
    const tree = git(["rev-parse", "HEAD:setup/gardens"], root);
    await mkdir(join(folder, ".tend"));
    await symlink("/nonexistent", join(folder, ".tend", "sdk"));
    await writeFile(join(folder, ".tend", "..gitignore.1.2.tmp"), "*\n");
    expect(await at.state()).toEqual({ kind: "repository", tree, changed: [] });
    await mkdir(join(folder, "toolkits", ".tend"));
    await writeFile(join(folder, "toolkits", ".tend", "mine.ts"), "");
    expect(await at.state()).toEqual({
      kind: "repository",
      tree,
      changed: ["toolkits/.tend/mine.ts"],
    });
  });

  test("the tsconfig.json Tend writes in the folder is nobody's edit until the person changes, stages or commits it", async () => {
    const { root, folder } = await repositoryWithFolder();
    const world = realWorld();
    const at = gitFolder(world, folder, reach);
    const changed = async () => {
      const state = await at.state();
      return state.kind === "repository" ? state.changed : state.why;
    };
    const config = join(folder, "tsconfig.json");
    await pointsAt(world.files, { kind: "tree", root: "/nonexistent" })(folder);
    const written = await changed();
    await writeFile(config, `${POINTER_TEXT}// mine\n`);
    const edited = await changed();
    await writeFile(config, POINTER_TEXT);
    git(["add", "--", "setup/gardens/tsconfig.json"], root);
    const staged = await changed();
    git(["commit", "--quiet", "--message", "Mine"], root);
    await writeFile(config, "{}\n");
    const committed = await changed();
    git(["checkout", "--quiet", "--", "setup/gardens/tsconfig.json"], root);
    await writeFile(join(folder, "toolkits", "tsconfig.json"), POINTER_TEXT);
    expect([written, edited, staged, committed, await changed()]).toEqual([
      [],
      ["tsconfig.json"],
      ["tsconfig.json"],
      ["tsconfig.json"],
      ["toolkits/tsconfig.json"],
    ]);
  });

  test("the port lands as the person's own commit in their history, holding only the files in their folder", async () => {
    const { root, folder } = await repositoryWithFolder();
    const at = gitFolder(realWorld(), folder, reach);
    const tree = git(["rev-parse", "HEAD:setup/gardens"], root);
    expect(await at.state()).toEqual({ kind: "repository", tree, changed: [] });
    await writeFile(
      join(folder, "toolkits", "orchard.ts"),
      "export const moved = 1\n",
    );
    await writeFile(join(folder, "toolkits", "new.ts"), "export {}\n");
    await writeFile(join(root, "elsewhere.md"), "the person's own edit\n");
    expect(await at.state()).toEqual({
      kind: "repository",
      tree,
      changed: ["toolkits/new.ts", "toolkits/orchard.ts"],
    });
    const committed = await at.commit(
      "Port this folder to the SDK of Tend build 0.0.14",
      ["toolkits/new.ts", "toolkits/orchard.ts"],
      null,
    );
    expect(committed).toEqual({
      kind: "committed",
      commit: git(["rev-parse", "HEAD"], root),
    });
    expect(git(["log", "-1", "--format=%an %s"], root)).toBe(
      "Someone Port this folder to the SDK of Tend build 0.0.14",
    );
    expect(
      git(["show", "--name-only", "--format=", "HEAD"], root).split("\n"),
    ).toEqual([
      "setup/gardens/toolkits/new.ts",
      "setup/gardens/toolkits/orchard.ts",
    ]);
    expect(git(["status", "--porcelain"], root)).toBe("M elsewhere.md");
  });

  test("a folder reached through a link names its changed files as any other, and its port is committed", async () => {
    const { root, folder } = await repositoryWithFolder();
    const linked = join(await scratch(), "gardens");
    await symlink(folder, linked);
    await writeFile(join(folder, "toolkits", "orchard.ts"), "export {}\n");
    const at = gitFolder(realWorld(), linked, reach);
    expect(await at.state()).toMatchObject({
      changed: ["toolkits/orchard.ts"],
    });
    expect(await at.commit("Port", ["toolkits/orchard.ts"], null)).toEqual({
      kind: "committed",
      commit: git(["rev-parse", "HEAD"], root),
    });
  });

  test("a folder the repository around it ignores counts as outside git, so no agent edits it", async () => {
    const root = await scratch();
    const folder = join(root, "gardens");
    await mkdir(folder);
    await writeFile(join(root, ".gitignore"), "*\n");
    await writeFile(join(folder, "orchard.ts"), "export {}\n");
    git(["init", "--quiet"], root);
    expect(await gitFolder(realWorld(), folder, reach).state()).toEqual({
      kind: "not-a-repository",
      why: `the git repository around ${folder} ignores it, so an edit there could not be told apart from yours or undone`,
    });
  });

  test("a file whose name reads as a pattern is committed alone, not the ones the pattern finds", async () => {
    const { root, folder } = await repositoryWithFolder();
    await writeFile(join(folder, "toolkits", "[id].ts"), "export {}\n");
    await writeFile(join(folder, "toolkits", "i.ts"), "my own draft\n");
    await writeFile(
      join(root, ".git", "hooks", "pre-commit"),
      `#!/bin/sh\ngit diff --cached --name-only -- '*.ts' > "${root}/checked"\n`,
      { mode: 0o755 },
    );
    const made = await gitFolder(realWorld(), folder, reach).commit(
      "Port",
      ["toolkits/[id].ts"],
      null,
    );
    expect(made.kind).toBe("committed");
    expect(git(["show", "--name-only", "--format=", "HEAD"], root)).toBe(
      "setup/gardens/toolkits/[id].ts",
    );
    // The person's own hook still finds files by pattern.
    expect(await Bun.file(join(root, "checked")).text()).toBe(
      "setup/gardens/toolkits/[id].ts\n",
    );
  });

  test("nothing is committed where no branch would hold it", async () => {
    const { root, folder } = await repositoryWithFolder();
    git(["checkout", "--quiet", "--detach"], root);
    await writeFile(join(folder, "toolkits", "orchard.ts"), "export {}\n");
    expect(
      await gitFolder(realWorld(), folder, reach).commit(
        "Port",
        ["toolkits/orchard.ts"],
        null,
      ),
    ).toEqual({
      kind: "failed",
      why: `${folder} is on no branch, so a commit there could be lost`,
    });
  });

  test("a commit a hook refuses is said with the hook's own words", async () => {
    const { root, folder } = await repositoryWithFolder();
    await writeFile(join(folder, "toolkits", "orchard.ts"), "export {}\n");
    await writeFile(
      join(root, ".git", "hooks", "pre-commit"),
      "#!/bin/sh\necho orchard.ts has no tests\nexit 1\n",
      { mode: 0o755 },
    );
    expect(
      await gitFolder(realWorld(), folder, reach).commit(
        "Port",
        ["toolkits/orchard.ts"],
        null,
      ),
    ).toEqual({
      kind: "failed",
      why: `git could not commit the port in ${folder}: orchard.ts has no tests`,
    });
  });

  test("a commit goes on when Tend ends in the middle of it, also when its hook has more to say", async () => {
    const { root, folder } = await repositoryWithFolder();
    await writeFile(join(folder, "toolkits", "orchard.ts"), "export {}\n");
    const hook = join(root, ".git", "hooks", "pre-commit");
    await writeFile(
      hook,
      `#!/bin/sh
echo begun
touch "${root}/begun"
while [ -e "${root}/begun" ] && [ ! -e "${root}/gone" ]; do sleep 0.02; done
echo checked
touch "${root}/restored"
`,
      { mode: 0o755 },
    );
    const tend = Bun.spawn([process.execPath, "-e", COMMITS, folder], {
      env: Object.fromEntries(GIT_ENV),
      stdin: "ignore",
      stdout: "ignore",
      stderr: "inherit",
    });
    const isThere = (name: string): Promise<boolean> =>
      Bun.file(join(root, name)).exists();
    while (!(await isThere("begun"))) await Bun.sleep(5);
    tend.kill("SIGKILL");
    await tend.exited;
    await writeFile(join(root, "gone"), "");
    while (git(["log", "-1", "--format=%s"], root) !== "Port")
      await Bun.sleep(5);
    expect(await isThere("restored")).toBe(true);
  });

  test("the folder's committed tree moves with its own files, not with the rest of the repository", async () => {
    const { root, folder } = await repositoryWithFolder();
    const treeNow = async () => {
      const state = await gitFolder(realWorld(), folder, reach).state();
      return state.kind === "repository" ? state.tree : state.why;
    };
    const before = await treeNow();
    await writeFile(join(root, "elsewhere.md"), "changed\n");
    git(["commit", "--quiet", "--all", "--message", "Elsewhere"], root);
    expect(await treeNow()).toBe(before);
    await writeFile(join(folder, "toolkits", "orchard.ts"), "export {}\n");
    expect(await treeNow()).toBe(before);
    git(["commit", "--quiet", "--all", "--message", "Orchard"], root);
    expect(await treeNow()).not.toBe(before);
  });

  test("a repository with no commit yet has no tree", async () => {
    const root = await scratch();
    git(["init", "--quiet"], root);
    expect(await gitFolder(realWorld(), root, reach).state()).toEqual({
      kind: "repository",
      tree: null,
      changed: [],
    });
  });

  test("a folder outside any repository is said to be one, so nothing is edited there", async () => {
    const folder = await scratch();
    expect((await gitFolder(realWorld(), folder, reach).state()).kind).toBe(
      "not-a-repository",
    );
  });

  test("the SDK change between two builds reads as a diff of their SDK source, with neither path in it", async () => {
    const running = await scratch();
    const candidate = await scratch();
    await mkdir(join(running, SDK_SOURCE), { recursive: true });
    await mkdir(join(candidate, SDK_SOURCE), { recursive: true });
    await writeFile(
      join(running, SDK_SOURCE, "trouble.ts"),
      "export type Trouble = { readonly field?: string }\n",
    );
    await writeFile(
      join(candidate, SDK_SOURCE, "trouble.ts"),
      "export type Trouble = {}\n",
    );
    const change = await sdkChange(realWorld(), reach, running, candidate);
    expect(change).toContain(
      "-export type Trouble = { readonly field?: string }",
    );
    expect(change).toContain("+export type Trouble = {}");
    expect(change).not.toContain(running);
    expect(change).not.toContain(candidate);
  });
});
