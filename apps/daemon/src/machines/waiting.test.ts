import { afterEach, describe, expect, test } from "bun:test";

import {
  ABOUT_NOTHING,
  decodeWith,
  PageId,
  RegionId,
  TendyId,
  startingWords,
  type Hand,
  type Json,
  type MailAbout,
} from "../../../../packages/protocol/src/index";
import { decoded } from "../../../../packages/protocol/test-support/decoded";
import { fakePipe, type FakePipe } from "../../../../packages/pipe/src/fake";
import { done, refused } from "../../../../packages/tend/src/answers";
import { FAR_READ_MS } from "../../../../packages/tend/src/far";
import {
  FAKE_START,
  fakeWorld,
  seededRandom,
  seqIds,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import type { MachineId } from "../../../../packages/world/src/index";
import {
  LISTS_NOTHING,
  link,
  mintLinkCredential,
  PING_AFTER_MS,
  PING_WAIT_MS,
  serveLink,
  type Link,
  type Served,
} from "../link/index";
import { reading, type Handler, type Read } from "../serve/index";
import { unreadWords } from "./far";
import { openWriter, type Writer } from "../state/index";
import {
  askedAgain,
  route,
  type Host,
  type RouteOptions,
  notWritten,
} from "./route";
import {
  ASK_AGAIN_MS,
  GIVEN_UP_AFTER_MS,
  openWaits,
  refusalOf,
  UNREAD_WAITS,
  WAITING,
  WAITING_AT_MOST,
  waitingCalls,
  type Waits,
} from "./waiting";

let says = 0;

const nextSay = (): string => `say-${(says += 1)}`;

const devbox = "devbox" as MachineId;
const laptop = "laptop" as MachineId;
const home = "local" as MachineId;
const FAR = TendyId.spelled("t-far");
const ALSO_FAR = TendyId.spelled("t-also-far");
const ASTRAY = TendyId.spelled("t-astray");
const NEAR = TendyId.spelled("t-near");
const FERN = TendyId.spelled("t-fern");
const FAR_NAME = "Willow";
const STATE = "/tend/state";
const reported: string[] = [];
const report = (what: string, error: unknown): void => {
  reported.push(`${what}: ${String(error)}`);
};
const lives: AbortController[] = [];
const cancelled: string[] = [];

afterEach(() => {
  cancelled.length = 0;
  lives.splice(0).forEach((life) => life.abort());
  expect(reported).toEqual([]);
  reported.length = 0;
});

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 30; tick += 1)
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
};

type How =
  | "answer"
  | "refuse"
  | "fail"
  | "hang"
  | "unread"
  | "starting"
  /** A machine on an older Tend, whose link answers the id with this from then on. */
  | "startingForGood";

type Heard = {
  readonly id: string;
  readonly name: string;
  readonly by: Hand;
  readonly body: string;
};

type Told = {
  readonly tendy: TendyId;
  readonly words: string;
  readonly key: string;
};

const HOSTS: Readonly<Record<string, Host>> = {
  [FAR]: { kind: "away", machine: devbox },
  [ALSO_FAR]: { kind: "away", machine: devbox },
  [ASTRAY]: { kind: "away", machine: laptop },
  [NEAR]: { kind: "here" },
};

const waitsUnder = (id: string) => ({ kind: "waits", id, machine: devbox });

const bodyOf = (input: Json): string => {
  const { body, words } = input as {
    readonly body?: unknown;
    readonly words?: unknown;
  };
  return String(body ?? words);
};

const MAILED = {
  kind: "answered",
  value: { kind: "read", answer: done("mailed", FAR) },
} as const;

const REFUSED = {
  kind: "answered",
  value: {
    kind: "read",
    answer: {
      kind: "refused",
      refusal: {
        kind: { kind: "gone" },
        why: `${FAR} has ended on devbox`,
      },
    },
  },
} as const;

const servedBy = (
  heard: Heard[],
  inputs: Json[],
  plan: How[],
  held: (() => void)[],
): Served => ({
  call: async (id, by, name, input, signal) => {
    heard.push({ id, name, by, body: bodyOf(input) });
    inputs.push(input);
    const how = plan.shift() ?? "answer";
    if (how === "answer") return MAILED;
    if (how === "refuse") return REFUSED;
    if (how === "unread")
      return { kind: "failed", why: unreadWords(devbox, home) };
    if (how === "starting") return { kind: "notRun", why: startingWords(name) };
    if (how === "startingForGood")
      return { kind: "failed", why: startingWords(name) };
    if (how === "fail")
      return {
        kind: "failed",
        why: `local spoke in the hand of ${FERN}, which runs on devbox`,
      };
    return new Promise((resolve) => {
      held.push(() => {
        const then = plan.shift();
        if (then === "starting")
          return resolve({ kind: "notRun", why: startingWords(name) });
        resolve(then === "refuse" ? REFUSED : MAILED);
      });
      signal.addEventListener(
        "abort",
        () => {
          cancelled.push(id);
          resolve({ kind: "failed", why: "stopped" });
        },
        { once: true },
      );
    });
  },
  frames: async function* () {},
  listedAt: () => LISTS_NOTHING,
});

type Start = "up" | "down" | "dialing";

type Bench = {
  readonly w: FakeWorld;
  readonly pipe: FakePipe;
  readonly heard: Heard[];
  readonly inputs: readonly Json[];
  readonly here: string[];
  readonly told: Told[];
  readonly touches: number[];
  readonly plan: How[];
  readonly held: (() => void)[];
  linkNow: Link | null;
  started: boolean;
  waits: Waits;
  writer: Writer;
  mail(to: TendyId, body: string): Promise<unknown>;
  mailAs(
    by: Hand,
    to: TendyId,
    body: string,
    about: MailAbout,
  ): Promise<unknown>;
  mailUnkeyed(to: TendyId, body: string): Promise<unknown>;
  say(to: TendyId, words: string): Promise<unknown>;
  stop(to: TendyId): Promise<unknown>;
  follow(): void;
  restart(): Promise<void>;
  kept(): readonly string[];
  keptIds(): readonly string[];
  linkOver(pipe: FakePipe): Link;
};

