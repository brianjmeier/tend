import { describe, expect, test } from "bun:test";

import {
  answered,
  fakeClient,
  failed,
  type Script,
} from "../../../../packages/client/src/fake";
import {
  TendyId,
  type LiveAsk,
  type LiveLine,
  type OpenItem,
  type Row,
  type TranscriptRow,
} from "../../../../packages/protocol/src/index";
import { manualClock } from "../../../../packages/world/src/fake";
import { eventually, homeTendy } from "../../../../tests/acceptance/steps";
import { connectedApp, cuttable } from "../../test-support/connected-app";
import {
  CHANGED_WORDS,
  following,
  LOST_AFTER_MS,
  PAINT_BYTES,
  PAINT_TOOLS,
  REDIAL_MS,
} from "./live";
import { holdLive, KEPT_WARM_MS } from "./use-live";

const REED = TendyId.spelled("t-reed");
const AT = "2026-11-18T09:00:00.000Z";

const rowOf = (n: number, row: TranscriptRow): Row => ({ n, at: AT, row });

const PERSON = rowOf(0, {
  kind: "person",
  words: "put jam on the shelf",
  id: null,
  files: [],
  pointed: [],
  how: { kind: "typed", from: "here" },
});

const standOf = (
  epoch: string,
  n: number,
  rows: readonly Row[],
  open: readonly OpenItem[],
): LiveLine => ({
  kind: "stand",
  epoch,
  n,
  page: { rows, older: null, newer: null },
  open,
  queued: [],
});

const wordsAt = (n: number, item: string, text: string): LiveLine => ({
  kind: "change",
  n,
  change: { kind: "grew", item, grown: { kind: "words", text } },
});

const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

const bench = () => {
  const client = fakeClient({
    reachable: true,
    script: {},
    stream: [],
    live: [],
  });
  const clock = manualClock(0);
  const live = following(client, REED, clock);
  let heard = 0;
  live.heard(() => {
    heard += 1;
  });
  const tell = async (...lines: readonly LiveLine[]): Promise<void> => {
    for (const line of lines) client.tell(line);
    await settle();
  };
  return { client, clock, live, tell, heard: () => heard };
};

const transcriptReads = (calls: readonly { readonly name: string }[]): number =>
  calls.filter((call) => call.name === "tendies.transcript").length;

