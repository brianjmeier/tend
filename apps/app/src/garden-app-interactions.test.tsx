import "../test-support/dom";
import { afterEach, describe, expect, test } from "bun:test";
import { WINDOW_REACH } from "./kit/offered";
import { CARDS } from "./descriptions/canvas-holds";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import {
  answered,
  failed,
  type Scene,
  type Script,
} from "../../../packages/client/src/fake";
import { lines } from "../../../packages/kit/src/part";
import { KIT_VERSION } from "../../../packages/kit/src/version";
import { DATABASES_REGION as DATABASES } from "../../../toolkits/databases/fixtures";
import {
  GARDEN_TEMPLATE,
  HOME_TEMPLATE,
  LEAD_TEMPLATE,
  SAFETY_ON,
} from "../../../toolkits/board/index";
import {
  answersOf,
  questionsOf,
  withQuestions,
  addRegion,
  CallId,
  shippedBoard,
  ToolkitId,
  lockedBoard,
  PageId,
  RegionId,
  RoleId,
  TendyId,
  type Call,
  type Question,
  type Row,
  type TranscriptRow,
  type ViewAsked,
  tendJobListed,
} from "../../../packages/protocol/src/index";
import type { Data, Tendy } from "../../../packages/view/src/index";
import {
  BACKYARD,
  leftBehindFixture,
  CATALOGUE,
  fixture,
  planted,
  fixtureBodies,
  fromDevboxFixture,
  linkDownFixture,
  snoozedFixture,
} from "../../../packages/view/src/fake";
import { HOME_OPENING } from "./garden-app";
import { openingOf, type Opening, type OpenTab } from "./shell/tabs";
import {
  HOME,
  opened,
  split,
  workspaceOf,
  workspaceText,
} from "./shell/layout";
import { TOAST_MS } from "./kit/refusal";
import { FOCUS_RING } from "./kit/primitives";
import { frame, openMenu, tipSaid } from "../test-support/dom";
import { MAC } from "../test-support/screens";
import { bubbleOpened } from "../test-support/page";
import { answersBodies } from "../test-support/pages";
import { fakeScroll } from "../test-support/scroll";
import { HOME_RUNS } from "../test-support/home-runs";
import type { Builds, UpdateSnapshot, UpdatesPort } from "./updates/updates";
import { BUILDS_EVERY_MS } from "./updates/update-settings";
import {
  DUSK_OTTER,
  JUNIPER,
  MOSS,
  NOWHERE_OUTSIDE,
  NO_TRANSCRIPT,
  OWN_ASKS,
  REED,
  SPROUT,
  WREN,
  askIn,
  body,
  callsTo,
  canvas,
  clicked,
  describedAs,
  gardenLine,
  headed,
  lostLine,
  menuOf,
  mounted,
  mountedIn,
  mountedOn,
  mountedWide,
  mountedWith,
  narrowIn,
  outSeen,
  selected,
  sideTree,
  sprout,
  startTendy,
  strip,
  talk,
  talkedTo,
  tend,
  waited,
} from "../test-support/garden-app-harness";

afterEach(cleanup);

const fernAtRest = () => {
  const data = fixture();
  return {
    ...data,
    tendies: data.tendies.map((tendy) =>
      tendy.id === "t-fern"
        ? { ...tendy, state: { kind: "idle" as const } }
        : tendy,
    ),
  };
};

describe("the frame round the gardens", () => {
  const frameOf = () => document.querySelector("[data-shell]") as HTMLElement;
  const DESCRIBED =
    'root = Stack("stack", [Press("Ship it", "check", @Do("Ship the kitchen now."))])';
  const describing = (): Data => ({
    ...fixture(),
    descriptions: [{ tendy: MOSS, text: DESCRIBED, kit: 1 }],
  });

  test("the tree of gardens sits at its side under Home and Jump, the gardens in their tabs in its body, and the garden's Tendy in its corner", async () => {
    mounted({});
    const side = await body().findByRole("navigation", { name: "Gardens" });
    expect([
      within(side)
        .getByRole("button", { name: "Home" })
        .getAttribute("aria-current"),
      within(sideTree()).getByRole("treeitem", { name: "Moss" }) !== null,
    ]).toEqual(["page", true]);
    expect(
      within(body().getByRole("navigation", { name: "Gardens" })).getByRole(
        "button",
        { name: /^Jump/ },
      ),
    ).toBeDefined();
    expect(
      within(within(frameOf()).getByRole("main")).getByRole("tabpanel", {
        name: "Home",
      }),
    ).toBeDefined();
    expect(
      await within(frameOf()).findByRole("button", {
        name: "Say something to Juniper",
      }),
    ).toBeDefined();
  });

  test("Home's Tendy called Tendy is Tendy wherever its own name shows, and the place stays Home at the sidebar's head, in the path and in the tab", async () => {
    mountedIn(MOSS, {
      stream: [
        {
          ...fixture(),
          tendies: fixture().tendies.map((one) =>
            one.id === JUNIPER ? { ...one, name: "Tendy" } : one,
          ),
        },
      ],
      script: NO_TRANSCRIPT,
    });
    expect(
      await body().findByRole("navigation", { name: "Gardens" }),
    ).toBeDefined();
    const where = within(frameOf()).getByRole("navigation", {
      name: "Where you are",
    });
    expect(where.textContent).toBe("Home");
    fireEvent.click(body().getByRole("tab", { name: /^Home/ }));
    expect([
      within(
        document.querySelector<HTMLElement>("[data-side-home]")!,
      ).getAllByRole("button", { name: "Home" }).length,
      within(within(frameOf()).getByRole("main")).getAllByRole("tabpanel", {
        name: "Home",
      }).length,
    ]).toEqual([1, 1]);
    fireEvent.click(
      await within(frameOf()).findByRole("button", {
        name: "Say something to Tendy",
      }),
    );
    expect(
      body().getByRole("dialog", { name: "Talking to Tendy" }),
    ).toBeDefined();
    expect(
      within(sideTree()).queryByRole("treeitem", { name: "Tendy" }),
    ).toBeNull();
  });

  test("⌘F opens the garden's folded chat with the find field focused, and again in an open chat goes back to it", async () => {
    mountedIn(MOSS, { script: NO_TRANSCRIPT });
    await body().findByRole("button", { name: "Say something to Moss" });
    const field = () =>
      body().getByRole("searchbox", { name: "Find in messages" });
    fireEvent.keyDown(document.body, { key: "f", metaKey: true });
    await waitFor(() => expect(document.activeElement).toBe(field()));
    const message = within(
      body().getByRole("dialog", { name: "Talking to Moss" }),
    ).getByRole("textbox", { name: "Message" });
    message.focus();
    fireEvent.keyDown(message, { key: "f", metaKey: true });
    expect(document.activeElement).toBe(field());
  });

  test("⌘F in a chat shrunk to its message box gives it room for the conversation, and folding it afterwards leaves no find bar waiting", async () => {
    mountedIn(MOSS, { script: NO_TRANSCRIPT });
    fireEvent.click(
      await body().findByRole("button", { name: "Say something to Moss" }),
    );
    const talk = () =>
      within(body().getByRole("dialog", { name: "Talking to Moss" }));
    for (
      let step = 0;
      step < 4 && talk().queryByRole("log") !== null;
      step += 1
    )
      fireEvent.click(
        talk().getByRole("button", { name: /^Make it (smaller|bigger)$/ }),
      );
    const shrunk = talk().queryByRole("log");
    fireEvent.keyDown(document.body, { key: "f", metaKey: true });
    await waitFor(() =>
      expect(document.activeElement).toBe(talk().getByRole("searchbox")),
    );
    const shown = talk().queryByRole("log") !== null;
    fireEvent.click(talk().getByRole("button", { name: "Fold Moss's bubble" }));
    fireEvent.click(
      body().getByRole("button", { name: "Say something to Moss" }),
    );
    expect([shrunk, shown, talk().queryByRole("searchbox")]).toEqual([
      null,
      true,
      null,
    ]);
  });

  test("/find in a chat shrunk to its message box gives it room for the conversation", async () => {
    mountedIn(MOSS, { script: NO_TRANSCRIPT });
    fireEvent.click(
      await body().findByRole("button", { name: "Say something to Moss" }),
    );
    const talk = () =>
      within(body().getByRole("dialog", { name: "Talking to Moss" }));
    for (
      let step = 0;
      step < 4 && talk().queryByRole("log") !== null;
      step += 1
    )
      fireEvent.click(
        talk().getByRole("button", { name: /^Make it (smaller|bigger)$/ }),
      );
    const shrunk = talk().queryByRole("log");
    const message = talk().getByRole("textbox", { name: "Message" });
    fireEvent.change(message, { target: { value: "/find jam " } });
    fireEvent.keyDown(message, { key: "Enter" });
    await waitFor(() =>
      expect(document.activeElement).toBe(talk().getByRole("searchbox")),
    );
    const shown = talk().queryByRole("log") !== null;
    expect([shrunk, shown]).toEqual([null, true]);
  });

  test("a garden pressed in the tree opens its tab, and the path and the bar follow it", async () => {
    mounted({});
    fireEvent.click(
      within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }),
    );
    expect(selected()).toBe("Moss");
    const path = within(frameOf()).getByRole("navigation", {
      name: "Where you are",
    });
    expect(
      within(path)
        .getAllByRole("button")
        .map((step) => step.textContent),
    ).toEqual(["Home"]);
    expect(
      await within(frameOf()).findByRole("button", {
        name: "Say something to Moss",
      }),
    ).toBeDefined();
  });

  test("with Settings, Health, the kit, the archive or a terminal in view, no line says where you are and the tree marks no garden as where you are", async () => {
    const pages: readonly OpenTab[] = [
      { kind: "settings" },
      { kind: "health" },
      { kind: "kit" },
      { kind: "archive" },
      { kind: "terminal", tendy: MOSS },
    ];
    const said: (readonly string[])[] = [];
    for (const page of pages) {
      mountedOn({}, openingOf([page], page), { runs: [] });
      await waitFor(() =>
        expect(
          frameOf().querySelector('nav[aria-label="Gardens"]'),
        ).not.toBeNull(),
      );
      await act(async () => {});
      const path = frameOf().querySelector('nav[aria-label="Where you are"]');
      const gardenHere =
        frameOf()
          .querySelector('nav[aria-label="Gardens"]')!
          .querySelector('[role="treeitem"][aria-current="page"]') !== null;
      said.push([
        selected(),
        path === null ? "no path" : "a path",
        gardenHere ? "a garden here" : "no garden here",
      ]);
      cleanup();
    }
    expect(said).toEqual([
      ["Settings", "no path", "no garden here"],
      ["Health", "no path", "no garden here"],
      ["The kit", "no path", "no garden here"],
      ["Archive", "no path", "no garden here"],
      ["Terminal · Moss", "no path", "no garden here"],
    ]);
  });

  test("the bubble holds the garden's own conversation, and what is sent there reaches that Tendy", async () => {
    const { client } = mounted({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.say": () =>
          answered({ kind: "done", done: { delivered: true } }),
      },
    });
    fireEvent.click(
      within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }),
    );
    fireEvent.click(
      await within(frameOf()).findByRole("button", {
        name: "Say something to Moss",
      }),
    );
    const talk = body().getByRole("dialog", { name: "Talking to Moss" });
    expect(
      within(talk).getByRole("region", { name: "Conversation with Moss" }),
    ).toBeDefined();
    const box = (await within(talk).findByRole("textbox", {
      name: "Message",
    })) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "put jam on the shelf" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() =>
      expect(callsTo(client, "tendies.say")).toEqual([
        {
          tendy: MOSS,
          words: "put jam on the shelf",
          id: "id-1",
          goes: "now",
          files: [],
          pointed: [],
        },
      ]),
    );
  });

  test("on a far machine that holds Home while the machine that dials it has never connected, the page shows Home and what is sent reaches a Tendy", async () => {
    const data = fromDevboxFixture();
    const far: Data = {
      ...data,
      tendies: data.tendies.map((one) =>
        one.parent === null ? { ...one, machine: "devbox" } : one,
      ),
      machines: [
        {
          kind: "here",
          machine: "devbox",
          newHome: { kind: "runs", machine: "devbox" },
          unreached: null,
        },
        {
          kind: "notConnected",
          machine: "local",
          lastConnected: null,
          reach: { kind: "trying" },
          redials: false,
        },
      ],
    };
    const { client } = mounted({
      stream: [far],
      script: {
        ...NO_TRANSCRIPT,
        "tendies.say": () =>
          answered({ kind: "done", done: { delivered: true } }),
      },
    });
    fireEvent.click(
      within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }),
    );
    expect(document.querySelector("[data-home-out]")).toBeNull();
    fireEvent.click(
      await within(frameOf()).findByRole("button", {
        name: "Say something to Moss",
      }),
    );
    const box = (await within(
      body().getByRole("dialog", { name: "Talking to Moss" }),
    ).findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "put jam on the shelf" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() =>
      expect(callsTo(client, "tendies.say")).toEqual([
        {
          tendy: MOSS,
          words: "put jam on the shelf",
          id: "id-1",
          goes: "now",
          files: [],
          pointed: [],
        },
      ]),
    );
  });

  const homeAway = (movable: boolean): Data => {
    const data = fixture();
    const home = data.tendies.find((one) => one.parent === null)!;
    const gardens = data.tendies
      .filter((one) => one.parent === home.id)
      .map((one) => ({
        id: one.id,
        name: one.name,
        role: one.role,
        stands: one.id === MOSS ? ("here" as const) : ("faint" as const),
      }));
    return {
      ...data,
      tendies: data.tendies.map((one) =>
        one.parent === null ? { ...one, machine: "studio" } : one,
      ),
      machines: [
        {
          kind: "here",
          machine: "devbox",
          newHome: { kind: "runs", machine: "studio" },
          unreached: { on: "studio", gardens, movable },
        },
        {
          kind: "notConnected",
          machine: "studio",
          lastConnected: null,
          reach: {
            kind: "down",
            since: "2026-11-01T11:25:00.000Z",
            cause: "no route",
            alerting: true,
          },
          redials: true,
        },
      ],
    };
  };

  test("with Home out of reach and a copy of it kept here, Home stays open: its chat says it is the copy and takes words to send later, and Move Home here on it claims Home", async () => {
    const away = homeAway(true);
    const home = away.tendies.find((one) => one.parent === null)!;
    const { client } = mounted({
      stream: [away],
      script: {
        ...NO_TRANSCRIPT,
        "machines.links": () => answered([]),
        "tendies.say": () =>
          answered({ kind: "waits", call: "call-1", machine: "studio" }),
        "tendies.claimHome": () =>
          answered({ kind: "done", done: { claimed: "devbox" } }),
      },
    });
    await waitFor(sideTree);
    expect(document.querySelector("[data-home-out]")).toBeNull();
    fireEvent.click(
      await within(frameOf()).findByRole("button", {
        name: `Say something to ${home.name}`,
      }),
    );
    const talking = body().getByRole("dialog", {
      name: `Talking to ${home.name}`,
    });
    const copied = await within(talking).findByRole("alert");
    await act(
      async () =>
        void fireEvent.click(
          within(copied).getByRole("button", { name: "Move Home here" }),
        ),
    );
    const box = (await within(talking).findByRole("textbox", {
      name: "Message",
    })) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "put jam on the shelf" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() =>
      expect(callsTo(client, "tendies.say")).toEqual([
        {
          tendy: home.id,
          words: "put jam on the shelf",
          id: "id-1",
          goes: "now",
          files: [],
          pointed: [],
        },
      ]),
    );
    expect([copied.textContent, callsTo(client, "tendies.claimHome")]).toEqual([
      "studio is unreachable. This is Home as this machine last kept it, and what you send waits for studio.RetryMove Home here",
      [{}],
    ]);
  });

  test("with Home out of reach and no copy of it kept here, Home's machine rows to try again, the garden here opens and takes words, the other is faint, and nothing offers to move Home", async () => {
    const { client } = mounted({
      stream: [homeAway(false)],
      script: {
        ...NO_TRANSCRIPT,
        "machines.links": () => answered([]),
        "tendies.say": () =>
          answered({ kind: "done", done: { delivered: true } }),
      },
    });
    const out = await outSeen();
    const screen = document.querySelector<HTMLElement>("[data-home-out]")!;
    const stands = [
      ...screen.querySelectorAll<HTMLElement>("[data-out-garden]"),
    ].map((one) => [one.dataset.outGarden, one.dataset.stands]);
    expect([out, screen.dataset.moveHere, stands]).toEqual([
      {
        out: "unreached",
        newHome: "waits",
        rows: [["studio", "notConnected"]],
      },
      "none",
      [
        ["t-moss", "here"],
        ["t-fern", "faint"],
      ],
    ]);
    fireEvent.click(
      screen.querySelector<HTMLElement>('[data-out-garden="t-moss"]')!,
    );
    fireEvent.click(
      await within(frameOf()).findByRole("button", {
        name: "Say something to Moss",
      }),
    );
    const box = (await within(
      body().getByRole("dialog", { name: "Talking to Moss" }),
    ).findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "put jam on the shelf" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() =>
      expect(callsTo(client, "tendies.say")).toEqual([
        {
          tendy: MOSS,
          words: "put jam on the shelf",
          id: "id-1",
          goes: "now",
          files: [],
          pointed: [],
        },
      ]),
    );
  });

  test("a garden whose Tendy wrote a description is drawn from it, and a press there reaches that Tendy", async () => {
    const { client } = mounted({
      stream: [describing()],
      script: {
        ...NO_TRANSCRIPT,
        "gardens.press": () => answered({ kind: "done", done: { told: MOSS } }),
      },
    });
    fireEvent.click(
      within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }),
    );
    fireEvent.click(
      await within(within(frameOf()).getByRole("main")).findByRole("button", {
        name: "Ship it",
      }),
    );
    await waitFor(() =>
      expect(callsTo(client, "gardens.press")).toEqual([
        {
          tendy: MOSS,
          word: "Ship it",
          what: "Ship the kitchen now.",
          done: { kind: "pressed" },
        },
      ]),
    );
  });

  test("a garden whose description holds a SettingRow of Home draws it on its board naming Home, and a press on its switch asks settings.change for Home through the app client, never gardens.press", async () => {
    const landing = {
      setting: {
        id: "pr.landNeedsApproval",
        path: [],
        label: "A pull request lands only with an approval at its head",
        value: true,
        control: { kind: "toggle" },
      },
      heading: "Pull requests",
      job: tendJobListed("pullRequests"),
      chosen: false,
      from: { kind: "default" },
      above: { kind: "default" },
      critical: null,
      passes: null,
      aboveValue: true,
      default: true,
      items: null,
    };
    const { client } = mounted({
      stream: [
        {
          ...fixture(),
          descriptions: [
            {
              tendy: MOSS,
              text: 'root = Stack("stack", [SettingRow("home", "pr.landNeedsApproval")])',
              kit: KIT_VERSION,
            },
          ],
        },
      ],
      script: {
        ...NO_TRANSCRIPT,
        "settings.list": () => answered([landing, ...HOME_RUNS]),
        "settings.change": () =>
          answered({
            kind: "done",
            done: { changed: ["pr.landNeedsApproval"] },
          }),
      },
    });
    fireEvent.click(
      within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }),
    );
    const row = await waitFor(() => {
      const found = within(frameOf())
        .getByRole("main")
        .querySelector<HTMLElement>(
          '[data-setting-row="pr.landNeedsApproval"]',
        );
      if (found === null) throw new Error("the row is not drawn yet");
      return found;
    });
    fireEvent.click(
      await within(row).findByRole("switch", {
        name: "A pull request lands only with an approval at its head",
      }),
    );
    await waitFor(() =>
      expect(callsTo(client, "settings.change")).toEqual([
        {
          garden: JUNIPER,
          changes: [{ id: "pr.landNeedsApproval", value: false, was: null }],
        },
      ]),
    );
    expect([
      within(row).queryByText("Home") !== null,
      callsTo(client, "gardens.press"),
    ]).toEqual([true, []]);
  });

  test("a press on a critical SettingRow on a garden's board asks first over that garden's panel alone, and writes nothing until Change", async () => {
    const landing = {
      setting: {
        id: "pr.landNeedsApproval",
        path: [],
        label: "Landing",
        value: true,
        control: { kind: "toggle" },
      },
      heading: "Pull requests",
      job: tendJobListed("pullRequests"),
      chosen: false,
      from: { kind: "default" },
      above: { kind: "default" },
      critical: { why: "it decides when a pull request lands", runs: "never" },
      passes: null,
      aboveValue: true,
      default: true,
      items: null,
    };
    const { client } = mounted({
      stream: [
        {
          ...fixture(),
          descriptions: [
            {
              tendy: MOSS,
              text: 'root = Stack("stack", [SettingRow("home", "pr.landNeedsApproval")])',
              kit: KIT_VERSION,
            },
          ],
        },
      ],
      script: {
        ...NO_TRANSCRIPT,
        "settings.list": () => answered([landing, ...HOME_RUNS]),
        "settings.change": () =>
          answered({
            kind: "done",
            done: { changed: ["pr.landNeedsApproval"] },
          }),
      },
    });
    fireEvent.click(
      within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }),
    );
    fireEvent.click(
      await within(within(frameOf()).getByRole("main")).findByRole("switch", {
        name: "Landing",
      }),
    );
    const asking = await within(frameOf()).findByRole("alertdialog", {
      name: "Change Landing in Home to Off?",
    });
    expect([
      asking.closest("[data-dimmed]")?.getAttribute("data-dimmed"),
      callsTo(client, "settings.change"),
    ]).toEqual(["garden", []]);
  });

  test("a press the daemon refuses says why in the strip", async () => {
    mounted({
      stream: [describing()],
      script: {
        ...NO_TRANSCRIPT,
        "gardens.press": () =>
          answered({
            kind: "refused",
            refusal: {
              kind: { kind: "denied" },
              why: "That press is not in Moss's description any more.",
            },
          }),
      },
    });
    fireEvent.click(
      within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }),
    );
    fireEvent.click(
      await within(within(frameOf()).getByRole("main")).findByRole("button", {
        name: "Ship it",
      }),
    );
    await waitFor(() =>
      expect(strip()?.textContent).toContain(
        "That press is not in Moss's description any more.",
      ),
    );
  });

  test("a Tendy's Overlay dims only its garden's panel, and Esc or a press on the dim puts it away until its text changes, still telling the Tendy", async () => {
    const covering =
      'root = Stack("stack", [Overlay("Tend needs you to sign in again", @Do("closed"), [Text("Your session expired.")])])';
    const { client } = mounted({
      stream: [
        {
          ...fixture(),
          descriptions: [{ tendy: MOSS, text: covering, kit: 1 }],
        },
      ],
      script: {
        ...NO_TRANSCRIPT,
        "gardens.press": () => answered({ kind: "done", done: { told: MOSS } }),
      },
    });
    fireEvent.click(
      within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }),
    );
    const dialog = await body().findByRole("dialog", {
      name: "Tend needs you to sign in again",
    });
    const dim = dialog.closest<HTMLElement>("[data-dimmed]")!;
    expect(dim.getAttribute("data-dimmed")).toBe("garden");
    // The content wrapper begins below the header padding. A backdrop
    // placed inside it leaves the top of the garden's controls exposed.
    expect(
      dim.parentElement?.matches('[role="tabpanel"][data-described]'),
    ).toBe(true);
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(
      body().queryByRole("dialog", { name: "Tend needs you to sign in again" }),
    ).toBeNull();
    await waitFor(() =>
      expect(callsTo(client, "gardens.press")).toHaveLength(1),
    );
    expect(
      within(sideTree()).getByRole("treeitem", { name: "Moss" }),
    ).toBeDefined();
  });

  test("a Tendy's Overlay put away by a press on the dim comes back once its description's text changes", async () => {
    const covering = (said: string) =>
      `root = Stack("stack", [Overlay("${said}", @Do("closed"), [Text("Here.")])])`;
    const { client } = mounted({
      stream: [
        {
          ...fixture(),
          descriptions: [{ tendy: MOSS, text: covering("First"), kit: 1 }],
        },
      ],
      script: {
        ...NO_TRANSCRIPT,
        "gardens.press": () => answered({ kind: "done", done: { told: MOSS } }),
      },
    });
    fireEvent.click(
      within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }),
    );
    const dialog = await body().findByRole("dialog", { name: "First" });
    fireEvent.click(dialog.closest<HTMLElement>("[data-dimmed]")!);
    expect(body().queryByRole("dialog", { name: "First" })).toBeNull();
    await waitFor(() =>
      expect(callsTo(client, "gardens.press")).toHaveLength(1),
    );
    act(() =>
      client.show({
        ...fixture(),
        descriptions: [{ tendy: MOSS, text: covering("Second"), kit: 1 }],
      }),
    );
    expect(await body().findByRole("dialog", { name: "Second" })).toBeDefined();
  });

  test("a Theme in a Tendy's description seats nothing, its Tendy stands once in its corner, and H opens that one bubble", async () => {
    const seating = 'root = Stack("stack", [Theme()])';
    mounted({
      stream: [
        {
          ...fixture(),
          descriptions: [{ tendy: MOSS, text: seating, kit: 1 }],
        },
      ],
      script: NO_TRANSCRIPT,
    });
    fireEvent.click(
      within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }),
    );
    const main = within(frameOf()).getByRole("main");
    await within(main).findByRole("button", { name: "Say something to Moss" });
    expect(
      within(main).getAllByRole("button", { name: "Say something to Moss" }),
    ).toHaveLength(1);
    expect(
      within(main).queryByRole("button", { name: /^(Dark|Light)$/ }),
    ).toBeNull();
    act(() => {
      fireEvent.keyDown(document.body, { key: "h" });
    });
    const talk = body().getAllByRole("dialog", { name: "Talking to Moss" });
    expect(talk).toHaveLength(1);
    expect(
      within(talk[0]!).getByRole("region", { name: "Conversation with Moss" }),
    ).toBeDefined();
  });

  test("an Outlet in a Tendy's description seats nothing, so the garden is drawn once", async () => {
    const seating =
      'root = Stack("stack", [Press("Ship it", "check", @Do("Ship the kitchen now.")), Outlet()])';
    mounted({
      stream: [
        {
          ...fixture(),
          descriptions: [{ tendy: MOSS, text: seating, kit: 1 }],
        },
      ],
      script: NO_TRANSCRIPT,
    });
    fireEvent.click(
      within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }),
    );
    await within(within(frameOf()).getByRole("main")).findByRole("button", {
      name: "Ship it",
    });
    expect(frameOf().querySelectorAll("[data-described]")).toHaveLength(1);
    expect(
      within(frameOf()).getAllByRole("button", { name: "Ship it" }),
    ).toHaveLength(1);
  });
});

describe("what waits on the person in the garden in view is always drawn", () => {
  const FERN = TendyId.spelled("t-fern");
  const WREN = TendyId.spelled("t-tidal-wren");
  const main = () =>
    within(document.querySelector<HTMLElement>("[data-shell]")!).getByRole(
      "main",
    );
  const shown = (data: Data, descriptions: Data["descriptions"]): Data => ({
    ...data,
    descriptions,
  });

  test("the templates draw every region: Home's Databases by the Listed they hold for it, and Moss's Plan that nothing else in them draws", async () => {
    mounted({
      stream: [
        shown(fixture(), [
          { tendy: JUNIPER, text: HOME_TEMPLATE, kit: 1 },
          { tendy: MOSS, text: GARDEN_TEMPLATE, kit: 1 },
        ]),
      ],
    });
    await waitFor(() =>
      expect(
        within(main()).queryByRole("region", { name: "Databases" }) === null,
      ).toBe(false),
    );
    expect(
      main().querySelector('[data-region-part="databases"]') === null,
    ).toBe(true);
    cleanup();
    mountedIn(MOSS, {
      stream: [
        shown(fixture(), [{ tendy: MOSS, text: GARDEN_TEMPLATE, kit: 1 }]),
      ],
    });
    await waitFor(() =>
      expect(main().querySelector('[data-region-part="plan"]')).not.toBeNull(),
    );
  });

  test("a change proposed to a region a template's own part draws says what it changes", async () => {
    mountedIn(FERN, {
      stream: [
        shown(fixture(), [{ tendy: FERN, text: GARDEN_TEMPLATE, kit: 1 }]),
      ],
    });
    const change = await waitFor(() =>
      main().querySelector<HTMLElement>('[data-proposals="canvas"]')!,
    );
    expect(change.textContent).toBe('Proposed by Fern · removes "Page"');
  });

  test("a description that draws only its own words still draws its garden's question and its regions after it", async () => {
    mountedIn(WREN, {
      stream: [
        shown(fixture(), [
          {
            tendy: WREN,
            text: 'root = Stack("stack", [Markdown("My PR dashboard")])',
            kit: 1,
          },
        ]),
      ],
    });
    expect(await within(main()).findByText("My PR dashboard")).toBeDefined();
    expect(
      within(main()).getByRole("heading", {
        name: "Cap per endpoint, or per plan?",
      }),
    ).toBeDefined();
  });
});

