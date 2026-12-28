import { describe, expect, test } from "bun:test";

import { answered, fakeClient } from "../../../../packages/client/src/fake";
import { refusal, type Call } from "../../../../packages/client/src/index";
import {
  base64Bytes,
  machineFaultWords,
  SayId,
  TendyId,
  UploadId,
  type Answer,
  type FileFacts,
  type RefusalKind,
} from "../../../../packages/protocol/src/index";
import { manualClock } from "../../../../packages/world/src/fake";
import { memorySends, readFile } from "../../test-support/files";
import { NO_ROOM_ON_MACHINE, uploadsKeeper } from "../../test-support/uploads";
import { attaching, base64Of, pickedOf } from "../composer/attachments";
import { sendsKey, type Stashes } from "../composer/stash";
import { PIECE_LIMIT } from "../phone/surface";
import { outboxOf, shareKey, type Outbox, type PhonePort } from "./outbox";
import {
  aheadOf,
  canTakeBack,
  CLOSED_BEFORE_ANSWER,
  nameOfAhead,
  standing,
  STOPPED_HERE,
  type Outgoing,
} from "./outgoing";
import { SEND_PIECE_BYTES, WAITS_FOR_CONNECTION } from "./upload";

const HOME = TendyId.spelled("t-home");
const MOSS = TendyId.spelled("t-moss");
const SHARE = SayId.spelled("0b0e7c9a-5d1f-4c55-9b38-2f6a1e0d7c11");

const MOVIE = new Uint8Array(SEND_PIECE_BYTES * 3 + 9).map((_, n) => n % 249);

const FACTS: FileFacts = {
  name: "Recording.mp4",
  mimeType: "video/mp4",
  sizeBytes: MOVIE.byteLength,
};

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 200; turn += 1) await Promise.resolve();
};

type Arrived = {
  readonly name: string;
  readonly id: string;
  readonly words: string;
  readonly files: readonly string[];
};

/** A computer and a phone that outlive the pages opened over them. */
const scene = () => {
  const machine = uploadsKeeper();
  const kept = new Map<string, string>();
  const sends = memorySends();
  const arrived: Arrived[] = [];
  const asked: { readonly name: string; readonly input: unknown }[] = [];
  const phone = {
    shares: new Set<string>([SHARE]),
    hidden: new Set<string>(),
    back: [] as { readonly words: string; readonly files: readonly number[] }[],
    /** What the page told the phone of what is on its way, in order. */
    told: [] as unknown[],
    /** iOS ignores reports after expiration until a foreground press or a return to the app. */
    listening: true,
    away: false,
    /** The press on the phone's notification. */
    stop: () => {},
    pause: () => {},
    resume: () => {},
  };
  const waking = new Set<() => void>();
  const line = {
    up: true,
    /** The line is up again, and says so to whoever waits for it. */
    back: () => {
      line.up = true;
      for (const again of [...waking]) again();
    },
    waiting: () => waking.size,
    /** What the machine answers to a message instead of taking it. */
    said: null as Answer | null,
    /** Sees each call before it is made; answers whether it and its answer get through. */
    cut: (
      _name: string,
    ): "through" | "call" | "answer" | Promise<"answer" | "through"> =>
      "through",
  };
  const said = (name: string, input: Record<string, unknown>) => {
    if (line.said !== null) return answered(line.said);
    const lost = ((input["files"] ?? []) as readonly string[]).find(
      (file) => !machine.holds(file),
    );
    if (lost !== undefined)
      return answered({
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: `Tend keeps no file ${lost}.`,
        },
      } as const);
    if (!arrived.some((one) => one.id === input["id"]))
      arrived.push({
        name,
        id: input["id"] as string,
        words: (input["words"] ?? input["text"]) as string,
        files: (input["files"] ?? []) as readonly string[],
      });
    return answered({ kind: "done", done: { said: true } } as const);
  };
  const through = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      ...machine.script,
      "tendies.say": (input) => said("say", input),
      "shares.receive": (input) => said("share", input),
      "shares.media": (input) => said("media", input),
    },
  }).call;
  const down = refusal("unreachable", "the line is down");
  const call: Call = async (name, input) => {
    const cut = line.up ? line.cut(name) : "call";
    if (cut === "call") return down;
    asked.push({ name, input });
    const answer = await through(name, input);
    return (await cut) === "answer" ? down : answer;
  };
  const stashes: Stashes = (key) => ({
    read: () => kept.get(key) ?? null,
    write: (text) => void kept.set(key, text),
  });
  const port: PhonePort = {
    picked: (_id, _index, facts) => ({
      ...facts,
      piece: async (offset, length) =>
        base64Of(MOVIE.subarray(offset, offset + length)),
      blob: null,
    }),
    sending: (id) => void phone.hidden.add(id),
    sent: async (id) => {
      phone.shares.delete(id);
      return null;
    },
    back: (id, words, files) => {
      phone.hidden.delete(id);
      phone.back.push({ words, files });
    },
    going: (going) => {
      if (going.pressed && !phone.away) phone.listening = true;
      if (phone.listening) phone.told.push(going);
    },
    done: (failed) => {
      if (phone.listening) phone.told.push({ failed });
    },
    onSending: ({ stop, pause, resume }) => {
      phone.stop = stop;
      phone.pause = pause;
      phone.resume = resume;
      return () => {
        phone.stop = () => {};
        phone.pause = () => {};
        phone.resume = () => {};
      };
    },
    onBack: (again) => {
      waking.add(again);
      return () => waking.delete(again);
    },
  };
  const opened = (beforeClaim?: Promise<void>) => {
    const clock = manualClock(0);
    const page = sends.page();
    const outbox = outboxOf({
      call,
      timers: clock,
      stashes,
      from: "window",
      files: {
        read: readFile,
        kept: {
          ...page,
          claim: (id) =>
            beforeClaim === undefined
              ? page.claim(id)
              : beforeClaim.then(() => page.claim(id)),
        },
      },
      phone: port,
    });
    const stop = outbox.start();
    return {
      clock,
      outbox,
      close: () => {
        stop();
        page.close();
        phone.hidden.clear();
      },
    };
  };
  return { machine, kept, sends, arrived, asked, phone, line, opened };
};

const picked = () => {
  const read = pickedOf(
    new File([MOVIE], FACTS.name, { type: FACTS.mimeType }),
    readFile,
  );
  if (read.kind === "refused") throw new Error(read.why);
  return read.picked;
};

const said = (
  id: string,
  words: string,
  slots: Outgoing["slots"] = [],
): Outgoing => ({
  id: SayId.spelled(id),
  way: "talk",
  words,
  goes: "now",
  pointed: [],
  sight: null,
  slots,
});

const shared = (outbox: Outbox, port: PhonePort["picked"]): void =>
  outbox.send(HOME, {
    ...said(SHARE, "Look at this"),
    way: "share",
    goes: "after",
    slots: [attaching(shareKey(SHARE, 0), port(SHARE, 0, FACTS))],
  });

const FILM = UploadId.spelled("film-1");

const movie = () => attaching(FILM, picked());

const pickedShare: PhonePort["picked"] = (_id, _index, facts) => ({
  ...facts,
  piece: async (offset, length) =>
    base64Of(MOVIE.subarray(offset, offset + length)),
  blob: null,
});

const MEDIA: Arrived = {
  name: "media",
  id: SHARE,
  words: "Look at this",
  files: [`${SHARE}-0.mp4`],
};

