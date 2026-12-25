import { describe, expect, test } from "bun:test";

import { decodeWith } from "./decode";
import {
  isLongMessage,
  LONG_PREVIEW_CHARS,
  longMessageFile,
  longPreviewOf,
} from "./long-message";
import { NOT_BASE64, PIECE_BYTES, PIECE_TOO_LARGE, uploadPiece } from "./files";
import { PROCEDURES } from "./procedures";

const base64 = (bytes: number): string =>
  Buffer.from(new Uint8Array(bytes)).toString("base64");

describe("a long message", () => {
  test("words past the draft bound once escaped are long; short words are not", () => {
    expect(isLongMessage("hello")).toBe(false);
    expect(isLongMessage("x".repeat(16 * 1024 - 2))).toBe(false);
    expect(isLongMessage("x".repeat(16 * 1024))).toBe(true);
    expect(isLongMessage("\u0001".repeat(6000))).toBe(true);
  });

  test("a long message becomes a named text file holding its exact words, and a sentence in its place", () => {
    const words = "é".repeat(20_000);
    const file = longMessageFile(words, "abc");
    expect([
      file.name,
      file.mimeType,
      file.bytes.byteLength,
      new TextDecoder().decode(file.bytes),
    ]).toEqual(["message-abc.txt", "text/plain", 40_000, words]);
    expect(file.words).toBe(
      `My message is attached as message-abc.txt. Read the complete file and respond to it. It begins:\n\n${"é".repeat(599)}…`,
    );
  });

  test("a preview is the opening of the words", () => {
    expect(longPreviewOf("short words")).toBe("short words");
    expect(longPreviewOf("y".repeat(5000))).toBe(
      `${"y".repeat(LONG_PREVIEW_CHARS - 1)}…`,
    );
  });

  test("a draft is kept up to the same bound, and one past it is refused", () => {
    const keep = PROCEDURES["tendies.keepDraft"].input;
    expect(
      decodeWith(keep, { tendy: "t-1", draft: "x".repeat(16 * 1024 - 2) }).kind,
    ).toBe("decoded");
    expect(
      decodeWith(keep, { tendy: "t-1", draft: "x".repeat(16 * 1024) }).kind,
    ).toBe("refused");
  });
});

describe("an upload", () => {
  test("a piece is at most 1 MiB of base64, and a larger one or one that is not base64 is refused in words", () => {
    const at = { tendy: "t-1", upload: "u-1", offset: 0 };
    expect(
      decodeWith(uploadPiece, { ...at, data: base64(PIECE_BYTES) }).kind,
    ).toBe("decoded");
    expect(
      decodeWith(uploadPiece, { ...at, data: base64(PIECE_BYTES + 1) }),
    ).toMatchObject({
      kind: "refused",
      why: expect.stringContaining(PIECE_TOO_LARGE),
    });
    expect(
      decodeWith(uploadPiece, { ...at, data: "not base64!" }),
    ).toMatchObject({
      kind: "refused",
      why: expect.stringContaining(NOT_BASE64),
    });
  });

  test("the five calls are addressed to the Tendy and are never kept for a machine that is away", () => {
    const names = [
      "files.begin",
      "files.append",
      "files.complete",
      "files.stop",
      "files.discard",
    ] as const;
    expect(names.map((name) => PROCEDURES[name].silent)).toEqual([
      "refused",
      "refused",
      "refused",
      "refused",
      "refused",
    ]);
    expect(
      PROCEDURES["files.discard"].addresses({
        tendy: "t-1",
        file: "f-1",
      } as never),
    ).toEqual({ kind: "tendy", tendy: "t-1" } as never);
  });

  test("a say names the files it carries, and a say without the field is refused", () => {
    const say = PROCEDURES["tendies.say"].input;
    const given = {
      tendy: "t-1",
      words: "",
      id: "say-1",
      goes: "now",
      pointed: [],
    };
    expect(decodeWith(say, { ...given, files: ["f-1.png"] }).kind).toBe(
      "decoded",
    );
    expect(decodeWith(say, given).kind).toBe("refused");
  });
});
