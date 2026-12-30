import { chooseOption } from "../../../test-support/select";
import "../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

import {
  formatOf,
  CallId,
  PageId,
  RegionId,
  TendyId,
  type Json,
  type PageBody,
  type Subject,
  type View,
} from "../../../../../packages/protocol/src/index";
import {
  piecesOf,
  type Drawing,
  type DrawingView,
} from "../../../../../packages/view/src/index";
import type { Act } from "../acts";
import { phoneWordsFor } from "../../../../../packages/view/src/phone-line";
import {
  answered,
  failed,
  fakeClient,
  type Script,
} from "../../../../../packages/client/src/fake";
import { fixture, FIXTURE_NOW } from "../../../../../packages/view/src/fake";
import { FAKE_START, seqIds } from "../../../../../packages/world/src/fake";
import { drawnWith } from "../../../test-support/boards";
import { CommentsGiven } from "../../../test-support/comments";
import { answersBodies, namedBy } from "../../../test-support/pages";
import { Reached } from "../../../test-support/reach";
import { voicesOf } from "../../../test-support/voices";
import { relayReach, WINDOW_REACH, type GardenReach } from "../../kit/offered";
import { recordedPresses } from "../../../test-support/descriptions/seen-live";
import { PressesIn } from "../presses";
import {
  pressPort,
  UNSCRIPTED,
} from "../../../test-support/descriptions/ports";
import { GARDEN_IN_VIEW, LiveData } from "../live";
import { RENDERS } from "./regions";

afterEach(cleanup);

const OTTER = TendyId.spelled("t-dusk-otter");
const HANDOFF = PageId.spelled("handoff");

const POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">`;

const MARKDOWN = [
  "# Rounding handed to review",
  "",
  "- Line totals round once.",
  "- Credits too.",
  "",
  "```ts",
  "roundHalfEven(total, 2)",
  "```",
  "",
  "A <script>alert(1)</script> stays words.",
].join("\n");

const words: View = {
  kind: "stack",
  items: [
    { kind: "heading", text: "Retries", level: 2 },
    { kind: "prose", markdown: "Retries back off." },
  ],
};

const PLAN = RegionId.spelled("plan");

const viewed = (view: View): Drawing => ({
  kind: "view",
  pieces: piecesOf(view, "open"),
  on: { board: { kind: "tendy", tendy: OTTER }, region: PLAN },
});

type Paged = { readonly drawing: Drawing; readonly body: PageBody };

const paged = (body: PageBody): Paged => ({
  drawing: {
    kind: "page",
    tendy: OTTER,
    page: HANDOFF,
    format: formatOf(body),
    revision: 1,
    on: {
      board: { kind: "tendy", tendy: OTTER },
      region: RegionId.spelled("canvas"),
    },
  },
  body,
});

const markdownPage = paged({ kind: "markdown", markdown: MARKDOWN });

const htmlPage = paged({ kind: "html", html: "<h1>Invoice 1042</h1>" });

const HEADINGS = [
  "# One",
  "## Two",
  "### Three",
  "#### Four",
  "##### Five",
  "###### Six",
].join("\n\n");

const headingsPage = paged({ kind: "markdown", markdown: HEADINGS });

type Shown = { readonly view: DrawingView; readonly body: PageBody | null };

const by = (drawn: Paged | Drawing): Shown =>
  "body" in drawn
    ? {
        view: {
          by: "Willow",
          maker: "Willow",
          line: "Willow drew this · just now",
          drawing: drawn.drawing,
        },
        body: drawn.body,
      }
    : {
        view: {
          by: "Willow",
          maker: "Willow",
          line: "Willow drew this · just now",
          drawing: drawn,
        },
        body: null,
      };

const shown = async (ui: ReactNode, body: PageBody | null) => {
  const bodies =
    body === null ? [] : [{ tendy: OTTER, page: HANDOFF, revision: 1, body }];
  const call = fakeClient({
    live: [],
    reachable: true,
    script: { "boards.page": answersBodies(bodies) },
    stream: [],
  }).call;
  const { container } = drawnWith(
    <CommentsGiven
      call={call}
      ids={seqIds()}
      threads={[]}
      waiting={[]}
      named={namedBy(bodies)}
      now={FIXTURE_NOW}
    >
      {ui}
    </CommentsGiven>,
  ).view;
  await waitFor(() =>
    expect(container.querySelector("[data-page-fetching]")).toBeNull(),
  );
  return container;
};

const canvas = (drawn: Shown | null) => {
  const Canvas = RENDERS.canvas;
  return shown(
    <LiveData
      live={{
        data: fixture(),
        now: FIXTURE_NOW,
        here: OTTER,
        inView: GARDEN_IN_VIEW,
        act: () => {},
      }}
    >
      <Canvas
        title={null}
        view={{
          tendy: OTTER,
          drawn: drawn === null ? null : drawn.view,
          emptyLine: "",
        }}
      />
    </LiveData>,
    drawn === null ? null : drawn.body,
  );
};

const region = (drawn: Shown) => {
  const Drawn = RENDERS.drawn;
  return shown(<Drawn title="Plan" view={drawn.view} />, drawn.body);
};