const bench = async (
  start: Start,
  root: TendyId | null = null,
): Promise<Bench> => {
  const w = fakeWorld(FAKE_START);
  const life = new AbortController();
  lives.push(life);
  const pipe = fakePipe();
  const credential = mintLinkCredential({ random: seededRandom(9n) });
  const heard: Heard[] = [];
  const inputs: Json[] = [];
  const plan: How[] = [];
  const held: (() => void)[] = [];
  void serveLink(
    pipe.serve(devbox),
    home,
    credential,
    servedBy(heard, inputs, plan, held),
    { clock: w.clock },
    report,
    life.signal,
  ).catch((error: unknown) => report("serving devbox", error));
  if (start === "down") pipe.refuse(devbox, { kind: "unreachable" });
  if (start === "dialing") pipe.stall(devbox);
  const linkOver = (over: FakePipe): Link =>
    link(devbox, over, credential, { clock: w.clock }, report, life.signal);
  const opened = await openWriter(w.world, STATE, "the waiting test");
  if (opened.kind !== "opened") throw new Error(JSON.stringify(opened));
  const here: string[] = [];
  const told: Told[] = [];
  const touches: number[] = [];
  const ids = seqIds();
  const tell = async (
    tendy: TendyId,
    words: string,
    key: string,
  ): Promise<void> => {
    told.push({ tendy, words, key });
  };
  const waitsOn = (writer: Writer): Waits =>
    openWaits({
      writer,
      clock: w.clock,
      ids,
      link: (machine) => (machine === devbox ? b.linkNow : null),
      started: () => b.started,
      named: (tendy) => (tendy === FAR ? FAR_NAME : "Fern"),
      tell,
      touched: () => touches.push(touches.length),
      report,
    });
  const table: readonly Handler[] = [
    reading("mail.deliver", "runtime", async (input) => {
      here.push(input.body);
      return { kind: "read", answer: done("mailed", input.to) };
    }),
    reading("tendies.say", "app", async () => ({
      kind: "read",
      answer: done("said", "here"),
    })),
    reading("tendies.stop", "app", async () => ({
      kind: "read",
      answer: { kind: "stopped" as const, withdrawn: [] },
    })),
    reading("overlay.say", "app", async () => ({
      kind: "read",
      answer: done("said", "here"),
    })),
  ];
  const options = (): RouteOptions => ({
    jobOf: () => null,
    machine: home,
    host: (tendy) => HOSTS[tendy]!,
    keeps: () => null,
    root: () => root,
    link: (machine) => (machine === devbox ? b.linkNow : null),
    linked: () => [devbox],
    clock: w.clock,
    ids,
    waits: b.waits,
    neverWritten: (_name, input) => {
      const said = JSON.stringify(input);
      if (said.includes(HIDDEN))
        return { kind: "hidden", what: "a hidden answer" };
      return said.includes(UNLISTED) ? { kind: "unlisted" } : null;
    },
    readAfter: async () => true,
    toolChangesNoneOfIt: () => false,
    keepStarted: async () => {},
    report,
    keptFor: () => null,
    moving: () => null,
    heldHere: async () => null,
    life: life.signal,
  });
  const mailed = (
    by: Hand,
    to: TendyId,
    body: string,
    about: MailAbout,
    key: string | null,
  ): Promise<unknown> =>
    route(table, options())
      .find((one) => one.name === "mail.deliver")!
      .run(
        { to, from: "quiet fern", body, key, about },
        {
          kind: "runtime",
          hand: by as Extract<Hand, { readonly kind: "tendy" | "tend" }>,
          made: { kind: "asked" },
          claim: null,
          from: "here",
        },
        life.signal,
      );
  let following: AbortController | null = null;
  const b: Bench = {
    w,
    pipe,
    heard,
    inputs,
    here,
    told,
    touches,
    plan,
    held,
    linkNow: null,
    started: false,
    waits: waitsOn(opened.writer),
    writer: opened.writer,
    mail: (to, body) =>
      b.mailAs({ kind: "tendy", tendy: FERN }, to, body, ABOUT_NOTHING),
    mailAs: (by, to, body, about) => mailed(by, to, body, about, `key-${body}`),
    mailUnkeyed: (to, body) =>
      mailed({ kind: "tendy", tendy: FERN }, to, body, ABOUT_NOTHING, null),
    say: (to, words) =>
      route(table, options())
        .find((one) => one.name === "tendies.say")!
        .run(
          {
            tendy: to,
            words,
            id: nextSay(),
            goes: "now",
            files: [],
            pointed: [],
          },
          { kind: "app", made: { kind: "asked" }, claim: null, from: "here" },
          life.signal,
        ),
    stop: (to) =>
      route(table, options())
        .find((one) => one.name === "tendies.stop")!
        .run(
          { tendy: to },
          { kind: "app", made: { kind: "asked" }, claim: null, from: "here" },
          life.signal,
        ),
    follow: () => {
      const stop = new AbortController();
      lives.push(stop);
      following = stop;
      void b.waits
        .follow(askedAgain(table, options()), stop.signal)
        .catch((error: unknown) => report("following", error));
    },
    restart: async () => {
      following?.abort();
      await b.writer.close();
      const again = await openWriter(w.world, STATE, "the waiting test");
      if (again.kind !== "opened") throw new Error(JSON.stringify(again));
      b.writer = again.writer;
      b.waits = waitsOn(again.writer);
    },
    kept: () => {
      const read = decodeWith(waitingCalls, b.writer.doc().part(WAITING) ?? []);
      return read.kind === "decoded"
        ? read.value.map(
            (one) =>
              `${one.procedure} ${one.machine} ${bodyOf(one.input)} ${one.at}${one.refused === null ? "" : ` refused: ${one.refused.why}`}`,
          )
        : [read.why];
    },
    keptIds: () => {
      const read = decodeWith(waitingCalls, b.writer.doc().part(WAITING) ?? []);
      return read.kind === "decoded"
        ? read.value.map((one) => one.id)
        : [read.why];
    },
    linkOver,
  };
  b.linkNow = linkOver(pipe);
  await settle();
  return b;
};

const mend = async (b: Bench): Promise<void> => {
  b.pipe.admit(devbox);
  b.pipe.flow(devbox);
  b.w.clock.advance(1_000);
  await settle();
};

const AT = new Date(FAKE_START).toISOString();

const HIDDEN = "the passcode 4471";

const UNLISTED = "to a card no longer listed";

