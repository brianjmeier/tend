import {
  connectedProgram,
  providerReply,
  optionsFor,
} from "../../test-support/providers";
import "../../test-support/dom";
import type { OutsideSaying } from "../transcript/words-context";
import {
  SPROUT,
  sprout,
  TURNS_AT_ONCE,
} from "../../test-support/garden-app-harness";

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
  type Script,
} from "../../../../packages/client/src/fake";
import { PHONE_CALLS } from "../../../../packages/protocol/src/phone";
import { KIT_VERSION } from "../../../../packages/kit/src/index";
import {
  GARDEN_TEMPLATE,
  HOME_TEMPLATE,
  LEAD_TEMPLATE,
} from "../../../../toolkits/board/index";
import {
  answersOf,
  questionsOf,
  withQuestions,
  CallId,
  GARDENER,
  ModelId,
  choiceOnly,
  PAGE_CONTRACT,
  PageId,
  PROCEDURES,
  ProgramName,
  providerId,
  RegionId,
  TendyId,
  type Call,
  type PageBody,
  type PhonePage,
  type ProcedureName,
  type Question,
  type TendyHosting,
} from "../../../../packages/protocol/src/index";
import { garden } from "../../../../packages/tend/src/testing/index";
import { getTendy } from "../../../../packages/tend/src/ports";
import {
  calmMac,
  personsSettings,
  playMac,
  role,
} from "../../../../toolkits/computer/fixtures";
import computer from "../../../../toolkits/computer/index";
import type { Data } from "../../../../packages/view/src/index";
import {
  FIXTURE_NOW,
  fixture,
  fixtureBodies,
  planted,
  snoozedFixture,
} from "../../../../packages/view/src/fake";
import { manualClock, seqIds } from "../../../../packages/world/src/fake";
import { NO_ALERTS, QUIET_NOTIFIER, type Alerts } from "../asks/alerts";
import { revealInBrowser } from "../files/downloads";
import { GardenApp, HOME_OPENING } from "../garden-app";
import { NO_WINDOWS, openingOf, type Opening } from "../shell/tabs";
import { workspaceOf, workspaceText } from "../shell/layout";
import type { Screens } from "../screen/screen";
import { RESTING_APPEARANCE } from "../../test-support/appearance";
import { boxHeightPx, PHONE_LIGHT } from "../../test-support/drawn-style";
import { frame, openMenu } from "../../test-support/dom";
import { UNSAID } from "../../test-support/picker";
import {
  memorySends,
  pickingNothing,
  readFile,
} from "../../test-support/files";
import { uploadsKeeper } from "../../test-support/uploads";
import type { FilePorts } from "../composer/attachments";
import { keptGardensIn } from "../../test-support/settings-page";
import { heldScreens } from "../../test-support/screens";
import { fakeScroll, type FakeScroll } from "../../test-support/scroll";
import { relayReach } from "../kit/offered";
import * as layout from "../../test-support/drawn-style";
import { fakeVisibility } from "../../test-support/visibility";
import { phoneWordsFor } from "../../../../packages/view/src/phone-line";
import { memoryNotes } from "../../test-support/starts";
import { fakeStored } from "../stored/fake";
import { bubblesFolded } from "../../test-support/descriptions/ports";

afterEach(cleanup);

const MOSS = TendyId.spelled("t-moss");
const WREN = TendyId.spelled("t-tidal-wren");

const REFUSED_WORDS = "not one a phone may call";

const RELAY = relayReach({
  name: "iPhone",
  relay: "https://relay.test",
  words: phoneWordsFor("phone"),
  versions: { here: "0.0.1", computer: null, outdated: false },
  forget: async () => {},
});

const doorRefuses: Script = Object.fromEntries(
  (Object.keys(PROCEDURES) as ProcedureName[])
    .filter((name) => !PHONE_CALLS.has(name))
    .map((name) => [
      name,
      () => failed(403, "unauthorized", `${name} is ${REFUSED_WORDS}`),
    ]),
);

const crossedOf = (body: PageBody, revision: number): PhonePage =>
  body.kind === "scripted"
    ? { kind: "notCrossed", revision }
    : { kind: "crossed", revision, body };

const PROGRAM = ProgramName.spelled("claude-code");
const HOSTING: TendyHosting = {
  displayName: "Moss",
  alive: true,
  role: GARDENER,
  worktree: false,
  pinned: null,

  steps: [],
  facts: [],
  limit: null,
  usage: [],
  runsOn: null,
  programs: [{ name: PROGRAM, kind: "claude-code", shown: "Claude Code" }],
  can: { steer: true, compact: false },
  commands: [],
  widgets: [],
  continues: false,
};

const PHONE_SCRIPT: Script = {
  ...doorRefuses,
  "tendies.hosting": () => answered(HOSTING),
  "tendy.options": () => providerReply({ entries: [], banned: [] }),
  "models.recents": () => answered([]),
  "boards.phonePage": (input) => {
    const held = fixtureBodies().find(
      (one) => one.tendy === input.tendy && one.page === input.page,
    );
    return held === undefined
      ? failed(404, "unknown", `no page ${input.page}`)
      : answered(crossedOf(held.body, held.revision));
  },
  "tendies.transcript": () => answered({ rows: [], older: null, newer: null }),
  "tendies.say": () => answered({ kind: "sent" }),
  "asks.answer": (input) =>
    answered({
      ask: input.ask,
      by: "person",
      at: "2026-11-11T11:00:00.000Z",
      replies: input.replies,
    }),
};

const outsideOf = (client: FakeClient): readonly string[] =>
  client.calls
    .map((call) => call.name)
    .filter((name) => !PHONE_CALLS.has(name));

type OnPhone = {
  readonly data: Data;
  readonly opening: Opening;
  readonly screens: Screens;
  readonly script: Script;
  readonly scroll: () => FakeScroll;
  readonly open: OutsideSaying["open"];
  readonly files: FilePorts;
  readonly alerts: Alerts;
};

const ON_A_PHONE: OnPhone = {
  data: fixture(),
  opening: HOME_OPENING,
  screens: heldScreens("phone", "one"),
  script: PHONE_SCRIPT,
  scroll: fakeScroll,
  open: () => {},
  files: pickingNothing,
  alerts: NO_ALERTS,
};

const mountedOnPhone = (data: Data) => mountedAs({ ...ON_A_PHONE, data });

const ON_AN_IPAD: OnPhone = {
  ...ON_A_PHONE,
  screens: heldScreens("tablet", "one"),
};

const mountedOnIpad = (data: Data) => mountedAs({ ...ON_AN_IPAD, data });

const mountedAs = ({
  data,
  opening,
  screens,
  script,
  scroll,
  open,
  files,
  alerts,
}: OnPhone) => {
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [data],
    script,
  });
  render(
    <GardenApp
      practice={null}
      stashes={bubblesFolded}
      stored={fakeStored()}
      starts={memoryNotes().notes}
      client={client}
      clock={manualClock(FIXTURE_NOW)}
      every={() => () => {}}
      opening={opening}
      viewer={{ timeZone: "UTC", locale: "en-US" }}
      outside={{
        open,
        copy: async () => {},
        file: async () => ({ kind: "opened" }),
      }}
      leaves={{ random: () => 0, still: () => false }}
      turn={TURNS_AT_ONCE}
      appearance={RESTING_APPEARANCE}
      ids={seqIds()}
      scroll={scroll()}
      visibility={fakeVisibility()}
      files={files}
      reveal={revealInBrowser}
      alerts={alerts}
      updates={null}
      overlay={null}
      screens={screens}
      reach={RELAY}
      platform="other"
    />,
  );
  return client;
};

const body = () => within(document.body);

const templated = (data: Data): Data => ({
  ...data,
  tendies: data.tendies.map((one) =>
    one.id === MOSS ? { ...one, role: GARDENER } : one,
  ),
  descriptions: data.tendies.map((one) => ({
    tendy: one.id,
    kit: KIT_VERSION,
    text:
      one.parent === null
        ? HOME_TEMPLATE
        : one.id === MOSS
          ? LEAD_TEMPLATE
          : GARDEN_TEMPLATE,
  })),
});
const appCard = async (): Promise<Call> => {
  const g = garden({
    toolkits: [computer, personsSettings("", "not listed")],
    roles: [role("driver", ["computer"])],
  });
  const mac = playMac(
    g.world.processes,
    "/opt/tend",
    { screen: true, accessibility: true },
    calmMac,
  );
  mac.app("Notes", { name: "Google Chrome", developer: "Google LLC" });
  const { caller } = g.wear("driver");
  if (caller.kind !== "tendy") throw new Error("no Tendy calls here");
  const [home, moss] = [g.home, caller.who.tendy].map((one) =>
    getTendy(g.roster.roster(), one)!,
  );
  g.roster.put({ ...home!, machine: "local" as never });
  g.roster.put({ ...moss!, name: "Moss", machine: "devbox" as never });
  await g.tendOf(moss!.id).call("computer.look", { window: 7 });
  return g.record().asks[0]!;
};

const gardenLine = (id: TendyId): HTMLElement | null =>
  document.querySelector(
    `[data-shell-side] [role="treeitem"][data-garden="${id}"]`,
  );
const settled = () => act(async () => frame());
const boardShown = async (): Promise<HTMLElement> => {
  const line = await waitFor(() => {
    const found = document.querySelector<HTMLElement>("[data-board-line]");
    if (found === null) throw new Error("no page is open yet");
    return found;
  });
  fireEvent.click(line);
  await settled();
  return document.querySelector<HTMLElement>("[data-board-sheet]")!;
};
const tendiesShown = async () => {
  fireEvent.click(
    await waitFor(() => body().getByRole("radio", { name: /^Tendies/ })),
  );
  await waitFor(() =>
    expect(document.querySelector("[data-plots]")).not.toBeNull(),
  );
};

