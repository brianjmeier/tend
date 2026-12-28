import { expect, test } from "bun:test";

import type { RelayState } from "../../client/src/relay";
import type { Refusal } from "../../client/src/sealed";
import {
  deviceNameOf,
  lineHeard,
  lineWorded,
  phoneWordsFor,
  wordedOn,
  phraseText,
  REPLACES,
  asOf,
  type Held,
  type LineWordShown,
  type PairingEnded,
  type Route,
} from "./phone-line";

const PHONE = phoneWordsFor("phone");
const {
  unconfirmed: UNCONFIRMED,
  line,
  offer: offerShown,
  outdated: outdatedWords,
  pairing: pairingShown,
  find: FIND,
} = PHONE;

const lineShown = (state: RelayState, now: number) => {
  const said = line(state, false, now);
  if (said === null) return null;
  const { title, words, doing, press } = said.shown;
  return { title, words, doing, press };
};

const lineWord = (state: RelayState, kept: boolean, now: number) => {
  const said = line(state, kept, now);
  return said?.kind === "word" ? said.shown : null;
};

const RELAY = "https://relay.example:8443";

const REFUSALS = [
  "closed",
  "unsealed",
  "unread",
  "unproved",
  "broken",
  "failed",
] as const satisfies readonly Refusal[];

const AT = 1_000_000;

test("the pairing card says in Tendy's words what it is doing, what it found and what to do next", () => {
  expect([
    FIND.looking,
    FIND.lookingHere,
    FIND.sameWifi,
    FIND.found,
    FIND.onThisWifi,
    FIND.notYours,
    FIND.none,
    FIND.joinOrScan,
    FIND.number,
    phraseText(FIND.pressPair("Studio desk")),
    FIND.itMatches,
    phraseText(FIND.waitingForPair("Studio desk")),
    phraseText(FIND.reaching("Studio desk")),
    FIND.scan,
    FIND.scanned,
    FIND.code,
    FIND.wrongCode,
    phraseText(FIND.paired("Studio desk")),
    FIND.opening,
    FIND.foundCode(["Studio desk"]),
    FIND.foundCode(["Studio desk", "Kitchen laptop"]),
    FIND.codeLetter(3),
  ]).toEqual([
    "Let's find your computer.",
    "Looking on this Wi-Fi…",
    "Open Tend on the computer, on the same Wi-Fi.",
    "I found these computers.",
    "Tend · on this Wi-Fi",
    "Not yours? Scan or type the code from it.",
    "I can't find your computer on this Wi-Fi.",
    "Join the computer's Wi-Fi, or scan the code: scanning works from any network.",
    "Does your computer show this number?",
    "If it does, press Pair on Studio desk and Yes here.",
    "Yes",
    "Waiting for Pair on Studio desk…",
    "Asking Studio desk…",
    "Point me at the code on the computer.",
    "Found it!",
    "What's the code on the computer?",
    "Hmm, that's not the code the computer shows.",
    "Paired! This phone reaches Studio desk.",
    "Opening Home…",
    "Found Studio desk",
    "Found Studio desk and Kitchen laptop",
    "Letter 3 of 8",
  ]);
});

test("a computer's name is its own piece of each sentence that names it, so it is never broken across lines, and the presses it names stand out", () => {
  expect([
    FIND.pressPair("Sam's MacBook Pro"),
    FIND.paired("Studio desk"),
  ]).toEqual([
    [
      { kind: "words", text: "If it does, press " },
      { kind: "press", text: "Pair" },
      { kind: "words", text: " on " },
      { kind: "name", text: "Sam's MacBook Pro" },
      { kind: "words", text: " and " },
      { kind: "press", text: "Yes" },
      { kind: "words", text: " here." },
    ],
    [
      { kind: "words", text: "Paired! This phone reaches " },
      { kind: "name", text: "Studio desk" },
      { kind: "words", text: "." },
    ],
  ]);
});

