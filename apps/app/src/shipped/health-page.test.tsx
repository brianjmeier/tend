import { connectedProgram, providerReply } from "../../test-support/providers";
import "../../test-support/dom";
import { HOME_RUNS } from "../../test-support/home-runs";
import { chooseIn } from "../../test-support/menus";
import { WINDOW_REACH } from "../kit/offered";
import { TURNS_AT_ONCE } from "../../test-support/garden-app-harness";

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
  type Script,
} from "../../../../packages/client/src/fake";
import {
  BuildId,
  TendyId,
  type DaemonReport,
  type MachineLink,
} from "../../../../packages/protocol/src/index";
import type { Data } from "../../../../packages/view/src/index";
import {
  FIXTURE_NOW,
  fixture,
  fixtureBodies,
  linkDownFixture,
} from "../../../../packages/view/src/fake";
import { manualClock, seqIds } from "../../../../packages/world/src/fake";
import { RESTING_APPEARANCE } from "../../test-support/appearance";
import { DESK_SCREENS } from "../../test-support/screens";
import { pickingNothing } from "../../test-support/files";
import { answersBodies } from "../../test-support/pages";
import { fakeScroll } from "../../test-support/scroll";
import { NO_ALERTS } from "../asks/alerts";
import { revealInBrowser } from "../files/downloads";
import { GardenApp, HOME_OPENING, NOW_EVERY_MS } from "../garden-app";
import { NOWHERE, openingOf, type Opening } from "../shell/tabs";
import { fakeVisibility } from "../../test-support/visibility";
import { memoryNotes } from "../../test-support/starts";
import { fakeStored } from "../stored/fake";

afterEach(cleanup);

const MOSS = TendyId.spelled("t-moss");
const HEALTH_OPENING = openingOf([{ kind: "health" }], { kind: "health" });

const reportOf = (
  startedAt: string,
  groups: DaemonReport["groups"],
): DaemonReport => ({
  build: BuildId.spelled("tend-2026.11.11-b4"),
  startedAt,
  phases: [
    { name: "the folder", ms: 3 },
    { name: "the socket", ms: 9 },
  ],
  groups,
});

const TROUBLE: DaemonReport["groups"] = [
  {
    kind: "error",
    reason: "failed",
    subject: "carrying mail",
    words: "carrying mail: the link to devbox is down",
    count: 2,
    firstSeen: "2026-11-11T10:40:00.000Z",
    lastSeen: "2026-11-11T11:20:00.000Z",
    giveUp: null,
  },
];

const DEVBOX_DOWN =
  "the link to devbox is down, so daemon.report got no answer";

const scriptOf = (
  reports: Script["daemon.report"],
  links: readonly MachineLink[],
): Script => ({
  "tendies.transcript": () => answered({ rows: [], older: null, newer: null }),
  "boards.page": answersBodies(fixtureBodies()),
  "tendy.options": () => providerReply({ entries: [connectedProgram] }),
  "settings.listHere": () => answered([]),
  "settings.list": () => answered(HOME_RUNS),
  "machines.links": () => answered(links),
  "daemon.report": reports,
});

const bothAnswer: Script["daemon.report"] = (input) =>
  answered(
    input.machine === "local"
      ? reportOf("2026-11-11T09:15:00.000Z", TROUBLE)
      : reportOf("2026-11-11T10:02:00.000Z", []),
  );

type Every = (ms: number, act: () => void) => () => void;

const mountedOn = (data: Data, script: Script, opening: Opening) => {
  const ticks = new Set<{ readonly ms: number; readonly act: () => void }>();
  const every: Every = (ms, act) => {
    const entry = { ms, act };
    ticks.add(entry);
    return () => ticks.delete(entry);
  };
  const client = fakeClient({
    live: [],
    reachable: true,
    script,
    stream: [data],
  });
  render(
    <GardenApp
      practice={null}
      stashes={() => NOWHERE}
      stored={fakeStored()}
      starts={memoryNotes().notes}
      client={client}
      clock={manualClock(FIXTURE_NOW)}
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
      scroll={fakeScroll()}
      visibility={fakeVisibility()}
      files={pickingNothing}
      reveal={revealInBrowser}
      alerts={NO_ALERTS}
      updates={null}
      overlay={null}
      screens={DESK_SCREENS}
      reach={WINDOW_REACH}
      platform="other"
    />,
  );
  const tick = (ms: number) =>
    act(async () =>
      [...ticks]
        .filter((entry) => entry.ms === ms)
        .forEach((entry) => entry.act()),
    );
  return { client, tick };
};

