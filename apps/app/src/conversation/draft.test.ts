import { describe, expect, test } from "bun:test";

import { manualClock } from "../../../../packages/world/src/fake";
import type { DraftHeld } from "../../../../packages/protocol/src/index";
import { keptDraft } from "../../test-support/drafts";
import { ANSWER_PATIENCE_MS } from "../retry";
import {
  DRAFT_SAVE_MS,
  draftKeeper,
  draftWithout,
  type Draft,
  type DraftRefused,
  type DraftReplaced,
} from "./draft";

const settle = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

const CUT: DraftRefused = { kind: "refused", by: "line", why: "no line" };

const AWAY: DraftRefused = {
  kind: "refused",
  by: "machine",
  why: "devbox is away",
};

const FULL: DraftRefused = {
  kind: "refused",
  by: "computer",
  why: "the disk is full",
};

const TOO_LONG = 100;

const STEP_MS = 1_000;

type Way = DraftRefused | "answers" | "answer lost";

const computerWith = (draft: string) => {
  const kept = keptDraft(draft);
  const computer = {
    get draft() {
      return kept.draft;
    },
    set draft(words) {
      kept.draft = words;
    },
    way: "answers" as Way,
    held: null as Promise<void> | null,
    asked: [] as string[],
  };
  const over = async (done: () => DraftHeld) => {
    const { way, held } = computer;
    if (typeof way === "object") return way;
    const now = done();
    await held;
    return way === "answers" ? ({ kind: "held", ...now } as const) : CUT;
  };
  const ports = {
    read: () => {
      computer.asked.push("read");
      return over(kept.held);
    },
    replace: (version: string, words: string) => {
      computer.asked.push(words);
      return over(() => kept.replace(version, words));
    },
    canKeep: (words: string) => words.length <= TOO_LONG,
  };
  return { computer, ports };
};

const screenOn = (
  { ports }: ReturnType<typeof computerWith>,
  clock = manualClock(0),
) => {
  const refusals: string[] = [];
  const shown: string[] = [];
  const keeper = draftKeeper(
    {
      ...ports,
      replace: (version, words) => ports.replace(version, words),
      refused: (why) => refusals.push(why),
      changed: (words) => shown.push(words),
    },
    "",
    clock,
  );
  // In steps, as an answer comes back between two timers and not after them all.
  const after = async (ms: number): Promise<void> => {
    for (let left = ms; left > 0; left -= STEP_MS) {
      clock.advance(Math.min(left, STEP_MS));
      await settle();
    }
  };
  const types = async (words: string): Promise<void> => {
    for (const letter of words) {
      keeper.edit(keeper.value() + letter);
      await after(80);
    }
  };
  return { clock, keeper, refusals, shown, after, types };
};

const opened = async (draft: string, way: Way = "answers") => {
  const on = computerWith(draft);
  on.computer.way = way;
  const screen = screenOn(on);
  screen.keeper.open();
  await settle();
  return { ...on, ...screen };
};

const goingBack = (keeper: Draft, words: string) => {
  const { promise, resolve } = Promise.withResolvers<
    DraftReplaced | "refused" | "no answer"
  >();
  const unseen = keeper.replacing(words, promise);
  return {
    unseen,
    ends: async (
      replaced: DraftReplaced | "refused" | "no answer",
    ): Promise<void> => {
      resolve(replaced);
      await settle();
    },
  };
};

