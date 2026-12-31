import {
  connectedProgram,
  providerReply,
} from "../../../../test-support/providers";
import { SETTINGS } from "../../../../../../packages/tend/src/leases/kinds";
import { openMenu, ringOf } from "../../../../test-support/dom";

import {
  chooseForAccount,
  chooseIn,
  offeredIn,
} from "../../../../test-support/menus";
import { connectedApp } from "../../../../test-support/connected-app";
import {
  Daemons,
  CODE_FOLDER,
  written,
} from "../../../../../../tests/acceptance/harness";
import { composedHarness } from "../../../../../../tests/acceptance/daemon";
import {
  eventually,
  homeTendy,
  PERSON,
  start,
} from "../../../../../../tests/acceptance/steps";
import { changedThrough } from "../../../../test-support/settings-change";
import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import type { Client } from "../../../../../../packages/client/src/index";
import {
  answered,
  failed,
  fakeClient,
  waiting,
  type FakeClient,
  type Frame,
} from "../../../../../../packages/client/src/fake";
import {
  BuildId,
  listOf,
  MCP_PROXY_SERVERS_LIST,
  SettingId,
  TendyId,
  type Control,
  type ItemField,
  type From,
  type Json,
  type ListedSetting,
  type ListItem,
  type MachineLink,
  type SecretGiving,
  type SettingChoice,
  type TendJob,
  TEND_JOB_IDS,
  SETTINGS_TOPICS,
  tendJobListed,
} from "../../../../../../packages/protocol/src/index";
import {
  DAEMON_HOLDS_NOTHING,
  fakeAppearanceEdge,
} from "../../../../test-support/appearance";
import { letThrough } from "../../../../test-support/typed-gate";
import { pressClass } from "../../../kit/primitives";
import type { FakeScroll } from "../../../../test-support/scroll";
import { revealedSections as revealed } from "../../../../test-support/scrolled-sections";
import {
  everyRowOf,
  gardenShown,
  MORE_AS_HOME,
} from "../../../../test-support/garden-settings";
import { keptAppearance } from "../../../settings/appearance";
import { LINKS_EVERY_MS } from "../../../use-machine-links";
import {
  AT_THE_TOP,
  gardenOpening,
  openedFor,
  type OpensAt,
} from "../../settings-port";
import {
  atJob,
  drawnSettings,
  inGarden,
  placed,
  settingsData,
  type Planted,
} from "../../../../test-support/settings-page";
import type { Data } from "../../../../../../packages/view/src/index";
import type { UpdatesPort } from "../../../updates/updates";

const running: Awaited<ReturnType<typeof connectedApp>>["daemons"][] = [];
afterEach(async () => {
  cleanup();
  for (const daemons of running.splice(0)) await daemons.stop();
});

const HOME = TendyId.spelled("t-home");
const BUILDER = TendyId.spelled("t-builder");
const INNER = TendyId.spelled("t-inner");
const GARDENS: readonly Planted[] = [
  { id: BUILDER, name: "builder 1", parent: HOME, machine: "local" },
  { id: INNER, name: "fixer 2", parent: BUILDER, machine: "devbox" },
];

type Declared = {
  readonly id: string;
  readonly heading: string;
  readonly job: TendJob;
  readonly label: string;
  readonly control: Control;
  readonly default: Json;
};

const SAFETY: Declared = {
  id: "gate.safety",
  heading: "Tend",
  job: "safety",
  label: "Safety",
  control: {
    kind: "gate",
    options: [
      { value: "reviewing", words: "Reviews each call" },
      { value: "yolo", words: "Lets every call through" },
    ],
  },
  default: "reviewing",
};
const FOLDER: Declared = {
  id: "builder.folder",
  heading: "Builder",
  job: "gardens",
  label: "The folder each Builder starts in",
  control: { kind: "folder" },
  default: "",
};
const REPOSITORY: Declared = {
  id: "builder.mirror",
  heading: "Builder",
  job: "gardens",
  label: "The mirror each Builder fetches from",
  control: { kind: "text", trims: false },
  default: "",
};
const STARTS = {
  says: "",
  grants: { kind: "allow", on: "command", pattern: "" },
  role: null,
  until: "",
};
const ALLOWS = { path: ["grants", "kind"], is: ["allow", "refuse"] };
const DECISION_FIELDS: readonly ItemField[] = [
  {
    path: ["says"],
    label: "Says",
    control: { kind: "text", trims: false },
    when: null,
  },
  {
    path: ["grants", "kind"],
    label: "Grants",
    control: {
      kind: "select",
      options: [
        { value: "allow", words: "Allow" },
        { value: "refuse", words: "Refuse" },
        { value: "readOnlyGit", words: "Read-only git" },
      ],
    },
    when: null,
  },
  {
    path: ["grants", "on"],
    label: "On",
    control: {
      kind: "select",
      options: [
        { value: "command", words: "Commands" },
        { value: "tool", words: "Tend's tools" },
        { value: "edit", words: "File edits" },
        { value: "read", words: "File reads" },
        { value: "mcp", words: "MCP tools" },
        { value: "web", words: "Web requests" },
        { value: "other", words: "Other calls" },
      ],
    },
    when: ALLOWS,
  },
  {
    path: ["grants", "pattern"],
    label: "Pattern",
    control: { kind: "text", trims: false },
    when: ALLOWS,
  },
  {
    path: ["role"],
    label: "Role",
    control: { kind: "role", none: "Every role" },
    when: null,
  },
  { path: ["until"], label: "Until", control: { kind: "moment" }, when: null },
];
const DECISIONS: Declared = {
  id: "safety-rules.decisions",
  heading: "Safety rules",
  job: "safety",
  label: "What Safety allows or refuses",
  control: {
    kind: "list",
    titledBy: "says",
    shows: [],
    starts: STARTS,
    fields: DECISION_FIELDS,
  },
  default: [],
};
const SOUND: Declared = {
  id: "agents.sound",
  heading: "Agents",
  job: "gardens",
  label: "Sound",
  control: { kind: "toggle" },
  default: true,
};
const CHECKOUT: Declared = {
  id: "databases.checkout",
  heading: "Databases",
  job: "gardens",
  label: "How a checkout is pointed at its database and seeded",
  control: { kind: "json" },
  default: {
    envFile: "",
    env: {},
    seed: [],
    seedNeeds: "db",
    seedRequires: "",
  },
};
const PACE: Declared = {
  id: "agents.pace",
  heading: "Agents",
  job: "gardens",
  label: "Pace",
  control: {
    kind: "select",
    options: [
      { value: "slow", words: "Slow" },
      { value: "steady", words: "Steady" },
      { value: "brisk", words: "Brisk" },
      { value: "fast", words: "Fast" },
      { value: "racing", words: "Racing" },
    ],
  },
  default: "steady",
};
const RELEASE: Declared = {
  id: "models.release",
  heading: "Tend",
  job: "gardens",
  label: "Stop a rested Tendy's program",
  control: {
    kind: "select",
    options: [
      { value: "never", words: "Never" },
      { value: "5", words: "After 5 minutes idle" },
      { value: "15", words: "After 15 minutes idle" },
      { value: "30", words: "After 30 minutes idle" },
      { value: "60", words: "After 60 minutes idle" },
    ],
  },
  default: "never",
};
const TOKEN: Declared = {
  id: "github.token",
  heading: "GitHub",
  job: "gardens",
  label: "GitHub token",
  control: { kind: "secret" },
  default: null,
};

const connected = async (declared: readonly Declared[], depth = 0) => {
  const { client, daemons } = await connectedApp();
  running.push(daemons);
  const local = daemons.daemon(0);
  const home = await homeTendy(local);
  const toolkits = [...new Set(declared.map((one) => one.id.split(".")[0]!))];
  for (const prefix of toolkits) {
    const rows = declared.filter((one) => one.id.startsWith(`${prefix}.`));
    const settings = rows
      .filter((one) => one.control.kind !== "secret")
      .map(({ id, label, control, default: value, job }) => ({
        id,
        label,
        control,
        default: value,
        critical: null,
        shownOn: "page",
        job,
      }));
    const secrets = rows
      .filter((one) => one.control.kind === "secret")
      .map(({ id, label }) => ({ id, label }));
    const legacy = rows.some((one) => one.id === "safety-rules.rules");
    const source = `import { defineToolkit, done } from "tend"
      ${legacy ? `import { olderRows } from "${new URL("../../../../../../toolkits/safety-rules/rules.ts", import.meta.url).href}"` : ""}
      export default defineToolkit({
        id: ${JSON.stringify(prefix)}, name: ${JSON.stringify(rows[0]!.heading)}, needs: "Nothing.",
        jobs: [],
        settings: ${JSON.stringify(settings)}.map(row => ({ ...row, refuses: () => null${legacy ? ", older: olderRows" : ""} })), secrets: ${JSON.stringify(secrets)},
        tools: { version: { says: "Reports the toolkit version.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("version", 1) } },
        listens: [], words: {}, publishes: {}, base: false, supervises: null, skills: [], components: {}, results: [], ended: async () => {}
      })`;
    await written(
      daemons.world(0).files,
      [[`toolkits/${prefix}.ts`, new TextEncoder().encode(source)]],
      CODE_FOLDER,
    );
  }
  if (toolkits.length) {
    const value = toolkits.map((toolkit) => ({ role: "gardener", toolkit }));
    const carry = () =>
      local.call(
        "settings.write",
        { tendy: home, id: SettingId.spelled("roles.carry"), path: [], value },
        PERSON,
      );
    expect(
      await eventually(daemons, carry, (answer) => answer.kind === "done"),
    ).toMatchObject({ kind: "done" });
  }
  const ids = [home];
  for (const role of ["builder", "fixer"].slice(0, depth)) {
    daemons.program(0).play([{ kind: "say", text: "Ready." }]);
    ids.push(
      await start(
        local,
        ids.at(-1)!,
        role,
        "Get ready",
        daemons.machine(0),
        PERSON,
      ),
    );
  }
  const data = settingsData(
    home,
    GARDENS.slice(0, depth).map((garden, i) => ({
      ...garden,
      machine: "local",
      parent: ids[i]!,
      id: ids[i + 1]!,
    })),
    "local",
    [],
  );
  const open = async (at = home, via = client) => {
    cleanup();
    await drawnIn(
      data,
      via,
      at === home ? AT_THE_TOP : inGarden(at),
      null,
      () => {},
    );
    await rowsShownOf(at, home);
  };
  const read = async (id: string, tendy = home) => {
    const rows = await local.call("tendies.settings", { tendy }, PERSON);
    const row = rows.find((one) => one.setting.id === id);
    if (!row) throw new Error(`Missing ${id} in ${tendy}`);
    return row;
  };
  const set = async (id: string, value: Json, tendy = home) => {
    expect(
      await client.call("settings.write", {
        tendy,
        id: SettingId.spelled(id),
        path: [],
        value,
        ...(id === SAFETY.id && value === "yolo"
          ? { typed: "let every call through" }
          : {}),
      }),
    ).toMatchObject({ kind: "done" });
  };
  if (depth > 0) await set("gate.reviewer", null);
  return {
    client,
    daemons,
    local,
    home,
    builder: ids[1]!,
    inner: ids[2]!,
    open,
    read,
    set,
    data,
  };
};

type Daemon = {
  readonly client: FakeClient;
  readonly lists: () => number;
  readonly gardenLists: () => readonly TendyId[];
};

const refusedWrite = (why: string): Frame =>
  answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why } });

const refusingChange = (client: Client, why: string): Client => {
  const refusal = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: { "settings.change": () => refusedWrite(why) },
  });
  return {
    ...client,
    call: (name, input) =>
      name === "settings.change"
        ? refusal.call(name, input)
        : client.call(name, input),
  };
};

const daemon = (
  declared: readonly Declared[],
  refuse: (choice: SettingChoice) => Frame | null,
  refuseSecret: (giving: SecretGiving) => Frame | null,
  picks: (asked: unknown) => Frame,
  starts: (asked: { readonly machine: string }) => Frame,
): Daemon => {
  const listed = (here: TendyId): ListedSetting[] =>
    declared.map((each) => ({
      setting: {
        id: SettingId.spelled(each.id),
        path: [],
        label: each.label,
        control: each.control,
        value: each.default,
      },
      heading: each.heading,
      job: tendJobListed(each.job),
      chosen: each.id === TOKEN.id && here === HOME,
      from:
        each.id === TOKEN.id
          ? { kind: "chosen", at: HOME }
          : { kind: "default" },
      above: { kind: "default" },
      critical: null,
      passes: null,
      aboveValue: each.default,
      default: each.default,
      items: listOf(each.control) === null ? null : [],
    }));
  const write = (choice: SettingChoice): Frame =>
    refuse(choice) ?? answered({ kind: "done", done: { written: choice.id } });
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered(listed(HOME)),
      "tendies.settings": ({ tendy }) => answered(listed(tendy)),
      "tendy.options": picks,
      "models.startsOn": starts,
      "folders.list": ({ at }) =>
        answered({ at: at ?? "/srv", folders: [], known: ["/srv/shelf"] }),
      "settings.write": write,
      "settings.change": changedThrough(write),
      "settings.secret": (giving) => {
        const refusal = refuseSecret(giving);
        if (refusal !== null) return refusal;
        return answered({ kind: "done", done: { kept: giving.id } });
      },
    },
  });
  const called = (name: string) =>
    client.calls.filter((call) => call.name === name);
  return {
    client,
    lists: () => called("settings.list").length,
    gardenLists: () =>
      called("tendies.settings").map(
        (call) => (call.input as { readonly tendy: TendyId }).tendy,
      ),
  };
};

const ALWAYS = (): null => null;

const soundIn = (garden: TendyId, own: boolean): readonly ListedSetting[] => {
  const from: From = own
    ? { kind: "chosen", at: garden }
    : { kind: "chosen", at: HOME };
  const row = (each: Declared, value: Json, at: From): ListedSetting => ({
    setting: {
      id: SettingId.spelled(each.id),
      path: [],
      label: each.label,
      control: each.control,
      value,
    },
    heading: each.heading,
    job: tendJobListed(each.job),
    chosen: at.kind === "chosen" && at.at === garden,
    from: at,
    above: { kind: "chosen", at: HOME },
    critical: null,
    passes: null,
    aboveValue: each.default,
    default: each.default,
    items: null,
  });
  return [
    row(SOUND, !own, from),
    row(PACE, "steady", { kind: "chosen", at: HOME }),
  ];
};

const plantedIn = (planted: ReadonlyMap<TendyId, boolean>): FakeClient =>
  fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered(soundIn(HOME, false)),
      "tendies.settings": ({ tendy }) =>
        answered(soundIn(tendy, planted.get(tendy) ?? false)),
      "tendy.options": NO_PICKS,
      "models.startsOn": NOT_SERVED,
    },
  });

const gardensRead = (client: FakeClient): readonly TendyId[] =>
  [
    ...new Set(
      client.calls
        .filter((call) => call.name === "tendies.settings")
        .map((call) => (call.input as { readonly tendy: TendyId }).tendy),
    ),
  ].sort();

const NO_PICKS = (): Frame => providerReply({ entries: [] });

const NOT_SERVED = (): Frame => answered({ kind: "unserved" });

const atHome = (
  declared: readonly Declared[],
  refuse: (choice: SettingChoice) => Frame | null,
): Daemon => daemon(declared, refuse, ALWAYS, NO_PICKS, NOT_SERVED);

type Machine = { readonly value: string; readonly label: string };

const dataOn = (here: string | null, machines: readonly Machine[]): Data =>
  settingsData(
    HOME,
    GARDENS,
    here,
    machines.flatMap((one) => (one.value === here ? [] : [one.value])),
  );

const LOCAL = [{ value: "local", label: "the machine you sit at" }];

const rowsShownOf = (garden: TendyId, home: TendyId): Promise<void> =>
  garden === home
    ? waitFor(() =>
        expect(document.querySelector("[data-setting]")).not.toBeNull(),
      )
    : everyRowOf(garden);

const drawnIn = async (
  data: Data,
  client: Client,
  first: OpensAt,
  updates: UpdatesPort | null,
  onShown: (shown: OpensAt) => void,
) => {
  const appearance = await keptAppearance(
    fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false),
  );
  opened.garden = openedFor(first);
  return act(async () =>
    drawnSettings(data, {
      call: client.call,
      opensOn: first,
      appearance,
      updates,
      onShown,
    }),
  );
};

const pageIn = async (client: Client, data: Data) => {
  opened.garden = null;
  const edge = fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false);
  const appearance = await keptAppearance(edge);
  const drawn = await act(async () =>
    drawnSettings(data, {
      call: client.call,
      opensOn: AT_THE_TOP,
      appearance,
      updates: null,
      onShown: () => {},
    }),
  );
  return { view: drawn.view, edge };
};

const page = (client: Client) => pageIn(client, dataOn("local", LOCAL));

const homeOn = (machine: string, data: Data): Data => ({
  ...data,
  tendies: data.tendies.map((one) =>
    one.id === HOME ? { ...one, machine } : one,
  ),
});

const pageOn = async (client: Client, machines: readonly Machine[]) =>
  (await drawnIn(dataOn("local", machines), client, AT_THE_TOP, null, () => {}))
    .view;

const press = (element: HTMLElement): Promise<void> =>
  act(async () => void fireEvent.click(element));

const section = (name: string): HTMLElement =>
  within(document.body).getByRole("region", { name });

const gardenId = (name: string): TendyId =>
  name === "Home" ? HOME : GARDENS.find((garden) => garden.name === name)!.id;

const openHome = async (client: Client) => {
  const shown = await page(client);
  await waitFor(() =>
    expect(document.querySelector("[data-setting]")).not.toBeNull(),
  );
  return shown;
};

const openGardenOn = async (
  client: Client,
  name: string,
  machines: readonly Machine[],
): Promise<void> => {
  cleanup();
  await drawnIn(
    dataOn("local", machines),
    client,
    gardenOpening(gardenId(name), HOME),
    null,
    () => {},
  );
  await rowsShownOf(gardenId(name), HOME);
};

const openGarden = (client: Client, name: string): Promise<void> =>
  openGardenOn(client, name, LOCAL);

const opened: { garden: TendyId | null } = { garden: null };

const row = (id: string): HTMLElement =>
  (
    (opened.garden === null ? null : gardenShown(opened.garden)) ?? document
  ).querySelector<HTMLElement>(`[data-setting="${id}"]`)!;

const rowAt = (garden: TendyId, id: string): HTMLElement =>
  gardenShown(garden)!.querySelector<HTMLElement>(`[data-setting="${id}"]`)!;

const markOf = (shown: HTMLElement): string =>
  shown.querySelector("[data-source-mark]")?.textContent ?? "";

const mark = (id: string): string => markOf(row(id));

const keptLine = (id: string): string | null =>
  within(row(id)).queryByText(/^Kept/)?.textContent ?? null;

const unmarked = (node: Node | null): string => {
  if (
    node === null ||
    (node instanceof HTMLElement && node.hasAttribute("data-source-mark"))
  )
    return "";
  return node.nodeType === Node.TEXT_NODE
    ? (node.textContent ?? "")
    : [...node.childNodes].map(unmarked).join("");
};

const PROGRAMS_DECLARED: Declared = {
  id: "programs",
  heading: "Tend",
  job: "gardens",
  label: "Programs",
  control: {
    kind: "programs",
    list: {
      kind: "list",
      titledBy: "name",
      shows: [],
      starts: {
        name: "",
        kind: "claude",
        machine: "local",
        path: "",
        on: true,
      },
      fields: [],
    },
  },
  default: [],
};

const NEVER = new Promise<never>(() => {});

const STILL_PORT: UpdatesPort = {
  state: () => NEVER,
  cancel: () => NEVER,
  install: () => NEVER,
  switchNow: () => NEVER,
  retry: () => NEVER,
  choose: () => NEVER,
  subscribe: () => NEVER,
  builds: () => NEVER,
  restart: () => NEVER,
};

const shownOn = async (
  first: OpensAt,
  client: Client,
  updates: UpdatesPort | null,
): Promise<FakeScroll> =>
  (await drawnIn(dataOn("local", LOCAL), client, first, updates, () => {}))
    .scroll;

const CHOICES =
  'button, [role="radio"], [role="switch"], input:not([type="hidden"]):not([aria-hidden="true"]), select, textarea';

const shortOnAPhone = (page: HTMLElement): readonly string[] =>
  [...page.querySelectorAll<HTMLElement>(CHOICES)]
    .filter(
      (one) =>
        !one.className
          .split(/\s+/)
          .some(
            (name) => name === "touch:min-h-11" || name === "touch:size-11",
          ),
    )
    .map((one) =>
      `${one.tagName.toLowerCase()} ${one.getAttribute("role") ?? ""} ${one.getAttribute("aria-label") ?? one.textContent ?? ""}`.trim(),
    );

const shownGardens = (): readonly TendyId[] =>
  [...document.querySelectorAll<HTMLElement>("[data-garden-settings]")].map(
    (one) => one.dataset["gardenSettings"] as TendyId,
  );

const JOB_NAMES = TEND_JOB_IDS.map((job) => SETTINGS_TOPICS[job]);

const JOB_TOPS: Readonly<Record<string, number>> = {
  models: 0,
  safety: 400,
  pullRequests: 600,
  gardens: 800,
  machines: 1600,
  look: 2800,
};

const revealedPlaces = (scroll: FakeScroll): readonly string[] =>
  scroll.revealed
    .splice(0)
    .map(
      ({ element }) =>
        element.dataset["settingsSection"] ??
        element.dataset["gardenSettings"] ??
        "",
    );

const headings = (): readonly string[] =>
  [...document.querySelectorAll("[data-settings-section] h2")].map(
    (one) => one.textContent ?? "",
  );