describe("messages on their way", () => {
  test("two messages with a file each and a short one arrive in the order they were sent, however fast each file is", async () => {
    const at = scene();
    const { outbox } = at.opened();
    const slow = Promise.withResolvers<void>();
    const film = picked();
    outbox.send(
      MOSS,
      said("one", "the film", [
        attaching(FILM, {
          ...film,
          piece: async (offset, length) => {
            await slow.promise;
            return film.piece(offset, length);
          },
        }),
      ]),
    );
    outbox.send(
      MOSS,
      said("two", "a second film", [
        attaching(UploadId.spelled("film-2"), picked()),
      ]),
    );
    outbox.send(MOSS, said("three", "and a word"));
    outbox.send(HOME, said("four", "someone else"));
    await settle();
    expect(at.arrived.map((one) => one.words)).toEqual(["someone else"]);
    const sends = outbox.lane(MOSS);
    expect(nameOfAhead(aheadOf(sends, SayId.spelled("three"))!)).toBe(
      "Recording.mp4",
    );
    slow.resolve();
    await settle();
    expect(at.arrived.map((one) => one.words)).toEqual([
      "someone else",
      "the film",
      "a second film",
      "and a word",
    ]);
  });

  test("Send now lets one message go before an upload, and no other", async () => {
    const at = scene();
    const { outbox } = at.opened();
    at.line.cut = (name) => (name === "files.append" ? "call" : "through");
    outbox.send(MOSS, said("one", "the film", [movie()]));
    outbox.send(MOSS, said("two", "a word"));
    outbox.send(MOSS, said("three", "another word"));
    await settle();
    expect(at.arrived).toEqual([]);
    outbox.sendNow(MOSS, SayId.spelled("three"));
    await settle();
    expect(at.arrived.map((one) => one.words)).toEqual(["another word"]);
  });

  test("a message that failed for good holds nothing up; taken back, it gives its words and its files that arrived", async () => {
    const at = scene();
    const { outbox } = at.opened();
    at.machine.refuse.add("Recording.mp4");
    outbox.send(MOSS, said("one", "the film", [movie()]));
    outbox.send(MOSS, said("two", "a word"));
    await settle();
    expect(at.arrived.map((one) => one.words)).toEqual(["a word"]);
    const [failed] = outbox.lane(MOSS);
    expect(failed?.slots).toMatchObject([
      { kind: "failed", why: NO_ROOM_ON_MACHINE },
    ]);
    expect(outbox.takeBack(MOSS, SayId.spelled("one"))).toEqual({
      words: "the film",
      slots: [],
    });
    at.machine.refuse.clear();
    outbox.send(MOSS, said("three", "the film again", [movie()]));
    await settle();
    expect(at.arrived.at(-1)).toMatchObject({
      words: "the film again",
      files: ["film-1.mp4"],
    });
  });

  test("a lost line is waited for and never ends a message: words that nothing answered go out once it is back, still in order", async () => {
    const at = scene();
    const { outbox, clock } = at.opened();
    at.line.up = false;
    outbox.send(MOSS, said("one", "first"));
    outbox.send(MOSS, said("two", "second"));
    for (const wait of [1_000, 2_000, 4_000, 8_000, 15_000, 15_000, 15_000]) {
      await settle();
      expect(clock.pending()).toEqual([wait]);
      if (clock.now() === 45_000) at.line.up = true;
      clock.advance(wait);
    }
    await settle();
    expect(at.arrived.map((one) => one.words)).toEqual(["first", "second"]);
  });

  test("a file stopped while its message is still in the box leaves nothing on the machine", async () => {
    const at = scene();
    const { outbox } = at.opened();
    const slot = movie();
    at.line.cut = (name) => (name === "files.complete" ? "call" : "through");
    const ended = outbox.attach(MOSS, slot);
    await settle();
    expect(at.machine.held()).toEqual([FILM]);
    outbox.unattach(MOSS, slot);
    await settle();
    expect([await ended, at.machine.held()]).toEqual([null, []]);
  });

  test("a Tendy one window has nothing left for is still gone on with while another window's message to it waits", async () => {
    const at = scene();
    const first = at.opened();
    const second = at.opened();
    at.line.up = false;
    first.outbox.send(MOSS, said("one", "the film", [movie()]));
    await settle();
    at.line.up = true;
    second.outbox.send(MOSS, said("two", "a word"));
    await settle();
    second.outbox.settle(MOSS, () => []);
    second.close();
    first.close();
    at.opened();
    await settle();
    expect(at.arrived.map((one) => one.words)).toEqual(["a word", "the film"]);
  });

  test("one message is sent by one window: a second window leaves it alone until the first has closed", async () => {
    const at = scene();
    at.line.up = false;
    const first = at.opened();
    first.outbox.send(MOSS, said("one", "the film", [movie()]));
    await settle();
    const second = at.opened();
    await settle();
    expect(second.outbox.lane(MOSS)).toEqual([]);
    first.close();
    at.line.up = true;
    const third = at.opened();
    await settle();
    expect(third.outbox.lane(MOSS).map((send) => send.words)).toEqual([
      "the film",
    ]);
    expect(at.arrived.map((one) => one.words)).toEqual(["the film"]);
  });
});

describe("a share from another app", () => {
  const STEPS = [
    "shares.begin",
    "shares.append",
    "shares.append",
    "shares.append",
    "shares.append",
    "shares.complete",
    "shares.media",
  ];

  for (const [at_, step] of STEPS.entries())
    for (const lost of ["call", "answer"] as const)
      test(`Tend closed when the ${lost} of step ${at_ + 1}, ${step}, is lost goes on where it was on opening, and it arrives once`, async () => {
        const at = scene();
        let calls = 0;
        at.line.cut = () => {
          const mine = calls;
          calls += 1;
          if (mine < at_) return "through";
          return mine === at_ ? lost : "call";
        };
        const first = at.opened();
        shared(first.outbox, pickedShare);
        await settle();
        expect(at.phone.shares.has(SHARE)).toBe(true);
        first.close();

        at.line.cut = () => "through";
        const second = at.opened();
        await settle();
        expect(at.phone.hidden.has(SHARE)).toBe(true);
        expect(at.arrived).toEqual([MEDIA]);
        expect(at.machine.bytesOf(`${SHARE}-0`)).toEqual(MOVIE);
        expect(at.machine.taken()).toBe(MOVIE.byteLength);
        expect(second.outbox.lane(HOME)).toEqual([]);
        expect(at.phone.shares.has(SHARE)).toBe(false);
        second.close();

        const before = at.asked.length;
        at.opened();
        await settle();
        expect(at.asked.length).toBe(before);
      });

  test("a phone sends nothing in larger pieces than its shell reads, however quick its line is", async () => {
    const at = scene();
    const { outbox } = at.opened();
    shared(outbox, pickedShare);
    outbox.send(HOME, said("one", "the film", [movie()]));
    await settle();
    expect(at.arrived.map((one) => one.name).sort()).toEqual(["media", "say"]);
    const sizes = at.asked
      .filter(({ name }) => name.endsWith(".append"))
      .map(({ input }) =>
        base64Bytes((input as { readonly data: string }).data),
      );
    expect([sizes.length, Math.max(...sizes)]).toEqual([8, PIECE_LIMIT]);
  });

  test("says how much has arrived as it goes, and what holds it while the line is down", async () => {
    const at = scene();
    const { outbox, clock } = at.opened();
    let pieces = 0;
    at.line.cut = (name) => {
      if (name === "shares.append") pieces += 1;
      return pieces > 2 ? "call" : "through";
    };
    const seen: unknown[] = [];
    outbox.watch(() => {
      const slot = outbox.lane(HOME)[0]?.slots[0];
      if (slot?.kind === "attaching") seen.push([slot.sent, slot.stalled]);
    });
    shared(outbox, pickedShare);
    await settle();
    expect(seen.filter((one, i) => !Bun.deepEquals(one, seen[i - 1]))).toEqual([
      [0, null],
      [SEND_PIECE_BYTES, null],
      [SEND_PIECE_BYTES * 2, null],
      [
        SEND_PIECE_BYTES * 2,
        { why: "the line is down", words: WAITS_FOR_CONNECTION },
      ],
    ]);
    pieces = 0;
    at.line.cut = () => "through";
    clock.advance(1_000);
    await settle();
    expect(at.arrived).toEqual([MEDIA]);
  });

  test("taken back halfway, its pieces are removed and it is the phone's again with the words as edited; sent again, it arrives once", async () => {
    const at = scene();
    const { outbox } = at.opened();
    at.line.cut = (name) => (name === "shares.complete" ? "call" : "through");
    shared(outbox, pickedShare);
    await settle();
    expect(at.machine.held().length).toBe(1);
    outbox.takeBack(HOME, SHARE);
    await settle();
    expect([
      at.machine.held(),
      at.phone.back,
      at.phone.shares.has(SHARE),
      outbox.lane(HOME),
    ]).toEqual([[], [{ words: "Look at this", files: [0] }], true, []]);
    at.line.cut = () => "through";
    shared(outbox, pickedShare);
    await settle();
    expect(at.arrived).toEqual([MEDIA]);
  });

  test("taken back while the line is down and sent again, it still arrives: the stop that was waiting no longer removes it", async () => {
    const at = scene();
    const { outbox, clock } = at.opened();
    at.line.cut = (name) => (name === "shares.append" ? "call" : "through");
    shared(outbox, pickedShare);
    await settle();
    at.line.up = false;
    outbox.takeBack(HOME, SHARE);
    await settle();
    at.line.up = true;
    at.line.cut = (name) => (name === "shares.media" ? "call" : "through");
    shared(outbox, pickedShare);
    await settle();
    at.line.cut = () => "through";
    clock.advance(1_000);
    await settle();
    expect(at.asked.some((one) => one.name === "shares.stop")).toBe(false);
    expect(at.arrived).toEqual([MEDIA]);
  });

  test("a short text sent after it waits for it, also over a restart", async () => {
    const at = scene();
    const first = at.opened();
    at.line.cut = (name) => (name === "shares.complete" ? "call" : "through");
    shared(first.outbox, pickedShare);
    first.outbox.send(HOME, said("word", "what do you think?"));
    await settle();
    first.close();
    at.line.cut = () => "through";
    at.opened();
    await settle();
    expect(at.arrived.map((one) => one.words)).toEqual([
      "Look at this",
      "what do you think?",
    ]);
  });
});

