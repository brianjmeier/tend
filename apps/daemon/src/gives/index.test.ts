import { describe, expect, test } from "bun:test";

import { TendyId, type Answer } from "../../../../packages/protocol/src/index";
import { fakeWorld, type FakeWorld } from "../../../../packages/world/src/fake";
import { FileError, type Files } from "../../../../packages/world/src/index";
import { openWriter, type Writer } from "../state/index";
import { FREE_FLOOR_BYTES } from "../attached/index";
import { gives, type Gives } from "./index";

const UNDER = "/under/conversations";
const STATE = "/under/state";
const HERON = TendyId.spelled("t-quiet-heron");
const WREN = TendyId.spelled("t-brisk-wren");
const GIB = 1024 * 1024 * 1024;

const bytes = (words: string): Uint8Array => new TextEncoder().encode(words);
const words = (held: Uint8Array): string => new TextDecoder().decode(held);

type Held = {
  readonly fake: FakeWorld;
  readonly writer: Writer;
  readonly kept: Gives;
};

const writerOf = async (fake: FakeWorld): Promise<Writer> => {
  const opened = await openWriter(fake.world, STATE, "the gives test");
  if (opened.kind !== "opened")
    throw new Error(`the state did not open: ${opened.kind}`);
  return opened.writer;
};

const held = async (files: (fake: FakeWorld) => Files): Promise<Held> => {
  const fake = fakeWorld(Date.UTC(2026, 10, 19, 10));
  const writer = await writerOf(fake);
  const kept = gives({
    world: { ...fake.world, files: files(fake) },
    under: UNDER,
    writer,
  });
  await kept.start();
  return { fake, writer, kept };
};

const plain = (fake: FakeWorld): Files => fake.files;

const why = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.why : JSON.stringify(answer);

const receipt = (
  answer: Answer,
): { readonly id: string; readonly name: string; readonly bytes: number } => {
  if (answer.kind !== "done")
    throw new Error(`the give was not done: ${JSON.stringify(answer)}`);
  return answer.done as never;
};

const sized = (files: Files, path: string, size: number): Files => ({
  ...files,
  kind: async (asked) =>
    asked === path ? { kind: "file" } : files.kind(asked),
  size: async (asked) => (asked === path ? size : files.size(asked)),
});

