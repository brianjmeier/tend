import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
} from "@testing-library/react";

import {
  answered,
  failed,
  fakeClient,
  type FakeClient,
  type Script,
} from "../../../../packages/client/src/fake";
import { TendyId } from "../../../../packages/protocol/src/index";
import { FAKE_START, manualClock } from "../../../../packages/world/src/fake";
import {
  eventually,
  homeTendy,
  transcript,
} from "../../../../tests/acceptance/steps";
import { connectedApp } from "../../test-support/connected-app";
import type { Arrival } from "../kit/offered";
import type { Asked, Pin, SurfaceAsk, Talk } from "./surface";
import {
  TALK_FRESH_MS,
  TALK_KEPT,
  TALK_STALE,
  TALK_WAITS,
  Talking,
} from "./talk";
import { OneSheet } from "./sheets";

afterEach(cleanup);

const MOSS: Pin = { id: TendyId.spelled("t-moss"), name: "Moss" };
const FIRST = "0b0e7c9a-5d1f-4c55-9b38-2f6a1e0d7c11";
const SECOND = "0b0e7c9a-5d1f-4c55-9b38-2f6a1e0d7c12";
const THIRD = "0b0e7c9a-5d1f-4c55-9b38-2f6a1e0d7c13";

const body = () => within(document.body);

const settle = () => act(async () => {});

const clientWith = (script: Script): FakeClient =>
  fakeClient({ reachable: true, script, stream: [], live: [] });

const callsOf = (client: FakeClient, name: string): readonly unknown[] =>
  client.calls.filter((one) => one.name === name).map((one) => one.input);

const SAID = { kind: "done", done: { said: "t-home" } } as const;

describe("what was said to the phone", () => {
  const clock = manualClock(FAKE_START);
  const talk = (more: Partial<Talk> = {}): Talk => ({
    id: FIRST,
    words: "Have a Builder fix the release",
    at: clock.now(),
    to: "home",
    offered: null,
    included: false,
    ...more,
  });

  const bench = (script: Script, pin: Pin | null = null) => {
    const client = clientWith(script);
    const asks: SurfaceAsk[] = [];
    const arrivals: Arrival[] = [];
    let clears: Asked = { kind: "done" };
    const drawn = (said: Talk | null, up: boolean) => (
      <Talking
        talk={said}
        pin={pin}
        up={up}
        call={client.call}
        clock={clock}
        ask={async (ask) => {
          asks.push(ask);
          return clears;
        }}
        sent={(arrival) => arrivals.push(arrival)}
      />
    );
    const shown = render(drawn(null, true), { wrapper: OneSheet });
    return {
      client,
      asks,
      arrivals,
      show: async (said: Talk | null, up = true) => {
        shown.rerender(drawn(said, up));
        await settle();
      },
      clearing: (answer: Asked) => {
        clears = answer;
      },
    };
  };

  test("it goes to Home as said, with the screen the person included beside it, is cleared from the phone, and Home opens", async () => {
    const { client, asks, arrivals, show } = bench({
      "phone.say": () => answered(SAID),
    });
    const seen = { app: "Slack", text: "The build fails" };
    await show(talk({ offered: seen, included: true }));
    expect([client.calls, asks, arrivals]).toEqual([
      [
        {
          name: "phone.say",
          input: { id: FIRST, words: talk().words, seen },
        },
      ],
      [{ kind: "talked", id: FIRST }],
      [{ kind: "home" }],
    ]);
    await show(talk({ offered: seen, included: true }));
    expect(client.calls).toHaveLength(1);
  });

  test("from the widget it goes to the pinned Tendy; with a screen included beside it, or with none pinned, it goes to Home", async () => {
    const script: Script = {
      "phone.say": () => answered(SAID),
      "tendies.say": () => answered(SAID),
    };
    const pinned = bench(script, MOSS);
    await pinned.show(talk({ to: "pinned" }));
    await pinned.show(
      talk({
        id: SECOND,
        to: "pinned",
        offered: { app: "Maps", text: "" },
        included: true,
      }),
    );
    expect([
      callsOf(pinned.client, "tendies.say"),
      callsOf(pinned.client, "phone.say").length,
      pinned.arrivals,
    ]).toEqual([
      [
        {
          tendy: MOSS.id,
          words: talk().words,
          id: FIRST,
          goes: "now",
          files: [],
          pointed: [],
        },
      ],
      1,
      [{ kind: "tendy", tendy: MOSS.id }, { kind: "home" }],
    ]);
    cleanup();
    const unpinned = bench(script);
    await unpinned.show(talk({ to: "pinned" }));
    expect(unpinned.client.calls.map((one) => one.name)).toEqual(["phone.say"]);
  });

  test("while the computer is away it waits in sight, and goes by itself once the line is up", async () => {
    const { client, show } = bench({ "phone.say": () => answered(SAID) });
    await show(talk(), false);
    expect([body().getByRole("status").textContent, client.calls]).toEqual([
      `${talk().words}${TALK_WAITS}`,
      [],
    ]);
    await show(talk(), true);
    expect(client.calls).toHaveLength(1);
  });

  test("words said a while ago are not sent until the person presses Send", async () => {
    const { client, asks, show } = bench({ "phone.say": () => answered(SAID) });
    await show(talk({ at: clock.now() - TALK_FRESH_MS - 1 }));
    expect([body().getByRole("alert").textContent, client.calls]).toEqual([
      TALK_STALE,
      [],
    ]);
    fireEvent.click(body().getByRole("button", { name: "Send" }));
    await settle();
    expect([client.calls.length, asks]).toEqual([
      1,
      [{ kind: "talked", id: FIRST }],
    ]);
  });

  test("a refusal is said and keeps the words: Send tries the same id again, and Discard clears them unsent", async () => {
    const { client, asks, arrivals, show } = bench({
      "phone.say": () => failed(500, "machine", "the disk is full"),
    });
    await show(talk());
    expect(body().getByRole("alert").textContent).toContain("the disk is full");
    fireEvent.click(body().getByRole("button", { name: "Send" }));
    await settle();
    expect([
      callsOf(client, "phone.say").map((one) => (one as Talk).id),
      asks,
    ]).toEqual([[FIRST, FIRST], []]);
    fireEvent.click(body().getByRole("button", { name: "Discard" }));
    await settle();
    expect([client.calls.length, asks, arrivals]).toEqual([
      2,
      [{ kind: "talked", id: FIRST }],
      [],
    ]);
  });

  test("words the phone could not clear are never sent twice", async () => {
    const { client, asks, show, clearing } = bench({
      "phone.say": () => answered(SAID),
    });
    clearing({ kind: "refused", why: "the phone is full" });
    await show(talk());
    expect(body().getByRole("alert").textContent).toBe(TALK_KEPT);
    clearing({ kind: "done" });
    fireEvent.click(body().getByRole("button", { name: "Clear" }));
    await settle();
    expect([client.calls.length, asks.length]).toEqual([1, 2]);
  });
});

