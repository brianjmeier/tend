import "../../test-support/dom";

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
  type FakeClient,
  type Script,
} from "../../../../packages/client/src/fake";
import {
  TendyId,
  type Errand,
  type PhoneErrand,
} from "../../../../packages/protocol/src/index";
import { FAKE_START, manualClock } from "../../../../packages/world/src/fake";
import type { Arrival } from "../kit/offered";
import {
  ERRAND_ARMS_MS,
  Errands,
  errandShown,
  ERRANDS_AGAIN_MS,
} from "./errand";
import type { Asked, Pin, SurfaceAsk, Talk } from "./surface";
import {
  TALK_FRESH_MS,
  TALK_KEPT,
  TALK_STALE,
  TALK_WAITS,
  Talking,
} from "./talk";

afterEach(cleanup);

const MOSS: Pin = { id: TendyId.spelled("t-moss"), name: "Moss" };
const FIRST = "0b0e7c9a-5d1f-4c55-9b38-2f6a1e0d7c11";
const SECOND = "0b0e7c9a-5d1f-4c55-9b38-2f6a1e0d7c12";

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
    seen: null,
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
    const shown = render(drawn(null, true));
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

  test("it goes to Home as said, with the screen beside it, is cleared from the phone, and Home opens", async () => {
    const { client, asks, arrivals, show } = bench({
      "phone.say": () => answered(SAID),
    });
    const seen = { app: "Slack", text: "The build fails" };
    await show(talk({ seen }));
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
    await show(talk({ seen }));
    expect(client.calls).toHaveLength(1);
  });

  test("from the widget it goes to the pinned Tendy; with a screen beside it, or with none pinned, it goes to Home", async () => {
    const script: Script = {
      "phone.say": () => answered(SAID),
      "tendies.say": () => answered(SAID),
    };
    const pinned = bench(script, MOSS);
    await pinned.show(talk({ to: "pinned" }));
    await pinned.show(
      talk({ id: SECOND, to: "pinned", seen: { app: "Maps", text: "" } }),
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

describe("what Home asks of the phone", () => {
  const link: PhoneErrand = {
    id: "errand-1",
    errand: { kind: "link", url: "https://example.com/report" },
  };
  const alarm: PhoneErrand = {
    id: "errand-2",
    errand: { kind: "alarm", hour: 7, minute: 5, label: "Release" },
  };

  const bench = (
    waiting: PhoneErrand[],
    answers: Asked = { kind: "done" },
    script: Script = {},
  ) => {
    const clock = manualClock(FAKE_START);
    const asks: SurfaceAsk[] = [];
    const read = clientWith({
      "phone.errands": () => answered({ errands: [...waiting] }),
      "phone.errandEnded": ({ id }) => {
        waiting.splice(
          waiting.findIndex((one) => one.id === id),
          1,
        );
        return answered({ kind: "done", done: { errand: id } });
      },
      ...script,
    });
    // A read that would show the phone nothing new stays open, as the computer keeps it.
    const call: FakeClient["call"] = (name, input) => {
      if (name === "phone.errands") {
        const { seen } = input as { readonly seen: readonly string[] };
        const same =
          seen.length === waiting.length &&
          waiting.every((one) => seen.includes(one.id));
        if (same && script["phone.errands"] === undefined)
          return new Promise(() => {});
      }
      return read.call(name, input);
    };
    render(
      <Errands
        on={true}
        call={call}
        clock={clock}
        ask={async (ask) => {
          asks.push(ask);
          return answers;
        }}
      />,
    );
    return { client: read, asks, clock };
  };

  test("the phone does nothing until the person presses on a sheet that has been up a moment, then does exactly what it showed and tells Home", async () => {
    const { client, asks, clock } = bench([link]);
    await waitFor(() =>
      expect(body().getByRole("dialog").textContent).toContain(
        "https://example.com/report",
      ),
    );
    expect(asks).toEqual([]);
    fireEvent.click(body().getByRole("button", { name: "Open link" }));
    await settle();
    expect(asks).toEqual([]);
    clock.advance(ERRAND_ARMS_MS);
    await settle();
    fireEvent.click(body().getByRole("button", { name: "Open link" }));
    await settle();
    expect([
      asks,
      callsOf(client, "phone.errandEnded"),
      body().queryByRole("dialog"),
    ]).toEqual([
      [{ kind: "errand", errand: link.errand }],
      [{ id: "errand-1", outcome: { kind: "done" } }],
      null,
    ]);
  });

  test("Not now and Escape both decline without the phone doing anything, and the next one is asked after", async () => {
    const { client, asks } = bench([link, alarm]);
    await waitFor(() => body().getByRole("button", { name: "Not now" }));
    fireEvent.click(body().getByRole("button", { name: "Not now" }));
    await waitFor(() =>
      expect(body().getByRole("dialog").textContent).toContain("07:05"),
    );
    fireEvent.keyDown(body().getByRole("dialog"), { key: "Escape" });
    await settle();
    expect([asks, callsOf(client, "phone.errandEnded")]).toEqual([
      [],
      [
        { id: "errand-1", outcome: { kind: "declined" } },
        { id: "errand-2", outcome: { kind: "declined" } },
      ],
    ]);
  });

  test("what the phone could not do reaches Home in the phone's words", async () => {
    const { client, clock } = bench([alarm], {
      kind: "refused",
      why: "This phone has no clock app that takes alarms.",
    });
    await waitFor(() => body().getByRole("button", { name: "Set alarm" }));
    clock.advance(ERRAND_ARMS_MS);
    await settle();
    fireEvent.click(body().getByRole("button", { name: "Set alarm" }));
    await settle();
    expect(callsOf(client, "phone.errandEnded")).toEqual([
      {
        id: "errand-2",
        outcome: {
          kind: "failed",
          why: "This phone has no clock app that takes alarms.",
        },
      },
    ]);
  });

  test("a mail address is shown and written as a browser spells its domain, so a look-alike shows as what it is", async () => {
    const mail: PhoneErrand = {
      id: "errand-3",
      errand: {
        kind: "message",
        to: "support@b\u0430nk.example",
        text: "My card is blocked",
      },
    };
    const { asks, clock } = bench([mail]);
    await waitFor(() =>
      expect(body().getByRole("dialog").textContent).toContain(
        "To support@xn--bnk-6cd.example.",
      ),
    );
    clock.advance(ERRAND_ARMS_MS);
    await settle();
    fireEvent.click(body().getByRole("button", { name: "Start message" }));
    await settle();
    expect(asks).toEqual([
      {
        kind: "errand",
        errand: {
          kind: "message",
          to: "support@xn--bnk-6cd.example",
          text: "My card is blocked",
        },
      },
    ]);
  });

  test("a read that fails is tried again after a wait, not at once", async () => {
    const { client, clock } = bench([], undefined, {
      "phone.errands": () => failed(503, "machine", "Tend is starting"),
    });
    await settle();
    expect(callsOf(client, "phone.errands")).toHaveLength(1);
    clock.advance(ERRANDS_AGAIN_MS - 1);
    await settle();
    expect(callsOf(client, "phone.errands")).toHaveLength(1);
    clock.advance(1);
    await settle();
    expect(callsOf(client, "phone.errands")).toHaveLength(2);
  });

  test("each kind says in full what a press does, a look-alike address is spelled out, and a message is never said to be sent", () => {
    const errands: readonly Errand[] = [
      { kind: "link", url: "https://ex\u0430mple.com/a" },
      { kind: "app", name: "Spotify" },
      { kind: "message", to: "+54 11 5555", text: "On my way" },
      { kind: "message", to: null, text: "On my way" },
      { kind: "timer", seconds: 5_430, label: "" },
    ];
    expect(
      errands
        .map(errandShown)
        .map(({ what, beside, press }) => [what, beside, press]),
    ).toEqual([
      ["https://xn--exmple-4nf.com/a", null, "Open link"],
      ["Spotify", null, "Open app"],
      ["On my way", "To +54 11 5555. You send it yourself.", "Start message"],
      [
        "On my way",
        "You pick the app and who it goes to, and send it yourself.",
        "Start message",
      ],
      ["1 h 30 min 30 s", null, "Start timer"],
    ]);
  });
});