test("a phone kept off the local network, or refused the camera, is told so plainly and offered another way", () => {
  expect([
    FIND.denied,
    FIND.deniedHow,
    FIND.cameraRefused,
    FIND.cameraMissing,
    FIND.noCode,
  ]).toEqual([
    "I'm not allowed to look on this Wi-Fi.",
    "Scan the code or type it instead. To let me look, allow Tend on the local network in this phone's Settings.",
    "Tend may not use this phone's camera. Type the code instead, or allow the camera for Tend in this phone's Settings.",
    "This phone's camera cannot be used here. Type the code instead.",
    "No computer on this Wi-Fi is showing a code. Make one on the computer in Settings, then Phone and relay, or scan it instead.",
  ]);
});

test("a pairing asked from the list, a scan or a typed code ends with a way back on that same route, never a link to open", () => {
  const words = (ended: PairingEnded, route: Route): string =>
    pairingShown({ kind: "ended", ended, route }).words;
  expect([
    words(
      { kind: "denied", why: "the computer turned this phone away" },
      "list",
    ),
    words(
      { kind: "denied", why: "the computer is answering another phone" },
      "list",
    ),
    words(
      {
        kind: "denied",
        why: "phones asked this computer to pair 5 times in 10 minutes, so it hears the next ask once those minutes pass",
      },
      "list",
    ),
    words(
      { kind: "down", down: { kind: "refused", refusal: "unproved" } },
      "list",
    ),
    words({ kind: "down", down: { kind: "no-relay" } }, "list"),
    words({ kind: "down", down: { kind: "no-relay" } }, "scan"),
    words({ kind: "denied", why: "this pairing code no longer works" }, "scan"),
    words({ kind: "down", down: { kind: "away" } }, "code"),
    words({ kind: "spoiled" }, "link"),
  ]).toEqual([
    "The computer turned this phone away. Pick your computer to ask again.",
    "The computer is answering another phone. Pick your computer to ask again.",
    "Phones asked this computer to pair 5 times in 10 minutes, so it hears the next ask once those minutes pass. Pick your computer to ask again.",
    "The computer did not let this phone in in time. Pick your computer to ask again.",
    "This phone cannot reach the relay. Check this phone is online, then pick your computer again.",
    "This phone cannot reach the relay. Check this phone is online, then scan the code again.",
    "The computer refused the pairing: this pairing code no longer works. On the computer, open Settings, then Phone and relay, find the computer's name, make a new pairing code, and scan it.",
    "The relay answers, but the computer is not on it. Check Tend is running on the computer with the phone turned on, then type the code again.",
    "The pairing this phone kept could not be read, so pair this phone again. This phone stays listed on the computer until you remove it there.",
  ]);
});

