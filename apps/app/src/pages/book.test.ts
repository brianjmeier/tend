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
import { pageBook, wordsPages, type PageShown } from "./book";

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
