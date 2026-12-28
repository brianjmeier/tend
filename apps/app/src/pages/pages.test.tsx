import "../../test-support/dom";
import { WINDOW_REACH, type GardenReach } from "../kit/offered";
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
  type FakeClient,
  type Frame,
} from "../../../../packages/client/src/fake";
import {
  PageId,
  TendyId,
  ThreadId,
  type PageBody,
  type Thread,
} from "../../../../packages/protocol/src/index";
import type {
  Data,
  DrawingView,
  DrawnPage,
} from "../../../../packages/view/src/index";
import {
  FIXTURE_NOW,
  fixture,
  fixtureBodies,
} from "../../../../packages/view/src/fake";
import { manualClock, seqIds } from "../../../../packages/world/src/fake";
import { RESTING_APPEARANCE } from "../../test-support/appearance";
import { DESK_SCREENS } from "../../test-support/screens";
import { drawnWith } from "../../test-support/boards";
import { CommentsGiven } from "../../test-support/comments";
import { answersBodies } from "../../test-support/pages";
import { GardenApp, HOME_OPENING } from "../garden-app";
import { RENDERS } from "../descriptions/region-kinds/regions";
import { fakeScroll } from "../../test-support/scroll";
import { pickingNothing } from "../../test-support/files";
import { NOWHERE } from "../shell/tabs";
import { revealInBrowser } from "../files/downloads";
import { NO_ALERTS } from "../asks/alerts";
import { fakeVisibility } from "../../test-support/visibility";
import { answeredLater, memoryNotes } from "../../test-support/starts";
import {
  asks,
  boxOf,
  NONCE,
  runsTo,
  sizes,
  windowGives,
} from "../../test-support/descriptions/page-frames";
import { StartNotesContext, startNotes } from "../descriptions/starts";
import { TouchSheets } from "../screen/back";
import { fakeStored } from "../stored/fake";

afterEach(cleanup);

const OTTER = TendyId.spelled("t-dusk-otter");
const HANDOFF = PageId.spelled("handoff");

const md = (markdown: string): PageBody => ({ kind: "markdown", markdown });

const FIRST = md("The first words.");
const SECOND = md("The second words.");

const named = (revision: number): readonly DrawnPage[] => [
  { tendy: OTTER, page: HANDOFF, format: "markdown", revision },
];

const drawing = (
  revision: number,
  format: DrawnPage["format"] = "markdown",
): DrawingView => ({
  by: "Willow",
  maker: "Willow",
  line: "Drawn by Willow just now.",
  drawing: {
    kind: "page",
    tendy: OTTER,
    page: HANDOFF,
    format,
    revision,
    on: { board: { kind: "tendy", tendy: OTTER }, region: "canvas" as never },
  },
});

type Shows = {
  readonly revision: number;
  readonly regions: "canvas" | "both" | "none";
  readonly threads: readonly Thread[];
};

const read = (revision: number, body: PageBody): Frame =>
  answered({ revision, body });

const board = (frames: () => Frame) => {
  const client = fakeClient({
    live: [],
    reachable: true,
    script: { "boards.page": () => frames() },
    stream: [],
  });
  const Canvas = RENDERS.canvas;
  const Drawn = RENDERS.drawn;
  const ui = ({ revision, regions, threads }: Shows) => (
    <CommentsGiven
      call={client.call}
      ids={seqIds()}
      threads={threads}
      waiting={[]}
      named={regions === "none" ? [] : named(revision)}
      now={FIXTURE_NOW}
    >
      {regions === "none" ? null : (
        <Canvas
          title={null}
          view={{ tendy: OTTER, drawn: drawing(revision), emptyLine: "" }}
        />
      )}
      {regions === "both" ? (
        <Drawn title="Handoff" view={drawing(revision)} />
      ) : null}
    </CommentsGiven>
  );
  const { view } = drawnWith(ui({ revision: 1, regions: "none", threads: [] }));
  const calls = (): number =>
    client.calls.filter((call) => call.name === "boards.page").length;
  return {
    client,
    view,
    calls,
    show: (shows: Shows) => view.rerender(ui(shows)),
    text: () => view.container.textContent ?? "",
  };
};

