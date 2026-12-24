import { describe, expect, test } from "bun:test";
import { done } from "../../../../packages/tend/src/answers";
import {
  HEARD_KEPT,
  HEARD_WAIT_MS,
  LEVEL_EVERY_MS,
  NOT_LISTENING,
  type Hearing,
} from "../../../../packages/protocol/src/overlay";
import { TendyId } from "../../../../packages/protocol/src/index";
import { FAKE_START, fakeProcesses } from "../../../../packages/world/src/fake";
import { stampOf } from "../../../../packages/world/src/index";
import { manualClock } from "../../../../packages/world/src/manual-clock";
import type { Read } from "../serve/index";
import {
  helperLineOf,
  NEEDS_MAC,
  overlayOn,
  READER_GONE_MS,
  STOPPED_LISTENING,
  type HomeSees,
  type ScreenRead,
} from "./index";
import { lookingOn, OVERLAY_AWAY } from "./look";
import { overlayPageOn, PAGE_GONE_MS } from "./page";

const DAEMON = "/Applications/Tend.app/Contents/MacOS/tend-daemon";
const HELPER = "/Applications/Tend.app/Contents/MacOS/tend-computer";
const bytes = (text: string) => new TextEncoder().encode(text);
const text = (said: Uint8Array) => new TextDecoder().decode(said);
const ends = (code: number, stdout: string, stderr: string) =>
  ({
    kind: "ends",
    output: {
      exit: { kind: "code", code },
      stdout: bytes(stdout),
      stderr: bytes(stderr),
    },
  }) as const;
const NOTES = { bundle: "com.example.notes", team: "HARBOUR" };
const SEES: HomeSees = {
  allowed: [NOTES],
  exclude: ["com.1password.1password"],
};
const NOTHING: HomeSees = { allowed: [], exclude: [] };
const seen: ScreenRead = {
  kind: "seen",
  fingerprint: "AAAA",
  app: "Notes",
  title: "Shopping",
  text: "oat milk",
  of: [NOTES],
  pid: 70,
};

const never = () => new AbortController().signal;

const WAKE_WORDS = ["hey Tendy", "Tendy"];

const made = (
  program: string,
  wakeWords: () => readonly string[] = () => WAKE_WORDS,
) => {
  const processes = fakeProcesses();
  const clock = manualClock(FAKE_START);
  return {
    processes,
    clock,
    overlay: overlayOn({ processes, program, clock, wakeWords }),
  };
};

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 1_000; turn += 1) await Promise.resolve();
};

const microphoneOf = (
  sent: ReadableStreamDefaultReader<Uint8Array>,
): Promise<string> =>
  Promise.race([
    sent.read().then(({ done }) => (done ? "closed" : "written")),
    settle().then(() => "open"),
  ]);

const firstLine = async (sent: ReadableStream<Uint8Array>): Promise<string> => {
  const read = await sent.getReader().read();
  return read.done ? "" : text(read.value);
};

const listening = async () => {
  const bench = made(DAEMON);
  bench.processes.script(HELPER, { kind: "runs" });
  const answer = await bench.overlay.listen(true);
  const helper = await bench.processes.piped();
  return { ...bench, answer, helper };
};

const say = async (
  helper: { readonly says: { write(bytes: Uint8Array): Promise<void> } },
  lines: string,
): Promise<void> => {
  await helper.says.write(bytes(lines));
  await settle();
};

const hearingOf = (read: Read<Hearing>): Hearing => {
  if (read.kind !== "read") throw new Error(JSON.stringify(read));
  return read.answer;
};

