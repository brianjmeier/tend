import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, waitFor, within } from "@testing-library/react";

import type { Call } from "../../../../../../packages/client/src/index";
import {
  answered,
  fakeClient,
  type Script,
} from "../../../../../../packages/client/src/fake";
import {
  JobId,
  SettingId,
  tendJobListed,
  type ListedJob,
  type ListedSetting,
} from "../../../../../../packages/protocol/src/index";
import {
  fixture,
  fromDevboxFixture,
} from "../../../../../../packages/view/src/fake";
import { lines } from "../../../../../../packages/kit/src/part";
import {
  DAEMON_HOLDS_NOTHING,
  fakeAppearanceEdge,
} from "../../../../test-support/appearance";
import { drawnShippedCalling } from "../../../../test-support/descriptions/seen-live";
import { keptAppearance } from "../../../settings/appearance";
import {
  AT_THE_TOP,
  sectionCallsOf,
  type SettingsPort,
  NO_KEEPERS,
} from "../../settings-port";

afterEach(cleanup);

const POTS: ListedJob = { id: JobId.spelled("pots"), name: "Pots and beds" };
const SHED: ListedJob = { id: JobId.spelled("shed"), name: "The shed" };

const listed = (id: string, label: string, job: ListedJob): ListedSetting => ({
  setting: {
    id: SettingId.spelled(id),
    path: [],
    label,
    value: false,
    control: { kind: "toggle" },
  },
  heading: "Garden tools",
  job,
  chosen: false,
  from: { kind: "default" },
  above: { kind: "default" },
  critical: null,
  passes: null,
  aboveValue: false,
  default: false,
  items: null,
});

const HOME_LISTED: readonly ListedSetting[] = [
  listed("tools.shed", "Lock the shed at night", SHED),
  listed("agents.sound", "Play a sound", tendJobListed("look")),
  listed("tools.pots", "Water the pots", POTS),
  listed("gate.safety", "Safety", tendJobListed("safety")),
  listed("tools.beds", "Turn the beds", POTS),
];

const daemonOf = (script: Script) =>
  fakeClient({ live: [], reachable: true, stream: [], script });

const portOf = async (call: Call): Promise<SettingsPort> => ({
  kind: "open",
  sections: sectionCallsOf(call),
  appearance: await keptAppearance(
    fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false),
  ),
  updates: null,
  overlay: null,
  opensAt: AT_THE_TOP,
  lands: null,
  asked: 0,
  onShown: () => {},
  garden: null,
  critical: "writes at once",
  keepers: NO_KEEPERS,
});

const drawnOn = async (text: string, call: Call) =>
  act(async () =>
    drawnShippedCalling(text, fixture(), call, await portOf(call)),
  );

const SCRIPT: Script = { "settings.list": () => answered(HOME_LISTED) };

const sectionsIn = (page: HTMLElement) =>
  [...page.querySelectorAll<HTMLElement>("[data-settings-section]")].map(
    (section) => [
      section.dataset["settingsSection"],
      within(section).getByRole("heading", { level: 2 }).textContent,
      [...section.querySelectorAll("[data-setting]")].map((row) =>
        row.getAttribute("data-setting"),
      ),
    ],
  );

test("ToolkitJobs draws a section for each job a toolkit declares, named as declared, in the order Home lists them, holding only that job's rows", async () => {
  const { view } = await drawnOn(
    'root = Stack("stack", [ToolkitJobs()])',
    daemonOf(SCRIPT).call,
  );
  await waitFor(() =>
    expect(sectionsIn(view.container)).toEqual([
      ["shed", "The shed", ["tools.shed"]],
      ["pots", "Pots and beds", ["tools.pots", "tools.beds"]],
    ]),
  );
});

test("JobSection draws one job by its id under the job's name, a toolkit's as well as Tend's", async () => {
  const { view } = await drawnOn(
    lines(
      'root = Stack("stack", [pots, look])',
      'pots = JobSection("pots")',
      'look = JobSection("look")',
    ),
    daemonOf(SCRIPT).call,
  );
  await waitFor(() =>
    expect(sectionsIn(view.container)).toEqual([
      ["pots", "Pots and beds", ["tools.pots", "tools.beds"]],
      ["look", "Look and keys", ["agents.sound"]],
    ]),
  );
});

test("SafetySection draws what JobSection(safety) draws", async () => {
  const drawnText = async (text: string): Promise<string> => {
    const { view } = await drawnOn(text, daemonOf(SCRIPT).call);
    await waitFor(() =>
      expect(
        view.container.querySelector('[data-setting="gate.safety"]'),
      ).not.toBeNull(),
    );
    const words = view.container.textContent ?? "";
    cleanup();
    return words;
  };
  const job = await drawnText('root = Stack("stack", [JobSection("safety")])');
  const section = await drawnText('root = Stack("stack", [SafetySection()])');
  expect([job.startsWith("Safety"), job]).toEqual([true, section]);
});

