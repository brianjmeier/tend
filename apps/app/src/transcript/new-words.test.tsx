import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

import type {
  Row,
  TranscriptRow,
} from "../../../../packages/protocol/src/index";
import { manualClock } from "../../../../packages/world/src/fake";
import { memoryStashes } from "../../test-support/bubbles";
import { fakeScroll } from "../../test-support/scroll";
import { fakeVisibility } from "../../test-support/visibility";
import { readKept } from "../composer/stash";
import { TimersContext } from "../kit/timers";
import { ScreenContext } from "../screen/on-screen";
import type { ScreenKind } from "../screen/screen";
import type { Place } from "../shell/tabs";
import { WordsContext, type Words } from "./markdown";
import { readIn } from "./reading";
import { ScrollContext } from "./scroll";
import { NO_TENDY_REFS } from "./tendy-refs";
import { NO_ABOVE } from "../conversation/above";
import { NO_BACK, TranscriptView } from "./transcript";
import { RESTING } from "./work-stretch";
import { VisibilityContext } from "./visibility";

afterEach(cleanup);

const WORDS: Words = {
  open: () => {},
  copy: async () => {},
  file: async () => ({ kind: "opened" }),
  notice: () => {},
  tendies: NO_TENDY_REFS,
  machine: null,
};

const said = (words: string): TranscriptRow => ({
  kind: "agent",
  words,
  ended: { kind: "whole" },
});

const rowsOf = (all: readonly TranscriptRow[]): readonly Row[] =>
  all.map(
    (row, n) =>
      ({
        n,
        at: `2026-11-11T11:${String(30 + n).padStart(2, "0")}:00.000Z`,
        row,
      }) as Row,
  );

const FIRST = [said("Nine sections are written."), said("Two are left.")];

const MORE = [...FIRST, said("Kelp Beach is written."), said("All are done.")];

const talk = (place: Place, kind: ScreenKind = "phone") => {
  const scroll = fakeScroll();
  scroll.foot = 900;
  scroll.top = 900;
  const clock = manualClock(0);
  const visibility = fakeVisibility();
  const drawn = (rows: readonly TranscriptRow[]) => (
    <ScreenContext.Provider value={{ kind, layout: "one" }}>
      <WordsContext.Provider value={WORDS}>
        <TimersContext.Provider value={clock}>
          <ScrollContext.Provider value={scroll}>
            <VisibilityContext.Provider value={visibility}>
              <TranscriptView
                working={RESTING}
                kept={place}
                above={NO_ABOVE}
                label="Conversation with Moss"
                transcript={{ kind: "read", rows: rowsOf(rows) }}
                open={[]}
                interrupted={false}
                mine={[]}
                nameOf={() => "Moss"}
                programOf={() => null}
                now={Date.parse("2026-11-11T12:00:00.000Z")}
                viewer={{ timeZone: "UTC", locale: "en-US" }}
                paging={{
                  history: {
                    earlier: false,
                    gaps: [],
                    loading: false,
                    note: null,
                  },
                  earlier: async () => {},
                  read: async () => {},
                  pin: () => {},
                }}
                back={NO_BACK}
              />
            </VisibilityContext.Provider>
          </ScrollContext.Provider>
        </TimersContext.Provider>
      </WordsContext.Provider>
    </ScreenContext.Provider>
  );
  const view = render(drawn(FIRST));
  return {
    view,
    scroll,
    visibility,
    says: (rows: readonly TranscriptRow[]) => view.rerender(drawn(rows)),
    drawn,
  };
};

const afterMark = (): string | null => {
  const mark = document.querySelector("[data-new-words]");
  return mark === null
    ? null
    : (mark.parentElement?.textContent?.replace(mark.textContent ?? "", "") ??
        null);
};

const press = () => document.querySelector<HTMLElement>("[data-to-new-words]");

const scrolledUp = (scroll: ReturnType<typeof fakeScroll>) => {
  scroll.top = 200;
  scroll.close = false;
  fireEvent.scroll(document.querySelector("[data-transcript]")!);
};

describe("new words in a phone's talk", () => {
  test("a line stands where they begin, once you come back to them", () => {
    const place = memoryStashes()("tend.chat.reading.t-moss");
    const first = talk(place);
    const none = afterMark();
    first.view.unmount();
    render(first.drawn(MORE));
    expect([none, afterMark()?.includes("Kelp Beach is written.")]).toEqual([
      null,
      true,
    ]);
  });

  test("leaving while hidden keeps the last words actually seen", () => {
    const place = memoryStashes()("a");
    const { view, visibility, says, drawn } = talk(place);
    act(() => visibility.hide());
    says(MORE);
    view.unmount();
    expect(readIn(readKept(place))).toBe(1);
    act(() => visibility.show());
    render(drawn(MORE));
    expect(afterMark()).toContain("Kelp Beach is written.");
  });

  test("returning at the end marks the first hidden reply New and reads through the last", () => {
    const place = memoryStashes()("a");
    const { view, visibility, says } = talk(place);
    act(() => visibility.hide());
    says(MORE);
    act(() => visibility.show());
    expect(afterMark()).toContain("Kelp Beach is written.");
    expect(press()).toBeNull();
    view.unmount();
    expect(readIn(readKept(place))).toBe(3);
  });

  test("what comes while you read at the end gets no line and no button", () => {
    const { says } = talk(memoryStashes()("a"));
    says(MORE);
    expect([afterMark(), press()]).toEqual([null, null]);
  });

  test("what comes while you read further up moves nothing: a button says so, and goes to the end", () => {
    const { says, scroll } = talk(memoryStashes()("a"));
    scrolledUp(scroll);
    const before = press();
    const bottoms = scroll.bottoms.count;
    says(MORE);
    const stayed = scroll.bottoms.count === bottoms;
    const words = press()?.textContent;
    act(() => press()!.click());
    expect([
      before,
      stayed,
      words,
      afterMark()?.includes("Kelp Beach is written."),
      scroll.bottoms.count > bottoms,
      press(),
    ]).toEqual([null, true, "New words", true, true, null]);
  });

  test("a computer's talk is as it was", () => {
    const { says, scroll } = talk(memoryStashes()("a"), "desktop");
    scrolledUp(scroll);
    says(MORE);
    expect([afterMark(), press()]).toEqual([null, null]);
  });
});
