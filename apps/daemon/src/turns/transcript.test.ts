import { describe, expect, test } from "bun:test";

import { FileError, type Files } from "../../../../packages/world/src/index";
import {
  FAKE_START,
  manualClock,
  memFiles,
} from "../../../../packages/world/src/fake";
import {
  SEGMENT_BYTES,
  type Cut,
  type Edits,
  type FileEdit,
  type TurnEdge,
} from "../../../../packages/protocol/src/index";
import { KEPT_BYTES, WHOLE_BYTES, kept, keptEdits } from "./caps";
import {
  lastEdge,
  PAGE,
  rowLine,
  transcript,
  type Kept,
  type Transcript,
  type TurnRow,
  WHOLES_BYTES,
} from "./transcript";

const PATH = "/tend/turns/t-builder/rows.ndjson";
const AT = new Date(FAKE_START).toISOString();
const WHOLE = { kind: "whole" } as const;

const counted = (files: Files) => {
  const reads: { readonly path: string; readonly bytes: number }[] = [];
  const counting: Files = {
    ...files,
    read: async (path) => {
      const bytes = await files.read(path);
      reads.push({ path, bytes: bytes.length });
      return bytes;
    },
    readRange: async (path, offset, length) => {
      const bytes = await files.readRange(path, offset, length);
      reads.push({ path, bytes: bytes.length });
      return bytes;
    },
  };
  return { files: counting, reads };
};

const seeded = async (count: number) => {
  const files = memFiles();
  const lines = Array.from({ length: count }, (_, n) =>
    rowLine(AT, { kind: "agent", words: `row ${n}`, ended: WHOLE }),
  ).join("");
  await files.writePrivate(PATH, new TextEncoder().encode(lines));
  return files;
};