describe("the garden through the phone's door", () => {
  test("Tend in the phone bar opens the first waiting question in its sheet, over the page, with the conversation closed, and the same press inside the card goes on round the gardens to what waits next, closing the card for a Tendy that waits without a question", async () => {
    mountedOnPhone(templated(fixture()));
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    const bar = document.querySelector<HTMLElement>("[data-shell-top]")!;
    fireEvent.click(
      within(bar).getByRole("button", {
        name: "Tend: go to what waits on you",
      }),
    );
    await settled();
    const answering = () =>
      document
        .querySelector("[data-question-sheet] [data-answering]")
        ?.getAttribute("data-answering") ?? null;
    const first = answering();
    expect([
      first !== null,
      body().getByRole("tabpanel", { name: "Home", hidden: true }) !== null,
      document.querySelector("[data-bubble]"),
    ]).toEqual([true, true, null]);
    const goesOn = async () => {
      fireEvent.click(
        within(body().getByRole("dialog")).getByRole("button", {
          name: "Tend: go to what waits on you",
        }),
      );
      await settled();
    };
    await goesOn();
    const second = answering();
    await goesOn();
    expect([
      first,
      second,
      document.querySelector("[data-question-sheet]"),
      body().getByRole("tabpanel", { name: "Thistle" }) !== null,
    ]).toEqual(["ask-cap", "ask-gate", null, true]);
  });

  test("the card that asks to allow an app is shown whole: the app, who made it, the garden, and what each answer covers, with no words of the person's own", async () => {
    const data = templated(fixture());
    const card = await appCard();
    const { context } = card;
    const [{ question, options }] = questionsOf(card) as [Question];
    expect(question).toBe(
      'Let Tendies in "Moss" on devbox see and use "Google Chrome"?',
    );
    mountedOnPhone({
      ...data,
      asks: data.asks.map((one) =>
        one.id === "ask-cap" ? { ...card, id: one.id, from: one.from } : one,
      ),
    });
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    fireEvent.click(
      within(
        document.querySelector<HTMLElement>("[data-shell-top]")!,
      ).getByRole("button", { name: "Tend: go to what waits on you" }),
    );
    await settled();
    const sheet = within(body().getByRole("dialog"));
    for (const words of [
      context,
      question,
      ...options.flatMap(({ label, consequence }) => [label, consequence]),
    ]) {
      const shown = sheet.getByText(words);
      expect(
        shown.closest("[class*=truncate], [class*=line-clamp]"),
      ).toBeNull();
    }
    for (const name of ["My own answer", "Add a note"])
      expect(sheet.queryByRole("button", { name })).toBeNull();
  });

  test("when the next thing waiting is another question, Tend inside the card swaps the card to it and keeps the first question's draft", async () => {
    mountedOnPhone({ ...templated(fixture()), waiting: [] });
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    const bar = document.querySelector<HTMLElement>("[data-shell-top]")!;
    const tend = (inside: HTMLElement) =>
      fireEvent.click(
        within(inside).getByRole("button", {
          name: "Tend: go to what waits on you",
        }),
      );
    const answering = () =>
      document
        .querySelector("[data-question-sheet] [data-answering]")
        ?.getAttribute("data-answering") ?? null;
    tend(bar);
    await settled();
    const first = answering();
    fireEvent.click(
      within(body().getByRole("dialog")).getByRole("radio", {
        name: "Per plan",
      }),
    );
    tend(body().getByRole("dialog"));
    await settled();
    const second = answering();
    tend(body().getByRole("dialog"));
    await settled();
    expect([
      first,
      second,
      answering(),
      within(body().getByRole("dialog"))
        .getByRole("radio", { name: "Per plan" })
        .getAttribute("aria-checked"),
    ]).toEqual(["ask-cap", "ask-gate", "ask-cap", "true"]);
  });

  test("a draft on the answer card stays through the board's next update and through closing the card", async () => {
    const data = { ...templated(fixture()), waiting: [] };
    const client = mountedOnPhone(data);
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    const wren = TendyId.spelled("t-tidal-wren");
    fireEvent.click(gardenLine(wren)!);
    await settled();
    for (const _ of ["the next Tendy's", "round to this one's"]) {
      fireEvent.keyDown(document.activeElement!, { key: "t" });
      await settled();
    }
    const picked = () =>
      within(body().getByRole("dialog"))
        .getByRole("radio", { name: "Per plan" })
        .getAttribute("aria-checked");
    fireEvent.click(
      within(body().getByRole("dialog")).getByRole("radio", {
        name: "Per plan",
      }),
    );
    const at = picked();
    await act(async () => client.show({ ...data }));
    await settled();
    const updated = picked();
    fireEvent.click(
      within(body().getByRole("dialog")).getByRole("button", { name: "Close" }),
    );
    await settled();
    fireEvent.click(document.querySelector<HTMLElement>("[data-ask-line]")!);
    await settled();
    expect([at, updated, picked()]).toEqual(["true", "true", "true"]);
  });

  test("Skip on the card goes to the same Tendy's next question, then to the next Tendy's, keeps the draft, and with nothing else waiting says so and stays", async () => {
    const data = fixture();
    const [cap] = data.asks;
    const second = { ...cap!, id: CallId.spelled("ask-second"), key: "second" };
    const shown = (asks: Data["asks"]) =>
      mountedOnPhone({ ...templated(data), waiting: [], asks });
    const answering = () =>
      document
        .querySelector("[data-question-sheet] [data-answering]")
        ?.getAttribute("data-answering") ?? null;
    const skip = async () => {
      fireEvent.click(
        within(body().getByRole("dialog")).getByRole("button", {
          name: "Skip for now",
        }),
      );
      await settled();
    };
    const opened = async () => {
      await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
      fireEvent.keyDown(document.body, { key: "t" });
      await settled();
    };
    const client = shown([...data.asks, second]);
    await opened();
    fireEvent.click(
      within(body().getByRole("dialog")).getByRole("radio", {
        name: "Per plan",
      }),
    );
    const went = [answering()];
    await skip();
    went.push(answering());
    fireEvent.keyDown(document.activeElement!, { key: "s" });
    await settled();
    went.push(answering());
    await skip();
    expect([
      went,
      answering(),
      within(body().getByRole("dialog"))
        .getByRole("radio", { name: "Per plan" })
        .getAttribute("aria-checked"),
      client.calls.filter((call) => call.name.startsWith("asks.")).length,
    ]).toEqual([["ask-cap", "ask-second", "ask-gate"], "ask-cap", "true", 0]);
    cleanup();
    shown([cap!]);
    await opened();
    await skip();
    expect([
      answering(),
      body().queryByText("Nothing else needs you.") !== null,
    ]).toEqual(["ask-cap", true]);
  });

  test("with a keyboard, T opens the card on the question, Enter goes to its options, T goes on to the next question, and the two in turn pick and send nothing", async () => {
    const client = mountedOnPhone({
      ...templated(fixture()),
      waiting: [],
    });
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    const pressed = async (key: string): Promise<void> => {
      const on = document.activeElement as HTMLElement;
      const left = fireEvent.keyDown(on, { key });
      if (left && key === "Enter" && on.tagName === "BUTTON")
        fireEvent.click(on);
      await settled();
    };
    const landed: (string | null)[] = [];
    for (let round = 0; round < 3; round += 1) {
      await pressed("t");
      const on = document.activeElement!;
      landed.push(on.getAttribute("data-answering"));
      await pressed("Enter");
      landed.push(document.activeElement!.getAttribute("data-option"));
    }
    expect([
      landed,
      document.querySelectorAll('[data-answering] [aria-checked="true"]')
        .length,
      client.calls.filter((call) => call.name.startsWith("asks.")).length,
    ]).toEqual([["ask-cap", "A", "ask-gate", "A", "ask-cap", "A"], 0, 0]);
  });

  test.each(["Close", "Escape", "Back"])(
    "%s dismisses an agent's sheet immediately and tells its garden once",
    async (how) => {
      const text =
        'root = Stack("stack", [Sheet("Choose a garden", @Do("Close the garden picker."), [Press("Meadow", "check", @Do("Open Meadow."))])])';
      const client = mountedAs({
        ...ON_A_PHONE,
        data: {
          ...fixture(),
          descriptions: [{ tendy: MOSS, text, kit: KIT_VERSION }],
        },
        script: {
          ...PHONE_SCRIPT,
          "gardens.press": () =>
            answered({ kind: "done", done: { sent: true } }),
        },
      });
      await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
      fireEvent.click(gardenLine(MOSS)!);
      await boardShown();
      const picker = await body().findByRole("dialog", {
        name: "Choose a garden",
      });
      expect(picker.querySelector("[data-sheet-handle]")).not.toBeNull();
      if (how === "Back")
        await act(async () =>
          window.dispatchEvent(new window.Event("popstate")),
        );
      else if (how === "Escape") fireEvent.keyDown(picker, { key: "Escape" });
      else
        fireEvent.click(within(picker).getByRole("button", { name: "Close" }));
      await settled();
      expect(picker.isConnected).toBe(false);
      expect(
        client.calls
          .filter((call) => call.name === "gardens.press")
          .map((call) => call.input),
      ).toEqual([
        {
          tendy: MOSS,
          word: "Close",
          what: "Close the garden picker.",
          done: { kind: "pressed" },
        },
      ]);
    },
  );

  test("the model picker opens as a sheet above the conversation, and Close or system Back dismisses just that sheet", async () => {
    const client = mountedOnPhone(fixture());
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    const talk = await opened(MOSS, "Moss");
    const trigger = within(talk).getByRole("button", {
      name: /^Choose the program and model/,
    });
    const picker = () =>
      body().queryByRole("dialog", { name: "What Moss runs on" });
    fireEvent.click(trigger);
    await settled();
    const sheet = picker()!;
    expect(sheet.getAttribute("aria-modal")).toBe("true");
    expect(
      within(sheet).getByRole("heading", { name: "What Moss runs on" }),
    ).toBeDefined();
    expect(sheet.closest("[data-sheet-viewport]")).not.toBeNull();
    expect(document.activeElement).not.toBe(
      within(sheet).queryByRole("searchbox"),
    );
    fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(picker()).toBeNull());
    expect(document.activeElement).toBe(trigger);
    fireEvent.click(trigger);
    await settled();
    await act(async () => window.dispatchEvent(new window.Event("popstate")));
    await waitFor(() => expect(picker()).toBeNull());
    expect(talk.isConnected).toBe(true);
    expect(
      client.calls.some(
        (call) => call.name === "tendies.pin" || call.name === "tendies.unpin",
      ),
    ).toBe(false);
  });

  test("the paired phone changes the program and model and can return to the garden default without opening settings", async () => {
    let hosting = HOSTING;
    let personal:
      import("../../../../packages/protocol/src/index").ProviderChoice | null =
      null;
    const model = {
      ...UNSAID,
      id: ModelId.spelled("orchid-1.1"),
      name: "Orchid",
      preferred: true,
      efforts: [],
      defaultEffort: null,
    };
    const client = mountedAs({
      ...ON_A_PHONE,
      script: {
        ...PHONE_SCRIPT,
        "tendies.hosting": () => answered(hosting),
        "tendy.options": () => {
          const catalog = {
            entries: [
              {
                ...HOSTING.programs[0]!,
                on: true,
                accounts: [],
                models: {
                  listed: { models: [model], at: "2026-11-18T09:00:00.000Z" },
                  failed: null,
                },
              },
            ],
          };
          const options = optionsFor(catalog);
          return providerReply(catalog, {
            providers: { ...options.providers, personal },
          });
        },
        "tendy.pick": ({ change }) => {
          personal = change.kind === "choice" ? choiceOnly(change) : null;
          hosting = personal
            ? {
                ...HOSTING,
                runsOn: {
                  ...HOSTING.runsOn!,
                  program: HOSTING.programs[0]!.name,
                  credential: { kind: "own" },
                  model: model.id,
                  modelShown: model.name,
                  effort: null,
                },
              }
            : HOSTING;
          return answered({ kind: "done", done: { changed: true } });
        },
      },
    });
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    const talk = await opened(MOSS, "Moss");
    const picker = async () => {
      fireEvent.click(
        within(talk).getByRole("button", {
          name: /^Choose the program and model/,
        }),
      );
      return within(
        await body().findByRole("dialog", { name: "What Moss runs on" }),
      );
    };
    const open = await picker();
    expect(
      open.queryByRole("button", { name: "Open the garden's settings" }),
    ).toBeNull();
    fireEvent.click(await open.findByRole("button", { name: /Orchid/ }));
    await settled();
    expect(talk.querySelector("[data-route-model]")?.textContent).toBe(
      "Orchid",
    );
    fireEvent.click(open.getByRole("button", { name: "Close" }));
    await settled();
    const again = await picker();
    fireEvent.click(await again.findByRole("button", { name: /Use default/ }));
    await settled();
    expect(
      client.calls.filter((c) => c.name === "tendy.pick").map((c) => c.input),
    ).toEqual([
      {
        tendy: MOSS,
        change: {
          kind: "choice",
          ...{
            routes: [
              {
                model: model.id,
                effort: null,
                family: false,
                nearest: false,
                provider: providerId("local", {
                  account: {
                    program: HOSTING.programs[0]!.name,
                    credential: { kind: "own" },
                  },
                  instance: null,
                }),
              },
            ],
          },
        },
      },
      { tendy: MOSS, change: { kind: "inherit" } },
    ]);
    expect(outsideOf(client)).toEqual([]);
  });

  test("a custom OpenUI card sends its own action from the phone to the garden that drew it", async () => {
    const text =
      'root = Stack("stack", [Conversation("Talk", [weather])])\nweather = Card([Title("Weather"), Text("Cloudy"), Press("Update forecast", "retry", @Do("Update the forecast."))])';
    const client = mountedAs({
      ...ON_A_PHONE,
      data: {
        ...fixture(),
        descriptions: [{ tendy: MOSS, text, kit: KIT_VERSION }],
      },
      script: {
        ...PHONE_SCRIPT,
        "gardens.press": () => answered({ kind: "done", done: { sent: true } }),
      },
    });
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    fireEvent.click(gardenLine(MOSS)!);
    await boardShown();
    const refresh = await body().findByRole("button", {
      name: "Update forecast",
    });
    expect(refresh.closest("[data-kit-card]")?.textContent).toContain("Cloudy");
    fireEvent.click(refresh);
    await settled();
    expect(
      client.calls
        .filter((one) => one.name === "gardens.press")
        .map((one) => one.input),
    ).toEqual([
      {
        tendy: MOSS,
        word: "Update forecast",
        what: "Update the forecast.",
        done: { kind: "pressed" },
      },
    ]);
    expect(outsideOf(client)).toEqual([]);
  });

  test("the phone may not rename, so a garden's head offers no Rename there, and R opens nothing", async () => {
    mountedAs({
      ...ON_A_PHONE,
      data: templated(fixture()),
      opening: openingOf([{ kind: "tendy", tendy: MOSS }], {
        kind: "tendy",
        tendy: MOSS,
      }),
    });
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    fireEvent.click(gardenLine(MOSS)!);
    const board = await boardShown();
    const head = board.querySelector<HTMLElement>("header")!;
    await act(async () => void fireEvent.keyDown(board, { key: "r" }));
    expect([
      within(head).queryByRole("button", { name: "Rename" }) === null,
      body().queryByRole("textbox", { name: "Tendy name" }) === null,
    ]).toEqual([true, true]);
  });

  test("a press on the board that is refused says so over the board, not behind it", async () => {
    const SHIP =
      'root = Stack("stack", [Press("Ship it", "check", @Do("Ship the kitchen now."))])';
    mountedAs({
      ...ON_A_PHONE,
      data: {
        ...fixture(),
        descriptions: [{ tendy: MOSS, text: SHIP, kit: KIT_VERSION }],
      },
      script: {
        ...PHONE_SCRIPT,
        "gardens.press": () =>
          answered({
            kind: "refused",
            refusal: {
              kind: { kind: "denied" },
              why: "That press is not here any more.",
            },
          }),
      },
    });
    await settled();
    await act(
      async () =>
        void fireEvent.click(
          document.querySelector<HTMLElement>(
            '[data-shell-side] [role="treeitem"][data-garden="t-moss"]',
          )!,
        ),
    );
    const board = await boardShown();
    await act(
      async () =>
        void fireEvent.click(
          [...board.querySelectorAll<HTMLElement>("button")].find(
            (one) => one.textContent === "Ship it",
          )!,
        ),
    );
    await settled();
    expect(board.querySelector("[data-board-refusal]")?.textContent).toContain(
      "That press is not here any more.",
    );
  });

  test("the frame on the phone offers only what the phone may do: no Open terminal, Change, a garden's settings, Split right, Open in its own window, Stop or the theme, while New Tendy, the talk field and Settings stay, and the kit is reached through Jump", async () => {
    mountedOnPhone({ ...fixture(), descriptions: [] });
    await waitFor(() =>
      expect(document.querySelector("[data-shell]")).not.toBeNull(),
    );
    await settled();
    const pressed = (name: RegExp) =>
      body().queryAllByRole("button", { name }).length > 0;
    expect(
      [
        /^Open terminal/,
        /^Change$/,
        /^Use the default/,
        /'s settings$/,
        /^Split right/,
        /^Open in its own window/,
        /^Stop/,
        /^Light/,
        /^Dark/,
      ]
        .filter(pressed)
        .map(String),
    ).toEqual([]);
    expect(
      [/^New Tendy/, /^Message /, /^Settings/].filter(pressed).map(String),
    ).toEqual(["/^New Tendy/", "/^Message /", "/^Settings/"]);
    await act(async () => {
      fireEvent.keyDown(document.body, { key: "k", metaKey: true });
      await frame();
    });
    const palette = within(body().getByRole("navigation", { name: "Gardens" }));
    expect(
      ["Split right", "Open in its own window"].filter((action) => {
        fireEvent.change(palette.getByRole("combobox"), {
          target: { value: action },
        });
        return palette
          .queryAllByRole("option")
          .some((option) => option.textContent?.startsWith(action));
      }),
    ).toEqual([]);
    await act(
      async () =>
        void fireEvent.change(palette.getByRole("combobox"), {
          target: { value: "kit" },
        }),
    );
    expect(
      palette
        .queryAllByRole("option")
        .filter((option) => option.textContent?.startsWith("The kit")).length,
    ).toBe(1);
  });

  test("on the phone New Tendy is a plus glyph beside Find over the list and is in Jump too; it opens the start sheet, steps aside while the sheet shows, and Start sends one tendies.start the phone may call and opens the new Tendy", async () => {
    const client = mountedAs({
      ...ON_A_PHONE,
      script: {
        ...PHONE_SCRIPT,
        "tendy.options": () =>
          providerReply({ entries: [connectedProgram], banned: [] }),
        "tendies.start": () =>
          answered({ kind: "done", done: { started: SPROUT } }),
      },
    });
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    await settled();
    await act(async () => {
      fireEvent.keyDown(document.body, { key: "k", metaKey: true });
      await frame();
    });
    const palette = within(body().getByRole("navigation", { name: "Gardens" }));
    fireEvent.change(palette.getByRole("combobox"), {
      target: { value: "New Tendy" },
    });
    const found = palette
      .queryAllByRole("option")
      .some((option) => option.textContent?.startsWith("New Tendy"));
    await act(async () => {
      fireEvent.keyDown(document.body, { key: "Escape" });
      await frame();
    });
    const head = () =>
      document.querySelector<HTMLElement>("[data-side-folded]")!;
    const press = within(head()).getByRole("button", { name: "New Tendy" });
    const glyph = press.querySelector("svg")?.dataset.glyph;
    await act(async () => {
      fireEvent.click(press);
      await frame();
    });
    const sheet = within(
      await body().findByRole("region", { name: "New Tendy in Home" }),
    );
    const asideWhileShown = within(head()).queryAllByRole("button", {
      name: /New Tendy/,
    }).length;
    await sheet.findByRole("button", {
      name: "Runs on: Use default",
    });
    fireEvent.input(sheet.getByRole("textbox", { name: "What it is for" }), {
      target: { value: "Sort the jam jars" },
    });
    await act(async () => {
      fireEvent.click(sheet.getByRole("button", { name: /^Start/ }));
      await frame();
    });
    act(() => client.show(planted(fixture(), [sprout])));
    await settled();
    expect([
      glyph,
      asideWhileShown,
      found,
      client.calls
        .filter((call) => call.name === "tendies.start")
        .map((call) => (call.input as { readonly brief: string }).brief),
      [...new Set(outsideOf(client))],
      document.body.textContent?.includes(REFUSED_WORDS),
      body().queryByRole("region", { name: "New Tendy in Home" }),
    ]).toEqual(["plus", 0, true, ["Sort the jam jars"], [], false, null]);
  });

  test("on the phone the return key in the start sheet's brief starts a new line and says so, and only the Start press starts", async () => {
    const client = mountedAs({
      ...ON_A_PHONE,
      script: {
        ...PHONE_SCRIPT,
        "tendy.options": () =>
          providerReply({ entries: [connectedProgram], banned: [] }),
        "tendies.start": () =>
          answered({ kind: "done", done: { started: SPROUT } }),
      },
    });
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    await settled();
    const head = () =>
      document.querySelector<HTMLElement>("[data-side-folded]")!;
    await act(async () => {
      fireEvent.click(
        within(head()).getByRole("button", { name: "New Tendy" }),
      );
      await frame();
    });
    const sheet = within(
      await body().findByRole("region", { name: "New Tendy in Home" }),
    );
    await sheet.findByRole("button", {
      name: "Runs on: Use default",
    });
    const brief = sheet.getByRole("textbox", { name: "What it is for" });
    fireEvent.input(brief, { target: { value: "Sort the jam jars" } });
    const kept = fireEvent.keyDown(brief, { key: "Enter" });
    const starts = () =>
      client.calls.filter((call) => call.name === "tendies.start").length;
    const byKey = starts();
    await act(async () => {
      fireEvent.click(sheet.getByRole("button", { name: /^Start/ }));
      await frame();
    });
    expect([brief.getAttribute("enterkeyhint"), kept, byKey, starts()]).toEqual(
      ["enter", true, 0, 1],
    );
  });

  test("on the phone a start the computer refuses keeps the sheet with its reason, and once the sheet steps aside New Tendy is a resume press that says the start failed", async () => {
    mountedAs({
      ...ON_A_PHONE,
      script: {
        ...PHONE_SCRIPT,
        "tendy.options": () =>
          providerReply({ entries: [connectedProgram], banned: [] }),
        "tendies.start": () =>
          answered({
            kind: "refused",
            refusal: { kind: { kind: "invalid" }, why: "Check the folder." },
          }),
      },
    });
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    await settled();
    const head = () =>
      document.querySelector<HTMLElement>("[data-side-folded]")!;
    await act(async () => {
      fireEvent.click(
        within(head()).getByRole("button", { name: "New Tendy" }),
      );
      await frame();
    });
    const sheet = within(
      await body().findByRole("region", { name: "New Tendy in Home" }),
    );
    await sheet.findByRole("button", {
      name: "Runs on: Use default",
    });
    fireEvent.input(sheet.getByRole("textbox", { name: "What it is for" }), {
      target: { value: "Sort the jam jars" },
    });
    await act(async () => {
      fireEvent.click(sheet.getByRole("button", { name: /^Start/ }));
      await frame();
    });
    await settled();
    const shownAfter =
      within(
        body().getByRole("region", { name: "New Tendy in Home" }),
      ).queryByText("Check the folder.", { exact: false }) !== null;
    await act(async () => {
      fireEvent.click(
        within(
          body().getByRole("region", { name: "New Tendy in Home" }),
        ).getByRole("button", { name: /Back/ }),
      );
      await frame();
    });
    await settled();
    expect([
      shownAfter,
      within(head())
        .queryAllByRole("button", { name: /^Resume/ })
        .map((press) => [
          press.getAttribute("aria-label"),
          press
            .querySelector("[data-glyph-mark]")
            ?.className.includes("bg-red"),
        ]),
    ]).toEqual([true, [["Resume New Tendy: Start failed", true]]]);
  });

  test("on the phone the start sheet calls the computer the computer, in its Machine field, in why Start waits and in the picker's line when no program is on there", async () => {
    mountedAs({
      ...ON_A_PHONE,
      script: {
        ...PHONE_SCRIPT,
        "tendy.options": () => providerReply({ entries: [], banned: [] }),
      },
    });
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    await settled();
    const head = () =>
      document.querySelector<HTMLElement>("[data-side-folded]")!;
    await act(async () => {
      fireEvent.click(
        within(head()).getByRole("button", { name: "New Tendy" }),
      );
      await frame();
    });
    const region = await body().findByRole("region", {
      name: "New Tendy in Home",
    });
    const runsOn = await within(region).findByRole("button", {
      name: /^Runs on:/,
    });
    const machineLine = region.textContent ?? "";
    await act(async () => {
      fireEvent.click(runsOn);
      await frame();
    });
    const said = document.body.textContent ?? "";
    expect([
      machineLine.includes("The computer"),
      machineLine.includes("This machine"),
      said.includes("Start waits: no program is on for the computer."),
      said.includes("Connect a provider in Settings to see its models."),
      said.includes("this machine"),
    ]).toEqual([true, false, true, true, false]);
  });

  test("asks for nothing a phone may not call while the list, a Tendy's page, the composer, an ask, the palette and settings are walked, and draws no refusal", async () => {
    const client = mountedOnPhone(fixture());
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    await settled();

    fireEvent.click(gardenLine(WREN)!);
    await settled();
    fireEvent.click(document.querySelector<HTMLElement>("[data-ask-line]")!);
    await settled();
    const sheet = within(body().getByRole("dialog"));
    fireEvent.click(sheet.getByRole("radio", { name: /^Per plan/ }));
    fireEvent.click(sheet.getByRole("button", { name: "Answer Linden" }));
    await settled();
    fireEvent.click(sheet.getByRole("button", { name: "Close" }));
    await settled();

    const talk = await opened(MOSS, "Moss");
    expect([
      [...talk.querySelectorAll("[data-box-row] button")].map((one) =>
        one.getAttribute("aria-label"),
      ),
      talk.querySelector("[data-route-press]")?.tagName,
    ]).toEqual([["Attach a file", "Stop Moss", "Send"], "BUTTON"]);
    const box = within(talk).getByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "carry on with the limits" } });
    await act(async () => {
      fireEvent.click(within(talk).getByRole("button", { name: "Send" }));
      await frame();
    });
    await boardShown();
    fireEvent.click(body().getByRole("button", { name: "Close board" }));
    await settled();
    fireEvent.click(body().getByRole("button", { name: "Conversations" }));
    await settled();

    await act(async () => {
      fireEvent.keyDown(document.body, { key: "k", metaKey: true });
      await frame();
    });
    const palette = within(body().getByRole("navigation", { name: "Gardens" }));
    expect(
      ["Archive", "Health"].filter((action) => {
        fireEvent.change(palette.getByRole("combobox"), {
          target: { value: action },
        });
        return palette
          .queryAllByRole("option")
          .some((option) => option.textContent?.startsWith(action));
      }),
    ).toEqual([]);
    await act(async () => {
      fireEvent.keyDown(document.body, { key: "Escape" });
      await frame();
    });

    fireEvent.click(
      within(
        document.querySelector<HTMLElement>("[data-shell-side]")!,
      ).getByRole("button", { name: "Settings" }),
    );
    await settled();
    await settled();
    expect(
      within(body().getByRole("navigation", { name: "Settings sections" }))
        .getAllByRole("button")
        .map((one) => one.textContent),
    ).toEqual(["This phone", "Safety and permissions"]);

    expect(
      client.calls.filter((call) => call.name === "tendies.say").length,
    ).toBe(1);
    expect(
      client.calls.filter((call) => call.name === "asks.answer").length,
    ).toBe(1);
    expect([...new Set(outsideOf(client))]).toEqual([]);
    expect(document.body.textContent?.includes(REFUSED_WORDS)).toBe(false);
  });

  test("opening the Safety chat sheet gives the composer focus and Escape restores its opener", async () => {
    mountedOnPhone(keptGardensIn(fixture()));
    const side = await waitFor(() =>
      within(
        document.querySelector<HTMLElement>("[data-shell-side]")!,
      ).getByRole("button", { name: "Settings" }),
    );
    fireEvent.click(side);
    const sections = await body().findByRole("navigation", {
      name: "Settings sections",
    });
    fireEvent.click(
      within(sections).getByRole("button", { name: "Safety and permissions" }),
    );
    const talk = () =>
      body().getByRole("button", {
        name: "Say something to Safety and permissions",
      });
    fireEvent.click(await waitFor(talk));
    const sheet = await body().findByRole("dialog", {
      name: "Talking to Safety and permissions",
    });
    const field = await within(sheet).findByRole("textbox", {
      name: "Message",
    });
    await settled();
    expect(document.activeElement === field).toBe(true);
    fireEvent.keyDown(field, { key: "Escape" });
    await waitFor(() => expect(document.activeElement === talk()).toBe(true));
  });

  test("the top bar never grows: over a keeper's chat it says a name and how it is, and leaves out where its work stands, however long that is", async () => {
    const long =
      "Reading every rule the toolkits brought, one by one, and asking about each that could stop work on more than one machine.";
    const kept = keptGardensIn(fixture());
    const data: Data = {
      ...kept,
      tendies: kept.tendies.map((one) =>
        one.kept.kind === "none"
          ? one
          : { ...one, standing: { kind: "set", line: long, at: one.activeAt } },
      ),
    };
    const scroll = fakeScroll();
    scroll.wide = 360;
    mountedAs({ ...ON_A_PHONE, data, scroll: () => scroll });
    fireEvent.click(
      await waitFor(() =>
        within(
          document.querySelector<HTMLElement>("[data-shell-side]")!,
        ).getByRole("button", { name: "Settings" }),
      ),
    );
    const sections = await body().findByRole("navigation", {
      name: "Settings sections",
    });
    fireEvent.click(
      within(sections).getByRole("button", { name: "Safety and permissions" }),
    );
    fireEvent.click(
      await waitFor(() =>
        body().getByRole("button", {
          name: "Say something to Safety and permissions",
        }),
      ),
    );
    await settled();
    const bar = document.querySelector<HTMLElement>("[data-talk-head]")!;
    expect([
      bar.querySelector("[data-bubble-name]")?.textContent,
      bar.textContent?.includes(long),
      bar.querySelector("[aria-expanded]"),
    ]).toEqual(["Safety and permissions", false, null]);
  });

  test("on the phone Settings is the design's page: its title, then This phone as a card holding Paired as, Through and Forget this pairing", async () => {
    mountedOnPhone(fixture());
    await waitFor(() =>
      expect(document.querySelector("[data-shell-side]")).not.toBeNull(),
    );
    await settled();
    fireEvent.click(
      within(
        document.querySelector<HTMLElement>("[data-shell-side]")!,
      ).getByRole("button", { name: "Settings" }),
    );
    await settled();
    const page = document.querySelector<HTMLElement>("[data-settings]")!;
    expect(within(page).getByRole("heading", { level: 1 }).textContent).toBe(
      "Settings",
    );
    const group = within(page).getByRole("region", { name: "This phone" });
    expect([
      group.closest("[data-settings-card]") !== null,
      within(group).getByText("Paired as") !== null,
      within(group).getByRole("button", { name: "Forget this pairing" }) !==
        null,
    ]).toEqual([true, true, true]);
  });

  test("nothing is cut on the phone, alone or beside on a tablet: no word ends in an ellipsis or is clamped to a few lines, on Home, in a garden, and in Settings, but for a preview whose whole is one press away", async () => {
    const cut = (): readonly string[] =>
      [...document.querySelectorAll<HTMLElement>("[data-app] *")]
        .filter((one) => one.dataset.preview === undefined)
        .filter((one) =>
          /(^|\s)(touch:|phone:)?(truncate|text-ellipsis|line-clamp-\d)(\s|$)/.test(
            one.className,
          ),
        )
        .map((one) => one.textContent ?? "");
    const seen: (readonly string[])[] = [];
    for (const screens of [
      heldScreens("phone", "one"),
      heldScreens("tablet", "beside"),
    ]) {
      mountedAs({ ...ON_A_PHONE, data: templated(fixture()), screens });
      await waitFor(() =>
        expect(document.querySelector("[data-shell]")).not.toBeNull(),
      );
      await settled();
      seen.push(cut());
      fireEvent.click(
        document.querySelector<HTMLElement>(
          '[role="treeitem"][data-garden="t-moss"]',
        )!,
      );
      await settled();
      seen.push(cut());
      fireEvent.click(
        within(
          document.querySelector<HTMLElement>("[data-shell-side]")!,
        ).getByRole("button", { name: "Settings" }),
      );
      await settled();
      seen.push(cut());
      cleanup();
    }
    expect(seen).toEqual([[], [], [], [], [], []]);
  });

  test("from any depth on a phone the list is one press away, and Home on the Find screen is the list too", async () => {
    mountedAs({ ...ON_A_PHONE, data: templated(fixture()) });
    await waitFor(() =>
      expect(document.querySelector("[data-shell]")).not.toBeNull(),
    );
    await settled();
    fireEvent.click(
      document.querySelector<HTMLElement>(
        '[role="treeitem"][data-garden="t-calm-moth"]',
      )!,
    );
    await settled();
    expect(
      document
        .querySelector('[role="treeitem"][aria-current="page"]')
        ?.getAttribute("data-garden"),
    ).toBe("t-calm-moth");
    fireEvent.click(body().getByRole("button", { name: "Conversations" }));
    await settled();
    const list = () => document.querySelector("[data-talks]") !== null;
    const back = list();
    fireEvent.click(
      within(
        document.querySelector<HTMLElement>("[data-shell-top]")!,
      ).getByRole("button", { name: "Find" }),
    );
    fireEvent.click(
      within(body().getByRole("navigation", { name: "Gardens" })).getByRole(
        "button",
        { name: "Home" },
      ),
    );
    await settled();
    expect([
      back,
      list(),
      document.querySelector('[role="treeitem"][aria-current="page"]'),
      document.querySelector<HTMLElement>("[data-side]")!.dataset.side,
    ]).toEqual([true, true, null, "by width"]);
  });

  test("on a phone the Backyard shelf folds without leaving the Find screen, offers no menu, and its one press opens the Backyard", async () => {
    mountedAs({ ...ON_A_PHONE, data: templated(snoozedFixture()) });
    await waitFor(() =>
      expect(document.querySelector("[data-shell]")).not.toBeNull(),
    );
    await settled();
    fireEvent.click(
      within(
        document.querySelector<HTMLElement>("[data-shell-top]")!,
      ).getByRole("button", { name: "Find" }),
    );
    const side = () => document.querySelector<HTMLElement>("[data-side]")!;
    const shelf = () =>
      within(document.querySelector<HTMLElement>("[data-shelf]")!);
    fireEvent.click(shelf().getByRole("button", { name: "Backyard" }));
    const folded = [
      side().dataset.side,
      shelf().queryByRole("tree", { name: "Backyard" }),
      shelf().queryByRole("button", { name: /^More/ }),
    ];
    fireEvent.click(shelf().getByRole("button", { name: "Open Backyard" }));
    await settled();
    expect([
      folded,
      side().dataset.side,
      body().queryByRole("tabpanel", { name: "Backyard" }) !== null,
      body().queryByPlaceholderText("Message Backyard") !== null,
      body().queryByRole("button", { name: /^Board/ }) !== null,
    ]).toEqual([["turned", null, null], "by width", true, true, true]);
  });

  test("the list offers nothing a phone may not do: no row menu, no terminal, no deciding proposals, no dropping a waiting call, no way into the computer's settings", async () => {
    mountedOnPhone(fixture());
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    await settled();
    const presses = [...document.querySelectorAll("button")].map(
      (one) => one.getAttribute("aria-label") ?? one.textContent ?? "",
    );
    expect(
      presses.filter(
        (name) =>
          ["More", "Open terminal", "Keep", "Drop", "Delete"].includes(name) ||
          name.startsWith("Drop ") ||
          name.endsWith("'s settings"),
      ),
    ).toEqual([]);
  });

  test("a refusal that happens anyway is one plain sentence", async () => {
    mountedOnPhone(fixture());
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    await act(async () => {
      fireEvent.keyDown(document.body, { key: "k", metaKey: true });
      await frame();
    });
    expect(document.body.textContent?.includes(REFUSED_WORDS)).toBe(false);
  });
});