test("SafetySection drawn alone on a board says itself when Home's settings were last heard", async () => {
  const client = daemonOf(SCRIPT);
  const { view } = await act(async () =>
    drawnShippedCalling(
      'root = Stack("stack", [SafetySection()])',
      fromDevboxFixture(),
      client.call,
      await portOf(client.call),
    ),
  );
  await waitFor(() =>
    expect(
      view.container.querySelector("[data-settings-section] [data-heard]"),
    ).not.toBeNull(),
  );
});

test("a JobSection of a job nothing names yet draws nothing, never a bare id for a heading", async () => {
  const client = daemonOf(SCRIPT);
  const { view } = await drawnOn(
    'root = Stack("stack", [JobSection("weeds"), JobSection("pots")])',
    client.call,
  );
  await waitFor(() =>
    expect(
      view.container.querySelector("[data-settings-section]"),
    ).not.toBeNull(),
  );
  expect([
    sectionsIn(view.container).map(([key]) => key),
    view.container.textContent?.includes("weeds"),
  ]).toEqual([["pots"], false]);
});

test("a JobSection naming no job says so and asks the daemon nothing", async () => {
  const client = daemonOf(SCRIPT);
  const { view } = await drawnOn(
    'root = Stack("stack", [JobSection("not a job")])',
    client.call,
  );
  expect([
    within(view.container)
      .getByRole("alert")
      .textContent?.startsWith("This names no job:"),
    client.calls.filter((call) => call.name === "settings.list"),
  ]).toEqual([true, []]);
});

const LISTENS = listed(
  "overlay.listen",
  "Home's Tendy listens for its name, unless Tend is hidden",
  tendJobListed("look"),
);

const HAIKU_ROW = "[data-home-on-haiku]";

const lookOn = async (script: Script) => {
  const client = daemonOf({
    "settings.list": () =>
      answered([
        LISTENS,
        listed("overlay.excluded", "Apps never watched", tendJobListed("look")),
      ]),
    ...script,
  });
  const { view } = await drawnOn(
    'root = Stack("stack", [JobSection("look")])',
    client.call,
  );
  await waitFor(() =>
    expect(view.container.querySelector(HAIKU_ROW)).not.toBeNull(),
  );
  const row = () => view.container.querySelector<HTMLElement>(HAIKU_ROW)!;
  const flip = () => within(row()).queryByRole("switch");
  return { client, view, row, flip };
};

test("the switch that puts Home's Tendy on Haiku stands right under the one that listens, says in plain words what it does, and shows what Home is on after each press", async () => {
  let on = false;
  const { client, view, row, flip } = await lookOn({
    "tendies.homeOnHaiku": () => answered({ on, why: null }),
    "tendies.putHomeOnHaiku": () => {
      on = !on;
      return answered({ kind: "done", done: { pinned: "claude-code" } });
    },
  });
  await waitFor(() => expect(flip()).not.toBeNull());
  const marks = [
    ...view.container.querySelectorAll("[data-setting], [data-home-on-haiku]"),
  ].map((one) => one.getAttribute("data-setting") ?? "haiku");
  expect(marks).toEqual(["overlay.listen", "haiku", "overlay.excluded"]);
  expect(row().textContent).toContain("Home's Tendy answers on Haiku");
  expect(row().textContent).toContain("Claude Code");
  expect(flip()!.getAttribute("aria-checked")).toBe("false");
  await act(async () => flip()!.click());
  await waitFor(() =>
    expect(flip()!.getAttribute("aria-checked")).toBe("true"),
  );
  await act(async () => flip()!.click());
  await waitFor(() =>
    expect(flip()!.getAttribute("aria-checked")).toBe("false"),
  );
  expect(
    client.calls.flatMap((call) =>
      call.name === "tendies.putHomeOnHaiku" ? [call.input] : [],
    ),
  ).toEqual([{ on: true }, { on: false }]);
});

test("where Home cannot run on Haiku the row says why and holds no switch, and a refused press says why and leaves the switch where it was", async () => {
  const missing = "Claude Code is not set up on devbox, where Home runs.";
  const cannot = await lookOn({
    "tendies.homeOnHaiku": () => answered({ on: false, why: missing }),
  });
  await waitFor(() => expect(cannot.row().textContent).toContain(missing));
  expect(cannot.flip()).toBeNull();
  cleanup();

  const refused = await lookOn({
    "tendies.homeOnHaiku": () => answered({ on: false, why: null }),
    "tendies.putHomeOnHaiku": () =>
      answered({
        kind: "refused",
        refusal: { kind: { kind: "invalid" }, why: "Claude Code is off." },
      }),
  });
  await waitFor(() => expect(refused.flip()).not.toBeNull());
  await act(async () => refused.flip()!.click());
  expect(
    (await within(refused.row()).findByRole("alert")).textContent,
  ).toContain("Claude Code is off.");
  expect(refused.flip()!.getAttribute("aria-checked")).toBe("false");
});
