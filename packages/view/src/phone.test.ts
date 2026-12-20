import { describe, expect, test } from "bun:test";

import type {
  CodeEnded,
  PhoneDevice,
  PhoneLine,
  PhoneShown,
} from "../../protocol/src/phone";
import {
  PAIR_HELD,
  phoneAskView,
  PAIRING_CONNECTING,
  phoneReachesOf,
  phoneView,
  RELAY_ELSEWHERE,
  RELAY_HTTPS,
  relayHereOf,
  RELAY_SHOWN,
  relayInstructions,
  relayOnlyHereOf,
  RELAY_UNSET,
} from "./phone";

const NOW = Date.parse("2026-11-23T10:00:00.000Z");
const RELAY = "http://127.0.0.1:8787";
const LINK =
  "tend://pair?relay=http%3A%2F%2F127.0.0.1%3A8787&route=abcdefghijklmnopqrstuvwxyz&code=ABCD2345&seal=abcdefghijklmnopqrstuvwxyz234567";

const shown = (
  line: PhoneLine,
  devices: readonly PhoneDevice[] = [],
  on = true,
): PhoneShown => ({
  on,
  relay: RELAY,
  line,
  devices,
  pairing: null,
  ended: null,
  ask: null,
  relayHere: { kind: "off" },
});

const DEVICE: PhoneDevice = {
  id: "devicefingerprintabcdefghijklmno",
  name: "Rowan's phone",
  paired: "2026-11-21T10:00:00.000Z",
  seen: "2026-11-23T09:57:00.000Z",
};

const said = (one: PhoneShown) => {
  const view = phoneView({ kind: "read", shown: one }, NOW);
  return [view.tone, view.words];
};

