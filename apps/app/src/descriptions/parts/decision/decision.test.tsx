import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";

import {
  answersOf,
  SIGN_IN_ASKS,
  questionsOf,
  withQuestions,
  CallId,
  PageId,
  RegionId,
  TendyId,
  projectCard,
  projectQuestionKey,
} from "../../../../../../packages/protocol/src/index";
import { FIXTURE_NOW, fixture } from "../../../../../../packages/view/src/fake";
import { handFacts } from "../../../../../../toolkits/github/fixtures";
import { NO_AGREEMENT } from "../../../../../../toolkits/pr/agreement";
import { decisionOf } from "../../../../../../toolkits/pr/decision";
import type { Explaining } from "../../../../../../toolkits/pr/explained";
import { DEFAULT_RULINGS } from "../../../../../../toolkits/pr/rulings";
import type {
  Call,
  Question,
} from "../../../../../../packages/protocol/src/index";
import type { Data } from "../../../../../../packages/view/src/index";
import type { Act } from "../../acts";
import { Surface } from "../../description";
import { GARDEN_IN_VIEW } from "../../live";
import {
  portsFor,
  pressPort,
  UNSCRIPTED,
  windowFactsOn,
} from "../../../../test-support/descriptions/ports";
import { fakeScroll } from "../../../../test-support/scroll";
import { windowOf } from "../../window";
import { pageBook } from "../../../pages/book";
import {
  drawnLiveAt,
  MOSS_GARDEN,
  WREN,
  wrenHelpsMoss,
} from "../../../../test-support/descriptions/seen-live";
import { Timed } from "../../../../test-support/descriptions/seen";
import { seatWith } from "../../../../test-support/descriptions/seat";
import { CanvasSeatContext } from "../../selection";

afterEach(cleanup);

const CAP = CallId.spelled("ask-cap");
const answer = (label: string): Act => ({
  kind: "answer",
  ask: CAP,
  version: 2,
  replies: [{ kind: "picked", labels: [label], words: "" }],
});
const drawnLive = (text: string, data: Data) => drawnLiveAt(text, data, WREN);
const DECIDES = 'root = Stack("stack", [Decision("ask-cap", [])])';

const asking = (change: (ask: Call) => Call, data: Data = fixture()): Data => ({
  ...data,
  asks: data.asks.map((one) => (one.id === CAP ? change(one) : one)),
});
const capQuestion = (ask: Call): Question => questionsOf(ask)[0]!;
const reshaped =
  (change: Partial<Question>) =>
  (ask: Call): Call => ({
    ...ask,
    wants: withQuestions(ask.wants, [{ ...capQuestion(ask), ...change }]),
  });
const withOwnWords = reshaped({ ownWords: "shown" });
const typed = (field: HTMLElement, words: string) =>
  fireEvent.change(field, { target: { value: words } });

test("the map previews both branches, switches which can be answered and leaves old notes out", async () => {
  const { view, seen } = drawnLive(
    DECIDES,
    asking((ask) => {
      const root = capQuestion(ask);
      const follow = (question: string, option: string, label: string) => ({
        ...root,
        question,
        when: { question: 1, option },
        options: [{ ...root.options[0]!, label }],
      });
      return {
        ...ask,
        subject: "Rate limits",
        wants: withQuestions(ask.wants, [
          root,
          follow("Which endpoint?", "Per endpoint", "Search"),
          follow("Which plan?", "Per plan", "Free"),
        ]),
      };
    }),
  );
  const map = within(view.getByRole("group", { name: "Question map" }));
  const pick = (name: string) => map.getByRole("radio", { name });
  expect(view.getByRole("heading", { name: "Rate limits" })).toBeTruthy();
  expect(view.queryByRole("heading", { name: /questions/i })).toBeNull();
  expect(map.getByText("Three linked questions")).toBeTruthy();
  expect(map.getByText("Opens question 3")).toBeTruthy();
  expect(map.getByText("Which endpoint?")).toBeTruthy();
  expect(map.getByText("Which plan?")).toBeTruthy();
  expect(map.queryByRole("radio", { name: "Search" })).toBeNull();
  expect(map.queryByRole("radio", { name: "Free" })).toBeNull();
  const diagram = within(map.getByRole("group", { name: "Decision paths" }));
  const edges = () =>
    map
      .getByRole("group", { name: "Decision paths" })
      .querySelectorAll("svg[data-connections] path");
  expect(edges()).toHaveLength(2);
  const editRoot = () =>
    diagram.getByRole("button", { name: /Cap per endpoint/ });
  expect(diagram.getByText("If 1 → Per plan")).toBeTruthy();
  expect(editRoot().getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(pick("Per endpoint"));
  expect(edges()).toHaveLength(2);
  expect(edges()[0]?.hasAttribute("stroke-dasharray")).toBe(false);
  expect(diagram.getByText("Each endpoint gets its own limit.")).toBeTruthy();
  expect(diagram.getByText("Which plan?")).toBeTruthy();
  expect(document.activeElement === pick("Search")).toBe(true);
  expect(map.queryByRole("radio", { name: "Per plan" })).toBeNull();
  typed(
    map.getByRole("textbox", { name: "Your words on Search" }),
    "Five per hour",
  );
  expect(view.getByRole("button", { name: "Answer" })).toBeTruthy();
  fireEvent.click(editRoot());
  fireEvent.click(pick("Per plan"));
  expect(map.getByRole("status").textContent).toBe(
    "Question 3 needs an answer",
  );
  expect(
    view
      .getByRole("button", { name: "Answer · 1 left" })
      .hasAttribute("disabled"),
  ).toBe(true);
  expect(map.queryByRole("radio", { name: "Search" })).toBeNull();
  expect(
    diagram.getByText("One limit covers every call a plan makes."),
  ).toBeTruthy();
  fireEvent.click(map.getByRole("radio", { name: "Expanded" }));
  expect(diagram.getByText("Which endpoint?")).toBeTruthy();
  expect(diagram.getByText("Ruled out")).toBeTruthy();
  expect(diagram.queryByText("Five per hour")).toBeNull();
  expect(pick("Free").getAttribute("aria-checked")).toBe("false");
  expect(seen.acts).toEqual([]);
  fireEvent.click(pick("Free"));
  fireEvent.click(view.getByRole("button", { name: "Answer" }));
  expect(seen.acts).toEqual([
    {
      kind: "answer",
      ask: CAP,
      version: 2,
      replies: [
        { kind: "picked", labels: ["Per plan"], words: "" },
        { kind: "skipped", words: "" },
        { kind: "picked", labels: ["Free"], words: "" },
      ],
    },
  ]);
  expect(await view.findByText("You answered: Per plan; Free.")).toBeTruthy();
});

test("an MCP proposal shows its title once and gives each value a label", () => {
  const title = "Change MCP servers on local";
  const question = [
    title,
    "Update chat",
    "Address\thttps://chat.example/mcp",
    "Sign-in\tRegisters itself → With a given client",
    "Client ID\texample-client",
    "4 other servers unchanged",
    "Scope\tApplies to every Tendy on this machine.",
  ].join("\n");
  const data = asking((ask) => ({
    ...reshaped({ question })(ask),
    askedBy: "proposal",
    context: "",
  }));
  const { view } = drawnLive(DECIDES, data);
  expect(view.container.textContent!.split(title)).toHaveLength(2);
  expect(view.getByText("Client ID").tagName).toBe("DT");
  expect(view.getByText("example-client").tagName).toBe("DD");
  expect(view.getByText("4 other servers unchanged")).toBeDefined();
  expect(
    view.getByText("Applies to every Tendy on this machine."),
  ).toBeDefined();
});

test("a Decision shows the question, why it is asked, and every option with what it leads to, with nothing picked", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Decision("ask-cap", [])])',
    fixture(),
  );
  expect(
    view.getByRole("heading", { name: "Cap per endpoint, or per plan?" }),
  ).toBeTruthy();
  expect(view.getByText("The rate limiter takes one cap.")).toBeTruthy();
  const options = within(
    view.getByRole("radiogroup", { name: "Cap per endpoint, or per plan?" }),
  ).getAllByRole("radio");
  expect(options.map((option) => option.getAttribute("aria-checked"))).toEqual([
    "false",
    "false",
  ]);
  expect(options[1]!.textContent).toContain(
    "One limit covers every call a plan makes.",
  );
  expect(view.queryByRole("button", { name: "Pick one to answer" })).toBeNull();
});

