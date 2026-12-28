import { afterEach, describe, expect, test } from "bun:test";

import {
  ABOUT_NOTHING,
  RegionId,
  ModelId,
  ProgramName,
  SayId,
  TEND_HAND,
  TendyId,
  UploadId,
  type KeptFile,
  type At,
  type LetterFrom,
} from "../../../../packages/protocol/src/index";
import { FOUR_IMAGES } from "../../../../packages/programs/src/attachments";
import {
  CONVERSATION_HANDED,
  itemRef,
  NONE,
  type Capabilities,
  type Delivery as Given,
  type Delivered as Taken,
  type ProgramEvent,
  type Route,
  type Running,
} from "../../../../packages/programs/src/index";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { attached } from "../attached/index";
import {
  CONTINUE_WORDS,
  conversations,
  FILES_GONE,
  GIVEN_AGAIN,
  routeNamesOf,
  type Delivery,
} from "./index";
import { CUT_OFF_AFTER_WORK, ofItselfCutOff } from "./hand-off";

const BUILDER = TendyId.spelled("t-builder");
const ROWAN = TendyId.spelled("t-rowan");
const UNDER = "/tend/turns";
const ON: Route = {
  program: ProgramName.spelled("fake"),
  credential: { kind: "own" },
  model: null,
  effort: null,
};
const STARTED: ProgramEvent = { kind: "turn-started" };
const ENDED: ProgramEvent = { kind: "turn-ended" };
const REFUSED: ProgramEvent = {
  kind: "model-refused",
  refusal: { kind: "overloaded" },
  said: null,
};

const lives: AbortController[] = [];

afterEach(() => lives.splice(0).forEach((life) => life.abort()));

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 30; tick += 1)
    await new Promise((resolve) => setImmediate(resolve));
};

const fed = () => {
  const events: ProgramEvent[] = [];
  const wakes: (() => void)[] = [];
  const given: Given[] = [];
  const answers: Taken[] = [];
  const running: Running = {
    deliver: async (delivery) => {
      given.push(delivery);
      return answers.shift() ?? { kind: "taken" };
    },
    events: async function* () {
      for (;;) {
        const next = events.shift();
        if (next === undefined)
          await new Promise<void>((resolve) => {
            wakes.push(resolve);
          });
        else yield next;
      }
    },
    stop: async () => ({ kind: "accepted" }),
    answer: async () => ({ kind: "not-waiting", why: "it asks nothing" }),
    recheckBackground: async () => {},
    compact: async () => ({ kind: "taken" }),
  };
  return {
    running,
    given,
    refuses: () => answers.push({ kind: "refused", why: "not now" }),
    feed: async (...next: readonly ProgramEvent[]): Promise<void> => {
      events.push(...next);
      for (const woken of wakes.splice(0)) woken();
      await settle();
    },
  };
};

const bench = (can: Capabilities = NONE) => {
  const { world } = fakeWorld(FAKE_START);
  const store = attached(world, UNDER);
  const mail: (readonly LetterFrom[])[] = [];
  const opens = () => {
    const life = new AbortController();
    lives.push(life);
    const talks = conversations(
      world,
      UNDER,
      store,
      async () => null,
      {
        reminded: () => true,
        forking: () => false,
        signedOut: () => false,
        paced: () => false,
        waitsFor: (tendy, why) => `${tendy} ${why}`,
      },
      (tool) => tool,
      life.signal,
      () => {},
      async () => "nothing moves here",
      () => {},
      () => {},
      () =>
        routeNamesOf(
          (program) => program,
          () => null,
        ),
      (_name, work) => work(),
    );
    return { life, talks };
  };
  const starts = async () => {
    const { life, talks } = opens();
    void (async () => {
      for await (const { event } of talks.events.subscribe(life.signal))
        if (event.kind === "ended") mail.push(event.mail);
    })();
    const program = fed();
    const conversation = talks.open(
      BUILDER,
      program.running,
      can,
      FOUR_IMAGES,
      ON,
    );
    await settle();
    return {
      program,
      conversation,
      talks,
      texts: () => program.given.map((one) => one.text),
      cut: async (): Promise<void> => {
        life.abort();
        await settle();
      },
    };
  };
  /** Tend with no program for this Tendy. */
  const rests = () => opens().talks;
  return { world, store, mail, starts, rests };
};

type Bench = ReturnType<typeof bench>;
type Started = Awaited<ReturnType<Bench["starts"]>>;

const personSays = (words: string, over: Partial<Delivery> = {}): Delivery => ({
  reminder: null,
  by: { kind: "person" },
  words,
  kind: "words",
  id: SayId.spelled(`say-${words.replaceAll(/\W+/g, "-")}`),
  goes: "now",
  files: [],
  pointed: [],
  letter: null,
  pressed: null,
  from: "here",
  seen: null,
  ...over,
});