describe("the design's keys", () => {
  const frameOf = () => document.querySelector("[data-shell]") as HTMLElement;
  const gardenOf = () =>
    frameOf().querySelector("[data-shell-body]") as HTMLElement;
  const PLOTS = lines(
    'root = Stack("stack", [moss, fern])',
    'moss = Plot("t-moss", [Tie("waits for the rate limiter to land", "t-reed")])',
    'fern = Plot("t-fern", [])',
  );
  const plotted = (): Data => ({
    ...fixture(),
    descriptions: [{ tendy: JUNIPER, text: PLOTS, kit: 1 }],
  });
  const pressed = async (key: string, target: Element = document.body) =>
    act(async () => void fireEvent.keyDown(target, { key }));
  const placed = (element: Element, left: number, top: number) => {
    Object.assign(element, {
      getBoundingClientRect: () => ({
        left,
        top,
        right: left + 300,
        bottom: top + 200,
        width: 300,
        height: 200,
        x: left,
        y: top,
      }),
    });
  };
  const plots = async () => {
    await waitFor(() =>
      expect(gardenOf().querySelectorAll("article[data-stop]")).toHaveLength(2),
    );
    const [moss, fern] = [
      ...gardenOf().querySelectorAll<HTMLElement>("article[data-stop]"),
    ];
    placed(moss!, 0, 0);
    placed(fern!, 320, 0);
    for (const line of gardenOf().querySelectorAll("button[data-stop]"))
      placed(line, 10, 120);
    viewed(0);
    return { moss: moss!, fern: fern! };
  };
  const viewed = (top: number) => {
    Object.assign(gardenOf(), {
      getBoundingClientRect: () => ({
        left: 0,
        top,
        right: 1200,
        bottom: top + 800,
        width: 1200,
        height: 800,
        x: 0,
        y: top,
      }),
    });
  };

  test("H opens the bubble as pressing the Tendy does, C opens the start, K the kit and / the jump", async () => {
    mounted({ script: NO_TRANSCRIPT });
    await waitFor(() =>
      within(frameOf()).getByRole("button", {
        name: "Say something to Juniper",
      }),
    );
    await pressed("h");
    expect(
      body().getByRole("dialog", { name: "Talking to Juniper" }),
    ).toBeDefined();
    fireEvent.click(
      within(frameOf()).getAllByRole("button", {
        name: "Fold Juniper's bubble",
      })[0]!,
    );
    expect(
      body().queryByRole("dialog", { name: "Talking to Juniper" }),
    ).toBeNull();
    await pressed("c", gardenOf());
    expect(
      body().getByRole("region", { name: "New Tendy in Home" }),
    ).toBeDefined();
    fireEvent.click(
      within(
        body().getByRole("region", { name: "New Tendy in Home" }),
      ).getByRole("button", { name: /Cancel/ }),
    );
    await pressed("/", gardenOf());
    expect(
      body().getByRole("dialog", {
        name: "Jump to a garden, a Tendy or a setting",
      }),
    ).toBeDefined();
    await pressed(
      "Escape",
      body().getByRole("combobox", {
        name: "Jump to a garden, a Tendy or a setting",
      }),
    );
    await pressed("k", gardenOf());
    expect(selected()).toBe("The kit");
  });

  test("in a narrow bubble a Tendy's questions above the composer scroll and give way, so the composer is never pushed out of a short bubble", async () => {
    narrowIn(TendyId.spelled("t-tidal-wren"), { script: NO_TRANSCRIPT });
    await waitFor(() =>
      within(frameOf()).getByRole("button", {
        name: "Say something to Linden",
      }),
    );
    await pressed("h");
    const talk = body().getByRole("dialog", { name: "Talking to Linden" });
    const asks = await waitFor(() =>
      talk.querySelector<HTMLElement>("[data-conversation-asks]")!,
    );
    const fixed: string[] = [];
    for (
      let at =
        talk.querySelector<HTMLElement>("[data-composer]")!.parentElement;
      at !== null && at !== talk;
      at = at.parentElement
    )
      if (at.className.split(" ").includes("flex-none")) fixed.push(at.tagName);
    expect([
      fixed,
      asks.className.split(" ").includes("overflow-y-auto"),
    ]).toEqual([[], true]);
  });

  test("in the bubble only the transcript scrolls: the composer stays at the bubble's foot however little room the keyboard leaves", async () => {
    mounted({ script: NO_TRANSCRIPT });
    await waitFor(() =>
      within(frameOf()).getByRole("button", {
        name: "Say something to Juniper",
      }),
    );
    await pressed("h");
    const talk = body().getByRole("dialog", { name: "Talking to Juniper" });
    const composer = await waitFor(() =>
      talk.querySelector<HTMLElement>("[data-composer-column]")!,
    );
    const scrollers: string[] = [];
    for (
      let at = composer.parentElement;
      at !== null && at !== talk;
      at = at.parentElement
    )
      if (at.className.split(" ").includes("overflow-y-auto"))
        scrollers.push(at.tagName);
    expect([
      scrollers,
      talk
        .querySelector('[role="log"]')!
        .className.split(" ")
        .includes("overflow-y-auto"),
    ]).toEqual([[], true]);
  });

  test("[ turns the gardens at the side away from what the width gives and back, as the collapse glyph and the pin in the sidebar that comes in do", async () => {
    const { clock, scroll } = mounted({ script: NO_TRANSCRIPT });
    await waitFor(frameOf);
    await act(async () => {
      scroll.wide = MAC.width;
      scroll.resize();
    });
    const side = () =>
      frameOf().querySelector("[data-side]")!.getAttribute("data-side");
    const seen: (string | null)[] = [];
    await pressed("[", gardenOf());
    seen.push(side());
    await pressed("[", gardenOf());
    seen.push(side());
    fireEvent.click(
      within(frameOf()).getByRole("button", { name: "Collapse the sidebar" }),
    );
    seen.push(side());
    await act(
      async () =>
        void fireEvent.transitionEnd(
          within(frameOf()).getByRole("navigation", { name: "Gardens" }),
        ),
    );
    await act(
      async () =>
        void fireEvent.pointerMove(
          frameOf().querySelector<HTMLElement>("[data-shell-pane]")!,
        ),
    );
    await act(
      async () =>
        void fireEvent.pointerOver(
          frameOf().querySelector<HTMLElement>("[data-side-edge]")!,
        ),
    );
    await waited(clock, 120);
    fireEvent.click(
      within(frameOf()).getByRole("button", { name: "Keep the sidebar open" }),
    );
    seen.push(side());
    expect(seen).toEqual(["turned", "by width", "turned", "by width"]);
  });

  test("arrows move between the plots by where they sit, and L goes along the focused one's tie", async () => {
    mounted({ stream: [plotted()], script: NO_TRANSCRIPT });
    const { moss, fern } = await plots();
    await pressed("ArrowDown", gardenOf());
    expect(document.activeElement).toBe(moss);
    await pressed("ArrowRight", moss);
    expect(document.activeElement).toBe(fern);
    await pressed("ArrowLeft", fern);
    expect(document.activeElement).toBe(moss);
    await pressed("l", moss);
    expect(selected()).toBe("Thistle");
  });

  test("with nothing focused and every stop scrolled out of view, an arrow is left to the page to scroll", async () => {
    mounted({ stream: [plotted()], script: NO_TRANSCRIPT });
    await plots();
    viewed(2000);
    const left = await act(async () =>
      fireEvent.keyDown(gardenOf(), { key: "ArrowDown" }),
    );
    expect([left, document.activeElement]).toEqual([true, document.body]);
  });

  test("inside an ask the single keys are the ask's: C and R open nothing", async () => {
    const WREN = TendyId.spelled("t-tidal-wren");
    mountedIn(WREN, {
      stream: [
        {
          ...fixture(),
          descriptions: [{ tendy: WREN, text: GARDEN_TEMPLATE, kit: 1 }],
        },
      ],
      script: NO_TRANSCRIPT,
    });
    const option = await within(gardenOf()).findByRole("radio", {
      name: /Per plan/,
    });
    option.focus();
    await pressed("c", option);
    await pressed("r", option);
    expect(body().queryByRole("dialog")).toBeNull();
  });

  test("Enter steps into the focused plot", async () => {
    mounted({ stream: [plotted()], script: NO_TRANSCRIPT });
    const { fern } = await plots();
    fern.focus();
    await pressed("Enter", fern);
    expect(selected()).toBe("Fern");
  });

  test.each([
    ["Linden", "Linden", "Question: Cap per endpoint, or per plan?"],
    ["Willow", "Willow", null],
  ])(
    "Enter on %s's card, grouped by its state, opens its first question, or its garden when it has none",
    async (name, garden, question) => {
      mountedIn(MOSS, {
        stream: [
          describedAs(
            fixture(),
            MOSS,
            'root = Stack("stack", [Tendies("Working here")])',
          ),
        ],
        script: NO_TRANSCRIPT,
      });
      await waitFor(frameOf);
      const card = within(gardenOf())
        .getByRole("heading", { name })
        .closest<HTMLElement>("article")!;
      card.focus();
      await pressed("Enter", card);
      const on = document.activeElement!;
      expect([
        selected(),
        on.hasAttribute("data-question") ? on.getAttribute("aria-label") : null,
      ]).toEqual([garden, question]);
    },
  );

  test("an arrow with no stop in the garden is left alone, so the page scrolls", async () => {
    mountedIn(DUSK_OTTER, {
      stream: [
        describedAs(
          fixture(),
          DUSK_OTTER,
          'root = Stack("stack", [Markdown("Nothing to step through.")])',
        ),
      ],
      script: NO_TRANSCRIPT,
    });
    await waitFor(frameOf);
    expect(gardenOf().querySelectorAll("[data-stop]")).toHaveLength(0);
    expect(fireEvent.keyDown(gardenOf(), { key: "ArrowDown" })).toBe(true);
    expect(fireEvent.keyDown(document.body, { key: "ArrowUp" })).toBe(true);
  });

  test("an arrow with no stop that way is left alone, and focus stays", async () => {
    mounted({ stream: [plotted()], script: NO_TRANSCRIPT });
    const { moss, fern } = await plots();
    moss.focus();
    expect(fireEvent.keyDown(moss, { key: "ArrowUp" })).toBe(true);
    expect(document.activeElement).toBe(moss);
    fern.focus();
    expect(fireEvent.keyDown(fern, { key: "ArrowRight" })).toBe(true);
    expect(document.activeElement).toBe(fern);
  });

  test("a control in the garden that uses arrows keeps them: a slider, a select, a radio group, a tab list and a scrolled region", async () => {
    mounted({ stream: [plotted()], script: NO_TRANSCRIPT });
    const { moss } = await plots();
    const held = document.createElement("div");
    held.innerHTML =
      '<input type="range" /><select><option>a</option><option>b</option></select><div role="radiogroup"><button role="radio">a</button></div><div role="tablist"><button role="tab">a</button></div><div tabindex="0" data-scrolled style="overflow:auto">long</div>';
    moss.append(held);
    for (const control of [
      held.querySelector("input")!,
      held.querySelector("select")!,
      held.querySelector('[role="radio"]')!,
      held.querySelector('[role="tab"]')!,
      held.querySelector("[data-scrolled]")!,
    ]) {
      (control as HTMLElement).focus();
      expect([
        control.outerHTML.slice(0, 24),
        fireEvent.keyDown(control, { key: "ArrowDown" }),
        fireEvent.keyDown(control, { key: "ArrowRight" }),
      ]).toEqual([control.outerHTML.slice(0, 24), true, true]);
      expect(document.activeElement).toBe(control as HTMLElement);
    }
  });

  test("Space opens a focused stop, and anywhere else it is left alone so the page scrolls", async () => {
    mounted({ stream: [plotted()], script: NO_TRANSCRIPT });
    const { fern } = await plots();
    expect(fireEvent.keyDown(gardenOf(), { key: " " })).toBe(true);
    const scrolled = document.createElement("div");
    scrolled.tabIndex = 0;
    gardenOf().append(scrolled);
    scrolled.focus();
    expect(fireEvent.keyDown(scrolled, { key: " " })).toBe(true);
    fern.focus();
    await pressed(" ", fern);
    expect(selected()).toBe("Fern");
  });

  test("Space or Enter on a stop with nothing to open is left alone", async () => {
    mounted({ stream: [plotted()], script: NO_TRANSCRIPT });
    const { fern } = await plots();
    fern.querySelector("[data-opens]")!.remove();
    fern.focus();
    expect(fireEvent.keyDown(fern, { key: " " })).toBe(true);
    expect(fireEvent.keyDown(fern, { key: "Enter" })).toBe(true);
  });

  test("T goes to the next line that needs you, and on round; N does nothing", async () => {
    mounted({ stream: [plotted()], script: NO_TRANSCRIPT });
    await plots();
    const needs = [...gardenOf().querySelectorAll<HTMLElement>("[data-need]")];
    expect(needs.length).toBeGreaterThan(1);
    await pressed("n", gardenOf());
    expect(document.activeElement).not.toBe(needs[0]!);
    await pressed("t", gardenOf());
    expect(document.activeElement).toBe(needs[0]!);
    await pressed("t", needs[0]!);
    expect(document.activeElement).toBe(needs[1]!);
  });

  test("on a page that is no garden no Tendy stands to talk to, and Esc there stops no run", async () => {
    const working = {
      ...fixture(),
      tendies: fixture().tendies.map((one) =>
        one.id === JUNIPER
          ? {
              ...one,
              state: {
                kind: "working" as const,
                verb: "tidying",
                silentFor: null,
              },
            }
          : one,
      ),
    };
    const { client } = mounted({
      stream: [working],
      script: {
        ...NO_TRANSCRIPT,
        "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }),
      },
    });
    await waitFor(() =>
      within(frameOf()).getByRole("navigation", { name: "Gardens" }),
    );
    await act(
      async () =>
        void fireEvent.keyDown(document.body, { key: ",", metaKey: true }),
    );
    await waitFor(() => expect(selected()).toBe("Settings"));
    expect(
      within(frameOf()).queryByRole("button", {
        name: "Say something to Juniper",
      }),
    ).toBeNull();
    await pressed("Escape");
    expect(callsTo(client, "tendies.stop")).toEqual([]);
  });

  test("the app's own toast sits in the frame over the garden, never inside the bubble, and takes no room from the frame", async () => {
    const REFUSING =
      'root = Stack("stack", [Press("Ship it", "check", @Do("Ship the kitchen now."))])';
    mounted({
      stream: [
        {
          ...fixture(),
          descriptions: [{ tendy: MOSS, text: REFUSING, kit: 1 }],
        },
      ],
      script: {
        ...NO_TRANSCRIPT,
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
    fireEvent.click(
      within(
        await waitFor(() =>
          within(
            within(frameOf()).getByRole("navigation", { name: "Gardens" }),
          ).getByRole("tree", { name: "Gardens" }),
        ),
      ).getByRole("treeitem", { name: "Moss" }),
    );
    fireEvent.click(
      await within(gardenOf()).findByRole("button", { name: "Ship it" }),
    );
    await waitFor(() => expect(strip()).not.toBeNull());
    const place = strip()!.closest<HTMLElement>("[data-notice-place]")!;
    expect([
      place.classList.contains("absolute"),
      place.classList.contains("pointer-events-none"),
      strip()!.closest("[data-bubble]"),
      strip()!
        .querySelector<HTMLElement>('[role="status"]')!
        .classList.contains("pointer-events-auto"),
    ]).toEqual([true, true, null, true]);
  });

  test("a toast owns Esc while it is open: Esc puts it away and stops no run", async () => {
    const REFUSING =
      'root = Stack("stack", [Press("Ship it", "check", @Do("Ship the kitchen now."))])';
    const { client } = mounted({
      stream: [
        {
          ...fixture(),
          descriptions: [{ tendy: MOSS, text: REFUSING, kit: 1 }],
        },
      ],
      script: {
        ...NO_TRANSCRIPT,
        "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }),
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
    fireEvent.click(
      within(
        await waitFor(() =>
          within(
            within(frameOf()).getByRole("navigation", { name: "Gardens" }),
          ).getByRole("tree", { name: "Gardens" }),
        ),
      ).getByRole("treeitem", { name: "Moss" }),
    );
    fireEvent.click(
      await within(gardenOf()).findByRole("button", { name: "Ship it" }),
    );
    await waitFor(() =>
      expect(strip()?.textContent).toContain(
        "That press is not here any more.",
      ),
    );
    await pressed("Escape");
    expect(strip()).toBeNull();
    expect(callsTo(client, "tendies.stop")).toEqual([]);
  });

  test("Esc stops a live run first; with nothing running it steps out to the garden around", async () => {
    const { client } = mounted({
      stream: [fernAtRest()],
      script: {
        ...NO_TRANSCRIPT,
        "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }),
      },
    });
    fireEvent.click(
      within(
        await waitFor(() =>
          within(
            within(frameOf()).getByRole("navigation", { name: "Gardens" }),
          ).getByRole("tree", { name: "Gardens" }),
        ),
      ).getByRole("treeitem", { name: "Moss" }),
    );
    await pressed("Escape", gardenOf());
    await waitFor(() =>
      expect(callsTo(client, "tendies.stop")).toEqual([{ tendy: MOSS }]),
    );
    expect(selected()).toBe("Moss");
    fireEvent.click(
      within(
        within(
          within(frameOf()).getByRole("navigation", { name: "Gardens" }),
        ).getByRole("tree", { name: "Gardens" }),
      ).getByRole("treeitem", { name: "Fern" }),
    );
    await pressed("Escape", gardenOf());
    expect(selected()).toBe("Home");
    expect(callsTo(client, "tendies.stop")).toHaveLength(1);
  });

  test("Esc while Moss's stop is under way goes on down its ladder: the selected card clears, then Esc steps out to the garden above, and no second stop is sent", async () => {
    const { client } = mounted({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }),
      },
    });
    fireEvent.click(
      within(
        await waitFor(() =>
          within(
            within(frameOf()).getByRole("navigation", { name: "Gardens" }),
          ).getByRole("tree", { name: "Gardens" }),
        ),
      ).getByRole("treeitem", { name: "Moss" }),
    );
    await pressed("Escape", gardenOf());
    await waitFor(() =>
      expect(callsTo(client, "tendies.stop")).toEqual([{ tendy: MOSS }]),
    );
    const card = await waitFor(() =>
      gardenOf().querySelector<HTMLElement>("[data-card]")!,
    );
    fireEvent.click(card);
    await pressed("Escape", card);
    const cleared = gardenOf().querySelector("[data-selected]");
    await pressed("Escape", gardenOf());
    expect([
      cleared,
      selected(),
      callsTo(client, "tendies.stop").length,
    ]).toEqual([null, "Home", 1]);
  });

  test("Esc clears a selected card before it stops Moss's run; the next Esc stops it", async () => {
    const { client } = mounted({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }),
      },
    });
    fireEvent.click(
      within(
        await waitFor(() =>
          within(
            within(frameOf()).getByRole("navigation", { name: "Gardens" }),
          ).getByRole("tree", { name: "Gardens" }),
        ),
      ).getByRole("treeitem", { name: "Moss" }),
    );
    const card = await waitFor(() =>
      gardenOf().querySelector<HTMLElement>("[data-card]")!,
    );
    fireEvent.click(card);
    const chosen = card.hasAttribute("data-selected");
    await pressed("Escape", card);
    expect([
      chosen,
      gardenOf().querySelector("[data-selected]"),
      callsTo(client, "tendies.stop"),
    ]).toEqual([true, null, []]);
    await pressed("Escape", gardenOf());
    await waitFor(() =>
      expect(callsTo(client, "tendies.stop")).toEqual([{ tendy: MOSS }]),
    );
  });

  const selectedInMoss = async () => {
    fireEvent.click(
      within(
        await waitFor(() =>
          within(
            within(frameOf()).getByRole("navigation", { name: "Gardens" }),
          ).getByRole("tree", { name: "Gardens" }),
        ),
      ).getByRole("treeitem", { name: "Moss" }),
    );
    const card = await waitFor(() =>
      gardenOf().querySelector<HTMLElement>("[data-card]")!,
    );
    fireEvent.click(card);
    return card;
  };

  test("with a card selected and the focus on Moss's press with the bubble open, Esc folds the bubble and the card stays selected; the next Esc clears it", async () => {
    const resting = {
      ...fixture(),
      tendies: fixture().tendies.map((one) =>
        one.id === MOSS ? { ...one, state: { kind: "idle" as const } } : one,
      ),
    };
    mounted({ stream: [resting], script: NO_TRANSCRIPT });
    const card = await selectedInMoss();
    fireEvent.click(
      await within(frameOf()).findByRole("button", {
        name: "Say something to Moss",
      }),
    );
    await waitFor(() =>
      body().getByRole("dialog", { name: "Talking to Moss" }),
    );
    const press = frameOf().querySelector<HTMLElement>("[data-tendy-press]")!;
    press.focus();
    await pressed("Escape", press);
    const folded = [
      body().queryByRole("dialog", { name: "Talking to Moss" }) !== null,
      card.hasAttribute("data-selected"),
    ];
    await pressed("Escape", press);
    expect([folded, card.hasAttribute("data-selected"), selected()]).toEqual([
      [false, true],
      false,
      "Moss",
    ]);
  });

  test("Esc in the bubble's / menu closes the menu and leaves the card selected; an Esc on the card then clears it", async () => {
    mounted({});
    const card = await selectedInMoss();
    const box = (await within(talk()).findByRole("textbox", {
      name: "Message",
    })) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "/" } });
    const menu = () =>
      document.querySelector('[role="listbox"][aria-label="Commands"]') !==
      null;
    const opened = menu();
    await pressed("Escape", box);
    const after = [menu(), card.hasAttribute("data-selected")];
    await pressed("Escape", card);
    expect([opened, after, card.hasAttribute("data-selected")]).toEqual([
      true,
      [false, true],
      false,
    ]);
  });

  test("Esc in a Tendy's rename field cancels the rename and leaves the card selected; the next Esc clears it", async () => {
    const { client } = mounted({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.rename": () =>
          answered({ kind: "done", done: { renamed: true } }),
      },
    });
    const card = await selectedInMoss();
    await menuOf(gardenLine(MOSS), "Rename");
    const box = within(gardenLine(MOSS)).getByRole("textbox", {
      name: "Tendy name",
    });
    fireEvent.change(box, { target: { value: "Moss two" } });
    await pressed("Escape", box);
    const after = [
      gardenLine(MOSS).querySelector("input") !== null,
      callsTo(client, "tendies.rename"),
      card.hasAttribute("data-selected"),
    ];
    await pressed("Escape", document.activeElement ?? document.body);
    expect([after, card.hasAttribute("data-selected")]).toEqual([
      [false, [], true],
      false,
    ]);
  });

  test("Esc in a card's comment box closes the box and leaves the card selected; the next Esc clears it", async () => {
    mounted({});
    const card = await selectedInMoss();
    await pressed("m", card);
    const box = within(
      document.querySelector<HTMLElement>("[data-card-bar]")!,
    ).getByRole("textbox", { name: "Comment" });
    await pressed("Escape", box);
    const after = [
      document.querySelector(
        "[data-card-bar] textarea, [data-card] textarea",
      ) !== null,
      card.hasAttribute("data-selected"),
    ];
    await pressed("Escape", document.activeElement ?? document.body);
    expect([after, card.hasAttribute("data-selected")]).toEqual([
      [false, true],
      false,
    ]);
  });

  test("a kept proposal that adds Pantry reads as that card: its name in its head and once that nothing is drawn on it yet, never the canvas's own empty words", async () => {
    const pantry = {
      id: "pantry",
      title: "Pantry",
      component: "canvas",
      source: { name: "garden.canvas", params: {} },
    } as const;
    const proposal = {
      id: "p-moss-1",
      edit: { kind: "add", region: pantry },
      by: { kind: "tendy", tendy: MOSS },
      at: "2026-11-11T11:10:00.000Z",
    } as const;
    const mossIn = (data: Data, change: (tendy: Tendy) => Tendy): Data => ({
      ...data,
      tendies: data.tendies.map((tendy) =>
        tendy.id === MOSS ? change(tendy) : tendy,
      ),
    });
    const proposed = mossIn(fixture(), (tendy) => ({
      ...tendy,
      board: { ...tendy.board, proposals: [proposal] },
    }));
    const kept = mossIn(fixture(), (tendy) => {
      const added = addRegion(tendy.board.template, pantry as never, CATALOGUE);
      if (added.kind !== "template") throw new Error(added.reasons.join("\n"));
      return { ...tendy, board: lockedBoard(added.template) };
    });
    const { client } = mounted({ stream: [proposed], script: NO_TRANSCRIPT });
    fireEvent.click(
      within(
        await waitFor(() =>
          within(
            within(frameOf()).getByRole("navigation", { name: "Gardens" }),
          ).getByRole("tree", { name: "Gardens" }),
        ),
      ).getByRole("treeitem", { name: "Moss" }),
    );
    fireEvent.click(
      await waitFor(() =>
        gardenOf().querySelector<HTMLElement>('[data-card="pantry"]')!,
      ),
    );
    await act(async () => client.show(kept));
    await waitFor(() =>
      expect(gardenOf().querySelector("[data-proposal]")).toBeNull(),
    );
    const card = gardenOf().querySelector<HTMLElement>('[data-card="pantry"]')!;
    const said = (words: string) =>
      gardenOf().textContent!.split(words).length - 1;
    expect([
      card.querySelector("h3")?.textContent ?? null,
      said("Nothing is drawn on it yet."),
      said("Nothing is drawn on this board yet."),
    ]).toEqual(["Pantry", 1, 0]);
  });

  test("a card Moss proposed and drew on is drawn as that card while it waits, its head saying who proposed it, with no proposal line beside it; once kept it is the same card", async () => {
    const pantry = {
      id: "pantry",
      title: "Pantry",
      component: "canvas",
      source: { name: "garden.canvas", params: {} },
    } as const;
    const proposal = {
      id: "p-moss-1",
      edit: { kind: "add", region: pantry },
      by: { kind: "tendy", tendy: MOSS },
      at: "2026-11-11T11:10:00.000Z",
    } as const;
    const base = fixture();
    const drawn: Data["drawn"] = [
      ...base.drawn,
      {
        by: MOSS,
        region: RegionId.spelled("pantry"),
        view: { kind: "prose", markdown: "Flour and oats on the top shelf." },
        made: { kind: "tendy", tendy: MOSS },
        at: null,
      },
    ];
    const mossIn = (change: (tendy: Tendy) => Tendy): Data => ({
      ...base,
      drawn,
      tendies: base.tendies.map((tendy) =>
        tendy.id === MOSS ? change(tendy) : tendy,
      ),
    });
    const kept = mossIn((tendy) => {
      const added = addRegion(tendy.board.template, pantry as never, CATALOGUE);
      if (added.kind !== "template") throw new Error(added.reasons.join("\n"));
      return { ...tendy, board: lockedBoard(added.template) };
    });
    const { client } = mounted({
      stream: [
        mossIn((tendy) => ({
          ...tendy,
          board: { ...tendy.board, proposals: [proposal] },
        })),
      ],
      script: NO_TRANSCRIPT,
    });
    fireEvent.click(
      within(
        await waitFor(() =>
          within(
            within(frameOf()).getByRole("navigation", { name: "Gardens" }),
          ).getByRole("tree", { name: "Gardens" }),
        ),
      ).getByRole("treeitem", { name: "Moss" }),
    );
    const card = await waitFor(() =>
      gardenOf().querySelector<HTMLElement>('[data-card="pantry"]')!,
    );
    const said = (words: string) =>
      gardenOf().textContent!.split(words).length - 1;
    const seen = () => [
      card.querySelector("header")?.textContent ?? null,
      card.querySelector("[data-prose]")?.textContent ?? null,
    ];
    const waiting = [
      seen(),
      gardenOf().querySelector("[data-proposals]") === null,
      said("Proposed by Moss"),
      said("Flour and oats on the top shelf."),
    ];
    await act(async () => client.show(kept));
    await waitFor(() =>
      expect(
        gardenOf().querySelector('[data-card="pantry"] header')?.textContent,
      ).toBe("Pantry · Moss drew this"),
    );
    const after = gardenOf().querySelector<HTMLElement>(
      '[data-card="pantry"]',
    )!;
    expect([
      waiting,
      after.querySelector("[data-prose]")?.textContent ?? null,
      said("Proposed by Moss"),
    ]).toEqual([
      [
        ["Pantry · Proposed by Moss", "Flour and oats on the top shelf."],
        true,
        1,
        1,
      ],
      "Flour and oats on the top shelf.",
      0,
    ]);
  });

  test("a card Moss proposed with nothing drawn on it yet has the same shape: its head saying who proposed it, that nothing is drawn on it under the head, no Keep or Drop on its bar, and no proposal line beside it", async () => {
    const attic = {
      id: "attic",
      title: "Attic",
      component: "canvas",
      source: { name: "garden.canvas", params: {} },
    } as const;
    const proposal = {
      id: "p-moss-1",
      edit: { kind: "add", region: attic },
      by: { kind: "tendy", tendy: MOSS },
      at: "2026-11-11T11:10:00.000Z",
    } as const;
    const base = fixture();
    mounted({
      stream: [
        {
          ...base,
          tendies: base.tendies.map((tendy) =>
            tendy.id === MOSS
              ? { ...tendy, board: { ...tendy.board, proposals: [proposal] } }
              : tendy,
          ),
        },
      ],
      script: NO_TRANSCRIPT,
    });
    fireEvent.click(
      within(
        await waitFor(() =>
          within(
            within(frameOf()).getByRole("navigation", { name: "Gardens" }),
          ).getByRole("tree", { name: "Gardens" }),
        ),
      ).getByRole("treeitem", { name: "Moss" }),
    );
    const card = await waitFor(() =>
      gardenOf().querySelector<HTMLElement>('[data-card="attic"]')!,
    );
    const said = (words: string) =>
      gardenOf().textContent!.split(words).length - 1;
    fireEvent.click(card);
    const presses = [
      'Keep what Moss proposed: adds "Attic"',
      'Drop what Moss proposed: adds "Attic"',
    ].map(
      (name) => within(document.body).queryAllByRole("button", { name }).length,
    );
    expect([
      card.querySelector("header")?.textContent ?? null,
      said("Nothing is drawn on it yet."),
      gardenOf().querySelector("[data-proposals]") === null,
      said("Proposed by Moss"),
      presses,
    ]).toEqual(["Attic · Proposed by Moss", 1, true, 1, [0, 0]]);
  });

  test("a selected card that goes takes its selection with it: after Moss's proposed Pantry is dropped the next Esc stops Moss's run", async () => {
    const proposal = {
      id: "p-moss-1",
      edit: {
        kind: "add",
        region: {
          id: "pantry",
          title: "Pantry",
          component: "canvas",
          source: { name: "garden.canvas", params: {} },
        },
      },
      by: { kind: "tendy", tendy: MOSS },
      at: "2026-11-11T11:10:00.000Z",
    } as const;
    const proposing = (
      data: Data,
      proposals: readonly (typeof proposal)[],
    ): Data => ({
      ...data,
      tendies: data.tendies.map((tendy) =>
        tendy.id === MOSS
          ? { ...tendy, board: { ...tendy.board, proposals } }
          : tendy,
      ),
    });
    const { client } = mounted({
      stream: [proposing(fixture(), [proposal])],
      script: {
        ...NO_TRANSCRIPT,
        "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }),
      },
    });
    fireEvent.click(
      within(
        await waitFor(() =>
          within(
            within(frameOf()).getByRole("navigation", { name: "Gardens" }),
          ).getByRole("tree", { name: "Gardens" }),
        ),
      ).getByRole("treeitem", { name: "Moss" }),
    );
    const card = await waitFor(() =>
      gardenOf().querySelector<HTMLElement>('[data-card="pantry"]')!,
    );
    fireEvent.click(card);
    await act(async () => client.show(proposing(fixture(), [])));
    await waitFor(() =>
      expect(gardenOf().querySelector('[data-card="pantry"]')).toBeNull(),
    );
    await pressed("Escape", gardenOf());
    await waitFor(() =>
      expect(callsTo(client, "tendies.stop")).toEqual([{ tendy: MOSS }]),
    );
  });

  test("Esc with the bubble folded and the bubble's Stop are one stopper for Moss: after either, the other holds its Stop Moss and no second stop is sent", async () => {
    const stopping = () => answered({ kind: "stopped", withdrawn: [] });
    const intoMoss = async () =>
      fireEvent.click(
        within(
          await waitFor(() =>
            within(
              within(frameOf()).getByRole("navigation", { name: "Gardens" }),
            ).getByRole("tree", { name: "Gardens" }),
          ),
        ).getByRole("treeitem", { name: "Moss" }),
      );
    const opened = async () => {
      fireEvent.click(
        await within(frameOf()).findByRole("button", {
          name: "Say something to Moss",
        }),
      );
      return within(body().getByRole("dialog", { name: "Talking to Moss" }));
    };
    const folded = mounted({
      script: { ...NO_TRANSCRIPT, "tendies.stop": stopping },
    });
    await intoMoss();
    await pressed("Escape", gardenOf());
    await waitFor(() =>
      expect(callsTo(folded.client, "tendies.stop")).toEqual([{ tendy: MOSS }]),
    );
    const shown = await (
      await opened()
    ).findByRole("button", { name: "Stop Moss" });
    fireEvent.click(shown);
    const afterEsc = callsTo(folded.client, "tendies.stop").length;
    cleanup();
    const inBubble = mounted({
      script: { ...NO_TRANSCRIPT, "tendies.stop": stopping },
    });
    await intoMoss();
    const bubbled = await opened();
    fireEvent.click(await bubbled.findByRole("button", { name: "Stop Moss" }));
    await waitFor(() =>
      expect(callsTo(inBubble.client, "tendies.stop")).toEqual([
        { tendy: MOSS },
      ]),
    );
    await bubbled.findByRole("button", { name: "Stop Moss" });
    fireEvent.click(
      within(frameOf()).getAllByRole("button", {
        name: /^Fold Moss's bubble/,
      })[0]!,
    );
    await pressed("Escape", gardenOf());
    expect([afterEsc, callsTo(inBubble.client, "tendies.stop").length]).toEqual(
      [1, 1],
    );
  });

  test("the person's Stop reads at rest in the sidebar and in the bubble's head as soon as the daemon answers, with no step that says stopping", async () => {
    const withLinden = (state: Data["tendies"][number]["state"]): Data => ({
      ...fixture(),
      asks: fixture().asks.filter((ask) => ask.from !== WREN),
      tendies: fixture().tendies.map((one) =>
        one.id === WREN ? { ...one, state } : one,
      ),
    });
    const daemon: { show: (data: Data) => void } = { show: () => {} };
    const { client } = mounted({
      stream: [
        withLinden({ kind: "working", verb: "working", silentFor: null }),
      ],
      script: {
        ...NO_TRANSCRIPT,
        "tendies.stop": () => {
          daemon.show(withLinden({ kind: "idle" }));
          return answered({ kind: "stopped", withdrawn: [] });
        },
      },
    });
    daemon.show = client.show;
    fireEvent.click(
      within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }),
    );
    fireEvent.click(
      await waitFor(() =>
        within(sideTree()).getByRole("treeitem", { name: "Linden" }),
      ),
    );
    await waitFor(() => expect(selected()).toBe("Linden"));
    const read = () => [
      within(sideTree()).getByRole("treeitem", { name: "Linden" }).textContent,
      talk().querySelector("[data-state-words]")?.textContent,
    ];
    const before = read();
    fireEvent.click(
      within(talk()).getByRole("button", { name: /^Stop Linden/ }),
    );
    await waitFor(() =>
      expect(callsTo(client, "tendies.stop")).toEqual([{ tendy: WREN }]),
    );
    await act(async () => {});
    expect([
      before,
      read(),
      /stopping/i.test(document.body.textContent ?? ""),
    ]).toEqual([
      ["LindenFixer", "Working 10m"],
      ["LindenFixer", "Idle 10m"],
      false,
    ]);
  });

  test("Stop is offered while a Tendy's turn is held open by its program's ask, and sends the stop; a Tendy resting on its own ask offers none", async () => {
    const programAsked = {
      ...fixture(),
      asks: fixture().asks.map((ask) =>
        ask.id === "ask-cap"
          ? { ...ask, askedBy: "program" as const, context: "Pi asks" }
          : ask,
      ),
    };
    const stopIn = () =>
      within(talk()).queryByRole("button", { name: "Stop Linden" });
    const intoWren = async () => {
      fireEvent.click(
        within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }),
      );
      fireEvent.click(
        await waitFor(() =>
          within(sideTree()).getByRole("treeitem", { name: "Linden" }),
        ),
      );
    };
    const { client } = mounted({
      stream: [programAsked],
      script: {
        ...NO_TRANSCRIPT,
        "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }),
      },
    });
    await intoWren();
    await waitFor(() => expect(selected()).toBe("Linden"));
    expect(stopIn()?.hasAttribute("disabled")).toBe(false);
    fireEvent.click(stopIn()!);
    await waitFor(() =>
      expect(callsTo(client, "tendies.stop")).toEqual([
        { tendy: TendyId.spelled("t-tidal-wren") },
      ]),
    );
    cleanup();
    mounted({ stream: [fixture()], script: NO_TRANSCRIPT });
    await intoWren();
    await waitFor(() => expect(selected()).toBe("Linden"));
    expect(stopIn()).toBeNull();
  });

  test("Esc never stops a Tendy that waits on the person: with its ask open, Esc in the bubble's composer folds the bubble, sends no stop and the ask stays; its Stop and its fold then say whether Esc acts", async () => {
    const programAsked = {
      ...fixture(),
      asks: fixture().asks.map((ask) =>
        ask.id === "ask-cap"
          ? { ...ask, askedBy: "program" as const, context: "Pi asks" }
          : ask,
      ),
    };
    const { client } = mounted({
      stream: [programAsked],
      script: {
        ...NO_TRANSCRIPT,
        "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }),
      },
    });
    fireEvent.click(
      within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }),
    );
    fireEvent.click(
      await waitFor(() =>
        within(sideTree()).getByRole("treeitem", { name: "Linden" }),
      ),
    );
    await waitFor(() => expect(selected()).toBe("Linden"));
    const bubble = talk();
    const stop = within(bubble).getByRole("button", { name: /^Stop Linden/ });
    const fold = frameOf().querySelector<HTMLElement>("[data-tendy-press]")!;
    const said = [
      stop.getAttribute("aria-label"),
      fold.getAttribute("aria-label"),
    ];
    const box = await within(bubble).findByRole("textbox", { name: "Message" });
    await pressed("Escape", box);
    expect([
      said,
      callsTo(client, "tendies.stop"),
      body().queryByRole("dialog", { name: "Talking to Linden" }),
      client.calls.some((call) => call.name === "asks.dismiss"),
    ]).toEqual([["Stop Linden", "Fold Linden's bubble"], [], null, false]);
  });

  test("the bubble opens with the focus in its composer", async () => {
    mounted({ script: NO_TRANSCRIPT });
    fireEvent.click(
      await waitFor(() =>
        within(frameOf()).getByRole("button", {
          name: "Say something to Juniper",
        }),
      ),
    );
    const box = await within(
      body().getByRole("dialog", { name: "Talking to Juniper" }),
    ).findByRole("textbox", { name: "Message" });
    await waitFor(() => expect(document.activeElement).toBe(box));
  });

  test("in the bubble Esc stops the live run and the bubble stays; once nothing runs the next Esc folds it and gives the keyboard to the Tendy", async () => {
    const { client } = mounted({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }),
      },
    });
    fireEvent.click(
      within(
        await waitFor(() =>
          within(
            within(frameOf()).getByRole("navigation", { name: "Gardens" }),
          ).getByRole("tree", { name: "Gardens" }),
        ),
      ).getByRole("treeitem", { name: "Moss" }),
    );
    fireEvent.click(
      await within(frameOf()).findByRole("button", {
        name: "Say something to Moss",
      }),
    );
    const box = await within(
      body().getByRole("dialog", { name: "Talking to Moss" }),
    ).findByRole("textbox", { name: "Message" });
    await pressed("Escape", box);
    await waitFor(() =>
      expect(callsTo(client, "tendies.stop")).toEqual([{ tendy: MOSS }]),
    );
    const stayed =
      body().queryByRole("dialog", { name: "Talking to Moss" }) !== null;
    act(() =>
      client.show({
        ...fixture(),
        tendies: fixture().tendies.map((one) =>
          one.id === MOSS ? { ...one, state: { kind: "idle" as const } } : one,
        ),
      }),
    );
    await pressed("Escape", box);
    expect([
      stayed,
      body().queryByRole("dialog", { name: "Talking to Moss" }),
      document.activeElement?.getAttribute("aria-label"),
      callsTo(client, "tendies.stop"),
    ]).toEqual([true, null, "Say something to Moss", [{ tendy: MOSS }]]);
  });

  test("while Moss's run is live the fold press names no key and Esc stops; with the stop under way it names Esc and Esc folds the bubble", async () => {
    const { client } = mounted({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }),
      },
    });
    fireEvent.click(
      within(
        await waitFor(() =>
          within(
            within(frameOf()).getByRole("navigation", { name: "Gardens" }),
          ).getByRole("tree", { name: "Gardens" }),
        ),
      ).getByRole("treeitem", { name: "Moss" }),
    );
    fireEvent.click(
      await within(frameOf()).findByRole("button", {
        name: "Say something to Moss",
      }),
    );
    const box = await within(
      body().getByRole("dialog", { name: "Talking to Moss" }),
    ).findByRole("textbox", { name: "Message" });
    const tipOfFold = async () => {
      const fold = frameOf().querySelector<HTMLElement>("[data-tendy-press]")!;
      await act(async () => void fireEvent.focus(fold));
      const shown = body().queryByRole("tooltip");
      const tip = shown === null ? null : tipSaid(shown);
      await act(async () => void fireEvent.blur(fold));
      await waitFor(() => expect(body().queryByRole("tooltip")).toBeNull());
      return [fold.getAttribute("aria-label"), tip];
    };
    const live = await tipOfFold();
    await pressed("Escape", box);
    await waitFor(() =>
      expect(callsTo(client, "tendies.stop")).toEqual([{ tendy: MOSS }]),
    );
    const stayed =
      body().queryByRole("dialog", { name: "Talking to Moss" }) !== null;
    const stopping = await tipOfFold();
    await pressed("Escape", box);
    expect([
      live,
      stayed,
      stopping,
      body().queryByRole("dialog", { name: "Talking to Moss" }),
      callsTo(client, "tendies.stop"),
    ]).toEqual([
      ["Fold Moss's bubble", ["Fold Moss's bubble", null]],
      true,
      ["Fold Moss's bubble", ["Fold Moss's bubble", "Esc"]],
      null,
      [{ tendy: MOSS }],
    ]);
  });

  test("with Moss's stop under way, Esc on the fold press folds the bubble once its words are put away, and sends no second stop", async () => {
    const { client } = mounted({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }),
      },
    });
    fireEvent.click(
      within(
        await waitFor(() =>
          within(
            within(frameOf()).getByRole("navigation", { name: "Gardens" }),
          ).getByRole("tree", { name: "Gardens" }),
        ),
      ).getByRole("treeitem", { name: "Moss" }),
    );
    fireEvent.click(
      await within(frameOf()).findByRole("button", {
        name: "Say something to Moss",
      }),
    );
    const box = await within(
      body().getByRole("dialog", { name: "Talking to Moss" }),
    ).findByRole("textbox", { name: "Message" });
    await pressed("Escape", box);
    await waitFor(() =>
      expect(callsTo(client, "tendies.stop")).toEqual([{ tendy: MOSS }]),
    );
    const fold = frameOf().querySelector<HTMLElement>("[data-tendy-press]")!;
    fold.focus();
    await pressed("Escape", fold);
    await pressed("Escape", fold);
    expect([
      body().queryByRole("dialog", { name: "Talking to Moss" }),
      selected(),
      callsTo(client, "tendies.stop"),
    ]).toEqual([null, "Moss", [{ tendy: MOSS }]]);
  });

  test("stepping into a garden from the tree replaces Home in place, so no tab strip is drawn, and Out steps back to Home in the same place", async () => {
    mounted({ script: NO_TRANSCRIPT });
    fireEvent.click(
      within(
        await waitFor(() =>
          within(
            within(frameOf()).getByRole("navigation", { name: "Gardens" }),
          ).getByRole("tree", { name: "Gardens" }),
        ),
      ).getByRole("treeitem", { name: "Fern" }),
    );
    expect([selected(), frameOf().querySelector('[role="tablist"]')]).toEqual([
      "Fern",
      null,
    ]);
    fireEvent.click(within(frameOf()).getByRole("button", { name: "Out" }));
    expect([selected(), frameOf().querySelector('[role="tablist"]')]).toEqual([
      "Home",
      null,
    ]);
  });

  test("with nothing running, Esc in the garden folds the bubble first and gives the keyboard to the Tendy, whose words show; Esc puts the words away and the next steps out to the garden around", async () => {
    mounted({ stream: [fernAtRest()], script: NO_TRANSCRIPT });
    fireEvent.click(
      within(
        await waitFor(() =>
          within(
            within(frameOf()).getByRole("navigation", { name: "Gardens" }),
          ).getByRole("tree", { name: "Gardens" }),
        ),
      ).getByRole("treeitem", { name: "Fern" }),
    );
    await pressed("h", gardenOf());
    expect(
      body().getByRole("dialog", { name: "Talking to Fern" }),
    ).toBeDefined();
    await pressed("Escape", gardenOf());
    const folded = [
      body().queryByRole("dialog", { name: "Talking to Fern" }),
      selected(),
      document.activeElement?.getAttribute("aria-label"),
      tipSaid(body().getByRole("tooltip")),
    ];
    await pressed("Escape", document.activeElement!);
    const quiet = [body().queryByRole("tooltip"), selected()];
    await pressed("Escape", gardenOf());
    expect([folded, quiet, selected()]).toEqual([
      [null, "Fern", "Say something to Fern", ["Say something to Fern", "H"]],
      [null, "Fern"],
      "Home",
    ]);
  });

  test("the jump offers the garden's keys as actions", async () => {
    mounted({ script: NO_TRANSCRIPT });
    await waitFor(frameOf);
    await pressed("/", gardenOf());
    const field = body().getByRole("combobox", {
      name: "Jump to a garden, a Tendy or a setting",
    });
    await act(
      async () =>
        void fireEvent.change(field, { target: { value: "> the kit" } }),
    );
    await act(async () => void fireEvent.keyDown(field, { key: "Enter" }));
    expect(selected()).toBe("The kit");
  });

  test("Tab in the bubble's empty field is left to the page, so the keyboard moves on; with words and a live run Tab queues them after it", async () => {
    const { client } = mounted({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.say": () =>
          answered({ kind: "done", done: { delivered: true } }),
      },
    });
    fireEvent.click(
      within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }),
    );
    fireEvent.click(
      await within(frameOf()).findByRole("button", {
        name: "Say something to Moss",
      }),
    );
    const box = (await within(
      body().getByRole("dialog", { name: "Talking to Moss" }),
    ).findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement;
    const left = fireEvent.keyDown(box, { key: "Tab" });
    fireEvent.change(box, { target: { value: "then the shelf" } });
    const queued = fireEvent.keyDown(box, { key: "Tab" });
    await waitFor(() => expect(callsTo(client, "tendies.say")).toHaveLength(1));
    expect([left, queued, callsTo(client, "tendies.say")]).toEqual([
      true,
      false,
      [
        {
          tendy: MOSS,
          words: "then the shelf",
          id: "id-1",
          goes: "after",
          files: [],
          pointed: [],
        },
      ],
    ]);
  });

  test("the letters t, c, s, h, r, k, l, [ and / typed in the bubble's field are written there and start nothing; once Esc leaves the field, C and T act", async () => {
    const LETTERS = ["t", "c", "s", "h", "r", "k", "l", "[", "/"];
    mounted({ script: NO_TRANSCRIPT });
    fireEvent.click(
      await waitFor(() =>
        within(frameOf()).getByRole("button", {
          name: "Say something to Juniper",
        }),
      ),
    );
    const box = (await within(
      body().getByRole("dialog", { name: "Talking to Juniper" }),
    ).findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement;
    const written = LETTERS.map((key) => fireEvent.keyDown(box, { key }));
    fireEvent.change(box, { target: { value: LETTERS.join("") } });
    await act(async () => {});
    expect({
      written,
      value: box.value,
      where: selected(),
      opened: [
        body().queryByRole("region", { name: "New Tendy in Home" }),
        body().queryByRole("dialog", { name: "Tend" }),
        body().queryByRole("dialog", {
          name: "Jump to a garden, a Tendy or a setting",
        }),
      ],
      side: frameOf().querySelector("[data-side]")!.getAttribute("data-side"),
      focus: document.activeElement === box,
    }).toEqual({
      written: LETTERS.map(() => true),
      value: "tcshrkl[/",
      where: "Home",
      opened: [null, null, null],
      side: "by width",
      focus: true,
    });
    await pressed("Escape", box);
    expect([
      body().queryByRole("dialog", { name: "Talking to Juniper" }),
      document.activeElement?.getAttribute("aria-label"),
    ]).toEqual([null, "Say something to Juniper"]);
    await pressed("c", document.activeElement!);
    expect(
      body().getByRole("region", { name: "New Tendy in Home" }),
    ).toBeDefined();
    fireEvent.click(
      within(
        body().getByRole("region", { name: "New Tendy in Home" }),
      ).getByRole("button", { name: /Cancel/ }),
    );
    await pressed("t");
    expect([
      selected(),
      document.activeElement?.getAttribute("data-need"),
    ]).toEqual(["Home", "you"]);
  });
});