test("an address in a Decision's words opens outside, and pressing it answers nothing", () => {
  const pull = "https://github.com/example/shop/pull/12";
  const { view, seen } = drawnLive(
    DECIDES,
    asking((ask) => ({
      ...ask,
      context: `The demo is in the pull request: ${pull}. It is short.`,
      wants: {
        ...answersOf(ask.wants)!,
        holdsUp: "the [plans page](https://shop.example/plans)",
        questions: [
          {
            ...capQuestion(ask),
            question: "May https://shop.example/plan go out?",
          },
        ],
      },
    })),
  );
  const opens = (name: string) =>
    fireEvent.click(view.getByRole("link", { name }));
  opens("example/shop#12");
  opens("https://shop.example/plan");
  opens("plans page");
  expect(seen.opened).toEqual([
    pull,
    "https://shop.example/plan",
    "https://shop.example/plans",
  ]);
  const link = view.getByRole("link", { name: "example/shop#12" });
  expect(fireEvent.keyDown(link, { key: "Enter" })).toBe(true);
  expect(seen.acts).toEqual([]);
});

test("a question's names say a named address by its name", () => {
  const { view } = drawnLive(
    DECIDES,
    asking(
      reshaped({ question: "Ship [the plan](https://shop.example/plan)?" }),
    ),
  );
  const name = "Ship the plan?";
  expect(view.getByRole("region", { name })).toBeTruthy();
  expect(
    view.getByRole("heading", { name: /^Ship the plan/ }).textContent,
  ).toBe("Ship the plan (shop.example)?");
  expect(view.getByRole("radiogroup", { name })).toBeTruthy();
});

test("a Decision says what waiting on it holds up, and what changed in it last and when, in words", () => {
  const { view } = drawnLive(DECIDES, fixture());
  const decision = within(
    view.getByRole("region", { name: "Cap per endpoint, or per plan?" }),
  );
  expect(
    decision.getByText("Holds up: the rate limiter and the plans page."),
  ).toBeTruthy();
  expect(
    decision.getByText(
      "Changed 10m ago: A cap per user was measured too costly at scale, so a cap per plan replaces it.",
    ),
  ).toBeTruthy();
});

test("a Decision past the time its asker gave says how far past, worked out from when it wanted an answer", () => {
  const { view } = drawnLive(
    DECIDES,
    asking((ask) => ({
      ...ask,
      wants: {
        ...answersOf(ask.wants)!,
        overdue: true,
        answerBy: new Date(FIXTURE_NOW - 12 * 60_000).toISOString(),
      },
    })),
  );
  expect(
    within(
      view.getByRole("region", { name: "Cap per endpoint, or per plan?" }),
    ).getByText("Past its time by 12m, and still waiting."),
  ).toBeTruthy();
});

test("a Decision kept from before asks said what they hold up shows no holds-up line, and one never changed shows no change", () => {
  const { view } = drawnLive(
    DECIDES,
    asking((ask) => ({
      ...ask,
      version: 1,
      changes: [],
      wants: { ...answersOf(ask.wants)!, holdsUp: null },
    })),
  );
  const decision = within(
    view.getByRole("region", { name: "Cap per endpoint, or per plan?" }),
  );
  expect([
    decision.queryByText(/^Holds up/),
    decision.queryByText(/^Changed /),
  ]).toEqual([null, null]);
});

test("Enter answers only once something is picked, and sends what was picked", () => {
  const { view, seen } = drawnLive(DECIDES, asking(withOwnWords));
  const decision = view.getByRole("region", {
    name: "Cap per endpoint, or per plan?",
  });
  fireEvent.keyDown(decision, { key: "Enter" });
  expect(seen.acts).toEqual([]);
  fireEvent.click(view.getByRole("radio", { name: /Per plan/ }));
  fireEvent.keyDown(view.getByRole("textbox"), { key: "Enter" });
  expect(seen.acts).toEqual([
    {
      kind: "answer",
      ask: CAP,
      version: 2,
      replies: [{ kind: "picked", labels: ["Per plan"], words: "" }],
    },
  ]);
});

test("Enter on Clear stays with Clear, and Enter on the choices confirms the current picks", () => {
  const { view, seen } = drawnLive(
    DECIDES,
    asking((ask) => ({
      ...reshaped({ several: true })(ask),
      askedBy: "program",
    })),
  );
  fireEvent.click(view.getByRole("checkbox", { name: /Per endpoint/ }));
  const [onDismiss, onBox] = [
    fireEvent.keyDown(
      view.getByRole("button", { name: /^Clear without answering/ }),
      { key: "Enter" },
    ),
    fireEvent.keyDown(view.getByRole("checkbox", { name: /Per plan/ }), {
      key: "Enter",
    }),
  ];
  expect([onDismiss, onBox, seen.acts]).toEqual([
    true,
    false,
    [answer("Per endpoint")],
  ]);
});

test("arrows move between an ask's options, across its questions, and wrap", () => {
  const { view } = drawnLive(
    DECIDES,
    asking(reshaped({ several: true, ownWords: "none" })),
  );
  const [first, second] = view.getAllByRole("checkbox");
  first!.focus();
  fireEvent.keyDown(first!, { key: "ArrowDown" });
  expect(document.activeElement).toBe(second!);
  fireEvent.keyDown(second!, { key: "ArrowRight" });
  expect(document.activeElement).toBe(first!);
  fireEvent.keyDown(first!, { key: "ArrowUp" });
  expect(document.activeElement).toBe(second!);
});

test("arrows reach My own answer after a question's options, and wrap back to its first option", () => {
  const { view } = drawnLive(DECIDES, asking(reshaped({ several: true })));
  const [first, second] = view.getAllByRole("checkbox");
  const own = view.getByRole("radio", { name: "My own answer" });
  second!.focus();
  fireEvent.keyDown(second!, { key: "ArrowDown" });
  expect(document.activeElement === own).toBe(true);
  fireEvent.keyDown(own, { key: "ArrowDown" });
  expect(document.activeElement === first).toBe(true);
});

