import { connectedProgram, providerReply } from "./providers";
import {
  act,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import { TURNS_AT_ONCE } from "./garden-app-harness";

import {
  answered,
  fakeClient,
  type Script,
} from "../../../packages/client/src/fake";
import type { Data } from "../../../packages/view/src/index";
import { FIXTURE_NOW, fixtureBodies } from "../../../packages/view/src/fake";
import { manualClock, seqIds } from "../../../packages/world/src/fake";
import { NO_ALERTS, type Alerts } from "../src/asks/alerts";
import { revealInBrowser } from "../src/files/downloads";
import { GardenApp, HOME_OPENING } from "../src/garden-app";
import { WINDOW_REACH, type GardenReach } from "../src/kit/offered";
import type { UpdatesPort } from "../src/updates/updates";
import type { Opening } from "../src/shell/tabs";
import type { Layout, ScreenKind, Screens } from "../src/screen/screen";
import { RESTING_APPEARANCE } from "./appearance";
import { pickingNothing } from "./files";
import { HOME_RUNS } from "./home-runs";
import { answersBodies } from "./pages";
import { DESK_SCREENS, heldScreens, MAC } from "./screens";
import { fakeScroll, type FakeScroll } from "./scroll";
import { memoryNotes } from "./starts";
import { fakeVisibility, type FakeVisibility } from "./visibility";
import { fakeStored } from "../src/stored/fake";
import { memoryStashes } from "./bubbles";

export const ON_THE_PAGE: Script = {
  "tendies.transcript": () => answered({ rows: [], older: null, newer: null }),
  "boards.page": answersBodies(fixtureBodies()),
  "tendy.options": () => providerReply({ entries: [connectedProgram] }),
  "settings.listHere": () => answered([]),
  "settings.list": () => answered(HOME_RUNS),
};

type Tick = { readonly ms: number; readonly act: () => void };

type Mount = {
  readonly data: Data;
  readonly script: Script;
  readonly reach: GardenReach;
  readonly updates: UpdatesPort | null;
  readonly opening: Opening;
  readonly screens: Screens;
  readonly scroll: FakeScroll;
  readonly seen: FakeVisibility;
  readonly alerts: Alerts;
};

const mounted = ({
  data,
  script,
  reach,
  updates,
  opening,
  screens,
  scroll,
  seen,
  alerts,
}: Mount) => {
  const ticks = new Set<Tick>();
  const every = (ms: number, act: () => void) => {
    const entry = { ms, act };
    ticks.add(entry);
    return () => void ticks.delete(entry);
  };
  const client = fakeClient({
    live: [],
    reachable: true,
    script: { ...ON_THE_PAGE, ...script },
    stream: [data],
  });
  const clock = manualClock(FIXTURE_NOW);
  const view = render(
    <GardenApp
      practice={null}
      stashes={memoryStashes()}
      stored={fakeStored()}
      starts={memoryNotes().notes}
      client={client}
      clock={clock}
      every={every}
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
      scroll={scroll}
      visibility={seen}
      files={pickingNothing}
      reveal={revealInBrowser}
      alerts={alerts}
      updates={updates}
      overlay={null}
      screens={screens}
      reach={reach}
      platform="other"
    />,
  );
  const tick = (ms: number) =>
    act(async () =>
      [...ticks]
        .filter((entry) => entry.ms === ms)
        .forEach((entry) => entry.act()),
    );
  const callsTo = (name: string): readonly unknown[] =>
    client.calls.filter((call) => call.name === name).map((call) => call.input);
  return { client, clock, tick, callsTo, view, scroll };
};

export const pageOn = (data: Data, script: Script) =>
  pageAs(data, script, WINDOW_REACH, null);

const deskScroll = (): FakeScroll => {
  const scroll = fakeScroll();
  scroll.wide = MAC.width;
  return scroll;
};

const A_PHONE = heldScreens("phone", "one");

export const pageAs = (
  data: Data,
  script: Script,
  reach: GardenReach,
  updates: UpdatesPort | null,
  alerts: Alerts = NO_ALERTS,
  screens: Screens = reach.settings.kind === "own" ? A_PHONE : DESK_SCREENS,
) =>
  mounted({
    alerts,
    data,
    script,
    reach,
    updates,
    opening: HOME_OPENING,
    screens,
    scroll: deskScroll(),
    seen: fakeVisibility(),
  });

const SCREEN_OF: Readonly<Record<Layout, ScreenKind>> = {
  panes: "desktop",
  one: "phone",
  beside: "tablet",
};

export const pageAt = (
  layout: Layout,
  opening: Opening,
  data: Data,
  scroll: FakeScroll,
  script: Script,
) => {
  const seen = fakeVisibility();
  const screens = heldScreens(SCREEN_OF[layout], layout);
  return {
    ...mounted({
      alerts: NO_ALERTS,
      data,
      script,
      reach: WINDOW_REACH,
      updates: null,
      opening,
      screens,
      scroll,
      seen,
    }),
    seen,
  };
};

const page = () => within(document.body);

const JUMPS_OR_FINDS = /^(Jump to|Find) a garden, a Tendy or a setting$/;

export const frameShown = (): Promise<HTMLElement> =>
  waitFor(() => document.querySelector<HTMLElement>("[data-shell]")!);

export const bubbleOpened = async (
  within: ParentNode = document,
): Promise<HTMLElement> => {
  const press = await waitFor(() => {
    const found = within.querySelector<HTMLElement>("[data-tendy-press]");
    if (found === null) throw new Error("No Tendy stands in the corner yet.");
    return found;
  });
  if (press.getAttribute("aria-expanded") === "false")
    await act(async () => void fireEvent.click(press));
  return waitFor(() => {
    const bubble = within.querySelector<HTMLElement>("[data-bubble]");
    if (bubble === null) throw new Error("The bubble did not open.");
    return bubble;
  });
};

export const jumpedTo = async (query: string): Promise<void> => {
  const shell = await frameShown();
  await act(
    async () =>
      void fireEvent.click(
        within(shell).getAllByRole("button", { name: /^(Jump|Find)/ })[0]!,
      ),
  );
  await act(
    async () =>
      void fireEvent.change(
        page().getByRole("combobox", { name: JUMPS_OR_FINDS }),
        { target: { value: query } },
      ),
  );
  await act(
    async () =>
      void fireEvent.keyDown(
        page().getByRole("combobox", { name: JUMPS_OR_FINDS }),
        { key: "Enter" },
      ),
  );
};

export const glyphed = (press: HTMLElement): readonly [string, boolean] => [
  press.textContent!.trim(),
  press.querySelector("svg") !== null,
];