describe("a daemon with no Home, through the phone's door", () => {
  test("says Home is started on the computer and how, never the computer's set-up, and opens the garden by itself once Home is there", async () => {
    const noHome: Data = {
      ...fixture(),
      tendies: [],
      asks: [],
      waiting: [],
      machines: [
        {
          kind: "here",
          machine: "local",
          newHome: { kind: "offered" },
          unreached: null,
        },
      ],
    };
    const client = mountedOnPhone(noHome);
    await waitFor(() =>
      expect(
        body().getByRole("heading", {
          name: "Home is not started on the computer yet",
        }),
      ).toBeDefined(),
    );
    expect([
      body().getByText(
        "Start it there: open Tend on the computer and press “Start Home here”. This phone opens the garden by itself once Home is there.",
      ).tagName,
      body().queryByText("Where should Home run?"),
    ]).toEqual(["P", null]);
    await act(async () => client.show(fixture()));
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    expect([...new Set(outsideOf(client))]).toEqual([]);
  });
});

const DUSK_OTTER = TendyId.spelled("t-dusk-otter");
const EMBER = TendyId.spelled("t-ember");

const APPROVE = {
  kind: "press",
  label: "Approve the plan",
  tool: "plan.approve",
  input: {},
  open: ["plan"],
  glyph: null,
} as const;