const wake = (words: string): Delivery =>
  personSays(words, { by: TEND_HAND, kind: "wake", id: null });

const mailFrom = (tendy: TendyId, words: string): Delivery =>
  personSays(`Mail from ${tendy}:\n\n${words}`, {
    by: { kind: "tendy", tendy },
    kind: "mail",
    letter: { words, about: ABOUT_NOTHING },
  });

const carriesOn = async (now: Started): Promise<void> => {
  await now.conversation.deliver(wake(CONTINUE_WORDS));
  await settle();
};

const shown = async (now: Started): Promise<readonly string[]> =>
  (await now.talks.pages(BUILDER).page(null)).rows.flatMap(({ row }) =>
    row.kind === "person" || row.kind === "mail" ? [row.words] : [],
  );

const cutOffs = async (now: Started): Promise<number> =>
  (await now.talks.pages(BUILDER).page(null)).rows.filter(
    ({ row }) =>
      row.kind === "note" && row.words === ofItselfCutOff(ON.program),
  ).length;

const again = (...words: readonly string[]): string =>
  [GIVEN_AGAIN, ...words, CONTINUE_WORDS].join("\n\n");

const cutAfter = async (
  b: Bench,
  delivery: Delivery,
  signs: readonly ProgramEvent[],
): Promise<Started> => {
  const first = await b.starts();
  await first.conversation.deliver(delivery);
  await first.program.feed(...signs);
  await first.cut();
  return b.starts();
};