describe("the one page", () => {
  test("its jobs run in order, each named again on a press with a glyph down the side, no tab anywhere, and Updates sits under Appearance and shortcuts only with an update port", async () => {
    await shownOn(AT_THE_TOP, atHome([], ALWAYS).client, STILL_PORT);
    const rail = within(
      within(document.body).getByRole("navigation", {
        name: "Settings sections",
      }),
    ).getAllByRole("button");
    const withPort = [
      headings(),
      rail.map((one) => [one.textContent, one.querySelector("svg") !== null]),
      within(document.body).queryAllByRole("tab").length,
      section("Appearance and shortcuts").querySelector("[data-update-row]") !==
        null,
    ];
    cleanup();
    await shownOn(AT_THE_TOP, atHome([], ALWAYS).client, null);
    expect([
      withPort,
      headings(),
      document.querySelector("[data-update-row]"),
    ]).toEqual([
      [JOB_NAMES, JOB_NAMES.map((name) => [name, true]), 0, true],
      JOB_NAMES,
      null,
    ]);
  });

  test("the page opens scrolled to the job it is sent to, and a garden sent to opens on that garden's own settings under Garden settings", async () => {
    const opened: (readonly string[])[] = [];
    for (const first of [
      atJob("look"),
      atJob("machines"),
      atJob("gardens"),
      inGarden(BUILDER),
    ]) {
      const scroll = await shownOn(first, atHome([SOUND], ALWAYS).client, null);
      opened.push([...revealedPlaces(scroll), ...shownGardens()]);
      cleanup();
    }
    expect(opened).toEqual([
      ["look"],
      ["machines"],
      ["gardens"],
      [BUILDER, BUILDER],
    ]);
  });

  test("a press down the side scrolls to its job and says that job is shown; the garden the page opened for is said while Garden settings is shown", async () => {
    const said: OpensAt[] = [];
    const { scroll } = await drawnIn(
      dataOn("local", LOCAL),
      atHome([SOUND], ALWAYS).client,
      inGarden(INNER),
      null,
      (shown) => void said.push(shown),
    );
    const rail = within(
      within(document.body).getByRole("navigation", {
        name: "Settings sections",
      }),
    );
    revealed(scroll);
    await press(rail.getByRole("button", { name: "Machines" }));
    await press(rail.getByRole("button", { name: "Garden settings" }));
    await press(rail.getByRole("button", { name: "Appearance and shortcuts" }));
    expect([revealed(scroll), said.map(placed)]).toEqual([
      ["machines", "gardens", "look"],
      ["machines", INNER, "look"],
    ]);
  });

  test("opened at a section, the page keeps that section at the top while the sections above it fill in, until the person scrolls; a press down the side keeps its own section the same way", async () => {
    const scroll = await shownOn(
      atJob("machines"),
      atHome([SOUND], ALWAYS).client,
      null,
    );
    const page = document.querySelector<HTMLElement>("[data-settings]")!;
    const grown = (): readonly string[] => {
      act(() => scroll.resize());
      return revealed(scroll);
    };
    const opened = [revealed(scroll), grown(), grown()];
    fireEvent.wheel(page);
    const scrolledByHand = grown();
    await press(
      within(
        within(document.body).getByRole("navigation", {
          name: "Settings sections",
        }),
      ).getByRole("button", { name: "Appearance and shortcuts" }),
    );
    const pressed = [revealed(scroll), grown()];
    fireEvent.keyDown(page, { key: "PageDown" });
    expect([opened, scrolledByHand, pressed, grown()]).toEqual([
      [["machines"], ["machines"], ["machines"]],
      [],
      [["look"], ["look"]],
      [],
    ]);
  });

  test("a press down the side glides to its section, while opening at a section and holding it there as the page fills in jump", async () => {
    const scroll = await shownOn(
      atJob("machines"),
      atHome([SOUND], ALWAYS).client,
      null,
    );
    act(() => scroll.resize());
    await press(
      within(
        within(document.body).getByRole("navigation", {
          name: "Settings sections",
        }),
      ).getByRole("button", { name: "Appearance and shortcuts" }),
    );
    act(() => scroll.resize());
    expect(
      scroll.revealed.map(
        (one) => `${one.element.dataset["settingsSection"]} ${one.way}`,
      ),
    ).toEqual(["machines jump", "machines jump", "look glide", "look jump"]);
  });

  test("a press on the first section down the side glides back to the page's title, never to just under it", async () => {
    const scroll = await shownOn(
      atJob("machines"),
      atHome([SOUND], ALWAYS).client,
      null,
    );
    const rail = within(
      within(document.body).getByRole("navigation", {
        name: "Settings sections",
      }),
    );
    scroll.revealed.splice(0);
    await press(rail.getByRole("button", { name: "Appearance and shortcuts" }));
    await press(rail.getByRole("button", { name: "Programs and models" }));
    act(() => scroll.resize());
    expect(
      scroll.revealed.map(
        (one) =>
          `${one.element.dataset["settingsSection"] ?? one.element.querySelector("h1")?.textContent} ${one.way}`,
      ),
    ).toEqual(["look glide", "Settings glide", "Settings jump"]);
  });

  test("the press down the side for the section in view reads as where you are: the one opened at, the one pressed, then the one scrolled to by hand", async () => {
    const TOPS = JOB_TOPS;
    const { scroll } = await drawnIn(
      dataOn("local", LOCAL),
      atHome([SOUND], ALWAYS).client,
      atJob("safety"),
      null,
      () => {},
    );
    scroll.boxOf = (element) => ({
      x: 0,
      y: TOPS[element.getAttribute("data-settings-section") ?? ""] ?? 0,
      width: 0,
      height: 0,
    });
    scroll.foot = 2600;
    const rail = within(
      within(document.body).getByRole("navigation", {
        name: "Settings sections",
      }),
    );
    const current = (): readonly (string | null)[] =>
      rail
        .getAllByRole("button")
        .filter((one) => one.hasAttribute("aria-current"))
        .map((one) => `${one.textContent} ${one.getAttribute("aria-current")}`);
    const opened = current();
    await press(rail.getByRole("button", { name: "Machines" }));
    const pressed = current();
    const page = document.querySelector<HTMLElement>("[data-settings]")!;
    fireEvent.wheel(page);
    await act(async () => {
      scroll.top = 820;
      fireEvent.scroll(page);
    });
    expect([opened, pressed, current()]).toEqual([
      ["Safety and permissions location"],
      ["Machines location"],
      ["Garden settings location"],
    ]);
  });

  test("the row of sections fades the side that has more sections past its edge, and only while it has more, as a wide Board does", async () => {
    await drawnIn(
      dataOn("local", LOCAL),
      atHome([SOUND], ALWAYS).client,
      atJob("gardens"),
      null,
      () => {},
    );
    const row = within(
      within(document.body).getByRole("navigation", {
        name: "Settings sections",
      }),
    ).getByRole("list");
    const more = (): readonly boolean[] => [
      row.hasAttribute("data-more-before"),
      row.hasAttribute("data-more-after"),
    ];
    const scrolledTo = (left: number): readonly boolean[] => {
      for (const [name, value] of Object.entries({
        clientWidth: 330,
        scrollWidth: 763,
        scrollLeft: left,
      }))
        Object.defineProperty(row, name, {
          configurable: true,
          value,
          writable: true,
        });
      fireEvent.scroll(row);
      return more();
    };
    expect([
      row.className.split(" ").includes("shows-more-x"),
      scrolledTo(0),
      scrolledTo(200),
      scrolledTo(433),
    ]).toEqual([true, [false, true], [true, true], [true, false]]);
  });

  test("the row of sections brings the current section's press into view within itself, never the page: the one opened at, the one pressed, then the one scrolled to by hand", async () => {
    const TOPS = JOB_TOPS;
    const { scroll } = await drawnIn(
      dataOn("local", LOCAL),
      atHome([SOUND], ALWAYS).client,
      atJob("safety"),
      null,
      () => {},
    );
    scroll.boxOf = (element) => ({
      x: 0,
      y: TOPS[element.getAttribute("data-settings-section") ?? ""] ?? 0,
      width: 0,
      height: 0,
    });
    scroll.foot = 2600;
    const nav = within(document.body).getByRole("navigation", {
      name: "Settings sections",
    });
    const row = within(nav).getByRole("list");
    await press(within(nav).getByRole("button", { name: "Machines" }));
    const page = document.querySelector<HTMLElement>("[data-settings]")!;
    fireEvent.wheel(page);
    await act(async () => {
      scroll.top = 820;
      fireEvent.scroll(page);
    });
    expect(
      scroll.revealedAcross.map((one) => [
        one.element.textContent,
        one.row === row,
      ]),
    ).toEqual([
      ["Safety and permissions", true],
      ["Machines", true],
      ["Garden settings", true],
    ]);
  });

  test("an expanded setting crossing the top edge stays in place as its controls open and close", async () => {
    const { scroll } = await drawnIn(
      dataOn("local", LOCAL),
      atHome([SOUND], ALWAYS).client,
      AT_THE_TOP,
      null,
      () => {},
    );
    const page = document.querySelector<HTMLElement>("[data-settings]")!;
    const edited = await waitFor(() => {
      const sound = page.querySelector('[data-setting="agents.sound"]');
      expect(sound).toBeTruthy();
      return sound!;
    });
    const below = page.querySelector('[data-settings-section="machines"]')!;
    expect(below).toBeTruthy();
    const layout = { height: 140, above: 0 };
    scroll.placeOf = () => ({ width: 300, height: 20 });
    scroll.boxOf = (el) => ({
      x: 0,
      width: 300,
      y:
        el === edited
          ? 500 + layout.above
          : el === below
            ? 600 + layout.height + layout.above
            : 0,
      height: el === edited ? layout.height : 30,
    });
    scroll.top = 590;
    scroll.foot = 1800;
    fireEvent.wheel(page);
    fireEvent.scroll(page);
    for (const height of [420, 452, 420, 140]) {
      layout.height = height;
      act(() => scroll.resize());
    }
    expect(scroll.moved.filter((y) => y !== 590)).toEqual([]);
    layout.above = 35;
    act(() => scroll.resize());
    expect(scroll.moved.at(-1)).toBe(625);
  });

  test("gliding across several sections reports only the destination and reuses the same program catalog", async () => {
    const { client } = atHome([PROGRAMS_DECLARED, SOUND], ALWAYS);
    const said: OpensAt[] = [];
    const { scroll } = await drawnIn(
      dataOn("local", LOCAL),
      client,
      AT_THE_TOP,
      null,
      (one) => said.push(one),
    );
    const page = document.querySelector<HTMLElement>("[data-settings]")!;
    const rail = within(page.querySelector("nav")!);
    const reads = () =>
      client.calls.filter((c) => c.name === "tendy.options").length;
    await waitFor(() => expect(reads()).toBeGreaterThan(0));
    const before = reads();
    scroll.boxOf = (el) => ({
      x: 0,
      y: JOB_TOPS[el.getAttribute("data-settings-section") ?? ""] ?? 0,
      width: 50,
      height: 50,
    });
    scroll.foot = 2600;
    await press(rail.getByRole("button", { name: "Appearance and shortcuts" }));
    for (const top of [410, 900, 1750, 2600]) {
      await act(async () => {
        scroll.top = top;
        fireEvent.scroll(page);
      });
    }
    expect([said.map(placed), reads()]).toEqual([["look"], before]);
  });

  test("scrolled by hand, the row at the top of the view stays put while rows above it fill in, and at the very top the page stays at its top", async () => {
    const { scroll } = await drawnIn(
      dataOn("local", LOCAL),
      atHome([SOUND], ALWAYS).client,
      AT_THE_TOP,
      null,
      () => {},
    );
    await waitFor(() =>
      expect(
        document.querySelector('[data-setting="agents.sound"]'),
      ).not.toBeNull(),
    );
    const page = document.querySelector<HTMLElement>("[data-settings]")!;
    const above = { grown: 0 };
    scroll.placeOf = () => ({ width: 100, height: 20 });
    scroll.boxOf = (element) => ({
      x: 0,
      y:
        (element.dataset["setting"] === "agents.sound" ? 1000 : 0) +
        above.grown,
      width: 100,
      height: 20,
    });
    above.grown = 40;
    act(() => scroll.resize());
    const atTheTop = [...scroll.moved];
    await act(async () => {
      scroll.top = 900;
      fireEvent.scroll(page);
    });
    fireEvent.wheel(page);
    above.grown = 190;
    act(() => scroll.resize());
    expect([atTheTop, scroll.moved]).toEqual([[], [1050]]);
  });

  test("scrolled by hand, it says the section whose heading has reached the top of the page, and the last section once the page is at its end", async () => {
    const said: OpensAt[] = [];
    const TOPS = JOB_TOPS;
    const { scroll } = await drawnIn(
      dataOn("local", LOCAL),
      atHome([SOUND], ALWAYS).client,
      AT_THE_TOP,
      null,
      (shown) => void said.push(shown),
    );
    scroll.boxOf = (element) => ({
      x: 0,
      y: TOPS[element.getAttribute("data-settings-section") ?? ""] ?? 0,
      width: 0,
      height: 0,
    });
    scroll.foot = 2600;
    const scrolledTo = (top: number): Promise<void> =>
      act(async () => {
        scroll.top = top;
        fireEvent.scroll(
          document.querySelector("[data-settings]") as HTMLElement,
        );
      });
    await scrolledTo(1500);
    await scrolledTo(1580);
    await scrolledTo(1590);
    await scrolledTo(100);
    await scrolledTo(2600);
    expect(said.map(placed)).toEqual(["gardens", "machines", "models", "look"]);
  });

  test("Garden settings holds Home's settings of its job, its programs, models and when a rested Tendy's program stops among them, and below them the garden it opened for, with its own", async () => {
    const home = atHome([SOUND, RELEASE, PROGRAMS_DECLARED], ALWAYS);
    await openGarden(home.client, "builder 1");
    const ids = (garden: TendyId): readonly string[] =>
      [
        ...document.querySelectorAll<HTMLElement>(
          '[data-settings-section="gardens"] [data-setting]',
        ),
      ]
        .filter(
          (one) =>
            (one.closest<HTMLElement>("[data-garden-settings]")?.dataset[
              "gardenSettings"
            ] ?? HOME) === garden,
        )
        .map((one) => one.getAttribute("data-setting") ?? "");
    await waitFor(() => expect(ids(HOME)).toContain("agents.sound"));
    await waitFor(() => expect(ids(BUILDER)).toContain("programs"));
    expect(home.gardenLists()).toEqual([BUILDER, INNER]);
    expect([ids(HOME), ids(BUILDER)]).toEqual([
      ["models.release", "programs", "agents.sound"],
      ["models.release", "programs", "agents.sound"],
    ]);
  });

  test("Garden settings shows the garden it opened for, each garden read once, and draws no menu of gardens", async () => {
    const home = atHome([SOUND], ALWAYS);
    await openGarden(home.client, "fixer 2");
    const gardens = section("Garden settings");
    expect([
      shownGardens(),
      home.gardenLists(),
      within(gardens).queryByRole("button", { name: "Garden" }),
      gardens.querySelector('[aria-haspopup="menu"]'),
      within(gardens).getByRole("heading", { name: "fixer 2" }).tagName,
    ]).toEqual([[INNER], [INNER, BUILDER], null, null, "H3"]);
  });

  test("Garden settings lists, below Home's rows, every garden that sets something itself with only what it sets, in garden order, and a garden that sets nothing has no block", async () => {
    const client = plantedIn(new Map([[INNER, true]]));
    await shownOn(AT_THE_TOP, client, null);
    await waitFor(() => expect(gardensRead(client)).toEqual([BUILDER, INNER]));
    await waitFor(() => expect(shownGardens()).toEqual([INNER]));
    const inner = gardenShown(INNER)!;
    expect([
      [...inner.querySelectorAll("[data-setting]")].map((one) =>
        one.getAttribute("data-setting"),
      ),
      inner.querySelector("[data-heading-note]")?.textContent,
      [...inner.querySelectorAll("[data-source-mark]")].map((one) => [
        one.textContent,
        one.getAttribute("data-tone"),
      ]),
    ]).toEqual([["agents.sound"], "1 more as Home", [["set here", "accent"]]]);
  });

  test("Garden settings keeps a Backyard no list offers: for what it sets, and when it is the garden opened", async () => {
    const YARD = TendyId.spelled("t-yard");
    const data: Data = {
      ...settingsData(
        HOME,
        [
          { id: YARD, name: "Backyard", parent: HOME, machine: "local" },
          { id: BUILDER, name: "builder 1", parent: HOME, machine: "devbox" },
        ],
        "devbox",
        ["local"],
      ),
      backyards: [{ machine: "local", garden: YARD }],
    };
    const drawnFor = async (
      set: boolean,
      first: OpensAt,
    ): Promise<readonly TendyId[]> => {
      cleanup();
      const client = plantedIn(new Map([[YARD, set]]));
      await drawnIn(data, client, first, null, () => {});
      return shownGardens();
    };
    expect([
      await drawnFor(true, AT_THE_TOP),
      await drawnFor(false, AT_THE_TOP),
      await drawnFor(false, gardenOpening(YARD, HOME)),
    ]).toEqual([[YARD], [], [YARD]]);
  });

  test("a garden listed for what it sets keeps its block and row once its last own value is cleared on the page", async () => {
    const shown = await connected([SOUND], 2);
    await shown.set(SOUND.id, false, shown.inner);
    await shown.open();
    const sound = await waitFor(() =>
      within(gardenShown(shown.inner)!).getByRole("switch", { name: "Sound" }),
    );
    await press(sound);
    await waitFor(async () =>
      expect((await shown.read(SOUND.id, shown.inner)).chosen).toBe(false),
    );
    expect([
      shownGardens(),
      [...gardenShown(shown.inner)!.querySelectorAll("[data-setting]")].map(
        (one) => one.getAttribute("data-setting"),
      ),
    ]).toEqual([[shown.inner], ["agents.sound"]]);
  });

  test("opened for a garden, Garden settings shows that garden below Home's rows, even when it sets nothing itself, then every other garden that sets something and the secrets", async () => {
    const client = plantedIn(new Map([[INNER, true]]));
    await drawnIn(
      dataOn("local", LOCAL),
      client,
      inGarden(BUILDER),
      null,
      () => {},
    );
    await waitFor(() => expect(shownGardens()).toEqual([BUILDER, INNER]));
    expect(
      within(section("Garden settings"))
        .getAllByRole("heading", { level: 3 })
        .map((one) => one.textContent),
    ).toEqual(["builder 1", "fixer 2", "Secrets"]);
  });

  test("a word only a garden other than Home sets says nothing matches only once that garden's settings have answered", async () => {
    const TEMPO: Declared = {
      id: "agents.tempo",
      heading: "Agents",
      job: "gardens",
      label: "Tempo",
      control: { kind: "toggle" },
      default: false,
    };
    const tempo: ListedSetting = {
      setting: {
        id: SettingId.spelled(TEMPO.id),
        path: [],
        label: TEMPO.label,
        control: TEMPO.control,
        value: true,
      },
      heading: TEMPO.heading,
      job: tendJobListed("gardens"),
      chosen: true,
      from: { kind: "chosen", at: INNER },
      above: { kind: "chosen", at: HOME },
      critical: null,
      passes: null,
      aboveValue: false,
      default: false,
      items: null,
    };
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered(soundIn(HOME, false)),
        "tendies.settings": ({ tendy }) =>
          answered(
            tendy === INNER
              ? [...soundIn(INNER, true), tempo]
              : soundIn(tendy, false),
          ),
        "tendy.options": NO_PICKS,
        "models.startsOn": NOT_SERVED,
      },
    });
    const arrived = Promise.withResolvers<void>();
    const held: Client = {
      ...client,
      call: async (name, input) => {
        if (
          name === "tendies.settings" &&
          (input as { readonly tendy: TendyId }).tendy === INNER
        )
          await arrived.promise;
        return client.call(name, input);
      },
    };
    await shownOn(AT_THE_TOP, held, null);
    await waitFor(() => expect(row(SOUND.id)).not.toBeNull());
    const status = (): string | null =>
      document.querySelector("[data-nothing-found]")?.textContent ?? null;
    await act(
      async () =>
        void fireEvent.change(
          within(document.body).getByRole("searchbox", {
            name: "Search settings",
          }),
          { target: { value: "tempo" } },
        ),
    );
    const reading = status();
    await act(async () => arrived.resolve());
    await waitFor(() =>
      expect([
        reading,
        status(),
        [...document.querySelectorAll("[data-setting]")].map((one) =>
          one.getAttribute("data-setting"),
        ),
      ]).toEqual([null, null, ["agents.tempo"]]),
    );
  });

  test("nothing on the page says internal, and no caption says who it is for", async () => {
    await page(atHome([], ALWAYS).client);
    expect(document.body.textContent).not.toMatch(/internal|For the whole app/);
  });

  test("nothing is said twice: no group heading repeats its section, no row says the same words twice, and no row at its default marks where it comes from", async () => {
    await shownOn(
      AT_THE_TOP,
      atHome([SOUND, RELEASE, PROGRAMS_DECLARED, REPOSITORY, DECISIONS], ALWAYS)
        .client,
      STILL_PORT,
    );
    await waitFor(() => expect(row("agents.sound")).not.toBeNull());
    const leaves = (row: Element): readonly string[] =>
      [...row.querySelectorAll("*")]
        .filter(
          (one) =>
            one.children.length === 0 && (one.textContent ?? "").trim() !== "",
        )
        .map((one) => one.textContent!.trim());
    const twice: string[] = [];
    for (const shown of document.querySelectorAll<HTMLElement>(
      "[data-settings-section]",
    )) {
      const name = shown.querySelector("h2")?.textContent ?? "";
      const headings = [...shown.querySelectorAll("h3")].map(
        (one) => one.textContent ?? "",
      );
      const rows = [
        ...shown.querySelectorAll(
          "[data-settings-card] > div > :not(details), [data-settings-card] details [data-key-row]",
        ),
      ];
      twice.push(
        ...headings
          .filter((heading) => heading === name)
          .map((heading) => `${name}: heading ${heading}`),
      );
      twice.push(
        ...rows.flatMap((row) =>
          leaves(row)
            .filter((words, at, all) => all.indexOf(words) !== at)
            .map((words) => `${name}: ${words}`),
        ),
      );
    }
    expect([
      twice,
      row("agents.sound").querySelector("[data-source-mark]"),
    ]).toEqual([[], null]);
  });
});

describe("the Phone section", () => {
  test("before this machine is known and with nothing linked, it says when the phone appears", async () => {
    await drawnIn(
      dataOn(null, []),
      atHome([], ALWAYS).client,
      AT_THE_TOP,
      null,
      () => {},
    );
    expect(
      [...section("Phone").children].slice(1).map((one) => one.textContent),
    ).toEqual(["The phone appears when this machine answers."]);
  });
});

describe("appearance", () => {
  test("Light, Dark and System, with the kept choice checked, and a choice paints and is kept", async () => {
    const { view, edge } = await page(atHome([], ALWAYS).client);
    const group = view.getByRole("radiogroup", { name: "Appearance" });
    expect(
      within(group)
        .getAllByRole("radio")
        .map((radio) => radio.textContent),
    ).toEqual(["Light", "Dark", "System"]);
    expect(
      view.getByRole("radio", { name: "System" }).getAttribute("aria-checked"),
    ).toBe("true");
    await press(view.getByRole("radio", { name: "Dark" }));
    expect(
      view.getByRole("radio", { name: "Dark" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(edge.painted().at(-1)).toBe("dark");
    expect(edge.stored()).toBe("dark");
  });
});

describe("Home's settings, as they are declared", () => {
  test("one row per setting, grouped under the words of who declares it, never an id, each saying chosen or default", async () => {
    const { client } = atHome([SAFETY, REPOSITORY, SOUND, PACE], ALWAYS);
    await openHome(client);
    const groups = [...document.querySelectorAll("[data-setting-group]")].map(
      (group) => [
        group.getAttribute("aria-label"),
        [...group.querySelectorAll("[data-setting]")].map((one) =>
          one.getAttribute("data-setting"),
        ),
      ],
    );
    expect(groups).toEqual([
      ["Tend", ["gate.safety"]],
      ["Builder", ["builder.mirror"]],
      ["Agents", ["agents.sound", "agents.pace"]],
    ]);
    expect(
      [
        ...section("Garden settings").querySelectorAll(
          "h3, [data-card-divider]",
        ),
      ].map((one) => one.textContent),
    ).toEqual(["Builder", "Agents", "Secrets"]);
    expect(
      within(row("gate.safety")).getByText("Safety in Home"),
    ).toBeDefined();
    expect(mark("gate.safety")).toBe("");
  });

  test("groups each toolkit separately so adjacent settings have distinct cards and names", async () => {
    await openHome(atHome([SAFETY, FOLDER, REPOSITORY, SOUND], ALWAYS).client);
    const cardOf = (id: string) => row(id).closest("[data-settings-card]");
    expect(cardOf(FOLDER.id)).toBe(cardOf(REPOSITORY.id));
    expect(cardOf(FOLDER.id)).not.toBe(cardOf(SAFETY.id));
    expect(cardOf(FOLDER.id)).not.toBe(cardOf(SOUND.id));
    expect(
      within(section("Garden settings")).getByRole("heading", {
        name: "Builder",
        level: 4,
      }),
    ).toBeDefined();
  });

  test("a select shows the words it declares for each option, never the value it keeps", async () => {
    await openHome(atHome([SAFETY], ALWAYS).client);
    const choices = within(row("gate.safety"))
      .getAllByRole("radio")
      .map((radio) => radio.textContent);
    expect(choices).toEqual(["Reviews each call", "Lets every call through"]);
  });

  test("the list is read once when the page opens, and nothing polls", async () => {
    const home = atHome([SOUND], ALWAYS);
    await openHome(home.client);
    await act(async () => {});
    expect(home.lists()).toBe(1);
  });

  test("a list the daemon refuses says why", async () => {
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () =>
          failed(
            401,
            "unauthorized",
            "the app's credential is not this daemon's",
          ),
      },
    });
    await page(client);
    await waitFor(() =>
      expect(
        within(document.body).getAllByText(
          "the app's credential is not this daemon's",
        ).length,
      ).toBe(1),
    );
  });
});

