import { describe, expect, test } from "bun:test";

import {
  actsFor,
  defineRole,
  doneAll,
  expandToJsonSchema,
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

describe("memory.keep with a caller's operation ID", () => {
  const input = {
    about: "The retry",
    words: "Keep these words.",
    paths: ["apps", "packages"],
  };
  const request = { ...input, operationId: "task:2.step-3_v1" };
  const read = (tend: Tend) =>
    tend.call("memory.recall", { about: input.about, touching: [] });
  const keptId = (answer: Answer) => {
    if (answer.kind !== "done") throw Error(whyOf(answer));
    const id = answer.done["kept"];
    if (typeof id !== "string") throw Error("Missing memory ID");
    return id;
  };

  test("simultaneous retries append once and a later retry returns the original receipt", async () => {
    const { g, lead } = await tree();
    const answers = await Promise.all(
      Array.from({ length: 8 }, () => lead.call("memory.keep", request)),
    );
    const first = answers[0]!;
    expect(first).toEqual(doneAll({ kept: keptId(first), fell: 0 }));
    for (const answer of answers) expect(answer).toEqual(first);
    g.clock.advance(1000);
    await keep(lead, "Something else", []);
    expect(
      await lead.call("memory.keep", {
        ...request,
        about: " The retry ",
        paths: [" apps ", "packages", "apps"],
      }),
    ).toEqual(first);
    expect(
      listOf(await read(lead), "inFull").map((m) => field(m, "id")),
    ).toEqual([keptId(first)]);
  });

  test("a path must stay relative after trimming before an operation can be kept", async () => {
    const { g, lead } = await tree();
    const send = (paths: string[]) =>
      lead.call("memory.keep", { ...request, paths });
    for (const path of [
      "/archive/file",
      " ",
      "src/\nfile",
      " /archive/file",
      "\t/archive/file",
    ]) {
      expect(whyOf(await send([path]))).toStartWith("invalid:");
    }
    expect(await g.keys("memory")).toEqual([]);

    const kept = await send([" src/notes.ts ", "\tdocs\t"]);
    const paths = ["src/notes.ts", "docs"];
    expect(kept.kind).toBe("done");
    expect(await send(paths)).toEqual(kept);
    expect(
      listOf(await read(lead), "inFull").map((one) => field(one, "paths")),
    ).toEqual([paths]);
  });

  test("a conflicting request cannot change the memory or steal its receipt", async () => {
    const { g, lead } = await tree();
    const first = await lead.call("memory.keep", request);
    expect(first.kind).toBe("done");
    for (const patch of [
      { about: "Another topic" },
      { words: input.words + " " },
      { paths: [...input.paths].reverse() },
    ])
      expect(
        (await lead.call("memory.keep", { ...request, ...patch })).kind,
      ).toBe("refused");
    expect(
      whyOf(await g.press(idOf(lead)).call("memory.keep", request)),
    ).toStartWith("denied:");
    expect(await lead.call("memory.keep", request)).toEqual(first);
    const all = await lead.call("memory.recall", { about: "", touching: [] });
    expect(
      listOf(all, "inFull").map((m) => [
        field(m, "id"),
        field(m, "about"),
        field(m, "words"),
        field(m, "paths"),
      ]),
    ).toEqual([[keptId(first), input.about, input.words, input.paths]]);
  });

  test("a refused store change leaves no effect or reservation for the retry", async () => {
    const { g, lead } = await tree();
    g.breakOnce({ keep: "memory" }, 0);
    expect((await lead.call("memory.keep", request)).kind).toBe("refused");
    expect(abouts(await read(lead))).toEqual([]);
    const saved = await lead.call("memory.keep", request);
    expect(saved.kind).toBe("done");
    expect(await lead.call("memory.keep", request)).toEqual(saved);
    expect(abouts(await read(lead))).toEqual([input.about]);
  });

  test("the same words are new work under another operation ID, in another garden or without an ID", async () => {
    const { lead, fern } = await tree();
    const schema = expandToJsonSchema(memory.tools.keep.input);
    expect(schema.required).toEqual(["about", "words", "paths"]);
    expect(schema.properties?.["operationId"]?.type).toBe("string");
    const answers = [
      await lead.call("memory.keep", request),
      await fern.call("memory.keep", request),
      await lead.call("memory.keep", { ...request, operationId: "another" }),
      await lead.call("memory.keep", input),
      await lead.call("memory.keep", input),
    ];
    expect(new Set(answers.map(keptId)).size).toBe(5);
    expect(await fern.call("memory.keep", request)).toEqual(answers[1]!);
    expect(abouts(await read(lead))).toHaveLength(5);
  });

  test("invalid IDs never store a memory and both length boundaries are accepted", async () => {
    const { lead } = await tree();
    for (const operationId of [
      "",
      ".start",
      "a b",
      "a/b",
      "end\n",
      "a".repeat(129),
    ])
      expect(
        whyOf(await lead.call("memory.keep", { ...input, operationId })),
      ).toStartWith("invalid:");
    expect(abouts(await read(lead))).toEqual([]);
    for (const operationId of ["0", "Z".repeat(128)])
      expect(
        (await lead.call("memory.keep", { ...input, operationId })).kind,
      ).toBe("done");
    expect(abouts(await read(lead))).toHaveLength(2);
  });

  test("a rolled-back clock cannot confirm an entry that would immediately fall out of a full garden", async () => {
    const { g, lead } = await tree();
    g.clock.advance(1000);
    for (let i = 0; i < KEPT_AT_MOST; i++) await keep(lead, "Other " + i, []);
    g.clock.stepWall(-1000);
    expect(whyOf(await lead.call("memory.keep", request))).toStartWith(
      "invalid:",
    );
    expect(abouts(await read(lead))).toEqual([]);
    g.clock.stepWall(2000);
    const saved = await lead.call("memory.keep", request);
    expect(saved).toEqual(doneAll({ kept: keptId(saved), fell: 1 }));
    expect(await lead.call("memory.keep", request)).toEqual(saved);
    expect(abouts(await read(lead))).toEqual([input.about]);
  });

  test("forgetting and eviction cannot resurrect a memory or change its eviction count on replay", async () => {
    const { lead } = await tree();
    const first = await lead.call("memory.keep", request);
    const id = keptId(first);
    for (let i = 0; i < KEPT_AT_MOST; i++) await keep(lead, "Other " + i, []);
    expect(abouts(await read(lead))).toEqual([]);
    expect(await lead.call("memory.keep", request)).toEqual(first);
    expect(abouts(await read(lead))).toEqual([]);
    const second = { ...request, operationId: "again" };
    const saved = await lead.call("memory.keep", second);
    const other = keptId(saved);
    expect(other).not.toBe(id);
    expect(saved).toEqual(doneAll({ kept: other, fell: 1 }));
    expect((await lead.call("memory.forget", { id: other })).kind).toBe("done");
    expect(await lead.call("memory.keep", second)).toEqual(saved);
    expect(abouts(await read(lead))).toEqual([]);
  });
});

describe("ordered memory.keep operations", () => {
  const payload = { about: "A review", words: "One finding", paths: ["src"] };
  const step = (n: number) => ({ ...payload, operationId: `seq/stable/${n}` });
  const all = async (tend: Tend) =>
    listOf(
      await tend.call("memory.recall", { about: "", touching: [] }),
      "inFull",
    );

  test("only the next number can advance a stream, and only its latest answer is replayable", async () => {
    const { g, lead } = await tree();
    const send = (n: number) => lead.call("memory.keep", step(n));
    expect(whyOf(await send(2))).toStartWith("invalid:");
    expect(await g.keys("memory")).toEqual([]);
    const first = await send(1);
    expect(first.kind).toBe("done");
    expect(
      await lead.call("memory.keep", {
        ...step(1),
        about: " A review ",
        paths: ["src", " src "],
      }),
    ).toEqual(first);
    expect(
      whyOf(await lead.call("memory.keep", { ...step(1), words: "Changed" })),
    ).toStartWith("invalid:");
    expect(whyOf(await send(3))).toStartWith("invalid:");
    g.breakOnce({ keep: "memory" }, 0);
    expect((await send(2)).kind).toBe("refused");
    expect(await send(1)).toEqual(first);
    const replies = await Promise.all(Array.from({ length: 8 }, () => send(2)));
    const second = replies[0]!;
    expect(second.kind).toBe("done");
    expect(second).not.toEqual(first);
    for (const reply of replies) expect(reply).toEqual(second);
    expect(whyOf(await send(1))).toStartWith("invalid:");
    expect(await send(2)).toEqual(second);
    expect(await all(lead)).toHaveLength(2);
    expect(await g.keys("memory")).toHaveLength(2);
  });

  test("forgetting and eviction leave the latest receipt and cannot reopen a retired number", async () => {
    const { g, lead } = await tree();
    for (let i = 1; i <= KEPT_AT_MOST; i++)
      expect((await lead.call("memory.keep", step(i))).kind).toBe("done");
    const current = step(KEPT_AT_MOST + 1);
    const reply = await lead.call("memory.keep", current);
    if (reply.kind !== "done") throw Error(whyOf(reply));
    expect(reply.done["fell"]).toBe(1);
    expect(await g.keys("memory")).toHaveLength(2);
    for (let i = 0; i < KEPT_AT_MOST; i++) await keep(lead, "Later " + i, []);
    expect(await lead.call("memory.keep", current)).toEqual(reply);
    const last = step(KEPT_AT_MOST + 2);
    const saved = await lead.call("memory.keep", last);
    if (saved.kind !== "done") throw Error(whyOf(saved));
    expect(
      (await lead.call("memory.forget", { id: saved.done["kept"]! })).kind,
    ).toBe("done");
    g.restart();
    expect(await lead.call("memory.keep", last)).toEqual(saved);
    expect(whyOf(await lead.call("memory.keep", current))).toStartWith(
      "invalid:",
    );
    expect(whyOf(await lead.call("memory.keep", step(1)))).toStartWith(
      "invalid:",
    );
    expect(
      abouts(
        await lead.call("memory.recall", { about: "review", touching: [] }),
      ),
    ).toEqual([]);
  });

  test("streams are independent across gardens, names and opaque IDs", async () => {
    const { lead, fern } = await tree();
    const keepFor = (who: Tend, operationId: string) =>
      who.call("memory.keep", { ...payload, operationId });
    const replies = await Promise.all([
      keepFor(lead, "stable"),
      keepFor(lead, "seq/stable/1"),
      keepFor(fern, "seq/stable/1"),
      keepFor(lead, "seq/Stable/1"),
      keepFor(lead, "seq/" + "A".repeat(64) + "/1"),
    ]);
    expect(
      new Set(replies.map((r) => (r.kind === "done" ? r.done["kept"] : null)))
        .size,
    ).toBe(5);
    expect(replies.every((r) => r.kind === "done")).toBeTrue();
    expect(await keepFor(lead, "stable")).toEqual(replies[0]!);
    expect(await all(lead)).toHaveLength(5);
  });

  test("malformed or non-canonical numbers never reserve a stream", async () => {
    const { g, lead } = await tree();
    for (const operationId of [
      "seq//1",
      "seq/.name/1",
      "seq/" + "A".repeat(65) + "/1",
      "seq/stable/1/",
      "seq/stable/0",
      "seq/stable/01",
      "seq/stable/+1",
      "seq/stable/1.0",
      "seq/stable/1e0",
      "seq/stable/1\n",
      "seq/stable/9007199254740992",
    ])
      expect(
        whyOf(await lead.call("memory.keep", { ...payload, operationId })),
      ).toStartWith("invalid:");
    expect(await g.keys("memory")).toEqual([]);
    expect((await lead.call("memory.keep", step(1))).kind).toBe("done");
  });

  test("the sequence is bound into the digest and a damaged receipt cannot be advanced", async () => {
    const { lead } = await tree();
    const key = JSON.stringify(["stream", 1, idOf(lead), "stable"]);
    const send = (n: number) => memory.tools.keep.call(lead, step(n));
    expect((await send(1)).kind).toBe("done");
    const first = await lead.store.get(key);
    expect(field(first, "sequence")).toBe(1);
    expect((await send(2)).kind).toBe("done");
    expect(field(await lead.store.get(key), "digest")).not.toEqual(
      field(first, "digest"),
    );
    const broken = { sequence: 2, digest: "broken", kept: "old", fell: 0 };
    await lead.store.put(key, broken);
    expect((await send(3)).kind).toBe("refused");
    expect(await lead.store.get(key)).toEqual(broken);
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

describe("memory optimizations preserve behavior while avoiding unnecessary work", () => {
  test("memory.snapshot skips helpers and reads every worktree, eight at once", async () => {
    const { g, lead, fern } = await tree();
    const base = getTendy(g.roster.roster(), idOf(fern))!;
    // Add a local helper with a worktree and a remote machine hosting only a helper.
    const localHelper = "t-local-helper" as TendyId;
    const farHelper = "t-far-helper" as TendyId;
    const broken = "t-broken" as TendyId;
    g.roster.put({
      ...base,
      id: localHelper,
      name: "LocalHelper",
      helping: "reviewers" as never,
      worktree: "/w/local-helper",
    });
    g.roster.put({
      ...base,
      id: farHelper,
      name: "FarHelper",
      machine: "helper-box" as never,
      helping: "reviewers" as never,
      worktree: "/w/far-helper",
    });
    g.roster.put({
      ...base,
      id: broken,
      name: "Broken",
      worktree: "/w/broken",
    });
    for (let i = 0; i < 60; i += 1) {
      const id = `t-worker-${i}` as TendyId;
      const wt = `/w/worker-${i}`;
      g.roster.put({
        ...base,
        id,
        name: `Worker-${i}`,
        worktree: wt,
      });
    }

    const active = new Map<string, number>();
    let peakWorktrees = 0;
    const answers: (() => void)[] = [];
    const gitCallsByWorktree = new Map<string, string[]>();
    const countingTend: Tend = {
      ...lead,
      world: {
        ...lead.world,
        processes: {
          ...lead.world.processes,
          run: async (cmd) => {
            const wt = cmd.cwd;
            const sub = cmd.args[2] ?? "";
            const list = gitCallsByWorktree.get(wt) ?? [];
            list.push(sub);
            gitCallsByWorktree.set(wt, list);
            active.set(wt, (active.get(wt) ?? 0) + 1);
            peakWorktrees = Math.max(peakWorktrees, active.size);
            await new Promise<void>((resolve) => answers.push(resolve));
            const left = active.get(wt)! - 1;
            if (left === 0) active.delete(wt);
            else active.set(wt, left);
            if (wt === "/w/broken")
              return {
                exit: { kind: "code", code: 128 },
                stdout: new Uint8Array(),
                stderr: bytes("fatal: not a git repository"),
              };
            if (sub === "rev-parse")
              return {
                exit: { kind: "code", code: 0 },
                stdout: bytes(`branch-${wt}\n`),
                stderr: new Uint8Array(),
              };
            if (sub === "remote")
              return {
                exit: { kind: "code", code: 0 },
                stdout: bytes("https://github.com/o/r.git\n"),
                stderr: new Uint8Array(),
              };
            if (sub === "for-each-ref")
              return {
                exit: { kind: "code", code: 0 },
                stdout: bytes("refs/remotes/origin-head\n"),
                stderr: new Uint8Array(),
              };
            return {
              exit: { kind: "code", code: 0 },
              stdout: bytes(""),
              stderr: new Uint8Array(),
            };
          },
        },
      },
    };

    let over = false;
    const reading = memory.tools.snapshot
      .call(countingTend, {})
      .finally(() => (over = true));
    await Bun.sleep(0);
    const atFirst = active.size;
    while (!over) {
      for (const answer of answers.splice(0)) answer();
      await Bun.sleep(0);
    }
    const read = await reading;
    expect(read.kind).toBe("done");
    // Helpers never spawn git locally or trigger remote readHere calls.
    expect(gitCallsByWorktree.has("/w/local-helper")).toBe(false);
    expect(g.record().ranOn).toEqual([]);
    expect([atFirst, peakWorktrees]).toEqual([8, 8]);
    // Every worktree was read.
    const names = listOf(read, "tendies").map((one) => field(one, "name"));
    expect(names).toContain("Broken");
    expect(names).not.toContain("LocalHelper");
    expect(names).not.toContain("FarHelper");
    for (let i = 0; i < 60; i += 1) expect(names).toContain(`Worker-${i}`);
  });

  test("a snapshot that is stopped while it reads several worktrees fails once, and leaves nothing behind", async () => {
    const { g, lead, fern } = await tree();
    const base = getTendy(g.roster.roster(), idOf(fern))!;
    for (let i = 0; i < 20; i += 1)
      g.roster.put({
        ...base,
        id: `t-worker-${i}` as TendyId,
        name: `Worker-${i}`,
        worktree: `/w/worker-${i}`,
      });
    const stops = new AbortController();
    const unhandled: unknown[] = [];
    const heard = (reason: unknown): number => unhandled.push(reason);
    process.on("unhandledRejection", heard);
    try {
      const reading = memory.tools.snapshot
        .call(
          {
            ...lead,
            signal: stops.signal,
            world: {
              ...lead.world,
              processes: {
                ...lead.world.processes,
                run: () =>
                  new Promise((_, reject) =>
                    stops.signal.addEventListener("abort", () =>
                      reject(new Error("stopped")),
                    ),
                  ),
              },
            },
          },
          {},
        )
        .then(
          () => "answered",
          (error: Error) => error.message,
        );
      await Bun.sleep(0);
      stops.abort();
      expect(await reading).toBe("stopped");
      await Bun.sleep(5);
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", heard);
    }
  });

  test("memory.forget fast path checks own garden without listing keys or reading rose marks", async () => {
    const { g, fern, sage } = await tree();
    const backed = new Map<string, Json>();
    for (let i = 0; i < 30; i += 1)
      backed.set(`rose t-unused-${i}`, { into: idOf(fern) });
    const fernMem: Json = {
      memories: [
        {
          id: "m-fern",
          garden: idOf(fern),
          keeper: "Fern",
          about: "fern note",
          words: "details",
          paths: [],
          at: 1000,
        },
      ],
    };
    const sageMem: Json = {
      memories: [
        {
          id: "m-sage",
          garden: idOf(sage),
          keeper: "Sage",
          about: "sage note",
          words: "details",
          paths: [],
          at: 2000,
        },
      ],
    };
    backed.set(`garden ${idOf(fern)}`, fernMem);
    backed.set(`garden ${idOf(sage)}`, sageMem);

    let keysCalls = 0;
    const readKeys: string[] = [];
    const trackedStore: Tend["store"] = {
      get: async (key) => {
        readKeys.push(key);
        return backed.get(key) ?? null;
      },
      keys: async () => {
        keysCalls += 1;
        return [...backed.keys()];
      },
      put: async (key, value) => {
        backed.set(key, value);
        return { kind: "written" };
      },
      remove: async (key) => {
        backed.delete(key);
        return { kind: "written" };
      },
      update: async (key, change) => {
        const next = change(backed.get(key) ?? null);
        if (next === null) backed.delete(key);
        else backed.set(key, next);
        return { kind: "written" };
      },
      transact: async (change) => {
        const updates = change({
          get: (key) => backed.get(key) ?? null,
          keys: () => [...backed.keys()],
        });
        for (const [k, v] of updates) {
          if (v === null) backed.delete(k);
          else backed.set(k, v);
        }
        return { kind: "written" };
      },
    };

    const fernTend: Tend = { ...fern, store: trackedStore };
    // Forgetting own memory never lists keys and never touches rose marks.
    const own = await memory.tools.forget.call(fernTend, { id: "m-fern" });
    expect([
      own.kind,
      keysCalls,
      readKeys.filter((k) => k.startsWith("rose ")),
    ]).toEqual(["done", 0, []]);

    // Attempting to forget another Tendy's memory still refuses with denied and never reads rose marks.
    readKeys.length = 0;
    const denied = await memory.tools.forget.call(fernTend, { id: "m-sage" });
    expect([
      whyOf(denied),
      readKeys.filter((k) => k.startsWith("rose ")),
    ]).toEqual([
      "denied: a memory is forgotten by the Tendy that kept it, or by the person: nothing was forgotten",
      [],
    ]);

    // Person forgets sage's memory cleanly without reading rose marks.
    readKeys.length = 0;
    const personTend: Tend = { ...g.press(idOf(fern)), store: trackedStore };
    const byPerson = await memory.tools.forget.call(personTend, {
      id: "m-sage",
    });
    expect([
      byPerson.kind,
      readKeys.filter((k) => k.startsWith("rose ")),
      backed.has(`garden ${idOf(sage)}`),
    ]).toEqual(["done", [], false]);
  });

  test("memory.recall and memory.near read rose marks on demand and handle cyclic rose marks", async () => {
    const { lead } = await tree();
    const backed = new Map<string, Json>();
    // 40 unrelated ended gardens with no memories.
    for (let i = 0; i < 40; i += 1)
      backed.set(`rose t-empty-${i}`, { into: idOf(lead) });
    // 2-hop chain with a memory: t-hop1 -> t-hop2 -> lead.
    backed.set("rose t-hop1", { into: "t-hop2" });
    backed.set("rose t-hop2", { into: idOf(lead) });
    backed.set("garden t-hop1", {
      memories: [
        {
          id: "m-hop",
          garden: "t-hop1",
          keeper: "Hop1",
          about: "hop memory",
          words: "found through chain",
          paths: ["apps/relay/socket.ts"],
          at: 1000,
        },
      ],
    });
    // Cyclic rose chain with a memory: t-cyc-a -> t-cyc-b -> t-cyc-a.
    backed.set("rose t-cyc-a", { into: "t-cyc-b" });
    backed.set("rose t-cyc-b", { into: "t-cyc-a" });
    backed.set("garden t-cyc-a", {
      memories: [
        {
          id: "m-cyc",
          garden: "t-cyc-a",
          keeper: "Cycle",
          about: "cyclic memory",
          words: "should not appear",
          paths: ["apps/relay/socket.ts"],
          at: 2000,
        },
      ],
    });

    const roseReads: string[] = [];
    const trackedStore: Tend["store"] = {
      get: async (key) => {
        if (key.startsWith("rose ")) roseReads.push(key);
        return backed.get(key) ?? null;
      },
      keys: async () => [...backed.keys()],
      put: async () => ({ kind: "written" }),
      remove: async () => ({ kind: "written" }),
      update: async () => ({ kind: "written" }),
      transact: async () => ({ kind: "written" }),
    };

    const leadTend: Tend = { ...lead, store: trackedStore };
    // Unmatched filter reads zero rose keys.
    const empty = await memory.tools.recall.call(leadTend, {
      about: "",
      touching: ["apps/nonexistent"],
    });
    expect([abouts(empty), roseReads]).toEqual([[], []]);

    // Matching recall reads only the 4 rose keys along the matching chains, never the 40 unrelated ones, and drops cyclic memories.
    const found = await memory.tools.recall.call(leadTend, {
      about: "",
      touching: ["apps/relay"],
    });
    expect(abouts(found)).toEqual(["hop memory"]);
    expect(roseReads.sort()).toEqual([
      "rose t-cyc-a",
      "rose t-cyc-b",
      "rose t-hop1",
      "rose t-hop2",
    ]);

    // memory.near also skips the 40 unrelated rose keys.
    roseReads.length = 0;
    const nearRead = memory.publishes.find((p) => p.name === "near")!.read;
    const board = (await nearRead(leadTend, {})) as {
      readonly items: readonly { readonly title: string }[];
    };
    expect(board.items.map((one) => one.title)).toEqual(["hop memory"]);
    expect(roseReads.sort()).toEqual([
      "rose t-cyc-a",
      "rose t-cyc-b",
      "rose t-hop1",
      "rose t-hop2",
    ]);
  });
});
