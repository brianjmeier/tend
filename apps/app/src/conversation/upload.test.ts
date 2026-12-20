import { describe, expect, test } from "bun:test";

import {
  answered,
  fakeClient,
  waiting,
  type Script,
} from "../../../../packages/client/src/fake";
import {
  FileId,
  PIECE_BYTES,
  TendyId,
} from "../../../../packages/protocol/src/index";
import type { Picked } from "../composer/attachments";
import { base64Of, discarded, uploaded } from "./upload";

const MOSS = TendyId.spelled("t-moss");

const pickedOf = (bytes: Uint8Array): Picked => ({
  name: "notes.bin",
  mimeType: "application/octet-stream",
  sizeBytes: bytes.byteLength,
  bytes: async () => bytes,
});

const keeping = (): {
  readonly script: Script;
  readonly pieces: number[];
  readonly received: () => Uint8Array;
} => {
  const parts: Uint8Array[] = [];
  const pieces: number[] = [];
  let size = 0;
  const script: Script = {
    "files.begin": (input) => {
      size = input.sizeBytes;
      return answered({ kind: "begun", upload: "u-1" });
    },
    "files.append": (input) => {
      const piece = Uint8Array.from(Buffer.from(input.data, "base64"));
      pieces.push(piece.byteLength);
      parts.push(piece);
      return answered({
        kind: "appended",
        received: input.offset + piece.byteLength,
      });
    },
    "files.complete": () =>
      answered({
        kind: "kept",
        file: {
          id: "f-1.bin",
          name: "notes.bin",
          mimeType: "application/octet-stream",
          sizeBytes: size,
        },
      }),
  };
  return {
    script,
    pieces,
    received: () => Uint8Array.from(parts.flatMap((part) => [...part])),
  };
};

describe("a file uploaded to its Tendy's machine", () => {
  test("goes in pieces of at most 1 MiB at rising offsets and is kept byte for byte", async () => {
    const bytes = Uint8Array.from(
      { length: PIECE_BYTES * 2 + 5 },
      (_, n) => n % 251,
    );
    const { script, pieces, received } = keeping();
    const client = fakeClient({
      live: [],
      reachable: true,
      script,
      stream: [],
    });
    const answer = await uploaded(client.call, MOSS, pickedOf(bytes));
    expect(answer).toEqual({
      kind: "kept",
      file: {
        id: FileId.spelled("f-1.bin"),
        name: "notes.bin",
        mimeType: "application/octet-stream",
        sizeBytes: bytes.byteLength,
      },
    });
    expect(pieces).toEqual([PIECE_BYTES, PIECE_BYTES, 5]);
    expect(
      client.calls
        .filter((call) => call.name === "files.append")
        .map((call) => (call.input as { readonly offset: number }).offset),
    ).toEqual([0, PIECE_BYTES, PIECE_BYTES * 2]);
    expect(received()).toEqual(bytes);
  });

  test("a refusal at any step fails the upload with the daemon's words, and an away machine fails it with the link it waits for", async () => {
    const refusing = fakeClient({
      live: [],
      reachable: true,
      script: {
        "files.begin": () =>
          answered({
            kind: "refused",
            refusal: {
              kind: { kind: "invalid" },
              why: "An uploaded file cannot be empty.",
            },
          }),
      },
      stream: [],
    });
    expect(
      await uploaded(refusing.call, MOSS, pickedOf(new Uint8Array(1))),
    ).toEqual({ kind: "failed", why: "An uploaded file cannot be empty." });
    const away = fakeClient({
      live: [],
      reachable: true,
      script: { "files.begin": () => waiting("w-1", "devbox") },
      stream: [],
    });
    expect(
      await uploaded(away.call, MOSS, pickedOf(new Uint8Array(1))),
    ).toEqual({ kind: "failed", why: "It waits for the link to devbox." });
    const unread = fakeClient({
      live: [],
      reachable: true,
      script: keeping().script,
      stream: [],
    });
    const broken: Picked = {
      ...pickedOf(new Uint8Array(1)),
      bytes: async () => Promise.reject(new Error("gone from disk")),
    };
    expect(await uploaded(unread.call, MOSS, broken)).toEqual({
      kind: "failed",
      why: "Tend could not attach “notes.bin”.",
    });
  });

  test("a discard answers nothing when it went and the old words when it did not", async () => {
    const file = {
      id: FileId.spelled("f-1.txt"),
      name: "a.txt",
      mimeType: "text/plain",
      sizeBytes: 1,
    };
    const going = fakeClient({
      live: [],
      reachable: true,
      script: { "files.discard": () => answered({ kind: "discarded" }) },
      stream: [],
    });
    expect(await discarded(going.call, MOSS, file)).toBeNull();
    expect(going.calls.map((call) => call.input)).toEqual([
      { tendy: MOSS, file: file.id },
    ]);
    const stuck = fakeClient({
      live: [],
      reachable: false,
      script: {},
      stream: [],
    });
    expect(await discarded(stuck.call, MOSS, file)).toBe(
      "Tend could not discard “a.txt”.",
    );
  });

  test("bytes are written as base64 the daemon reads back", () => {
    const bytes = Uint8Array.from({ length: 70_000 }, (_, n) => (n * 7) % 256);
    expect(base64Of(bytes)).toBe(Buffer.from(bytes).toString("base64"));
  });
});
