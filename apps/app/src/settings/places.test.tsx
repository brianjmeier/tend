import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import { fileURLToPath } from "node:url";

import {
  GATE_SAFETY,
  SETTINGS_TOPICS,
  tendJobId,
  topicNameOf,
  type Json,
  type ListedSetting,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import {
  OVERLAY_KEYS_DEFAULT,
  OVERLAY_KEYS_SETTING,
  OVERLAY_ON_SETTING,
} from "../../../../packages/protocol/src/overlay";
import { RESTING_APPEARANCE } from "../../test-support/appearance";
import { connectedApp } from "../../test-support/connected-app";
import { bridgeClient } from "../../../../packages/client/src/bridge";
import type { Call } from "../../../../packages/client/src/index";
import type { Data } from "../../../../packages/view/src/index";
import { inGarden } from "../../test-support/settings-page";
import { drawnShippedCalling } from "../../test-support/descriptions/seen-live";
import {
  AT_THE_TOP,
  NO_KEEPERS,
  openedFor,
  sectionCallsOf,
  type OpensAt,
} from "../descriptions/settings-port";
import type { OverlaySwitch } from "../overlay/switch";
import { SETTINGS } from "../shipped/settings";
import type { Toolkit } from "../../../../packages/tend/src/toolkit";
import {
  cleanupScratch,
  homeCallerOn,
  rpc,
  firstData,
  settingsIn,
  staticRealRolesCode,
  type Builders,
} from "../../../daemon/src/test-support/compose-harness";
import { fakeSecretStore } from "../../../daemon/src/settings/fake";
import { PERSON_ZONE } from "../../../../packages/protocol/src/snooze";
import { APPEARANCE_SETTING } from "./appearance";
import { PHONE_SETTINGS } from "./phone-section";
import { WATCH_HERE } from "./topics";

afterEach(cleanup);

const CHOSEN = { on: true, keys: OVERLAY_KEYS_DEFAULT };

const OVERLAY: OverlaySwitch = {
  chosen: () => CHOSEN,
  refused: () => null,
  choose: async () => null,
  watch: () => () => {},
};

const drawnAs = (id: string): string => {
  if (id === APPEARANCE_SETTING) return '[aria-label="Appearance"]';
  if (id === OVERLAY_ON_SETTING || id === OVERLAY_KEYS_SETTING)
    return "[data-overlay-settings]";
  if (PHONE_SETTINGS.has(id)) return "[data-phone]";
  return `[data-setting="${id}"]`;
};

const drawnPage = (
  data: Data,
  call: Call,
  opensAt: OpensAt,
  critical: "asks first" | "writes at once",
): Promise<void> =>
  act(
    async () =>
      void drawnShippedCalling(SETTINGS, data, call, {
        kind: "open",
        sections: sectionCallsOf(call),
        layout: "topics",
        appearance: RESTING_APPEARANCE,
        updates: null,
        overlay: OVERLAY,
        opensAt,
        lands: null,
        asked: 0,
        onShown: () => {},
        garden: openedFor(opensAt),
        critical,
        keepers: NO_KEEPERS,
      }),
  );

const shown = (): HTMLElement =>
  document.querySelector<HTMLElement>("[data-topic-current]")!;

const opened = async () => {
  const { client, daemons } = await connectedApp();
  const data = await daemons.daemon(0).data();
  const listed = async (
    name: "settings.list" | "settings.listHere",
  ): Promise<readonly ListedSetting[]> => {
    const rows = await client.call(name, {});
    if (!Array.isArray(rows)) throw new Error(JSON.stringify(rows));
    return rows;
  };
  const rows = [
    ...(await listed("settings.list")),
    ...(await listed("settings.listHere")),
  ];
  await drawnPage(data, client.call, AT_THE_TOP, "writes at once");
  const presses = [
    ...document.querySelectorAll<HTMLElement>(
      'nav[aria-label="Settings sections"] button',
    ),
  ];
  const open = async (name: string): Promise<void> => {
    const press = presses.find((one) => one.textContent === name);
    if (press === undefined) throw new Error(`Settings shows no ${name}`);
    await act(async () => void fireEvent.click(press));
    await waitFor(() =>
      expect(
        rows
          .filter((row) => topicNameOf(row) === name)
          .map((row) => row.setting.id)
          .filter((id) => shown().querySelector(drawnAs(id)) === null),
      ).toEqual([]),
    );
  };
  return {
    rows,
    topics: presses.map((one) => one.textContent),
    open,
    stop: () => daemons.stop(),
  };
};

test("every setting a daemon lists stands under the topic the product names for it", async () => {
  const page = await opened();
  try {
    expect(page.rows.length).toBeGreaterThan(20);
    for (const name of new Set(page.rows.map(topicNameOf)))
      await page.open(name);
  } finally {
    await page.stop();
  }
});

const SHIPPED = fileURLToPath(
  new URL("../../../../toolkits/", import.meta.url),
);

const shippedToolkits = async (): Promise<readonly Toolkit[]> =>
  Promise.all(
    [...new Bun.Glob("*/index.ts").scanSync(SHIPPED)].map(
      async (path) =>
        ((await import(SHIPPED + path)) as { readonly default: Toolkit })
          .default,
    ),
  );

const LEFT_OUT: Readonly<Record<string, string>> = {
  "first-run":
    "Tend asks the first questions once, for Home, never for a garden",
};

const clientOf = (daemon: Pick<Builders, "socket" | "app">) =>
  bridgeClient({
    call: async (name, body) => {
      const answer = await rpc(daemon, name, daemon.app, JSON.parse(body));
      return {
        kind: "answered",
        status: answer.status,
        body: JSON.stringify(answer.body),
      };
    },
    stream: () => Promise.reject(new Error("Settings reads no stream")),
  });

const press = (button: HTMLElement): Promise<void> =>
  act(async () => void fireEvent.click(button));

const drawnRows = (): readonly string[] =>
  [...shown().querySelectorAll<HTMLElement>("[data-setting]")].map(
    (row) => row.dataset["setting"]!,
  );

test("every setting a garden can hold for itself is offered once that garden is chosen", async () => {
  const { daemon } = await homeCallerOn(
    await staticRealRolesCode(),
    fakeSecretStore(),
  );
  try {
    const garden = daemon.builder;
    const listed = async (): Promise<readonly string[]> =>
      settingsIn(
        (await rpc(daemon, "tendies.settings", daemon.app, { tendy: garden }))
          .body,
      ).map((row) => row.setting.id);
    const toolkits = await shippedToolkits();
    const machine = new Set<string>(
      settingsIn(
        (await rpc(daemon, "settings.listHere", daemon.app, {})).body,
      ).map((row) => row.setting.id),
    );
    expect(machine.has("resources.queue")).toBeTrue();
    const declared = (toolkit: Toolkit): readonly string[] =>
      toolkit.settings
        .filter(
          (setting) => setting.shownOn === "page" && !machine.has(setting.id),
        )
        .map((setting) => setting.id);
    const before = await listed();
    const write = async (
      tendy: TendyId,
      id: string,
      value: Json,
    ): Promise<void> => {
      const { body } = await rpc(daemon, "settings.write", daemon.app, {
        tendy,
        id,
        path: [],
        value,
      });
      expect(body).toMatchObject({ kind: "done" });
    };
    await write(
      daemon.home,
      "roles.carry",
      toolkits
        .filter((one) => declared(one).some((id) => !before.includes(id)))
        .map(({ id }) => ({ role: "builder", toolkit: id })),
    );
    await write(garden, WATCH_HERE, true);
    const held = await listed();
    expect(held.filter((id) => machine.has(id))).toEqual([GATE_SAFETY]);
    expect(
      toolkits.flatMap(declared).filter((id) => !held.includes(id)),
    ).toEqual([]);

    const { data } = await firstData(daemon);
    const { name } = data.tendies.find((one) => one.id === garden)!;
    await drawnPage(
      data,
      clientOf(daemon).call,
      inGarden(garden),
      "writes at once",
    );
    const topics = await within(shown()).findByRole("region", {
      name: `Settings for ${name}`,
    });
    const offered = new Set(drawnRows());
    const presses = within(topics)
      .getAllByRole("button")
      .map((one) => one.querySelector("[data-row-label]")!.firstChild!);
    for (const { textContent: topic } of presses) {
      await press(
        within(
          within(shown()).getByRole("region", { name: `Settings for ${name}` }),
        ).getByRole("button", { name: new RegExp(`^${topic}`) }),
      );
      await waitFor(() => expect(drawnRows()).not.toEqual([]));
      drawnRows().forEach((id) => offered.add(id));
      await press(
        within(shown()).getByRole("button", {
          name: `${name} · Garden settings`,
        }),
      );
      await within(shown()).findByRole("region", {
        name: `Settings for ${name}`,
      });
    }
    expect(held.filter((id) => !offered.has(id))).toEqual(
      Object.keys(LEFT_OUT),
    );
  } finally {
    cleanup();
    await daemon.stop();
    await cleanupScratch();
  }
});

test("a Backyard with nothing to show is offered in Settings only while it keeps settings of its own, and is open whenever it is opened itself", async () => {
  const { daemon } = await homeCallerOn(
    await staticRealRolesCode(),
    fakeSecretStore(),
  );
  try {
    const done = async (name: string, input: Json): Promise<void> => {
      const { body } = await rpc(daemon, name, daemon.app, input);
      expect(body).toMatchObject({ kind: "done" });
    };
    const snoozed = async (until: Json): Promise<void> =>
      done("tendies.snooze", { of: daemon.builder, until, why: "" });
    await done("stored.write", { key: PERSON_ZONE, value: "UTC" });
    await snoozed({ kind: "preset", preset: "tomorrowMorning" });
    await snoozed({ kind: "awake" });
    const { data } = await firstData(daemon);
    const yard = data.backyards[0]!.garden;
    const left: Data = {
      ...data,
      tendies: data.tendies.map((one) =>
        one.id === yard ? one : { ...one, machine: "devbox" },
      ),
    };
    const alone: Data = {
      ...left,
      tendies: left.tendies.filter(
        (one) => one.parent === null || one.id === yard,
      ),
    };
    const { call } = clientOf(daemon);
    const rowsOn = async (drawn: Data): Promise<readonly string[]> => {
      cleanup();
      await drawnPage(
        drawn,
        call,
        {
          kind: "section",
          section: tendJobId("gardens"),
          topic: "gardens",
        },
        "writes at once",
      );
      const list = await within(shown()).findByRole("region", {
        name: "Choose a garden",
      });
      await act(
        async () => void (await call("tendies.settings", { tendy: yard })),
      );
      return [...list.querySelectorAll<HTMLElement>("[data-row-label]")].map(
        (one) => one.firstChild!.textContent!,
      );
    };
    const picker = () =>
      document.querySelector<HTMLSelectElement>('select[aria-label="Garden"]');
    const offered = () =>
      [...(picker()?.options ?? [])].map((one) => one.textContent);
    expect(await rowsOn(data)).toContain("Backyard");
    expect(offered()).toContain("Backyard");

    expect(await rowsOn(left)).not.toContain("Backyard");
    expect(offered()).not.toContain("Backyard");
    expect(await rowsOn(alone)).toEqual([]);
    expect([
      picker(),
      within(shown()).queryByText("No gardens yet.") !== null,
    ]).toEqual([null, true]);

    cleanup();
    await drawnPage(left, call, inGarden(yard), "writes at once");
    await within(shown()).findByRole("region", {
      name: "Settings for Backyard",
    });
    expect(picker()!.selectedOptions[0]!.textContent).toBe("Backyard");

    await done("settings.write", {
      tendy: yard,
      id: "listeners",
      path: [],
      value: "off",
    });
    expect(await rowsOn(alone)).toEqual(["Backyard"]);
    expect(within(shown()).queryByText("No gardens yet.")).toBeNull();
    await press(within(shown()).getByRole("button", { name: "Backyard" }));
    await within(shown()).findByRole("region", {
      name: "Settings for Backyard",
    });
  } finally {
    cleanup();
    await daemon.stop();
    await cleanupScratch();
  }
});

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

const TEXTS = [
  "{apps,packages,roles,toolkits}/**/*.{ts,tsx}",
  "tooling/release/*.ts",
  "{docs,apps,packages,roles,toolkits,tests}/**/*.md",
];

const NOT_TEXTS = /node_modules|^apps\/site\/|\.test\.tsx?$|\/dist\//;

const TOPIC = "\\$?\\{SETTINGS_TOPICS\\.\\w+\\}";
const LABEL = '[A-Z][^.;:`"]*';
const PLACE = `(${TOPIC}(?: [›→] ${LABEL})?|${LABEL})`;

const NAMED = [
  new RegExp(
    `(?:[Ii]n|[Ff]rom|[Uu]nder|[Oo]pen|check|[.:])(?: Tend's)? Settings(?: ›| →| under|, under|, then|,(?= (?:${TOPIC}|${LABEL} [›→] ))) ${PLACE}`,
    "g",
  ),
  new RegExp(`[Tt]end's settings, under ${PLACE}`, "g"),
  new RegExp(`under ${PLACE}(?= in Settings)`, "g"),
];

const topicWritten = (place: string): string =>
  place.replace(
    /^\$?\{SETTINGS_TOPICS\.(\w+)\}/,
    (_, key: string) =>
      (SETTINGS_TOPICS as Readonly<Record<string, string>>)[key] ?? "",
  );

const placesIn = (text: string) =>
  NAMED.flatMap((one) => [...text.matchAll(one)]).map((found) =>
    topicWritten(found[1]!),
  );

const missingDestination = async (page: Awaited<ReturnType<typeof opened>>) => {
  const places = new Set([...page.topics, "This phone"]);
  const register = (topic: string, name: string) => {
    places.add(name);
    places.add(`${topic} › ${name}`);
  };
  for (const row of page.rows) register(topicNameOf(row), row.setting.label);
  for (const topic of page.topics) {
    await page.open(topic);
    for (const heading of shown().querySelectorAll("h3"))
      register(topic, heading.textContent);
  }
  return (place: string) => {
    const path = place.replaceAll(" → ", " › ");
    const [topic, label] = path.split(" › ");
    if (label) {
      let name = label;
      while (!places.has(name) && name.includes(","))
        name = name.slice(0, name.lastIndexOf(","));
      if (places.has(name)) return !places.has(`${topic} › ${name}`);
    }
    return ![...places].some(
      (shown) =>
        path.startsWith(shown) &&
        !/^ (?:and|or) [a-z]+$/.test(path.slice(shown.length)) &&
        !/^\w/.test(path.slice(shown.length)),
    );
  };
};

test("ordinary prose after Settings is not a destination", () => {
  expect(placesIn("In Settings, Tendies read the choices.")).toEqual([]);
  expect(placesIn("In Settings, ${SETTINGS_TOPICS.machines}.")).toEqual([
    "Machines",
  ]);
});

test("directions to a named setting must give its own topic", async () => {
  const page = await opened();
  try {
    const missing = await missingDestination(page);
    const wrong = (text: string) => placesIn(text).filter(missing);
    expect(
      wrong("Open Settings › ${SETTINGS_TOPICS.machines} › Banned models."),
    ).toEqual(["Machines › Banned models"]);
    expect(wrong("Open Settings, Machines and phone › Banned models.")).toEqual(
      ["Machines and phone › Banned models"],
    );
    for (const row of page.rows.filter((one) =>
      one.setting.label.includes(","),
    )) {
      const topic = page.topics.find((name) => name !== topicNameOf(row))!;
      const path = `${topic} › ${row.setting.label}`;
      expect(wrong(`Open Settings › ${path}.`)).toEqual([path]);
    }
    expect(wrong("Open Settings › Machines › Banned models.")).toEqual([
      "Machines › Banned models",
    ]);
    expect(
      wrong("Open Settings › Programs and models › Banned models."),
    ).toEqual([]);
    expect(wrong("Open Settings › Machines and check connections.")).toEqual(
      [],
    );
    expect(wrong("Open Settings › Machines and phone.")).toEqual([
      "Machines and phone",
    ]);
  } finally {
    await page.stop();
  }
});

test("shipped Settings directions name a shown place and give listed settings their own topic", async () => {
  const page = await opened();
  try {
    const missing = await missingDestination(page);
    const said = TEXTS.flatMap((glob) => [
      ...new Bun.Glob(glob).scanSync(ROOT),
    ]).filter((path) => !NOT_TEXTS.test(path));
    const named = await Promise.all(
      said.map(async (path) => {
        const text = (await Bun.file(ROOT + path).text())
          .replaceAll("**", "")
          .replace(/\s+/g, " ");
        return placesIn(text).map((place) => [path, place] as const);
      }),
    );
    const every = named.flat();
    expect(every.length).toBeGreaterThan(10);
    expect(every.filter(([, place]) => missing(place))).toEqual([]);
  } finally {
    await page.stop();
  }
});

const landing = async () => {
  const { daemon } = await homeCallerOn(
    await staticRealRolesCode(),
    fakeSecretStore(),
  );
  const { data } = await firstData(daemon);
  const { call } = clientOf(daemon);
  const saved = async (id: string) =>
    settingsIn((await rpc(daemon, "settings.list", daemon.app, {})).body).find(
      (row) => row.setting.id === id,
    )?.setting.value;
  const stop = async () => {
    cleanup();
    await daemon.stop();
    await cleanupScratch();
  };
  try {
    await drawnPage(
      data,
      call,
      {
        kind: "section",
        section: tendJobId("pullRequests"),
        topic: "pullRequests",
      },
      "asks first",
    );
    await waitFor(() => expect(drawnRows()).toContain("pr.nothingWithoutYou"));
    return { saved, stop, here: within(shown()) };
  } catch (error) {
    await stop();
    throw error;
  }
};

const answerPolicy = async (name: "Change" | "Cancel") => {
  const dialog = await within(document.body).findByRole("alertdialog");
  await press(within(dialog).getByRole("button", { name }));
};

test("a timed approval saves an explicit UTC instant, never an empty or past date", async () => {
  const { here, saved, stop } = await landing();
  try {
    const label = "When landing needs my approval";
    const menu = here.getByRole<HTMLSelectElement>("combobox", { name: label });
    expect(menu.value).toBe("never");
    expect(
      within(menu)
        .getAllByRole("option")
        .map((item) => item.textContent),
    ).toEqual(["Never", "Always", "Until"]);
    fireEvent.change(menu, { target: { value: "until" } });
    const picker = here.getByLabelText<HTMLInputElement>("End time (UTC)");
    expect(picker.type).toBe("datetime-local");
    const save = () =>
      here.getByRole<HTMLButtonElement>("button", { name: "Set time" });
    expect(save().disabled).toBeTrue();
    fireEvent.change(picker, { target: { value: "2020-01-01T10:30" } });
    expect(save().disabled).toBeTrue();
    expect(here.getByRole("alert").textContent).toContain("future");
    expect(await saved("pr.nothingWithoutYou")).toBe("never");
    fireEvent.change(picker, { target: { value: "2030-05-15T09:45:31" } });
    await press(save());
    await answerPolicy("Cancel");
    expect(await saved("pr.nothingWithoutYou")).toBe("never");
    await press(save());
    await answerPolicy("Change");
    await waitFor(async () =>
      expect(await saved("pr.nothingWithoutYou")).toBe(
        "until 2030-05-15T09:45:31Z",
      ),
    );
    expect(here.getByLabelText<HTMLInputElement>("End time (UTC)").value).toBe(
      "2030-05-15T09:45:31",
    );
    for (const value of ["always", "never"]) {
      await act(
        async () =>
          void fireEvent.change(here.getByRole("combobox", { name: label }), {
            target: { value },
          }),
      );
      await answerPolicy("Change");
      await waitFor(async () =>
        expect(await saved("pr.nothingWithoutYou")).toBe(value),
      );
      expect(here.queryByLabelText("End time (UTC)")).toBeNull();
    }
  } finally {
    await stop();
  }
});

test("approval check names and protected paths are edited separately without losing other rules", async () => {
  const { here, saved, stop } = await landing();
  try {
    const checks = "Checks that wait for approvals";
    const add = here.getByLabelText<HTMLInputElement>(checks);
    fireEvent.change(add, { target: { value: "review, lint" } });
    expect(
      here.getByRole<HTMLButtonElement>("button", { name: "Add check" })
        .disabled,
    ).toBeTrue();
    fireEvent.change(add, { target: { value: "Review gate" } });
    await press(here.getByRole("button", { name: "Add check" }));
    await answerPolicy("Change");
    await waitFor(async () =>
      expect(await saved("pr.approvalChecks")).toBe("Review gate"),
    );
    const before = String(await saved("pr.hazardPaths")).split(", ");
    expect(before).toContain("**/migrations/**");
    await press(here.getByText(/protected paths/i, { selector: "summary" }));
    await press(here.getByRole("button", { name: "Edit **/migrations/**" }));
    const pattern = here.getByLabelText("Edit path pattern");
    fireEvent.change(pattern, { target: { value: "db/**" } });
    await press(here.getByRole("button", { name: "Save path" }));
    await answerPolicy("Change");
    await waitFor(async () =>
      expect(await saved("pr.hazardPaths")).toBe(
        ["db/**", ...before.slice(1)].join(", "),
      ),
    );
    expect(
      here
        .getByText(/protected paths/i, { selector: "summary" })
        .closest("details")?.open,
    ).toBeTrue();
    await press(here.getByRole("button", { name: "Remove db/**" }));
    await answerPolicy("Cancel");
    expect(String(await saved("pr.hazardPaths")).split(", ")[0]).toBe("db/**");
    await press(here.getByRole("button", { name: "Remove db/**" }));
    await answerPolicy("Change");
    await waitFor(async () =>
      expect(await saved("pr.hazardPaths")).toBe(before.slice(1).join(", ")),
    );
    expect(await saved("pr.landNeedsApproval")).toBeTrue();
    expect(await saved("pr.reviewerClearsAddOnly")).toBeTrue();
    expect(await saved("pr.adrLabel")).toBe("adr");
    expect(await saved("pr.nothingWithoutYou")).toBe("never");
  } finally {
    await stop();
  }
});

test("existing approval times retain seconds and the picker can be cancelled without changing policy", async () => {
  const { here, saved, stop } = await landing();
  try {
    const menu = () =>
      here.getByRole<HTMLSelectElement>("combobox", {
        name: "When landing needs my approval",
      });
    fireEvent.change(menu(), { target: { value: "until" } });
    const picker = () =>
      here.getByLabelText<HTMLInputElement>("End time (UTC)");
    fireEvent.change(picker(), { target: { value: "2030-05-15T19:12:49" } });
    await press(here.getByRole("button", { name: "Set time" }));
    await answerPolicy("Change");
    await waitFor(async () =>
      expect(await saved("pr.nothingWithoutYou")).toBe(
        "until 2030-05-15T19:12:49Z",
      ),
    );
    fireEvent.change(picker(), { target: { value: "2030-05-15T21:00" } });
    fireEvent.keyDown(picker(), { key: "Escape" });
    expect(picker().value).toBe("2030-05-15T19:12:49");
    expect(here.queryByRole("button", { name: "Set time" })).toBeNull();
    expect(
      within(here.getByRole("region", { name: "My approval" })).queryByText(
        "What these settings do",
      ),
    ).toBeNull();
  } finally {
    await stop();
  }
});

test("the decision label, latest commit and migration exception keep independent confirmation and defaults", async () => {
  const { here, saved, stop } = await landing();
  try {
    const latest = () =>
      here.getByRole("switch", {
        name: "Require approval of the latest commit",
      });
    const exception = () =>
      here.getByRole("switch", { name: /Reviewer.*migration/ });
    expect(latest().getAttribute("aria-checked")).toBe("true");
    await press(latest());
    await answerPolicy("Cancel");
    expect(await saved("pr.landNeedsApproval")).toBeTrue();
    await press(exception());
    await answerPolicy("Change");
    await waitFor(async () =>
      expect(await saved("pr.reviewerClearsAddOnly")).toBeFalse(),
    );
    const label = here.getByRole("textbox", { name: /Decision label/ });
    fireEvent.change(label, { target: { value: "design-review" } });
    fireEvent.keyDown(label, { key: "Enter" });
    await answerPolicy("Change");
    await waitFor(async () =>
      expect(await saved("pr.adrLabel")).toBe("design-review"),
    );
    expect(await saved("pr.landNeedsApproval")).toBeTrue();
    expect(await saved("pr.nothingWithoutYou")).toBe("never");
    expect(await saved("pr.approvalChecks")).toBe("");
  } finally {
    await stop();
  }
});