const withPlanPress = (data: Data): Data => ({
  ...data,
  drawn: data.drawn.map((one) =>
    one.by === MOSS && one.view.kind === "stack"
      ? { ...one, view: { ...one.view, items: [...one.view.items, APPROVE] } }
      : one,
  ),
});

const devboxAway = (data: Data): Data => ({
  ...data,
  machines: [
    {
      kind: "here",
      machine: "local",
      newHome: { kind: "offered" },
      unreached: null,
    },
    {
      kind: "notConnected",
      machine: "devbox",
      lastConnected: "2026-11-11T11:00:00.000Z",
      reach: {
        kind: "down",
        since: "2026-11-11T11:00:00.000Z",
        cause: "no connection could be opened",
        alerting: true,
      },
      redials: true,
    },
  ],
});

const pagedOnMoss = (data: Data): Data => ({
  ...data,
  descriptions: data.descriptions.map((one) =>
    one.tendy === MOSS ? { ...one, text: GARDEN_TEMPLATE } : one,
  ),
  drawn: [
    ...data.drawn,
    {
      by: MOSS,
      region: RegionId.spelled("canvas"),
      view: { kind: "page", tendy: MOSS, page: PageId.spelled("notes") },
      made: { kind: "tendy", tendy: MOSS },
      at: null,
    },
  ],
  pages: [
    ...data.pages,
    {
      tendy: MOSS,
      page: PageId.spelled("notes"),
      format: "markdown",
      revision: 1,
    },
  ],
});

const presses = (): readonly string[] =>
  [...document.querySelectorAll("button")].map(
    (one) => one.getAttribute("aria-label") ?? one.textContent ?? "",
  );

const opened = async (tendy: TendyId, name: string): Promise<HTMLElement> => {
  fireEvent.click(gardenLine(tendy)!);
  await settled();
  const talk = await waitFor(() =>
    body().getByRole("region", { name: `Conversation with ${name}` }),
  );
  await settled();
  return talk;
};

const typed = async (talk: HTMLElement, words: string): Promise<void> => {
  const box = within(talk).getByRole("textbox", { name: "Message" });
  fireEvent.change(box, { target: { value: `${words} ` } });
  await act(async () => {
    fireEvent.click(within(talk).getByRole("button", { name: "Send" }));
    await frame();
  });
};

const suggested = async (talk: HTMLElement): Promise<readonly string[]> => {
  const box = within(talk).getByRole("textbox", { name: "Message" });
  fireEvent.change(box, { target: { value: "/" } });
  await settled();
  const rows = [...document.querySelectorAll('[role="option"]')].map(
    (one) => one.textContent ?? "",
  );
  fireEvent.change(box, { target: { value: "" } });
  return rows;
};