describe("the draft the computer keeps", () => {
  test(`is saved ${DRAFT_SAVE_MS} ms after the last key, and not before`, async () => {
    const { computer, keeper, after } = await opened("");
    keeper.edit("h");
    await after(DRAFT_SAVE_MS - 1);
    keeper.edit("ha");
    await after(DRAFT_SAVE_MS - 1);
    expect(computer.asked).toEqual(["read"]);
    await after(1);
    expect([computer.asked, computer.draft]).toEqual([["read", "ha"], "ha"]);
  });

  test("an emptied box is saved at once, and so is one that is left", async () => {
    const { computer, keeper } = await opened("");
    keeper.edit("half");
    keeper.leave();
    await settle();
    expect(computer.draft).toBe("half");
    keeper.open();
    await settle();
    keeper.edit("");
    await settle();
    expect(computer.draft).toBe("");
  });

  test("a draft that has not changed is not saved again", async () => {
    const { computer, keeper, after } = await opened("");
    keeper.edit("half");
    await after(DRAFT_SAVE_MS);
    keeper.flush();
    await after(60_000);
    expect(computer.asked).toEqual(["read", "half"]);
  });

  test.each([
    ["sent or emptied", ""],
    ["cut back", "hel"],
    ["typed on", "hello there"],
  ])(
    "a box %s while its save is on its way is what the computer keeps in the end",
    async (_, left) => {
      const { computer, keeper, after } = await opened("");
      const answer = Promise.withResolvers<void>();
      computer.held = answer.promise;
      keeper.edit("hello");
      await after(DRAFT_SAVE_MS);
      keeper.edit(left);
      computer.held = null;
      answer.resolve();
      await after(DRAFT_SAVE_MS);
      expect([keeper.value(), computer.draft]).toEqual([left, left]);
    },
  );

  test.each([
    ["emptied", ""],
    ["cut back to what was known", "eggs"],
    ["typed on", "eggs and my secret, and more"],
  ])(
    "a box %s after a save whose answer was lost is what the computer keeps once a long outage ends",
    async (_, left) => {
      const { computer, keeper, shown, after } = await opened("eggs");
      computer.way = "answer lost";
      keeper.edit("eggs and my secret");
      await after(DRAFT_SAVE_MS);
      expect(computer.draft).toBe("eggs and my secret");
      computer.way = CUT;
      keeper.line(false);
      keeper.edit(left);
      await after(300_000);
      computer.way = "answers";
      keeper.line(true);
      await after(DRAFT_SAVE_MS);
      expect([keeper.value(), computer.draft, shown]).toEqual([
        left,
        left,
        ["eggs"],
      ]);
    },
  );
});

