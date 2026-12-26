import "../../test-support/dom";
import { relayReach, WINDOW_REACH, type GardenReach } from "../kit/offered";
import { phoneWordsFor } from "../../../../packages/view/src/phone-line";
import { TURNS_AT_ONCE } from "../../test-support/garden-app-harness";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";

import {
  answered,
  fakeClient,
  type Script,
} from "../../../../packages/client/src/fake";
import {
  questionsOf,
  withQuestions,
  TendyId,
  type Subject,
} from "../../../../packages/protocol/src/index";
import type { Data } from "../../../../packages/view/src/index";
import {
  FIXTURE_NOW,
  fixture,
  fixtureBodies,
} from "../../../../packages/view/src/fake";
import { paletteHistoryOf } from "../../../../packages/view/src/palette-history";
import { manualClock, seqIds } from "../../../../packages/world/src/fake";
import { NO_ALERTS } from "../asks/alerts";
import { revealInBrowser } from "../files/downloads";
import { GardenApp, HOME_OPENING } from "../garden-app";
import { HOME, workspaceOf, workspaceText } from "../shell/layout";
import { NOWHERE, type Opening } from "../shell/tabs";
import { RESTING_APPEARANCE } from "../../test-support/appearance";
import { frame } from "../../test-support/dom";
import { pickingNothing } from "../../test-support/files";
import { answersBodies } from "../../test-support/pages";
import {
  controlledWindow,
  heldScreens,
  PHONE,
  PHONE_BEFORE_LOAD,
} from "../../test-support/screens";
import { fakeScroll } from "../../test-support/scroll";
import {
  screensOf,
  type Layout,
  type ScreenKind,
  type Screens,
} from "./screen";
import { fakeVisibility } from "../../test-support/visibility";
import { memoryNotes } from "../../test-support/starts";
import { fakeStored } from "../stored/fake";

afterEach(cleanup);

const MOSS = TendyId.spelled("t-moss");
const WREN = TendyId.spelled("t-tidal-wren");

const SCRIPT: Script = {
  "tendies.transcript": () => answered({ rows: [], older: null, newer: null }),
  "boards.page": answersBodies(fixtureBodies()),
  "tendies.picks": () => answered({ entries: [], ladders: ["agents"] }),
  "palette.history": () => answered(paletteHistoryOf([])),
  "asks.answer": (input) =>
    answered({
      ask: input.ask,
      by: "person",
      at: "2026-11-11T11:00:00.000Z",
      replies: input.replies,
      undoUntil: "2026-11-11T11:00:10.000Z",
    }),
};

const phoneWide = () => {
  const scroll = fakeScroll();
  scroll.wide = 390;
  scroll.tall = 760;
  return scroll;
};

const mountedOn = (
  screens: Screens,
  opening: Opening,
  data: Data,
  reach: GardenReach = WINDOW_REACH,
) => {
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [data],
    script: SCRIPT,
  });
  const clock = manualClock(FIXTURE_NOW);
  const view = render(
    <GardenApp
      practice={null}
      stashes={() => NOWHERE}
      stored={fakeStored()}
      starts={memoryNotes().notes}
      client={client}
      clock={clock}
      every={() => () => {}}
      opening={opening}
      viewer={{ timeZone: "UTC", locale: "en-US" }}
      outside={{
        open: () => {},
        copy: async () => {},
        file: async () => ({ kind: "opened" }),
      }}
      leaves={{ random: () => 0, still: () => false }}
      turn={TURNS_AT_ONCE}
      appearance={RESTING_APPEARANCE}
      ids={seqIds()}
      scroll={phoneWide()}
      visibility={fakeVisibility()}
      files={pickingNothing}
      reveal={revealInBrowser}
      alerts={NO_ALERTS}
      updates={null}
      overlay={null}
      screens={screens}
      reach={reach}
      platform="other"
    />,
  );
  return { view, client, clock };
};