test("while pairing, each step is said; each way it can end is said with what to do next", () => {
  const met = {
    kind: "differs",
    behind: "phone",
    ours: "0.1.1",
    theirs: "0.1.4",
  } as const;
  expect([
    pairingShown({ kind: "working", step: "dialling", relay: RELAY }),
    pairingShown({ kind: "working", step: "sealing", relay: RELAY }),
    pairingShown({ kind: "working", step: "proving", relay: RELAY }),
    pairingShown({
      kind: "ended",
      ended: { kind: "not-a-link" },
      route: "link",
    }),
    pairingShown({ kind: "ended", ended: { kind: "too-long" }, route: "link" }),
    pairingShown({
      kind: "ended",
      ended: { kind: "unreadable", why: "the address could not be parsed" },
      route: "scan",
    }),
    pairingShown({
      kind: "ended",
      ended: {
        kind: "name",
        why: "a phone's name holds no control characters",
      },
      route: "link",
    }),
    pairingShown({
      kind: "ended",
      ended: { kind: "denied", why: "this pairing code no longer works" },
      route: "link",
    }),
    pairingShown({
      kind: "ended",
      ended: { kind: "down", down: { kind: "no-relay" } },
      route: "link",
    }),
    pairingShown({
      kind: "ended",
      ended: { kind: "down", down: { kind: "away" } },
      route: "link",
    }),
    pairingShown({
      kind: "ended",
      ended: { kind: "down", down: { kind: "refused", refusal: "unproved" } },
      route: "link",
    }),
    pairingShown({
      kind: "ended",
      ended: { kind: "down", down: { kind: "dropped" } },
      route: "link",
    }),
    pairingShown({
      kind: "ended",
      ended: {
        kind: "down",
        down: { kind: "unpaired", why: "this pairing was revoked" },
      },
      route: "link",
    }),
    pairingShown({
      kind: "ended",
      ended: { kind: "down", down: { kind: "outdated", met } },
      route: "link",
    }),
  ]).toEqual([
    { tone: "working", words: "Reaching the relay at relay.example:8443." },
    {
      tone: "working",
      words:
        "Opening a sealed line to the computer through relay.example:8443.",
    },
    {
      tone: "working",
      words: "Pairing with the computer through relay.example:8443.",
    },
    {
      tone: "refused",
      words:
        "That is not a pairing link. On the computer, open Settings, then Phone and relay, find the computer's name, make a new pairing code, and open its link on this phone.",
    },
    {
      tone: "refused",
      words:
        "That link is too long to be a pairing link. On the computer, open Settings, then Phone and relay, find the computer's name, make a new pairing code, and open its link on this phone.",
    },
    {
      tone: "refused",
      words:
        "This phone could not read that link: the address could not be parsed. Update Tend on this phone, then scan the code again.",
    },
    {
      tone: "refused",
      words:
        "This phone's name was refused: a phone's name holds no control characters.",
    },
    {
      tone: "refused",
      words:
        "The computer refused the pairing: this pairing code no longer works. On the computer, open Settings, then Phone and relay, find the computer's name, and make a new pairing code.",
    },
    {
      tone: "refused",
      words:
        "This phone cannot reach the relay. Check this phone is online, then open the link again.",
    },
    {
      tone: "refused",
      words:
        "The relay answers, but the computer is not on it. Check Tend is running on the computer with the phone turned on, then open the link again.",
    },
    {
      tone: "refused",
      words:
        "The computer did not let this phone in in time. On the computer, open Settings, then Phone and relay, find the computer's name, make a new pairing code, and open its link on this phone.",
    },
    {
      tone: "refused",
      words:
        "The line to the computer closed before pairing. On the computer, open Settings, then Phone and relay, find the computer's name, make a new pairing code, and open its link on this phone.",
    },
    {
      tone: "refused",
      words:
        "The computer refused this phone: this pairing was revoked. On the computer, open Settings, then Phone and relay, find the computer's name, make a new pairing code, and open its link on this phone.",
    },
    { tone: "refused", words: outdatedWords(met) },
  ]);
});

test("a phone that forgot its pairing without the computer confirming says the computer may still list it, and how to remove it there", () => {
  expect([pairingShown({ kind: "unconfirmed" }), UNCONFIRMED]).toEqual([
    { tone: "said", words: UNCONFIRMED },
    "This phone forgot its pairing. The computer did not confirm, so it may still list this phone: revoke it there if it does.",
  ]);
});

test("a pairing that could not be read is said with both ways on: Tend opened again, or the phone paired again", () => {
  expect(
    PHONE.pairing({
      kind: "ended",
      ended: { kind: "unread", why: "its record is missing" },
      route: "link",
    }),
  ).toEqual({
    tone: "refused",
    words:
      "This phone could not read its pairing: its record is missing. Nothing was removed. Close Tend on this phone and open it again, or pair it again.",
  });
});

test("the outdated sentence says which side is behind and what to do, or that neither can be told", () => {
  expect([
    outdatedWords({
      kind: "differs",
      behind: "phone",
      ours: "0.1.1",
      theirs: "0.1.4",
    }),
    outdatedWords({
      kind: "differs",
      behind: "daemon",
      ours: "0.1.4",
      theirs: "0.1.1",
    }),
    outdatedWords({
      kind: "differs",
      behind: "unknown",
      ours: "0.1.4",
      theirs: "demo",
    }),
  ]).toEqual([
    "This phone's app (0.1.1) is older than Tend on the computer (0.1.4): install the phone's app again from the same Tend as the computer.",
    "Tend on the computer (0.1.1) is older than this phone's app (0.1.4): update Tend on the computer, then try again.",
    "This phone's app (0.1.4) and Tend on the computer (demo) speak different wires: install both from the same Tend.",
  ]);
});