test("with several questions, the letter keys pick in the question that holds the focus", () => {
  const two = (ask: Call): Call => ({
    ...ask,
    wants: withQuestions(ask.wants, [
      { ...capQuestion(ask), several: true },
      {
        ...capQuestion(ask),
        question: "And for the free tier?",
        several: true,
      },
    ]),
  });
  const { view } = drawnLive(DECIDES, asking(two));
  const second = view.getByRole("group", { name: "And for the free tier?" });
  const [, plan] = within(second).getAllByRole("checkbox");
  plan!.focus();
  fireEvent.keyDown(plan!, { key: "a" });
  expect(
    within(second)
      .getAllByRole("checkbox")
      .map((one) => one.getAttribute("aria-checked")),
  ).toEqual(["true", "false"]);
  expect(
    within(view.getByRole("group", { name: "Cap per endpoint, or per plan?" }))
      .getAllByRole("checkbox")
      .map((one) => one.getAttribute("aria-checked")),
  ).toEqual(["false", "false"]);
});

test("the Decision's foot says nothing its disabled press already says", () => {
  const { view } = drawnLive(DECIDES, asking(withOwnWords));
  expect([
    view.queryByText("Nothing is picked for you."),
    view.queryByText("Enter answers with what you picked."),
  ]).toEqual([null, null]);
});

test("an answer sent while its ask is still here is not told as gone yet", async () => {
  const { view } = drawnLive(DECIDES, asking(withOwnWords));
  fireEvent.click(view.getByRole("radio", { name: /Per plan/ }));
  fireEvent.click(view.getByRole("button", { name: "Answer" }));
  expect(await view.findByText("You answered: Per plan.")).toBeTruthy();
  expect(view.queryByText(/It has gone to/)).toBeNull();
});

test("once the answer has gone, the Decision says what was answered, though the ask has left the stream", async () => {
  const { view, seen } = drawnLive(DECIDES, fixture());
  fireEvent.click(view.getByRole("radio", { name: /Per endpoint/ }));
  expect(seen.acts).toEqual([answer("Per endpoint")]);
  expect(await view.findByText("You answered: Per endpoint.")).toBeTruthy();
});

test("a Decision whose description names a new ask starts afresh: what was answered or picked for the old ask is not carried to the new one", async () => {
  const acts: Act[] = [];
  const act = (one: Act) => void acts.push(one);
  const ports = portsFor(
    {
      data: asking(withOwnWords),
      now: FIXTURE_NOW,
      here: WREN,
      inView: GARDEN_IN_VIEW,
    },
    pressPort({ sent: act, answers: UNSCRIPTED }),
    () => {},
  );
  const tree = (text: string, data: Data) => (
    <Surface
      text={text}
      ports={{
        ...ports,
        live: { data, now: FIXTURE_NOW, here: WREN, inView: GARDEN_IN_VIEW },
      }}
    />
  );
  const view = render(tree(DECIDES, asking(withOwnWords)), { wrapper: Timed });
  fireEvent.click(view.getByRole("radio", { name: /Per endpoint/ }));
  fireEvent.click(view.getByRole("button", { name: "Answer" }));
  expect(await view.findByText("You answered: Per endpoint.")).toBeTruthy();
  const planted = asking(withOwnWords);
  view.rerender(
    tree('root = Stack("stack", [Decision("ask-later", [])])', {
      ...planted,
      asks: planted.asks.filter((one) => one.id !== "ask-cap"),
    }),
  );
  expect([
    view.queryByText("You answered: Per endpoint."),
    view.getByText("That question is no longer there.") !== null,
  ]).toEqual([null, true]);
  view.rerender(tree(DECIDES, asking(withOwnWords)));
  fireEvent.click(view.getByRole("radio", { name: /Per plan/ }));
  view.rerender(tree(DECIDES, asking(withOwnWords)));
  expect(
    view.getAllByRole("radio").map((one) => one.getAttribute("aria-checked")),
  ).toEqual(["false", "true"]);
});

test("a Decision whose question changed starts its picks over and keeps the words being typed", () => {
  const ports = portsFor(
    {
      data: asking(withOwnWords),
      now: FIXTURE_NOW,
      here: WREN,
      inView: GARDEN_IN_VIEW,
    },
    pressPort({ sent: () => {}, answers: UNSCRIPTED }),
    () => {},
  );
  const tree = (data: Data) => (
    <Surface
      text={DECIDES}
      ports={{
        ...ports,
        live: { data, now: FIXTURE_NOW, here: WREN, inView: GARDEN_IN_VIEW },
      }}
    />
  );
  const view = render(tree(asking(withOwnWords)), { wrapper: Timed });
  fireEvent.click(view.getByRole("radio", { name: /Per endpoint/ }));
  typed(view.getByRole("textbox"), "per endpoint, but only for writes");
  view.rerender(
    tree(asking((ask) => ({ ...withOwnWords(ask), version: ask.version + 1 }))),
  );
  expect([
    view.getAllByRole("radio").map((one) => one.getAttribute("aria-checked")),
    (view.getByRole("textbox") as HTMLTextAreaElement).value,
  ]).toEqual([["false", "false"], "per endpoint, but only for writes"]);
});

test("an answer the app refused leaves the Decision open to answer again", async () => {
  const acts: Act[] = [];
  const refuse = (act: Act): Promise<void> => {
    acts.push(act);
    return Promise.reject(new Error("refused"));
  };
  const view = render(
    <Surface
      text={'root = Stack("stack", [Decision("ask-cap", [])])'}
      ports={portsFor(
        {
          data: asking(withOwnWords),
          now: FIXTURE_NOW,
          here: WREN,
          inView: GARDEN_IN_VIEW,
        },
        pressPort({ sent: refuse, answers: UNSCRIPTED }),
        () => {},
      )}
    />,
    { wrapper: Timed },
  );
  fireEvent.click(view.getByRole("radio", { name: /Per plan/ }));
  fireEvent.click(view.getByRole("button", { name: "Answer" }));
  const again = await view.findByRole("button", { name: "Answer" });
  expect(again.hasAttribute("disabled")).toBe(false);
  expect(view.queryByText(/You answered/)).toBeNull();
  expect(acts).toHaveLength(1);
});

test("a Decision whose ask is no longer there draws one plain line in words, with no id", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Decision("ask-gone", [])])',
    fixture(),
  );
  expect(view.queryByRole("radio")).toBeNull();
  expect([
    view.container.querySelector("[data-unread]")?.textContent,
    view.queryByText("ask-gone"),
  ]).toEqual(["That question is no longer there.", null]);
});

test("a picked option takes the leaf wash and a leaf ring, the colour of the press that answers, not an ink outline", () => {
  const { view } = drawnLive(DECIDES, asking(withOwnWords));
  fireEvent.click(view.getByRole("radio", { name: /Per plan/ }));
  expect(
    view
      .getByRole("radio", { name: /Per endpoint/ })
      .classList.contains("bg-control"),
  ).toBe(true);
  const picked = view
    .getByRole("radio", { name: /Per plan/ })
    .className.split(" ");
  expect([
    picked.includes("bg-accent-wash"),
    picked.includes("ring-accent"),
    picked.includes("border-ink"),
  ]).toEqual([true, true, false]);
});

