import "../../test-support/dom";
import { WINDOW_REACH } from "../kit/offered";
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
  failed,
  fakeClient,
  waiting,
  type Script,
} from "../../../../packages/client/src/fake";
import {
  questionsOf,
  PageId,
  TendyId,
  ThreadId,
  type Letter,
  type LiveLine,
  type Thread,
} from "../../../../packages/protocol/src/index";
import type { Data } from "../../../../packages/view/src/index";
import {
  FIXTURE_NOW,
  fixture,
  fixtureBodies,
  GARDEN_DESCRIPTION,
} from "../../../../packages/view/src/fake";
import { Look } from "../../../../packages/kit/src/parts/look/look";
import { manualClock, seqIds } from "../../../../packages/world/src/fake";
import { RESTING_APPEARANCE } from "../../test-support/appearance";
import { DESK_SCREENS } from "../../test-support/screens";
import { answersBodies } from "../../test-support/pages";
import { GardenApp, HOME_OPENING } from "../garden-app";
import { fakeScroll } from "../../test-support/scroll";
import { pickingNothing } from "../../test-support/files";
import { NOWHERE } from "../shell/tabs";
import { revealInBrowser } from "../files/downloads";
import { NO_ALERTS } from "../asks/alerts";
import { fakeVisibility } from "../../test-support/visibility";
import { memoryNotes } from "../../test-support/starts";
import { fakeStored } from "../stored/fake";

import { readsOf } from "../../test-support/comments";
import { bubblesFolded } from "../../test-support/descriptions/ports";

afterEach(cleanup);

const OTTER = TendyId.spelled("t-dusk-otter");
const HANDOFF = PageId.spelled("handoff");

const SCRIPT: Script = {
  "tendies.transcript": () => answered({ rows: [], older: null, newer: null }),
  "comments.send": () => answered({ sent: 3 }),
  "comments.reply": () => answered({ replied: 1 }),
  "comments.resolve": () => answered({ resolved: 1 }),
  "boards.page": answersBodies(fixtureBodies()),
  "asks.answer": (input: { readonly ask: string; readonly replies: unknown }) =>
    answered({
      ask: input.ask,
      by: "person",
      at: "2026-11-11T11:31:00.000Z",
      replies: input.replies,
      undoUntil: "2026-11-11T11:31:10.000Z",
    }),
};

type Stashes = Parameters<typeof GardenApp>[0]["stashes"];

const tallScroll = () => {
  const scroll = fakeScroll();
  scroll.tall = 600;
  return scroll;
};

const mountedWith = (
  live: readonly LiveLine[],
  data: Data,
  stashes: Stashes = bubblesFolded,
  scroll = tallScroll(),
) => mountedOn(SCRIPT, live, data, stashes, scroll);

const mountedOn = (
  script: Script,
  live: readonly LiveLine[],
  data: Data,
  stashes: Stashes,
  scroll: ReturnType<typeof tallScroll>,
) => {
  const client = fakeClient({ live, reachable: true, script, stream: [data] });
  render(
    <GardenApp
      practice={null}
      stashes={stashes}
      stored={fakeStored()}
      starts={memoryNotes().notes}
      client={client}
      clock={manualClock(FIXTURE_NOW)}
      every={() => () => {}}
      opening={HOME_OPENING}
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
      scroll={scroll}
      visibility={fakeVisibility()}
      files={pickingNothing}
      reveal={revealInBrowser}
      alerts={NO_ALERTS}
      updates={null}
      overlay={null}
      screens={DESK_SCREENS}
      reach={WINDOW_REACH}
      platform="other"
    />,
  );
  return {
    client,
    sent: (name: string) =>
      client.calls
        .filter((call) => call.name === name)
        .map((call) => call.input),
  };
};

const mounted = () => mountedWith([], fixture());

const canvas = (): HTMLElement =>
  (document.querySelector("[data-commentable]")?.closest("[role=tabpanel]") ??
    null) as HTMLElement;
const willow = (): HTMLElement => {
  const line = within(document.body)
    .getAllByRole("tree", { name: "Gardens" })
    .reverse()
    .map((tree) => within(tree).queryByRole("treeitem", { name: /Willow/ }))
    .find((one) => one !== null);
  if (line === undefined || line === null)
    throw new Error("no tree named Gardens lists Willow yet");
  return line;
};

const openOtter = async () => {
  fireEvent.click(await waitFor(() => willow()));
  await waitFor(() => expect(canvas()).not.toBeNull());
};

const box = (name: string) =>
  within(canvas()).getByRole("textbox", { name }) as HTMLTextAreaElement;

const keyed = (words: string, name: string) => {
  fireEvent.change(box(name), { target: { value: words } });
  fireEvent.keyDown(box(name), { key: "Enter", metaKey: true });
};

const draftWords = () =>
  [...canvas().querySelectorAll("[data-draft-words]")].map(
    (each) => each.textContent ?? "",
  );

const behindDots = (): readonly string[] =>
  [...canvas().querySelectorAll<HTMLElement>("[data-comment-dot]")].flatMap(
    (dot) => {
      fireEvent.click(dot);
      const words = draftWords();
      fireEvent.click(
        within(
          document.querySelector<HTMLElement>("[data-dot-thread]")!,
        ).getByRole("button", { name: "Close the comments" }),
      );
      return words;
    },
  );

const listed = (): HTMLElement => {
  fireEvent.click(
    within(document.querySelector<HTMLElement>("[data-zoom]")!).getByRole(
      "button",
      { name: "Comment mode (N)" },
    ),
  );
  const bar = document.querySelector<HTMLElement>("[data-comment-bar]");
  if (bar !== null)
    fireEvent.click(within(bar).getByRole("button", { name: /^Comments/ }));
  return document.querySelector<HTMLElement>("[data-comment-panel]")!;
};