const comment = (view: ReturnType<typeof board>["view"]) => {
  const card = view.container.querySelector<HTMLElement>("[data-card]");
  if (card !== null && !card.hasAttribute("data-selected"))
    fireEvent.click(card);
  return within(view.container).queryByRole("button", { name: /^Comment on / });
};

const released = async (release: () => void): Promise<void> => {
  await act(async () => release());
};

const firstShown = async (page: ReturnType<typeof board>): Promise<void> => {
  page.show({ revision: 1, regions: "canvas", threads: [] });
  await waitFor(() => expect(page.text()).toContain("The first words."));
};

describe("a page's words are fetched while a region shows it", () => {
  test("while the first body is on its way the region shows the kit's loader with a visible name, no page text and no Comment press; then the page", async () => {
    const page = board(() => read(1, FIRST));
    const release = page.client.holds();
    page.show({ revision: 1, regions: "canvas", threads: [] });
    const status = within(page.view.container).getByRole("status");
    const waiting = [
      status.textContent,
      status.querySelector("[data-loader]") !== null,
      page.text().includes("The first words."),
      comment(page.view),
    ];
    await released(release);
    await waitFor(() => expect(page.text()).toContain("The first words."));
    expect(waiting).toEqual(["Loading the page handoff", true, false, null]);
    expect(within(page.view.container).queryByRole("status")).toBeNull();
    expect(comment(page.view)).not.toBeNull();
  });

  test("two regions showing one page make one call", async () => {
    const page = board(() => read(1, FIRST));
    page.show({ revision: 1, regions: "both", threads: [] });
    await waitFor(() =>
      expect(page.view.container.querySelectorAll("[data-page]").length).toBe(
        2,
      ),
    );
    expect(page.calls()).toBe(1);
  });

  test("a page the data names that no region shows is not fetched", async () => {
    const page = board(() => read(1, FIRST));
    await act(async () => {});
    expect(page.calls()).toBe(0);
  });

  test("a redraw keeps the old words on screen, with no loader over them, until the new ones arrive, then swaps", async () => {
    let now = read(1, FIRST);
    const page = board(() => now);
    await firstShown(page);
    now = read(2, SECOND);
    const release = page.client.holds();
    page.show({ revision: 2, regions: "canvas", threads: [] });
    const between = [
      page.text().includes("The first words."),
      within(page.view.container).queryByRole("status"),
    ];
    await released(release);
    await waitFor(() => expect(page.text()).toContain("The second words."));
    expect(between).toEqual([true, null]);
    expect(page.text()).not.toContain("The first words.");
    expect(page.calls()).toBe(2);
  });

  test("an answer older than the newest revision asked for is dropped when it arrives late", async () => {
    const answers = [read(2, SECOND), read(1, FIRST)];
    const page = board(() => answers.shift()!);
    const first = page.client.holds();
    page.show({ revision: 1, regions: "canvas", threads: [] });
    const second = page.client.holds();
    page.show({ revision: 2, regions: "canvas", threads: [] });
    await released(second);
    await waitFor(() => expect(page.text()).toContain("The second words."));
    await released(first);
    expect(page.text()).toContain("The second words.");
    expect(page.text()).not.toContain("The first words.");
  });

  test("an answer older than the newest revision asked for is dropped when it arrives first: the loader stays until the newer words come", async () => {
    const answers = [read(1, FIRST), read(2, SECOND)];
    const page = board(() => answers.shift()!);
    const first = page.client.holds();
    page.show({ revision: 1, regions: "canvas", threads: [] });
    const second = page.client.holds();
    page.show({ revision: 2, regions: "canvas", threads: [] });
    await released(first);
    const between = [
      page.text().includes("The first words."),
      within(page.view.container).queryByRole("status")?.textContent,
    ];
    await released(second);
    await waitFor(() => expect(page.text()).toContain("The second words."));
    expect(between).toEqual([false, "Loading the page handoff"]);
  });

  test("an answer older than the words already held is dropped, even when it is the revision asked for", async () => {
    const answers = [read(3, md("The third words.")), read(2, SECOND)];
    const page = board(() => answers.shift()!);
    const first = page.client.holds();
    page.show({ revision: 1, regions: "canvas", threads: [] });
    const second = page.client.holds();
    page.show({ revision: 2, regions: "canvas", threads: [] });
    await released(second);
    await waitFor(() => expect(page.text()).toContain("The third words."));
    await released(first);
    expect(page.text()).toContain("The third words.");
  });

  test("an answer newer than asked is kept, and the data naming that revision later fetches nothing more", async () => {
    const page = board(() => read(2, SECOND));
    page.show({ revision: 1, regions: "canvas", threads: [] });
    await waitFor(() => expect(page.text()).toContain("The second words."));
    page.show({ revision: 2, regions: "canvas", threads: [] });
    expect(page.calls()).toBe(1);
  });
});