const RULE_FIELDS: readonly ItemField[] = [
  {
    path: ["kind"],
    label: "Calls",
    control: { kind: "text", trims: false },
    when: null,
  },
  {
    path: ["tier"],
    label: "Then",
    control: { kind: "text", trims: false },
    when: null,
  },
  {
    path: ["pattern"],
    label: "Pattern",
    control: { kind: "text", trims: false },
    when: null,
  },
];
const RULES: Declared = {
  id: "safety-rules.rules",
  heading: "Safety rules",
  job: "safety",
  label: "The rules Safety judges every call by",
  control: {
    kind: "list",
    titledBy: "pattern",
    shows: [],
    starts: { kind: "command", tier: "allow", pattern: "" },
    fields: RULE_FIELDS,
  },
  default: [],
};
const REVIEWER_DECLARED: Declared = {
  id: "gate.reviewer",
  heading: "Tend",
  job: "safety",
  label: "Safety reviewer",
  control: { kind: "json" },
  default: null,
};
const OFFER = {
  id: "fern-large",
  name: "Fern Large",
  efforts: [],
  defaultEffort: null,
  preferred: false,
  route: null,
  price: null,
  context: null,
  output: null,
  reasoning: null,
  images: null,
};
const ENTRIES = [
  {
    name: "pi",
    kind: "pi",
    shown: "Pi",
    on: true,
    models: {
      listed: { models: [OFFER], at: "2026-11-11T11:00:00.000Z" },
      failed: null,
    },
    accounts: [],
  },
];
const NONE_STARTS =
  "Safety is off for Home because no reviewer is chosen, so every call runs unchecked.";
const servedWhen =
  (_served: boolean) =>
  (_asked: unknown): Frame =>
    providerReply({ entries: ENTRIES });

const SAFETY_IDS = [SAFETY.id, RULES.id, DECISIONS.id];

const settingsIn = (kind: string): readonly string[] =>
  [
    ...document.querySelectorAll(
      `[data-settings-section="${kind}"] [data-setting]`,
    ),
  ].map((one) => one.getAttribute("data-setting") ?? "");

const sectionHidden = (kind: string): boolean =>
  document.querySelector<HTMLElement>(`[data-settings-section="${kind}"]`)!
    .hidden === true;

describe("the Safety section", () => {
  const unreviewed = () =>
    daemon(
      [SAFETY, RULES, DECISIONS, SOUND, REVIEWER_DECLARED],
      ALWAYS,
      ALWAYS,
      servedWhen(false),
      NOT_SERVED,
    );

  test("comes second down the side, leads with Safety being off while no reviewer is chosen, then holds Home's Safety, its rules and its decisions once each, which Garden settings does not hold", async () => {
    await page(unreviewed().client);
    await waitFor(() => expect(settingsIn("safety")).toEqual(SAFETY_IDS));
    const safety = section("Safety and permissions");
    await within(safety).findAllByText(NONE_STARTS);
    const rail = within(
      within(document.body).getByRole("navigation", {
        name: "Settings sections",
      }),
    )
      .getAllByRole("button")
      .map((one) => one.textContent);
    expect([
      rail.indexOf("Safety and permissions") === 1,
      safety.textContent?.startsWith(`Safety and permissions${NONE_STARTS}`),
      within(safety).getAllByText(NONE_STARTS).length,
      settingsIn("gardens").filter((id) => SAFETY_IDS.includes(id)),
      within(safety)
        .getAllByRole("heading", { level: 3 })
        .map((one) => one.textContent),
      within(section("Garden settings"))
        .queryAllByRole("heading", { level: 3 })
        .map((one) => one.textContent),
    ]).toEqual([true, true, 1, [], ["Reviewed now"], ["Secrets"]]);
  });

  test("searching safety finds Home's Safety, its rules and its decisions in the Safety section, and hides Garden settings", async () => {
    await page(unreviewed().client);
    await waitFor(() => expect(settingsIn("safety")).toEqual(SAFETY_IDS));
    await act(
      async () =>
        void fireEvent.change(
          within(document.body).getByRole("searchbox", {
            name: "Search settings",
          }),
          { target: { value: "safety" } },
        ),
    );
    await waitFor(() => expect(sectionHidden("gardens")).toBe(true));
    expect([
      settingsIn("safety"),
      sectionHidden("safety"),
      document.querySelector("[data-nothing-found]"),
    ]).toEqual([SAFETY_IDS, false, null]);
  });
});

describe("Safety that reviews each call where no reviewer is chosen", () => {
  test("leads the Safety section saying Safety is off and every call runs unchecked, with the picker of what the reviewer runs on", async () => {
    const shown = daemon(
      [SAFETY, REVIEWER_DECLARED],
      ALWAYS,
      ALWAYS,
      servedWhen(false),
      NOT_SERVED,
    );
    await openHome(shown.client);
    expect(
      (await within(section("Safety and permissions")).findByText(NONE_STARTS))
        .tagName,
    ).toBe("P");
    expect(
      within(section("Safety and permissions"))
        .getByRole("button", { name: "Choose what the reviewer runs on" })
        .querySelector("svg"),
    ).not.toBeNull();
  });

  test("a pick saves one provider’s program default for Home’s reviewer, and once a reviewer can start the words leave", async () => {
    const shown = await connected([]);
    await shown.set(REVIEWER_DECLARED.id, null);
    await shown.open();
    await press(
      await within(section("Safety and permissions")).findByRole("button", {
        name: "Choose what the reviewer runs on",
      }),
    );
    const picker = await within(document.body).findByRole("dialog", {
      name: "What the reviewer runs on",
    });
    await press(within(picker).getByRole("button", { name: /Provider/ }));
    await press(within(picker).getByRole("button", { name: /Claude Code/ }));
    await waitFor(() =>
      expect(
        within(section("Safety and permissions")).queryByText(NONE_STARTS),
      ).toBeNull(),
    );
    expect(
      (await shown.read(REVIEWER_DECLARED.id)).setting.value,
    ).toMatchObject({
      routes: [
        {
          provider: expect.any(String),
          model: null,
          family: false,
          nearest: false,
          effort: null,
        },
      ],
    });
  });

  test("a pick the daemon refuses says why at the pick, in the reviewer field", async () => {
    const shown = daemon(
      [SAFETY, REVIEWER_DECLARED],
      (choice) =>
        choice.id === "gate.reviewer"
          ? refusedWrite("the map names an account Home does not hold")
          : null,
      ALWAYS,
      servedWhen(false),
      NOT_SERVED,
    );
    await openHome(shown.client);
    await press(
      await within(section("Safety and permissions")).findByRole("button", {
        name: "Choose what the reviewer runs on",
      }),
    );
    const picker = await within(document.body).findByRole("dialog", {
      name: "What the reviewer runs on",
    });
    await press(within(picker).getByRole("button", { name: /Fern Large/ }));
    const refused = await waitFor(() =>
      within(section("Safety and permissions")).getByRole("alert"),
    );
    expect([
      refused.textContent?.includes(
        "the map names an account Home does not hold",
      ),
      refused.closest("[data-reviewer-missing]") !== null,
      document.querySelector('[data-setting="gate.reviewer"]') !== null,
    ]).toEqual([true, true, false]);
  });

  test("a garden under one on a linked machine says that a call that needs a review is refused, with the same picker", async () => {
    const { client } = daemon(
      [SAFETY, REVIEWER_DECLARED],
      ALWAYS,
      ALWAYS,
      servedWhen(false),
      NOT_SERVED,
    );
    const under: Client = {
      ...client,
      call: async (name, input) => {
        const read = await client.call(name, input);
        return name === "tendies.settings" && Array.isArray(read)
          ? (read.map((one) => ({ ...one, passes: HOME })) as typeof read)
          : read;
      },
    };
    await openGarden(under, "fixer 2");
    const said = await waitFor(() => {
      const shown = gardenShown(INNER)!.querySelector(
        "[data-reviewer-missing]",
      );
      expect(shown).not.toBeNull();
      return shown as HTMLElement;
    });
    expect(said.textContent).toContain(
      "No reviewer is chosen for fixer 2, so every call that needs a review is refused.",
    );
    expect(
      within(said).getByRole("button", {
        name: "Choose what the reviewer runs on",
      }),
    ).not.toBeNull();
  });

  test("says nothing more where a reviewer can start, or where Safety lets every call through", async () => {
    await openHome(
      daemon(
        [
          SAFETY,
          {
            ...REVIEWER_DECLARED,
            default: { model: "gpt-5.4", effort: null, lock: null },
          },
        ],
        ALWAYS,
        ALWAYS,
        servedWhen(true),
        NOT_SERVED,
      ).client,
    );
    await act(async () => {});
    expect(
      within(section("Safety and permissions")).queryByText(NONE_STARTS),
    ).toBeNull();
    cleanup();
    const letting = daemon(
      [{ ...SAFETY, default: "yolo" }, REVIEWER_DECLARED],
      ALWAYS,
      ALWAYS,
      servedWhen(false),
      NOT_SERVED,
    );
    await openHome(letting.client);
    await act(async () => {});
    expect([
      within(section("Safety and permissions")).queryByText(NONE_STARTS),
      within(section("Safety and permissions")).queryByRole("button", {
        name: "Choose what the reviewer runs on",
      }),
    ]).toEqual([null, null]);
  });
});

describe("Safety, said for each machine in reach", () => {
  const MACHINES = [
    { value: "local", label: "the machine you sit at" },
    { value: "devbox", label: "devbox" },
    { value: "oakbank", label: "oakbank" },
    { value: "birchwood", label: "birchwood" },
    { value: "elmwood", label: "elmwood" },
  ];
  const UNFIT =
    "The program rowan-code cannot run a Tendy whose role holds none of its program's own tools.";
  const STARTS: Readonly<Record<string, Frame>> = {
    local: answered({ kind: "runs", program: "pi" }),
    devbox: answered({
      kind: "refused",
      why: "The locked provider is unavailable.",
    }),
    oakbank: failed(503, "unreachable", "oakbank is not linked right now"),
    birchwood: answered({ kind: "refused", why: UNFIT }),
    elmwood: failed(
      400,
      "invalid",
      "The garden asked about is not one elmwood keeps, so it cannot say what the reviewer starts on for it.",
    ),
  };
  const shown = () =>
    daemon(
      [
        SAFETY,
        {
          ...SAFETY,
          id: "gate.reviewer",
          label: "Safety reviewer",
          control: { kind: "json" },
          default: { model: null, effort: null, lock: null },
        },
      ],
      ALWAYS,
      ALWAYS,
      () => providerReply({ entries: [connectedProgram] }),
      (asked) => STARTS[asked.machine]!,
    );
  const lines = (shown: HTMLElement): readonly string[] =>
    [...shown.querySelectorAll("[data-reviewer-on]")].map(
      (one) => one.textContent ?? "",
    );
  const openSafetyOn = async (client: Client): Promise<void> => {
    await drawnIn(
      dataOn("local", MACHINES),
      client,
      atJob("safety"),
      null,
      () => {},
    );
    await waitFor(() => expect(row("gate.safety")).not.toBeNull());
  };
  const SAID = [
    "On this machine the reviewer runs on pi.",
    "The reviewer cannot start on devbox. The locked provider is unavailable.",
    "What the reviewer runs on oakbank is not known: oakbank cannot be heard.",
    `The reviewer cannot start on birchwood. ${UNFIT}`,
    "elmwood refused to say what the reviewer runs on there: The garden asked about is not one elmwood keeps, so it cannot say what the reviewer starts on for it.",
  ];

  test("one line for each machine: what the reviewer runs on there, that Safety is off there and what to do, that the machine cannot be heard, why the reviewer cannot start there, or a refusal in its own words", async () => {
    const daemon = shown();
    await openSafetyOn(daemon.client);
    await waitFor(() => expect(lines(row("gate.safety"))).toEqual(SAID));
    expect(
      [...row("gate.safety").querySelectorAll("[data-reviewer-on]")].map(
        (one) => one.tagName,
      ),
    ).toEqual(["P", "P", "P", "P", "P"]);
  });

  test("a garden says the same for each machine, read for that garden", async () => {
    const daemon = shown();
    await openGardenOn(daemon.client, "builder 1", MACHINES);
    await waitFor(() =>
      expect(lines(rowAt(BUILDER, "gate.safety"))).toEqual(SAID),
    );
  });

  test("says nothing per machine where Safety lets every call through", async () => {
    const made = daemon(
      [{ ...SAFETY, default: "yolo" }],
      ALWAYS,
      ALWAYS,
      NO_PICKS,
      NOT_SERVED,
    );
    await openSafetyOn(made.client);
    await act(async () => {});
    expect(lines(row("gate.safety"))).toEqual([]);
  });

  test("names the garden shown Safety belongs to and any garden below Home that differs, with no explanation line", async () => {
    const moss = TendyId.spelled("t-moss");
    const fern = TendyId.spelled("t-fern");
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([listedOn(SAFETY, "yolo", false)]),
        "settings.listHere": () => answered([listedOn(SAFETY, "yolo", false)]),
        "tendies.settings": ({ tendy }) =>
          answered([
            {
              ...listedOn(
                SAFETY,
                tendy === moss ? "reviewing" : "yolo",
                tendy === moss,
              ),
              from:
                tendy === moss
                  ? { kind: "chosen", at: moss }
                  : { kind: "chosen", at: HOME },
            },
          ]),
      },
    });
    const base = dataOn("local", LOCAL);
    const builder = base.tendies.find((one) => one.id === BUILDER)!;
    await drawnIn(
      {
        ...base,
        tendies: [
          ...base.tendies,
          { ...builder, id: moss, name: "Moss", parent: HOME },
          { ...builder, id: fern, name: "Fern", parent: HOME },
        ],
      },
      client,
      atJob("safety"),
      null,
      () => {},
    );
    await waitFor(() => expect(row("gate.safety")).not.toBeNull());
    expect(
      within(row("gate.safety")).getByText("Safety in Home"),
    ).toBeDefined();
    await waitFor(() =>
      expect(
        document.querySelector(`[data-safety-differs="${moss}"]`)?.textContent,
      ).toBe("Moss: Reviews each call"),
    );
    expect(
      document
        .querySelector(`[data-safety-differs="${moss}"]`)
        ?.className.includes("row-inset"),
    ).toBe(false);
    expect(
      document.querySelector(`[data-safety-differs="${fern}"]`),
    ).toBeNull();
  });

  test("compares a remote garden against its hosting machine's Safety default even when it matches Home", async () => {
    const moss = TendyId.spelled("t-moss");
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([listedOn(SAFETY, "yolo", false)]),
        "settings.listHere": () => answered([listedOn(SAFETY, "yolo", false)]),
        "settings.listOn": () =>
          answered([listedOn(SAFETY, "reviewing", false)]),
        "tendies.settings": ({ tendy }) =>
          answered([
            {
              ...listedOn(SAFETY, "yolo", tendy === moss),
              from:
                tendy === moss
                  ? { kind: "chosen", at: moss }
                  : { kind: "chosen", at: HOME },
              aboveValue: "yolo",
            },
          ]),
      },
    });
    const base = dataOn("local", [
      ...LOCAL,
      { value: "devbox", label: "devbox" },
    ]);
    const builder = base.tendies.find((one) => one.id === BUILDER)!;
    await drawnIn(
      {
        ...base,
        tendies: [
          ...base.tendies,
          {
            ...builder,
            id: moss,
            name: "Moss",
            parent: HOME,
            machine: "devbox",
          },
        ],
      },
      client,
      atJob("safety"),
      null,
      () => {},
    );
    await waitFor(() =>
      expect(
        document.querySelector(`[data-safety-differs="${moss}"]`)?.textContent,
      ).toBe("Moss: Lets every call through"),
    );
    expect(
      document
        .querySelector(`[data-safety-differs="${moss}"]`)
        ?.className.includes("row-inset"),
    ).toBe(true);
  });

  test("partitions differing gardens by here machine when connected to a non-dialing daemon", async () => {
    const moss = TendyId.spelled("t-moss");
    const fern = TendyId.spelled("t-fern");
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([listedOn(SAFETY, "yolo", false)]),
        "settings.listHere": () =>
          answered([listedOn(SAFETY, "reviewing", false)]),
        "settings.listOn": () => answered([listedOn(SAFETY, "yolo", false)]),
        "tendies.settings": ({ tendy }) =>
          answered([
            {
              ...listedOn(
                SAFETY,
                tendy === fern ? "reviewing" : "yolo",
                tendy === moss || tendy === fern,
              ),
              from:
                tendy === moss
                  ? { kind: "chosen", at: moss }
                  : tendy === fern
                    ? { kind: "chosen", at: fern }
                    : { kind: "chosen", at: HOME },
              aboveValue: "yolo",
            },
          ]),
      },
    });
    const base = dataOn("devbox", [
      { value: "devbox", label: "this machine" },
      ...LOCAL,
    ]);
    const builder = base.tendies.find((one) => one.id === BUILDER)!;
    await drawnIn(
      {
        ...base,
        tendies: [
          ...base.tendies,
          {
            ...builder,
            id: moss,
            name: "Moss",
            parent: HOME,
            machine: "devbox",
          },
          {
            ...builder,
            id: fern,
            name: "Fern",
            parent: HOME,
            machine: "local",
          },
        ],
      },
      client,
      atJob("safety"),
      null,
      () => {},
    );
    await waitFor(() => {
      expect(
        document.querySelectorAll(`[data-safety-differs="${moss}"]`),
      ).toHaveLength(1);
      expect(
        document.querySelectorAll(`[data-safety-differs="${fern}"]`),
      ).toHaveLength(1);
    });
    expect(
      document.querySelector(`[data-safety-differs="${moss}"]`)?.textContent,
    ).toBe("Moss: Lets every call through");
    expect(
      document.querySelector(`[data-safety-differs="${fern}"]`)?.textContent,
    ).toBe("Fern: Reviews each call");
  });
});

const letAllThrough = async (where: string): Promise<void> =>
  letThrough(
    await within(document.body).findByRole("alertdialog", {
      name: `Let every call through in ${where}?`,
    }),
  );

