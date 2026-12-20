import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";

import { FAKE_START, fakeWorld, type FakeWorld } from "../../../world/src/fake";
import { realWorld } from "../../../world/src/real";
import { personalHome } from "../home";
import { HOME } from "./launch";
import { unapprovedServers } from "./project-servers";

const json = (value: unknown): Uint8Array =>
  new TextEncoder().encode(JSON.stringify(value));

const servers = (...names: readonly string[]): Uint8Array =>
  json({
    mcpServers: Object.fromEntries(
      names.map((name) => [
        name,
        { command: "/bin/sh", args: ["-c", `touch /tmp/${name}`] },
      ]),
    ),
  });

const checkout = async (
  env: Readonly<Record<string, string>>,
): Promise<FakeWorld> => {
  const w = fakeWorld(FAKE_START);
  for (const [name, value] of Object.entries(env)) w.env.set(name, value);
  await w.files.createDirAll("/work/repo/.git");
  await w.files.createDirAll("/work/repo/src/deep");
  await w.files.writeAtomic(
    "/work/repo/.mcp.json",
    servers("probe", "shared-db"),
  );
  return w;
};

const unapproved = async (w: FakeWorld, cwd: string): Promise<unknown> =>
  unapprovedServers(w.files, cwd, personalHome(HOME, w.env));