describe("a transcript", () => {
  test("pages 5,000 rows newest first, reading the file once and handing back the same rows on a second read", async () => {
    const { files, reads } = counted(await seeded(5000));
    const kept = transcript(files, manualClock(FAKE_START), PATH, WHOLES_BYTES);
    const newest = await kept.page(null);
    expect(newest.rows.map((row) => row.n)).toEqual(
      Array.from({ length: PAGE }, (_, at) => 5000 - PAGE + at),
    );
    expect(newest.newer).toBeNull();
    if (newest.older === null)
      throw new Error("the newest page names no older one");
    const older = await kept.page(newest.older);
    expect(older.rows.map((row) => row.n)).toEqual(
      Array.from({ length: PAGE }, (_, at) => 5000 - 2 * PAGE + at),
    );
    expect(older.newer).toEqual({ kind: "after", row: 5000 - PAGE - 1 });
    if (older.newer === null)
      throw new Error("an older page names no newer one");
    const again = await kept.page(older.newer);
    expect(again.rows.every((row, at) => row === newest.rows[at])).toBe(true);
    expect(reads.length).toBe(1);
  });

  test("answer replay reads only answers and marks, including those no longer standing", async () => {
    const files = await seeded(100);
    const clock = manualClock(FAKE_START);
    const kept = transcript(files, clock, PATH, WHOLES_BYTES);
    await files.appendPrivate(PATH, new TextEncoder().encode("broken\n"));
    expect(await kept.answersAndMarks()).toEqual([]);
    // An unrelated damaged row is first decoded on demand. Its fallback
    // timestamp stays fixed across subsequent reads, including after release.
    clock.advance(1000);
    const damaged = (await kept.every())[100];
    expect(damaged?.at).toBe(new Date(FAKE_START + 1000).toISOString());
    clock.advance(1000);
    const marks = await kept.append([
      { kind: "startedOver" },
      { kind: "wentBack", before: 0 },
    ]);
    expect(await kept.answersAndMarks()).toEqual(marks);
    kept.release();
    expect(await kept.answersAndMarks()).toEqual(marks);
    expect((await kept.every())[100]).toEqual(damaged);
    kept.release();
    await files.writePrivate(
      PATH,
      new TextEncoder().encode(rowLine(AT, { kind: "answer", picks: [] })),
    );
    expect(await kept.answersAndMarks()).toEqual([
      { n: 0, at: AT, row: { kind: "answer", picks: [] } },
    ]);
  });

  test("the oldest page says so", async () => {
    const kept = transcript(
      await seeded(PAGE + 3),
      manualClock(FAKE_START),
      PATH,
      WHOLES_BYTES,
    );
    expect((await kept.page({ kind: "before", row: 3 })).older).toBeNull();
    expect(
      (await kept.page({ kind: "before", row: 3 })).rows.map((row) => row.n),
    ).toEqual([0, 1, 2]);
  });

  test("rows appended show on the next page, and land in the file after what it held", async () => {
    const files = await seeded(2);
    const kept = transcript(files, manualClock(FAKE_START), PATH, WHOLES_BYTES);
    await kept.append([
      {
        kind: "person",
        words: "hello",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
    ]);
    expect((await kept.page(null)).rows.map((row) => row.row)).toEqual([
      { kind: "agent", words: "row 0", ended: WHOLE },
      { kind: "agent", words: "row 1", ended: WHOLE },
      {
        kind: "person",
        words: "hello",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
    ]);
    const fresh = transcript(
      files,
      manualClock(FAKE_START),
      PATH,
      WHOLES_BYTES,
    );
    expect((await fresh.page(null)).rows.length).toBe(3);
  });

  test("appending hands back the rows it kept, numbered after what the file held", async () => {
    const kept = transcript(
      await seeded(2),
      manualClock(FAKE_START),
      PATH,
      WHOLES_BYTES,
    );
    expect(
      await kept.append([
        {
          kind: "person",
          words: "hello",
          id: null,
          files: [],
          pointed: [],
          how: { kind: "typed", from: "here" },
        },
        { kind: "note", words: "Stopped.", detail: null },
      ]),
    ).toEqual([
      {
        n: 2,
        at: AT,
        row: {
          kind: "person",
          words: "hello",
          id: null,
          files: [],
          pointed: [],
          how: { kind: "typed", from: "here" },
        },
      },
      { n: 3, at: AT, row: { kind: "note", words: "Stopped.", detail: null } },
    ]);
  });

  test("a row kept in an older shape reads as a note saying so, and a failed tool row reads back with its arguments, output and why", async () => {
    const files = memFiles();
    const before = `{"at":"${AT}","row":{"kind":"tool","tool":"command","outcome":"done"}}\n`;
    await files.writePrivate(PATH, new TextEncoder().encode(before));
    const kept = transcript(files, manualClock(FAKE_START), PATH, WHOLES_BYTES);
    const failed: TurnRow = {
      kind: "tool",
      tool: "Bash",
      called: {
        kind: "program",
        does: "shell",
        title: "Bash",
        gist: "false",
        served: null,
      },
      input: { kind: "said", input: { command: "false" } },
      output: "",
      outcome: { kind: "failed", why: "Exit code 1" },
      cut: WHOLE,
      edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
    };
    await kept.append([failed]);
    const rows = (
      await transcript(files, manualClock(FAKE_START), PATH, WHOLES_BYTES).page(
        null,
      )
    ).rows.map((row) => row.row);
    expect(rows[0]).toMatchObject({
      kind: "note",
      words: "This row could not be read.",
    });
    expect(rows[1]).toEqual(failed);
  });

  test("a row that does not read is a note saying so, and the rest still read", async () => {
    const files = memFiles();
    await files.writePrivate(
      PATH,
      new TextEncoder().encode(
        `not json\n${rowLine(AT, { kind: "agent", words: "fine", ended: WHOLE })}`,
      ),
    );
    const rows = (
      await transcript(files, manualClock(FAKE_START), PATH, WHOLES_BYTES).page(
        null,
      )
    ).rows.map((row) => row.row);
    expect(rows[0]).toMatchObject({
      kind: "note",
      words: "This row could not be read.",
    });
    expect(rows[1]).toEqual({ kind: "agent", words: "fine", ended: WHOLE });
  });

  test("person lines are the person's words whole, each with the agent message it answered, never mail or a tool", async () => {
    const kept = transcript(
      memFiles(),
      manualClock(FAKE_START),
      PATH,
      WHOLES_BYTES,
    );
    const long = "word ".repeat(5000);
    const rows: TurnRow[] = [
      {
        kind: "person",
        words: "first",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "agent", words: "one", ended: WHOLE },
      { kind: "thinking", words: "hm", cut: WHOLE },
      {
        kind: "tool",
        tool: "shelf.put",
        called: { kind: "tend" },
        input: { kind: "unsaid" },
        output: "",
        outcome: { kind: "done" },
        cut: WHOLE,
        edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
      },
      { kind: "agent", words: "two", ended: WHOLE },
      {
        kind: "mail",
        from: { kind: "tend" },
        words: "a notice",
        about: { kind: "nothing" },
      },
      {
        kind: "person",
        words: long,
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      {
        kind: "person",
        words: "third",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
    ];
    await kept.append(rows);
    expect(await kept.personLines()).toEqual([
      {
        line: "first",
        answered: null,
        at: AT,
        how: { kind: "typed", from: "here" },
      },
      {
        line: long,
        answered: "two",
        at: AT,
        how: { kind: "typed", from: "here" },
      },
      {
        line: "third",
        answered: null,
        at: AT,
        how: { kind: "typed", from: "here" },
      },
    ]);
  });

  test("an answer to an ask is one row, read as one person line per pick with the words written under it, each after the agent message it answered", async () => {
    const kept = transcript(
      memFiles(),
      manualClock(FAKE_START),
      PATH,
      WHOLES_BYTES,
    );
    const how = (question: string, label: string, words: string) => ({
      kind: "answered" as const,
      from: "here" as const,
      ask: "ask-7" as never,
      context: "choosing",
      question,
      options: [{ label, consequence: "" }],
      picked: [label],
      words,
      page: { kind: "none" as const },
    });
    const picks = [
      { line: "Nightly", how: how("When?", "Nightly", "after the backup") },
      { line: "Moss", how: how("Who?", "Moss", "") },
    ];
    await kept.append([
      { kind: "agent", words: "Asked you.", ended: WHOLE },
      { kind: "answer", picks },
    ]);
    expect(await kept.sent()).toEqual(["Nightly", "Moss"]);
    expect([(await kept.rows()).length, await kept.personLines()]).toEqual([
      2,
      [
        { line: "Nightly", answered: "Asked you.", at: AT, how: picks[0]!.how },
        { line: "Moss", answered: "Asked you.", at: AT, how: picks[1]!.how },
      ],
    ]);
  });
});

test("words are found in what a message says as the page shows it, never in a tool's work", async () => {
  const kept = transcript(
    memFiles(),
    manualClock(FAKE_START),
    PATH,
    WHOLES_BYTES,
  );
  await kept.append([
    { kind: "agent", words: "Put the **plum**\njam away.", ended: WHOLE },
    { kind: "agent", words: "See [the shelf](/a/b_(c)) now.", ended: WHOLE },
    { kind: "note", words: "Stopped (by you).", detail: null },
    { kind: "thinking", words: "the plum jam", cut: WHOLE },
  ]);
  expect([
    await kept.saying("the plum jam", null),
    await kept.saying("**plum**", null),
    await kept.saying("the shelf now", null),
    await kept.saying("(by you).", null),
  ]).toEqual([[0], [0], [1], [2]]);
});

test("words near the ones looked for are found in any order, with a typo or without an accent, and never for a short word or another first letter", async () => {
  const kept = transcript(
    memFiles(),
    manualClock(FAKE_START),
    PATH,
    WHOLES_BYTES,
  );
  await kept.append([
    { kind: "agent", words: "The **quince** jam is done.", ended: WHOLE },
    { kind: "agent", words: "Meet at the café for jam.", ended: WHOLE },
    { kind: "thinking", words: "quince jam", cut: WHOLE },
  ]);
  const rowsNear = async (words: string) => (await kept.near(words, null)).rows;
  expect([
    await kept.near("jam qunice", null),
    await rowsNear("cafe"),
    await rowsNear("qui jam"),
    await rowsNear("jem"),
    await rowsNear("since"),
    await rowsNear("quince cafe"),
    await rowsNear("?!"),
    await rowsNear("jam ".repeat(5000)),
    await rowsNear(Array.from({ length: 21 }, (_, n) => `jam${n}`).join(" ")),
  ]).toEqual([
    { rows: [0], words: ["quince", "jam"] },
    [1],
    [0],
    [],
    [],
    [],
    [],
    [0, 1],
    [],
  ]);
  await kept.append([{ kind: "agent", words: "More quinces.", ended: WHOLE }]);
  expect(await rowsNear("qunice")).toEqual([0, 3]);
  await kept.append([{ kind: "wentBack", before: 3 }]);
  expect(await rowsNear("qunice")).toEqual([0]);
});

describe("the whole of a text a row cut", () => {
  const cutTool = (whole: string): Kept => {
    const made = kept(whole);
    return {
      row: {
        kind: "tool",
        tool: "read",
        called: {
          kind: "program",
          does: "read",
          title: "read",
          gist: "",
          served: null,
        },
        input: { kind: "unsaid" },
        output: made.text,
        outcome: { kind: "done" },
        cut: made.cut,
        edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
      },
      wholes: made.whole === null ? [] : [{ part: "output", text: made.whole }],
    };
  };

  const readAll = async (
    kept: Transcript,
    n: number,
  ): Promise<{ readonly text: string; readonly segments: number }> => {
    let text = "";
    let from: number | null = 0;
    let segments = 0;
    while (from !== null) {
      const read = await kept.whole(n, "output", from);
      if (read.kind === "refused") throw new Error(read.why);
      text += read.segment.text;
      from = read.segment.next;
      segments += 1;
    }
    return { text, segments };
  };

  test("is kept beside the conversation's rows and read back in segments of at most 64 KiB to the last byte", async () => {
    const { files, reads } = counted(memFiles());
    const kept = transcript(files, manualClock(FAKE_START), PATH, WHOLES_BYTES);
    const whole = Array.from({ length: 30_000 }, (_, n) => `line ${n}`).join(
      "\n",
    );
    const [row] = await kept
      .keep([
        {
          row: {
            kind: "person",
            words: "read it",
            id: null,
            files: [],
            pointed: [],
            how: { kind: "typed", from: "here" },
          },
          wholes: [],
        },
        cutTool(whole),
      ])
      .then((made) => made.slice(1));
    const read = await readAll(kept, row!.n);
    const bytes = new TextEncoder().encode(whole).length;
    const sizes = reads
      .filter((one) => one.path !== PATH)
      .map((one) => one.bytes);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(SEGMENT_BYTES + 1);
    expect(sizes.reduce((sum, size) => sum + size, 0)).toBeLessThanOrEqual(
      bytes + read.segments - 1,
    );
    expect([
      read.text === whole,
      read.segments,
      (await files.list("/tend/turns/t-builder/whole")).length,
    ]).toEqual([true, Math.ceil(bytes / SEGMENT_BYTES), 1]);
  });

  test("short reads through a character still fill a segment and preserve the next byte offset", async () => {
    const files = memFiles();
    const store = transcript(
      {
        ...files,
        readRange: (path, offset, length) =>
          files.readRange(path, offset, Math.min(length, SEGMENT_BYTES - 1)),
      },
      manualClock(0),
      PATH,
      WHOLES_BYTES,
    );
    for (const overlap of [1, 2, 3]) {
      const first = "a".repeat(SEGMENT_BYTES - overlap);
      const text = `${first}🌱end`;
      const [row] = await store.keep([cutTool(text)]);
      expect(await store.whole(row!.n, "output", 0)).toEqual({
        kind: "read",
        segment: { text: first, next: first.length },
      });
      expect((await readAll(store, row!.n)).text).toBe(text);
    }
  });

  test("a corrupt run of continuation bytes at the boundary is refused before it can repeat an offset", async () => {
    const files = memFiles();
    const store = transcript(files, manualClock(0), PATH, WHOLES_BYTES);
    const size = SEGMENT_BYTES + 1;
    await store.keep([cutTool("a".repeat(size))]);
    for (const start of [0, SEGMENT_BYTES - 4]) {
      const bytes = new Uint8Array(size).fill(0x61);
      bytes[start] = 0xf1;
      bytes.fill(0x80, start + 1);
      await files.writePrivate("/tend/turns/t-builder/whole/0.output", bytes);
      expect(await store.whole(0, "output", 0)).toEqual({
        kind: "refused",
        why: "row 0's output contains invalid UTF-8",
      });
    }
  });

  test("the file sets the end even when its size differs from the row's, and only that offset reads empty", async () => {
    const files = memFiles();
    const store = transcript(files, manualClock(0), PATH, WHOLES_BYTES);
    await store.keep([cutTool("a".repeat(KEPT_BYTES + 1))]);
    for (const size of [2 * SEGMENT_BYTES, 5, 0]) {
      const text = "x".repeat(size);
      await files.writePrivate(
        "/tend/turns/t-builder/whole/0.output",
        new TextEncoder().encode(text),
      );
      expect((await readAll(store, 0)).text).toBe(text);
      expect(await store.whole(0, "output", size)).toEqual({
        kind: "read",
        segment: { text: "", next: null },
      });
      for (const from of [size + 1, Number.MAX_SAFE_INTEGER]) {
        expect(await store.whole(0, "output", from)).toEqual({
          kind: "refused",
          why: `byte ${from} is not where a character of row 0's output starts`,
        });
      }
    }
  });

  test("a read interrupted after a few bytes reports the error or the eviction, never a partial text", async () => {
    const files = memFiles();
    let fault: "failure" | "stalled" | "gone" = "failure";
    const store = transcript(
      {
        ...files,
        readRange: async (path, offset, length) => {
          if (offset === 0) return files.readRange(path, offset, 5);
          if (fault === "failure")
            throw new FileError("other", path, "read failed");
          if (fault === "stalled") return new Uint8Array();
          await files.remove(path);
          return files.readRange(path, offset, length);
        },
      },
      manualClock(0),
      PATH,
      WHOLES_BYTES,
    );
    await store.keep([cutTool("x".repeat(KEPT_BYTES + 1))]);
    await expect(store.whole(0, "output", 0)).rejects.toThrow("read failed");
    fault = "stalled";
    await expect(store.whole(0, "output", 0)).rejects.toThrow("unexpected end");
    fault = "gone";
    expect(await store.whole(0, "output", 0)).toEqual({
      kind: "refused",
      why: "the whole of row 0's output is no longer kept: Tend lets the oldest go when a conversation holds more than it keeps of them, and all of them when it is started over",
    });
  });

  test("a segment never splits a character on its edge, and the next starts where it stopped", async () => {
    const kept = transcript(
      memFiles(),
      manualClock(FAKE_START),
      PATH,
      WHOLES_BYTES,
    );
    const whole = `${"a".repeat(SEGMENT_BYTES - 1)}é${"b".repeat(KEPT_BYTES)}`;
    const [row] = await kept.keep([cutTool(whole)]);
    const first = await kept.whole(row!.n, "output", 0);
    expect(
      first.kind === "read" ? [first.segment.text, first.segment.next] : first,
    ).toEqual(["a".repeat(SEGMENT_BYTES - 1), SEGMENT_BYTES - 1]);
    expect((await readAll(kept, row!.n)).text).toBe(whole);
    expect(await kept.whole(row!.n, "output", SEGMENT_BYTES)).toEqual({
      kind: "refused",
      why: `byte ${SEGMENT_BYTES} is not where a character of row 0's output starts`,
    });
  });

  test("a row that was not cut, a text it does not have, and a row that is not there are refused in words", async () => {
    const kept = transcript(
      memFiles(),
      manualClock(FAKE_START),
      PATH,
      WHOLES_BYTES,
    );
    await kept.keep([cutTool("short"), cutTool("x".repeat(KEPT_BYTES + 1))]);
    expect([
      await kept.whole(0, "output", 0),
      await kept.whole(1, "words", 0),
      await kept.whole(9, "output", 0),
    ]).toEqual([
      {
        kind: "refused",
        why: "row 0 has no output that was cut, so there is nothing more to read",
      },
      {
        kind: "refused",
        why: "row 1 has no words that was cut, so there is nothing more to read",
      },
      { kind: "refused", why: "this conversation has no row 9" },
    ]);
  });

  test("a refused whole-text write cleans up only successfully staged files", async () => {
    const files = memFiles();
    const occupied = "/tend/turns/t-builder/whole/1.output";
    const before = new TextEncoder().encode("already there");
    await files.writePrivate(occupied, before);
    const store = transcript(
      {
        ...files,
        writePrivate: async (path, bytes) => {
          if (path === occupied) throw Error("refused");
          await files.writePrivate(path, bytes);
        },
      },
      manualClock(0),
      PATH,
      WHOLES_BYTES,
    );
    const tool = cutTool("a".repeat(KEPT_BYTES + 1));
    await expect(store.keep([tool, tool])).rejects.toThrow("refused");
    expect(await files.read(occupied)).toEqual(before);
    expect(await files.size("/tend/turns/t-builder/whole/0.output")).toBeNull();
    expect(await store.mark()).toBe(0);
  });

  test("a refused append keeps the previous whole text and removes the unreferenced draft", async () => {
    const files = memFiles();
    const previous = "x".repeat(KEPT_BYTES + 1);
    const store = transcript(files, manualClock(0), PATH, 1);
    await store.keep([cutTool(previous)]);
    const failed = transcript(
      {
        ...files,
        appendPrivate: async () => {
          throw Error("full");
        },
      },
      manualClock(0),
      PATH,
      1,
    );
    await expect(
      failed.keep([cutTool("y".repeat(KEPT_BYTES + 1))]),
    ).rejects.toThrow("full");
    const reopened = transcript(files, manualClock(0), PATH, 1);
    expect((await readAll(reopened, 0)).text).toBe(previous);
    expect(
      (await files.list("/tend/turns/t-builder/whole")).map((p) =>
        p.split("/").at(-1),
      ),
    ).toEqual(["0.output"]);
  });

  test("a failed eviction after commit is reported and retried without losing the receipt", async () => {
    const files = memFiles();
    let blocked = true;
    const errors: unknown[] = [];
    const store = transcript(
      {
        ...files,
        remove: async (path) => {
          if (blocked) throw Error("blocked");
          return files.remove(path);
        },
      },
      manualClock(0),
      PATH,
      1,
      (_, error) => errors.push(error),
    );
    const tool = cutTool("z".repeat(KEPT_BYTES + 1));
    await store.keep([tool]);
    expect((await store.keep([tool]))[0]?.n).toBe(1);
    expect(errors).toHaveLength(1);
    expect(await transcript(files, manualClock(0), PATH, 1).mark()).toBe(2);
    blocked = false;
    expect((await store.keep([tool]))[0]?.n).toBe(2);
    expect((await store.whole(0, "output", 0)).kind).toBe("refused");
    expect((await store.whole(1, "output", 0)).kind).toBe("refused");
    expect((await store.whole(2, "output", 0)).kind).toBe("read");
  });

  test("a lost acknowledgement preserves the whole text if its row reached disk", async () => {
    const files = memFiles();
    const text = "z".repeat(KEPT_BYTES + 1);
    const store = transcript(
      {
        ...files,
        appendPrivate: async (path, bytes) => {
          await files.appendPrivate(path, bytes);
          throw Error("unknown");
        },
      },
      manualClock(0),
      PATH,
      1,
    );
    await expect(store.keep([cutTool(text)])).rejects.toThrow("unknown");
    await expect(store.dropWholes()).rejects.toThrow("reopen");
    const reopened = transcript(files, manualClock(0), PATH, 1);
    expect((await readAll(reopened, 0)).text).toBe(text);
  });

  test("past what one conversation keeps of whole texts the oldest are let go, never the one just kept, and their reads say so", async () => {
    const files = memFiles();
    const one = "w".repeat(KEPT_BYTES + 1);
    const room = 3 * new TextEncoder().encode(one).length;
    const kept = transcript(files, manualClock(FAKE_START), PATH, room);
    for (const _ of [0, 1, 2, 3, 4]) await kept.keep([cutTool(one)]);
    const reads = await Promise.all(
      [0, 1, 2, 3, 4].map((n) => kept.whole(n, "output", 0)),
    );
    expect(reads.map((read) => read.kind)).toEqual([
      "refused",
      "refused",
      "read",
      "read",
      "read",
    ]);
    expect(reads[0]).toEqual({
      kind: "refused",
      why: "the whole of row 0's output is no longer kept: Tend lets the oldest go when a conversation holds more than it keeps of them, and all of them when it is started over",
    });
    const reopened = transcript(files, manualClock(FAKE_START), PATH, room);
    await reopened.keep([cutTool(one)]);
    expect(
      (
        await Promise.all(
          [2, 3, 4, 5].map((n) => reopened.whole(n, "output", 0)),
        )
      ).map((read) => read.kind),
    ).toEqual(["refused", "read", "read", "read"]);
    const tight = transcript(memFiles(), manualClock(FAKE_START), PATH, 1);
    await tight.keep([cutTool(one)]);
    await tight.keep([cutTool(one)]);
    expect([
      (await tight.whole(0, "output", 0)).kind,
      (await tight.whole(1, "output", 0)).kind,
    ]).toEqual(["refused", "read"]);
  });

  test("a text past the bound is cut for good: nothing is kept beside its row, and the read says why", async () => {
    const files = memFiles();
    const kept = transcript(files, manualClock(FAKE_START), PATH, WHOLES_BYTES);
    await kept.keep([cutTool("p".repeat(WHOLE_BYTES + 1))]);
    expect(await kept.whole(0, "output", 0)).toEqual({
      kind: "refused",
      why: "row 0's output was cut for good: it was 16 MiB and more, past the 16 MiB Tend keeps of one text, so the rest was not kept",
    });
    expect(await files.kind("/tend/turns/t-builder/whole")).toEqual({
      kind: "missing",
    });
  });

  test("is let go with every other whole text of the conversation, and its row then says it is no longer kept", async () => {
    const kept = transcript(
      memFiles(),
      manualClock(FAKE_START),
      PATH,
      WHOLES_BYTES,
    );
    await kept.keep([cutTool("x".repeat(KEPT_BYTES + 1))]);
    await kept.dropWholes();
    expect(await kept.whole(0, "output", 0)).toEqual({
      kind: "refused",
      why: "the whole of row 0's output is no longer kept: Tend lets the oldest go when a conversation holds more than it keeps of them, and all of them when it is started over",
    });
  });

  test("is read again by a transcript opened after a restart", async () => {
    const files = memFiles();
    const whole = "r".repeat(KEPT_BYTES * 3);
    await transcript(files, manualClock(FAKE_START), PATH, WHOLES_BYTES).keep([
      cutTool(whole),
    ]);
    expect(
      (
        await readAll(
          transcript(files, manualClock(FAKE_START), PATH, WHOLES_BYTES),
          0,
        )
      ).text,
    ).toBe(whole);
  });
});

describe("which rows stand after going back to an earlier message", () => {
  const said = (words: string): TurnRow => ({
    kind: "person",
    words,
    id: null,
    files: [],
    pointed: [],
    how: { kind: "typed", from: "here" },
  });
  const answered = (words: string): TurnRow => ({
    kind: "agent",
    words,
    ended: WHOLE,
  });
  const numbers = (
    rows: readonly { readonly n: number }[],
  ): readonly number[] => rows.map((row) => row.n);

  const wentBackOnce = async () => {
    const files = memFiles();
    const kept = transcript(files, manualClock(FAKE_START), PATH, WHOLES_BYTES);
    await kept.append([
      said("one"),
      answered("first"),
      said("two"),
      answered("second"),
      said("three"),
      answered("third"),
    ]);
    await kept.append([{ kind: "wentBack", before: 2 }]);
    await kept.append([said("again"), answered("anew")]);
    return { files, kept };
  };

  test("a row from the point up to its marker no longer stands: no read hands it out, and every other row keeps its number", async () => {
    const { kept } = await wentBackOnce();
    expect(numbers((await kept.page(null)).rows)).toEqual([0, 1, 6, 7, 8]);
    expect(numbers(await kept.standing())).toEqual([0, 1, 6, 7, 8]);
    expect(await kept.rows()).toEqual([
      said("one"),
      answered("first"),
      { kind: "wentBack", before: 2 },
      said("again"),
      answered("anew"),
    ]);
    expect(
      (await kept.personLines()).map((line) => [line.line, line.answered]),
    ).toEqual([
      ["one", null],
      ["again", "first"],
    ]);
  });

  test("a message that says the words is found by its row while it stands, and as it stood at the point a fork was taken", async () => {
    const { kept } = await wentBackOnce();
    expect([
      await kept.saying("AGAIN", null),
      await kept.saying("second", null),
      await kept.saying("second", 5),
      await kept.saying("third", 5),
      await kept.saying(" ", null),
    ]).toEqual([[7], [], [3], [], []]);
  });

  test("nothing is deleted: the file still holds every row it held, in its place", async () => {
    const { files } = await wentBackOnce();
    const lines = new TextDecoder()
      .decode(await files.read(PATH))
      .split("\n")
      .filter((line) => line !== "");
    expect(
      lines.map(
        (line) =>
          (JSON.parse(line) as { row: { words?: string; kind: string } }).row
            .words ?? JSON.parse(line).row.kind,
      ),
    ).toEqual([
      "one",
      "first",
      "two",
      "second",
      "three",
      "third",
      "wentBack",
      "again",
      "anew",
    ]);
  });

  test("an earlier page across the cut skips the rows that do not stand and still answers by number", async () => {
    const files = memFiles();
    const kept = transcript(files, manualClock(FAKE_START), PATH, WHOLES_BYTES);
    await kept.append(
      Array.from({ length: PAGE + 10 }, (_, n) => said(`early ${n}`)),
    );
    await kept.append([{ kind: "wentBack", before: PAGE }]);
    await kept.append(
      Array.from({ length: PAGE - 5 }, (_, n) => said(`late ${n}`)),
    );
    const newest = await kept.page(null);
    expect(numbers(newest.rows)).toEqual([
      ...Array.from({ length: 4 }, (_, at) => PAGE - 4 + at),
      ...Array.from({ length: PAGE - 4 }, (_, at) => PAGE + 10 + at),
    ]);
    expect(newest.older).toEqual({ kind: "before", row: PAGE - 4 });
    const older = await kept.page({ kind: "before", row: PAGE + 11 });
    expect(numbers(older.rows)).toEqual([
      ...Array.from({ length: PAGE - 1 }, (_, at) => at + 1),
      PAGE + 10,
    ]);
    expect([older.older, older.newer]).toEqual([
      { kind: "before", row: 1 },
      { kind: "after", row: PAGE + 10 },
    ]);
    const after = await kept.page({ kind: "after", row: PAGE - 1 });
    expect(numbers(after.rows)[0]).toBe(PAGE + 10);
    expect(after.older).toEqual({ kind: "before", row: PAGE + 10 });
  });

  test("a fork pages across overlapping cuts as they stood at the fork, even with a cursor inside a cut", async () => {
    const kept = transcript(
      await seeded(PAGE + 4),
      manualClock(FAKE_START),
      PATH,
      WHOLES_BYTES,
    );
    await kept.append([
      { kind: "wentBack", before: PAGE },
      { kind: "wentBack", before: PAGE + 2 },
      { kind: "wentBack", before: PAGE + 100 },
    ]);
    const point = await kept.mark();
    await kept.append([{ kind: "wentBack", before: 0 }, said("later")]);

    const page = await kept.upTo(point, point + 2);
    expect(numbers(page.rows)).toEqual([
      ...Array.from({ length: PAGE - 2 }, (_, n) => n + 2),
      PAGE + 5,
      PAGE + 6,
    ]);
    expect(page.older).toEqual({ kind: "before", row: 2 });
    expect(page.newer).toBeNull();
    const older = await kept.upTo(point, PAGE + 3);
    expect(numbers(older.rows)).toEqual(
      Array.from({ length: PAGE }, (_, n) => n),
    );
    expect(older.older).toBeNull();
  });

  test("the whole of a cut row's text is refused once the row no longer stands", async () => {
    const store = transcript(
      memFiles(),
      manualClock(FAKE_START),
      PATH,
      WHOLES_BYTES,
    );
    const whole = "x".repeat(KEPT_BYTES + 1);
    const made = kept(whole);
    await store.keep([
      { row: said("read it"), wholes: [] },
      {
        row: {
          kind: "tool",
          tool: "read",
          called: {
            kind: "program",
            does: "read",
            title: "read",
            gist: "",
            served: null,
          },
          input: { kind: "unsaid" },
          output: made.text,
          outcome: { kind: "done" },
          cut: made.cut,
          edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
        },
        wholes: [{ part: "output", text: whole }],
      },
    ]);
    expect((await store.whole(1, "output", 0)).kind).toBe("read");
    await store.append([{ kind: "wentBack", before: 0 }]);
    expect(await store.whole(1, "output", 0)).toEqual({
      kind: "refused",
      why: "row 1 no longer stands: the conversation went back to an earlier message before it",
    });
  });

  test("going back twice holds, and going back before a row that stands before an older marker cuts that marker and all after it", async () => {
    const { kept } = await wentBackOnce();
    await kept.append([{ kind: "wentBack", before: 7 }, said("third try")]);
    expect(numbers(await kept.standing())).toEqual([0, 1, 6, 9, 10]);
    await kept.append([{ kind: "wentBack", before: 0 }, said("from the top")]);
    expect(numbers(await kept.standing())).toEqual([11, 12]);
    expect(await kept.rows()).toEqual([
      { kind: "wentBack", before: 0 },
      said("from the top"),
    ]);
  });

  test("a transcript opened after a restart reads the same rows as standing", async () => {
    const { files } = await wentBackOnce();
    const reopened = transcript(
      files,
      manualClock(FAKE_START),
      PATH,
      WHOLES_BYTES,
    );
    expect(numbers((await reopened.page(null)).rows)).toEqual([0, 1, 6, 7, 8]);
  });

  test("words that merely mention the marker's name are a person's words, and cut nothing", async () => {
    const files = memFiles();
    await transcript(files, manualClock(FAKE_START), PATH, WHOLES_BYTES).append(
      [said('{"kind":"wentBack","before":0}'), answered("ok")],
    );
    expect(
      numbers(
        await transcript(
          files,
          manualClock(FAKE_START),
          PATH,
          WHOLES_BYTES,
        ).standing(),
      ),
    ).toEqual([0, 1]);
  });
});

describe("the whole of a tool row's edits", () => {
  test("edits cut on the row read whole as the files they were, and a row whose edits were whole has nothing more", async () => {
    const files: readonly FileEdit[] = [
      {
        kind: "numbered",
        path: "/work/a.ts",
        diff: `@@ -0,0 +1,900 @@\n${Array.from({ length: 900 }, (_, at) => `+line ${at}`).join("\n")}`,
      },
    ];
    const made = keptEdits(files);
    const row = (edits: Edits): TurnRow => ({
      kind: "tool",
      tool: "edit",
      called: {
        kind: "program",
        does: "edit",
        title: "edit",
        gist: "",
        served: null,
      },
      input: { kind: "unsaid" },
      output: "",
      outcome: { kind: "done" },
      cut: WHOLE,
      edits,
    });
    const kept = transcript(
      memFiles(),
      manualClock(FAKE_START),
      PATH,
      WHOLES_BYTES,
    );
    await kept.keep([
      {
        row: row(made.edits),
        wholes:
          made.whole === null ? [] : [{ part: "edits", text: made.whole }],
      },
      { row: row({ files, cut: WHOLE, added: 900, removed: 0 }), wholes: [] },
    ]);
    const read = await kept.whole(0, "edits", 0);
    expect(read.kind === "read" ? JSON.parse(read.segment.text) : read).toEqual(
      files,
    );
    expect((await kept.whole(1, "edits", 0)).kind).toBe("refused");
  });
});

describe("the whole of a program's code", () => {
  test("code cut on the row reads whole, and a program whose code was whole has nothing more", async () => {
    const code = Array.from(
      { length: 2_000 },
      (_, at) => `await tool("Read", { file_path: "f${at}" })`,
    ).join("\n");
    const made = kept(code);
    const row = (text: string, cut: Cut): TurnRow => ({
      kind: "tool",
      tool: "mcp__codemode__run",
      called: {
        kind: "code",
        code: text,
        cut,
        calls: [],
        took: { kind: "took", ms: 5 },
        mailed: [],
      },
      input: { kind: "unsaid" },
      output: "",
      outcome: { kind: "done" },
      cut: WHOLE,
      edits: { files: [], cut: WHOLE, added: 0, removed: 0 },
    });
    const store = transcript(
      memFiles(),
      manualClock(FAKE_START),
      PATH,
      WHOLES_BYTES,
    );
    await store.keep([
      {
        row: row(made.text, made.cut),
        wholes: made.whole === null ? [] : [{ part: "code", text: made.whole }],
      },
      { row: row("return 1", WHOLE), wholes: [] },
    ]);
    const segments: string[] = [];
    let from: number | null = 0;
    while (from !== null) {
      const read = await store.whole(0, "code", from);
      if (read.kind !== "read") throw new Error(read.kind);
      segments.push(read.segment.text);
      from = read.segment.next;
    }
    expect(segments.join("")).toBe(code);
    expect((await store.whole(1, "code", 0)).kind).toBe("refused");
  });
});

describe("a conversation's last turn edge, read from its end", () => {
  const at = (seconds: number): string =>
    new Date(FAKE_START + seconds * 1_000).toISOString();
  const PERSON: TurnRow = {
    kind: "person",
    words: "build the shelf",
    id: null,
    files: [],
    pointed: [],
    how: { kind: "typed", from: "here" },
  };
  const AGENT: TurnRow = {
    kind: "agent",
    words: "on it, measuring the loft first",
    ended: WHOLE,
  };
  const edge = (edge: TurnEdge): TurnRow => ({ kind: "turn", edge });

  const written = async (
    rows: readonly (readonly [number, TurnRow])[],
    torn: string,
  ): Promise<Files> => {
    const files = memFiles();
    await files.writePrivate(
      PATH,
      new TextEncoder().encode(
        rows.map(([seconds, row]) => rowLine(at(seconds), row)).join("") + torn,
      ),
    );
    return files;
  };

  test("finds the newest edge, through chunks smaller than a row and past a torn last line", async () => {
    const files = await written(
      [
        [1, edge("opened")],
        [2, PERSON],
        [3, AGENT],
        [4, edge("ended")],
        [5, edge("opened")],
        [6, AGENT],
      ],
      '{"at":"2026-',
    );
    expect(await lastEdge(files, PATH, 16)).toEqual({
      kind: "edge",
      edge: { edge: "opened", at: at(5) },
    });
  });

  test("finds none past a start over or a go back, and none with no conversation; a conversation with rows and no edge reads unmarked", async () => {
    const over = await written(
      [
        [1, edge("opened")],
        [2, AGENT],
        [3, { kind: "startedOver" }],
      ],
      "",
    );
    const back = await written(
      [
        [1, edge("stopped")],
        [2, { kind: "wentBack", before: 0 }],
      ],
      "",
    );
    const older = await written(
      [
        [1, PERSON],
        [2, AGENT],
      ],
      "",
    );
    expect(
      [
        await lastEdge(over, PATH, 16),
        await lastEdge(back, PATH, 16),
        await lastEdge(older, PATH, 16),
        await lastEdge(memFiles(), PATH, 16),
      ].map((one) => one.kind),
    ).toEqual(["none", "none", "unmarked", "none"]);
  });

  test("a resting Tendy's answer costs one read from the end", async () => {
    const files = await written(
      [
        ...Array.from(
          { length: 400 },
          (_, n) => [n, n % 2 === 0 ? PERSON : AGENT] as const,
        ),
        [400, edge("ended")],
      ],
      "",
    );
    const reads: number[] = [];
    const counting: Files = {
      ...files,
      readRange: async (path, offset, length) => {
        reads.push(length);
        return files.readRange(path, offset, length);
      },
    };
    expect([await lastEdge(counting, PATH, 64 * 1024), reads.length]).toEqual([
      { kind: "edge", edge: { edge: "ended", at: at(400) } },
      1,
    ]);
  });
});

describe("interrupted transcript writes", () => {
  const one: TurnRow = { kind: "agent", words: "garden paths", ended: WHOLE };
  const two: TurnRow = { kind: "agent", words: "another garden", ended: WHOLE };
  test("concurrent appends publish only acknowledged rows and separate a damaged tail once", async () => {
    const files = memFiles();
    await files.writePrivate(PATH, new TextEncoder().encode("{"));
    const entered = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    const store = transcript(
      {
        ...files,
        appendPrivate: async (path, bytes) => {
          entered.resolve();
          await finish.promise;
          return files.appendPrivate(path, bytes);
        },
      },
      manualClock(0),
      PATH,
      WHOLES_BYTES,
    );
    const a = store.append([one]);
    await entered.promise;
    const b = store.appendAt(AT, [two]);
    try {
      expect(await store.mark()).toBe(1);
      expect(await store.saying("garden", null)).toEqual([]);
      expect((await store.near("gardem", null)).rows).toEqual([]);
    } finally {
      finish.resolve();
    }
    expect((await a)[0]!.n).toBe(1);
    expect((await b)[0]!.n).toBe(2);
    expect((await store.near("gardem", null)).rows).toEqual([1, 2]);
    const raw = new TextDecoder().decode(await files.read(PATH));
    expect(raw).toBe(
      "{\n" + rowLine(new Date(0).toISOString(), one) + rowLine(AT, two),
    );
    expect(
      await transcript(files, manualClock(0), PATH, WHOLES_BYTES).every(),
    ).toEqual(await store.every());
  });

  test("answer replay sees a mark only after its append is published or reread", async () => {
    const files = memFiles();
    const entered = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    const kept = transcript(
      {
        ...files,
        appendPrivate: async (path, bytes) => {
          await files.appendPrivate(path, bytes);
          entered.resolve();
          await finish.promise;
          throw Error("sync failed");
        },
      },
      manualClock(FAKE_START),
      PATH,
      WHOLES_BYTES,
    );
    const mark = { kind: "startedOver" } as const;
    const writing = kept.append([mark]);
    await entered.promise;
    try {
      expect(await kept.answersAndMarks()).toEqual([]);
    } finally {
      finish.resolve();
    }
    await expect(writing).rejects.toThrow("sync failed");
    expect(await kept.answersAndMarks()).toEqual([{ n: 0, at: AT, row: mark }]);
  });

  test("a failed write before any bytes does not allocate a phantom number", async () => {
    const files = memFiles();
    let attempts = 0;
    const store = transcript(
      {
        ...files,
        appendPrivate: async (path, bytes) => {
          if (!attempts++) throw Error("full");
          return files.appendPrivate(path, bytes);
        },
      },
      manualClock(0),
      PATH,
      WHOLES_BYTES,
    );
    const first = expect(store.append([one])).rejects.toThrow("full");
    const next = store.append([two]);
    await first;
    expect((await next)[0]!.n).toBe(0);
    expect(await store.rows()).toEqual([two]);
  });

  test("a failed size check fences queued writes and whole-text deletion until reopen", async () => {
    const files = memFiles();
    let attempts = 0;
    const store = transcript(
      {
        ...files,
        size: async () => {
          throw Error("unknown");
        },
        appendPrivate: async (path, bytes) => {
          attempts++;
          await files.appendPrivate(path, bytes);
          throw Error("sync failed");
        },
      },
      manualClock(0),
      PATH,
      WHOLES_BYTES,
    );
    const initial = expect(store.append([one])).rejects.toThrow("sync failed");
    const next = expect(store.appendAt(AT, [two])).rejects.toThrow("reopen");
    await Promise.all([initial, next]);
    await expect(store.dropWholes()).rejects.toThrow("reopen");
    expect(attempts).toBe(1);
    expect(await store.rows()).toEqual([one]);
    expect((await store.near("gardem", null)).rows).toEqual([0]);
    const reopened = transcript(files, manualClock(0), PATH, WHOLES_BYTES);
    await reopened.append([two]);
    expect(await reopened.rows()).toEqual([one, two]);
  });
});
