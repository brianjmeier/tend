import { chooseOption } from "../../../../test-support/select";
import "../../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";

import {
  answered,
  failed,
  fakeClient,
  type Script,
} from "../../../../../../packages/client/src/fake";
import {
  CallId,
  ToolkitId,
  TendyId,
  type Json,
  type Maker,
  type Subject,
  type View,
} from "../../../../../../packages/protocol/src/index";
import { fixture, FIXTURE_NOW } from "../../../../../../packages/view/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";
import { phoneWordsFor } from "../../../../../../packages/view/src/phone-line";
import { FAKE_START } from "../../../../../../packages/world/src/fake";
import {
  drawnWith,
  portsFor,
  pressPort,
  UNSCRIPTED,
} from "../../../../test-support/descriptions/ports";
import {
  drawnLiveAt,
  recordedPresses,
} from "../../../../test-support/descriptions/seen-live";
import { voicesOf } from "../../../../test-support/voices";
import { relayReach } from "../../../kit/offered";
import { FOCUS_RING } from "../../../kit/primitives";
import { GARDEN_IN_VIEW } from "../../live";

afterEach(cleanup);

const MOSS = TendyId.spelled("t-moss");

const PLAN = 'root = Stack("stack", [Region("plan")])';

const STAMP = "2026-11-11T09:30:00.000Z";

const drawing = (view: View, made: Maker): Data => {
  const data = fixture();
  return {
    ...data,
    drawn: data.drawn.map((one) =>
      one.region === "plan" ? { ...one, view, made } : one,
    ),
  };
};

const BY_MOSS: Maker = { kind: "tendy", tendy: MOSS };

const planOf = (view: View): HTMLElement =>
  drawnLiveAt(PLAN, drawing(view, BY_MOSS), MOSS).view.container.querySelector(
    "[data-drawn]",
  ) as HTMLElement;

const named = (view: View) => {
  const data = drawing(view, BY_MOSS);
  const acts: unknown[] = [];
  const ports = portsFor(
    { data, now: FIXTURE_NOW, here: MOSS, inView: GARDEN_IN_VIEW },
    pressPort({ sent: (act) => void acts.push(act), answers: UNSCRIPTED }),
    () => {},
  );
  const nameOf = (tendy: TendyId): string =>
    data.tendies.find((one) => one.id === tendy)?.name ?? tendy;
  const shown = drawnWith(PLAN, {
    ...ports,
    window: {
      ...ports.window,
      comments: {
        ...ports.window.comments,
        whoOf: (hand) =>
          hand.kind === "tendy" ? nameOf(hand.tendy) : hand.kind,
      },
    },
  });
  return {
    drawn: shown.container.querySelector("[data-drawn]") as HTMLElement,
    acts,
  };
};

const pressedWith = (view: View, script: Script) => {
  const call = fakeClient({
    live: [],
    reachable: true,
    script,
    stream: [],
  }).call;
  const ports = (drawn: View) =>
    portsFor(
      {
        data: drawing(drawn, BY_MOSS),
        now: FIXTURE_NOW,
        here: MOSS,
        inView: GARDEN_IN_VIEW,
      },
      recordedPresses(call).presses,
      () => {},
    );
  const shown = drawnWith(PLAN, ports(view));
  return {
    container: shown.container,
    redrawn: (drawn: View) => shown.redraw(PLAN, ports(drawn)),
  };
};

const press = (
  label: string,
  tool: string,
  input: Json,
  open: readonly string[],
): View => ({ kind: "press", label, tool, input, open, glyph: null });

const prose = (markdown: string): View => ({ kind: "prose", markdown });

const buttonNamed = (shownOn: HTMLElement, label: string): HTMLButtonElement =>
  [...shownOn.querySelectorAll("button")].find(
    (one) => one.textContent === label,
  )!;

const words: View = {
  kind: "stack",
  items: [
    { kind: "heading", text: "Retries", level: 2 },
    prose("Retries back off."),
  ],
};

