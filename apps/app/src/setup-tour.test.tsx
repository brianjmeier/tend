import "../test-support/dom";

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
  answered,
  failed,
  fakeClient,
  type Frame,
  type Script,
} from "../../../packages/client/src/fake";
import {
  TendyId,
  type FoldersAsked,
} from "../../../packages/protocol/src/index";
import type { Data } from "../../../packages/view/src/index";
import { fixture } from "../../../packages/view/src/fake";
import {
  SAFETY_QUESTION,
  SKIPPED_WORDS,
} from "../../../packages/view/src/safety-setup";
import { manualClock } from "../../../packages/world/src/fake";
import { TimersContext } from "./kit/timers";
import { TOPICS } from "../../../toolkits/garden/topics";
import {
  SENSES_ASKED,
  SENSES_KEPT_OFF,
  SENSES_SKIPPED,
  SetupTour,
  SetupTourPlace,
} from "./setup-tour";

afterEach(cleanup);

const JUNIPER = TendyId.spelled("t-juniper");
const FERN = TendyId.spelled("t-fern");
const ME = "/Users/you";
const TREE: { readonly [at: string]: readonly string[] } = {
  [ME]: ["code"],
  [`${ME}/code`]: ["shelf", "tend"],
  [`${ME}/code/shelf`]: [],
  [`${ME}/code/tend`]: [],
};

const whole = fixture();
const home = whole.tendies.find((one) => one.id === JUNIPER)!;
const alone: Data = {
  ...whole,
  tendies: whole.tendies.filter((one) => one.id === JUNIPER),
};
const withFern: Data = {
  ...whole,
  tendies: whole.tendies.filter((one) => one.id === JUNIPER || one.id === FERN),
};

const folders = (input: FoldersAsked): Frame => {
  const at = input.at ?? ME;
  const held = TREE[at];
  return held === undefined
    ? failed(400, "invalid", `${at} is not there`)
    : answered({ at, folders: held, known: [] });
};
const done = (): Frame => answered({ kind: "done", done: { started: FERN } });
const refusing = (why: string) => (): Frame =>
  answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why } });

const tour = (script: Script = {}, asksSenses = false) => {
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "folders.list": folders,
      "tendies.start": done,
      "settings.write": done,
      "boards.propose": () => answered({ kind: "proposed", proposal: "p-1" }),
      "boards.keep": () => answered({ kind: "changed" }),
      ...script,
    },
  });
  let yours = 0;
  const asked: string[] = [];
  const clock = manualClock(0);
  const draw = (data: Data, talk: "open" | "closed" = "open") => (
    <TimersContext.Provider value={clock}>
      <SetupTourPlace>
        {talk === "open" ? (
          <SetupTour
            client={client}
            data={data}
            home={home}
            asksSenses={asksSenses}
            onYours={() => void yours++}
            onAsk={(words) => void asked.push(words)}
          />
        ) : null}
      </SetupTourPlace>
    </TimersContext.Provider>
  );
  const view = render(draw(alone));
  const inputs = (name: string) =>
    client.calls.filter((call) => call.name === name).map((call) => call.input);
  const says = () => view.getByRole("heading").textContent;
  const presses = () =>
    view.getAllByRole("button").map((button) => button.textContent);
  const press = async (name: string) =>
    act(async () => void fireEvent.click(view.getByRole("button", { name })));
  return {
    client,
    view,
    inputs,
    says,
    presses,
    press,
    yours: () => yours,
    asked: () => asked,
    show: (data: Data) => view.rerender(draw(data)),
    talk: (talk: "open" | "closed") => view.rerender(draw(alone, talk)),
  };
};

