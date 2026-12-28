import { describe, expect, test } from "bun:test";

import {
  PAGE_PIECE_BYTES,
  PageId,
  pageFileWhole,
  TendyId,
  type PageFilePiece,
  type PageRead,
} from "../../../../packages/protocol/src/index";
import type { DrawnPage } from "../../../../packages/view/src/index";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { hexOf, type MachineId } from "../../../../packages/world/src/index";
import { pageFiles } from "../draws/files";
import {
  FAR_PAGES_BYTES,
  farPages,
  type AsksPages,
  type FarAsked,
} from "./far-pages";

const OTTER = TendyId.spelled("t-dusk-otter");
const SOWING = PageId.spelled("sowing");
const FERN = "fern" as MachineId;
const MOSS = "moss" as MachineId;
const ASKED = { tendy: OTTER, page: SOWING };
const BYTES = new TextEncoder().encode(`<p>${"bean ".repeat(80_000)}</p>`);

const HASH = hexOf(new Bun.CryptoHasher("sha256").update(BYTES).digest());

const listedAt = (revision: number): DrawnPage => ({
  ...ASKED,
  format: "scripted",
  revision,
});

const FILE_READ: PageRead = {
  revision: 1,
  body: {
    kind: "file",
    name: "sowing.html",
    hash: HASH,
    bytes: BYTES.length,
    width: 1280,
    height: 800,
  },
};

const bench = () => {
  const { world } = fakeWorld(FAKE_START);
  const asks: string[] = [];
  const reports: string[] = [];
  const far = {
    listed: [listedAt(1)] as readonly DrawnPage[],
    read: FILE_READ,
    bytes: BYTES,
    page: "answered" as FarAsked<never>["kind"],
    silent: null as TendyId | null,
  };
  const work: Promise<void>[] = [];
  const answers = <A>(name: string, answer: A): FarAsked<A> => {
    asks.push(name);
    return far.page === "answered"
      ? { kind: "answered", answer }
      : { kind: far.page };
  };
  const ask: AsksPages = {
    on: (tendy) => (tendy === OTTER ? FERN : MOSS),
    page: async ({ tendy }) =>
      tendy === far.silent
        ? { kind: "unreached" }
        : answers("boards.page", far.read),
    piece: async ({ at }) =>
      answers("boards.pageFile", {
        data: Buffer.from(
          far.bytes.subarray(at, at + PAGE_PIECE_BYTES),
        ).toString("base64"),
        total: far.bytes.length,
      }),
  };
  const opened = () =>
    farPages({
      files: pageFiles(
        { files: world.files, digest: world.crypto.digest },
        "/kept",
        () => {},
      ),
      pages: () => far.listed,
      ask,
      report: (what) => void reports.push(what),
      own: (_what, run) => void work.push(run(new AbortController().signal)),
    });
  const settled = async (): Promise<void> => {
    await Promise.all(work);
  };
  return { asks, reports, far, opened, settled, files: world.files };
};

const fileOf = async (
  pages: ReturnType<typeof farPages>,
): Promise<string | null> => {
  const read = await pageFileWhole<null>(
    BYTES.length,
    async (at) => {
      const piece = await pages.read("boards.pageFile", {
        ...ASKED,
        hash: HASH,
        at,
      });
      if (piece?.kind !== "read") return { kind: "stopped", stopped: null };
      const { data, total } = piece.answer as PageFilePiece;
      return { kind: "piece", bytes: Buffer.from(data, "base64"), total };
    },
    1,
  );
  return read.kind === "whole" ? new TextDecoder().decode(read.bytes) : null;
};