describe("what a turn was asked is asked again once where it was cut off, never where it was answered, and never lost", () => {
  const MAIL = "send the letter";
  const OF_PROGRAM: ProgramEvent = { kind: "own-turn-started" };
  const GOES_ON: ProgramEvent = { kind: "goes-on" };
  const EXITED: ProgramEvent = { kind: "exited", code: 1 };
  const READ_IN: ProgramEvent = { kind: "steered-in" };
  const CUT = "a restart of Tend";
  type Done = ProgramEvent | typeof CUT;
  const letter = mailFrom(ROWAN, MAIL);

  const given = async (now: Started): Promise<void> => {
    await now.conversation.deliver(letter);
  };
  const steeredInto = async (
    now: Started,
    start: ProgramEvent,
  ): Promise<void> => {
    if (start === STARTED)
      await now.conversation.deliver(personSays("water the ferns"));
    await now.program.feed(start);
    await now.conversation.deliver(letter);
  };

  /** How the letter reached the program. */
  const REACHED: Readonly<Record<string, (now: Started) => Promise<void>>> = {
    "began the turn": given,
    "was steered into a turn": (now) => steeredInto(now, STARTED),
    "was steered into a turn of the program's own": (now) =>
      steeredInto(now, OF_PROGRAM),
  };

  const table: readonly (readonly [
    how: keyof typeof REACHED,
    then: string,
    events: readonly Done[],
    letters: number,
    notes: number,
  ])[] = [
    ["began the turn", "answered", [STARTED, ENDED], 0, 0],
    ["began the turn", "refused", [STARTED, REFUSED, ENDED], 1, 0],
    ["began the turn", "refused before any start", [REFUSED, ENDED], 1, 0],
    ["began the turn", "exit after the start", [STARTED, EXITED], 0, 0],
    ["began the turn", "exit before the start", [EXITED], 1, 0],
    ["began the turn", "restart after the start", [STARTED, CUT], 0, 0],
    ["began the turn", "restart before the start", [CUT], 1, 0],
    [
      "began the turn",
      "answered, then a turn of the program's own refused",
      [STARTED, ENDED, OF_PROGRAM, REFUSED, ENDED],
      0,
      1,
    ],
    [
      "began the turn",
      "answered, then a turn nobody can place refused",
      [STARTED, ENDED, STARTED, REFUSED, ENDED],
      0,
      1,
    ],
    [
      "began the turn",
      "overtaken by the program's own turn, then answered",
      [OF_PROGRAM, GOES_ON, STARTED, ENDED],
      0,
      0,
    ],
    [
      "began the turn",
      "overtaken by the program's own turn, then refused",
      [OF_PROGRAM, GOES_ON, STARTED, REFUSED, ENDED],
      1,
      0,
    ],
    [
      "began the turn",
      "read inside a turn of the program's own that is refused",
      [OF_PROGRAM, STARTED, REFUSED, ENDED],
      1,
      0,
    ],
    [
      "began the turn",
      "overtaken by a refused turn of the program's own, then answered",
      [OF_PROGRAM, REFUSED, GOES_ON, STARTED, ENDED],
      0,
      1,
    ],
    [
      "began the turn",
      "overtaken by a refused turn of the program's own, and refused too",
      [OF_PROGRAM, REFUSED, GOES_ON, STARTED, REFUSED, ENDED],
      1,
      1,
    ],
    [
      "began the turn",
      "overtaken by a refused turn of the program's own, and never read",
      [OF_PROGRAM, REFUSED, ENDED],
      1,
      1,
    ],
    [
      "began the turn",
      "overtaken by the program's own turn, then an exit",
      [OF_PROGRAM, EXITED],
      1,
      0,
    ],
    [
      "began the turn",
      "overtaken by the program's own turn, then a restart",
      [OF_PROGRAM, CUT],
      1,
      0,
    ],
    [
      "began the turn",
      "overtaken by an answered turn of the program's own, then an exit",
      [OF_PROGRAM, GOES_ON, EXITED],
      1,
      0,
    ],
    ["was steered into a turn", "answered", [READ_IN, ENDED], 0, 0],
    ["was steered into a turn", "refused", [READ_IN, REFUSED, ENDED], 1, 0],
    ["was steered into a turn", "refused unread", [REFUSED, ENDED], 1, 0],
    [
      "was steered into a turn",
      "answered after a refused one",
      [REFUSED, GOES_ON, READ_IN, ENDED],
      0,
      0,
    ],
    [
      "was steered into a turn",
      "refused after an answered one",
      [GOES_ON, READ_IN, REFUSED, ENDED],
      1,
      0,
    ],
    [
      "was steered into a turn",
      "read by a run of its own that is refused",
      [ENDED, STARTED, REFUSED, ENDED],
      1,
      0,
    ],
    [
      "was steered into a turn",
      "read by a run of its own that is refused, after a refused turn",
      [REFUSED, ENDED, STARTED, REFUSED, ENDED],
      1,
      0,
    ],
    [
      "was steered into a turn",
      "answered by a run of its own, after a refused turn",
      [REFUSED, ENDED, STARTED, ENDED],
      0,
      0,
    ],
    [
      "was steered into a turn",
      "unread at its end, then a turn of the program's own refused",
      [ENDED, OF_PROGRAM, REFUSED, ENDED],
      0,
      1,
    ],
    [
      "was steered into a turn of the program's own",
      "unread, and that turn refused twice before it ended",
      [REFUSED, REFUSED, ENDED],
      1,
      1,
    ],
    [
      "was steered into a turn of the program's own",
      "refused",
      [READ_IN, REFUSED, ENDED],
      1,
      1,
    ],
    [
      "was steered into a turn of the program's own",
      "answered",
      [READ_IN, ENDED],
      0,
      0,
    ],
  ];

  test.each(table)(
    "a letter that %s, %s",
    async (how, _then, done, letters, notes) => {
      const b = bench({ ...NONE, steer: true });
      const now = await b.starts();
      await REACHED[how]!(now);
      const before = now.texts().length;
      for (const one of done) if (one !== CUT) await now.program.feed(one);
      const isOver = done.includes(EXITED) || done.includes(CUT);
      if (!isOver) await now.conversation.again();
      if (isOver) await now.cut();
      const next = isOver ? await b.starts() : null;
      if (next !== null) {
        await carriesOn(next);
        await next.program.feed(STARTED, ENDED);
      }
      const heard = [...now.texts().slice(before), ...(next?.texts() ?? [])];
      const times = (words: string): number =>
        heard.join("\n").split(words).length - 1;
      expect([
        times(MAIL),
        await cutOffs(next ?? now),
        (await shown(next ?? now)).filter((words) => words === MAIL).length,
      ]).toEqual([letters, notes, 1]);
    },
  );
});

test("a person's Stop calls off a letter the program did not say it read, so a run it begins later does not ask for it", async () => {
  const now = await bench({ ...NONE, steer: true }).starts();
  await now.conversation.deliver(personSays("water the ferns"));
  await now.program.feed(STARTED);
  await now.conversation.deliver(mailFrom(ROWAN, "send the letter"));
  await now.program.feed(ENDED);
  await now.conversation.stop({ kind: "person" });
  await now.conversation.resume({ kind: "person" });
  await now.program.feed(STARTED, REFUSED, ENDED);
  expect(await now.conversation.again()).toBeNull();
});

