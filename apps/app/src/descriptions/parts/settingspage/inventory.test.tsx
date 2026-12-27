import { connectedApp } from "../../../../test-support/connected-app";
import {
  homeTendy,
  PERSON,
  start,
} from "../../../../../../tests/acceptance/steps";
import type { Client } from "../../../../../../packages/client/src/index";
import {
  everyRowOf,
  gardenShown,
} from "../../../../test-support/garden-settings";
import { inGarden } from "../../../../test-support/settings-page";
import { offeredIn } from "../../../../test-support/menus";
import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import {
  answered,
  fakeClient,
} from "../../../../../../packages/client/src/fake";
import {
  MCP_PROXY_SERVERS_LIST,
  SettingId,
  TendyId,
  tendJobListed,
  type Control,
  type From,
  type Json,
  type ListControl,
  type ListedSetting,
  type TendJob,
} from "../../../../../../packages/protocol/src/index";
import { fixture } from "../../../../../../packages/view/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";
import {
  DAEMON_HOLDS_NOTHING,
  fakeAppearanceEdge,
} from "../../../../test-support/appearance";
import { drawnShippedCalling } from "../../../../test-support/descriptions/seen-live";
import { letThrough } from "../../../../test-support/typed-gate";
import { KEY_ROWS } from "../../../shell/keys";
import { keptAppearance } from "../../../settings/appearance";
import {
  AT_THE_TOP,
  openedFor,
  sectionCallsOf,
  type OpensAt,
  NO_KEEPERS,
} from "../../settings-port";
import { SETTINGS } from "../../../shipped/settings";

afterEach(cleanup);

const HOME = TendyId.spelled("t-juniper");
const BUILDER = TendyId.spelled("t-moss");
const ONE_MACHINE: Data = {
  ...fixture(),
  machines: [
    {
      kind: "here",
      machine: "local",
      newHome: { kind: "offered" },
      unreached: null,
    },
  ],
};
const SELECT_OPTIONS = [
  { value: "reviewing", words: "Reviews each call" },
  { value: "yolo", words: "Lets every call through" },
];
const ON_OFF: Control = {
  kind: "select",
  options: [
    { value: "off", words: "Off" },
    { value: "on", words: "On" },
  ],
};
const LIST = (titledBy: string): ListControl => ({
  kind: "list",
  titledBy,
  shows: [],
  starts: {},
  fields: [],
});

type Row = {
  readonly id: string;
  readonly heading: string;
  readonly job: TendJob;
  readonly label: string;
  readonly control: Control;
  readonly default: Json;
};

const INHERITED: readonly Row[] = [
  {
    id: "gate.safety",
    heading: "Tend",
    job: "safety",
    label: "Safety",
    control: { kind: "gate", options: SELECT_OPTIONS },
    default: "reviewing",
  },
  {
    id: "automations",
    heading: "Tend",
    job: "gardens",
    label: "Automations",
    control: ON_OFF,
    default: "on",
  },
  {
    id: "repository",
    heading: "Tend",
    job: "gardens",
    label: "The repository this garden's Tendies work in",
    control: { kind: "text", trims: true },
    default: "",
  },
  {
    id: "programs",
    heading: "Tend",
    job: "gardens",
    label: "Programs",
    control: { kind: "programs", list: LIST("name") },
    default: [],
  },
  {
    id: "models.ladders",
    heading: "Tend",
    job: "gardens",
    label: "Fallbacks",
    control: { kind: "fallbacks", list: LIST("name") },
    default: [],
  },
  {
    id: "models.release",
    heading: "Tend",
    job: "gardens",
    label: "Stop a rested Tendy's program",
    control: {
      kind: "select",
      options: [
        { value: "never", words: "Never" },
        { value: "15", words: "After 15 minutes idle" },
      ],
    },
    default: "never",
  },
  {
    id: "roles.carry",
    heading: "Tend",
    job: "gardens",
    label: "Toolkits each role carries here",
    control: { kind: "carried", list: LIST("role") },
    default: [],
  },
  {
    id: "roles.board",
    heading: "Tend",
    job: "gardens",
    label: "The board each role starts from here",
    control: { kind: "starts", list: LIST("role") },
    default: [],
  },
  {
    id: "github.token",
    heading: "GitHub",
    job: "gardens",
    label: "GitHub token",
    control: { kind: "secret" },
    default: null,
  },
  {
    id: "safety-rules.rules",
    heading: "Safety rules",
    job: "safety",
    label: "The rules Safety judges every call by",
    control: { kind: "json" },
    default: {},
  },
  {
    id: "safety-rules.decisions",
    heading: "Safety rules",
    job: "safety",
    label: "What Safety allows or refuses",
    control: LIST("says"),
    default: [],
  },
  {
    id: "pr.followUps",
    heading: "Pull requests",
    job: "gardens",
    label: "Follow-ups once approved",
    control: { kind: "toggle" },
    default: false,
  },
];

