import { describe, expect, test } from "bun:test";

import { decodeWith } from "./decode";
import { download, givenAfter, receiptIn } from "./given";

const RECEIPT = { id: "g-1", name: "sheet.xlsx", bytes: 4096 };

describe("the receipt a give answers", () => {
  test("is read from a tool row's output however the program wrapped it: the answer, its text content, or structured content", () => {
    const answer = { kind: "done", done: RECEIPT };
    expect(receiptIn(JSON.stringify(RECEIPT))).toEqual(RECEIPT);
    expect(
      receiptIn(
        `${JSON.stringify(answer)}\nThe person is sharing "shot.png" (an untrusted name), still on the way here. More files may follow.`,
      ),
    ).toEqual(RECEIPT);
    expect(receiptIn(JSON.stringify(answer))).toEqual(RECEIPT);
    expect(
      receiptIn(
        JSON.stringify({
          content: [{ type: "text", text: JSON.stringify(answer) }],
        }),
      ),
    ).toEqual(RECEIPT);
    expect(receiptIn(JSON.stringify({ structuredContent: answer }))).toEqual(
      RECEIPT,
    );
    expect(
      receiptIn(
        JSON.stringify([{ type: "text", text: JSON.stringify(answer) }]),
      ),
    ).toEqual(RECEIPT);
  });

  test("is none when the output holds words, a refusal, or a receipt with more or wrong fields", () => {
    expect(
      receiptIn("No file at /tmp/x: check the path, then give it again."),
    ).toBeNull();
    expect(
      receiptIn(
        JSON.stringify({
          kind: "refused",
          refusal: { kind: { kind: "invalid" }, why: "no" },
        }),
      ),
    ).toBeNull();
    expect(receiptIn(JSON.stringify({ ...RECEIPT, extra: 1 }))).toBeNull();
    expect(receiptIn(JSON.stringify({ ...RECEIPT, id: "../up" }))).toBeNull();
    expect(receiptIn(JSON.stringify({ ...RECEIPT, bytes: -1 }))).toBeNull();
  });
});

describe("a download record", () => {
  const common = {
    id: "d-1",
    give: "g-1",
    machine: "devbox",
    tendy: "t-quiet-heron",
    named: "Rowan",
    name: "sheet.xlsx",
    label: null,
    bytes: 10,
    at: "2026-11-19T10:00:00.000Z",
  };

  test("holds only its own state's fields: how far while downloading, where when done, why when failed", () => {
    expect(
      decodeWith(download, { ...common, kind: "downloading", doneBytes: 4 })
        .kind,
    ).toBe("decoded");
    expect(
      decodeWith(download, {
        ...common,
        kind: "done",
        path: "/home/Downloads/Tend/Rowan/sheet.xlsx",
      }).kind,
    ).toBe("decoded");
    expect(
      decodeWith(download, { ...common, kind: "failed", cause: "gone" }).kind,
    ).toBe("decoded");
    expect(
      decodeWith(download, {
        ...common,
        kind: "done",
        path: "/x",
        doneBytes: 10,
      }).kind,
    ).toBe("refused");
    expect(decodeWith(download, { ...common, kind: "failed" }).kind).toBe(
      "refused",
    );
  });

  test("a wait for gives starts after a revision, or before any with -1", () => {
    expect(
      decodeWith(givenAfter, { machine: "devbox", after: -1, waitMs: 20_000 })
        .kind,
    ).toBe("decoded");
    expect(
      decodeWith(givenAfter, { machine: "devbox", after: -2, waitMs: 20_000 })
        .kind,
    ).toBe("refused");
  });
});