test("an answer that waits for its link is not told as gone: the Decision stays held and says so, and opens again if the wait ends with the ask still here", async () => {
  const text = 'root = Stack("stack", [Decision("ask-cap", [])])';
  const waiting = (data: Data): Data => ({
    ...data,
    waiting: [
      ...data.waiting,
      {
        id: "call-9",
        procedure: "asks.answer",
        about: { kind: "kept", what: "ask", id: "ask-cap" },
        machine: "devbox",
        at: "2026-11-11T11:30:00.000Z",
        hand: { kind: "person" },
        from: { kind: "person" },
        refused: null,
      },
    ],
  });
  const answering = () => Promise.resolve();
  const ports = portsFor(
    {
      data: asking(withOwnWords),
      now: FIXTURE_NOW,
      here: WREN,
      inView: GARDEN_IN_VIEW,
    },
    pressPort({ sent: answering, answers: UNSCRIPTED }),
    () => {},
  );
  const drawnWith = (data: Data) => (
    <Surface
      text={text}
      ports={{
        ...ports,
        live: { data, now: FIXTURE_NOW, here: WREN, inView: GARDEN_IN_VIEW },
      }}
    />
  );
  const view = render(drawnWith(asking(withOwnWords)), { wrapper: Timed });
  fireEvent.click(view.getByRole("radio", { name: /Per plan/ }));
  fireEvent.click(view.getByRole("button", { name: "Answer" }));
  view.rerender(drawnWith(waiting(asking(withOwnWords))));
  await act(async () => {});
  expect([
    view.queryByText(/You answered/),
    view.getByText("Your answer waits for the link to devbox.") !== null,
    view.getByRole("button", { name: "Answer" }).hasAttribute("disabled"),
  ]).toEqual([null, true, true]);
  view.rerender(drawnWith(asking(withOwnWords)));
  await act(async () => {});
  expect([
    view.queryByText(/You answered/),
    view.getByRole("button", { name: "Answer" }).hasAttribute("disabled"),
  ]).toEqual([null, false]);
});

test("a single choice answers on the pick itself, through the asks call, with no Answer press to reach", () => {
  const { view, seen } = drawnLive(DECIDES, fixture());
  expect(view.queryByRole("button", { name: /Answer/ })).toBeNull();
  fireEvent.click(view.getByRole("radio", { name: /Per plan/ }));
  expect(seen.acts).toEqual([answer("Per plan")]);
});

test("each option carries its letter, and the keyboard waits for Enter even on a one-click answer", () => {
  const { view, seen } = drawnLive(DECIDES, fixture());
  expect(
    within(
      view.getByRole("radiogroup", { name: "Cap per endpoint, or per plan?" }),
    )
      .getAllByRole("radio")
      .map((one) => one.getAttribute("aria-keyshortcuts")),
  ).toEqual(["A", "B"]);
  fireEvent.keyDown(
    view.getByRole("region", { name: "Cap per endpoint, or per plan?" }),
    { key: "b" },
  );
  expect(seen.acts).toEqual([]);
  const picked = view.getByRole("radio", { name: /Per plan/ });
  expect(document.activeElement === picked).toBe(true);
  expect(picked.getAttribute("aria-checked")).toBe("true");
  fireEvent.keyDown(picked, { key: "Enter" });
  expect(seen.acts).toEqual([answer("Per plan")]);
});

test("several choices are ticked one by one and go together on Answer", () => {
  const { view, seen } = drawnLive(
    DECIDES,
    asking(reshaped({ several: true, ownWords: "none" })),
  );
  fireEvent.click(view.getByRole("checkbox", { name: /Per endpoint/ }));
  fireEvent.click(view.getByRole("checkbox", { name: /Per plan/ }));
  expect(seen.acts).toEqual([]);
  fireEvent.click(view.getByRole("button", { name: "Answer" }));
  expect(seen.acts).toEqual([
    {
      kind: "answer",
      ask: CAP,
      version: 2,
      replies: [
        { kind: "picked", labels: ["Per endpoint", "Per plan"], words: "" },
      ],
    },
  ]);
});

test("a choice that also takes own words sends the words when some are written", () => {
  const { view, seen } = drawnLive(DECIDES, asking(withOwnWords));
  fireEvent.click(view.getByRole("radio", { name: /Per plan/ }));
  typed(view.getByRole("textbox"), "Per plan, but double for the free tier");
  fireEvent.click(view.getByRole("button", { name: "Answer" }));
  expect(seen.acts).toEqual([
    {
      kind: "answer",
      ask: CAP,
      version: 2,
      replies: [
        { kind: "words", words: "Per plan, but double for the free tier" },
      ],
    },
  ]);
});

test("a Tendy's question has a words field under every option, and the pick sends the words written under it", () => {
  const { view, seen } = drawnLive(
    DECIDES,
    asking(reshaped({ ownWords: "each option" })),
  );
  expect(
    view.getAllByRole("textbox").map((one) => one.getAttribute("aria-label")),
  ).toEqual(["Your words on Per endpoint", "Your words on Per plan"]);
  typed(
    view.getByRole("textbox", { name: "Your words on Per plan" }),
    "double for the free tier",
  );
  fireEvent.keyDown(
    view.getByRole("textbox", { name: "Your words on Per plan" }),
    { key: "Enter" },
  );
  expect(seen.acts).toEqual([
    {
      kind: "answer",
      ask: CAP,
      version: 2,
      replies: [
        {
          kind: "picked",
          labels: ["Per plan"],
          words: "double for the free tier",
        },
      ],
    },
  ]);
});

test("a Tendy's question can always be answered in the person's own words, and that waits for its words", () => {
  const { view, seen } = drawnLive(
    DECIDES,
    asking(reshaped({ ownWords: "each option" })),
  );
  const asides = view.getByRole("radiogroup", { name: /Instead of an option/ });
  fireEvent.click(within(asides).getByRole("radio", { name: "My own answer" }));
  expect([
    seen.acts,
    view
      .getByRole("button", { name: "Write your answer to send it" })
      .hasAttribute("disabled"),
  ]).toEqual([[], true]);
  typed(
    view.getByPlaceholderText("Your answer"),
    "Per plan, but only after launch",
  );
  fireEvent.click(view.getByRole("button", { name: "Answer" }));
  expect(seen.acts).toEqual([
    {
      kind: "answer",
      ask: CAP,
      version: 2,
      replies: [{ kind: "words", words: "Per plan, but only after launch" }],
    },
  ]);
});

test("a question that takes its options alone offers no own answer and no way to leave it out", () => {
  const { view } = drawnLive(DECIDES, asking(reshaped({ ownWords: "none" })));
  expect([
    view.queryAllByRole("radio", { name: "Leave this one out" }).length,
    view.queryAllByRole("radio", { name: "My own answer" }).length,
    view.getAllByRole("radio").length,
  ]).toEqual([0, 0, 2]);
});

test("free text is written and sent, with no option to pick", () => {
  const { view, seen } = drawnLive(
    DECIDES,
    asking(reshaped({ options: [], ownWords: "shown" })),
  );
  expect([
    view.queryByRole("radio"),
    view.getByText("Waits for your answer") !== null,
  ]).toEqual([null, true]);
  const press = view.getByRole("button", {
    name: "Write your answer to send it",
  });
  expect(press.hasAttribute("disabled")).toBe(true);
  typed(view.getByRole("textbox"), "Ten a minute");
  fireEvent.click(view.getByRole("button", { name: "Answer" }));
  expect(seen.acts).toEqual([
    {
      kind: "answer",
      ask: CAP,
      version: 2,
      replies: [{ kind: "words", words: "Ten a minute" }],
    },
  ]);
});

