import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

import type { WordsFound } from "../../../../packages/protocol/src/index";
import { manualClock } from "../../../../packages/world/src/fake";
import { loweringScroll, type FakeScroll } from "../../test-support/scroll";
import { fakeVisibility } from "../../test-support/visibility";
import { NO_ABOVE } from "../conversation/above";
import { TimersContext } from "../kit/timers";
import { NOWHERE } from "../shell/tabs";
import { GATHER_MS, LiveWordsIn } from "./live-words";
import { WordsContext, type Words } from "./markdown";
import { ScrollContext } from "./scroll";
import { NO_TENDY_REFS } from "./tendy-refs";
import { NO_BACK, TranscriptView, type Paging } from "./transcript";
import { VisibilityContext } from "./visibility";
import { RESTING } from "./work-stretch";

afterEach(cleanup);

const WORDS: Words = {
  open: () => {},
  copy: async () => {},
  file: async () => ({ kind: "opened" }),
  notice: () => {},
  tendies: NO_TENDY_REFS,
  machine: null,
};

const PAGING: Paging = {
  history: { earlier: false, gaps: [], loading: false, note: null },
  earlier: async () => {},
  read: async () => {},
  pin: () => {},
};

const VIEWER = { timeZone: "UTC", locale: "en-US" };

const ONE_PARAGRAPH = 54;

const FOUND: WordsFound = {
  found: [
    {
      said: "#12",
      chip: { words: "open", tone: "ok" },
      card: "card of #12",
      url: null,
    },
  ],
  plain: [],
};

const streaming = (scroll: FakeScroll) => {
  const clock = manualClock(0);
  const visibility = fakeVisibility();
  const find = async () => FOUND;
  const draw = () => null;
  const drawn = (words: string) => (
    <TimersContext.Provider value={clock}>
      <WordsContext.Provider value={WORDS}>
        <ScrollContext.Provider value={scroll}>
          <VisibilityContext.Provider value={visibility}>
            <LiveWordsIn find={find} draw={draw} access={null}>
              <TranscriptView
                label="Transcript with Moss"
                transcript={{ kind: "read", rows: [] }}
                open={[{ kind: "message", item: "answer", words }]}
                working={RESTING}
                interrupted={false}
                mine={[]}
                nameOf={() => "Moss"}
                programOf={() => null}
                now={0}
                viewer={VIEWER}
                paging={PAGING}
                above={NO_ABOVE}
                back={NO_BACK}
                kept={NOWHERE}
              />
            </LiveWordsIn>
          </VisibilityContext.Provider>
        </ScrollContext.Provider>
      </WordsContext.Provider>
    </TimersContext.Provider>
  );
  const view = render(drawn("The nets"));
  return {
    log: view.getByRole("log", { name: "Transcript with Moss" }),
    says: (words: string) => view.rerender(drawn(words)),
    hears: () =>
      act(async () => {
        clock.advance(GATHER_MS);
      }),
  };
};

test("an answer is followed though the browser lowers the position as it draws the new words", () => {
  const scroll = loweringScroll(ONE_PARAGRAPH);
  const { log, says } = streaming(scroll);
  says("The nets **are");
  says("The nets **are** mended");
  fireEvent.scroll(log);
  scroll.foot = 23;
  says("The nets **are** mended, and the boats are in");
  expect([scroll.top, scroll.held]).toEqual([23, []]);
});

test("an answer is followed though the browser lowers the position as it draws a chip that arrived late", async () => {
  const scroll = loweringScroll(ONE_PARAGRAPH);
  const { log, says, hears } = streaming(scroll);
  says("The nets are in #12 now");
  await hears();
  expect(log.querySelector("[data-live-word]")).not.toBeNull();
  fireEvent.scroll(log);
  scroll.foot = 23;
  says("The nets are in #12 now, and the boats are in");
  expect([scroll.top, scroll.held]).toEqual([23, []]);
});

test("a reader who moved up just before the browser lowers the position stays where they moved to", () => {
  const scroll = loweringScroll(ONE_PARAGRAPH);
  const { log, says } = streaming(scroll);
  scroll.top = -240;
  says("The nets **are** mended");
  fireEvent.scroll(log);
  says("The nets **are** mended, and the boats are in");
  expect(scroll.top).toBe(-240);
});