describe("a page whose words were refused", () => {
  test("with nothing to show says the refusal's words in one line with Try again carrying the retry glyph, and Try again calls again", async () => {
    let now = failed(
      404,
      "unknown",
      'Willow does not show a page "handoff" now',
    );
    const page = board(() => now);
    page.show({ revision: 1, regions: "canvas", threads: [] });
    const alert = await within(page.view.container).findByRole("alert");
    const press = within(page.view.container).getByRole("button", {
      name: "Try again",
    });
    const shown = [
      alert.textContent,
      press.querySelector("svg") !== null,
      page.text().includes("Loading"),
      comment(page.view),
    ];
    now = read(1, FIRST);
    fireEvent.click(press);
    await waitFor(() => expect(page.text()).toContain("The first words."));
    expect(shown).toEqual([
      'Willow does not show a page "handoff" now',
      true,
      false,
      null,
    ]);
    expect(within(page.view.container).queryByRole("alert")).toBeNull();
    expect(page.calls()).toBe(2);
  });

  test("a refusal for a revision older than the newest asked for draws no line", async () => {
    const answers = [read(2, SECOND), failed(404, "unknown", "gone by now")];
    const page = board(() => answers.shift()!);
    const first = page.client.holds();
    page.show({ revision: 1, regions: "canvas", threads: [] });
    const second = page.client.holds();
    page.show({ revision: 2, regions: "canvas", threads: [] });
    await released(second);
    await waitFor(() => expect(page.text()).toContain("The second words."));
    await released(first);
    expect(within(page.view.container).queryByRole("alert")).toBeNull();
  });

  test("with an older body on screen keeps that body, with the same line above it", async () => {
    let now = read(1, FIRST);
    const page = board(() => now);
    await firstShown(page);
    now = failed(503, "unreachable", "Tend is not answering");
    page.show({ revision: 2, regions: "canvas", threads: [] });
    const alert = await within(page.view.container).findByRole("alert");
    const line = alert.closest("[data-page-refused]")!;
    const words = page.view.container.querySelector("[data-page]")!;
    expect(alert.textContent).toBe("Tend is not answering");
    expect(page.text()).toContain("The first words.");
    expect(
      line.compareDocumentPosition(words) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      within(page.view.container).getByRole("button", { name: "Try again" }),
    ).toBeDefined();
  });
});