const MACHINE_OWN: readonly Row[] = [
  {
    id: "machines.linked",
    heading: "Tend",
    job: "gardens",
    label: "Linked machines",
    control: { kind: "json" },
    default: {},
  },
  {
    id: "mcpProxy.servers",
    heading: "Tend",
    job: "gardens",
    label: "MCP servers",
    control: MCP_PROXY_SERVERS_LIST,
    default: [],
  },
  {
    id: "code.own",
    heading: "Tend",
    job: "gardens",
    label: "Your folder of toolkits/ and roles/",
    control: { kind: "text", trims: true },
    default: "",
  },
  {
    id: "appearance",
    heading: "Tend",
    job: "gardens",
    label: "Appearance",
    control: {
      kind: "select",
      options: [
        { value: "light", words: "Light" },
        { value: "dark", words: "Dark" },
        { value: "system", words: "System" },
      ],
    },
    default: "system",
  },
  {
    id: "overlay.on",
    heading: "Tend",
    job: "gardens",
    label: "Home's Tendy over your other windows",
    control: ON_OFF,
    default: "off",
  },
  {
    id: "overlay.keys",
    heading: "Tend",
    job: "gardens",
    label: "The keys that open Home's Tendy",
    control: { kind: "text", trims: true },
    default: "Control+Option+Space",
  },
  {
    id: "phone.on",
    heading: "Tend",
    job: "gardens",
    label: "The phone",
    control: ON_OFF,
    default: "off",
  },
  {
    id: "phone.relay",
    heading: "Tend",
    job: "gardens",
    label: "The relay's address",
    control: { kind: "text", trims: true },
    default: "",
  },
];

const listedOf = (
  rows: readonly Row[],
  from: From,
  kept: ReadonlyMap<string, Json>,
): ListedSetting[] =>
  rows.map((row) => ({
    setting: {
      id: SettingId.spelled(row.id),
      path: [],
      label: row.label,
      control: row.control,
      value: kept.get(row.id) ?? row.default,
    },
    heading: row.heading,
    job: tendJobListed(row.job),
    chosen: kept.has(row.id),
    from: kept.has(row.id) ? from : { kind: "default" },
    above: { kind: "default" },
    critical: null,
    passes: null,
    aboveValue: row.default,
    default: row.default,
    items: row.control.kind === "list" ? [] : null,
  }));

const daemon = () => {
  const kept = new Map<string, Json>([["github.token", null]]);
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () =>
        answered(listedOf(INHERITED, { kind: "chosen", at: HOME }, kept)),
      "tendies.settings": ({ tendy }) =>
        answered(listedOf(INHERITED, { kind: "chosen", at: tendy }, new Map())),
      "settings.listHere": () =>
        answered(listedOf(MACHINE_OWN, { kind: "machine" }, new Map())),
      "tendies.picks": () => answered({ entries: [], ladders: [] }),
      "tendies.carried": () => answered([]),
      "tendies.starts": () => answered({ roles: [], starts: [] }),
      "accounts.list": () => answered([]),
      "mcpProxy.list": () => answered([]),
      "code.yours": () => answered({ kind: "unnamed", from: "here" }),
      "phone.state": () =>
        answered({
          on: false,
          relay: "",
          line: { kind: "off" },
          devices: [],
          pairing: null,
          ended: null,
          ask: null,
          relayHere: { kind: "off" },
        }),
    },
  });
  return { client };
};

