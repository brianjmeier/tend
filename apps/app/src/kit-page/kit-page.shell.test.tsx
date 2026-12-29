import { connectedProgram, providerReply } from "../../test-support/providers";
import "../../test-support/dom";
import { HOME_RUNS } from "../../test-support/home-runs";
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
  fakeClient,
  type Script,
} from "../../../../packages/client/src/fake";
import { TendyId } from "../../../../packages/protocol/src/index";
import {
  FIXTURE_NOW,
  fixture,
  fixtureBodies,
} from "../../../../packages/view/src/fake";
import { manualClock, seqIds } from "../../../../packages/world/src/fake";
import { RESTING_APPEARANCE } from "../../test-support/appearance";
import { DESK_SCREENS } from "../../test-support/screens";
import { pickingNothing } from "../../test-support/files";
import { answersBodies } from "../../test-support/pages";
import { fakeScroll } from "../../test-support/scroll";
import { NO_ALERTS } from "../asks/alerts";
import { revealInBrowser } from "../files/downloads";
import { GardenApp, HOME_OPENING } from "../garden-app";
import { NOWHERE, openingOf, type Opening } from "../shell/tabs";
import { fakeVisibility } from "../../test-support/visibility";
import { memoryNotes } from "../../test-support/starts";
import { Timed } from "../../test-support/descriptions/seen";
import { fakeStored } from "../stored/fake";

afterEach(cleanup);

const MOSS = TendyId.spelled("t-moss");

const SCRIPT: Script = {
  "tendies.transcript": () => answered({ rows: [], older: null, newer: null }),
  "boards.page": answersBodies(fixtureBodies()),
  "tendy.options": () => providerReply({ entries: [connectedProgram] }),
  "settings.listHere": () => answered([]),
  "settings.list": () => answered(HOME_RUNS),
  "machines.links": () => answered([]),
};

const mountedOn = (opening: Opening) => {
  const scroll = fakeScroll();
  scroll.isNearView = (element) =>
    !element.hasAttribute("data-kit-part") ||
    element.getAttribute("data-kit-part") === "Board";
  return render(
    <GardenApp
      practice={null}
      stashes={() => NOWHERE}
      stored={fakeStored()}
      starts={memoryNotes().notes}
      client={fakeClient({
        live: [],
        reachable: true,
        script: SCRIPT,
        stream: [fixture()],
      })}
      clock={manualClock(FIXTURE_NOW)}
      every={() => () => {}}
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
    { wrapper: Timed },
  );
};

const body = () => within(document.body);
const selected = (): string =>
  document
    .querySelector('[role="tab"][aria-selected="true"]')!
    .textContent!.trim();
const ready = () =>
  waitFor(
    () =>
      document.querySelector(
        `[data-region="gardens"] [data-garden="${MOSS}"]`,
      ) as HTMLElement,
  );

const showsTheKit = async () => {
  const panel = await body().findByRole("tabpanel", { name: "The kit" });
  expect(
    await within(panel).findByRole("heading", { level: 1, name: "The kit" }),
  ).toBeDefined();
  expect(within(panel).getByRole("region", { name: "Board" })).toBeDefined();
};

describe("the kit page in the shell", () => {
  test("the kit tab draws the kit page", async () => {
    mountedOn(openingOf([{ kind: "kit" }], { kind: "kit" }));
    await ready();
    expect(selected()).toBe("The kit");
    await showsTheKit();
  });

  test("The kit, in the settings page's Appearance and shortcuts section, opens the kit page in its tab", async () => {
    mountedOn(HOME_OPENING);
    await ready();
    await act(
      async () =>
        void fireEvent.keyDown(document.body, { key: ",", metaKey: true }),
    );
    const appearance = await body().findByRole("button", {
      name: "Appearance and shortcuts",
    });
    await act(async () => void fireEvent.click(appearance));
    await act(
      async () =>
        void fireEvent.click(
          within(
            within(
              await body().findByRole("tabpanel", { name: "Settings" }),
            ).getByRole("region", { name: "Appearance and shortcuts" }),
          ).getByRole("button", { name: /^The kit/ }),
        ),
    );
    expect(selected()).toBe("The kit");
    await showsTheKit();
  });
});