describe("a give", () => {
  test("refuses a directory and says to zip it first", async () => {
    const { fake, kept } = await held(plain);
    await fake.files.createDirAll("/work/out");
    expect(why(await kept.give(HERON, "quiet heron", "/work/out", null))).toBe(
      "/work/out is a folder; zip it first (zip -r out.zip folder), then give the zip.",
    );
  });

  test("refuses a missing file and names the path to check", async () => {
    const { kept } = await held(plain);
    expect(
      why(await kept.give(HERON, "quiet heron", "/work/none.csv", null)),
    ).toBe("No file at /work/none.csv: check the path, then give it again.");
  });

  test("refuses a file over 1 GB and says to split or compress it", async () => {
    const { kept } = await held((fake) =>
      sized(fake.files, "/work/huge.bin", GIB + 1),
    );
    expect(
      why(await kept.give(HERON, "quiet heron", "/work/huge.bin", null)),
    ).toBe(
      "/work/huge.bin is 1.0 GB, over 1 GB: split it or compress it, then give the parts.",
    );
  });

  test("a file that grows past 1 GB between the check and the copy is refused and leaves no copy", async () => {
    const { fake, kept } = await held((fake) => ({
      ...fake.files,
      copyPrivate: async (_from, _to, most) => ({ kind: "over", most }),
    }));
    await fake.files.writeAtomic("/work/growing.log", bytes("small for now"));
    expect(
      why(await kept.give(HERON, "quiet heron", "/work/growing.log", null)),
    ).toBe(
      "/work/growing.log grew past 1 GB while Tend copied it: split it or compress it, then give the parts.",
    );
    expect(kept.listing().files).toEqual([]);
    expect(
      await fake.files.list(`${UNDER}/${HERON}/given`).catch(() => []),
    ).toEqual([]);
  });

  test("refuses a relative path and asks for an absolute one", async () => {
    const { kept } = await held(plain);
    expect(
      why(await kept.give(HERON, "quiet heron", "out/sheet.csv", null)),
    ).toBe(
      'Give the file\'s absolute path, such as /tmp/out/sheet.xlsx; "out/sheet.csv" is relative.',
    );
  });

  test("refuses a label that is not one line of at most 200 characters", async () => {
    const { fake, kept } = await held(plain);
    await fake.files.writeAtomic("/work/sheet.csv", bytes("a"));
    const refused = [
      await kept.give(HERON, "quiet heron", "/work/sheet.csv", "x".repeat(201)),
      await kept.give(HERON, "quiet heron", "/work/sheet.csv", "two\nlines"),
    ].map(why);
    expect(refused).toEqual([
      "A label is one line of at most 200 characters.",
      "A label is one line of at most 200 characters.",
    ]);
    expect(kept.listing().files.map((one) => one.label)).toEqual([]);
  });

  test("refuses what is not a regular file", async () => {
    const { kept } = await held((fake) => ({
      ...fake.files,
      kind: async (asked) =>
        asked === "/dev/thing" ? { kind: "other" } : fake.files.kind(asked),
    }));
    expect(why(await kept.give(HERON, "quiet heron", "/dev/thing", null))).toBe(
      "/dev/thing is not a regular file; give a regular file.",
    );
  });

  test("refuses a file Tend cannot read, and says how to make it readable", async () => {
    const { fake, kept } = await held((fake) => ({
      ...fake.files,
      copyPrivate: async (from) =>
        Promise.reject(new FileError("other", from, "permission denied")),
    }));
    await fake.files.writeAtomic("/work/locked.csv", bytes("a"));
    expect(
      why(await kept.give(HERON, "quiet heron", "/work/locked.csv", null)),
    ).toBe(
      "Tend cannot read /work/locked.csv: make it readable (chmod u+r), then give it again.",
    );
  });

  test("refuses a copy that would leave the machine under the free-space floor", async () => {
    const { fake, kept } = await held(plain);
    await fake.files.writeAtomic("/work/sheet.csv", bytes("abcd"));
    fake.files.spare(FREE_FLOOR_BYTES + 3);
    expect(
      why(await kept.give(HERON, "quiet heron", "/work/sheet.csv", null)),
    ).toBe(
      "This machine is too low on free storage to keep a copy of /work/sheet.csv: free some space, then give it again.",
    );
    fake.files.spare(FREE_FLOOR_BYTES + 4);
    expect(
      (await kept.give(HERON, "quiet heron", "/work/sheet.csv", null)).kind,
    ).toBe("done");
  });

  test("refuses in words when the copy cannot be kept, and leaves nothing", async () => {
    const { fake, kept } = await held((fake) => ({
      ...fake.files,
      writePrivate: async (path) =>
        Promise.reject(new FileError("other", path, "the disk is full")),
    }));
    await fake.files.writeAtomic("/work/sheet.csv", bytes("a"));
    expect(
      why(await kept.give(HERON, "quiet heron", "/work/sheet.csv", null)),
    ).toBe(
      `Tend could not keep a copy of /work/sheet.csv: ${UNDER}/${HERON}/given/.id-1.json: the disk is full`,
    );
    expect(kept.listing()).toEqual({ revision: 0, files: [] });
    expect(await fake.files.list(`${UNDER}/${HERON}/given`)).toEqual([]);
  });

  test("copies at once, so a later edit or removal of the original does not matter", async () => {
    const { fake, kept } = await held(plain);
    await fake.files.writeAtomic("/work/sheet.csv", bytes("first"));
    const given = receipt(
      await kept.give(HERON, "quiet heron", "/work/sheet.csv", "The numbers"),
    );
    await fake.files.writeAtomic("/work/sheet.csv", bytes("edited later"));
    await fake.files.remove("/work/sheet.csv");
    expect(given).toEqual({ id: "id-1", name: "sheet.csv", bytes: 5 });
    const read = await kept.read(given.id, 0, 1024);
    expect(read.kind === "read" ? words(read.bytes) : read).toBe("first");
    expect(kept.listing()).toEqual({
      revision: 1,
      files: [
        {
          id: "id-1",
          name: "sheet.csv",
          bytes: 5,
          tendy: HERON,
          named: "quiet heron",
          label: "The numbers",
          at: "2026-11-19T10:00:00.000Z",
        },
      ],
    });
  });

  test("a file reached through a symlink is given by its own name and bytes", async () => {
    const { fake, kept } = await held(plain);
    await fake.files.writeAtomic("/work/real/sheet.csv", bytes("abc"));
    await fake.files.symlink("/work/real/sheet.csv", "/work/link.csv");
    expect(
      receipt(await kept.give(HERON, "quiet heron", "/work/link.csv", null)),
    ).toEqual({ id: "id-1", name: "link.csv", bytes: 3 });
  });
});