describe("a canvas", () => {
  test("nobody drew on says it has nothing yet", async () => {
    expect((await canvas(null)).textContent).toBe(
      "Nothing is drawn on this board yet.",
    );
  });

  test("with a markdown page shows its list and code as elements, under a head that is its first heading and who drew it, with no Comment press until its card is selected", async () => {
    const shownOn = await canvas(by(markdownPage));
    expect(shownOn.querySelector("[data-page] h4")).toBeNull();
    expect(
      [...shownOn.querySelectorAll("li")].map((item) => item.textContent),
    ).toEqual(["Line totals round once.", "Credits too."]);
    expect(shownOn.querySelector("pre code")!.textContent).toBe(
      "roundHalfEven(total, 2)",
    );
    expect(shownOn.querySelector("header")!.textContent).toBe(
      "Rounding handed to review · Willow drew this · just now",
    );
    expect(shownOn.textContent).not.toContain(
      "Nothing is drawn on this board yet.",
    );
  });

  test("with an html page says who drew it and when above the frame, as a markdown page and a view do", async () => {
    expect(
      (await canvas(by(htmlPage))).querySelector("header")!.textContent,
    ).toBe("Handoff · Willow drew this · just now");
  });

  test("with a markdown page lets no html through: a script tag in it is words", async () => {
    const shownOn = await canvas(by(markdownPage));
    expect(shownOn.querySelector("script")).toBeNull();
    expect(shownOn.textContent).toContain(
      "A <script>alert(1)</script> stays words.",
    );
  });

  test("a markdown page whose first heading heads its card reads that heading once, in plain words, and one under a region's own title still draws it", async () => {
    const marked = paged({
      kind: "markdown",
      markdown:
        "# Use `roundHalfEven` for **every** line\n\nOnce, at the end.\n\n## Credits\n\nThe same rule.",
    });
    const headings = (on: HTMLElement) =>
      [...on.querySelectorAll("[data-page] :is(h1, h2, h3, h4, h5, h6)")].map(
        (one) => one.textContent,
      );
    const onCanvas = await canvas(by(marked));
    const seenOnCanvas = [
      onCanvas.querySelector("header h3")!.textContent,
      headings(onCanvas),
    ];
    cleanup();
    const inRegion = await region(by(marked));
    expect([
      seenOnCanvas,
      [inRegion.querySelector("header h3")!.textContent, headings(inRegion)],
    ]).toEqual([
      ["Use roundHalfEven for every line", ["Credits"]],
      ["Plan", ["Use roundHalfEven for every line", "Credits"]],
    ]);
  });

  test("with a markdown page gives its first three heading levels three voices, the largest first, and levels four to six the third", async () => {
    expect(voicesOf(await region(by(headingsPage)))).toEqual([
      "text-meta",
      "text-wordmark",
      "text-page-heading",
      "text-touch",
      "text-touch",
      "text-touch",
      "text-touch",
    ]);
  });

  test("with an html page shows it in a frame that runs nothing and reaches nothing, filling its card's room until it is measured, in a card at least as wide as the room gives up to 720 px and as wide as the page past that, which Fit reaches", async () => {
    const frame = (await canvas(by(htmlPage))).querySelector("iframe")!;
    expect(frame.getAttribute("sandbox")).toBe("allow-same-origin");
    expect(frame.getAttribute("srcdoc")!.startsWith(POLICY)).toBe(true);
    expect(
      frame.getAttribute("srcdoc")!.endsWith("<h1>Invoice 1042</h1>"),
    ).toBe(true);
    const card = frame.closest<HTMLElement>("[data-drawing-card]")!;
    expect([
      frame.style.width,
      frame.style.height,
      frame.className.split(" ").includes("min-w-full"),
      card.hasAttribute("data-wide"),
      card.className.split(" ").filter((one) => /^(min-|max-)?w-/.test(one)),
    ]).toEqual([
      "0px",
      "160px",
      true,
      true,
      ["w-min", "min-w-[min(var(--container-reading),calc(100%-26px))]"],
    ]);
  });

  test("with a page whose body is not here says so in words", async () => {
    const shownOn = await canvas(by({ kind: "unheld", page: HANDOFF }));
    expect([
      shownOn.querySelector("header")!.textContent,
      shownOn.textContent!.endsWith("The page's words have not arrived."),
    ]).toEqual(["Handoff · Willow drew this · just now", true]);
    expect(shownOn.querySelector("iframe")).toBeNull();
  });

  test("with a view shows its words and who drew it", async () => {
    const shownOn = await canvas(by(viewed(words)));
    expect([
      shownOn.querySelector("[data-drawn] h4")!.textContent,
      shownOn.querySelector("[data-drawn] [data-prose]")!.textContent,
    ]).toEqual(["Retries", "Retries back off."]);
    expect(shownOn.querySelector("header")!.textContent).toBe(
      "Plan · Willow drew this · just now",
    );
  });
});

