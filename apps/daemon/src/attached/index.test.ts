import { describe, expect, test } from "bun:test";

import {
  TendyId,
  UploadId,
  type FileFacts,
  type FileId,
  type KeptFile,
} from "../../../../packages/protocol/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import type { Files } from "../../../../packages/world/src/index";
import {
  attached,
  FREE_FLOOR_BYTES,
  IDLE_UPLOAD_MS,
  QUIET_SHARE_MS,
  STORE_BYTES,
  UNSENT_KEPT_MS,
  type Attached,
} from "./index";

const UNDER = "/daemon/conversations";
const BEE = TendyId.spelled("t-bee");
const OWL = TendyId.spelled("t-owl");

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

const ONE = UploadId.spelled("upload-1");
const TWO = UploadId.spelled("upload-2");

const FOUR: FileFacts = {
  name: "a.txt",
  mimeType: "text/plain",
  sizeBytes: 4,
};

const made = (
  w: FakeWorld = fakeWorld(FAKE_START),
): { readonly w: FakeWorld; readonly store: Attached } => ({
  w,
  store: attached(w.world, UNDER),
});

const minted = { current: 0 };

const uploadId = (): UploadId => {
  minted.current += 1;
  return UploadId.spelled(`upload-of-${minted.current}`);
};

const uploaded = async (
  store: Attached,
  tendy: TendyId,
  name: string,
  mimeType: string,
  pieces: readonly string[],
): Promise<KeptFile> => {
  const size = pieces.reduce(
    (total, piece) => total + bytes(piece).byteLength,
    0,
  );
  const upload = uploadId();
  const begun = await store.begin(tendy, upload, {
    name,
    mimeType,
    sizeBytes: size,
  });
  if (begun.kind !== "begun") throw new Error(begun.refusal.why);
  let offset = 0;
  for (const piece of pieces) {
    const appended = await store.append(tendy, upload, offset, bytes(piece));
    if (appended.kind !== "appended") throw new Error(appended.refusal.why);
    offset = appended.received;
  }
  const done = await store.complete(tendy, upload);
  if (done.kind !== "kept") throw new Error(done.refusal.why);
  return done.file;
};

const why = (
  answer: { readonly kind: string } & (
    { readonly refusal: { readonly why: string } } | object
  ),
): string => ("refusal" in answer ? answer.refusal.why : answer.kind);