describe("glancing at the Mac's screen", () => {
  test.each([DAEMON, "/Applications/Tend.app/Contents/MacOS/tend-runtime"])(
    "returns what the helper beside %s saw, with the allowed and the left-out apps on stdin",
    async (program) => {
      const { processes, overlay } = made(program);
      processes.script(HELPER, ends(0, `${JSON.stringify(seen)}\n`, ""));
      expect(await overlay.glance(SEES, never())).toEqual({
        kind: "read",
        answer: seen,
      });
      expect(
        processes
          .ran()
          .map((ran) => [
            ran.program,
            ran.args,
            ran.env,
            JSON.parse(text(ran.stdin)),
          ]),
      ).toEqual([[HELPER, [], [], { action: "glance", ...SEES }]]);
    },
  );

  test("off the Mac, or with no helper beside the daemon, it is refused without running anything", async () => {
    const away = made("/usr/local/bin/tend");
    expect(await away.overlay.glance(NOTHING, never())).toEqual({
      kind: "refused",
      error: "invalid",
      why: NEEDS_MAC,
    });
    expect(away.processes.ran()).toEqual([]);
    const missing = made(DAEMON);
    expect(await missing.overlay.glance(NOTHING, never())).toEqual({
      kind: "refused",
      error: "invalid",
      why: NEEDS_MAC,
    });
  });

  test("the helper's own words are the refusal when it fails, and an incomplete glance is refused", async () => {
    const failed = made(DAEMON);
    failed.processes.script(
      HELPER,
      ends(1, "", "This computer needs Screen Recording."),
    );
    expect(await failed.overlay.glance(NOTHING, never())).toEqual({
      kind: "refused",
      error: "invalid",
      why: "This computer needs Screen Recording.",
    });
    const partial = made(DAEMON);
    partial.processes.script(
      HELPER,
      ends(0, JSON.stringify({ app: "Terminal" }), ""),
    );
    const read = await partial.overlay.glance(NOTHING, never());
    expect(
      read.kind === "refused" &&
        read.why.startsWith("This computer returned an incomplete glance"),
    ).toBe(true);
  });
});

describe("asking the Mac for Tend's permissions", () => {
  test("runs the helper with the allow action and answers which permissions macOS gave", async () => {
    const { processes, overlay } = made(DAEMON);
    processes.script(
      HELPER,
      ends(
        0,
        JSON.stringify({
          screen: true,
          accessibility: false,
          microphone: true,
          speech: false,
        }),
        "",
      ),
    );
    expect(await overlay.allow(["hearing"], never())).toEqual({
      kind: "read",
      answer: {
        screen: true,
        accessibility: false,
        microphone: true,
        speech: false,
      },
    });
    expect(
      processes.ran().map((ran) => [ran.program, JSON.parse(text(ran.stdin))]),
    ).toEqual([[HELPER, { action: "allow", senses: ["hearing"] }]]);
  });

  test("off the Mac it is refused without running anything, and an incomplete answer is refused", async () => {
    const away = made("/usr/local/bin/tend");
    const partial = made(DAEMON);
    partial.processes.script(
      HELPER,
      ends(0, JSON.stringify({ screen: true }), ""),
    );
    const read = await partial.overlay.allow(["seeing"], never());
    expect([
      await away.overlay.allow(["seeing"], never()),
      away.processes.ran(),
      read.kind === "refused" &&
        read.why.startsWith(
          "This computer returned an incomplete answer about its permissions",
        ),
    ]).toEqual([
      { kind: "refused", error: "invalid", why: NEEDS_MAC },
      [],
      true,
    ]);
  });
});

describe("a picture of the allowed windows", () => {
  const PICTURE = { jpeg: "/9j/AA==", of: [NOTES], front: null };

  test("comes with whose windows are in it, and the helper leaves out what there is none of", async () => {
    const { processes, overlay } = made(DAEMON);
    processes.script(HELPER, ends(0, JSON.stringify(PICTURE), ""));
    expect(await overlay.shot(SEES, never())).toEqual({
      kind: "read",
      answer: PICTURE,
    });
    expect(processes.ran().map((ran) => JSON.parse(text(ran.stdin)))).toEqual([
      { action: "shot", ...SEES },
    ]);
    processes.script(
      HELPER,
      ends(0, JSON.stringify({ of: [], front: "Safari" }), ""),
    );
    expect(await overlay.shot(SEES, never())).toEqual({
      kind: "read",
      answer: { jpeg: null, of: [], front: "Safari" },
    });
  });

  test("is refused off the Mac, in the helper's words when it fails, and when it is no picture", async () => {
    const refuses = async (stdout: string, stderr: string, code = 0) => {
      const one = made(DAEMON);
      one.processes.script(HELPER, ends(code, stdout, stderr));
      const read = await one.overlay.shot(SEES, never());
      return read.kind === "refused" ? read.why : null;
    };
    const away = await made("/usr/local/bin/tend").overlay.shot(SEES, never());
    expect([
      away.kind === "refused" && away.why,
      await refuses("", "This computer needs Screen Recording.", 1),
      await refuses(JSON.stringify({ ...PICTURE, jpeg: "e30=" }), ""),
    ]).toEqual([
      NEEDS_MAC,
      "This computer needs Screen Recording.",
      "This computer returned no readable screenshot.",
    ]);
  });
});