test("the word to check first what is done goes only with a message whose own turn had begun to act", async () => {
  const tool: ProgramEvent = {
    kind: "item-opened",
    item: itemRef("one"),
    what: { kind: "tool", tool: "shelf_peek" },
  };
  const speaks: ProgramEvent = {
    kind: "item-opened",
    item: itemRef("two"),
    what: { kind: "message" },
  };
  const own: ProgramEvent = { kind: "own-turn-started" };
  const checks: boolean[] = [];
  for (const events of [
    [STARTED, tool],
    [STARTED, speaks],
    [own, tool, { kind: "goes-on" } as const, STARTED],
  ]) {
    const now = await bench().starts();
    await now.conversation.deliver(mailFrom(ROWAN, "send the letter"));
    await now.program.feed(...events, REFUSED, ENDED);
    await now.conversation.again();
    checks.push(now.texts().at(-1)!.includes(CUT_OFF_AFTER_WORK));
  }
  expect(checks).toEqual([true, false, false]);
});

test("a person's Stop during a turn of the program's own gives back the message that waited behind it", async () => {
  const now = await bench().starts();
  await now.conversation.deliver(personSays("deploy the shop"));
  await now.program.feed(
    { kind: "own-turn-started" },
    { kind: "item-opened", item: itemRef("one"), what: { kind: "message" } },
  );
  const stopped = await now.conversation.stop({ kind: "person" });
  expect(stopped.withdrawn.map((one) => one.words)).toEqual([
    "deploy the shop",
  ]);
});

test("words the program would not take when they were asked again are still there to ask", async () => {
  const now = await bench().starts();
  await now.conversation.deliver(mailFrom(ROWAN, "send the letter"));
  await now.program.feed(STARTED, REFUSED, ENDED);
  now.program.refuses();
  expect((await now.conversation.again())?.kind).toBe("refused");
  await now.conversation.again();
  expect(now.texts()).toEqual(Array(3).fill(now.texts()[0]));
});

test("words lost in a restart, given again with a message that then waits behind a turn of the program's own, are not lost to a move there", async () => {
  const now = await cutAfter(bench(), mailFrom(ROWAN, "send the letter"), []);
  await now.conversation.deliver(mailFrom(ROWAN, "water the ferns"));
  const [both] = now.texts();
  await now.program.feed({ kind: "own-turn-started" });
  void now.talks.events.switch(
    BUILDER,
    { ...ON, model: ModelId.spelled("other") },
    CONVERSATION_HANDED,
    "afterToolCall",
  );
  await settle();
  await now.program.feed(
    {
      kind: "item-opened",
      item: itemRef("one"),
      what: { kind: "tool", tool: "shelf_peek" },
    },
    { kind: "item-closed", item: itemRef("one"), outcome: { kind: "done" } },
    ENDED,
  );
  expect([both!.includes("send the letter"), now.texts()]).toEqual([
    true,
    [both!, both!],
  ]);
});

test("a compaction that ends between two refused turns leaves the first to be asked again with the second", async () => {
  const now = await bench({ ...NONE, compact: true }).starts();
  await now.conversation.deliver(mailFrom(ROWAN, "send the letter"));
  await now.program.feed(STARTED, REFUSED, ENDED);
  await now.conversation.compact();
  await now.program.feed(STARTED, ENDED);
  await now.conversation.deliver(mailFrom(ROWAN, "water the ferns"));
  await now.program.feed(STARTED, REFUSED, ENDED);
  const [first, second] = now.texts();
  await now.conversation.again();
  expect(now.texts().at(-1)).toBe(`${first}\n\n${second}`);
});

test("a restart that cuts a turn the program started itself says only to continue, not the mail an earlier turn answered", async () => {
  const now = await cutAfter(bench(), mailFrom(ROWAN, "send the letter"), [
    STARTED,
    ENDED,
    STARTED,
  ]);
  await carriesOn(now);
  expect(now.texts()).toEqual([CONTINUE_WORDS]);
});