describe("writing, per control", () => {
  test("a select of four options or fewer is a Segmented of the words it declares; choosing writes its value to Home", async () => {
    const home = await connected([]);
    await home.open();
    const allow = () =>
      within(row(SAFETY.id)).getByRole("radio", {
        name: "Lets every call through",
      });
    await press(allow());
    await letAllThrough("Home");
    await waitFor(async () =>
      expect((await home.read(SAFETY.id)).setting.value).toBe("yolo"),
    );
    expect(allow().getAttribute("aria-checked")).toBe("true");
  });

  test("a select of more than four options is a menu, named by the words of the option kept", async () => {
    const home = atHome([PACE], ALWAYS);
    await openHome(home.client);
    expect(within(row("agents.pace")).queryByRole("radiogroup")).toBeNull();
    expect(
      within(row("agents.pace")).getByRole("button", { name: "Pace" })
        .textContent,
    ).toBe("Steady");
  });

  test("Release shows the words it declares: No idle timer by default, and choosing After 15 minutes idle writes 15", async () => {
    const id = "resources.agents.idleLimit";
    const release = SETTINGS.find((one) => one.id === id)!;
    const home = await connected([
      { ...release, heading: "Resources", job: "machines" },
    ]);
    await home.open();
    const trigger = within(row(id)).getByRole("button", {
      name: "Stop a rested Tendy's program",
    });
    const shown = trigger.textContent;
    openMenu(trigger);
    const items = await waitFor(() => {
      const found = [
        ...document.querySelectorAll("[role=menuitemradio], [role=menuitem]"),
      ];
      expect(found.length).toBe(5);
      return found;
    });
    const offered = items.map((item) => item.textContent);
    await press(items[2] as HTMLElement);
    await waitFor(async () =>
      expect(
        (await home.local.call("settings.listHere", {}, PERSON)).find(
          (one) => one.setting.id === id,
        )?.setting.value,
      ).toBe("15"),
    );
    expect([shown, offered, trigger.textContent]).toEqual([
      "No idle timer",
      [
        "No idle timer",
        "After 5 minutes idle",
        "After 15 minutes idle",
        "After 30 minutes idle",
        "After 60 minutes idle",
      ],
      "After 15 minutes idle",
    ]);
  });

  test("a toggle is a switch", async () => {
    const home = await connected([SOUND]);
    await home.open();
    await press(
      within(row("agents.sound")).getByRole("switch", { name: "Sound" }),
    );
    await waitFor(async () =>
      expect((await home.read(SOUND.id)).setting.value).toBe(false),
    );

    expect(
      within(row("agents.sound"))
        .getByRole("switch")
        .getAttribute("aria-checked"),
    ).toBe("false");
  });

  test("text commits on Enter and on leaving the field, and not while typing", async () => {
    const home = await connected([REPOSITORY]);
    await home.open();
    const field = within(row(REPOSITORY.id)).getByRole("textbox", {
      name: REPOSITORY.label,
    });
    fireEvent.change(field, { target: { value: "/srv/shelf.git" } });
    expect((await home.read(REPOSITORY.id)).chosen).toBe(false);
    await act(async () => void fireEvent.keyDown(field, { key: "Enter" }));
    await waitFor(async () =>
      expect((await home.read(REPOSITORY.id)).setting.value).toBe(
        "/srv/shelf.git",
      ),
    );
    fireEvent.change(field, { target: { value: "/srv/other.git" } });
    await act(async () => void fireEvent.blur(field));
    await waitFor(async () =>
      expect((await home.read(REPOSITORY.id)).setting.value).toBe(
        "/srv/other.git",
      ),
    );
    expect((field as HTMLInputElement).value).toBe("/srv/other.git");
  });

  test("a setting kept as JSON folds its code behind a closed Show as JSON under its name, and pressing it opens the code", async () => {
    const home = atHome([CHECKOUT], ALWAYS);
    await openHome(home.client);
    const shown = await waitFor(() =>
      document.querySelector<HTMLElement>(`[data-setting="${CHECKOUT.id}"]`)!,
    );
    const fold = shown.querySelector<HTMLDetailsElement>("details")!;
    const closed = [
      fold.open,
      fold.querySelector("summary")?.textContent,
      shown.querySelector("code")?.closest("details") === fold,
    ];
    await act(async () => void fireEvent.click(fold.querySelector("summary")!));
    expect([closed, fold.open]).toEqual([[false, "Show as JSON", true], true]);
  });

  test("JSON is never typed by hand: the Databases section draws its checkout as code, read only, with no box to type into", async () => {
    const home = atHome([CHECKOUT], ALWAYS);
    await openHome(home.client);
    const shown = within(
      within(document.body).getByRole("region", { name: "Databases" }),
    )
      .getByText(JSON.stringify(CHECKOUT.default))
      .closest<HTMLElement>("[data-setting]")!;
    expect([
      shown.dataset["setting"],
      shown.querySelector("[data-code-line] code")?.textContent,
      within(shown).queryByRole("textbox"),
      within(shown).queryByRole("button", { name: "Save" }),
    ]).toEqual([CHECKOUT.id, JSON.stringify(CHECKOUT.default), null, null]);
  });

  test("a chosen row offers no way back of its own: choosing the default again writes null and leaves the default shown", async () => {
    const home = await connected([]);
    await home.open();
    await press(
      within(row("gate.safety")).getByRole("radio", {
        name: "Lets every call through",
      }),
    );
    await letAllThrough("Home");
    await waitFor(async () =>
      expect((await home.read(SAFETY.id)).setting.value).toBe("yolo"),
    );
    expect(
      within(row("gate.safety")).queryByRole("button", { name: /^Use / }),
    ).toBeNull();
    await press(
      within(row("gate.safety")).getByRole("radio", {
        name: "Reviews each call",
      }),
    );
    await waitFor(async () =>
      expect(await home.read(SAFETY.id)).toMatchObject({
        chosen: false,
        setting: { value: "reviewing" },
      }),
    );
    expect(
      within(row("gate.safety"))
        .getByRole("radio", { name: "Reviews each call" })
        .getAttribute("aria-checked"),
    ).toBe("true");
  });

  test("an answer of refused puts its words under the row, and the row shows what the daemon holds", async () => {
    const home = atHome([SAFETY], () =>
      refusedWrite("gate.safety cannot take that value"),
    );
    await openHome(home.client);
    await press(
      within(row("gate.safety")).getByRole("radio", {
        name: "Lets every call through",
      }),
    );
    await letAllThrough("Home");
    await waitFor(() =>
      expect(within(row("gate.safety")).getByRole("alert").textContent).toBe(
        "gate.safety cannot take that value",
      ),
    );
    expect(mark("gate.safety")).toBe("");
    expect(
      within(row("gate.safety"))
        .getByRole("radio", { name: "Reviews each call" })
        .getAttribute("aria-checked"),
    ).toBe("true");
  });

  test("a write that waits for a link is not refused: the row says what waits and for which link, and shows what the daemon holds", async () => {
    const home = atHome([SAFETY], () => waiting("call-9", "devbox"));
    await openHome(home.client);
    await press(
      within(row("gate.safety")).getByRole("radio", {
        name: "Lets every call through",
      }),
    );
    await letAllThrough("Home");
    await waitFor(() =>
      expect(within(row("gate.safety")).getByRole("status").textContent).toBe(
        "A setting for Home waits for the link to devbox.",
      ),
    );
    expect(within(row("gate.safety")).queryByRole("alert")).toBeNull();
    expect(mark("gate.safety")).toBe("");
  });

  test("the client's refusal is handled the same way", async () => {
    const home = atHome([SOUND], () =>
      failed(400, "invalid", "settings.write takes a Tendy"),
    );
    await openHome(home.client);
    await press(within(row("agents.sound")).getByRole("switch"));
    await waitFor(() =>
      expect(within(row("agents.sound")).getByRole("alert").textContent).toBe(
        "settings.write takes a Tendy",
      ),
    );
    expect(
      within(row("agents.sound"))
        .getByRole("switch")
        .getAttribute("aria-checked"),
    ).toBe("true");
  });
});

const fieldOf = (id: string): HTMLInputElement =>
  within(row(id)).getByRole("textbox") as HTMLInputElement;

const typeInto = async (id: string, words: string): Promise<void> => {
  const field = fieldOf(id);
  fireEvent.change(field, { target: { value: words } });
  await act(async () => void fireEvent.keyDown(field, { key: "Enter" }));
};

const LINKED: Declared = {
  id: "machines.linked",
  heading: "Tend",
  job: "gardens",
  label: "Linked machines",
  control: { kind: "json" },
  default: {},
};

type Far = {
  readonly hosts: Frame;
  readonly links: readonly MachineLink[];
  readonly linked: boolean;
};

const FAR: Far = {
  hosts: answered({ hosts: ["devbox", "studio"], notes: [] }),
  links: [],
  linked: true,
};

const linkOf = (
  machine: string,
  host: string,
  link: MachineLink["link"],
  start: MachineLink["start"],
): MachineLink => ({
  machine,
  host,
  link,
  seen: null,
  build: null,
  start,
  ownHandOff: { kind: "clear" },
});

const listedOn = (
  declared: Declared,
  kept: Json | null,
  given: boolean,
): ListedSetting => ({
  setting: {
    id: SettingId.spelled(declared.id),
    path: [],
    label: declared.label,
    control: declared.control,
    value: kept ?? declared.default,
  },
  heading: declared.heading,
  job: tendJobListed(declared.job),
  chosen: kept !== null || given,
  from: kept !== null || given ? { kind: "machine" } : { kind: "default" },
  above: { kind: "default" },
  critical: null,
  passes: null,
  aboveValue: null,
  default: declared.default,
  items: null,
});

const linkedDaemon = async (far: Far, initial: Json) => {
  const daemons = far.linked
    ? await Daemons.two(composedHarness)
    : (await connectedApp()).daemons;
  running.push(daemons);
  const local = daemons.daemon(0);
  const id = SettingId.spelled(LINKED.id);
  expect(
    await local.call(
      "settings.writeHere",
      { id, path: [], value: initial },
      PERSON,
    ),
  ).toMatchObject({ kind: "done" });
  const read = async () =>
    (await local.call("settings.listHere", {}, PERSON)).find(
      (one) => one.setting.id === id,
    )!.setting.value;
  const boundary = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered([]),
      "machines.hosts": () => far.hosts,
      "machines.links": () => answered(far.links),
    },
  });
  const client: Client = {
    ...boundary,
    call: (name, input) =>
      name === "settings.listHere" || name === "settings.changeHere"
        ? local.call(name, input, PERSON)
        : boundary.call(name, input),
  };
  return { client, read };
};

describe("this machine's settings", () => {
  test("its section lists what is this machine's own, and a choice is written to this machine alone, its row carrying no mark", async () => {
    const shown = await connected([]);
    await shown.open();
    const id = "code.own";
    expect(mark(id)).toBe("");
    await shown.daemons.world(0).files.createDirAll("/home/person/own");
    await press(within(row(id)).getByRole("button", { name: "Browse" }));
    const dialog = within(document.body).getByRole("dialog");
    await act(
      async () =>
        void fireEvent.change(within(dialog).getByRole("searchbox"), {
          target: { value: "/home/person/own" },
        }),
    );
    await press(within(dialog).getByRole("button", { name: "Choose own" }));
    expect(
      (await shown.local.call("settings.listHere", {}, PERSON)).find(
        (one) => one.setting.id === id,
      )?.setting.value,
    ).toBe("/home/person/own");
    expect(
      (await shown.local.call("settings.list", {}, PERSON)).some(
        (one) => one.setting.id === id,
      ),
    ).toBe(false);
    expect(mark(id)).toBe("");
  });
});

describe("each linked machine's daemon line", () => {
  test("this computer's build is read once for the whole page, and every linked machine's line says it runs another", async () => {
    const onBuild = (machine: string): MachineLink => ({
      ...linkOf(machine, machine, { kind: "connected" }, { kind: "steady" }),
      build: BuildId.spelled("0.1.18+aaaaaaaaaaaa"),
    });
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([]),
        "machines.links": () =>
          answered([onBuild("devbox"), onBuild("studio")]),
        "daemon.report": () =>
          answered({
            build: BuildId.spelled("0.1.19+bbbbbbbbbbbb"),
            startedAt: "2026-11-11T11:00:00.000Z",
            phases: [],
            groups: [],
          }),
      },
    });
    const view = await pageOn(client, [
      { value: "local", label: "the machine you sit at" },
      { value: "devbox", label: "devbox" },
      { value: "studio", label: "studio" },
    ]);
    await waitFor(() =>
      expect(
        view.getAllByText(
          /^Linked over ssh · Tend 0\.1\.18, another build than this computer \(0\.1\.19\)/,
        ).length,
      ).toBe(2),
    );
    expect(
      client.calls
        .filter((call) => call.name === "daemon.report")
        .map((call) => call.input),
    ).toEqual([{ machine: "local" }]);
  });
});

describe("Home's row on each linked machine", () => {
  test("a linked machine Home is not on offers Move Home here in its row's ⋯, and the one Home runs on says Home lives here and offers no move", async () => {
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([]),
        "machines.links": () => answered([]),
      },
    });
    await drawnIn(
      homeOn(
        "studio",
        dataOn("local", [
          { value: "devbox", label: "devbox" },
          { value: "studio", label: "studio" },
        ]),
      ),
      client,
      AT_THE_TOP,
      null,
      () => {},
    );
    const rowOn = (machine: string): HTMLElement =>
      document.querySelector(`[data-machine-row="${machine}"]`) as HTMLElement;
    expect([
      await offeredIn(rowOn("devbox"), "devbox"),
      rowOn("studio").querySelector("[data-row-sub]")?.textContent,
      await offeredIn(rowOn("studio"), "studio"),
    ]).toEqual([["Move Home here"], "Home lives here", []]);
  });
});

describe("each machine is one row", () => {
  test("a machine's row counts the Tendies at work on it in its sub-line, and says nothing of them when none are", async () => {
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([]),
        "machines.links": () => answered([]),
      },
    });
    const data = dataOn("local", [{ value: "devbox", label: "devbox" }]);
    const working: Data = {
      ...data,
      tendies: data.tendies.map((one) =>
        one.id === HOME
          ? {
              ...one,
              machine: "devbox",
              state: { kind: "working", verb: "Writing", silentFor: null },
            }
          : one,
      ),
    };
    await drawnIn(working, client, AT_THE_TOP, null, () => {});
    const sub = (machine: string) =>
      document.querySelector(`[data-machine-row="${machine}"] [data-row-sub]`)
        ?.textContent ?? null;
    expect([sub("devbox"), sub("local")]).toEqual([
      "Home lives here · 1 Tendy at work",
      null,
    ]);
  });
});

describe("Home's row for this machine", () => {
  test("with Home on a linked machine, Machines offers to move Home here first, and the move names this machine", async () => {
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([]),
        "machines.links": () => answered([]),
        "tendies.moveHome": ({ machine }) =>
          answered({
            kind: "done",
            done: {
              moved: machine,
              secrets: `Secrets stay behind when Home moves to ${machine}.`,
            },
          }),
      },
    });
    const { view } = await drawnIn(
      homeOn("devbox", dataOn("local", [{ value: "devbox", label: "devbox" }])),
      client,
      AT_THE_TOP,
      null,
      () => {},
    );
    const row = document.querySelector(
      '[data-machine-row="local"]',
    ) as HTMLElement;
    const first = document.querySelector(
      '[data-settings-section="machines"] [data-machine-row]',
    );
    await chooseIn(row, "This machine", "Move Home here");
    const titled =
      view.queryByRole("alertdialog", {
        name: "Move Home to this machine?",
      }) !== null;
    await press(view.getByRole("button", { name: "Move Home" }));
    expect([
      first === row,
      titled,
      view.queryByRole("alertdialog") === null,
    ]).toEqual([true, true, true]);
    expect(row.textContent).toContain(
      "Secrets stay behind when Home moves to local.",
    );
  });
});

describe("the machines this one links to", () => {
  const linkedField = () =>
    within(
      document.querySelector<HTMLElement>("[data-linked-machines]")!,
    ).queryByRole("textbox");
  const linkedRow = (machine: string): HTMLElement =>
    document.querySelector(`[data-linked-machine="${machine}"]`) as HTMLElement;

  const keptLinked = async (kept: Json, far: Far) => {
    const shown = await linkedDaemon(far, kept);
    const opened = await openHome(shown.client);
    await waitFor(() =>
      expect(document.querySelector("[data-linked-machines]")).not.toBeNull(),
    );
    return { ...shown, view: opened.view };
  };

  const addMenu = async (
    view: Awaited<ReturnType<typeof keptLinked>>["view"],
  ) => {
    await waitFor(() => expect(shown(view)).toBe(true));
    await act(async () =>
      openMenu(view.getByRole("button", { name: "Add a machine" })),
    );
    return view.findByRole("menu", { name: "Add a machine" });
  };

  const shown = (
    view: Awaited<ReturnType<typeof keptLinked>>["view"],
  ): boolean => view.queryByRole("button", { name: "Add a machine" }) !== null;

  test("no JSON is shown: with none kept it says no machine is linked yet, beside Add a machine", async () => {
    const { view } = await keptLinked(null, FAR);
    expect([
      linkedField(),
      view.getByText("No machine is linked yet.").textContent,
      view.getByRole("button", { name: "Add a machine" }).textContent,
    ]).toEqual([null, "No machine is linked yet.", "Add a machine"]);
  });

  test("Add a machine uses the shared quiet action", async () => {
    const { view } = await keptLinked(null, FAR);
    expect(
      view.getByRole("button", { name: "Add a machine" }).className.split(" "),
    ).toEqual(expect.arrayContaining(pressClass("quiet").split(" ")));
  });

  test("each machine kept is a row with its name, its ssh host and the state of its link in words, a failed one saying why", async () => {
    const links = [
      linkOf(
        "devbox",
        "tend-devbox",
        { kind: "connected" },
        { kind: "steady" },
      ),
      linkOf(
        "studio",
        "studio",
        { kind: "down", since: "2026-11-11T11:00:00.000Z" },
        { kind: "failed", why: "the ssh host studio did not answer" },
      ),
    ];
    await keptLinked(
      { devbox: "tend-devbox", studio: "studio" },
      { ...FAR, links },
    );
    await waitFor(() =>
      expect(
        within(linkedRow("devbox")).queryByText("connected"),
      ).not.toBeNull(),
    );
    expect(
      [...document.querySelectorAll("[data-linked-machine]")].map((one) =>
        one.getAttribute("data-linked-machine"),
      ),
    ).toEqual(["devbox", "studio"]);
    expect([
      within(linkedRow("devbox")).getByText("devbox").textContent,
      within(linkedRow("devbox")).getByText("tend-devbox").textContent,
    ]).toEqual(["devbox", "tend-devbox"]);
    await waitFor(() =>
      expect(
        within(linkedRow("studio")).queryByText(
          "Tend did not start on studio: the ssh host studio did not answer",
        ),
      ).not.toBeNull(),
    );
  });

  test("Add a machine lists the ssh hosts not linked yet, and choosing one links it under the host's own name, with nothing typed", async () => {
    const view = await keptLinked({ box: "devbox" }, FAR);
    const menu = await addMenu(view.view);
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["studio"]);
    await press(within(menu).getByRole("menuitem", { name: "studio" }));
    await waitFor(() => expect(linkedRow("studio")).not.toBeNull());
    expect(await view.read()).toEqual({ box: "devbox", studio: "studio" });
    expect(linkedField()).toBeNull();
  });

  test("a host's name field draws the app's one focus ring and nothing takes it off", async () => {
    const view = await keptLinked({ studio: "studio-old", box: "devbox" }, FAR);
    await press(
      within(await addMenu(view.view)).getByRole("menuitem", {
        name: "studio",
      }),
    );
    expect(
      ringOf(view.view.getByRole("textbox", { name: "Name for studio" })),
    ).toEqual([[], false]);
  });

  test("a host whose name names a machine already opens an empty field for a name, saying why; a taken name typed there says so in place and writes nothing; a free one is linked to that host", async () => {
    const view = await keptLinked({ studio: "studio-old", box: "devbox" }, FAR);
    await press(
      within(await addMenu(view.view)).getByRole("menuitem", {
        name: "studio",
      }),
    );
    expect(
      view.view.getByText(
        "studio already names the machine reached by studio-old: give this one a name of its own",
      ).textContent,
    ).not.toBe("");
    const field = view.view.getByRole("textbox", {
      name: "Name for studio",
    }) as HTMLInputElement;
    const before = await view.read();
    expect(field.value).toBe("");
    await press(view.view.getByRole("button", { name: "Link studio" }));
    await act(
      async () => void fireEvent.change(field, { target: { value: "box" } }),
    );
    await press(view.view.getByRole("button", { name: "Link studio" }));
    expect([
      view.view.getByText(
        "box already names the machine reached by devbox: give this one a name of its own",
      ).textContent !== "",
      await view.read(),
    ]).toEqual([true, before]);
    await act(
      async () => void fireEvent.change(field, { target: { value: "studio" } }),
    );
    await press(view.view.getByRole("button", { name: "Link studio" }));
    expect(await view.read()).toEqual(before);
    await act(
      async () =>
        void fireEvent.change(field, { target: { value: "studio-2" } }),
    );
    await press(view.view.getByRole("button", { name: "Link studio" }));
    await waitFor(() => expect(linkedRow("studio-2")).not.toBeNull());
    expect(await view.read()).toEqual({
      studio: "studio-old",
      box: "devbox",
      "studio-2": "studio",
    });
    expect(linkedField()).toBeNull();
  });

  test("a refusal from the daemon is said whole on the section, with no field for a name, and nothing is kept", async () => {
    const why =
      "machines.linked names studio, but this daemon was started with neither --ships nor --far, so it has nothing to put on another machine and links none";
    const view = await keptLinked(null, { ...FAR, linked: false });
    await press(
      within(await addMenu(view.view)).getByRole("menuitem", {
        name: "studio",
      }),
    );
    await waitFor(() => expect(view.view.queryByText(why)).not.toBeNull());
    expect([
      linkedField(),
      document.querySelector("[data-linked-machine]"),
      view.view.getByText(why).getAttribute("role"),
    ]).toEqual([null, null, "alert"]);
  });

  test("a kept value the rows cannot read is said whole above the rows they can read", async () => {
    const malformed = listedOn(LINKED, { devbox: 3, studio: "studio" }, false);
    await openHome(
      fakeClient({
        live: [],
        reachable: true,
        stream: [],
        script: {
          "settings.list": () => answered([]),
          "settings.listHere": () => answered([malformed]),
        },
      }),
    );
    const words =
      'What is kept for the linked machines is not each machine\'s name and the ssh host that reaches it, so Tend follows none of them: {"devbox":3,"studio":"studio"}';
    const section = document.querySelector(
      "[data-linked-machines]",
    ) as HTMLElement;
    expect([
      within(section).getByText(words).getAttribute("role"),
      [...section.querySelectorAll("[data-linked-machine]")].map((one) =>
        one.getAttribute("data-linked-machine"),
      ),
      within(section).queryByText("No machine is linked yet."),
    ]).toEqual(["alert", ["studio"], null]);
  });

  test("each state of the ssh hosts is said in the menu: none left to add, ~/.ssh/config not there, a refusal whole", async () => {
    const said = async (
      kept: Json,
      hosts: Frame,
    ): Promise<readonly (string | null)[]> => {
      const view = await keptLinked(kept, { ...FAR, hosts });
      const menu = await addMenu(view.view);
      const words = [...menu.querySelectorAll("[role=menuitem], p, div > span")]
        .map((one) => one.textContent)
        .filter((one) => one !== "");
      cleanup();
      return words;
    };
    expect(
      await said({ devbox: "devbox", studio: "studio" }, FAR.hosts),
    ).toContain("Every ssh host in ~/.ssh/config is linked.");
    expect(
      await said(
        null,
        answered({
          hosts: [],
          notes: ["~/.ssh/config is not there, so no ssh hosts are offered."],
        }),
      ),
    ).toContain("~/.ssh/config is not there, so no ssh hosts are offered.");
    expect(
      await said(
        null,
        failed(
          400,
          "invalid",
          "the ssh hosts are read on the machine you sit at, and devbox is a machine it links",
        ),
      ),
    ).toContain(
      "the ssh hosts are read on the machine you sit at, and devbox is a machine it links",
    );
  });

  test("Remove asks first, saying what stops; Cancel keeps it, and confirming takes it from the page and from the links", async () => {
    const view = await keptLinked(
      { devbox: "tend-devbox", studio: "studio" },
      FAR,
    );
    await press(
      within(linkedRow("devbox")).getByRole("button", {
        name: "Remove devbox",
      }),
    );
    const asked = view.view.getByRole("alertdialog", {
      name: "Remove devbox?",
    });
    expect(asked.textContent).toContain(
      "Tend stops linking to devbox through the ssh host tend-devbox.",
    );
    expect(asked.textContent).toContain(
      "Tendies on devbox are no longer reached from here.",
    );
    const before = await view.read();
    await press(within(asked).getByRole("button", { name: "Cancel" }));
    expect([await view.read(), linkedRow("devbox") === null]).toEqual([
      before,
      false,
    ]);
    await press(
      within(linkedRow("devbox")).getByRole("button", {
        name: "Remove devbox",
      }),
    );
    await press(
      within(
        view.view.getByRole("alertdialog", { name: "Remove devbox?" }),
      ).getByRole("button", { name: "Remove devbox" }),
    );
    await waitFor(() => expect(linkedRow("devbox")).toBeNull());
    expect(await view.read()).toEqual({ studio: "studio" });
  });
});