describe("a drawing region", () => {
  test("keeps its title and who drew it over a markdown page, and lets no html through", async () => {
    const shownOn = await region(by(markdownPage));
    expect(shownOn.querySelector("header")!.textContent).toBe(
      "Plan · Willow drew this · just now",
    );
    expect(shownOn.querySelector("h4")!.textContent).toBe(
      "Rounding handed to review",
    );
    expect(shownOn.querySelector("script")).toBeNull();
  });

  test("shows an html page in the same locked frame", async () => {
    const frame = (await region(by(htmlPage))).querySelector("iframe")!;
    expect(frame.getAttribute("sandbox")).toBe("allow-same-origin");
    expect(frame.getAttribute("srcdoc")!.startsWith(POLICY)).toBe(true);
  });

  test("with a page whose body is not here says so under its title", async () => {
    const shownOn = await region(by({ kind: "unheld", page: HANDOFF }));
    expect(shownOn.querySelector("header")!.textContent).toBe(
      "Plan · Willow drew this · just now",
    );
    expect(shownOn.textContent).toContain("The page's words have not arrived.");
  });

  test("names what put up a page, never the board's own Tendy in its place: in the head over a page whose body is not here and in the title of an html page's frame, and names nobody when the maker is unknown", async () => {
    const madeBy = (maker: string | null, drawn: Paged | Drawing): Shown => ({
      ...by(drawn),
      view: {
        ...by(drawn).view,
        maker,
        line:
          maker === null ? "Drawn just now" : `${maker} drew this · just now`,
      },
    });
    const seen = async (
      shown: Shown,
      read: (on: HTMLElement) => string | null,
    ): Promise<string | null> => {
      const text = read(await canvas(shown));
      cleanup();
      return text;
    };
    const words = (on: HTMLElement): string | null =>
      on.querySelector("header")!.textContent;
    const title = (on: HTMLElement): string | null =>
      on.querySelector("iframe")!.getAttribute("title");
    const unheld: Drawing = { kind: "unheld", page: HANDOFF };
    expect([
      await seen(madeBy("the Presses toolkit", unheld), words),
      await seen(madeBy(null, unheld), words),
      await seen(madeBy("the Presses toolkit", htmlPage), title),
      await seen(madeBy(null, htmlPage), title),
    ]).toEqual([
      "Handoff · the Presses toolkit drew this · just now",
      "Handoff · Drawn just now",
      "Handoff, by the Presses toolkit",
      "Handoff",
    ]);
  });

  test("names the toolkit that drew a view or put up a page, and says only when one whose maker is unknown was drawn", async () => {
    const madeBy = (maker: string | null, drawn: Paged | Drawing): Shown => ({
      ...by(drawn),
      view: {
        ...by(drawn).view,
        maker,
        line:
          maker === null ? "Drawn just now" : `${maker} drew this · just now`,
      },
    });
    const headerOf = async (shown: Shown): Promise<string | null> => {
      const text = (await region(shown)).querySelector("header")!.textContent;
      cleanup();
      return text;
    };
    const headers = [
      await headerOf(madeBy("the Presses toolkit", viewed(words))),
      await headerOf(madeBy("the Presses toolkit", markdownPage)),
      await headerOf(madeBy(null, viewed(words))),
    ];
    const unknownCanvas = (
      await canvas(madeBy(null, viewed(words)))
    ).textContent!.includes("drew this");
    expect([...headers, unknownCanvas]).toEqual([
      "Plan · the Presses toolkit drew this · just now",
      "Plan · the Presses toolkit drew this · just now",
      "Plan · Drawn just now",
      false,
    ]);
  });

  test("with a view still shows its words", async () => {
    const shownOn = await region(by(viewed(words)));
    expect([
      shownOn.querySelector("[data-drawn] h4")!.textContent,
      shownOn.querySelector("[data-drawn] [data-prose]")!.textContent,
    ]).toEqual(["Retries", "Retries back off."]);
  });
});

const press = (
  label: string,
  tool: string,
  input: Json,
  open: readonly string[],
): View => ({ kind: "press", label, tool, input, open, glyph: null });

const pressedWith = (view: View, script: Script) => {
  const call = fakeClient({
    live: [],
    reachable: true,
    script,
    stream: [],
  }).call;
  const Drawn = RENDERS.drawn;
  const shown = (drawn: View) => (
    <CommentsGiven
      call={call}
      ids={seqIds()}
      threads={[]}
      waiting={[]}
      named={[]}
      now={FIXTURE_NOW}
    >
      <PressesIn presses={recordedPresses(call).presses}>
        <Drawn
          title="Plan"
          view={{
            by: "Willow",
            maker: "Willow",
            line: "Willow drew this · just now",
            drawing: viewed(drawn),
          }}
        />
      </PressesIn>
    </CommentsGiven>
  );
  const { container, rerender } = drawnWith(shown(view)).view;
  return { container, redrawn: (drawn: View) => rerender(shown(drawn)) };
};

const pressing = async (view: View, script: Script) =>
  pressedWith(view, script).container;

const buttonNamed = (shownOn: HTMLElement, label: string): HTMLButtonElement =>
  [...shownOn.querySelectorAll("button")].find(
    (one) => one.textContent === label,
  )!;