const takeTend = async (view: ReturnType<typeof tour>["view"]) => {
  const picker = await waitFor(() => view.getByRole("dialog"));
  fireEvent.change(within(picker).getByRole("searchbox"), {
    target: { value: `${ME}/code/` },
  });
  await waitFor(() => within(picker).getByRole("option", { name: "tend" }));
  fireEvent.click(within(picker).getByRole("option", { name: "tend" }));
  await waitFor(() =>
    within(picker).getByRole("button", { name: "Choose tend" }),
  );
  await act(
    async () =>
      void fireEvent.click(
        within(picker).getByRole("button", { name: "Choose tend" }),
      ),
  );
};

const toSafety = async (page: ReturnType<typeof tour>) => {
  await page.press("Nice garden!");
  await page.press("Nothing yet");
  await page.press("Got it");
};

test("the tour opens on Home as Tendy's own garden, and nothing is called before the person presses", () => {
  const page = tour();
  expect(page.says()).toBe("This is Home, my garden. Every Tendy has one.");
  expect(page.presses()).toEqual(["Nice garden!"]);
  expect([
    page.inputs("tendies.start"),
    page.inputs("settings.write"),
    page.inputs("folders.list"),
    page.yours(),
  ]).toEqual([[], [], [], 0]);
});

test("picking a project creates an idle Gardener with its own repository without sending a first message", async () => {
  const page = tour();
  await page.press("Nice garden!");
  expect(page.says()).toBe("A bit empty in here. What are you working on?");
  expect(page.presses()).toEqual(["Let me show you", "Nothing yet"]);
  await page.press("Let me show you");
  await takeTend(page.view);
  const [{ brief, ...asked }] = page.inputs("tendies.start") as [
    Record<string, unknown>,
  ];
  expect(asked).toEqual({
    role: "gardener",
    parent: JUNIPER,
    name: null,
    machine: home.machine,
    route: null,
    works: { kind: "garden" },
    once: null,
    reads: { kind: "tip" },
    tells: "nobody",
    reach: "all",
  });
  expect(brief).toBe("");
  expect(page.inputs("tendies.say")).toEqual([]);
  expect(page.presses()).toEqual(["Got it"]);
  page.show(withFern);
  expect(page.says()).toBe(
    "Ta-da, Fern! It lives in my garden. It has its own, too.",
  );
  expect(page.presses()).toEqual(["Hi, Fern!"]);
  expect([
    page.inputs("tendies.start").length,
    page.inputs("settings.write"),
  ]).toEqual([
    1,
    [{ tendy: FERN, id: "repository", path: [], value: `${ME}/code/tend` }],
  ]);
  expect(page.view.queryByRole("alert")).toBeNull();
});

test("a Tendy that started without its repository being kept is still shown, with why and where to choose it", async () => {
  const page = tour({
    "settings.write": refusing("tend is not a repository git can fetch"),
  });
  await page.press("Nice garden!");
  await page.press("Let me show you");
  await takeTend(page.view);
  page.show(withFern);
  expect(page.says()).toBe(
    "Ta-da, Fern! It lives in my garden. It has its own, too.",
  );
  expect(page.view.getByRole("alert").textContent).toBe(
    "Its repository was not kept: tend is not a repository git can fetch. Choose it on Fern's board.",
  );
  expect(page.presses()).toEqual(["Hi, Fern!"]);
});

test("a refused start says why and leaves the question open", async () => {
  const page = tour({
    "tendies.start": refusing("This machine does not hold tend"),
  });
  await page.press("Nice garden!");
  await page.press("Let me show you");
  await takeTend(page.view);
  expect(page.view.getByRole("alert").textContent).toContain(
    "This machine does not hold tend",
  );
  expect(page.says()).toBe("A bit empty in here. What are you working on?");
  expect(page.presses()).toEqual(["Let me show you", "Nothing yet"]);
  expect(page.inputs("settings.write")).toEqual([]);
});

test("leaving Home's talk and coming back finds the tour where it was left", async () => {
  const page = tour();
  await page.press("Nice garden!");
  await page.press("Nothing yet");
  page.talk("closed");
  expect(page.view.queryByRole("heading")).toBeNull();
  page.talk("open");
  expect(page.says()).toBe("No rush. New Tendy starts one whenever you like.");
});