describe("Tend goes to the next thing that needs you", () => {
  const frameOf = () => document.querySelector("[data-shell]") as HTMLElement;
  const gardenOf = () =>
    frameOf().querySelector("[data-shell-body]") as HTMLElement;
  const dialog = () => body().queryByRole("dialog", { name: "Tend" });
  const PLOTS = lines(
    'root = Stack("stack", [moss])',
    'moss = Plot("t-moss", [])',
  );
  const stepped = async (name: string) =>
    fireEvent.click(
      within(await waitFor(sideTree)).getByRole("treeitem", { name }),
    );

  test("T goes to the first line that needs you in the garden in view", async () => {
    mounted({
      stream: [
        {
          ...fixture(),
          descriptions: [{ tendy: JUNIPER, text: PLOTS, kit: 1 }],
        },
      ],
      script: NO_TRANSCRIPT,
    });
    await waitFor(() =>
      expect(gardenOf().querySelectorAll("[data-need]").length).toBeGreaterThan(
        0,
      ),
    );
    await tend();
    expect(document.activeElement).toBe(
      gardenOf().querySelector("[data-need]"),
    );
    expect(dialog()).toBeNull();
  });

  test("with nothing waiting in this garden it says where the next one is, and Go there opens it", async () => {
    mounted({ script: NO_TRANSCRIPT });
    await stepped("Fern");
    await tend();
    expect(dialog()?.textContent).toContain(
      "Nothing in this garden needs you.",
    );
    expect(dialog()?.textContent).toContain(
      "The next one is Linden's, in Moss.",
    );
    await act(
      async () =>
        void fireEvent.click(
          within(dialog()!).getByRole("button", { name: /^Go there/ }),
        ),
    );
    expect(dialog()).toBeNull();
    expect(selected()).toBe("Linden");
  });

  test("Stay here, or Esc, leaves you where you are", async () => {
    mounted({ script: NO_TRANSCRIPT });
    await stepped("Fern");
    await act(async () => void fireEvent.keyDown(gardenOf(), { key: "t" }));
    fireEvent.click(
      within(dialog()!).getByRole("button", { name: /^Stay here/ }),
    );
    expect(dialog()).toBeNull();
    await act(async () => void fireEvent.keyDown(gardenOf(), { key: "t" }));
    fireEvent.keyDown(
      within(dialog()!).getByRole("button", { name: /^Stay here/ }),
      { key: "Escape" },
    );
    expect(dialog()).toBeNull();
    expect(selected()).toBe("Fern");
  });

  test("a question waiting inside this garden but not drawn here opens where it was asked", async () => {
    mounted({
      stream: [
        describedAs(fixture(), TendyId.spelled("t-quiet-heron"), OWN_ASKS),
      ],
      script: NO_TRANSCRIPT,
    });
    await stepped("Moss");
    fireEvent.click(
      within(sideTree()).getByRole("treeitem", { name: "Rowan" }),
    );
    await tend();
    expect(dialog()).toBeNull();
    expect(selected()).toBe("Maple");
  });

  test("the gardens' foot holds the machines, Settings, the Archive and a press for the other theme, and not the kit", async () => {
    mounted({ script: NO_TRANSCRIPT });
    const foot = await waitFor(() =>
      frameOf().querySelector<HTMLElement>("[data-side-foot]")!,
    );
    const names = within(foot)
      .getAllByRole("button")
      .map(
        (button) =>
          button.getAttribute("aria-label") ?? button.textContent?.trim(),
      );
    expect([names, names.filter((one) => one?.startsWith("The kit"))]).toEqual([
      expect.arrayContaining(["Settings", "Archive", "Dark"]),
      [],
    ]);
  });

  test("T reaches the board ask, which owns C until Escape gives the garden its keys back, and S skips it", async () => {
    const data = fixture();
    const asks = data.asks.map((ask) =>
      ask.from !== WREN
        ? ask
        : {
            ...ask,
            wants: withQuestions(
              ask.wants,
              questionsOf(ask).map((question) => ({
                ...question,
                options: [
                  ...question.options,
                  {
                    label: "Per team",
                    consequence: "",
                    lean: false,
                    whole: null,
                  },
                ],
              })),
            ),
          },
    );
    const { client } = mountedIn(WREN, {
      stream: [describedAs({ ...data, asks }, WREN, GARDEN_TEMPLATE)],
      script: NO_TRANSCRIPT,
    });
    const question = await body().findByRole("heading", {
      name: "Cap per endpoint, or per plan?",
    });
    const card = question.closest<HTMLElement>("[data-card]")!;
    const key = (key: string) =>
      fireEvent.keyDown(document.activeElement!, { key });
    fireEvent.keyDown(gardenOf(), { key: "t" });
    expect(card.hasAttribute("data-selected")).toBe(true);
    key("c");
    expect(
      within(card)
        .getByRole("radio", { name: /Per team/ })
        .getAttribute("aria-checked"),
    ).toBe("true");
    expect(body().queryByRole("region", { name: /^New Tendy/ })).toBeNull();
    key("Escape");
    expect([
      card.hasAttribute("data-selected"),
      callsTo(client, "asks.answer"),
    ]).toEqual([false, []]);
    key("h");
    expect(
      await body().findByRole("dialog", { name: "Talking to Linden" }),
    ).toBeDefined();
  });

  test("T in a garden whose own question has no options goes to that question", async () => {
    const WREN = TendyId.spelled("t-tidal-wren");
    const written = {
      ...fixture(),
      asks: fixture().asks.map((ask) =>
        ask.from === WREN
          ? {
              ...ask,
              wants: withQuestions(
                ask.wants,
                questionsOf(ask).map((question) => ({
                  ...question,
                  options: [],
                  ownWords: "shown" as const,
                })),
              ),
            }
          : ask,
      ),
      descriptions: [{ tendy: WREN, text: GARDEN_TEMPLATE, kit: 1 }],
    };
    mountedIn(WREN, { stream: [written], script: NO_TRANSCRIPT });
    const garden = await waitFor(() =>
      document.querySelector<HTMLElement>("[data-shell] [data-shell-body]")!,
    );
    await within(garden).findByRole("heading", {
      name: "Cap per endpoint, or per plan?",
    });
    await act(async () => void fireEvent.keyDown(garden, { key: "t" }));
    expect(document.activeElement?.closest("[data-need]")).not.toBeNull();
    expect(dialog()).toBeNull();
  });

  test("T stops on a look as on a question, and goes on round from it", async () => {
    const data = fixture();
    const cap = data.asks.find((ask) => ask.from === WREN)!;
    const look = {
      ...cap,
      id: CallId.spelled("ask-look"),
      key: "ask-look",
      wants: {
        kind: "look" as const,
        what: "The refunds page with the new copy",
        at: { kind: "none" as const },
      },
    };
    mountedIn(MOSS, {
      stream: [
        describedAs(
          { ...data, waiting: [], asks: [...data.asks, look] },
          MOSS,
          lines('root = Stack("stack", [Asks("inside")])'),
        ),
      ],
      script: NO_TRANSCRIPT,
    });
    const garden = await waitFor(() =>
      document.querySelector<HTMLElement>("[data-shell] [data-shell-body]")!,
    );
    await within(garden).findByText("The refunds page with the new copy");
    const needs = [...garden.querySelectorAll<HTMLElement>("[data-need]")];
    await act(async () => void fireEvent.keyDown(needs.at(-2)!, { key: "t" }));
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Linden shows: The refunds page with the new copy",
    );
    await act(
      async () => void fireEvent.keyDown(document.activeElement!, { key: "t" }),
    );
    expect([document.activeElement === needs[0], dialog()]).toEqual([
      true,
      null,
    ]);
  });

  test("T goes on from any option of a question to the look after it, where Enter marks it seen", async () => {
    const data = fixture();
    const cap = data.asks.find((ask) => ask.from === WREN)!;
    const look = {
      ...cap,
      id: CallId.spelled("ask-look"),
      key: "ask-look",
      wants: {
        kind: "look" as const,
        what: "The refunds page with the new copy",
        at: { kind: "none" as const },
      },
    };
    const { client } = mountedIn(WREN, {
      stream: [
        describedAs(
          { ...data, asks: [...data.asks, look] },
          WREN,
          lines('root = Stack("stack", [Asks("own")])'),
        ),
      ],
      script: {
        ...NO_TRANSCRIPT,
        "asks.dismiss": () => answered({ kind: "done", done: {} } as never),
      },
    });
    const garden = await waitFor(() =>
      document.querySelector<HTMLElement>("[data-shell] [data-shell-body]")!,
    );
    const plan = await within(garden).findByRole("radio", { name: /Per plan/ });
    await act(async () => plan.focus());
    await act(async () => void fireEvent.keyDown(plan, { key: "t" }));
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Linden shows: The refunds page with the new copy",
    );
    await act(
      async () =>
        void fireEvent.keyDown(document.activeElement!, { key: "Enter" }),
    );
    expect(
      client.calls
        .filter((call) => call.name === "asks.dismiss")
        .map((call) => call.input),
    ).toEqual([{ ask: CallId.spelled("ask-look") }]);
  });

  test("T then Enter goes once round everyone who needs you, and never back and forth between two", async () => {
    const data = fixture();
    const owing = [WREN, REED, JUNIPER];
    const stalled: Data = {
      ...data,
      asks: [],
      waiting: [],
      tendies: data.tendies.map((one) =>
        owing.includes(one.id)
          ? {
              ...one,
              state: {
                kind: "missed" as const,
                owes: "the rebase",
                owedTo: null,
                failure: "it went idle again after its reminder",
                at: one.activeAt,
              },
            }
          : one,
      ),
    };
    mountedIn(WREN, {
      stream: [
        {
          ...stalled,
          descriptions: owing.map((tendy) => ({
            tendy,
            text: OWN_ASKS,
            kit: 1,
          })),
        },
      ],
      script: NO_TRANSCRIPT,
    });
    const visited: string[] = [];
    const stoppedAtItsStall = async () => {
      const line = await waitFor(() => {
        const found = gardenOf().querySelector<HTMLElement>("[data-trouble]");
        expect(found).not.toBeNull();
        return found!;
      });
      expect(
        within(line)
          .getAllByRole("button")
          .map((button) => button.textContent),
      ).toEqual(["Remind it", "Let it rest", "Skip for nowS"]);
      visited.push(selected());
      await tend();
      expect(document.activeElement).toBe(line);
      await act(async () => void fireEvent.keyDown(line, { key: "t" }));
    };
    for (const next of ["Thistle's, in Moss", "Juniper's"]) {
      await stoppedAtItsStall();
      expect(dialog()?.textContent).toContain(
        `That was the last one here.The next one is ${next}.`,
      );
      await act(
        async () =>
          void fireEvent.click(
            within(dialog()!).getByRole("button", { name: /^Go there/ }),
          ),
      );
    }
    await stoppedAtItsStall();
    expect([visited, dialog(), selected()]).toEqual([
      ["Linden", "Thistle", "Home"],
      null,
      "Linden",
    ]);
  });

  // A real page presses a focused button on Enter; a made-up keydown does not, so this does.
  const enter = () =>
    act(async () => {
      const on = document.activeElement as HTMLElement;
      const left = fireEvent.keyDown(on, { key: "Enter" });
      if (left && on.tagName === "BUTTON") fireEvent.click(on);
      await frame();
    });
  const tees = () =>
    act(async () => {
      fireEvent.keyDown(document.activeElement!, { key: "t" });
      await frame();
    });

  const CAP_ASK = fixture().asks.find((ask) => ask.from === WREN)!;
  const askingFor = (
    questions: readonly Partial<Question>[],
    askedBy: Call["askedBy"] = "tendy",
  ): Call => ({
    ...CAP_ASK,
    askedBy,
    wants: withQuestions(
      CAP_ASK.wants,
      questions.map((change) => ({ ...questionsOf(CAP_ASK)[0]!, ...change })),
    ),
  });
  const FREE = { options: [], ownWords: "shown" } as const;
  const option = (label: string) => ({
    label,
    consequence: "",
    lean: false,
    whole: null,
  });
  const secrets = askingFor([
    { question: "The first key", options: [], ownWords: "masked" },
    { question: "The second key", options: [], ownWords: "masked" },
  ]);
  const KINDS = {
    "one choice": askingFor([{}]),
    "a choice with words under each option": askingFor([
      { ownWords: "each option" },
    ]),
    "several picks": askingFor([{ several: true }]),
    "several questions": askingFor([
      {},
      { question: "And the free tier?", several: true },
      { question: "Say why.", ...FREE },
    ]),
    "free text": askingFor([FREE]),
    "a program's approval": askingFor(
      [{ question: "Let the tool run?", ownWords: "none" }],
      "program",
    ),
    "a proposed settings change": askingFor(
      [
        {
          question: "Change two settings?",
          options: [option("Save"), option("Drop")],
          ownWords: "each option",
          settings: { kind: "garden", garden: MOSS, rows: [] },
        },
      ],
      "proposal",
    ),
    "two secrets": {
      ...secrets,
      wants: { ...answersOf(secrets.wants)!, kind: "secret", signIn: null },
    },
  } satisfies Readonly<Record<string, Call>>;

  const onOneAsk = async (ask: Call) => {
    const mount = mountedIn(WREN, {
      stream: [
        describedAs({ ...fixture(), waiting: [], asks: [ask] }, WREN, OWN_ASKS),
      ],
      script: NO_TRANSCRIPT,
    });
    await waitFor(() =>
      expect(gardenOf().querySelector("[data-question]")).not.toBeNull(),
    );
    return mount;
  };

  for (const [kind, ask] of Object.entries(KINDS))
    test(`T lands on ${kind} by its words, and T and Enter in turn write, pick and send nothing`, async () => {
      const { client } = await onOneAsk(ask);
      const words = questionsOf(ask).map((one) => one.question);
      const landed: (string | null)[] = [];
      await tend();
      for (let round = 0; round < 2 * words.length + 1; round += 1) {
        const on = document.activeElement!;
        landed.push(on.getAttribute("aria-label"));
        await enter();
        await tees();
      }
      const card = gardenOf().querySelector<HTMLElement>("[data-ask]")!;
      expect([
        landed.map((one) => words.findIndex((each) => one?.endsWith(each))),
        card.querySelectorAll('[aria-checked="true"]').length,
        [...card.querySelectorAll("input, textarea")].map(
          (field) => (field as HTMLInputElement).value,
        ),
        client.calls.filter((call) => call.name.startsWith("asks.")).length,
      ]).toEqual([
        landed.map((_, round) => round % words.length),
        0,
        [...card.querySelectorAll("input, textarea")].map(() => ""),
        0,
      ]);
    });

  test("right after T a letter picks, and a drafted pick keeps its place when T comes back, where Enter goes to it and sends nothing until pressed again", async () => {
    const { client } = await onOneAsk(KINDS["one choice"]);
    await tend();
    fireEvent.keyDown(document.activeElement!, { key: "b" });
    await tees();
    const back = document.activeElement?.hasAttribute("data-question");
    await enter();
    const on = document.activeElement!;
    const before = callsTo(client, "asks.answer").length;
    await enter();
    expect([
      back,
      on.textContent?.startsWith("Per plan"),
      on.getAttribute("aria-checked"),
      before,
      callsTo(client, "asks.answer").length,
    ]).toEqual([true, true, "true", 0, 1]);
  });

  test("T and Enter pressed in turn never answer a question nobody read", async () => {
    const data = fixture();
    const { client } = mountedIn(WREN, {
      stream: [
        describedAs(
          {
            ...data,
            waiting: [],
            asks: data.asks.filter((ask) => ask.from === WREN),
          },
          WREN,
          OWN_ASKS,
        ),
      ],
      script: NO_TRANSCRIPT,
    });
    await body().findByRole("radio", { name: /Per endpoint/ });
    const pressed = (key: string) =>
      act(async () => void fireEvent.keyDown(document.activeElement!, { key }));
    await tend();
    await pressed("Enter");
    await pressed("t");
    await pressed("Enter");
    expect(callsTo(client, "asks.answer")).toEqual([]);
  });

  const lookFrom = (id: string): Call => ({
    ...CAP_ASK,
    id: CallId.spelled(id),
    key: id,
    wants: { kind: "look", what: "The refunds page", at: { kind: "none" } },
  });
  const onBoard = async (
    asks: readonly Call[],
    others: readonly Call[] = [],
  ) => {
    const mount = mountedIn(WREN, {
      stream: [
        describedAs(
          { ...fixture(), waiting: [], asks: [...asks, ...others] },
          WREN,
          OWN_ASKS,
        ),
      ],
      script: NO_TRANSCRIPT,
    });
    await waitFor(() =>
      expect(gardenOf().querySelector("[data-need]")).not.toBeNull(),
    );
    return mount;
  };
  const skips = (on: EventTarget = document.activeElement!) =>
    act(async () => {
      fireEvent.keyDown(on as Element, { key: "s" });
      await frame();
    });
  const callHeld = () =>
    document.activeElement
      ?.closest("[data-call], [data-call-line]")
      ?.getAttribute("data-call") ?? null;
  const answersOut = (client: Awaited<ReturnType<typeof onBoard>>["client"]) =>
    client.calls.filter((call) => call.name.startsWith("asks.")).length;

  test("S passes the whole card from any of its questions, leaves it and its draft as they are, and T goes on from there", async () => {
    const many = askingFor([{}, { question: "And the free tier?" }]);
    const { client } = await onBoard([
      many,
      lookFrom("look-one"),
      lookFrom("look-two"),
    ]);
    await tend();
    fireEvent.keyDown(document.activeElement!, { key: "b" });
    await skips();
    const passed = callHeld();
    await tees();
    expect([
      passed,
      callHeld(),
      gardenOf().querySelector('[aria-checked="true"]')?.textContent,
      answersOut(client),
    ]).toEqual(["look-one", "look-two", expect.stringMatching(/^Per plan/), 0]);
  });

  test("the press beside Clear skips the same way, and stands on every kind of card T can land on", async () => {
    const offered: string[] = [];
    for (const [kind, ask] of Object.entries({
      ...KINDS,
      "a look": lookFrom("look-alone"),
    })) {
      await onBoard([ask, lookFrom("look-next")]);
      const card = gardenOf().querySelector<HTMLElement>("[data-call]")!;
      await clicked(within(card).getByRole("button", { name: "Skip for now" }));
      offered.push(`${kind}: ${callHeld()}`);
      cleanup();
    }
    expect(offered).toEqual(
      [...Object.keys(KINDS), "a look"].map((kind) => `${kind}: look-next`),
    );
  });

  test("on the last of a board a skip goes on to the next garden that waits, as T does, and the draft is there on the way back", async () => {
    const elsewhere = { ...lookFrom("look-reed"), from: REED };
    const { client } = await onBoard([KINDS["one choice"]], [elsewhere]);
    await tend();
    fireEvent.keyDown(document.activeElement!, { key: "b" });
    await skips();
    expect(dialog()?.textContent).toContain("The next one is Thistle's");
    await act(
      async () =>
        void fireEvent.click(
          within(dialog()!).getByRole("button", { name: /^Go there/ }),
        ),
    );
    expect(selected()).toBe("Thistle");
    fireEvent.click(
      within(sideTree()).getByRole("treeitem", { name: /^Linden/ }),
    );
    await waitFor(() => expect(selected()).toBe("Linden"));
    expect([
      gardenOf().querySelector('[aria-checked="true"]')?.textContent,
      answersOut(client),
    ]).toEqual([expect.stringMatching(/^Per plan/), 0]);
  });

  test("a press on Skip on a stall line, which stands on the bare canvas, hands the next card the keys and the canvas does not take them back", async () => {
    mountedIn(WREN, {
      stream: [
        describedAs(
          {
            ...fixture(),
            waiting: [],
            asks: [KINDS["one choice"]],
            tendies: fixture().tendies.map((one) =>
              one.id === WREN
                ? {
                    ...one,
                    state: {
                      kind: "missed" as const,
                      owes: "the rebase",
                      owedTo: null,
                      failure: "it went idle again after its reminder",
                      at: one.activeAt,
                    },
                  }
                : one,
            ),
          },
          WREN,
          GARDEN_TEMPLATE,
        ),
      ],
      script: NO_TRANSCRIPT,
    });
    await waitFor(() =>
      expect(gardenOf().querySelector("[data-call]")).not.toBeNull(),
    );
    await tend();
    await clicked(
      within(gardenOf().querySelector<HTMLElement>("[data-call]")!).getByRole(
        "button",
        { name: "Skip for now" },
      ),
    );
    expect([
      callHeld(),
      document.activeElement
        ?.closest("[data-card]")
        ?.hasAttribute("data-selected"),
    ]).toEqual([CAP_ASK.id, true]);
  });

  const awayAndBack = async (): Promise<void> => {
    await skips();
    await clicked(within(dialog()!).getByRole("button", { name: /^Go there/ }));
    await waitFor(() => expect(selected()).toBe("Thistle"));
    fireEvent.click(
      within(sideTree()).getByRole("treeitem", { name: /^Linden/ }),
    );
    await waitFor(() => expect(selected()).toBe("Linden"));
  };
  const FROM_REED = { ...lookFrom("look-reed"), from: REED };

  test("the words added to a proposal are there on the way back, and emptying them leaves the field and the focus where they are", async () => {
    await onBoard([KINDS["a proposed settings change"]], [FROM_REED]);
    const field = () =>
      within(gardenOf()).queryByRole<HTMLTextAreaElement>("textbox", {
        name: "Your words",
      });
    await clicked(
      within(gardenOf()).getByRole("button", { name: "Add words" }),
    );
    fireEvent.change(field()!, { target: { value: "Only at night" } });
    await tend();
    await awayAndBack();
    const kept = field()?.value;
    field()!.focus();
    fireEvent.change(field()!, { target: { value: "" } });
    expect([kept, field()?.value, document.activeElement === field()]).toEqual([
      "Only at night",
      "",
      true,
    ]);
  });

  test("a typed secret is never kept: after another garden its field is empty", async () => {
    await onBoard([KINDS["two secrets"]], [FROM_REED]);
    const field = () =>
      gardenOf().querySelector<HTMLInputElement>('input[type="password"]')!;
    fireEvent.change(field(), { target: { value: "made-up" } });
    await tend();
    await awayAndBack();
    expect(field().value).toBe("");
  });

  test("with nothing else waiting a skip says so and stays", async () => {
    const { client } = await onBoard([KINDS["one choice"]]);
    await tend();
    const on = document.activeElement;
    await skips();
    expect([
      strip()?.textContent,
      document.activeElement === on,
      dialog(),
      answersOut(client),
    ]).toEqual([
      expect.stringContaining("Nothing else needs you."),
      true,
      null,
      0,
    ]);
  });

  test("S skips from outside the board too, never opens the chat, and with nothing waiting does nothing", async () => {
    await onBoard([KINDS["one choice"], lookFrom("look-one")]);
    const row = within(sideTree()).getByRole("treeitem", { name: "Moss" });
    row.focus();
    await skips(row);
    const first = callHeld();
    cleanup();
    mountedIn(WREN, {
      stream: [
        describedAs({ ...fixture(), waiting: [], asks: [] }, WREN, OWN_ASKS),
      ],
      script: NO_TRANSCRIPT,
    });
    await waitFor(sideTree);
    await skips(document.body);
    expect([
      first,
      strip(),
      dialog(),
      body().queryByRole("dialog", { name: /^Talking to/ }),
    ]).toEqual([CAP_ASK.id, null, null, null]);
  });

  for (const [kind, ask] of Object.entries(KINDS))
    test(`T, S and Enter in any order answer nothing on ${kind}`, async () => {
      const { client } = await onBoard([ask]);
      await tend();
      for (const key of "setsesttesestsetssetet")
        await (key === "e" ? enter() : key === "t" ? tees() : skips());
      const card = gardenOf().querySelector<HTMLElement>("[data-ask]")!;
      expect([
        card.querySelectorAll('[aria-checked="true"]').length,
        [...card.querySelectorAll("input, textarea")]
          .map((field) => (field as HTMLInputElement).value)
          .join(""),
        answersOut(client),
      ]).toEqual([0, "", 0]);
    });

  // The key's own repeat presses whatever button holds the focus by then, as a real page does.
  const heldEnter = () =>
    act(async () => {
      for (const repeat of [false, true, true]) {
        const on = document.activeElement as HTMLElement;
        const left = fireEvent.keyDown(on, { key: "Enter", repeat });
        if (left && on.tagName === "BUTTON") fireEvent.click(on);
        await frame();
      }
    });

  test("a held Enter that moves the focus to a press never presses it: not on a question, a proposal, or the last field of a card", async () => {
    const picked: number[] = [];
    const sent: number[] = [];
    for (const ask of [
      KINDS["one choice"],
      KINDS["a proposed settings change"],
      KINDS["several questions"],
    ]) {
      const { client } = await onBoard([ask]);
      await tend();
      if (ask === KINDS["several questions"]) {
        for (const pick of ["a", "a"])
          fireEvent.keyDown(document.activeElement!, { key: pick });
        const field = gardenOf().querySelector<HTMLInputElement>(
          "[data-question-words]",
        )!;
        await act(async () => field.focus());
        fireEvent.change(field, { target: { value: "Because." } });
      }
      const before = gardenOf().querySelectorAll(
        '[aria-checked="true"]',
      ).length;
      await heldEnter();
      picked.push(
        gardenOf().querySelectorAll('[aria-checked="true"]').length - before,
      );
      sent.push(answersOut(client));
      cleanup();
    }
    expect([picked, sent]).toEqual([
      [0, 0, 0],
      [0, 0, 0],
    ]);
  });

  test("a held H opens the chat and writes nothing in it, while a letter held in the field itself still repeats", async () => {
    await onBoard([KINDS["one choice"]]);
    const down = (key: string, repeat: boolean) =>
      act(async () => {
        const on = document.activeElement as HTMLTextAreaElement;
        const left = fireEvent.keyDown(on, { key, repeat });
        if (left && on.tagName === "TEXTAREA")
          fireEvent.change(on, { target: { value: on.value + key } });
      });
    const field = () =>
      within(
        body().getByRole("dialog", { name: "Talking to Linden" }),
      ).getByRole<HTMLTextAreaElement>("textbox", { name: "Message" });
    await down("h", false);
    await waitFor(() => expect(document.activeElement).toBe(field()));
    for (const _ of [1, 2, 3]) await down("h", true);
    const opened = field().value;
    for (const repeat of [false, true, true]) await down("o", repeat);
    expect([opened, field().value]).toEqual(["", "ooo"]);
  });

  test("a held Enter on a stall line reminds nobody", async () => {
    const data = fixture();
    const { client } = mountedIn(WREN, {
      stream: [
        {
          ...data,
          asks: [],
          waiting: [],
          tendies: data.tendies.map((one) =>
            one.id === WREN
              ? {
                  ...one,
                  state: {
                    kind: "missed" as const,
                    owes: "the rebase",
                    owedTo: null,
                    failure: "it went idle again after its reminder",
                    at: one.activeAt,
                  },
                }
              : one,
          ),
          descriptions: [{ tendy: WREN, text: OWN_ASKS, kit: 1 }],
        },
      ],
      script: NO_TRANSCRIPT,
    });
    await waitFor(() =>
      expect(gardenOf().querySelector("[data-trouble]")).not.toBeNull(),
    );
    await tend();
    await heldEnter();
    expect([
      document.activeElement?.textContent,
      callsTo(client, "tendies.unstall"),
    ]).toEqual(["Remind it", []]);
  });

  test("with nothing waiting anywhere it says so, and offers only to stay", async () => {
    mounted({
      stream: [
        { ...fixture(), asks: [], waiting: [], tendies: fixture().tendies },
      ],
      script: NO_TRANSCRIPT,
    });
    await stepped("Fern");
    await tend();
    expect(dialog()?.textContent).toContain(
      "Nothing anywhere else does either.",
    );
    expect(
      within(dialog()!).queryByRole("button", { name: /^Go there/ }),
    ).toBeNull();
  });
});