describe("a file its machine has dropped since it arrived", () => {
  /** Everything the machine kept goes just before the message that carries it. */
  const dropping = (at: ReturnType<typeof scene>, name: string): void => {
    let dropped = false;
    at.line.cut = (called) => {
      if (called === name && !dropped) {
        dropped = true;
        at.machine.forget();
      }
      return "through";
    };
  };

  test("goes again on Retry, from the bytes kept here, for a composer's file and for a share", async () => {
    const at = scene();
    const { outbox } = at.opened();
    dropping(at, "tendies.say");
    outbox.send(MOSS, said("one", "the film", [movie()]));
    await settle();
    expect(outbox.lane(MOSS)[0]?.travel).toEqual({
      kind: "failed",
      why: "Tend keeps no file film-1.mp4.",
    });
    expect([...at.sends.files.keys()]).toEqual([FILM]);
    outbox.retry(MOSS, SayId.spelled("one"));
    await settle();
    expect(at.arrived.map((one) => one.words)).toEqual(["the film"]);
    expect([...at.sends.files.keys()]).toEqual([]);

    dropping(at, "shares.media");
    shared(outbox, pickedShare);
    await settle();
    expect(at.arrived.length).toBe(1);
    outbox.retry(HOME, SHARE);
    await settle();
    expect(at.arrived.at(-1)).toEqual(MEDIA);
  });

  test("goes again after Tend was closed and opened, with no press when its message had not been handed over", async () => {
    const at = scene();
    const first = at.opened();
    const second = said("two", "the film", [movie()]);
    at.line.cut = (name) => (name === "tendies.say" ? "call" : "through");
    first.outbox.send(
      MOSS,
      said("one", "a film before it", [
        attaching(UploadId.spelled("film-0"), picked()),
      ]),
    );
    first.outbox.send(MOSS, second);
    await settle();
    first.close();
    at.machine.forget();
    at.line.cut = () => "through";
    const again = at.opened();
    await settle();
    expect(at.arrived.map((one) => one.words)).toEqual(["the film"]);
    again.outbox.retry(MOSS, SayId.spelled("one"));
    await settle();
    expect(at.arrived.map((one) => one.words)).toEqual([
      "the film",
      "a film before it",
    ]);
  });
});

describe("words their machine may have already", () => {
  test("cannot be taken back while nothing has answered, not even once they wait again behind another; they can be forgotten, and refused words can be taken back", async () => {
    const at = scene();
    const { outbox, clock } = at.opened();
    at.line.cut = () => "answer";
    outbox.send(MOSS, said("one", "hello"));
    outbox.send(MOSS, said("two", "are you there?"));
    await settle();
    expect(
      outbox.lane(MOSS).map(({ handed, travel }) => [handed, travel.kind]),
    ).toEqual([
      [true, "retrying"],
      [true, "held"],
    ]);
    for (const id of ["one", "two"])
      expect(outbox.takeBack(MOSS, SayId.spelled(id))).toBeNull();
    expect(outbox.lane(MOSS).length).toBe(2);
    at.line.cut = () => "through";
    clock.advance(1_000);
    await settle();
    expect(at.arrived.map((one) => one.words)).toEqual([
      "hello",
      "are you there?",
    ]);

    outbox.send(MOSS, said("three", "to forget"));
    at.line.cut = () => "answer";
    outbox.send(MOSS, said("four", "a file that never came", []));
    await settle();
    outbox.forget(MOSS, SayId.spelled("four"));
    expect(outbox.lane(MOSS).map((send) => send.words)).not.toContain(
      "a file that never came",
    );
  });

  test("Stop parks an in-flight message, a paused retry and the waiting lane without changing another Tendy", async () => {
    const at = scene();
    const page = at.opened();
    const { outbox, clock } = page;
    const lost = Promise.withResolvers<"answer">();
    at.line.cut = () => lost.promise;
    outbox.send(MOSS, said("first", "handed"));
    at.line.cut = () => "answer";
    outbox.send(MOSS, said("second", "waiting"));
    outbox.send(HOME, said("other", "other lane"));
    await settle();
    at.phone.pause();
    outbox.send(MOSS, said("third", "behind the retry"));
    await settle();
    outbox.stop(MOSS);
    at.line.cut = () => "through";
    outbox.send(MOSS, said("next", "next"));
    at.phone.resume();
    lost.resolve("answer");
    await settle();
    clock.advance(60_000);
    await settle();
    const calls = () =>
      at.asked
        .filter((x) => x.name === "tendies.say")
        .map((x) => (x.input as { id: string }).id);
    expect(calls()).toEqual(["first", "second", "other", "next", "other"]);
    expect(
      outbox.lane(MOSS).map((send) => [send.travel.kind, send.handed]),
    ).toEqual([
      ["failed", true],
      ["failed", true],
      ["failed", false],
      ["accepted", true],
    ]);
    page.close();
    const again = at.opened();
    await settle();
    again.clock.advance(60_000);
    await settle();
    expect(calls()).toEqual(["first", "second", "other", "next", "other"]);
    expect(again.outbox.takeBack(MOSS, SayId.spelled("third"))?.words).toBe(
      "behind the retry",
    );
    again.outbox.retry(MOSS, SayId.spelled("second"));
    await settle();
    expect(calls().at(-1)).toBe("second");
    expect(at.arrived.filter((x) => x.id === "second")).toHaveLength(1);
  });
  test("Stop followed by immediate reload parks the unclaimed message, leaving a share alone", async () => {
    const at = scene();
    const first = at.opened();
    at.line.up = false;
    first.outbox.send(HOME, said("mine", "my file", [movie()]));
    shared(first.outbox, pickedShare);
    await settle();
    first.close();

    const opening = at.opened();
    opening.outbox.stop(HOME);
    opening.close();
    at.line.up = true;
    const next = at.opened();
    await settle();
    next.clock.advance(60_000);
    await settle();
    expect(at.arrived).toEqual([MEDIA]);
    expect(next.outbox.lane(HOME)[0]).toMatchObject({
      handed: false,
      travel: { kind: "failed" },
    });
    next.outbox.retry(HOME, SayId.spelled("mine"));
    await settle();
    expect(at.arrived.map((one) => one.words)).toEqual([
      "Look at this",
      "my file",
    ]);
  });

  test("a late claimant respects Stop by the owner that closed before it got the lock", async () => {
    const at = scene();
    const first = at.opened();
    at.line.up = false;
    first.outbox.send(MOSS, said("one", "my file", [movie()]));
    await settle();
    first.close();

    const owner = at.opened();
    const lock = Promise.withResolvers<void>();
    const later = at.opened(lock.promise);
    owner.outbox.stop(MOSS);
    owner.close();
    at.line.up = true;
    lock.resolve();
    await settle();
    expect(at.arrived).toEqual([]);
    expect(later.outbox.lane(MOSS)[0]?.travel.kind).toBe("failed");
    later.outbox.retry(MOSS, SayId.spelled("one"));
    await settle();
    expect(at.arrived.map((one) => one.words)).toEqual(["my file"]);
  });

  test("a denied claim can undo its own Stop even after the losing page closes", async () => {
    const at = scene();
    const owner = at.opened();
    at.line.up = false;
    owner.outbox.send(MOSS, said("theirs", "their file", [movie()]));
    await settle();
    const other = at.opened();
    other.outbox.stop(MOSS);
    other.close();
    await settle();
    owner.close();
    at.line.up = true;
    at.opened();
    await settle();
    expect(at.arrived.map((one) => one.words)).toEqual(["their file"]);
  });

  test("a pending claim cannot revive or keep a lock on a message already removed", async () => {
    const at = scene();
    const first = at.opened();
    at.line.up = false;
    first.outbox.send(MOSS, said("gone", "old file", [movie()]));
    await settle();
    first.close();
    at.line.up = true;
    const opening = at.opened();
    // Another page removed the send between the first read and the lock.
    at.kept.delete(sendsKey(MOSS, "window"));
    await settle();
    expect(at.arrived).toEqual([]);
    expect(opening.outbox.lane(MOSS)).toEqual([]);
    expect(await at.sends.page().claim("gone")).toBe(true);
  });

  for (const race of [
    "only the other stops",
    "both stop",
    "both stop and the owner closes immediately",
  ]) {
    test(`two opening windows follow the claim owner's Stop when ${race}`, async () => {
      const both = race !== "only the other stops";
      const closed = race === "both stop and the owner closes immediately";
      const at = scene();
      const first = at.opened();
      at.line.up = false;
      first.outbox.send(MOSS, said("one", "my file", [movie()]));
      await settle();
      first.close();
      at.line.up = true;
      const owner = at.opened();
      const other = at.opened();
      other.outbox.stop(MOSS);
      if (both) owner.outbox.stop(MOSS);
      if (closed) owner.close();
      await settle();
      expect(other.outbox.lane(MOSS)).toEqual([]);
      if (!closed) {
        expect(owner.outbox.lane(MOSS)[0]?.travel.kind).toBe(
          both ? "failed" : "accepted",
        );
        owner.close();
      }
      other.close();
      at.opened();
      await settle();
      expect(at.arrived.map((one) => one.words)).toEqual(
        both ? [] : ["my file"],
      );
    });
  }

  test("Stop during a competing claim leaves the owning window's message alone", async () => {
    const at = scene();
    const owner = at.opened();
    at.line.up = false;
    owner.outbox.send(MOSS, said("theirs", "their file", [movie()]));
    await settle();
    const other = at.opened();
    other.outbox.stop(MOSS);
    await settle();
    expect(other.outbox.lane(MOSS)).toEqual([]);
    expect(owner.outbox.lane(MOSS)[0]?.travel.kind).toBe("held");
    other.close();
    owner.close();
    at.line.up = true;
    at.opened();
    await settle();
    expect(at.arrived.map((one) => one.words)).toEqual(["their file"]);
  });

  test("Stop prevents automatic retries on a file and delayed claim before the lane has loaded", async () => {
    const at = scene();
    const page = at.opened();
    at.line.up = false;
    page.outbox.send(MOSS, said("first", "file", [movie()]));
    await settle();
    page.close();
    const again = at.opened();
    again.outbox.stop(MOSS);
    at.line.up = true;
    await settle();
    again.clock.advance(60_000);
    await settle();
    expect(at.arrived).toEqual([]);
    expect(again.outbox.lane(MOSS)[0]).toMatchObject({
      handed: false,
      travel: { kind: "failed" },
    });
    again.outbox.retry(MOSS, SayId.spelled("first"));
    await settle();
    expect(at.arrived.map((one) => one.words)).toEqual(["file"]);
  });

  test("an unreachable handoff reported by the daemon is uncertain across reopen and stays out of automatic retries", async () => {
    const at = scene();
    const id = SayId.spelled("held");
    at.line.said = {
      kind: "refused",
      refusal: {
        kind: { kind: "unreachable" },
        why: "The handoff reply was lost.",
      },
    };
    const first = at.opened();
    first.outbox.send(MOSS, said("held", "check delivery"));
    await settle();
    expect(first.outbox.lane(MOSS)[0]).toMatchObject({
      handed: true,
      travel: { kind: "failed" },
    });
    first.close();
    const second = at.opened();
    await settle();
    second.clock.advance(60_000);
    await settle();
    expect(at.asked.filter((x) => x.name === "tendies.say")).toHaveLength(1);
    expect(second.outbox.takeBack(MOSS, id)).toBeNull();
  });

  test("a refusal on retry cannot make an already delivered message safe to take back", async () => {
    const at = scene();
    const first = at.opened();
    const id = SayId.spelled("one");
    at.line.cut = () => "answer";
    first.outbox.send(MOSS, said("one", "hello"));
    await settle();
    expect(at.arrived).toHaveLength(1);
    at.line.cut = () => "through";
    at.line.said = {
      kind: "refused",
      refusal: { kind: { kind: "gone" }, why: "ended" },
    };
    first.clock.advance(1_000);
    await settle();
    expect(first.outbox.lane(MOSS)[0]?.travel.kind).toBe("failed");
    expect(first.outbox.takeBack(MOSS, id)).toBeNull();
    first.close();
    const second = at.opened();
    await settle();
    expect(second.outbox.lane(MOSS)[0]?.handed).toBe(true);
    second.outbox.retry(MOSS, id);
    await settle();
    expect(second.outbox.takeBack(MOSS, id)).toBeNull();
    expect(at.arrived).toHaveLength(1);
  });

  test("a message a linked machine stopped in the middle of may have arrived, so it cannot be taken back", async () => {
    const at = scene();
    const { outbox } = at.opened();
    const fault = {
      id: "devbox",
      procedure: "tendies.say",
      reason: { kind: "refused", why: "it was cut off while it ran" },
      waited: 0,
    } as const;
    at.line.said = {
      kind: "refused",
      refusal: {
        kind: { kind: "machine", fault },
        why: machineFaultWords(fault),
      },
    };
    outbox.send(MOSS, said("one", "hello"));
    await settle();
    expect(outbox.lane(MOSS)[0]?.travel.kind).toBe("failed");
    expect(outbox.takeBack(MOSS, SayId.spelled("one"))).toBeNull();
    outbox.forget(MOSS, SayId.spelled("one"));
    expect(outbox.lane(MOSS)).toEqual([]);
  });

  test("a message Tend kept for a linked machine may have arrived when that machine stopped in the middle of it, and did not when it refused it", () => {
    const fault = {
      id: "devbox",
      procedure: "tendies.say",
      reason: { kind: "refused", why: "it was cut off while it ran" },
      waited: 0,
    } as const;
    const settled = (kind: RefusalKind): readonly boolean[] =>
      standing(
        [],
        [],
        [
          {
            id: "w-1",
            procedure: "tendies.say",
            about: { kind: "tendy", tendy: MOSS },
            machine: "devbox",
            at: "2026-11-11T11:30:00.000Z",
            hand: { kind: "person" },
            from: { kind: "person" },
            refused: { kind, why: "why" },
          },
        ],
      )([
        {
          ...said("one", "hello"),
          first: false,
          handed: true,
          travel: {
            kind: "waits",
            call: "w-1",
            machine: "devbox",
            seen: true,
            earlier: false,
          },
        },
      ]).map((send) => canTakeBack(send));
    expect([
      settled({ kind: "machine", fault }),
      settled({ kind: "gone" }),
      settled({ kind: "unreachable" }),
    ]).toEqual([[false], [true], [false]]);
  });

  test("a message its machine refused did not arrive, so it can be taken back", async () => {
    const at = scene();
    const { outbox } = at.opened();
    at.line.cut = (name) => {
      if (name === "tendies.say") at.machine.forget();
      return "through";
    };
    outbox.send(MOSS, said("one", "the film", [movie()]));
    await settle();
    expect(outbox.takeBack(MOSS, SayId.spelled("one"))).toMatchObject({
      words: "the film",
      slots: [{ kind: "attached" }],
    });
  });
});

