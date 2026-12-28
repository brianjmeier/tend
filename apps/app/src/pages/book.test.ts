import { describe, expect, test } from "bun:test";

import {
  answered,
  failed,
  fakeClient,
  type Frame,
} from "../../../../packages/client/src/fake";
import {
  PageId,
  TendyId,
  type PhonePage,
} from "../../../../packages/protocol/src/index";
import { phoneWordsFor } from "../../../../packages/view/src/phone-line";
import { pageBook, WHOLE_PAGES, wordsPages, type PageShown } from "./book";

const OTTER = TendyId.spelled("t-dusk-otter");
const SOWING = PageId.spelled("sowing");

const SCRIPTED: PhonePage = { kind: "notCrossed", revision: 1 };

const settledOf = (book: ReturnType<typeof pageBook>): Promise<PageShown> =>
  new Promise((resolve) => {
    const stop = book.subscribe(() => {
      const shown = book.shown(OTTER, SOWING);
      if (shown.kind === "loading") return;
      stop();
      resolve(shown);
    });
  });

const phoneBook = (second: Frame) => {
  const frames = [answered(SCRIPTED), second];
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: { "boards.phonePage": () => frames.shift()! },
  });
  return {
    client,
    book: pageBook(client.call, wordsPages(phoneWordsFor("phone"))),
  };
};

describe("a page the phone held as drawn on the computer only, drawn again as words", () => {
  test("while the newer words are on their way shows what any page being read shows, not the older sentence", async () => {
    const { client, book } = phoneBook(
      answered({
        kind: "crossed",
        revision: 2,
        body: { kind: "markdown", markdown: "Sow the beans." },
      }),
    );
    const first = settledOf(book);
    book.want(OTTER, SOWING, 1);
    expect((await first).kind).toBe("notCrossed");
    client.holds();
    book.want(OTTER, SOWING, 2);
    expect(book.shown(OTTER, SOWING)).toEqual({ kind: "loading" });
  });

  test("when the newer read is refused shows the refusal, with its Try again, not the older sentence", async () => {
    const { book } = phoneBook(
      failed(500, "failed", "The page could not be read."),
    );
    const first = settledOf(book);
    book.want(OTTER, SOWING, 1);
    expect((await first).kind).toBe("notCrossed");
    const second = settledOf(book);
    book.want(OTTER, SOWING, 2);
    expect((await second).kind).toBe("refused");
  });

  test("when the newer read waits for the link to a far machine says that it waits, not the older sentence", async () => {
    const { book } = phoneBook({
      kind: "waits",
      id: "call-1",
      machine: "Fern",
    });
    const first = settledOf(book);
    book.want(OTTER, SOWING, 1);
    expect((await first).kind).toBe("notCrossed");
    const second = settledOf(book);
    book.want(OTTER, SOWING, 2);
    expect(await second).toEqual({
      kind: "refused",
      why: "It waits for the link to Fern.",
    });
  });
});