describe("the toast's undo", () => {
  const press = async (name: string): Promise<void> => {
    await act(async () => {
      fireEvent.click(within(strip()!).getByRole("button", { name }));
      await frame();
    });
  };

  test("a started Tendy's toast offers Call back, which archives it, and the archive's toast offers Restore, which brings it back", async () => {
    const { client } = mounted({
      stream: [fixture()],
      script: {
        ...NO_TRANSCRIPT,
        "tendies.start": () =>
          answered({ kind: "done", done: { started: SPROUT } }),
        "tendies.end": () => answered({ kind: "done", done: { ended: true } }),
        "tendies.restore": () =>
          answered({ kind: "done", done: { restored: SPROUT } }),
      },
    });
    await waitFor(() => gardenLine(MOSS));
    startTendy();
    const dialog = body().getByRole("region", { name: "New Tendy in Home" });
    await act(async () =>
      openMenu(within(dialog).getByRole("button", { name: "Builder" })),
    );
    await act(async () =>
      fireEvent.click(body().getByRole("menuitem", { name: "Builder" })),
    );
    await within(dialog).findByRole("button", {
      name: "Runs on: The garden's fallbacks",
    });
    fireEvent.input(
      within(dialog).getByRole("textbox", { name: "What it is for" }),
      { target: { value: "Add the products test" } },
    );
    await act(async () =>
      fireEvent.click(within(dialog).getByRole("button", { name: /^Start/ })),
    );
    await waitFor(() =>
      expect(strip()?.textContent).toContain("Started a Tendy in Home."),
    );
    act(() => client.show(planted(fixture(), [sprout])));

    await press("Call back");
    expect(callsTo(client, "tendies.end")).toEqual([
      { tendy: SPROUT, why: "Called back from the toast after it started." },
    ]);
    await waitFor(() =>
      expect(strip()?.textContent).toContain("sprout is archived."),
    );

    await press("Restore");
    expect(callsTo(client, "tendies.restore")).toEqual([{ tendy: SPROUT }]);
  });

  test("an answer's toast offers Take back, which tells the asker the person withdrew it", async () => {
    const ask = fixture().asks[0]!;
    const { client } = narrowIn(WREN, {
      stream: [fixture()],
      script: {
        ...NO_TRANSCRIPT,
        "asks.answer": (input) =>
          answered({
            ask: input.ask,
            by: "person",
            at: "2026-11-11T11:00:00.000Z",
            replies: input.replies,
          }),
        "tendies.say": () =>
          answered({ kind: "done", done: { delivered: true } }),
      },
    });
    await talkedTo(WREN);
    const card = await waitFor(() => askIn(ask.id) as HTMLElement);
    await act(async () => {
      fireEvent.click(within(card).getByRole("radio", { name: "Per plan" }));
      await frame();
    });
    await waitFor(() =>
      expect(strip()?.textContent).toContain("You answered Linden."),
    );

    await press("Take back");
    expect(callsTo(client, "tendies.say")).toEqual([
      {
        tendy: ask.from,
        words:
          'I take back my answer to "Cap per endpoint, or per plan?". Treat it as unanswered, and ask me again if you still need it.',
        id: "id-1",
        goes: "now",
        files: [],
        pointed: [],
      },
    ]);
    expect(strip()?.textContent).toContain(
      "Told Linden you took the answer back.",
    );
  });

  test("an answer to a program's question offers no Take back, since the answer has gone to the program", async () => {
    const ask = { ...fixture().asks[0]!, askedBy: "program" as const };
    narrowIn(WREN, {
      stream: [{ ...fixture(), asks: [ask, ...fixture().asks.slice(1)] }],
      script: {
        ...NO_TRANSCRIPT,
        "asks.answer": (input) =>
          answered({
            ask: input.ask,
            by: "person",
            at: "2026-11-11T11:00:00.000Z",
            replies: input.replies,
          }),
      },
    });
    await talkedTo(WREN);
    const card = await waitFor(() => askIn(ask.id) as HTMLElement);
    await act(async () => {
      fireEvent.click(within(card).getByRole("radio", { name: "Per plan" }));
      await frame();
    });
    await waitFor(() =>
      expect(strip()?.textContent).toContain("You answered Linden."),
    );
    expect(
      within(strip()!).queryByRole("button", { name: "Take back" }),
    ).toBeNull();
  });

  test("an archive from a row's menu offers Restore, and the toast still leaves on its own", async () => {
    const { client, clock } = mounted({
      script: {
        ...NO_TRANSCRIPT,
        "tendies.end": () => answered({ kind: "done", done: { ended: true } }),
      },
    });
    await waitFor(() => gardenLine(MOSS));
    await menuOf(gardenLine(MOSS), "Archive");
    expect(callsTo(client, "tendies.end")).toEqual([
      { tendy: MOSS, why: "Archived from its row's menu." },
    ]);
    await waitFor(() =>
      expect(
        within(strip()!).getByRole("button", { name: "Restore" }),
      ).toBeDefined(),
    );
    act(() => clock.advance(TOAST_MS));
    expect(strip()).toBeNull();
  });
});