describe("what a phone may not do is neither asked nor drawn", () => {
  test("a board with a canvas page and a drawn press asks for nothing a phone may not call, for neither the page nor the press's fields, and draws no press", async () => {
    const client = mountedOnPhone(withPlanPress(fixture()));
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    await opened(MOSS, "Moss");
    await boardShown();
    fireEvent.click(body().getByRole("button", { name: "Close board" }));
    await settled();
    fireEvent.click(gardenLine(DUSK_OTTER)!);
    await boardShown();
    await settled();
    expect([
      [...new Set(outsideOf(client))],
      presses().filter((name) => name.includes("Approve the plan")),
      document.querySelector("[data-page-fetching]") === null,
    ]).toEqual([[], [], true]);
  });

  test("the phone's Find screen offers no Theme press, since the phone follows its own light and dark", async () => {
    mountedOnPhone(fixture());
    await waitFor(() =>
      expect(
        document.querySelector("[data-side-folded] button"),
      ).not.toBeNull(),
    );
    await act(
      async () =>
        void fireEvent.click(
          within(
            document.querySelector<HTMLElement>("[data-side-folded]")!,
          ).getByRole("button", { name: "Find" }),
        ),
    );
    await settled();
    const sheet = document.querySelector<HTMLElement>(
      'nav[aria-label="Gardens"]',
    )!;
    expect([
      document.querySelector("[data-side]")?.getAttribute("data-side"),
      within(sheet).queryAllByRole("button", { name: /^(Light|Dark|System)/ })
        .length,
    ]).toEqual(["turned", 0]);
  });

  test("a garden drawn from its description, whose canvas holds a page of words, draws its words there through the phone's own read, with no refusal and no Try again", async () => {
    const notes: PhonePage = {
      kind: "crossed",
      revision: 1,
      body: {
        kind: "markdown",
        markdown: "# Notes\n\nRound half to even on every invoice line.",
      },
    };
    const client = mountedAs({
      ...ON_A_PHONE,
      data: pagedOnMoss(templated(fixture())),
      script: { ...PHONE_SCRIPT, "boards.phonePage": () => answered(notes) },
    });
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    fireEvent.click(gardenLine(MOSS)!);
    const board = await boardShown();
    await settled();
    const said = board.textContent ?? "";
    const part = document.querySelector<HTMLElement>("[data-page-part]");
    expect([
      [...new Set(outsideOf(client))],
      part?.textContent?.includes("Round half to even on every invoice line."),
      document.querySelector("[data-page-fetching], [data-page-refused]") ===
        null,
      said.includes("Try again"),
      said.includes("no region by that name"),
    ]).toEqual([[], true, true, false, false]);
  });

  test("on the phone a Tendy's ask is one line on its page, and answering it on its sheet sends the answer once", async () => {
    const phone = () => {
      const scroll = fakeScroll();
      scroll.wide = 390;
      scroll.tall = 760;
      return scroll;
    };
    const client = mountedAs({ ...ON_A_PHONE, scroll: phone });
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    await settled();
    const ask = fixture().asks[0]!;
    fireEvent.click(gardenLine(WREN)!);
    await settled();
    fireEvent.click(document.querySelector<HTMLElement>("[data-ask-line]")!);
    await settled();
    const sheet = within(body().getByRole("dialog"));
    fireEvent.click(sheet.getByRole("radio", { name: /^Per plan/ }));
    fireEvent.click(sheet.getByRole("button", { name: "Answer Linden" }));
    await settled();
    expect(
      client.calls
        .filter((call) => call.name === "asks.answer")
        .map((call) => (call.input as { readonly ask: string }).ask),
    ).toEqual([ask.id]);
  });

  test("the phone sheet draws the decision diagram and opens the supporting report", async () => {
    const data = templated(fixture());
    const ask = data.asks[0]!;
    mountedOnPhone({
      ...data,
      asks: [
        {
          ...ask,
          context: "Rollback rehearsal",
          wants: {
            ...answersOf(ask.wants)!,
            argument: {
              kind: "visual",
              statements:
                'Diagram("Order status", "flow", [Node("a", "Two names", [], "", "same"), Node("b", "One name", [], "", "changed"), Edge("a", "b", "", "solid", "", "same")])',
            },
          },
        },
      ],
    });
    await waitFor(() => expect(gardenLine(WREN)).not.toBeNull());
    fireEvent.click(gardenLine(WREN)!);
    await settled();
    fireEvent.click(document.querySelector<HTMLElement>("[data-ask-line]")!);
    await settled();
    const sheet = within(body().getByRole("dialog"));
    expect(sheet.getByText("Two names")).toBeTruthy();
    expect(sheet.getByText("One name")).toBeTruthy();
    fireEvent.click(sheet.getByText("Full details"));
    expect(sheet.getByText("Rollback rehearsal").closest("details")?.open).toBe(
      true,
    );
  });

  test("on the phone a Tendy's ask naming a page of words on its board offers Show on its sheet, which puts the sheet away and opens the board with that page's card in view, marked", async () => {
    const notes: PhonePage = {
      kind: "crossed",
      revision: 1,
      body: {
        kind: "markdown",
        markdown: "# Notes\n\nRound half to even on every invoice line.",
      },
    };
    const phone = () => {
      const scroll = fakeScroll();
      scroll.wide = 390;
      scroll.tall = 760;
      return scroll;
    };
    const paged = pagedOnMoss(templated(fixture()));
    const cap = paged.asks[0]!;
    const data: Data = {
      ...paged,
      asks: [
        {
          ...cap,
          id: CallId.spelled("ask-moss-notes"),
          from: MOSS,
          wants: {
            ...answersOf(cap.wants)!,
            argument: { kind: "page", region: RegionId.spelled("canvas") },
          },
        },
      ],
    };
    mountedAs({
      ...ON_A_PHONE,
      data,
      scroll: phone,
      script: { ...PHONE_SCRIPT, "boards.phonePage": () => answered(notes) },
    });
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    await opened(MOSS, "Moss");
    fireEvent.click(document.querySelector<HTMLElement>("[data-ask-line]")!);
    await settled();
    await act(async () => {
      fireEvent.click(
        within(body().getByRole("dialog")).getByRole("button", {
          name: "Show Notes",
        }),
      );
      await frame();
    });
    await settled();
    const board = document.querySelector<HTMLElement>("[data-board-sheet]");
    const card = board?.querySelector<HTMLElement>('[data-card="canvas"]');
    expect([
      document.querySelector("[data-question-sheet]"),
      card === document.activeElement,
      card?.closest(".outline-accent") !== null,
    ]).toEqual([null, true, true]);
  });

  test("a working Builder's page on the phone offers attach, Stop and Send in its row, as glyphs, with no Tend and no New Tendy", async () => {
    mountedOnPhone(fixture());
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    await opened(MOSS, "Moss");
    await settled();
    const presses = [
      ...document.querySelectorAll<HTMLElement>(
        "[data-talk-page] [data-composer] [data-box-row] button",
      ),
    ].map(
      (one) =>
        `${one.querySelector("svg")?.dataset.glyph} ${one.getAttribute("aria-label")}`,
    );
    expect(presses).toEqual([
      "paperclip Attach a file",
      "square Stop Moss",
      "up Send",
    ]);
  });

  test("a Tendy archived while its tab is open says it has ended, and asks for no archive and offers no Restore", async () => {
    const client = mountedOnPhone(fixture());
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    await opened(MOSS, "Moss");
    await act(async () =>
      client.show({
        ...fixture(),
        tendies: fixture().tendies.filter((one) => one.id !== MOSS),
        descriptions: fixture().descriptions.filter(
          (one) => one.tendy !== MOSS,
        ),
      }),
    );
    await settled();
    await settled();
    expect([
      [...new Set(outsideOf(client))],
      presses().filter((name) =>
        ["Restore", "Open the Archive"].includes(name),
      ),
      body().queryByText("Moss has ended.") !== null,
    ]).toEqual([[], [], true]);
  });

  test("the phone suggests model and effort, while unsupported compact and fork remain ordinary words", async () => {
    const client = mountedOnPhone(fixture());
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    const talk = await opened(MOSS, "Moss");
    const rows = await suggested(talk);
    await typed(talk, "/compact");
    await typed(talk, "/fork");
    await typed(talk, "/model");
    expect(
      await body().findByRole("dialog", { name: "What Moss runs on" }),
    ).toBeDefined();
    await settled();
    const said = client.calls.flatMap((call) =>
      call.name === "tendies.say"
        ? [(call.input as { readonly words: string }).words]
        : [],
    );
    expect([
      rows.filter((row) =>
        ["compact", "model", "effort", "fork"].some((name) =>
          row.startsWith(`/${name}`),
        ),
      ),
      [...new Set(outsideOf(client))],
      said,
    ]).toEqual([
      ["/modelChoose the model", "/effortSet the thinking level"],
      [],
      ["/compact", "/fork"],
    ]);
  });

  test("/find opens the find bar on the phone, with the words after it looked for, and sends nothing to the Tendy", async () => {
    const client = mountedOnPhone(fixture());
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    const talk = await opened(MOSS, "Moss");
    const offered = (await suggested(talk)).filter((row) =>
      row.startsWith("/find"),
    );
    await typed(talk, "/find");
    const field = () =>
      within(talk).getByRole<HTMLInputElement>("searchbox", {
        name: "Find in messages",
      });
    const bare = [document.activeElement === field(), field().value];
    await typed(talk, "/find quince jam");
    expect([
      offered,
      bare,
      field().value,
      within(talk).getByRole<HTMLTextAreaElement>("textbox", {
        name: "Message",
      }).value,
      client.calls.some((call) => call.name === "tendies.say"),
      [...new Set(outsideOf(client))],
    ]).toEqual([
      ["/findFind words in this conversation"],
      [true, ""],
      "quince jam",
      "",
      false,
      [],
    ]);
  });

  test("R on an open Tendy opens no rename and says it is done on the computer", async () => {
    const client = mountedOnPhone(fixture());
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    fireEvent.click(gardenLine(MOSS)!);
    await settled();
    await act(async () => {
      fireEvent.keyDown(document.body, { key: "r" });
      await frame();
    });
    expect([
      body().queryByRole("dialog") === null,
      [...new Set(outsideOf(client))],
      document.body.textContent?.includes("This is done on the computer."),
    ]).toEqual([true, [], true]);
  });

  test("a kept workspace with an archive, a health and a terminal tab brings none of them back", async () => {
    const kept = workspaceOf(
      [
        { kind: "home" },
        { kind: "archive" },
        { kind: "health" },
        { kind: "terminal", tendy: MOSS },
      ],
      { kind: "archive" },
    );
    const opening: Opening = {
      start: HOME_OPENING.start,
      place: { read: () => workspaceText(kept), write: () => {} },
      windows: NO_WINDOWS,
      reload: () => {},
    };
    const client = mountedAs({
      ...ON_A_PHONE,
      data: fixture(),
      opening,
      screens: heldScreens("tablet", "beside"),
      script: PHONE_SCRIPT,
      scroll: fakeScroll,
    });
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    await settled();
    await settled();
    expect([
      [...new Set(outsideOf(client))],
      body().queryByRole("tabpanel", { name: "Archive" }) === null,
      document.querySelector("[data-terminal-parking] *") === null,
    ]).toEqual([[], true, true]);
  });

  test("a machine out of reach is said on the list and over its Tendy, without a press to reconnect it", async () => {
    const client = mountedAs({
      ...ON_A_PHONE,
      data: devboxAway(fixture()),
      opening: openingOf([{ kind: "tendy", tendy: EMBER }], {
        kind: "tendy",
        tendy: EMBER,
      }),
      screens: heldScreens("tablet", "beside"),
      script: PHONE_SCRIPT,
      scroll: fakeScroll,
    });
    fireEvent.click(
      await waitFor(() =>
        within(
          document.querySelector<HTMLElement>("[data-shell-body]")!,
        ).getByRole("button", { name: "Say something to Poppy" }),
      ),
    );
    const talk = await waitFor(() =>
      body().getByRole("region", { name: "Conversation with Poppy" }),
    );
    await settled();
    const listed =
      document.querySelector("[data-out-of-reach=devbox]")?.textContent ?? "";
    expect([
      listed.includes("has been out of reach since"),
      within(talk).queryAllByText(/devbox/).length > 0,
      presses().filter((name) => ["Try again now", "Retry"].includes(name)),
      [...new Set(outsideOf(client))],
    ]).toEqual([true, true, [], []]);
  });

  test("Escape and the box's stop ask for no stop while a Tendy works", async () => {
    const client = mountedOnPhone(fixture());
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    const talk = await opened(MOSS, "Moss");
    const box = within(talk).getByRole("textbox", { name: "Message" });
    await act(async () => {
      fireEvent.keyDown(box, { key: "Escape" });
      fireEvent.keyDown(talk, { key: "Escape" });
      await frame();
    });
    expect([...new Set(outsideOf(client))]).toEqual([]);
  });

  test("the palette searched for a terminal offers none", async () => {
    mountedOnPhone(fixture());
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    await act(async () => {
      fireEvent.keyDown(document.body, { key: "k", metaKey: true });
      await frame();
    });
    const palette = body().getByRole("navigation", { name: "Gardens" });
    fireEvent.change(within(palette).getByRole("combobox"), {
      target: { value: "term" },
    });
    await settled();
    expect(
      within(palette)
        .queryAllByRole("option")
        .map((one) => one.textContent ?? "")
        .filter((row) => /terminal/i.test(row)),
    ).toEqual([]);
  });

  test("a file picked on the phone is carried to the computer through the phone's own calls, and Stop stops the working Tendy through them too", async () => {
    const store = uploadsKeeper();
    const client = mountedAs({
      ...ON_A_PHONE,
      script: { ...PHONE_SCRIPT, ...store.script },
      files: {
        pick: async () => [
          new File(["jam"], "notes.txt", { type: "text/plain" }),
        ],
        read: readFile,
        kept: memorySends().page(),
      },
    });
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    const talk = await opened(MOSS, "Moss");
    await act(async () => {
      fireEvent.click(
        within(talk).getByRole("button", { name: "Attach a file" }),
      );
      await frame();
    });
    await waitFor(() =>
      expect(
        store
          .held()
          .map((upload) => new TextDecoder().decode(store.bytesOf(upload))),
      ).toEqual(["jam"]),
    );
    await act(async () => {
      fireEvent.click(within(talk).getByRole("button", { name: "Stop Moss" }));
      await frame();
    });
    expect([
      client.calls.some((call) => call.name === "files.complete"),
      client.calls.some((call) => call.name === "tendies.stop"),
      outsideOf(client),
    ]).toEqual([true, true, []]);
  });

  test("files dragged over a Tendy stand a drop target, since a paired phone may attach them", async () => {
    mountedOnPhone(fixture());
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    const talk = await opened(MOSS, "Moss");
    fireEvent.dragEnter(talk, {
      dataTransfer: { types: ["Files"], files: [], dropEffect: "none" },
    });
    await settled();
    expect([
      document.querySelector("[data-file-drop]") === null,
      document.body.textContent?.includes("Drop to attach"),
    ]).toEqual([false, true]);
  });
});