test("what was on a screen, kept by an older version with words said about an app or from the phone, is gone from the state document once this daemon opens it", async () => {
  const b = await bench("down", FAR);
  const kept = (id: string, procedure: string, input: Json): Json => ({
    id,
    procedure,
    about: { kind: "tendy", tendy: FAR },
    input,
    hand: { kind: "person" },
    machine: devbox,
    at: AT,
    refused: null,
  });
  await b.writer.commit(
    () =>
      new Map([
        [
          WAITING,
          [
            kept("call-overlay", "overlay.say", {
              words: "What is this?",
              id: "say-overlay",
              pointed: [],
              seen: { app: "Notes", title: "Ferns", text: HIDDEN },
            }),
            kept("call-phone", "phone.say", {
              id: "say-phone",
              words: "What is this?",
              seen: { app: "Notes", text: HIDDEN },
            }),
          ],
        ],
      ]),
  );
  await b.restart();
  b.follow();
  await settle();
  const stored = JSON.stringify(b.writer.doc().part(WAITING) ?? []);
  expect([stored.includes(HIDDEN), b.kept().length]).toEqual([false, 2]);
});

test("words typed into an answer an older version kept are gone from the state document once this daemon opens it, and the answer waits to be given again instead of being sent", async () => {
  const b = await bench("down", FAR);
  const answer = (id: string, refused: Json): Json => ({
    id,
    procedure: "asks.answer",
    about: { kind: "kept", what: "ask", id: "ask-far" },
    input: {
      ask: "ask-far",
      version: 1,
      replies: [
        { kind: "picked", labels: ["Yes"], words: "" },
        { kind: "words", words: HIDDEN },
      ],
    },
    hand: { kind: "person" },
    machine: devbox,
    at: AT,
    refused,
  });
  await b.writer.commit(
    () =>
      new Map([
        [
          WAITING,
          [
            answer("call-waiting", null),
            answer("call-refused", {
              kind: { kind: "unreachable" },
              why: "devbox refused it",
            }),
          ],
        ],
      ]),
  );
  await b.restart();
  b.follow();
  await mend(b);
  const stored = JSON.stringify(b.writer.doc().part(WAITING) ?? []);
  expect([stored.includes(HIDDEN), b.inputs, b.kept().length]).toEqual([
    false,
    [],
    2,
  ]);
  expect(b.kept().every((line) => line.includes(" refused: "))).toBe(true);
});

test("words an older version kept with what was on the screen go without it once the link is back", async () => {
  const b = await bench("down", FAR);
  const spoken = { words: "What is this?", id: "say-old", pointed: [] };
  await b.writer.commit(
    () =>
      new Map([
        [
          WAITING,
          [
            {
              id: "call-old",
              procedure: "overlay.say",
              about: { kind: "tendy", tendy: FAR },
              input: {
                ...spoken,
                seen: { app: "Notes", title: "Ferns", text: "Water on Monday" },
              },
              hand: { kind: "person" },
              machine: devbox,
              at: AT,
              refused: null,
            },
          ],
        ],
      ]),
  );
  await b.restart();
  b.follow();
  await mend(b);
  expect(b.inputs).toEqual([
    { ...spoken, seen: { app: "Notes", title: "", text: "" } },
  ]);
});

describe("a call that must never be written is not kept", () => {
  test("with its link giving no answer it is refused in words that say to send it again, and the state document never holds it", async () => {
    const b = await bench("down");
    const read = (await b.say(FAR, HIDDEN)) as {
      readonly answer: { readonly refusal: { readonly why: string } };
    };
    expect(read.answer.refusal.why).toBe(
      notWritten(devbox, { kind: "hidden", what: "a hidden answer" }),
    );
    expect([
      b.kept(),
      b.waits.listed(),
      JSON.stringify(b.writer.doc().part(WAITING) ?? []).includes(HIDDEN),
    ]).toEqual([[], [], false]);
  });

  test("with calls already waiting for that machine it is refused the same way, without being tried", async () => {
    const b = await bench("down");
    await b.say(FAR, "first");
    const read = (await b.say(FAR, HIDDEN)) as {
      readonly answer: { readonly refusal: { readonly why: string } };
    };
    expect([read.answer.refusal.why, b.kept().length]).toEqual([
      notWritten(devbox, { kind: "hidden", what: "a hidden answer" }),
      1,
    ]);
  });
});

describe("an answer to a card no longer listed is not kept", () => {
  test("with its link giving no answer it is refused in words that say the card is no longer listed, not to send it again", async () => {
    const b = await bench("down");
    const read = (await b.say(FAR, UNLISTED)) as {
      readonly answer: { readonly refusal: { readonly why: string } };
    };
    const why = read.answer.refusal.why;
    expect([
      why === notWritten(devbox, { kind: "unlisted" }),
      why.includes("no longer listed"),
      why.includes("send it again"),
      b.kept(),
    ]).toEqual([true, true, false, []]);
  });
});