test("two builds of one number name the computer first, since the phone may be the newer one", () => {
  expect(
    outdatedWords({
      kind: "differs",
      behind: "unknown",
      ours: "0.0.26",
      theirs: "0.0.26+872.ab12cd34.0123456789ab",
    }),
  ).toBe(
    "This phone's app and Tend on the computer are different builds of 0.0.26. Update Tend on the computer. If it has no update, install the app that belongs to its build, 0.0.26 (ab12cd34).",
  );
});

test("a computer's build without a candidate's name is not offered as the one to install", () => {
  expect(
    outdatedWords({
      kind: "differs",
      behind: "unknown",
      ours: "0.0.26",
      theirs: "0.0.26+0123456789ab",
    }),
  ).toBe(
    "This phone's app (0.0.26) and Tend on the computer (0.0.26) speak different wires: install both from the same Tend.",
  );
});

test("a line that is up shows nothing; one that is down says why, what the app is doing about it, and the one press that fits", () => {
  const waiting = (
    down: Extract<RelayState, { readonly kind: "waiting" }>["down"],
  ) => lineShown({ kind: "waiting", down, attempt: 2, again: AT + 8_000 }, AT);
  expect(lineShown({ kind: "up", computer: "0.0.1" }, AT)).toBeNull();
  expect(lineShown({ kind: "dialling", attempt: 1 }, AT)).toBeNull();
  expect([
    waiting({ kind: "no-relay" }),
    waiting({ kind: "away" }),
    waiting({ kind: "dropped" }),
    waiting({ kind: "refused", refusal: "closed" }),
    lineShown({ kind: "sealing", attempt: 3 }, AT),
    lineShown(
      { kind: "unpaired", why: "this pairing was revoked or never made" },
      AT,
    ),
    lineShown(
      {
        kind: "outdated",
        met: {
          kind: "differs",
          behind: "daemon",
          ours: "0.1.4",
          theirs: "0.1.1",
        },
      },
      AT,
    ),
  ]).toEqual([
    {
      title: "Cannot reach your computer",
      words:
        "Check this phone has Wi-Fi or mobile data. If it does, the connection to your computer may be down for a moment.",
      doing: "Trying again in 8 seconds.",
      press: "try",
    },
    {
      title: "Your computer is not answering",
      words:
        "Tend on your computer is not reachable: the computer may be asleep, Tend may be closed, or Phone may be off in Tend's Settings.",
      doing: "Trying again in 8 seconds.",
      press: "try",
    },
    {
      title: "The connection to your computer dropped",
      words: "Tend tries again by itself and shows what came last until then.",
      doing: "Trying again in 8 seconds.",
      press: "try",
    },
    {
      title: "Your computer did not open the connection",
      words: "Tend on your computer closed the connection before it was ready.",
      doing: "Trying again in 8 seconds.",
      press: "try",
    },
    {
      title: "Reconnecting to your computer",
      words:
        "The connection to your computer dropped, and Tend is opening it again.",
      doing: null,
      press: null,
    },
    {
      title: "This phone is not paired any more",
      words:
        "The computer refused this phone: this pairing was revoked or never made.",
      doing: null,
      press: "pair",
    },
    {
      title: "This phone and the computer speak different versions",
      words:
        "Tend on the computer (0.1.1) is older than this phone's app (0.1.4): update Tend on the computer, then try again.",
      doing: null,
      press: "try",
    },
  ]);
});