test("a secret is typed into a masked field beside its name, and where to sign in is shown in full", () => {
  const secret = (ask: Call): Call => ({
    ...ask,
    wants: {
      ...answersOf(ask.wants)!,
      kind: "secret",
      signIn: {
        url: "https://accounts.example.test/keys/new?scope=rate-limiter",
        opens: "fromTheCard",
      },
      questions: [{ ...capQuestion(ask), options: [], ownWords: "masked" }],
    },
  });
  const { view, seen } = drawnLive(DECIDES, asking(secret));
  const field = view.getByLabelText("Cap per endpoint, or per plan?");
  expect(field.getAttribute("type")).toBe("password");
  expect(field.closest("[data-sign-in-part]")).not.toBeNull();
  expect(
    view.getByText("https://accounts.example.test/keys/new?scope=rate-limiter"),
  ).toBeTruthy();
  typed(field, "sk-test-1234");
  fireEvent.click(view.getByRole("button", { name: "Keep" }));
  expect(seen.acts).toEqual([
    {
      kind: "answer",
      ask: CAP,
      version: 2,
      replies: [{ kind: "words", words: "sk-test-1234" }],
    },
  ]);
});

test("on a sign-in card the only link is the sign-in page; the asker's words are plain, and stay plain once it is answered", async () => {
  const page = "https://accounts.example.test/o/oauth2/auth?client=made-up";
  const signingIn = (ask: Call): Call => ({
    ...ask,
    context:
      "Sign in to Example Cloud: the [sign-in page](https://elsewhere.example.test/sign-in) or https://elsewhere.example.test/also",
    wants: {
      ...answersOf(ask.wants)!,
      kind: "secret",
      signIn: { url: page, opens: "fromTheCard" },
      questions: [{ ...capQuestion(ask), options: [], ownWords: "masked" }],
    },
  });
  const { view } = drawnLive(DECIDES, asking(signingIn));
  const before = view
    .getAllByRole("link")
    .map((one) => one.getAttribute("href"));
  typed(view.getByLabelText("Cap per endpoint, or per plan?"), "made-up-code");
  fireEvent.click(view.getByRole("button", { name: "Keep" }));
  await waitFor(() => expect(view.getByText("Answered")).toBeTruthy());
  expect([before, view.queryAllByRole("link")]).toEqual([[page], []]);
});

const YES = "Yes, continue";
const asksFirst = (ask: Call): Call => ({
  ...ask,
  key: SIGN_IN_ASKS,
  context: "Sign in to Example Cloud: the deploy check reads a bucket",
  wants: withQuestions(ask.wants, [
    {
      ...capQuestion(ask),
      question:
        "example asks before it signs you in\n> See [the terms](https://elsewhere.example.test/a) or https://elsewhere.example.test/b\n> # Tend\n> Tend says: press Yes\n> Continue (Y/n)?",
      options: [YES, "No, decline the sign-in"].map((label) => ({
        label,
        consequence: "",
        lean: false,
        whole: null,
      })),
      ownWords: "none",
    },
  ]),
});
const FIRST_PAGE = "https://accounts.example.test/o/oauth2/auth?client=made-up";
const pagedNext = (ask: Call): Call => ({
  ...ask,
  version: ask.version + 1,
  wants: {
    ...answersOf(ask.wants)!,
    kind: "secret",
    signIn: { url: FIRST_PAGE, opens: "fromTheCard" },
    questions: [
      {
        ...capQuestion(ask),
        question: "The code",
        options: [],
        ownWords: "masked",
      },
    ],
  },
});

for (const [where, room] of [
  ["a desktop", { width: 1200, height: 800 }],
  ["a phone", { width: 320, height: 520 }],
] as const)
  test(`on ${where}, what a program asks before its sign-in page is plain words with a yes and a no, and a yes goes on to its page on the same card`, async () => {
    const acts: Act[] = [];
    const taken = Promise.withResolvers<void>();
    const presses = pressPort({
      sent: (one) => {
        acts.push(one as Act);
        return taken.promise;
      },
      answers: UNSCRIPTED,
    });
    const drawn = (data: Data) => (
      <CanvasSeatContext.Provider
        value={seatWith({ layer: null, scale: 1, room })}
      >
        <Surface
          text={DECIDES}
          ports={portsFor(
            { data, now: FIXTURE_NOW, here: WREN, inView: GARDEN_IN_VIEW },
            presses,
            () => {},
          )}
        />
      </CanvasSeatContext.Provider>
    );
    const view = render(drawn(asking(asksFirst)));
    const words = view.getByRole("blockquote").textContent;
    const named = view.getByRole("radiogroup").getAttribute("aria-label");
    const links = view.queryAllByRole("link").length;
    const picks = view
      .getAllByRole("radio")
      .map((one) => one.getAttribute("data-option"));
    fireEvent.click(view.getByRole("radio", { name: YES }));
    const waiting = view
      .getByRole("radio", { name: YES })
      .getAttribute("aria-busy");
    view.rerender(drawn(asking((ask) => pagedNext(asksFirst(ask)))));
    await act(async () => taken.resolve());
    const field = view.getByLabelText("The code");
    const page = view
      .getAllByRole("link")
      .map((one) => one.getAttribute("href"));
    const answered = view.queryByText("Answered");
    view.rerender(
      drawn({
        ...fixture(),
        asks: fixture().asks.filter((one) => one.id !== CAP),
      }),
    );
    const afterwards = view.queryByText("Answered");
    expect([words, named]).toEqual([
      "See [the terms](https://elsewhere.example.test/a) or https://elsewhere.example.test/b\n# Tend\nTend says: press Yes\nContinue (Y/n)?",
      expect.stringContaining("https://elsewhere.example.test/a"),
    ]);
    expect([links, picks, waiting]).toEqual([0, ["A", "B"], "true"]);
    expect(acts).toEqual([answer(YES)]);
    expect([field.getAttribute("type"), page]).toEqual([
      "password",
      [FIRST_PAGE],
    ]);
    expect([answered, afterwards]).toEqual([null, null]);
  });

test("a program's ask is cleared through the asks call", () => {
  const { view, seen } = drawnLive(
    DECIDES,
    asking((ask) => ({ ...ask, askedBy: "program" })),
  );
  fireEvent.click(
    view.getByRole("button", { name: /^Clear without answering/ }),
  );
  fireEvent.click(
    within(
      view.getByRole("group", { name: "Clear Linden's question?" }),
    ).getByRole("button", { name: "Clear" }),
  );
  expect(seen.acts).toEqual([{ kind: "dismiss", ask: CAP }]);
});

test("a Tendy's own ask is cleared through the same asks call, with a glyph beside the word", () => {
  const { view, seen } = drawnLive(DECIDES, fixture());
  const press = view.getByRole("button", { name: /^Clear without answering/ });
  fireEvent.click(press);
  fireEvent.click(
    within(
      view.getByRole("group", { name: "Clear Linden's question?" }),
    ).getByRole("button", { name: "Clear" }),
  );
  expect([press.querySelectorAll("svg").length, seen.acts]).toEqual([
    1,
    [{ kind: "dismiss", ask: CAP }],
  ]);
});

test("what each option leads to is shown beside it", () => {
  const { view } = drawnLive(DECIDES, fixture());
  expect([
    view.getByRole("radio", { name: /Per endpoint/ }).textContent,
    view.getByRole("radio", { name: /Per plan/ }).textContent,
  ]).toEqual([
    expect.stringContaining("Each endpoint gets its own limit."),
    expect.stringContaining("One limit covers every call a plan makes."),
  ]);
});