describe("a call whose entry says kept is kept when its link gives no answer", () => {
  test("with the link down it is not sent, it is answered that it waits, under the id it is kept under and for the machine, and it is kept with its procedure, machine, input, hand and when", async () => {
    const b = await bench("down");
    expect(await b.mail(FAR, "first")).toEqual(waitsUnder(b.keptIds()[0]!));
    expect(b.keptIds()).toEqual(["id-1"]);
    expect([b.heard, b.here, b.kept()]).toEqual([
      [],
      [],
      [`mail.deliver devbox first ${AT}`],
    ]);
    const kept = decoded(waitingCalls, b.writer.doc().part(WAITING));
    expect(kept.map((one) => one.hand)).toEqual([
      { kind: "tendy", tendy: FERN },
    ]);
  });

  test("with the link still dialing it is kept without waiting for it", async () => {
    const b = await bench("dialing");
    expect([
      b.linkNow!.state().kind,
      await b.mail(FAR, "first"),
      b.kept(),
    ]).toEqual([
      "dialing",
      waitsUnder("id-1"),
      [`mail.deliver devbox first ${AT}`],
    ]);
  });

  const passing = async (b: Bench, ms: number): Promise<void> => {
    for (let left = ms; left > 0; left -= ASK_AGAIN_MS) {
      b.w.clock.advance(Math.min(left, ASK_AGAIN_MS));
      await settle();
    }
  };

  const lateMail = async (): Promise<Bench> => {
    const b = await bench("up");
    b.follow();
    b.plan.push("hang");
    const mailing = b.mail(FAR, "first");
    await settle();
    await passing(b, FAR_READ_MS);
    expect(await mailing).toEqual(waitsUnder("id-1"));
    return b;
  };

  test("mail to a machine that is linked and slow to answer is answered that it waits within a far read's time, and leaves the list once the machine answers what it was first sent", async () => {
    const b = await lateMail();
    const before = b.kept();
    b.held.forEach((release) => release());
    await settle();
    expect([before, b.kept(), b.heard.length, cancelled, b.told]).toEqual([
      [`mail.deliver devbox first ${new Date(b.w.clock.now()).toISOString()}`],
      [],
      1,
      [],
      [],
    ]);
  });

  test("a call that is slow there holds up no other: words to another Tendy on that machine are carried meanwhile", async () => {
    const b = await lateMail();
    const other = await b.say(ALSO_FAR, "second");
    expect([other, b.heard.map((one) => one.body), b.keptIds()]).toEqual([
      MAILED.value,
      ["first", "second"],
      ["id-1"],
    ]);
  });

  test("a secret answer is still carried while another call is slow there, since the link is up", async () => {
    const b = await lateMail();
    expect(await b.say(ALSO_FAR, HIDDEN)).toEqual(MAILED.value);
  });

  test("a slow call whose link then drops is asked again under its own id once the link is back", async () => {
    const b = await lateMail();
    b.pipe.refuse(devbox, { kind: "unreachable" });
    b.pipe.cut(devbox);
    await settle();
    const second = await b.mail(ALSO_FAR, "second");
    await mend(b);
    b.held.forEach((release) => release());
    await settle();
    expect([
      second,
      b.heard.map((one) => [one.id, one.body]),
      b.kept(),
    ]).toEqual([
      waitsUnder("id-2"),
      [
        ["id-1", "first"],
        ["id-2", "second"],
      ],
      [],
    ]);
  });

  test("a slow call refused in the end tells the Tendy that made it", async () => {
    const b = await lateMail();
    b.plan.push("refuse");
    b.held.forEach((release) => release());
    await settle();
    expect([b.told.map((one) => one.tendy), b.kept()]).toEqual([[FERN], []]);
  });

  test("a slow call this daemon cannot write down is waited for, and answered as the machine answers it", async () => {
    const b = await bench("up");
    await b.writer.close();
    b.plan.push("hang");
    const mailing = b.mail(FAR, "first");
    await settle();
    await passing(b, FAR_READ_MS);
    b.held.forEach((release) => release());
    expect(await mailing).toEqual(MAILED.value);
  });

  test("a slow call the person drops is cancelled there and leaves the list", async () => {
    const b = await lateMail();
    await b.waits.drop("id-1");
    await settle();
    expect([cancelled, b.kept(), b.told]).toEqual([["id-1"], [], []]);
  });

  test("a call that must never be written down is waited for past that time, since it could not be asked again", async () => {
    const b = await bench("up");
    b.plan.push("hang");
    const answers: unknown[] = [];
    void b.say(FAR, HIDDEN).then((read) => answers.push(read));
    await settle();
    await passing(b, FAR_READ_MS * 2);
    const before = answers.length;
    b.held.forEach((release) => release());
    await settle();
    expect([before, answers, b.kept()]).toEqual([0, [MAILED.value], []]);
  });

  test("a call the link dropped before it was answered is kept", async () => {
    const b = await bench("up");
    b.plan.push("hang");
    const answer = b.mail(FAR, "first");
    await settle();
    b.pipe.refuse(devbox, { kind: "unreachable" });
    b.pipe.cut(devbox);
    await settle();
    expect([
      await answer,
      b.heard.map((one) => [one.id, one.body]),
      b.kept(),
      b.keptIds(),
    ]).toEqual([
      waitsUnder("id-1"),
      [["id-1", "first"]],
      [`mail.deliver devbox first ${AT}`],
      ["id-1"],
    ]);
  });

  test("a call that timed out on a silent link is kept, since it may have landed", async () => {
    const b = await bench("up");
    b.pipe.stall(devbox);
    const answer = b.mail(FAR, "first");
    b.w.clock.advance(PING_AFTER_MS + PING_WAIT_MS);
    await settle();
    expect([await answer, b.keptIds()]).toEqual([waitsUnder("id-1"), ["id-1"]]);
  });

  test("any answer the peer gave is the answer, a refusal or a refused frame included, and nothing is kept", async () => {
    const b = await bench("up");
    b.plan.push("refuse", "fail");
    const refusedThere = await b.mail(FAR, "first");
    const failedThere = (await b.mail(FAR, "second")) as {
      readonly kind: string;
      readonly answer: {
        readonly refusal: {
          readonly kind: { readonly fault: { readonly reason: unknown } };
        };
      };
    };
    expect(refusedThere).toEqual({
      kind: "read",
      answer: {
        kind: "refused",
        refusal: { kind: { kind: "gone" }, why: `${FAR} has ended on devbox` },
      },
    });
    expect(failedThere.answer.refusal.kind.fault.reason).toEqual({
      kind: "refused",
      why: `local spoke in the hand of ${FERN}, which runs on devbox`,
    });
    expect(b.kept()).toEqual([]);
  });

  test("an entry that says refused is refused in the machine's words as today, and nothing is kept or asked again", async () => {
    const b = await bench("down");
    b.follow();
    const stopped = (await b.stop(FAR)) as {
      readonly answer: { readonly refusal: { readonly why: string } };
    };
    await mend(b);
    expect([stopped.answer.refusal.why, b.kept(), b.heard]).toEqual([
      "the link to devbox is down, so it got no answer",
      [],
      [],
    ]);
  });

  test("a Tendy on a machine this daemon has no link to is refused naming both machines and where to ask it, and nothing is kept", async () => {
    const b = await bench("up");
    const answer = (await b.mail(ASTRAY, "lost")) as {
      readonly answer: {
        readonly kind: string;
        readonly refusal: { readonly why: string };
      };
    };
    expect([answer.answer.kind, answer.answer.refusal.why, b.kept()]).toEqual([
      "refused",
      "mail.deliver is about t-astray, which runs on laptop, and local has no link to laptop: only the machine you sit at links every machine, so ask it there",
      [],
    ]);
  });

  test("a call the state document would not keep is refused naming the machine, never answered that it waits", async () => {
    const b = await bench("down");
    await b.writer.close();
    const answer = (await b.mail(FAR, "nowhere to keep it")) as {
      readonly answer: {
        readonly kind: string;
        readonly refusal: { readonly kind: unknown; readonly why: string };
      };
    };
    expect([answer.answer.kind, answer.answer.refusal.kind]).toEqual([
      "refused",
      { kind: "unreachable" },
    ]);
    expect(answer.answer.refusal.why).toStartWith(
      "the link to devbox gave no answer, and this daemon's state document did not keep mail.deliver to ask again: ",
    );
  });

  test("a call about a Tendy here runs here and is never kept", async () => {
    const b = await bench("down");
    expect([await b.mail(NEAR, "local"), b.here, b.kept()]).toEqual([
      { kind: "read", answer: done("mailed", NEAR) },
      ["local"],
      [],
    ]);
  });
});