describe("what the phone is told, to keep Tend awake while something is on its way", () => {
  const going = (what: string, percent: number | null, pressed = true) => ({
    what,
    percent,
    pressed,
  });
  /** A page that opens says so, or the phone would keep what a page before it said. */
  const NOTHING = { failed: null };

  test("a file's name and how much has arrived, once for each percent, and that all of it is done once its message is taken", async () => {
    const at = scene();
    const { outbox } = at.opened();
    shared(outbox, pickedShare);
    await settle();
    expect(at.phone.told).toEqual([
      NOTHING,
      going("Recording.mp4", 0),
      going("Recording.mp4", 33),
      going("Recording.mp4", 66),
      going("Recording.mp4", 99),
      going("Recording.mp4", 100),
      { failed: null },
    ]);
  });

  test("several files are counted together, and words that wait behind them keep it going until they have gone", async () => {
    const at = scene();
    const { outbox } = at.opened();
    at.line.cut = (name) => (name === "tendies.say" ? "call" : "through");
    outbox.send(
      MOSS,
      said("one", "two films", [
        movie(),
        attaching(UploadId.spelled("film-2"), picked()),
      ]),
    );
    outbox.send(MOSS, said("two", "a word"));
    await settle();
    expect(at.phone.told[1]).toEqual(going("2 files", 0));
    expect(at.phone.told.at(-1)).toEqual(going("2 files", 100));
  });

  test("a file too large for a piece to be a percent is told again with each piece, so the phone sees it move", async () => {
    const at = scene();
    const { outbox } = at.opened();
    const large = { ...picked(), sizeBytes: 1_500_000_000 };
    outbox.send(
      MOSS,
      said("one", "a long film", [
        attaching(UploadId.spelled("film-2"), large),
      ]),
    );
    await settle();
    expect(at.phone.told.slice(1, 4)).toEqual([
      going(large.name, 0),
      going(large.name, 0),
      going(large.name, 0),
    ]);
  });

  test("what goes on by itself when Tend is opened is not told as pressed, until the person presses Retry or sends something more", async () => {
    const at = scene();
    const first = at.opened();
    at.line.cut = (name) => (name === "files.append" ? "call" : "through");
    first.outbox.send(MOSS, said("one", "the film", [movie()]));
    await settle();
    first.close();
    const before = at.phone.told.length;
    const { outbox } = at.opened();
    await settle();
    expect(at.phone.told.slice(before)).toEqual([
      NOTHING,
      going("Recording.mp4", 0, false),
    ]);
    outbox.send(
      MOSS,
      said("two", "another", [attaching(UploadId.spelled("film-2"), picked())]),
    );
    await settle();
    expect(at.phone.told.at(-1)).toEqual(going("2 files", 0));
  });

  test("a closed page cannot announce an upload whose file claim was still pending", async () => {
    const at = scene();
    at.line.up = false;
    const first = at.opened();
    shared(first.outbox, pickedShare);
    await settle();
    first.close();
    at.opened().close();
    const before = at.phone.told.length;
    await settle();
    expect(at.phone.told.slice(before)).toEqual([]);
    at.line.up = true;
    at.opened();
    await settle();
    expect(at.arrived).toEqual([MEDIA]);
  });

  test("a closed page cannot finish reporting Stop over a new page's upload", async () => {
    const at = scene();
    at.line.up = false;
    const first = at.opened();
    shared(first.outbox, pickedShare);
    await settle();
    at.phone.stop();
    first.close();
    const next = at.opened();
    next.outbox.send(MOSS, said("two", "another film", [movie()]));
    await settle();
    expect(at.phone.told.at(-1)).toMatchObject({
      what: "Recording.mp4",
      percent: 0,
    });
  });

  test("words that go at once tell the phone nothing", async () => {
    const at = scene();
    const { outbox } = at.opened();
    outbox.send(MOSS, said("one", "hello"));
    await settle();
    expect(at.phone.told).toEqual([NOTHING]);
  });

  test("what failed for good is told once, with why, after all else is done, and not again when Tend is opened", async () => {
    const at = scene();
    const { outbox, close } = at.opened();
    at.machine.refuse.add("Recording.mp4");
    shared(outbox, pickedShare);
    await settle();
    const why = `“Recording.mp4” did not attach: ${NO_ROOM_ON_MACHINE}`;
    expect(at.phone.told).toEqual([
      NOTHING,
      going("Recording.mp4", 0),
      { failed: why },
    ]);
    outbox.retry(HOME, SHARE);
    await settle();
    expect(at.phone.told.slice(3)).toEqual([
      going("Recording.mp4", 0),
      { failed: why },
    ]);
    close();
    at.machine.refuse.clear();
  });

  test("a phone pause keeps the accepted pieces and holds the next message until reopening, even when a late piece is ready", async () => {
    const at = scene();
    const { outbox, clock } = at.opened();
    const reading = Promise.withResolvers<void>();
    shared(outbox, (...args) => {
      const file = pickedShare(...args);
      return {
        ...file,
        piece: async (offset, length) => {
          if (offset > 0) await reading.promise;
          return file.piece(offset, length);
        },
      };
    });
    outbox.send(HOME, said("later", "after the film"));
    await settle();
    expect(at.machine.taken()).toBe(SEND_PIECE_BYTES);
    at.phone.pause();
    const progress = at.phone.told.at(-1);
    reading.resolve();
    await settle();
    clock.advance(60_000);
    await settle();
    expect(at.machine.bytesOf(`${SHARE}-0`).length).toBe(SEND_PIECE_BYTES);
    expect(at.arrived).toEqual([]);
    expect(at.phone.shares.has(SHARE)).toBe(true);
    expect(at.phone.told.at(-1)).toEqual(progress);

    at.phone.resume();
    at.phone.resume();
    await settle();
    expect(at.arrived.map((one) => one.id)).toEqual([SHARE, "later"]);
    expect(at.machine.bytesOf(`${SHARE}-0`)).toEqual(MOVIE);
    expect(at.machine.taken()).toBe(MOVIE.byteLength);
    expect(at.phone.shares.has(SHARE)).toBe(false);
    expect(at.phone.told.at(-1)).toEqual(NOTHING);
  });

  test("a paused upload holds its queue but not another conversation or an explicit Send now", async () => {
    const at = scene();
    const { outbox } = at.opened();
    at.line.cut = (name) => (name === "shares.append" ? "call" : "through");
    shared(outbox, pickedShare);
    outbox.send(HOME, said("later", "after the film"));
    await settle();
    at.phone.pause();
    at.line.cut = () => "through";
    outbox.send(MOSS, said("elsewhere", "other garden"));
    await settle();
    outbox.sendNow(HOME, SayId.spelled("later"));
    await settle();
    expect(at.arrived.map((one) => one.id)).toEqual(["elsewhere", "later"]);
    expect(at.machine.taken()).toBe(0);
    at.phone.resume();
    await settle();
    expect(at.arrived.map((one) => one.id)).toEqual([
      "elsewhere",
      "later",
      SHARE,
    ]);
  });

  test("a phone pause holds a handoff retry and its queue until reopening, without delivering twice after a lost answer", async () => {
    const at = scene();
    const { outbox, clock } = at.opened();
    at.line.cut = (name) => (name === "shares.media" ? "answer" : "through");
    shared(outbox, pickedShare);
    outbox.send(HOME, said("later", "after the film"));
    await settle();
    expect(at.arrived).toEqual([MEDIA]);
    at.phone.pause();
    at.line.cut = () => "through";
    clock.advance(15_000);
    await settle();
    expect(at.arrived).toEqual([MEDIA]);
    expect(at.phone.shares.has(SHARE)).toBe(true);
    expect(outbox.takeBack(HOME, SHARE)).toBeNull();
    at.phone.resume();
    await settle();
    expect(at.arrived.map((one) => one.id)).toEqual([SHARE, "later"]);
    expect(at.phone.shares.has(SHARE)).toBe(false);
  });

  const pauseOnIOS = ({ phone }: ReturnType<typeof scene>) => {
    phone.listening = false;
    phone.pause();
    return () => {
      phone.away = false;
      phone.listening = true;
      phone.resume();
    };
  };

  for (const [first, to] of [
    ["words", MOSS],
    ["file", MOSS],
    ["words", HOME],
    ["file", HOME],
  ] as const) {
    const where = to === HOME ? "in one conversation" : "across conversations";
    test(`resuming ${first} first ${where} reports the whole outbox, then the failure once it drains`, async () => {
      const at = scene();
      const { outbox, clock } = at.opened();
      at.line.cut = (name) =>
        name === "tendies.say" || name === "shares.append" ? "call" : "through";
      const words = () => outbox.send(to, said("one", "the note"));
      const file = () => shared(outbox, pickedShare);
      for (const send of first === "words" ? [words, file] : [file, words]) {
        send();
        await settle();
      }
      const why = "The shelf has closed.";
      at.line.cut = (name) => (name === "shares.append" ? "call" : "through");
      at.line.said = {
        kind: "refused",
        refusal: { kind: { kind: "invalid" }, why },
      };
      outbox.send(TendyId.spelled("t-fern"), said("other", "rejected"));
      await settle();
      at.line.said = null;
      const reopen = pauseOnIOS(at);
      expect(at.phone.told).not.toContainEqual({ failed: why });
      at.phone.told.length = 0;
      reopen();
      reopen();
      await settle();
      expect(at.phone.told).toEqual([going("Recording.mp4", 0, false)]);
      at.phone.away = true;
      at.line.cut = () => "through";
      clock.advance(1_000);
      await settle();
      expect(at.phone.told).toEqual([
        ...[0, 33, 66, 99, 100].map((percent) =>
          going("Recording.mp4", percent, false),
        ),
        { failed: why },
      ]);
      expect(at.arrived.map((one) => one.id)).toEqual(
        to === HOME && first === "file" ? [SHARE, "one"] : ["one", SHARE],
      );
    });
  }

  const pausedUpload = async () => {
    const at = scene();
    const { outbox } = at.opened();
    at.line.cut = (name) => (name === "shares.append" ? "call" : "through");
    shared(outbox, pickedShare);
    await settle();
    const reopen = pauseOnIOS(at);
    at.phone.told.length = 0;
    return { at, outbox, reopen };
  };

  test("Send now reopens reporting for an uploaded file behind a paused retry", async () => {
    const at = scene();
    const { outbox } = at.opened();
    at.line.cut = (name) => (name === "tendies.say" ? "call" : "through");
    outbox.send(MOSS, said("first", "the note"));
    await settle();
    outbox.send(MOSS, said("second", "the film", [movie()]));
    await settle();
    expect(at.machine.taken()).toBe(MOVIE.byteLength);
    pauseOnIOS(at);
    at.phone.told.length = 0;
    outbox.sendNow(MOSS, SayId.spelled("second"));
    await settle();
    expect(at.phone.told).toEqual([going("Recording.mp4", 100)]);
    expect(outbox.lane(MOSS).map((one) => one.travel.kind)).toEqual([
      "paused",
      "retrying",
    ]);
  });

  for (const press of ["Send", "Send now", "Resume"] as const) {
    test(`${press} during a pause reports words only if they need a retry`, async () => {
      const { at, outbox } = await pausedUpload();
      const id = SayId.spelled("note");
      const late = Promise.withResolvers<"answer">();
      const where = press === "Send now" ? HOME : MOSS;
      at.line.cut = () => (press === "Send" ? late.promise : "call");
      outbox.send(where, said(id, "the note"));
      if (press === "Send now") outbox.sendNow(where, id);
      await settle();
      if (press === "Send") {
        expect(at.phone.told).toEqual([]);
        late.resolve("answer");
        await settle();
      }
      const words = going("a message", null);
      expect(at.phone.told).toEqual([words]);
      if (press === "Resume") {
        pauseOnIOS(at);
        outbox.retry(where, id);
        await settle();
        expect(at.phone.told).toEqual([words, words]);
      }
      expect(outbox.lane(HOME)[0]?.travel.kind).toBe("paused");
    });
  }

  test("words queued by a press during a pause can report a retry after Take back", async () => {
    const { at, outbox, reopen } = await pausedUpload();
    at.line.up = false;
    outbox.send(HOME, said("later", "the note"));
    await settle();
    expect(at.phone.told).toEqual([]);
    outbox.takeBack(HOME, SHARE);
    await settle();
    expect(outbox.lane(HOME)[0]?.travel.kind).toBe("retrying");
    expect(at.phone.told).toEqual([going("a message", null)]);
    reopen();
    expect(at.phone.told.at(-1)).toEqual(going("a message", null, false));
  });

  for (const press of ["Take back", "Resume"] as const) {
    test(`${press} reports an already uploaded file as soon as it starts the handoff`, async () => {
      const at = scene();
      const { outbox } = at.opened();
      at.line.cut = (name) =>
        name === "shares.append" || name === "tendies.say" ? "call" : "through";
      const first = SayId.spelled("first");
      if (press === "Take back") shared(outbox, pickedShare);
      else outbox.send(HOME, said(first, "the note"));
      await settle();
      outbox.send(HOME, said("film", "the film", [movie()]));
      await settle();
      expect(at.machine.taken()).toBe(MOVIE.byteLength);
      pauseOnIOS(at);
      at.phone.told.length = 0;
      const late = Promise.withResolvers<"through">();
      let note = press === "Resume";
      at.line.cut = (name) => {
        if (name !== "tendies.say") return "through";
        if (!note) return late.promise;
        note = false;
        return "through";
      };
      if (press === "Take back") outbox.takeBack(HOME, SHARE);
      else outbox.retry(HOME, first);
      await settle();
      expect(outbox.lane(HOME).at(-1)?.travel.kind).toBe("sending");
      expect(at.phone.told).toEqual([going("Recording.mp4", 100)]);
      late.resolve("through");
      await settle();
      expect(at.phone.told).toEqual([going("Recording.mp4", 100), NOTHING]);
      expect(at.machine.taken()).toBe(MOVIE.byteLength);
    });
  }

  test("a manual Resume includes the queued words it releases when they need a retry", async () => {
    const at = scene();
    const { outbox } = at.opened();
    at.line.up = false;
    outbox.send(MOSS, said("first", "one"));
    outbox.send(MOSS, said("next", "two"));
    await settle();
    pauseOnIOS(at);
    at.phone.told.length = 0;
    at.line.up = true;
    const late = Promise.withResolvers<"answer">();
    let first = true;
    at.line.cut = () => {
      if (!first) return late.promise;
      first = false;
      return "through";
    };
    outbox.retry(MOSS, SayId.spelled("first"));
    await settle();
    expect(at.phone.told).toEqual([]);
    late.resolve("answer");
    await settle();
    expect(outbox.lane(MOSS).map((one) => one.travel.kind)).toEqual([
      "accepted",
      "retrying",
    ]);
    expect(at.phone.told).toEqual([going("a message", null)]);
  });

  test("an automatic retry on returning never claims a new press", async () => {
    const at = scene();
    const { outbox } = at.opened();
    at.line.up = false;
    outbox.send(MOSS, said("note", "the note"));
    await settle();
    const reopen = pauseOnIOS(at);
    at.phone.told.length = 0;
    reopen();
    await settle();
    expect(at.phone.told.at(-1)).toEqual(going("a message", null, false));
  });

  test("a retry is still reported after an on-screen Resume finishes another message", async () => {
    const { at, outbox } = await pausedUpload();
    const late = Promise.withResolvers<"answer">();
    at.line.cut = (name) => (name === "tendies.say" ? late.promise : "through");
    outbox.send(MOSS, said("one", "the note"));
    await settle();
    outbox.retry(HOME, SHARE);
    await settle();
    late.resolve("answer");
    await settle();
    expect(at.phone.told).toEqual([
      ...[0, 33, 66, 99, 100].map((percent) => going("Recording.mp4", percent)),
      NOTHING,
      going("a message", null, false),
    ]);
  });

  test("foreground replays the same bytes even when iOS missed an on-screen Resume", async () => {
    const { at, outbox, reopen } = await pausedUpload();
    at.phone.away = true;
    outbox.retry(HOME, SHARE);
    await settle();
    expect(at.phone.told).toEqual([]);
    reopen();
    await settle();
    expect(at.phone.told).toEqual([going("Recording.mp4", 0, false)]);
  });

  test("instant words while paused do not turn a foreground restart into a file press", async () => {
    const { at, outbox, reopen } = await pausedUpload();
    outbox.send(MOSS, said("one", "the note"));
    await settle();
    expect(at.arrived.map((one) => one.id)).toEqual(["one"]);
    expect(at.phone.told).toEqual([]);
    reopen();
    await settle();
    expect(at.phone.told).toEqual([going("Recording.mp4", 0, false)]);
  });

  test("reopening reports a file whose last handoff is still waiting for its answer", async () => {
    const at = scene();
    const { outbox } = at.opened();
    const late = Promise.withResolvers<"answer">();
    at.line.cut = (name) => (name === "tendies.say" ? late.promise : "through");
    outbox.send(MOSS, said("one", "the film", [movie()]));
    await settle();
    expect(outbox.lane(MOSS)[0]?.travel.kind).toBe("sending");
    const reopen = pauseOnIOS(at);
    const before = at.phone.told.length;
    reopen();
    late.resolve("answer");
    await settle();
    expect(outbox.lane(MOSS)[0]?.travel.kind).toBe("retrying");
    expect(at.phone.told.slice(before)).toEqual([
      going("Recording.mp4", 100, false),
    ]);
  });

  test("the phone sees progress only while pieces are moving behind a paused message", async () => {
    const at = scene();
    const { outbox } = at.opened();
    at.line.cut = (name) => (name === "shares.append" ? "call" : "through");
    shared(outbox, pickedShare);
    await settle();
    const reopen = pauseOnIOS(at);
    at.phone.told.length = 0;
    at.line.cut = () => "through";
    outbox.send(HOME, said("two", "another movie", [movie()]));
    await settle();
    expect([at.machine.taken(), at.arrived]).toEqual([MOVIE.byteLength, []]);
    expect(at.phone.told).toEqual([
      ...[0, 33, 66, 99, 100].map((percent) => going("Recording.mp4", percent)),
      NOTHING,
    ]);
    reopen();
    await settle();
    expect(at.arrived.map((one) => one.id)).toEqual([SHARE, "two"]);
  });

  test("an unanswered retry can still succeed while paused if it was not replaced", async () => {
    const at = scene();
    const { outbox, clock } = at.opened();
    const late = Promise.withResolvers<"through">();
    at.line.cut = () => "answer";
    outbox.send(HOME, said("one", "the first message"));
    await settle();
    at.line.cut = () => late.promise;
    clock.advance(1_000);
    await settle();
    at.phone.pause();
    at.line.cut = () => "through";
    outbox.send(HOME, said("two", "the next message"));
    await settle();
    expect(at.arrived.map((one) => one.id)).toEqual(["one"]);
    late.resolve("through");
    await settle();
    expect(at.arrived.map((one) => one.id)).toEqual(["one", "two"]);
  });

  test("a late retry cannot pause a message accepted after Resume or block the next message", async () => {
    const at = scene();
    const { outbox, clock } = at.opened();
    const late = Promise.withResolvers<"answer">();
    const id = SayId.spelled("one");
    at.line.cut = () => "answer";
    outbox.send(HOME, said(id, "the first message"));
    await settle();
    at.line.cut = () => late.promise;
    clock.advance(1_000);
    await settle();
    at.phone.pause();
    expect(outbox.lane(HOME)[0]?.travel.kind).toBe("paused");
    at.line.cut = () => "through";
    outbox.retry(HOME, id);
    await settle();
    expect(outbox.lane(HOME)[0]?.travel.kind).toBe("accepted");
    late.resolve("answer");
    await settle();
    outbox.send(HOME, said("two", "the next message"));
    await settle();
    expect([
      outbox.lane(HOME)[0]?.travel.kind,
      at.arrived.map((one) => one.id),
    ]).toEqual(["accepted", [id, "two"]]);
  });

  test("reopening after a pause never revives an upload the person stopped", async () => {
    const at = scene();
    const { outbox, close } = at.opened();
    at.line.cut = (name) => (name === "shares.append" ? "call" : "through");
    shared(outbox, pickedShare);
    await settle();
    at.phone.pause();
    at.phone.stop();
    await settle();
    expect(at.machine.held()).toEqual([]);
    at.line.cut = () => "through";
    at.phone.resume();
    await settle();
    expect(at.machine.held()).toEqual([]);
    expect(outbox.lane(HOME)[0]?.travel).toEqual({
      kind: "failed",
      why: STOPPED_HERE,
    });
    close();
    at.opened();
    await settle();
    expect(at.machine.held()).toEqual([]);
  });

  test("Stop on the phone removes the pieces, leaves the message in the chat as stopped, lets what waits behind it go, and says it is done only once the machine has heard", async () => {
    const at = scene();
    const { outbox, clock } = at.opened();
    at.line.cut = (name) => (name === "shares.append" ? "call" : "through");
    shared(outbox, pickedShare);
    outbox.send(HOME, said("word", "a word"));
    await settle();
    at.line.up = false;
    at.phone.stop();
    await settle();
    expect(at.phone.told.at(-1)).not.toHaveProperty("failed");
    expect(outbox.lane(HOME)[0]).toMatchObject({
      travel: { kind: "failed", why: STOPPED_HERE },
    });
    at.line.up = true;
    at.line.cut = () => "through";
    clock.advance(1_000);
    await settle();
    expect([
      at.machine.held(),
      at.arrived.map((one) => one.words),
      at.phone.told.at(-1),
      at.phone.shares.has(SHARE),
    ]).toEqual([[], ["a word"], { failed: null }, true]);
    outbox.retry(HOME, SHARE);
    await settle();
    expect(at.arrived.at(-1)).toEqual(MEDIA);
    expect(at.machine.bytesOf(`${SHARE}-0`)).toEqual(MOVIE);
  });

  test("Stop with no connection reaches every message at once, and never says that one of them still goes", async () => {
    const at = scene();
    const { outbox } = at.opened();
    at.line.cut = (name) => (name === "files.append" ? "call" : "through");
    outbox.send(MOSS, said("one", "the film", [movie()]));
    outbox.send(
      MOSS,
      said("two", "another", [attaching(UploadId.spelled("film-2"), picked())]),
    );
    await settle();
    at.line.up = false;
    const before = at.phone.told.length;
    at.phone.stop();
    await settle();
    expect(at.phone.told.slice(before)).toEqual([]);
    expect(outbox.lane(MOSS).map((one) => one.travel.kind)).toEqual([
      "failed",
      "failed",
    ]);
  });

  test("a message its machine may have already is not stopped halfway: it goes on", async () => {
    const at = scene();
    const { outbox, clock } = at.opened();
    at.line.cut = (name) => (name === "tendies.say" ? "answer" : "through");
    outbox.send(MOSS, said("one", "the film", [movie()]));
    await settle();
    const before = at.phone.told.length;
    at.phone.stop();
    expect(at.phone.told.slice(before)).toEqual([going("Recording.mp4", 100)]);
    at.line.cut = () => "through";
    clock.advance(1_000);
    await settle();
    expect(outbox.lane(MOSS)[0]?.travel.kind).toBe("accepted");
    expect(at.arrived.length).toBe(1);
  });
});