test("a confirmed project missing from the sidebar does not block Safety or start a second Tendy", async () => {
  const page = tour();
  await page.press("Nice garden!");
  await page.press("Let me show you");
  await takeTend(page.view);
  page.show(withFern);
  page.show(alone);
  await page.press("Got it");
  expect(page.view.getByText(SAFETY_QUESTION)).toBeTruthy();
  expect(page.inputs("tendies.start")).toHaveLength(1);
});

test("Nothing yet starts nothing and says where a Tendy starts later", async () => {
  const page = tour();
  await page.press("Nice garden!");
  await page.press("Nothing yet");
  expect(page.says()).toBe("No rush. New Tendy starts one whenever you like.");
  expect([page.inputs("tendies.start"), page.inputs("folders.list")]).toEqual([
    [],
    [],
  ]);
});

test("the Safety answer is written for Home: yes keeps the reviewer, no turns the checks off and says what that means", async () => {
  for (const [name, value, said, reply] of [
    [
      "Yes, check them",
      "reviewing",
      "Checking my work? Fine. Nothing to hide.",
      "Good!",
    ],
    [
      "No, I trust you",
      "yolo",
      "No Safety. I like the trust!",
      "Don't break anything",
    ],
  ] as const) {
    const page = tour();
    await toSafety(page);
    expect(page.says()).toBe("Some commands break things. I'd never. Still.");
    expect(page.view.getByText(SAFETY_QUESTION)).toBeDefined();
    expect(page.presses()).toEqual(["Yes, check them", "No, I trust you"]);
    await page.press(name);
    expect(page.inputs("settings.write")).toEqual([
      {
        tendy: JUNIPER,
        id: "gate.safety",
        path: [],
        value,
        ...(value === "yolo" ? { firstRun: true } : {}),
      },
    ]);
    expect(page.says()).toBe(said);
    expect(page.view.queryByText(SKIPPED_WORDS) !== null).toBe(
      value === "yolo",
    );
    expect(page.presses()).toEqual([reply]);
    cleanup();
  }
});

test("a refused Safety write says why and asks again", async () => {
  const page = tour({
    "settings.write": refusing("Safety is fixed above Home"),
  });
  await toSafety(page);
  await page.press("No, I trust you");
  expect(page.view.getByRole("alert").textContent).toContain(
    "Safety is fixed above Home",
  );
  expect(page.presses()).toEqual(["Yes, check them", "No, I trust you"]);
});

const toList = async (page: ReturnType<typeof tour>) => {
  await toSafety(page);
  await page.press("Yes, check them");
  await page.press("Good!");
};

const BOARD = { kind: "tendy", tendy: JUNIPER };

test("after Safety, Tendy asks whether to keep the list of what the setup did not cover on his board, and nothing is added before the answer", async () => {
  const page = tour();
  await toList(page);
  expect(page.says()).toBe(
    "Setup's done! There's more to ask me. Keep the list on my board?",
  );
  expect(page.presses()).toEqual(["Yes, keep it", "No need"]);
  expect([
    page.inputs("boards.propose"),
    page.inputs("boards.keep"),
    page.yours(),
  ]).toEqual([[], [], 0]);
});

test("Yes adds the garden's topic list to Home's board and keeps it, and the talk points there with nothing left to press", async () => {
  const page = tour();
  await toList(page);
  await page.press("Yes, keep it");
  expect(page.inputs("boards.propose")).toEqual([
    {
      board: BOARD,
      edit: {
        kind: "add",
        region: {
          id: "topics",
          title: "Ask about Tend",
          component: "bound-list",
          source: { name: "garden.topics", params: {} },
        },
      },
    },
  ]);
  expect(page.inputs("boards.keep")).toEqual([
    { board: BOARD, proposal: "p-1" },
  ]);
  expect(page.says()).toBe(
    "Your turn! The list is on my board. Or tell me what to grow.",
  );
  expect(page.view.queryAllByRole("button")).toHaveLength(0);
  expect([page.yours(), page.asked()]).toEqual([1, []]);
});