describe("a kept call is asked again, in order, through the same routed handler", () => {
  test("while one waits for a machine, a new one for it goes behind it and is not sent ahead, though the link is back, and it answers that it waits under its own id", async () => {
    const b = await bench("down");
    const first = await b.mail(FAR, "first");
    await mend(b);
    const second = await b.mail(FAR, "second");
    const before = [...b.heard];
    expect([first, second, b.keptIds()]).toEqual([
      waitsUnder("id-1"),
      waitsUnder("id-2"),
      ["id-1", "id-2"],
    ]);
    b.follow();
    await settle();
    expect([
      second,
      before,
      b.heard.map((one) => [one.name, one.by, one.body]),
    ]).toEqual([
      waitsUnder("id-2"),
      [],
      [
        ["mail.deliver", { kind: "tendy", tendy: FERN }, "first"],
        ["mail.deliver", { kind: "tendy", tendy: FERN }, "second"],
      ],
    ]);
    expect(b.kept()).toEqual([]);
  });

  test("when its link connects it is asked again in the hand that made it, and it leaves the list", async () => {
    const b = await bench("down");
    b.follow();
    await b.mail(FAR, "first");
    await mend(b);
    expect([
      b.heard.map((one) => [one.by, one.body]),
      b.kept(),
      b.told,
    ]).toEqual([[[{ kind: "tendy", tendy: FERN }, "first"]], [], []]);
  });

  test("when the daemon starts again it asks what it kept before it stopped", async () => {
    const b = await bench("down");
    await b.mail(FAR, "first");
    await b.mail(FAR, "second");
    await mend(b);
    await b.restart();
    expect(b.kept().length).toBe(2);
    b.follow();
    await settle();
    expect([b.heard.map((one) => one.body), b.kept()]).toEqual([
      ["first", "second"],
      [],
    ]);
  });

  test(`on a timer every ${ASK_AGAIN_MS} ms while calls wait and the link is connected, though no connect was heard`, async () => {
    const b = await bench("down");
    await b.mail(FAR, "first");
    b.follow();
    const other = fakePipe();
    const heardThere: Heard[] = [];
    const life = new AbortController();
    lives.push(life);
    void serveLink(
      other.serve(devbox),
      home,
      mintLinkCredential({ random: seededRandom(9n) }),
      servedBy(heardThere, [], [], []),
      { clock: b.w.clock },
      report,
      life.signal,
    ).catch((error: unknown) => report("serving devbox again", error));
    b.linkNow = b.linkOver(other);
    await settle();
    const beforeTick = heardThere.length;
    b.w.clock.advance(ASK_AGAIN_MS);
    await settle();
    expect([beforeTick, heardThere.map((one) => one.body), b.kept()]).toEqual([
      0,
      ["first"],
      [],
    ]);
  });

  test("a call that still gets no answer stays first, and the ones behind it wait for it; asked again while it still runs there, it is joined, not run beside itself", async () => {
    const b = await bench("down");
    await b.mail(FAR, "first");
    await b.mail(FAR, "second");
    b.follow();
    b.plan.push("hang");
    await mend(b);
    b.pipe.refuse(devbox, { kind: "unreachable" });
    b.pipe.cut(devbox);
    await settle();
    const between = [b.heard.map((one) => one.body), b.kept().length];
    await mend(b);
    const joined = [b.heard.map((one) => one.body), b.kept().length];
    b.held.splice(0).forEach((release) => release());
    await settle();
    expect([between, joined]).toEqual([
      [["first"], 2],
      [["first"], 2],
    ]);
    expect([b.heard.map((one) => one.body), b.kept()]).toEqual([
      ["first", "second"],
      [],
    ]);
  });

  test("a call asked again carries the id it was first sent under, so a peer that started again hears the same id", async () => {
    const b = await bench("up");
    b.plan.push("hang");
    const answer = b.mail(FAR, "first");
    await settle();
    b.pipe.refuse(devbox, { kind: "unreachable" });
    b.pipe.cut(devbox);
    await settle();
    await answer;
    b.follow();
    const other = fakePipe();
    const heardThere: Heard[] = [];
    const life = new AbortController();
    lives.push(life);
    void serveLink(
      other.serve(devbox),
      home,
      mintLinkCredential({ random: seededRandom(9n) }),
      servedBy(heardThere, [], [], []),
      { clock: b.w.clock },
      report,
      life.signal,
    ).catch((error: unknown) => report("serving devbox again", error));
    b.linkNow = b.linkOver(other);
    await settle();
    b.w.clock.advance(ASK_AGAIN_MS);
    await settle();
    expect([
      b.heard.map((one) => one.body),
      heardThere.map((one) => [one.id, one.body]),
      b.kept(),
    ]).toEqual([["first"], [[b.heard[0]!.id, "first"]], []]);
  });

  test("calls kept one after the other are each sent under an id of their own", async () => {
    const b = await bench("down");
    await b.mail(FAR, "first");
    await b.mail(FAR, "second");
    b.follow();
    await mend(b);
    expect(new Set(b.heard.map((one) => one.id)).size).toBe(2);
  });
});

const GONE = `${FAR} has ended on devbox`;

const refusedLate = async (by: "person" | "tendy" | "tend"): Promise<Bench> => {
  const b = await bench("down");
  if (by === "person") await b.say(FAR, "first");
  if (by === "tendy") await b.mail(FAR, "first");
  if (by === "tend")
    await b.mailAs({ kind: "tend" }, FAR, "first", ABOUT_NOTHING);
  await b.mail(FAR, "second");
  b.follow();
  b.plan.push("refuse");
  await mend(b);
  b.w.clock.advance(ASK_AGAIN_MS * 2);
  await settle();
  return b;
};

