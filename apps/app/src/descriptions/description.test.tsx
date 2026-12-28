import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, within } from "@testing-library/react";

import { onCanvas } from "../../../../packages/kit/src/presses";
import {
  GONE_LISTED,
  KEPT_BOARD,
} from "../../../../packages/kit/src/test-support/kept-board";
import {
  drawnFrom,
  problemsOf,
  redrawnPressing,
} from "../../test-support/descriptions/seen";
import { metAgain } from "./description";
import { KIT_DRAWN } from "./drawn";

afterEach(cleanup);

const lines = (...said: readonly string[]): string => said.join("\n");

describe("a description drawn with the kit", () => {
  test("each of the ten parts draws", () => {
    const view = drawnFrom(
      lines(
        'root = Stack("stack", [title, label, text, badge, press, card, section, board])',
        'title = Title("The week")',
        'label = Label("Now")',
        'text = Text("Writing the kit.")',
        'badge = Badge("Going", "good")',
        'press = Press("Open", "plus", @Do("open"))',
        'card = Card([Text("Inside a card")])',
        'section = Section("More", "row", [Text("In a section")])',
        'board = Board("Work", [Column("Doing", [Text("In a column")], "plain")])',
      ),
    );
    expect(view.getByRole("heading", { name: "The week" })).toBeTruthy();
    expect(view.getByText("Now")).toBeTruthy();
    expect(view.getByText("Writing the kit.")).toBeTruthy();
    expect(view.getByText("Going")).toBeTruthy();
    expect(view.getByRole("button", { name: "Open" })).toBeTruthy();
    expect(
      within(view.getByRole("article")).getByText("Inside a card"),
    ).toBeTruthy();
    expect(
      within(view.getByRole("region", { name: "More" })).getByText(
        "In a section",
      ),
    ).toBeTruthy();
    expect(
      within(view.getByRole("region", { name: "Work" })).getByText(
        "In a column",
      ),
    ).toBeTruthy();
    expect(problemsOf(view)).toEqual([]);
  });

  test("a part the kit does not have is reported, and the rest still draws", () => {
    const view = drawnFrom(
      'root = Stack("stack", [Title("Still here"), Gauge("x"), Text("And this")])',
    );
    expect(problemsOf(view).join("\n")).toContain(
      'In root, Gauge Unknown component "Gauge"',
    );
    expect(view.getByRole("heading", { name: "Still here" })).toBeTruthy();
    expect(view.getByText("And this")).toBeTruthy();
  });

  test.each([
    ["as written", KEPT_BOARD],
    ["on its garden's canvas", onCanvas(KEPT_BOARD)],
  ])(
    "a kept board that names parts the kit no longer has, drawn %s, draws the rest of it and lists each of them",
    (_, written) => {
      const view = drawnFrom(written);
      expect([
        view.getByText("Above").isConnected,
        view.getByText("Below").isConnected,
        problemsOf(view),
      ]).toEqual([true, true, [...GONE_LISTED]]);
    },
  );

  test("each problem says where it is: the statement, the part in it, or the whole description", () => {
    const view = drawnFrom(
      lines('root = Stack("stack", [t, Title($x)])', "t = Title(3)", "$x = 3"),
    );
    expect(problemsOf(view)).toEqual([
      'In t, Title field "/words" expects string but got number',
      "$x is a $variable; a description is literal, so write its value where it is used",
      'In root, Title "words" reads $x; a description is literal',
    ]);
    cleanup();
    expect(problemsOf(drawnFrom(""))).toEqual([
      "The description has no statements; a description starts with root = Stack(...)",
    ]);
  });

  test("a problem met with one text is gone once the text is fixed", () => {
    const view = redrawnPressing(
      lines('root = Stack("stack", [Title($x)])', "$x = {a: 1}"),
      () => {},
    );
    expect(problemsOf(view).length).toBeGreaterThan(0);
    view.redraw('root = Stack("stack", [Title("Fine")])');
    expect(view.getByRole("heading", { name: "Fine" })).toBeTruthy();
    expect(document.querySelector("[data-problems]")).toBeNull();
  });

  test("the list of problems sits on the card surface, not a red wash, under a red heading with a glyph beside it", () => {
    const view = drawnFrom('root = Stack("stack", [Gauge("x")])');
    const box = view.getByRole("region", {
      name: "One thing in this description is not drawn as written",
    });
    const heading = within(box).getByRole("heading");
    expect([
      box.className.split(" ").includes("bg-card"),
      box.className.includes("bg-red-wash"),
      heading.className.split(" ").includes("text-red"),
      heading.querySelector("svg[aria-hidden='true']") !== null,
    ]).toEqual([true, false, true, true]);
  });

  test("a description refused as a whole is not drawn, and says why", () => {
    const fanned = lines(
      'root = Stack("stack", [s0])',
      ...Array.from(
        { length: 10 },
        (_, at) =>
          `s${at} = Stack("row", [s${at + 1}, s${at + 1}, s${at + 1}, s${at + 1}])`,
      ),
      's10 = Text("x")',
    );
    const view = drawnFrom(fanned);
    expect(view.queryByText("x")).toBeNull();
    expect(problemsOf(view)).toEqual([
      "The description draws more than 2000 parts; a description draws at most 2000",
    ]);
  });
});