describe("the phone, as a machine's settings say it", () => {
  test("every state of the line has its own words", () => {
    expect([
      said(shown({ kind: "off" }, [], false)),
      said(shown({ kind: "no-relay" })),
      said(
        shown({
          kind: "unusable-relay",
          why: "plain http would carry the line in the clear",
        }),
      ),
      said(shown({ kind: "dialling", attempt: 1, why: null })),
      said(
        shown({
          kind: "dialling",
          attempt: 3,
          why: "the relay did not answer",
        }),
      ),
      said(shown({ kind: "refused", why: "this route is not this key's" })),
      said(shown({ kind: "taken" })),
      said(
        shown({
          kind: "failed",
          why: "/state/phone/keys.json: the disk is full",
        }),
      ),
      said(shown({ kind: "up" })),
      said(shown({ kind: "up" }, [DEVICE])),
      said(
        shown({ kind: "up" }, [
          DEVICE,
          { ...DEVICE, id: "otherdevicefingerprintabcdefghij", name: "Tablet" },
        ]),
      ),
    ]).toEqual([
      ["off", "The phone is off."],
      ["quiet", "No relay is set."],
      [
        "refused",
        "The relay's address is kept but not dialled: plain http would carry the line in the clear",
      ],
      ["working", "Dialling the relay."],
      ["working", "Dialling the relay again, try 3: the relay did not answer"],
      [
        "refused",
        "The relay refused this daemon: this route is not this key's",
      ],
      [
        "refused",
        "Another daemon took this daemon's place at the relay, so this one stopped. Turn the phone off and on again to take it back.",
      ],
      [
        "refused",
        "The phone could not start: /state/phone/keys.json: the disk is full. Fix that, then turn the phone off and on again.",
      ],
      ["quiet", "Waiting for a phone."],
      ["quiet", "Paired with 1 phone."],
      ["quiet", "Paired with 2 phones."],
    ]);
  });

  test("with no relay written, on or off, it points to a relay elsewhere or the switch above, names the machine whose relay no phone reaches, and says https only", () => {
    const unset = (on: boolean) =>
      phoneView(
        {
          kind: "read",
          shown: {
            ...shown(on ? { kind: "no-relay" } : { kind: "off" }, [], on),
            relay: "",
          },
        },
        NOW,
      ).relay;
    expect([
      unset(true),
      unset(false),
      RELAY_UNSET,
      relayOnlyHereOf("devbox"),
      relayHereOf("devbox"),
      RELAY_HTTPS,
    ]).toEqual([
      { kind: "unset" },
      { kind: "unset" },
      "Write the address of a relay you run elsewhere, or turn the relay on above.",
      "No phone reaches the relay on devbox yet: it answers devbox only.",
      "Run a relay on devbox",
      "A phone reaches a relay only over https: put Tailscale or Caddy in front of the relay, and write its https address here.",
    ]);
  });

  test("the relay on the machine is off, starting, listening at its address, or stopped with why and how to start it again", () => {
    const hereOf = (relayHere: PhoneShown["relayHere"]) =>
      phoneView(
        { kind: "read", shown: { ...shown({ kind: "no-relay" }), relayHere } },
        NOW,
      ).relayHere;
    expect([
      hereOf({ kind: "off" }),
      hereOf({ kind: "starting" }),
      hereOf({ kind: "listening", url: "http://127.0.0.1:8080" }),
      hereOf({ kind: "stopped", why: "it ended with code 1" }),
      hereOf({ kind: "stopped", why: "Is port 8080 in use?" }),
    ]).toEqual([
      { on: false, tone: "off", words: null },
      { on: true, tone: "working", words: "Starting the relay." },
      {
        on: true,
        tone: "quiet",
        words: "The relay listens at http://127.0.0.1:8080.",
      },
      {
        on: true,
        tone: "refused",
        words:
          "The relay stopped: it ended with code 1. Turn it off and on again to start it.",
      },
      {
        on: true,
        tone: "refused",
        words:
          "The relay stopped: Is port 8080 in use? Turn it off and on again to start it.",
      },
    ]);
  });

  test("a relay's address the machine keeps but will not dial is said beside the address; one it dials needs no advice; none written says Tend runs none, or that only this computer reaches the relay it runs", () => {
    const relayOf = (
      line: PhoneLine,
      relay = "https://relay.example",
      relayHere: PhoneShown["relayHere"] = { kind: "off" },
    ) =>
      phoneView(
        { kind: "read", shown: { ...shown(line), relay, relayHere } },
        NOW,
      ).relay;
    expect([
      relayOf({
        kind: "unusable-relay",
        why: "plain http would carry the line in the clear",
      }),
      relayOf({ kind: "up" }),
      relayOf({ kind: "refused", why: "the claim does not own this route" }),
      relayOf({ kind: "up" }, RELAY),
      relayOf({ kind: "no-relay" }, ""),
      relayOf({ kind: "up" }, "", { kind: "listening", url: RELAY }),
    ]).toEqual([
      {
        kind: "refused",
        why: "The relay's address is kept but not dialled: plain http would carry the line in the clear",
      },
      null,
      null,
      null,
      { kind: "unset" },
      { kind: "this-computer-only" },
    ]);
  });

  test("before the machine answers it says it is asking, a refusal is said in the machine's words, and neither offers the switch", () => {
    expect([
      phoneView({ kind: "reading" }, NOW),
      phoneView(
        { kind: "refused", why: "this read waits for the link to devbox" },
        NOW,
      ),
    ]).toEqual([
      {
        tone: "working",
        words: "Asking about the phone.",
        setting: null,
        relay: null,
        relayHere: null,
        pair: { kind: "none" },
        pairing: null,
        ended: null,
        devices: [],
      },
      {
        tone: "refused",
        words: "this read waits for the link to devbox",
        setting: null,
        relay: null,
        relayHere: null,
        pair: { kind: "none" },
        pairing: null,
        ended: null,
        devices: [],
      },
    ]);
  });

  test("the switch and the address are the setting as written, and pairing is offered while the line is up or still dialling, held with why while the relay dialled is one only this computer reaches", () => {
    const off = phoneView(
      {
        kind: "read",
        shown: {
          ...shown({ kind: "off" }, [], false),
          relay: "https://relay.example/path",
        },
      },
      NOW,
    );
    const dialling = phoneView(
      {
        kind: "read",
        shown: {
          ...shown({ kind: "dialling", attempt: 1, why: null }),
          relay: "https://relay.example",
        },
      },
      NOW,
    );
    const failed = phoneView(
      {
        kind: "read",
        shown: shown({ kind: "failed", why: "the disk is full" }),
      },
      NOW,
    );
    const up = (relay: string) =>
      phoneView(
        {
          kind: "read",
          shown: {
            ...shown({ kind: "up" }),
            relay,
            relayHere: { kind: "listening", url: "http://127.0.0.1:8080" },
          },
        },
        NOW,
      ).pair;
    expect([
      off.setting,
      off.pair,
      dialling.pair,
      failed.pair,
      up("https://relay.example"),
      up(""),
      up("http://127.0.0.1:8080"),
    ]).toEqual([
      { on: false, relay: "https://relay.example/path" },
      { kind: "none" },
      { kind: "open" },
      { kind: "none" },
      { kind: "open" },
      { kind: "held", why: PAIR_HELD },
      { kind: "held", why: PAIR_HELD },
    ]);
  });

  test("each device says its name, when it was paired and when it was last seen", () => {
    const view = phoneView(
      {
        kind: "read",
        shown: shown({ kind: "up" }, [
          DEVICE,
          {
            ...DEVICE,
            id: "otherdevicefingerprintabcdefghij",
            name: "Tablet",
            seen: "2026-11-23T10:00:00.000Z",
          },
        ]),
      },
      NOW,
    );
    expect(view.devices).toEqual([
      {
        id: DEVICE.id,
        name: "Rowan's phone",
        paired: "Paired 2d ago",
        seen: "Last seen 3m ago",
      },
      {
        id: "otherdevicefingerprintabcdefghij",
        name: "Tablet",
        paired: "Paired 2d ago",
        seen: "Last seen just now",
      },
    ]);
  });

  test("a live pairing code comes as a code to scan, the link and how long it works, and while the line still dials it says so beside it; an ended one, or one with the line down, is not shown", () => {
    const pairing = {
      code: "ABCD2345",
      link: LINK,
      ends: "2026-11-23T10:10:40.000Z",
    };
    const live = phoneView(
      { kind: "read", shown: { ...shown({ kind: "up" }), pairing } },
      NOW,
    ).pairing;
    const ended = phoneView(
      {
        kind: "read",
        shown: {
          ...shown({ kind: "up" }),
          pairing: { ...pairing, ends: "2026-11-23T09:59:59.000Z" },
        },
      },
      NOW,
    ).pairing;
    const dialling = phoneView(
      {
        kind: "read",
        shown: {
          ...shown({ kind: "dialling", attempt: 2, why: "dropped" }),
          pairing,
        },
      },
      NOW,
    ).pairing;
    const down = phoneView(
      { kind: "read", shown: { ...shown({ kind: "taken" }), pairing } },
      NOW,
    ).pairing;
    expect([live, ended, dialling, down]).toEqual([
      {
        code: "ABCD 2345",
        link: LINK,
        ends: "The code works for 10 more minutes.",
        connecting: null,
      },
      null,
      {
        code: "ABCD 2345",
        link: LINK,
        ends: "The code works for 10 more minutes.",
        connecting: PAIRING_CONNECTING,
      },
      null,
    ]);
  });

  test("a code that ended says how where the code was: used by a named phone, tried five times and not let in, or out of time; with the line down it says nothing", () => {
    const endedAs = (
      ended: CodeEnded,
      line: PhoneLine = { kind: "up" },
    ): string | null =>
      phoneView({ kind: "read", shown: { ...shown(line), ended } }, NOW).ended;
    expect([
      endedAs({ kind: "used", device: "iPhone 2" }),
      endedAs({ kind: "spent", tries: 5 }),
      endedAs({ kind: "expired" }),
      endedAs({ kind: "expired" }, { kind: "failed", why: "the disk is full" }),
    ]).toEqual([
      "The last code paired iPhone 2.",
      "Someone tried the last code 5 times without the right letters, so it stopped working and they were not let in.",
      "The last code ran out of time before a phone used it.",
      null,
    ]);
  });

  test("the minutes a code still works are whole ones it has left, never more than it has, and one while less than a minute is left", () => {
    const left = (ends: string): string | undefined =>
      phoneView(
        {
          kind: "read",
          shown: {
            ...shown({ kind: "up" }),
            pairing: { code: "ABCD2345", link: LINK, ends },
          },
        },
        NOW,
      ).pairing?.ends;
    expect([
      left("2026-11-23T10:10:40.000Z"),
      left("2026-11-23T10:09:30.000Z"),
      left("2026-11-23T10:01:59.000Z"),
      left("2026-11-23T10:00:20.000Z"),
    ]).toEqual([
      "The code works for 10 more minutes.",
      "The code works for 9 more minutes.",
      "The code works for 1 more minute.",
      "The code works for 1 more minute.",
    ]);
  });

  test("a link too long for a code to scan still comes as a link to copy", () => {
    const pairing = {
      code: "ABCD2345",
      link: `${LINK}&relay=${"x".repeat(120)}`,
      ends: "2026-11-23T10:01:00.000Z",
    };
    const view = phoneView(
      { kind: "read", shown: { ...shown({ kind: "up" }), pairing } },
      NOW,
    ).pairing;
    expect([view?.link, view?.ends]).toEqual([
      pairing.link,
      "The code works for 1 more minute.",
    ]);
  });
});