const mountedAt = (
  kind: ScreenKind,
  layout: Layout,
  opening: Opening = HOME_OPENING,
  data: Data = fixture(),
) => mountedOn(heldScreens(kind, layout), opening, data);

const leftIn = (tab: Subject): Opening => ({
  ...HOME_OPENING,
  place: {
    read: () => workspaceText(workspaceOf([HOME, tab], tab)),
    write: () => {},
  },
});

const body = () => within(document.body);
const tendiesShown = () => {
  const press = body().queryByRole("radio", { name: /^Tendies/ });
  if (press !== null) fireEvent.click(press);
};
const growingLine = (id: TendyId): HTMLElement | null => {
  tendiesShown();
  const growing = body().queryByRole("region", { name: "Growing here" });
  return growing === null
    ? null
    : within(growing).queryByRole("button", {
        name: new RegExp(
          `^${fixture().tendies.find((one) => one.id === id)!.name}`,
        ),
      });
};
const talkedTo = async (name: string) => {
  fireEvent.click(
    await waitFor(() =>
      within(
        document.querySelector<HTMLElement>("[data-shell-body]")!,
      ).getByRole("button", { name: `Say something to ${name}` }),
    ),
  );
};
const askedIn = async (
  id: TendyId,
  name: string,
  ask: string,
): Promise<HTMLElement> => {
  fireEvent.click(
    await waitFor(() =>
      document.querySelector<HTMLElement>(
        `[data-shell-side] [data-garden="${id}"]`,
      )!,
    ),
  );
  await act(async () => frame());
  await talkedTo(name);
  return await waitFor(
    () =>
      document.querySelector(
        `[data-bubble] [data-conversation-asks] [data-ask="${ask}"]`,
      ) as HTMLElement,
  );
};