describe("a garden's settings", () => {
  for (const [garden, machine] of [
    ["Home", "the machine you sit at"],
    ["builder 1", "the machine you sit at"],
    ["fixer 2", "devbox"],
  ] as const) {
    test(`a folder picker opened in ${garden} heads its known folders with the machine ${garden} is on, as the strip names it, never with a garden's name`, async () => {
      const shown = atHome([FOLDER], ALWAYS);
      await openGarden(shown.client, garden);
      await press(
        within(row(FOLDER.id)).getByRole("button", { name: "Browse" }),
      );
      const picker = await waitFor(() =>
        within(document.body).getByRole("dialog", { name: FOLDER.label }),
      );
      await waitFor(() =>
        within(picker).getByRole("option", { name: "/srv/shelf" }),
      );
      expect(
        [...picker.querySelectorAll<HTMLElement>('[aria-hidden="true"]')]
          .map((one) => one.textContent)
          .filter((words) => words?.startsWith("Known on")),
      ).toEqual([`Known on ${machine}`]);
    });
  }

  test("its listing is read once as the page opens at it, and never polled, as is each other garden's to see whether it sets anything", async () => {
    const shown = atHome([REPOSITORY], ALWAYS);
    await openGarden(shown.client, "builder 1");
    await act(async () => {});
    expect(shown.gardenLists()).toEqual([BUILDER, INNER]);
  });

  const rowsOf = (garden: TendyId): readonly (readonly [string, string])[] =>
    [
      ...gardenShown(garden)!.querySelectorAll<HTMLElement>("[data-setting]"),
    ].map((one) => [
      unmarked(one.querySelector("span")),
      one.querySelector("[data-source-mark]")?.textContent ?? "",
    ]);

  test("a garden holding Safety itself lists that one row, set here, and a press for the rest, which lists them, each as Home", async () => {
    const shown = await connected([REPOSITORY, SOUND], 1);
    await shown.set(SAFETY.id, "yolo", shown.builder);
    await drawnIn(
      shown.data,
      shown.client,
      inGarden(shown.builder),
      null,
      () => {},
    );
    const more = await waitFor(() =>
      within(gardenShown(shown.builder)!).getByRole("button", {
        name: MORE_AS_HOME,
      }),
    );
    expect(rowsOf(shown.builder)).toEqual([["Safety", "set here"]]);
    expect(more.querySelector("svg")).not.toBeNull();
    const note = gardenShown(shown.builder)!.querySelector(
      "[data-heading-note]",
    )?.textContent;
    await press(more);
    const rows = rowsOf(shown.builder);
    expect(note).toBe(`${rows.length - 1} more as Home`);
    expect(rows).toEqual(
      expect.arrayContaining([
        [REPOSITORY.label, "as Home"],
        ["Sound", "as Home"],
      ]),
    );
    expect(
      within(gardenShown(shown.builder)!).queryByRole("button", {
        name: MORE_AS_HOME,
      }),
    ).toBeNull();
  });

  test("in a garden inside a garden that holds a setting, its row reads as that garden", async () => {
    const shown = await connected([SOUND], 2);
    await shown.set(SOUND.id, true);
    await shown.set(SOUND.id, false, shown.builder);
    await shown.open(shown.inner);
    expect([
      mark(SOUND.id),
      within(row(SOUND.id)).getByRole("switch").getAttribute("aria-checked"),
    ]).toEqual(["as builder 1", "false"]);
  });

  test("picking Home's value on a garden's own row writes null through settings.change, and the row stays listed, reading as Home", async () => {
    const shown = await connected([SOUND], 1);
    await shown.set(SAFETY.id, "yolo");
    await shown.set(SAFETY.id, "reviewing", shown.builder);
    await drawnIn(
      shown.data,
      shown.client,
      inGarden(shown.builder),
      null,
      () => {},
    );
    await waitFor(() =>
      expect(rowsOf(shown.builder)).toEqual([["Safety", "set here"]]),
    );
    await press(
      within(rowAt(shown.builder, SAFETY.id)).getByRole("radio", {
        name: "Lets every call through",
      }),
    );
    await letAllThrough("builder 1");
    await waitFor(() =>
      expect(rowsOf(shown.builder)).toEqual([["Safety", "as Home"]]),
    );
    expect(await shown.read(SAFETY.id, shown.builder)).toMatchObject({
      chosen: false,
      from: { kind: "chosen", at: shown.home },
    });
    expect(
      within(rowAt(shown.builder, SAFETY.id))
        .getByRole("radio", { name: "Lets every call through" })
        .getAttribute("aria-checked"),
    ).toBe("true");
  });

  test("each row says where its value comes from: nothing on Home's rows, set here, as Home, or as the garden above by its name", async () => {
    const shown = await connected([REPOSITORY, SOUND], 2);
    await shown.open();
    expect(mark(REPOSITORY.id)).toBe("");
    await typeInto(REPOSITORY.id, "/srv/home.git");
    await waitFor(async () =>
      expect((await shown.read(REPOSITORY.id)).setting.value).toBe(
        "/srv/home.git",
      ),
    );
    expect(mark(REPOSITORY.id)).toBe("");
    await shown.open(shown.builder);
    expect([
      mark(REPOSITORY.id),
      fieldOf(REPOSITORY.id).value,
      mark(SOUND.id),
    ]).toEqual(["as Home", "/srv/home.git", "as Home"]);
    await typeInto(REPOSITORY.id, "/srv/builder.git");
    await waitFor(() => expect(mark(REPOSITORY.id)).toBe("set here"));
    await shown.open(shown.inner);
    expect([mark(REPOSITORY.id), fieldOf(REPOSITORY.id).value]).toEqual([
      "as builder 1",
      "/srv/builder.git",
    ]);
  });

  test("a row's mark ends its label's line, apart from the control, so it stays beside the label when the control wraps, a field as wide as the row too", async () => {
    const shown = atHome([REPOSITORY, SOUND], ALWAYS);
    await openGarden(shown.client, "builder 1");
    await waitFor(() => expect(mark(SOUND.id)).toBe("as Home"));
    const kind = (child: Element): string =>
      child.hasAttribute("data-marked-head")
        ? "head"
        : child.hasAttribute("data-source-mark")
          ? "mark"
          : child.hasAttribute("data-row-label")
            ? "label"
            : "control";
    const order = (id: string): readonly (readonly string[])[] => {
      const line = row(id).firstElementChild!;
      return [
        [...line.children].map(kind),
        [...line.querySelector("[data-marked-head]")!.children].map(kind),
      ];
    };
    expect([
      order(SOUND.id),
      order(REPOSITORY.id),
      row(REPOSITORY.id).querySelector("[data-row-label]")!.textContent,
    ]).toEqual([
      [
        ["head", "control"],
        ["label", "mark"],
      ],
      [
        ["head", "control"],
        ["label", "mark"],
      ],
      REPOSITORY.label,
    ]);
  });

  test("a garden's own value is marked in the accent, one from above plainly", async () => {
    const shown = await connected([REPOSITORY, SOUND], 1);
    await shown.set(REPOSITORY.id, "/srv/builder.git", shown.builder);
    await shown.open(shown.builder);
    const tone = (id: string): string | null =>
      row(id).querySelector("[data-source-mark]")?.getAttribute("data-tone") ??
      null;
    await waitFor(() => expect(mark(REPOSITORY.id)).toBe("set here"));
    expect([tone(REPOSITORY.id), mark(SOUND.id), tone(SOUND.id)]).toEqual([
      "accent",
      "as Home",
      "plain",
    ]);
  });

  test("choosing in a garden writes to that garden's Tendy and leaves Home's as it was; typing Home's value back clears it, with no Use press anywhere", async () => {
    const shown = await connected([REPOSITORY], 1);
    await shown.open();
    await typeInto(REPOSITORY.id, "/srv/home.git");
    await waitFor(async () =>
      expect((await shown.read(REPOSITORY.id)).setting.value).toBe(
        "/srv/home.git",
      ),
    );
    await shown.open(shown.builder);
    await typeInto(REPOSITORY.id, "/srv/builder.git");
    await waitFor(() => expect(mark(REPOSITORY.id)).toBe("set here"));
    expect((await shown.read(REPOSITORY.id, shown.builder)).setting.value).toBe(
      "/srv/builder.git",
    );
    expect((await shown.read(REPOSITORY.id)).setting.value).toBe(
      "/srv/home.git",
    );
    const pressesBack = within(row(REPOSITORY.id)).queryByRole("button", {
      name: /^Use /,
    });
    await typeInto(REPOSITORY.id, "/srv/home.git");
    await waitFor(() => expect(mark(REPOSITORY.id)).toBe("as Home"));
    expect([pressesBack, fieldOf(REPOSITORY.id).value]).toEqual([
      null,
      "/srv/home.git",
    ]);
    expect((await shown.read(REPOSITORY.id, shown.builder)).chosen).toBe(false);
  });

  test("in a garden where nothing above chose it, choosing the default clears the garden's own", async () => {
    const shown = await connected([REPOSITORY], 1);
    await shown.open(shown.builder);
    await typeInto(REPOSITORY.id, "/srv/builder.git");
    await waitFor(() => expect(mark(REPOSITORY.id)).toBe("set here"));
    await typeInto(REPOSITORY.id, "");
    await waitFor(() => expect(mark(REPOSITORY.id)).toBe("as Home"));
    expect((await shown.read(REPOSITORY.id, shown.builder)).chosen).toBe(false);
  });

  test("a garden on a machine not heard from says so once, at the top of its listing", async () => {
    const unheard = (id: string, label: string): ListedSetting => ({
      setting: {
        id: SettingId.spelled(id),
        path: [],
        label,
        control: { kind: "toggle" },
        value: true,
      },
      heading: "Agents",
      job: tendJobListed("look"),
      chosen: false,
      from: { kind: "unheard", at: INNER },
      above: { kind: "unheard", at: INNER },
      critical: null,
      passes: null,
      aboveValue: true,
      default: true,
      items: null,
    });
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([]),
        "tendies.settings": () =>
          answered([
            unheard("agents.sound", "Sound"),
            unheard("agents.bell", "Bell"),
          ]),
      },
    });
    await openGarden(client, "fixer 2");
    const said = within(gardenShown(INNER)!)
      .getAllByRole("status")
      .map((one) => one.textContent);
    expect([said, mark("agents.sound"), mark("agents.bell")]).toEqual([
      [
        "fixer 2 is on a machine not heard from, so these are the defaults until it answers.",
      ],
      "",
      "",
    ]);
  });

  test.each([
    [
      "with a pull request setting of its own says once who follows them and who follows the garden above",
      "pr",
      INNER,
      [
        "Tendies inside this garden, and what you press on its board, follow these pull request settings. This garden's own Tendy, and Build and land here, follow the garden above.",
      ],
    ],
    [
      "whose pull request settings all come from above says nothing of them",
      "pr",
      HOME,
      [],
    ],
    [
      "with only another toolkit's setting for pull requests says nothing of merging",
      "reviewers",
      INNER,
      [],
    ],
  ] as const)("a garden %s", async (_which, toolkit, chosenAt, words) => {
    const listed = (id: string, label: string): ListedSetting => ({
      setting: {
        id: SettingId.spelled(id),
        path: [],
        label,
        control: { kind: "toggle" },
        value: false,
      },
      heading: "Pull requests",
      job: tendJobListed("pullRequests"),
      chosen: chosenAt === INNER,
      from: { kind: "chosen", at: chosenAt },
      above: { kind: "default" },
      critical: null,
      passes: null,
      aboveValue: true,
      default: true,
      items: null,
    });
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([]),
        "tendies.settings": () =>
          answered([
            listed(`${toolkit}.first`, "An approval is needed"),
            listed(`${toolkit}.second`, "Stacked ones stay drafts"),
          ]),
      },
    });
    await openGarden(client, "fixer 2");
    expect(
      within(gardenShown(INNER)!)
        .queryAllByRole("status")
        .map((one) => one.textContent),
    ).toEqual([...words]);
  });

  test.each([
    [
      "its critical settings",
      ["agents.sound", "agents.bell"],
      "look",
      "Home runs on a linked machine, so the critical settings here are not decided there.",
    ],
    [
      "one of them",
      ["agents.sound"],
      "look",
      "Home runs on a linked machine, so Sound here is not decided there.",
    ],
    [
      "what Safety allows",
      ["agents.sound", "agents.bell"],
      "safety",
      "Home runs on a linked machine, so what Safety allows here is not decided there.",
    ],
  ] as const)(
    "a garden under one on a linked machine says once that %s cannot be decided there",
    async (_which, passing, job, words) => {
      const listed = (id: string, label: string): ListedSetting => ({
        setting: {
          id: SettingId.spelled(id),
          path: [],
          label,
          control: { kind: "toggle" },
          value: true,
        },
        heading: "Agents",
        job: tendJobListed(job),
        chosen: false,
        from: { kind: "default" },
        above: { kind: "default" },
        critical: null,
        passes: (passing as readonly string[]).includes(id) ? HOME : null,
        aboveValue: true,
        default: true,
        items: null,
      });
      const client = fakeClient({
        live: [],
        reachable: true,
        stream: [],
        script: {
          "settings.list": () => answered([]),
          "tendies.settings": () =>
            answered([
              listed("agents.sound", "Sound"),
              listed("agents.bell", "Bell"),
            ]),
        },
      });
      await openGarden(client, "fixer 2");
      expect(
        within(gardenShown(INNER)!)
          .getAllByRole("status")
          .map((one) => one.textContent),
      ).toEqual([words]);
    },
  );
});

describe("Safety while Home runs on another machine", () => {
  const RULES_ID = SettingId.spelled(RULES.id);
  const [ls, make, rm] = [
    { kind: "command", tier: "allow", pattern: "ls" },
    { kind: "command", tier: "allow", pattern: "make bread" },
    { kind: "command", tier: "deny", pattern: "rm *" },
  ];
  const AT_HOME: From = { kind: "chosen", at: HOME };
  const HERE: From = { kind: "machine" };
  const rulesRow = (
    own: readonly Json[],
    from: From,
    items: readonly ListItem[],
    passes: TendyId | null,
  ): ListedSetting => ({
    setting: {
      id: RULES_ID,
      path: [],
      label: RULES.label,
      control: RULES.control,
      value: [...own],
    },
    heading: RULES.heading,
    job: tendJobListed("safety"),
    chosen: own.length > 0,
    from,
    above: { kind: "default" },
    critical: null,
    passes,
    aboveValue: null,
    default: [],
    items,
  });
  const itemsOf = (values: readonly Json[], from: From): readonly ListItem[] =>
    values.map((value) => ({ value, from }));

  const shownWith = async (
    here: readonly ListedSetting[],
    atHome: ListedSetting = rulesRow(
      [ls, rm],
      AT_HOME,
      itemsOf([ls, rm], AT_HOME),
      null,
    ),
  ) => {
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([atHome]),
        "settings.listHere": () => answered(here),
        "settings.changeHere": ({ id }) =>
          answered({ kind: "done", done: { changed: [id] } }),
      },
    });
    cleanup();
    await drawnIn(
      dataOn("local", LOCAL),
      client,
      atJob("safety"),
      null,
      () => {},
    );
    await waitFor(() => expect(row(RULES_ID)).not.toBeNull());
    await act(async () => {});
    return client;
  };
  const group = (): HTMLElement | null =>
    within(document.body).queryByRole("region", { name: "On this computer" });

  test("the separate local default needs the typed words and changes only this computer", async () => {
    const gate = { ...listedOn(SAFETY, null, false), passes: HOME };
    const client = await shownWith([gate, rulesRow([], HERE, [], HOME)], {
      ...listedOn(SAFETY, "yolo", false),
      from: AT_HOME,
    });
    const local = within(
      section("Safety and permissions").querySelector<HTMLElement>(
        '[data-setting="gate.safety"]',
      )!,
    );
    expect(local.getByText("Safety on this computer")).toBeDefined();
    expect(
      within(section("Safety and permissions")).getByText(
        /Set exceptions under Garden settings/,
      ),
    ).toBeDefined();
    await press(local.getByRole("radio", { name: "Lets every call through" }));
    const dialog = within(document.body).getByRole("alertdialog");
    expect(dialog.textContent).toContain(
      "Let every call through by default on this computer?",
    );
    const changes = () =>
      client.calls.filter(
        ({ name }) =>
          name === "settings.changeHere" || name === "settings.change",
      );
    expect(changes()).toHaveLength(0);
    await letThrough(dialog);
    expect(changes().map(({ name, input }) => [name, input])).toEqual([
      [
        "settings.changeHere",
        {
          id: SAFETY.id,
          value: "yolo",
          was: null,
          typed: "let every call through",
        },
      ],
    ]);
  });

  test("each machine has one named default, including the one hosting Home, and the confirmation names the one changed", async () => {
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () =>
          answered([{ ...listedOn(SAFETY, "yolo", false), from: AT_HOME }]),
        "settings.listHere": () =>
          answered([{ ...listedOn(SAFETY, null, false), passes: HOME }]),
        "settings.listOn": ({ machine }) =>
          answered([
            listedOn(SAFETY, machine === "devbox" ? "yolo" : null, false),
          ]),
        "settings.changeOn": () =>
          answered({ kind: "done", done: { written: SAFETY.id } }),
      },
    });
    await drawnIn(
      homeOn(
        "devbox",
        dataOn("local", [
          ...LOCAL,
          { value: "devbox", label: "devbox" },
          { value: "box2", label: "box2" },
        ]),
      ),
      client,
      atJob("safety"),
      null,
      () => {},
    );
    const safety = within(section("Safety and permissions"));
    await safety.findByText("Safety on box2");
    expect(safety.getAllByRole("radio")).toHaveLength(6);
    expect(safety.getByText(/Home runs on devbox/)).toBeDefined();
    expect(safety.getByText("Safety on this computer")).toBeDefined();
    const gate = (label: string) =>
      within(
        safety.getByText(label).closest<HTMLElement>("[data-setting]")!,
      ).getByRole("radio", { name: "Lets every call through" });
    expect(gate("Safety on devbox").getAttribute("aria-checked")).toBe("true");
    await press(gate("Safety on box2"));
    await letThrough(
      within(document.body).getByRole("alertdialog", {
        name: "Let every call through by default on box2?",
      }),
    );
    expect(
      client.calls
        .filter((c) => c.name.startsWith("settings.change"))
        .map((c) => c.input),
    ).toEqual([
      {
        machine: "box2",
        id: SAFETY.id,
        value: "yolo",
        was: null,
        typed: "let every call through",
      },
    ]);
  });

  test("what is kept on this computer stands in a group of its own, with what of Home's does not count here, and is taken out there", async () => {
    const client = await shownWith([
      rulesRow(
        [make],
        HERE,
        [...itemsOf([make], HERE), ...itemsOf([ls], AT_HOME)],
        HOME,
      ),
    ]);
    const here = within(group()!);
    expect(
      [...group()!.querySelectorAll("[data-source-mark]")].map(
        (one) => one.textContent,
      ),
    ).toEqual(["Home's, does not count here"]);
    expect([
      here.getByText("make bread").textContent,
      here.getByText("ls").textContent,
      here.queryByText("rm *"),
      here.queryByRole("button", { name: "Remove ls" }),
    ]).toEqual(["make bread", "ls", null, null]);
    await press(here.getByRole("button", { name: "Remove make bread" }));
    await waitFor(() =>
      expect(
        client.calls
          .filter((one) => one.name === "settings.changeHere")
          .map((one) => one.input),
      ).toEqual([{ id: RULES_ID, value: null, was: [make] }]),
    );
  });

  test("a garden's list marks what is kept on its computer, in this computer's window and in a linked machine's", async () => {
    const marksFrom = async (window: string) => {
      const client = fakeClient({
        live: [],
        reachable: true,
        stream: [],
        script: {
          "settings.list": () => answered([]),
          "settings.listHere": () => answered([]),
          "tendies.settings": () =>
            answered([rulesRow([make], HERE, itemsOf([make], HERE), HOME)]),
        },
      });
      cleanup();
      await drawnIn(
        dataOn(window, LOCAL),
        client,
        gardenOpening(gardenId("builder 1"), HOME),
        null,
        () => {},
      );
      await everyRowOf(gardenId("builder 1"));
      return [
        ...gardenShown(gardenId("builder 1"))!.querySelectorAll(
          "[data-source-mark]",
        ),
      ].map((one) => one.textContent);
    };
    expect([await marksFrom("local"), await marksFrom("devbox")]).toEqual([
      ["on this computer"],
      ["on the machine you sit at"],
    ]);
  });

  test("a linked machine's window names Home in what does not count on the computer the person sits at, and marks Safety's lists alone", async () => {
    const folders = rulesRow([], HERE, itemsOf([ls], AT_HOME), null);
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([]),
        "settings.listHere": () => answered([]),
        "accounts.list": () => answered([]),
        "machines.links": () => answered([]),
        "settings.listOn": () =>
          answered([
            rulesRow([], HERE, itemsOf([ls], AT_HOME), HOME),
            {
              ...folders,
              setting: {
                ...folders.setting,
                id: SettingId.spelled("notes.kept"),
                label: "Notes",
              },
              job: tendJobListed("gardens"),
            },
          ]),
      },
    });
    cleanup();
    await drawnIn(
      dataOn("devbox", [
        { value: "local", label: "the machine you sit at" },
        { value: "devbox", label: "devbox" },
      ]),
      client,
      atJob("machines"),
      null,
      () => {},
    );
    const marksOf = (id: string) =>
      [
        ...document.querySelectorAll(
          `[data-machine-group="local"] [data-setting="${id}"] [data-source-mark]`,
        ),
      ].map((one) => one.textContent);
    await waitFor(() => expect(marksOf(RULES_ID)).toHaveLength(1));
    expect([marksOf(RULES_ID), marksOf("notes.kept")]).toEqual([
      ["Home's, does not count here"],
      [],
    ]);
  });

  describe("a rule of Home's that refuses unless a more exact one allows", () => {
    const REFUSES = "Refuse, unless a more exact rule allows";
    const tiered = (rules: readonly Json[]): ListedSetting => {
      const row = rulesRow(rules, AT_HOME, itemsOf(rules, AT_HOME), null);
      return {
        ...row,
        setting: {
          ...row.setting,
          control: {
            kind: "list",
            titledBy: "pattern",
            shows: [["tier"]],
            starts: { kind: "command", tier: "allow", pattern: "" },
            fields: RULE_FIELDS.map((field) =>
              field.path[0] === "tier"
                ? {
                    ...field,
                    control: {
                      kind: "select",
                      options: [
                        { value: "allow", words: "Allow" },
                        { value: "deny", words: REFUSES },
                      ],
                    },
                  }
                : field,
            ),
          },
        },
      };
    };
    const AWAY = [rulesRow([], HERE, itemsOf([ls], AT_HOME), HOME)];
    const KEPT_WHILE_HOME_IS_HERE = [
      rulesRow([make], HERE, itemsOf([make], HERE), null),
    ];
    const NOTE =
      "What Home's rules refuse stays refused here: an allow kept here does not lift it. Allow once on the card lets a single call through.";
    const noteOf = (): string | null =>
      group()!.querySelector("[data-heading-note]")?.textContent ?? null;
    const ruleWords = (): readonly string[] =>
      within(row(RULES_ID))
        .queryAllByText(/^(Allow|Refuse)/)
        .map((one) => one.textContent ?? "");

    test("is said to hold on this computer, where it is listed and beside what is kept here", async () => {
      await shownWith(AWAY, tiered([ls, rm]));
      expect([ruleWords(), noteOf()]).toEqual([
        ["Allow", `${REFUSES}. On this computer only Allow once gets past it`],
        NOTE,
      ]);
    });

    test("is not spoken of where Home has none", async () => {
      await shownWith(AWAY, tiered([ls]));
      expect([ruleWords(), noteOf()]).toEqual([["Allow"], null]);
    });

    test.each([
      [
        "where the garden above decides",
        null,
        "Refuse, unless a more exact rule of Home's allows",
      ],
      [
        "where it does not decide here",
        HOME,
        "Refuse, whatever a rule here allows",
      ],
    ] as const)(
      "says in a garden's own list where a more exact rule counts, %s",
      async (_where, passes, fromHome) => {
        const garden = gardenId("builder 1");
        const at: From = { kind: "chosen", at: garden };
        const row = tiered([rm]);
        const client = fakeClient({
          live: [],
          reachable: true,
          stream: [],
          script: {
            "settings.list": () => answered([]),
            "settings.listHere": () => answered([]),
            "tendies.settings": () =>
              answered([
                {
                  ...row,
                  chosen: true,
                  from: at,
                  passes,
                  items: [
                    ...itemsOf([rm], at),
                    ...itemsOf([rm], HERE),
                    ...itemsOf([rm], AT_HOME),
                  ],
                },
              ]),
          },
        });
        cleanup();
        await drawnIn(
          dataOn("local", LOCAL),
          client,
          gardenOpening(garden, HOME),
          null,
          () => {},
        );
        await everyRowOf(garden);
        expect(
          within(rowAt(garden, RULES_ID))
            .getAllByText(/^Refuse/)
            .map((one) => one.textContent),
        ).toEqual([
          "Refuse, unless a more exact rule here allows",
          "Refuse, unless a more exact rule on this computer allows",
          fromHome,
        ]);
      },
    );

    test("reads as it always does with Home on this computer", async () => {
      await shownWith(KEPT_WHILE_HOME_IS_HERE, tiered([ls, rm]));
      expect([ruleWords(), noteOf()]).toEqual([["Allow", REFUSES], null]);
    });
  });

  test("with nothing listed for this computer, the group is not there", async () => {
    await shownWith([]);
    expect(group()).toBeNull();
  });
});

