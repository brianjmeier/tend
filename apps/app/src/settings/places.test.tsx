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
  SETTINGS_TOPICS,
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

const drawnPage = (data: Data, call: Call, opensAt: OpensAt): Promise<void> =>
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
        critical: "writes at once",
        keepers: NO_KEEPERS,
      }),
  );

const shown = (): HTMLElement =>
  document.querySelector<HTMLElement>("[data-topic-current]")!;

/** The Settings page as the window opens it, on what a daemon of today lists. */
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
  await drawnPage(data, client.call, AT_THE_TOP);
  const presses = [
    ...document.querySelectorAll<HTMLElement>(
      'nav[aria-label="Settings sections"] button',
    ),
  ];
  /** Opens a topic by the name it is given, once every setting named to be there is drawn. */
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

/** What a daemon lists for a garden and the page leaves out on purpose, each with why. */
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
    // The page offers Auto Review to a garden once it watches pull requests.
    await write(garden, WATCH_HERE, true);
    const held = await listed();
    expect(held.filter((id) => machine.has(id))).toEqual([]);
    expect(
      toolkits.flatMap(declared).filter((id) => !held.includes(id)),
    ).toEqual([]);

    const { data } = await firstData(daemon);
    const { name } = data.tendies.find((one) => one.id === garden)!;
    await drawnPage(data, clientOf(daemon).call, inGarden(garden));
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

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

const TEXTS = [
  "{apps,packages,roles,toolkits}/**/*.{ts,tsx}",
  "tooling/release/*.ts",
  "{docs,apps,packages,roles,toolkits,tests}/**/*.md",
];

const NOT_TEXTS = /node_modules|^apps\/site\/|\.test\.tsx?$|\/dist\//;

const PLACE = '(\\$?\\{SETTINGS_TOPICS\\.\\w+\\}|[A-Z][^.;:`"]*)';

const NAMED = [
  new RegExp(
    `(?:[Ii]n|[Ff]rom|[Uu]nder|[Oo]pen|check|[.:])(?: Tend's)? Settings(?: ›| →| under|, under|, then|,) ${PLACE}`,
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

test("every place a text or a document of Tend's names in Settings is one the page shows", async () => {
  const page = await opened();
  try {
    const places = new Set<string>([
      ...page.topics,
      ...page.rows.map((row) => row.setting.label),
      "This phone",
    ]);
    for (const topic of page.topics) {
      await page.open(topic);
      for (const heading of shown().querySelectorAll("h3"))
        places.add(heading.textContent);
    }
    const said = TEXTS.flatMap((glob) => [
      ...new Bun.Glob(glob).scanSync(ROOT),
    ]).filter((path) => !NOT_TEXTS.test(path));
    const named = await Promise.all(
      said.map(async (path) => {
        const text = (await Bun.file(ROOT + path).text())
          .replaceAll("**", "")
          .replace(/\s+/g, " ");
        return NAMED.flatMap((one) => [...text.matchAll(one)]).map(
          (found) => [path, topicWritten(found[1]!)] as const,
        );
      }),
    );
    const every = named.flat();
    expect(every.length).toBeGreaterThan(10);
    expect(
      every.filter(
        ([, place]) =>
          ![...places].some(
            (shown) =>
              place.startsWith(shown) &&
              !/^ (?:and|or) [a-z]/.test(place.slice(shown.length)) &&
              !/^\w/.test(place.slice(shown.length)),
          ),
      ),
    ).toEqual([]);
  } finally {
    await page.stop();
  }
});