describe("one rule tells what became of a call refused when it was asked again", () => {
  test("made in the person's hand, it stays on the list marked refused with why; it is not asked again and the calls behind it go on", async () => {
    const b = await refusedLate("person");
    expect([b.heard.map((one) => one.body), b.kept(), b.told]).toEqual([
      ["first", "second"],
      [`tendies.say devbox first ${AT} refused: ${GONE}`],
      [],
    ]);
    expect([
      b.waits.holds(devbox),
      b.waits.listed().map((one) => [one.id, one.refused]),
    ]).toEqual([false, [["id-1", { kind: { kind: "gone" }, why: GONE }]]]);
  });

  test("refused, it is still on the list after the daemon starts again, and is still not asked", async () => {
    const b = await refusedLate("person");
    await b.restart();
    b.follow();
    b.w.clock.advance(ASK_AGAIN_MS * 2);
    await settle();
    expect([b.heard.map((one) => one.body), b.kept()]).toEqual([
      ["first", "second"],
      [`tendies.say devbox first ${AT} refused: ${GONE}`],
    ]);
  });

  test("made in a Tendy's hand, that Tendy is told once as mail from Tend, naming what was sent, to whom by name, the machine, how long it waited and why, under a key made from the call's id; then it is dropped", async () => {
    const b = await refusedLate("tendy");
    expect([b.told, b.kept()]).toEqual([
      [
        {
          tendy: FERN,
          words: `Mail to ${FAR_NAME}, after waiting 1s for the link to devbox, was refused when it was asked again: ${GONE}`,
          key: "refused-id-1",
        },
      ],
      [],
    ]);
  });

  test("made in Tend's hand, it is reported, then dropped", async () => {
    const b = await refusedLate("tend");
    const said = reported.splice(0);
    expect([said, b.told, b.kept()]).toEqual([
      [
        `Mail to ${FAR_NAME} made in Tend's hand, after waiting 1s for the link to devbox, was refused when it was asked again: Error: ${GONE}`,
      ],
      [],
      [],
    ]);
  });
});

describe("mail with a key that the machine says it did not take, which can land only once", () => {
  const tick = async (b: Bench): Promise<void> => {
    b.w.clock.advance(ASK_AGAIN_MS);
    await settle();
  };

  test.each(["unread", "starting"] as const)(
    "%s: it is asked again on the timer under a new id each time, behind the calls that wait, until the machine takes it",
    async (how) => {
      const b = await bench("up");
      b.follow();
      b.plan.push(how, how);
      const first = await b.mailAs({ kind: "tend" }, FAR, "one", ABOUT_NOTHING);
      await b.say(ALSO_FAR, "two");
      await tick(b);
      const between = b.heard.map((one) => one.body);
      await tick(b);
      expect([
        (first as { readonly kind: string }).kind,
        between,
        b.heard.map((one) => one.body),
        new Set(b.heard.map((one) => one.id)).size,
        b.kept(),
        b.told,
      ]).toEqual([
        "waits",
        ["one", "one", "two"],
        ["one", "one", "two", "one"],
        4,
        [],
        [],
      ]);
    },
  );

  test("kept across a restart of this daemon, it is asked again and lands", async () => {
    const b = await bench("up");
    b.plan.push("unread");
    await b.mailAs({ kind: "tend" }, FAR, "one", ABOUT_NOTHING);
    await b.restart();
    b.follow();
    await settle();
    await tick(b);
    expect([
      b.heard.length,
      new Set(b.heard.map((one) => one.id)).size,
      b.kept(),
    ]).toEqual([2, 2, []]);
  });

  test("kept longer than that while the link was down, it is still asked again once the machine is back and not ready to take it", async () => {
    const b = await bench("down");
    b.follow();
    await b.mailAs({ kind: "tend" }, FAR, "one", ABOUT_NOTHING);
    b.w.clock.advance(GIVEN_UP_AFTER_MS);
    b.plan.push("unread");
    await mend(b);
    await tick(b);
    await tick(b);
    expect([b.heard.map((one) => one.body), b.kept()]).toEqual([
      ["one", "one"],
      [],
    ]);
  });

  test("time the machine was gone after it first refused does not count either: back again and still starting, it is asked again", async () => {
    const b = await bench("up");
    b.follow();
    b.plan.push("unread");
    await b.mailAs({ kind: "tend" }, FAR, "one", ABOUT_NOTHING);
    b.plan.push("unread");
    await tick(b);
    b.pipe.refuse(devbox, { kind: "unreachable" });
    b.pipe.cut(devbox);
    await settle();
    b.w.clock.advance(GIVEN_UP_AFTER_MS);
    b.plan.push("starting");
    await mend(b);
    await tick(b);
    await tick(b);
    expect([
      new Set(b.heard.map((one) => one.body)).size,
      b.heard.length,
      b.kept(),
    ]).toEqual([1, 4, []]);
  });

  test("never taken by a machine that stays connected, it is given up an hour after it was first refused, and reported", async () => {
    const b = await bench("up");
    b.follow();
    const steps = GIVEN_UP_AFTER_MS / PING_AFTER_MS;
    b.plan.push(...Array.from({ length: 2 * steps }, () => "unread" as const));
    await b.mailAs({ kind: "tend" }, FAR, "one", ABOUT_NOTHING);
    const step = async (): Promise<void> => {
      b.w.clock.advance(PING_AFTER_MS);
      await settle();
    };
    for (let at = 1; at < steps; at += 1) await step();
    const before = b.kept().length;
    await step();
    await step();
    const said = reported.splice(0);
    expect([before, said.length, b.kept()]).toEqual([1, 1, []]);
    expect(said[0]).toContain(unreadWords(devbox, home));
  });

  test("words, which have no key, are refused as the machine answers when it had not read what changed before them, and never sent twice", async () => {
    const b = await bench("up");
    b.follow();
    b.plan.push("unread");
    const said = await b.say(FAR, "one");
    await tick(b);
    expect([refusalOf(said as Read<unknown>)?.why, b.heard.length]).toEqual([
      expect.stringContaining(unreadWords(devbox, home)),
      1,
    ]);
    expect(b.kept()).toEqual([]);
  });
});