describe("a turn cut by a restart before its program showed any sign of it", () => {
  test("hears the person's words again with the words to continue, and the chat shows them once", async () => {
    const now = await cutAfter(bench(), personSays("build the shelf"), []);
    await carriesOn(now);
    expect([now.texts(), await shown(now)]).toEqual([
      [again("build the shelf")],
      ["build the shelf", CONTINUE_WORDS],
    ]);
  });

  test("once the program showed a sign of it, hears only the words to continue", async () => {
    const now = await cutAfter(bench(), personSays("build the shelf"), [
      STARTED,
    ]);
    await carriesOn(now);
    expect(now.texts()).toEqual([CONTINUE_WORDS]);
  });

  test("cut twice in a row, hears its words once in each prompt, and no more once a sign came", async () => {
    const b = bench();
    const second = await cutAfter(b, personSays("build the shelf"), []);
    await carriesOn(second);
    await second.cut();
    const third = await b.starts();
    await carriesOn(third);
    await third.program.feed(STARTED);
    await third.cut();
    const fourth = await b.starts();
    await carriesOn(fourth);
    expect([
      second.texts(),
      third.texts(),
      fourth.texts(),
      (await shown(fourth)).filter((words) => words === "build the shelf"),
    ]).toEqual([
      [again("build the shelf")],
      [again("build the shelf")],
      [CONTINUE_WORDS],
      ["build the shelf"],
    ]);
  });

  test("hears its mail again, and the end of its turn names that mail once", async () => {
    const b = bench();
    const letter = mailFrom(ROWAN, "the jars are in");
    const now = await cutAfter(b, letter, []);
    await carriesOn(now);
    await now.program.feed(STARTED, ENDED);
    await now.conversation.deliver(personSays("thanks"));
    await now.program.feed(STARTED, ENDED);
    expect([now.texts()[0], b.mail]).toEqual([
      again(letter.words),
      [[{ kind: "tendy", tendy: ROWAN }], []],
    ]);
  });

  test("hears again what Tend woke it with, and the notice and the FYI that went with it", async () => {
    const b = bench();
    const first = await b.starts();
    await first.conversation.notify("the board moved");
    await first.conversation.fyi(
      personSays("pears are low", {
        by: { kind: "tendy", tendy: ROWAN },
        kind: "fyi",
        letter: { words: "pears are low", about: { kind: "fyi" } },
      }),
    );
    await first.conversation.deliver(wake("A check failed."));
    await first.cut();
    const now = await b.starts();
    await carriesOn(now);
    expect([now.texts(), await shown(now)]).toEqual([
      [again("the board moved", "pears are low", "A check failed.")],
      ["the board moved", "pears are low", "A check failed.", CONTINUE_WORDS],
    ]);
  });

  test("gives again the cards pointed at and the words of a pressed button", async () => {
    const now = await cutAfter(
      bench(),
      personSays("Merge it", {
        pointed: ["card-1"],
        pressed: {
          label: "Merge it",
          tool: "pr.merge",
          input: { pr: 1 },
          region: RegionId.spelled("canvas"),
          drawnBy: { kind: "tendy", tendy: ROWAN },
          at: "2026-12-23T12:00:00.000Z" as At,
        },
      }),
      [],
    );
    await carriesOn(now);
    expect(now.program.given.map((one) => [one.text, one.pointed])).toEqual([
      [again("Merge it"), ["card-1"]],
    ]);
  });

  const withFile = async (b: Bench): Promise<KeptFile> => {
    const bytes = new TextEncoder().encode("oak, 40 cm");
    const upload = UploadId.spelled("upload-1");
    const begun = await b.store.begin(BUILDER, upload, {
      name: "shelf.txt",
      mimeType: "text/plain",
      sizeBytes: bytes.length,
    });
    if (begun.kind !== "begun") throw new Error(JSON.stringify(begun));
    await b.store.append(BUILDER, upload, 0, bytes);
    const made = await b.store.complete(BUILDER, upload);
    if (made.kind !== "kept") throw new Error(JSON.stringify(made));
    return made.file;
  };

  test("gives its files again, and says so when they cannot be given", async () => {
    const heard = [];
    for (const refused of [false, true]) {
      const b = bench();
      const file = await withFile(b);
      const now = await cutAfter(
        b,
        personSays("read it", { files: [file] }),
        [],
      );
      if (refused) now.program.refuses();
      await carriesOn(now);
      const last = now.program.given.at(-1);
      heard.push([last?.text, last?.attachments.map((one) => one.name)]);
    }
    expect(heard).toEqual([
      [again("read it"), ["shelf.txt"]],
      [again("read it", FILES_GONE), []],
    ]);
  });

  test("is not among the history handed to a program that starts the conversation fresh", async () => {
    const now = await cutAfter(bench(), personSays("build the shelf"), []);
    await now.talks.handOff(
      BUILDER,
      { kind: "unnamed", on: ProgramName.spelled("fake") },
      "/tend/runs/next",
    );
    await carriesOn(now);
    expect(now.texts()[0]?.split("build the shelf").length).toBe(2);
  });

  test("cut before its row was written and sent once more, is in the prompt and in the chat once", async () => {
    const b = bench();
    const first = await b.starts();
    const words = personSays("build the shelf");
    await first.conversation.deliver(words);
    await first.cut();
    await b.world.files.remove(`${UNDER}/${BUILDER}/rows.ndjson`);
    const now = await b.starts();
    await now.conversation.deliver(words);
    await settle();
    expect([now.texts(), await shown(now)]).toEqual([
      ["build the shelf"],
      ["build the shelf"],
    ]);
  });

  test("goes with whatever the Tendy hears next, when that is not the words to continue", async () => {
    const now = await cutAfter(bench(), personSays("build the shelf"), []);
    await now.conversation.deliver(personSays("in oak"));
    await settle();
    expect([now.texts(), await shown(now)]).toEqual([
      [[GIVEN_AGAIN, "build the shelf", "in oak"].join("\n\n")],
      ["build the shelf", "in oak"],
    ]);
  });

  test("is not said again after the person stopped it", async () => {
    const b = bench();
    const first = await b.starts();
    await first.conversation.deliver(personSays("build the shelf"));
    await first.conversation.stop({ kind: "person" });
    await first.cut();
    const now = await b.starts();
    await now.conversation.carryOn(CONTINUE_WORDS);
    await settle();
    expect(now.texts()).toEqual([CONTINUE_WORDS]);
  });

  test("is not said again after the person pressed Stop between the restart and the next turn", async () => {
    const b = bench();
    const now = await cutAfter(b, personSays("build the shelf"), []);
    await now.conversation.stop({ kind: "person" });
    await now.conversation.carryOn(CONTINUE_WORDS);
    await settle();
    expect(now.texts()).toEqual([CONTINUE_WORDS]);
  });

  test("is not said again after the person stopped the turn that repeated it", async () => {
    const b = bench();
    const second = await cutAfter(b, personSays("build the shelf"), []);
    await carriesOn(second);
    await second.conversation.stop({ kind: "person" });
    await second.cut();
    const now = await b.starts();
    await now.conversation.carryOn(CONTINUE_WORDS);
    await settle();
    expect(now.texts()).toEqual([CONTINUE_WORDS]);
  });

  test("is not said again after the person went back to before it, or started the conversation over", async () => {
    const heard: (readonly string[])[] = [];
    for (const how of ["back", "over"]) {
      const b = bench();
      const now = await cutAfter(b, personSays("build the shelf"), []);
      if (how === "back") {
        const rows = (await now.talks.pages(BUILDER).page(null)).rows;
        const point = rows.find(({ row }) => row.kind === "person")!.n;
        await now.talks.goBack(BUILDER, point, async () => null);
      } else {
        await now.conversation.rest({ kind: "person" });
        await now.talks.startedOver(BUILDER);
      }
      await now.cut();
      const later = await b.starts();
      await later.conversation.deliver(personSays("in oak"));
      await settle();
      heard.push(later.texts());
    }
    expect(heard).toEqual([["in oak"], ["in oak"]]);
  });

  test("a bare exit preserves personal words without repeating them and still carries a wake", async () => {
    for (const delivery of [
      personSays("build the shelf"),
      wake("A check failed."),
    ]) {
      const now = await cutAfter(bench(), delivery, [
        { kind: "exited", code: null },
      ]);
      await carriesOn(now);
      await now.program.feed(STARTED, ENDED);
      await now.program.feed(STARTED, ENDED);
      const said = now.texts().join("\n\n").split(delivery.words).length - 1;
      const rows = (await shown(now)).filter((one) => one === delivery.words);
      expect([delivery.words, said, rows.length]).toEqual([
        delivery.words,
        delivery.id === null ? 1 : 0,
        1,
      ]);
    }
  });
});