describe("a page refused while Tend could not be reached", () => {
  test("is fetched again by itself when data arrives again, and the line goes", async () => {
    let now = failed(503, "unreachable", "Tend is not answering");
    const page = board(() => now);
    page.show({ revision: 1, regions: "canvas", threads: [] });
    await within(page.view.container).findByRole("alert");
    now = read(1, FIRST);
    page.show({ revision: 1, regions: "canvas", threads: [] });
    await waitFor(() => expect(page.text()).toContain("The first words."));
    expect(within(page.view.container).queryByRole("alert")).toBeNull();
    expect(page.calls()).toBe(2);
  });

  test("is not asked for twice while its second try is still going", async () => {
    let now = failed(503, "unreachable", "Tend is not answering");
    const page = board(() => now);
    page.show({ revision: 1, regions: "canvas", threads: [] });
    await within(page.view.container).findByRole("alert");
    now = read(1, FIRST);
    const release = page.client.holds();
    page.show({ revision: 1, regions: "canvas", threads: [] });
    page.show({ revision: 1, regions: "canvas", threads: [] });
    await released(release);
    await waitFor(() => expect(page.text()).toContain("The first words."));
    expect(page.calls()).toBe(2);
  });

  test("any other refusal waits for Try again, however much data arrives", async () => {
    const page = board(() =>
      failed(404, "unknown", 'Willow does not show a page "handoff" now'),
    );
    page.show({ revision: 1, regions: "canvas", threads: [] });
    await within(page.view.container).findByRole("alert");
    page.show({ revision: 1, regions: "canvas", threads: [] });
    page.show({ revision: 1, regions: "canvas", threads: [] });
    await act(async () => {});
    expect(within(page.view.container).getByRole("alert").textContent).toBe(
      'Willow does not show a page "handoff" now',
    );
    expect(page.calls()).toBe(1);
  });
});

describe("an html page on a canvas, in its card", () => {
  const CHART = PageId.spelled("chart");
  const htmlCanvas = (frames: () => Frame) => {
    const client = fakeClient({
      live: [],
      reachable: true,
      script: { "boards.page": () => frames() },
      stream: [],
    });
    const Canvas = RENDERS.canvas;
    const { view } = drawnWith(
      <CommentsGiven
        call={client.call}
        ids={seqIds()}
        threads={[]}
        waiting={[]}
        named={[{ tendy: OTTER, page: CHART, format: "html", revision: 1 }]}
        now={FIXTURE_NOW}
      >
        <Canvas
          title={null}
          view={{
            tendy: OTTER,
            drawn: {
              by: "Willow",
              maker: "Willow",
              line: "Willow drew this · just now",
              drawing: {
                kind: "page",
                tendy: OTTER,
                page: CHART,
                format: "html",
                revision: 1,
                on: {
                  board: { kind: "tendy", tendy: OTTER },
                  region: "canvas" as never,
                },
              },
            },
            emptyLine: "",
          }}
        />
      </CommentsGiven>,
    );
    return { client, view };
  };
  const inset = (element: Element): boolean =>
    element.closest("[data-drawing-card]") !== null;

  test("keeps the loader, the refusal line, what sits over the frame and the frame itself inside the one card", async () => {
    let now = failed(404, "unknown", 'Willow does not show a page "chart" now');
    const { client, view } = htmlCanvas(() => now);
    const release = client.holds();
    const loading = inset(within(view.container).getByRole("status"));
    await released(release);
    const alert = await within(view.container).findByRole("alert");
    const refused = inset(alert);
    now = answered({
      revision: 1,
      body: { kind: "html", html: "<h1>Spend by week</h1>" },
    });
    fireEvent.click(
      within(view.container).getByRole("button", { name: "Try again" }),
    );
    const frame = await waitFor(() => {
      const found = view.container.querySelector("iframe");
      expect(found).not.toBeNull();
      return found!;
    });
    fireEvent.click(view.container.querySelector<HTMLElement>("[data-card]")!);
    fireEvent.click(
      within(view.container).getByRole("button", { name: /^Comment on / }),
      { detail: 1 },
    );
    fireEvent.keyDown(
      view.container.querySelector<HTMLElement>("[data-spot-layer]")!,
      { key: "Escape" },
    );
    const composer = within(view.container).getByRole("textbox", {
      name: "Comment",
    });
    expect([loading, refused, inset(composer), inset(frame)]).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });
});

