import { describe, expect, test } from "bun:test";

import {
  TendyId,
  type FileId,
  type KeptFile,
} from "../../../../packages/protocol/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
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

const made = (
  w: FakeWorld = fakeWorld(FAKE_START),
): { readonly w: FakeWorld; readonly store: Attached } => ({
  w,
  store: attached(w.world, UNDER),
});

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
  const begun = await store.begin(tendy, { name, mimeType, sizeBytes: size });
  if (begun.kind !== "begun") throw new Error(begun.refusal.why);
  let offset = 0;
  for (const piece of pieces) {
    const appended = await store.append(
      tendy,
      begun.upload,
      offset,
      bytes(piece),
    );
    if (appended.kind !== "appended") throw new Error(appended.refusal.why);
    offset = appended.received;
  }
  const done = await store.complete(tendy, begun.upload);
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
        await store.begin(BEE, {
          name: "x".repeat(256),
          mimeType: "text/plain",
          sizeBytes: 1,
        }),
      ),
    ).toBe("An uploaded file needs a file name of at most 255 characters.");
    expect(
      why(
        await store.begin(BEE, {
          name: "a\nb",
          mimeType: "text/plain",
          sizeBytes: 1,
        }),
      ),
    ).toBe("An uploaded file needs a file name of at most 255 characters.");
    expect(
      why(
        await store.begin(BEE, {
          name: "a",
          mimeType: "t".repeat(256),
          sizeBytes: 1,
        }),
      ),
    ).toBe("An uploaded file needs a MIME type of at most 255 characters.");
    expect(
      why(
        await store.begin(BEE, {
          name: "a",
          mimeType: "text/plain",
          sizeBytes: 0,
        }),
      ),
    ).toBe("An uploaded file cannot be empty.");
  });

  test("a piece at the wrong offset, or one past the declared size, ends the upload in words; a completion short of the size is refused", async () => {
    const { store } = made();
    const begun = await store.begin(BEE, {
      name: "a.txt",
      mimeType: "text/plain",
      sizeBytes: 4,
    });
    if (begun.kind !== "begun") throw new Error("not begun");
    expect(why(await store.append(BEE, begun.upload, 2, bytes("ab")))).toBe(
      "This upload expected bytes from offset 0, not 2.",
    );
    expect(why(await store.append(BEE, begun.upload, 0, bytes("ab")))).toBe(
      "This upload is no longer open. Attach the file again.",
    );
    const again = await store.begin(BEE, {
      name: "a.txt",
      mimeType: "text/plain",
      sizeBytes: 4,
    });
    if (again.kind !== "begun") throw new Error("not begun");
    expect(why(await store.append(BEE, again.upload, 0, bytes("abcde")))).toBe(
      "The uploaded file bytes do not match its declared size.",
    );
    const short = await store.begin(BEE, {
      name: "a.txt",
      mimeType: "text/plain",
      sizeBytes: 4,
    });
    if (short.kind !== "begun") throw new Error("not begun");
    await store.append(BEE, short.upload, 0, bytes("ab"));
    expect(why(await store.complete(BEE, short.upload))).toBe(
      "The uploaded file bytes do not match its declared size.",
    );
  });

  test("an upload idle for ten minutes is dropped", async () => {
    const { w, store } = made();
    const begun = await store.begin(BEE, {
      name: "a.txt",
      mimeType: "text/plain",
      sizeBytes: 4,
    });
    if (begun.kind !== "begun") throw new Error("not begun");
    await store.append(BEE, begun.upload, 0, bytes("ab"));
    w.clock.advance(IDLE_UPLOAD_MS - 1);
    expect((await store.append(BEE, begun.upload, 2, bytes("c"))).kind).toBe(
      "appended",
    );
    w.clock.advance(IDLE_UPLOAD_MS + 1);
    expect(why(await store.append(BEE, begun.upload, 3, bytes("d")))).toBe(
      "This upload is no longer open. Attach the file again.",
    );
    expect(await w.files.list(`${UNDER}/t-bee/files`)).toEqual([]);
  });

  test("an upload is one Tendy's: another Tendy cannot append to it, and a file kept for one is no file of another", async () => {
    const { store } = made();
    const begun = await store.begin(BEE, {
      name: "a.txt",
      mimeType: "text/plain",
      sizeBytes: 1,
    });
    if (begun.kind !== "begun") throw new Error("not begun");
    expect(why(await store.append(OWL, begun.upload, 0, bytes("a")))).toBe(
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
        await store.begin(BEE, {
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
        await store.begin(BEE, {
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
        await low.store.begin(BEE, {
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
        await low.store.begin(BEE, {
          name: "c.bin",
          mimeType: "application/octet-stream",
          sizeBytes: 10,
        })
      ).kind,
    ).toBe("begun");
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
  const picture = { name: "shot.png", mimeType: "image/png", sizeBytes: 4 };
  const begins = async (store: Attached) => {
    const begun = await store.begin(BEE, picture);
    if (begun.kind !== "begun") throw new Error(begun.refusal.why);
    return begun.upload;
  };
  const names = (store: Attached, tendy: TendyId) =>
    store.onTheirWay(tendy).map((one) => one.name);

  test("are on their way from when they are said to be sent until their words arrive, for their own Tendy alone; a file only put in the message box is not", async () => {
    const { store } = made();
    await begins(store);
    expect(names(store, BEE)).toEqual([]);
    const upload = await begins(store);
    store.sending(BEE, upload, 0);
    expect([names(store, BEE), names(store, OWL)]).toEqual([["shot.png"], []]);
    await store.append(BEE, upload, 0, bytes("four"));
    const whole = await store.complete(BEE, upload);
    if (whole.kind !== "kept") throw new Error(whole.refusal.why);
    expect(names(store, BEE)).toEqual(["shot.png"]);
    store.arrived([whole.file.id]);
    expect(names(store, BEE)).toEqual([]);
  });

  test("are no longer on their way once their upload breaks or goes quiet", async () => {
    const { w, store } = made();
    const broken = await begins(store);
    store.sending(BEE, broken, 0);
    await store.append(BEE, broken, 0, bytes("too many"));
    expect(names(store, BEE)).toEqual([]);
    store.sending(BEE, await begins(store), 0);
    w.clock.advance(QUIET_SHARE_MS + 1);
    expect(names(store, BEE)).toEqual([]);
  });

  test("sent again after a try that broke off, are one file, and gone once that one's words arrive", async () => {
    const { store } = made();
    store.sending(BEE, await begins(store), 0);
    const again = await begins(store);
    store.sending(BEE, again, 0);
    expect(names(store, BEE)).toEqual(["shot.png"]);
    await store.append(BEE, again, 0, bytes("four"));
    const whole = await store.complete(BEE, again);
    if (whole.kind !== "kept") throw new Error(whole.refusal.why);
    store.arrived([whole.file.id]);
    expect(names(store, BEE)).toEqual([]);
  });

  test("were sent when the first of them set out, until they are handed over; of one Tend did not see set out, that is not known", async () => {
    const { store } = made();
    const sends = async (stops: number) => {
      const upload = await begins(store);
      store.sending(BEE, upload, stops);
      await store.append(BEE, upload, 0, bytes("four"));
      const whole = await store.complete(BEE, upload);
      if (whole.kind !== "kept") throw new Error(whole.refusal.why);
      return whole.file.id;
    };
    const files = [await sends(1), await sends(2)];
    const boxed = await uploaded(store, BEE, "b.png", "image/png", ["four"]);
    expect([
      store.stopsWhenSent(files),
      store.stopsWhenSent([...files, boxed.id]),
    ]).toEqual([1, null]);
    await store.mark(BEE, files, "sent");
    expect(store.stopsWhenSent(files)).toBeNull();
  });
});
