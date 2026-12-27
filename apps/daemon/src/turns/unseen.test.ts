import { afterEach, describe, expect, test } from "bun:test";

import {
  ABOUT_NOTHING,
  RegionId,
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

  test("words steered into a turn and not read yet come back without it", async () => {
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
      if (ends === "exits") expect(heard).not.toContain("why?");
      else expect(heard).toContain("why?");
      expect(heard).not.toContain(SCREEN);
    }
  });

  test("a turn that is asked again is asked without it, also when that waits already or was never read", async () => {
    const asked = async () => {
      const b = bench(STEERS);
      const now = await b.starts();
      await now.conversation.deliver(spoken("why?"));
      await now.program.feed(STARTED);
      await now.conversation.deliver(spoken("and this?"));
      await now.program.feed({ kind: "steered-in" }, ENDED);
      return { b, now };
    };
    const once = await asked();
    await once.now.conversation.forgetScreen();
    await once.now.conversation.again();
    expect(once.now.texts().at(-1)).toBe("why?\n\nand this?");

    const waits = await asked();
    await waits.now.conversation.stop({ kind: "person" });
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
    await now.program.feed({ kind: "steered-in" }, ENDED);
    await now.conversation.again();
    expect(now.texts().at(-1)).toBe("water the ferns\n\nwhy?");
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
    await now.program.feed(STARTED, ENDED);
    await now.conversation.forgetScreen();
    expect((await now.conversation.again()).kind).toBe("refused");
    expect(now.texts()).toHaveLength(1);
  });
});