describe("a page following a Tendy's line", () => {
  test("the first line paints where things stand: the newest rows and every open item, asked from the start", async () => {
    const b = bench();
    await settle();
    await b.tell(
      standOf(
        "e-1",
        3,
        [PERSON],
        [{ kind: "message", item: "m", words: "Jam is" }],
      ),
    );
    expect(b.live.view()).toEqual({
      transcript: { kind: "read", rows: [PERSON] },
      history: { earlier: false, gaps: [], loading: false, note: null },
      open: [{ kind: "message", item: "m", words: "Jam is" }],
      queued: [],
      interrupted: false,
      lost: false,
      epoch: "e-1",
    });
    expect(b.client.follows).toEqual([{ tendy: REED, since: null }]);
    expect(b.heard()).toBeGreaterThan(0);
  });

  test("words and thinking paint as written, and a running tool shows its arguments and its output so far", async () => {
    const b = bench();
    await settle();
    await b.tell(
      standOf("e-1", 0, [PERSON], []),
      {
        kind: "change",
        n: 1,
        change: {
          kind: "opened",
          open: { kind: "thinking", item: "t", words: "" },
        },
      },
      {
        kind: "change",
        n: 2,
        change: {
          kind: "grew",
          item: "t",
          grown: { kind: "words", text: "Reading " },
        },
      },
      {
        kind: "change",
        n: 3,
        change: {
          kind: "grew",
          item: "t",
          grown: { kind: "words", text: "the ask" },
        },
      },
      {
        kind: "change",
        n: 4,
        change: {
          kind: "opened",
          open: {
            kind: "tool",
            item: "c",
            tool: "Bash",
            called: {
              kind: "program",
              does: "shell",
              title: "Bash",
              gist: "ls",
              served: null,
            },
            input: { kind: "unsaid" },
            output: "",
          },
        },
      },
      {
        kind: "change",
        n: 5,
        change: {
          kind: "grew",
          item: "c",
          grown: { kind: "input", input: { command: "ls" } },
        },
      },
      {
        kind: "change",
        n: 6,
        change: {
          kind: "grew",
          item: "c",
          grown: { kind: "output", text: "a\n" },
        },
      },
      {
        kind: "change",
        n: 7,
        change: {
          kind: "grew",
          item: "c",
          grown: { kind: "output", text: "b\n" },
        },
      },
      {
        kind: "change",
        n: 8,
        change: {
          kind: "opened",
          open: { kind: "message", item: "m", words: "" },
        },
      },
      {
        kind: "change",
        n: 9,
        change: {
          kind: "grew",
          item: "m",
          grown: { kind: "words", text: "Jam" },
        },
      },
    );
    expect(b.live.view().open).toEqual([
      { kind: "thinking", item: "t", words: "Reading the ask" },
      {
        kind: "tool",
        item: "c",
        tool: "Bash",
        called: {
          kind: "program",
          does: "shell",
          title: "Bash",
          gist: "ls",
          served: null,
        },
        input: { kind: "said", input: { command: "ls" } },
        output: "a\nb\n",
      },
      { kind: "message", item: "m", words: "Jam" },
    ]);
    await b.tell({
      kind: "change",
      n: 10,
      change: {
        kind: "grew",
        item: "c",
        grown: { kind: "replaced", text: "whole\n" },
      },
    });
    expect(b.live.view().open[1]).toMatchObject({ output: "whole\n" });
  });

  test("a row lands once even when the page already held it, and its item's close takes the open item away", async () => {
    const b = bench();
    await settle();
    const said = rowOf(1, {
      kind: "agent",
      words: "Jam is on the shelf.",
      ended: { kind: "whole" },
    });
    await b.tell(
      standOf(
        "e-1",
        1,
        [PERSON, said],
        [{ kind: "message", item: "m", words: "Jam is on the shelf." }],
      ),
      { kind: "change", n: 2, change: { kind: "row", row: said } },
      { kind: "change", n: 3, change: { kind: "closed", item: "m" } },
    );
    expect(b.live.view()).toMatchObject({
      transcript: { kind: "read", rows: [PERSON, said] },
      open: [],
    });
  });

  test("a line that skips a number is a gap: what it says is not painted, and the page asks again from the start", async () => {
    const b = bench();
    await settle();
    await b.tell(standOf("e-1", 4, [PERSON], []), {
      kind: "change",
      n: 6,
      change: {
        kind: "opened",
        open: { kind: "message", item: "m", words: "" },
      },
    });
    expect(b.live.view().open).toEqual([]);
    expect(b.client.follows).toEqual([
      { tendy: REED, since: null },
      { tendy: REED, since: null },
    ]);
    await b.tell(
      standOf("e-1", 6, [PERSON], [{ kind: "message", item: "m", words: "" }]),
    );
    expect(b.live.view().open).toEqual([
      { kind: "message", item: "m", words: "" },
    ]);
    expect(transcriptReads(b.client.calls)).toBe(0);
  });

  test("a conversation started anew replaces every row and open item with where it stands", async () => {
    const b = bench();
    await settle();
    await b.tell(
      standOf(
        "e-1",
        1,
        [
          PERSON,
          rowOf(1, {
            kind: "agent",
            words: "half done",
            ended: { kind: "stopped" },
          }),
        ],
        [{ kind: "message", item: "m", words: "half" }],
      ),
    );
    const fresh = rowOf(0, {
      kind: "note",
      words: "Started over.",
      detail: null,
    });
    await b.tell(standOf("e-2", 0, [fresh], []));
    expect(b.live.view()).toMatchObject({
      transcript: { kind: "read", rows: [fresh] },
      open: [],
    });
  });

  test("the page keeps the old numbers: redials at 250 ms doubling to 15 s, lost after two minutes, a 512 KiB and 128-tool paint budget", () => {
    expect([REDIAL_MS, LOST_AFTER_MS, PAINT_BYTES, PAINT_TOOLS]).toEqual([
      [250, 500, 1_000, 2_000, 4_000, 8_000, 15_000],
      120_000,
      524_288,
      128,
    ]);
  });

  test("appending words does not serialize a message or thought again", async () => {
    const b = bench();
    await settle();
    const measured: string[] = [];
    const items = (["message", "thinking"] as const).map((kind) => ({
      kind,
      item: kind,
      words: "Here",
      toJSON() {
        measured.push(this.words);
        return this;
      },
    }));
    await b.tell(
      standOf("e-1", 0, [], items),
      wordsAt(1, "message", " we"),
      wordsAt(2, "thinking", " we"),
      wordsAt(3, "message", " go"),
      wordsAt(4, "thinking", " go"),
    );
    expect(b.live.view().open).toMatchObject([
      { words: "Here we go" },
      { words: "Here we go" },
    ]);
    expect(measured).toEqual(["Here", "Here"]);
  });

  test("the paint budget counts escaped words and a split emoji exactly across open items", async () => {
    const b = bench();
    await settle();
    const message = { kind: "message", item: "m", words: "🌱" } as const;
    const thought = { kind: "thinking", item: "t", words: 'é\n"\\' } as const;
    const bytes = (item: OpenItem) =>
      new TextEncoder().encode(JSON.stringify(item)).length;
    const padding = "x".repeat(PAINT_BYTES - bytes(message) - bytes(thought));
    await b.tell(
      standOf(
        "e-1",
        0,
        [],
        [
          { ...message, words: message.words.slice(0, 1) },
          { ...thought, words: padding },
        ],
      ),
      wordsAt(1, "m", message.words.slice(1)),
      wordsAt(2, "t", thought.words),
    );
    expect(b.live.view().open).toEqual([
      message,
      { ...thought, words: padding + thought.words },
    ]);
    await b.tell(wordsAt(3, "m", "!"));
    expect(b.live.view()).toMatchObject({ open: [], interrupted: true });
  });

  test("past the paint budget the preview is dropped until the completed message arrives", async () => {
    const b = bench();
    await settle();
    const third = "x".repeat(200 * 1024);
    await b.tell(
      standOf("e-1", 0, [PERSON], []),
      {
        kind: "change",
        n: 1,
        change: {
          kind: "opened",
          open: { kind: "message", item: "m", words: "" },
        },
      },
      {
        kind: "change",
        n: 2,
        change: {
          kind: "grew",
          item: "m",
          grown: { kind: "words", text: third },
        },
      },
      {
        kind: "change",
        n: 3,
        change: {
          kind: "grew",
          item: "m",
          grown: { kind: "words", text: third },
        },
      },
    );
    expect(b.live.view()).toMatchObject({
      open: [{ kind: "message", item: "m", words: third + third }],
      interrupted: false,
    });
    await b.tell({
      kind: "change",
      n: 4,
      change: {
        kind: "grew",
        item: "m",
        grown: { kind: "words", text: third },
      },
    });
    expect(b.live.view()).toMatchObject({ open: [], interrupted: true });
    await b.tell({
      kind: "change",
      n: 5,
      change: {
        kind: "row",
        row: rowOf(1, {
          kind: "agent",
          words: "done",
          ended: { kind: "whole" },
        }),
      },
    });
    expect(b.live.view()).toMatchObject({ interrupted: false });
  });

  test("more open tools than the page paints, or the daemon saying so, interrupts live output too", async () => {
    const b = bench();
    await settle();
    const tools = Array.from(
      { length: PAINT_TOOLS + 1 },
      (_, at): LiveLine => ({
        kind: "change",
        n: at + 1,
        change: {
          kind: "opened",
          open: {
            kind: "tool",
            item: `c${at}`,
            tool: "read",
            called: {
              kind: "program",
              does: "read",
              title: "read",
              gist: "",
              served: null,
            },
            input: { kind: "unsaid" },
            output: "",
          },
        },
      }),
    );
    await b.tell(standOf("e-1", 0, [], []), ...tools);
    expect(b.live.view()).toMatchObject({ open: [], interrupted: true });
    const again = bench();
    await settle();
    await again.tell(standOf("e-1", 0, [], []), {
      kind: "change",
      n: 1,
      change: { kind: "interrupted" },
    });
    expect(again.live.view().interrupted).toBe(true);
  });

  test("a fresh reply streams after an interruption without waiting for a completed row", async () => {
    const b = bench();
    await settle();
    await b.tell(
      standOf("e-1", 0, [PERSON], []),
      { kind: "change", n: 1, change: { kind: "interrupted" } },
      {
        kind: "change",
        n: 2,
        change: {
          kind: "opened",
          open: { kind: "message", item: "new", words: "A " },
        },
      },
      {
        kind: "change",
        n: 3,
        change: {
          kind: "grew",
          item: "new",
          grown: { kind: "words", text: "reply" },
        },
      },
    );
    expect(b.live.view()).toMatchObject({
      interrupted: false,
      open: [{ kind: "message", item: "new", words: "A reply" }],
    });
  });

  test("a reconnect can show a fresh reply even when the preceding preview is too large", async () => {
    const b = bench();
    await settle();
    const reply = { kind: "message", item: "new", words: "A reply" } as const;
    await b.tell(
      standOf(
        "e-1",
        2,
        [PERSON],
        [
          { kind: "thinking", item: "old", words: "x".repeat(PAINT_BYTES) },
          reply,
        ],
      ),
    );
    expect(b.live.view()).toMatchObject({ interrupted: false, open: [reply] });
  });

  test("a dropped line is dialled again on the old ladder, from where it left off, and says so only once the page has been away two minutes", async () => {
    const b = bench();
    await settle();
    await b.tell(standOf("e-1", 2, [PERSON], []));
    b.client.cuts("the daemon went away");
    await settle();
    expect(b.clock.pending()).toEqual([REDIAL_MS[0]!]);
    b.client.reaches(false);
    let away = 0;
    let tries = 0;
    while (away < LOST_AFTER_MS) {
      const delay = REDIAL_MS[Math.min(tries, REDIAL_MS.length - 1)]!;
      expect(b.clock.pending()).toEqual([delay]);
      expect(b.live.view().lost).toBe(false);
      b.clock.advance(delay);
      await settle();
      away += delay;
      tries += 1;
    }
    expect(b.live.view().lost).toBe(true);
    expect(
      b.client.follows
        .slice(1)
        .every(
          (ask) =>
            ask.since !== null &&
            ask.since.epoch === "e-1" &&
            ask.since.n === 2,
        ),
    ).toBe(true);
    b.client.reaches(true);
    b.clock.advance(b.clock.pending()[0]!);
    await settle();
    await b.tell(standOf("e-1", 2, [PERSON], []));
    expect(b.live.view().lost).toBe(false);
  });

  test("a page woken while it waits to dial again dials at once from where it left off; one whose line is on its way, or that stopped, is left alone", async () => {
    const b = bench();
    await settle();
    await b.tell(standOf("e-1", 2, [PERSON], []));
    b.live.wake();
    await settle();
    expect(b.client.follows).toHaveLength(1);
    b.client.cuts("the line dropped");
    await settle();
    expect(b.clock.pending()).toEqual([REDIAL_MS[0]!]);
    b.live.wake();
    b.live.wake();
    await settle();
    expect([b.clock.pending(), b.client.follows.slice(1)]).toEqual([
      [],
      [{ tendy: REED, since: { epoch: "e-1", n: 2 } }],
    ]);
    b.client.cuts("the line dropped");
    await settle();
    b.live.stop();
    b.live.wake();
    await settle();
    expect(b.client.follows).toHaveLength(2);
  });

  test("no transcript read is asked while lines arrive, and a stopped page dials nothing more", async () => {
    const b = bench();
    await settle();
    await b.tell(standOf("e-1", 0, [PERSON], []), {
      kind: "change",
      n: 1,
      change: {
        kind: "row",
        row: rowOf(1, { kind: "agent", words: "hi", ended: { kind: "whole" } }),
      },
    });
    b.live.stop();
    b.client.cuts("gone");
    await settle();
    expect([
      transcriptReads(b.client.calls),
      b.clock.pending(),
      b.client.follows.length,
    ]).toEqual([0, [], 1]);
  });

  test("a quiet conversation away two minutes is no longer lost once its line is up, though nothing new was written, and the next drop goes on from where it stood", async () => {
    const { client, daemons } = await connectedApp();
    const line = cuttable(client);
    const asked: LiveAsk[] = [];
    const clock = manualClock(0);
    const tendy = await homeTendy(daemons.daemon(0));
    const live = following(
      {
        ...line.client,
        live: (ask, signal, seen) => {
          asked.push(ask);
          return line.client.live(ask, signal, seen);
        },
      },
      tendy,
      clock,
    );
    const redialled = async (): Promise<void> => {
      clock.advance(clock.pending()[0]!);
      await settle();
    };
    await eventually(
      daemons,
      async () => live.view().transcript.kind,
      (kind) => kind === "read",
    );
    const stood = live.view();
    line.cut();
    await settle();
    while (clock.now() < LOST_AFTER_MS) {
      expect(live.view().lost).toBe(false);
      await redialled();
    }
    expect(live.view().lost).toBe(true);
    await redialled();
    expect(live.view().lost).toBe(true);

    line.mend();
    await redialled();
    await eventually(
      daemons,
      async () => live.view().lost,
      (lost) => !lost,
    );
    expect(live.view()).toEqual(stood);

    line.cut();
    await settle();
    expect(clock.pending()).toEqual([REDIAL_MS[0]!]);
    line.mend();
    await redialled();
    expect(asked.at(-1)).toEqual(asked[1]!);
    expect(asked.at(-1)!.since?.epoch).toBe(stood.epoch!);
    live.stop();
    await daemons.stop();
  });

  test("a line that cannot be followed before anything stands says why, and keeps dialling", async () => {
    const client = fakeClient({
      reachable: false,
      script: {},
      stream: [],
      live: [],
    });
    const clock = manualClock(0);
    const live = following(client, REED, clock);
    await settle();
    expect(live.view().transcript).toEqual({
      kind: "refused",
      why: "Tend is not answering",
    });
    expect(clock.pending()).toEqual([REDIAL_MS[0]!]);
    live.stop();
  });
});