test("a line coming back is one short word for a bar, never on the first try, with what its sheet says, the press that fits, and no count of tries", () => {
  const waiting = (
    down: Extract<RelayState, { readonly kind: "waiting" }>["down"],
  ) =>
    lineWord(
      { kind: "waiting", down, attempt: 3, again: AT + 8_000 },
      false,
      AT,
    );
  expect([
    lineWord({ kind: "up", computer: "0.0.1" }, false, AT),
    lineWord({ kind: "dialling", attempt: 1 }, false, AT),
    lineWord({ kind: "stopped" }, false, AT),
    line({ kind: "unpaired", why: "revoked" }, false, AT)?.kind,
    line(
      {
        kind: "outdated",
        met: {
          kind: "differs",
          behind: "daemon",
          ours: "0.1.4",
          theirs: "0.1.1",
        },
      },
      false,
      AT,
    )?.kind,
  ]).toEqual([null, null, null, "notice", "notice"]);
  const WAITS =
    "Messages you write now wait here and go once the connection is back.";
  expect([
    lineWord({ kind: "dialling", attempt: 2 }, false, AT),
    lineWord({ kind: "sealing", attempt: 3 }, false, AT),
    lineWord({ kind: "proving", attempt: 4 }, false, AT),
  ]).toEqual(
    Array(3).fill({
      kind: "reconnecting",
      word: "Reconnecting…",
      title: "Reconnecting to your computer",
      words:
        "The connection to your computer dropped, and Tend is opening it again.",
      doing: null,
      press: null,
      waits: WAITS,
    }),
  );
  const shown = [
    waiting({ kind: "no-relay" }),
    waiting({ kind: "away" }),
    waiting({ kind: "dropped" }),
    waiting({ kind: "refused", refusal: "closed" }),
  ];
  expect(
    shown.map((one) => [
      one?.kind,
      one?.word,
      one?.doing,
      one?.press,
      one?.waits,
    ]),
  ).toEqual(
    Array(4).fill([
      "waiting",
      "Not connected",
      "Trying again in 8 seconds.",
      "try",
      WAITS,
    ]),
  );
  expect(shown.map((one) => one?.title)).toEqual([
    "Cannot reach your computer",
    "Your computer is not answering",
    "The connection to your computer dropped",
    "Your computer did not open the connection",
  ]);
  expect(asOf("17:21")).toBe("as of 17:21");
});

test("a waiting line's sheet never blames this phone alone, never names the relay, and names the phone at most once", () => {
  const said = (
    down: Extract<RelayState, { readonly kind: "waiting" }>["down"],
  ) => {
    const shown = lineWord(
      { kind: "waiting", down, attempt: 3, again: AT + 8_000 },
      false,
      AT,
    )!;
    return [
      shown.word,
      shown.title,
      shown.words,
      shown.doing,
      shown.waits,
    ].join(" ");
  };
  const all = [
    said({ kind: "no-relay" }),
    said({ kind: "away" }),
    said({ kind: "dropped" }),
    ...REFUSALS.map((refusal) => said({ kind: "refused", refusal })),
  ];
  expect(
    all.map((words) => [
      /offline|relay|\bline\b|seal/i.test(words),
      words.match(/this phone/gi)?.length ?? 0,
    ]),
  ).toEqual([
    [false, 1],
    [false, 0],
    [false, 0],
    ...REFUSALS.map(() => [false, 0]),
  ]);
});

test("once the line falls, it is worded as fallen through the retries, until it is up, turned away or tried", () => {
  const fell: RelayState = {
    kind: "waiting",
    down: { kind: "away" },
    attempt: 2,
    again: AT + 4_000,
  };
  const dialling: RelayState = { kind: "dialling", attempt: 3 };
  const after = (...heard: Parameters<typeof lineHeard>[1][]) =>
    wordedOn(heard.reduce(lineHeard, lineWorded(fell)));
  const state = (one: RelayState) => ({ kind: "state", state: one }) as const;
  expect([
    after(state(dialling)),
    after(state(dialling), state({ kind: "sealing", attempt: 3 })),
    after(state(dialling), state({ kind: "up", computer: "0.1.0" })),
    after(state(dialling), state({ kind: "stopped" })),
    after(state(dialling), { kind: "tried" }),
    after({ kind: "tried" }, state(dialling)),
    wordedOn(lineHeard(lineWorded(dialling), state(dialling))),
  ]).toEqual([
    fell,
    fell,
    { kind: "up", computer: "0.1.0" },
    { kind: "stopped" },
    dialling,
    dialling,
    dialling,
  ]);
});