describe("the listing", () => {
  test("a wait answers at once when the listing moved past the caller, and on the next give otherwise", async () => {
    const { fake, kept } = await held(plain);
    await fake.files.writeAtomic("/work/a.csv", bytes("a"));
    expect(
      (await kept.waitFor(-1, 20_000, new AbortController().signal)).revision,
    ).toBe(0);
    const heard: number[] = [];
    const waiting = kept
      .waitFor(0, 20_000, new AbortController().signal)
      .then((listing) => {
        heard.push(listing.revision);
      });
    await Promise.resolve();
    expect(heard).toEqual([]);
    await kept.give(HERON, "quiet heron", "/work/a.csv", null);
    await waiting;
    expect(heard).toEqual([1]);
  });

  test("a wait with nothing new answers once its time is up, and never waits past 30 s", async () => {
    const { fake, kept } = await held(plain);
    const heard: boolean[] = [];
    const waiting = kept
      .waitFor(0, 120_000, new AbortController().signal)
      .then(() => {
        heard.push(true);
      });
    fake.clock.advance(29_999);
    await Promise.resolve();
    expect(heard).toEqual([]);
    fake.clock.advance(1);
    await waiting;
    expect(heard).toEqual([true]);
  });

  test("a stopped wait answers at once with the listing and leaves nothing waiting", async () => {
    const { fake, kept } = await held(plain);
    const stop = new AbortController();
    const waiting = kept.waitFor(0, 20_000, stop.signal);
    stop.abort();
    expect((await waiting).revision).toBe(0);
    expect(fake.clock.pending()).toEqual([]);
  });

  test("a wait already stopped answers at once without arming a timer", async () => {
    const { fake, kept } = await held(plain);
    const stop = new AbortController();
    stop.abort();
    expect((await kept.waitFor(0, 20_000, stop.signal)).revision).toBe(0);
    expect(fake.clock.pending()).toEqual([]);
  });

  test("reads past the end are refused and a read is bounded to the file and to a piece", async () => {
    const { fake, kept } = await held(plain);
    await fake.files.writeAtomic("/work/a.csv", bytes("abcdef"));
    const given = receipt(
      await kept.give(HERON, "quiet heron", "/work/a.csv", null),
    );
    const read = await kept.read(given.id, 4, 1024);
    expect(read.kind === "read" ? words(read.bytes) : read).toBe("ef");
    expect(await kept.read(given.id, 6, 1)).toEqual({
      kind: "refused",
      why: "Offset 6 is past the end of a.csv.",
    });
    expect(await kept.read("id-9", 0, 1)).toEqual({
      kind: "refused",
      why: "That given file is no longer kept: its Tendy was forgotten.",
    });
  });

  test("forgetting a Tendy removes its gives from the listing and keeps the others'", async () => {
    const { fake, kept } = await held(plain);
    await fake.files.writeAtomic("/work/a.csv", bytes("a"));
    await kept.give(HERON, "quiet heron", "/work/a.csv", null);
    await kept.give(WREN, "brisk wren", "/work/a.csv", null);
    await fake.files.remove(`${UNDER}/${HERON}`);
    await kept.forgotten(HERON);
    expect(kept.listing().files.map((one) => one.tendy)).toEqual([WREN]);
    expect(kept.listing().revision).toBe(3);
    expect(kept.pathOf("id-1")).toBeNull();
  });

  test("gives survive a restart of the daemon, and the revision keeps rising", async () => {
    const { fake, writer, kept } = await held(plain);
    await fake.files.writeAtomic("/work/a.csv", bytes("abc"));
    await kept.give(HERON, "quiet heron", "/work/a.csv", "kept");
    await writer.close();
    const again = gives({
      world: fake.world,
      under: UNDER,
      writer: await writerOf(fake),
    });
    await again.start();
    expect(again.listing()).toEqual(kept.listing());
    await again.give(WREN, "brisk wren", "/work/a.csv", null);
    expect(again.listing().revision).toBe(2);
  });
});