describe("a computer that does not answer", () => {
  test("a box emptied after one lost answer is empty on the computer too, though the line was never said to be down", async () => {
    const { computer, keeper, after } = await opened("");
    computer.way = "answer lost";
    keeper.edit("my secret");
    await after(DRAFT_SAVE_MS);
    computer.way = "answers";
    expect(computer.draft).toBe("my secret");
    keeper.edit("");
    await after(DRAFT_SAVE_MS);
    expect([keeper.value(), computer.draft]).toEqual(["", ""]);
  });

  test.each([
    ["a line that is down is waited for in silence", CUT, []],
    ["any other no is said once", FULL, ["the disk is full"]],
  ])(
    "%s, and asked again at a slowing pace until the words are there",
    async (_, no, said) => {
      const { clock, computer, keeper, refusals, after } = await opened("");
      computer.way = no;
      keeper.edit("then the honey");
      await after(DRAFT_SAVE_MS);
      const waits: number[] = [];
      for (let n = 0; n < 6; n += 1) {
        const [due] = clock.pending();
        waits.push(due!);
        await after(due!);
      }
      computer.way = "answers";
      await after(15_000);
      expect([waits, refusals, computer.draft]).toEqual([
        [1_000, 2_000, 4_000, 8_000, 15_000, 15_000],
        said,
        "then the honey",
      ]);
    },
  );

  test("an answer starts the pace again, and a no that comes back is said again", async () => {
    const { clock, computer, keeper, refusals, after } = await opened("", FULL);
    await after(40_000);
    expect(refusals).toEqual([]);
    keeper.edit("one");
    await after(DRAFT_SAVE_MS);
    expect(refusals).toEqual(["the disk is full"]);
    computer.way = "answers";
    await after(15_000);
    expect(computer.draft).toBe("one");
    computer.way = FULL;
    keeper.edit("one two");
    await after(DRAFT_SAVE_MS);
    expect([refusals.length, clock.pending()]).toEqual([2, [1_000]]);
  });

  test("a computer that holds what was named and still does not take the words is asked at a pace, never over and over", async () => {
    const { computer, ports, keeper, after } = await opened("odd");
    ports.replace = async (version, words) => {
      computer.asked.push(words);
      return { kind: "held", version, draft: "odd" };
    };
    keeper.edit("odd words");
    await after(10_000);
    expect(computer.asked.length).toBeLessThan(8);
  });

  test("typing while the line is down does not put off the try that finds it back", async () => {
    const { computer, types, after } = await opened("", CUT);
    await types("then the honey");
    await after(DRAFT_SAVE_MS);
    computer.way = "answers";
    await after(2_000);
    expect(computer.draft).toBe("then the honey");
  });

  test.each([
    ["the line was down", CUT],
    ["its machine was away", AWAY],
  ])(
    "a chat opened while %s shows the kept draft once it is back, with nothing typed",
    async (_, way) => {
      const { computer, keeper, refusals, after } = await opened("kept", way);
      await after(20_000);
      computer.way = "answers";
      await after(15_000);
      expect([keeper.value(), refusals]).toEqual(["kept", []]);
    },
  );

  test("a box emptied and left while the line is down is empty on the computer once the line is back, though nobody opens the chat", async () => {
    const { computer, keeper, after } = await opened("buy milk");
    computer.way = CUT;
    keeper.edit("");
    keeper.leave();
    await after(60_000);
    computer.way = "answers";
    await after(15_000);
    expect(computer.draft).toBe("");
  });

  test("a closed chat's words that were being joined when the line dropped get there once it is back", async () => {
    const { computer, ports, keeper, after } = await opened("");
    computer.draft = "theirs";
    const replace = ports.replace;
    ports.replace = async (version, words) =>
      words.startsWith("theirs") ? CUT : replace(version, words);
    keeper.edit("mine");
    keeper.leave();
    await after(10_000);
    ports.replace = replace;
    await after(15_000);
    expect(computer.draft).toBe("theirs\n\nmine");
  });

  test.each([
    ["with nothing to save", CUT, ""],
    ["whose computer plainly says no", FULL, "mine"],
  ])(
    "a chat left %s asks no more, and asks again when it is opened",
    async (_, way, words) => {
      const { clock, computer, keeper } = await opened("", way);
      if (words !== "") keeper.edit(words);
      keeper.leave();
      await settle();
      clock.advance(1_000);
      await settle();
      expect(clock.pending()).toEqual([]);
      computer.way = "answers";
      keeper.open();
      await settle();
      expect(computer.draft).toBe(words);
    },
  );
});

describe("a save that comes late", () => {
  test("is not taken once anything was saved after it, though the computer holds the same words again", async () => {
    const { computer, ports, keeper, after } = await opened("");
    const replace = ports.replace;
    let late: (() => void) | null = null;
    ports.replace = async (version, words) => {
      if (words !== "hello" || late !== null) return replace(version, words);
      late = () => void replace(version, words);
      return CUT;
    };
    keeper.edit("hello");
    await after(DRAFT_SAVE_MS);
    keeper.edit("");
    await after(2_000);
    late!();
    await settle();
    expect([keeper.value(), computer.draft]).toEqual(["", ""]);
  });
});