describe("a kept call that a machine still starting refuses before any of it ran", () => {
  const tick = async (b: Bench): Promise<void> => {
    b.w.clock.advance(ASK_AGAIN_MS);
    await settle();
  };

  const starting = (times: number): readonly How[] =>
    Array.from({ length: times }, () => "starting" as const);

  const standing = (b: Bench) =>
    b.waits.listed().map((one) => [one.id, one.refused?.why ?? null]);

  test("words wait in their place under their own id, then each goes once and in order when the machine has started", async () => {
    const b = await bench("down");
    await b.say(FAR, "first");
    await b.say(FAR, "second");
    b.follow();
    b.plan.push(...starting(2));
    await mend(b);
    const third = await b.say(FAR, "third");
    const atOnce = standing(b);
    await tick(b);
    const later = standing(b);
    const before = b.heard.map((one) => [one.id, one.body]);
    await tick(b);
    const all = ["id-1", "id-2", "id-3"].map((id) => [id, null]);
    expect([third, atOnce, later]).toEqual([waitsUnder("id-3"), all, all]);
    expect(before).toEqual([
      ["id-1", "first"],
      ["id-1", "first"],
    ]);
    expect([
      b.heard.slice(before.length).map((one) => [one.id, one.body]),
      b.kept(),
    ]).toEqual([
      [
        ["id-1", "first"],
        ["id-2", "second"],
        ["id-3", "third"],
      ],
      [],
    ]);
  });

  test("mail without a key waits the same way", async () => {
    const b = await bench("down");
    await b.mailUnkeyed(FAR, "first");
    b.follow();
    b.plan.push("starting");
    await mend(b);
    const between = standing(b);
    await tick(b);
    expect([between, b.heard.map((one) => one.id), b.kept(), b.told]).toEqual([
      [["id-1", null]],
      ["id-1", "id-1"],
      [],
      [],
    ]);
  });

  test("words the machine was slow to refuse while it started wait too", async () => {
    const b = await bench("up");
    b.follow();
    b.plan.push("hang");
    const saying = b.say(FAR, "first");
    await settle();
    b.w.clock.advance(FAR_READ_MS);
    await settle();
    const said = await saying;
    b.plan.push("starting");
    b.held.splice(0).forEach((release) => release());
    await settle();
    const between = standing(b);
    await tick(b);
    expect([said, between, b.heard.map((one) => one.id), b.kept()]).toEqual([
      waitsUnder("id-1"),
      [["id-1", null]],
      ["id-1", "id-1"],
      [],
    ]);
  });

  test("words sent straight to a starting machine are answered with its refusal and not kept, since whoever sent them holds them", async () => {
    const b = await bench("up");
    b.follow();
    b.plan.push("starting");
    const said = await b.say(FAR, "first");
    await tick(b);
    expect([refusalOf(said as Read<unknown>)?.why, b.heard.length]).toEqual([
      expect.stringContaining(startingWords("tendies.say")),
      1,
    ]);
    expect(b.kept()).toEqual([]);
  });

  test("a machine that never finishes starting ends each an hour after it could first have gone, with the machine's reason, and the hour is not counted again for the one behind", async () => {
    const b = await bench("down");
    await b.say(FAR, "first");
    await b.say(FAR, "second");
    b.w.clock.advance(GIVEN_UP_AFTER_MS);
    b.follow();
    const steps = GIVEN_UP_AFTER_MS / PING_AFTER_MS;
    b.plan.push(...starting(4 * steps));
    await mend(b);
    const step = async (): Promise<void> => {
      b.w.clock.advance(PING_AFTER_MS);
      await settle();
    };
    for (let at = 1; at < steps; at += 1) await step();
    await b.say(FAR, "third");
    const before = standing(b);
    await step();
    await step();
    const why = expect.stringContaining(startingWords("tendies.say"));
    expect([before, standing(b)]).toEqual([
      [
        ["id-1", null],
        ["id-2", null],
        ["id-3", null],
      ],
      [
        ["id-1", why],
        ["id-2", why],
        ["id-3", null],
      ],
    ]);
  });

  test("on an older Tend that repeats its refusal of an id after it has started, the words are marked refused, never asked under another id, and hold up nothing behind them", async () => {
    const b = await bench("down");
    await b.say(FAR, "first");
    await b.say(FAR, "second");
    b.follow();
    b.plan.push("startingForGood");
    await mend(b);
    await tick(b);
    const between = standing(b);
    b.started = true;
    await tick(b);
    expect(between).toEqual([
      ["id-1", null],
      ["id-2", null],
    ]);
    expect([b.heard.map((one) => [one.id, one.body]), standing(b)]).toEqual([
      [
        ["id-1", "first"],
        ["id-2", "second"],
      ],
      [["id-1", expect.stringContaining(startingWords("tendies.say"))]],
    ]);
  });

  test("mail without a key that an older Tend ran and never answered is not run again by the one that takes its place: its Tendy is told", async () => {
    const b = await bench("down");
    await b.mailUnkeyed(FAR, "first");
    b.follow();
    b.plan.push("hang");
    await mend(b);
    b.pipe.refuse(devbox, { kind: "unreachable" });
    b.pipe.cut(devbox);
    await settle();
    const next = fakePipe();
    const life = new AbortController();
    lives.push(life);
    const heardNext: Heard[] = [];
    void serveLink(
      next.serve(devbox),
      home,
      mintLinkCredential({ random: seededRandom(9n) }),
      servedBy(heardNext, [], ["startingForGood"], []),
      { clock: b.w.clock },
      report,
      life.signal,
    ).catch((error: unknown) => report("serving devbox again", error));
    b.linkNow = b.linkOver(next);
    await settle();
    await tick(b);
    b.started = true;
    await tick(b);
    await tick(b);
    expect([
      b.heard.map((one) => one.id),
      heardNext.map((one) => one.id),
      b.told.map((one) => one.tendy),
      b.kept(),
    ]).toEqual([["id-1"], ["id-1"], [FERN], []]);
  });

  test("a refusal that was on its way when the machine finished starting is asked again, not taken as the last word", async () => {
    const b = await bench("down");
    await b.say(FAR, "first");
    b.follow();
    b.plan.push("hang", "starting");
    await mend(b);
    b.started = true;
    b.held.splice(0).forEach((release) => release());
    await settle();
    const between = standing(b);
    await tick(b);
    expect([between, b.heard.map((one) => one.id), b.kept()]).toEqual([
      [["id-1", null]],
      ["id-1", "id-1"],
      [],
    ]);
  });

  test.each(["words", "mail with a key"] as const)(
    "a machine unlinked and linked again an hour later, still starting, is given its hour anew: %s",
    async (what) => {
      const b = await bench("down");
      if (what === "words") await b.say(FAR, "first");
      else await b.mail(FAR, "first");
      b.follow();
      b.plan.push(...starting(3));
      await mend(b);
      b.pipe.refuse(devbox, { kind: "unreachable" });
      b.pipe.cut(devbox);
      b.linkNow = null;
      await settle();
      b.w.clock.advance(GIVEN_UP_AFTER_MS);
      await settle();
      const other = fakePipe();
      const life = new AbortController();
      lives.push(life);
      void serveLink(
        other.serve(devbox),
        home,
        mintLinkCredential({ random: seededRandom(9n) }),
        servedBy(b.heard, [], b.plan, []),
        { clock: b.w.clock },
        report,
        life.signal,
      ).catch((error: unknown) => report("serving devbox again", error));
      b.linkNow = b.linkOver(other);
      await settle();
      await tick(b);
      expect([
        b.plan.length < 2,
        b.waits.listed().map((one) => one.refused),
        b.told,
      ]).toEqual([true, [null], []]);
    },
  );

  test("time the machine was gone does not count: back again and still starting, the words wait on", async () => {
    const b = await bench("down");
    await b.say(FAR, "first");
    b.follow();
    b.plan.push("starting");
    await mend(b);
    b.pipe.refuse(devbox, { kind: "unreachable" });
    b.pipe.cut(devbox);
    await settle();
    b.w.clock.advance(GIVEN_UP_AFTER_MS);
    b.plan.push("starting");
    await mend(b);
    const between = standing(b);
    await tick(b);
    await tick(b);
    expect([between, new Set(b.heard.map((one) => one.id)).size]).toEqual([
      [["id-1", null]],
      1,
    ]);
    expect(b.kept()).toEqual([]);
  });
});