describe("a page the data no longer names", () => {
  test("is let go: drawn again later at the same revision, it is fetched again", async () => {
    const page = board(() => read(1, FIRST));
    await firstShown(page);
    page.show({ revision: 1, regions: "none", threads: [] });
    page.show({ revision: 1, regions: "canvas", threads: [] });
    await waitFor(() => expect(page.text()).toContain("The first words."));
    expect(page.calls()).toBe(2);
  });

  test("while it is still named, a region shown again uses the words held and makes no call", async () => {
    const page = board(() => read(1, FIRST));
    await firstShown(page);
    page.show({ revision: 1, regions: "both", threads: [] });
    expect(page.calls()).toBe(1);
  });
});

describe("comments wait for the page's words", () => {
  const thread: Thread = {
    id: ThreadId.spelled("th-first"),
    tendy: OTTER,
    from: { kind: "person" },
    about: {
      kind: "page",
      page: HANDOFF,
      on: {
        kind: "element",
        selector: "p:nth-of-type(1)",
        quote: "first words",
      },
    },
    body: "Which words?",
    at: "2026-11-11T11:20:00.000Z",
    replies: [],
    resolved: null,
  };

  test("no Comment press and no thread before the body is there, and the thread is placed on its block once it arrives", async () => {
    const held = board(() => read(1, FIRST));
    const release = held.client.holds();
    held.show({ revision: 1, regions: "canvas", threads: [thread] });
    const before = [
      comment(held.view),
      held.view.container.querySelector("[data-pin]"),
      held.text().includes("Which words?"),
    ];
    await released(release);
    await waitFor(() =>
      expect(
        held.view.container.querySelector(
          '[data-block="p:nth-of-type(1)"] [data-pin]',
        ),
      ).not.toBeNull(),
    );
    expect(before).toEqual([null, null, false]);
    expect(comment(held.view)).not.toBeNull();
    expect(held.calls()).toBe(1);
  });
});

describe("the words held, across the app", () => {
  const mounted = (client: FakeClient) => mountedWith(client, WINDOW_REACH);

  const mountedWith = (client: FakeClient, reach: GardenReach) =>
    render(
      <GardenApp
        practice={null}
        stashes={() => NOWHERE}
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
        scroll={fakeScroll()}
        visibility={fakeVisibility()}
        files={pickingNothing}
        reveal={revealInBrowser}
        alerts={NO_ALERTS}
        updates={null}
        overlay={null}
        screens={DESK_SCREENS}
        reach={reach}
        platform="other"
      />,
    );

  const canvas = (): HTMLElement =>
    within(document.body).getByRole("tabpanel", { name: "Willow" });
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
    await waitFor(() =>
      expect(
        canvas().querySelector("[data-drawing-card] header h3")?.textContent,
      ).toBe("Rounding handed to review"),
    );
  };

  test("a client that reads pages but may not comment draws the page with no Comment press, no threads and no drafts to send, and asks nothing of comments", async () => {
    const client = fakeClient({
      live: [],
      reachable: true,
      script: {
        "tendies.transcript": () =>
          answered({ rows: [], older: null, newer: null }),
        "boards.page": answersBodies(fixtureBodies()),
      },
      stream: [fixture()],
    });
    mountedWith(client, {
      ...WINDOW_REACH,
      offered: { ...WINDOW_REACH.offered, commentPages: false },
    });
    await openOtter();
    const page = canvas().querySelector("[data-commentable]") as HTMLElement;
    fireEvent.click(page.closest<HTMLElement>("[data-card]")!);
    fireEvent.keyDown(page.closest<HTMLElement>("[data-card]")!, { key: "m" });
    expect([
      within(canvas()).queryByRole("button", { name: /Comment/ }),
      within(canvas()).queryByRole("textbox", { name: "Comment" }),
      canvas().querySelectorAll("[data-thread]").length,
      client.calls.filter((call) => call.name.startsWith("comments.")).length,
    ]).toEqual([null, null, 0, 0]);
  });

  test("a lost connection changes nothing: the body already held stays shown, and nothing is fetched again", async () => {
    const client = fakeClient({
      live: [],
      reachable: true,
      script: {
        "tendies.transcript": () =>
          answered({ rows: [], older: null, newer: null }),
        "boards.page": answersBodies(fixtureBodies()),
      },
      stream: [fixture()],
    });
    mounted(client);
    await openOtter();
    await act(async () => client.breaks("the line went quiet"));
    await waitFor(() =>
      expect(document.querySelector("[data-board-lost]")).not.toBeNull(),
    );
    expect(
      canvas().querySelector("[data-drawing-card] header h3")?.textContent,
    ).toBe("Rounding handed to review");
    expect(
      client.calls.filter((call) => call.name === "boards.page"),
    ).toHaveLength(1);
  });

  test("a page the data stops naming is let go at the root, and fetched again once the data names it again", async () => {
    const whole = fixture();
    const without: Data = {
      ...whole,
      drawn: whole.drawn.filter((one) => one.by !== OTTER),
      pages: whole.pages.filter((one) => one.tendy !== OTTER),
    };
    const client = fakeClient({
      live: [],
      reachable: true,
      script: {
        "tendies.transcript": () =>
          answered({ rows: [], older: null, newer: null }),
        "boards.page": answersBodies(fixtureBodies()),
      },
      stream: [whole],
    });
    mounted(client);
    await openOtter();
    await act(async () => client.show(without));
    await waitFor(() =>
      expect(canvas().querySelector("[data-page]")).toBeNull(),
    );
    await act(async () => client.show(whole));
    await waitFor(() =>
      expect(
        canvas().querySelector("[data-drawing-card] header h3")?.textContent,
      ).toBe("Rounding handed to review"),
    );
    expect(
      client.calls.filter((call) => call.name === "boards.page"),
    ).toHaveLength(2);
  });
});