describe("once the person took an app back, nothing that was read of it goes out again", () => {
  const SCREEN = "Build failed";
  const seen = { app: "Terminal", title: SCREEN, text: "error" };
  /** The person's words, with what was in front as they spoke. */
  const spoken = (words: string): Delivery =>
    personSays(`${words} beside ${SCREEN}`, {
      letter: { words, about: ABOUT_NOTHING },
      seen,
    });
  /** What the watch loop saw. Nobody spoke. */
  const sight = personSays(`screen ${SCREEN}`, {
    by: TEND_HAND,
    kind: "mail",
    goes: "after",
    seen,
  });
  const STEERS: Capabilities = { ...NONE, steer: true };
  const exits: ProgramEvent = { kind: "exited", code: 1 };
  const keptBy = async (b: Bench): Promise<string> =>
    new TextDecoder().decode(
      await b.world.files.read(`${UNDER}/${BUILDER}/held.json`),
    );
  /** All that the next program is given. */
  const nextHears = async (b: Bench): Promise<string> => {
    const next = await b.starts();
    await next.conversation.resume({ kind: "person" });
    await carriesOn(next);
    await next.program.feed(STARTED, ENDED);
    await next.program.feed(STARTED, ENDED);
    return next.texts().join("\n");
  };

  test.each([
    ["was cut off", async (now: Started) => now.cut()],
    [
      "ended by itself",
      async (now: Started) => {
        await now.program.feed(exits);
        await now.cut();
      },
    ],
  ] as const)(
    "a program that had it and showed no sign of it %s, before or after",
    async (how, ends) => {
      for (const isBefore of [true, false])
        for (const [delivery, stays] of [
          [spoken("why?"), "why?"],
          [sight, null],
        ] as const) {
          const b = bench();
          const first = await b.starts();
          await first.conversation.deliver(delivery);
          if (isBefore) await first.conversation.forgetScreen();
          await ends(first);
          if (!isBefore) await b.rests().forgetScreen(BUILDER);
          expect(await keptBy(b)).not.toContain(SCREEN);
          const heard = await nextHears(b);
          expect(heard).not.toContain(SCREEN);
          if (stays !== null) {
            if (how === "ended by itself") expect(heard).not.toContain(stays);
            else expect(heard).toContain(stays);
          }
        }
    },
  );

  test("put back when its program ended, and then taken back: words stay without it, and a sight alone is not there at all", async () => {
    for (const [delivery, puts, hears] of [
      [spoken("why?"), null, []],
      [{ ...spoken("why?"), id: null }, "why?", ["why?"]],
      [sight, null, []],
    ] as const) {
      const b = bench();
      const first = await b.starts();
      await first.conversation.deliver(delivery);
      await first.program.feed(exits);
      await first.conversation.forgetScreen();
      expect(await keptBy(b)).not.toContain(SCREEN);
      const { putBack, words, unseen } = JSON.parse(await keptBy(b));
      expect([
        putBack?.words.words ?? null,
        words.length,
        unseen?.words ?? [],
      ]).toEqual([puts, hears.length, []]);
      await first.cut();
      const next = await b.starts();
      await next.conversation.carry();
      await settle();
      expect(next.texts()).toEqual([...hears]);
    }
  });

  test("anonymous words put back once are shown once, and are not put back again", async () => {
    const b = bench();
    const first = await b.starts();
    await first.conversation.deliver({ ...spoken("why?"), id: null });
    await first.program.feed(exits);
    await first.cut();
    await b.rests().forgetScreen(BUILDER);
    const second = await b.starts();
    await second.conversation.carry();
    await settle();
    expect(second.texts()).toEqual(["why?"]);
    expect(await shown(second)).toEqual(["why?"]);
    await second.program.feed(exits);
    await second.cut();
    const third = await b.starts();
    await third.conversation.carry();
    await settle();
    expect(third.texts()).toEqual([]);
  });

  test("while no program runs, what waits is taken from what is kept", async () => {
    const b = bench();
    const first = await b.starts();
    await first.conversation.deliver(personSays("water the ferns"));
    await first.program.feed(STARTED);
    await first.conversation.deliver(spoken("why?"));
    await first.conversation.deliver(sight);
    await first.cut();
    expect(await keptBy(b)).toContain(SCREEN);
    await b.rests().forgetScreen(BUILDER);
    expect(await keptBy(b)).not.toContain(SCREEN);
    expect(await nextHears(b)).toContain("why?");
  });

  test("while no program runs, what cannot be read is left as it is, and the next start says so", async () => {
    const b = bench();
    const path = `${UNDER}/${BUILDER}/held.json`;
    const torn = new TextEncoder().encode('{"words": [');
    await b.world.files.writePrivate(path, torn);
    await b.rests().forgetScreen(BUILDER);
    expect(await keptBy(b)).toBe('{"words": [');
    const { talks } = await b.starts();
    expect(
      (await talks.pages(BUILDER).page(null)).rows.map(({ row }) => row),
    ).toContainEqual(
      expect.objectContaining({
        kind: "note",
        words: "What this conversation held could not be read.",
      }),
    );
  });

  test("a steered message left without a receipt never resends its text or screen", async () => {
    for (const ends of ["exits", "cut"] as const) {
      const b = bench(STEERS);
      const first = await b.starts();
      await first.conversation.deliver(personSays("water the ferns"));
      await first.program.feed(STARTED);
      await first.conversation.deliver(spoken("why?"));
      expect(first.texts().at(-1)).toContain(SCREEN);
      await first.conversation.forgetScreen();
      if (ends === "exits") await first.program.feed(exits);
      await first.cut();
      const heard = await nextHears(b);
      expect(heard).not.toContain("why?");
      expect(heard).not.toContain(SCREEN);
    }
  });

  test("a turn that is asked again is asked without it, also when that waits already or was never read", async () => {
    const asked = async () => {
      const b = bench({ ...STEERS, compact: true });
      const now = await b.starts();
      await now.conversation.deliver(spoken("why?"));
      await now.program.feed(STARTED);
      await now.conversation.deliver(spoken("and this?"));
      await now.program.feed({ kind: "steered-in" }, REFUSED, ENDED);
      return { b, now };
    };
    const once = await asked();
    await once.now.conversation.forgetScreen();
    await once.now.conversation.again();
    expect(once.now.texts().at(-1)).toBe("why?\n\nand this?");

    const waits = await asked();
    await waits.now.conversation.compact();
    await waits.now.conversation.again();
    await waits.now.conversation.forgetScreen();
    await waits.now.cut();
    const later = await nextHears(waits.b);
    expect(later).toContain("why?\n\nand this?");
    expect(later).not.toContain(SCREEN);

    const unread = await asked();
    await unread.now.conversation.again();
    expect(unread.now.texts().at(-1)).toContain(SCREEN);
    await unread.now.cut();
    await unread.b.rests().forgetScreen(BUILDER);
    const heard = await nextHears(unread.b);
    expect(heard).toContain("why?\n\nand this?");
    expect(heard).not.toContain(SCREEN);
  });

  test("words steered in and read only after that are asked again without it", async () => {
    const now = await bench(STEERS).starts();
    await now.conversation.deliver(personSays("water the ferns"));
    await now.program.feed(STARTED);
    await now.conversation.deliver(spoken("why?"));
    await now.conversation.forgetScreen();
    await now.program.feed({ kind: "steered-in" }, REFUSED, ENDED);
    await now.conversation.again();
    expect(now.texts().at(-1)).toBe("water the ferns\n\nwhy?");
  });

  test("a turn refused only after that is asked again without it", async () => {
    const now = await bench().starts();
    await now.conversation.deliver(spoken("why?"));
    await now.program.feed(STARTED);
    await now.conversation.forgetScreen();
    await now.program.feed(REFUSED, ENDED);
    await now.conversation.again();
    expect(now.texts().at(-1)).toBe("why?");
  });

  test("words the program begins a run for only after that are asked again without it", async () => {
    const now = await bench({ ...NONE, steer: true }).starts();
    await now.conversation.deliver(personSays("water the ferns"));
    await now.program.feed(STARTED);
    await now.conversation.deliver(spoken("why?"));
    await now.program.feed(ENDED);
    await now.conversation.forgetScreen();
    await now.program.feed(STARTED, REFUSED, ENDED);
    await now.conversation.again();
    expect(now.texts().at(-1)).toBe("why?");
  });

  test("words asked again, and steered into a turn the program had begun, are asked once more without it", async () => {
    const now = await bench({ ...NONE, steer: true }).starts();
    await now.conversation.deliver(spoken("why?"));
    await now.program.feed(STARTED, REFUSED, ENDED);
    await now.program.feed({ kind: "own-turn-started" });
    await now.conversation.again();
    await now.conversation.forgetScreen();
    await now.program.feed({ kind: "steered-in" }, REFUSED, ENDED);
    await now.conversation.again();
    expect(now.texts().at(-1)).toBe("why?");
  });

  test("a sight alone that a program had begun to act on goes nowhere once it waits to be asked again", async () => {
    const now = await bench({ ...NONE, compact: true }).starts();
    await now.conversation.deliver(sight);
    await now.program.feed(
      STARTED,
      {
        kind: "item-opened",
        item: itemRef("one"),
        what: { kind: "tool", tool: "shelf_peek" },
      },
      REFUSED,
      ENDED,
    );
    await now.conversation.compact();
    await now.conversation.again();
    await now.conversation.forgetScreen();
    await now.program.feed({ kind: "context-reset", summary: null });
    expect(now.texts()).toHaveLength(1);
  });

  test("what the person sent beside it stays, also when they said nothing", async () => {
    const pointed = "the button Deploy";
    const b = bench();
    const first = await b.starts();
    await first.conversation.deliver(personSays("water the ferns"));
    await first.program.feed(STARTED);
    await first.conversation.deliver({ ...spoken(""), pointed: [pointed] });
    await first.conversation.forgetScreen();
    await first.program.feed(ENDED);
    expect(first.program.given.at(-1)).toMatchObject({
      text: "",
      pointed: [pointed],
    });
  });

  test("a sight alone leaves nothing to ask again", async () => {
    const now = await bench().starts();
    await now.conversation.deliver(sight);
    await now.program.feed(STARTED, REFUSED, ENDED);
    await now.conversation.forgetScreen();
    expect(await now.conversation.again()).toBeNull();
    expect(now.texts()).toHaveLength(1);
  });
});
