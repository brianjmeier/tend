import { describe, expect, test } from "bun:test";

import {
  actsFor,
  defineRole,
  getTendy,
  type Answer,
  type Json,
  type Tend,
  type TendyId,
} from "tend";
import { garden, type Garden } from "tend/testing";

import { startedBy } from "../../packages/protocol/src/index";
import type { Script } from "../../packages/world/src/fake";

import memory, {
  ABOUT_AT_MOST,
  IN_FULL,
  KEPT_AT_MOST,
  LISTED_AT_MOST,
} from "./index";

const role = (id: string) =>
  defineRole({
    id,
    tools: [],
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board: "memory.near",
    helpers: [],
    carries: [],
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

const bytes = (said: string): Uint8Array => new TextEncoder().encode(said);

const ends = (stdout: string): Script => ({
  kind: "ends",
  output: {
    exit: { kind: "code", code: 0 },
    stdout: bytes(stdout),
    stderr: new Uint8Array(),
  },
});

const fails = (code: number, stderr: string): Script => ({
  kind: "ends",
  output: {
    exit: { kind: "code", code },
    stdout: new Uint8Array(),
    stderr: bytes(stderr),
  },
});

const planted = () =>
  garden({ toolkits: [memory], roles: [role("lead"), role("builder")] });

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("worn by a Tendy");
  return tend.caller.who.tendy;
};

const whyOf = (answer: Answer): string =>
  answer.kind === "refused"
    ? `${answer.refusal.kind.kind}: ${answer.refusal.why}`
    : answer.kind;

const field = (value: Json, name: string): Json =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? ((value as { readonly [key: string]: Json })[name] ?? null)
    : null;

const listOf = (answer: Answer, name: string): readonly Json[] => {
  if (answer.kind !== "done") throw new Error(whyOf(answer));
  const found = answer.done[name];
  return Array.isArray(found) ? found : [];
};

const inside = async (g: Garden, parent: Tend, name: string): Promise<Tend> => {
  const started = await parent.start({
    role: "builder",
    parent: actsFor(parent.caller),
    name,
    brief: `work as ${name}`,
    machine: null,
    route: null,
    works: { kind: "garden" },
    once: null,
    reads: { kind: "tip" },
    tells: "nobody",
    reach: "all",
  });
  const id = startedBy(started);
  if (id === null) throw new Error(whyOf(started));
  return g.tendOf(id);
};

// Home ─ lead ─┬─ fern ── moss
//              └─ sage
const tree = async () => {
  const g = planted();
  const lead = g.wear("lead");
  const fern = await inside(g, lead, "Fern");
  const sage = await inside(g, lead, "Sage");
  const moss = await inside(g, fern, "Moss");
  return { g, lead, fern, sage, moss };
};

const keep = (
  tend: Tend,
  about: string,
  paths: readonly string[],
): Promise<Answer> =>
  tend.call("memory.keep", {
    about,
    words: `${about}, in full`,
    paths: [...paths],
  });

const abouts = (answer: Answer): readonly Json[] =>
  listOf(answer, "inFull").map((one) => field(one, "about"));

describe("memory, a toolkit every role holds", () => {
  test("a role that picks none of its tools holds the four a Tendy calls", () => {
    const g = planted();
    const lead = g.wear("lead");
    expect(
      g
        .holds(getTendy(g.roster.roster(), idOf(lead))!)
        .tools.map((one) => String(one.call)),
    ).toEqual([
      "memory.keep",
      "memory.recall",
      "memory.snapshot",
      "memory.forget",
    ]);
  });
});

describe("memory.recall reads every garden, nearest the reader's first", () => {
  test("each Tendy reads its own garden first, then one step away, then farther, and the newest first within a step", async () => {
    const { g, lead, fern, sage, moss } = await tree();
    await keep(lead, "lead: the release waits for the relay", []);
    g.clock.advance(1000);
    await keep(fern, "fern: retries back off", []);
    g.clock.advance(1000);
    await keep(sage, "sage: the page caches", []);
    g.clock.advance(1000);
    await keep(moss, "moss: the socket closes twice", []);
    g.clock.advance(1000);
    await keep(fern, "fern: newer", []);
    expect(
      abouts(await fern.call("memory.recall", { about: "", touching: [] })),
    ).toEqual([
      "fern: newer",
      "fern: retries back off",
      "moss: the socket closes twice",
      "lead: the release waits for the relay",
      "sage: the page caches",
    ]);
    expect(
      abouts(await moss.call("memory.recall", { about: "", touching: [] })),
    ).toEqual([
      "moss: the socket closes twice",
      "fern: newer",
      "fern: retries back off",
      "lead: the release waits for the relay",
      "sage: the page caches",
    ]);
    expect(
      listOf(
        await sage.call("memory.recall", { about: "", touching: [] }),
        "inFull",
      ).map((one) => [field(one, "about"), field(one, "distance")]),
    ).toEqual([
      ["sage: the page caches", 0],
      ["lead: the release waits for the relay", 1],
      ["fern: newer", 2],
      ["fern: retries back off", 2],
      ["moss: the socket closes twice", 3],
    ]);
  });

  test("about keeps the memories that say every word of it, and touching those about a path, the folder around it or a path inside it", async () => {
    const { lead, fern } = await tree();
    await keep(fern, "Retries back off", ["apps/daemon/src/link"]);
    await keep(fern, "The page caches its fonts", [
      "apps/app/src/kit/fonts.ts",
    ]);
    await keep(lead, "Release notes are written by hand", []);
    expect(
      abouts(
        await lead.call("memory.recall", { about: "retries", touching: [] }),
      ),
    ).toEqual(["Retries back off"]);
    expect(
      abouts(
        await lead.call("memory.recall", { about: "page fonts", touching: [] }),
      ),
    ).toEqual(["The page caches its fonts"]);
    expect(
      abouts(
        await lead.call("memory.recall", {
          about: "",
          touching: ["apps/daemon/src/link/index.ts"],
        }),
      ),
    ).toEqual(["Retries back off"]);
    expect(
      abouts(
        await lead.call("memory.recall", { about: "", touching: ["apps/app"] }),
      ),
    ).toEqual(["The page caches its fonts"]);
    expect(
      abouts(
        await lead.call("memory.recall", {
          about: "",
          touching: ["apps/daemon/src/linker.ts"],
        }),
      ),
    ).toEqual([]);
  });

  test(`the nearest ${IN_FULL} come whole, the next ${LISTED_AT_MOST} as their about line, and beyond counts the rest`, async () => {
    const { g, lead } = await tree();
    for (const at of Array.from(
      { length: IN_FULL + LISTED_AT_MOST + 3 },
      (_, one) => one,
    )) {
      g.clock.advance(1000);
      await keep(lead, `memory ${at}`, []);
    }
    const read = await lead.call("memory.recall", { about: "", touching: [] });
    expect([
      listOf(read, "inFull").length,
      listOf(read, "listed").length,
      read.kind === "done" ? read.done["beyond"] : null,
    ]).toEqual([IN_FULL, LISTED_AT_MOST, 3]);
    expect(Object.keys(listOf(read, "listed")[0] as object)).toEqual([
      "id",
      "garden",
      "distance",
      "at",
      "about",
    ]);
  });
});

describe("memory.keep", () => {
  test("keeps in the keeper's own garden, and a garden keeps its newest few", async () => {
    const { g, lead } = await tree();
    const kept: Answer[] = [];
    for (const at of Array.from(
      { length: KEPT_AT_MOST + 1 },
      (_, one) => one,
    )) {
      g.clock.advance(1000);
      kept.push(await keep(lead, `entry-${at}`, []));
    }
    expect(
      kept.map((one) => (one.kind === "done" ? one.done["fell"] : whyOf(one))),
    ).toEqual([...Array.from({ length: KEPT_AT_MOST }, () => 0), 1]);
    const read = await lead.call("memory.recall", { about: "", touching: [] });
    expect(
      listOf(read, "inFull").length +
        listOf(read, "listed").length +
        (read.kind === "done" ? Number(read.done["beyond"]) : 0),
    ).toBe(KEPT_AT_MOST);
    expect([
      abouts(
        await lead.call("memory.recall", { about: "entry-0", touching: [] }),
      ),
      abouts(
        await lead.call("memory.recall", { about: "entry-1", touching: [] }),
      ).length,
    ]).toEqual([[], 12]);
  });

  test("is refused in words for the person, an about that is no line, and a path outside the repository, and nothing is kept", async () => {
    const { g, lead } = await tree();
    expect(
      whyOf(
        await g
          .press(idOf(lead))
          .call("memory.keep", { about: "x", words: "", paths: [] }),
      ),
    ).toBe(
      "denied: a memory is kept by a Tendy, in its own garden: the person, a supervisor and a toolkit's own hand keep none",
    );
    expect(whyOf(await keep(lead, "", []))).toStartWith(
      "invalid: about is what the memory is about",
    );
    expect(
      whyOf(await keep(lead, "a".repeat(ABOUT_AT_MOST + 1), [])),
    ).toStartWith("invalid: about is what the memory is about");
    expect(whyOf(await keep(lead, "two\nlines", []))).toStartWith(
      "invalid: about is what the memory is about",
    );
    expect(whyOf(await keep(lead, "abs", ["/etc/passwd"]))).toBe(
      'invalid: each path is a path in the repository, relative to its root, 1 to 200 characters on one line, and "/etc/passwd" is not one: nothing was kept',
    );
    expect(
      abouts(await lead.call("memory.recall", { about: "", touching: [] })),
    ).toEqual([]);
  });
});

describe("memory.forget", () => {
  test("forgets a memory its keeper or the person names, and refuses another Tendy", async () => {
    const { g, lead, fern } = await tree();
    const first = await keep(fern, "first", []);
    const second = await keep(fern, "second", []);
    const idIn = (answer: Answer): string =>
      answer.kind === "done" ? String(answer.done["kept"]) : whyOf(answer);
    expect(whyOf(await lead.call("memory.forget", { id: idIn(first) }))).toBe(
      "denied: a memory is forgotten by the Tendy that kept it, or by the person: nothing was forgotten",
    );
    expect((await fern.call("memory.forget", { id: idIn(first) })).kind).toBe(
      "done",
    );
    expect(
      (await g.press(idOf(lead)).call("memory.forget", { id: idIn(second) }))
        .kind,
    ).toBe("done");
    expect(
      abouts(await fern.call("memory.recall", { about: "", touching: [] })),
    ).toEqual([]);
    expect(
      whyOf(await fern.call("memory.forget", { id: idIn(first) })),
    ).toStartWith("unknown: no memory");
  });
});

describe("what a garden knew outlives it", () => {
  test("when a Tendy ends, its garden's memories rise into the garden it stood in, nearer the gardens beside it", async () => {
    const { g, lead, fern, sage, moss } = await tree();
    await keep(moss, "moss: the socket closes twice", ["apps/relay"]);
    expect(
      listOf(
        await sage.call("memory.recall", { about: "", touching: [] }),
        "inFull",
      ).map((one) => field(one, "distance")),
    ).toEqual([3]);
    await fern.end(idOf(moss), "done");
    await g.settle();
    expect(
      listOf(
        await sage.call("memory.recall", { about: "", touching: [] }),
        "inFull",
      ).map((one) => [
        field(one, "about"),
        field(one, "garden"),
        field(one, "distance"),
      ]),
    ).toEqual([["moss: the socket closes twice", "Fern", 2]]);
    await lead.end(idOf(fern), "done");
    await g.settle();
    expect(
      listOf(
        await sage.call("memory.recall", { about: "", touching: [] }),
        "inFull",
      ).map((one) => [
        field(one, "garden"),
        field(one, "distance"),
        field(one, "by"),
      ]),
    ).toEqual([[getTendy(g.roster.roster(), idOf(lead))!.name, 1, "Moss"]]);
  });
});

describe("byGarden", () => {
  test("counts every memory that matches by the garden it is read as, nearest first, past the budget", async () => {
    const { g, lead, fern, moss } = await tree();
    await Promise.all(
      Array.from({ length: IN_FULL + LISTED_AT_MOST + 3 }, (_, at) =>
        keep(moss, `entry-${at}`, ["apps/relay"]),
      ),
    );
    await keep(fern, "fern's", ["apps/relay/socket.ts"]);
    await keep(lead, "lead's", ["apps/relay"]);
    await keep(lead, "elsewhere", ["apps/app"]);
    const read = await fern.call("memory.recall", {
      about: "",
      touching: ["apps/relay"],
    });
    const leadName = getTendy(g.roster.roster(), idOf(lead))!.name;
    expect(listOf(read, "byGarden")).toEqual(
      [
        { garden: idOf(fern), name: "Fern", distance: 0, count: 1 },
        { garden: idOf(lead), name: leadName, distance: 1, count: 1 },
        {
          garden: idOf(moss),
          name: "Moss",
          distance: 1,
          count: IN_FULL + LISTED_AT_MOST + 3,
        },
      ].sort(
        (one, other) =>
          one.distance - other.distance || one.name.localeCompare(other.name),
      ),
    );
  });
});

describe("gardens that end together", () => {
  test("lose nothing: each garden's memories are read as the nearest garden still on the roster", async () => {
    const { g, lead, fern, sage, moss } = await tree();
    await keep(moss, "moss's", []);
    await keep(fern, "fern's", []);
    await Promise.all([
      fern.end(idOf(moss), "done"),
      lead.end(idOf(fern), "done"),
    ]);
    await g.settle();
    const leadName = getTendy(g.roster.roster(), idOf(lead))!.name;
    const read = await sage.call("memory.recall", { about: "", touching: [] });
    expect(
      listOf(read, "inFull")
        .map((one) => [
          field(one, "about"),
          field(one, "garden"),
          field(one, "distance"),
        ])
        .sort(),
    ).toEqual([
      ["fern's", leadName, 1],
      ["moss's", leadName, 1],
    ]);
  });
});

describe("memory.snapshot: who works on what, read from each worktree now", () => {
  test("names each Tendy nearest first with its branch and the paths it changed; one with no worktree works in none, and a worktree git cannot read is unread in its words", async () => {
    const { g, lead, fern, sage } = await tree();
    g.roster.put({
      ...getTendy(g.roster.roster(), idOf(fern))!,
      worktree: "/w/fern",
    });
    g.roster.put({
      ...getTendy(g.roster.roster(), idOf(sage))!,
      worktree: "/w/sage",
    });
    g.world.processes.scriptArgs(
      "git",
      ["-C", "/w/fern", "rev-parse"],
      ends("fern/retries\n"),
    );
    g.world.processes.scriptArgs(
      "git",
      ["-C", "/w/fern", "remote"],
      ends("https://github.com/o/r.git\n"),
    );
    g.world.processes.scriptArgs(
      "git",
      ["-C", "/w/fern", "for-each-ref"],
      ends("refs/remotes/origin-head\n"),
    );
    g.world.processes.scriptArgs(
      "git",
      [
        "-C",
        "/w/fern",
        "diff",
        "--name-only",
        "--merge-base",
        "refs/remotes/origin-head",
      ],
      ends("apps/daemon/src/link/index.ts\napps/daemon/src/link/retry.ts\n"),
    );
    g.world.processes.scriptArgs(
      "git",
      ["-C", "/w/fern", "ls-files"],
      ends("apps/daemon/src/link/backoff.ts\napps/daemon/src/link/retry.ts\n"),
    );
    g.world.processes.scriptArgs(
      "git",
      ["-C", "/w/sage"],
      fails(128, "fatal: not a git repository"),
    );
    const read = await fern.call("memory.snapshot", {});
    const rows = listOf(read, "tendies").map((one) => [
      field(one, "name"),
      field(one, "distance"),
      field(field(one, "work"), "kind"),
      field(field(one, "work"), "branch"),
      field(field(one, "work"), "paths"),
      field(field(one, "work"), "why"),
    ]);
    expect(rows).toEqual([
      [
        "Fern",
        0,
        "worktree",
        "fern/retries",
        [
          "apps/daemon/src/link/index.ts",
          "apps/daemon/src/link/retry.ts",
          "apps/daemon/src/link/backoff.ts",
        ],
        null,
      ],
      ["Moss", 1, "none", null, null, null],
      [
        getTendy(g.roster.roster(), idOf(lead))!.name,
        1,
        "none",
        null,
        null,
        null,
      ],
      [
        "Sage",
        2,
        "unread",
        null,
        null,
        "git rev-parse in /w/sage failed: fatal: not a git repository",
      ],
      [getTendy(g.roster.roster(), g.home)!.name, 2, "none", null, null, null],
    ]);
  });
});

describe("memory.snapshot in a clone that names no default branch", () => {
  test("says so, rather than passing on what git could not parse", async () => {
    const { g, fern } = await tree();
    g.roster.put({
      ...getTendy(g.roster.roster(), idOf(fern))!,
      worktree: "/w/fern",
    });
    g.world.processes.scriptArgs("git", ["-C", "/w/fern"], ends(""));
    const read = await fern.call("memory.snapshot", {});
    const mine = listOf(read, "tendies").find(
      (one) => field(one, "distance") === 0,
    )!;
    expect(field(mine, "work")).toEqual({
      kind: "unread",
      why: "the clone behind /w/fern names no default branch of origin, so what changed there cannot be told",
    });
  });
});

describe("a machine the roster names besides this one", () => {
  const away = async () => {
    const planting = await tree();
    planting.g.roster.put({
      ...getTendy(planting.g.roster.roster(), idOf(planting.sage))!,
      machine: "devbox" as never,
    });
    return planting;
  };

  test("is asked for its memories by memory.readHere, in Tend's hand, at the time of the read", async () => {
    const { g, lead } = await away();
    await lead.call("memory.recall", { about: "", touching: [] });
    expect(
      g
        .record()
        .ranOn.map((one) => [one.machine, one.call, field(one.input, "part")]),
    ).toEqual([["devbox", "memory.readHere", "memories"]]);
  });

  test("that does not answer is listed as unread, in its words, and what this machine keeps is still read", async () => {
    const { g, lead } = await away();
    await keep(lead, "kept here", []);
    g.breakOnce("onMachine", 0);
    const read = await lead.call("memory.recall", { about: "", touching: [] });
    expect([abouts(read), listOf(read, "unread")]).toEqual([
      ["kept here"],
      [
        {
          machine: "devbox",
          why: "devbox did not answer: the fake garden broke this once, as it was told to",
        },
      ],
    ]);
  });

  test("is still asked after the last of its Tendies ends, and what they kept is read as the garden they stood in", async () => {
    const { g, lead, sage } = await away();
    await keep(sage, "kept on devbox", []);
    await lead.call("memory.recall", { about: "", touching: [] });
    await lead.end(idOf(sage), "done");
    await g.settle();
    const before = g.record().ranOn.length;
    const read = await lead.call("memory.recall", { about: "", touching: [] });
    expect(
      g
        .record()
        .ranOn.slice(before)
        .map((one) => one.machine),
    ).toEqual(["devbox"]);
    expect(
      listOf(read, "inFull").map((one) => [
        field(one, "about"),
        field(one, "garden"),
        field(one, "distance"),
        field(one, "by"),
      ]),
    ).toEqual([
      [
        "kept on devbox",
        getTendy(g.roster.roster(), idOf(lead))!.name,
        0,
        "Sage",
      ],
    ]);
  });

  test("is no longer asked once it is off the roster and answers that it keeps nothing", async () => {
    const { g, lead, sage } = await away();
    await lead.call("memory.recall", { about: "", touching: [] });
    g.roster.remove(idOf(sage));
    await lead.call("memory.recall", { about: "", touching: [] });
    await lead.call("memory.recall", { about: "", touching: [] });
    expect(g.record().ranOn.map((one) => one.machine)).toEqual([
      "devbox",
      "devbox",
    ]);
  });

  test("memory.readHere is refused to a Tendy, which reads with memory.recall", async () => {
    const { lead } = await tree();
    expect(
      whyOf(
        await lead.call("memory.readHere", { part: "memories", tendies: [] }),
      ),
    ).toBe(
      "denied: memory.readHere is called only from toolkits' own code, never directly",
    );
  });

  test("is asked what its own Tendies work on, which its git reads there", async () => {
    const { g, lead, sage } = await away();
    g.roster.put({
      ...getTendy(g.roster.roster(), idOf(sage))!,
      worktree: "/w/sage",
    });
    g.world.processes.scriptArgs(
      "git",
      ["-C", "/w/sage", "rev-parse"],
      ends("sage/cache\n"),
    );
    g.world.processes.scriptArgs(
      "git",
      ["-C", "/w/sage", "remote"],
      ends("https://github.com/o/r.git\n"),
    );
    g.world.processes.scriptArgs(
      "git",
      ["-C", "/w/sage", "for-each-ref"],
      ends("refs/remotes/origin/HEAD\n"),
    );
    g.world.processes.scriptArgs(
      "git",
      ["-C", "/w/sage", "diff"],
      ends("apps/app/src/kit/fonts.ts\n"),
    );
    g.world.processes.scriptArgs(
      "git",
      ["-C", "/w/sage", "ls-files"],
      ends(""),
    );
    const read = await lead.call("memory.snapshot", {});
    expect(
      g
        .record()
        .ranOn.map((one) => [
          one.machine,
          one.call,
          field(one.input, "part"),
          field(one.input, "tendies"),
        ]),
    ).toEqual([["devbox", "memory.readHere", "snapshot", [idOf(sage)]]]);
    expect(
      listOf(read, "tendies")
        .filter((one) => field(one, "name") === "Sage")
        .map((one) => [
          field(one, "machine"),
          field(field(one, "work"), "branch"),
          field(field(one, "work"), "paths"),
        ]),
    ).toEqual([["devbox", "sage/cache", ["apps/app/src/kit/fonts.ts"]]]);
  });
});

describe("the board's list, memory.near", () => {
  test("shows the memories nearest the garden whose board shows it, grouped by how far each is", async () => {
    const { g, lead, fern } = await tree();
    await keep(fern, "fern's", []);
    await keep(lead, "lead's", []);
    await g.advance(60_000);
    const read = g.reading(idOf(fern), "memory.near", {});
    const value =
      read !== null && read.kind === "read"
        ? (read.value as {
            readonly groups: readonly { readonly name: string }[];
            readonly items: readonly {
              readonly title: string;
              readonly group: string;
            }[];
          })
        : null;
    expect([
      value?.groups.map((one) => one.name),
      value?.items.map((one) => [one.title, one.group]),
    ]).toEqual([
      ["Here", "One step away"],
      [
        ["fern's", "Here"],
        ["lead's", "One step away"],
      ],
    ]);
  });
});
