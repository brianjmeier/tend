import "../../test-support/dom";

import { describe, expect, test } from "bun:test";

import {
  FileId,
  UploadId,
  type KeptFile,
} from "../../../../packages/protocol/src/index";
import {
  admit,
  attaching,
  attachmentLabel,
  failureWords,
  pastedFiles,
  pickedOf,
  pickFilesIn,
  readyFiles,
  withoutFailed,
  type Picked,
  type Slot,
} from "./attachments";

const file = (name: string, type: string, bytes: number): File =>
  new File([new Uint8Array(bytes)], name, { type });

const read = async (one: Blob): Promise<Uint8Array> =>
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
  piece: async () => "AAAA",
  blob: null,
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
      await nameless.picked.piece(1, 2),
    ]).toEqual(["file", "application/octet-stream", 3, "AAA="]);
    expect(
      pickedOf(file("big.txt", "text/plain", 9 * 1024 * 1024), read).kind,
    ).toBe("picked");
  });

  test("sends just the requested bytes from a binary view, including the short last piece", async () => {
    const bytes = Uint8Array.from({ length: 65_540 }, (_, i) => i % 256);
    const view = bytes.subarray(1, -1);
    const picked = pickedOf(new File([view], "fern.bin"), async (blob) => {
      const padded = new Uint8Array(blob.size + 2);
      padded.set(await read(blob), 1);
      return padded.subarray(1, -1);
    });
    if (picked.kind !== "picked") throw new Error("refused");
    expect(await picked.picked.piece(0, 65_536)).toBe(
      Buffer.from(view.subarray(0, 65_536)).toString("base64"),
    );
    expect(await picked.picked.piece(65_536, 65_536)).toBe("AQI=");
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
  const first: Slot = {
    kind: "attached",
    key: "f-1",
    file: kept("f-1", "a.txt", 3),
    picked: null,
  };
  const coming = attaching(UploadId.spelled("k-2"), picked("b.txt"));

  test("is ready only when every slot has attached", () => {
    expect(readyFiles([first, coming])).toBeNull();
    const landed: Slot = {
      kind: "attached",
      key: coming.key,
      file: kept("f-2", "b.txt", 3),
      picked: coming.picked,
    };
    expect(readyFiles([first, landed])?.map((one) => String(one.id))).toEqual([
      "f-1",
      "f-2",
    ]);
  });

  test("a failed slot says why in the old words, and is dropped by Send without it", () => {
    const failed: Slot = {
      kind: "failed",
      key: coming.key,
      picked: coming.picked,
      why: "the disk is full",
    };
    expect(failureWords([first, failed])).toBe(
      "“b.txt” did not attach: the disk is full",
    );
    expect(withoutFailed([first, failed])).toEqual([first]);
  });
});

describe("picking files to attach", () => {
  const opened = async () => {
    const shown: HTMLInputElement[] = [];
    const picked = await pickFilesIn({
      createElement: (tag: string) => {
        const input = document.createElement(tag);
        input.click = () => {
          shown.push(input as HTMLInputElement);
          input.dispatchEvent(new window.Event("cancel"));
        };
        return input;
      },
    } as Pick<Document, "createElement">)();
    return { picked, shown };
  };

  test("opens one file input that takes many files of any kind and never asks for the camera", async () => {
    const { picked, shown } = await opened();
    expect(picked).toEqual([]);
    expect(
      shown.map((input) => [
        input.type,
        input.multiple,
        input.accept,
        input.hasAttribute("capture"),
      ]),
    ).toEqual([["file", true, "", false]]);
  });
});