const said = (n: number): Row =>
  rowOf(n, { kind: "agent", words: `row ${n}`, ended: { kind: "whole" } });

const rowsFrom = (from: number, to: number): readonly Row[] =>
  Array.from({ length: to - from }, (_, at) => said(from + at));

const pageOf = (from: number, to: number) => ({
  rows: rowsFrom(from, to),
  older: from > 0 ? { kind: "before", row: from } : null,
  newer: null,
});

const paged: Script = {
  "tendies.transcript": (input) => {
    const at = input.at;
    if (at === null) return answered(pageOf(150, 200));
    return at.kind === "before"
      ? answered(pageOf(Math.max(0, at.row - 50), at.row))
      : answered(pageOf(at.row + 1, at.row + 51));
  },
};

const pagedBench = (script: Script) => {
  const client = fakeClient({ reachable: true, script, stream: [], live: [] });
  const live = following(client, REED, manualClock(0));
  const asked = () =>
    client.calls
      .filter((call) => call.name === "tendies.transcript")
      .map((call) => (call.input as { readonly at: unknown }).at);
  const numbers = () => {
    const transcript = live.view().transcript;
    return transcript.kind === "read"
      ? transcript.rows.map((one) => one.n)
      : [];
  };
  return { client, live, asked, numbers };
};

