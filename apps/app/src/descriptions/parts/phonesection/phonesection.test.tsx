import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, waitFor } from "@testing-library/react";

import {
  answered,
  fakeClient,
} from "../../../../../../packages/client/src/fake";
import { TendyId } from "../../../../../../packages/protocol/src/index";
import { RESTING_APPEARANCE } from "../../../../test-support/appearance";
import { drawnOnBoard } from "../../../../test-support/descriptions/seen-live";
import { boardOf, settingsData } from "../../../../test-support/settings-page";
import { PHONE_EVERY_MS } from "../../../settings/phone-section";

afterEach(cleanup);

const HOME = TendyId.spelled("t-juniper");

const phone = () =>
  fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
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

const drawnPhone = async (client: ReturnType<typeof phone>) => {
  const drawn = drawnOnBoard(
    'root = Stack("stack", [JobSection("machines")])',
    settingsData(HOME, [], "mac", []),
    HOME,
    client.call,
    boardOf(client.call, HOME, RESTING_APPEARANCE, null),
  );
  await waitFor(() =>
    expect(
      drawn.view.container.querySelector('[data-phone="mac"]'),
    ).not.toBeNull(),
  );
  return drawn;
};

const reads = (client: ReturnType<typeof phone>): number =>
  client.calls.filter((call) => call.name === "phone.state").length;

const waited = (drawn: Awaited<ReturnType<typeof drawnPhone>>, ms: number) =>
  act(async () => drawn.clock.advance(ms));

test("a phone's box, drawn on a board, is not on screen asks phone.state once and no more, and asks every second from when its box shows", async () => {
  const client = phone();
  const drawn = await act(async () => {
    const made = drawnOnBoard(
      'root = Stack("stack", [JobSection("machines")])',
      settingsData(HOME, [], "mac", []),
      HOME,
      client.call,
      boardOf(client.call, HOME, RESTING_APPEARANCE, null),
    );
    made.visibility.hideBoxes();
    return made;
  });
  await waitFor(() => expect(reads(client)).toBe(1));
  await waited(drawn, PHONE_EVERY_MS * 3);
  const hidden = reads(client);
  await act(async () => drawn.visibility.showBoxes());
  const shown = reads(client);
  await waited(drawn, PHONE_EVERY_MS);
  await waited(drawn, PHONE_EVERY_MS);
  expect([hidden, shown, reads(client)]).toEqual([1, 1, 3]);
});

test("a phone's box on screen asks every second, and stops when its box leaves the screen", async () => {
  const client = phone();
  const drawn = await drawnPhone(client);
  await waited(drawn, PHONE_EVERY_MS);
  await waited(drawn, PHONE_EVERY_MS);
  const shown = reads(client);
  await act(async () => drawn.visibility.hideBoxes());
  await waited(drawn, PHONE_EVERY_MS * 3);
  expect([shown, reads(client)]).toEqual([3, 3]);
});