describe("a draft another screen left", () => {
  test("fills a box nobody typed in, when the chat is opened, opened again and when the line is back", async () => {
    const { computer, keeper, shown } = await opened("one");
    computer.draft = "two";
    keeper.leave();
    keeper.open();
    await settle();
    computer.draft = "three";
    keeper.line(false);
    keeper.line(true);
    await settle();
    expect([shown, keeper.value(), computer.draft]).toEqual([
      ["one", "two", "three"],
      "three",
      "three",
    ]);
  });

  test("is never saved over unread, however long the line was down or the box sat unsaved", async () => {
    const { computer, keeper, after } = await opened("", CUT);
    computer.draft = "theirs";
    const long = "mine ".repeat(TOO_LONG);
    keeper.edit(long);
    await after(3_600_000);
    computer.way = "answers";
    await after(60_000);
    expect([keeper.value(), computer.draft]).toEqual([
      `theirs\n\n${long}`,
      "theirs",
    ]);
    keeper.edit("theirs\n\nshort");
    await after(DRAFT_SAVE_MS);
    expect(computer.draft).toBe("theirs\n\nshort");
  });

  test.each([0, 1, 2, 3, 4, 8])(
    "loses no letter of a sentence when it is found after %d letters",
    async (early) => {
      const { computer, types, after } = await opened("");
      const sentence = "thanks for the soup";
      await types(sentence.slice(0, early));
      computer.draft = "call the bank tomorrow";
      await types(sentence.slice(early));
      await after(DRAFT_SAVE_MS);
      await after(DRAFT_SAVE_MS);
      expect(computer.draft).toBe(
        "call the bank tomorrow\n\nthanks for the soup",
      );
    },
  );

  test("is shown after a message that was sent before it arrived, and stays", async () => {
    const { computer, keeper, shown, after } = await opened("older", CUT);
    keeper.edit("mine");
    keeper.edit("");
    computer.way = "answers";
    await after(2_000);
    expect([shown, keeper.value(), computer.draft]).toEqual([
      ["older"],
      "older",
      "older",
    ]);
  });

  test("a person who goes back and forth between two open screens gets each word once", async () => {
    const on = computerWith("");
    const clock = manualClock(0);
    const screens = [screenOn(on, clock), screenOn(on, clock)] as const;
    screens.forEach(({ keeper }) => keeper.open());
    await settle();
    const words = ["one", "two", "three", "four", "five", "six"];
    for (const [n, word] of words.entries()) {
      const { keeper, after } = screens[(n % 2) as 0 | 1];
      keeper.edit(`${keeper.value()} ${word}`.trim());
      await after(DRAFT_SAVE_MS);
    }
    expect(on.computer.draft.split(/\s+/)).toEqual(words);
  });

  test("a new text that begins with the letter just sent keeps it, though the box looks as it was", async () => {
    const { computer, keeper, types, after } = await opened("");
    keeper.edit("t");
    await after(DRAFT_SAVE_MS);
    computer.draft = "theirs";
    const answer = Promise.withResolvers<void>();
    computer.held = answer.promise;
    keeper.edit("");
    keeper.edit("t");
    computer.held = null;
    answer.resolve();
    await settle();
    await types("he rest");
    await after(DRAFT_SAVE_MS);
    expect(computer.draft).toBe("theirs\n\nthe rest");
  });

  test("two screens that save in the same moment keep both", async () => {
    const on = computerWith("");
    const clock = manualClock(0);
    const [one, other] = [screenOn(on, clock), screenOn(on, clock)] as const;
    one.keeper.open();
    other.keeper.open();
    await settle();
    one.keeper.edit("mine");
    other.keeper.edit("theirs");
    await one.after(DRAFT_SAVE_MS);
    expect(on.computer.draft).toBe("mine\n\ntheirs");
  });
});