const pageCard = (): HTMLElement =>
  canvas()
    .querySelector<HTMLElement>("[data-commentable]")!
    .closest<HTMLElement>("[data-card]")!;

const threadsAfter = (data: Data, threads: readonly Thread[]): Data => ({
  ...data,
  threads: [...data.threads, ...threads],
});

const sentThread = (
  id: string,
  resolved: Thread["resolved"],
  replies: Thread["replies"],
): Thread => ({
  id: ThreadId.spelled(id),
  tendy: OTTER,
  from: { kind: "person" },
  about: {
    kind: "page",
    page: HANDOFF,
    on: {
      kind: "element",
      selector: "p:nth-of-type(1)",
      quote: "The invoice lines now round half to even.",
    },
  },
  body: "Who asked?",
  at: "2026-11-11T11:28:00.000Z",
  replies,
  resolved,
});

describe("comments on a Tendy's page, on the fake's data", () => {
  test("a box of a diagram on the board takes a comment of its own, sent about that box", async () => {
    const map = Look.sample.text
      .split("\n")
      .filter((line) => !line.startsWith("root ="));
    const text = [
      ...GARDEN_DESCRIPTION.replace(
        "[asks, waiting, page,",
        "[asks, waiting, map, page,",
      ).split("\n"),
      ...map,
    ].join("\n");
    const data = fixture();
    const { sent } = mountedWith([], {
      ...data,
      descriptions: data.descriptions.map((one) =>
        one.tendy === OTTER ? { ...one, text } : one,
      ),
    });
    await openOtter();
    const roster = await waitFor(() =>
      canvas().querySelector<HTMLElement>('[data-diagram-node="roster"]')!,
    );
    act(() => roster.focus({ preventScroll: true }));
    fireEvent.keyDown(document.activeElement!, { key: "m" });
    keyed("Why once per change?", "Comment");
    fireEvent.keyDown(document.activeElement!, { key: "Enter", metaKey: true });
    await waitFor(() => expect(sent("comments.send").length).toBe(1));
    const letters = sent("comments.send") as readonly {
      readonly letter: Letter;
    }[];
    expect(
      letters.flatMap(({ letter }) =>
        letter.comments.map((one) => [one.about, one.body]),
      ),
    ).toEqual([
      [
        {
          kind: "part",
          name: "Roster (roster) in Roster change",
          on: { kind: "page" },
        },
        "Why once per change?",
      ],
    ]);
  });

  test("by keyboard alone: comment on two blocks and the page, send them as one letter, then answer, resolve and reopen the thread", async () => {
    const { client, sent } = mounted();
    await openOtter();
    act(() => pageCard().focus({ preventScroll: true }));
    const targets = () => [
      ...canvas().querySelectorAll<HTMLElement>("[data-comment-target]"),
    ];
    targets()[0]!.focus({ preventScroll: true });
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    fireEvent.keyDown(document.activeElement!, { key: "m" });
    keyed("Who asked?", "Comment");
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    fireEvent.keyDown(document.activeElement!, { key: "m" });
    keyed("Credits too?", "Comment");
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    fireEvent.keyDown(document.activeElement!, { key: "m" });
    keyed("Clear handoff.", "Comment");
    expect(behindDots()).toEqual([
      "Clear handoff.",
      "Who asked?",
      "Credits too?",
    ]);
    expect(sent("comments.send")).toEqual([]);
    fireEvent.keyDown(document.activeElement!, { key: "Enter", metaKey: true });
    await waitFor(() =>
      expect(
        canvas().querySelector("[data-canvas-send]")?.textContent,
      ).not.toContain("to send"),
    );
    const letters = sent("comments.send") as readonly {
      readonly letter: {
        readonly to: string;
        readonly comments: readonly unknown[];
      };
    }[];
    expect(
      letters.map(({ letter }) => [letter.to, letter.comments.length]),
    ).toEqual([[OTTER, 3]]);
    await act(async () =>
      client.show(
        threadsAfter(fixture(), [
          sentThread("th-sent", null, [
            {
              from: { kind: "tendy", tendy: OTTER },
              body: "Finance did.",
              at: "2026-11-11T11:29:00.000Z",
            },
            {
              from: { kind: "tend" },
              body: "Delivered.",
              at: "2026-11-11T11:29:00.000Z",
            },
          ]),
        ]),
      ),
    );
    const dot = canvas().querySelector<HTMLElement>(
      '[data-comment-dot="p:nth-of-type(1)"]',
    )!;
    const unread = dot.hasAttribute("data-unread");
    fireEvent.click(dot);
    expect([
      unread,
      dot.hasAttribute("data-unread"),
      [...document.querySelectorAll("[data-dot-thread] [data-said-by]")].map(
        (said) => said.getAttribute("data-said-by"),
      ),
    ]).toEqual([true, false, ["You", "Willow", "Tend"]]);
    keyed("Thanks.", "Reply");
    fireEvent.click(within(canvas()).getByRole("button", { name: "Resolve" }));
    await waitFor(() =>
      expect(sent("comments.resolve")).toEqual([
        { thread: "th-sent", resolved: true },
      ]),
    );
    await act(async () =>
      client.show(
        threadsAfter(fixture(), [
          sentThread(
            "th-sent",
            { by: { kind: "person" }, at: "2026-11-11T11:30:00.000Z" },
            [],
          ),
        ]),
      ),
    );
    const list = listed();
    expect(within(list).getByRole("region", { name: "Resolved" })).toBeTruthy();
    fireEvent.click(
      within(list).getByRole("button", { name: /^Open comment 1/ }),
    );
    const opened = document.querySelector<HTMLElement>(
      '[data-thread="th-sent"]',
    )!;
    expect(opened.textContent).toContain("Resolved by you at 11:30 AM");
    const reopen = within(opened).getByRole("button", { name: "Reopen" });
    fireEvent.click(reopen, { detail: 2 });
    fireEvent.click(reopen);
    await waitFor(() =>
      expect(sent("comments.resolve")).toEqual([
        { thread: "th-sent", resolved: true },
        { thread: "th-sent", resolved: false },
      ]),
    );
    expect(sent("comments.reply")).toEqual([
      { thread: "th-sent", body: "Thanks." },
    ]);
  });

  test("drafts survive stepping out and back and a lost connection, and nothing is sent", async () => {
    const { client, sent } = mounted();
    await openOtter();
    fireEvent.click(pageCard());
    fireEvent.click(
      within(canvas()).getByRole("button", { name: /^Comment on / }),
    );
    keyed("Kept for later.", "Comment");
    fireEvent.click(
      within(
        within(document.body).getByRole("navigation", {
          name: "Where you are",
        }),
      ).getByRole("button", { name: "Home" }),
    );
    await waitFor(() => expect(canvas()).toBeNull());
    client.reaches(false);
    await act(async () => client.breaks("the daemon ended the data stream"));
    fireEvent.click(await waitFor(() => willow()));
    await waitFor(() =>
      expect(canvas()?.querySelector("[data-comment-dot]")).not.toBeNull(),
    );
    expect(behindDots()).toEqual(["Kept for later."]);
    expect(canvas().querySelector("[data-canvas-send]")?.textContent).toContain(
      "1 to send",
    );
    expect(sent("comments.send")).toEqual([]);
  });
});