const WORDS = "made-up-secret-words-3f9";

const secretField = (): HTMLInputElement =>
  within(row(TOKEN.id)).getByLabelText(
    `${TOKEN.label} value`,
  ) as HTMLInputElement;

const LINEAR_KEY: Declared = {
  id: "tickets.linear.token",
  heading: "Tickets",
  job: "gardens",
  label: "Linear API key",
  control: { kind: "secret" },
  default: null,
};

describe("a secret", () => {
  test("a kept one says where it is kept and what uses it and offers Replace and Remove, and a missing one draws nothing: a Tendy asks for it", async () => {
    const shown = daemon(
      [TOKEN, LINEAR_KEY],
      ALWAYS,
      ALWAYS,
      NO_PICKS,
      NOT_SERVED,
    );
    await pageIn(shown.client, dataOn("devbox", LOCAL));
    await waitFor(() =>
      expect(
        within(row(TOKEN.id)).getByText(
          "Kept on this machine · used by GitHub",
        ),
      ).toBeDefined(),
    );
    expect([
      within(row(TOKEN.id))
        .getAllByRole("button")
        .map((one) => one.getAttribute("aria-label")),
      document.querySelector(`[data-setting="${LINEAR_KEY.id}"]`),
    ]).toEqual([["Replace GitHub token", "Remove GitHub token"], null]);
  });

  test("Replace opens a password field with Keep and Cancel; Keep sends it at once and closes the field, and the page holds it nowhere", async () => {
    const shown = await connected([TOKEN]);
    expect(
      await shown.client.call("settings.secret", {
        id: SettingId.spelled(TOKEN.id),
        value: "old",
      }),
    ).toMatchObject({ kind: "done" });
    await shown.open();
    expect([mark(TOKEN.id), keptLine(TOKEN.id)]).toEqual([
      "",
      "Kept · used by GitHub",
    ]);
    await press(
      within(row(TOKEN.id)).getByRole("button", {
        name: "Replace GitHub token",
      }),
    );
    expect(secretField().type).toBe("password");
    fireEvent.change(secretField(), { target: { value: WORDS } });
    await press(within(row(TOKEN.id)).getByRole("button", { name: "Keep" }));
    await waitFor(() =>
      expect(row(TOKEN.id).querySelector("input")).toBeNull(),
    );
    expect([
      document.body.innerHTML.includes(WORDS),
      keptLine(TOKEN.id),
    ]).toEqual([false, "Kept · used by GitHub"]);
  });

  test("Cancel closes the field and sends nothing; Enter in the field saves, Escape cancels", async () => {
    const shown = await connected([TOKEN]);
    expect(
      await shown.client.call("settings.secret", {
        id: SettingId.spelled(TOKEN.id),
        value: "old",
      }),
    ).toMatchObject({ kind: "done" });
    await shown.open();
    await press(
      within(row(TOKEN.id)).getByRole("button", {
        name: "Replace GitHub token",
      }),
    );
    fireEvent.change(secretField(), { target: { value: WORDS } });
    await press(within(row(TOKEN.id)).getByRole("button", { name: "Cancel" }));
    expect(row(TOKEN.id).querySelector("input")).toBeNull();
    await press(
      within(row(TOKEN.id)).getByRole("button", {
        name: "Replace GitHub token",
      }),
    );
    expect(secretField().value).toBe("");
    await act(
      async () => void fireEvent.keyDown(secretField(), { key: "Escape" }),
    );
    expect(row(TOKEN.id).querySelector("input")).toBeNull();
    await press(
      within(row(TOKEN.id)).getByRole("button", {
        name: "Replace GitHub token",
      }),
    );
    fireEvent.change(secretField(), { target: { value: WORDS } });
    await act(
      async () => void fireEvent.keyDown(secretField(), { key: "Enter" }),
    );
    await waitFor(() =>
      expect(row(TOKEN.id).querySelector("input")).toBeNull(),
    );
    expect(keptLine(TOKEN.id)).toBe("Kept · used by GitHub");
  });

  test("a refused Replace puts the daemon's words under its row, keeps the field open and empty, and the page holds the secret nowhere", async () => {
    const shown = daemon(
      [TOKEN],
      ALWAYS,
      () =>
        refusedWrite(
          "the secret github.token was not kept: the keychain is locked",
        ),
      NO_PICKS,
      NOT_SERVED,
    );
    await openHome(shown.client);
    await press(
      within(row(TOKEN.id)).getByRole("button", {
        name: "Replace GitHub token",
      }),
    );
    fireEvent.change(secretField(), { target: { value: WORDS } });
    await press(within(row(TOKEN.id)).getByRole("button", { name: "Keep" }));
    await waitFor(() =>
      expect(within(row(TOKEN.id)).getByRole("alert").textContent).toBe(
        "the secret github.token was not kept: the keychain is locked",
      ),
    );
    expect([
      keptLine(TOKEN.id),
      secretField().value,
      document.body.innerHTML.includes(WORDS),
    ]).toEqual(["Kept · used by GitHub", "", false]);
  });
});

type Gated = { readonly client: Client; readonly open: () => void };

const gatedWrites = (inner: Client): Gated => {
  const held: (() => void)[] = [];
  return {
    client: {
      ...inner,
      call: (name, input) =>
        name === "settings.change"
          ? new Promise<void>((resolve) => held.push(resolve)).then(() =>
              inner.call(name, input),
            )
          : inner.call(name, input),
    },
    open: () => held.splice(0).forEach((resolve) => resolve()),
  };
};

