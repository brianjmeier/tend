import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { fileURLToPath } from "node:url";

import {
  SETTINGS_TOPICS,
  topicNameOf,
  type ListedSetting,
} from "../../../../packages/protocol/src/index";
import {
  OVERLAY_KEYS_DEFAULT,
  OVERLAY_KEYS_SETTING,
  OVERLAY_ON_SETTING,
} from "../../../../packages/protocol/src/overlay";
import { RESTING_APPEARANCE } from "../../test-support/appearance";
import { connectedApp } from "../../test-support/connected-app";
import { drawnShippedCalling } from "../../test-support/descriptions/seen-live";
import {
  AT_THE_TOP,
  NO_KEEPERS,
  openedFor,
  sectionCallsOf,
} from "../descriptions/settings-port";
import type { OverlaySwitch } from "../overlay/switch";
import { SETTINGS } from "../shipped/settings";
import { APPEARANCE_SETTING } from "./appearance";
import { PHONE_SETTINGS } from "./phone-section";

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
  await act(async () =>
    drawnShippedCalling(SETTINGS, data, client.call, {
      kind: "open",
      sections: sectionCallsOf(client.call),
      layout: "topics",
      appearance: RESTING_APPEARANCE,
      updates: null,
      overlay: OVERLAY,
      opensAt: AT_THE_TOP,
      lands: null,
      asked: 0,
      onShown: () => {},
      garden: openedFor(AT_THE_TOP),
      critical: "writes at once",
      keepers: NO_KEEPERS,
    }),
  );
  const presses = [
    ...document.querySelectorAll<HTMLElement>(
      'nav[aria-label="Settings sections"] button',
    ),
  ];
  const shown = (): HTMLElement =>
    document.querySelector<HTMLElement>("[data-topic-current]")!;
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
    shown,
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
      for (const heading of page.shown().querySelectorAll("h3"))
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