describe("a Tendy's name renames in place, and every way to rename opens that one field", () => {
  const FERN_GARDEN = TendyId.spelled("t-fern");
  const frameOf = () => document.querySelector("[data-shell]") as HTMLElement;
  const head = () =>
    frameOf().querySelector<HTMLElement>("[data-shell-body] header")!;
  const sideLine = (tendy: TendyId) =>
    frameOf().querySelector<HTMLElement>(
      `[data-shell-side] [role="treeitem"][data-garden="${tendy}"]`,
    )!;
  const templated = (data: Data): Data => ({
    ...data,
    descriptions: data.tendies.map((one) => ({
      tendy: one.id,
      kit: 1,
      text: one.parent === null ? HOME_TEMPLATE : GARDEN_TEMPLATE,
    })),
  });
  const TAKEN =
    "Thistle is taken by Thistle: type a name no other Tendy here goes by.";
  const RENAMES: Script = {
    ...NO_TRANSCRIPT,
    "tendies.rename": (input) =>
      input.name === "Thistle"
        ? answered({
            kind: "refused",
            refusal: { kind: { kind: "invalid" }, why: TAKEN },
          })
        : answered({ kind: "done", done: { name: input.name } }),
  };
  const shownName = (place: HTMLElement, name: string) =>
    [...place.querySelectorAll<HTMLElement>("[data-name-in-place]")].find(
      (one) => one.textContent === name,
    )!;
  const field = (place: HTMLElement) =>
    within(place).queryByRole("textbox", {
      name: "Tendy name",
    }) as HTMLInputElement | null;
  const doubled = async (place: HTMLElement, name: string) => {
    const shown = shownName(place, name);
    const picksWord = fireEvent.mouseDown(shown, { detail: 2 });
    await act(async () => void fireEvent.doubleClick(shown));
    return picksWord;
  };
  const typed = (place: HTMLElement, name: string) =>
    fireEvent.change(field(place)!, { target: { value: name } });
  const keyed = async (place: HTMLElement, key: string) =>
    act(async () => void fireEvent.keyDown(field(place)!, { key }));
  const left = async (place: HTMLElement) =>
    act(async () => void fireEvent.blur(field(place)!));
  const hintOf = (press: HTMLElement): string | null =>
    press.querySelector("kbd")?.textContent ?? null;

  const PLACES: readonly {
    readonly where: string;
    readonly at: TendyId;
    readonly tendy: TendyId;
    readonly name: string;
    readonly place: () => HTMLElement;
  }[] = [
    {
      where: "the garden's title",
      at: MOSS,
      tendy: MOSS,
      name: "Moss",
      place: () => within(head()).getByRole("heading", { level: 1 }),
    },
    {
      where: "the Tendy line under Home's title",
      at: JUNIPER,
      tendy: JUNIPER,
      name: "Juniper",
      place: head,
    },
    {
      where: "a sidebar row",
      at: JUNIPER,
      tendy: FERN_GARDEN,
      name: "Fern",
      place: () => sideLine(FERN_GARDEN),
    },
  ];

  for (const { where, at, tendy, name, place } of PLACES) {
    test(`double-clicking ${where} opens the name in a field there; Esc and an unchanged name send nothing, a refusal keeps the field open with the daemon's words, and Enter or leaving sends the new name once`, async () => {
      const { client } = (
        at === JUNIPER
          ? mounted
          : (scene: Partial<Scene>) => mountedIn(at, scene)
      )({ stream: [templated(fixture())], script: RENAMES });
      await waitFor(() => shownName(place(), name));
      const picksWord = await doubled(place(), name);
      const box = field(place())!;
      expect([
        picksWord,
        box.value,
        document.activeElement === box,
        box.selectionStart,
        box.selectionEnd,
      ]).toEqual([false, name, true, 0, name.length]);
      typed(place(), "brand new");
      await keyed(place(), "Escape");
      expect([field(place()), shownName(place(), name) === undefined]).toEqual([
        null,
        false,
      ]);
      await doubled(place(), name);
      await left(place());
      expect([callsTo(client, "tendies.rename"), field(place())]).toEqual([
        [],
        null,
      ]);
      await doubled(place(), name);
      typed(place(), "Thistle");
      await keyed(place(), "Enter");
      await waitFor(() =>
        expect(within(place()).getByRole("alert").textContent).toBe(TAKEN),
      );
      expect(field(place())?.value).toBe("Thistle");
      typed(place(), "brand new");
      const box2 = field(place())!;
      await act(async () => {
        fireEvent.keyDown(box2, { key: "Enter" });
        fireEvent.blur(box2);
      });
      expect(callsTo(client, "tendies.rename")).toEqual([
        { tendy, name: "Thistle" },
        { tendy, name: "brand new" },
      ]);
      await waitFor(() => expect(field(place())).toBeNull());
      await doubled(place(), name);
      typed(place(), "brand newer");
      await left(place());
      expect(callsTo(client, "tendies.rename").at(-1)).toEqual({
        tendy,
        name: "brand newer",
      });
    });
  }

  test("after a refused rename by key, leaving the field for another press keeps focus there once the new name is kept, never back on the name", async () => {
    mountedIn(MOSS, { stream: [templated(fixture())], script: RENAMES });
    const name = await waitFor(() =>
      within(head()).getByRole("button", { name: "Rename Moss" }),
    );
    await act(async () => void fireEvent.click(name, { detail: 0 }));
    typed(head(), "Thistle");
    await keyed(head(), "Enter");
    await waitFor(() =>
      expect(within(head()).getByRole("alert").textContent).toBe(TAKEN),
    );
    typed(head(), "Rowan");
    const elsewhere = sideLine(FERN_GARDEN);
    await act(async () => {
      elsewhere.focus();
      fireEvent.blur(field(head())!);
    });
    await waitFor(() => expect(field(head())).toBeNull());
    expect(document.activeElement).toBe(elsewhere);
  });

  test("a rename to an empty name refused as the field is left closes it: the head shows the name as it was, no field and no refusal, and the composer keeps the focus", async () => {
    const EMPTY = "A Tendy needs a name: type one.";
    const { client } = mountedIn(MOSS, {
      stream: [templated(fixture())],
      script: {
        ...RENAMES,
        "tendies.rename": (input) =>
          input.name === ""
            ? answered({
                kind: "refused",
                refusal: { kind: { kind: "invalid" }, why: EMPTY },
              })
            : answered({ kind: "done", done: { name: input.name } }),
      },
    });
    const name = await waitFor(() =>
      within(head()).getByRole("button", { name: "Rename Moss" }),
    );
    await act(async () => void fireEvent.click(name, { detail: 0 }));
    typed(head(), "");
    await act(
      async () =>
        void fireEvent.click(
          await body().findByRole("button", { name: "Say something to Moss" }),
        ),
    );
    const composer = document.activeElement;
    expect(callsTo(client, "tendies.rename")).toEqual([
      { tendy: MOSS, name: "" },
    ]);
    await waitFor(() => expect(field(head())).toBeNull());
    expect([
      within(head()).getByRole("heading", { level: 1 }).textContent,
      within(head()).queryByRole("alert"),
      document.activeElement === composer,
      composer?.tagName,
    ]).toEqual(["Moss", null, true, "TEXTAREA"]);
  });

  test("an empty name refused by Enter and refused again in the same words as the field is left closes it on the name as it was", async () => {
    const EMPTY = "A Tendy needs a name: type one.";
    const { client } = mountedIn(MOSS, {
      stream: [templated(fixture())],
      script: {
        ...RENAMES,
        "tendies.rename": (input) =>
          input.name === ""
            ? answered({
                kind: "refused",
                refusal: { kind: { kind: "invalid" }, why: EMPTY },
              })
            : answered({ kind: "done", done: { name: input.name } }),
      },
    });
    const name = await waitFor(() =>
      within(head()).getByRole("button", { name: "Rename Moss" }),
    );
    await act(async () => void fireEvent.click(name, { detail: 0 }));
    typed(head(), "");
    await keyed(head(), "Enter");
    await waitFor(() =>
      expect(within(head()).getByRole("alert").textContent).toBe(EMPTY),
    );
    await act(
      async () =>
        void fireEvent.click(
          await body().findByRole("button", { name: "Say something to Moss" }),
        ),
    );
    expect(callsTo(client, "tendies.rename")).toEqual([
      { tendy: MOSS, name: "" },
      { tendy: MOSS, name: "" },
    ]);
    await waitFor(() => expect(field(head())).toBeNull());
    expect([
      within(head()).getByRole("heading", { level: 1 }).textContent,
      within(head()).queryByRole("alert"),
    ]).toEqual(["Moss", null]);
  });

  test("an empty name refused by Enter leaves the field as wide as the name it opened on, with the refusal beside or under it", async () => {
    const EMPTY = "A Tendy needs a name: type one.";
    mountedIn(MOSS, {
      stream: [templated(fixture())],
      script: {
        ...RENAMES,
        "tendies.rename": (input) =>
          input.name === ""
            ? answered({
                kind: "refused",
                refusal: { kind: { kind: "invalid" }, why: EMPTY },
              })
            : answered({ kind: "done", done: { name: input.name } }),
      },
    });
    const name = await waitFor(() =>
      within(head()).getByRole("button", { name: "Rename Moss" }),
    );
    await act(async () => void fireEvent.click(name, { detail: 0 }));
    const opened = (field(head()) as HTMLInputElement).size;
    typed(head(), "");
    await keyed(head(), "Enter");
    await waitFor(() =>
      expect(within(head()).getByRole("alert").textContent).toBe(EMPTY),
    );
    const box = field(head()) as HTMLInputElement;
    expect([
      opened,
      box.size,
      box.parentElement === within(head()).getByRole("alert").parentElement,
      box.parentElement!.classList.contains("flex-wrap"),
    ]).toEqual([4, 4, true, true]);
  });

  for (const { answer, sent } of [
    { answer: "a refusal", sent: "Thistle" },
    { answer: "a kept name", sent: "Rowan" },
  ])
    test(`${answer} that arrives after another Tendy's name was opened leaves that field open, with what is typed and the focus in it`, async () => {
      const { client } = mountedIn(MOSS, {
        stream: [templated(fixture())],
        script: RENAMES,
      });
      const name = await waitFor(() =>
        within(head()).getByRole("button", { name: "Rename Moss" }),
      );
      await act(async () => void fireEvent.click(name, { detail: 0 }));
      typed(head(), sent);
      const lets = client.holds();
      await left(head());
      await doubled(sideLine(FERN_GARDEN), "Fern");
      typed(sideLine(FERN_GARDEN), "Fernleaf");
      await act(async () => {
        lets();
        await frame();
      });
      expect(callsTo(client, "tendies.rename")).toEqual([
        { tendy: MOSS, name: sent },
      ]);
      const fern = field(sideLine(FERN_GARDEN));
      expect([
        fern?.value,
        document.activeElement === fern,
        field(head()),
        within(head()).queryByRole("alert"),
      ]).toEqual(["Fernleaf", true, null, null]);
    });

  test("a single click on a sidebar row still steps into its garden at once, and Home's place name opens no field", async () => {
    mounted({ script: RENAMES });
    await waitFor(() => sideLine(MOSS));
    await act(async () => void fireEvent.click(sideLine(MOSS)));
    expect(selected()).toBe("Moss");
    const home = document.querySelector<HTMLElement>("[data-side-home]")!;
    await act(
      async () => void fireEvent.doubleClick(within(home).getByText("Home")),
    );
    expect(field(home)).toBeNull();
  });

  test("one press on the head's name, or Enter on it, opens its field with the name selected, and its tooltip says Rename Moss with R as a key after the words", async () => {
    mountedIn(MOSS, { stream: [templated(fixture())], script: RENAMES });
    const name = await waitFor(() =>
      within(head()).getByRole("button", { name: "Rename Moss" }),
    );
    await act(async () => void fireEvent.focus(name));
    const tip = tipSaid(body().getByRole("tooltip"));
    await act(async () => void fireEvent.click(name, { detail: 1 }));
    const pressed = field(head())!;
    const byPress = [
      pressed.value,
      document.activeElement === pressed,
      pressed.selectionStart,
      pressed.selectionEnd,
    ];
    await keyed(head(), "Escape");
    const again = within(head()).getByRole("button", { name: "Rename Moss" });
    again.focus();
    await act(async () => {
      fireEvent.keyDown(again, { key: "Enter" });
      fireEvent.click(again, { detail: 0 });
    });
    const entered = field(head())!;
    expect([
      tip,
      byPress,
      [
        entered.value,
        document.activeElement === entered,
        entered.selectionStart,
        entered.selectionEnd,
      ],
    ]).toEqual([
      ["Rename Moss", "R"],
      ["Moss", true, 0, 4],
      ["Moss", true, 0, 4],
    ]);
  });

  test("a double-click on the head's name opens its field once, with the name selected, each press landing on what is under the pointer", async () => {
    const { client } = mountedIn(MOSS, {
      stream: [templated(fixture())],
      script: RENAMES,
    });
    await waitFor(() =>
      within(head()).getByRole("button", { name: "Rename Moss" }),
    );
    const under = (): HTMLElement =>
      field(head()) ??
      within(head()).getByRole("button", { name: "Rename Moss" });
    await act(async () => {
      fireEvent.mouseDown(under(), { detail: 1 });
      fireEvent.click(under(), { detail: 1 });
    });
    await act(async () => {
      fireEvent.mouseDown(under(), { detail: 2 });
      fireEvent.click(under(), { detail: 2 });
      fireEvent.doubleClick(under(), { detail: 2 });
    });
    const opened = field(head())!;
    expect([
      opened.value,
      document.activeElement === opened,
      opened.selectionStart,
      opened.selectionEnd,
      callsTo(client, "tendies.rename"),
    ]).toEqual(["Moss", true, 0, 4, []]);
  });

  test("the head's name field draws the app's one focus ring and nothing takes it off", async () => {
    mountedIn(MOSS, { stream: [templated(fixture())], script: RENAMES });
    const name = await waitFor(() =>
      within(head()).getByRole("button", { name: "Rename Moss" }),
    );
    await act(async () => void fireEvent.click(name, { detail: 1 }));
    const opened = field(head())!;
    expect([
      FOCUS_RING.split(" ").filter((one) => !opened.classList.contains(one)),
      opened.classList.contains("outline-none"),
    ]).toEqual([[], false]);
  });

  test("the head of the garden in view holds no Rename press, and R there still opens the head's own field", async () => {
    const { client } = mountedIn(MOSS, {
      stream: [templated(fixture())],
      script: RENAMES,
    });
    await waitFor(() =>
      within(head()).getByRole("heading", { level: 1, name: "Moss" }),
    );
    expect(
      within(head()).queryByRole("button", { name: "Rename" }) === null
        ? "no Rename press"
        : "a Rename press",
    ).toBe("no Rename press");
    await act(
      async () =>
        void fireEvent.keyDown(
          frameOf().querySelector<HTMLElement>("[data-shell-body]")!,
          { key: "r" },
        ),
    );
    expect([
      field(within(head()).getByRole("heading", { level: 1 }))?.value,
      body().queryByRole("dialog") === null,
    ]).toEqual(["Moss", true]);
    typed(head(), "Moss two");
    await keyed(head(), "Enter");
    expect(callsTo(client, "tendies.rename")).toEqual([
      { tendy: MOSS, name: "Moss two" },
    ]);
  });

  test("R in the garden opens the head's field, at Home on the Tendy line under the place", async () => {
    mounted({ stream: [templated(fixture())], script: RENAMES });
    await waitFor(() =>
      within(head()).getByRole("heading", { level: 1, name: "Home" }),
    );
    await act(
      async () =>
        void fireEvent.keyDown(
          frameOf().querySelector<HTMLElement>("[data-shell-body]")!,
          { key: "r" },
        ),
    );
    expect([
      field(head())?.value,
      within(head()).getByRole("heading", { level: 1 }).textContent,
    ]).toEqual(["Juniper", "Home"]);
  });

  test("the Backyard is never renamed or archived from the keys: its head's name is plain, R opens no field on its board or its shelf, and ⌫ on its shelf ends nothing", async () => {
    const { client } = mountedIn(BACKYARD, {
      stream: [templated(snoozedFixture())],
      script: {
        ...RENAMES,
        "tendies.end": () => answered({ kind: "done", done: { ended: true } }),
      },
    });
    await waitFor(() =>
      within(head()).getByRole("heading", { level: 1, name: "Backyard" }),
    );
    const pressable = within(head())
      .queryAllByRole("button")
      .map((one) => one.getAttribute("aria-label") ?? one.textContent);
    await act(
      async () =>
        void fireEvent.keyDown(
          frameOf().querySelector<HTMLElement>("[data-shell-body]")!,
          { key: "r" },
        ),
    );
    const onBoard = field(head());
    const shelf = document.querySelector<HTMLElement>("[data-shelf]")!;
    const fold = within(shelf).getByRole("button", { name: "Backyard" });
    fold.focus();
    await act(async () => void fireEvent.keyDown(fold, { key: "r" }));
    await act(async () => void fireEvent.keyDown(fold, { key: "Backspace" }));
    expect([
      pressable.filter((one) => one?.startsWith("Rename")),
      onBoard,
      field(head()),
      field(shelf),
      callsTo(client, "tendies.end"),
    ]).toEqual([[], null, null, null, []]);
  });

  test("a Backyard that empties while it is open stays open, shows nowhere else, and still opens from a link", async () => {
    const heading = () =>
      within(head()).getByRole("heading", { level: 1 }).textContent;
    const shelf = () => document.querySelector("[data-shelf]") !== null;
    const { client } = mountedIn(BACKYARD, {
      stream: [templated(snoozedFixture())],
      script: NO_TRANSCRIPT,
    });
    await waitFor(() => expect(heading()).toBe("Backyard"));
    const before = shelf();
    await act(async () => client.show(templated(leftBehindFixture())));
    await waitFor(() => expect(shelf()).toBe(false));
    const stayed = [heading(), document.querySelector('[role="alert"]')];
    cleanup();
    mountedIn(BACKYARD, {
      stream: [templated(leftBehindFixture())],
      script: NO_TRANSCRIPT,
    });
    await waitFor(() => expect(heading()).toBe("Backyard"));
    expect([before, stayed, shelf()]).toEqual([
      true,
      ["Backyard", null],
      false,
    ]);
  });

  test("R on a focused sidebar row opens that row's field", async () => {
    mounted({ script: RENAMES });
    const line = await waitFor(() => sideLine(MOSS));
    line.focus();
    await act(async () => void fireEvent.keyDown(line, { key: "r" }));
    expect(field(sideLine(MOSS))?.value).toBe("Moss");
  });

  test("a sidebar row's menu offers Rename with its glyph and R, and it opens that row's field", async () => {
    const { client } = mounted({ script: RENAMES });
    const line = await waitFor(() => sideLine(MOSS));
    await act(async () => {
      openMenu(within(line).getByRole("button", { name: /^More: / }));
      await frame();
    });
    const item = body()
      .getAllByRole("menuitem")
      .find((one) => one.textContent?.startsWith("Rename"))!;
    expect([item.querySelector("svg") !== null, hintOf(item)]).toEqual([
      true,
      "R",
    ]);
    await act(async () => fireEvent.click(item));
    expect(field(sideLine(MOSS))?.value).toBe("Moss");
    typed(sideLine(MOSS), "Moss two");
    await keyed(sideLine(MOSS), "Enter");
    expect(callsTo(client, "tendies.rename")).toEqual([
      { tendy: MOSS, name: "Moss two" },
    ]);
  });

  test("the jump palette offers Rename with R, and it opens the head's field of the garden in view", async () => {
    mountedIn(MOSS, { stream: [templated(fixture())], script: RENAMES });
    await waitFor(() =>
      within(head()).getByRole("heading", { level: 1, name: "Moss" }),
    );
    await act(async () =>
      fireEvent.keyDown(document.body, { key: "k", metaKey: true }),
    );
    await act(async () =>
      fireEvent.change(
        body().getByRole("combobox", {
          name: "Jump to a garden, a Tendy or a setting",
        }),
        { target: { value: "rename" } },
      ),
    );
    const option = body()
      .getAllByRole("option")
      .find((one) => one.textContent?.startsWith("Rename"))!;
    expect(hintOf(option)).toBe("R");
    await act(async () => fireEvent.click(option));
    expect(
      field(within(head()).getByRole("heading", { level: 1 }))?.value,
    ).toBe("Moss");
  });
});

describe("a press on a garden's board reaches the daemon through the page", () => {
  const PLAN = "plan";
  const merge = {
    kind: "press",
    label: "Merge",
    tool: "pr.merge",
    input: { pr: 42 },
    open: ["method"],
    glyph: null,
  } as const;
  const ping = {
    kind: "press",
    label: "Ping",
    tool: "pr.ping",
    input: {},
    open: [],
    glyph: null,
  } as const;
  const pressing = (): Data => {
    const data = fixture();
    return {
      ...data,
      drawn: data.drawn.map((one) =>
        one.by === MOSS && one.region === PLAN
          ? { ...one, view: { kind: "stack", items: [ping, merge] } }
          : one,
      ),
    };
  };
  const pressScript: Script = {
    ...NO_TRANSCRIPT,
    "boards.fields": () =>
      answered([
        {
          name: "method",
          required: true,
          says: null,
          takes: { kind: "choice", of: ["squash", "rebase"] },
        },
      ]),
    "boards.press": () => answered({ kind: "done", done: { merged: 42 } }),
  };
  const planButton = (name: string): HTMLElement =>
    within(headed("Plan")).getByRole("button", { name });

  test("a region's press with no open field sends boards.press with the board, the region, its place, its label, its tool and its input, and shows that it ran", async () => {
    const { client } = mountedIn(MOSS, {
      stream: [pressing()],
      script: pressScript,
    });
    await waitFor(() => planButton("Ping"));
    await act(async () => fireEvent.click(planButton("Ping")));
    await waitFor(() =>
      expect(callsTo(client, "boards.press")).toEqual([
        {
          board: { kind: "tendy", tendy: MOSS },
          region: PLAN,
          at: 0,
          label: "Ping",
          tool: "pr.ping",
          input: {},
        },
      ]),
    );
    await waitFor(() =>
      expect(
        headed("Plan")
          .querySelector('[data-press="0"] [data-ran]')
          ?.getAttribute("aria-hidden"),
      ).toBeNull(),
    );
  });

  test("a press with an open field asks boards.fields what it takes, then sends what is chosen in it", async () => {
    const { client } = mountedIn(MOSS, {
      stream: [pressing()],
      script: pressScript,
    });
    await waitFor(() =>
      expect(headed("Plan").querySelector("select")).not.toBeNull(),
    );
    expect(callsTo(client, "boards.fields")).toEqual([
      { board: { kind: "tendy", tendy: MOSS }, tool: "pr.merge" },
    ]);
    fireEvent.change(headed("Plan").querySelector("select")!, {
      target: { value: "rebase" },
    });
    await act(async () => fireEvent.click(planButton("Merge")));
    await waitFor(() =>
      expect(callsTo(client, "boards.press")).toEqual([
        {
          board: { kind: "tendy", tendy: MOSS },
          region: PLAN,
          at: 1,
          label: "Merge",
          tool: "pr.merge",
          input: { pr: 42, method: "rebase" },
        },
      ]),
    );
  });

  test("a press the daemon refuses says why under it", async () => {
    mountedIn(MOSS, {
      stream: [pressing()],
      script: {
        ...pressScript,
        "boards.press": () =>
          answered({
            kind: "refused",
            refusal: { kind: { kind: "invalid" }, why: "pr 42 is closed" },
          }),
      },
    });
    await waitFor(() => planButton("Ping"));
    await act(async () => fireEvent.click(planButton("Ping")));
    await waitFor(() =>
      expect(
        headed("Plan").querySelector("[data-press-refused]")?.textContent,
      ).toBe("pr 42 is closed"),
    );
  });

  test("taking, on the repository line of a garden that holds its own, the repository Home gives writes null as settings.write, and a refusal is told on the line", async () => {
    const data = fixture();
    const own = {
      ...data,
      repositories: data.repositories.map((one) =>
        one.garden === MOSS
          ? {
              ...one,
              repository: "git@github.com:you/tend.git",
              from: { kind: "chosen", at: MOSS } as const,
            }
          : one,
      ),
    };
    const folders = (asked: { readonly at: string | null }) =>
      answered({
        at: asked.at ?? "/Users/you",
        folders: asked.at === "/Users/you/code" ? ["shelf"] : [],
        known: [],
      });
    const { client } = mountedIn(MOSS, {
      stream: [own],
      script: {
        ...NO_TRANSCRIPT,
        "folders.list": folders,
        "settings.write": () =>
          answered({
            kind: "refused",
            refusal: { kind: { kind: "invalid" }, why: "the shelf is gone" },
          }),
      },
    });
    const line = await waitFor(
      () => document.querySelector("[data-repository-line]") as HTMLElement,
    );
    fireEvent.click(
      within(line).getByRole("button", { name: /^Repository: tend/ }),
    );
    const picker = within(body().getByRole("dialog"));
    fireEvent.change(picker.getByRole("searchbox"), {
      target: { value: "/Users/you/code/shelf" },
    });
    await act(async () =>
      fireEvent.click(
        await waitFor(() =>
          picker.getByRole("button", { name: "Choose shelf" }),
        ),
      ),
    );
    await waitFor(() =>
      expect(callsTo(client, "settings.write")).toEqual([
        { tendy: MOSS, id: "repository", path: [], value: null },
      ]),
    );
    await waitFor(() =>
      expect(
        within(
          document.querySelector("[data-repository-line]") as HTMLElement,
        ).getByRole("alert").textContent,
      ).toBe("the shelf is gone"),
    );
  });

  test("the repository chip at the head's end browses the garden's own machine as folders.list", async () => {
    const { client } = mountedIn(MOSS, {
      stream: [fixture()],
      script: {
        ...NO_TRANSCRIPT,
        "folders.list": () =>
          answered({ at: "/Users/you", folders: ["code"], known: [] }),
      },
    });
    const line = await waitFor(
      () =>
        document.querySelector(
          "[data-head-cluster] [data-repository-line]",
        ) as HTMLElement,
    );
    fireEvent.click(
      within(line).getByRole("button", { name: /^Repository: shelf/ }),
    );
    await waitFor(() => body().getByRole("option", { name: "code" }));
    expect(callsTo(client, "folders.list")[0]).toEqual({
      on: { kind: "garden", garden: MOSS },
      at: "/Users/you/code/shelf",
    });
  });
});