describe("a file given to a Tendy", () => {
  test("is uploaded in pieces and read back byte for byte from the path its Tendy is handed, under the Tendy's own folder, named by a minted id and a safe extension", async () => {
    const { w, store } = made();
    const file = await uploaded(store, BEE, "Plan.MD", "text/markdown", [
      "# Plan\n",
      "one\n",
      "two\n",
    ]);
    expect([
      file.name,
      file.mimeType,
      file.sizeBytes,
      file.id.endsWith(".md"),
    ]).toEqual(["Plan.MD", "text/markdown", 15, true]);
    const held = await store.held(BEE, [file.id]);
    if (held.kind !== "held") throw new Error(held.why);
    expect(held.files[0]!.path).toBe(`${UNDER}/t-bee/files/${file.id}`);
    expect(
      new TextDecoder().decode(await w.files.read(held.files[0]!.path)),
    ).toBe("# Plan\none\ntwo\n");
    const odd = await uploaded(store, BEE, "notes.with spaces~", "text/plain", [
      "x",
    ]);
    expect(odd.id.endsWith(".bin")).toBe(true);
  });

  test("a name or type past 255 characters or with a line break, and an empty file, are refused in the old words", async () => {
    const { store } = made();
    expect(
      why(
        await store.begin(BEE, uploadId(), {
          name: "x".repeat(256),
          mimeType: "text/plain",
          sizeBytes: 1,
        }),
      ),
    ).toBe("An uploaded file needs a file name of at most 255 characters.");
    expect(
      why(
        await store.begin(BEE, uploadId(), {
          name: "a\nb",
          mimeType: "text/plain",
          sizeBytes: 1,
        }),
      ),
    ).toBe("An uploaded file needs a file name of at most 255 characters.");
    expect(
      why(
        await store.begin(BEE, uploadId(), {
          name: "a",
          mimeType: "t".repeat(256),
          sizeBytes: 1,
        }),
      ),
    ).toBe("An uploaded file needs a MIME type of at most 255 characters.");
    expect(
      why(
        await store.begin(BEE, uploadId(), {
          name: "a",
          mimeType: "text/plain",
          sizeBytes: 0,
        }),
      ),
    ).toBe("An uploaded file cannot be empty.");
  });

  test("a piece sent again, or one past what the machine has, adds nothing and answers how much it has; one past the declared size and a completion short of it are refused, and the upload goes on", async () => {
    const { w, store } = made();
    expect(await store.begin(BEE, ONE, FOUR)).toEqual({
      kind: "begun",
      received: 0,
    });
    const appended = (offset: number, text: string) =>
      store.append(BEE, ONE, offset, bytes(text));
    expect(await appended(0, "ab")).toEqual({ kind: "appended", received: 2 });
    expect(await appended(0, "ab")).toEqual({ kind: "appended", received: 2 });
    expect(await appended(3, "d")).toEqual({ kind: "appended", received: 2 });
    expect(why(await appended(2, "cde"))).toBe(
      "The uploaded file bytes do not match its declared size.",
    );
    expect(why(await store.complete(BEE, ONE))).toBe(
      "The uploaded file bytes do not match its declared size.",
    );
    expect(await appended(2, "cd")).toEqual({ kind: "appended", received: 4 });
    const done = await store.complete(BEE, ONE);
    if (done.kind !== "kept") throw new Error("not kept");
    const held = await store.held(BEE, [done.file.id]);
    if (held.kind !== "held") throw new Error(held.why);
    expect(
      new TextDecoder().decode(await w.files.read(held.files[0]!.path)),
    ).toBe("abcd");
  });

  test("begun again under its id, an upload answers how much arrived, also from a Tend started anew, and what arrived is not asked for again", async () => {
    const { w, store } = made();
    await store.begin(BEE, ONE, FOUR);
    await store.append(BEE, ONE, 0, bytes("abc"));
    expect(await store.begin(BEE, ONE, FOUR)).toEqual({
      kind: "begun",
      received: 3,
    });
    const anew = attached(w.world, UNDER);
    await anew.sweep();
    expect(await anew.begin(BEE, ONE, FOUR)).toEqual({
      kind: "begun",
      received: 3,
    });
    expect(await anew.append(BEE, ONE, 3, bytes("d"))).toEqual({
      kind: "appended",
      received: 4,
    });
    expect((await anew.complete(BEE, ONE)).kind).toBe("kept");
  });

  test("a machine that lost the pieces answers that it has none, and takes the file from its first byte", async () => {
    const { w, store } = made();
    await store.begin(BEE, ONE, FOUR);
    await store.append(BEE, ONE, 0, bytes("abc"));
    for (const path of await w.files.list(`${UNDER}/t-bee/files`))
      await w.files.remove(path);
    expect(await store.append(BEE, ONE, 3, bytes("d"))).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "gone" },
        why: "This upload is no longer open. Attach the file again.",
      },
    });
    expect(await store.begin(BEE, ONE, FOUR)).toEqual({
      kind: "begun",
      received: 0,
    });
    expect((await store.append(BEE, ONE, 0, bytes("abcd"))).kind).toBe(
      "appended",
    );
    expect((await store.complete(BEE, ONE)).kind).toBe("kept");
  });

  test("completed again after its answer was lost, also when Tend stopped halfway through, an upload answers the same file, and begun again it has every byte", async () => {
    const { w, store } = made();
    await store.begin(BEE, ONE, FOUR);
    await store.append(BEE, ONE, 0, bytes("abcd"));
    const done = await store.complete(BEE, ONE);
    if (done.kind !== "kept") throw new Error("not kept");
    expect(await store.complete(BEE, ONE)).toEqual(done);
    expect(await store.begin(BEE, ONE, FOUR)).toEqual({
      kind: "begun",
      received: 4,
    });
    expect(await store.append(BEE, ONE, 0, bytes("abcd"))).toEqual({
      kind: "appended",
      received: 4,
    });
    await store.mark(BEE, [done.file.id], "sent");
    expect(await store.complete(BEE, ONE)).toEqual(done);

    await store.begin(BEE, TWO, FOUR);
    await store.append(BEE, TWO, 0, bytes("abcd"));
    await w.files.rename(
      `${UNDER}/t-bee/files/.upload-2.txt.part`,
      `${UNDER}/t-bee/files/upload-2.txt`,
    );
    const anew = attached(w.world, UNDER);
    await anew.sweep();
    expect((await anew.begin(BEE, TWO, FOUR)).kind).toBe("begun");
    const second = await anew.complete(BEE, TWO);
    if (second.kind !== "kept") throw new Error("not kept");
    expect((await anew.held(BEE, [second.file.id])).kind).toBe("held");
  });

  test("an upload's id is one word, and names one file: another file under it is refused", async () => {
    const { w, store } = made();
    await store.begin(BEE, ONE, FOUR);
    expect(why(await store.begin(BEE, ONE, { ...FOUR, sizeBytes: 5 }))).toBe(
      "Another file is already being uploaded under this id.",
    );
    expect(why(await store.begin(BEE, UploadId.spelled("a.b"), FOUR))).toBe(
      "An upload's id is 1 to 128 letters, digits, '_', ':' or '-', starting with a letter or digit, and no '.'.",
    );
    expect((await w.files.list(`${UNDER}/t-bee/files`)).length).toBe(1);
  });

  test("a stopped upload leaves nothing behind, whether or not it had finished or was ever begun; a file already sent stays", async () => {
    const { w, store } = made();
    await store.begin(BEE, ONE, FOUR);
    await store.append(BEE, ONE, 0, bytes("ab"));
    expect(await store.stop(BEE, ONE)).toEqual({ kind: "discarded" });
    await store.begin(BEE, TWO, FOUR);
    await store.append(BEE, TWO, 0, bytes("abcd"));
    await store.complete(BEE, TWO);
    expect(await store.stop(BEE, TWO)).toEqual({ kind: "discarded" });
    expect(await store.stop(BEE, TWO)).toEqual({ kind: "discarded" });
    expect(await w.files.list(`${UNDER}/t-bee/files`)).toEqual([]);

    await store.begin(BEE, ONE, FOUR);
    await store.append(BEE, ONE, 0, bytes("abcd"));
    const done = await store.complete(BEE, ONE);
    if (done.kind !== "kept") throw new Error("not kept");
    await store.mark(BEE, [done.file.id], "sent");
    expect(why(await store.stop(BEE, ONE))).toBe(
      "a.txt was sent, and it stays while t-bee is kept.",
    );
  });

  test("an unfinished upload is kept for 24 hours after its last piece, and then the sweep removes it", async () => {
    const { w, store } = made();
    await store.begin(BEE, ONE, FOUR);
    w.clock.advance(UNSENT_KEPT_MS - 1);
    await store.append(BEE, ONE, 0, bytes("ab"));
    w.clock.advance(UNSENT_KEPT_MS - 1);
    await store.sweep();
    expect(await store.begin(BEE, ONE, FOUR)).toEqual({
      kind: "begun",
      received: 2,
    });
    w.clock.advance(UNSENT_KEPT_MS + 1);
    await store.sweep();
    expect(await w.files.list(`${UNDER}/t-bee/files`)).toEqual([]);
  });

  test("an upload is one Tendy's: another Tendy cannot append to it, and a file kept for one is no file of another", async () => {
    const { store } = made();
    await store.begin(BEE, ONE, FOUR);
    expect(why(await store.append(OWL, ONE, 0, bytes("a")))).toBe(
      "This upload is no longer open. Attach the file again.",
    );
    const file = await uploaded(store, BEE, "b.txt", "text/plain", ["b"]);
    expect(await store.held(OWL, [file.id])).toEqual({
      kind: "refused",
      why: `Tend keeps no file ${file.id} for t-owl.`,
    });
    expect(why(await store.discard(OWL, file.id))).toBe(
      `Tend keeps no file ${file.id} for t-owl.`,
    );
  });

  test("all kept files on this daemon are at most 2 GiB, and 1 GiB is left free on the disk", async () => {
    const { store } = made();
    await uploaded(store, OWL, "a.txt", "text/plain", ["abcd"]);
    expect(
      why(
        await store.begin(BEE, uploadId(), {
          name: "big.bin",
          mimeType: "application/octet-stream",
          sizeBytes: STORE_BYTES - 3,
        }),
      ),
    ).toBe(
      "This machine's attachment storage allowance is full. Remove attachments or Tendies before uploading another file.",
    );
    expect(
      (
        await store.begin(BEE, uploadId(), {
          name: "big.bin",
          mimeType: "application/octet-stream",
          sizeBytes: STORE_BYTES - 4,
        })
      ).kind,
    ).toBe("begun");
    const low = made();
    low.w.files.spare(FREE_FLOOR_BYTES + 10);
    expect(
      why(
        await low.store.begin(BEE, uploadId(), {
          name: "c.bin",
          mimeType: "application/octet-stream",
          sizeBytes: 11,
        }),
      ),
    ).toBe(
      "This machine is too low on free storage to accept another attachment.",
    );
    expect(
      (
        await low.store.begin(BEE, uploadId(), {
          name: "c.bin",
          mimeType: "application/octet-stream",
          sizeBytes: 10,
        })
      ).kind,
    ).toBe("begun");
  });

  test("checks room in small batches, counting files with unreadable metadata and reserving space for open uploads", async () => {
    const { w, store } = made();
    await store.begin(BEE, ONE, FOUR);
    await store.append(BEE, ONE, 0, bytes("ab"));
    const damaged = 17;
    const folder = `${UNDER}/${BEE}/files`;
    for (let i = 0; i < damaged; i++) {
      w.files.place(`${folder}/.bad-${i}.txt.json`, bytes("{"));
      w.files.place(`${folder}/bad-${i}.txt`, bytes("x"));
    }

    let reading = 0;
    let peak = 0;
    const files: Files = {
      ...w.files,
      read: async (path) => {
        reading++;
        peak = Math.max(peak, reading);
        const data = await w.files.read(path);
        reading--;
        return data;
      },
    };
    const again = attached({ clock: w.clock, files }, UNDER);
    const room = STORE_BYTES - damaged - FOUR.sizeBytes;
    const exact = { ...FOUR, sizeBytes: room };
    w.files.spare(FREE_FLOOR_BYTES + room + 1);
    expect(why(await again.begin(OWL, TWO, exact))).toContain(
      "low on free storage",
    );
    w.files.spare(FREE_FLOOR_BYTES + room + 2);
    const [first, next] = await Promise.all([
      again.begin(OWL, TWO, exact),
      again.begin(BEE, uploadId(), { ...FOUR, sizeBytes: 1 }),
    ]);
    expect(first.kind).toBe("begun");
    expect(why(next)).toContain("allowance is full");
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(16);
  });

  test("a failed room check finishes its batch and reports the first error in file order", async () => {
    const { w, store } = made();
    await store.begin(BEE, ONE, FOUR);
    await store.begin(BEE, TWO, FOUR);
    await store.begin(BEE, UploadId.spelled("upload-3"), FOUR);
    const first = new Error("cannot measure the first file");
    let finished = false;
    const files: Files = {
      ...w.files,
      read: async (path) => {
        if (path.endsWith(".upload-2.txt.json"))
          throw new Error("cannot read the second file");
        return w.files.read(path);
      },
      size: async (path) => {
        if (path.endsWith(".upload-1.txt.part")) throw first;
        const size = await w.files.size(path);
        if (path.endsWith("/upload-3.txt")) finished = true;
        return size;
      },
    };
    const again = attached({ clock: w.clock, files }, UNDER);

    await expect(again.begin(OWL, uploadId(), FOUR)).rejects.toBe(first);
    expect(finished).toBe(true);
  });

  test("an upload nobody goes on with makes way for a file that needs its room, once it has been still for ten minutes, and starts over when its sender is back", async () => {
    const { w, store } = made();
    const half = { ...FOUR, sizeBytes: STORE_BYTES - 1 };
    await store.begin(BEE, ONE, half);
    await store.append(BEE, ONE, 0, bytes("ab"));
    w.clock.advance(IDLE_UPLOAD_MS);
    expect((await store.begin(OWL, TWO, FOUR)).kind).toBe("refused");
    w.clock.advance(1);
    expect((await store.begin(OWL, TWO, FOUR)).kind).toBe("begun");
    expect((await store.append(BEE, ONE, 2, bytes("c"))).kind).toBe("refused");
    await store.stop(OWL, TWO);
    expect(await store.begin(BEE, ONE, half)).toEqual({
      kind: "begun",
      received: 0,
    });
  });

  test("taken off the box, an unsent file goes at once", async () => {
    const { w, store } = made();
    const file = await uploaded(store, BEE, "a.txt", "text/plain", ["a"]);
    expect(await store.discard(BEE, file.id)).toEqual({ kind: "discarded" });
    expect(await w.files.list(`${UNDER}/t-bee/files`)).toEqual([]);
    expect((await store.held(BEE, [file.id])).kind).toBe("refused");
  });

  test("the sweep removes a file never sent 24 hours after its upload, and spares sent files and files waiting behind Restore", async () => {
    const { w, store } = made();
    const unsent = await uploaded(store, BEE, "u.txt", "text/plain", ["u"]);
    const sent = await uploaded(store, BEE, "s.txt", "text/plain", ["s"]);
    const back = await uploaded(store, OWL, "b.txt", "text/plain", ["b"]);
    await store.mark(BEE, [sent.id], "sent");
    await store.mark(OWL, [back.id], "back");
    w.clock.advance(UNSENT_KEPT_MS - 1);
    await store.sweep();
    expect((await store.held(BEE, [unsent.id])).kind).toBe("held");
    w.clock.advance(2);
    await store.sweep();
    expect([
      (await store.held(BEE, [unsent.id])).kind,
      (await store.held(BEE, [sent.id])).kind,
      (await store.held(OWL, [back.id])).kind,
    ]).toEqual(["refused", "held", "held"]);
  });

  test("a store opened again over the same folder keeps every file and what it knew of them", async () => {
    const w = fakeWorld(FAKE_START);
    const first = attached(w.world, UNDER);
    const file = await uploaded(first, BEE, "a.png", "image/png", ["png"]);
    await first.mark(BEE, [file.id], "sent");
    const again = attached(w.world, UNDER);
    expect(await again.held(BEE, [file.id])).toEqual({
      kind: "held",
      files: [{ ...file, path: `${UNDER}/t-bee/files/${file.id}` }],
    });
    w.clock.advance(UNSENT_KEPT_MS * 2);
    await again.sweep();
    expect((await again.held(BEE, [file.id])).kind).toBe("held");
  });

  test("a delivery's files carry their paths, and images of at most 8 MiB carry their bytes while those inlined total at most 32 MiB", async () => {
    const { store } = made();
    const doc = await uploaded(store, BEE, "a.txt", "text/plain", ["words"]);
    const image = await uploaded(store, BEE, "dot.png", "image/png", [
      "\u0001\u0002\u0003",
    ]);
    const ready = await store.prepare(BEE, [doc, image]);
    expect(ready).toEqual({
      kind: "ready",
      attachments: [
        {
          name: "a.txt",
          mimeType: "text/plain",
          sizeBytes: 5,
          path: `${UNDER}/t-bee/files/${doc.id}`,
          base64: null,
        },
        {
          name: "dot.png",
          mimeType: "image/png",
          sizeBytes: 3,
          path: `${UNDER}/t-bee/files/${image.id}`,
          base64: "AQID",
        },
      ],
    });
    const kept = (id: string, sizeBytes: number): KeptFile => ({
      id: id as FileId,
      name: id,
      mimeType: "image/png",
      sizeBytes,
    });
    expect(
      store.inlines([
        kept("a", 9 * 1024 * 1024),
        kept("b", 8 * 1024 * 1024),
        kept("c", 8 * 1024 * 1024),
        kept("d", 8 * 1024 * 1024),
        kept("e", 8 * 1024 * 1024),
        kept("f", 1),
      ]),
    ).toEqual([false, true, true, true, true, false]);
  });
});