describe("unsent comments are kept on this device through a reload", () => {
  const kept = () => {
    const held = new Map<string, string>();
    return (key: string) => ({
      read: () => held.get(key) ?? null,
      write: (text: string) => void held.set(key, text),
    });
  };
  const drawn = () => {
    const scroll = tallScroll();
    scroll.placeOf = (element) =>
      element.hasAttribute("data-spot-layer")
        ? { width: 400, height: 800 }
        : null;
    return scroll;
  };
  const sendLine = () =>
    canvas().querySelector<HTMLElement>("[data-canvas-send]")?.textContent ??
    null;
  const pins = () =>
    [...canvas().querySelectorAll<HTMLElement>("[data-spot-pin]")].map(
      (pin) => [pin.textContent, pin.getAttribute("data-spot-pin")],
    );
  const REED = TendyId.spelled("t-reed");
  const thistle = (): HTMLElement => {
    const line = within(document.body)
      .getAllByRole("tree", { name: "Gardens" })
      .reverse()
      .map((tree) => within(tree).queryByRole("treeitem", { name: /Thistle/ }))
      .find((one) => one !== null);
    if (line === undefined || line === null)
      throw new Error("no tree named Gardens lists Thistle yet");
    return line;
  };
  const openReed = async () => {
    fireEvent.click(await waitFor(() => thistle()));
    await waitFor(() =>
      expect(
        document.querySelector("[data-conversation] iframe"),
      ).not.toBeNull(),
    );
  };
  test("a half-written comment on empty board space has a pin to return to after reload", async () => {
    const stashes = kept();
    mountedWith([], fixture(), stashes, drawn());
    await openReed();
    fireEvent.keyDown(document.body, { key: "n" });
    fireEvent.click(
      canvas().querySelector<HTMLElement>("[data-conversation]")!,
      { clientX: 500, clientY: 300 },
    );
    fireEvent.change(
      within(canvas()).getByRole("textbox", { name: "Comment" }),
      { target: { value: "Make room here" } },
    );
    cleanup();
    mountedWith([], fixture(), stashes, drawn());
    await openReed();
    fireEvent.click(
      await within(canvas()).findByRole("button", {
        name: /Comment .*on the board/,
      }),
    );
    expect(canvas().querySelector("[data-dot-thread]")?.textContent).toContain(
      "Make room here",
    );
  });

  const drafted = async (stashes: ReturnType<typeof kept>) => {
    mountedWith([], fixture(), stashes, drawn());
    await openReed();
    fireEvent.click(pageCard());
    fireEvent.click(
      within(canvas()).getByRole("button", { name: /^Comment on / }),
      { detail: 1 },
    );
    fireEvent.click(canvas().querySelector<HTMLElement>("[data-spot-layer]")!, {
      offsetX: 100,
      offsetY: 400,
    });
    keyed("Move this up.", "Comment");
    fireEvent.click(pageCard());
    fireEvent.click(
      within(canvas()).getByRole("button", { name: /^Comment on / }),
    );
    keyed("Clear handoff.", "Comment");
    return [draftWords(), pins(), sendLine()];
  };

  test("a draft on a spot and one on the whole card come back after the page is mounted again, behind the spot's pin with its number, counted in the Send line", async () => {
    const stashes = kept();
    const before = await drafted(stashes);
    expect(before).toEqual([
      [],
      [["1", "25% 50%"]],
      "Comments · 2 to send to ThistleSend",
    ]);
    cleanup();
    mountedWith([], fixture(), stashes, drawn());
    await openReed();
    const back = [behindDots(), pins(), sendLine()];
    fireEvent.click(canvas().querySelector<HTMLElement>("[data-spot-pin]")!);
    expect([
      back,
      readsOf(canvas().querySelector("[data-spot-box] [data-draft]")!),
    ]).toEqual([
      [
        ["Clear handoff."],
        [["1", "25% 50%"]],
        "Comments · 2 to send to ThistleSend",
      ],
      "On Invoice preview: Move this up.",
    ]);
  });

  const placedAt = (offsetX: number, words: string) => {
    fireEvent.click(pageCard());
    fireEvent.click(
      within(canvas()).getByRole("button", { name: /^Comment on / }),
      { detail: 1 },
    );
    fireEvent.click(canvas().querySelector<HTMLElement>("[data-spot-layer]")!, {
      offsetX,
      offsetY: 400,
    });
    keyed(words, "Comment");
  };

  test("three pins, the second dropped, and a reload: the third reads 2, as its panel row does, before the reload and after", async () => {
    const stashes = kept();
    mountedWith([], fixture(), stashes, drawn());
    await openReed();
    placedAt(100, "One.");
    placedAt(200, "Two.");
    placedAt(300, "Three.");
    fireEvent.click(
      canvas().querySelector<HTMLElement>('[data-spot-pin="50% 50%"]')!,
    );
    fireEvent.click(
      within(canvas().querySelector<HTMLElement>("[data-spot-box]")!).getByRole(
        "button",
        { name: "Delete" },
      ),
    );
    const dropped = pins();
    cleanup();
    mountedWith([], fixture(), stashes, drawn());
    await openReed();
    expect([dropped, pins()]).toEqual([
      [
        ["1", "25% 50%"],
        ["2", "75% 50%"],
      ],
      [
        ["1", "25% 50%"],
        ["2", "75% 50%"],
      ],
    ]);
  });

  test("a draft placed after a resolved thread, reloaded and sent, has its thread come back with the number its pin showed", async () => {
    const stashes = kept();
    const resolved: Thread = {
      id: ThreadId.spelled("th-done"),
      tendy: REED,
      from: { kind: "person" },
      about: {
        kind: "page",
        page: PageId.spelled("invoice-preview"),
        on: { kind: "spot", x: 75, y: 25, words: "", heading: "" },
      },
      body: "Done with.",
      at: "2026-11-11T11:20:00.000Z",
      replies: [],
      resolved: { by: { kind: "person" }, at: "2026-11-11T11:21:00.000Z" },
    };
    const before = threadsAfter(fixture(), [resolved]);
    const shown = mountedWith([], before, stashes, drawn());
    await openReed();
    placedAt(100, "Move this up.");
    const placed = pins();
    cleanup();
    const again = mountedWith([], before, stashes, drawn());
    await openReed();
    const reloaded = pins();
    fireEvent.click(
      within(
        canvas().querySelector<HTMLElement>("[data-canvas-send]")!,
      ).getByRole("button", { name: "Send" }),
    );
    await waitFor(() =>
      expect(
        canvas().querySelector("[data-canvas-send]")?.textContent,
      ).not.toContain("to send"),
    );
    const made: Thread = {
      id: ThreadId.spelled("th-made"),
      tendy: REED,
      from: { kind: "person" },
      about: {
        kind: "page",
        page: PageId.spelled("invoice-preview"),
        on: { kind: "spot", x: 25, y: 50, words: "", heading: "" },
      },
      body: "Move this up.",
      at: "2026-11-11T11:31:00.000Z",
      replies: [],
      resolved: null,
    };
    cleanup();
    mountedWith(
      [],
      threadsAfter(fixture(), [resolved, made]),
      stashes,
      drawn(),
    );
    await openReed();
    expect([
      placed,
      reloaded,
      again.sent("comments.send").length,
      shown.sent("comments.send").length,
      pins(),
    ]).toEqual([
      [["2", "25% 50%"]],
      [["2", "25% 50%"]],
      1,
      0,
      [["2", "25% 50%"]],
    ]);
  });

  test("four pins placed at the corners go in one letter in the order they were numbered, and their threads, made one after another, read 1 to 4 where they were placed", async () => {
    const stashes = kept();
    const corners = [
      [40, 80, "Top left."],
      [360, 80, "Top right."],
      [40, 720, "Bottom left."],
      [360, 720, "Bottom right."],
    ] as const;
    const shown = mountedWith([], fixture(), stashes, drawn());
    await openReed();
    corners.forEach(([offsetX, offsetY, words]) => {
      fireEvent.click(pageCard());
      fireEvent.click(
        within(canvas()).getByRole("button", { name: /^Comment on / }),
        { detail: 1 },
      );
      fireEvent.click(
        canvas().querySelector<HTMLElement>("[data-spot-layer]")!,
        { offsetX, offsetY },
      );
      keyed(words, "Comment");
    });
    const placed = pins();
    fireEvent.click(
      within(
        canvas().querySelector<HTMLElement>("[data-canvas-send]")!,
      ).getByRole("button", { name: "Send" }),
    );
    await waitFor(() =>
      expect(
        canvas().querySelector("[data-canvas-send]")?.textContent,
      ).not.toContain("to send"),
    );
    const letter = (
      shown.sent("comments.send")[0] as { readonly letter: Letter }
    ).letter;
    const made = letter.comments.map((comment, at): Thread => ({
      id: ThreadId.spelled(`th-${9 - at}`),
      tendy: REED,
      from: { kind: "person" },
      about: comment.about,
      body: comment.body,
      at: new Date(Date.parse("2026-11-11T11:31:00.000Z") + at).toISOString(),
      replies: [],
      resolved: null,
    }));
    cleanup();
    mountedWith([], threadsAfter(fixture(), made), stashes, drawn());
    await openReed();
    expect([
      letter.comments.map((comment) => comment.body),
      placed,
      pins(),
    ]).toEqual([
      ["Top left.", "Top right.", "Bottom left.", "Bottom right."],
      [
        ["1", "10% 10%"],
        ["2", "90% 10%"],
        ["3", "10% 90%"],
        ["4", "90% 90%"],
      ],
      [
        ["1", "10% 10%"],
        ["2", "90% 10%"],
        ["3", "10% 90%"],
        ["4", "90% 90%"],
      ],
    ]);
  });

  test("drafts kept on this device before pins kept their numbers are numbered once, in the order they were kept", async () => {
    const stashes = kept();
    const spotAt = (id: string, x: number) => ({
      id,
      letter: {
        kind: "comments",
        to: REED,
        comments: [
          {
            about: {
              kind: "page",
              page: "invoice-preview",
              on: { kind: "spot", x, y: 50 },
            },
            body: `At ${x}.`,
          },
        ],
      },
    });
    stashes("tend.comments.drafts.window").write(
      JSON.stringify([spotAt("d-1", 75), spotAt("d-2", 25)]),
    );
    mountedWith([], fixture(), stashes, drawn());
    await openReed();
    expect(pins()).toEqual([
      ["1", "75% 50%"],
      ["2", "25% 50%"],
    ]);
  });

  const wholeOpened = () => {
    fireEvent.click(pageCard());
    fireEvent.click(
      within(canvas()).getByRole("button", { name: /^Comment on / }),
    );
    return box("Comment") as HTMLTextAreaElement;
  };

  test("words typed into a comment and not added come back after a reload, and are gone once its own Close or Esc closes it", async () => {
    const stashes = kept();
    mountedWith([], fixture(), stashes, drawn());
    await openReed();
    fireEvent.change(wholeOpened(), { target: { value: "Half a thought" } });
    cleanup();
    mountedWith([], fixture(), stashes, drawn());
    await openReed();
    const back = wholeOpened().value;
    fireEvent.click(within(canvas()).getByRole("button", { name: "Close" }));
    const closed = wholeOpened().value;
    fireEvent.change(box("Comment"), { target: { value: "Another thought" } });
    fireEvent.keyDown(box("Comment"), { key: "Escape" });
    cleanup();
    mountedWith([], fixture(), stashes, drawn());
    await openReed();
    expect([back, closed, wholeOpened().value]).toEqual([
      "Half a thought",
      "",
      "",
    ]);
  });

  test("words typed into a comment and not added become an unsent comment when their card is gone, and come back as that comment with the page", async () => {
    const stashes = kept();
    mountedWith([], fixture(), stashes, drawn());
    await openReed();
    fireEvent.change(wholeOpened(), { target: { value: "Half a thought" } });
    cleanup();
    const gone = fixture();
    mountedWith(
      [],
      {
        ...gone,
        drawn: gone.drawn.filter((one) => one.by !== REED),
        pages: gone.pages.filter((one) => one.tendy !== REED),
      },
      stashes,
      drawn(),
    );
    fireEvent.click(await waitFor(() => thistle()));
    await waitFor(() =>
      expect(document.querySelector("[data-conversation]")).not.toBeNull(),
    );
    cleanup();
    mountedWith([], fixture(), stashes, drawn());
    await openReed();
    expect([behindDots(), wholeOpened().value]).toEqual([
      ["Half a thought"],
      "",
    ]);
  });

  test("a kept draft whose card is gone when the page comes back stays in the list, unsent and named, and is back on its card when the page is", async () => {
    const stashes = kept();
    await drafted(stashes);
    cleanup();
    const gone = fixture();
    mountedWith(
      [],
      {
        ...gone,
        drawn: gone.drawn.filter((one) => one.by !== REED),
        pages: gone.pages.filter((one) => one.tendy !== REED),
      },
      stashes,
      drawn(),
    );
    fireEvent.click(await waitFor(() => thistle()));
    await waitFor(() =>
      expect(document.querySelector("[data-conversation]")).not.toBeNull(),
    );
    const waiting = document.querySelector("[data-canvas-send]")?.textContent;
    const away = [
      [...listed().querySelectorAll("[data-panel-place]")].map(
        (row) => row.textContent,
      ),
      waiting,
    ];
    cleanup();
    mountedWith([], fixture(), stashes, drawn());
    await openReed();
    expect([away, behindDots(), pins(), sendLine()]).toEqual([
      [
        [
          "On Invoice preview, no longer drawn",
          "On Invoice preview, no longer drawn",
        ],
        "Comments · 2 to send to ThistleSend",
      ],
      ["Clear handoff."],
      [["1", "25% 50%"]],
      "Comments · 2 to send to ThistleSend",
    ]);
  });
});