describe("what comes back when a page closed", () => {
  test("a message still waiting for its file goes on from the file the browser kept, and the kept file goes once it has arrived", async () => {
    const at = scene();
    const first = at.opened();
    let pieces = 0;
    at.line.cut = (name) =>
      name === "files.append" && (pieces += 1) > 2 ? "call" : "through";
    first.outbox.send(MOSS, said("one", "the film", [movie()]));
    await settle();
    first.close();
    expect([...at.sends.files.keys()]).toEqual([FILM]);
    at.line.cut = () => "through";
    at.opened();
    await settle();
    expect(at.arrived).toEqual([
      { name: "say", id: "one", words: "the film", files: ["film-1.mp4"] },
    ]);
    expect(at.machine.bytesOf(FILM)).toEqual(MOVIE);
    expect(at.machine.taken()).toBe(MOVIE.byteLength);
    expect([...at.sends.files.keys()]).toEqual([]);
  });

  test("words its machine may already have come back as not delivered, for the person to send again", async () => {
    const at = scene();
    const first = at.opened();
    at.line.cut = () => "answer";
    first.outbox.send(MOSS, said("one", "hello"));
    await settle();
    first.close();
    at.line.cut = () => "through";
    const second = at.opened();
    await settle();
    expect(second.outbox.lane(MOSS)[0]?.travel).toEqual({
      kind: "failed",
      why: CLOSED_BEFORE_ANSWER,
    });
    expect(at.arrived.length).toBe(1);
    second.outbox.retry(MOSS, SayId.spelled("one"));
    await settle();
    expect(at.arrived.length).toBe(1);
  });

  test("lines an older Tend kept still come back", async () => {
    const at = scene();
    at.kept.set(
      `tend.chat.sends.window.${MOSS}`,
      JSON.stringify([
        {
          id: "old",
          words: "from before",
          goes: "now",
          files: [],
          why: "Gone",
        },
        { broken: true },
      ]),
    );
    const { outbox } = at.opened();
    outbox.open(MOSS);
    expect(outbox.lane(MOSS)).toMatchObject([
      { words: "from before", travel: { kind: "failed", why: "Gone" } },
    ]);
  });
});