describe("Region of a drawing", () => {
  test("keeps its title and who drew it over a view, and shows the view's words", () => {
    const { view } = drawnLiveAt(PLAN, drawing(words, BY_MOSS), MOSS);
    expect(view.container.querySelector("header")!.textContent).toBe(
      "Plan · Moss drew this · 12m ago",
    );
    expect([
      view.container.querySelector("[data-drawn] h4")!.textContent,
      view.container.querySelector("[data-drawn] [data-prose]")!.textContent,
    ]).toEqual(["Retries", "Retries back off."]);
  });

  test("names the toolkit that drew a view, and says only how long ago one whose maker is unknown was drawn", () => {
    const headerOf = (made: Maker): string | null => {
      const text = drawnLiveAt(
        PLAN,
        drawing(words, made),
        MOSS,
      ).view.container.querySelector("header")!.textContent;
      cleanup();
      return text;
    };
    expect([
      headerOf({ kind: "toolkit", toolkit: ToolkitId.spelled("presses") }),
      headerOf({ kind: "unknown" }),
    ]).toEqual([
      "Plan · The presses toolkit drew this · 12m ago",
      "Plan · Drawn 12m ago",
    ]);
  });

  test("says when the Tendy that drew it has ended", () => {
    const { view } = drawnLiveAt(
      PLAN,
      drawing(words, { kind: "tendy", tendy: TendyId.spelled("t-gone-sage") }),
      MOSS,
    );
    expect(view.container.querySelector("header")!.textContent).toBe(
      "Plan · Drawn 12m ago. The Tendy that drew it has ended.",
    );
  });

  test("a drawing kept before its time was kept says only who drew it, and nothing about a time", () => {
    const data = drawing(words, BY_MOSS);
    const { view } = drawnLiveAt(
      PLAN,
      {
        ...data,
        drawn: data.drawn.map((one) =>
          one.region === "plan" ? { ...one, at: null } : one,
        ),
      },
      MOSS,
    );
    expect(view.container.querySelector("header")!.textContent).toBe(
      "Plan · Moss drew this",
    );
  });

  test("sits in a card of the kit's look, at most 720 pixels or its region's room, its head one line in the UI font naming the region and who drew it", () => {
    const { view } = drawnLiveAt(PLAN, drawing(words, BY_MOSS), MOSS);
    const card = view.container.querySelector("[data-drawing-card]")!;
    const head = card.querySelector("header")!;
    const classes = card.className.split(" ");
    expect([
      [
        "rounded-card",
        "border",
        "border-line",
        "bg-card",
        "w-[min(var(--container-reading),calc(100%-26px))]",
      ].filter((one) => classes.includes(one)),
      card.contains(view.container.querySelector("[data-drawn]")),
      head.textContent,
      view.container.querySelector(".font-mono"),
    ]).toEqual([
      [
        "rounded-card",
        "border",
        "border-line",
        "bg-card",
        "w-[min(var(--container-reading),calc(100%-26px))]",
      ],
      true,
      "Plan · Moss drew this · 12m ago",
      null,
    ]);
  });

  test("is never wider than the room its region gives: on a phone its drawing is held to the pane, and 720 pixels is only the most where the room is wider", () => {
    const { view } = drawnLiveAt(PLAN, drawing(words, BY_MOSS), MOSS);
    const classes = view.container
      .querySelector("[data-drawing-card]")!
      .className.split(" ");
    expect([
      classes.includes("box-content"),
      classes.includes("w-[min(var(--container-reading),calc(100%-26px))]"),
      classes.includes("p-3"),
      classes.includes("border"),
      classes.includes("max-w-reading"),
    ]).toEqual([true, true, true, true, false]);
  });
});