describe("a page opens over the whole window and goes back to its card", () => {
  const FILE = {
    kind: "file",
    name: "handoff.html",
    hash: "d".repeat(64),
    bytes: 16,
    width: 1280,
    height: 800,
  } as const;

  const HANDOFF_FILE = {
    data: Buffer.from("<p>Handoff</p>\n\n").toString("base64"),
    total: 16,
  };

  const onCanvas = (
    client: FakeClient,
    revision: number,
    format: DrawnPage["format"],
  ) => {
    const Canvas = RENDERS.canvas;
    return (
      <CommentsGiven
        call={client.call}
        ids={seqIds()}
        threads={[]}
        waiting={[]}
        named={named(revision)}
        now={FIXTURE_NOW}
      >
        <Canvas
          title="Handoff"
          view={{
            tendy: OTTER,
            drawn: drawing(revision, format),
            emptyLine: "",
          }}
        />
      </CommentsGiven>
    );
  };

  const design = async () => {
    const client = fakeClient({
      live: [],
      reachable: true,
      script: {
        "boards.page": () => read(shown, shown === 2 ? FIRST : FILE),
        "boards.pageFile": () => answered(HANDOFF_FILE),
      },
      stream: [],
    });
    let shown = 1;
    const ui = () =>
      onCanvas(client, shown, shown === 2 ? "markdown" : "scripted");
    const { view } = drawnWith(ui());
    await waitFor(() => expect(frames()).toHaveLength(1));
    const redrawn = (): void => {
      shown += 1;
      view.rerender(ui());
    };
    return { client, redrawn };
  };

  const frames = () => [...document.querySelectorAll("iframe")];
  const whole = () => within(document.body).queryByRole("dialog");

  test("the design runs in one place at a time, fills the window, and Back or Escape returns it to its card at its own size", async () => {
    const { client } = await design();
    const opens = within(document.body).getByRole("button", {
      name: /full screen$/,
    });
    for (const leaves of [
      () =>
        fireEvent.click(within(whole()!).getByRole("button", { name: "Back" })),
      () => fireEvent.keyDown(whole()!, { key: "Escape" }),
    ]) {
      fireEvent.click(opens);
      expect(frames()).toHaveLength(1);
      expect(whole()!.contains(frames()[0]!)).toBe(true);
      expect(frames()[0]!.style.width).toBe("");
      leaves();
      expect(whole()).toBeNull();
      expect(frames().map((one) => one.style.width)).toEqual(["1280px"]);
    }
    expect(
      client.calls.filter((call) => call.name === "boards.pageFile"),
    ).toHaveLength(1);
  });

  test("Back presses nothing on the card behind it, and Tab goes from Back into the design and round again", async () => {
    await design();
    const card = document.querySelector("[data-card]")!;
    const selected = card.hasAttribute("data-selected");
    fireEvent.click(
      within(document.body).getByRole("button", { name: /full screen$/ }),
    );
    const back = within(whole()!).getByRole("button", { name: "Back" });
    expect(fireEvent.keyDown(back, { key: "Tab" })).toBe(true);
    act(() =>
      whole()!.querySelector<HTMLElement>("[data-focus-back]")!.focus(),
    );
    expect(document.activeElement).toBe(back);
    fireEvent.click(back);
    expect(card.hasAttribute("data-selected")).toBe(selected);
  });

  test("nothing behind it can be reached while it is open, and Escape closes it wherever the focus is", async () => {
    await design();
    const board = document.querySelector("[data-card]")!;
    const reached = () => board.closest("[inert]") === null;
    fireEvent.click(
      within(document.body).getByRole("button", { name: /full screen$/ }),
    );
    const open = [reached(), whole()!.closest("[inert]") === null];
    act(() => (document.activeElement as HTMLElement).blur());
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect([open, whole(), reached()]).toEqual([[false, true], null, true]);
  });

  test("Escape is left to a dialog that opened over it", async () => {
    await design();
    fireEvent.click(
      within(document.body).getByRole("button", { name: /full screen$/ }),
    );
    const over = document.createElement("div");
    over.setAttribute("aria-modal", "true");
    document.body.append(over);
    fireEvent.keyDown(document.body, { key: "Escape" });
    const stayed = whole() !== null;
    over.remove();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect([stayed, whole()]).toEqual([true, null]);
  });

  test("a page drawn again as words leaves full screen, and does not take the window back when it is a design again", async () => {
    const { redrawn } = await design();
    fireEvent.click(
      within(document.body).getByRole("button", { name: /full screen$/ }),
    );
    redrawn();
    await waitFor(() => expect(whole()).toBeNull());
    redrawn();
    await waitFor(() => expect(frames()).toHaveLength(1));
    expect(whole()).toBeNull();
  });

  const PLANTING: Extract<PageBody, { readonly kind: "scripted" }> = {
    kind: "scripted",
    html: "<p>Pick a bed</p>",
    presses: [
      {
        label: "Plant it",
        tool: "beds.plant",
        input: {},
        open: ["note"],
        glyph: null,
      },
    ],
    tells: false,
  };

  const card = async (
    body: Exclude<PageBody, { readonly kind: "markdown" }>,
    sheets: boolean,
  ) => {
    windowGives(NONCE);
    let shown = { revision: 1, body };
    const client = fakeClient({
      live: [],
      reachable: true,
      script: {
        "boards.page": () => read(shown.revision, shown.body),
        "boards.pageFile": () => answered(HANDOFF_FILE),
        "boards.fields": () =>
          answered([
            {
              name: "note",
              required: true,
              says: null,
              takes: { kind: "text" },
            },
          ]),
      },
      stream: [],
    });
    const answering = answeredLater(memoryNotes());
    const notes = startNotes(answering.keeps);
    const back = (): (() => void) => () => {};
    const ui = () => (
      <TouchSheets.Provider value={sheets ? back : null}>
        <StartNotesContext.Provider value={notes}>
          {onCanvas(client, shown.revision, "scripted")}
        </StartNotesContext.Provider>
      </TouchSheets.Provider>
    );
    const { scroll, view } = drawnWith(ui());
    const started = (): Promise<void> => act(async () => answering.answer());
    const opens = await within(document.body).findByRole("button", {
      name: /full screen$/,
    });
    await started();
    const redrawn = async (next: typeof body): Promise<void> => {
      const before = frames()[0];
      shown = { revision: shown.revision + 1, body: next };
      view.rerender(ui());
      await waitFor(() => expect(frames()[0]).not.toBe(before));
      await started();
    };
    return { scroll, started, redrawn, open: () => fireEvent.click(opens) };
  };

  afterEach(() => windowGives(null));

  const leave = (): void =>
    void fireEvent.click(
      within(whole()!).getByRole("button", { name: "Back" }),
    );

  test("a page wider than its card's column is back at its own size at once, before it is measured again, so the board has nothing to fit twice", async () => {
    const { scroll, open } = await card(
      { kind: "html", html: "<p>Beds</p>" },
      false,
    );
    const drawnTo = (height: number): void => {
      runsTo(frames()[0]!, 1800, 720);
      scroll.tall = height;
      fireEvent.load(frames()[0]!);
      act(() => scroll.resize());
    };
    drawnTo(900);
    const before = boxOf(frames()[0]!);
    open();
    const whileOpen = boxOf(frames()[0]!);
    leave();
    const back = boxOf(frames()[0]!);
    drawnTo(700);
    expect([before, whileOpen, back, boxOf(frames()[0]!)]).toEqual([
      ["1800px", "900px"],
      ["0px", "160px"],
      ["1800px", "900px"],
      ["1800px", "700px"],
    ]);
  });

  test("a scripted page keeps its size on its card while the note that it is starting is written, then runs at that size", async () => {
    const { started, open } = await card(PLANTING, false);
    sizes(frames()[0]!.contentWindow!, 1800, 900);
    open();
    await started();
    leave();
    const held = document.querySelector<HTMLElement>("[data-frame-room]")!;
    const starting = [frames().length, ...boxOf(held)];
    await started();
    expect([starting, boxOf(frames()[0]!)]).toEqual([
      [0, "1800px", "900px"],
      ["1800px", "900px"],
    ]);
  });

  test("a scripted page drawn again as another page starts at a new page's size, not at the last one's", async () => {
    const { redrawn } = await card(PLANTING, false);
    const fresh = boxOf(frames()[0]!);
    sizes(frames()[0]!.contentWindow!, 1800, 3000);
    await redrawn({ ...PLANTING, html: "<p>Pick a tree</p>" });
    expect(boxOf(frames()[0]!)).toEqual(fresh);
  });

  test("a design drawn from a file keeps its room on its card while the note that it is starting is written", async () => {
    const { started, open } = await card(FILE, false);
    open();
    await started();
    leave();
    const held = document.querySelector<HTMLElement>("[data-frame-room]");
    const starting = [frames().length, held && boxOf(held)];
    await started();
    expect([starting, boxOf(frames()[0]!)]).toEqual([
      [0, ["1280px", "800px"]],
      ["1280px", "800px"],
    ]);
  });

  test.each([
    ["over the window", false],
    ["as a sheet", true],
  ] as const)(
    "%s, Escape in a field of the page's press keeps the page open and the words typed, and closes it once the focus has left the field",
    async (_, sheets) => {
      const { started, open } = await card(PLANTING, sheets);
      open();
      await started();
      act(() =>
        asks(
          frames()[0]!.contentWindow!,
          { kind: "press", label: "Plant it" },
          1,
        ),
      );
      const note = await within(whole()!).findByLabelText("note");
      fireEvent.change(note, { target: { value: "by the wall" } });
      act(() => note.focus());
      fireEvent.keyDown(note, { key: "Escape" });
      const kept = whole()?.querySelector("input")?.value;
      act(() => note.blur());
      fireEvent.keyDown(document.body, { key: "Escape" });
      expect([kept, whole()]).toEqual(["by the wall", null]);
    },
  );

  test("a page of words is read on its card, so it offers no full screen", async () => {
    const page = board(() => read(1, FIRST));
    await firstShown(page);
    expect(
      within(page.view.container).queryByRole("button", {
        name: /full screen$/,
      }),
    ).toBeNull();
  });
});