describe("a press drawn in a region", () => {
  test("shows its drawer's label and under it, in Tend's words, the tool and the input it runs, so a label over a different call shows both", async () => {
    const shownOn = await pressing(
      {
        kind: "stack",
        items: [
          { kind: "prose", markdown: "The plan is ready." },
          press("Approve plan", "pr.merge", { pr: 42 }, []),
        ],
      },
      {},
    );
    expect(
      buttonNamed(shownOn, "Approve plan").querySelector("svg"),
    ).not.toBeNull();
    expect(shownOn.querySelector("[data-press] [data-runs]")!.textContent).toBe(
      'Runs pr.merge with {"pr":42}',
    );
    expect(
      shownOn.querySelector("[data-drawn] [data-prose]")!.textContent,
    ).toBe("The plan is ready.");
  });

  const toolkitDrawn = (view: View): HTMLElement => {
    const call = fakeClient({
      live: [],
      reachable: true,
      script: {},
      stream: [],
    }).call;
    const Drawn = RENDERS.drawn;
    const drawing: Drawing = {
      kind: "view",
      pieces: piecesOf(view, "folded"),
      on: { board: { kind: "tendy", tendy: OTTER }, region: PLAN },
    };
    return drawnWith(
      <CommentsGiven
        call={call}
        ids={seqIds()}
        threads={[]}
        waiting={[]}
        named={[]}
        now={FIXTURE_NOW}
      >
        <PressesIn presses={recordedPresses(call).presses}>
          <Drawn
            title="Plan"
            view={{
              by: "Willow",
              maker: "the lamp toolkit",
              line: "the lamp toolkit drew this · just now",
              drawing,
            }}
          />
        </PressesIn>
      </CommentsGiven>,
    ).view.container;
  };

  test("the presses of a drawing a toolkit made stand on one row with no frame, the first labelled and the next quieter, and one fold under the row shows what each runs", () => {
    const shownOn = toolkitDrawn({
      kind: "card",
      items: [
        { kind: "prose", markdown: "Change in Moss:" },
        press("Save", "settings.change", { garden: "t-moss", changes: [] }, []),
        press("Drop", "settings.change", { garden: "t-moss" }, []),
      ],
    });
    const row = shownOn.querySelector<HTMLElement>("[data-press-row]");
    const framed = [
      row,
      ...shownOn.querySelectorAll<HTMLElement>("[data-press]"),
    ].filter(
      (one) => one !== null && one.className.split(" ").includes("border"),
    );
    const change = buttonNamed(shownOn, "Save");
    const drop = buttonNamed(shownOn, "Drop");
    const atRest = [
      row?.contains(change),
      row?.contains(drop),
      change.className === drop.className,
      framed.length,
      shownOn.querySelectorAll("[data-runs]").length,
      buttonNamed(shownOn, "Show what this runs") === undefined,
    ];
    fireEvent.click(buttonNamed(shownOn, "Show what these run"));
    const opened = [...shownOn.querySelectorAll("[data-runs]")].map((one) =>
      one.textContent?.startsWith("Runs settings.change with "),
    );
    fireEvent.click(buttonNamed(shownOn, "Hide what these run"));
    expect([
      ...atRest,
      opened,
      shownOn.querySelectorAll("[data-runs]").length,
    ]).toEqual([true, true, false, 0, 0, true, [true, true], 0]);
  });

  test('a drawing a toolkit made with one press folds what it runs under "Show what this runs"', () => {
    const shownOn = toolkitDrawn(
      press("Save", "settings.change", { garden: "t-moss", changes: [] }, []),
    );
    fireEvent.click(buttonNamed(shownOn, "Show what this runs"));
    expect([
      shownOn.querySelectorAll("[data-runs]").length,
      buttonNamed(shownOn, "Hide what this runs") !== undefined,
    ]).toEqual([1, true]);
  });

  test("the drawer's label sits isolated in its own direction and wraps whole, inside one frame with Tend's line, apart from the words drawn around it", async () => {
    const shownOn = await pressing(
      {
        kind: "stack",
        items: [
          { kind: "prose", markdown: "Runs pr.close with {}" },
          press(
            "Approve the plan for the spring release now",
            "pr.merge",
            { pr: 42 },
            [],
          ),
        ],
      },
      {},
    );
    const frame = shownOn.querySelector("[data-press]")!;
    const button = frame.querySelector("button")!;
    expect([
      button.querySelector("bdi")?.textContent,
      button.className.includes("whitespace-normal"),
      button.className.includes("whitespace-nowrap"),
    ]).toEqual(["Approve the plan for the spring release now", true, false]);
    expect([
      frame.className.split(" ").includes("border"),
      frame.contains(frame.querySelector("[data-runs]")),
      frame.contains(shownOn.querySelector("[data-drawn] [data-prose]")),
    ]).toEqual([true, true, false]);
  });

  test("reads what an open field takes once for the press shown, however often the board is drawn again the same", async () => {
    const asked: unknown[] = [];
    const script: Script = {
      "boards.fields": (input) => {
        asked.push(input);
        return answered([
          {
            name: "method",
            required: true,
            says: null,
            takes: { kind: "choice", of: ["squash", "rebase"] },
          },
        ]);
      },
    };
    const drawn = (): View =>
      press("Merge", "pr.merge", { pr: 42 }, ["method"]);
    const { container, redrawn } = pressedWith(drawn(), script);
    await waitFor(() =>
      expect(container.querySelector("[role=combobox]")).not.toBeNull(),
    );
    redrawn(drawn());
    redrawn(drawn());
    await waitFor(() =>
      expect(container.querySelector("[role=combobox]")).not.toBeNull(),
    );
    expect(asked).toHaveLength(1);
  });

  test("a daemon that cannot say what a press's fields take says so in its own words, not that the tool is missing", async () => {
    const script: Script = {
      "boards.fields": () =>
        failed(404, "unwired", "boards.fields is not served by the daemon yet"),
    };
    const shownOn = await pressing(
      press("Merge", "pr.merge", { pr: 42 }, ["method"]),
      script,
    );
    await waitFor(() =>
      expect(shownOn.querySelector("[data-fields-unread]")?.textContent).toBe(
        "The daemon that hosts this board could not say what pr.merge's fields take, so this press cannot be filled in: boards.fields is not served by the daemon yet",
      ),
    );
  });

  test("a long input is cut where it says so, and shown whole on asking", async () => {
    const body = "y".repeat(150);
    const shownOn = await pressing(
      press("Comment", "pr.comment", { body }, []),
      {},
    );
    expect(shownOn.querySelector("[data-runs]")!.textContent).toContain("…");
    fireEvent.click(buttonNamed(shownOn, "Show the whole input"));
    expect(shownOn.querySelector("[data-runs] pre")!.textContent).toContain(
      body,
    );
  });

  test("sends boards.press with the board, the region, its place, its label, its tool and what is typed in its open fields", async () => {
    const sent: unknown[] = [];
    const script: Script = {
      "boards.fields": () =>
        answered([
          {
            name: "method",
            required: true,
            says: null,
            takes: { kind: "choice", of: ["squash", "rebase"] },
          },
          {
            name: "note",
            required: false,
            says: null,
            takes: { kind: "text" },
          },
        ]),
      "boards.press": (input) => {
        sent.push(input);
        return answered({ kind: "done", done: { merged: 42 } });
      },
    };
    const shownOn = await pressing(
      {
        kind: "stack",
        items: [
          press("Ping", "pr.ping", {}, []),
          press("Merge", "pr.merge", { pr: 42 }, ["method", "note"]),
        ],
      },
      script,
    );
    await waitFor(() =>
      expect(shownOn.querySelector("[role=combobox]")).not.toBeNull(),
    );
    await chooseOption(
      shownOn.querySelector<HTMLElement>("[role=combobox]")!,
      "rebase",
    );
    fireEvent.change(shownOn.querySelector("input[aria-label=note]")!, {
      target: { value: "after review" },
    });
    fireEvent.click(buttonNamed(shownOn, "Merge"));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent).toEqual([
      {
        board: { kind: "tendy", tendy: OTTER },
        region: "plan",
        at: 1,
        label: "Merge",
        tool: "pr.merge",
        input: { pr: 42, method: "rebase", note: "after review" },
      },
    ]);
    await waitFor(() =>
      expect(
        shownOn.querySelector("[data-press='1'] [data-ran]")!.className,
      ).not.toContain("invisible"),
    );
  });

  test("a press that waits says what it waits for and that it has not run, as no refusal and no ran", async () => {
    const shownOn = await pressing(press("Merge", "pr.merge", { pr: 42 }, []), {
      "boards.press": () =>
        answered({
          kind: "queued",
          condition: { waitsFor: "the devbox", on: { kind: "gate" } },
        }),
    });
    fireEvent.click(buttonNamed(shownOn, "Merge"));
    await waitFor(() =>
      expect(
        shownOn.querySelector("[data-press] [data-press-waits]")?.textContent,
      ).toBe("It waits for the devbox, and has not run yet."),
    );
    expect([
      shownOn.querySelector("[data-press] [role=alert]"),
      shownOn.querySelector("[data-ran]")!.className.includes("invisible"),
    ]).toEqual([null, true]);
  });

  test("a refused press shows the refusal's words in place, by the press, until it is pressed again", async () => {
    const answers = [
      answered({
        kind: "refused",
        refusal: {
          kind: { kind: "denied" },
          why: "merges are held in this garden",
        },
      }),
      answered({ kind: "done", done: { merged: 42 } }),
    ];
    const shownOn = await pressing(press("Merge", "pr.merge", { pr: 42 }, []), {
      "boards.press": () => answers.shift()!,
    });
    fireEvent.click(buttonNamed(shownOn, "Merge"));
    await waitFor(() =>
      expect(
        shownOn.querySelector("[data-press] [role=alert]")?.textContent,
      ).toBe("merges are held in this garden"),
    );
    fireEvent.click(buttonNamed(shownOn, "Merge"));
    await waitFor(() =>
      expect(shownOn.querySelector("[role=alert]")).toBeNull(),
    );
  });

  test("a press whose call fails before the daemon answers says what failed, by the press, and can be pressed again", async () => {
    const answers: (() => ReturnType<typeof answered>)[] = [
      () => {
        throw new Error("the socket closed");
      },
      () => answered({ kind: "done", done: { merged: 42 } }),
    ];
    const shownOn = await pressing(press("Merge", "pr.merge", { pr: 42 }, []), {
      "boards.press": () => answers.shift()!(),
    });
    fireEvent.click(buttonNamed(shownOn, "Merge"));
    await waitFor(() =>
      expect(
        shownOn.querySelector("[data-press] [role=alert]")?.textContent,
      ).toBe("This press failed before the daemon answered: the socket closed"),
    );
    expect(buttonNamed(shownOn, "Merge").disabled).toBe(false);
    fireEvent.click(buttonNamed(shownOn, "Merge"));
    await waitFor(() =>
      expect(shownOn.querySelector("[data-ran]")!.className).not.toContain(
        "invisible",
      ),
    );
    expect(shownOn.querySelector("[role=alert]")).toBeNull();
  });

  test("a press whose fields cannot be read because the call fails says what failed", async () => {
    const script: Script = {
      "boards.fields": () => {
        throw new Error("the socket closed");
      },
    };
    const shownOn = await pressing(
      press("Merge", "pr.merge", { pr: 42 }, ["method"]),
      script,
    );
    await waitFor(() =>
      expect(shownOn.querySelector("[data-fields-unread]")?.textContent).toBe(
        "The daemon that hosts this board could not say what pr.merge's fields take, so this press cannot be filled in: the call failed before the daemon answered: the socket closed",
      ),
    );
  });

  test("a grid's row carries its own press, and its menu's presses show on asking, drawn the same way", async () => {
    const grid: View = {
      kind: "grid",
      columns: [{ label: "PR", beside: [] }],
      rows: [
        {
          header: "#42",
          beside: [],
          cells: [],
          press: {
            label: "Merge",
            tool: "pr.merge",
            input: { pr: 42 },
            open: [],
            glyph: null,
          },
          menu: [
            {
              label: "Close",
              tool: "pr.close",
              input: { pr: 42 },
              open: [],
              glyph: "trash",
            },
          ],
        },
      ],
    };
    const shownOn = await pressing(grid, {});
    expect(
      [...shownOn.querySelectorAll("[data-runs]")].map(
        (one) => one.textContent,
      ),
    ).toEqual(['Runs pr.merge with {"pr":42}']);
    fireEvent.click(
      shownOn.querySelector("button[aria-label='What else #42 can do']")!,
    );
    expect(
      [...shownOn.querySelectorAll("[data-runs]")].map(
        (one) => one.textContent,
      ),
    ).toEqual(['Runs pr.merge with {"pr":42}', 'Runs pr.close with {"pr":42}']);
  });
});