const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from }, (_, at) => from + at);

describe("earlier messages read from the daemon", () => {
  test("earlier pages are asked with a cursor before the first row held and join in order with no row twice, until the first row says there is nothing above", async () => {
    const b = pagedBench(paged);
    await settle();
    b.client.tell(standOf("e-1", 0, rowsFrom(100, 150), []));
    expect(b.live.view().history).toEqual({
      earlier: true,
      gaps: [],
      loading: false,
      note: null,
    });
    void b.live.earlier();
    expect(b.live.view().history.loading).toBe(true);
    await settle();
    void b.live.earlier();
    await settle();
    expect([b.asked(), b.numbers()]).toEqual([
      [
        { kind: "before", row: 100 },
        { kind: "before", row: 50 },
      ],
      range(0, 150),
    ]);
    expect(b.live.view().history).toEqual({
      earlier: false,
      gaps: [],
      loading: false,
      note: null,
    });
  });

  test("a re-read after a gap on the line keeps the loaded pages that still hold, and the missing stretch is a gap read by a cursor after the row it follows", async () => {
    const b = pagedBench(paged);
    await settle();
    b.client.tell(standOf("e-1", 0, rowsFrom(100, 150), []));
    void b.live.earlier();
    await settle();
    b.client.tell({
      kind: "change",
      n: 5,
      change: { kind: "closed", item: "m" },
    });
    await settle();
    b.client.tell(standOf("e-1", 9, rowsFrom(160, 210), []));
    expect([b.numbers(), b.live.view().history.gaps]).toEqual([
      [...range(50, 150), ...range(160, 210)],
      [149],
    ]);
    void b.live.read({ kind: "after", row: 149 });
    await settle();
    expect([b.asked().at(-1), b.numbers(), b.live.view().history.gaps]).toEqual(
      [{ kind: "after", row: 149 }, range(50, 210), []],
    );
  });

  test("a conversation reset while a page was loading drops that page and says so; the rows of the new reading stand alone", async () => {
    const b = pagedBench(paged);
    await settle();
    b.client.tell(standOf("e-1", 0, rowsFrom(100, 150), []));
    void b.live.earlier();
    b.client.tell(standOf("e-2", 0, rowsFrom(0, 3), []));
    await settle();
    expect([b.numbers(), b.live.view().history.note]).toEqual([
      [0, 1, 2],
      CHANGED_WORDS,
    ]);
  });

  test("a page the daemon refuses says why and leaves the rows as they were", async () => {
    const b = pagedBench({
      "tendies.transcript": () =>
        failed(503, "machine", "the link to devbox is down"),
    });
    await settle();
    b.client.tell(standOf("e-1", 0, rowsFrom(100, 150), []));
    void b.live.earlier();
    await settle();
    expect([b.numbers(), b.live.view().history]).toEqual([
      range(100, 150),
      {
        earlier: true,
        gaps: [],
        loading: false,
        note: "Earlier messages could not be read: the link to devbox is down",
      },
    ]);
  });
});

