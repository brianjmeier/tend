import { describe, expect, test } from "bun:test";

import type { Shell } from "../shell-bridge";
import { isRecord } from "../../../../packages/protocol/src/decode";
import { TendyId } from "../../../../packages/protocol/src/ids";
import { thrownWords } from "../../../../packages/world/src/index";
import {
  NO_SURFACE,
  opensOn,
  shellSurface,
  type NearbyComputer,
  type SurfaceAsk,
} from "./surface";
import REQUESTS from "./surface-requests.json";

const DESK: NearbyComputer = {
  name: "Studio desk",
  relay: "https://relay.example",
  route: "abcdefghijklmnopqrstuvwxyz",
  seal: "abcdefghijklmnopqrstuvwxyz234567",
  code: true,
};

const LAPTOP: NearbyComputer = {
  name: "Kitchen laptop",
  relay: "http://127.0.0.1:8787",
  route: "zyxwvutsrqponmlkjihgfedcba",
  seal: "765432zyxwvutsrqponmlkjihgfedcba",
  code: false,
};

const answering = (answer: (request: unknown) => unknown) => {
  const asked: unknown[] = [];
  const page = new EventTarget();
  const shell: Shell = {
    invoke: async (command, args) => {
      if (command !== "phone_surface")
        throw new Error(`${command} is not allowed`);
      asked.push(args);
      return answer(args["request"]);
    },
    lines: () => ({ id: 0, channel: null }),
  };
  return { surface: shellSurface(shell, page), asked, page };
};

const found = (computers: readonly unknown[]) =>
  answering(() => ({ kind: "searching", computers })).surface.nearby();

const SHARE = "0f8fad5b-d9cb-469f-a165-70867728950e";

const ASKS: {
  readonly [K in SurfaceAsk["kind"]]: Extract<SurfaceAsk, { readonly kind: K }>;
} = {
  ack: { kind: "ack", id: SHARE },
  pin: { kind: "pin", id: TendyId.spelled("t-moss"), name: "Moss" },
  bubble: { kind: "bubble", on: true },
  push: { kind: "push", on: true },
  talked: { kind: "talked", id: "talk-1" },
  assistant: { kind: "assistant" },
  errand: {
    kind: "errand",
    errand: { kind: "link", url: "https://example.com/" },
  },
  open: { kind: "open", href: "mailto:rose@example.com" },
  stopNearby: { kind: "stopNearby" },
  clear: { kind: "clear" },
  sending: {
    kind: "sending",
    what: "Recording.mp4",
    percent: 49,
    pressed: true,
  },
  sent: { kind: "sent", failed: null },
  update: { kind: "update", page: "candidate-ab12cd34" },
};

// The phone's shell reads the same list in native/shell/tests/phone.rs.
test("everything the page asks of the phone is on the list its shell can read", async () => {
  const host = answering(() => ({}));
  await host.surface.read();
  await host.surface
    .piece({ id: SHARE, index: 0, offset: 0, length: 3 })
    .catch(() => null);
  await host.surface.nearby().catch(() => null);
  for (const ask of Object.values(ASKS)) await host.surface.ask(ask);
  await host.surface.ask({
    kind: "sending",
    what: "a message",
    percent: null,
    pressed: false,
  });
  await host.surface.ask({ kind: "sent", failed: "The disk is full." });
  expect(host.asked).toEqual(REQUESTS.map((request) => ({ request })));
});

test("a link pressed on the phone is handed to the phone, and a refusal is said in its words", async () => {
  const refusal = "No app on this phone opens web pages.";
  const host = answering((request) =>
    isRecord(request) && request.href === "https://example.com/"
      ? {}
      : Promise.reject(refusal),
  );
  const { promise: told, resolve: tell } = Promise.withResolvers<string>();
  const open = opensOn(host.surface);
  open("https://example.com/", tell);
  open("http://localhost:5299/", tell);
  expect([await told, host.asked]).toEqual([
    refusal,
    [
      { request: { kind: "open", href: "https://example.com/" } },
      { request: { kind: "open", href: "http://localhost:5299/" } },
    ],
  ]);
});

test("the phone can pause and resume sending separately from Stop until the page lets go", () => {
  const { surface, page } = answering(() => ({}));
  const heard: string[] = [];
  const letGo = surface.onSending({
    stop: () => heard.push("stopped"),
    pause: () => heard.push("paused"),
    resume: () => heard.push("resumed"),
  });
  const send = () => {
    page.dispatchEvent(new Event("tend-pause-sending"));
    page.dispatchEvent(new Event("tend-resume-sending"));
    page.dispatchEvent(new Event("tend-stop-sending"));
  };
  send();
  letGo();
  send();
  expect(heard).toEqual(["paused", "resumed", "stopped"]);
});

describe("the computers the phone finds on the Wi-Fi", () => {
  test("asking for them sends one nearby request and hands back every computer the phone could pair with", async () => {
    const host = answering(() => ({
      kind: "searching",
      computers: [DESK, LAPTOP],
    }));
    expect([await host.surface.nearby(), host.asked]).toEqual([
      { kind: "searching", computers: [DESK, LAPTOP] },
      [{ request: { kind: "nearby" } }],
    ]);
  });

  test("a phone the person kept off the local network says so", async () => {
    expect(
      await answering(() => ({ kind: "denied" })).surface.nearby(),
    ).toEqual({ kind: "denied" });
  });

  test("an announcement with a place the phone could not pair with, an unreadable name or a repeat is left out", async () => {
    const shown = await found([
      DESK,
      { ...DESK, name: "Same desk again" },
      { ...LAPTOP, relay: "http://192.168.1.20:8787" },
      { ...LAPTOP, relay: "https://relay.example/path" },
      { ...LAPTOP, route: "short" },
      { ...LAPTOP, seal: "NOT-A-SEAL" },
      { ...LAPTOP, name: " " },
      { ...LAPTOP, name: "a".repeat(65) },
      { ...LAPTOP, name: "desk\u202e" },
      LAPTOP,
    ]);
    expect(shown).toEqual({ kind: "searching", computers: [DESK, LAPTOP] });
  });

  test("an answer that is not what the app promised, or a refused ask, fails with why, and a page with no phone's app has no list", async () => {
    const asked = [
      found([{ ...DESK, extra: true }]),
      found([{ ...DESK, code: "1" }]),
      answering(() => ({
        kind: "searching",
        computers: [DESK],
        more: 1,
      })).surface.nearby(),
      answering(() => ({ kind: "blocked" })).surface.nearby(),
      answering(() => {
        throw new Error("nearby is not a kind the surface answers");
      }).surface.nearby(),
    ];
    const why = await Promise.all(
      asked.map((one) =>
        one.then(
          () => "a list",
          (error: unknown) => thrownWords(error),
        ),
      ),
    );
    expect(why).toEqual([
      ...Array(4).fill(expect.stringMatching(/^the phone's app answered ./)),
      "nearby is not a kind the surface answers",
    ]);
    expect(await NO_SURFACE.nearby()).toBeNull();
  });

  test("stopping the search is an ask that is done on an empty answer", async () => {
    const host = answering(() => ({}));
    expect([
      await host.surface.ask({ kind: "stopNearby" }),
      host.asked,
    ]).toEqual([{ kind: "done" }, [{ request: { kind: "stopNearby" } }]]);
  });
});
