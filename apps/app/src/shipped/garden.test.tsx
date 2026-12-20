import "../../test-support/dom";
import { TURNS_AT_ONCE } from "../../test-support/garden-app-harness";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";

import { fakeClient } from "../../../../packages/client/src/fake";
import { CallId, TendyId } from "../../../../packages/protocol/src/index";
import type { Data } from "../../../../packages/view/src/index";
import { FIXTURE_NOW, fixture } from "../../../../packages/view/src/fake";
import { manualClock, seqIds } from "../../../../packages/world/src/fake";
import { NO_ALERTS } from "../asks/alerts";
import { standardAfter } from "../descriptions/covered";
import { revealInBrowser } from "../files/downloads";
import { GardenApp } from "../garden-app";
import { WINDOW_REACH } from "../kit/offered";
import { NOWHERE, openingOf } from "../shell/tabs";
import { RESTING_APPEARANCE } from "../../test-support/appearance";
import { pickingNothing } from "../../test-support/files";
import { ON_THE_PAGE } from "../../test-support/page";
import { DESK_SCREENS, MAC } from "../../test-support/screens";
import { fakeScroll } from "../../test-support/scroll";
import { memoryNotes } from "../../test-support/starts";
import { fakeVisibility } from "../../test-support/visibility";
import { GARDEN, GARDEN_WITHOUT_ASKS } from "./garden";
import { fakeStored } from "../stored/fake";

afterEach(cleanup);

const MOSS = TendyId.spelled("t-moss");
const EMBER = TendyId.spelled("t-ember");
const MOSS_STRIPS = ["shelf"];

const undescribed = (data: Data, gone: (tendy: TendyId) => boolean): Data => ({
  ...data,
  descriptions: data.descriptions.filter((one) => !gone(one.tendy)),
});

const askedBy = (data: Data, tendy: TendyId, id: string): Data => ({
  ...data,
  asks: [
    ...data.asks,
    { ...fixture().asks[0]!, id: CallId.spelled(id), from: tendy },
  ],
});

const mossUndescribed = (): Data =>
  undescribed(askedBy(fixture(), MOSS, "ask-moss"), (tendy) => tendy === MOSS);

const mountedIn = (tendy: TendyId, data: Data) => {
  const scroll = fakeScroll();
  scroll.wide = MAC.width;
  render(
    <GardenApp
      practice={null}
      stashes={() => NOWHERE}
      stored={fakeStored()}
      starts={memoryNotes().notes}
      client={fakeClient({
        live: [],
        reachable: true,
        script: ON_THE_PAGE,
        stream: [data],
      })}
      clock={manualClock(FIXTURE_NOW)}
      every={() => () => {}}
      opening={openingOf([{ kind: "tendy", tendy }], { kind: "tendy", tendy })}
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
};

const drawn = (panel: HTMLElement, ask: string) => {
  const shown = within(panel);
  return {
    head: shown.queryByRole("heading", { level: 1 })?.textContent ?? null,
    strips: [
      ...panel.querySelectorAll(
        "[data-strips] button, [data-head-cluster] [data-repository-line] button",
      ),
    ].map((press) => press.textContent),
    ask: panel.querySelector(`[data-asks] [data-ask="${ask}"]`) !== null,
    talk:
      panel.querySelector("[data-conversation] [data-tendy-press]") !== null,
    regions: panel.querySelector("[data-regions-part]") !== null,
  };
};

const panelOf = (name: string) =>
  waitFor(() => within(document.body).getByRole("tabpanel", { name }));

test("a Tendy whose description is left out is drawn from the one Tend ships: its head, its strips, its ask, the talk and its board's regions", async () => {
  mountedIn(MOSS, mossUndescribed());
  const panel = await panelOf("Moss");
  await waitFor(() =>
    expect(drawn(panel, "ask-moss")).toEqual({
      head: "Moss",
      strips: MOSS_STRIPS,
      ask: true,
      talk: true,
      regions: true,
    }),
  );
  expect(
    within(panel).getByRole("heading", { name: "Plan", level: 3 }),
  ).toBeDefined();
});

test("a Tendy on a linked machine whose listing carries no descriptions is drawn from the same one", async () => {
  const linked = undescribed(
    askedBy(fixture(), EMBER, "ask-ember"),
    (tendy) =>
      fixture().tendies.find((one) => one.id === tendy)?.machine === "devbox",
  );
  mountedIn(EMBER, linked);
  const panel = await panelOf("Poppy");
  await waitFor(() =>
    expect(drawn(panel, "ask-ember")).toEqual({
      head: "Poppy",
      strips: ["shelf"],
      ask: true,
      talk: true,
      regions: true,
    }),
  );
});

test("split in two, each pane draws the Tendy with no description from the one Tend ships", async () => {
  mountedIn(MOSS, mossUndescribed());
  await panelOf("Moss");
  await act(
    async () =>
      void fireEvent.keyDown(document.body, {
        key: "\\",
        metaKey: true,
        shiftKey: false,
      }),
  );
  const panes = await waitFor(() => {
    const shown = within(document.body).getAllByRole("tabpanel", {
      name: "Moss",
    });
    expect(shown).toHaveLength(2);
    return shown;
  });
  expect(panes.map((panel) => drawn(panel, "ask-moss"))).toEqual(
    [0, 1].map(() => ({
      head: "Moss",
      strips: MOSS_STRIPS,
      ask: true,
      talk: true,
      regions: true,
    })),
  );
});

test("the one Tend ships names the asks, the regions and, where the board holds asks, the proposals, so nothing is drawn after it", () => {
  expect([
    standardAfter(GARDEN, true),
    standardAfter(GARDEN_WITHOUT_ASKS, false),
  ]).toEqual([null, null]);
});

test("a Tendy with no description whose board holds no asks region draws no line saying a region is missing", async () => {
  const data = mossUndescribed();
  const bare: Data = {
    ...data,
    tendies: data.tendies.map((tendy) =>
      tendy.id === MOSS
        ? {
            ...tendy,
            board: {
              ...tendy.board,
              template: {
                ...tendy.board.template,
                regions: tendy.board.template.regions.filter(
                  (region) => region.id !== "asks",
                ),
              },
            },
          }
        : tendy,
    ),
  };
  mountedIn(MOSS, bare);
  const panel = await panelOf("Moss");
  await waitFor(() =>
    expect(within(panel).getByRole("heading", { level: 1 }).textContent).toBe(
      "Moss",
    ),
  );
  expect([
    within(panel).queryByText(/no region by that name/)?.textContent ?? null,
    panel.querySelector("[data-conversation] [data-tendy-press]") !== null,
  ]).toEqual([null, true]);
});