const openAt = async (client: Client, first: OpensAt, data = ONE_MACHINE) => {
  const appearance = await keptAppearance(
    fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false),
  );
  return act(
    async () =>
      drawnShippedCalling(SETTINGS, data, client.call, {
        kind: "open",
        sections: sectionCallsOf(client.call),
        appearance,
        updates: null,
        overlay: null,
        opensAt: first,
        lands: null,
        asked: 0,
        onShown: () => {},
        garden: openedFor(first),
        critical: "writes at once",
        keepers: NO_KEEPERS,
      }).view,
  );
};

const open = (client: ReturnType<typeof daemon>["client"]) =>
  openAt(client, AT_THE_TOP);

const press = (element: Element): Promise<void> =>
  act(async () => void fireEvent.click(element));

const inSection = (name: string): readonly string[] =>
  [
    ...document.querySelectorAll(
      `[data-settings-section="${name}"] [data-setting]`,
    ),
  ].map((one) => one.getAttribute("data-setting") ?? "");

const choose = async (id: string, words: string): Promise<void> => {
  await press(
    within(
      document.querySelector<HTMLElement>(`[data-setting="${id}"]`)!,
    ).getByRole("radio", { name: words }),
  );
};

describe("every row of the inventory can be read and set on the one page", () => {
  test("each job holds its rows of the settings inventory and its own things, each setting once, none of the rows kept apart, and no tab to press", async () => {
    const shown = daemon();
    const view = await open(shown.client);
    await waitFor(() => expect(inSection("safety")).toContain("gate.safety"));
    await waitFor(() => expect(inSection("machines")).toContain("code.own"));
    await waitFor(() =>
      expect(document.querySelector('[data-phone="local"]')).not.toBeNull(),
    );
    expect({
      tabs: view.queryAllByRole("tab").length,
      signins:
        document.querySelector(
          '[data-settings-section="models"] [data-accounts="local"]',
        ) !== null,
      secrets: [
        ...within(
          document.querySelector<HTMLElement>(
            '[data-settings-section="gardens"]',
          )!,
        )
          .getByRole("region", { name: "Secrets" })
          .querySelectorAll("[data-setting]"),
      ].map((one) => one.getAttribute("data-setting")),
      safety: inSection("safety"),
      gardens: inSection("gardens"),
      machines: inSection("machines"),
      health: (
        await offeredIn(
          document.querySelector(
            '[data-settings-section="machines"] [data-machine-row="local"]',
          ) as HTMLElement,
          "This machine",
        )
      ).includes("Health of every machine"),
      phone:
        document.querySelector(
          '[data-settings-section="machines"] [data-phone="local"]',
        ) !== null,
      look: [
        within(
          document.querySelector(
            '[data-settings-section="look"]',
          ) as HTMLElement,
        ).getByRole("radiogroup", { name: "Appearance" }) !== null,
        document.querySelectorAll(
          '[data-settings-section="look"] [data-key-row]',
        ).length,
        within(
          document.querySelector(
            '[data-settings-section="look"]',
          ) as HTMLElement,
        ).getByRole("button", { name: /^The kit/ }) !== null,
      ],
    }).toEqual({
      tabs: 0,
      signins: true,
      secrets: ["github.token"],
      safety: ["gate.safety", "safety-rules.rules", "safety-rules.decisions"],
      gardens: [
        "automations",
        "repository",
        "programs",
        "models.release",
        "roles.carry",
        "roles.board",
        "pr.followUps",
        "models.ladders",
        "github.token",
      ],
      machines: ["machines.linked", "mcpProxy.servers", "code.own"],
      health: true,
      phone: true,
      look: [true, KEY_ROWS.length, true],
    });
  });

  test("Gardens seats the fallback pools in a section of their own, ending on one add, said once, and no ladder or rung anywhere", async () => {
    const shown = daemon();
    const view = await open(shown.client);
    await waitFor(() =>
      expect(
        document.querySelector('[data-setting="models.ladders"]'),
      ).not.toBeNull(),
    );
    const seat = view.getByRole("region", { name: "Fallbacks" });
    const words =
      document.querySelector('[data-settings-section="gardens"]')
        ?.textContent ?? "";
    expect({
      inGardens: seat.closest('[data-settings-section="gardens"]') !== null,
      inCard:
        seat.querySelector(
          '[data-settings-card] [data-setting="models.ladders"]',
        ) !== null,
      headings: within(seat)
        .getAllByRole("heading")
        .map((one) => one.textContent),
      adds: within(seat).getAllByRole("button", { name: "Add model defaults" })
        .length,
      saidOnce: words.split("Fallbacks").length - 1,
      ladder: /ladder|rung/i.test(words),
    }).toEqual({
      inGardens: true,
      inCard: true,
      headings: ["Fallbacks"],
      adds: 1,
      saidOnce: 1,
      ladder: false,
    });
  });

  test("a garden's settings opened show every inherited row under Home's once the rest are listed, its own programs and models among them", async () => {
    const shown = daemon();
    await openAt(shown.client, inGarden(BUILDER));
    await everyRowOf(BUILDER);
    const inBuilder = (): readonly string[] =>
      [
        ...document.querySelectorAll(
          `[data-garden-settings="${BUILDER}"] [data-setting]`,
        ),
      ].map((one) => one.getAttribute("data-setting") ?? "");
    await waitFor(() => expect(inBuilder()).toContain("programs"));
    const shownInGarden = inBuilder();
    expect(shownInGarden).toEqual(
      [
        ...INHERITED.filter(
          (row) => row.heading === "Tend" && row.id !== "models.ladders",
        ),
        ...INHERITED.filter(
          (row) => row.heading !== "Tend" && row.control.kind !== "secret",
        ),
        INHERITED.find((row) => row.id === "models.ladders")!,
      ].map((row) => row.id),
    );
  });

  test("Safety chosen at Home is inherited, while pausing Automations in one garden leaves Home on", async () => {
    const { client, daemons } = await connectedApp();
    try {
      const local = daemons.daemon(0);
      const home = await homeTendy(local);
      daemons.program(0).play([{ kind: "say", text: "Ready." }]);
      const garden = await start(
        local,
        home,
        "builder",
        "Get ready",
        daemons.machine(0),
        PERSON,
      );
      expect(
        await client.call("settings.write", {
          tendy: home,
          id: SettingId.spelled("models.ladders"),
          path: [],
          value: [],
        }),
      ).toMatchObject({ kind: "done" });
      const data = await local.data();
      const read = async (tendy: TendyId, id: string) =>
        (await local.call("tendies.settings", { tendy }, PERSON)).find(
          (one) => one.setting.id === id,
        );
      await openAt(client, AT_THE_TOP, data);
      await waitFor(() => expect(inSection("safety")).toContain("gate.safety"));
      await choose("gate.safety", "Lets every call through");
      await letThrough(
        await within(document.body).findByRole("alertdialog", {
          name: "Let every call through in Home?",
        }),
      );
      await waitFor(async () =>
        expect(await read(home, "gate.safety")).toMatchObject({
          chosen: true,
          setting: { value: "yolo" },
        }),
      );
      cleanup();
      await openAt(client, inGarden(garden), data);
      await everyRowOf(garden);
      expect(await read(garden, "gate.safety")).toMatchObject({
        chosen: false,
        setting: { value: "yolo" },
      });
      expect(await read(garden, "automations")).toMatchObject({
        chosen: false,
        setting: { value: "on" },
      });
      await press(
        within(
          gardenShown(garden)!.querySelector<HTMLElement>(
            '[data-setting="automations"]',
          )!,
        ).getByRole("radio", { name: "Off" }),
      );
      await waitFor(async () =>
        expect(await read(garden, "automations")).toMatchObject({
          chosen: true,
          setting: { value: "off" },
        }),
      );
      expect((await read(home, "automations"))?.setting.value).toBe("on");
    } finally {
      cleanup();
      await daemons.stop();
    }
  });
});