test("whether a reading may still be told is asked of the process it is of", async () => {
  const { processes, overlay } = made(DAEMON);
  processes.script(HELPER, ends(0, JSON.stringify({ still: false }), ""));
  expect(await overlay.still(SEES, 70, never())).toEqual({
    kind: "read",
    answer: { still: false },
  });
  expect(processes.ran().map((ran) => JSON.parse(text(ran.stdin)))).toEqual([
    { action: "still", ...SEES, pid: 70 },
  ]);
});

describe("listening on the Mac", () => {
  test("starts the helper with one listen line and keeps its stdin open", async () => {
    const { answer, helper, processes } = await listening();
    expect(answer).toEqual(done("listening", true));
    expect(processes.ran().map((ran) => ran.program)).toEqual([HELPER]);
    expect(await firstLine(helper.sent)).toBe(
      '{"action":"listen","hints":["hey Tendy","Tendy"]}\n',
    );
  });

  test("each finished sentence is heard once, numbered, with its time; only the newest words still being said are kept, until a sentence finishes; lines that are not sentences are dropped", async () => {
    const { helper, overlay, clock } = await listening();
    clock.advance(1_000);
    await say(
      helper,
      '{"kind":"heard","final":true,"said":"Hey Tendy,"}\nnot json\n{"kind":"heard","final":false,"said":"what"}\n{"kind":"heard","final":false,"said":"what is"}\n',
    );
    const at = new Date(FAKE_START + 1_000).toISOString();
    expect(hearingOf(await overlay.heard(0, null, never()))).toEqual({
      kind: "heard",
      lines: [
        { kind: "said", n: 1, said: "Hey Tendy,", at },
        { kind: "hearing", n: 3, said: "what is", at },
      ],
      started: false,
      ready: false,
      level: 0,
    });
    await say(
      helper,
      '{"kind":"heard","final":true,"said":" what is this? "}\n',
    );
    expect(hearingOf(await overlay.heard(0, null, never()))).toEqual({
      kind: "heard",
      lines: [
        { kind: "said", n: 1, said: "Hey Tendy,", at },
        { kind: "said", n: 4, said: "what is this?", at },
      ],
      started: false,
      ready: false,
      level: 0,
    });
    expect(hearingOf(await overlay.heard(1, null, never()))).toEqual({
      kind: "heard",
      lines: [{ kind: "said", n: 4, said: "what is this?", at }],
      started: false,
      ready: false,
      level: 0,
    });
  });

  test("a wait with nothing new answers the moment a sentence is heard, or empty once the wait is over", async () => {
    const { helper, overlay, clock } = await listening();
    const answered: Hearing[] = [];
    void overlay
      .heard(0, null, never())
      .then((read) => answered.push(hearingOf(read)));
    await settle();
    expect(answered).toEqual([]);
    await say(
      helper,
      '{"kind":"heard","final":true,"said":"Stop watching."}\n',
    );
    expect(
      answered.map((one) =>
        one.kind === "heard" ? one.lines.map((line) => line.said) : one.why,
      ),
    ).toEqual([["Stop watching."]]);
    void overlay
      .heard(1, null, never())
      .then((read) => answered.push(hearingOf(read)));
    await settle();
    clock.advance(HEARD_WAIT_MS);
    await settle();
    expect(answered[1]).toEqual({
      kind: "heard",
      lines: [],
      started: false,
      ready: false,
      level: 0,
    });
  });

  test("the helper's lines are a union on kind: started, ready, a level clamped to 0 to 1, and heard words; anything else is dropped", () => {
    expect(
      [
        '{"kind":"started"}',
        '{"kind":"ready"}',
        '{"kind":"level","level":0.4}',
        '{"kind":"level","level":3}',
        '{"kind":"level","level":"loud"}',
        '{"kind":"heard","final":false,"said":" so "}',
        '{"kind":"heard","final":true,"said":"Done."}',
        '{"final":true,"said":"Old."}',
        "not json",
      ].map(helperLineOf),
    ).toEqual([
      { kind: "started" },
      { kind: "ready" },
      { kind: "level", level: 0.4 },
      { kind: "level", level: 1 },
      null,
      { kind: "hearing", said: "so" },
      { kind: "said", said: "Done." },
      null,
      null,
    ]);
  });

  test("a reader that says what it saw of the ear hears at once that the microphone started and then that it is ready, and level changes at most once per level step", async () => {
    const { helper, overlay, clock } = await listening();
    const answered: Hearing[] = [];
    void overlay
      .heard(0, { started: false, ready: false, level: 0 }, never())
      .then((read) => answered.push(hearingOf(read)));
    await settle();
    await say(helper, '{"kind":"started"}\n');
    expect(answered).toEqual([
      { kind: "heard", lines: [], started: true, ready: false, level: 0 },
    ]);
    void overlay
      .heard(0, { started: true, ready: false, level: 0 }, never())
      .then((read) => answered.push(hearingOf(read)));
    await settle();
    await say(helper, '{"kind":"ready"}\n');
    expect(answered[1]).toEqual({
      kind: "heard",
      lines: [],
      started: true,
      ready: true,
      level: 0,
    });
    void overlay
      .heard(0, { started: true, ready: true, level: 0 }, never())
      .then((read) => answered.push(hearingOf(read)));
    await settle();
    await say(
      helper,
      '{"kind":"level","level":0.2}\n{"kind":"level","level":0.5}\n',
    );
    expect(answered).toHaveLength(2);
    clock.advance(LEVEL_EVERY_MS);
    await settle();
    expect(answered[2]).toEqual({
      kind: "heard",
      lines: [],
      started: true,
      ready: true,
      level: 0.5,
    });
  });

  test("a reader that does not ask for the ear is not woken by levels, only by words", async () => {
    const { helper, overlay, clock } = await listening();
    const answered: Hearing[] = [];
    void overlay
      .heard(0, null, never())
      .then((read) => answered.push(hearingOf(read)));
    await settle();
    await say(helper, '{"kind":"ready"}\n{"kind":"level","level":0.7}\n');
    clock.advance(LEVEL_EVERY_MS);
    await settle();
    expect(answered).toEqual([]);
    await say(helper, '{"kind":"heard","final":true,"said":"Hi."}\n');
    expect(
      answered.map((one) =>
        one.kind === "heard" ? one.lines.map((line) => line.said) : one.why,
      ),
    ).toEqual([["Hi."]]);
  });

  test("stopping closes the helper's stdin, keeps the sentences it finishes with, then says it is not listening", async () => {
    const { helper, overlay, processes } = await listening();
    const reader = helper.sent.getReader();
    await reader.read();
    expect(await overlay.listen(false)).toEqual(done("listening", false));
    expect((await reader.read()).done).toBe(true);
    await say(helper, '{"kind":"heard","final":true,"said":"Last words."}\n');
    processes.end(helper.group, { kind: "code", code: 0 });
    await settle();
    expect(hearingOf(await overlay.heard(0, null, never()))).toEqual({
      kind: "heard",
      lines: [
        { kind: "said", n: 1, said: "Last words.", at: stampOf(FAKE_START) },
      ],
      started: false,
      ready: false,
      level: 0,
    });
    expect(hearingOf(await overlay.heard(1, null, never()))).toEqual({
      kind: "deaf",
      why: NOT_LISTENING,
    });
  });

  test("each start tells the helper the wake words as they are then, so speech leans toward the ones the person chose", async () => {
    let chosen = WAKE_WORDS;
    const { overlay, processes } = made(DAEMON, () => chosen);
    processes.script(HELPER, { kind: "runs" });
    await overlay.listen(true);
    const first = await processes.piped();
    await overlay.listen(false);
    chosen = ["hey Fern"];
    await overlay.listen(true);
    const next = await processes.piped();
    expect([await firstLine(first.sent), await firstLine(next.sent)]).toEqual([
      '{"action":"listen","hints":["hey Tendy","Tendy"]}\n',
      '{"action":"listen","hints":["hey Fern"]}\n',
    ]);
  });

  test("wake words changed while it listens reach a fresh helper that takes over: what was heard is kept, no reader is told it went deaf, and the first helper is closed", async () => {
    let chosen = WAKE_WORDS;
    const { overlay, processes } = made(DAEMON, () => chosen);
    processes.script(HELPER, { kind: "runs" });
    await overlay.listen(true);
    const first = await processes.piped();
    const sent = first.sent.getReader();
    await sent.read();
    await say(
      first,
      '{"kind":"ready"}\n{"kind":"heard","final":true,"said":"Hi."}\n',
    );
    await overlay.rehear();
    expect(processes.ran()).toHaveLength(1);

    const answered: Hearing[] = [];
    void overlay
      .heard(1, null, never())
      .then((read) => answered.push(hearingOf(read)));
    chosen = ["hey Fern"];
    await overlay.rehear();
    const next = await processes.piped();
    expect([await firstLine(next.sent), (await sent.read()).done]).toEqual([
      '{"action":"listen","hints":["hey Fern"]}\n',
      true,
    ]);
    processes.end(first.group, { kind: "code", code: 0 });
    await settle();
    expect(answered).toEqual([]);
    await say(next, '{"kind":"heard","final":true,"said":"Hey Fern."}\n');
    const saidIn = (one: Hearing | undefined) =>
      one?.kind === "heard" ? one.lines.map((line) => line.said) : one;
    expect([
      saidIn(answered[0]),
      saidIn(hearingOf(await overlay.heard(0, null, never()))),
    ]).toEqual([["Hey Fern."], ["Hi.", "Hey Fern."]]);
  });

  test("wake words changed while nothing listens start no helper, and a fresh helper that cannot start leaves the first one listening", async () => {
    let chosen = WAKE_WORDS;
    const { overlay, processes } = made(DAEMON, () => chosen);
    await overlay.rehear();
    expect(processes.ran()).toEqual([]);
    processes.scriptOnce(HELPER, [], { kind: "runs" });
    await overlay.listen(true);
    const first = await processes.piped();
    chosen = ["hey Fern"];
    await overlay.rehear();
    await say(first, '{"kind":"heard","final":true,"said":"Hi."}\n');
    const hearing = hearingOf(await overlay.heard(0, null, never()));
    expect(
      hearing.kind === "heard" && hearing.lines.map((line) => line.said),
    ).toEqual(["Hi."]);
  });

  test("a retiring helper cannot supply audio or words to its replacement", async () => {
    const { overlay, helper, processes } = await listening();
    await overlay.listen(false);
    await helper.says.write(
      bytes('{"kind":"heard","final":true,"said":"Flushed words."}\n'),
    );
    const flushed = hearingOf(await overlay.heard(0, null, never()));
    expect(
      flushed.kind === "heard" && flushed.lines.map((line) => line.said),
    ).toEqual(["Flushed words."]);
    await overlay.listen(true);
    const next = await processes.piped();
    await helper.says.write(
      bytes(
        '{"kind":"ready"}\n{"kind":"level","level":1}\n{"kind":"heard","final":true,"said":"Old words."}\n',
      ),
    );
    processes.end(helper.group, { kind: "code", code: 0 });
    await next.says.write(bytes('{"kind":"started"}\n'));
    expect(
      hearingOf(
        await overlay.heard(
          0,
          { started: false, ready: false, level: 0 },
          never(),
        ),
      ),
    ).toEqual({
      kind: "heard",
      lines: [],
      started: true,
      ready: false,
      level: 0,
    });
  });

  test("a failed restart tells waiting readers why even while the previous helper drains", async () => {
    const { overlay, processes } = made(DAEMON);
    processes.scriptOnce(HELPER, [], { kind: "runs" });
    await overlay.listen(true);
    const helper = await processes.piped();
    await helper.says.write(bytes('{"kind":"ready"}\n'));
    const ready = hearingOf(
      await overlay.heard(
        0,
        { started: false, ready: false, level: 0 },
        never(),
      ),
    );
    expect(ready.kind === "heard" && ready.ready).toBe(true);
    const waiting = overlay.heard(0, null, never());
    await overlay.listen(false);
    expect((await overlay.listen(true)).kind).toBe("refused");
    expect(hearingOf(await waiting)).toEqual({ kind: "deaf", why: NEEDS_MAC });
  });

  test("a helper that fails says why, one that ends alone says it stopped, and a waiting read hears it", async () => {
    const failing = await listening();
    const waited = failing.overlay.heard(0, null, never());
    await failing.helper.errors.write(
      bytes("Tend needs the Microphone to listen."),
    );
    failing.processes.end(failing.helper.group, { kind: "code", code: 1 });
    await settle();
    expect(hearingOf(await waited)).toEqual({
      kind: "deaf",
      why: "Tend needs the Microphone to listen.",
    });
    const quiet = await listening();
    quiet.processes.end(quiet.helper.group, { kind: "code", code: 0 });
    await settle();
    expect(hearingOf(await quiet.overlay.heard(0, null, never()))).toEqual({
      kind: "deaf",
      why: STOPPED_LISTENING,
    });
  });

  test("before listening, reads are told so, and off the Mac listening is refused", async () => {
    const { overlay } = made(DAEMON);
    expect(hearingOf(await overlay.heard(0, null, never()))).toEqual({
      kind: "deaf",
      why: NOT_LISTENING,
    });
    expect(await made("/usr/local/bin/tend").overlay.listen(true)).toEqual({
      kind: "refused",
      refusal: { kind: { kind: "unreachable" }, why: NEEDS_MAC },
    });
  });

  test("only the latest sentences are kept, and a reader numbered past them after a restart hears what is kept", async () => {
    const { helper, overlay } = await listening();
    await say(
      helper,
      Array.from(
        { length: HEARD_KEPT + 2 },
        (_, at) => `{"kind":"heard","final":true,"said":"line ${at + 1}."}\n`,
      ).join(""),
    );
    const kept = hearingOf(await overlay.heard(0, null, never()));
    expect(
      kept.kind === "heard" ? [kept.lines.length, kept.lines[0]?.n] : kept,
    ).toEqual([HEARD_KEPT, 3]);
    const past = hearingOf(await overlay.heard(HEARD_KEPT + 10, null, never()));
    expect(past.kind === "heard" ? past.lines.length : past).toBe(HEARD_KEPT);
  });

  test("asking to listen while listening starts no second helper", async () => {
    const { overlay, processes } = await listening();
    expect(await overlay.listen(true)).toEqual(done("listening", true));
    expect(processes.ran()).toHaveLength(1);
  });

  test("asks to listen that overlap start one helper, and a stop asked while it starts leaves it stopped", async () => {
    const both = made(DAEMON);
    both.processes.script(HELPER, { kind: "runs" });
    await Promise.all([both.overlay.listen(true), both.overlay.listen(true)]);
    expect(both.processes.ran()).toHaveLength(1);
    const stopped = made(DAEMON);
    stopped.processes.script(HELPER, { kind: "runs" });
    const asked = Promise.all([
      stopped.overlay.listen(true),
      stopped.overlay.listen(false),
    ]);
    const reader = (await stopped.processes.piped()).sent.getReader();
    await asked;
    await reader.read();
    expect((await reader.read()).done).toBe(true);
  });

  test("the helper stops once nobody has read what it heard for a while, and not while a read waits", async () => {
    const idle = await listening();
    const reader = idle.helper.sent.getReader();
    await reader.read();
    idle.clock.advance(READER_GONE_MS);
    await settle();
    expect((await reader.read()).done).toBe(true);
    const read = await listening();
    const kept = read.helper.sent.getReader();
    await kept.read();
    void read.overlay.heard(0, null, never());
    await settle();
    read.clock.advance(READER_GONE_MS);
    await settle();
    const next = await Promise.race([
      kept.read().then(() => "closed"),
      settle().then(() => "open"),
    ]);
    expect(next).toBe("open");
  });

  test("the helper stops at once when its last reader is cut off, as when Tend quits, or when the overlay's page is and nobody reads; while another reads it goes on", async () => {
    const reads = async () => {
      const bench = await listening();
      const sent = bench.helper.sent.getReader();
      await sent.read();
      const closed = sent.read().then(({ done }) => done);
      return {
        ...bench,
        reader: () => {
          const quits = new AbortController();
          void bench.overlay.heard(0, null, quits.signal);
          return quits;
        },
        state: async () => {
          await settle();
          return Promise.race([
            closed.then((done) => (done ? "closed" : "written")),
            settle().then(() => "open"),
          ]);
        },
      };
    };
    const quit = await reads();
    const first = quit.reader();
    const other = quit.reader();
    quit.overlay.unheard();
    const seen = [await quit.state()];
    first.abort();
    seen.push(await quit.state());
    other.abort();
    seen.push(await quit.state());
    const unread = await reads();
    unread.overlay.unheard();
    seen.push(await unread.state());
    expect(seen).toEqual(["open", "open", "closed", "closed"]);
  });

  test("once the overlay's page falls silent between two calls, Home's look is refused and the microphone closes; a page that calls again in time keeps both", async () => {
    const silentFor = async (returns: boolean) => {
      const { clock, helper, overlay } = await listening();
      const sent = helper.sent.getReader();
      await sent.read();
      const page = overlayPageOn(clock, overlay.unheard);
      const home = TendyId.spelled("t-home");
      const look = lookingOn({
        root: () => home,
        on: () => "on",
        shown: page.shown,
        sees: () => SEES,
        stopped: async () => null,
        ask: async () => done("asked", true),
        overlay: {
          allow: async () => ({
            kind: "read",
            answer: {
              screen: true,
              accessibility: true,
              microphone: true,
              speech: true,
            },
          }),
          app: async () => ({ kind: "read", answer: null }),
          shot: async () => ({
            kind: "read",
            answer: { jpeg: "/9j/AA==", of: [NOTES], front: null },
          }),
        },
      });
      await page.here({ changes: 0, shown: true, letGo: null }, never());
      clock.advance(PAGE_GONE_MS - 1);
      if (returns)
        void page.here({ changes: 1, shown: true, letGo: null }, never());
      clock.advance(1);
      const looked = await look(
        { app: null },
        { kind: "tendy", tendy: home },
        never(),
      );
      return [
        looked.kind === "refused" ? looked.refusal.why : looked.kind,
        await microphoneOf(sent),
      ];
    };
    expect([await silentFor(false), await silentFor(true)]).toEqual([
      [OVERLAY_AWAY, "closed"],
      ["done", "open"],
    ]);
  });

  test("a page that goes away while the helper starts leaves no microphone open, and one that comes back meanwhile is listened to", async () => {
    const gone = made(DAEMON);
    gone.processes.script(HELPER, { kind: "runs" });
    const starting = gone.overlay.listen(true);
    gone.overlay.unheard();
    const left = (await gone.processes.piped()).sent.getReader();
    await starting;
    await left.read();
    expect(await microphoneOf(left)).toBe("closed");
    const back = made(DAEMON);
    back.processes.script(HELPER, { kind: "runs" });
    void back.overlay.listen(true);
    back.overlay.unheard();
    expect(await back.overlay.listen(true)).toEqual(done("listening", true));
    await back.processes.piped();
    const again = (await back.processes.piped()).sent.getReader();
    await again.read();
    expect(await microphoneOf(again)).toBe("open");
  });

  test("a reader that comes back before the check for one keeps the helper listening", async () => {
    const { helper, overlay } = await listening();
    const sent = helper.sent.getReader();
    await sent.read();
    overlay.unheard();
    void overlay.heard(0, null, never());
    expect(
      await Promise.race([
        sent.read().then(() => "closed"),
        settle().then(() => "open"),
      ]),
    ).toBe("open");
  });
});