describe("the garden's opening", () => {
  test("is taken once: a garden handed a new opening each time the line ticks keeps its tabs where they were written, once", async () => {
    const writes: string[] = [];
    const openingNow = (): Opening => ({
      start: HOME_OPENING.start,
      place: {
        read: () => null,
        write: (text) => {
          writes.push(text);
        },
      },
      windows: NO_WINDOWS,
      reload: () => {},
    });
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [fixture()],
      script: PHONE_SCRIPT,
    });
    const page = (opening: Opening) => (
      <GardenApp
        practice={null}
        stashes={bubblesFolded}
        stored={fakeStored()}
        starts={memoryNotes().notes}
        client={client}
        clock={manualClock(FIXTURE_NOW)}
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
        scroll={fakeScroll()}
        visibility={fakeVisibility()}
        files={pickingNothing}
        reveal={revealInBrowser}
        alerts={NO_ALERTS}
        updates={null}
        overlay={null}
        screens={heldScreens("phone", "one")}
        reach={RELAY}
        platform="other"
      />
    );
    const { rerender } = render(page(openingNow()));
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    const before = writes.length;
    rerender(page(openingNow()));
    rerender(page(openingNow()));
    await settled();
    expect(writes.length - before).toBe(0);
  });
});

const SEEDS = PageId.spelled("seeds");
const SOWING = PageId.spelled("sowing");
const SEEDS_HTML =
  "<title>Seed list</title><p>Sow the beans. <a href='https://example.test/beans'>Read about beans</a> <a href='file:///etc/hosts'>A file</a></p>";
const TWO_PAGES =
  'root = Stack("stack", [words, sowing])\nwords = Page("canvas")\nsowing = Page("plan")';

const pagedTwice = (data: Data): Data => ({
  ...data,
  descriptions: data.descriptions
    .filter((one) => one.tendy !== MOSS)
    .concat({ tendy: MOSS, kit: KIT_VERSION, text: TWO_PAGES }),
  drawn: [
    ...data.drawn.filter(
      (one) => one.by !== MOSS || one.region !== RegionId.spelled("plan"),
    ),
    {
      by: MOSS,
      region: RegionId.spelled("canvas"),
      view: { kind: "page", tendy: MOSS, page: SEEDS },
      made: { kind: "tendy", tendy: MOSS },
      at: null,
    },
    {
      by: MOSS,
      region: RegionId.spelled("plan"),
      view: { kind: "page", tendy: MOSS, page: SOWING },
      made: { kind: "tendy", tendy: MOSS },
      at: null,
    },
  ],
  pages: [
    ...data.pages,
    { tendy: MOSS, page: SEEDS, format: "html", revision: 1 },
    { tendy: MOSS, page: SOWING, format: "scripted", revision: 1 },
  ],
});

const pagesScript = (seeds: PhonePage): Script => ({
  ...PHONE_SCRIPT,
  "boards.phonePage": (input) =>
    answered(
      input.page === SEEDS ? seeds : { kind: "notCrossed", revision: 1 },
    ),
});

const SEEDS_CROSSED: PhonePage = {
  kind: "crossed",
  revision: 1,
  body: { kind: "html", html: SEEDS_HTML },
};

const onMoss = async (
  open: OutsideSaying["open"],
  scroll: () => FakeScroll,
  seeds: PhonePage,
): Promise<FakeClient> => {
  const client = mountedAs({
    ...ON_A_PHONE,
    data: pagedTwice(fixture()),
    script: pagesScript(seeds),
    scroll,
    open,
  });
  await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
  await act(async () => void fireEvent.click(gardenLine(MOSS)!));
  await boardShown();
  return client;
};

const shownBody = (): HTMLElement =>
  document.querySelector<HTMLElement>("[data-board-sheet]")!;

const frameShown = (): Promise<HTMLIFrameElement> =>
  waitFor(() => {
    const frame = shownBody().querySelector<HTMLIFrameElement>("iframe");
    expect(frame).not.toBeNull();
    return frame!;
  });

const placed = (frame: HTMLIFrameElement): void => {
  frame.getBoundingClientRect = () => new DOMRect(0, 0, 300, 200);
  Object.defineProperty(frame, "offsetWidth", { value: 300 });
};

const SCRIPTED_SAID =
  "This page is drawn on the computer only: it runs a script, and scripts do not run on this phone.";

describe("a page a Tendy drew, on the phone", () => {
  test("a page of words draws in a frame that runs no script and loads nothing, and a scripted page's place says in one sentence, once, that it is drawn on the computer only, under the head that names it", async () => {
    const client = await onMoss(() => {}, fakeScroll, SEEDS_CROSSED);
    await waitFor(() =>
      expect(shownBody().querySelector("iframe")).not.toBeNull(),
    );
    await settled();
    const frames = [...shownBody().querySelectorAll("iframe")];
    const said = shownBody().textContent ?? "";
    expect([
      frames.length,
      frames[0]!.getAttribute("sandbox"),
      frames[0]!
        .getAttribute("srcdoc")!
        .startsWith(
          `<meta http-equiv="Content-Security-Policy" content="${PAGE_CONTRACT.words.policy}">`,
        ),
      [...shownBody().querySelectorAll("[data-page-not-crossed]")].map(
        (place) => place.querySelector("p")?.textContent,
      ),
      said.split(SCRIPTED_SAID).length - 1,
      [
        ...new Set(
          client.calls
            .map((call) => call.name)
            .filter((name) => name.startsWith("boards.")),
        ),
      ],
    ]).toEqual([
      1,
      PAGE_CONTRACT.words.sandbox,
      true,
      [SCRIPTED_SAID],
      1,
      ["boards.phonePage"],
    ]);
  });

  test("a page of words takes neither the pointer nor the focus, and a link in it opens once, only through the phone's own opener, and never to a file or a place within Tend", async () => {
    const opened: string[] = [];
    await onMoss((href) => void opened.push(href), fakeScroll, SEEDS_CROSSED);
    const frame = await frameShown();
    await settled();
    const card = frame.closest<HTMLElement>("[data-card]")!;
    await act(async () => void fireEvent.click(card));
    await act(async () => void fireEvent.load(frame));
    const inside = frame.contentDocument!;
    const links = [
      "https://example.test/beans",
      "file:///etc/hosts",
      "#beans",
      "/beans",
      "tend://pair",
    ].map((href) => {
      const link = inside.createElement("a");
      link.setAttribute("href", href);
      Object.defineProperty(link, "href", {
        value: new URL(href, "http://tauri.localhost/index.html").href,
      });
      inside.body.append(link);
      return link;
    });
    placed(frame);
    const pressAt = (link: HTMLAnchorElement, detail: number) => {
      inside.elementFromPoint = () => link as never;
      fireEvent.click(frame.parentElement!, {
        clientX: 10,
        clientY: 10,
        detail,
      });
    };
    pressAt(links[0]!, 1);
    pressAt(links[0]!, 2);
    links.slice(1).forEach((link) => pressAt(link, 1));
    expect([
      card.hasAttribute("data-selected"),
      frame.className.split(" ").includes("pointer-events-none"),
      frame.getAttribute("tabindex"),
      opened,
    ]).toEqual([true, true, "-1", ["https://example.test/beans"]]);
  });

  test("a quick second tap opens the link when the first only picked its card", async () => {
    const opened: string[] = [];
    await onMoss((href) => void opened.push(href), fakeScroll, SEEDS_CROSSED);
    const frame = await frameShown();
    await settled();
    await act(async () => void fireEvent.load(frame));
    const link = frame.contentDocument!.createElement("a");
    link.setAttribute("href", "https://example.test/beans");
    placed(frame);
    frame.contentDocument!.elementFromPoint = () => link as never;
    for (const detail of [1, 2, 3])
      await act(
        async () => void fireEvent.click(frame.parentElement!, { detail }),
      );
    expect(opened).toEqual(["https://example.test/beans"]);
  });

  test("a mail link in a page of words goes to the phone too, and when nothing on it sends email the garden says so", async () => {
    await onMoss(
      (href, refused) =>
        refused(
          href === "mailto:rose@example.test"
            ? "No app on this phone sends email."
            : href,
        ),
      fakeScroll,
      SEEDS_CROSSED,
    );
    const frame = await frameShown();
    await settled();
    await act(
      async () =>
        void fireEvent.click(frame.closest<HTMLElement>("[data-card]")!),
    );
    await act(async () => void fireEvent.load(frame));
    const link = frame.contentDocument!.createElement("a");
    link.setAttribute("href", "mailto:rose@example.test");
    placed(frame);
    frame.contentDocument!.elementFromPoint = () => link as never;
    await act(async () => void fireEvent.click(frame.parentElement!));
    expect(document.body.textContent).toContain(
      "No app on this phone sends email.",
    );
  });

  test("a link nothing on the phone opens says so over the page it was pressed in, when that page is opened alone", async () => {
    const scroll = fakeScroll();
    scroll.placeOf = () => ({ width: 360, height: 0 });
    scroll.sizeOf = (element) =>
      element.tagName === "HTML" ? { width: 1400, height: 300 } : null;
    await onMoss(
      (_, refused) => refused("No app on this phone sends email."),
      () => scroll,
      SEEDS_CROSSED,
    );
    const frame = await frameShown();
    await settled();
    await act(async () => void fireEvent.load(frame));
    Object.defineProperty(
      frame.contentDocument!.documentElement,
      "scrollWidth",
      { value: 1400 },
    );
    await act(async () => void scroll.resize());
    fireEvent.click(
      within(shownBody()).getByRole("button", { name: "Open Seed list" }),
    );
    await settled();
    const alone = within(document.body).getByRole("dialog", {
      name: "Seed list",
    });
    const shown = alone.querySelector("iframe")!;
    await act(async () => void fireEvent.load(shown));
    const link = shown.contentDocument!.createElement("a");
    link.setAttribute("href", "mailto:rose@example.test");
    placed(shown);
    shown.contentDocument!.elementFromPoint = () => link as never;
    await act(async () => void fireEvent.click(shown.parentElement!));
    expect(alone.textContent).toContain("No app on this phone sends email.");
  });

  test("a page of words taller than the ceiling is held at 40,000 px with the press for the rest, as on the computer", async () => {
    const scroll = fakeScroll();
    scroll.sizeOf = (element) =>
      element.tagName === "HTML" && element.ownerDocument !== document
        ? { width: 390, height: 100_000 }
        : null;
    await onMoss(
      () => {},
      () => scroll,
      SEEDS_CROSSED,
    );
    const frame = await frameShown();
    await settled();
    await act(async () => void fireEvent.load(frame));
    await act(async () => void scroll.resize());
    expect([
      frame.style.height,
      within(shownBody()).queryAllByRole("button", {
        name: "Show the rest of Seed list",
      }).length,
    ]).toEqual(["40000px", 1]);
  });
});