describe("a page another machine lists is held here before it is opened", () => {
  test("its words and its whole file are answered here, with nothing more asked of its machine", async () => {
    const b = bench();
    const pages = b.opened();
    pages.heard();
    await b.settled();
    const before = b.asks.length;
    expect(await pages.read("boards.page", ASKED)).toEqual({
      kind: "read",
      answer: FILE_READ,
    });
    expect(await fileOf(pages)).toBe(new TextDecoder().decode(BYTES));
    expect(b.asks.length).toBe(before);
  });

  test("one drawn again is not answered from the older copy, and is once it has been read again", async () => {
    const b = bench();
    const pages = b.opened();
    pages.heard();
    await b.settled();
    b.far.listed = [listedAt(2)];
    b.far.read = { revision: 2, body: { kind: "markdown", markdown: "Peas" } };
    expect(await pages.read("boards.page", ASKED)).toBeNull();
    pages.heard();
    await b.settled();
    expect(await pages.read("boards.page", ASKED)).toEqual({
      kind: "read",
      answer: b.far.read,
    });
  });

  test("one no longer listed is not answered", async () => {
    const b = bench();
    const pages = b.opened();
    pages.heard();
    await b.settled();
    b.far.listed = [];
    expect(await pages.read("boards.page", ASKED)).toBeNull();
  });

  test("after a restart its file is not sent again", async () => {
    const b = bench();
    b.opened().heard();
    await b.settled();
    b.asks.length = 0;
    const pages = b.opened();
    pages.heard();
    await b.settled();
    expect(b.asks).toEqual(["boards.page"]);
    expect(await fileOf(pages)).toBe(new TextDecoder().decode(BYTES));
  });

  test("a file whose bytes are not its hash is never held", async () => {
    const b = bench();
    b.far.bytes = new TextEncoder().encode("x".repeat(BYTES.length));
    const pages = b.opened();
    pages.heard();
    await b.settled();
    expect(await pages.read("boards.page", ASKED)).toBeNull();
  });

  test("one its machine could not be reached for is read once that machine lists again, and one it refused is not asked for again", async () => {
    const b = bench();
    const pages = b.opened();
    b.far.page = "unreached";
    pages.heard();
    await b.settled();
    b.far.page = "refused";
    pages.heard();
    await b.settled();
    pages.heard();
    await b.settled();
    expect(b.asks).toEqual(["boards.page", "boards.page"]);
  });

  test("one that would take the copies past what they may hold is left to whoever opens it", async () => {
    const b = bench();
    b.far.read = {
      revision: 1,
      body: { ...FILE_READ.body, bytes: FAR_PAGES_BYTES + 1 } as never,
    };
    const pages = b.opened();
    pages.heard();
    await b.settled();
    expect(b.asks).toEqual(["boards.page"]);
    expect(await pages.read("boards.page", ASKED)).toBeNull();
  });

  test("a machine that does not answer is asked once each time, and holds up no other machine's pages", async () => {
    const b = bench();
    const other = { ...listedAt(1), tendy: TendyId.spelled("t-reed") };
    b.far.listed = [
      listedAt(1),
      { ...listedAt(1), page: PageId.spelled("reaping") },
      other,
    ];
    b.far.page = "unreached";
    b.opened().heard();
    await b.settled();
    expect(b.asks).toEqual(["boards.page", "boards.page"]);
  });

  test("its file is let go as soon as no machine lists the page", async () => {
    const b = bench();
    const pages = b.opened();
    pages.heard();
    await b.settled();
    const kept = await b.files.list("/kept");
    b.far.listed = [];
    pages.heard();
    await b.settled();
    expect([kept.length, await b.files.list("/kept")]).toEqual([1, []]);
  });

  test("while another machine has not been read, a page drawn again still lets its older file go", async () => {
    const b = bench();
    const pages = b.opened();
    pages.heard();
    await b.settled();
    b.far.bytes = new TextEncoder().encode("<p>peas</p>");
    b.far.read = {
      revision: 2,
      body: {
        ...FILE_READ.body,
        bytes: b.far.bytes.length,
        hash: hexOf(
          new Bun.CryptoHasher("sha256").update(b.far.bytes).digest(),
        ),
      } as PageRead["body"],
    };
    b.far.listed = [
      listedAt(2),
      { ...listedAt(1), tendy: TendyId.spelled("t-reed") },
    ];
    b.far.silent = TendyId.spelled("t-reed");
    pages.heard();
    await b.settled();
    expect(await b.files.list("/kept")).toEqual([
      `/kept/${(b.far.read.body as { hash: string }).hash}.html`,
    ]);
  });

  test("a machine that says a file is longer than its page does is not believed", async () => {
    const b = bench();
    b.far.read = {
      revision: 1,
      body: { ...FILE_READ.body, bytes: BYTES.length - 1 } as PageRead["body"],
    };
    const pages = b.opened();
    pages.heard();
    await b.settled();
    expect(await pages.read("boards.page", ASKED)).toBeNull();
    expect(b.asks).toEqual(["boards.page", "boards.pageFile"]);
  });

  test("a file that cannot be written is reported, and the next page is still read", async () => {
    const b = bench();
    await b.files.writeAtomic("/kept", new Uint8Array());
    b.far.listed = [
      listedAt(1),
      { ...listedAt(1), page: PageId.spelled("reaping") },
    ];
    b.opened().heard();
    await b.settled();
    expect(b.reports).toEqual([
      "reading the page sowing ahead",
      "reading the page reaping ahead",
    ]);
  });

  test("a file an earlier run kept is let go when no machine lists a page any more", async () => {
    const b = bench();
    b.opened().heard();
    await b.settled();
    b.far.listed = [];
    b.opened().heard();
    await b.settled();
    expect(await b.files.list("/kept")).toEqual([]);
  });
});