describe("a comment letter's place opens the page at its thread", () => {
  const NOTES = PageId.spelled("notes");
  const about = (thread: Thread) => ({
    id: thread.id,
    about: thread.about,
    body: thread.body,
  });
  const lettered = (threads: readonly Thread[]): LiveLine => ({
    kind: "stand",
    epoch: "e-1",
    n: 1,
    page: {
      rows: [
        {
          n: 0,
          at: "2026-11-11T11:28:00.000Z",
          row: {
            kind: "mail",
            from: { kind: "tend" },
            words: "The person left comments.",
            about: { kind: "comments", threads: threads.map(about) },
          },
        },
      ],
      older: null,
      newer: null,
    },
    open: [],
    queued: [],
  });

  test("a press on a place of the page drawn alongside opens its thread there; a page it holds that nothing draws names its place in words and opens nothing", async () => {
    const shown = sentThread("th-shown", null, []);
    const elsewhere = {
      ...sentThread("th-elsewhere", null, []),
      about: {
        kind: "page" as const,
        page: NOTES,
        on: { kind: "page" as const },
      },
      body: "Shorter?",
    };
    const held = threadsAfter(fixture(), [shown, elsewhere]);
    mountedWith([lettered([shown, elsewhere]), lettered([shown, elsewhere])], {
      ...held,
      pages: [
        ...held.pages,
        { tendy: OTTER, page: NOTES, format: "markdown", revision: 1 },
      ],
    });
    await openOtter();
    fireEvent.click(
      within(document.body).getByRole("button", {
        name: "Say something to Willow",
      }),
    );
    fireEvent.click(
      await waitFor(() =>
        within(document.body).getByRole("button", { name: /2 comments on/ }),
      ),
    );
    expect(canvas().querySelector('[data-thread="th-shown"]')).toBeNull();
    const places = [
      ...document.querySelectorAll<HTMLElement>(
        "[data-letter-comments] [data-comment-place]",
      ),
    ];
    expect(places.map((place) => [place.tagName, place.textContent])).toEqual([
      ["BUTTON", "The invoice lines now round half to even."],
      ["SPAN", "The whole page"],
    ]);
    fireEvent.click(places[0]!);
    await waitFor(() =>
      expect(canvas().querySelector('[data-thread="th-shown"]')).not.toBeNull(),
    );
  });
});