describe("the page on a phone", () => {
  test("opens on the list of Tendies, Home first, with what needs you, and none of the panes' chrome", async () => {
    mountedAt("phone", "one", HOME_OPENING, fixture());
    await waitFor(() => expect(growingLine(MOSS)).not.toBeNull());

    expect(document.querySelector("[data-plots]")!.textContent).toContain(
      questionsOf(fixture().asks[0]!)[0]!.question,
    );
    expect(body().queryByRole("tablist")).toBeNull();
    expect(document.querySelector("[data-pane-strip]")).toBeNull();
    for (const chrome of [
      "Split right",
      "Open in its own window",
      "Close pane",
    ])
      expect(body().queryByRole("button", { name: chrome })).toBeNull();
  });

  test("opening a Tendy shows its whole conversation with the composer, and Out returns to the list", async () => {
    mountedAt("phone", "one");
    await waitFor(() => expect(growingLine(MOSS)).not.toBeNull());

    fireEvent.click(growingLine(MOSS)!);
    await act(async () => frame());
    fireEvent.click(
      within(
        document.querySelector<HTMLElement>("[data-shell-body]")!,
      ).getByRole("button", { name: "Say something to Moss" }),
    );
    const talk = await waitFor(() =>
      body().getByRole("region", { name: "Conversation with Moss" }),
    );
    expect(within(talk).getByRole("log")).toBeDefined();
    expect(
      within(talk).getByRole("textbox", { name: "Message" }),
    ).toBeDefined();
    expect(growingLine(MOSS)).toBeNull();

    fireEvent.click(body().getByRole("button", { name: /^Out/ }));
    expect(growingLine(MOSS)).not.toBeNull();
  });

  test("system back on a phone folds an open bubble first, then returns to Home instead of leaving the page", async () => {
    mountedAt("phone", "one");
    await waitFor(() => expect(growingLine(MOSS)).not.toBeNull());

    fireEvent.click(growingLine(MOSS)!);
    await act(async () => frame());
    await talkedTo("Moss");
    await waitFor(() =>
      body().getByRole("region", { name: "Conversation with Moss" }),
    );

    await act(async () => {
      window.dispatchEvent(new window.Event("popstate"));
      await frame();
    });
    expect([
      body().queryByRole("region", { name: "Conversation with Moss" }),
      growingLine(MOSS),
    ]).toEqual([null, null]);

    await act(async () => {
      window.dispatchEvent(new window.Event("popstate"));
      await frame();
    });
    expect(growingLine(MOSS)).not.toBeNull();
  });

  test("a page started where a Tendy was left open starts on the list", async () => {
    mountedAt("phone", "one", leftIn({ kind: "tendy", tendy: MOSS }));
    await waitFor(() => expect(growingLine(MOSS)).not.toBeNull());

    expect(
      body().queryByRole("region", { name: "Conversation with Moss" }),
    ).toBeNull();
  });

  test("a phone that reads as a tablet until the page has loaded still starts on the list, the Tendy left open never drawn", async () => {
    const held = controlledWindow(PHONE_BEFORE_LOAD);
    const screens = screensOf(held.window, document.documentElement);
    const { client } = mountedOn(
      screens,
      leftIn({ kind: "tendy", tendy: MOSS }),
      fixture(),
    );
    await act(async () => frame());
    held.measured = PHONE;
    await act(async () => held.changed());
    await waitFor(() => expect(growingLine(MOSS)).not.toBeNull());

    expect(
      body().queryByRole("region", { name: "Conversation with Moss" }),
    ).toBeNull();
    expect(
      client.calls.filter((call) => call.name === "tendies.transcript"),
    ).toEqual([]);
    screens.stop();
  });

  test("when Tend drops and comes back, the person is still in the Tendy they were reading", async () => {
    const { client, clock } = mountedAt("phone", "one");
    await waitFor(() => expect(growingLine(MOSS)).not.toBeNull());
    fireEvent.click(growingLine(MOSS)!);
    await act(async () => frame());
    fireEvent.click(
      within(
        document.querySelector<HTMLElement>("[data-shell-body]")!,
      ).getByRole("button", { name: "Say something to Moss" }),
    );
    await waitFor(() =>
      body().getByRole("region", { name: "Conversation with Moss" }),
    );

    client.reaches(false);
    await act(async () => client.breaks("the daemon ended the data stream"));
    expect(document.querySelector("[data-board-lost]")).not.toBeNull();
    client.reaches(true);
    for (const wait of [1_000, 2_000])
      await act(async () => clock.advance(wait));
    await waitFor(() =>
      expect(document.querySelector("[data-board-lost]")).toBeNull(),
    );
    expect(
      body().getByRole("region", { name: "Conversation with Moss" }),
    ).toBeDefined();
    expect(growingLine(MOSS)).toBeNull();
  });

  test("an ask is answered from its card in the asking Tendy's conversation", async () => {
    const ask = fixture().asks[0]!;
    const { client } = mountedAt("phone", "one", HOME_OPENING, fixture());
    const card = await askedIn(WREN, "Linden", ask.id);
    await act(async () => {
      fireEvent.click(within(card).getByRole("radio", { name: "Per plan" }));
      await frame();
    });
    expect(
      client.calls
        .filter((call) => call.name === "asks.answer")
        .map((call) => call.input),
    ).toEqual([
      {
        ask: ask.id,
        version: ask.version,
        replies: [{ kind: "picked", labels: ["Per plan"], words: "" }],
      },
    ]);
  });
});

const LONG =
  "Cap each endpoint on its own, so that a burst of calls on one endpoint never slows down any of the others";

const longChoice = (data: Data): Data => ({
  ...data,
  asks: data.asks.map((ask, at) => {
    const [question] = questionsOf(ask);
    if (at !== 0 || question === undefined) return ask;
    return {
      ...ask,
      wants: withQuestions(ask.wants, [
        {
          ...question,
          ownWords: "shown",
          options: question.options.map((option, index) =>
            index === 0 ? { ...option, label: LONG } : option,
          ),
        },
      ]),
    };
  }),
});