test("a sign-in that opens its page by itself on the computer waits on a phone for a press", async () => {
  const opened: string[] = [];
  const client = mountedAs({
    ...ON_A_PHONE,
    open: (href) => void opened.push(href),
    alerts: {
      kind: "main",
      notifier: QUIET_NOTIFIER,
      pairing: QUIET_NOTIFIER,
      focus: { focused: () => true },
    },
  });
  await settled();
  const signIn: Call = {
    ...fixture().asks[0]!,
    id: CallId.spelled("ask-sign-in"),
    from: MOSS,
    wants: {
      kind: "secret",
      signIn: { url: "https://notes.example/authorize", opens: "atOnce" },
      questions: [
        {
          question: "The address your browser landed on",
          options: [],
          several: false,
          ownWords: "masked",
          settings: null,
        },
      ],
      wait: { kind: "blocks" },
      holdsUp: null,
      answerBy: "2026-11-11T13:00:00Z",
      overdue: false,
      argument: { kind: "none" },
    },
  };
  await act(async () => client.show({ ...fixture(), asks: [signIn] }));
  await settled();
  expect(opened).toEqual([]);
});

test("the phone bar reserves one row of finger-sized presses", async () => {
  mountedOnPhone(templated(fixture()));
  await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
  const top = document.querySelector<HTMLElement>("[data-shell-top]")!;
  const height = (element: HTMLElement) => boxHeightPx(element, PHONE_LIGHT);
  expect(
    ["Find"].map((name) => height(within(top).getByRole("button", { name }))),
  ).toEqual([44]);
  expect(height(top)).toBe(44);
});

test("a persistent tablet sidebar continues its own background under both system bars", async () => {
  mountedAs({
    ...ON_A_PHONE,
    screens: heldScreens("tablet", "one"),
    data: templated(fixture()),
  });
  await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
  await settled();
  const nav = gardenLine(MOSS)!.closest("nav")!;
  expect(nav.className).toContain("before:-top-[var(--safe-area-inset-top)]");
  expect(nav.className).toContain(
    "before:-bottom-[var(--safe-area-inset-bottom)]",
  );
  expect(nav.className).toContain("before:bg-inherit");
});

test("the phone bar keeps the wordmark and Find together, and Find shows the same Home face and activity sprouts as the desktop", async () => {
  mountedOnPhone(templated(fixture()));
  await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
  await settled();
  const bar = document.querySelector<HTMLElement>("[data-side-folded]")!;
  expect(bar.querySelector("[data-wordmark]")?.textContent).toContain("Tend");
  expect(bar.querySelector("[data-pane-steps]")).not.toBeNull();
  const actions = within(bar);
  expect(actions.queryByRole("button", { name: "Gardens" })).toBeNull();
  fireEvent.click(actions.getByRole("button", { name: "Find" }));
  await settled();
  const drawer = document.querySelector<HTMLElement>("[data-shell-side]")!;
  expect(
    within(drawer)
      .getByRole("button", { name: "Home" })
      .querySelector('[data-sprite="home"]'),
  ).not.toBeNull();
  expect(drawer.querySelector("[data-garden] [data-sprite]")).toBeNull();
  expect(
    gardenLine(WREN)
      ?.querySelector('[data-leaf="sprout"]')
      ?.getAttribute("data-look"),
  ).toBe("waits");
  const fold = within(gardenLine(MOSS)!).getByRole("button", {
    name: "Fold Moss",
  });
  expect(layout.boxHeightPx(fold, layout.PHONE_LIGHT)).toBe(44);
  const sprout = fold.querySelector<HTMLElement>('[data-leaf="sprout"]')!;
  expect(sprout.dataset.look).toBe("working");
  fireEvent.click(sprout);
  expect(gardenLine(MOSS)?.getAttribute("aria-expanded")).toBe("false");
  expect(gardenLine(MOSS)?.textContent).toContain("Gardener");
  expect(document.querySelector("[data-side-foot]")?.textContent).toContain(
    "Settings",
  );
  fireEvent.click(gardenLine(MOSS)!);
  await settled();
  expect(document.querySelector("[data-side-dim]")).toBeNull();
  expect(body().getByRole("tabpanel", { name: "Moss" })).toBeDefined();
});

test("an iPad keeps board tools in reach without a row of zoom buttons over the work", async () => {
  mountedOnIpad(templated(fixture()));
  await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
  fireEvent.click(gardenLine(MOSS)!);
  await waitFor(() =>
    expect(document.querySelector("[data-zoom]")).not.toBeNull(),
  );
  const tools = within(document.querySelector<HTMLElement>("[data-zoom]")!);
  expect(tools.queryByRole("button", { name: /^Zoom out/ })).toBeNull();
  openMenu(tools.getByRole("button", { name: /^Board zoom/ }));
  await settled();
  const menu = within(body().getByRole("menu", { name: "Board zoom" }));
  expect(menu.getByRole("menuitem", { name: /Fit/ })).toBeDefined();
  expect(menu.getByRole("menuitem", { name: /100 %/ })).toBeDefined();
  fireEvent.click(menu.getByRole("menuitem", { name: /^Zoom out/ }));
  await settled();
  expect(
    tools.getByRole("button", { name: /^Board zoom/ }).textContent,
  ).toContain("75");
});

test("on an iPad an empty board offers the current Tendy’s conversation without sending a message", async () => {
  const reed = TendyId.spelled("t-reed");
  const client = mountedOnIpad({
    ...templated(fixture()),
    drawn: [],
    pages: [],
  });
  await waitFor(() => expect(gardenLine(reed)).not.toBeNull());
  fireEvent.click(gardenLine(reed)!);
  await waitFor(() =>
    expect(document.querySelector("[data-conversation]")).not.toBeNull(),
  );
  await settled();
  fireEvent.click(body().getByRole("button", { name: "Open conversation" }));
  await settled();
  expect(body().getByRole("dialog", { name: /^Talking to/ })).toBeDefined();
  expect(client.calls.filter((one) => one.name === "tendies.say")).toEqual([]);
});

test("a Tendy with two questions stands once on Home, and tapping it opens its first question", async () => {
  const data = templated(fixture());
  const first = data.asks[0]!;
  const next = {
    ...first,
    id: CallId.spelled("ask-date"),
    key: "ship-date",
    wants: withQuestions(first.wants, [
      { ...questionsOf(first)[0]!, question: "Ship tonight?" },
    ]),
  };
  const client = mountedOnPhone({ ...data, asks: [first, next] });
  const rows = await waitFor(() => {
    const found = document.querySelectorAll<HTMLElement>(
      `[data-need-from='${first.from}']`,
    );
    expect(found).toHaveLength(1);
    return found;
  });
  expect([
    rows[0]!.querySelector("[data-talk-count]")?.textContent,
    body().queryByRole("button", { name: /Ship tonight/ }),
  ]).toEqual(["2", null]);
  fireEvent.click(rows[0]!);
  await settled();
  const sheet = within(body().getByRole("dialog"));
  expect([
    document.querySelector("[data-answering]")?.getAttribute("data-answering"),
    sheet.getByRole("heading", { level: 2 }).textContent,
  ]).toEqual([String(first.id), questionsOf(first)[0]!.question]);
  fireEvent.click(sheet.getByRole("radio", { name: "Per plan" }));
  await settled();
  fireEvent.click(sheet.getByRole("button", { name: "Answer Linden" }));
  await settled();
  expect(
    client.calls
      .filter((call) => call.name === "asks.answer")
      .map((call) => (call.input as { readonly ask: string }).ask),
  ).toEqual([String(first.id)]);
});

test("Save on a machine's settings from a computer with an older Tend, answered in the phone's sheet, asks first over the sheet: Cancel sends nothing and keeps the question, and Change sends it", async () => {
  const data = templated(fixture());
  const first = data.asks[0]!;
  const older = {
    ...first,
    askedBy: "proposal" as const,
    wants: withQuestions(first.wants, [
      {
        ...questionsOf(first)[0]!,
        question:
          "Change 1 setting on this machine (devbox)\nYour folder of toolkits/ and roles/: none → `/own`",
        options: ["Save", "Drop"].map((label) => ({
          label,
          consequence: "",
          lean: false,
          whole: null,
        })),
        settings: null,
      },
    ]),
  };
  const client = mountedOnPhone({ ...data, asks: [older] });
  fireEvent.click(
    await waitFor(() =>
      body().getByRole("button", { name: /Change 1 setting on this machine/ }),
    ),
  );
  await settled();
  const sheet = () =>
    within(document.querySelector<HTMLElement>("[data-question-sheet]")!);
  const save = async () => {
    fireEvent.click(sheet().getByRole("radio", { name: "Save" }));
    fireEvent.click(sheet().getByRole("button", { name: "Answer Linden" }));
    return waitFor(() => body().getByRole("alertdialog"));
  };
  const press = async (cover: HTMLElement, name: string) => {
    fireEvent.click(within(cover).getByRole("button", { name }));
    await settled();
  };
  const sent = () =>
    client.calls
      .filter((call) => call.name === "asks.answer")
      .map((call) => (call.input as { readonly replies: unknown }).replies);
  const cover = await save();
  const asked = cover.textContent;
  await press(cover, "Cancel");
  const kept = [body().queryByRole("alertdialog"), sent()];
  await press(await save(), "Change");
  expect([asked, kept, sent()]).toEqual([
    expect.stringContaining("Save this change?"),
    [null, []],
    [[{ kind: "picked", labels: ["Save"], words: "" }]],
  ]);
});

test("a question on a Tendy's row in Home's board opens the same sheet on the phone, and the page stays where it was", async () => {
  const initial = templated(fixture());
  const data = {
    ...initial,
    asks: initial.asks.filter((one) => one.id === "ask-cap"),
  };
  const client = mountedOnPhone(data);
  await settled();
  fireEvent.click(document.querySelector<HTMLElement>("[data-home-bar]")!);
  await boardShown();
  await tendiesShown();
  await settled();
  const home = body().getByRole("tabpanel", { name: "Home" });
  expect(home.querySelector("[data-press]")).toBeNull();
  expect(home.querySelector("[data-ran][aria-live]")).toBeNull();
  fireEvent.click(
    body().getByRole("button", {
      name: "Linden asks: Cap per endpoint, or per plan?",
    }),
  );
  await settled();
  const sheet = within(
    document.querySelector<HTMLElement>("[data-question-sheet]")!,
  );
  expect([
    document.querySelector("[data-answering]")?.getAttribute("data-answering"),
    home.isConnected,
    document.querySelector("[data-question-sheet]")?.getAttribute("aria-modal"),
  ]).toEqual(["ask-cap", true, "true"]);
  fireEvent.click(sheet.getByRole("radio", { name: "Per plan" }));
  fireEvent.click(sheet.getByRole("button", { name: "Answer Linden" }));
  await settled();
  expect(
    client.calls
      .filter((call) => call.name === "asks.answer")
      .map((call) => (call.input as { readonly ask: string }).ask),
  ).toEqual(["ask-cap"]);
  await act(async () => client.show({ ...data, asks: [] }));
  await settled();
  expect(document.querySelector("[data-question-sheet]")).toBeNull();
  expect(body().getByRole("tabpanel", { name: "Home" })).toBe(home);
});

test("a parent's question answered in the sheet over its child's garden is reported as answered from the child's, and the other way round, for the computer to decide who hears it", async () => {
  const answeredIn = async (garden: TendyId, from: TendyId, asker: string) => {
    const data = templated(fixture());
    const client = mountedAs({
      ...ON_A_PHONE,
      data: { ...data, waiting: [], asks: [{ ...data.asks[0]!, from }] },
      script: {
        ...PHONE_SCRIPT,
        "asks.answeredFrom": () =>
          answered({ kind: "done", done: { fyi: "fyi-1" } }),
      },
    });
    await waitFor(() => expect(gardenLine(MOSS)).not.toBeNull());
    await settled();
    fireEvent.click(gardenLine(garden)!);
    await settled();
    const bar = document.querySelector<HTMLElement>("[data-shell-top]")!;
    fireEvent.click(
      within(bar).getByRole("button", {
        name: "Tend: go to what waits on you",
      }),
    );
    await settled();
    const sheet = within(body().getByRole("dialog"));
    fireEvent.click(sheet.getByRole("radio", { name: "Per plan" }));
    fireEvent.click(sheet.getByRole("button", { name: `Answer ${asker}` }));
    await settled();
    cleanup();
    return client.calls
      .filter((call) => call.name.startsWith("asks."))
      .map((call) => [
        call.name,
        (call.input as { readonly ask: string }).ask,
        (call.input as { readonly garden?: string }).garden ?? null,
      ]);
  };
  expect([
    await answeredIn(WREN, MOSS, "Moss"),
    await answeredIn(MOSS, WREN, "Linden"),
  ]).toEqual([
    [
      ["asks.answer", "ask-cap", null],
      ["asks.answeredFrom", "ask-cap", WREN],
    ],
    [
      ["asks.answer", "ask-cap", null],
      ["asks.answeredFrom", "ask-cap", MOSS],
    ],
  ]);
});