describe("problems met while drawing", () => {
  const gauge = {
    about: "part",
    statement: "root",
    part: "Gauge",
    message: 'Unknown component "Gauge"',
  } as const;

  test("the same problems met again, by value, keep what was met as it was, so the drawing is not drawn again for them", () => {
    const met = { text: "root", problems: [gauge] };
    expect(metAgain(met, { text: "root", problems: [{ ...gauge }] })).toBe(met);
  });

  test("other problems, none, or another text are met anew", () => {
    const met = { text: "root", problems: [gauge] };
    expect([
      metAgain(met, { text: "root", problems: [] }),
      metAgain(met, { text: "root", problems: [{ ...gauge, part: "Dial" }] }),
      metAgain(met, { text: "other", problems: [gauge] }),
    ]).toEqual([
      { text: "root", problems: [] },
      { text: "root", problems: [{ ...gauge, part: "Dial" }] },
      { text: "other", problems: [gauge] },
    ]);
  });
});

describe("a list a part takes", () => {
  test("a part whose list breaks its own rules is not drawn, the rule is said under the drawing, and the rest draws", () => {
    const view = drawnFrom(
      'root = Stack("stack", [Choice("Theme", "Light", ["Light"], @Do("theme")), Text("After")])',
    );
    expect(view.queryByRole("radiogroup")).toBeNull();
    expect(view.getByText("After")).toBeTruthy();
    expect(problemsOf(view)).toEqual([
      expect.stringContaining('In root, Choice "options": '),
    ]);
  });

  test("a part put where a list of words is expected is said and never drawn as a word", () => {
    const view = drawnFrom(
      'root = Stack("stack", [ListField("Programs", [], [Text("Pi")], @Do("programs")), Comment("The cap", 10, 20, [[Text("Thistle"), "Per plan?"]], @Do("reply")), Text("After")])',
    );
    expect([
      view.queryByText("Pi"),
      view.queryByText("Thistle"),
      view.queryByText("The cap"),
    ]).toEqual([null, null, null]);
    expect(view.getByText("After")).toBeTruthy();
    expect(problemsOf(view)).toEqual([
      expect.stringContaining("In root, ListField "),
      'In root, Comment "thread/0/0" holds words, so the Text put in it leaves this Comment out',
    ]);
  });

  test("each drawn kit library caches its JSON schema across mounts", () => {
    expect(KIT_DRAWN.tend.toJSONSchema()).toBe(KIT_DRAWN.tend.toJSONSchema());
    expect(KIT_DRAWN.garden.toJSONSchema()).toBe(
      KIT_DRAWN.garden.toJSONSchema(),
    );
  });
});

describe("problems under a drawing", () => {
  const broken = lines(
    'root = Stack("stack", [first, second, t, Text("After")])',
    'first = Graph("One", [["a", "A"], ["b", "B"], ["c", "C"]], [])',
    'second = Graph("Two", [["d", "D"]], [])',
    "t = Title(3)",
  );

  test("start folded as one line that counts them, and open on a press of that line", () => {
    const view = drawnFrom(broken);
    const opened = () =>
      view.container
        .querySelector("[data-problems] details")
        ?.hasAttribute("open");
    const line = view.getByRole("heading", {
      name: "5 things in this description are not drawn as written",
    });
    expect([
      opened(),
      line.closest("summary") !== null,
      view.getByText("After") !== null,
    ]).toEqual([false, true, true]);
    line.closest("summary")?.click();
    expect(opened()).toBe(true);
  });

  test("broken the same way, they say the rule once and list what broke it, under each statement", () => {
    const view = drawnFrom(broken);
    const rules = view.getAllByText(
      (_, element) =>
        element?.tagName === "LI" &&
        (element.textContent ?? "").startsWith("In first and second, Graph"),
    );
    const [rule] = rules;
    expect([
      rules.length,
      (rule?.textContent ?? "").split("a node is written").length - 1,
    ]).toEqual([1, 1]);
    expect(
      within(rule ?? document.body)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      'first ["a","A"]',
      'first ["b","B"]',
      'first ["c","C"]',
      'second ["d","D"]',
    ]);
    expect(problemsOf(view)).toContain(
      'In t, Title field "/words" expects string but got number',
    );
  });
});