describe("a box that may not change now", () => {
  test("what was typed on after a chat was left with another screen's words is joined once, and words sent from it do not come back", async () => {
    for (const [left, kept] of [
      ["call the bank at nine", "buy seeds\n\ncall the bank at nine"],
      ["", "buy seeds"],
    ] as const) {
      const { computer, keeper, after } = await opened("");
      computer.draft = "buy seeds";
      keeper.edit("call the bank");
      keeper.leave();
      await settle();
      expect(computer.draft).toBe("buy seeds\n\ncall the bank");
      keeper.open();
      keeper.edit(left);
      await after(DRAFT_SAVE_MS);
      await after(DRAFT_SAVE_MS);
      expect([keeper.value(), computer.draft]).toEqual([kept, kept]);
    }
  });

  test("a chat left, opened, typed in and left again within one answer still gets its last words to the computer", async () => {
    const { computer, ports, keeper } = await opened("");
    computer.draft = "theirs";
    const replace = ports.replace;
    const joining = Promise.withResolvers<void>();
    ports.replace = async (version, words) => {
      if (words.startsWith("theirs")) await joining.promise;
      return replace(version, words);
    };
    keeper.edit("mine");
    keeper.leave();
    await settle();
    keeper.open();
    keeper.edit("mine, and more");
    keeper.leave();
    joining.resolve();
    await settle();
    expect(computer.draft).toBe("theirs\n\nmine, and more");
  });

  test("leaving while a character is being composed does not hold the box once the chat is open again", async () => {
    const { computer, keeper } = await opened("");
    keeper.composing(true);
    keeper.leave();
    computer.draft = "theirs";
    keeper.open();
    await settle();
    expect(keeper.value()).toBe("theirs");
  });

  test("a draft found while the computer goes back waits, and its own words then stand in the box", async () => {
    const { computer, keeper, shown, after } = await opened("");
    const answer = Promise.withResolvers<void>();
    computer.draft = "theirs";
    computer.held = answer.promise;
    keeper.look();
    keeper.edit("the message");
    const back = goingBack(keeper, "the message");
    computer.held = null;
    answer.resolve();
    await settle();
    expect(shown).toEqual([]);
    computer.draft = "the message, as it was sent";
    keeper.edit("the message, as it was sent");
    await back.ends({
      words: "the message, as it was sent",
      replaced: "theirs",
    });
    await after(DRAFT_SAVE_MS);
    expect([await back.unseen, shown, computer.draft]).toEqual([
      "theirs",
      [],
      "the message, as it was sent",
    ]);
  });

  test("words the computer names once it went back are this page's own, though it had not asked for just those", async () => {
    const { computer, keeper, shown, after } = await opened("");
    keeper.edit("shortened");
    const back = goingBack(keeper, "shortened");
    computer.draft = "the whole message";
    keeper.edit("");
    await back.ends({ words: "the whole message", replaced: "" });
    await after(DRAFT_SAVE_MS);
    expect([shown, computer.draft]).toEqual([[], ""]);
  });

  test("a going back answered after saving went on still hands over the draft it replaced", async () => {
    const { keeper, after } = await opened("");
    const back = goingBack(keeper, "the message");
    await after(ANSWER_PATIENCE_MS + 10_000);
    await back.ends({ words: "the message", replaced: "theirs" });
    expect(await back.unseen).toBe("theirs");
  });

  test("words sent from a chat do not come back though the answer to its closed save was lost", async () => {
    const { computer, ports, keeper, after } = await opened("");
    computer.draft = "buy seeds";
    const replace = ports.replace;
    ports.replace = async (version, words) => {
      const answer = await replace(version, words);
      return words.startsWith("buy seeds") ? CUT : answer;
    };
    keeper.edit("call the bank");
    keeper.leave();
    await settle();
    expect(computer.draft).toBe("buy seeds\n\ncall the bank");
    ports.replace = replace;
    keeper.open();
    keeper.edit("");
    await after(2_000);
    expect([keeper.value(), computer.draft]).toEqual([
      "buy seeds",
      "buy seeds",
    ]);
  });

  test("a going back that is never answered does not hold up saving for ever", async () => {
    const { computer, keeper, after } = await opened("");
    keeper.edit("the message");
    goingBack(keeper, "the message");
    keeper.edit("the message, and more");
    await after(ANSWER_PATIENCE_MS);
    await after(DRAFT_SAVE_MS);
    expect(computer.draft).toBe("the message, and more");
  });

  test("a chat nobody has open keeps its box, and its words still reach the computer beside the ones found there", async () => {
    const { computer, keeper, shown } = await opened("");
    computer.draft = "theirs";
    keeper.edit("mine");
    keeper.leave();
    await settle();
    expect([shown, keeper.value(), computer.draft]).toEqual([
      [],
      "mine",
      "theirs\n\nmine",
    ]);
    keeper.open();
    await settle();
    expect([keeper.value(), computer.draft]).toEqual([
      "theirs\n\nmine",
      "theirs\n\nmine",
    ]);
  });

  test("a chat opened again while its words are still on their way goes on saving", async () => {
    const { computer, ports, keeper, after } = await opened("");
    computer.draft = "theirs";
    const replace = ports.replace;
    const joining = Promise.withResolvers<void>();
    ports.replace = async (version, words) => {
      if (words.startsWith("theirs")) await joining.promise;
      return replace(version, words);
    };
    keeper.edit("mine");
    keeper.leave();
    await settle();
    keeper.open();
    keeper.edit("mine, and more");
    joining.resolve();
    await after(DRAFT_SAVE_MS);
    await after(DRAFT_SAVE_MS);
    const all = "theirs\n\nmine, and more";
    expect([keeper.value(), computer.draft]).toEqual([all, all]);
  });

  test("a closed chat's words get in though another screen saves in between", async () => {
    const { computer, ports, keeper } = await opened("");
    computer.draft = "one";
    const replace = ports.replace;
    keeper.edit("mine");
    let left = 2;
    ports.replace = (version, words) => {
      if (left > 0) computer.draft = `${computer.draft} more`;
      left -= 1;
      return replace(version, words);
    };
    keeper.leave();
    await settle();
    expect(computer.draft).toBe("one more more\n\nmine");
  });

  test("a message sent in the middle of composing ends it, though the keyboard never says so", async () => {
    const { computer, keeper, after } = await opened("");
    keeper.composing(true);
    keeper.edit("日本");
    keeper.edit("");
    computer.draft = "theirs";
    keeper.look();
    await after(DRAFT_SAVE_MS);
    expect(keeper.value()).toBe("theirs");
  });

  test("while someone composes a character the box waits, and the words found come once it is done", async () => {
    const { computer, keeper, shown, after } = await opened("");
    computer.draft = "theirs";
    keeper.composing(true);
    keeper.edit("にほ");
    await after(5_000);
    expect([shown, computer.draft]).toEqual([[], "theirs"]);
    keeper.composing(false);
    keeper.edit("日本");
    await after(DRAFT_SAVE_MS);
    await after(DRAFT_SAVE_MS);
    expect([keeper.value(), computer.draft]).toEqual([
      "theirs\n\n日本",
      "theirs\n\n日本",
    ]);
  });

  test.each([
    ["came", { words: "the message", replaced: "half a thought" }],
    ["was lost", "no answer"],
  ] as const)(
    "words the computer put in the draft's place itself are not another screen's, when its answer %s",
    async (_, told) => {
      const { computer, keeper, shown, after } = await opened("half a thought");
      keeper.edit("the message");
      const back = goingBack(keeper, "the message");
      await after(5_000);
      expect(computer.asked).toEqual(["read"]);
      computer.draft = "the message";
      keeper.edit("half a thought");
      await back.ends(told);
      await after(DRAFT_SAVE_MS);
      expect([
        shown,
        keeper.value(),
        computer.draft,
        await back.unseen,
      ]).toEqual([
        ["half a thought"],
        "half a thought",
        "half a thought",
        null,
      ]);
    },
  );

  test.each([
    ["never seen here", "written on the phone", "written on the phone"],
    ["the one last seen", "half a thought", null],
    ["blank", " ", null],
  ])(
    "a replaced draft that was %s is told as %j: %j",
    async (_, replaced, unseen) => {
      const { keeper } = await opened("half a thought");
      const back = goingBack(keeper, "the message");
      await back.ends({ words: "the message", replaced });
      expect(await back.unseen).toBe(unseen);
    },
  );

  test("an answer asked for before the computer went back does not make its words another screen's", async () => {
    const on = computerWith("half a thought");
    const { keeper, shown, after } = screenOn(on);
    keeper.open();
    await settle();
    const answer = Promise.withResolvers<void>();
    on.computer.held = answer.promise;
    keeper.look();
    keeper.edit("the message");
    const back = goingBack(keeper, "the message");
    on.computer.held = null;
    on.computer.draft = "the message";
    await back.ends("no answer");
    keeper.edit("");
    answer.resolve();
    await settle();
    await after(DRAFT_SAVE_MS);
    keeper.edit("a new thought");
    await after(DRAFT_SAVE_MS);
    expect([shown, on.computer.draft]).toEqual([
      ["half a thought"],
      "a new thought",
    ]);
  });

  test("a plain no to going back leaves its message another screen's to write", async () => {
    const { computer, keeper, after } = await opened("half a thought");
    keeper.edit("the message");
    const back = goingBack(keeper, "the message");
    keeper.edit("half a thought");
    computer.draft = "the message";
    await back.ends("refused");
    await after(DRAFT_SAVE_MS);
    const both = "the message\n\nhalf a thought";
    expect([keeper.value(), computer.draft]).toEqual([both, both]);
  });

  test("going back twice to one message, a late answer to what was asked before the second does not make its words another screen's", async () => {
    const { computer, keeper, shown, after } = await opened("");
    computer.way = CUT;
    await goingBack(keeper, "the message").ends("no answer");
    computer.way = "answers";
    const answer = Promise.withResolvers<void>();
    computer.held = answer.promise;
    keeper.look();
    const again = goingBack(keeper, "the message");
    computer.held = null;
    computer.draft = "the message";
    await again.ends("no answer");
    keeper.edit("a new thought");
    answer.resolve();
    await settle();
    await after(DRAFT_SAVE_MS);
    expect([shown, computer.draft]).toEqual([[], "a new thought"]);
  });

  test("a chat left and opened while the computer goes back waits for it", async () => {
    const { computer, keeper, after } = await opened("");
    keeper.edit("the message");
    const back = goingBack(keeper, "the message");
    keeper.leave();
    keeper.open();
    keeper.edit("the message, but runny");
    await after(5_000);
    computer.draft = "the message";
    await back.ends({ words: "the message", replaced: "" });
    await after(DRAFT_SAVE_MS);
    expect([keeper.value(), computer.draft]).toEqual([
      "the message, but runny",
      "the message, but runny",
    ]);
  });
});

