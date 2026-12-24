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

  test("is read in pieces and shown whole, with its name and window, on the computer and on the phone", async () => {
    for (const reader of ["whole", "phone"] as const) {
      const { book, asked } = fileBook(reader);
      const settled = settledOf(book);
      book.want(OTTER, SOWING, 1);

      expect(await settled).toEqual({
        kind: "shown",
        body: {
          kind: "file",
          name: "sidebar.html",
          html: MOCK,
          width: 1280,
          height: 800,
        },
        refused: null,
      });
      expect(asked.length).toBe(Math.ceil(BYTES.length / PIECE));
    }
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