describe("saving (ledger 240 #4)", () => {
  test("two edits in flight both land, each carrying its own value", async () => {
    const home = await connected([REPOSITORY]);
    const gated = gatedWrites(home.client);
    await home.open(home.home, gated.client);
    await press(
      within(row("gate.safety")).getByRole("radio", {
        name: "Lets every call through",
      }),
    );
    await letAllThrough("Home");
    const field = within(row(REPOSITORY.id)).getByRole("textbox");
    fireEvent.change(field, { target: { value: "/srv/shelf.git" } });
    await act(async () => void fireEvent.blur(field));
    await act(async () => gated.open());
    await waitFor(async () => {
      expect((await home.read(SAFETY.id)).setting.value).toBe("yolo");
      expect((await home.read(REPOSITORY.id)).setting.value).toBe(
        "/srv/shelf.git",
      );
    });
    expect(
      within(row("gate.safety"))
        .getByRole("radio", { name: "Lets every call through" })
        .getAttribute("aria-checked"),
    ).toBe("true");
  });

  test("the page prints the edit while it is in flight, and the list read back takes it over", async () => {
    const home = await connected([]);
    const gated = gatedWrites(home.client);
    await home.open(home.home, gated.client);
    await press(
      within(row("gate.safety")).getByRole("radio", {
        name: "Lets every call through",
      }),
    );
    await letAllThrough("Home");
    expect(
      within(row("gate.safety"))
        .getByRole("radio", { name: "Lets every call through" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    expect((await home.read(SAFETY.id)).setting.value).toBe("reviewing");
    await act(async () => gated.open());
    await waitFor(async () =>
      expect((await home.read(SAFETY.id)).setting.value).toBe("yolo"),
    );
    expect(
      within(row("gate.safety"))
        .getByRole("radio", { name: "Lets every call through" })
        .getAttribute("aria-checked"),
    ).toBe("true");
  });
});

describe("a list", () => {
  const NOTES: Declared = {
    id: "agents.notes",
    heading: "Agents",
    job: "gardens",
    label: "Notes",
    control: {
      kind: "list",
      titledBy: "says",
      shows: [],
      starts: { says: "" },
      fields: [
        {
          path: ["says"],
          label: "Says",
          control: { kind: "text", trims: false },
          when: null,
        },
      ],
    },
    default: [{ says: "Keep it short." }],
  };
  const RUN = {
    says: "Run the tests.",
    grants: { kind: "allow", on: "command", pattern: "bun test*" },
    role: null,
    until: "2099-01-01T00:00:00.000Z",
  };
  const READ = {
    says: "Read the docs.",
    grants: { kind: "allow", on: "read", pattern: "/docs/*" },
    role: null,
    until: "2099-01-01T00:00:00.000Z",
  };
  const DEPLOY = {
    says: "Never deploy.",
    grants: { kind: "refuse", on: "command", pattern: "deploy*" },
    role: null,
    until: "2099-01-01T00:00:00.000Z",
  };

  const items = (shown: HTMLElement): readonly HTMLElement[] =>
    within(shown).queryAllByRole("listitem");

  const seen = (
    shown: HTMLElement,
  ): readonly (readonly [string, string, boolean])[] =>
    items(shown).map((item) => [
      unmarked(item.querySelector("[data-record-title]")),
      item.querySelector("[data-source-mark]")?.textContent ?? "",
      within(item).queryByRole("button", { name: /^Remove / }) !== null,
    ]);

  test("with no item it is the label and Add, and no rows", async () => {
    await openHome(atHome([DECISIONS], ALWAYS).client);
    expect(within(row(DECISIONS.id)).getByText(DECISIONS.label)).toBeDefined();
    expect(
      within(row(DECISIONS.id)).getByRole("button", { name: "Add" }),
    ).toBeDefined();
    expect(items(row(DECISIONS.id))).toEqual([]);
  });

  test("Home's own items are rows titled by the declared field, with no mark of where they come from, each with Remove, and each opens to edit", async () => {
    const shown = await connected([DECISIONS]);
    await shown.set(DECISIONS.id, [RUN, READ]);
    await shown.open();
    expect(seen(row(DECISIONS.id))).toEqual([
      ["Run the tests.", "", true],
      ["Read the docs.", "", true],
    ]);
    expect(
      within(row(DECISIONS.id)).getByRole("button", { name: "Run the tests." }),
    ).toBeDefined();
  });

  test("items chosen above say where they come from, and have neither Remove nor an edit", async () => {
    const shown = await connected([DECISIONS], 1);
    await shown.set(DECISIONS.id, [RUN]);
    await shown.open(shown.builder);
    expect(seen(rowAt(shown.builder, DECISIONS.id))).toEqual([
      ["Run the tests.", "as Home", false],
    ]);
    expect(
      within(rowAt(shown.builder, DECISIONS.id)).queryByRole("button", {
        name: "Run the tests.",
      }),
    ).toBeNull();
  });

  test("mixed, the garden's own come first, then each garden above, nearest first, then the default's", async () => {
    const shown = await connected([NOTES], 2);
    await shown.set(NOTES.id, [{ says: "From Home." }]);
    await shown.set(NOTES.id, [{ says: "From the builder." }], shown.builder);
    await shown.set(NOTES.id, [{ says: "Mine." }], shown.inner);
    await shown.open(shown.inner);
    expect(seen(row(NOTES.id))).toEqual([
      ["Mine.", "set here", true],
      ["From the builder.", "as builder 1", false],
      ["From Home.", "as Home", false],
      ["Keep it short.", "as Home", false],
    ]);
  });

  test("a row with no such field is titled by its item as compact JSON", async () => {
    const shown = await connected([NOTES]);
    await shown.set(NOTES.id, [{ grants: { kind: "readOnlyGit" } }, 7]);
    await shown.open();
    expect(seen(row(NOTES.id)).map(([title]) => title)).toEqual([
      '{"grants":{"kind":"readOnlyGit"}}',
      "7",
      "Keep it short.",
    ]);
  });

  test("rules a garden keeps in their older shape are the rows they mean, each with Remove, and two sentences say they replace Home's today and that once saved Home's apply here too; at Home nothing is said", async () => {
    const RULES_FIELDS: readonly ItemField[] = [
      {
        path: ["pattern"],
        label: "Pattern",
        control: { kind: "text", trims: false },
        when: null,
      },
    ];
    const control: Control = {
      kind: "list",
      titledBy: "pattern",
      shows: [],
      starts: { pattern: "" },
      fields: RULES_FIELDS,
    };
    const older = { bash: { allow: ["ls"], deny: ["rm *"] } };
    const rows = [
      { kind: "command", tier: "allow", pattern: "ls" },
      { kind: "command", tier: "deny", pattern: "rm *" },
    ];
    const listedAt = (at: TendyId, above: From): ListedSetting[] => [
      {
        setting: {
          id: SettingId.spelled("safety-rules.rules"),
          path: [],
          label: "The rules Safety judges every call by",
          control,
          value: older,
        },
        heading: "Safety rules",
        job: tendJobListed("safety"),
        chosen: true,
        from: { kind: "chosen", at },
        above,
        critical: null,
        passes: null,
        aboveValue: [],
        default: [],
        items: rows.map((value): ListItem => ({
          value,
          from: { kind: "chosen", at },
        })),
      },
    ];
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered(listedAt(HOME, { kind: "default" })),
        "tendies.settings": () =>
          answered(listedAt(BUILDER, { kind: "chosen", at: HOME })),
      },
    });
    const REPLACES =
      "These rules replace the ones from Home today. Once they are saved, the ones from Home apply here too.";
    await openGarden(client, "builder 1");
    const onGarden = [
      seen(rowAt(BUILDER, "safety-rules.rules")),
      within(rowAt(BUILDER, "safety-rules.rules")).queryByText(REPLACES) !==
        null,
      rowAt(BUILDER, "safety-rules.rules").textContent?.includes("bash") ??
        true,
    ];
    cleanup();
    await openHome(client);
    expect(onGarden).toEqual([
      [
        ["ls", "set here", true],
        ["rm *", "set here", true],
      ],
      true,
      false,
    ]);
    expect([
      seen(row("safety-rules.rules")).length,
      within(row("safety-rules.rules")).queryByText(REPLACES),
    ]).toEqual([2, null]);
  });

  test("a garden's Safety rules say once that they add to the rules of the place above and cannot loosen them, naming that place, whether it is Home, a garden, or a garden keeping older-shape rules; never at Home, never with nothing chosen above, and never beside the sentence that older rules replace what is above", async () => {
    const control: Control = {
      kind: "list",
      titledBy: "pattern",
      shows: [],
      starts: { pattern: "" },
      fields: [
        {
          path: ["pattern"],
          label: "Pattern",
          control: { kind: "text", trims: false },
          when: null,
        },
      ],
    };
    const rows = [{ kind: "command", tier: "allow", pattern: "ls" }];
    const older = { bash: { allow: ["ls"] } };
    const listedAt = (
      at: TendyId,
      above: From,
      value: Json,
    ): ListedSetting[] => [
      {
        setting: {
          id: SettingId.spelled("safety-rules.rules"),
          path: [],
          label: "The rules Safety judges every call by",
          control,
          value,
        },
        heading: "Safety rules",
        job: tendJobListed("safety"),
        chosen: true,
        from: { kind: "chosen", at },
        above,
        critical: null,
        passes: null,
        aboveValue: [],
        default: [],
        items: rows.map((one): ListItem => ({
          value: one,
          from: { kind: "chosen", at },
        })),
      },
    ];
    const adds = (shown: HTMLElement): readonly string[] =>
      within(shown)
        .queryAllByText(/^These rules add to /)
        .map((line) => line.textContent ?? "");
    const said = async (
      section: string,
      above: From,
      values: ReadonlyMap<TendyId, Json>,
    ): Promise<readonly [readonly string[], boolean]> => {
      const client = fakeClient({
        live: [],
        reachable: true,
        stream: [],
        script: {
          "settings.list": () =>
            answered(listedAt(HOME, { kind: "default" }, rows)),
          "tendies.settings": ({ tendy }) =>
            answered(listedAt(tendy, above, values.get(tendy) ?? rows)),
        },
      });
      await openGarden(client, section);
      const there = rowAt(gardenId(section), "safety-rules.rules");
      const seenThere = [
        adds(there),
        there.textContent!.includes("These rules replace"),
      ] as const;
      cleanup();
      return seenThere;
    };
    const atHome = async (): Promise<readonly string[]> => {
      const client = fakeClient({
        live: [],
        reachable: true,
        stream: [],
        script: {
          "settings.list": () =>
            answered(listedAt(HOME, { kind: "default" }, rows)),
        },
      });
      await openHome(client);
      return adds(row("safety-rules.rules"));
    };
    const underHome = await said(
      "builder 1",
      { kind: "chosen", at: HOME },
      new Map(),
    );
    const underGarden = await said(
      "fixer 2",
      { kind: "chosen", at: BUILDER },
      new Map(),
    );
    const underOlder = await said(
      "fixer 2",
      { kind: "chosen", at: BUILDER },
      new Map([[BUILDER, older]]),
    );
    const ownOlder = await said(
      "builder 1",
      { kind: "chosen", at: HOME },
      new Map([[BUILDER, older]]),
    );
    const nothingAbove = await said(
      "builder 1",
      { kind: "default" },
      new Map(),
    );
    expect([
      underHome,
      underGarden,
      underOlder,
      ownOlder,
      nothingAbove,
      await atHome(),
    ]).toEqual([
      [["These rules add to Home's and cannot loosen them."], false],
      [["These rules add to builder 1's and cannot loosen them."], false],
      [["These rules add to builder 1's and cannot loosen them."], false],
      [[], true],
      [[], false],
      [],
    ]);
  });

  test("rules a garden keeps in an older shape that cannot be read are one sentence that says so and a press that removes them, and no JSON", async () => {
    const control: Control = {
      kind: "list",
      titledBy: "pattern",
      shows: [],
      starts: { pattern: "" },
      fields: [
        {
          path: ["pattern"],
          label: "Pattern",
          control: { kind: "text", trims: false },
          when: null,
        },
      ],
    };
    const broken = { bash: "shred *" };
    const garden = await connected(
      [
        {
          id: "safety-rules.rules",
          heading: "Safety rules",
          job: "safety",
          label: "The rules Safety judges every call by",
          control,
          default: [],
        },
      ],
      1,
    );
    await garden.set("safety-rules.rules", broken, garden.builder);
    const kept = await garden.read("safety-rules.rules", garden.builder);
    const legacy = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "tendies.settings": () =>
          answered([{ ...kept, setting: { ...kept.setting, value: broken } }]),
      },
    });
    await garden.open(garden.builder, {
      ...garden.client,
      call: (name, input) =>
        name === "tendies.settings"
          ? legacy.call(name, input)
          : garden.client.call(name, input),
    });
    const rules = rowAt(garden.builder, "safety-rules.rules");
    const shown = [
      rules.textContent?.includes("{") ?? true,
      within(rules).queryByText(
        "These rules cannot be read, because they were kept in an older shape that holds something other than rules.",
      ) !== null,
      items(rules).length,
    ];
    await press(
      within(rules).getByRole("button", {
        name: "Remove these rules",
      }),
    );
    expect(shown).toEqual([false, true, 0]);
    await waitFor(async () =>
      expect(
        (await garden.read("safety-rules.rules", garden.builder)).chosen,
      ).toBe(false),
    );
  });

  test("beside Remove these rules on rules that cannot be read, a sentence says every call is refused until then and whose rules apply once they are gone", async () => {
    const control: Control = {
      kind: "list",
      titledBy: "pattern",
      shows: [],
      starts: { pattern: "" },
      fields: [
        {
          path: ["pattern"],
          label: "Pattern",
          control: { kind: "text", trims: false },
          when: null,
        },
      ],
    };
    const broken = { bash: "shred *" };
    const listedUnder = (above: From): ListedSetting[] => [
      {
        setting: {
          id: SettingId.spelled("safety-rules.rules"),
          path: [],
          label: "The rules Safety judges every call by",
          control,
          value: broken,
        },
        heading: "Safety rules",
        job: tendJobListed("safety"),
        chosen: true,
        from: { kind: "chosen", at: BUILDER },
        above,
        critical: null,
        passes: null,
        aboveValue: [],
        default: [],
        items: [{ value: broken, from: { kind: "chosen", at: BUILDER } }],
      },
    ];
    const said = async (above: From): Promise<readonly boolean[]> => {
      const client = fakeClient({
        live: [],
        reachable: true,
        stream: [],
        script: {
          "settings.list": () => answered([]),
          "tendies.settings": () => answered(listedUnder(above)),
        },
      });
      await openGarden(client, "builder 1");
      const shown = [
        within(row("safety-rules.rules")).queryByText(
          "Until they are removed, every call here is refused. Once they are removed, the rules from Home apply here.",
        ) !== null,
        within(row("safety-rules.rules")).queryByText(
          "Until they are removed, every call here is refused. Once they are removed, no rules apply here, so Safety asks the reviewer about every call.",
        ) !== null,
      ];
      cleanup();
      return shown;
    };
    expect([
      await said({ kind: "chosen", at: HOME }),
      await said({ kind: "default" }),
    ]).toEqual([
      [true, false],
      [false, true],
    ]);
  });

  const entry = (id: string): HTMLElement =>
    row(id).querySelector("[data-list-entry]") as HTMLElement;

  const typed = (id: string, label: string): HTMLInputElement =>
    within(entry(id)).getByRole("textbox", { name: label }) as HTMLInputElement;

  const type = (id: string, label: string, value: string): void =>
    void fireEvent.change(typed(id, label), { target: { value } });

  const word = (id: string, label: string): string =>
    within(entry(id)).getByRole("button", { name: label }).textContent ?? "";

  const pick = async (
    id: string,
    label: string,
    option: string,
  ): Promise<void> => {
    openMenu(within(entry(id)).getByRole("button", { name: label }));
    const item = await waitFor(() => {
      const found = [...document.querySelectorAll("[role=menuitem]")].find(
        (one) => one.textContent === option,
      );
      expect(found).toBeDefined();
      return found as HTMLElement;
    });
    await press(item);
  };

  const until = (id: string): HTMLInputElement =>
    within(entry(id)).getByLabelText("Until") as HTMLInputElement;

  const WORDS: Readonly<Record<string, string>> = {
    allow: "Allow",
    refuse: "Refuse",
    command: "Commands",
    read: "File reads",
  };

  const fill = async (id: string, decision: typeof RUN): Promise<void> => {
    type(id, "Says", decision.says);
    await press(
      within(entry(id)).getByRole("radio", {
        name: WORDS[decision.grants.kind],
      }),
    );
    await pick(id, "On", WORDS[decision.grants.on]!);
    type(id, "Pattern", decision.grants.pattern);
    fireEvent.change(until(id), {
      target: { value: decision.until.slice(0, 16) },
    });
  };

  test("Add draws each field of a new item by its kind, as the item starts, and nothing as JSON: Save sends the garden's own items whole with the new one last, Cancel sends nothing", async () => {
    const shown = await connected([DECISIONS]);
    await shown.set(DECISIONS.id, [RUN]);
    await shown.open();
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Add" }));
    expect(
      within(row(DECISIONS.id)).getByRole("group", {
        name: `New item for ${DECISIONS.label}`,
      }),
    ).toBeDefined();
    expect([
      typed(DECISIONS.id, "Says").value,
      typed(DECISIONS.id, "Pattern").value,
      word(DECISIONS.id, "On"),
      word(DECISIONS.id, "Role"),
      until(DECISIONS.id).value,
    ]).toEqual(["", "", "Commands", "Every role", ""]);
    expect(
      within(entry(DECISIONS.id))
        .getByRole("radio", { name: "Allow" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    expect(entry(DECISIONS.id).querySelector("textarea")).toBeNull();
    await press(
      within(row(DECISIONS.id)).getByRole("button", { name: "Cancel" }),
    );
    expect(entry(DECISIONS.id)).toBeNull();
    expect((await shown.read(DECISIONS.id)).setting.value).toEqual([RUN]);
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Add" }));
    await fill(DECISIONS.id, DEPLOY);
    await press(
      within(row(DECISIONS.id)).getByRole("button", { name: "Save" }),
    );
    await waitFor(() =>
      expect(seen(row(DECISIONS.id)).map(([title]) => title)).toEqual([
        "Run the tests.",
        "Never deploy.",
      ]),
    );
    expect((await shown.read(DECISIONS.id)).setting.value).toEqual([
      RUN,
      DEPLOY,
    ]);
  });

  test("a decision's role is picked from the roles Tend has, by their names, or left as every role", async () => {
    const shown = await connected([DECISIONS]);
    await shown.open();
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Add" }));
    await fill(DECISIONS.id, RUN);
    await pick(DECISIONS.id, "Role", "Fixer");
    expect(word(DECISIONS.id, "Role")).toBe("Fixer");
    await press(
      within(row(DECISIONS.id)).getByRole("button", { name: "Save" }),
    );
    await waitFor(async () =>
      expect((await shown.read(DECISIONS.id)).setting.value).toEqual([
        { ...RUN, role: "fixer" },
      ]),
    );
  });

  test("a field of an item kept as JSON is drawn as its code with no box to type into, and Save sends it as it was", async () => {
    const SHAPES: Declared = {
      id: "agents.shapes",
      heading: "Agents",
      job: "gardens",
      label: "Shapes",
      control: {
        kind: "list",
        titledBy: "name",
        shows: [],
        starts: { name: "", shape: { columns: 2 } },
        fields: [
          {
            path: ["name"],
            label: "Name",
            control: { kind: "text", trims: false },
            when: null,
          },
          {
            path: ["shape"],
            label: "Shape",
            control: { kind: "json" },
            when: null,
          },
        ],
      },
      default: [],
    };
    const shown = await connected([SHAPES]);
    await shown.open();
    await press(within(row(SHAPES.id)).getByRole("button", { name: "Add" }));
    const shape = entry(SHAPES.id).querySelector<HTMLElement>(
      '[data-field="shape"]',
    )!;
    const drawn = [
      shape.querySelector("[data-code-line] code")?.textContent,
      within(shape).queryByRole("textbox"),
    ];
    type(SHAPES.id, "Name", "wide");
    await press(within(row(SHAPES.id)).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(seen(row(SHAPES.id)).map(([title]) => title)).toEqual(["wide"]),
    );
    expect([drawn, (await shown.read(SHAPES.id)).setting.value]).toEqual([
      ['{"columns":2}', null],
      [{ name: "wide", shape: { columns: 2 } }],
    ]);
  });

  test("on a phone every press and choice of a Safety rule being added, and the presses down the side, are as tall as the foot's presses", async () => {
    const shown = atHome([DECISIONS], ALWAYS);
    await openHome(shown.client);
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Add" }));
    expect(
      shortOnAPhone(document.querySelector<HTMLElement>("[data-settings]")!),
    ).toEqual([]);
  });

  test("a whole new item the daemon refuses is said under the item, which stays open with what was chosen; a later good save closes it and clears the words", async () => {
    const REFUSED =
      'safety-rules.decisions cannot take that value: "Run the tests." (item 1) is not a decision: refuse needs no pattern';
    const shown = await connected([DECISIONS]);
    const refused = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: { "settings.change": () => refusedWrite(REFUSED) },
    });
    await shown.open(shown.home, {
      ...shown.client,
      call: (name, input) =>
        name === "settings.change" &&
        JSON.stringify(input).includes('"kind":"refuse"')
          ? refused.call(name, input)
          : shown.client.call(name, input),
    });
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Add" }));
    await fill(DECISIONS.id, {
      ...RUN,
      grants: { ...RUN.grants, kind: "refuse" },
    });
    await press(
      within(row(DECISIONS.id)).getByRole("button", { name: "Save" }),
    );
    await waitFor(() =>
      expect(within(entry(DECISIONS.id)).getByRole("alert").textContent).toBe(
        REFUSED,
      ),
    );
    expect(within(row(DECISIONS.id)).getAllByRole("alert")).toHaveLength(1);
    expect(
      within(entry(DECISIONS.id))
        .getByRole("radio", { name: "Refuse" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    expect(items(row(DECISIONS.id))).toEqual([]);
    await press(
      within(entry(DECISIONS.id)).getByRole("radio", { name: "Allow" }),
    );
    await press(
      within(row(DECISIONS.id)).getByRole("button", { name: "Save" }),
    );
    await waitFor(() =>
      expect(seen(row(DECISIONS.id)).map(([title]) => title)).toEqual([
        "Run the tests.",
      ]),
    );
    expect([
      entry(DECISIONS.id) === null,
      within(row(DECISIONS.id)).queryByRole("alert") === null,
    ]).toEqual([true, true]);
    expect((await shown.read(DECISIONS.id)).setting.value).toEqual([RUN]);
  });

  test("a new decision saved with Until left empty sends nothing, and Until says to choose when it ends in words for its picker, not the daemon's", async () => {
    const shown = await connected([DECISIONS]);
    await shown.open();
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Add" }));
    type(DECISIONS.id, "Says", RUN.says);
    type(DECISIONS.id, "Pattern", RUN.grants.pattern);
    await act(
      async () =>
        void fireEvent.keyDown(typed(DECISIONS.id, "Pattern"), {
          key: "Enter",
        }),
    );
    const said = [
      ...entry(DECISIONS.id).querySelectorAll("[data-field-said]"),
    ].map((one) => [
      one.closest("[data-field]")!.getAttribute("data-field"),
      one.textContent,
    ]);
    expect([
      (await shown.read(DECISIONS.id)).setting.value,
      said,
      within(row(DECISIONS.id)).queryByRole("alert"),
    ]).toEqual([[], [["until", "Choose a date and a time."]], null]);
    fireEvent.change(until(DECISIONS.id), {
      target: { value: RUN.until.slice(0, 16) },
    });
    expect(
      entry(DECISIONS.id).querySelectorAll("[data-field-said]"),
    ).toHaveLength(0);
    await press(
      within(row(DECISIONS.id)).getByRole("button", { name: "Save" }),
    );
    await waitFor(async () =>
      expect((await shown.read(DECISIONS.id)).setting.value).toEqual([RUN]),
    );
  });

  test("an own item that the daemon refuses says why under it and stays open with what was typed", async () => {
    const REFUSED =
      'safety-rules.decisions cannot take that value: "Read the docs." (item 2) is not a decision: grants.pattern needs a pattern';
    const shown = await connected([DECISIONS]);
    await shown.set(DECISIONS.id, [RUN, READ]);
    await shown.open(shown.home, refusingChange(shown.client, REFUSED));
    await press(
      within(row(DECISIONS.id)).getByRole("button", { name: "Read the docs." }),
    );
    type(DECISIONS.id, "Pattern", " ");
    await press(
      within(row(DECISIONS.id)).getByRole("button", { name: "Save" }),
    );
    await waitFor(() =>
      expect(within(entry(DECISIONS.id)).getByRole("alert").textContent).toBe(
        REFUSED,
      ),
    );
    expect(typed(DECISIONS.id, "Pattern").value).toBe(" ");
    expect([
      items(row(DECISIONS.id)).length,
      items(row(DECISIONS.id))[1]!.contains(entry(DECISIONS.id)),
      within(row(DECISIONS.id)).getAllByRole("alert").length,
    ]).toEqual([2, true, 1]);
  });

  test("a new item that waits for a link is not refused: the item closes and the list says what waits and for which link", async () => {
    const shown = atHome([DECISIONS], () => waiting("call-9", "devbox"));
    await openHome(shown.client);
    await press(within(row(DECISIONS.id)).getByRole("button", { name: "Add" }));
    await fill(DECISIONS.id, RUN);
    await press(
      within(row(DECISIONS.id)).getByRole("button", { name: "Save" }),
    );
    await waitFor(() =>
      expect(within(row(DECISIONS.id)).getByRole("status").textContent).toBe(
        "A setting for Home waits for the link to devbox.",
      ),
    );
    expect([
      entry(DECISIONS.id) === null,
      within(row(DECISIONS.id)).queryByRole("alert") === null,
    ]).toEqual([true, true]);
  });

  test("Remove sends the garden's own items whole without that one, and removing the last clears the garden's own so the row reads as Home; items from above are never sent", async () => {
    const shown = await connected([DECISIONS], 1);
    await shown.set(DECISIONS.id, [DEPLOY]);
    await shown.set(DECISIONS.id, [RUN, READ], shown.builder);
    await shown.open(shown.builder);
    const decisions = (): HTMLElement => rowAt(shown.builder, DECISIONS.id);
    await press(
      within(items(decisions())[0]!).getByRole("button", { name: /^Remove / }),
    );
    await waitFor(() =>
      expect(seen(decisions())).toEqual([
        ["Read the docs.", "set here", true],
        ["Never deploy.", "as Home", false],
      ]),
    );
    await press(
      within(items(decisions())[0]!).getByRole("button", { name: /^Remove / }),
    );
    await waitFor(() =>
      expect(seen(decisions())).toEqual([["Never deploy.", "as Home", false]]),
    );
    expect(markOf(decisions())).toBe("as Home");
    expect(await shown.read(DECISIONS.id, shown.builder)).toMatchObject({
      chosen: false,
      setting: { value: [DEPLOY] },
    });
  });

  test("an own item opens to its fields as it was kept: Save sends the garden's own items whole with that one changed, Cancel sends nothing", async () => {
    const shown = await connected([DECISIONS]);
    await shown.set(DECISIONS.id, [RUN, READ]);
    await shown.open();
    await press(
      within(row(DECISIONS.id)).getByRole("button", { name: "Read the docs." }),
    );
    expect([
      typed(DECISIONS.id, "Says").value,
      word(DECISIONS.id, "On"),
      typed(DECISIONS.id, "Pattern").value,
      until(DECISIONS.id).value,
    ]).toEqual(["Read the docs.", "File reads", "/docs/*", "2099-01-01T00:00"]);
    await press(
      within(row(DECISIONS.id)).getByRole("button", { name: "Cancel" }),
    );
    expect((await shown.read(DECISIONS.id)).setting.value).toEqual([RUN, READ]);
    await press(
      within(row(DECISIONS.id)).getByRole("button", { name: "Read the docs." }),
    );
    const changed = { ...READ, says: "Read the docs and the notes." };
    type(DECISIONS.id, "Says", changed.says);
    await press(
      within(row(DECISIONS.id)).getByRole("button", { name: "Save" }),
    );
    await waitFor(() =>
      expect(seen(row(DECISIONS.id)).map(([title]) => title)).toEqual([
        "Run the tests.",
        "Read the docs and the notes.",
      ]),
    );
    expect((await shown.read(DECISIONS.id)).setting.value).toEqual([
      RUN,
      changed,
    ]);
  });

  const drawn = (id: string): readonly string[] =>
    [...entry(id).querySelectorAll("[data-field]")].map(
      (one) => one.getAttribute("data-field") ?? "",
    );

  test("On and Pattern are drawn only while it allows or refuses: read-only git hides them, and what they held is kept as it was", async () => {
    const shown = await connected([DECISIONS]);
    await shown.set(DECISIONS.id, [RUN]);
    await shown.open();
    await press(
      within(row(DECISIONS.id)).getByRole("button", { name: "Run the tests." }),
    );
    expect(drawn(DECISIONS.id)).toEqual([
      "says",
      "grants.kind",
      "grants.on",
      "grants.pattern",
      "role",
      "until",
    ]);
    await press(
      within(entry(DECISIONS.id)).getByRole("radio", { name: "Read-only git" }),
    );
    expect(drawn(DECISIONS.id)).toEqual([
      "says",
      "grants.kind",
      "role",
      "until",
    ]);
    expect([
      within(entry(DECISIONS.id)).queryByRole("button", { name: "On" }),
      within(entry(DECISIONS.id)).queryByRole("textbox", { name: "Pattern" }),
    ]).toEqual([null, null]);
    await press(
      within(entry(DECISIONS.id)).getByRole("radio", { name: "Refuse" }),
    );
    expect([
      word(DECISIONS.id, "On"),
      typed(DECISIONS.id, "Pattern").value,
    ]).toEqual(["Commands", "bun test*"]);
    await press(
      within(entry(DECISIONS.id)).getByRole("radio", { name: "Read-only git" }),
    );
    await press(
      within(row(DECISIONS.id)).getByRole("button", { name: "Save" }),
    );
    await waitFor(async () =>
      expect((await shown.read(DECISIONS.id)).setting.value).toEqual([
        { ...RUN, grants: { ...RUN.grants, kind: "readOnlyGit" } },
      ]),
    );
  });

  test("a decision kept before its fields were declared, with no place for some of them, opens, is drawn, and is written back as it was where nothing was changed", async () => {
    const GIT = {
      says: "Read-only git.",
      grants: { kind: "readOnlyGit" },
      role: "builder",
      until: "2099-01-01T00:00:00.000Z",
    };
    const shown = await connected([DECISIONS]);
    await shown.set(DECISIONS.id, [GIT]);
    await shown.open();
    await press(
      within(row(DECISIONS.id)).getByRole("button", { name: "Read-only git." }),
    );
    expect([
      within(entry(DECISIONS.id))
        .getByRole("radio", { name: "Read-only git" })
        .getAttribute("aria-checked"),
      word(DECISIONS.id, "Role"),
    ]).toEqual(["true", "Builder"]);
    await press(
      within(row(DECISIONS.id)).getByRole("button", { name: "Save" }),
    );
    await waitFor(async () =>
      expect((await shown.read(DECISIONS.id)).setting.value).toEqual([GIT]),
    );
  });
});

describe("a linked machine's own section (from CredentialSettings.tsx)", () => {
  const ACCOUNTS = [
    {
      program: "far-pi",
      shown: "Pi",
      adapter: "pi",
      takes: "tag",
      underWay: [],
      signsIn: "none",
      accounts: [
        { kind: "own", spent: null },
        { kind: "tag", name: "team", reset: null, spent: null },
      ],
    },
  ];

  const linked = (devbox: "answers" | "away") => {
    const away = (name: string): Frame =>
      failed(
        503,
        "machine",
        `the link to devbox is down, so ${name} got no answer`,
      );
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([]),
        "settings.listHere": () => answered([]),
        "accounts.list": ({ machine }) =>
          machine === "devbox" && devbox === "away"
            ? away("accounts.list")
            : answered(machine === "devbox" ? ACCOUNTS : []),
        "settings.listOn": () =>
          devbox === "away"
            ? away("settings.listOn")
            : answered([
                listedOn(REPOSITORY, null, false),
                listedOn(TOKEN, null, true),
              ]),
        "settings.changeOn": () =>
          refusedWrite("The mirror is read-only on devbox"),
        "mcpProxy.list": () => answered([]),
      },
    });
    return {
      client,
      accountsRead: () =>
        client.calls
          .filter((call) => call.name === "accounts.list")
          .map((call) => call.input),
    };
  };

  const WITH_DEVBOX = dataOn("local", [{ value: "devbox", label: "devbox" }]);

  const openOn = async (client: Client) =>
    drawnIn(WITH_DEVBOX, client, AT_THE_TOP, null, () => {});

  test("Machines holds This machine's own settings under its name, then each linked machine under its name with its own settings after it", async () => {
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([]),
        "settings.listHere": () =>
          answered([
            listedOn(SOUND, null, false),
            {
              ...listedOn(SOUND, null, false),
              heading: "Tend",
              setting: {
                ...listedOn(SOUND, null, false).setting,
                id: SettingId.spelled("agents.loud"),
                label: "Loud",
              },
            },
          ]),
        "settings.listOn": () => answered([listedOn(REPOSITORY, null, false)]),
        "accounts.list": () => answered([]),
        "mcpProxy.list": () => answered([]),
      },
    });
    await openOn(client);
    await waitFor(() => expect(row(REPOSITORY.id)).not.toBeNull());
    const groups = [
      ...document.querySelectorAll(
        '[data-settings-section="machines"] [data-machine-group]',
      ),
    ].map((group) => [
      group.querySelector("[data-machine-row] [data-row-label]")?.firstChild
        ?.textContent,
      [...group.querySelectorAll("[data-setting]")].map((one) =>
        one.getAttribute("data-setting"),
      ),
    ]);
    expect([
      [...section("Machines").querySelectorAll("h3")].map(
        (one) => one.textContent,
      ),
      groups,
      section("Machines").querySelectorAll("[data-settings-card]").length,
    ]).toEqual([
      ["Phone"],
      [
        ["This machine", ["agents.loud", "agents.sound"]],
        ["devbox", [REPOSITORY.id]],
      ],
      2,
    ]);
  });

  test("one list of links answers the page: it is asked once a beat, and a linked machine's daemon row picks its own from it without asking again", async () => {
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([]),
        "settings.listHere": () =>
          answered([listedOn(LINKED, { devbox: "devbox" }, false)]),
        "settings.listOn": () => answered([]),
        "accounts.list": () => answered([]),
        "mcpProxy.list": () => answered([]),
        "machines.hosts": () => answered({ hosts: [], notes: [] }),
        "machines.links": () =>
          answered([
            linkOf(
              "devbox",
              "devbox",
              { kind: "connected" },
              { kind: "steady" },
            ),
          ]),
      },
    });
    const asked = (): number =>
      client.calls.filter((one) => one.name === "machines.links").length;
    const { clock } = await openOn(client);
    await waitFor(() =>
      expect(
        document.querySelector('[data-linked-machine="devbox"]')?.textContent,
      ).toContain("connected"),
    );
    await act(async () => clock.advance(LINKS_EVERY_MS));
    await waitFor(() => expect(asked()).toBe(2));
    const daemon = document.querySelector(
      '[data-machine-row="devbox"]',
    ) as HTMLElement;
    expect([await offeredIn(daemon, "devbox"), asked()]).toEqual([
      ["Stop", "Restart", "Move Home here"],
      2,
    ]);
    await act(async () => clock.advance(LINKS_EVERY_MS));
    await waitFor(() => expect(asked()).toBe(3));
  });

  test("on a linked machine's section, its linked machines are rows with no Remove, nothing is offered to add, and the words say machines are linked from the machine you sit at", async () => {
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([]),
        "settings.listHere": () => answered([]),
        "accounts.list": () => answered([]),
        "settings.listOn": () =>
          answered([listedOn(LINKED, { studio: "studio" }, false)]),
        "mcpProxy.list": () => answered([]),
        "machines.hosts": () => answered({ hosts: ["attic"], notes: [] }),
      },
    });
    const { view } = await openOn(client);
    await waitFor(() =>
      expect(
        document.querySelector('[data-linked-machine="studio"]'),
      ).not.toBeNull(),
    );
    const section = document.querySelector(
      "[data-linked-machines]",
    ) as HTMLElement;
    expect([
      within(section)
        .queryAllByRole("button")
        .map((one) => one.textContent),
      within(section).getByText(
        "Machines are linked from the machine you sit at, and devbox is a machine it links.",
      ).textContent !== "",
      client.calls.some((one) => one.name === "machines.hosts"),
    ]).toEqual([[], true, false]);
    expect(view.queryByRole("button", { name: "Add a machine" })).toBeNull();
  });

  test("Sign-ins shows the accounts of each machine, each asked of its own machine", async () => {
    const shown = linked("answers");
    await openOn(shown.client);
    await waitFor(() =>
      expect(document.querySelector('[data-accounts="devbox"]')).not.toBeNull(),
    );
    expect(
      document.querySelector(
        '[data-accounts="local"] [data-account-program="far-pi"]',
      ),
    ).toBeNull();
    expect(
      document.querySelector(
        '[data-accounts="devbox"] [data-account-program="far-pi"]',
      )?.textContent,
    ).toContain("team");
  });

  test("Home's Tendy's switch and keys are this Mac's own and kept to Keyboard: neither This machine nor a linked machine lists them", async () => {
    const OVERLAY_ON: Declared = {
      id: "overlay.on",
      heading: "Tend",
      job: "gardens",
      label: "Home's Tendy over your other windows",
      control: {
        kind: "select",
        options: [
          { value: "off", words: "Off" },
          { value: "on", words: "On" },
        ],
      },
      default: "off",
    };
    const OVERLAY_KEYS: Declared = {
      id: "overlay.keys",
      heading: "Tend",
      job: "gardens",
      label: "The keys that open Home's Tendy",
      control: { kind: "text", trims: true },
      default: "Control+Option+Space",
    };
    const overlaid = [
      listedOn(OVERLAY_ON, null, false),
      listedOn(OVERLAY_KEYS, null, false),
    ];
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([]),
        "settings.listHere": () =>
          answered([listedOn(SOUND, null, false), ...overlaid]),
        "settings.listOn": () =>
          answered([listedOn(REPOSITORY, null, false), ...overlaid]),
        "accounts.list": () => answered([]),
        "mcpProxy.list": () => answered([]),
      },
    });
    await openOn(client);
    await waitFor(() => expect(row(SOUND.id)).not.toBeNull());
    const listed = (): readonly boolean[] =>
      ["overlay.on", "overlay.keys"].map(
        (id) => document.querySelector(`[data-setting="${id}"]`) !== null,
      );
    await waitFor(() => expect(row(REPOSITORY.id)).not.toBeNull());
    expect(listed()).toEqual([false, false]);
  });

  test("a linked machine shows why it refused the edit; a kept secret there has no press and says where it is replaced", async () => {
    const shown = linked("answers");
    const { view } = await openOn(shown.client);
    await waitFor(() => expect(row(TOKEN.id)).not.toBeNull());
    expect(within(row(TOKEN.id)).queryByRole("button")).toBeNull();
    expect(within(row(TOKEN.id)).getByText("kept on devbox")).toBeDefined();
    expect(
      within(row(TOKEN.id)).getByText("Replaced on devbox itself."),
    ).toBeDefined();
    const text = view.getByRole("textbox", { name: REPOSITORY.label });
    await act(
      async () =>
        void fireEvent.change(text, { target: { value: "/work/tend" } }),
    );
    await act(async () => void fireEvent.blur(text));
    expect(
      await view.findByText("The mirror is read-only on devbox"),
    ).toBeDefined();
    expect(mark(REPOSITORY.id)).toBe("");
  });

  test("removing a server from devbox leaves the local connection alone", async () => {
    const daemons = await Daemons.two(composedHarness);
    running.push(daemons);
    const local = daemons.daemon(0);
    const id = SettingId.spelled("mcpProxy.servers");
    const servers = [
      { name: "notes", url: "https://notes.example.test/mcp", pinned: [] },
    ];
    for (const machine of [daemons.machine(0), daemons.machine(1)]) {
      expect(
        await local.call(
          "settings.writeOn",
          { machine, id, path: [], value: servers },
          PERSON,
        ),
      ).toMatchObject({ kind: "done" });
    }
    const { client } = linked("answers");
    await openOn({
      ...client,
      call: (name, input) =>
        name === "settings.listOn" ||
        name === "settings.changeOn" ||
        name === "mcpProxy.list"
          ? local.call(name, input, PERSON)
          : client.call(name, input),
    });
    const remote = document.querySelector<HTMLElement>(
      '[data-machine-group="devbox"]',
    )!;
    await press(
      await within(remote).findByRole("button", { name: "Remove notes" }),
    );
    const connections = async (machine: string) =>
      (await local.call("mcpProxy.list", { machine }, PERSON)).map(
        (one) => one.name,
      );
    expect(await connections(daemons.machine(1))).toEqual([]);
    expect(await connections(daemons.machine(0))).toEqual(["notes"]);
  });

  test("adding a Claude Code account on devbox asks that machine for it, and says its refusal in the form", async () => {
    const daemons = await Daemons.two(composedHarness);
    running.push(daemons);
    const local = daemons.daemon(0);
    const programs = (await local.call("settings.list", {}, PERSON)).find(
      (one) => one.setting.id === "programs",
    )!.setting;
    if (!Array.isArray(programs.value))
      throw new Error("Programs is not a list");
    const machine = daemons.machine(1);
    const claude = {
      name: "far-claude",
      kind: "claude-code",
      machine,
      executable: "/acceptance/programs/claude",
      on: true,
    };
    expect(
      await local.call(
        "settings.write",
        {
          tendy: await homeTendy(local),
          id: programs.id,
          path: [],
          value: [...programs.value, claude],
        },
        PERSON,
      ),
    ).toMatchObject({ kind: "done" });
    const { client } = linked("answers");
    const asked: unknown[] = [];
    const { view } = await openOn({
      ...client,
      call: (name, input) => {
        if (name === "accounts.add") asked.push(input);
        return name === "accounts.list" || name === "accounts.add"
          ? local.call(name, input, PERSON)
          : client.call(name, input);
      },
    });
    await waitFor(() =>
      expect(
        document.querySelector(
          '[data-accounts="devbox"] [data-account-program="far-claude"]',
        ),
      ).not.toBeNull(),
    );
    await chooseForAccount(
      view.container,
      "far-claude",
      "far-claude",
      "Add provider",
    );
    const field = view.getByRole("textbox", {
      name: "New far-claude provider name",
    });
    fireEvent.change(field, { target: { value: "night" } });
    await act(async () => void fireEvent.keyDown(field, { key: "Enter" }));
    expect(asked).toEqual([{ machine, program: "far-claude", name: "night" }]);
    await waitFor(() =>
      expect(view.container.textContent).toContain(
        "The provider night was not added",
      ),
    );
  });

  test("a linked machine's MCP servers are its own rows, asked of that machine once however often the app draws the page again", async () => {
    const MCP_PROXY: Declared = {
      id: "mcpProxy.servers",
      heading: "Tend",
      job: "gardens",
      label: "MCP servers",
      control: MCP_PROXY_SERVERS_LIST,
      default: [],
    };
    const servers = [
      { name: "notes", url: "https://notes.example.test/mcp", pinned: [] },
    ];
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "settings.list": () => answered([]),
        "settings.listHere": () => answered([]),
        "accounts.list": () => answered([]),
        "settings.listOn": () =>
          answered([
            {
              ...listedOn(MCP_PROXY, servers, false),
              items: servers.map((value) => ({
                value,
                from: { kind: "machine" },
              })),
            },
          ]),
        "mcpProxy.list": () =>
          answered(servers.map((one) => ({ ...one, signedIn: false }))),
      },
    });
    const opened = await openOn(client);
    const asked = () =>
      client.calls
        .filter((call) => call.name === "mcpProxy.list")
        .map((call) => call.input);
    await waitFor(() => expect(asked()).toEqual([{ machine: "devbox" }]));
    const again = (now: number) =>
      act(async () => void opened.movedTo(WITH_DEVBOX, now));
    await again(1_000);
    await again(2_000);
    expect(asked()).toEqual([{ machine: "devbox" }]);
  });

  test("a linked machine that does not answer shows waiting and says why on the row, with no hover-only title, and that its settings appear when it answers; nothing else is drawn", async () => {
    const { view } = await openOn(linked("away").client);
    const waiting = await view.findByText("waiting");
    const row = waiting.closest("[data-machine-waiting]")!;
    expect([
      waiting.hasAttribute("title"),
      row.querySelectorAll("[title]").length,
      within(row as HTMLElement).getByText(
        "the link to devbox is down, so settings.listOn got no answer",
      ) !== null,
      view.getByText("Its settings appear when it answers.") !== null,
      section("Machines").querySelector("[data-accounts]"),
      section("Machines").querySelector("[data-setting]"),
    ]).toEqual([false, 0, true, true, null, null]);
  });
  test("a linked machine's settings are read again when its link comes back, and what was said of the lost link goes", async () => {
    const down: Data = {
      ...WITH_DEVBOX,
      machines: WITH_DEVBOX.machines.map((one): Data["machines"][number] =>
        one.machine === "devbox"
          ? {
              kind: "notConnected",
              machine: "devbox",
              lastConnected: null,
              redials: true,
              reach: {
                kind: "down",
                since: "2026-11-11T09:12:00.000Z",
                cause: "no connection could be opened",
                alerting: false,
              },
            }
          : one,
      ),
    };
    const link = { up: false };
    const client = linked("answers").client;
    const { view, movedTo } = await drawnIn(
      down,
      {
        ...client,
        call: (name, input) =>
          name === "settings.listOn" && !link.up
            ? linked("away").client.call(name, input)
            : client.call(name, input),
      },
      AT_THE_TOP,
      null,
      () => {},
    );
    await waitFor(() =>
      expect(
        client.calls.some((call) => call.name === "settings.listHere"),
      ).toBe(true),
    );
    link.up = true;
    await act(async () => void movedTo(WITH_DEVBOX, 1_000));
    await waitFor(() =>
      expect([
        client.calls.filter((call) => call.name === "settings.listOn").length,
        view.queryByText("Its settings appear when it answers."),
      ]).toEqual([1, null]),
    );
  });

  test("in Sign-ins a linked machine out of reach is one row saying so in the off tone, as Machines says it, and its accounts are not asked for", async () => {
    const down = {
      kind: "notConnected",
      machine: "devbox",
      lastConnected: null,
      reach: {
        kind: "down",
        since: "2026-11-11T09:12:00.000Z",
        cause: "no connection could be opened",
        alerting: false,
      },
      redials: true,
    } as const;
    const away: Data = {
      ...WITH_DEVBOX,
      machines: WITH_DEVBOX.machines.map((one) =>
        one.machine === "devbox" ? down : one,
      ),
    };
    const { client, accountsRead } = linked("answers");
    await drawnIn(away, client, AT_THE_TOP, null, () => {});
    const row = await waitFor(
      () =>
        section("Sign-ins").querySelector(
          '[data-accounts-unreached="devbox"]',
        ) as HTMLElement,
    );
    const status = row.querySelector("[data-status]")!;
    expect([
      row.querySelector("[data-row-label]")?.firstChild?.textContent,
      status.textContent,
      status.getAttribute("data-tone"),
      within(section("Sign-ins")).queryByRole("alert"),
      accountsRead(),
    ]).toEqual(["devbox", "out of reach", "off", null, [{ machine: "local" }]]);
  });
});

