import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from "@testing-library/react";

import {
  TendyId,
  type FoundWord,
  type WordsFound,
} from "../../../../packages/protocol/src/index";
import { manualClock } from "../../../../packages/world/src/fake";
import type { Ask } from "../descriptions/acts";
import { TimersContext } from "../kit/timers";
import {
  AGAIN_MS,
  GATHER_MS,
  LiveWordsIn,
  liveWordsOf,
  piecesOf,
} from "./live-words";
import { Linked, Markdown, WordsContext, type Words } from "./markdown";
import { NO_TENDY_REFS } from "./tendy-refs";

afterEach(cleanup);

const WORDS: Words = {
  open: () => {},
  copy: async () => {},
  notice: () => {},
  tendies: NO_TENDY_REFS,
  file: async () => ({ kind: "opened" }),
  machine: null,
};

const twelve = (words: string): FoundWord => ({
  said: "#12",
  chip: { words, tone: "warn" },
  card: `card of #12: ${words}`,
  url: null,
});

const found = (...words: readonly FoundWord[]): WordsFound => ({
  found: words,
  plain: [],
});

const mounted = (text: string, answer: () => WordsFound | null) => {
  const clock = manualClock(0);
  const asked: (readonly string[])[] = [];
  const find = async (texts: readonly string[]) => (
    asked.push(texts),
    answer()
  );
  const view = render(
    <TimersContext.Provider value={clock}>
      <WordsContext.Provider value={WORDS}>
        <LiveWordsIn find={find} access={null} draw={(card) => <p>{card}</p>}>
          <Markdown text={text} drawnIn="row" />
        </LiveWordsIn>
      </WordsContext.Provider>
    </TimersContext.Provider>,
  );
  const advance = async (ms: number) => act(async () => clock.advance(ms));
  return { view, asked, advance };
};

const chips = (view: { container: HTMLElement }): readonly string[] =>
  Array.from(view.container.querySelectorAll("[data-live-word]")).map(
    (chip) => chip.textContent ?? "",
  );

test("plain words with links look nothing up and draw no chip", async () => {
  const clock = manualClock(0);
  const asked: (readonly string[])[] = [];
  const find = async (texts: readonly string[]) => (
    asked.push(texts),
    found(twelve("CI red"))
  );
  const view = render(
    <TimersContext.Provider value={clock}>
      <WordsContext.Provider value={WORDS}>
        <LiveWordsIn find={find} access={null} draw={(card) => <p>{card}</p>}>
          <Linked text="#12 is at https://tend.dev/12" />
        </LiveWordsIn>
      </WordsContext.Provider>
    </TimersContext.Provider>,
  );
  await act(async () => clock.advance(AGAIN_MS + GATHER_MS));
  expect([asked, chips(view), view.getAllByRole("link").length]).toEqual([
    [],
    [],
    1,
  ]);
});