describe("the person drops a call that waits by its id", () => {
  test("a call still waiting is dropped and never asked; the one behind it is", async () => {
    const b = await bench("down");
    await b.say(FAR, "first");
    await b.say(FAR, "second");
    const dropped = await b.waits.drop("id-1");
    b.follow();
    await mend(b);
    expect([dropped, b.heard.map((one) => one.body), b.kept()]).toEqual([
      done("dropped", "id-1"),
      ["second"],
      [],
    ]);
  });

  test("a call refused when it landed late leaves the list", async () => {
    const b = await refusedLate("person");
    expect([await b.waits.drop("id-1"), b.waits.listed(), b.kept()]).toEqual([
      done("dropped", "id-1"),
      [],
      [],
    ]);
  });

  test("the call being asked is stopped, the link cancels it at the other end, and the next one goes", async () => {
    const b = await bench("down");
    await b.say(FAR, "first");
    await b.say(FAR, "second");
    b.follow();
    b.plan.push("hang");
    await mend(b);
    const before = b.heard.map((one) => one.body);
    const dropped = await b.waits.drop("id-1");
    await settle();
    expect([
      before,
      dropped,
      cancelled,
      b.heard.map((one) => one.body),
      b.kept(),
    ]).toEqual([
      ["first"],
      done("dropped", "id-1"),
      [b.heard[0]!.id],
      ["first", "second"],
      [],
    ]);
  });

  test("an id the list does not hold is refused as unknown, naming the closest it holds", async () => {
    const b = await bench("down");
    await b.say(FAR, "first");
    expect([await b.waits.drop("id-9"), b.waits.listed().length]).toEqual([
      refused(
        { kind: "unknown", closest: ["id-1"] },
        "no call waits under id-9 on this daemon",
      ),
      1,
    ]);
  });
});

describe("the list", () => {
  test("lists each call with its id, procedure, what it is about, machine, since when, hand and why it was refused, never its input, and each change is told", async () => {
    const b = await bench("down");
    const before = b.touches.length;
    await b.say(FAR, "the secret words");
    expect(b.waits.listed()).toEqual([
      {
        id: "id-1",
        procedure: "tendies.say",
        about: { kind: "tendy", tendy: FAR },
        machine: devbox,
        at: AT,
        hand: { kind: "person" },
        from: { kind: "person" },
        refused: null,
      },
    ]);
    expect([
      JSON.stringify(b.waits.listed()).includes("secret"),
      b.touches.length > before,
    ]).toEqual([false, true]);
  });

  test("names who wrote a kept letter, so mail a page's script wrote is listed as that script's and never as Tend's own, and a Tendy's that says it is about a page as that Tendy's", async () => {
    const b = await bench("down");
    const page: MailAbout = {
      kind: "page",
      page: PageId.spelled("plan"),
      region: RegionId.spelled("canvas"),
    };
    await b.mailAs({ kind: "tend" }, FAR, "from the page", page);
    await b.mailAs({ kind: "tendy", tendy: FERN }, FAR, "from fern", page);
    expect(b.waits.listed().map((one) => one.from)).toEqual([
      {
        kind: "page",
        page: PageId.spelled("plan"),
        region: RegionId.spelled("canvas"),
      },
      { kind: "tendy", tendy: FERN },
    ]);
  });

  test(`holds at most ${WAITING_AT_MOST} calls for a machine: past it a kept call is refused in words that say how many wait, and nothing is dropped`, async () => {
    const b = await bench("down");
    for (let n = 0; n < WAITING_AT_MOST; n += 1)
      await b.mail(FAR, `letter ${n}`);
    const past = (await b.mail(FAR, "one too many")) as {
      readonly answer: { readonly refusal: { readonly why: string } };
    };
    expect(past.answer.refusal.why).toBe(
      `the link to devbox gave no answer, and ${WAITING_AT_MOST} calls already wait for devbox, as many as this daemon keeps for one machine, so mail.deliver is not kept`,
    );
    expect([b.keptIds().length, b.keptIds()[0], b.kept().at(-1)]).toEqual([
      WAITING_AT_MOST,
      "id-1",
      `mail.deliver devbox letter ${WAITING_AT_MOST - 1} ${AT}`,
    ]);
  });
});

describe("a list of an older shape", () => {
  test("does not read: it is dropped from the state document once the daemon opens it, before anything is kept", async () => {
    const b = await bench("down", FAR);
    await b.writer.commit(
      () =>
        new Map([
          [
            WAITING,
            [
              {
                id: "call-newer",
                procedure: "tendies.somethingNewer",
                about: { kind: "tendy", tendy: FAR },
                input: { words: HIDDEN },
                hand: { kind: "person" },
                machine: devbox,
                at: AT,
                refused: null,
              },
            ],
          ],
        ]),
    );
    await b.restart();
    b.follow();
    await settle();
    expect([
      b.writer.doc().part(WAITING) ?? null,
      reported.splice(0).map((line) => line.split(":")[0]),
    ]).toEqual([null, [UNREAD_WAITS]]);
  });

  test("does not read: it is reported, and the daemon starts with an empty list that it writes over", async () => {
    const b = await bench("down");
    await b.writer.commit(
      () =>
        new Map([
          [
            WAITING,
            [
              {
                id: "id-0",
                procedure: "mail.deliver",
                input: { to: FAR, body: "old", key: null },
                hand: { kind: "tendy", tendy: FERN },
                machine: devbox,
                at: AT,
              },
            ],
          ],
        ]),
    );
    await b.restart();
    const said = [...reported];
    reported.length = 0;
    const holds = b.waits.holds(devbox);
    await b.mail(FAR, "new");
    expect(said).toHaveLength(1);
    expect(said[0]).toStartWith(`${UNREAD_WAITS}: `);
    expect([holds, b.kept()]).toEqual([
      false,
      [`mail.deliver devbox new ${AT}`],
    ]);
  });
});