test("gardens kept from before say they are catching up until the computer's own arrive, unless the line has a word of its own or turned the phone away", () => {
  const behind: LineWordShown = {
    kind: "behind",
    word: "Catching up",
    title: "Catching up with the computer",
    words:
      "This is what came from your computer last. What is new is on its way.",
    doing: null,
    press: null,
    waits: null,
  };
  expect([
    lineWord({ kind: "up", computer: "0.0.1" }, true, AT),
    lineWord({ kind: "dialling", attempt: 1 }, true, AT),
    lineWord({ kind: "stopped" }, true, AT),
    lineWord({ kind: "dialling", attempt: 2 }, true, AT)?.kind,
    lineWord(
      { kind: "waiting", down: { kind: "dropped" }, attempt: 2, again: AT },
      true,
      AT,
    )?.kind,
    line({ kind: "unpaired", why: "revoked" }, true, AT)?.kind,
  ]).toEqual([behind, behind, behind, "reconnecting", "waiting", "notice"]);
});

test("the time before the next dial is said in whole seconds and never below one", () => {
  const shown = (left: number) =>
    lineShown(
      { kind: "waiting", down: { kind: "away" }, attempt: 1, again: AT + left },
      AT,
    )?.doing;
  expect([
    shown(1_000),
    shown(1_500),
    shown(0),
    shown(-400),
    shown(30_000),
  ]).toEqual([
    "Trying again in 1 second.",
    "Trying again in 2 seconds.",
    "Trying again now.",
    "Trying again now.",
    "Trying again in 30 seconds.",
  ]);
});

