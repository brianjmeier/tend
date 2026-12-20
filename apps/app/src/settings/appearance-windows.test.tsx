import "../../test-support/dom";
import { clicked, TURNS_AT_ONCE } from "../../test-support/garden-app-harness";

import { expect, test } from "bun:test";
import { act, cleanup, render, waitFor, within } from "@testing-library/react";

import { connectedApp } from "../../test-support/connected-app";
import type { Client } from "../../../../packages/client/src/index";
import { FIXTURE_NOW } from "../../../../packages/view/src/fake";
import { manualClock, seqIds } from "../../../../packages/world/src/fake";
import { NO_ALERTS } from "../asks/alerts";
import { revealInBrowser } from "../files/downloads";
import { GardenApp, HOME_OPENING } from "../garden-app";
import { WINDOW_REACH } from "../kit/offered";
import { fakeStored } from "../stored/fake";
import {
  DAEMON_HOLDS_NOTHING,
  fakeAppearanceEdge,
} from "../../test-support/appearance";
import { pickingNothing } from "../../test-support/files";
import { DESK_SCREENS } from "../../test-support/screens";
import { fakeScroll } from "../../test-support/scroll";
import { memoryNotes } from "../../test-support/starts";
import { fakeVisibility } from "../../test-support/visibility";
import { appearanceKept, hearing, keptAppearance } from "./appearance";

const windowOn = async (client: Client) => {
  const edge = fakeAppearanceEdge(DAEMON_HOLDS_NOTHING, false);
  const appearance = await keptAppearance({
    ...edge,
    ...appearanceKept(client.call),
  });
  const view = render(
    <GardenApp
      practice={null}
      stashes={() => ({ read: () => null, write: () => {} })}
      stored={fakeStored()}
      starts={memoryNotes().notes}
      client={hearing(client, appearance)}
      clock={manualClock(FIXTURE_NOW)}
      every={() => () => {}}
      opening={HOME_OPENING}
      viewer={{ timeZone: "UTC", locale: "en-US" }}
      outside={{
        open: () => {},
        copy: async () => {},
        file: async () => ({ kind: "opened" }),
      }}
      leaves={{ random: () => 0, still: () => false }}
      turn={TURNS_AT_ONCE}
      appearance={appearance}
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
  return { edge, view };
};

test("the theme changed in one window is read in another window of the same daemon without a reload, from the data both are sent", async () => {
  const { client, daemons } = await connectedApp();
  try {
    expect(await appearanceKept(client.call).write("light")).toBeNull();
    const [first, second] = await act(async () =>
      Promise.all([windowOn(client), windowOn(client)]),
    );
    expect(second.edge.painted().at(-1)).toBe("light");
    await clicked(
      await within(first.view.container).findByRole("button", { name: "Dark" }),
    );
    await waitFor(() => expect(second.edge.painted().at(-1)).toBe("dark"));
    expect(first.edge.painted().at(-1)).toBe("dark");
  } finally {
    cleanup();
    await daemons.stop();
  }
});