describe("Stop across two pages claiming a single personal upload", () => {
  // A acquires first. B's claim is decided on opening, after A loads the
  // draft, or after A closes. In the middle case A must stay open to deny B.
  function* schedules() {
    for (const ready of [false, true])
      for (const claim of ["denied", "late denial", "late grant"])
        for (const immediate of [false, true])
          for (const stops of ["", "A", "B", "AB", "BA"]) {
            if (immediate && claim === "late denial") continue;
            yield { ready, claim, immediate, stops };
          }
  }

  // The fixture assumes exclusive grants, release on close, and successful
  // serialized storage updates. It cannot model a rejected Web Lock request,
  // a lost storage write or concurrent read-modify-write across processes.
  for (const { ready, claim, immediate, stops } of schedules()) {
    const when = `A ${ready ? "loaded" : "loading"}, B ${claim}`;
    const close = immediate ? "immediate close" : "close after loading";
    test(`${when}, ${close}, Stop ${stops || "neither"}`, async () => {
      const at = scene();
      // Count actual calls before the fixture deduplicates arrivals.
      const calls = () => at.asked.filter(({ name }) => name === "tendies.say");
      const ownerStopped =
        stops.includes("A") || (claim === "late grant" && stops.includes("B"));
      // A saw B's Stop before B learned that its claim was denied. A cannot
      // distinguish this from an earlier owner's Stop. Keep it for Retry.
      const unresolved = !ready && claim === "late denial" && stops === "B";
      const automatic = ownerStopped || unresolved ? 0 : 1;

      const seed = at.opened();
      at.line.cut = (name) => (name === "files.begin" ? "call" : "through");
      seed.outbox.send(MOSS, said("one", "my file", [movie()]));
      await settle();
      seed.close();

      const a = at.opened();
      if (ready) await settle();
      const gate = Promise.withResolvers<void>();
      const b = at.opened(claim === "denied" ? undefined : gate.promise);
      for (const page of stops) (page === "A" ? a : b).outbox.stop(MOSS);
      if (!immediate) await settle();
      if (claim === "late denial") {
        gate.resolve();
        await settle();
      }
      at.line.cut = () => "through";
      // For a handoff keep the upload pending until B can acquire it.
      if (!immediate && claim !== "late grant") {
        a.clock.advance(60_000);
        await settle();
      }
      a.close();
      if (claim === "late grant") gate.resolve();
      await settle();
      b.clock.advance(60_000);
      await settle();
      // When A closed immediately and B lost, only a reload can send.
      const active = !immediate || claim === "late grant";
      expect(calls()).toHaveLength(active ? automatic : 0);
      b.close();

      const reopened = at.opened();
      await settle();
      reopened.clock.advance(60_000);
      await settle();

      expect(calls()).toHaveLength(automatic);
      if (ownerStopped || unresolved) {
        expect(reopened.outbox.lane(MOSS)).toMatchObject([
          { id: "one", handed: false, travel: { kind: "failed" } },
        ]);
        reopened.outbox.retry(MOSS, SayId.spelled("one"));
        await settle();
      }
      expect(calls()).toHaveLength(1);
      expect(at.arrived.map(({ id }) => id)).toEqual(["one"]);
      reopened.close();
    });
  }
});