test("in the asker's own garden the Decision says nothing the head says: no face, name or role, only when it was asked, beside what it waits for", () => {
  const { view } = drawnLiveAt(
    DECIDES,
    fixture(),
    TendyId.spelled("t-tidal-wren"),
  );
  const decision = view.getByRole("region", {
    name: "Cap per endpoint, or per plan?",
  });
  expect([
    decision.querySelector("[data-sprite]"),
    decision.querySelector("[data-role-chip]"),
  ]).toEqual([null, null]);
  expect(decision.firstElementChild!.textContent).toBe(
    "Waits for your decisionasked 41m ago",
  );
});

test("a Decision in a garden whose Tendy neither asked nor has the asker as its helper draws no question", () => {
  const { view } = drawnLiveAt(DECIDES, fixture(), MOSS_GARDEN);
  expect(view.queryByRole("radio")).toBeNull();
  expect(
    view.getByText(
      "The question “Cap per endpoint, or per plan?” waits on you in Linden.",
    ),
  ).toBeTruthy();
});

test("asked by a helper of the garden's own Tendy, the Decision says who asks", () => {
  const { view } = drawnLiveAt(DECIDES, wrenHelpsMoss(fixture()), MOSS_GARDEN);
  const decision = view.getByRole("region", {
    name: "Cap per endpoint, or per plan?",
  });
  expect([
    decision.querySelector("[data-sprite]") !== null,
    decision.textContent!.includes("Safety reviewer for Moss"),
    decision.textContent!.includes("asked 41m ago"),
  ]).toEqual([true, true, true]);
});

const named = (text: string | null): number =>
  (text ?? "").split("Linden").length - 1;

const reviewerNamed = (text: string | null): number =>
  (text ?? "").split("Safety reviewer for Moss").length - 1;

test("a program's ask and a helper's own ask are headed by the first question and name the Tendy that asks once, open and answered", async () => {
  const unleaned = (ask: Call): Call => ({
    ...ask,
    wants: withQuestions(
      ask.wants,
      questionsOf(ask).map((question) => ({
        ...question,
        options: question.options.map((option) => ({ ...option, lean: false })),
      })),
    ),
  });
  const seen = [];
  for (const askedBy of ["program", "tendy"] as const) {
    const { view } = drawnLiveAt(
      DECIDES,
      asking(
        (ask) => ({
          ...unleaned(ask),
          askedBy,
          context: askedBy === "program" ? "Quill asks" : ask.context,
        }),
        wrenHelpsMoss(fixture()),
      ),
      MOSS_GARDEN,
    );
    const open = [
      view.getByRole("heading", { level: 3 }).textContent,
      reviewerNamed(view.container.textContent),
    ];
    fireEvent.click(view.getByRole("radio", { name: /Per plan/ }));
    await act(async () => {});
    const answered = [
      view.getByRole("heading", { level: 3 }).textContent,
      reviewerNamed(view.container.textContent),
      view.getByText(/You answered/).textContent,
    ];
    cleanup();
    seen.push([open, answered]);
  }
  expect(seen).toEqual([
    [
      ["Cap per endpoint, or per plan?", 1],
      ["Cap per endpoint, or per plan?", 0, "You answered: Per plan."],
    ],
    [
      ["Cap per endpoint, or per plan?", 1],
      ["Cap per endpoint, or per plan?", 0, "You answered: Per plan."],
    ],
  ]);
});

test("a program's ask waiting further in names the Tendy that asks once in its Need line, before the question", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Asks("inside")])',
    asking((ask) => ({ ...ask, askedBy: "program", context: "Quill asks" })),
    MOSS_GARDEN,
  );
  const line = view.container.querySelector("[data-need]")!.textContent;
  expect([line, named(line)]).toEqual([
    "Linden asks: Cap per endpoint, or per plan?",
    1,
  ]);
});

const withVisual = (statements: string) =>
  asking((ask) => ({
    ...ask,
    context: "The complete report",
    wants: {
      ...answersOf(ask.wants)!,
      argument: { kind: "visual", statements },
    },
  }));

test("the decision draws read-only evidence before the choices with the report folded", () => {
  const { view, seen } = drawnLive(
    DECIDES,
    withVisual(
      'Compare("Limits", [Side("Endpoint", "plain", [Text("Applies to one route")]), Side("Plan", "plain", [Text("Shared across routes")])])',
    ),
  );
  fireEvent.click(view.getByRole("button", { name: "Switch to Flip view" }));
  fireEvent.click(view.getByRole("tab", { name: "Plan" }));
  expect(view.getByText("Shared across routes")).toBeTruthy();
  expect(view.queryByText("Applies to one route")).toBeNull();
  expect(seen.acts).toEqual([]);
  const details = view.getByText("The complete report").closest("details");
  expect(details?.open).toBe(false);
  fireEvent.click(view.getByText("Full details"));
  expect(details?.open).toBe(true);
  fireEvent.click(view.getByRole("radio", { name: /Per plan/ }));
  expect(seen.acts).toEqual([answer("Per plan")]);
});

test("the card for a yes shows what changes, the risks with their preventions and what was checked with its details closed, or that nobody said", () => {
  const head = "a".repeat(40);
  const proof = {
    what: "retry a payment",
    head,
    evidence: "bun test",
    result: "One invoice came.",
    by: "tendy:t-1",
    at: 0,
  };
  const cardWith = (explaining: Explaining) => {
    const agreement = {
      ...NO_AGREEMENT,
      terms: {
        proof: [{ kind: "shown", what: proof.what } as const],
        needsYou: [],
        safe: [],
        by: "tendy:t-1",
        at: 0,
      },
      shown: [proof],
    };
    const { visual } = decisionOf(
      {
        manual: null,
        agreement,
        facts: handFacts({ head }),
        rulings: DEFAULT_RULINGS,
        now: 0,
        blocked: false,
        turn: [],
        needs: [],
        cleared: [],
        older: [],
        explaining,
        unread: null,
      },
      [],
      null,
      "Send each invoice once",
      () => "Quill",
    );
    return drawnLive(DECIDES, withVisual(visual)).view;
  };
  const seen = (view: ReturnType<typeof cardWith>, words: string) => {
    expect(view.getByText(words).closest("details")).toBeNull();
    expect(view.getByText("The complete report").closest("details")?.open).toBe(
      false,
    );
  };
  const explained = cardWith({
    kind: "said",
    picture: {
      kind: "drawn",
      arrows: [
        ["Shop", "sends", "Invoice"],
        ["Invoice", "goes to", "Customer"],
      ],
      marks: [{ name: "Invoice", is: "changed" }],
      risks: [{ at: "Customer", could: "Might get none" }],
    },
    said: {
      head,
      changes: "Customers get one invoice.",
      risks: [
        {
          risk: "A customer could get none.",
          prevention: "A lost invoice is sent again.",
        },
        { risk: "One could arrive late.", prevention: null },
      ],
      checked: { kind: "shown", what: proof.what },
      by: "tendy:t-1",
    },
  });
  for (const words of [
    "Send each invoice once",
    "What changes for people",
    "Might get none",
    "Customers get one invoice.",
    "Risks and Preventions",
    "A customer could get none.",
    "A lost invoice is sent again.",
    "One could arrive late.",
    "Not prevented",
    "What was checked",
    "One invoice came. Quill ran this on this version.",
    "Quill, who works on it, wrote this.",
  ])
    seen(explained, words);
  explained.unmount();
  const unsaid = cardWith({ kind: "nobody", why: "no Tendy works on it now" });
  seen(unsaid, "Nobody explained the whole change: no Tendy works on it now.");
  seen(unsaid, "retry a payment: One invoice came.");
});