describe("two texts in one box", () => {
  test.each([
    ["older", "mine", "", "older\n\nmine"],
    ["then the honey", "honey", "", "then the honey\n\nhoney"],
    ["honey", "then the honey", "", "then the honey"],
    ["older", "  ", "", "older"],
    ["  ", "mine", "", "mine"],
    ["a", "banana", "", "a\n\nbanana"],
    ["é", "café", "", "é\n\ncafé"],
    ["e", "e\u0301clair", "", "e\n\ne\u0301clair"],
    ["theirs\n\nmine", "mine", "", "theirs\n\nmine"],
    ["milk eggs", "milk bread", "milk", "milk eggs\n\nbread"],
    ["the1 and more", "the1", "the1", "the1 and more\n\nthe1"],
    ["Can you water the tomatoes", "", "Can you", "Can you water the tomatoes"],
    ["the soup", "t", "t", "the soup\n\nt"],
    ["milk eggs\n\nbread", "milk bread", "milk", "milk eggs\n\nbread"],
    ["banana bread", "apple pie", "a", "banana bread\n\napple pie"],
    [
      "water the tomatoes",
      "the roses need pruning",
      "the",
      "water the tomatoes\n\nthe roses need pruning",
    ],
    [
      "now the tomatoes",
      "the roses need pruning",
      "the",
      "now the tomatoes\n\nthe roses need pruning",
    ],
    [
      "Dear Ana, it is ready",
      "Dear Anton, it is ready",
      "Dear An",
      "Dear Ana, it is ready\n\nDear Anton, it is ready",
    ],
  ])(
    "found %j, typed %j, both from %j: %j",
    async (found, box, before, together) => {
      const { computer, keeper, after } = await opened(before);
      computer.draft = found;
      keeper.edit(box);
      keeper.look();
      await after(DRAFT_SAVE_MS);
      expect([keeper.value(), computer.draft]).toEqual([together, together]);
    },
  );

  test("words that have gone leave the box, and a draft that arrived before them stays", () => {
    expect([
      draftWithout("per plan", "per plan"),
      draftWithout("older\n\nper plan", "per plan"),
      draftWithout("per plan, or not", "per plan"),
    ]).toEqual(["", "older", "per plan, or not"]);
  });
});