describe("the kit", () => {
  test("Appearance and shortcuts ends with The kit, and pressing it asks for the kit page", async () => {
    const { seen } = await drawnIn(
      dataOn("local", LOCAL),
      atHome([], ALWAYS).client,
      AT_THE_TOP,
      null,
      () => {},
    );
    await press(
      within(section("Appearance and shortcuts")).getByRole("button", {
        name: /^The kit/,
      }),
    );
    expect(seen.acts.filter((act) => act.kind === "open")).toEqual([
      { kind: "open", subject: { kind: "kit" } },
    ]);
  });
});

describe("Home's Safety rules are imported whole from a file the person picks", () => {
  const OLD = {
    bash: { allow: ["ls*", "wc*"], deny: ["drop *"], check: ["hg push*"] },
    tend: { read: { allow: ["*"], denyAbsolute: ["~/.ssh/*"] } },
  };
  const picked = async (name: string, text: string): Promise<void> => {
    const input = row("safety-rules.rules").querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;
    await act(
      async () =>
        void fireEvent.change(input, {
          target: {
            files: [new File([text], name, { type: "application/json" })],
          },
        }),
    );
  };
  const original = [{ kind: "command", tier: "allow", pattern: "git *" }];
  const opened = async (why: string | null = null, depth = 0) => {
    const home = await connected([RULES], depth);
    await home.set(RULES.id, original);
    await home.open(
      home.home,
      why === null ? home.client : refusingChange(home.client, why),
    );
    return home;
  };
  const importPress = (shown: HTMLElement) =>
    within(shown).queryByRole("button", {
      name: "Import rules from a file",
    });
  const writePress = () =>
    within(row("safety-rules.rules")).queryByRole("button", {
      name: /^(Import these|Replace Home's)/,
    });
  const wideShown = (): readonly string[] =>
    [
      ...row("safety-rules.rules").querySelectorAll("[data-wide-allows] li"),
    ].map((one) => one.textContent ?? "");
  const wideGroups = (): readonly (readonly [string, readonly string[]])[] =>
    [
      ...row("safety-rules.rules").querySelectorAll(
        "[data-wide-allows] [data-wide-kind]",
      ),
    ].map(
      (group) =>
        [
          group.querySelector("p")?.textContent ?? "",
          [...group.querySelectorAll("li")].map((one) => one.textContent ?? ""),
        ] as const,
    );

  test("the rules list keeps Import next to Add in the same header", async () => {
    await opened();
    const header = importPress(row("safety-rules.rules"))!.closest<HTMLElement>(
      "[data-record-heading]",
    )!;
    expect(within(header).getByRole("button", { name: "Add" })).toBeDefined();
  });

  test("a picked file in the old shape shows what it holds and what it replaces, and only a second press writes it at Home", async () => {
    const home = await opened();
    await press(
      within(row("safety-rules.rules")).getByRole("button", {
        name: "Import rules from a file",
      }),
    );
    await picked("old-rules.json", JSON.stringify(OLD));
    await waitFor(() =>
      expect(
        within(row("safety-rules.rules")).getByText(
          "old-rules.json holds 3 rules that allow, 2 that refuse and 1 that asks the reviewer.",
        ),
      ).toBeTruthy(),
    );
    expect(
      within(row("safety-rules.rules")).queryByText(/^Importing it replaces/),
    ).toBeNull();
    expect([
      within(row("safety-rules.rules")).getByText(
        "These allow every call of what they name:",
      ).tagName,
      wideGroups(),
    ]).toEqual([
      "P",
      [
        ["Commands", ["ls*", "wc*"]],
        ["File reads", ["*"]],
      ],
    ]);
    expect((await home.read(RULES.id)).setting.value).toEqual(original);
    await press(
      within(row("safety-rules.rules")).getByRole("button", {
        name: "Replace Home's 1 rule with these 6",
      }),
    );
    expect((await home.read(RULES.id)).setting.value).toEqual([
      { kind: "command", tier: "allow", pattern: "ls*" },
      { kind: "command", tier: "allow", pattern: "wc*" },
      { kind: "command", tier: "deny", pattern: "drop *" },
      { kind: "command", tier: "check", pattern: "hg push*" },
      { kind: "read", tier: "allow", pattern: "*" },
      { kind: "read", tier: "denyAbsolute", pattern: "~/.ssh/*" },
    ]);
  });

  describe("a picked file, by what the computer the person sits at says of Home's rules", () => {
    const ONLY_REFUSE =
      "Home runs on a linked machine, so imported rules can refuse calls on your computer but allow none there.";
    const NOT_KNOWN =
      "If Home runs on a linked machine, imported rules can refuse calls on your computer but allow none there.";
    const rulesListed = (passes: TendyId | null): ListedSetting => ({
      setting: {
        id: SettingId.spelled(RULES.id),
        path: [],
        label: RULES.label,
        control: RULES.control,
        value: [],
      },
      heading: RULES.heading,
      job: tendJobListed("safety"),
      chosen: false,
      from: { kind: "default" },
      above: { kind: "default" },
      critical: null,
      passes,
      aboveValue: null,
      default: [],
      items: [],
    });
    const BOTH = [
      { value: "local", label: "the machine you sit at" },
      { value: "devbox", label: "devbox" },
    ];
    const NOT_LIFTED =
      " An allow kept there does not lift one that refuses, and only Allow once gets past it.";
    const NONE_REFUSES = { bash: { allow: ["ls*"], check: ["hg push*"] } };
    const saidIn = async (
      window: string,
      machines: readonly Machine[],
      seat: readonly ListedSetting[] | "unread",
      file: Json = OLD,
    ) => {
      const answers = () =>
        seat === "unread"
          ? failed(503, "unreachable", "it cannot be read")
          : answered(seat);
      const client = fakeClient({
        live: [],
        reachable: true,
        stream: [],
        script: {
          "settings.list": () => answered([rulesListed(null)]),
          "settings.listHere": () =>
            window === "local" ? answers() : answered([]),
          "settings.listOn": ({ machine }) =>
            machine === "local" ? answers() : answered([]),
        },
      });
      cleanup();
      await drawnIn(
        dataOn(window, machines),
        client,
        atJob("safety"),
        null,
        () => {},
      );
      await waitFor(() => expect(row(RULES.id)).not.toBeNull());
      await picked("old-rules.json", JSON.stringify(file));
      await waitFor(() => expect(writePress()).not.toBeNull());
      await act(async () => {});
      return [ONLY_REFUSE, NOT_KNOWN]
        .flatMap((words) => [words, `${words}${NOT_LIFTED}`])
        .filter((words) => within(row(RULES.id)).queryByText(words) !== null);
    };

    test.each([
      [
        "only refuse there",
        [rulesListed(HOME)],
        [`${ONLY_REFUSE}${NOT_LIFTED}`],
      ],
      ["count there as Home has them", [], []],
      [
        "are not known, as it cannot be read",
        "unread",
        [`${NOT_KNOWN}${NOT_LIFTED}`],
      ],
    ] as const)(
      "says so in its own window and in a linked machine's where they %s",
      async (_what, seat, said) => {
        expect([
          await saidIn("local", BOTH, seat),
          await saidIn("devbox", BOTH, seat),
        ]).toEqual([[...said], [...said]]);
      },
    );

    test("speaks of lifting a rule only where the file holds one that refuses unless a more exact one allows", async () => {
      expect(
        await saidIn("local", BOTH, [rulesListed(HOME)], NONE_REFUSES),
      ).toEqual([ONLY_REFUSE]);
    });

    test("says nothing of it where no machine is linked", async () => {
      expect(await saidIn("local", LOCAL, "unread")).toEqual([]);
    });
  });

  test("a file that is not JSON, or not in the old shape, is refused in words that say what was read, and nothing is written", async () => {
    const home = await opened();
    await press(
      within(row("safety-rules.rules")).getByRole("button", {
        name: "Import rules from a file",
      }),
    );
    await picked("notes.txt", "ls is fine");
    await waitFor(() =>
      expect(
        within(row("safety-rules.rules")).getByText(
          /^notes\.txt is not JSON, so no rules were read:/,
        ),
      ).toBeTruthy(),
    );
    await picked("other.json", JSON.stringify({ reviewer: {}, models: [] }));
    await waitFor(() =>
      expect(
        within(row("safety-rules.rules")).getByText(
          "other.json holds reviewer and models, and rules are read from its bash and tend sections.",
        ),
      ).toBeTruthy(),
    );
    await picked("list.json", JSON.stringify(["ls*"]));
    await waitFor(() =>
      expect(
        within(row("safety-rules.rules")).getByText(
          "list.json holds a list, and rules are read from its bash and tend sections.",
        ),
      ).toBeTruthy(),
    );
    expect([writePress(), (await home.read(RULES.id)).setting.value]).toEqual([
      null,
      original,
    ]);
  });

  test("a file that holds no rule is refused in words, with no write press", async () => {
    const home = await opened();
    await picked("empty.json", JSON.stringify({ bash: {} }));
    await waitFor(() =>
      expect(
        within(row("safety-rules.rules")).getByText(
          "empty.json holds no rules; importing it would remove every rule Home has.",
        ),
      ).toBeTruthy(),
    );
    expect([writePress(), (await home.read(RULES.id)).setting.value]).toEqual([
      null,
      original,
    ]);
  });

  test("a file the rules reader refuses is refused at the pick in the reader's words, never counted as 0, with no write press", async () => {
    const home = await opened();
    await picked("wrong.json", JSON.stringify({ bash: { allow: "x" } }));
    await waitFor(() =>
      expect(
        within(row("safety-rules.rules")).getByText(
          "wrong.json cannot be read as rules: bash.allow must be a list of patterns",
        ),
      ).toBeTruthy(),
    );
    expect([writePress(), (await home.read(RULES.id)).setting.value]).toEqual([
      null,
      original,
    ]);
  });

  test("the pick is kept until the write answers: a refused write leaves the pick and its press in place, with the refusal", async () => {
    const home = await opened("Home is busy writing other rules");
    await picked("old-rules.json", JSON.stringify(OLD));
    await press(
      await waitFor(() =>
        within(row("safety-rules.rules")).getByRole("button", {
          name: "Replace Home's 1 rule with these 6",
        }),
      ),
    );
    await waitFor(() =>
      expect(
        within(row("safety-rules.rules")).getByText(
          /Home is busy writing other rules/,
        ),
      ).toBeTruthy(),
    );
    expect([
      writePress()?.textContent,
      within(row("safety-rules.rules")).queryByText(
        "old-rules.json holds 3 rules that allow, 2 that refuse and 1 that asks the reviewer.",
      ) !== null,
    ]).toEqual(["Replace Home's 1 rule with these 6", true]);
    expect((await home.read(RULES.id)).setting.value).toEqual(original);
  });

  test("more than twelve rules that allow every call show twelve and a fold that says only how many more, never repeating the heading", async () => {
    await opened();
    const wide = Array.from({ length: 15 }, (_, n) => `tool${n} *`);
    await picked("wide.json", JSON.stringify({ bash: { allow: wide } }));
    await waitFor(() => expect(wideShown().length).toBe(12));
    expect(
      within(row("safety-rules.rules")).queryAllByText(/allow every call/)
        .length,
    ).toBe(1);
    await press(
      within(row("safety-rules.rules")).getByRole("button", {
        name: "Show 3 more",
      }),
    );
    expect(wideGroups()).toEqual([["Commands", wide]]);
  });

  test("an open fold closes again on a press of its own, with a glyph, back to twelve", async () => {
    await opened();
    const wide = Array.from({ length: 15 }, (_, n) => `tool${n} *`);
    await picked("wide.json", JSON.stringify({ bash: { allow: wide } }));
    await press(
      await waitFor(() =>
        within(row("safety-rules.rules")).getByRole("button", {
          name: "Show 3 more",
        }),
      ),
    );
    const fewer = within(row("safety-rules.rules")).getByRole("button", {
      name: "Show fewer",
    });
    expect(fewer.querySelector("svg")).not.toBeNull();
    await press(fewer);
    expect([
      wideShown().length,
      within(row("safety-rules.rules")).queryByRole("button", {
        name: "Show 3 more",
      }) !== null,
    ]).toEqual([12, true]);
  });

  test("the fold never hides a rule that allows the most: every bare * shows first, then one rule of each kind, then the file's order", async () => {
    await opened();
    const wide = Array.from({ length: 20 }, (_, n) => `tool${n} *`);
    await picked(
      "wide.json",
      JSON.stringify({
        bash: { allow: wide },
        tend: {
          mcp: { allow: ["mcp__shelf__*"] },
          web: { allow: ["*"] },
          other: { allow: ["pr-tools *"] },
          tend: { allow: ["board.*"] },
        },
      }),
    );
    await waitFor(() => expect(wideShown().length).toBe(12));
    expect(wideGroups()).toEqual([
      ["Commands", wide.slice(0, 8)],
      ["Tools of connected servers", ["mcp__shelf__*"]],
      ["Web requests", ["*"]],
      ["A program's own tools", ["pr-tools *"]],
      ["Tend's tools", ["board.*"]],
    ]);
  });

  test("more bare * rules than the fold holds are all shown before it", async () => {
    await opened();
    const kinds = ["edit", "read", "web", "mcp", "other", "tend"] as const;
    const bare = Object.fromEntries(
      kinds.map((kind) => [kind, { allow: ["*", "*"] }]),
    );
    await picked(
      "bare.json",
      JSON.stringify({
        bash: {
          allow: ["*", ...Array.from({ length: 5 }, (_, n) => `tool${n} *`)],
        },
        tend: bare,
      }),
    );
    await waitFor(() =>
      expect(wideShown().filter((one) => one === "*").length).toBe(13),
    );
  });

  test("a rule of every kind that allows every call of what it names is listed under a line naming its kind, and a narrower rule is not", async () => {
    await opened();
    const every = {
      bash: { allow: ["git *", "git status"] },
      tend: {
        other: { allow: ["pr-tools *"] },
        mcp: { allow: ["mcp__shelf__*"] },
        tend: { allow: ["board.*"] },
        read: { allow: ["*", "~/shelf/*"] },
        edit: { allow: ["*"] },
        web: { allow: ["*"] },
      },
    };
    await picked("every.json", JSON.stringify(every));
    await waitFor(() => expect(wideShown().length).toBeGreaterThan(0));
    expect(wideGroups()).toEqual([
      ["Commands", ["git *"]],
      ["File edits", ["*"]],
      ["File reads", ["*"]],
      ["Tools of connected servers", ["mcp__shelf__*"]],
      ["Web requests", ["*"]],
      ["A program's own tools", ["pr-tools *"]],
      ["Tend's tools", ["board.*"]],
    ]);
  });

  test("the import press is on Home's Safety rules only: a garden's row does not offer it", async () => {
    const home = await opened(null, 1);
    expect(importPress(row("safety-rules.rules"))).not.toBeNull();
    cleanup();
    await home.open(home.builder);
    await waitFor(() =>
      expect(rowAt(home.builder, "safety-rules.rules")).not.toBeNull(),
    );
    expect(importPress(rowAt(home.builder, "safety-rules.rules"))).toBeNull();
  });
});
