import { describe, expect, test } from "bun:test";

import { FAKE_START, fakeWorld } from "../../world/src/fake";
import { prepareHome } from "./home";
import { ProgramName } from "../../protocol/src/index";
import { CredentialName, type HomeKind } from "./index";

const KIND: HomeKind = {
  variable: "FAKE_HOME",
  under: ".fake",
  unshared: ["auth.json"],
  threads: ["threads"],
  merged: { file: "state.json", keys: ["servers", "projects"] },
  signIn: null,
  signedIn: { file: "auth.json", elsewhere: null },
};

const json = (value: unknown): Uint8Array =>
  new TextEncoder().encode(JSON.stringify(value));

const read = async (
  w: ReturnType<typeof fakeWorld>,
  path: string,
): Promise<unknown> =>
  JSON.parse(new TextDecoder().decode(await w.files.read(path)));

const FAKE = ProgramName.spelled("fake");

const work = { kind: "home", name: CredentialName.spelled("work") } as const;

describe("an account home", () => {
  test("links what its program's primary home shares and keeps what the account holds of its own", async () => {
    const w = fakeWorld(FAKE_START);
    w.env.set("HOME", "/home/someone");
    await w.files.writeAtomic(
      "/home/someone/.fake/settings.json",
      new Uint8Array(),
    );
    await w.files.writeAtomic(
      "/home/someone/.fake/auth.json",
      new Uint8Array(),
    );
    await w.files.writeAtomic(
      "/tend/homes/fake/work/history.json",
      new Uint8Array([1]),
    );
    await w.files.writeAtomic(
      "/home/someone/.fake/history.json",
      new Uint8Array([2]),
    );

    const prepared = await prepareHome(
      KIND,
      FAKE,
      work,
      "/tend/homes",
      w.world,
    );

    expect(prepared).toEqual({
      kind: "home",
      home: {
        variable: "FAKE_HOME",
        path: "/tend/homes/fake/work",
        primary: "/home/someone/.fake",
        named: false,
      },
    });
    expect(await w.files.kind("/tend/homes/fake/work/settings.json")).toEqual({
      kind: "symlink",
      to: "/home/someone/.fake/settings.json",
    });
    expect(await w.files.kind("/tend/homes/fake/work/auth.json")).toEqual({
      kind: "missing",
    });
    expect(await w.files.read("/tend/homes/fake/work/history.json")).toEqual(
      new Uint8Array([1]),
    );
  });

  test("takes the primary home its variable names when that is absolute", async () => {
    const w = fakeWorld(FAKE_START);
    w.env.set("HOME", "/home/someone");
    w.env.set("FAKE_HOME", "/elsewhere/fake");

    const prepared = await prepareHome(
      KIND,
      FAKE,
      work,
      "/tend/homes",
      w.world,
    );

    expect(prepared).toEqual({
      kind: "home",
      home: {
        variable: "FAKE_HOME",
        path: "/tend/homes/fake/work",
        primary: "/elsewhere/fake",
        named: true,
      },
    });
  });

  test("is none for a credential that names no home", async () => {
    const w = fakeWorld(FAKE_START);

    expect(
      await prepareHome(KIND, FAKE, { kind: "own" }, "/tend/homes", w.world),
    ).toEqual({ kind: "none" });
    expect(
      await prepareHome(
        KIND,
        FAKE,
        { kind: "tag", name: CredentialName.spelled("work") },
        "/tend/homes",
        w.world,
      ),
    ).toEqual({ kind: "none" });
  });

  test("of one name is its own folder for each program, so two programs never share one", async () => {
    const w = fakeWorld(FAKE_START);
    w.env.set("HOME", "/home/someone");

    const one = await prepareHome(KIND, FAKE, work, "/tend/homes", w.world);
    const other = await prepareHome(
      KIND,
      ProgramName.spelled("other"),
      work,
      "/tend/homes",
      w.world,
    );

    expect([
      one.kind === "home" && one.home.path,
      other.kind === "home" && other.home.path,
    ]).toEqual(["/tend/homes/fake/work", "/tend/homes/other/work"]);
  });

  test("keeps the program's conversations once, in the primary home, which is given the folder when it has none", async () => {
    const w = fakeWorld(FAKE_START);
    w.env.set("HOME", "/home/someone");

    await prepareHome(KIND, FAKE, work, "/tend/homes", w.world);

    expect(await w.files.kind("/home/someone/.fake/threads")).toEqual({
      kind: "folder",
    });
    expect(await w.files.kind("/tend/homes/fake/work/threads")).toEqual({
      kind: "symlink",
      to: "/home/someone/.fake/threads",
    });
  });

  test("moves conversations the account held of its own into the primary's, never over one already there, and sets its folder aside", async () => {
    const w = fakeWorld(FAKE_START);
    w.env.set("HOME", "/home/someone");
    await w.files.writeAtomic(
      "/tend/homes/fake/work/threads/a.jsonl",
      new Uint8Array([1]),
    );
    await w.files.writeAtomic(
      "/tend/homes/fake/work/threads/b/c.jsonl",
      new Uint8Array([3]),
    );
    await w.files.writeAtomic(
      "/home/someone/.fake/threads/a.jsonl",
      new Uint8Array([2]),
    );

    await prepareHome(KIND, FAKE, work, "/tend/homes", w.world);

    expect(await w.files.read("/home/someone/.fake/threads/a.jsonl")).toEqual(
      new Uint8Array([2]),
    );
    expect(await w.files.read("/home/someone/.fake/threads/b/c.jsonl")).toEqual(
      new Uint8Array([3]),
    );
    expect(await w.files.kind("/tend/homes/fake/work/threads")).toEqual({
      kind: "symlink",
      to: "/home/someone/.fake/threads",
    });
    expect(
      await w.files.read(
        `/tend/homes/fake/work/threads.set-aside-${FAKE_START}/a.jsonl`,
      ),
    ).toEqual(new Uint8Array([1]));
  });

  test("points a conversations link that leads elsewhere back at the primary's", async () => {
    const w = fakeWorld(FAKE_START);
    w.env.set("HOME", "/home/someone");
    await w.files.createDirAll("/tend/homes/fake/work");
    await w.files.symlink("/somewhere/else", "/tend/homes/fake/work/threads");

    await prepareHome(KIND, FAKE, work, "/tend/homes", w.world);
    await prepareHome(KIND, FAKE, work, "/tend/homes", w.world);

    expect(await w.files.kind("/tend/homes/fake/work/threads")).toEqual({
      kind: "symlink",
      to: "/home/someone/.fake/threads",
    });
    expect(
      (await w.files.list("/tend/homes/fake/work")).filter((entry) =>
        entry.includes("set-aside"),
      ),
    ).toEqual([]);
  });

  test("gives the account what the primary's own file holds under each merged key, over its own of the same name, and keeps the rest of the account's file", async () => {
    const w = fakeWorld(FAKE_START);
    w.env.set("HOME", "/home/someone");
    const primary = {
      servers: { notes: { at: "primary" } },
      projects: { "/work": { servers: { db: {} } } },
      account: "primary",
    };
    await w.files.writeAtomic("/home/someone/state.json", json(primary));
    await w.files.writeAtomic(
      "/tend/homes/fake/work/state.json",
      json({
        account: "work",
        servers: { notes: { at: "work" }, mine: {} },
        projects: { "/work": { cost: 1 }, "/own": { cost: 2 } },
      }),
    );

    await prepareHome(KIND, FAKE, work, "/tend/homes", w.world);

    expect(await read(w, "/tend/homes/fake/work/state.json")).toEqual({
      account: "work",
      servers: { notes: { at: "primary" }, mine: {} },
      projects: { "/work": { servers: { db: {} } }, "/own": { cost: 2 } },
    });
    expect(await read(w, "/home/someone/state.json")).toEqual(primary);
  });

  test("reads the merged file inside a named primary home, and leaves the account's file unwritten when the primary has none", async () => {
    const w = fakeWorld(FAKE_START);
    w.env.set("HOME", "/home/someone");
    w.env.set("FAKE_HOME", "/elsewhere/fake");
    await w.files.writeAtomic(
      "/elsewhere/fake/state.json",
      json({ servers: { notes: {} } }),
    );
    await w.files.writeAtomic(
      "/home/someone/state.json",
      json({ servers: { wrong: {} } }),
    );
    const bare = fakeWorld(FAKE_START);
    bare.env.set("HOME", "/home/nobody");

    await prepareHome(KIND, FAKE, work, "/tend/homes", w.world);
    await prepareHome(KIND, FAKE, work, "/tend/homes", bare.world);

    expect(await read(w, "/tend/homes/fake/work/state.json")).toEqual({
      servers: { notes: {} },
    });
    expect(await bare.files.kind("/tend/homes/fake/work/state.json")).toEqual({
      kind: "missing",
    });
  });

  test("is refused in words when the primary's merged file does not hold a JSON object", async () => {
    const w = fakeWorld(FAKE_START);
    w.env.set("HOME", "/home/someone");
    await w.files.writeAtomic(
      "/home/someone/state.json",
      json(["not", "an", "object"]),
    );

    const prepared = await prepareHome(
      KIND,
      FAKE,
      work,
      "/tend/homes",
      w.world,
    );

    expect(prepared).toEqual({
      kind: "invalid",
      why: "/home/someone/state.json does not hold a JSON object",
    });
  });

  test("a home kind with no conversations folder and no merged file gives the primary nothing", async () => {
    const w = fakeWorld(FAKE_START);
    w.env.set("HOME", "/home/someone");

    await prepareHome(
      { ...KIND, threads: [], merged: null },
      FAKE,
      work,
      "/tend/homes",
      w.world,
    );

    expect(await w.files.kind("/home/someone/.fake")).toEqual({
      kind: "missing",
    });
    expect(await w.files.list("/tend/homes/fake/work")).toEqual([]);
  });

  test("is refused when the environment names no primary home", async () => {
    const w = fakeWorld(FAKE_START);
    w.env.set("FAKE_HOME", "relative/fake");

    const prepared = await prepareHome(
      KIND,
      FAKE,
      work,
      "/tend/homes",
      w.world,
    );

    expect(prepared.kind).toBe("missing");
  });
});