describe("a page drawn from a file", () => {
  const MOCK = `<!doctype html><title>Juniper</title><body>${"<p>Juniper row ünïcode</p>".repeat(12_000)}</body>`;
  const BYTES = new TextEncoder().encode(MOCK);
  const HASH = "c".repeat(64);
  const FILE_PAGE = {
    kind: "file",
    name: "sidebar.html",
    hash: HASH,
    bytes: BYTES.length,
    width: 1280,
    height: 800,
  } as const;
  const PIECE = 128 * 1024;

  const fileBook = (reader: "whole" | "phone") => {
    const asked: number[] = [];
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "boards.page": () => answered({ revision: 1, body: FILE_PAGE }),
        "boards.phonePage": () =>
          answered({ kind: "crossed", revision: 1, body: FILE_PAGE }),
        "boards.pageFile": (input) => {
          const { at, hash } = input as { at: number; hash: string };
          asked.push(at);
          return answered({
            data: Buffer.from(BYTES.subarray(at, at + PIECE)).toString(
              "base64",
            ),
            total: hash === HASH ? BYTES.length : 0,
          });
        },
      },
    });
    return {
      asked,
      book: pageBook(
        client.call,
        reader === "whole" ? WHOLE_PAGES : wordsPages(phoneWordsFor("phone")),
      ),
    };
  };

  test("is read in pieces and shown whole, with its name and window, on the computer and on the phone alike", async () => {
    const shown: PageShown[] = [];
    for (const reader of ["whole", "phone"] as const) {
      const { book, asked } = fileBook(reader);
      const settled = settledOf(book);
      book.want(OTTER, SOWING, 1);
      shown.push(await settled);
      expect(asked.length).toBe(Math.ceil(BYTES.length / PIECE));
    }

    const body = {
      kind: "file" as const,
      name: "sidebar.html",
      hash: HASH,
      html: MOCK,
      width: 1280,
      height: 800,
    };
    expect(shown).toEqual([
      { kind: "shown", body, refused: null },
      { kind: "shown", body, refused: null },
    ]);
  });

  test("after its first piece asks for the rest side by side, not each once the last has come", async () => {
    let release = (): void => {};
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "boards.page": () => answered({ revision: 1, body: FILE_PAGE }),
        "boards.pageFile": (input) => {
          const { at } = input as { at: number };
          if (at === 0) release = client.holds();
          return answered({
            data: Buffer.from(BYTES.subarray(at, at + PIECE)).toString(
              "base64",
            ),
            total: BYTES.length,
          });
        },
      },
    });
    const book = pageBook(client.call, WHOLE_PAGES);
    const settled = settledOf(book);
    book.want(OTTER, SOWING, 1);
    await new Promise((resolve) => setImmediate(resolve));
    const pieces = client.calls.filter(
      (call) => call.name === "boards.pageFile",
    ).length;
    release();
    expect(await settled).toMatchObject({ body: { html: MOCK } });
    expect(pieces).toBe(Math.ceil(BYTES.length / PIECE));
  });

  test("refuses a malformed piece, then retries from the start even when a character spans pieces", async () => {
    const asked: number[] = [];
    const pieces = ["8J8=", "jLE!", "8J8=", "jLE="];
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "boards.page": () =>
          answered({ revision: 1, body: { ...FILE_PAGE, bytes: 4 } }),
        "boards.pageFile": (input) => {
          asked.push((input as { at: number }).at);
          return answered({ data: pieces.shift()!, total: 4 });
        },
      },
    });
    const book = pageBook(client.call, WHOLE_PAGES);
    const first = settledOf(book);
    book.want(OTTER, SOWING, 1);
    expect(await first).toEqual({
      kind: "refused",
      why: "Tend could not read the page file.",
    });
    book.keep([{ tendy: OTTER, page: SOWING, revision: 1, format: "html" }]);
    expect(book.shown(OTTER, SOWING).kind).toBe("refused");
    expect(asked).toEqual([0, 2]);

    const again = settledOf(book);
    book.retry(OTTER, SOWING);
    expect(await again).toMatchObject({
      kind: "shown",
      body: { kind: "file", html: "🌱" },
    });
    expect(asked).toEqual([0, 2, 0, 2]);
  });

  test("drawn over with another file is let go, so drawn back it is fetched again", async () => {
    const OTHER = "f".repeat(64);
    const bodies = [HASH, OTHER, HASH];
    const asked: string[] = [];
    let revision = 0;
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "boards.page": () => {
          revision += 1;
          return answered({
            revision,
            body: { ...FILE_PAGE, hash: bodies[revision - 1]! },
          });
        },
        "boards.pageFile": (input) => {
          const { hash } = input as { hash: string };
          asked.push(hash);
          return answered({
            data: Buffer.from(BYTES).toString("base64"),
            total: BYTES.length,
          });
        },
      },
    });
    const book = pageBook(client.call, WHOLE_PAGES);
    const showing = (hash: string): Promise<void> =>
      new Promise((resolve) => {
        const stop = book.subscribe(() => {
          const shown = book.shown(OTTER, SOWING);
          if (
            shown.kind !== "shown" ||
            shown.body.kind !== "file" ||
            shown.body.hash !== hash
          )
            return;
          stop();
          resolve();
        });
      });
    for (const [at, hash] of bodies.entries()) {
      const shown = showing(hash);
      book.want(OTTER, SOWING, at + 1);
      await shown;
    }

    expect(asked).toEqual([HASH, OTHER, HASH]);
  });

  test("is fetched once for its hash, however often its page is drawn again", async () => {
    const { book, asked } = fileBook("whole");
    const first = settledOf(book);
    book.want(OTTER, SOWING, 1);
    await first;
    const pieces = asked.length;

    book.retry(OTTER, SOWING);
    await settledOf(book);

    expect(asked.length).toBe(pieces);
  });
});
