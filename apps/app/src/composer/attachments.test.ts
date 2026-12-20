import "../../test-support/dom";

import { describe, expect, test } from "bun:test";

import { FileId, type KeptFile } from "../../../../packages/protocol/src/index";
import {
  admit,
  attachmentLabel,
  failureWords,
  pastedFiles,
  pickedOf,
  readyFiles,
  slotsLanded,
  slotsRetried,
  withoutFailed,
  type Picked,
  type Slot,
} from "./attachments";

const file = (name: string, type: string, bytes: number): File =>
  new File([new Uint8Array(bytes)], name, { type });

const read = async (one: File): Promise<Uint8Array> =>
  new Uint8Array(await one.arrayBuffer());

const kept = (id: string, name: string, sizeBytes: number): KeptFile => ({
  id: FileId.spelled(id),
  name,
  mimeType: "text/plain",
  sizeBytes,
});

const picked = (name: string): Picked => ({
  name,
  mimeType: "text/plain",
  sizeBytes: 3,
  bytes: async () => new Uint8Array(3),
});

describe("what the box admits", () => {
  test("at most four images and eight files, counting what the box already holds, and says how many it refused", () => {
    const images = [1, 2, 3].map((n) => file(`${n}.png`, "image/png", 10));
    const docs = [1, 2, 3, 4, 5].map((n) => file(`${n}.txt`, "text/plain", 10));
    const first = admit([...images, ...docs], { files: 2, images: 2 });
    expect([
      first.chosen.map((one) => one.name),
      first.refusedImages,
      first.refusedFiles,
    ]).toEqual([["1.png", "2.png", "1.txt", "2.txt", "3.txt", "4.txt"], 1, 1]);
    expect(admit(docs, { files: 8, images: 0 })).toEqual({
      chosen: [],
      refusedImages: 0,
      refusedFiles: 5,
    });
  });

  test("an empty file and an image of 8 MiB or more are refused in the old words; a nameless file is 'file' of type application/octet-stream", async () => {
    expect(pickedOf(file("empty.txt", "text/plain", 0), read)).toEqual({
      kind: "refused",
      why: "“empty.txt” is empty.",
    });
    expect(
      pickedOf(file("big.png", "image/png", 8 * 1024 * 1024 + 1), read),
    ).toEqual({
      kind: "refused",
      why: "“big.png” must be an image under 8 MiB.",
    });
    const nameless = pickedOf(file("", "", 3), read);
    if (nameless.kind !== "picked") throw new Error("refused");
    expect([
      nameless.picked.name,
      nameless.picked.mimeType,
      nameless.picked.sizeBytes,
      (await nameless.picked.bytes()).byteLength,
    ]).toEqual(["file", "application/octet-stream", 3, 3]);
    expect(
      pickedOf(file("big.txt", "text/plain", 9 * 1024 * 1024), read).kind,
    ).toBe("picked");
  });

  test("a chip reads the file's name and its size in kilobytes, at least one", () => {
    expect(attachmentLabel({ name: "notes.md", sizeBytes: 10 })).toBe(
      "notes.md · 1kb",
    );
    expect(
      attachmentLabel({ name: "plan.pdf", sizeBytes: 5 * 1024 + 700 }),
    ).toBe("plan.pdf · 6kb");
  });

  test("a paste carries only its file items", () => {
    const one = file("a.png", "image/png", 3);
    expect(
      pastedFiles([
        { kind: "string", getAsFile: () => null },
        { kind: "file", getAsFile: () => one },
      ]),
    ).toEqual([one]);
  });
});

describe("a send while files still attach", () => {
  const slots: readonly Slot[] = [
    { kind: "attached", key: "f-1", file: kept("f-1", "a.txt", 3) },
    { kind: "attaching", key: "k-2", picked: picked("b.txt") },
    { kind: "attaching", key: "k-3", picked: picked("c.txt") },
  ];

  test("is ready only when every slot has attached", () => {
    expect(readyFiles(slots)).toBeNull();
    const landed = slotsLanded(
      slotsLanded(slots, "k-2", {
        kind: "kept",
        file: kept("f-2", "b.txt", 3),
      }),
      "k-3",
      { kind: "kept", file: kept("f-3", "c.txt", 3) },
    );
    expect(readyFiles(landed)?.map((one) => String(one.id))).toEqual([
      "f-1",
      "f-2",
      "f-3",
    ]);
  });

  test("a failed slot says why in the old words, is attaching again on Retry, and is dropped by Send without it", () => {
    const failing = slotsLanded(slots, "k-2", {
      kind: "failed",
      why: "the disk is full",
    });
    expect(failureWords(failing)).toBe(
      "“b.txt” did not attach: the disk is full",
    );
    expect(
      slotsRetried(failing, "k-2", "k-9").map((slot) => [slot.kind, slot.key]),
    ).toEqual([
      ["attached", "f-1"],
      ["attaching", "k-9"],
      ["attaching", "k-3"],
    ]);
    expect(withoutFailed(failing).map((slot) => slot.key)).toEqual([
      "f-1",
      "k-3",
    ]);
  });
});