describe("files a person has sent whose words are not here yet", () => {
  const PICTURE = { name: "shot.png", mimeType: "image/png", sizeBytes: 4 };
  const begins = async (store: Attached, upload = uploadId()) => {
    const begun = await store.begin(BEE, upload, PICTURE);
    if (begun.kind !== "begun") throw new Error(begun.refusal.why);
    return upload;
  };
  const sends = async (
    store: Attached,
    stops: number,
    upload = uploadId(),
  ): Promise<UploadId> => {
    await store.sending(BEE, await begins(store, upload), stops);
    return upload;
  };
  const whole = async (store: Attached, upload: UploadId): Promise<FileId> => {
    await store.append(BEE, upload, 0, bytes("four"));
    const done = await store.complete(BEE, upload);
    if (done.kind !== "kept") throw new Error(done.refusal.why);
    return done.file.id;
  };
  const names = (store: Attached, tendy: TendyId) =>
    store.onTheirWay(tendy).map((one) => one.name);

  test("are on their way from when they are said to be sent until their words arrive, for their own Tendy alone; a file only put in the message box is not", async () => {
    const { store } = made();
    await begins(store);
    expect(names(store, BEE)).toEqual([]);
    const upload = await sends(store, 0);
    expect([names(store, BEE), names(store, OWL)]).toEqual([["shot.png"], []]);
    const file = await whole(store, upload);
    expect(names(store, BEE)).toEqual(["shot.png"]);
    store.arrived([file]);
    expect(names(store, BEE)).toEqual([]);
  });

  test("are no longer on their way once they are stopped or go quiet, and are again when their sender goes on", async () => {
    const { w, store } = made();
    await store.stop(BEE, await sends(store, 0));
    expect(names(store, BEE)).toEqual([]);
    const upload = await sends(store, 0);
    w.clock.advance(QUIET_SHARE_MS + 1);
    expect(names(store, BEE)).toEqual([]);
    await sends(store, 0, upload);
    expect(names(store, BEE)).toEqual(["shot.png"]);
  });

  test("were sent when the first of them set out, however often their upload is begun again, until they are handed over; of one Tend did not see set out, that is not known", async () => {
    const { store } = made();
    const one = await sends(store, 1);
    await sends(store, 3, one);
    const files = [
      await whole(store, one),
      await whole(store, await sends(store, 2)),
    ];
    const boxed = await uploaded(store, BEE, "b.png", "image/png", ["four"]);
    expect([
      store.stopsWhenSent(files),
      store.stopsWhenSent([...files, boxed.id]),
    ]).toEqual([1, null]);
    await store.mark(BEE, files, "sent");
    await sends(store, 4, one);
    expect([store.stopsWhenSent(files), names(store, BEE)]).toEqual([null, []]);
  });

  test("begun before Tend last started, are on their way again, and how often the person had pressed Stop is not known", async () => {
    const { w, store } = made();
    const upload = await sends(store, 0);
    const anew = attached(w.world, UNDER);
    await sends(anew, 0, upload);
    expect(names(anew, BEE)).toEqual(["shot.png"]);
    expect(anew.stopsWhenSent([await whole(anew, upload)])).toBeNull();
  });

  test("begun again after their pieces made way for another file, or were swept, were still sent when they first set out; taken back and sent anew, they are sent then", async () => {
    const { w, store } = made();
    const upload = await sends(store, 0);
    const gone = async (): Promise<void> => {
      w.clock.advance(IDLE_UPLOAD_MS + 1);
      await store.begin(OWL, ONE, { ...FOUR, sizeBytes: STORE_BYTES });
      await store.stop(OWL, ONE);
    };
    await gone();
    expect(await w.files.list(`${UNDER}/t-bee/files`)).toEqual([]);
    await sends(store, 1, upload);
    w.clock.advance(UNSENT_KEPT_MS + 1);
    await store.sweep();
    await sends(store, 2, upload);
    expect(store.stopsWhenSent([await whole(store, upload)])).toBe(0);
    await store.stop(BEE, upload);
    await sends(store, 3, upload);
    expect(store.stopsWhenSent([await whole(store, upload)])).toBe(3);
    w.clock.advance(UNSENT_KEPT_MS + 1);
    await store.sweep();
    await store.stop(BEE, upload);
    await sends(store, 4, upload);
    expect(store.stopsWhenSent([await whole(store, upload)])).toBe(4);

    const before = await sends(store, 0);
    const anew = attached(w.world, UNDER);
    w.clock.advance(IDLE_UPLOAD_MS + 1);
    await anew.begin(OWL, TWO, { ...FOUR, sizeBytes: STORE_BYTES - 4 });
    await anew.stop(OWL, TWO);
    await sends(anew, 1, before);
    expect(anew.stopsWhenSent([await whole(anew, before)])).toBeNull();
  });
});