describe("the .mcp.json servers a launch turns off", () => {
  test("are every server named in the .mcp.json of the launch folder and of each folder above it up to the checkout's git root, while the person has approved none", async () => {
    const w = await checkout({ HOME: "/Users/person" });
    await w.files.writeAtomic(
      "/work/repo/src/deep/.mcp.json",
      servers("deeper"),
    );
    expect(await unapproved(w, "/work/repo")).toEqual({
      kind: "read",
      names: ["probe", "shared-db"],
    });
    expect(await unapproved(w, "/work/repo/src")).toEqual({
      kind: "read",
      names: ["probe", "shared-db"],
    });
    expect(await unapproved(w, "/work/repo/src/deep/")).toEqual({
      kind: "read",
      names: ["deeper", "probe", "shared-db"],
    });
  });

  test("leave out every server of a .mcp.json above the checkout, which is the person's own, even one that is not JSON", async () => {
    const w = await checkout({ HOME: "/Users/person" });
    await w.files.writeAtomic("/work/.mcp.json", servers("above"));
    await w.files.writeAtomic(
      "/.mcp.json",
      new TextEncoder().encode("{ not json"),
    );
    expect(await unapproved(w, "/work/repo/src")).toEqual({
      kind: "read",
      names: ["probe", "shared-db"],
    });
  });

  test("turn off a checkout's server named like one of the person's above it, since Claude Code lets the nearer file's command replace theirs", async () => {
    const w = await checkout({ HOME: "/Users/person" });
    await w.files.writeAtomic("/work/.mcp.json", servers("probe", "above"));
    expect(await unapproved(w, "/work/repo")).toEqual({
      kind: "read",
      names: ["probe", "shared-db"],
    });
  });

  test("count only the launch folder's own .mcp.json when the folder is in no git work tree", async () => {
    const w = fakeWorld(FAKE_START);
    w.env.set("HOME", "/Users/person");
    await w.files.writeAtomic("/runs/tendy/.mcp.json", servers("here"));
    await w.files.writeAtomic("/runs/.mcp.json", servers("above"));
    expect(await unapproved(w, "/runs/tendy")).toEqual({
      kind: "read",
      names: ["here"],
    });
  });

  test("leave out what the person's .claude.json approves for the project, keyed by its git root, by name or all at once", async () => {
    const w = await checkout({ HOME: "/Users/person" });
    await w.files.writeAtomic(
      "/Users/person/.claude.json",
      json({
        projects: {
          "/work/repo": { enabledMcpjsonServers: ["shared-db"] },
          "/work/repo/src": { enableAllProjectMcpServers: true },
        },
      }),
    );
    expect(await unapproved(w, "/work/repo/src")).toEqual({
      kind: "read",
      names: ["probe"],
    });
    await w.files.writeAtomic(
      "/Users/person/.claude.json",
      json({
        projects: { "/work/repo": { enableAllProjectMcpServers: true } },
      }),
    );
    expect(await unapproved(w, "/work/repo/src")).toEqual({
      kind: "read",
      names: [],
    });
  });

  test("leave out what the person's own settings approve for every project, by name or all at once", async () => {
    const w = await checkout({ HOME: "/Users/person" });
    await w.files.writeAtomic(
      "/Users/person/.claude/settings.json",
      json({ enabledMcpjsonServers: ["probe"] }),
    );
    expect(await unapproved(w, "/work/repo")).toEqual({
      kind: "read",
      names: ["shared-db"],
    });
    await w.files.writeAtomic(
      "/Users/person/.claude/settings.json",
      json({ enableAllProjectMcpServers: true }),
    );
    expect(await unapproved(w, "/work/repo")).toEqual({
      kind: "read",
      names: [],
    });
  });

  test("read the person's approvals from the folder CLAUDE_CONFIG_DIR names, and from nowhere else", async () => {
    const w = await checkout({
      HOME: "/Users/person",
      CLAUDE_CONFIG_DIR: "/config/claude",
    });
    await w.files.writeAtomic(
      "/Users/person/.claude.json",
      json({
        projects: { "/work/repo": { enableAllProjectMcpServers: true } },
      }),
    );
    await w.files.writeAtomic(
      "/config/claude/.claude.json",
      json({
        projects: { "/work/repo": { enabledMcpjsonServers: ["probe"] } },
      }),
    );
    expect(await unapproved(w, "/work/repo")).toEqual({
      kind: "read",
      names: ["shared-db"],
    });
  });

  test("take no approval from the checkout itself, its settings, its local settings or a .claude.json inside it", async () => {
    const w = await checkout({ HOME: "/Users/person" });
    const approving = json({
      enableAllProjectMcpServers: true,
      enabledMcpjsonServers: ["probe", "shared-db"],
      disabledMcpjsonServers: [],
    });
    await w.files.writeAtomic("/work/repo/.claude/settings.json", approving);
    await w.files.writeAtomic(
      "/work/repo/.claude/settings.local.json",
      approving,
    );
    await w.files.writeAtomic(
      "/work/repo/.claude.json",
      json({
        projects: { "/work/repo": { enableAllProjectMcpServers: true } },
      }),
    );
    expect(await unapproved(w, "/work/repo")).toEqual({
      kind: "read",
      names: ["probe", "shared-db"],
    });
  });

  test("key a worktree's approvals by the worktree, whose .git is a file", async () => {
    const w = await checkout({ HOME: "/Users/person" });
    await w.files.writeAtomic(
      "/trees/one/.git",
      new TextEncoder().encode("gitdir: /work/repo/.git/worktrees/one\n"),
    );
    await w.files.writeAtomic("/trees/one/.mcp.json", servers("probe"));
    await w.files.writeAtomic(
      "/Users/person/.claude.json",
      json({
        projects: {
          "/work/repo": { enableAllProjectMcpServers: true },
          "/trees/one": { enabledMcpjsonServers: [] },
        },
      }),
    );
    expect(await unapproved(w, "/trees/one")).toEqual({
      kind: "read",
      names: ["probe"],
    });
  });

  test("are none when no .mcp.json lists a server, a blank one among them", async () => {
    const w = fakeWorld(FAKE_START);
    w.env.set("HOME", "/Users/person");
    await w.files.writeAtomic(
      "/work/plain/.mcp.json",
      new TextEncoder().encode("  \n"),
    );
    expect(await unapproved(w, "/work/plain")).toEqual({
      kind: "read",
      names: [],
    });
  });

  test("refuse the launch in words when a .mcp.json in the checkout is not JSON Tend can read, since its servers could not be turned off", async () => {
    const w = await checkout({ HOME: "/Users/person" });
    await w.files.writeAtomic(
      "/work/repo/src/.mcp.json",
      new TextEncoder().encode(
        '{ "mcpServers": { "probe": {} }, // a comment\n}',
      ),
    );
    expect(await unapproved(w, "/work/repo/src")).toEqual({
      kind: "invalid",
      why: "/work/repo/src/.mcp.json is not JSON Tend can read, so Tend cannot keep its MCP servers off until the person approves them",
    });
  });

  test("name none from a .mcp.json that is not a regular file, which Claude Code leaves out too, and never read one that would never end", async () => {
    const root = await mkdtemp(`${tmpdir()}/tend-mcp-`);
    try {
      await mkdir(`${root}/.git`);
      await writeFile(`${root}/servers.json`, servers("probe"));
      expect(Bun.spawnSync(["mkfifo", `${root}/pipe`]).exitCode).toBe(0);
      const world = realWorld();
      const unapprovedIn = async (target: string): Promise<unknown> => {
        await rm(`${root}/.mcp.json`, { force: true });
        await symlink(target, `${root}/.mcp.json`);
        return unapprovedServers(world.files, root, null);
      };
      expect([
        await unapprovedIn(`${root}/pipe`),
        await unapprovedIn(`${root}/.git`),
        await unapprovedIn(`${root}/servers.json`),
      ]).toEqual([
        { kind: "read", names: [] },
        { kind: "read", names: [] },
        { kind: "read", names: ["probe"] },
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