describe("a comment on an ask outlives the ask", () => {
  const LINDEN = TendyId.spelled("t-tidal-wren");
  const ASK = fixture().asks[0]!;
  const QUESTION = questionsOf(ASK)[0]!.question;
  const answeredData = (data: Data): Data => ({
    ...data,
    asks: data.asks.filter((one) => one.id !== ASK.id),
    answered: [
      ...data.answered,
      {
        ask: ASK,
        at: "2026-11-11T11:31:00.000Z",
        replies: [{ kind: "picked", labels: ["Per plan"], words: "" }],
        closed: "answered",
      },
    ],
  });
  const withdrawn = (data: Data): Data => ({
    ...data,
    asks: data.asks.filter((one) => one.id !== ASK.id),
  });
  const board = (): HTMLElement =>
    document.querySelector<HTMLElement>("[data-conversation]")!;
  const askCard = (): HTMLElement =>
    board()
      .querySelector<HTMLElement>(`[data-ask="${ASK.id}"]`)!
      .closest<HTMLElement>("[data-card]")!;
  const openLinden = async () => {
    const line = await waitFor(() => {
      const found = within(document.body)
        .getAllByRole("tree", { name: "Gardens" })
        .reverse()
        .map((tree) => within(tree).queryByRole("treeitem", { name: /Linden/ }))
        .find((one) => one !== null);
      if (found === undefined || found === null)
        throw new Error("no tree named Gardens lists Linden yet");
      return found;
    });
    fireEvent.click(line);
    await waitFor(() =>
      expect(board().querySelector(`[data-ask="${ASK.id}"]`)).not.toBeNull(),
    );
  };
  const commentOnAsk = (words: string) => {
    fireEvent.click(askCard());
    fireEvent.click(
      within(board()).getByRole("button", { name: /^Comment on / }),
    );
    fireEvent.change(
      within(board()).getByRole("textbox", { name: "Comment" }),
      { target: { value: words } },
    );
  };
  const added = (words: string) => {
    commentOnAsk(words);
    fireEvent.keyDown(
      within(board()).getByRole("textbox", { name: "Comment" }),
      { key: "Enter", metaKey: true },
    );
  };
  const answerPerPlan = async () => {
    await act(async () => {
      fireEvent.click(
        within(askCard()).getByRole("radio", { name: /Per plan/ }),
      );
      await Promise.resolve();
    });
  };
  const rowsOf = (list: HTMLElement): readonly string[] =>
    [...list.querySelectorAll("[data-panel-comment]")].map(
      (row) =>
        `${row.querySelector("[data-panel-place]")?.textContent ?? ""}${row.querySelector("[data-panel-words]")?.textContent ?? ""}`,
    );
  const bodiesSent = (client: ReturnType<typeof mountedWith>["client"]) =>
    client.calls
      .filter((call) => call.name === "comments.send")
      .map((call) =>
        (call.input as { readonly letter: Letter }).letter.comments.map(
          (comment) => comment.body,
        ),
      );
  const sendLineWords = () =>
    document.querySelector<HTMLElement>("[data-canvas-send]")?.textContent ??
    null;
  const pressSendLine = async () => {
    await act(async () => {
      fireEvent.click(
        within(
          document.querySelector<HTMLElement>("[data-canvas-send]")!,
        ).getByRole("button", { name: "Send" }),
      );
      await Promise.resolve();
    });
  };
  const settled = async () => {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  };
  const leftTwice = async (
    client: ReturnType<typeof mountedWith>["client"],
  ) => {
    commentOnAsk("First.");
    await act(async () => client.show(withdrawn(fixture())));
    await act(async () => client.show(fixture()));
    await waitFor(() =>
      expect(board().querySelector(`[data-ask="${ASK.id}"]`)).not.toBeNull(),
    );
    commentOnAsk("Second.");
    await act(async () => client.show(withdrawn(fixture())));
  };
  const firstOnce = (
    script: (input: never) => ReturnType<typeof answered>,
  ): Script => {
    const calls = { made: 0 };
    return {
      ...SCRIPT,
      "comments.send": (input: never) => {
        calls.made += 1;
        return calls.made === 1 ? script(input) : answered({ sent: 1 });
      },
    } as Script;
  };

  test("words typed on an ask reach its Tendy once when the frame without the ask lands before the answer returns, and nothing of them is left unsent", async () => {
    const { client } = mountedWith([], fixture());
    await openLinden();
    commentOnAsk("Half a thought on the cap.");
    const release = client.holds();
    await answerPerPlan();
    await act(async () => client.show(answeredData(fixture())));
    await act(async () => release());
    await settled();
    await waitFor(
      () =>
        expect(bodiesSent(client)).toEqual([["Half a thought on the cap."]]),
      { timeout: 500 },
    );
    await settled();
    expect([bodiesSent(client), sendLineWords()]).toEqual([
      [["Half a thought on the cap."]],
      null,
    ]);
  });

  test("the same ask leaving twice with words typed on it leaves two unsent rows, each removed by itself", async () => {
    const { client } = mountedWith([], fixture());
    await openLinden();
    await leftTwice(client);
    const list = listed();
    const both = rowsOf(list).map((row) =>
      row.replace(/^On an ask that is no longer kept/, ""),
    );
    fireEvent.click(
      within(list).getByRole("button", { name: "Remove draft 1" }),
    );
    expect([
      both,
      rowsOf(list).map((row) =>
        row.replace(/^On an ask that is no longer kept/, ""),
      ),
    ]).toEqual([["First.", "Second."], ["Second."]]);
  });

  test("a left row with the other held back by its tick is sent alone", async () => {
    const { client } = mountedWith([], fixture());
    await openLinden();
    await leftTwice(client);
    const list = listed();
    fireEvent.click(
      within(list).getByRole("checkbox", { name: "Send draft 2" }),
    );
    await act(async () => {
      fireEvent.click(within(list).getByRole("button", { name: "Send 1" }));
      await Promise.resolve();
    });
    await waitFor(() => expect(bodiesSent(client)).toEqual([["First."]]), {
      timeout: 500,
    });
    await settled();
    expect(rowsOf(list).map((row) => row.includes("Second."))).toEqual([true]);
  });

  test("answering while an earlier send to the same Tendy was refused sends only the new comment, and the refusal and its Try again stay", async () => {
    const { client } = mountedOn(
      firstOnce(() => failed(409, "refused", "Linden's inbox is full.")),
      [],
      fixture(),
      () => NOWHERE,
      tallScroll(),
    );
    await openLinden();
    added("First.");
    await pressSendLine();
    await waitFor(
      () => expect(sendLineWords()).toContain("Linden's inbox is full."),
      { timeout: 500 },
    );
    added("Second.");
    await answerPerPlan();
    await waitFor(
      () => expect(bodiesSent(client)).toEqual([["First."], ["Second."]]),
      { timeout: 500 },
    );
    await settled();
    const line = document.querySelector<HTMLElement>("[data-canvas-send]")!;
    expect([
      line.textContent?.includes("Linden's inbox is full."),
      within(line).queryByRole("button", { name: "Try again" }) !== null,
    ]).toEqual([true, true]);
  });

  test("answering while an earlier send to the same Tendy waits on a link sends only the new comment, and the earlier one still waits", async () => {
    const { client } = mountedOn(
      firstOnce(() => waiting("call-w", "devbox")),
      [],
      fixture(),
      () => NOWHERE,
      tallScroll(),
    );
    await openLinden();
    added("First.");
    await pressSendLine();
    await waitFor(
      () => expect(sendLineWords()).toContain("for the link to devbox"),
      { timeout: 500 },
    );
    added("Second.");
    await answerPerPlan();
    await waitFor(
      () => expect(bodiesSent(client)).toEqual([["First."], ["Second."]]),
      { timeout: 500 },
    );
    await settled();
    expect(sendLineWords()).toContain("for the link to devbox");
  });

  test("an answer that is refused sends no comment and keeps the one on the ask", async () => {
    const { client } = mountedOn(
      {
        ...SCRIPT,
        "asks.answer": () =>
          failed(409, "refused", "That ask was already answered."),
      },
      [],
      fixture(),
      () => NOWHERE,
      tallScroll(),
    );
    await openLinden();
    added("Kept.");
    await answerPerPlan();
    await settled();
    expect([bodiesSent(client), sendLineWords()]).toEqual([
      [],
      "Comments · 1 to send to LindenSend",
    ]);
  });

  test("an answer that waits on a link sends no comment and keeps the one on the ask", async () => {
    const { client } = mountedOn(
      { ...SCRIPT, "asks.answer": () => waiting("call-a", "devbox") },
      [],
      fixture(),
      () => NOWHERE,
      tallScroll(),
    );
    await openLinden();
    added("Kept.");
    await answerPerPlan();
    await settled();
    expect([bodiesSent(client), sendLineWords()]).toEqual([
      [],
      "Comments · 1 to send to LindenSend",
    ]);
  });

  test("M, ⌘Enter, ⌘Enter sends a comment on a selected ask and leaves its answer open", async () => {
    const { client, sent } = mounted();
    await openLinden();
    fireEvent.click(askCard());
    fireEvent.keyDown(document.activeElement!, { key: "m" });
    const field = within(board()).getByRole("textbox", { name: "Comment" });
    const press = { key: "Enter", metaKey: true };
    fireEvent.change(field, { target: { value: "Can I see both limits?" } });
    fireEvent.keyDown(field, press);
    fireEvent.keyDown(document.activeElement!, { ...press, repeat: true });
    expect(bodiesSent(client)).toEqual([]);
    await act(
      async () => void fireEvent.keyDown(document.activeElement!, press),
    );
    expect(bodiesSent(client)).toEqual([["Can I see both limits?"]]);
    expect(sent("asks.answer")).toEqual([]);
  });

  test("answering an ask sends the comment added on it after the answer, in the same press", async () => {
    const { client } = mountedWith([], fixture());
    await openLinden();
    added("Per plan, but cap the free tier lower.");
    await answerPerPlan();
    await waitFor(
      () =>
        expect(
          client.calls
            .map((call) => call.name)
            .filter(
              (name) => name === "asks.answer" || name === "comments.send",
            ),
        ).toEqual(["asks.answer", "comments.send"]),
      { timeout: 500 },
    );
    const letter = (
      client.calls.find((call) => call.name === "comments.send")!.input as {
        readonly letter: Letter;
      }
    ).letter;
    expect([letter.to, letter.comments]).toEqual([
      LINDEN,
      [
        {
          about: { kind: "ask", ask: ASK.id, on: { kind: "page" } },
          body: "Per plan, but cap the free tier lower.",
        },
      ],
    ]);
  });

  test("in the comment mode a press on one option of an ask comments on that option and does not pick it, and the comment goes with the answer", async () => {
    const { client } = mountedWith([], fixture());
    await openLinden();
    fireEvent.keyDown(document.body, { key: "n" });
    const option = within(askCard()).getByRole("radio", { name: /Per plan/ });
    fireEvent.click(
      within(option).getByText("One limit covers every call a plan makes."),
    );
    const box = within(board()).getByRole("textbox", { name: "Comment" });
    const picked = option.getAttribute("aria-checked");
    const holder = option.parentElement!;
    const heading =
      within(board()).queryByText(
        "On option Per plan of question 1 in Cap per endpoint, or per plan?",
      ) !== null;
    fireEvent.change(box, { target: { value: "Which plans?" } });
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    fireEvent.keyDown(document.body, { key: "Escape" });
    await answerPerPlan();
    await waitFor(
      () =>
        expect(client.calls.some((call) => call.name === "comments.send")).toBe(
          true,
        ),
      { timeout: 500 },
    );
    const about = (
      client.calls.find((call) => call.name === "comments.send")!.input as {
        readonly letter: Letter;
      }
    ).letter.comments[0]!.about;
    const on = about.on.kind === "element" ? about.on : null;
    expect([
      picked,
      heading,
      about.kind,
      holder.matches(on?.selector ?? "x"),
      on?.quote,
    ]).toEqual([
      "false",
      true,
      "ask",
      true,
      "Per plan One limit covers every call a plan makes.",
    ]);
  });

  test("words typed on an ask and not added go with the answer too", async () => {
    const { client } = mountedWith([], fixture());
    await openLinden();
    commentOnAsk("Half a thought on the cap.");
    await answerPerPlan();
    await waitFor(
      () =>
        expect(
          client.calls
            .filter((call) => call.name === "comments.send")
            .map((call) =>
              (call.input as { readonly letter: Letter }).letter.comments.map(
                (comment) => comment.body,
              ),
            ),
        ).toEqual([["Half a thought on the cap."]]),
      { timeout: 500 },
    );
  });

  test("a comment added on an ask that is withdrawn before it is sent stays in the list, unsent, where it can be sent or removed", async () => {
    const { client, sent } = mountedWith([], fixture());
    await openLinden();
    added("Per endpoint reads better.");
    await act(async () => client.show(withdrawn(fixture())));
    expect(board().querySelector(`[data-ask="${ASK.id}"]`)).toBeNull();
    const list = listed();
    const rows = rowsOf(list);
    fireEvent.click(
      within(list).getByRole("button", { name: "Remove draft 1" }),
    );
    expect([rows, rowsOf(list), sent("comments.send")]).toEqual([
      ["On an ask that is no longer keptPer endpoint reads better."],
      [],
      [],
    ]);
  });

  test("a comment added on an ask answered elsewhere names the ask as answered, and its Send sends it", async () => {
    const { client, sent } = mountedWith([], fixture());
    await openLinden();
    added("Per endpoint reads better.");
    await act(async () => client.show(answeredData(fixture())));
    const list = listed();
    expect(rowsOf(list)).toEqual([
      `On the ask “${QUESTION}”, answeredPer endpoint reads better.`,
    ]);
    fireEvent.click(within(list).getByRole("button", { name: "Send 1" }));
    await waitFor(() => expect(sent("comments.send").length).toBe(1), {
      timeout: 500,
    });
  });

  test("a sent comment on an ask since answered reaches the list and names the ask as answered", async () => {
    const thread: Thread = {
      id: ThreadId.spelled("th-ask"),
      tendy: LINDEN,
      from: { kind: "person" },
      about: { kind: "ask", ask: ASK.id, on: { kind: "page" } },
      body: "Why per plan?",
      at: "2026-11-11T11:28:00.000Z",
      replies: [],
      resolved: null,
    };
    mountedWith([], threadsAfter(answeredData(fixture()), [thread]));
    fireEvent.click(
      await waitFor(() =>
        within(document.body)
          .getAllByRole("tree", { name: "Gardens" })
          .reverse()
          .map((tree) =>
            within(tree).queryByRole("treeitem", { name: /Linden/ }),
          )
          .find((one) => one !== null)!,
      ),
    );
    await waitFor(
      () => expect(document.querySelector("[data-zoom]")).not.toBeNull(),
      { timeout: 500 },
    );
    expect(rowsOf(listed())).toEqual([
      `On the ask “${QUESTION}”, answeredWhy per plan?`,
    ]);
  });
});