describe("a background conversation kept warm", () => {
  test("a page that leaves keeps its line five minutes, so coming back dials nothing new; after that it stops", async () => {
    const client = fakeClient({
      reachable: true,
      script: {},
      stream: [],
      live: [],
    });
    const clock = manualClock(0);
    const first = holdLive(client, REED, clock);
    first.release();
    clock.advance(KEPT_WARM_MS - 1);
    const back = holdLive(client, REED, clock);
    expect([back.live === first.live, client.follows.length]).toEqual([
      true,
      1,
    ]);
    back.release();
    clock.advance(KEPT_WARM_MS);
    await settle();
    const later = holdLive(client, REED, clock);
    expect([later.live === first.live, client.follows.length]).toEqual([
      false,
      2,
    ]);
    later.release();
  });

  test("two pages on one Tendy share one line, and it stays while either holds it", () => {
    const client = fakeClient({
      reachable: true,
      script: {},
      stream: [],
      live: [],
    });
    const clock = manualClock(0);
    const one = holdLive(client, REED, clock);
    const two = holdLive(client, REED, clock);
    one.release();
    clock.advance(KEPT_WARM_MS * 2);
    expect([
      two.live === one.live,
      client.follows.length,
      clock.pending(),
    ]).toEqual([true, 1, []]);
    two.release();
  });
});