const body = () => within(document.body);
const selected = (): string =>
  document
    .querySelector('[role="tab"][aria-selected="true"]')!
    .textContent!.trim();
const machineCard = (machine: string): HTMLElement =>
  document.querySelector(`[data-health-machine="${machine}"]`) as HTMLElement;
const reportsAsked = (
  client: ReturnType<typeof fakeClient>,
): readonly unknown[] =>
  client.calls
    .filter((call) => call.name === "daemon.report")
    .map((call) => call.input);
const ready = () =>
  waitFor(
    () =>
      document.querySelector(
        `[data-region="gardens"] [data-garden="${MOSS}"]`,
      ) as HTMLElement,
  );

describe("the health page", () => {
  test("a report that fails says why, and the rest of the page stands", async () => {
    const reports: Script["daemon.report"] = (input) =>
      input.machine === "local"
        ? answered(reportOf("2026-11-11T09:15:00.000Z", []))
        : failed(502, "machine", DEVBOX_DOWN);
    mountedOn(fixture(), scriptOf(reports, []), HEALTH_OPENING);
    await waitFor(() =>
      expect(within(machineCard("devbox")).getByRole("alert").textContent).toBe(
        `Its report could not be read: ${DEVBOX_DOWN}`,
      ),
    );
    expect(
      within(machineCard("local")).getByText(
        "Nothing has gone wrong since it started.",
      ),
    ).toBeDefined();
  });

  test("a machine that is not connected shows the daemon's standing for it in the place of a report, and is not asked", async () => {
    const down: MachineLink = {
      machine: "devbox",
      host: "devbox-host",
      link: { kind: "down", since: "2026-11-11T11:24:00.000Z" },
      seen: null,
      build: null,
      start: { kind: "steady" },
      ownHandOff: { kind: "clear" },
    };
    const { client } = mountedOn(
      linkDownFixture(),
      scriptOf(bothAnswer, [down]),
      HEALTH_OPENING,
    );
    await waitFor(() =>
      expect(
        machineCard("devbox").querySelector('[aria-live="polite"]')
          ?.textContent,
      ).toBe("Out of reach since 11:25 AM: no connection could be opened."),
    );
    expect(reportsAsked(client)).toEqual([{ machine: "local" }]);
  });

  test("it reads on opening and on Read again, and never on a timer", async () => {
    const { client, tick } = mountedOn(
      fixture(),
      scriptOf(bothAnswer, []),
      HEALTH_OPENING,
    );
    await waitFor(() => expect(reportsAsked(client)).toHaveLength(2));
    await tick(NOW_EVERY_MS);
    await tick(NOW_EVERY_MS);
    expect(reportsAsked(client)).toHaveLength(2);
    await act(
      async () =>
        void fireEvent.click(
          body().getByRole("button", { name: "Read again" }),
        ),
    );
    await waitFor(() => expect(reportsAsked(client)).toHaveLength(4));
  });

  test("the settings page's Machines section opens Health in its tab", async () => {
    mountedOn(fixture(), scriptOf(bothAnswer, []), HOME_OPENING);
    await ready();
    await act(
      async () =>
        void fireEvent.keyDown(document.body, { key: ",", metaKey: true }),
    );
    fireEvent.click(await body().findByRole("button", { name: "Machines" }));
    await chooseIn(
      await waitFor(() =>
        body()
          .getByRole("region", { name: "This machine" })
          .querySelector<HTMLElement>("[data-machine-row]")!,
      ),
      "This machine",
      "Health of every machine",
    );
    expect(selected()).toBe("Health");
    expect(
      await body().findByRole("tabpanel", { name: "Health" }),
    ).toBeDefined();
  });
});
