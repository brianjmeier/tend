import { describe, expect, test } from "bun:test";

import { decodeWith } from "./decode";
import { liveAsk, liveLine, type LiveLine } from "./live";

const decoded = (line: unknown) => decodeWith(liveLine, line);

const PAGE = {
  rows: [
    {
      n: 0,
      at: "2026-11-18T09:00:00.000Z",
      row: {
        kind: "person",
        words: "put jam on the shelf",
        id: "say-1",
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
    },
  ],
  older: null,
  newer: null,
};

describe("a line of a Tendy's changes", () => {
  test("first says where things stand: the epoch, the number it stands at, the last page and every open item", () => {
    const stand: LiveLine = {
      kind: "stand",
      epoch: "e-1",
      n: 7,
      page: PAGE as never,
      open: [
        { kind: "thinking", item: "m.0", words: "The shelf" },
        { kind: "message", item: "m.1", words: "Jam is" },
        {
          kind: "tool",
          item: "call_1",
          tool: "Bash",
          called: {
            kind: "program",
            does: "shell",
            title: "Bash",
            gist: "ls",
            served: null,
          },
          input: { kind: "said", input: { command: "ls" } },
          output: "a.ts\n",
        },
      ],
      queued: [
        {
          id: "say-2" as never,
          words: "and the honey",
          files: [],
          pointed: [],
          waits: { kind: "queued" },
          from: { kind: "person" },
          about: { kind: "nothing" },
        },
      ],
    };
    expect(decoded(stand)).toEqual({ kind: "decoded", value: stand });
    expect(decoded({ ...stand, n: -1 }).kind).toBe("refused");
  });

  test("then numbers each change: a row closed, an item opened, an item grown in words, arguments, output or output replaced, an item closed, and a live tail interrupted, and the queue told whole", () => {
    const changes = [
      { kind: "row", row: PAGE.rows[0] },
      { kind: "opened", open: { kind: "message", item: "m.1", words: "" } },
      { kind: "grew", item: "m.1", grown: { kind: "words", text: "Jam " } },
      {
        kind: "grew",
        item: "call_1",
        grown: { kind: "input", input: { command: "ls" } },
      },
      {
        kind: "grew",
        item: "call_1",
        grown: { kind: "output", text: "a.ts\n" },
      },
      {
        kind: "grew",
        item: "call_1",
        grown: { kind: "replaced", text: "a.ts\nb.ts\n" },
      },
      { kind: "closed", item: "m.1" },
      { kind: "interrupted" },
      {
        kind: "queued",
        queued: [
          {
            id: "say-2",
            words: "and the honey",
            files: [],
            pointed: [],
            waits: { kind: "steering" },
            from: { kind: "person" },
            about: { kind: "nothing" },
          },
        ],
      },
    ];
    expect(
      changes.map(
        (change, n) => decoded({ kind: "change", n: n + 1, change }).kind,
      ),
    ).toEqual(changes.map(() => "decoded"));
    expect(
      decoded({
        kind: "change",
        n: 1,
        change: {
          kind: "grew",
          item: "m.1",
          grown: { kind: "shrank", text: "" },
        },
      }).kind,
    ).toBe("refused");
    expect(
      decoded({ kind: "change", change: { kind: "closed", item: "m.1" } }).kind,
    ).toBe("refused");
  });

  test("says which of the person's messages wait queued or are being steered, each by the id its page sent it under, and nothing else", () => {
    const queued = (one: unknown) =>
      decoded({
        kind: "change",
        n: 1,
        change: { kind: "queued", queued: [one] },
      }).kind;
    expect([
      queued({
        id: "say-2",
        words: "x",
        files: [],
        pointed: [],
        waits: { kind: "queued" },
        from: { kind: "person" },
        about: { kind: "nothing" },
      }),
      queued({
        id: "say-2",
        words: "x",
        files: [],
        pointed: [],
        waits: "sent",
        from: { kind: "person" },
      }),
      queued({ words: "x", files: [], pointed: [], waits: { kind: "queued" } }),
    ]).toEqual(["decoded", "refused", "refused"]);
    const { queued: _queued, ...without } = {
      kind: "stand",
      epoch: "e-1",
      n: 0,
      page: PAGE,
      open: [],
      queued: [],
    };
    expect(decoded(without).kind).toBe("refused");
  });

  test("is asked for from the start, or from where a reader stood", () => {
    expect(decodeWith(liveAsk, { tendy: "t-moss", since: null }).kind).toBe(
      "decoded",
    );
    expect(
      decodeWith(liveAsk, { tendy: "t-moss", since: { epoch: "e-1", n: 7 } })
        .kind,
    ).toBe("decoded");
    expect(decodeWith(liveAsk, { tendy: "t-moss" }).kind).toBe("refused");
  });
});