describe("each pane says where it is, under its tabs", () => {
  const LINDEN = TendyId.spelled("t-tidal-wren");
  const LINDEN_TAB = { kind: "tendy", tendy: LINDEN } as const;
  const frameOf = () => document.querySelector("[data-shell]") as HTMLElement;
  const topOf = () => frameOf().querySelector<HTMLElement>("[data-shell-top]")!;
  const templated = (data: Data): Data => ({
    ...data,
    descriptions: data.tendies.map((one) => ({
      tendy: one.id,
      kit: 1,
      text: one.parent === null ? HOME_TEMPLATE : GARDEN_TEMPLATE,
    })),
  });
  const described = { stream: [templated(fixture())], script: NO_TRANSCRIPT };

  const panelOf = (name: string) =>
    document.querySelector<HTMLElement>(
      `[role="tabpanel"][aria-label="${name}"]`,
    )!;
  const lineIn = (place: HTMLElement) =>
    place.querySelector<HTMLElement>('nav[aria-label="Where you are"]');
  const stepsIn = (place: HTMLElement) =>
    [...(lineIn(place)?.querySelectorAll("button") ?? [])].map(
      (step) => step.textContent,
    );

  const MOSS_TAB = { kind: "tendy", tendy: MOSS } as const;
  const FERN_TAB = { kind: "tendy", tendy: TendyId.spelled("t-fern") } as const;
  const TANSY_TAB = {
    kind: "tendy",
    tendy: TendyId.spelled("t-pale-rush"),
  } as const;
  const splitOpening = (left: OpenTab, right: OpenTab): Opening => {
    const splitting = split(opened(workspaceOf([HOME], HOME), left), "right", {
      width: 0,
      height: 0,
    });
    if (splitting.kind !== "split") throw new Error("the split was refused");
    const kept = workspaceText(opened(splitting.workspace, right));
    return { ...HOME_OPENING, place: { read: () => kept, write: () => {} } };
  };
  const panes = () => [
    ...document.querySelectorAll<HTMLElement>("[data-pane]"),
  ];
  const shownIn = () => panes().map((pane) => pane.getAttribute("aria-label"));
  const pressedIn = async (place: HTMLElement) => {
    await act(async () => {
      fireEvent.pointerDown(place);
      fireEvent.click(place);
    });
  };

  test("the top bar holds what belongs to the window: no path and no Out", async () => {
    mountedIn(LINDEN, described);
    await waitFor(() => expect(selected()).toBe("Linden"));
    expect({
      path:
        within(topOf()).queryByRole("navigation", { name: "Where you are" }) !==
        null,
      out: within(topOf()).queryByRole("button", { name: "Out" }) !== null,
    }).toEqual({ path: false, out: false });
  });

  test("a garden two levels down shows the gardens around it in its pane, in order, each going there, and not its own name; Home shows no line", async () => {
    mountedIn(LINDEN, described);
    await waitFor(() => expect(selected()).toBe("Linden"));
    await act(async () => {});
    const panel = panelOf("Linden");
    expect(stepsIn(panel)).toEqual(["Home", "Moss"]);
    fireEvent.click(
      within(lineIn(panel)!).getByRole("button", { name: "Moss" }),
    );
    await waitFor(() => expect(selected()).toBe("Moss"));
    expect(stepsIn(panelOf("Moss"))).toEqual(["Home"]);
    fireEvent.click(
      within(lineIn(panelOf("Moss"))!).getByRole("button", { name: "Home" }),
    );
    await waitFor(() => expect(selected()).toBe("Home"));
    expect(
      document.querySelector('nav[aria-label="Where you are"]'),
    ).toBeNull();
  });

  test("with a split, each pane's line is about its own tab, and pressing a step moves that pane only", async () => {
    mountedOn(described, splitOpening(LINDEN_TAB, MOSS_TAB), { runs: [] });
    await waitFor(() => expect(shownIn()).toEqual(["Linden", "Moss"]));
    await act(async () => {});
    expect(panes().map(stepsIn)).toEqual([["Home", "Moss"], ["Home"]]);
    await pressedIn(
      within(lineIn(panes()[0]!)!).getByRole("button", { name: "Home" }),
    );
    expect(shownIn()).toEqual(["Home", "Moss"]);
    expect(panes().map(stepsIn)).toEqual([[], ["Home"]]);
  });

  test("Out in a pane steps that pane out, and Esc steps out the pane that has the focus", async () => {
    mountedOn(described, splitOpening(TANSY_TAB, FERN_TAB), { runs: [] });
    await waitFor(() =>
      expect(shownIn()).toEqual(["Safety reviewer for Thistle", "Fern"]),
    );
    await act(async () => {});
    const out = within(panes()[0]!).queryByRole("button", { name: "Out" });
    expect(out === null ? "no Out in the pane" : "Out in the pane").toBe(
      "Out in the pane",
    );
    await pressedIn(out!);
    expect(shownIn()).toEqual(["Thistle", "Fern"]);
    await act(
      async () =>
        void fireEvent.keyDown(frameOf().querySelector("[data-shell-body]")!, {
          key: "Escape",
        }),
    );
    expect(shownIn()).toEqual(["Moss", "Fern"]);
  });

  test("a Settings tab shows no line saying where you are", async () => {
    mountedOn(
      described,
      openingOf([LINDEN_TAB, { kind: "settings" }], { kind: "settings" }),
      { runs: [] },
    );
    await waitFor(() => expect(selected()).toBe("Settings"));
    await act(async () => {});
    expect(
      document.querySelector('nav[aria-label="Where you are"]') === null
        ? "no line"
        : "a line",
    ).toBe("no line");
  });

  const stripsIn = (place: HTMLElement) => [
    ...place.querySelectorAll<HTMLElement>("[data-garden-strip]"),
  ];
  const headless = (data: Data): Data => ({
    ...data,
    descriptions: data.descriptions.map((one) =>
      one.tendy === LINDEN
        ? { ...one, text: 'root = Stack("stack", [Regions()])' }
        : one,
    ),
  });

  test("a garden has one strip under its tabs, first in its body, whether its description names the head or not", async () => {
    for (const data of [templated(fixture()), headless(templated(fixture()))]) {
      mountedIn(LINDEN, { stream: [data], script: NO_TRANSCRIPT });
      await waitFor(() => expect(selected()).toBe("Linden"));
      await act(async () => {});
      const panel = panelOf("Linden");
      const strips = stripsIn(panel);
      const scroller = strips[0]!.closest<HTMLElement>(".overflow-y-auto")!;
      expect({
        strips: strips.length,
        lines: document.querySelectorAll('nav[aria-label="Where you are"]')
          .length,
        first: strips[0]!.contains(
          panel.querySelector("button, h1, h2, h3, nav, p, section"),
        ),
        tight: [
          /\bfirst:pt-/.test(scroller.className),
          strips[0]!.className.split(" ").includes("min-h-7"),
        ],
      }).toEqual({ strips: 1, lines: 1, first: true, tight: [false, true] });
      cleanup();
    }
  });

  test("a garden's strip and Home's have the room above them under the tabs that a Settings page's first row has", async () => {
    const topOf = (element: HTMLElement) =>
      element.className
        .split(" ")
        .filter((one) => one.startsWith("pt-") || one.startsWith("py-"))
        .join(" ");
    mountedIn(LINDEN, {
      stream: [templated(fixture())],
      script: NO_TRANSCRIPT,
    });
    await waitFor(() => expect(selected()).toBe("Linden"));
    await act(async () => {});
    const garden = topOf(
      stripsIn(panelOf("Linden"))[0]!.closest<HTMLElement>(".overflow-y-auto")!,
    );
    cleanup();
    mountedOn(described, HOME_OPENING, { runs: [] });
    await waitFor(() => expect(selected()).toBe("Home"));
    await act(async () => {});
    const home = topOf(
      stripsIn(panelOf("Home"))[0]!.closest<HTMLElement>(".overflow-y-auto")!,
    );
    cleanup();
    mountedOn(
      described,
      openingOf([LINDEN_TAB, { kind: "settings" }], { kind: "settings" }),
      { runs: [] },
    );
    await waitFor(() => expect(selected()).toBe("Settings"));
    const settings = topOf(panelOf("Settings"));
    expect({ garden, home }).toEqual({ garden: settings, home: settings });
  });

  test("Home has the same strip: its name and its Tendy, no back and no path", async () => {
    mountedOn(described, HOME_OPENING, { runs: [] });
    await waitFor(() => expect(selected()).toBe("Home"));
    await act(async () => {});
    const strips = stripsIn(panelOf("Home"));
    expect([
      strips.length,
      within(strips[0]!).getByRole("heading", { level: 1 }).textContent,
      within(strips[0]!).queryByRole("button", { name: /^Out/ }),
    ]).toEqual([1, "Home", null]);
  });

  test("a garden's head prints its name once, and Home's head keeps the place as its title and its Tendy under it", async () => {
    mountedIn(LINDEN, described);
    await waitFor(() => expect(selected()).toBe("Linden"));
    await act(async () => {});
    const headOf = (name: string) =>
      panelOf(name).querySelector<HTMLElement>("header")!;
    expect([
      headOf("Linden").querySelector("h1")?.textContent,
      within(headOf("Linden")).getAllByText("Linden").length,
    ]).toEqual(["Linden", 1]);
    fireEvent.click(body().getByRole("tab", { name: /^Home/ }));
    await waitFor(() => expect(selected()).toBe("Home"));
    expect([
      headOf("Home").querySelector("h1")?.textContent,
      within(headOf("Home")).getAllByText("Juniper").length,
    ]).toEqual(["Home", 1]);
  });

  test("with a Settings tab up, the sidebar's Settings row reads as where you are, and with a garden up it does not", async () => {
    mountedOn(
      described,
      openingOf([LINDEN_TAB, { kind: "settings" }], { kind: "settings" }),
      { runs: [] },
    );
    await waitFor(() => expect(selected()).toBe("Settings"));
    const settingsRow = () =>
      within(
        frameOf().querySelector<HTMLElement>("[data-shell-side]")!,
      ).getByRole("button", { name: /^Settings/ });
    expect(settingsRow().getAttribute("aria-current")).toBe("page");
    fireEvent.click(body().getByRole("tab", { name: /^Linden/ }));
    await waitFor(() => expect(selected()).toBe("Linden"));
    expect(settingsRow().getAttribute("aria-current")).toBeNull();
  });

  test("with a Settings tab up no Tendy stands in a corner, and T and C there call nothing and open nothing; back on a garden tab that garden's Tendy stands in it", async () => {
    const { client } = mountedOn(
      described,
      openingOf([LINDEN_TAB, { kind: "settings" }], { kind: "settings" }),
      { runs: [] },
    );
    await waitFor(() => expect(selected()).toBe("Settings"));
    await act(async () => {});
    const called = client.calls.length;
    await act(
      async () =>
        void fireEvent.keyDown(frameOf().querySelector("[data-shell-body]")!, {
          key: "t",
        }),
    );
    await act(
      async () =>
        void fireEvent.keyDown(frameOf().querySelector("[data-shell-body]")!, {
          key: "c",
        }),
    );
    expect([
      document.querySelector("[data-tendy-press]") === null
        ? "no Tendy"
        : "a Tendy",
      client.calls.slice(called).map((call) => call.name),
      body()
        .queryAllByRole("dialog")
        .map(
          (one) =>
            one.getAttribute("aria-label") ?? one.textContent?.slice(0, 40),
        ),
      selected(),
    ]).toEqual(["no Tendy", [], [], "Settings"]);
    fireEvent.click(body().getByRole("tab", { name: /^Linden/ }));
    await waitFor(() => expect(selected()).toBe("Linden"));
    expect(
      (
        await within(frameOf()).findByRole("button", {
          name: "Say something to Linden",
        })
      ).querySelector("[data-sprite]"),
    ).not.toBeNull();
  });

  const sideOf = () =>
    within(frameOf()).getByRole("navigation", { name: "Gardens" });
  const before = (first: Node, second: Node): boolean =>
    (first.compareDocumentPosition(second) &
      Node.DOCUMENT_POSITION_FOLLOWING) !==
    0;

  test("with the sidebar open there is no top band and Jump sits in the sidebar under its one-row head; with it collapsed on a wide desktop window there is no band either", async () => {
    const { scroll } = mountedIn(LINDEN, described);
    await waitFor(() => expect(selected()).toBe("Linden"));
    await act(async () => {
      scroll.wide = MAC.width;
      scroll.resize();
    });
    const head = sideOf().querySelector<HTMLElement>("[data-side-head]");
    expect(
      head === null
        ? "no head row"
        : [
            head.querySelector("[data-wordmark]") !== null,
            within(head)
              .getAllByRole("button")
              .map((press) => press.getAttribute("aria-label")),
          ],
    ).toEqual([true, ["Collapse the sidebar"]]);
    const jump = within(sideOf()).getByRole("button", { name: /^Jump/ });
    expect([
      before(head!, jump),
      before(jump, within(sideOf()).getByRole("tree", { name: "Gardens" })),
    ]).toEqual([true, true]);
    expect(topOf().className.split(" ")).toEqual(
      expect.arrayContaining(["hidden", "@max-[720px]/shell:flex"]),
    );
    fireEvent.click(
      within(head!).getByRole("button", { name: "Collapse the sidebar" }),
    );
    expect([
      topOf().className.split(" ").includes("hidden"),
      topOf()
        .querySelector<HTMLElement>("[data-side-folded]")!
        .className.split(" ")
        .includes("@max-[720px]/shell:hidden"),
    ]).toEqual([true, true]);
  });

  test("⌘B on a wide window hides the sidebar and shows it again, the garden and its tabs staying, and Jump and the tab keys still work with it hidden", async () => {
    mountedOn(described, openingOf([MOSS_TAB, FERN_TAB], FERN_TAB), {
      runs: [],
    });
    await waitFor(() => expect(selected()).toBe("Fern"));
    await act(async () => {});
    const commandB = () =>
      act(
        async () =>
          void fireEvent.keyDown(document.body, { key: "b", metaKey: true }),
      );
    const hidden = () =>
      frameOf().querySelector("[data-side]")!.getAttribute("data-side") ===
      "turned";
    const seen: (readonly [boolean, string])[] = [[hidden(), selected()]];
    await commandB();
    seen.push([hidden(), selected()]);
    await act(
      async () =>
        void fireEvent.keyDown(document.body, { key: "k", metaKey: true }),
    );
    const jump =
      body().queryByRole("combobox", {
        name: "Jump to a garden, a Tendy or a setting",
      }) !== null;
    await act(
      async () =>
        void fireEvent.keyDown(
          body().getByRole("combobox", {
            name: "Jump to a garden, a Tendy or a setting",
          }),
          { key: "Escape" },
        ),
    );
    await act(
      async () =>
        void fireEvent.keyDown(document.body, {
          key: "{",
          metaKey: true,
          shiftKey: true,
        }),
    );
    seen.push([hidden(), selected()]);
    await commandB();
    seen.push([hidden(), selected()]);
    expect([seen, jump]).toEqual([
      [
        [false, "Fern"],
        [true, "Fern"],
        [true, "Moss"],
        [false, "Moss"],
      ],
      true,
    ]);
  });

  test("when the window crosses the width that switches the layout, either way, the sidebar goes back to following the width: hidden with ⌘B on a wide window it is no sheet once narrow and shown again once wide", async () => {
    const mount = mountedOn(described, openingOf([FERN_TAB], FERN_TAB), {
      runs: [],
    });
    await waitFor(() => expect(selected()).toBe("Fern"));
    const sized = (width: number) =>
      act(async () => {
        mount.scroll.wide = width;
        mount.scroll.resize();
      });
    const commandB = () =>
      act(
        async () =>
          void fireEvent.keyDown(document.body, { key: "b", metaKey: true }),
      );
    const side = () =>
      frameOf().querySelector("[data-side]")!.getAttribute("data-side");
    await sized(MAC.width);
    await commandB();
    const seen = [side()];
    await sized(700);
    seen.push(side());
    await sized(MAC.width);
    seen.push(side());
    await sized(700);
    await commandB();
    seen.push(side());
    await sized(MAC.width);
    seen.push(side());
    expect(seen).toEqual([
      "turned",
      "by width",
      "by width",
      "turned",
      "by width",
    ]);
  });

  test("on a narrow desktop window the top band holds Gardens and Jump as glyphs alone, Gardens opens the sidebar as a sheet over the frame with a dim behind it, and the dim, Esc or a press inside it puts it away", async () => {
    const mount = mountedOn(described, openingOf([FERN_TAB], FERN_TAB), {
      runs: [],
    });
    await waitFor(() => expect(selected()).toBe("Fern"));
    await act(async () => {
      mount.scroll.wide = 700;
      mount.scroll.resize();
    });
    const side = () =>
      frameOf().querySelector("[data-side]")!.getAttribute("data-side");
    const open = () =>
      act(
        async () =>
          void fireEvent.click(
            within(topOf()).getByRole("button", { name: "Gardens" }),
          ),
      );
    expect([
      topOf().className.split(" ").includes("@max-[720px]/shell:flex"),
      within(topOf())
        .getAllByRole("button")
        .map((press) => [press.getAttribute("aria-label"), press.textContent]),
    ]).toEqual([
      true,
      [
        ["Gardens", ""],
        ["Jump", ""],
      ],
    ]);
    await open();
    const sheet = sideOf().className.split(" ");
    expect([
      side(),
      sheet.includes("@max-[720px]/shell:absolute"),
      sheet.includes("peeks"),
      frameOf().querySelector("[data-side-dim]") !== null,
      frameOf().querySelector("[data-side-edge]") !== null,
    ]).toEqual(["turned", true, false, true, false]);
    const seen = [side()];
    await act(
      async () =>
        void fireEvent.click(
          frameOf().querySelector<HTMLElement>("[data-side-dim]")!,
        ),
    );
    seen.push(side());
    await open();
    await act(
      async () =>
        void fireEvent.keyDown(
          within(sideOf()).getByRole("tree", { name: "Gardens" }),
          { key: "Escape" },
        ),
    );
    seen.push(side());
    await open();
    await act(
      async () =>
        void fireEvent.click(
          within(
            within(sideOf()).getByRole("tree", { name: "Gardens" }),
          ).getAllByRole("treeitem")[0]!,
        ),
    );
    seen.push(side());
    expect(seen).toEqual(["turned", "by width", "by width", "by width"]);
  });

  test("a garden's bubble holds no Tend press, and T there opens Tend for the garden", async () => {
    mountedOn(described, openingOf([FERN_TAB], FERN_TAB), { runs: [] });
    await waitFor(() => expect(selected()).toBe("Fern"));
    expect(within(talk()).queryByRole("button", { name: /^Tend/ })).toBeNull();
    await act(
      async () =>
        void fireEvent.keyDown(frameOf().querySelector("[data-shell-body]")!, {
          key: "t",
        }),
    );
    expect([
      body()
        .queryByRole("dialog", { name: "Tend" })
        ?.textContent?.includes("Nothing in this garden needs you."),
      selected(),
    ]).toEqual([true, "Fern"]);
  });

  test("a terminal tab has no corner of its own: H there opens its Tendy's garden with the bubble open, and what is said there goes to that Tendy", async () => {
    const terminal = { kind: "terminal", tendy: LINDEN } as const;
    const script: Script = {
      ...NO_TRANSCRIPT,
      "terminals.open": () => answered({ machine: "local" }),
      "terminals.read": () => answered({ kind: "closed" }),
      "tendies.say": () =>
        answered({ kind: "done", done: { delivered: true } }),
    };
    const { client } = mountedOn(
      { ...described, script },
      openingOf([LINDEN_TAB, terminal], terminal),
      { runs: [] },
    );
    await waitFor(() => expect(selected()).toBe("Terminal · Linden"));
    await act(async () => {});
    const cornered = document.querySelector("[data-tendy-press]");
    await act(async () => void fireEvent.keyDown(document.body, { key: "h" }));
    const box = (await within(
      await body().findByRole("dialog", { name: "Talking to Linden" }),
    ).findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement;
    expect([cornered, selected()]).toEqual([null, "Linden"]);
    fireEvent.change(box, { target: { value: "list the shelf" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() =>
      expect(
        callsTo(client, "tendies.say").map(
          (said) => (said as { tendy: TendyId }).tendy,
        ),
      ).toEqual([LINDEN]),
    );
  });

  test("switching panes while composing moves the cursor and sends only to the new agent", async () => {
    const { client } = mountedOn(
      {
        ...described,
        script: {
          ...NO_TRANSCRIPT,
          "tendies.say": () =>
            answered({ kind: "done", done: { delivered: true } }),
        },
      },
      splitOpening(LINDEN_TAB, MOSS_TAB),
      { runs: [] },
    );
    await waitFor(() => expect(shownIn()).toEqual(["Linden", "Moss"]));
    await act(async () => void fireEvent.keyDown(document.body, { key: "h" }));
    const field = (n: number) =>
      within(panes()[n]!).getByRole("textbox", {
        name: "Message",
      }) as HTMLTextAreaElement;
    const moss = field(1);
    fireEvent.change(moss, { target: { value: "Moss draft" } });
    await act(
      async () => void fireEvent.keyDown(moss, { key: "1", ctrlKey: true }),
    );
    expect(selected()).toBe("Linden");
    expect(document.activeElement).toBe(field(0));
    const active = document.activeElement!;
    fireEvent.change(active, { target: { value: "For Linden" } });
    await act(async () => void fireEvent.keyDown(active, { key: "Enter" }));
    await waitFor(() =>
      expect(callsTo(client, "tendies.say")).toMatchObject([
        { tendy: LINDEN, words: "For Linden" },
      ]),
    );
    expect(moss.value).toBe("Moss draft");
    await act(async () => moss.focus());
    expect(selected()).toBe("Moss");
    await act(
      async () => void fireEvent.keyDown(moss, { key: "1", ctrlKey: true }),
    );
    expect(document.activeElement).toBe(field(0));
  });

  test("H focuses the selected copy of a split garden and refocuses an already open chat", async () => {
    mountedOn(described, splitOpening(MOSS_TAB, MOSS_TAB), { runs: [] });
    await waitFor(() => expect(shownIn()).toEqual(["Moss", "Moss"]));
    await act(
      async () =>
        void fireEvent.keyDown(document.body, { key: "1", ctrlKey: true }),
    );
    await act(
      async () => void fireEvent.keyDown(document.activeElement!, { key: "h" }),
    );
    const field = within(panes()[0]!).getByRole("textbox", { name: "Message" });
    expect(document.activeElement).toBe(field);
    expect(panes()[1]!.querySelector("[data-bubble]")).toBeNull();
    const press = panes()[0]!.querySelector<HTMLElement>("[data-tendy-press]")!;
    await act(async () => press.focus());
    await act(async () => void fireEvent.keyDown(press, { key: "h" }));
    expect(document.activeElement).toBe(field);
    const resize = within(panes()[0]!).getByRole("button", {
      name: /^Make it /,
    });
    await act(async () => resize.focus());
    fireEvent.keyDown(resize, { key: "h" });
    expect(document.activeElement).toBe(field);
  });

  test("with a split, each pane's own Tendy stands in its corner, and H opens the focused pane's bubble", async () => {
    mountedOn(described, splitOpening(LINDEN_TAB, MOSS_TAB), { runs: [] });
    await waitFor(() => expect(shownIn()).toEqual(["Linden", "Moss"]));
    await act(async () => {});
    const standing = panes().map((pane) =>
      pane.querySelector("[data-tendy-press]")?.getAttribute("aria-label"),
    );
    await act(async () => void fireEvent.keyDown(document.body, { key: "h" }));
    const first = [
      selected(),
      panes().map(
        (pane) =>
          pane.querySelector("[data-bubble]")?.getAttribute("aria-label") ??
          null,
      ),
    ];
    await pressedIn(panes()[0]!);
    await act(async () => void fireEvent.keyDown(document.body, { key: "h" }));
    expect([
      standing,
      first,
      [
        selected(),
        panes()[0]!.querySelector("[data-bubble]")?.getAttribute("aria-label"),
      ],
    ]).toEqual([
      ["Say something to Linden", "Say something to Moss"],
      ["Moss", [null, "Talking to Moss"]],
      ["Linden", "Talking to Linden"],
    ]);
  });
});

describe("the Databases region", () => {
  const FERN = TendyId.spelled("t-fern");
  const WREN = TendyId.spelled("t-tidal-wren");
  const main = () =>
    within(document.querySelector<HTMLElement>("[data-shell]")!).getByRole(
      "main",
    );
  const leases = { name: "databases.leases", params: {} };
  const releaseOf = (tendy: TendyId) => ({
    label: "Release",
    tool: "databases.releaseFor",
    input: { tendy },
    open: [],
    glyph: "trash" as const,
  });
  const wrenRow = {
    id: WREN,
    title: "Linden",
    end: "database only",
    word: "ready",
    tone: "ok" as const,
    address: "127.0.0.1:54322",
    opens: WREN,
    asks: {
      question: "Release Linden's database?",
      says: "It is stopped and removed with all its data, and nothing of it is left. Linden is not told; it asks for a new one when it needs one.",
    },
    press: releaseOf(WREN),
    group: "Databases",
    tags: [],
    progress: null,
  };
  const holding =
    (tendy: TendyId, value: unknown) =>
    (one: Tendy): Tendy =>
      one.id === tendy
        ? {
            ...one,
            board: lockedBoard({
              ...one.board.template,
              regions: [...one.board.template.regions, DATABASES],
            }),
            readings: [
              {
                source: leases,
                every: 60_000,
                read: {
                  at: "2026-11-11T11:30:00.000Z",
                  kind: "read",
                  value: value as never,
                },
              },
            ],
          }
        : one;
  const data = (): Data => {
    const base = fixture();
    return {
      ...base,
      tendies: base.tendies
        .map(
          holding(MOSS, {
            from: "Databases",
            groups: [{ name: "Databases", waits: false }],
            items: [wrenRow],
          }),
        )
        .map(holding(FERN, { from: "Databases", kind: "not here" })),
      descriptions: [
        { tendy: MOSS, text: GARDEN_TEMPLATE, kit: 1 },
        { tendy: FERN, text: GARDEN_TEMPLATE, kit: 1 },
      ],
    };
  };
  const databases = () => {
    const sheet = document.querySelector<HTMLElement>(
      '[role="dialog"][aria-label="Details"]',
    );
    const item = body().queryByRole("menuitem", { name: /^Details/ });
    if (sheet === null && item === null)
      openMenu(within(main()).getByRole("button", { name: /^More for / }));
    if (sheet === null && item !== null) fireEvent.click(item);
    return within(body().getByRole("dialog", { name: "Details" })).getByRole(
      "region",
      { name: "Databases" },
    );
  };

  test("a garden that holds one lists it under Databases: who holds it, its state, what it needs and where it is reached, and no id", async () => {
    mountedIn(MOSS, { stream: [data()], script: NO_TRANSCRIPT });
    const row = await waitFor(() =>
      databases().querySelector<HTMLElement>("[data-list-row]")!,
    );
    expect([
      within(row).getByRole("button", { name: "Linden" }) !== null,
      row.textContent?.includes("ready"),
      row.textContent?.includes("database only"),
      row.textContent?.includes("127.0.0.1:54322"),
      row.textContent?.includes(WREN),
    ]).toEqual([true, true, true, true, false]);
  });

  test("pressing its holder goes to that Tendy", async () => {
    mountedIn(MOSS, { stream: [data()], script: NO_TRANSCRIPT });
    fireEvent.click(
      await waitFor(() =>
        within(databases()).getByRole("button", { name: "Linden" }),
      ),
    );
    await waitFor(() => expect(selected()).toBe("Linden"));
  });

  test("Release asks once, saying what is lost, and only its yes sends the press; Cancel sends nothing", async () => {
    const { client } = mountedIn(MOSS, {
      stream: [data()],
      script: {
        ...NO_TRANSCRIPT,
        "boards.press": () =>
          answered({
            kind: "done",
            done: { lease: { kind: "leaving", needs: "db" } },
          }),
      },
    });
    fireEvent.click(
      await waitFor(() =>
        within(databases()).getByRole("button", { name: "Release" }),
      ),
    );
    const asked = body().getByRole("alertdialog", {
      name: "Release Linden's database?",
    });
    expect(asked.textContent).toContain(
      "It is stopped and removed with all its data, and nothing of it is left.",
    );
    fireEvent.click(within(asked).getByRole("button", { name: "Cancel" }));
    expect([
      body().queryByRole("alertdialog") === null,
      callsTo(client, "boards.press"),
    ]).toEqual([true, []]);
    fireEvent.click(
      within(databases()).getByRole("button", { name: "Release" }),
    );
    fireEvent.click(
      within(body().getByRole("alertdialog")).getByRole("button", {
        name: "Release",
      }),
    );
    await waitFor(() =>
      expect(callsTo(client, "boards.press")).toEqual([
        {
          board: { kind: "tendy", tendy: MOSS },
          region: "databases",
          at: 0,
          label: "Release",
          tool: "databases.releaseFor",
          input: { tendy: WREN },
        },
      ]),
    );
  });

  test("a garden that holds none shows no Databases region at all", async () => {
    mountedIn(FERN, { stream: [data()], script: NO_TRANSCRIPT });
    await waitFor(() =>
      expect(main().querySelector("[data-described]")).not.toBeNull(),
    );
    expect([
      within(main()).queryByRole("region", { name: "Databases" }) === null,
      within(main()).queryByText("Databases") === null,
      main().querySelector("[data-list-row]") === null,
    ]).toEqual([true, true, true]);
  });
});

describe("an ask Safety's refusal raised", () => {
  const CONTEXT =
    'moss made a call, and Safety refused it: Its reviewer did not answer within 40 s, so the call is refused.\n\nThe call, as made: "make deploy-docs" in "/work/moss"';
  const refusalAsk = () => ({
    ...fixture().asks[0]!,
    id: CallId.spelled("ask-refused"),
    version: 1,
    changes: [],
    from: MOSS,
    context: CONTEXT,
    wants: {
      kind: "answer" as const,
      questions: [
        {
          question: 'Safety refused "make deploy-docs": let it run?',
          options: [
            {
              label: "Allow once",
              consequence:
                "moss may make this exact call once more, and is told so.",
              lean: false,
              whole: null,
            },
            {
              label: "Always allow",
              consequence:
                "Safety allows this exact call from now on, as your decision in Settings › Safety and permissions, where you can remove it; it may run once now.",
              lean: false,
              whole: null,
            },
            {
              label: "Refuse",
              consequence: "The refusal stands.",
              lean: false,
              whole: null,
            },
          ],
          several: false,
          ownWords: "none" as const,
          settings: null,
        },
      ],
      wait: {
        kind: "assumption" as const,
        assumption:
          'Safety refused "make deploy-docs" and it did not run, so make it again exactly as made only if this answer allows it',
      },
      holdsUp: null,
      answerBy: "2026-11-11T13:00:00Z",
      overdue: false,
      argument: { kind: "none" as const },
    },
  });
  const shown = (): Data => ({ ...fixture(), asks: [refusalAsk()] });
  const card = () => askIn("ask-refused") as HTMLElement;

  test("shows on the blocked Tendy's garden with the call and Safety's reason whole, its lines and indents kept, and its answer reaches the daemon", async () => {
    const { client } = narrowIn(MOSS, {
      stream: [shown()],
      script: {
        ...NO_TRANSCRIPT,
        "asks.answer": (input) =>
          answered({
            ask: input.ask,
            by: "person",
            at: "2026-11-11T11:00:00.000Z",
            replies: input.replies,
          }),
      },
    });
    await talkedTo(MOSS);
    await waitFor(() => card());
    const body = card().querySelector("[data-ask-why]");
    expect([
      card().querySelector("p")?.textContent,
      body?.textContent,
      body?.className.includes("whitespace-pre-wrap"),
    ]).toEqual([
      'Safety refused "make deploy-docs": let it run?',
      CONTEXT,
      true,
    ]);
    await act(async () => {
      fireEvent.click(
        within(card()).getByRole("radio", { name: "Allow once" }),
      );
      await frame();
    });
    expect(callsTo(client, "asks.answer")).toEqual([
      {
        ask: "ask-refused",
        version: 1,
        replies: [{ kind: "picked", labels: ["Allow once"], words: "" }],
      },
    ]);
  });

  test("an Always allow the daemon refuses shows its words and leaves the ask to answer again", async () => {
    const words =
      "This call's words would read as a pattern (*, {cwd} or ~/), so Always allow would let through more than this call. Allow it once, or add the decision you mean in Settings › Safety and permissions.";
    narrowIn(MOSS, {
      stream: [shown()],
      script: {
        ...NO_TRANSCRIPT,
        "asks.answer": () => failed(409, "invalid", words),
      },
    });
    await talkedTo(MOSS);
    await waitFor(() => card());
    await act(async () => {
      fireEvent.click(
        within(card()).getByRole("radio", { name: "Always allow" }),
      );
      await frame();
    });
    await waitFor(() => expect(strip()!.textContent).toContain(words));
    expect(
      (
        within(card()).getByRole("radio", {
          name: "Allow once",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });
});

describe("a garden opens on its board with its Tendy in the corner", () => {
  const shell = () => document.querySelector<HTMLElement>("[data-shell]")!;
  const main = () => within(shell()).getByRole("main");
  const said = {
    ...NO_TRANSCRIPT,
    "tendies.say": () => answered({ kind: "done", done: { delivered: true } }),
  };
  const described = (
    data: Data,
    texts: readonly (readonly [TendyId, string])[],
  ): Data => ({
    ...data,
    descriptions: texts.map(([tendy, text]) => ({ tendy, text, kit: 1 })),
  });
  const wide = async (scroll: ReturnType<typeof fakeScroll>) => {
    scroll.wide = 1200;
    await act(async () => scroll.resize());
  };
  const HOME_PARTS: (string | null)[] = ["Home", "Growing here", "Databases"];
  const boardColumn = () =>
    main().querySelector<HTMLElement>("[data-board-column]");
  const bubble = () => main().querySelector<HTMLElement>("[data-bubble]");

  const BARE = "Nothing is drawn on this board yet.";
  const bare = (): Data => {
    const base = fixture();
    return described(
      {
        ...base,
        waiting: [],
        tendies: base.tendies.map((one) =>
          one.id === REED
            ? {
                ...one,
                board: lockedBoard({
                  ...one.board.template,
                  regions: one.board.template.regions.filter(
                    (region) => region.id !== "canvas",
                  ),
                }),
              }
            : one,
        ),
      },
      [[REED, LEAD_TEMPLATE]],
    );
  };

  test("at a wide width no rule parts the board from its bubble, and a board with nothing on it says so once", async () => {
    const { scroll } = mountedIn(REED, {
      stream: [bare()],
      script: NO_TRANSCRIPT,
    });
    await wide(scroll);
    const opened = await bubbleOpened(main());
    const laid = main().querySelector<HTMLElement>("[data-conversation]")!;
    expect([
      within(laid).queryAllByRole("separator").length,
      within(boardColumn()!).getAllByText(BARE).length,
      within(opened).queryByText(BARE),
    ]).toEqual([0, 1, null]);
  });

  test("an empty board and a Builder's empty canvas say the same words, once", async () => {
    const builder = mountedIn(REED, {
      stream: [described(fixture(), [[REED, GARDEN_TEMPLATE]])].map((data) => ({
        ...data,
        drawn: data.drawn.filter((one) => one.by !== REED),
      })),
      script: NO_TRANSCRIPT,
    });
    await wide(builder.scroll);
    await waitFor(() =>
      expect(within(boardColumn()!).getAllByText(BARE).length).toBe(1),
    );
  });

  test("a board with something on it does not say it is empty, and a Builder's garden says only that nothing is drawn on its canvas yet", async () => {
    const { scroll } = mountedIn(MOSS, {
      stream: [described(fixture(), [[MOSS, LEAD_TEMPLATE]])],
      script: NO_TRANSCRIPT,
    });
    await wide(scroll);
    await waitFor(() =>
      expect(
        within(boardColumn()!).getByRole("region", { name: "Working here" }),
      ).toBeDefined(),
    );
    expect(within(main()).queryByText(BARE)).toBeNull();
    cleanup();
    const builder = mountedIn(REED, {
      stream: [described(fixture(), [[REED, GARDEN_TEMPLATE]])].map((data) => ({
        ...data,
        drawn: data.drawn.filter((one) => one.by !== REED),
      })),
      script: NO_TRANSCRIPT,
    });
    await wide(builder.scroll);
    await waitFor(() =>
      expect(within(boardColumn()!).getAllByText(BARE).length).toBe(1),
    );
  });

  test("a board whose own description puts a card on the canvas never says it is empty under that canvas, though its Tendy drew nothing", async () => {
    const base = fixture();
    const carded = described(
      { ...base, drawn: base.drawn.filter((one) => one.by !== REED) },
      [
        [
          REED,
          'root = Stack("stack", [notes])\nnotes = Card([Title("Notes on the frost")])',
        ],
      ],
    );
    const { scroll } = mountedIn(REED, {
      stream: [carded],
      script: NO_TRANSCRIPT,
    });
    await wide(scroll);
    await waitFor(() =>
      expect(
        within(boardColumn()!).getByText("Notes on the frost"),
      ).toBeDefined(),
    );
    expect(within(main()).queryAllByText(BARE).length).toBe(0);
  });

  test("a lead's garden draws its canvas in the board column, wide and narrow: with nothing drawn it says so once, and with a page it shows the page", async () => {
    const empty = (): Data => {
      const base = fixture();
      return described(
        { ...base, drawn: base.drawn.filter((one) => one.by !== REED) },
        [[REED, LEAD_TEMPLATE]],
      );
    };
    const seen: unknown[] = [];
    for (const widened of [true, false]) {
      const bare = mountedIn(REED, {
        stream: [empty()],
        script: NO_TRANSCRIPT,
      });
      if (widened) await wide(bare.scroll);
      await waitFor(() =>
        expect(within(boardColumn()!).getByText(BARE)).toBeDefined(),
      );
      seen.push([
        widened,
        within(main()).getAllByText(BARE).length,
        main().querySelector("[data-tendy-press]") !== null,
      ]);
      cleanup();
      const paged = mountedIn(DUSK_OTTER, {
        stream: [described(fixture(), [[DUSK_OTTER, LEAD_TEMPLATE]])],
        script: NO_TRANSCRIPT,
      });
      if (widened) await wide(paged.scroll);
      await waitFor(() =>
        expect(
          boardColumn()!.querySelector("[data-drawing-card] header h3")
            ?.textContent,
        ).toBe("Rounding handed to review"),
      );
      seen.push([
        widened,
        within(main()).queryByText(BARE),
        main().querySelector("[data-tendy-press]") !== null,
      ]);
      cleanup();
    }
    expect(seen).toEqual([
      [true, 1, true],
      [true, null, true],
      [false, 1, true],
      [false, null, true],
    ]);
  });

  test("a Fixer's garden is a canvas with its Tendy in the corner: with no pull-request list yet nothing names a region, and with one its list stands on the canvas as a card", async () => {
    const LANDABLE = {
      id: "landable",
      title: "Pull requests",
      component: "bound-list",
      source: { name: "pr.landable", params: {} },
    } as const;
    const fixerWith = (listed: boolean): Data => {
      const base = fixture();
      return {
        ...base,
        drawn: base.drawn.filter((one) => one.by !== DUSK_OTTER),
        tendies: base.tendies.map((one) =>
          one.id === DUSK_OTTER && listed
            ? {
                ...one,
                board: lockedBoard({
                  ...one.board.template,
                  regions: [...one.board.template.regions, LANDABLE],
                }),
                readings: [
                  {
                    source: LANDABLE.source,
                    every: 60_000,
                    read: {
                      at: "2026-11-11T11:30:00.000Z",
                      kind: "read" as const,
                      value: {
                        from: "Pull requests",
                        groups: [{ name: "Pull requests", waits: false }],
                        items: [],
                      },
                    },
                  },
                ],
              }
            : one,
        ),
      };
    };
    const seen: unknown[] = [];
    for (const listed of [false, true]) {
      const { scroll } = mountedIn(DUSK_OTTER, {
        stream: [fixerWith(listed)],
        script: NO_TRANSCRIPT,
      });
      await wide(scroll);
      await waitFor(() =>
        expect(main().querySelector("[data-tendy-press]")).not.toBeNull(),
      );
      const canvas = main().querySelector<HTMLElement>("[data-conversation]");
      const card =
        canvas?.querySelector<HTMLElement>('[data-card="landable"]') ?? null;
      seen.push([
        listed,
        canvas?.querySelector("[data-tendy-press]") !== null,
        /no region by that name/.test(main().textContent ?? ""),
        /\blandable\b/.test(main().textContent ?? ""),
        card === null ? null : card.textContent?.includes("Pull requests"),
        card === null
          ? null
          : card.matches(CARDS) || card.querySelector(CARDS) !== null,
        within(main()).queryAllByText(BARE).length,
      ]);
      cleanup();
    }
    expect(seen).toEqual([
      [false, true, false, false, null, null, 1],
      [true, true, false, false, true, true, 0],
    ]);
  });

  test("a canvas that holds a card does not say nothing is drawn on it, an ask's card or another drawing's alike, wide and narrow", async () => {
    const asked = {
      ...fixture().asks[0]!,
      id: CallId.spelled("ask-moss"),
      from: MOSS,
    };
    const unpaged = (
      data: Data,
      kept: (one: Data["drawn"][number]) => boolean,
    ): Data => ({ ...data, drawn: data.drawn.filter(kept) });
    const askOnly = (): Data =>
      unpaged(
        { ...described(fixture(), [[MOSS, GARDEN_TEMPLATE]]), asks: [asked] },
        (one) => one.by !== MOSS,
      );
    const planOnly = (): Data =>
      unpaged(
        { ...described(fixture(), [[MOSS, GARDEN_TEMPLATE]]), asks: [] },
        (one) => one.by !== MOSS || one.region === "plan",
      );
    const nothing = (): Data =>
      unpaged(
        { ...described(fixture(), [[MOSS, GARDEN_TEMPLATE]]), asks: [] },
        (one) => one.by !== MOSS,
      );
    const seen: unknown[] = [];
    for (const widened of [true, false]) {
      for (const [name, data] of [
        ["ask", askOnly],
        ["plan", planOnly],
        ["nothing", nothing],
      ] as const) {
        const { scroll } = mountedIn(MOSS, {
          stream: [data()],
          script: NO_TRANSCRIPT,
        });
        if (widened) await wide(scroll);
        await waitFor(() =>
          expect(main().querySelector("[data-tendy-press]")).not.toBeNull(),
        );
        await waitFor(() =>
          expect(
            main().querySelector(
              "[data-page], [data-region-part], [data-ask]",
            ) !== null || within(main()).queryByText(BARE) !== null,
          ).toBe(true),
        );
        seen.push([
          widened,
          name,
          main().querySelector('[data-ask="ask-moss"]') !== null,
          within(main()).queryAllByText(BARE).length,
        ]);
        cleanup();
      }
    }
    expect(seen).toEqual([
      [true, "ask", true, 0],
      [true, "plan", false, 0],
      [true, "nothing", false, 1],
      [false, "ask", true, 0],
      [false, "plan", false, 0],
      [false, "nothing", false, 1],
    ]);
  });

  test("a lead's garden with no Tendies draws no Working here, and with one draws it first in the board column", async () => {
    const { scroll } = mountedIn(REED, {
      stream: [described(fixture(), [[REED, LEAD_TEMPLATE]])],
      script: NO_TRANSCRIPT,
    });
    await wide(scroll);
    await waitFor(() => expect(boardColumn()).not.toBeNull());
    expect(
      within(main()).queryByRole("region", { name: "Working here" }),
    ).toBeNull();
    expect(within(main()).queryByText("No Tendy works here yet.")).toBeNull();
    cleanup();
    const again = mountedIn(MOSS, {
      stream: [described(fixture(), [[MOSS, LEAD_TEMPLATE]])],
      script: NO_TRANSCRIPT,
    });
    await wide(again.scroll);
    await waitFor(() => expect(boardColumn()).not.toBeNull());
    const work = within(boardColumn()!).getByRole("region", {
      name: "Working here",
    });
    expect(boardColumn()!.querySelector("section[aria-label]")).toBe(work);
  });

  test("a lead's board that holds a note, or Tendies working there, does not say nothing is drawn on it, wide and narrow", async () => {
    const NOTED = [
      LEAD_TEMPLATE.replace(
        "[asks, waiting, regions, work, held, comments]",
        "[asks, waiting, regions, plan, work, held, comments]",
      ),
      'plan = Card([Title("The order"), Markdown("1. Mossfield")])',
    ].join("\n");
    const seen: unknown[] = [];
    for (const widened of [true, false]) {
      for (const [who, text] of [
        [REED, NOTED],
        [MOSS, LEAD_TEMPLATE],
      ] as const) {
        const data = described(fixture(), [[who, text]]);
        const leading = {
          ...data,
          tendies: data.tendies.map((one) =>
            one.id === who ? { ...one, board: shippedBoard("lead") } : one,
          ),
          drawn: data.drawn.filter((one) => one.by !== who),
        };
        const { scroll } = mountedIn(who, {
          stream: [leading],
          script: NO_TRANSCRIPT,
        });
        if (widened) await wide(scroll);
        await waitFor(() =>
          expect(
            main().querySelector("article, [data-tendies]"),
          ).not.toBeNull(),
        );
        seen.push([widened, who, within(main()).queryAllByText(BARE).length]);
        cleanup();
      }
    }
    expect(seen).toEqual([
      [true, REED, 0],
      [true, MOSS, 0],
      [false, REED, 0],
      [false, MOSS, 0],
    ]);
  });

  test("folded, a garden's body holds its board and its Tendy, no conversation; H opens the bubble with the cursor in its composer, and what is typed there reaches the Tendy", async () => {
    const { client, scroll } = mountedIn(MOSS, {
      stream: [described(fixture(), [[MOSS, GARDEN_TEMPLATE]])],
      script: said,
    });
    await wide(scroll);
    await waitFor(() =>
      expect(main().querySelector("[data-tendy-press]")).not.toBeNull(),
    );
    expect([
      boardColumn()!.querySelector('[data-region-part="plan"]') !== null,
      within(main()).queryByRole("region", { name: "Conversation with Moss" }),
      shell().querySelector("[data-shell-foot]"),
    ]).toEqual([true, null, null]);
    await act(async () => void fireEvent.keyDown(document.body, { key: "h" }));
    const box = (await within(bubble()!).findByRole("textbox", {
      name: "Message",
    })) as HTMLTextAreaElement;
    expect([
      document.activeElement === box,
      within(bubble()!).getByRole("region", {
        name: "Conversation with Moss",
      }) !== null,
    ]).toEqual([true, true]);
    fireEvent.change(box, { target: { value: "put jam on the shelf" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() =>
      expect(callsTo(client, "tendies.say")).toEqual([
        {
          tendy: MOSS,
          words: "put jam on the shelf",
          id: "id-1",
          goes: "now",
          files: [],
          pointed: [],
        },
      ]),
    );
  });

  test("a Gardener's garden shows no Say… press of its own (its Tendies' cards keep theirs), and Choose a repository, Open terminal and Details sit in one cluster at the end of its strip", async () => {
    const { scroll } = mountedIn(MOSS, {
      stream: [described(fixture(), [[MOSS, LEAD_TEMPLATE]])],
      script: NO_TRANSCRIPT,
    });
    await wide(scroll);
    await waitFor(() =>
      expect(
        main().querySelector("[data-garden-strip] [data-head-cluster]"),
      ).not.toBeNull(),
    );
    const cluster = main().querySelector<HTMLElement>(
      "[data-garden-strip] [data-head-cluster]",
    )!;
    const more = within(cluster).getByRole("button", {
      name: /^More for Moss/,
    });
    await act(async () => {
      openMenu(more);
      await frame();
    });
    expect({
      say: [
        main().querySelector(`[data-say="${MOSS}"]`),
        within(
          main().querySelector<HTMLElement>("[data-garden-strip]")!,
        ).queryByRole("button", { name: /^Say…/ }),
      ],
      chip: cluster.querySelector("[data-repository-line]") !== null,
      terminal:
        within(cluster).queryByRole("button", { name: "Open terminal" }) !==
        null,
      outside: [...main().querySelectorAll("button")].filter(
        (press) =>
          !cluster.contains(press) &&
          /^(Open terminal|Details|Change the repository|Choose a repository)/.test(
            press.textContent!.trim(),
          ),
      ).length,
      details: body().queryByRole("menuitem", { name: /^Details/ }) !== null,
    }).toEqual({
      say: [null, null],
      chip: true,
      terminal: true,
      outside: 0,
      details: false,
    });
  });

  test("the line the Tendy last said shows nowhere in its garden outside its transcript, with the bubble folded or open", async () => {
    const said = "Slice 3 is up; the rounding cap waits on you.";
    mountedIn(MOSS, {
      stream: [described(fixture(), [[MOSS, GARDEN_TEMPLATE]])],
      script: NO_TRANSCRIPT,
    });
    await waitFor(() =>
      expect(main().querySelector("[data-tendy-press]")).not.toBeNull(),
    );
    const behind = document.body.textContent!.includes(said);
    const opened = await bubbleOpened(main());
    await waitFor(() =>
      expect(opened.querySelector("[data-standing]")).not.toBeNull(),
    );
    expect([
      fixture().tendies.find((one) => one.id === MOSS)!.line,
      behind,
      document.body.textContent!.includes(said),
    ]).toEqual([said, false, false]);
  });

  test("with the bubble open at a wide width, a question its Tendy asks is drawn once, where the garden's asks are, and not again in the bubble", async () => {
    const asked = {
      ...fixture().asks[0]!,
      id: CallId.spelled("ask-moss"),
      from: MOSS,
    };
    const { scroll } = mountedIn(MOSS, {
      stream: [
        { ...described(fixture(), [[MOSS, GARDEN_TEMPLATE]]), asks: [asked] },
      ],
      script: NO_TRANSCRIPT,
    });
    await wide(scroll);
    const opened = await bubbleOpened(main());
    await waitFor(() =>
      expect(opened.querySelector('[aria-label="Message"]')).not.toBeNull(),
    );
    expect([
      main().querySelectorAll('[data-ask="ask-moss"]').length,
      opened.querySelector("[data-conversation-asks]"),
    ]).toEqual([1, null]);
  });

  test("with the bubble open beside a garden that draws its asks, the bubble names the ask on one line that leads to the card, and answering from the card works", async () => {
    const asked = {
      ...fixture().asks[0]!,
      id: CallId.spelled("ask-moss"),
      from: MOSS,
    };
    const answering = {
      ...NO_TRANSCRIPT,
      "asks.answer": (input: {
        readonly ask: string;
        readonly replies: unknown;
      }) =>
        answered({
          ask: input.ask,
          by: "person",
          at: "2026-11-11T11:00:00.000Z",
          replies: input.replies,
        }),
    };
    const { client, scroll } = mountedIn(MOSS, {
      stream: [
        { ...described(fixture(), [[MOSS, GARDEN_TEMPLATE]]), asks: [asked] },
      ],
      script: answering,
    });
    await wide(scroll);
    const opened = await bubbleOpened(main());
    await waitFor(() =>
      expect(opened.querySelector('[aria-label="Message"]')).not.toBeNull(),
    );
    expect(main().querySelectorAll('[data-ask="ask-moss"]')).toHaveLength(1);
    expect(opened.querySelector("[data-conversation-asks]")).toBeNull();
    const link = within(opened).getByRole("button", {
      name: questionsOf(asked)[0]!.question,
    });
    expect(link.querySelector("[data-glyph]")).not.toBeNull();
    fireEvent.click(link);
    const card = main().querySelector<HTMLElement>('[data-ask="ask-moss"]')!;
    expect(document.activeElement).toBe(
      card.querySelector<HTMLElement>("[data-question]"),
    );
    fireEvent.keyDown(document.activeElement!, { key: "b" });
    expect(
      within(card)
        .getByRole("radio", { name: "Per plan" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    await act(async () => {
      fireEvent.keyDown(document.activeElement!, { key: "Enter" });
      await frame();
    });
    expect(callsTo(client, "asks.answer")).toEqual([
      {
        ask: asked.id,
        version: asked.version,
        replies: [{ kind: "picked", labels: ["Per plan"], words: "" }],
      },
    ]);
  });

  test("in comment mode, the bubble's line to an ask brings its card in without selecting it, so leaving the mode finds nothing selected; out of comment mode the same line selects it", async () => {
    const asked = {
      ...fixture().asks[0]!,
      id: CallId.spelled("ask-moss"),
      from: MOSS,
    };
    const { scroll } = mountedIn(MOSS, {
      stream: [
        { ...described(fixture(), [[MOSS, GARDEN_TEMPLATE]]), asks: [asked] },
      ],
      script: NO_TRANSCRIPT,
    });
    await wide(scroll);
    const opened = await bubbleOpened(main());
    await waitFor(() =>
      expect(opened.querySelector('[aria-label="Message"]')).not.toBeNull(),
    );
    const cardSelected = () =>
      main()
        .querySelector('[data-ask="ask-moss"]')!
        .closest("[data-card]")!
        .hasAttribute("data-selected");
    const commentMode = () =>
      within(main()).getByRole("button", { name: "Comment mode (N)" });
    const line = () =>
      within(opened).getByRole("button", {
        name: questionsOf(asked)[0]!.question,
      });
    fireEvent.click(commentMode());
    fireEvent.click(line());
    await act(async () => frame());
    fireEvent.click(commentMode());
    await act(async () => frame());
    const afterMode = cardSelected();
    fireEvent.click(line());
    await act(async () => frame());
    expect([afterMode, cardSelected()]).toEqual([false, true]);
  });

  test("at a wide width what waits on the person comes first in the board column, and the open bubble is not part of that column", async () => {
    const asked = {
      ...fixture().asks[0]!,
      id: CallId.spelled("ask-moss"),
      from: MOSS,
    };
    const { scroll } = mountedIn(MOSS, {
      stream: [
        { ...described(fixture(), [[MOSS, GARDEN_TEMPLATE]]), asks: [asked] },
      ],
      script: NO_TRANSCRIPT,
    });
    await wide(scroll);
    const opened = await bubbleOpened(main());
    await waitFor(() =>
      expect(opened.querySelector('[aria-label="Message"]')).not.toBeNull(),
    );
    expect(boardColumn()!.contains(opened)).toBe(false);
    const asks = main().querySelectorAll("[data-asks]");
    expect([
      asks.length,
      boardColumn()!.querySelector("section") === asks[0],
      boardColumn()!.contains(main().querySelector('[data-ask="ask-moss"]')),
    ]).toEqual([1, true, true]);
  });

  test("a bubble open when the garden widens stays open, with its draft and the cursor in its composer", async () => {
    const kept = {
      ...NO_TRANSCRIPT,
      "tendies.keepDraft": () =>
        answered({ kind: "done", done: { kept: true } }),
    };
    const { scroll } = mountedIn(REED, {
      stream: [described(fixture(), [[REED, GARDEN_TEMPLATE]])],
      script: kept,
    });
    const opened = await bubbleOpened(main());
    const typed = (await within(opened).findByRole("textbox", {
      name: "Message",
    })) as HTMLTextAreaElement;
    fireEvent.change(typed, { target: { value: "half a thought" } });
    await wide(scroll);
    const box = within(bubble()!).getByRole("textbox", {
      name: "Message",
    }) as HTMLTextAreaElement;
    expect([box === typed, document.activeElement === box, box.value]).toEqual([
      true,
      true,
      "half a thought",
    ]);
  });

  test("each garden keeps its own bubble: one left open is open again on coming back, and another garden's stays folded", async () => {
    mounted({
      stream: [
        described(fixture(), [
          [MOSS, GARDEN_TEMPLATE],
          [REED, GARDEN_TEMPLATE],
        ]),
      ],
      script: NO_TRANSCRIPT,
    });
    fireEvent.click(
      within(await waitFor(sideTree)).getByRole("treeitem", { name: "Moss" }),
    );
    await bubbleOpened(main());
    fireEvent.click(
      within(sideTree()).getByRole("treeitem", { name: "Thistle" }),
    );
    await waitFor(() =>
      within(main()).getByRole("button", { name: "Say something to Thistle" }),
    );
    const there = bubble();
    fireEvent.click(within(sideTree()).getByRole("treeitem", { name: "Moss" }));
    await waitFor(() =>
      within(main()).getAllByRole("button", { name: "Fold Moss's bubble" }),
    );
    expect([there, bubble()?.getAttribute("aria-label")]).toEqual([
      null,
      "Talking to Moss",
    ]);
  });

  test("at a narrow width what waits on the person still sits on top of the board", async () => {
    const asked = {
      ...fixture().asks[0]!,
      id: CallId.spelled("ask-moss"),
      from: MOSS,
    };
    mountedIn(MOSS, {
      stream: [
        { ...described(fixture(), [[MOSS, GARDEN_TEMPLATE]]), asks: [asked] },
      ],
      script: NO_TRANSCRIPT,
    });
    await waitFor(() =>
      expect(main().querySelector('[data-region-part="plan"]')).not.toBeNull(),
    );
    const asks = main().querySelector("[data-asks]")!;
    expect([
      bubble(),
      asks.compareDocumentPosition(
        main().querySelector('[data-region-part="plan"]')!,
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ]).toEqual([null, Node.DOCUMENT_POSITION_FOLLOWING]);
  });

  const readBackShort = (
    log: HTMLElement,
    scroll: ReturnType<typeof fakeScroll>,
  ) => {
    scroll.close = false;
    scroll.at = { row: 0, offset: -300 };
    fireEvent.scroll(log);
    scroll.at = { row: 0, offset: -60 };
    fireEvent.scroll(log);
  };

  test("in the bubble, a message sent after reading back and coming back short of the end brings the conversation to its end", async () => {
    const { client, scroll } = mountedIn(MOSS, {
      stream: [described(fixture(), [[MOSS, GARDEN_TEMPLATE]])],
      script: said,
    });
    await wide(scroll);
    const opened = await bubbleOpened(main());
    const box = (await within(opened).findByRole("textbox", {
      name: "Message",
    })) as HTMLTextAreaElement;
    const log = within(opened).getByRole("log");
    readBackShort(log, scroll);
    const read = scroll.bottoms.count;
    fireEvent.change(box, { target: { value: "put jam on the shelf" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(callsTo(client, "tendies.say")).toHaveLength(1));
    expect([
      scroll.bottoms.count > read,
      scroll.bottomed.at(-1) === log,
    ]).toEqual([true, true]);
  });

  const WREN = TendyId.spelled("t-tidal-wren");
  const leases = { name: "databases.leases", params: {} };
  const refused = { name: "safety-rules.refused", params: {} };
  const wrenRow = {
    id: WREN,
    title: "Linden",
    end: "database only",
    word: "ready",
    tone: "ok" as const,
    address: "127.0.0.1:54322",
    opens: WREN,
    asks: {
      question: "Release Linden's database?",
      says: "It is stopped and removed with all its data.",
    },
    press: {
      label: "Release",
      tool: "databases.releaseFor",
      input: { tendy: WREN },
      open: [],
      glyph: "trash" as const,
    },
    group: "Databases",
    tags: [],
    progress: null,
  };
  const refusedRow = {
    id: "refused-1",
    title: "make deploy-docs",
    end: "Linden",
    word: "refused",
    tone: "plain" as const,
    address: null,
    opens: WREN,
    asks: null,
    press: null,
    group: "Safety",
    tags: [],
    progress: null,
  };
  const detailed = (): Data => {
    const base = fixture();
    return {
      ...base,
      tendies: base.tendies.map((one): Tendy => {
        if (one.id === WREN)
          return {
            ...one,
            holds: {
              toolkits: [
                {
                  toolkit: ToolkitId.spelled("follow-ups"),
                  name: "Follow-ups",
                  from: [{ kind: "garden", at: MOSS }],
                },
              ],
              listeners: [],
              looking: { kind: "looks" },
            },
          };
        if (one.id !== MOSS) return one;
        const readings = [
          {
            source: leases,
            every: 60_000,
            read: {
              at: "2026-11-11T11:30:00.000Z",
              kind: "read",
              value: {
                from: "Databases",
                groups: [{ name: "Databases", waits: false }],
                items: [wrenRow],
              } as never,
            },
          },
          {
            source: refused,
            every: 60_000,
            read: {
              at: "2026-11-11T11:30:00.000Z",
              kind: "read",
              value: {
                from: "Safety",
                groups: [{ name: "Safety", waits: false }],
                items: [refusedRow],
              } as never,
            },
          },
        ] as const;
        return {
          ...one,
          board: lockedBoard({
            ...one.board.template,
            regions: [...one.board.template.regions, DATABASES, SAFETY_ON],
          }),
          readings,
        };
      }),
      descriptions: [{ tendy: MOSS, text: LEAD_TEMPLATE, kit: 1 }],
    };
  };

  test("Held here stands in a garden's body, while the calls Safety refused and Databases are not, and Details in More at the head's end opens them", async () => {
    mountedIn(MOSS, { stream: [detailed()], script: NO_TRANSCRIPT });
    const more = await waitFor(() =>
      within(main()).getByRole("button", { name: /^More for Moss/ }),
    );
    const named = (name: string) =>
      within(main()).queryByRole("region", { name });
    expect([
      named("Held here") !== null,
      named("Databases"),
      named("Safety"),
      main().querySelector("header")!.contains(more),
    ]).toEqual([true, null, null, true]);
    expect(
      within(main()).getByRole("button", { name: /^Open terminal/ }),
    ).toBeDefined();
    await act(async () => {
      openMenu(more);
      await frame();
    });
    await act(async () => {
      fireEvent.click(body().getByRole("menuitem", { name: /^Details/ }));
      await frame();
    });
    const opened = body().getByRole("dialog", { name: "Details" });
    expect([
      within(opened).queryByRole("region", { name: "Held here" }),
      within(opened)
        .getByRole("region", { name: "Databases" })
        .textContent?.includes("Linden"),
      within(opened)
        .getByRole("region", { name: "Safety" })
        .textContent?.includes("make deploy-docs"),
    ]).toEqual([null, true, true]);
    fireEvent.click(within(opened).getByRole("button", { name: /^Close/ }));
    expect(body().queryByRole("dialog", { name: "Details" })).toBeNull();
  });

  test("Home's board stands in the canvas with the − % + Fit bar, as a garden's does: its own parts in their order, Home's Tendy folded in its corner, and Zoom in zooms it", async () => {
    const { scroll } = mounted({
      stream: [described(fixture(), [[JUNIPER, HOME_TEMPLATE]])],
      script: NO_TRANSCRIPT,
    });
    await wide(scroll);
    await waitFor(() =>
      expect(
        within(main()).queryByRole("region", { name: "Growing here" }),
      ).not.toBeNull(),
    );
    const named = [...main().querySelectorAll("section[aria-label]")].map(
      (one) => one.getAttribute("aria-label"),
    );
    const gardens = within(main()).getByRole("region", {
      name: "Growing here",
    });
    fireEvent.click(
      within(main()).getByRole("button", { name: "Zoom in to 125 %" }),
    );
    expect([
      named,
      bubble(),
      boardColumn()?.contains(gardens),
      within(main()).getByRole("button", { name: "Back to 100 %" }).textContent,
      within(main()).queryByRole("button", {
        name: "Say something to Juniper",
      }) !== null,
    ]).toEqual([HOME_PARTS, null, true, "125 %", true]);
  });

  test("a board whose description names no Conversation stands in the canvas all the same: its Head above the canvas, its parts on it, and its Tendy drawn once, in the corner", async () => {
    const OLD_HOME = lines(
      'root = Stack("stack", [head, gardens])',
      "head = Head([strips])",
      "strips = Strips()",
      'gardens = Plots("Growing here", "cards")',
    );
    const { scroll } = mounted({
      stream: [described(fixture(), [[JUNIPER, OLD_HOME]])],
      script: NO_TRANSCRIPT,
    });
    await wide(scroll);
    await waitFor(() =>
      expect(
        within(main()).queryByRole("region", { name: "Growing here" }),
      ).not.toBeNull(),
    );
    const head = main().querySelector("[data-garden-strip]")!;
    expect([
      boardColumn()?.contains(
        within(main()).getByRole("region", { name: "Growing here" }),
      ),
      boardColumn()?.contains(head),
      main().querySelector("[data-conversation]")?.contains(head),
      main().querySelectorAll("[data-tendy-corner]").length,
      within(main()).queryByRole("button", { name: "Back to 100 %" }) !== null,
    ]).toEqual([true, false, false, 1, true]);
  });

  test("a view Home's Tendy asked with board.reveal moves Home's board once, and a view the person asked is never shown again from the daemon", async () => {
    const home = described(fixture(), [[JUNIPER, HOME_TEMPLATE]]);
    const { scroll, client } = mounted({
      stream: [home],
      script: NO_TRANSCRIPT,
    });
    await wide(scroll);
    await waitFor(() =>
      expect(
        within(main()).queryByRole("region", { name: "Growing here" }),
      ).not.toBeNull(),
    );
    const percent = () =>
      within(main()).getByRole("button", { name: "Back to 100 %" }).textContent;
    const asked: ViewAsked = {
      garden: JUNIPER,
      view: { kind: "zoom", percent: 200 },
      id: "view-1",
      by: { kind: "tendy", tendy: JUNIPER },
    };
    await act(async () => client.show({ ...home, views: [asked] }));
    const zoomed = percent();
    fireEvent.click(
      within(main()).getByRole("button", { name: "Back to 100 %" }),
    );
    await act(async () =>
      client.show({
        ...home,
        views: [
          asked,
          {
            garden: JUNIPER,
            view: { kind: "zoom", percent: 300 },
            id: "view-2",
            by: { kind: "person" },
          },
        ],
      }),
    );
    expect([zoomed, percent()]).toEqual(["200 %", "100 %"]);
  });

  test("a view the daemon still holds when a window opens is not shown again: Home opens where it would have, and only a view asked after moves it", async () => {
    const held: ViewAsked = {
      garden: JUNIPER,
      view: { kind: "zoom", percent: 200 },
      id: "view-1",
      by: { kind: "tendy", tendy: JUNIPER },
    };
    const home = {
      ...described(fixture(), [[JUNIPER, HOME_TEMPLATE]]),
      views: [held],
    };
    const { client } = mountedWide({ stream: [home], script: NO_TRANSCRIPT });
    await waitFor(() =>
      expect(
        within(main()).queryByRole("region", { name: "Growing here" }),
      ).not.toBeNull(),
    );
    const percent = () =>
      within(main()).getByRole("button", { name: "Back to 100 %" }).textContent;
    const opened = percent();
    await act(async () =>
      client.show({
        ...home,
        views: [
          { ...held, view: { kind: "zoom", percent: 300 }, id: "view-2" },
        ],
      }),
    );
    expect([opened, percent()]).toEqual(["100 %", "300 %"]);
  });

  test("a garden a Tendy starts and views in one push moves its board, as its machine was heard before", async () => {
    const made = described(fixture(), [[REED, GARDEN_TEMPLATE]]);
    const before = {
      ...made,
      tendies: made.tendies.filter(
        (one) => one.id !== REED && one.parent !== REED,
      ),
    };
    const { scroll, client } = mountedIn(REED, {
      stream: [before],
      script: NO_TRANSCRIPT,
    });
    await wide(scroll);
    await act(async () =>
      client.show({
        ...made,
        views: [
          {
            garden: REED,
            view: { kind: "zoom", percent: 200 },
            id: "view-1",
            by: { kind: "tendy", tendy: MOSS },
          },
        ],
      }),
    );
    await waitFor(() =>
      expect(
        within(main()).getByRole("button", { name: "Back to 100 %" })
          .textContent,
      ).toBe("200 %"),
    );
  });

  test("a far machine's garden heard after the window opened brings its old view along without moving its board; a view asked once it is heard moves it", async () => {
    const listed = described(fixture(), [[REED, GARDEN_TEMPLATE]]);
    const far = {
      ...listed,
      tendies: listed.tendies.map((one) =>
        one.id === REED || one.parent === REED
          ? { ...one, machine: "studio" }
          : one,
      ),
    };
    const before = {
      ...far,
      tendies: far.tendies.filter(
        (one) => one.id !== REED && one.parent !== REED,
      ),
    };
    const old: ViewAsked = {
      garden: REED,
      view: { kind: "zoom", percent: 200 },
      id: "view-1",
      by: { kind: "tendy", tendy: REED },
    };
    const { scroll, client } = mountedIn(REED, {
      stream: [before],
      script: NO_TRANSCRIPT,
    });
    await wide(scroll);
    await act(async () => client.show({ ...far, views: [old] }));
    const percent = () =>
      within(main()).getByRole("button", { name: "Back to 100 %" }).textContent;
    await waitFor(() =>
      expect(
        within(main()).queryByRole("button", { name: "Back to 100 %" }),
      ).not.toBeNull(),
    );
    const opened = percent();
    await act(async () =>
      client.show({
        ...far,
        views: [{ ...old, view: { kind: "zoom", percent: 300 }, id: "view-2" }],
      }),
    );
    expect([opened, percent()]).toEqual(["100 %", "300 %"]);
  });

  describe("a page that opens on what it last had", () => {
    const openedOn = (last: Data, opening = HOME_OPENING) =>
      mountedWith(
        { stream: [], script: NO_TRANSCRIPT },
        opening,
        { runs: [] },
        null,
        "other",
        { ...WINDOW_REACH, last: { data: last, at: 1 } },
        NOWHERE_OUTSIDE,
      );

    test("keeps the tab the person was in when only the newer gardens hold its Tendy, and lets go of one that is gone from them too", async () => {
      const without = (data: Data, tendy: TendyId): Data => ({
        ...data,
        tendies: data.tendies.filter((one) => one.id !== tendy),
      });
      const kept = JSON.stringify(
        workspaceOf([HOME, { kind: "tendy", tendy: REED }], HOME),
      );
      const tabsAfter = async (fresh: Data): Promise<string> => {
        let text = kept;
        const { client } = openedOn(without(fixture(), REED), {
          ...HOME_OPENING,
          place: {
            read: () => text,
            write: (written) => void (text = written),
          },
        });
        await waitFor(() => expect(main()).not.toBeNull());
        await act(async () => client.show(fresh));
        cleanup();
        return text;
      };
      expect(await tabsAfter(fixture())).toContain(REED);
      expect(await tabsAfter(without(fixture(), REED))).not.toContain(REED);
    });

    test("a tab whose Tendy the copy does not hold waits like any other, in plain words, and is not said to have ended", async () => {
      const { client } = openedOn(
        {
          ...fixture(),
          tendies: fixture().tendies.filter((one) => one.id !== REED),
          descriptions: fixture().descriptions.filter(
            (one) => one.tendy !== REED,
          ),
        },
        openingOf([{ kind: "tendy", tendy: REED }], {
          kind: "tendy",
          tendy: REED,
        }),
      );
      await waitFor(() =>
        expect(document.querySelector("[data-waits-here]")).not.toBeNull(),
      );
      const said = document.body.textContent;
      expect(said).toContain("This board opens when the computer answers.");
      expect(said).not.toContain(REED);
      await act(async () => client.show(fixture()));
      expect(document.querySelector("[data-waits-here]")).toBeNull();
      expect(
        body().queryByRole("tabpanel", { name: "Thistle" }),
      ).not.toBeNull();
    });

    test("a board that waits already has its Tendy standing in its corner, so Tendy can land there", async () => {
      openedOn(fixture());
      await waitFor(() =>
        expect(document.querySelector("[data-waits-here]")).not.toBeNull(),
      );
      const pane = document
        .querySelector("[data-waits-here]")!
        .closest("[role=tabpanel]")!;
      await waitFor(() =>
        expect(pane.querySelectorAll("[data-sprite]")).toHaveLength(1),
      );
      expect(
        pane.querySelector("[data-board-page] [data-sprite]"),
        "the page is padded, the pane is not",
      ).toBeNull();
      expect(pane.querySelector("button")).toBeNull();
    });

    test("a view shown while the page was away does not move the board when the newer gardens arrive", async () => {
      const home = described(fixture(), [[JUNIPER, HOME_TEMPLATE]]);
      const { client, scroll } = openedOn(home);
      await wide(scroll);
      await waitFor(() =>
        expect(document.querySelector("[data-waits-here]")).not.toBeNull(),
      );
      await act(async () =>
        client.show({
          ...home,
          views: [
            {
              garden: JUNIPER,
              view: { kind: "zoom", percent: 200 },
              id: "view-1",
              by: { kind: "tendy", tendy: JUNIPER },
            },
          ],
        }),
      );
      await waitFor(() =>
        expect(
          within(main()).queryByRole("button", { name: "Back to 100 %" }),
        ).not.toBeNull(),
      );
      expect(
        within(main()).getByRole("button", { name: "Back to 100 %" })
          .textContent,
      ).toBe("100 %");
    });
  });
});

describe("a window whose page is older than its daemon", () => {
  const newer = () => ({ ...fixture(), almanacs: [{ theme: "dusk" }] });
  const idle: UpdateSnapshot = {
    revision: 1,
    phase: "idle",
    currentVersion: "0.1.1",
    version: null,
    token: null,
    downloaded: null,
    total: null,
    message: null,
    notes: null,
    staged: null,
    waiting: null,
    kept: null,
    refreshedFrom: null,
    build: "",
    running: "released",
    offered: null,
    page: null,
    offers: "released",
  };
  const answering = (first: Builds) => {
    const told = { builds: first };
    const port: UpdatesPort = {
      state: async () => idle,
      cancel: async () => idle,
      install: async () => idle,
      switchNow: async () => idle,
      retry: async () => idle,
      choose: async () => idle,
      subscribe: async () => () => {},
      builds: async () => told.builds,
      restart: async () => {},
    };
    return { told, port };
  };

  test("left open with its board, says the app and the daemon run two builds once the daemon comes back with a part the page does not know", async () => {
    const daemon = answering({ kind: "same", build: "0.1.1+aaaaaaaaaaaa" });
    const shown = mountedWith(
      {},
      HOME_OPENING,
      { runs: [] },
      daemon.port,
      "other",
      WINDOW_REACH,
      NOWHERE_OUTSIDE,
    );
    await waitFor(() => gardenLine(MOSS));
    daemon.told.builds = {
      kind: "differ",
      window: "0.1.1+aaaaaaaaaaaa",
      daemon: "0.1.2+bbbbbbbbbbbb",
    };
    shown.client.reaches(false);
    await act(async () =>
      shown.client.breaks("the daemon ended the data stream"),
    );
    shown.client.show(newer());
    shown.client.reaches(true);
    await waited(shown.clock, 1_000);
    await waited(shown.clock, 2_000);
    await waited(shown.clock, 2_000);
    expect((await body().findByRole("alert")).textContent).toBe(
      "This app runs Tend 0.1.1; the daemon it reached runs 0.1.2. Restart this app to open the build that is installed.Restart",
    );
    expect([
      document.body.textContent?.includes("almanacs"),
      body().queryByRole("button", { name: "Reload" }),
      lostLine(),
    ]).toEqual([false, null, null]);
  });

  test("with the builds the same, reads the refusal as it always has and goes on trying", async () => {
    const daemon = answering({ kind: "same", build: "0.1.1+aaaaaaaaaaaa" });
    const { client, clock } = mountedWith(
      { stream: [newer()] },
      HOME_OPENING,
      { runs: [] },
      daemon.port,
      "other",
      WINDOW_REACH,
      NOWHERE_OUTSIDE,
    );
    expect((await body().findByRole("alert")).textContent).toBe(
      "a line of the data stream does not apply: the whole line names a part, almanacs, that the document does not have",
    );
    await waited(clock, 1_000);
    expect([
      body().getByRole("heading", { name: "The daemon is not reachable" }) !==
        null,
      body().getByRole("button", { name: "Try now" }) !== null,
      body().queryByRole("button", { name: "Reload" }),
      client.dials(),
    ]).toEqual([true, true, null, 2]);
  });
});

describe("a Tendy on a linked machine", () => {
  const ALDER = TendyId.spelled("t-alder");
  const BRACKEN = TendyId.spelled("t-bracken");
  const SIFTER = {
    id: RoleId.spelled("loam-sifter"),
    name: "Loam sifter",
    palette: "role-4",
    offeredFirst: false,
    pickable: true,
    worksIn: "folder",
  } as const;
  const growing = (id: TendyId, name: string, machine: string): Tendy => ({
    ...sprout,
    id,
    name,
    role: SIFTER.id,
    parent: JUNIPER,
    machine,
  });
  const linked = (): Data => {
    const base = planted(fixture(), [
      growing(ALDER, "Alder", "devbox"),
      growing(BRACKEN, "Bracken", "local"),
    ]);
    return {
      ...base,
      machineRoles: [
        { machine: "local", roles: base.roles },
        { machine: "devbox", roles: [...base.roles, SIFTER] },
      ],
    };
  };
  const plotWords = (name: string) => {
    const plot =
      body()
        .queryAllByRole("article")
        .find(
          (card) => within(card).queryByRole("button", { name }) !== null,
        ) ?? null;
    return plot === null
      ? null
      : [
          plot.querySelector("[data-plot-who]")!.textContent,
          plot.querySelector("[data-sprite]")!.getAttribute("data-sprite"),
        ];
  };
  const headChip = () => {
    const chip = document.querySelector("header [data-role-chip]");
    return chip === null
      ? null
      : [chip.textContent, chip.getAttribute("data-role-chip")];
  };

  test("in a role only that machine lists reads the role's name in its own look on its card on Home, and the same role on this machine reads not loaded in the muted look", async () => {
    mounted({ stream: [linked()] });
    await waitFor(() => expect(plotWords("Alder")).not.toBeNull());
    expect([plotWords("Alder"), plotWords("Bracken")]).toEqual([
      ["Loam sifter", "role-4"],
      ["Loam sifter, not loaded", "unlisted"],
    ]);
  });

  test("in a role only that machine lists has a head chip that reads the role's name in its own look, and the same role on this machine's chip reads not loaded in the muted look", async () => {
    mountedIn(ALDER, { stream: [linked()] });
    await waitFor(() => expect(headChip()).not.toBeNull());
    expect(headChip()).toEqual(["Loam sifter", "role-4"]);
    cleanup();
    mountedIn(BRACKEN, { stream: [linked()] });
    await waitFor(() => expect(headChip()).not.toBeNull());
    expect(headChip()).toEqual(["Loam sifter, not loaded", "unlisted"]);
  });

  test("New Tendy in its garden offers a role only that machine lists, and not a role only this machine lists", async () => {
    const WEEDER = {
      ...SIFTER,
      id: RoleId.spelled("bramble-weeder"),
      name: "Bramble weeder",
    };
    const held = linked();
    mountedIn(ALDER, {
      stream: [
        {
          ...held,
          machineRoles: held.machineRoles.map((one) =>
            one.machine === "local"
              ? { ...one, roles: [...one.roles, WEEDER] }
              : one,
          ),
        },
      ],
    });
    await waitFor(() => expect(headChip()).not.toBeNull());
    startTendy();
    const dialog = body().getByRole("region", { name: "New Tendy in Alder" });
    await act(async () =>
      openMenu(within(dialog).getByRole("button", { name: "Builder" })),
    );
    const offered = body()
      .getAllByRole("menuitem")
      .map((item) => item.textContent);
    expect([
      offered.includes("Loam sifter"),
      offered.includes("Bramble weeder"),
    ]).toEqual([true, false]);
  });

  test("New Tendy in its garden with a role only that machine lists, which works in a repository, asks for a folder on that machine", async () => {
    const DIGGER = {
      ...SIFTER,
      id: RoleId.spelled("root-digger"),
      name: "Root digger",
      worksIn: "worktree",
    } as const;
    const held = linked();
    mountedIn(ALDER, {
      stream: [
        {
          ...held,
          machineRoles: held.machineRoles.map((one) =>
            one.machine === "devbox"
              ? { ...one, roles: [...one.roles, DIGGER] }
              : one,
          ),
        },
      ],
    });
    await waitFor(() => expect(headChip()).not.toBeNull());
    startTendy();
    const dialog = body().getByRole("region", { name: "New Tendy in Alder" });
    await act(async () =>
      openMenu(within(dialog).getByRole("button", { name: "Builder" })),
    );
    await act(async () =>
      fireEvent.click(body().getByRole("menuitem", { name: "Root digger" })),
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Choose a folder" }),
    );
    expect(
      body().getByRole("dialog", { name: "The folder the new Tendy works in" })
        .textContent,
    ).toContain("devbox");
  });

  test("New Tendy in a garden on this machine: a folder picked here is cleared when the Tendy is moved to the linked machine, the picker then lists that machine's folders, and only the folder picked there goes with the start, with no garden's repository written", async () => {
    const DIGGER = {
      ...SIFTER,
      id: RoleId.spelled("root-digger"),
      name: "Root digger",
      worksIn: "worktree",
    } as const;
    const held = linked();
    const listed = (input: unknown) => {
      const asked = input as {
        readonly on: { readonly machine: string };
        readonly at: string | null;
      };
      const far = asked.on.machine === "devbox";
      return answered({
        at: asked.at ?? (far ? "/home/you" : "/Users/you"),
        folders: [far ? "burrow" : "meadow"],
        known: [],
      });
    };
    const looked = (input: unknown) =>
      answered({
        at: (input as { readonly at: string }).at,
        kind: "repository",
      });
    const { client } = mountedIn(BRACKEN, {
      stream: [
        {
          ...held,
          machineRoles: held.machineRoles.map((one) => ({
            ...one,
            roles: [...one.roles, DIGGER],
          })),
        },
      ],
      script: {
        ...NO_TRANSCRIPT,
        "folders.list": listed,
        "folders.look": looked,
        "tendies.start": () =>
          answered({ kind: "done", done: { started: SPROUT } }),
      },
    });
    await waitFor(() => expect(headChip()).not.toBeNull());
    startTendy();
    const dialog = body().getByRole("region", { name: "New Tendy in Bracken" });
    await act(async () =>
      openMenu(within(dialog).getByRole("button", { name: "Builder" })),
    );
    await act(async () =>
      fireEvent.click(body().getByRole("menuitem", { name: "Root digger" })),
    );
    const picked = async () => {
      fireEvent.click(
        within(dialog).getByRole("button", {
          name: /^(Choose a folder|Change)$/,
        }),
      );
      const option = await waitFor(() =>
        within(document.querySelector<HTMLElement>("[data-folder-picker]")!)
          .getAllByRole("option")
          .find((one) => !(one.textContent ?? "").startsWith("Up to"))!,
      );
      const listedFirst = option.textContent;
      await act(async () => fireEvent.click(option));
      const picker = document.querySelector<HTMLElement>(
        "[data-folder-picker]",
      )!;
      const take = await waitFor(() =>
        within(picker)
          .getAllByRole("button")
          .find((press) => press.textContent?.startsWith("Choose"))!,
      );
      await act(async () => fireEvent.click(take));
      await act(async () => {});
      return listedFirst;
    };
    const first = await picked();
    const here = within(dialog).queryByText("/Users/you/meadow") !== null;
    await act(async () =>
      openMenu(within(dialog).getByRole("button", { name: "This machine" })),
    );
    await act(async () =>
      fireEvent.click(body().getByRole("menuitem", { name: /^devbox/ })),
    );
    const cleared = [
      within(dialog).queryByText("/Users/you/meadow") !== null,
      within(dialog).queryByRole("button", { name: "Choose a folder" }) !==
        null,
    ];
    const then = await picked();
    fireEvent.input(
      within(dialog).getByRole("textbox", { name: "What it is for" }),
      { target: { value: "Dig the far bed" } },
    );
    await act(async () =>
      fireEvent.click(within(dialog).getByRole("button", { name: /^Start/ })),
    );
    await waitFor(() =>
      expect(callsTo(client, "tendies.start")).toHaveLength(1),
    );
    const browsed = callsTo(client, "folders.list").map(
      (one) => (one as { readonly on: unknown }).on,
    );
    const sent = callsTo(client, "tendies.start")[0] as {
      readonly machine: string;
      readonly works: unknown;
    };
    expect([
      first,
      here,
      cleared,
      then,
      browsed.at(-1),
      callsTo(client, "folders.look").at(-1),
      callsTo(client, "settings.write"),
      sent.machine,
      sent.works,
    ]).toEqual([
      "meadow",
      true,
      [false, true],
      "burrow",
      { kind: "machine", machine: "devbox" },
      { on: { kind: "machine", machine: "devbox" }, at: "/home/you/burrow" },
      [],
      "devbox",
      { kind: "repository", repository: "/home/you/burrow" },
    ]);
  });
});

describe("an ask that names a page", () => {
  const CAP = CallId.spelled("ask-cap");
  const CANVAS = RegionId.spelled("canvas");
  const namingNotes = (data: Data): Data => ({
    ...data,
    asks: data.asks.map((one) =>
      one.id === CAP
        ? {
            ...one,
            wants: {
              ...answersOf(one.wants)!,
              argument: { kind: "page", region: CANVAS },
            },
          }
        : one,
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
  const helping =
    (parent: TendyId) =>
    (data: Data): Data =>
      describedAs(
        {
          ...data,
          tendies: data.tendies.map((one) =>
            one.id === WREN
              ? {
                  ...one,
                  parent,
                  role: RoleId.spelled("safety-reviewer"),
                  helping: ToolkitId.spelled("safety-rules"),
                }
              : one,
          ),
        },
        parent,
        OWN_ASKS,
      );
  const shown = () => {
    const focused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    return [
      focused?.getAttribute("data-card") ?? null,
      focused?.closest(".outline-accent") !== null && focused !== null,
    ];
  };
  const showPress = async () =>
    waitFor(
      () => body().getAllByRole("button", { name: "Show Rounding notes" })[0]!,
    );

  test("pressed on its card on Home, which a helper of Home's asks, Show opens the asker's garden in the pane in view with that page's card brought in and marked", async () => {
    mounted({ stream: [helping(JUNIPER)(namingNotes(fixture()))] });
    await clicked(await showPress());
    await waitFor(() =>
      expect([selected(), ...shown()]).toEqual([
        "Safety reviewer for Home",
        "canvas",
        true,
      ]),
    );
  });

  test("pressed on its card in another garden the asker helps, Show opens the asker's garden with that card brought in and marked", async () => {
    mountedIn(MOSS, { stream: [helping(MOSS)(namingNotes(fixture()))] });
    await clicked(await showPress());
    await waitFor(() =>
      expect([selected(), ...shown()]).toEqual([
        "Safety reviewer for Moss",
        "canvas",
        true,
      ]),
    );
  });

  test("pressed in the asker's own garden, Show only brings the card in and marks it, the same tab staying in view", async () => {
    mountedIn(WREN, { stream: [namingNotes(fixture())] });
    const before = selected();
    await clicked(await showPress());
    await waitFor(() =>
      expect([before, selected(), ...shown()]).toEqual([
        "Linden",
        "Linden",
        "canvas",
        true,
      ]),
    );
  });

  const openedFromReviewers = async (reviewed: string) => {
    await clicked(
      within(
        document.querySelector<HTMLElement>("[data-shell-side]")!,
      ).getByRole("button", { name: /^Settings/ }),
    );
    const panel = await body().findByRole("tabpanel", { name: "Settings" });
    await clicked(
      within(panel).getByRole("button", { name: "Safety and permissions" }),
    );
    const row = await waitFor(() =>
      [...panel.querySelectorAll<HTMLElement>("[data-reviewer]")].find(
        (one) => one.querySelector("span")?.textContent === reviewed,
      )!,
    );
    await clicked(
      within(row).getByRole("button", { name: "Open its conversation" }),
    );
    await act(async () => {});
  };

  test("pressed and then left before the asker's canvas was ever drawn, Show is forgotten: the asker opened later from Settings' reviewers neither moves its canvas nor marks the card", async () => {
    mountedIn(MOSS, { stream: [helping(MOSS)(namingNotes(fixture()))] });
    const show = await showPress();
    await act(async () => {
      fireEvent.click(show);
      fireEvent.click(
        document.querySelector<HTMLElement>(
          `[data-shell-side] [role="treeitem"][data-garden="${MOSS}"]`,
        )!,
      );
    });
    const left = selected();
    await openedFromReviewers("Moss");
    const world = document.querySelector<HTMLElement>("[data-board-column]");
    expect([left, selected(), ...shown(), world?.style.transform]).toEqual([
      "Moss",
      "Safety reviewer for Moss",
      null,
      false,
      "translate(112px, 24px) scale(1)",
    ]);
  });

  test("opened from Settings' reviewers, a reviewer opens with its conversation open and its judged calls in view, its empty board said once", async () => {
    const ROWS: readonly Row[] = [
      {
        n: 0,
        at: "2026-11-11T11:31:00.000Z",
        row: {
          kind: "agent",
          words: "Allowed: it reads the pond log.",
          ended: { kind: "whole" },
        },
      },
    ];
    const bare = fixture();
    mountedIn(MOSS, {
      stream: [
        helping(MOSS)({
          ...bare,
          drawn: bare.drawn.filter((one) => one.by !== WREN),
          asks: [],
        }),
      ],
      live: [
        {
          kind: "stand",
          epoch: "e-1",
          n: 1,
          page: { rows: ROWS, older: null, newer: null },
          open: [],
          queued: [],
        },
      ],
    });
    await openedFromReviewers("Moss");
    const bubble = await body().findByRole("dialog", { name: /^Talking to / });
    await waitFor(() =>
      within(bubble).getByText("Allowed: it reads the pond log."),
    );
    const empty = [
      ...document.querySelectorAll("[data-board-column] p"),
    ].filter(
      (line) => line.textContent === "Nothing is drawn on this board yet.",
    );
    expect([
      selected(),
      bubble.getAttribute("aria-label"),
      empty.length,
    ]).toEqual([
      "Safety reviewer for Moss",
      "Talking to Safety reviewer for Moss",
      1,
    ]);
  });

  test("pressed with the asker's garden in a second pane, Show focuses that pane and brings the card in there, marked", async () => {
    const splitting = split(
      opened(workspaceOf([HOME], HOME), { kind: "tendy", tendy: WREN }),
      "right",
      { width: 0, height: 0 },
    );
    if (splitting.kind !== "split") throw new Error("the split was refused");
    const kept = workspaceText(
      opened(splitting.workspace, { kind: "tendy", tendy: MOSS }),
    );
    mountedOn(
      { stream: [helping(MOSS)(namingNotes(fixture()))] },
      { ...HOME_OPENING, place: { read: () => kept, write: () => {} } },
      { runs: [] },
    );
    await waitFor(() => expect(selected()).toBe("Moss"));
    await clicked(await showPress());
    await waitFor(() =>
      expect([
        selected(),
        ...shown(),
        document.querySelectorAll("[data-pane]").length,
      ]).toEqual(["Safety reviewer for Moss", "canvas", true, 2]),
    );
  });

  test("an ask naming a page of words offers Show and the page's name on its card, and the press brings that page's card in, marked", async () => {
    const pond = PageId.spelled("pond-notes");
    const data = namingNotes(fixture());
    const words: Data = {
      ...data,
      drawn: data.drawn.map((one) =>
        one.by === WREN && one.region === CANVAS
          ? { ...one, view: { kind: "page", tendy: WREN, page: pond } }
          : one,
      ),
      pages: [
        ...data.pages,
        { tendy: WREN, page: pond, format: "html", revision: 1 },
      ],
    };
    const read = answersBodies([
      ...fixtureBodies(),
      {
        tendy: WREN,
        page: pond,
        revision: 1,
        body: {
          kind: "html",
          html: "<h1>Pond notes</h1><p>The east end is shallow.</p>",
        },
      },
    ]);
    mountedIn(WREN, {
      stream: [words],
      script: { ...NO_TRANSCRIPT, "boards.page": read },
    });
    await clicked(
      await waitFor(
        () => body().getAllByRole("button", { name: "Show Pond notes" })[0]!,
      ),
    );
    await waitFor(() => expect(shown()).toEqual(["canvas", true]));
  });

  test("an ask whose page is gone from its asker's board offers no Show press on its card", async () => {
    const data = namingNotes(fixture());
    mountedIn(WREN, {
      stream: [{ ...data, drawn: data.drawn.filter((one) => one.by !== WREN) }],
    });
    await waitFor(() =>
      expect(
        body().getAllByText("Cap per endpoint, or per plan?").length,
      ).toBeGreaterThan(0),
    );
    expect(body().queryByRole("button", { name: /^Show / })).toBeNull();
  });
});

describe("a row that cannot draw, in the bubble", () => {
  const frameOf = () => document.querySelector("[data-shell]") as HTMLElement;
  const BROKEN = {
    kind: "mail",
    from: null,
    words: "the crate went missing",
    about: { kind: "nothing" },
  } as unknown as TranscriptRow;
  const ROWS: readonly Row[] = [
    {
      n: 0,
      at: "2026-11-11T11:30:00.000Z",
      row: {
        kind: "person",
        words: "put jam on the shelf",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
    },
    { n: 1, at: "2026-11-11T11:31:00.000Z", row: BROKEN },
    {
      n: 2,
      at: "2026-11-11T11:32:00.000Z",
      row: {
        kind: "agent",
        words: "Jam is on the shelf.",
        ended: { kind: "whole" },
      },
    },
  ];

  test("costs only its own line: the garden's board and the other rows draw, the box sends, and the bubble still folds", async () => {
    const { client } = mounted({
      live: [
        {
          kind: "stand",
          epoch: "e-1",
          n: 3,
          page: { rows: ROWS, older: null, newer: null },
          open: [],
          queued: [],
        },
      ],
      script: {
        ...NO_TRANSCRIPT,
        "tendies.say": () => answered({ kind: "done", done: { said: true } }),
      },
    });
    fireEvent.click(
      within(
        await waitFor(() =>
          within(
            within(frameOf()).getByRole("navigation", { name: "Gardens" }),
          ).getByRole("tree", { name: "Gardens" }),
        ),
      ).getByRole("treeitem", { name: "Moss" }),
    );
    fireEvent.click(
      await within(frameOf()).findByRole("button", {
        name: "Say something to Moss",
      }),
    );
    const bubble = body().getByRole("dialog", { name: "Talking to Moss" });
    const box = (await within(bubble).findByRole("textbox", {
      name: "Message",
    })) as HTMLTextAreaElement;
    await waitFor(() => within(bubble).getByText("Jam is on the shelf."));
    const shown = [
      within(bubble).getByText("put jam on the shelf") !== null,
      within(bubble)
        .getAllByRole("alert")
        .map(
          (alert) =>
            alert.textContent?.startsWith("This row could not draw: ") ?? false,
        ),
      canvas() !== null,
    ];
    fireEvent.change(box, { target: { value: "where is the crate" } });
    await act(async () => void fireEvent.keyDown(box, { key: "Enter" }));
    await waitFor(() => expect(callsTo(client, "tendies.say")).toHaveLength(1));
    fireEvent.click(
      frameOf().querySelector<HTMLElement>("[data-tendy-press]")!,
    );

    expect([
      shown,
      body().queryByRole("dialog", { name: "Talking to Moss" }),
    ]).toEqual([[true, [true], true], null]);
  });

  test("a row that throws on every draw never mounts the conversation again: over ten seconds of waits its transcript stays the same element and the Tendy's hosting is read once", async () => {
    const { client, clock } = mounted({
      live: [
        {
          kind: "stand",
          epoch: "e-1",
          n: 3,
          page: { rows: ROWS, older: null, newer: null },
          open: [],
          queued: [],
        },
      ],
      script: NO_TRANSCRIPT,
    });
    fireEvent.click(
      within(
        await waitFor(() =>
          within(
            within(frameOf()).getByRole("navigation", { name: "Gardens" }),
          ).getByRole("tree", { name: "Gardens" }),
        ),
      ).getByRole("treeitem", { name: "Moss" }),
    );
    fireEvent.click(
      await within(frameOf()).findByRole("button", {
        name: "Say something to Moss",
      }),
    );
    const bubble = body().getByRole("dialog", { name: "Talking to Moss" });
    await waitFor(() => within(bubble).getByText("Jam is on the shelf."));
    const transcript = bubble.querySelector("[data-transcript]");
    const read = callsTo(client, "tendies.hosting").length;
    for (const _ of Array.from({ length: 10 }))
      await act(async () => clock.advance(1_000));

    expect([
      read,
      callsTo(client, "tendies.hosting").length,
      bubble.querySelector("[data-transcript]") === transcript,
      transcript?.isConnected,
    ]).toEqual([1, 1, true, true]);
  });
});

describe("the top strip of every page the desktop window shows", () => {
  const strip = (): HTMLElement =>
    document.querySelector<HTMLElement>("[data-window-strip]")!;
  const above = (page: Element) => {
    const top = strip();
    expect([
      top.dataset.tauriDragRegion,
      top.className.includes("var(--lights-down"),
      top.contains(page),
      (top.compareDocumentPosition(page) & Node.DOCUMENT_POSITION_FOLLOWING) !==
        0,
    ]).toEqual(["deep", true, false, true]);
  };
  const NO_HOME: Data = { ...fixture(), tendies: [] };
  const ALONE: Data = {
    ...NO_HOME,
    machines: [
      {
        kind: "here",
        machine: "local",
        newHome: { kind: "offered" },
        unreached: null,
      },
    ],
  };
  const idle: UpdateSnapshot = {
    revision: 1,
    phase: "idle",
    currentVersion: "0.1.1",
    version: null,
    token: null,
    downloaded: null,
    total: null,
    message: null,
    notes: null,
    staged: null,
    waiting: null,
    kept: null,
    refreshedFrom: null,
    build: "",
    running: "released",
    offered: null,
    page: null,
    offers: "released",
  };
  const differing: UpdatesPort = {
    state: async () => idle,
    cancel: async () => idle,
    install: async () => idle,
    switchNow: async () => idle,
    retry: async () => idle,
    choose: async () => idle,
    subscribe: async () => () => {},
    builds: async () => ({
      kind: "differ",
      window: "0.1.1+aaaaaaaaaaaa",
      daemon: "0.1.2+bbbbbbbbbbbb",
    }),
    restart: async () => {},
  };

  test("the daemon down: the window drags by a strip above the page that keeps the stoplights' room, and the update line sits under it", async () => {
    mounted({ reachable: false });
    above(
      await body().findByRole("heading", {
        name: "The daemon is not reachable",
      }),
    );
  });

  test("connecting: the strip stands above the words", () => {
    mounted({ stream: [] });
    above(body().getByRole("status"));
  });

  test("Home not heard: the strip stands above the words", async () => {
    mounted({ stream: [{ ...fromDevboxFixture(), tendies: [] }] });
    above(
      await waitFor(
        () =>
          document.querySelector("[data-home-out]") ??
          Promise.reject(new Error("no out screen")),
      ),
    );
  });

  test("the first run: the strip stands above its question", async () => {
    mounted({ stream: [ALONE] });
    above(
      await body().findByRole("heading", { name: "Where should Home run?" }),
    );
  });

  test("Home elsewhere: the strip stands above its words", async () => {
    mountedWith(
      { stream: [NO_HOME] },
      HOME_OPENING,
      { runs: [] },
      null,
      "other",
      {
        ...WINDOW_REACH,
        homeElsewhere: {
          title: "Home runs on another machine",
          words: "Open Tend there to start it.",
        },
      },
      NOWHERE_OUTSIDE,
    );
    above(
      await body().findByRole("heading", {
        name: "Home runs on another machine",
      }),
    );
  });

  test("two builds: the strip stands above the line that says so", async () => {
    const { clock } = mountedWith(
      { stream: [fixture()] },
      HOME_OPENING,
      { runs: [] },
      differing,
      "other",
      WINDOW_REACH,
      NOWHERE_OUTSIDE,
    );
    for (const _ of [0, 1, 2, 3, 4, 5]) await waited(clock, BUILDS_EVERY_MS);
    above(
      await body().findByText(
        "The garden opens once this app and the daemon run the same build.",
      ),
    );
  });

  test("the frame takes the strip's place: nothing stands above it, and a machine out of reach stands in the strip, after the stoplights' room", async () => {
    mounted({});
    await waitFor(() => gardenLine(MOSS));
    expect([
      strip().childElementCount,
      strip().contains(document.querySelector("[data-shell]")),
    ]).toEqual([0, false]);
    cleanup();
    const down = linkDownFixture();
    mounted({
      stream: [
        {
          ...down,
          machines: down.machines.map((one) =>
            one.kind === "notConnected" && one.reach.kind === "down"
              ? { ...one, reach: { ...one.reach, alerting: true } }
              : one,
          ),
        },
      ],
    });
    await waitFor(() =>
      expect(document.querySelector("[data-out-of-reach]")).not.toBeNull(),
    );
    expect([
      strip().contains(document.querySelector("[data-out-of-reach]")),
      strip().className.includes("var(--lights-across"),
    ]).toEqual([true, true]);
    expect(
      [...strip().classList].filter((name) => name.startsWith("bg-")),
    ).toEqual(["bg-chrome"]);
  });
});

test("a parent's proposal answered from Approvals in its child's garden on the computer is told to the child", async () => {
  const data = fixture();
  const parent = TendyId.spelled("t-moss");
  const child = TendyId.spelled("t-tidal-wren");
  const first = data.asks[0]!;
  const proposal = {
    ...first,
    from: parent,
    askedBy: "proposal" as const,
    wants: withQuestions(first.wants, [
      {
        ...questionsOf(first)[0]!,
        question: "Add the plan to the board?",
        options: ["Add", "Drop"].map((label) => ({
          label,
          consequence: "",
          lean: false,
          whole: null,
        })),
      },
    ]),
  };
  const { client } = mountedIn(child, {
    stream: [{ ...data, waiting: [], asks: [proposal] }],
    script: {
      ...NO_TRANSCRIPT,
      "asks.answer": (input) =>
        answered({
          ask: input.ask,
          by: "person",
          at: "2026-11-11T11:00:00.000Z",
          replies: input.replies,
        }),
      "asks.answeredFrom": () =>
        answered({ kind: "done", done: { fyi: "fyi-1" } }),
    },
  });
  fireEvent.click(
    await waitFor(() =>
      within(document.body).getByRole("button", {
        name: "Approvals, 1 waiting",
      }),
    ),
  );
  const sheet = within(
    within(document.body).getByRole("dialog", { name: "Approvals" }),
  );
  await act(async () => {
    fireEvent.click(sheet.getByText("Add"));
    await frame();
  });
  await waitFor(() => expect(callsTo(client, "asks.answer")).toHaveLength(1));
  expect(callsTo(client, "asks.answeredFrom")).toEqual([
    { ask: proposal.id, garden: child },
  ]);
});