describe("a message waiting for the line, once the line is back", () => {
  const says = (at: ReturnType<typeof scene>): readonly string[] =>
    at.asked.flatMap((one) =>
      one.name === "tendies.say" ? [(one.input as { id: string }).id] : [],
    );

  const offline = async (tries: number) => {
    const at = scene();
    const page = at.opened();
    at.line.up = false;
    for (const id of ["one", "two", "three"])
      page.outbox.send(MOSS, said(id, id));
    page.outbox.send(HOME, said("four", "four"));
    await settle();
    for (let tried = 0; tried < tries; tried += 1) {
      page.clock.advance(15_000);
      await settle();
    }
    return { at, ...page };
  };

  test("goes at once and once, with what waited behind it in order, without waiting for its own next try", async () => {
    const { at, outbox } = await offline(6);
    expect([says(at), at.line.waiting()]).toEqual([[], 2]);
    at.line.back();
    await settle();
    expect(says(at)).toEqual(["one", "four", "two", "three"]);
    expect(at.line.waiting()).toBe(0);
    expect(outbox.lane(MOSS).map((send) => send.travel.kind)).toEqual([
      "accepted",
      "accepted",
      "accepted",
    ]);
  });

  test("a line back again and again while nothing waits sends nothing more", async () => {
    const { at, clock } = await offline(2);
    for (let again = 0; again < 5; again += 1) {
      at.line.back();
      await settle();
      clock.advance(20_000);
      await settle();
    }
    expect(says(at)).toHaveLength(4);
  });

  test("a line that is back and gone before the message got through leaves it waiting for the next time", async () => {
    const { at, clock } = await offline(1);
    at.line.back();
    at.line.up = false;
    await settle();
    expect([says(at), at.line.waiting()]).toEqual([[], 2]);
    clock.advance(500);
    at.line.back();
    await settle();
    expect(says(at)).toEqual(["one", "four", "two", "three"]);
  });

  for (const order of ["before the line is back", "just after it"] as const)
    test(`Stop pressed ${order} keeps every message of that Tendy here, and leaves the other's to go`, async () => {
      const { at, outbox, clock } = await offline(3);
      if (order === "just after it") at.line.back();
      outbox.stop(MOSS);
      if (order === "before the line is back") at.line.back();
      await settle();
      clock.advance(60_000);
      at.line.back();
      await settle();
      expect(says(at)).toEqual(["four"]);
      expect(outbox.lane(MOSS).map((send) => send.travel.kind)).toEqual([
        "failed",
        "failed",
        "failed",
      ]);
    });

  test("a pause holds it through the line's return, and it goes once on resuming", async () => {
    const { at, clock } = await offline(3);
    at.phone.pause();
    at.line.back();
    await settle();
    clock.advance(60_000);
    at.line.back();
    await settle();
    expect([says(at), at.line.waiting()]).toEqual([[], 0]);
    at.phone.resume();
    await settle();
    expect(says(at)).toEqual(["one", "two", "three", "four"]);
  });

  test("a closed page sends nothing when the line is back", async () => {
    const { at, close } = await offline(3);
    close();
    at.line.back();
    await settle();
    expect([says(at), at.line.waiting()]).toEqual([[], 0]);
  });

  test("a message whose answer was lost goes again under its own id, arrives once, and still cannot be taken back", async () => {
    const at = scene();
    const { outbox } = at.opened();
    at.line.cut = () => "answer";
    outbox.send(MOSS, said("one", "put jam on the shelf"));
    await settle();
    at.line.up = false;
    at.line.cut = () => "through";
    expect(outbox.takeBack(MOSS, SayId.spelled("one"))).toBeNull();
    at.line.back();
    await settle();
    expect([says(at), at.arrived.map((one) => one.id)]).toEqual([
      ["one", "one"],
      ["one"],
    ]);
    expect(outbox.takeBack(MOSS, SayId.spelled("one"))).toBeNull();
  });

  const ACTS = [
    "send",
    "send",
    "send",
    "drop",
    "back",
    "back",
    "flap",
    "lose answers",
    "wait",
    "pause",
    "resume",
    "stop",
  ] as const;

  const drawn = (seed: number): (() => number) => {
    let state = seed;
    return () => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return state / 2_147_483_648;
    };
  };

  const played = async (seed: number, woken: boolean, stops: boolean) => {
    const at = scene();
    const { outbox, clock } = at.opened();
    const random = drawn(seed);
    const sent = { [MOSS]: [] as string[], [HOME]: [] as string[] };
    const parked = new Map<string, number>();
    const trouble: string[] = [];
    const flying = new Map<string, number>();
    const answeredOnce = new Set<string>();
    let losing = false;
    let made = 0;
    at.line.cut = (name) => {
      if (name !== "tendies.say") return "through";
      return losing ? "answer" : "through";
    };
    const back = (): void => {
      if (woken) at.line.back();
      else at.line.up = true;
    };
    const look = (): void => {
      const asked = says(at);
      for (const [id, before] of parked)
        if (asked.filter((one) => one === id).length > before)
          trouble.push(`${id} went after Stop`);
      for (const id of answeredOnce)
        if (asked.filter((one) => one === id).length > flying.get(id)!)
          trouble.push(`${id} went again after it was taken`);
      for (const tendy of [MOSS, HOME])
        for (const send of outbox.lane(tendy))
          if (send.travel.kind === "accepted" && !answeredOnce.has(send.id)) {
            answeredOnce.add(send.id);
            flying.set(send.id, asked.filter((one) => one === send.id).length);
          }
    };
    for (let step = 0; step < 30; step += 1) {
      const act = ACTS[Math.floor(random() * ACTS.length)]!;
      const tendy = random() < 0.7 ? MOSS : HOME;
      if (act === "send") {
        const id = `m-${(made += 1)}`;
        sent[tendy]!.push(id);
        outbox.send(tendy, said(id, id));
      }
      if (act === "drop") at.line.up = false;
      if (act === "back") back();
      if (act === "flap") {
        back();
        if (random() < 0.5) await settle();
        at.line.up = false;
      }
      if (act === "lose answers") losing = !losing;
      if (act === "pause") at.phone.pause();
      if (act === "resume") at.phone.resume();
      if (act === "stop" && stops) {
        outbox.stop(tendy);
        const asked = says(at);
        for (const send of outbox.lane(tendy))
          if (send.travel.kind === "failed")
            parked.set(send.id, asked.filter((one) => one === send.id).length);
      }
      if (random() < 0.7) await settle();
      if (act === "wait") clock.advance(Math.floor(random() * 6_000));
      if (random() < 0.7) await settle();
      look();
    }
    losing = false;
    at.phone.resume();
    at.line.up = false;
    const last = `m-${made + 1}`;
    sent[HOME]!.push(last);
    outbox.send(HOME, said(last, last));
    await settle();
    back();
    await settle();
    const heldBack = at.line.waiting();
    look();
    for (let tried = 0; tried < 12; tried += 1) {
      clock.advance(15_000);
      await settle();
      look();
    }
    const arrivedFor = (tendy: string): readonly string[] =>
      at.arrived.map((one) => one.id).filter((id) => sent[tendy]!.includes(id));
    return {
      trouble,
      parked: [...parked.keys()],
      sent,
      arrived: { [MOSS]: arrivedFor(MOSS), [HOME]: arrivedFor(HOME) },
      left: [MOSS, HOME].flatMap((tendy) =>
        outbox
          .lane(tendy)
          .filter((send) => send.travel.kind !== "accepted")
          .map((send): string => send.id),
      ),
      heldBack,
      waiting: at.line.waiting(),
    };
  };

  test("over generated drops, pauses and sends, every message arrives once and in order, as it did before", async () => {
    for (let seed = 1; seed <= 60; seed += 1) {
      const after = await played(seed, true, false);
      expect([
        seed,
        after.trouble,
        after.left,
        after.heldBack,
        after.waiting,
      ]).toEqual([seed, [], [], 0, 0]);
      expect([seed, after.arrived]).toEqual([seed, after.sent]);
      const before = await played(seed, false, false);
      expect([seed, after.arrived]).toEqual([seed, before.arrived]);
    }
  });

  test("over generated drops, pauses, sends and Stops, nothing goes after its Stop, and the rest arrives once and in order", async () => {
    for (let seed = 1; seed <= 60; seed += 1) {
      const { trouble, parked, sent, arrived, left, heldBack } = await played(
        seed,
        true,
        true,
      );
      expect([seed, trouble, heldBack]).toEqual([seed, [], 0]);
      for (const tendy of [MOSS, HOME]) {
        const mine = arrived[tendy]!;
        expect([seed, mine]).toEqual([
          seed,
          sent[tendy]!.filter((id) => mine.includes(id)),
        ]);
        expect([
          seed,
          sent[tendy]!.filter((id) => !mine.includes(id) && !left.includes(id)),
        ]).toEqual([seed, []]);
      }
      expect([seed, left.filter((id) => !parked.includes(id))]).toEqual([
        seed,
        [],
      ]);
    }
  });
});