describe("an ask on a phone", () => {
  const shownAsk = async () => {
    const ask = fixture().asks[0]!;
    mountedAt("phone", "one", HOME_OPENING, longChoice(fixture()));
    return await askedIn(WREN, "Linden", ask.id);
  };

  test("a long choice is shown whole: on touch it wraps, grows as tall as its words, and reads from the left", async () => {
    const card = await shownAsk();

    const choice = within(card).getByRole("radio", { name: LONG });
    expect(choice.textContent).toContain(LONG);
    expect(choice.classList.contains("whitespace-normal")).toBe(true);
    expect(choice.classList.contains("touch:min-h-11")).toBe(true);
  });

  test("what a choice leads to is a quiet line under it on touch, not a hover tip alone", async () => {
    const card = await shownAsk();

    const leads = within(card).getByText("Each endpoint gets its own limit.");
    expect([
      leads.classList.contains("hidden"),
      leads.classList.contains("text-muted"),
    ]).toEqual([false, true]);
    expect(
      within(card)
        .getByRole("radio", { name: LONG })
        .getAttribute("aria-describedby")
        ?.split(" "),
    ).toContain(leads.id);
  });

  test("the field for one's own words is a finger's height on touch", async () => {
    const card = await shownAsk();

    expect(
      within(card).getByRole("textbox").classList.contains("touch:min-h-11"),
    ).toBe(true);
  });
});

describe("the page on a tablet on its side", () => {
  test("the list stands beside the Tendy that is open", async () => {
    mountedAt("tablet", "beside", HOME_OPENING, fixture());
    await waitFor(() => expect(growingLine(MOSS)).not.toBeNull());

    fireEvent.click(growingLine(MOSS)!);
    await talkedTo("Moss");
    await waitFor(() =>
      body().getByRole("region", { name: "Conversation with Moss" }),
    );
    expect(growingLine(MOSS)).not.toBeNull();
    expect(body().queryByRole("tablist")).toBeNull();
  });
});

describe("what decides how the page looks", () => {
  const PAIRED = relayReach({
    name: "iPhone",
    relay: "https://relay.test",
    words: phoneWordsFor("phone"),
    versions: { here: "0.0.1", computer: null, outdated: false },
    forget: async () => {},
  });

  const barOn = async (
    kind: ScreenKind,
    layout: Layout,
    reach: GardenReach,
  ) => {
    mountedOn(heldScreens(kind, layout), HOME_OPENING, fixture(), reach);
    const bar = await waitFor(() =>
      document.querySelector<HTMLElement>("[data-shell-top]")!,
    );
    const look = bar.className;
    cleanup();
    return look;
  };

  test("the screen does, never whether the app is paired: a phone and a window each look the same either way, and unlike each other", async () => {
    const [phone, pairedPhone, window, pairedWindow] = [
      await barOn("phone", "one", WINDOW_REACH),
      await barOn("phone", "one", PAIRED),
      await barOn("desktop", "panes", WINDOW_REACH),
      await barOn("desktop", "panes", PAIRED),
    ];
    expect([
      phone === pairedPhone,
      window === pairedWindow,
      phone === window,
    ]).toEqual([true, true, false]);
  });

  test("a question pressed on a phone rises on its own sheet, though the page was never paired", async () => {
    const { view } = mountedAt("phone", "one");
    await waitFor(() => expect(growingLine(MOSS)).not.toBeNull());
    const question = questionsOf(fixture().asks[0]!)[0]!.question;
    fireEvent.click(
      within(document.querySelector<HTMLElement>("[data-plots]")!)
        .getAllByRole("button")
        .find((one) => one.textContent?.includes(question))!,
    );
    const sheet = await waitFor(() => view.getByRole("dialog"));
    expect(sheet.textContent).toContain(question);
  });
});