describe("a word a garden's toolkits say more about is a live chip", () => {
  test("a word that waits on you and a word that is a caution carry marks of two shapes, so they are told apart without their colour", async () => {
    const { view, advance } = mounted("#12 and #13", () =>
      found(twelve("CI red"), {
        ...twelve("held for you"),
        said: "#13",
        chip: { words: "held for you", tone: "waits" },
      }),
    );
    await advance(GATHER_MS);
    await waitFor(() => expect(chips(view).length).toBe(2));
    expect(
      [...view.container.querySelectorAll("[data-live-word]")].map((chip) =>
        chip.querySelector("[aria-hidden]")!.classList.contains("rounded-full"),
      ),
    ).toEqual([false, true]);
  });

  test("what is shown is asked about once, a word found is a chip of a dot, the word and what it says, and a word found nothing about stays text", async () => {
    const { view, asked, advance } = mounted("#12 waits, #9 does not", () => ({
      found: [twelve("CI red")],
      plain: ["#9"],
    }));
    await advance(GATHER_MS);
    await waitFor(() => expect(chips(view)).toEqual(["#12CI red"]));
    expect([asked, view.container.textContent]).toEqual([
      [["#12 waits, #9 does not"]],
      "#12CI red waits, #9 does not",
    ]);
  });

  test("pressing the chip opens its card", async () => {
    const { view, advance } = mounted("see #12", () => found(twelve("CI red")));
    await advance(GATHER_MS);
    await waitFor(() => expect(chips(view)).toHaveLength(1));
    fireEvent.click(view.container.querySelector("[data-live-word]")!);
    await waitFor(() =>
      expect(document.body.textContent).toContain("card of #12: CI red"),
    );
  });

  test("a reference awaiting a lookup has no status dot, keeps the original words, and opens without pressing its containing row", async () => {
    const clock = manualClock(0);
    let rows = 0;
    const find = async () =>
      found({ ...twelve(""), chip: { words: "", tone: "plain" } });
    const view = render(
      <TimersContext.Provider value={clock}>
        <WordsContext.Provider value={WORDS}>
          <LiveWordsIn
            find={find}
            access={null}
            draw={() => <Markdown text="Read #12" drawnIn="row" />}
          >
            <div onClick={() => rows++}>
              <Markdown text="See #12." drawnIn="row" />
            </div>
          </LiveWordsIn>
        </WordsContext.Provider>
      </TimersContext.Provider>,
    );
    await act(async () => clock.advance(GATHER_MS));
    const ref = view.getByRole("button", { name: "#12" });
    expect(view.container.textContent).toBe("See #12.");
    expect(ref.querySelector(".rounded-full")).toBeNull();
    fireEvent.click(ref);
    const card = await view.findByRole("dialog", { name: "#12" });
    expect(card.textContent).toBe("Read #12");
    expect(card.querySelector("[data-live-word]")).toBeNull();
    fireEvent.click(card);
    expect(rows).toBe(0);
    fireEvent.keyDown(card, { key: "Escape" });
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
  });

  test("rereading a single reference updates its chip without resetting the ordinary refresh", async () => {
    const clock = manualClock(0);
    const asked: (readonly string[])[] = [];
    const words = liveWordsOf(
      async (texts) => (
        asked.push(texts),
        found(twelve(asked.length === 1 ? "draft" : "ready"))
      ),
      clock,
    );
    words.see("See #12");
    clock.advance(GATHER_MS);
    await Promise.resolve();
    expect(words.heard().get("#12")?.chip.words).toBe("draft");
    words.refresh("#12");
    await Promise.resolve();
    expect(words.heard().get("#12")?.chip.words).toBe("ready");
    clock.advance(AGAIN_MS);
    words.stop();
    words.refresh("#12");
    expect(asked).toEqual([["See #12"], ["#12"], ["See #12"]]);
  });

  test("the card refreshes the clicked chip after a confirmed action without reopening the card", async () => {
    const clock = manualClock(0);
    const ready = Promise.withResolvers<void>();
    let status = "draft";
    const find = async () => found(twelve(status));
    const ask = (async ({ kind }: { kind: string }) => {
      if (kind === "pressWord") {
        await ready.promise;
        status = "ready";
        return { kind: "ran" };
      }
      return {
        kind: "card",
        detail: {
          provider: "Tracker",
          reference: "#12",
          url: "https://example.test/pull/12",
          title: "Plant more roses",
          subtitle: "Garden",
          status: { words: status, tone: "plain" },
          card: "",
          actions: [
            {
              id: "ready",
              label: "Mark ready",
              confirm: "Ready to review?",
              prompt: null,
            },
          ],
        },
      };
    }) as Ask;
    const view = render(
      <TimersContext.Provider value={clock}>
        <WordsContext.Provider value={WORDS}>
          <LiveWordsIn
            find={find}
            draw={(text) => text}
            access={{ ask, garden: TendyId.spelled("t-rose") }}
          >
            <Markdown text="See #12" drawnIn="row" />
          </LiveWordsIn>
        </WordsContext.Provider>
      </TimersContext.Provider>,
    );
    await act(async () => clock.advance(GATHER_MS));
    expect(chips(view)).toEqual(["#12draft"]);
    await act(async () => {
      fireEvent.click(view.container.querySelector("[data-live-word]")!);
    });
    fireEvent.click(view.getByRole("button", { name: "Mark ready" }));
    expect(view.getByText("Ready to review?")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Mark ready" }));
    expect(view.queryByText("Ready to review?")).toBeNull();
    expect(view.queryByText("Sending…")).toBeNull();
    await act(async () => ready.resolve());
    expect(chips(view)).toEqual(["#12ready"]);
    expect(view.getByRole("dialog", { name: "#12" })).toBeTruthy();
    expect(view.queryByText("Updated")).toBeNull();
  });

  test("only a change to the words publishes a new snapshot, once per reply", async () => {
    const clock = manualClock(0);
    let answer: WordsFound | null = found();
    const words = liveWordsOf(async () => answer, clock);
    let notices = 0;
    words.listen(() => notices++);
    words.see("See #12 and #13");
    const empty = words.heard();
    clock.advance(GATHER_MS);
    await Promise.resolve();
    expect(notices).toBe(0);
    expect(words.heard()).toBe(empty);

    const refresh = async (reply: WordsFound | null, expected: 0 | 1) => {
      const before = words.heard();
      const count = notices;
      answer = reply;
      clock.advance(AGAIN_MS);
      await Promise.resolve();
      expect(notices - count).toBe(expected);
      if (expected === 0) expect(words.heard()).toBe(before);
      else expect(words.heard()).not.toBe(before);
    };
    const draft = twelve("draft");
    const other = { ...draft, said: "#13" };
    await refresh(found(draft, other), 1);
    const first = words.heard();
    expect(first.size).toBe(2);
    await refresh(found(), 0);
    await refresh(found(twelve("draft"), { ...other }), 0);
    await refresh(null, 0);

    const card = { ...draft, card: "new card" };
    const linked = { ...card, url: "https://example.test/12" };
    const ok: FoundWord = { ...linked, chip: { ...linked.chip, tone: "ok" } };
    const ready = { ...ok, chip: { ...ok.chip, words: "ready" } };
    for (const changed of [card, linked, ok, ready]) {
      await refresh(found(changed), 1);
      expect(words.heard().get("#12")).toEqual(changed);
    }
    await refresh({ found: [], plain: ["#12", "#13"] }, 1);
    expect(words.heard().size).toBe(0);
    expect(first.get("#12")).toEqual(draft);
    words.stop();
  });

  test("a word already plain stays plain when an older lookup finds it", async () => {
    const clock = manualClock(0);
    const slow = Promise.withResolvers<WordsFound>();
    const words = liveWordsOf(
      (texts) =>
        texts[0] === "#12"
          ? Promise.resolve({ found: [], plain: ["#12"] })
          : slow.promise,
      clock,
    );
    let notices = 0;
    words.listen(() => notices++);
    const empty = words.heard();
    words.see("See #12");
    clock.advance(GATHER_MS);
    words.refresh("#12");
    await Promise.resolve();
    slow.resolve(found(twelve("draft")));
    await slow.promise;
    expect(words.heard().has("#12")).toBe(false);
    expect(notices).toBe(0);
    expect(words.heard()).toBe(empty);
    words.stop();
  });

  test("a slow background answer cannot roll a chip back after its card was refreshed", async () => {
    const clock = manualClock(0);
    const slow = Promise.withResolvers<WordsFound>();
    const words = liveWordsOf(
      async (texts) =>
        texts[0] === "#12" ? found(twelve("ready")) : slow.promise,
      clock,
    );
    words.see("See #12");
    clock.advance(GATHER_MS);
    words.refresh("#12");
    slow.resolve(found(twelve("draft")));
    await slow.promise;
    await Promise.resolve();
    expect(words.heard().get("#12")?.chip.words).toBe("ready");
    words.stop();
  });

  test("it is asked about again each minute it is shown, and a word that no longer says anything goes back to text", async () => {
    const answers = [
      found(twelve("CI red")),
      found(twelve("in queue")),
      { found: [], plain: ["#12"] },
    ];
    const { view, asked, advance } = mounted(
      "see #12",
      () => answers[Math.min(asked.length - 1, 2)]!,
    );
    await advance(GATHER_MS);
    await waitFor(() => expect(chips(view)).toEqual(["#12CI red"]));
    await advance(AGAIN_MS);
    await waitFor(() => expect(chips(view)).toEqual(["#12in queue"]));
    await advance(AGAIN_MS);
    await waitFor(() => expect(chips(view)).toEqual([]));
    expect(view.container.textContent).toBe("see #12");
  });

  test("a call that fails leaves every chip as it was, and a word that says nothing yet becomes a chip once it does", async () => {
    const answers = [
      { found: [], plain: ["#12"] },
      found(twelve("CI red")),
      null,
    ];
    const { view, asked, advance } = mounted(
      "see #12",
      () => answers[Math.min(asked.length - 1, 2)]!,
    );
    await advance(GATHER_MS);
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(chips(view)).toEqual([]);
    await advance(AGAIN_MS);
    await waitFor(() => expect(chips(view)).toEqual(["#12CI red"]));
    await advance(AGAIN_MS);
    await waitFor(() => expect(asked).toHaveLength(3));
    expect(chips(view)).toEqual(["#12CI red"]);
  });

  test("once nothing is shown, nothing is asked again", async () => {
    const clock = manualClock(0);
    const asked: (readonly string[])[] = [];
    const words = liveWordsOf(
      async (texts) => (asked.push(texts), found(twelve("CI red"))),
      clock,
    );
    const unsee = words.see("see #12");
    clock.advance(GATHER_MS);
    unsee();
    clock.advance(AGAIN_MS);
    clock.advance(AGAIN_MS);
    expect([asked, clock.pending()]).toEqual([[["see #12"]], []]);
  });

  test("a word found stands only as a word of its own: #12 is no chip inside #123 or o/r#12", () => {
    const heard = new Map([["#12", twelve("CI red")]]);
    expect(
      piecesOf("#123 and o/r#12 and #12.", heard).map((piece) =>
        piece.kind === "text" ? piece.text : `[${piece.found.said}]`,
      ),
    ).toEqual(["#123 and o/r#12 and ", "[#12]", "."]);
  });

  test("a matched key stays plain inside longer names, paths and filenames", () => {
    const item: FoundWord = { ...twelve("done"), said: "LEAF-3" };
    const heard = new Map([[item.said, item]]);
    const text =
      "user-LEAF-3 LEAF-3-branch LEAF-3.md LEAF-3/code test/LEAF-3 (LEAF-3).";
    expect(piecesOf(text, heard).filter((one) => one.kind === "word")).toEqual([
      { kind: "word", found: item },
    ]);
  });
});