test("on an iPad a Tendy's message button opens an inline reply and never navigates to its board", async () => {
  const client = mountedOnIpad(templated(fixture()));
  await tendiesShown();
  await settled();
  const plots = within(document.querySelector<HTMLElement>("[data-plots]")!);
  fireEvent.click(plots.getByRole("button", { name: "Message Moss" }));
  await settled();
  fireEvent.click(
    plots.getByRole("button", { name: "Cancel message to Moss" }),
  );
  expect(plots.queryByRole("textbox", { name: "Say to Moss" })).toBeNull();
  fireEvent.click(plots.getByRole("button", { name: "Message Moss" }));
  const field = plots.getByRole("textbox", { name: "Say to Moss" });
  fireEvent.change(field, { target: { value: "Look at the new report" } });
  fireEvent.click(plots.getByRole("button", { name: "Send to Moss" }));
  await settled();
  const messages = client.calls.filter((one) => one.name === "tendies.say");
  expect(messages).toHaveLength(1);
  expect(messages[0]?.input).toMatchObject({
    tendy: MOSS,
    words: "Look at the new report",
  });
  expect(body().getByRole("tabpanel", { name: "Home" })).toBeDefined();
});

test("on an iPad the Tendy alone opens the conversation and focuses the message field even when a questioning Tendy also has text fields for answers", async () => {
  const narrow = () => {
    const scroll = fakeScroll();
    scroll.wide = 360;
    return scroll;
  };
  mountedAs({ ...ON_AN_IPAD, data: templated(fixture()), scroll: narrow });
  await waitFor(() => expect(gardenLine(WREN)).not.toBeNull());
  fireEvent.click(gardenLine(WREN)!);
  await settled();
  const opener = body().getByRole("button", {
    name: /^Say something to Linden/,
  });
  expect(opener.textContent).toBe("");
  expect(opener.querySelector("[data-sprite]")).not.toBeNull();
  fireEvent.click(opener);
  await settled();
  const dialog = within(
    body().getByRole("dialog", { name: "Talking to Linden" }),
  );
  expect(
    document.activeElement === dialog.getByRole("textbox", { name: "Message" }),
  ).toBe(true);
  fireEvent.click(body().getByRole("button", { name: "Fold Linden's bubble" }));
  await settled();
  expect(
    document.activeElement ===
      body().getByRole("button", { name: "Say something to Linden" }),
  ).toBe(true);
});

test("on a narrow iPad window a full conversation puts its name in Tend's bar only while the bar is folded down to its one row; in a wider frame, beside the gardens, the name stays in the conversation", async () => {
  const nameShown = async (frameWidth: number) => {
    const scroll = fakeScroll();
    scroll.wide = 360;
    scroll.sizeOf = (element) =>
      element.firstElementChild?.hasAttribute("data-shell")
        ? { width: frameWidth, height: 800 }
        : null;
    mountedAs({
      ...ON_AN_IPAD,
      data: templated(fixture()),
      scroll: () => scroll,
    });
    await waitFor(() => expect(gardenLine(WREN)).not.toBeNull());
    fireEvent.click(gardenLine(WREN)!);
    await settled();
    fireEvent.click(
      body().getByRole("button", { name: /^Say something to Linden/ }),
    );
    await settled();
    const dialog = body().getByRole("dialog", { name: "Talking to Linden" });
    const name = document.querySelector("[data-bubble-name]");
    const where = [
      name?.textContent,
      name !== null && dialog.contains(name),
      name?.closest("[data-talk-head]") !== null,
    ];
    cleanup();
    return where;
  };
  expect([await nameShown(360), await nameShown(900)]).toEqual([
    ["Linden", false, true],
    ["Linden", true, false],
  ]);
});

test("on a narrow iPad window a full conversation keeps its step press in Tend's bar, and a press on it steps the conversation down so it no longer fills the window", async () => {
  const scroll = fakeScroll();
  scroll.wide = 360;
  scroll.sizeOf = (element) =>
    element.firstElementChild?.hasAttribute("data-shell")
      ? { width: 360, height: 800 }
      : null;
  mountedAs({
    ...ON_AN_IPAD,
    data: templated(fixture()),
    scroll: () => scroll,
  });
  await waitFor(() => expect(gardenLine(WREN)).not.toBeNull());
  fireEvent.click(gardenLine(WREN)!);
  await settled();
  fireEvent.click(
    body().getByRole("button", { name: /^Say something to Linden/ }),
  );
  await settled();
  const smaller = body().getByRole("button", { name: "Make it smaller" });
  const inBar = smaller.closest("[data-talk-head]") !== null;
  fireEvent.click(smaller);
  await settled();
  expect([
    inBar,
    document.querySelector("[data-phone-talk]") !== null,
    document.querySelector("[data-bubble] [data-bubble-name]") !== null,
  ]).toEqual([true, false, true]);
});

test("on a narrow iPad window a full conversation dragged down follows the finger with its name still in Tend's bar, and only the lifted finger makes it the card", async () => {
  const scroll = fakeScroll();
  scroll.wide = 360;
  scroll.tall = 700;
  scroll.sizeOf = (element) =>
    element.firstElementChild?.hasAttribute("data-shell")
      ? { width: 360, height: 800 }
      : null;
  mountedAs({
    ...ON_AN_IPAD,
    data: templated(fixture()),
    scroll: () => scroll,
  });
  await waitFor(() => expect(gardenLine(WREN)).not.toBeNull());
  fireEvent.click(gardenLine(WREN)!);
  await settled();
  fireEvent.click(
    body().getByRole("button", { name: /^Say something to Linden/ }),
  );
  await settled();
  const grip = document.querySelector<HTMLElement>('[data-grip="top"]')!;
  const seen = () => [
    document.querySelector("[data-phone-talk]") !== null,
    document.querySelector("[data-talk-head] [data-bubble-name]") !== null,
    document.querySelector<HTMLElement>("[data-bubble]")!.style.height,
    ["h-full!", "keyboard:h-full!"].filter((one) =>
      document.querySelector("[data-bubble]")!.classList.contains(one),
    ),
  ];
  const full = seen();
  const at = (clientY: number) => ({
    pointerId: 1,
    buttons: 1,
    clientX: 180,
    clientY,
    pointerType: "touch",
  });
  fireEvent.pointerDown(grip, { ...at(100), button: 0 });
  const held = [190, 101, 160].map((y) => {
    fireEvent.pointerMove(grip, at(y));
    return seen();
  });
  fireEvent.pointerUp(grip, at(160));
  await settled();
  expect([full, held, seen()]).toEqual([
    [true, true, "612px", ["h-full!", "keyboard:h-full!"]],
    [
      [true, true, "calc(100% - 90px)", []],
      [true, true, "calc(100% - 1px)", []],
      [true, true, "calc(100% - 60px)", []],
    ],
    [false, false, "552px", []],
  ]);
});

test("on an iPad a conversation that fills its pane fills it edge to edge in a wider frame too, and the Tendy's press row folds away on the eased frame instead of vanishing", async () => {
  const scroll = fakeScroll();
  scroll.wide = 360;
  scroll.sizeOf = (element) =>
    element.firstElementChild?.hasAttribute("data-shell")
      ? { width: 900, height: 800 }
      : null;
  mountedAs({
    ...ON_AN_IPAD,
    data: templated(fixture()),
    scroll: () => scroll,
  });
  await waitFor(() => expect(gardenLine(WREN)).not.toBeNull());
  fireEvent.click(gardenLine(WREN)!);
  await settled();
  fireEvent.click(
    body().getByRole("button", { name: /^Say something to Linden/ }),
  );
  await settled();
  const bubble = document.querySelector<HTMLElement>("[data-bubble]")!;
  const row = document.querySelector<HTMLElement>("[data-tendy-press-row]")!;
  const frame = bubble.parentElement!;
  expect([
    ["w-full!", "h-full!", "rounded-none"].every((one) =>
      bubble.classList.contains(one),
    ),
    frame.classList.contains("inset-0!"),
    row.hasAttribute("inert"),
    row.getAttribute("aria-hidden"),
    [frame, row].every((one) =>
      one.className.includes("motion-safe:duration-(--duration-glide)"),
    ),
  ]).toEqual([true, true, true, "true", true]);
});

test("on an iPad the keyboard lifts an inline reply into view without keeping that lift as the board's position", async () => {
  const scroll = fakeScroll();
  scroll.wide = 384;
  scroll.tall = 610;
  scroll.extent = { width: 336, height: 940 };
  scroll.boxOf = (one) => {
    if (one.tagName === "INPUT")
      return { x: 50, y: 420, width: 200, height: 44 };
    if (one.hasAttribute("data-board-dock"))
      return { x: 0, y: scroll.tall - 88, width: 384, height: 88 };
    return { x: 0, y: 0, width: 0, height: 0 };
  };
  mountedAs({
    ...ON_AN_IPAD,
    data: templated(fixture()),
    scroll: () => scroll,
  });
  await tendiesShown();
  await settled();
  const position = () =>
    document.querySelector<HTMLElement>("[data-board-column]")!.style.transform;
  const plots = within(document.querySelector<HTMLElement>("[data-plots]")!);
  fireEvent.wheel(document.querySelector("[data-conversation]")!, {
    deltaX: 0,
    deltaY: 75,
    deltaMode: 0,
  });
  await settled();
  const before = position();
  fireEvent.click(plots.getByRole("button", { name: "Message Moss" }));
  scroll.tall = 315;
  await act(async () => scroll.resize());
  expect(position()).not.toBe(before);
  fireEvent.click(
    plots.getByRole("button", { name: "Cancel message to Moss" }),
  );
  scroll.tall = 610;
  await act(async () => scroll.resize());
  expect(position()).toBe(before);
});

test("on an iPad a header reflow doesn't save a pan or strand the board half offscreen when the keyboard closes", async () => {
  const scroll = fakeScroll();
  scroll.wide = 384;
  scroll.tall = 610;
  scroll.extent = { width: 336, height: 940 };
  let top = 162;
  scroll.boxOf = (one) =>
    one.hasAttribute("data-conversation")
      ? { x: 0, y: top, width: scroll.wide, height: scroll.tall }
      : { x: 0, y: 0, width: 0, height: 0 };
  mountedAs({
    ...ON_AN_IPAD,
    data: templated(fixture()),
    scroll: () => scroll,
  });
  await waitFor(() =>
    expect(document.querySelector("[data-board-column]")).not.toBeNull(),
  );
  await settled();
  const position = () =>
    document.querySelector<HTMLElement>("[data-board-column]")!.style.transform;
  fireEvent.wheel(document.querySelector("[data-conversation]")!, {
    deltaX: 0,
    deltaY: 90,
    deltaMode: 0,
  });
  await settled();
  const before = position();
  top = 0;
  scroll.tall = 370;
  await act(async () => scroll.resize());
  expect(position()).toBe(before);
});

test("on an iPad removing a tall question never pins the next card below the bottom bar", async () => {
  const reed = TendyId.spelled("t-reed");
  const data = { ...templated(fixture()), drawn: [], pages: [] };
  const scroll = fakeScroll();
  scroll.wide = 380;
  scroll.tall = 530;
  scroll.extent = { width: 332, height: 760 };
  let after = false;
  scroll.boxOf = (one) => {
    if (one.hasAttribute("data-board-dock"))
      return { x: 0, y: 442, width: 380, height: 88 };
    if (one.hasAttribute("data-page-part"))
      return { x: 0, y: after ? 0 : 450, width: 332, height: 200 };
    if (one.hasAttribute("data-card"))
      return { x: 0, y: 0, width: 332, height: 438 };
    return { x: 0, y: 0, width: 0, height: 0 };
  };
  const client = mountedAs({
    ...ON_AN_IPAD,
    data: { ...data, asks: [{ ...data.asks[0]!, from: reed }] },
    scroll: () => scroll,
  });
  await waitFor(() => expect(gardenLine(reed)).not.toBeNull());
  fireEvent.click(gardenLine(reed)!);
  await settled();
  const camera = () =>
    document.querySelector<HTMLElement>("[data-board-column]")!.style.transform;
  expect(document.querySelector("[data-ask]")).not.toBeNull();
  expect(document.querySelector("[data-page-part]")).not.toBeNull();
  const before = camera();
  after = true;
  await act(async () => client.show({ ...data, asks: [] }));
  await settled();
  expect(document.querySelector("[data-ask]")).toBeNull();
  expect(camera()).toBe(before);
});