const STAMP = "2026-11-11T09:30:00.000Z";

const drawnOnTheBoard = (view: View, acts: Act[], reach: GardenReach) => {
  const call = fakeClient({
    live: [],
    reachable: true,
    script: {},
    stream: [],
  }).call;
  const Drawn = RENDERS.drawn;
  return drawnWith(
    <Reached reach={reach}>
      <CommentsGiven
        call={call}
        ids={seqIds()}
        threads={[]}
        waiting={[]}
        named={[]}
        now={FIXTURE_NOW}
      >
        <PressesIn
          presses={pressPort({
            sent: (act) => void acts.push(act),
            answers: UNSCRIPTED,
          })}
        >
          <Drawn
            title="Plan"
            view={{
              by: "Willow",
              maker: "Willow",
              line: "Willow drew this · just now",
              drawing: viewed(view),
            }}
          />
        </PressesIn>
      </CommentsGiven>
    </Reached>,
  ).view.container.querySelector("[data-drawn]")!;
};

const onTheMac = (view: View) => drawnOnTheBoard(view, [], WINDOW_REACH);

const prose = (markdown: string): View => ({ kind: "prose", markdown });

describe("a drawn view keeps its shape", () => {
  test("a heading is a heading of the region's content, never a page landmark, in three voices of its own, the largest as large as the prose under it, levels three and up the smallest", () => {
    const drawn = onTheMac({
      kind: "stack",
      items: [0, 1, 2, 3, 6].map((level): View => ({
        kind: "heading",
        text: `Level ${level}`,
        level,
      })),
    });
    expect([
      voicesOf(drawn),
      [...drawn.querySelectorAll("h1, h2, h3")].length,
      [...drawn.querySelectorAll("h4")].map((one) => one.textContent),
    ]).toEqual([
      [
        "text-pane-title",
        "text-pane-title",
        "text-ui",
        "text-meta",
        "text-meta",
      ],
      0,
      ["Level 0", "Level 1", "Level 2", "Level 3", "Level 6"],
    ]);
  });

  test("a card frames its own items and not its neighbours, with no left-border accent and no dashed border, and a card inside a card is set apart from it", () => {
    const drawn = onTheMac({
      kind: "stack",
      items: [
        prose("Before"),
        {
          kind: "card",
          items: [prose("Inside"), { kind: "card", items: [prose("Deeper")] }],
        },
        prose("After"),
      ],
    });
    const [outer, inner] = [...drawn.querySelectorAll("[data-card]")];
    const looks = [outer!, inner!].map((card) => card.className.split(" "));
    expect([
      outer!.textContent,
      inner!.textContent,
      looks.every(
        (look) => look.includes("border") && look.includes("rounded-card"),
      ),
      looks.some((look) =>
        look.some(
          (name) => /^border-l(-|$)/.test(name) || name === "border-dashed",
        ),
      ),
    ]).toEqual(["InsideDeeper", "Deeper", true, false]);
    expect(looks[0]!.find((name) => name.startsWith("bg-"))).not.toBe(
      looks[1]!.find((name) => name.startsWith("bg-")),
    );
  });

  test("a row sets its items side by side and wraps them whole, and a press in it keeps a finger's height on a touch screen", () => {
    const drawn = onTheMac({
      kind: "row",
      items: [
        { kind: "word", words: "PAY-12", tone: "calm" },
        prose("Ready"),
        {
          kind: "press",
          label: "Open",
          tool: "items.open",
          input: {},
          open: [],
          glyph: null,
        },
      ],
    });
    const row = drawn.querySelector("[data-row]")!;
    expect([
      row.className
        .split(" ")
        .filter((name) => ["flex", "flex-wrap", "flex-col"].includes(name)),
      [...row.children].map((item) => item.textContent?.slice(0, 5)),
    ]).toEqual([
      ["flex", "flex-wrap"],
      ["PAY-1", "Ready", "OpenR"],
    ]);
    expect(row.querySelector("button")!.className).toContain("touch:min-h-11");
  });

  test("a list marks each of its items", () => {
    const drawn = onTheMac({
      kind: "list",
      items: [
        prose("Line totals round once."),
        {
          kind: "stack",
          items: [
            { kind: "heading", text: "Credits", level: 3 },
            prose("Credits too."),
          ],
        },
      ],
    });
    const list = drawn.querySelector("ul")!;
    expect([
      list.className.includes("list-disc"),
      [...list.children].map((item) => [item.tagName, item.textContent]),
    ]).toEqual([
      true,
      [
        ["LI", "Line totals round once."],
        ["LI", "CreditsCredits too."],
      ],
    ]);
  });

  test("a word keeps its tone, said in words and marked, never by colour alone, and a calm one is plain", () => {
    const drawn = onTheMac({
      kind: "row",
      items: (["calm", "amber", "red"] as const).map((tone): View => ({
        kind: "word",
        words: "checks",
        tone,
      })),
    });
    const word = (tone: string) => drawn.querySelector(`[data-tone=${tone}]`)!;
    expect([
      word("calm").textContent,
      word("amber").textContent,
      word("red").textContent,
    ]).toEqual(["checks", "Heads up: checks", "Trouble: checks"]);
    expect([
      word("amber").className.includes("text-amber"),
      word("red").className.includes("text-red"),
      word("amber").querySelector("[aria-hidden=true]") !== null,
      word("red").querySelector("[aria-hidden=true]") !== null,
      word("calm").querySelector("[aria-hidden=true]"),
    ]).toEqual([true, true, true, true, null]);
    expect(word("amber").innerHTML.includes("waits")).toBe(false);
    expect(
      word("amber")
        .querySelector("[aria-hidden=true]")!
        .classList.contains("rounded-full"),
    ).toBe(false);
  });

  test("a note says it is a note, who the drawer says wrote it and when, in one muted line, never in the voice a comment's author has", () => {
    const note = onTheMac({
      kind: "note",
      by: "Fern",
      at: STAMP,
      text: "Seen the rounding.",
    }).querySelector("[data-note]")!;
    const [line, text] = [...note.children];
    const voices = [line!, ...line!.querySelectorAll("*")].flatMap((one) =>
      one.className.toString().split(" "),
    );
    expect([
      line!.textContent,
      text!.textContent,
      note.querySelector("time")!.getAttribute("datetime"),
      line!.className.includes("text-muted"),
      voices.includes("font-medium"),
      voices.includes("text-ink"),
    ]).toEqual([
      "Note · Fern · 9:30 AM",
      "Seen the rounding.",
      STAMP,
      true,
      false,
      false,
    ]);
  });

  test("prose is markdown drawn as elements, and html in it stays words", () => {
    const drawn = onTheMac(
      prose(
        "It **ships** today.\n\n- one\n- two\n\nA <b>bold</b> <script>alert(1)</script> stays words.",
      ),
    );
    expect([
      drawn.querySelector("strong")!.textContent,
      drawn.querySelectorAll("li").length,
      drawn.querySelector("b"),
      drawn.querySelector("script"),
      drawn.textContent!.includes(
        "A <b>bold</b> <script>alert(1)</script> stays words.",
      ),
    ]).toEqual(["ships", 2, null, null, true]);
  });

  test("a chip shows a Tendy's work state as the board's rows do, with its words", () => {
    const chip = onTheMac({
      kind: "chip",
      state: {
        kind: "waitingOnYou",
        ask: CallId.spelled("ask-1"),
        since: STAMP,
      },
    }).querySelector("[data-chip]")!;
    expect([
      chip.textContent,
      chip.querySelector("[data-state]")!.getAttribute("data-state"),
    ]).toEqual(["needs you", "needs"]);
  });

  test("a progress draws how far it is and says its numbers in words", () => {
    const progress = onTheMac({
      kind: "progress",
      value: 2,
      max: 5,
    }).querySelector("[data-progress]")!;
    const bar = progress.querySelector("[role=progressbar]")!;
    expect([
      progress.textContent,
      bar.getAttribute("aria-valuenow"),
      bar.getAttribute("aria-valuemax"),
      bar.getAttribute("aria-valuetext"),
    ]).toEqual(["2 of 5", "2", "5", "2 of 5"]);
  });

  test("a progress kept from before with a max of 0 or a value past its max still says its numbers, and never fills past its end", () => {
    const shown = (value: number, max: number) => {
      const bar = onTheMac({ kind: "progress", value, max }).querySelector(
        "[role=progressbar]",
      )!;
      return [
        bar.parentElement!.textContent,
        Number(bar.getAttribute("aria-valuenow")) <=
          Number(bar.getAttribute("aria-valuemax")),
        (bar.firstElementChild as HTMLElement).style.width,
      ];
    };
    expect([shown(2, 0), shown(7, 5)]).toEqual([
      ["2 of 0", true, "0%"],
      ["7 of 5", true, "100%"],
    ]);
  });

  test("a time left is the kit's shrinking bar, saying the time left", () => {
    const bar = onTheMac({
      kind: "timeLeft",
      startedAt: new Date(FAKE_START).toISOString(),
      ms: 90_000,
    }).querySelector("[role=progressbar]")!;
    expect([
      bar.getAttribute("aria-label"),
      bar.getAttribute("aria-valuetext"),
    ]).toEqual(["Time left", "90 seconds left"]);
  });

  test("an opens shows its drawer's label on the press and under it Tend's own line naming where it goes, so a label over another subject shows both, and pressing it opens that", () => {
    const acts: Act[] = [];
    const drawn = drawnOnTheBoard(
      {
        kind: "opens",
        label: "Open Settings",
        subject: { kind: "terminal", tendy: OTTER },
      },
      acts,
      WINDOW_REACH,
    );
    const opens = drawn.querySelector("[data-opens]")!;
    expect([
      opens.querySelector("button bdi")?.textContent,
      opens.querySelector("[data-goes]")?.textContent,
      opens.querySelector("[data-goes] svg") !== null,
    ]).toEqual(["Open Settings", "Opens the terminal of Willow", true]);
    fireEvent.click(opens.querySelector("button")!);
    expect(acts).toEqual([
      { kind: "open", subject: { kind: "terminal", tendy: OTTER } },
    ]);
  });

  test("an opens names each place in the tab's own words", () => {
    const goes = (subject: Subject) =>
      onTheMac({ kind: "opens", label: "Go", subject }).querySelector(
        "[data-goes]",
      )?.textContent;
    expect([
      goes({ kind: "settings" }),
      goes({ kind: "archive" }),
      goes({ kind: "health" }),
      goes({ kind: "home" }),
      goes({ kind: "tendy", tendy: OTTER }),
    ]).toEqual([
      "Opens Settings",
      "Opens Archive",
      "Opens Health",
      "Opens Home",
      "Opens Willow",
    ]);
  });

  test("an opens's long label wraps whole inside its frame on a narrow screen", () => {
    const button = onTheMac({
      kind: "opens",
      label: "Open the settings of this garden to change how often it checks",
      subject: { kind: "settings" },
    }).querySelector("[data-opens] button")!;
    const look = button.className.split(" ");
    expect([
      look.includes("whitespace-normal"),
      look.includes("whitespace-nowrap"),
      look.includes("break-words"),
      button
        .closest("[data-opens]")!
        .className.split(" ")
        .includes("max-w-full"),
    ]).toEqual([true, false, true, true]);
  });

  test("an opens is its words alone where the client may not open it", () => {
    const phone = drawnOnTheBoard(
      { kind: "opens", label: "Archive", subject: { kind: "archive" } },
      [],
      relayReach({
        name: "phone",
        relay: "relay",
        words: phoneWordsFor("phone"),
        versions: { here: "0.0.1", computer: null, outdated: false },
        forget: async () => {},
      }),
    );
    expect([phone.querySelector("button"), phone.textContent]).toEqual([
      null,
      "Archive",
    ]);
  });

  test("a drawing kept with a kind the board does not draw inside a view says so in place, in one plain line, and draws the rest", () => {
    const drawn = onTheMac({
      kind: "card",
      items: [
        prose("Who is on it"),
        { kind: "face", tendy: OTTER },
        { kind: "unknown", value: { kind: "carousel" } },
      ],
    });
    expect(
      [...drawn.querySelectorAll("[data-undrawn]")].map(
        (line) => line.textContent,
      ),
    ).toEqual([
      "This drawing holds a face, which the board does not draw.",
      "This drawing holds a view the board does not read.",
    ]);
    expect(drawn.querySelector("[data-prose]")!.textContent).toBe(
      "Who is on it",
    );
  });
});