test("a list the board refuses, when proposed or when kept, says why and asks again", async () => {
  const refusals = [
    {
      "boards.propose": () =>
        answered({ kind: "refused", reasons: ["Home's board is full."] }),
    },
    {
      "boards.keep": () =>
        answered({ kind: "refused", reasons: ["That change is gone."] }),
    },
  ] as const;
  for (const [at, script] of refusals.entries()) {
    const page = tour(script);
    await toList(page);
    await page.press("Yes, keep it");
    expect(page.view.getByRole("alert").textContent).toContain(
      at === 0 ? "Home's board is full." : "That change is gone.",
    );
    expect(page.presses()).toEqual(["Yes, keep it", "No need"]);
    expect(page.yours()).toBe(0);
    cleanup();
  }
});

test("No keeps nothing on the board and leaves the questions in the talk, each sent as the person's own words", async () => {
  const page = tour();
  await toList(page);
  await page.press("No need");
  expect([page.inputs("boards.propose"), page.inputs("boards.keep")]).toEqual([
    [],
    [],
  ]);
  expect(page.says()).toBe("Your turn! Ask me, or tell me what to grow.");
  expect(page.presses()).toEqual(TOPICS.map((topic) => topic.asks));
  expect([page.yours(), page.asked()]).toEqual([1, []]);
  await page.press("What's a board?");
  expect(page.asked()).toEqual(["What's a board?"]);
});

test("No need while the list is being kept changes nothing: the answer already given stands", async () => {
  const page = tour();
  await toSafety(page);
  await page.press("Yes, check them");
  await page.press("Good!");
  const release = page.client.holds();
  await page.press("Yes, keep it");
  await page.press("No need");
  const during = [page.says(), page.yours()];
  await act(async () => release());
  await waitFor(() =>
    expect(page.says()).toBe(
      "Your turn! The list is on my board. Or tell me what to grow.",
    ),
  );
  expect([during, page.yours(), page.inputs("boards.keep").length]).toEqual([
    ["Setup's done! There's more to ask me. Keep the list on my board?", 0],
    1,
    1,
  ]);
});

test("the list being kept is still being kept when Home's talk closes and opens again: a second Yes proposes nothing more", async () => {
  const page = tour();
  await toSafety(page);
  await page.press("Yes, check them");
  await page.press("Good!");
  const release = page.client.holds();
  await page.press("Yes, keep it");
  page.talk("closed");
  page.talk("open");
  await page.press("Yes, keep it");
  await act(async () => release());
  await waitFor(() =>
    expect(page.says()).toBe(
      "Your turn! The list is on my board. Or tell me what to grow.",
    ),
  );
  expect([
    page.inputs("boards.propose").length,
    page.inputs("boards.keep").length,
  ]).toEqual([1, 1]);
});

test("the second click of a double click answers nothing, so the next question is never answered unread", async () => {
  const page = tour();
  await toSafety(page);
  await act(
    async () =>
      void fireEvent.click(
        page.view.getByRole("button", { name: "Yes, check them" }),
        { detail: 2 },
      ),
  );
  expect([page.says(), page.inputs("settings.write")]).toEqual([
    "Some commands break things. I'd never. Still.",
    [],
  ]);
});

test("a start whose answer never came says a Tendy may have started, and where to look before trying again", async () => {
  const page = tour({
    "tendies.start": () => {
      throw new Error("the socket closed");
    },
  });
  await page.press("Nice garden!");
  await page.press("Let me show you");
  await takeTend(page.view);
  await waitFor(() =>
    expect(page.view.getByRole("alert").textContent).toBe(
      "the call failed before the daemon answered: the socket closed. A Tendy may still have started: check the sidebar before trying again.",
    ),
  );
});