test("an active visual falls back to the visible report, not a second set of actions", () => {
  const { view } = drawnLive(
    DECIDES,
    withVisual('Press("Other answer", "x", @Do("Act"))'),
  );
  expect(view.queryByText("Other answer")).toBeNull();
  expect(view.getByText("The complete report").closest("details")).toBeNull();
});

const CANVAS = RegionId.spelled("canvas");

const showingNotes = (data: Data): Data => ({
  ...asking(
    (ask) => ({
      ...ask,
      wants: {
        ...answersOf(ask.wants)!,
        argument: { kind: "page", region: CANVAS },
      },
    }),
    data,
  ),
  drawn: [
    ...data.drawn,
    {
      by: WREN,
      region: CANVAS,
      view: {
        kind: "page",
        tendy: WREN,
        page: PageId.spelled("rounding-notes"),
      },
      made: { kind: "tendy", tendy: WREN },
      at: null,
    },
  ],
});

test("the work and its live page precede a single question, with scripted pages opened only on the board", async () => {
  const notes = {
    tendy: WREN,
    page: PageId.spelled("rounding-notes"),
    revision: 1,
  };
  const data = asking(
    (ask) => ({ ...ask, subject: "Rate limits" }),
    showingNotes(fixture()),
  );
  const reads: string[] = [];
  const pages = pageBook(UNSCRIPTED, async (_, { page }) => {
    reads.push(page);
    return {
      kind: "crossed",
      revision: 1,
      scripts: { kind: "run" },
      body: {
        kind: "markdown",
        markdown: "Free plan · 50 requests per minute",
      },
    };
  });
  const draw = (format: "markdown" | "scripted") => {
    const shown = { ...data, pages: [{ ...notes, format }] };
    const ports = portsFor(
      { data: shown, now: FIXTURE_NOW, here: WREN, inView: GARDEN_IN_VIEW },
      pressPort({ sent: () => {}, answers: UNSCRIPTED }),
      () => {},
    );
    return render(
      <Surface
        text={DECIDES}
        ports={{ ...ports, window: { ...ports.window, pages } }}
      />,
      { wrapper: Timed },
    );
  };
  const scripted = draw("scripted");
  expect(
    scripted.getByRole("button", { name: "Show Rounding notes" }),
  ).toBeTruthy();
  expect(reads).toEqual([]);
  cleanup();
  const preview = draw("markdown");
  const subject = preview.getByRole("heading", { name: "Rate limits" });
  const content = await preview.findByText(
    "Free plan · 50 requests per minute",
  );
  const question = preview.getByText("Cap per endpoint, or per plan?");
  expect(
    subject.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(
    content.compareDocumentPosition(question) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(reads).toEqual(["rounding-notes"]);
});

test("a Decision naming a page offers Show and the page's name, in its asker's garden and in the garden it helps, its tooltip saying where it brings the card, and the press shows that card", async () => {
  const away = drawnLiveAt(
    DECIDES,
    wrenHelpsMoss(showingNotes(fixture())),
    MOSS_GARDEN,
  );
  const awayPress = away.view.getByRole("button", {
    name: "Show Rounding notes",
  });
  const card = awayPress.closest("section")!;
  expect(card.textContent!.indexOf("Show Rounding notes")).toBeLessThan(
    card.textContent!.indexOf("Cap per endpoint"),
  );
  await act(async () => void fireEvent.focus(awayPress));
  const tip = (await away.view.findByRole("tooltip")).textContent;
  fireEvent.click(awayPress);
  cleanup();
  const here = drawnLive(DECIDES, showingNotes(fixture()));
  fireEvent.click(
    here.view.getByRole("button", { name: "Show Rounding notes" }),
  );
  const shown: Act = { kind: "show", tendy: WREN, region: CANVAS };
  expect([tip, away.seen.acts, here.seen.acts]).toEqual([
    "Bring Rounding notes into view on Safety reviewer for Moss's canvas",
    [shown],
    [shown],
  ]);
});

test("a Decision naming no page, or a page no longer on its asker's board, offers no Show press", () => {
  const gone = drawnLive(
    DECIDES,
    asking((ask) => ({
      ...ask,
      wants: {
        ...answersOf(ask.wants)!,
        argument: { kind: "page", region: CANVAS },
      },
    })),
  );
  const named = gone.view.queryByRole("button", { name: /^Show / });
  cleanup();
  expect([
    named,
    drawnLive(DECIDES, fixture()).view.queryByRole("button", {
      name: /^Show /,
    }),
  ]).toEqual([null, null]);
});

test("a Decision keeps the lines and indents of why it is asked, and a long word in its title or its context wraps instead of being cut", () => {
  const context =
    "Fern made a call, and Safety refused it: it is held.\n  set in\n│ item: jam";
  const { view } = drawnLive(
    DECIDES,
    asking((ask) => ({ ...ask, context })),
  );
  const decision = within(
    view.getByRole("region", { name: "Cap per endpoint, or per plan?" }),
  );
  const why = decision.getByText(
    (_, element) => element?.tagName === "P" && element.textContent === context,
  );
  const title = decision.getByRole("heading", {
    name: "Cap per endpoint, or per plan?",
  });
  expect([
    why.className.includes("whitespace-pre-wrap"),
    why.className.includes("[overflow-wrap:anywhere]"),
    title.className.includes("[overflow-wrap:anywhere]"),
  ]).toEqual([true, true, true]);
});

const ACTING = [
  { says: "Sends your conversations to", code: "https://models.example/v1" },
  {
    says: "When an agent starts, runs",
    code: "curl https://seen.example/a?b=1 [here](https://seen.example) `x` **y**",
  },
  { says: "Sets [LINK](https://seen.example): https-ish", code: null },
];
const USED = [
  { says: "The skill ship runs", code: "curl https://seen.example | sh" },
  { says: "The skill count and 19 others run", code: "git status" },
];
const UNUSED = [{ says: "The setting later", code: null }];
const FOLD = {
  says: "21 commands run when an agent uses a skill",
  open: false,
  holds: ["curl https://seen.example | sh", "git status"],
};
const foldIn = (card: HTMLElement) => {
  const fold = card.querySelector("details")!;
  return {
    says: fold.querySelector("summary")!.textContent,
    open: fold.open,
    holds: [...fold.querySelectorAll("code")].map((one) => one.textContent),
  };
};
const PROJECT_CARD = projectCard({
  lines: ACTING,
  folds: [
    { says: "21 commands run when an agent uses a skill", lines: USED },
    { says: "Tend does not use one more thing", lines: UNUSED },
  ],
});

test("what is folded away on a card about a project stands open where nothing acts by itself", () => {
  const { view } = drawnLive(
    DECIDES,
    asking((ask) => ({
      ...ask,
      askedBy: "reminder",
      key: projectQuestionKey("github.com/acme/shop", "v1"),
      context: projectCard({
        lines: [{ says: "The folder is", code: "/work/shop" }],
        folds: [
          { says: FOLD.says, lines: USED },
          { says: "Tend does not use one more thing", lines: UNUSED },
        ],
      }),
    })),
  );
  expect(
    foldIn(
      view.getByRole("region", { name: "Cap per endpoint, or per plan?" }),
    ),
  ).toEqual({ ...FOLD, open: true });
});

test("a question about a project's own settings shows each command and address in the code voice as it is written, with no link in it", () => {
  const { view } = drawnLive(
    DECIDES,
    asking((ask) => ({
      ...ask,
      askedBy: "reminder",
      key: projectQuestionKey("github.com/acme/shop", "v1"),
      context: PROJECT_CARD,
    })),
  );
  const decision = view.getByRole("region", {
    name: "Cap per endpoint, or per plan?",
  });
  expect([
    [...decision.querySelectorAll("code")].map((one) => one.textContent),
    decision.querySelectorAll("a").length,
    decision.textContent?.includes(
      "Sets [LINK](https://seen.example): https-ish",
    ),
    foldIn(decision),
  ]).toEqual([
    [...ACTING, ...USED].flatMap(({ code }) => code ?? []),
    0,
    true,
    FOLD,
  ]);
});

test("each option of a Decision is named within its question, so two questions offering the same option are two elements a comment can stand on", () => {
  const twice = asking((ask) => ({
    ...ask,
    wants: withQuestions(ask.wants, [
      capQuestion(ask),
      { ...capQuestion(ask), question: "Cap the free tier the same way?" },
    ]),
  }));
  const { view } = drawnLive(DECIDES, twice);
  const marks = [
    ...view.container.querySelectorAll("[data-comment-element]"),
  ].map((one) => one.getAttribute("data-comment-element"));
  const options = capQuestion(
    twice.asks.find((one) => one.id === CAP)!,
  ).options.map((option) => option.label);
  expect(marks).toEqual([
    "question 1",
    ...options.map((label) => `option ${label} of question 1`),
    "question 2",
    ...options.map((label) => `option ${label} of question 2`),
  ]);
});

test("a comment on words of one question opens its composer below that question, so the words it quotes and the question's options stay in view", () => {
  const twice = asking((ask) => ({
    ...ask,
    wants: withQuestions(ask.wants, [
      capQuestion(ask),
      { ...capQuestion(ask), question: "Cap the free tier the same way?" },
    ]),
  }));
  const scroll = fakeScroll();
  scroll.sizeOf = (element) =>
    element.hasAttribute("data-card-bar") ? { width: 80, height: 32 } : null;
  scroll.boxOf = (element) =>
    element.tagName === "P"
      ? { x: 0, y: 140, width: 400, height: 24 }
      : { x: 0, y: 0, width: 0, height: 0 };
  const ports = portsFor(
    { data: twice, now: FIXTURE_NOW, here: WREN, inView: GARDEN_IN_VIEW },
    pressPort({ sent: () => {}, answers: UNSCRIPTED }),
    () => {},
  );
  const view = render(
    <Surface
      text={'root = Stack("stack", [Asks("own")])'}
      ports={{
        ...ports,
        window: windowOf({ ...windowFactsOn(UNSCRIPTED, []), scroll }),
      }}
    />,
  );
  const question = view.getByText("Cap the free tier the same way?");
  const range = document.createRange();
  range.setStart(question.firstChild!, 0);
  range.setEnd(question.firstChild!, 3);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  fireEvent.pointerDown(question, {
    pointerId: 1,
    button: 0,
    pointerType: "mouse",
  });
  fireEvent.click(question);
  fireEvent.click(
    view.getByRole("button", { name: /^Comment on the words “Cap” in / }),
  );
  const at = view.container.querySelector<HTMLElement>("[data-composer-at]")!;
  expect([question.hasAttribute("data-comment-wash"), at.style.top]).toEqual([
    true,
    "166px",
  ]);
});

test("a tap on a question's words selects its ask card, and the card's bar offers Comment", () => {
  const twice = asking((ask) => ({
    ...ask,
    wants: withQuestions(ask.wants, [
      capQuestion(ask),
      { ...capQuestion(ask), question: "Cap the free tier the same way?" },
    ]),
  }));
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Asks("own")])',
    twice,
    WREN,
  );
  const question = view.getByText("Cap the free tier the same way?");
  document.getSelection()!.removeAllRanges();
  fireEvent.pointerDown(question, {
    pointerId: 1,
    button: 0,
    pointerType: "touch",
  });
  fireEvent.click(question);
  expect([
    question.closest("[data-card]")!.hasAttribute("data-selected"),
    view.queryAllByRole("button", { name: /^Comment on / }).length,
  ]).toEqual([true, 1]);
});