describe("a drawn grid", () => {
  const merge = (label: string) => ({
    label,
    tool: "pr.merge",
    input: {},
    open: [],
    glyph: null,
  });
  const checks: View = {
    kind: "grid",
    columns: [
      { label: "PR", beside: [] },
      {
        label: "Checks",
        beside: [{ kind: "heading", text: "Latest run", level: 3 }],
      },
    ],
    rows: [
      {
        header: "#41",
        beside: [{ kind: "word", words: "draft", tone: "amber" }],
        cells: [
          { kind: "word", words: "failed", tone: "red" },
          {
            kind: "stack",
            items: [
              {
                kind: "chip",
                state: { kind: "working", verb: "reading", silentFor: null },
              },
              { kind: "progress", value: 3, max: 5 },
              {
                kind: "timeLeft",
                startedAt: new Date(FAKE_START).toISOString(),
                ms: 60_000,
              },
            ],
          },
          { kind: "note", by: "Fern", at: STAMP, text: "Seen." },
          prose("It **ships**."),
          {
            kind: "grid",
            columns: [],
            rows: [
              {
                header: "lint",
                beside: [],
                cells: [],
                press: merge("Rerun lint"),
                menu: [],
              },
            ],
          },
        ],
        press: merge("Merge #41"),
        menu: [],
      },
    ],
  };

  test("draws its cells as pieces, so a red word in a cell reads red and is said so, and a chip, a progress, a time left, a note and markdown are drawn", () => {
    const line = onTheMac(checks).querySelector("[data-line='#41']")!;
    expect([
      line.querySelector("[data-tone=red]")?.textContent,
      line.querySelector("[data-chip]")?.textContent,
      line.querySelector("[data-progress]")?.textContent,
      line.querySelector("[aria-label='Time left']") !== null,
      line.querySelector("[data-note] time") !== null,
      line.querySelector("strong")?.textContent,
    ]).toEqual(["Trouble: failed", "working", "3 of 5", true, true, "ships"]);
  });

  test("draws the views beside a column and a row", () => {
    const drawn = onTheMac(checks);
    expect([
      drawn.querySelector("[data-grid] h4")?.textContent,
      drawn.querySelector("[data-line='#41'] [data-tone=amber]")?.textContent,
    ]).toEqual(["Latest run", "Heads up: draft"]);
  });

  test("a grid inside a cell keeps its presses, numbered where the board reads them", () => {
    const drawn = onTheMac(checks);
    expect(
      [...drawn.querySelectorAll("[data-press]")].map((one) => [
        one.getAttribute("data-press"),
        one.querySelector("bdi")?.textContent,
      ]),
    ).toEqual([
      ["0", "Rerun lint"],
      ["1", "Merge #41"],
    ]);
  });

  test("a row's header and cells wrap whole on a narrow screen", () => {
    const line = onTheMac(checks).querySelector(
      "[data-line='#41'] [data-cells]",
    )!;
    expect([
      line.className.split(" ").includes("flex-wrap"),
      [...line.children].every((cell) =>
        cell.className.split(" ").includes("max-w-full"),
      ),
    ]).toEqual([true, true]);
  });
});