test("no topic repeats what the setup covered", () => {
  expect(
    TOPICS.filter((topic) =>
      ["Tend", "Tendy", "garden", "program", "Safety"].includes(topic.word),
    ),
  ).toEqual([]);
});

const toSenses = async (page: ReturnType<typeof tour>) => {
  await toSafety(page);
  await page.press("Yes, check them");
  await page.press("Good!");
};

const allowing = (allowed: {
  readonly screen: boolean;
  readonly accessibility: boolean;
  readonly microphone: boolean;
  readonly speech: boolean;
}) => ({ "overlay.allow": () => answered(allowed) });

test("on the Mac, after Safety, Tendy asks before the Mac asks for the Microphone, Speech Recognition and Screen Recording, and asks nothing before the answer", async () => {
  const page = tour({}, true);
  await toSenses(page);
  expect(page.says()).toBe("I can see and hear, too. If macOS lets me.");
  expect(page.view.getByText(SENSES_ASKED)).toBeDefined();
  expect(page.presses()).toEqual(["Yes, ask macOS", "Not now"]);
  expect(page.inputs("overlay.allow")).toEqual([]);
});

test("yes asks the Mac once, turns nothing on, and says listening and watching wait for Settings; then the tour goes on to the list", async () => {
  const page = tour(
    allowing({
      screen: true,
      accessibility: true,
      microphone: true,
      speech: true,
    }),
    true,
  );
  await toSenses(page);
  await page.press("Yes, ask macOS");
  expect([
    page.inputs("overlay.allow"),
    page.inputs("settings.write"),
    page.inputs("settings.writeHere"),
  ]).toEqual([
    [{ senses: ["hearing", "seeing"] }],
    [{ tendy: JUNIPER, id: "gate.safety", path: [], value: "reviewing" }],
    [],
  ]);
  expect(page.says()).toBe("macOS said yes. I'm all eyes and ears.");
  expect(page.view.getByText(SENSES_KEPT_OFF)).toBeDefined();
  await page.press("Got it");
  expect(page.says()).toBe(
    "Setup's done! There's more to ask me. Keep the list on my board?",
  );
});

test("what macOS did not allow is named, with where to allow it", async () => {
  const page = tour(
    allowing({
      screen: false,
      accessibility: true,
      microphone: true,
      speech: false,
    }),
    true,
  );
  await toSenses(page);
  await page.press("Yes, ask macOS");
  expect(page.says()).toBe("macOS said no to some. That's fine.");
  expect(
    page.view.getByText(
      `Not allowed: Speech Recognition, Screen Recording. Allow Tend in System Settings under Privacy & Security. If Tend is already on under Screen Recording, remove it there and add it again. ${SENSES_KEPT_OFF}`,
    ),
  ).toBeDefined();
});

test("not now asks the Mac nothing and says when macOS will ask instead", async () => {
  const page = tour({}, true);
  await toSenses(page);
  await page.press("Not now");
  expect(page.inputs("overlay.allow")).toEqual([]);
  expect(page.says()).toBe("Eyes shut, ears off. Ask me any time.");
  expect(page.view.getByText(SENSES_SKIPPED)).toBeDefined();
  expect(page.presses()).toEqual(["Got it"]);
});

test("a refused ask says why and asks again", async () => {
  const page = tour(
    {
      "overlay.allow": () =>
        failed(
          400,
          "invalid",
          "Glancing at the screen and listening need Tend for macOS with its tend-computer helper.",
        ),
    },
    true,
  );
  await toSenses(page);
  await page.press("Yes, ask macOS");
  expect(page.view.getByRole("alert").textContent).toContain(
    "need Tend for macOS",
  );
  expect(page.presses()).toEqual(["Yes, ask macOS", "Not now"]);
});

test("away from the Mac the tour never asks for the senses: Safety leads straight to the list", async () => {
  const page = tour();
  await toSenses(page);
  expect(page.says()).toBe(
    "Setup's done! There's more to ask me. Keep the list on my board?",
  );
  expect(page.inputs("overlay.allow")).toEqual([]);
});