test("a phone pairs under the name of its kind, with the device that name is, and an iPad that says it is a Mac is named by its touch", () => {
  expect([
    deviceNameOf(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15",
      5,
    ),
    deviceNameOf(
      "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15",
      5,
    ),
    deviceNameOf(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15",
      5,
    ),
    deviceNameOf(
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile",
      5,
    ),
    deviceNameOf(
      "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36",
      10,
    ),
    deviceNameOf("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0),
  ]).toEqual([
    { name: "iPhone", device: "phone" },
    { name: "iPad", device: "iPad" },
    { name: "iPad", device: "iPad" },
    { name: "Android phone", device: "phone" },
    { name: "Android tablet", device: "tablet" },
    { name: "Phone", device: "phone" },
  ]);
});

const CODE = "ABCD2345";

const LINK = { relay: RELAY, route: "r", code: CODE, seal: "s" };

const linkThrough = (relay: string) => ({ ...LINK, relay });

test("a pairing link that arrives with no pairing kept pairs nothing by itself: it shows the link's code, names the relay, says to close it when the computer is not showing that code, and pairs only on a press", () => {
  expect(offerShown({ kind: "offered", link: LINK }, { kind: "none" })).toEqual(
    {
      title: "A pairing link arrived",
      code: CODE,
      words:
        "It pairs this phone with the computer that shows this code, through relay.example:8443. If the computer is not showing this code, close this.",
      tone: "working",
      presses: ["pair", "close"],
    },
  );
});

test("a pairing link that arrives over a kept pairing shows its code, names both relays, says the pairing it has now is then removed from its computer, and waits for a press; pairing with it, and how that ends, are said over the kept one", () => {
  const kept: Held = { kind: "kept", relay: "https://relay.tend.dev" };
  expect([
    offerShown({ kind: "offered", link: LINK }, kept),
    offerShown({ kind: "offered", link: linkThrough(kept.relay) }, kept),
    offerShown({ kind: "working", step: "sealing", relay: RELAY }, kept),
    offerShown(
      { kind: "ended", ended: { kind: "too-long" }, route: "link" },
      kept,
    ),
    offerShown(
      {
        kind: "ended",
        ended: { kind: "denied", why: "this pairing code no longer works" },
        route: "link",
      },
      kept,
    ),
  ]).toEqual([
    {
      title: "A pairing link arrived",
      code: CODE,
      words: `It would pair this phone with the computer that shows this code, through relay.example:8443 instead of relay.tend.dev. The pairing it has now is then removed from its computer. If the computer is not showing this code, close this.`,
      tone: "working",
      presses: ["replace", "keep"],
    },
    {
      title: "A pairing link arrived",
      code: CODE,
      words: `It would pair this phone again, with the computer that shows this code, through relay.tend.dev. ${REPLACES} If the computer is not showing this code, close this.`,
      tone: "working",
      presses: ["replace", "keep"],
    },
    {
      title: "Pairing with the new link",
      code: null,
      words:
        "Opening a sealed line to the computer through relay.example:8443.",
      tone: "working",
      presses: [],
    },
    {
      title: "This phone stays paired as it was",
      code: null,
      words:
        "That link is too long to be a pairing link. On the computer, open Settings, then Phone and relay, find the computer's name, make a new pairing code, and open its link on this phone.",
      tone: "refused",
      presses: ["close"],
    },
    {
      title: "This phone stays paired as it was",
      code: null,
      words:
        "The computer refused the pairing: this pairing code no longer works. On the computer, open Settings, then Phone and relay, find the computer's name, and make a new pairing code.",
      tone: "refused",
      presses: ["close"],
    },
  ]);
});

test("a pairing kept in place of another, when the computer it was paired with before did not confirm removing it, says that computer may still list this phone", () => {
  expect(
    offerShown({ kind: "unconfirmed" }, { kind: "kept", relay: RELAY }),
  ).toEqual({
    title: "Paired with the new link",
    code: null,
    words:
      "The computer this phone was paired with before did not confirm, so it may still list this phone: revoke it there if it does.",
    tone: "said",
    presses: ["close"],
  });
});

test("a pairing link that arrives while another pairing is on its way shows its code, names both relays and pairs with it only on a press", () => {
  expect([
    offerShown(
      { kind: "offered", link: LINK },
      { kind: "pairing", relay: "https://relay.tend.dev" },
    ),
    offerShown(
      { kind: "ended", ended: { kind: "not-a-link" }, route: "link" },
      { kind: "pairing", relay: "https://relay.tend.dev" },
    ),
  ]).toEqual([
    {
      title: "A pairing link arrived",
      code: CODE,
      words:
        "It would pair this phone with the computer that shows this code, through relay.example:8443 instead of relay.tend.dev. If the computer is not showing this code, close this.",
      tone: "working",
      presses: ["replace", "close"],
    },
    {
      title: "That link was not used",
      code: null,
      words:
        "That is not a pairing link. On the computer, open Settings, then Phone and relay, find the computer's name, make a new pairing code, and open its link on this phone.",
      tone: "refused",
      presses: ["close"],
    },
  ]);
});

test("one word names the device in every sentence about it: an iPad and a tablet say what they are, and the paired machine is the computer", () => {
  const IPAD = phoneWordsFor("iPad");
  expect([
    IPAD.title,
    phraseText(IPAD.find.paired("Studio desk")),
    IPAD.find.cameraRefused,
    IPAD.staysListed,
    IPAD.unconfirmed,
    IPAD.leaving,
    IPAD.offer({ kind: "offered", link: LINK }, { kind: "none" }).words,
    IPAD.line(
      { kind: "unpaired", why: "this pairing was revoked or never made" },
      false,
      AT,
    )?.shown,
    phraseText(phoneWordsFor("tablet").find.paired("Studio desk")),
  ]).toEqual([
    "This iPad",
    "Paired! This iPad reaches Studio desk.",
    "Tend may not use this iPad's camera. Type the code instead, or allow the camera for Tend in this iPad's Settings.",
    "This iPad stays listed on the computer until you remove it there.",
    "This iPad forgot its pairing. The computer did not confirm, so it may still list this iPad: revoke it there if it does.",
    "Asking the computer to remove this iPad from its list.",
    "It pairs this iPad with the computer that shows this code, through relay.example:8443. If the computer is not showing this code, close this.",
    {
      title: "This iPad is not paired any more",
      words:
        "The computer refused this iPad: this pairing was revoked or never made.",
      doing: null,
      press: "pair",
    },
    "Paired! This tablet reaches Studio desk.",
  ]);
  expect([
    IPAD.tooBig,
    IPAD.homeElsewhere.words,
    IPAD.appearance,
    PHONE.appearance,
  ]).toEqual([
    "this iPad sends at most 7 MB to the computer at once",
    "Start it there: open Tend on the computer and press “Start Home here”. This iPad opens the garden by itself once Home is there.",
    "On an iPad, Tend follows the iPad's own light and dark.",
    "On a phone, Tend follows the phone's own light and dark.",
  ]);
});