describe("the instructions for running a relay, as the app shows them", () => {
  const README = [
    "# The relay",
    "",
    "## Point Tend at it",
    "",
    "Write the address.",
    "",
    "## What a relay can see, and what it cannot",
    "",
    "Its length.",
    "",
    "```sh",
    "# a comment, not a heading",
    "```",
    "",
    "### The tests that hold this",
    "",
    "- a test",
    "",
    "## Run your own",
    "",
    "### Put https in front",
    "",
    "**Tailscale.**",
    "",
    "### Cloudflare",
    "",
    "Deploy it.",
    "",
  ].join("\n");

  test("they are the README's sections the app names, in the app's order, each under a heading of one size, each ending at the next heading of any size; then where the routes that need the repository are", () => {
    expect([RELAY_SHOWN, relayInstructions(README)]).toEqual([
      [
        "Put https in front",
        "What a relay can see, and what it cannot",
        "Point Tend at it",
      ],
      [
        "## Put https in front",
        "",
        "**Tailscale.**",
        "",
        "## What a relay can see, and what it cannot",
        "",
        "Its length.",
        "",
        "```sh",
        "# a comment, not a heading",
        "```",
        "",
        "## Point Tend at it",
        "",
        "Write the address.",
        "",
        RELAY_ELSEWHERE,
      ].join("\n"),
    ]);
  });

  test("the routes that need the repository are named in one line, with no address of a relay", () => {
    expect([
      RELAY_ELSEWHERE.split("\n").length,
      /https?:\/\//.test(RELAY_ELSEWHERE),
      RELAY_ELSEWHERE.includes('"Any container host"') &&
        RELAY_ELSEWHERE.includes('"Cloudflare"'),
    ]).toEqual([1, false, true]);
  });
});

describe("the phone's words under a machine's group", () => {
  test("name that group's machine, so under devbox they never read as the machine the window runs on", () => {
    expect([
      phoneReachesOf("devbox"),
      phoneReachesOf("this machine"),
      relayHereOf("this machine"),
    ]).toEqual([
      "A phone reaches devbox",
      "A phone reaches this machine",
      "Run a relay on this machine",
    ]);
  });
});

test("a phone asking to pair is named in the title, its number is shown in two groups of three, and the note says the same number", () => {
  expect(
    phoneAskView({
      id: "ask-1",
      name: "Rowan's iPhone",
      number: "482913",
      ends: "2026-11-23T10:02:00.000Z",
    }),
  ).toEqual({
    label: "Pair Rowan's iPhone?",
    title: { before: "Pair ", name: "Rowan's iPhone", after: "?" },
    number: "482 913",
    line: {
      before: "Pair only if ",
      name: "Rowan's iPhone",
      after: " shows the same number. It will reach this computer's gardens.",
    },
    note: {
      title: "Pair Rowan's iPhone?",
      body: "Pair only if the phone shows 482 913.",
    },
  });
});