describe("Region of a drawing, a press drawn in it", () => {
  test("shows its drawer's label and under it, in Tend's words, the tool and the input it runs", async () => {
    const { container } = pressedWith(
      {
        kind: "stack",
        items: [
          prose("The plan is ready."),
          press("Approve plan", "pr.merge", { pr: 42 }, []),
        ],
      },
      {},
    );
    expect(
      buttonNamed(container, "Approve plan").querySelector("svg"),
    ).not.toBeNull();
    expect(
      container.querySelector("[data-press] [data-runs]")!.textContent,
    ).toBe('Runs pr.merge with {"pr":42}');
    expect(
      container.querySelector("[data-drawn] [data-prose]")!.textContent,
    ).toBe("The plan is ready.");
  });

  test("the drawer's label sits isolated in its own direction and wraps whole, inside one frame with Tend's line, apart from the words drawn around it", () => {
    const { container } = pressedWith(
      {
        kind: "stack",
        items: [
          prose("Runs pr.close with {}"),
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
    const frame = container.querySelector("[data-press]")!;
    const button = frame.querySelector("button")!;
    expect([
      button.querySelector("bdi")?.textContent,
      button.className.includes("whitespace-normal"),
      button.className.includes("whitespace-nowrap"),
    ]).toEqual(["Approve the plan for the spring release now", true, false]);
    expect([
      frame.className.split(" ").includes("border"),
      frame.contains(frame.querySelector("[data-runs]")),
      frame.contains(container.querySelector("[data-drawn] [data-prose]")),
    ]).toEqual([true, true, false]);
  });

  test("reads what an open field takes once for the press shown, however often the garden is drawn again the same", async () => {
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

  test("a daemon that cannot say what a press's fields take says so in its own words", async () => {
    const { container } = pressedWith(
      press("Merge", "pr.merge", { pr: 42 }, ["method"]),
      {
        "boards.fields": () =>
          failed(
            404,
            "unwired",
            "boards.fields is not served by the daemon yet",
          ),
      },
    );
    await waitFor(() =>
      expect(container.querySelector("[data-fields-unread]")?.textContent).toBe(
        "The daemon that hosts this board could not say what pr.merge's fields take, so this press cannot be filled in: boards.fields is not served by the daemon yet",
      ),
    );
  });

  test("a long input is cut where it says so, and shown whole on asking", () => {
    const body = "y".repeat(150);
    const { container } = pressedWith(
      press("Comment", "pr.comment", { body }, []),
      {},
    );
    expect(container.querySelector("[data-runs]")!.textContent).toContain("…");
    fireEvent.click(buttonNamed(container, "Show the whole input"));
    expect(container.querySelector("[data-runs] pre")!.textContent).toContain(
      body,
    );
  });

  test("sends boards.press with the garden's board, the region, its place, its label, its tool and what is typed in its open fields", async () => {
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
    const { container } = pressedWith(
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
      expect(container.querySelector("[role=combobox]")).not.toBeNull(),
    );
    await chooseOption(
      container.querySelector<HTMLElement>("[role=combobox]")!,
      "rebase",
    );
    fireEvent.change(container.querySelector("input[aria-label=note]")!, {
      target: { value: "after review" },
    });
    fireEvent.click(buttonNamed(container, "Merge"));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent).toEqual([
      {
        board: { kind: "tendy", tendy: MOSS },
        region: "plan",
        at: 1,
        label: "Merge",
        tool: "pr.merge",
        input: { pr: 42, method: "rebase", note: "after review" },
      },
    ]);
    await waitFor(() =>
      expect(
        container.querySelector("[data-press='1'] [data-ran]")!.className,
      ).not.toContain("invisible"),
    );
  });

  test("a press's open fields each draw the app's one focus ring and nothing takes it off", async () => {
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
          {
            name: "shape",
            required: false,
            says: null,
            takes: { kind: "json" },
          },
        ]),
    };
    const { container } = pressedWith(
      press("Merge", "pr.merge", { pr: 42 }, ["method", "note", "shape"]),
      script,
    );
    await waitFor(() =>
      expect(container.querySelector("[role=combobox]")).not.toBeNull(),
    );
    const ringOf = (field: Element) => [
      field.tagName,
      FOCUS_RING.split(" ").filter((one) => !field.classList.contains(one)),
      field.classList.contains("outline-none"),
    ];
    expect(
      [
        ...container.querySelectorAll(
          "[data-press] [role=combobox], [data-press] input:not([aria-hidden]), [data-press] textarea",
        ),
      ].map(ringOf),
    ).toEqual([
      ["BUTTON", [], false],
      ["INPUT", [], false],
      ["TEXTAREA", [], false],
    ]);
  });

  test("a press that waits says what it waits for and that it has not run, as no refusal and no ran", async () => {
    const { container } = pressedWith(
      press("Merge", "pr.merge", { pr: 42 }, []),
      {
        "boards.press": () =>
          answered({
            kind: "queued",
            condition: { waitsFor: "the devbox", on: { kind: "gate" } },
          }),
      },
    );
    fireEvent.click(buttonNamed(container, "Merge"));
    await waitFor(() =>
      expect(
        container.querySelector("[data-press] [data-press-waits]")?.textContent,
      ).toBe("It waits for the devbox, and has not run yet."),
    );
    expect([
      container.querySelector("[data-press] [role=alert]"),
      container.querySelector("[data-ran]")!.className.includes("invisible"),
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
    const { container } = pressedWith(
      press("Merge", "pr.merge", { pr: 42 }, []),
      { "boards.press": () => answers.shift()! },
    );
    fireEvent.click(buttonNamed(container, "Merge"));
    await waitFor(() =>
      expect(
        container.querySelector("[data-press] [role=alert]")?.textContent,
      ).toBe("merges are held in this garden"),
    );
    fireEvent.click(buttonNamed(container, "Merge"));
    await waitFor(() =>
      expect(container.querySelector("[role=alert]")).toBeNull(),
    );
  });

  test("a press whose call fails before the daemon answers says what failed, by the press, and can be pressed again", async () => {
    const answers: (() => ReturnType<typeof answered>)[] = [
      () => {
        throw new Error("the socket closed");
      },
      () => answered({ kind: "done", done: { merged: 42 } }),
    ];
    const { container } = pressedWith(
      press("Merge", "pr.merge", { pr: 42 }, []),
      { "boards.press": () => answers.shift()!() },
    );
    fireEvent.click(buttonNamed(container, "Merge"));
    await waitFor(() =>
      expect(
        container.querySelector("[data-press] [role=alert]")?.textContent,
      ).toBe("This press failed before the daemon answered: the socket closed"),
    );
    expect(buttonNamed(container, "Merge").disabled).toBe(false);
    fireEvent.click(buttonNamed(container, "Merge"));
    await waitFor(() =>
      expect(container.querySelector("[data-ran]")!.className).not.toContain(
        "invisible",
      ),
    );
    expect(container.querySelector("[role=alert]")).toBeNull();
  });

  test("a grid's row carries its own press, and its menu's presses show on asking, drawn the same way", () => {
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
    const { container } = pressedWith(grid, {});
    expect(
      [...container.querySelectorAll("[data-runs]")].map(
        (one) => one.textContent,
      ),
    ).toEqual(['Runs pr.merge with {"pr":42}']);
    fireEvent.click(
      container.querySelector("button[aria-label='What else #42 can do']")!,
    );
    expect(
      [...container.querySelectorAll("[data-runs]")].map(
        (one) => one.textContent,
      ),
    ).toEqual(['Runs pr.merge with {"pr":42}', 'Runs pr.close with {"pr":42}']);
  });
});

describe("Region of a drawing keeps the view's shape", () => {
  test("a heading is a heading of the region's content, never a page landmark, in three voices of its own", () => {
    const drawn = planOf({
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
    const drawn = planOf({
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
    const row = planOf({
      kind: "row",
      items: [
        { kind: "word", words: "PAY-12", tone: "calm" },
        prose("Ready"),
        press("Open", "items.open", {}, []),
      ],
    }).querySelector("[data-row]")!;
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
    const list = planOf({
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
    }).querySelector("ul")!;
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
    const drawn = planOf({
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
      word("calm").querySelector("[aria-hidden=true]"),
    ]).toEqual([true, true, null]);
  });

  test("a note says it is a note, who the drawer says wrote it and when, in one muted line", () => {
    const note = planOf({
      kind: "note",
      by: "Fern",
      at: STAMP,
      text: "Seen the rounding.",
    }).querySelector("[data-note]")!;
    const [line, text] = [...note.children];
    expect([
      line!.textContent,
      text!.textContent,
      note.querySelector("time")!.getAttribute("datetime"),
      line!.className.includes("text-muted"),
    ]).toEqual(["Note · Fern · 9:30 AM", "Seen the rounding.", STAMP, true]);
  });

  test("prose is markdown drawn as elements, and html in it stays words", () => {
    const drawn = planOf(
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

  test("a chip shows a Tendy's work state with its words", () => {
    const chip = planOf({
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

  test("a progress says its numbers in words and never fills past its end", () => {
    const shown = (value: number, max: number) => {
      const bar = planOf({ kind: "progress", value, max }).querySelector(
        "[role=progressbar]",
      )!;
      const said = [
        bar.parentElement!.textContent,
        bar.getAttribute("aria-valuetext"),
        (bar.firstElementChild as HTMLElement).style.width,
      ];
      cleanup();
      return said;
    };
    expect([shown(2, 5), shown(2, 0), shown(7, 5)]).toEqual([
      ["2 of 5", "2 of 5", "40%"],
      ["2 of 0", "2 of 0", "0%"],
      ["7 of 5", "7 of 5", "100%"],
    ]);
  });

  test("a time left is the kit's shrinking bar, saying the time left", () => {
    const bar = planOf({
      kind: "timeLeft",
      startedAt: new Date(FAKE_START).toISOString(),
      ms: 90_000,
    }).querySelector("[role=progressbar]")!;
    expect(bar.getAttribute("aria-label")).toBe("Time left");
  });

  test("an opens shows its drawer's label and Tend's own line naming where it goes, and pressing it opens that", () => {
    const { drawn, acts } = named({
      kind: "opens",
      label: "Open Settings",
      subject: { kind: "terminal", tendy: MOSS },
    });
    const opens = drawn.querySelector("[data-opens]")!;
    expect([
      opens.querySelector("button bdi")?.textContent,
      opens.querySelector("[data-goes]")?.textContent,
    ]).toEqual(["Open Settings", "Opens the terminal of Moss"]);
    fireEvent.click(opens.querySelector("button")!);
    expect(acts).toEqual([
      { kind: "open", subject: { kind: "terminal", tendy: MOSS } },
    ]);
  });

  test("an opens names each place in the tab's own words", () => {
    const goes = (subject: Subject) => {
      const said = named({
        kind: "opens",
        label: "Go",
        subject,
      }).drawn.querySelector("[data-goes]")?.textContent;
      cleanup();
      return said;
    };
    expect([
      goes({ kind: "settings" }),
      goes({ kind: "archive" }),
      goes({ kind: "health" }),
      goes({ kind: "tendy", tendy: MOSS }),
    ]).toEqual([
      "Opens Settings",
      "Opens Archive",
      "Opens Health",
      "Opens Moss",
    ]);
  });

  test("an opens is its words alone where the client may not open it", () => {
    const ports = portsFor(
      {
        data: drawing(
          { kind: "opens", label: "Archive", subject: { kind: "archive" } },
          BY_MOSS,
        ),
        now: FIXTURE_NOW,
        here: MOSS,
        inView: GARDEN_IN_VIEW,
      },
      recordedPresses(
        fakeClient({ live: [], reachable: true, script: {}, stream: [] }).call,
      ).presses,
      () => {},
    );
    const phone = relayReach({
      name: "phone",
      relay: "relay",
      words: phoneWordsFor("phone"),
      versions: { here: "0.0.1", computer: null, outdated: false },
      forget: async () => {},
    });
    const drawn = drawnWith(PLAN, {
      ...ports,
      window: { ...ports.window, granted: phone },
    }).container.querySelector("[data-drawn]")!;
    expect([drawn.querySelector("button"), drawn.textContent]).toEqual([
      null,
      "Archive",
    ]);
  });

  test("a drawing kept with a kind the board does not draw inside a view says so in place, in one plain line, and draws the rest", () => {
    const drawn = planOf({
      kind: "card",
      items: [
        prose("Who is on it"),
        { kind: "face", tendy: MOSS },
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

describe("Region of a drawing, a grid in it", () => {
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

  test("draws its cells as pieces, and the views beside a column and a row", () => {
    const drawn = planOf(checks);
    const line = drawn.querySelector("[data-line='#41']")!;
    expect([
      line.querySelector("[data-tone=red]")?.textContent,
      line.querySelector("[data-chip]")?.textContent,
      line.querySelector("[data-progress]")?.textContent,
      line.querySelector("[data-note] time") !== null,
      line.querySelector("strong")?.textContent,
    ]).toEqual(["Trouble: failed", "working", "3 of 5", true, "ships"]);
    expect([
      drawn.querySelector("[data-grid] h4")?.textContent,
      line.querySelector("[data-tone=amber]")?.textContent,
    ]).toEqual(["Latest run", "Heads up: draft"]);
  });

  test("a grid inside a cell keeps its presses, numbered where the board reads them, and a row wraps whole", () => {
    const drawn = planOf(checks);
    expect(
      [...drawn.querySelectorAll("[data-press]")].map((one) => [
        one.getAttribute("data-press"),
        one.querySelector("bdi")?.textContent,
      ]),
    ).toEqual([
      ["0", "Rerun lint"],
      ["1", "Merge #41"],
    ]);
    const cells = drawn.querySelector("[data-line='#41'] [data-cells]")!;
    expect([
      cells.className.split(" ").includes("flex-wrap"),
      [...cells.children].every((cell) =>
        cell.className.split(" ").includes("max-w-full"),
      ),
    ]).toEqual([true, true]);
  });
});