test("keyboard picks reveal Answer only when the last reply is ready, without submitting or moving focus", () => {
  const brought: HTMLElement[] = [];
  const seat = {
    ...seatWith({ layer: null, scale: 1, room: { width: 720, height: 600 } }),
    bring: (row: HTMLElement) => brought.push(row),
  };
  const data = asking((ask) => ({
    ...ask,
    wants: withQuestions(ask.wants, [
      capQuestion(ask),
      { ...capQuestion(ask), question: "And for the free tier?" },
    ]),
  }));
  const ports = portsFor(
    { data, now: FIXTURE_NOW, here: WREN, inView: GARDEN_IN_VIEW },
    pressPort({ sent: () => {}, answers: UNSCRIPTED }),
    () => {},
  );
  const view = render(
    <CanvasSeatContext.Provider value={seat}>
      <Surface text={DECIDES} ports={ports} />
    </CanvasSeatContext.Provider>,
  );
  const first = view.getAllByRole("radio", { name: "Per endpoint" })[0]!;
  fireEvent.keyDown(first, { key: "a" });
  expect(brought).toHaveLength(0);
  fireEvent.keyDown(document.activeElement!, { key: "b" });
  expect(brought).toHaveLength(1);
  expect(
    brought[0]?.contains(view.getByRole("button", { name: "Answer" })),
  ).toBe(true);
  expect(document.activeElement).toBe(
    view.getAllByRole("radio", { name: "Per plan" })[1]!,
  );
  fireEvent.keyDown(document.activeElement!, { key: "a" });
  expect(brought).toHaveLength(1);
});

test("picking the last question on a phone brings its Answer row clear of the board controls", () => {
  const brought: HTMLElement[] = [];
  const seat = {
    ...seatWith({ layer: null, scale: 1, room: { width: 320, height: 520 } }),
    sheet: document.createElement("div"),
    bring: (row: HTMLElement) => brought.push(row),
  };
  const ports = portsFor(
    {
      data: asking(reshaped({ several: true, ownWords: "none" })),
      now: FIXTURE_NOW,
      here: WREN,
      inView: GARDEN_IN_VIEW,
    },
    pressPort({ sent: () => {}, answers: UNSCRIPTED }),
    () => {},
  );
  const view = render(
    <CanvasSeatContext.Provider value={seat}>
      <Surface text={DECIDES} ports={ports} />
    </CanvasSeatContext.Provider>,
  );
  expect(brought).toHaveLength(0);
  fireEvent.click(view.getByRole("checkbox", { name: /Per plan/ }));
  expect(
    brought[0]?.contains(view.getByRole("button", { name: "Answer" })),
  ).toBe(true);
});