describe("the text of the screen, as the computer gets it", () => {
  test("only the words go unless the person pressed Include for that message, and a press on one message carries to no other", async () => {
    const { client, daemons } = await connectedApp();
    try {
      const local = daemons.daemon(0);
      const home = await homeTendy(local);
      const clock = manualClock(FAKE_START);
      const said = (
        id: string,
        words: string,
        text: string,
        included: boolean,
      ): Talk => ({
        id,
        words,
        at: clock.now(),
        to: "home",
        offered: { app: "Slack", text },
        included,
      });
      const drawn = (talk: Talk) => (
        <Talking
          talk={talk}
          pin={null}
          up={true}
          call={client.call}
          clock={clock}
          ask={async () => ({ kind: "done" })}
          sent={() => {}}
        />
      );
      const talks = [
        said(FIRST, "What is this?", "A private thread", false),
        said(SECOND, "Fix this one.", "The release build fails", true),
        said(THIRD, "And this?", "Another private thread", false),
      ];
      const view = render(drawn(talks[0]!), { wrapper: OneSheet });
      for (const [at, talk] of talks.entries()) {
        daemons.program(0).play([{ kind: "say", text: "Noted." }]);
        if (at > 0) view.rerender(drawn(talk));
        await eventually(
          daemons,
          () => transcript(local, home),
          (rows) =>
            rows.some(
              (row) => row.kind === "person" && row.words === talk.words,
            ),
        );
      }
      const rows = await transcript(local, home);
      expect([
        rows.filter((row) => row.kind === "screen").map((row) => row.text),
        JSON.stringify(rows).includes("private thread"),
      ]).toEqual([["The release build fails"], false]);
    } finally {
      cleanup();
      await daemons.stop();
    }
  });
});
