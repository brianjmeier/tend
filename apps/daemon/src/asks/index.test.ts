import { afterEach, describe, expect, test } from "bun:test";

import {
  choiceKey,
  answersOf,
  ARGUMENT_WITHOUT_PAGE,
  LOOK_NEVER_OPENS,
  NO_ASK_KEYED,
  NO_QUESTIONS,
  questionsOf,
  PERSON,
  SAVE_REVIEW,
  TEND_HAND,
  CallId,
  pickedReply,
  RegionId,
  RoleId,
  SettingId,
  TendyId,
  ToolkitId,
  type Answer,
  type AnswerPick,
  type CallOption,
  type Answering,
  type Call,
  type Hand,
  type Json,
  type KeptReply,
  type MailAbout,
  type Question,
  type Raising,
  type Revision,
  type Showing,
  type SignInStatus,
  type Wait,
  statedQuestion,
} from "../../../../packages/protocol/src/index";
import { storedOn } from "../stored/index";
import { answerRefusal } from "../../../../packages/programs/src/asking";
import {
  askedId,
  type AskAnswer,
  type Asked,
  type AskTaken,
  type TakenBack,
  type TendyTurnEvent,
} from "../../../../packages/programs/src/index";
import { done, refusal, refused } from "../../../../packages/tend/src/answers";
import type { OfferedCall } from "../../../../packages/tend/src/offer";
import type { RosterEntry } from "../../../../packages/tend/src/ports";
import {
  ANSWER_UNDER_WAY,
  type Trouble,
} from "../../../../packages/tend/src/trouble";
import {
  askedSignIns,
  expiredWords,
  SAYS_YES,
  SIGN_IN_ANSWER_WITHIN_MS,
  SIGN_IN_MOVED_ON,
  type AskedSignIns,
  type Handed as HandedOver,
  type Signer,
  type Step,
  type Stepped,
} from "../secrets/sign-in";
import { createDaemonRuntime } from "../scope/daemon-runtime";
import { LOOK_SHOWN_BY_ITS_TENDY } from "../../../../packages/tend/src/tend";
import {
  fakeLookup,
  fakeRoster,
  type FakeRoster,
} from "../../../../packages/tend/src/testing/fakes";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import {
  parseMachineId,
  stampOf,
  type MachineId,
} from "../../../../packages/world/src/index";
import {
  openWriter,
  parsePartKey,
  type PartKey,
  type Writer,
} from "../state/index";
import { writtenTo } from "../tendies/wrote";
import {
  ASKS_KEPT,
  unwrittenAnswer,
  type AnswerRead,
  LOOK_UNANSWERED,
  SHOWN_CHANGED,
  openAsks,
  openQuestionsIn,
  PAST_DEADLINE,
  SAID_INSTEAD,
  SIGN_IN_STARTED_AGAIN,
  type SignInTold,
  STARTED_AGAIN,
  TAKEN_BACK,
  takenOf,
  UNREAD_CLEARED,
  type Asks,
  type AsksOptions,
  type InName,
} from "./index";

const MAC = parseMachineId("mac") as MachineId;
const BUILDER = RoleId.spelled("builder");
const STATE = "/tend/state";
const reported: string[] = [];
const lives: AbortController[] = [];

afterEach(() => {
  lives.splice(0).forEach((life) => life.abort());
  expect(reported.splice(0)).toEqual([]);
});

const HOME_ID = TendyId.spelled("t-sorrel");

const entry = (id: string, name: string): RosterEntry => ({
  id: TendyId.spelled(id),
  name,
  role: BUILDER,
  parent: HOME_ID,
  machine: MAC,
  worktree: null,
  state: { kind: "idle" },
  helping: null,
  reach: "all",
  kept: { kind: "none" },
  turns: 0,
  result: null,
  runsOn: null,
  snooze: { kind: "awake" },
  owing: "nothing",
  generation: 0,
  stall: null,
});

const FERN = entry("t-fern", "quiet fern");
const MOSS = entry("t-moss", "soft moss");

const handOf = (tendy: RosterEntry): Hand => ({
  kind: "tendy",
  tendy: tendy.id,
});

type Sent = {
  readonly from: Hand;
  readonly to: TendyId;
  readonly body: string;
  readonly key: string;
};

type Mailer = { readonly sent: Sent[]; send: AsksOptions["mail"] };

const recording = (): Mailer => {
  const sent: Sent[] = [];
  return {
    sent,
    send: async (from, to, body, key) => {
      sent.push({ from, to, body, key });
      return done("mailed", to);
    },
  };
};

const failing: AsksOptions["mail"] = async () => {
  throw new Error("the mail owner fell over");
};

type Handed = {
  readonly tendy: TendyId;
  readonly asked: string;
  readonly answer: AskAnswer;
};

type Programs = {
  readonly handed: Handed[];
  readonly takes: AskTaken[];
  answer: AsksOptions["program"];
  feed(tendy: RosterEntry, event: TendyTurnEvent["event"]): void;
  asks(life: AbortSignal): AsyncIterable<TendyTurnEvent>;
};

const programs = (): Programs => {
  const handed: Handed[] = [];
  const takes: AskTaken[] = [];
  const queue: TendyTurnEvent[] = [];
  const wakes: (() => void)[] = [];
  const held = new Map<string, Asked>();
  return {
    handed,
    takes,
    answer: async (tendy, asked, answer) => {
      handed.push({ tendy, asked, answer });
      const open = held.get(asked);
      const wrong = open === undefined ? null : answerRefusal(open, answer);
      return (
        takes.shift() ??
        (wrong === null ? { kind: "taken" } : { kind: "refused", why: wrong })
      );
    },
    feed: (tendy, event) => {
      if (event.kind === "asked") held.set(event.asked.id, event.asked);
      queue.push({ tendy: tendy.id, event });
      wakes.splice(0).forEach((wake) => wake());
    },
    asks: (life) =>
      (async function* () {
        life.addEventListener(
          "abort",
          () => wakes.splice(0).forEach((wake) => wake()),
          { once: true },
        );
        while (!life.aborted) {
          const next = queue.shift();
          if (next === undefined)
            await new Promise<void>((resolve) => {
              wakes.push(resolve);
            });
          else yield next;
        }
      })(),
  };
};

type Bench = {
  readonly held: {
    readonly tendy: TendyId;
    readonly garden: TendyId;
    readonly id: SettingId;
    readonly words: string;
  }[];
  readonly fake: FakeWorld;
  readonly programs: Programs;
  readonly roster: FakeRoster;
  readonly writer: Writer;
  readonly asks: Asks;
  readonly touches: () => number;
  readonly kept: {
    readonly tendy: TendyId;
    readonly picks: readonly AnswerPick[];
  }[];
  readonly resumed: TendyId[];
  readonly late: readonly CallId[];
  readonly picked: {
    readonly tendy: TendyId;
    readonly toolkit: ToolkitId;
    readonly call: OfferedCall;
    readonly words: string;
  }[];
  readonly gone: { readonly toolkit: ToolkitId; readonly call: OfferedCall }[];
  readonly runs: (() => Promise<Answer>)[];
  readonly informed: { readonly garden: TendyId; readonly words: string }[];
  readonly typedCodes: { readonly key: string; readonly code: string }[];
  readonly tellings: SignInTold[];
  readonly signInsEnded: readonly string[];
};

const SIGNED_IN_HERE = "gcloud is signed in on this machine.";

const UNHELD: InName = {
  answering: async () => takenOf(null),
  clearing: () => {},
  ended: () => {},
};

const opened = async (
  fake: FakeWorld,
  roster: FakeRoster,
  mail: AsksOptions["mail"],
  heard: Programs = programs(),
  wakes: AsksOptions["wakes"] = () => null,
  signIns: Pick<AsksOptions, "signIn" | "signInEnded"> | null = null,
): Promise<Bench> => {
  const life = new AbortController();
  lives.push(life);
  const writing = await openWriter(fake.world, STATE, "the asks test");
  if (writing.kind !== "opened") throw new Error(JSON.stringify(writing));
  let touched = 0;
  const kept: Bench["kept"] = [];
  const resumed: TendyId[] = [];
  const held: Bench["held"] = [];
  const picked: Bench["picked"] = [];
  const gone: Bench["gone"] = [];
  const runs: (() => Promise<Answer>)[] = [];
  const informed: Bench["informed"] = [];
  const typedCodes: Bench["typedCodes"] = [];
  const signInsEnded: string[] = [];
  const tellings: SignInTold[] = [];
  const late: CallId[] = [];
  const made = await openAsks({
    machine: MAC,
    world: fake.world,
    writer: writing.writer,
    lookup: fakeLookup(roster),
    mail,
    fyi: async (garden, words) => {
      informed.push({ garden, words });
      return done("fyi", garden);
    },
    hold: (tendy, garden, id, words) => {
      held.push({ tendy, garden, id, words });
      return `secret-${held.length}`;
    },
    signIn: async ({ key }, code) => {
      typedCodes.push({ key, code });
      return tellings.shift() ?? { kind: "told", words: SIGNED_IN_HERE };
    },
    signInEnded: async (key) => {
      signInsEnded.push(key);
    },
    ...signIns,
    picked: async (tendy, picks) => {
      kept.push({ tendy, picks });
    },
    resume: async (tendy) => {
      resumed.push(tendy);
      return done("resumed", tendy);
    },
    holdsPage: (tendy, region) => tendy === FERN.id && region === "notes",
    pageWords: () => null,
    program: heard.answer,
    programAsks: heard.asks(life.signal),
    touched: () => {
      touched += 1;
    },
    wakes,
    pick: async (tendy, toolkit, call, words) => {
      picked.push({ tendy, toolkit, call, words });
      return (runs.shift() ?? (async () => done("ran", call.tool)))();
    },
    hasLeft: (tendy) => fakeLookup(roster).ended(tendy),
    gone: async (toolkit, call) => {
      gone.push({ toolkit, call });
      return done("told", call.tool);
    },
    inName: { proposal: UNHELD, safety: UNHELD, reminder: UNHELD },
    overdue: (ask) => {
      late.push(ask.id);
    },
    report: (what) => {
      reported.push(what);
    },
    life: life.signal,
  });
  return {
    fake,
    programs: heard,
    roster,
    writer: writing.writer,
    asks: made,
    touches: () => touched,
    kept,
    resumed,
    held,
    picked,
    gone,
    runs,
    informed,
    typedCodes,
    tellings,
    signInsEnded,
    late,
  };
};

const bench = async (mail: AsksOptions["mail"]): Promise<Bench> =>
  opened(fakeWorld(FAKE_START), fakeRoster([FERN, MOSS]), mail);

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 20; tick += 1)
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
};

let keys = 0;

const REFUNDS: readonly Question[] = [
  {
    question: "Ship the refunds page nightly?",
    options: [
      {
        label: "Nightly",
        consequence: "it runs at midnight",
        lean: true,
        whole: null,
      },
      {
        label: "Hourly",
        consequence: "it runs every hour",
        lean: false,
        whole: null,
      },
    ],
    several: false,
    ownWords: "none",
    settings: null,
  },
];

type Raised = Call &
  Omit<Raising, "questions"> & {
    readonly questions: readonly Question[];
    readonly holdsUp: string;
  };

const askOf = (from: RosterEntry, wait: Wait): Raised => ({
  id: CallId.spelled("ask-named-by-the-tool"),
  from: from.id,
  askedBy: "tendy",
  key: `refunds-${(keys += 1)}`,
  holdsUp: "the refunds page",
  argument: { kind: "none" },
  answerBy: new Date(FAKE_START + 24 * 60 * 60_000).toISOString(),
  version: 1,
  changes: [],
  context: "choosing when refunds go out",
  questions: REFUNDS,
  wait,
  wants: {
    kind: "answer",
    questions: REFUNDS,
    wait,
    holdsUp: "the refunds page",
    overdue: false,
    argument: { kind: "none" },
    answerBy: new Date(FAKE_START + 24 * 60 * 60_000).toISOString(),
  },
  raisedAt: "2020-01-01T00:00:00.000Z",
});

const keptOf = (
  { questions, wait, holdsUp, answerBy, argument, ...asked }: Raised,
  kept: Partial<Call>,
): Call => ({
  ...asked,
  wants: {
    kind: "answer",
    questions: questions.map(statedQuestion),
    wait,
    holdsUp,
    answerBy,
    overdue: false,
    argument,
  },
  ...kept,
});

const overdueOf = (one: Call): boolean | null =>
  answersOf(one.wants)?.overdue ?? null;

const BLOCKS: Wait = { kind: "blocks" };

describe("a question map shared by Tendies", () => {
  const map = { name: "Refunds", garden: HOME_ID, after: null };
  const together = async () => {
    const mail = recording();
    const b = await bench(mail.send);
    const fern = { ...askOf(FERN, BLOCKS), map };
    const first = idOf(await b.asks.raise(handOf(FERN), fern));
    const after = { ask: first, version: 1, question: 1, option: "Nightly" };
    const moss = { ...askOf(MOSS, BLOCKS), map: { ...map, after } };
    const second = idOf(await b.asks.raise(handOf(MOSS), moss));
    const submit = {
      ask: first,
      version: 1,
      together: [
        { ask: first, version: 1 },
        { ask: second, version: 1 },
      ],
      replies: [
        pickedReply("Nightly", "for Fern"),
        pickedReply("Hourly", "for Moss"),
      ],
    };
    return { b, mail, first, second, submit, moss, fern };
  };

  test("revising a later map member invalidates the root draft", async () => {
    const { b, first, submit, moss } = await together();
    const key = choiceKey(first);
    const value = {
      revision: JSON.stringify(submit.together),
      picks: [[0], [1]],
    };
    const store = storedOn(b.writer, b.fake.clock, (doc) => [
      openQuestionsIn(doc),
    ]);
    expect((await store.write(key, value)).kind).toBe("done");
    const changed = b.asks.revise(handOf(MOSS), {
      ...moss,
      change: "Changed scheduling options",
      questions: [
        { ...moss.questions[0]!, question: "When should we open this time?" },
      ],
    });
    await Promise.resolve();
    const late = store.write(key, value);
    expect((await changed).kind).not.toBe("refused");
    expect((await late).kind).toBe("refused");
    await settle();
    expect((await store.write(key, value)).kind).toBe("refused");
    expect(store.read(key)).toEqual({ kind: "read", answer: { value: null } });
  });

  test("removing a later member invalidates the root draft", async () => {
    const { b, first, second, submit } = await together();
    const key = choiceKey(first);
    const value = {
      revision: JSON.stringify(submit.together),
      picks: [[0], [1]],
    };
    const store = storedOn(b.writer, b.fake.clock, (doc) => [
      openQuestionsIn(doc),
    ]);
    expect((await store.write(key, value)).kind).toBe("done");
    await b.asks.withdraw(handOf(MOSS), second, "Removed");
    await settle();
    expect((await store.write(key, value)).kind).toBe("refused");
    expect(b.asks.open().length).toBe(1);
    expect(store.read(key)).toEqual({ kind: "read", answer: { value: null } });
  });

  test("a transfer does not leave the earlier holder with a stale draft", async () => {
    const { b, first, submit } = await together();
    const key = choiceKey(first);
    const value = {
      revision: JSON.stringify(submit.together),
      picks: [[0], [1]],
    };
    const store = storedOn(b.writer, b.fake.clock, (doc) => [
      openQuestionsIn(doc),
    ]);
    expect((await store.write(key, value)).kind).toBe("done");
    await b.writer.commit(
      () => new Map(b.asks.keysOf(FERN.id).map((key) => [key, null])),
    );
    b.asks.gave(FERN.id);
    await settle();
    expect(partOf(b.writer, first)).toBeNull();
    expect(store.read(key)).toEqual({ kind: "read", answer: { value: null } });
  });

  test("a screen that missed a pick cannot roll the map back on its next edit", async () => {
    const { b, first, submit } = await together();
    const store = storedOn(b.writer, b.fake.clock, (doc) => [
      openQuestionsIn(doc),
    ]);
    const key = choiceKey(first);
    const revision = JSON.stringify(submit.together);
    const initial = { revision, picks: [[0], []] };
    expect((await store.write(key, initial)).kind).toBe("done");
    const changed = { revision, picks: [[1], []] };
    const [desktop, phone] = await Promise.all([
      store.write(key, { ...changed, previous: initial.picks }),
      store.write(key, {
        revision,
        picks: [[0], [1]],
        previous: initial.picks,
      }),
    ]);
    expect([desktop.kind, phone.kind]).toEqual(["done", "refused"]);
    expect(store.read(key)).toEqual({
      kind: "read",
      answer: { value: changed },
    });
    expect((await store.write(key, initial)).kind).toBe("refused");
    expect(b.asks.answered()).toEqual([]);
  });

  test("a second confirmation of the same choices succeeds even if the screen missed the first", async () => {
    const { b, first, submit } = await together();
    const store = storedOn(b.writer, b.fake.clock, (doc) => [
      openQuestionsIn(doc),
    ]);
    const key = choiceKey(first);
    const value = {
      revision: JSON.stringify(submit.together),
      picks: [[0], []],
    };
    expect((await store.write(key, value)).kind).toBe("done");
    expect((await store.write(key, value)).kind).toBe("done");
    expect((await store.write(key, null)).kind).toBe("refused");
    expect(store.read(key)).toEqual({ kind: "read", answer: { value } });
    expect(b.asks.answered()).toEqual([]);
  });
  test("a board pick survives a restart without answering and is removed when the map closes", async () => {
    const { b, first, submit, mail } = await together();
    const key = choiceKey(first);
    const value = {
      revision: JSON.stringify(submit.together),
      picks: [[0], []],
    };
    const storage = storedOn(b.writer, b.fake.clock, (doc) => [
      openQuestionsIn(doc),
    ]);
    expect((await storage.write(key, value)).kind).toBe("done");
    expect(b.asks.answered()).toEqual([]);
    expect(mail.sent).toEqual([]);
    await b.asks.stop();
    await b.writer.close();
    const again = await opened(b.fake, b.roster, mail.send);
    const saved = storedOn(again.writer, again.fake.clock, (doc) => [
      openQuestionsIn(doc),
    ]);
    expect(saved.read(key)).toEqual({ kind: "read", answer: { value } });
    expect(again.asks.open()).toHaveLength(2);
    expect((await again.asks.answer(submit, "here")).kind).toBe("answered");
    expect(saved.read(key)).toEqual({ kind: "read", answer: { value: null } });
    expect((await saved.write(key, value)).kind).toBe("refused");
  });

  test("a board pick must match the live questions and cannot store a note or an invented option", async () => {
    const { b, first, submit } = await together();
    const saved = storedOn(b.writer, b.fake.clock, (doc) => [
      openQuestionsIn(doc),
    ]);
    const key = choiceKey(first);
    const good = {
      revision: JSON.stringify(submit.together),
      picks: [[0], []],
    };
    for (const bad of [
      { ...good, picks: [[500], []] },
      { ...good, picks: [[0, 0], []] },
      { ...good, picks: [[0]] },
      { ...good, revision: 1 },
      { ...good, words: "private" },
    ]) {
      expect((await saved.write(key, bad)).kind).toBe("refused");
    }
    expect(saved.read(key)).toEqual({ kind: "read", answer: { value: null } });
  });

  test("every answer in a shared submission survives a mail outage and restart, even beyond the visible history limit", async () => {
    const fake = fakeWorld(FAKE_START);
    const roster = fakeRoster([FERN, MOSS]);
    const first = await opened(fake, roster, failing);
    const together: { ask: CallId; version: number }[] = [];
    for (let i = 0; i <= ASKS_KEPT; ++i) {
      const owner = i % 2 === 0 ? FERN : MOSS;
      const ask = idOf(
        await first.asks.raise(handOf(owner), { ...askOf(owner, BLOCKS), map }),
      );
      together.push({ ask, version: 1 });
    }
    together.sort((a, b) => (a.ask < b.ask ? -1 : 1));
    const result = await first.asks.answer(
      {
        ...together[0]!,
        together,
        replies: together.map(() => pickedReply("Nightly", "")),
      },
      "here",
    );
    await settle();
    expect(reported.splice(0)).toHaveLength(ASKS_KEPT + 1);
    expect(result.kind).toBe("answered");
    await first.asks.stop();
    await first.writer.close();
    const mail = recording();
    const second = await opened(fake, roster, mail.send);
    await second.asks.resume();
    await settle();
    expect(new Set(mail.sent.map((one) => one.key)).size).toBe(ASKS_KEPT + 1);
  });

  test("a shared answer only records a fresh write against the author receiving the person's words, after acceptance", async () => {
    const { b, submit, first, second } = await together();
    const deps = { asks: () => b.asks.open(), root: () => null };
    expect(writtenTo("asks.answer", submit, deps)).toBeNull();
    expect(
      writtenTo("asks.answer", { ...submit, together: undefined }, deps),
    ).toBeNull();
    const wrote: TendyId[] = [];
    const note = async (id: TendyId) => {
      wrote.push(id);
    };
    const root = pickedReply("Nightly", "");
    const other = pickedReply("Hourly", "Only for Moss");
    await b.asks.answer(
      { ...submit, replies: [root, pickedReply("Never", "wrong")] },
      "here",
      note,
    );
    await b.asks.answer(
      {
        ...submit,
        together: [
          { ask: first, version: 1 },
          { ask: second, version: 2 },
        ],
      },
      "here",
      note,
    );
    expect(wrote).toEqual([]);
    await b.asks.answer({ ...submit, replies: [root, other] }, "here", note);
    expect(wrote).toEqual([MOSS.id]);
    const again = await together();
    await again.b.asks.answer(
      { ...again.submit, ask: again.second },
      "here",
      note,
    );
    expect(wrote).toEqual([MOSS.id, FERN.id, MOSS.id]);
  });

  test("a shared answer is never forwarded via answeredFrom to a Tendy outside the map", async () => {
    const { b, first, submit } = await together();
    const child = { ...entry("t-leaf", "leaf"), parent: FERN.id };
    b.roster.put(child);
    expect((await b.asks.answer(submit, "here")).kind).toBe("answered");
    expect(kindOf(await b.asks.answeredFrom(first, child.id))).toBe("denied");
    expect(b.informed).toEqual([]);
  });

  test("a roster change to another machine invalidates old submissions even before transfer", async () => {
    const { b, mail, submit } = await together();
    b.roster.put({
      ...MOSS,
      machine: parseMachineId("elsewhere") as MachineId,
    });
    await settle();
    const answered = await b.asks.answer(submit, "here");
    expect(answered.kind).toBe("refused");
    expect(
      mail.sent.filter((one) => one.key.startsWith("ask-answer-")),
    ).toHaveLength(0);
  });
  test("a stale caller that now runs on another machine cannot attach to this machine's map", async () => {
    const { b, first } = await together();
    const other = {
      ...entry("t-other", "other"),
      machine: parseMachineId("elsewhere") as MachineId,
    };
    b.roster.put(other);
    const after = { ask: first, version: 1, question: 1, option: "Nightly" };
    const result = await b.asks.raise(handOf(other), {
      ...askOf(other, BLOCKS),
      map: { ...map, after },
    });
    expect(result.kind).toBe("refused");
  });

  test("moving a contributor to another garden closes its branch and leaves the original map answerable", async () => {
    const { b, mail, first, second, submit } = await together();
    b.roster.put({ ...MOSS, parent: FERN.id });
    await settle();
    expect(b.asks.open().map((one) => one.id)).toEqual([first]);
    expect(b.asks.waiting(MOSS.id)).toBeNull();
    expect(mail.sent.map((one) => one.to)).toEqual([MOSS.id]);
    expect((await b.asks.answer(submit, "here")).kind).toBe("refused");
    const answer = await b.asks.answer(
      {
        ask: first,
        version: 1,
        together: [{ ask: first, version: 1 }],
        replies: [submit.replies[0]!],
      },
      "here",
    );
    expect(answer.kind).toBe("answered");
    expect(b.asks.answered().some((one) => one.ask.id === second)).toBe(false);
  });

  test("a branch left behind by a transfer gets a notice and releases its wait", async () => {
    const { b, mail, first, second } = await together();
    const other = idOf(
      await b.asks.raise(handOf(MOSS), { ...askOf(MOSS, BLOCKS), map }),
    );
    await b.writer.commit(
      () => new Map(b.asks.keysOf(FERN.id).map((key) => [key, null])),
    );
    b.asks.gave(FERN.id);
    await settle();
    expect(partOf(b.writer, first)).toBeNull();
    expect(b.asks.open().map((one) => one.id)).toEqual([other]);
    expect(b.asks.waiting(MOSS.id)?.ask).toBe(other);
    expect(mail.sent.map((one) => [one.to, one.key])).toEqual([
      [MOSS.id, `ask-closed-${second}`],
    ]);
  });

  test("a move committed just before a restart leaves no stale shared question or blocked descendant", async () => {
    const { b, mail } = await together();
    const old = await raised(b, MOSS, BLOCKS);
    await b.asks.stop();
    await b.writer.close();
    const roster = fakeRoster([
      { ...FERN, parent: TendyId.spelled("t-acorn") },
      MOSS,
    ]);
    const reopened = await opened(b.fake, roster, mail.send);
    expect(mail.sent).toHaveLength(0);
    await reopened.asks.resume();
    await settle();
    expect(reopened.asks.open().map((one) => one.id)).toEqual([old]);
    expect(reopened.asks.waiting(FERN.id)).toBeNull();
    expect(reopened.asks.waiting(MOSS.id)?.ask).toBe(old);
    expect(mail.sent.map((one) => one.to).sort()).toEqual(
      [FERN.id, MOSS.id].sort(),
    );
  });

  test("a snoozed contributor pauses a shared submission without losing its place, then the same map works after wake", async () => {
    const { b, mail, first, second, submit } = await together();
    b.roster.put({
      ...MOSS,
      parent: TendyId.spelled("t-yard"),
      snooze: {
        kind: "snoozed",
        with: MOSS.id,
        grewIn: HOME_ID,
        until: "2030-01-05T10:00:00.000Z",
      },
    });
    await settle();
    expect((await b.asks.answer(submit, "here")).kind).toBe("refused");
    expect(b.asks.open().map((one) => one.id)).toEqual([first, second]);
    expect(mail.sent).toHaveLength(0);
    b.roster.put(MOSS);
    await settle();
    expect((await b.asks.answer(submit, "here")).kind).toBe("answered");
    await settle();
    expect(mail.sent).toHaveLength(2);
  });

  test("a Tendy with limited reach can ask privately but cannot open, join or revise into a shared map", async () => {
    const b = await bench(recording().send);
    b.roster.put({ ...MOSS, reach: "limited" });
    const mine = askOf(MOSS, BLOCKS);
    const own = idOf(await b.asks.raise(handOf(MOSS), mine));
    const root = idOf(
      await b.asks.raise(handOf(FERN), { ...askOf(FERN, BLOCKS), map }),
    );
    const after = { ask: root, version: 1, question: 1, option: "Nightly" };
    const shared = await b.asks.raise(handOf(MOSS), {
      ...askOf(MOSS, BLOCKS),
      map,
    });
    const joined = await b.asks.raise(handOf(MOSS), {
      ...askOf(MOSS, BLOCKS),
      map: { ...map, after },
    });
    const revised = await b.asks.revise(handOf(MOSS), {
      ...mine,
      map,
      change: "Share the timing.",
    });
    expect([shared.kind, joined.kind, revised.kind]).toEqual([
      "refused",
      "refused",
      "refused",
    ]);
    expect(b.asks.open().map((one) => one.id)).toEqual([own, root]);
  });

  test("one submission checks every version, closes both waits and keeps notes with the asker", async () => {
    const { b, mail, first, second, submit } = await together();
    for (const stale of [
      { ask: first, version: 1, replies: [submit.replies[0]!] },
      {
        ...submit,
        together: [submit.together[0]!, { ask: second, version: 2 }],
      },
      { ...submit, replies: [submit.replies[0]!, pickedReply("Never", "")] },
    ])
      expect((await b.asks.answer(stale, "here")).kind).toBe("refused");
    expect(b.asks.open()).toHaveLength(2);
    expect(mail.sent).toHaveLength(0);
    expect((await b.asks.answer(submit, "here")).kind).toBe("answered");
    await settle();
    expect([b.asks.waiting(FERN.id), b.asks.waiting(MOSS.id)]).toEqual([
      null,
      null,
    ]);
    expect(b.asks.open()).toHaveLength(0);
    expect(b.kept.map(({ tendy, picks }) => [tendy, picks[0]?.line])).toEqual([
      [FERN.id, "Nightly"],
      [MOSS.id, "Hourly"],
    ]);
    expect(mail.sent).toHaveLength(2);
    const downstream = mail.sent.find((one) => one.to === MOSS.id)!.body;
    expect(downstream).toContain(
      "quiet fern · Ship the refunds page nightly? → Nightly",
    );
    expect(downstream).toContain("it runs at midnight");
    expect(mail.sent.find((one) => one.to === FERN.id)!.body).not.toContain(
      "Hourly",
    );
    for (const [owner, note, other] of [
      [FERN, "for Fern", "for Moss"],
      [MOSS, "for Moss", "for Fern"],
    ] as const) {
      const body = mail.sent.find((one) => one.to === owner.id)!.body;
      expect(body).toContain(note);
      expect(body).not.toContain(other);
    }
  });

  test("a choice on the other branch releases the waiting Tendy without answering for it", async () => {
    const { b, mail, submit } = await together();
    const root = pickedReply("Hourly", "private");
    expect(
      (
        await b.asks.answer(
          { ...submit, replies: [root, submit.replies[1]!] },
          "here",
        )
      ).kind,
    ).toBe("refused");
    expect(
      (
        await b.asks.answer(
          { ...submit, replies: [root, { kind: "skipped", words: "" }] },
          "here",
        )
      ).kind,
    ).toBe("answered");
    await settle();
    const closed = mail.sent.find((one) => one.to === MOSS.id)!.body;
    expect(closed).toContain("does not apply");
    expect(closed).toContain(
      "quiet fern · Ship the refunds page nightly? → Hourly",
    );
    expect(closed).toContain("it runs every hour");
    expect(closed).not.toContain("private");
    expect(b.kept.map((one) => one.tendy)).toEqual([FERN.id]);
    expect(b.asks.open()).toHaveLength(0);
  });

  test("each author sees the chain of decisions leading to their branch, including local conditions but no siblings", async () => {
    const ivy = entry("t-ivy", "green ivy");
    const mail = recording();
    const b = await opened(
      fakeWorld(FAKE_START),
      fakeRoster([FERN, MOSS, ivy]),
      mail.send,
    );
    const root = idOf(
      await b.asks.raise(handOf(FERN), {
        ...askOf(FERN, BLOCKS),
        map,
        questions: [
          REFUNDS[0]!,
          {
            ...REFUNDS[0]!,
            question: "When do payouts run?",
            when: { question: 1, option: "Nightly" },
          },
          { ...REFUNDS[0]!, question: "When do unrelated reports run?" },
        ],
      }),
    );
    const middle = idOf(
      await b.asks.raise(handOf(MOSS), {
        ...askOf(MOSS, BLOCKS),
        questions: [
          { ...REFUNDS[0]!, question: "How often do we check payouts?" },
        ],
        map: {
          ...map,
          after: { ask: root, version: 1, question: 2, option: "Hourly" },
        },
      }),
    );
    const last = idOf(
      await b.asks.raise(handOf(ivy), {
        ...askOf(ivy, BLOCKS),
        questions: [{ ...REFUNDS[0]!, question: "When should I notify you?" }],
        map: {
          ...map,
          after: { ask: middle, version: 1, question: 1, option: "Nightly" },
        },
      }),
    );
    const result = await b.asks.answer(
      {
        ask: last,
        version: 1,
        together: [root, middle, last].map((ask) => ({ ask, version: 1 })),
        replies: [
          pickedReply("Nightly", "private schedule"),
          pickedReply("Hourly", "private payout note"),
          { kind: "words", words: "unrelated reply" },
          pickedReply("Nightly", "private check note"),
          pickedReply("Hourly", "my own note"),
        ],
      },
      "here",
    );
    expect(result.kind).toBe("answered");
    await settle();
    const text = mail.sent.find((one) => one.to === ivy.id)!.body;
    const chain = [
      "quiet fern · Ship the refunds page nightly? → Nightly",
      "quiet fern · When do payouts run? → Hourly",
      "soft moss · How often do we check payouts? → Nightly",
    ];
    for (const decision of chain) expect(text).toContain(decision);
    expect(text.indexOf(chain[0]!)).toBeLessThan(text.indexOf(chain[1]!));
    expect(text.indexOf(chain[1]!)).toBeLessThan(text.indexOf(chain[2]!));
    expect(text).toContain("my own note");
    expect(text).not.toContain("private");
    expect(text).not.toContain("unrelated");
    expect(b.kept.find((one) => one.tendy === ivy.id)?.picks).toHaveLength(1);
  });

  test("a written answer reaches the branch it rules out, while a skipped question shares no note", async () => {
    for (const kind of ["words", "skipped"] as const) {
      const { b, mail, submit } = await together();
      await b.asks.answer(
        {
          ...submit,
          replies: [
            { kind, words: "Wait until after the audit" },
            { kind: "skipped", words: "" },
          ],
        },
        "here",
      );
      await settle();
      const text = mail.sent.find((one) => one.to === MOSS.id)!.body;
      expect(text).toContain("does not apply");
      if (kind === "words")
        expect(text).toContain("Wait until after the audit");
      else {
        expect(text).toContain("left unanswered");
        expect(text).not.toContain("Wait until after the audit");
      }
    }
  });

  test("revisions cannot introduce a cycle, and an earlier draft cannot answer a map a peer just joined", async () => {
    const { b, mail, first, second, fern, submit } = await together();
    const cycle = await b.asks.revise(handOf(FERN), {
      ...fern,
      change: "Follow the other question.",
      map: {
        ...map,
        after: { ask: second, version: 1, question: 1, option: "Hourly" },
      },
    });
    expect(cycle.kind === "refused" && cycle.refusal.why).toContain("itself");
    const third = idOf(
      await b.asks.raise(handOf(MOSS), { ...askOf(MOSS, BLOCKS), map }),
    );
    expect((await b.asks.answer(submit, "here")).kind).toBe("refused");
    expect(mail.sent).toHaveLength(0);
    await b.asks.revise(handOf(FERN), {
      ...fern,
      change: "Replace the schedule.",
    });
    await settle();
    expect(b.asks.open().map((one) => one.id)).toEqual([first, third]);
    expect(mail.sent.map((one) => one.to)).toEqual([MOSS.id]);
  });

  test("a withdrawn parent releases its dependants and keeps an independent contribution open", async () => {
    const { b, mail, first } = await together();
    const third = idOf(
      await b.asks.raise(handOf(MOSS), { ...askOf(MOSS, BLOCKS), map }),
    );
    await b.asks.withdraw(handOf(FERN), first, "Gone");
    await settle();
    expect(b.asks.open().map((one) => one.id)).toEqual([third]);
    expect(mail.sent.find((one) => one.to === MOSS.id)?.body).toContain(
      "no longer",
    );
  });
});

const idOf = (answer: Answer): CallId => {
  if (answer.kind !== "queued" || answer.condition.on.kind !== "asks")
    throw new Error(`not queued on an ask: ${JSON.stringify(answer)}`);
  return answer.condition.on.asks[0]!;
};

const raised = async (b: Bench, by: RosterEntry, wait: Wait): Promise<CallId> =>
  idOf(await b.asks.raise(handOf(by), askOf(by, wait)));

const kindOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind;

const partOf = (writer: Writer, id: CallId): Json | null =>
  writer.doc().part(parsePartKey(`asks/${id}`) as PartKey);

const NOW = new Date(FAKE_START).toISOString();

describe("raising an ask", () => {
  test("Tend mints the id and names the asker by the hand that raised it, whatever the ask says; the ask is kept before the answer returns, and waits on the person", async () => {
    const b = await bench(recording().send);
    b.fake.clock.advance(60_000);
    const asked = askOf(MOSS, BLOCKS);
    const answer = await b.asks.raise(handOf(FERN), asked);
    const id = idOf(answer);
    expect(answer).toEqual({
      kind: "queued",
      condition: {
        waitsFor: "the person to answer",
        on: { kind: "asks", asks: [id] },
      },
    });
    expect(id).not.toBe("ask-named-by-the-tool" as CallId);
    expect(partOf(b.writer, id)).not.toBeNull();
    expect(b.asks.open()).toEqual([
      keptOf(asked, {
        id,
        from: FERN.id,
        raisedAt: new Date(FAKE_START + 60_000).toISOString(),
      }),
    ]);
  });

  test("code raises an ask as a Tendy's own: it is listed as that Tendy's, and its answer goes to that Tendy by mail as one the Tendy raised; one for a Tendy not on the roster is gone", async () => {
    const mailer = recording();
    const b = await bench(mailer.send);
    const id = idOf(
      await b.asks.raiseAs(FERN.id, askOf(MOSS, BLOCKS), "reminder"),
    );
    const gone = await b.asks.raiseAs(
      TendyId.spelled("t-gone"),
      askOf(FERN, BLOCKS),
      "reminder",
    );
    const open = b.asks.open().map((ask) => [ask.id, ask.from, ask.askedBy]);
    await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [pickedReply("Nightly", "")],
      },
      "here",
    );
    await settle();
    expect([
      open,
      kindOf(gone),
      mailer.sent.map((one) => [one.from, one.to]),
    ]).toEqual([[[id, FERN.id, "reminder"]], "gone", [[TEND_HAND, FERN.id]]]);
  });

  test("a garden the person answered from hears a question from a Tendy above it, with what was asked and what they said, without a letter or a turn of its own; one beside the asker, above it or its own hears nothing, nor does any garden while the ask is open or for a reminder", async () => {
    const mailer = recording();
    const child: RosterEntry = {
      ...entry("t-leaf", "new leaf"),
      parent: FERN.id,
    };
    const grandchild: RosterEntry = {
      ...entry("t-bud", "late bud"),
      parent: child.id,
    };
    const b = await opened(
      fakeWorld(FAKE_START),
      fakeRoster([FERN, MOSS, child, grandchild]),
      mailer.send,
    );
    const answeredOnce = (id: CallId) =>
      b.asks.answer(
        {
          ask: id,
          version: 1,
          replies: [pickedReply("Nightly", "after the backup")],
        },
        "here",
      );
    const id = await raised(b, FERN, BLOCKS);
    const early = await b.asks.answeredFrom(id, child.id);
    await answeredOnce(id);
    const reminder = idOf(
      await b.asks.raiseAs(FERN.id, askOf(FERN, BLOCKS), "reminder"),
    );
    await answeredOnce(reminder);
    await settle();
    const refusals = [
      early,
      await b.asks.answeredFrom(id, MOSS.id),
      await b.asks.answeredFrom(id, HOME_ID),
      await b.asks.answeredFrom(id, FERN.id),
      await b.asks.answeredFrom(reminder, child.id),
    ].map(kindOf);
    const silent = [...b.informed];
    await b.asks.answeredFrom(id, child.id);
    await b.asks.answeredFrom(id, grandchild.id);
    expect([
      refusals,
      silent,
      b.informed.map((one) => one.garden),
      b.informed[0]?.words,
      mailer.sent.map((one) => one.to),
      b.resumed,
    ]).toEqual([
      ["invalid", "denied", "denied", "denied", "denied"],
      [],
      [child.id, grandchild.id],
      [
        "The person answered a question from quiet fern while in your garden. It was not yours, and quiet fern has the answer.",
        "Asked while: choosing when refunds go out",
        "1. Ship the refunds page nightly? → Nightly",
        "   In their words: after the backup",
      ].join("\n"),
      [FERN.id, FERN.id],
      [FERN.id, FERN.id],
    ]);
  });

  test("a notice Tend raises in a Tendy's name, which waits on nothing, is answered without a letter or a turn for that Tendy, and is never overdue", async () => {
    const mailer = recording();
    const b = await bench(mailer.send);
    const notice = {
      ...askOf(FERN, { kind: "nothing" }),
      answerBy: new Date(FAKE_START + 60_000).toISOString(),
    };
    const id = idOf(await b.asks.raiseAs(FERN.id, notice, "reminder"));
    b.fake.clock.advance(60 * 60_000);
    await settle();
    const overdue = b.asks.open().map(overdueOf);
    await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [pickedReply("Nightly", "")],
      },
      "here",
    );
    await settle();
    expect([overdue, b.asks.open(), mailer.sent, b.resumed]).toEqual([
      [false],
      [],
      [],
      [],
    ]);
  });

  test("an ask is read back by its id with who asked it, its question and whether it still waits, while it is kept", async () => {
    const b = await bench(recording().send);
    const id = await raised(b, FERN, BLOCKS);
    const waiting = b.asks.kept(id);
    await b.asks.withdraw(handOf(FERN), id, "found it");
    expect([
      waiting,
      b.asks.kept(id),
      b.asks.kept(CallId.spelled("ask-none")),
    ]).toEqual([
      {
        from: FERN.id,
        question: "Ship the refunds page nightly?",
        waiting: true,
      },
      {
        from: FERN.id,
        question: "Ship the refunds page nightly?",
        waiting: false,
      },
      null,
    ]);
  });

  test("a hand that is not a Tendy raises nothing", async () => {
    const b = await bench(recording().send);
    for (const by of [TEND_HAND, { kind: "person" } as const])
      expect(kindOf(await b.asks.raise(by, askOf(FERN, BLOCKS)))).toBe(
        "denied",
      );
    expect(b.asks.open()).toEqual([]);
  });

  test("open asks are listed oldest first, and every change of an ask moves the pulse", async () => {
    const b = await bench(recording().send);
    const first = await raised(b, FERN, BLOCKS);
    b.fake.clock.advance(1_000);
    const second = await raised(b, MOSS, BLOCKS);
    const third = await raised(b, FERN, BLOCKS);
    const before = b.touches();
    await b.asks.withdraw(handOf(MOSS), second, "found it");
    expect(b.asks.open().map((ask) => ask.id)).toEqual([first, third]);
    expect(b.touches()).toBeGreaterThan(before);
    expect(before).toBeGreaterThanOrEqual(3);
  });
});

describe("answering an ask", () => {
  test("stopping while an answer settles waits until its letter is mailed", async () => {
    const slow = Promise.withResolvers<void>();
    const mailed: string[] = [];
    const b = await bench(async (_from, to, body) => {
      await slow.promise;
      mailed.push(body);
      return done("mailed", to);
    });
    const ask = await raised(b, FERN, BLOCKS);
    const [open] = b.asks.open();
    const answering = b.asks.answer(
      {
        ask,
        version: open!.version,
        replies: questionsOf(open!).map((one) =>
          pickedReply(one.options[0]!.label, ""),
        ),
      },
      "here",
    );
    let isStopped = false;
    const stopping = b.asks.stop().then(() => {
      isStopped = true;
    });
    expect((await answering).kind).toBe("answered");
    await settle();
    expect([isStopped, mailed]).toEqual([false, []]);
    slow.resolve();
    await stopping;
    expect(mailed).toHaveLength(1);
  });

  test("the person's answer settles it at once: it leaves the list, and the asker is told once, by mail from Tend under a key of the ask's id", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    const id = await raised(b, FERN, BLOCKS);
    b.fake.clock.advance(5 * 60_000);
    const at = new Date(FAKE_START + 5 * 60_000).toISOString();
    expect(
      await b.asks.answer(
        {
          ask: id,
          version: 1,
          replies: [pickedReply("Hourly", "")],
        },
        "here",
      ),
    ).toEqual({
      kind: "answered",
      answered: {
        ask: id,
        by: "person",
        at,
        replies: [pickedReply("Hourly", "")],
      },
    });
    await settle();
    expect(b.asks.open()).toEqual([]);
    expect(mail.sent).toEqual([
      {
        from: TEND_HAND,
        to: FERN.id,
        key: `ask-answer-${id}`,
        body: [
          `[tend answer] ${id} — asked ${NOW.slice(11, 16)} UTC, while: choosing when refunds go out`,
          "1. Ship the refunds page nightly? → Hourly",
        ].join("\n"),
      },
    ]);
    expect(partOf(b.writer, id)).toMatchObject({
      state: { kind: "answered", letter: { handed: true } },
    });
  });

  test("an answer to an ask raised on an assumption tells the asker what it assumed, and to check the work that relied on it", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    const id = await raised(b, FERN, {
      kind: "assumption",
      assumption: "nightly is fine",
    });
    await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [pickedReply("Nightly", "")],
      },
      "here",
    );
    await settle();
    expect(mail.sent.map((one) => one.body.split("\n").slice(1))).toEqual([
      [
        "1. Ship the refunds page nightly? → Nightly",
        "You went on assuming: nightly is fine.",
        "Check the work since then that relied on this, redo what the answer changes, and say what changed.",
      ],
    ]);
  });

  test("a value that is not one of a question's labels, or not one value for each question, is refused naming the labels, and the ask stays open", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    const id = await raised(b, FERN, BLOCKS);
    const wrong = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [pickedReply("Weekly", "")],
      },
      "here",
    );
    const many = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [pickedReply("Nightly", ""), pickedReply("Hourly", "")],
      },
      "here",
    );
    expect(wrong).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: `"Weekly" is not an answer to "Ship the refunds page nightly?": answer Nightly or Hourly`,
      },
    });
    expect(many).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: `${id} asks 1 question, so it takes 1 answer, not 2`,
      },
    });
    expect(b.asks.open().map((ask) => ask.id)).toEqual([id]);
    expect(mail.sent).toEqual([]);
  });

  test("an ask that is settled stays settled: a second answer is gone, saying how it was settled; an ask never raised is unknown", async () => {
    const b = await bench(recording().send);
    const id = await raised(b, FERN, BLOCKS);
    await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [pickedReply("Nightly", "")],
      },
      "here",
    );
    const again = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [pickedReply("Hourly", "")],
      },
      "here",
    );
    const never = await b.asks.answer(
      {
        ask: CallId.spelled("ask-never"),
        version: 1,
        replies: [pickedReply("Hourly", "")],
      },
      "here",
    );
    expect(again).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "gone" },
        why: "this question was already answered",
      },
    });
    expect(
      never.kind === "refused" ? never.refusal.kind.kind : never.kind,
    ).toBe("unknown");
  });
});

const revisionOf = (
  asked: Raised,
  change: string,
  labels: readonly string[],
): Revision => ({
  key: asked.key,
  holdsUp: "the refunds page and the payouts page",
  context: asked.context,
  questions: [
    {
      question: "Ship the refunds page nightly or weekly?",
      options: labels.map((label, at) => ({
        label,
        consequence: `it runs ${label.toLowerCase()}`,
        lean: at === 0,
        whole: null,
      })),
      several: false,
    },
  ],
  wait: asked.wait,
  answerBy: asked.answerBy,
  argument: asked.argument,
  change,
});

describe("words the person writes under an option of a Tendy's question", () => {
  const threeQuestions = (from: RosterEntry): Raised => {
    const asked = askOf(from, BLOCKS);
    const more = (question: string, labels: readonly string[]) => ({
      question,
      options: labels.map((label, at) => ({
        label,
        consequence: `it is ${label.toLowerCase()}`,
        lean: at === 0,
        whole: null,
      })),
      several: false,
      ownWords: "each option" as const,
      settings: null,
    });
    return {
      ...asked,
      questions: [
        asked.questions[0]!,
        more("Anything else for the payouts page?", ["No", "Yes"]),
        more("Who reviews it?", ["Fern", "Moss"]),
      ],
    };
  };

  const ANSWER = [
    pickedReply("Nightly", "after the backup ends"),
    pickedReply("No", ""),
    pickedReply("Moss", "and copy me\non the review"),
  ];

  test("the daemon refuses picks or notes outside a branch and tells the asker why it did not apply", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    const asked = threeQuestions(FERN);
    const [one, two, three] = asked.questions;
    const id = idOf(
      await b.asks.raise(handOf(FERN), {
        ...asked,
        questions: [
          one!,
          { ...two!, when: { question: 1, option: "Nightly" } },
          { ...three!, when: { question: 2, option: "Yes" } },
        ],
      }),
    );
    const skipped = { kind: "skipped", words: "" } as const;
    const hourly = pickedReply("Hourly", "");
    for (const replies of [
      [hourly, pickedReply("Yes", ""), skipped],
      [hourly, skipped, pickedReply("Moss", "")],
      [hourly, { ...skipped, words: "an old note" }, skipped],
    ]) {
      const answer = await b.asks.answer(
        { ask: id, version: 1, replies },
        "here",
      );
      expect(answer.kind === "refused" && answer.refusal.why).toContain(
        "does not apply",
      );
    }
    expect(mail.sent).toEqual([]);
    expect(
      (
        await b.asks.answer(
          {
            ask: id,
            version: 1,
            replies: [hourly, skipped, skipped],
          },
          "here",
        )
      ).kind,
    ).toBe("answered");
    await settle();
    expect(mail.sent[0]!.body).toContain(
      "2. Anything else for the payouts page? (if 1 → “Nightly”) → does not apply",
    );
    expect(mail.sent[0]!.body).toContain(
      "3. Who reviews it? (if 2 → “Yes”) → does not apply",
    );
    expect(mail.sent[0]!.body).not.toContain("the person left it unanswered");
    expect(mail.sent[0]!.body).toContain(
      "Shown with this choice: it runs every hour",
    );
    expect(mail.sent[0]!.body).not.toContain("it runs at midnight");
    expect(b.kept[0]!.picks.map((pick) => pick.line)).toEqual(["Hourly"]);
  });

  test("every question of a Tendy's ask takes words under each of its options", async () => {
    const b = await bench(recording().send);
    await b.asks.raise(handOf(FERN), threeQuestions(FERN));
    expect(
      b.asks
        .open()
        .flatMap((ask) => questionsOf(ask).map((one) => one.ownWords)),
    ).toEqual(["each option", "each option", "each option"]);
  });

  test("reach the asker in Tend's one letter, each under the pick it was written on, and a pick with no words carries none", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    const id = idOf(await b.asks.raise(handOf(FERN), threeQuestions(FERN)));
    expect(
      (await b.asks.answer({ ask: id, version: 1, replies: ANSWER }, "here"))
        .kind,
    ).toBe("answered");
    await settle();
    expect(
      mail.sent.map((one) => [one.key, one.body.split("\n").slice(1)]),
    ).toEqual([
      [
        `ask-answer-${id}`,
        [
          "1. Ship the refunds page nightly? → Nightly",
          "   In their words: after the backup ends",
          "2. Anything else for the payouts page? → No",
          "3. Who reviews it? → Moss",
          "   In their words: and copy me",
          "   on the review",
        ],
      ],
    ]);
  });

  test("the whole answer is kept in the asker's conversation at once, as one set of picks with the words of each", async () => {
    const b = await bench(recording().send);
    const id = idOf(await b.asks.raise(handOf(FERN), threeQuestions(FERN)));
    await b.asks.answer({ ask: id, version: 1, replies: ANSWER }, "here");
    await settle();
    expect(
      b.kept.map((one) => [
        one.tendy,
        one.picks.map((pick) => [pick.line, pick.how.question, pick.how.words]),
      ]),
    ).toEqual([
      [
        FERN.id,
        [
          [
            "Nightly",
            "Ship the refunds page nightly?",
            "after the backup ends",
          ],
          ["No", "Anything else for the payouts page?", ""],
          ["Moss", "Who reviews it?", "and copy me\non the review"],
        ],
      ],
    ]);
  });

  test("blank words of their own, or two options picked, are refused, and the ask stays open", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    const id = await raised(b, FERN, BLOCKS);
    const blank = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [{ kind: "words", words: "  " }],
      },
      "here",
    );
    const both = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [{ kind: "picked", labels: ["Nightly", "Hourly"], words: "" }],
      },
      "here",
    );
    expect(
      [blank, both].map((one) =>
        one.kind === "refused" ? one.refusal.why : one.kind,
      ),
    ).toEqual([
      `"Ship the refunds page nightly?" was answered in your own words, and none were given: write them, or leave the question out`,
      `Pick one option, with any words of yours under it, to answer "Ship the refunds page nightly?": answer Nightly or Hourly`,
    ]);
    expect([b.asks.open().map((one) => one.id), b.kept, mail.sent]).toEqual([
      [id],
      [],
      [],
    ]);
  });

  test("a question may be skipped or answered in the person's own words instead of an option, and the asker reads which, with no option taken for it", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    const id = idOf(await b.asks.raise(handOf(FERN), threeQuestions(FERN)));
    const replies = [
      { kind: "skipped", words: "see my comment" },
      { kind: "words", words: "Only once the payouts page ships" },
      pickedReply("Moss", ""),
    ] as const;
    expect(
      (await b.asks.answer({ ask: id, version: 1, replies }, "here")).kind,
    ).toBe("answered");
    await settle();
    expect(mail.sent.map((one) => one.body.split("\n").slice(1))).toEqual([
      [
        "1. Ship the refunds page nightly? → skipped: the person left it unanswered, so take none of its options, your lean included",
        "   In their words: see my comment",
        "2. Anything else for the payouts page? → none of its options: the person answered in their own words",
        "   In their words: Only once the payouts page ships",
        "3. Who reviews it? → Moss",
      ],
    ]);
    expect(b.kept.map((one) => one.picks.map((pick) => pick.line))).toEqual([
      ["Moss"],
    ]);
  });

  test("an ask Tend raises in its own name takes only its options: a skip or words of their own are refused", async () => {
    const b = await bench(recording().send);
    const id = idOf(
      await b.asks.raiseAs(FERN.id, askOf(FERN, BLOCKS), "reminder"),
    );
    const answers = await Promise.all(
      [
        { kind: "skipped", words: "" } as const,
        { kind: "words", words: "weekly" } as const,
      ].map((reply) =>
        b.asks.answer({ ask: id, version: 1, replies: [reply] }, "here"),
      ),
    );
    expect(answers.map((one) => one.kind)).toEqual(["refused", "refused"]);
    expect(b.asks.open().map((one) => one.id)).toEqual([id]);
  });
});

describe("an ask past the time its asker gave", () => {
  const due = (from: RosterEntry, minutes: number): Raised => ({
    ...askOf(from, BLOCKS),
    answerBy: new Date(FAKE_START + minutes * 60_000).toISOString(),
  });

  test("is marked overdue by the daemon's clock once its time passes, which is said once, and its asker is not woken", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    const id = idOf(await b.asks.raise(handOf(FERN), due(FERN, 30)));
    b.fake.clock.advance(30 * 60_000 - 1);
    await settle();
    expect(b.asks.open().map(overdueOf)).toEqual([false]);
    b.fake.clock.advance(1);
    await settle();
    expect([
      b.asks.open().map((one) => [one.id, overdueOf(one)]),
      b.late,
      mail.sent,
    ]).toEqual([[[id, true]], [id], []]);
  });

  test("an ask answered in time is never marked overdue", async () => {
    const b = await bench(recording().send);
    const id = idOf(await b.asks.raise(handOf(FERN), due(FERN, 30)));
    await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [pickedReply("Nightly", "")],
      },
      "here",
    );
    b.fake.clock.advance(60 * 60_000);
    await settle();
    expect(partOf(b.writer, id)).toMatchObject({
      ask: { wants: { overdue: false } },
      state: { kind: "answered" },
    });
  });

  test("a revise gives it a new time, and it is not overdue until that time passes", async () => {
    const b = await bench(recording().send);
    const asked = due(FERN, 30);
    await b.asks.raise(handOf(FERN), asked);
    b.fake.clock.advance(30 * 60_000);
    await settle();
    await b.asks.revise(handOf(FERN), {
      ...revisionOf(asked, "the release moved", ["Nightly", "Hourly"]),
      answerBy: new Date(FAKE_START + 50 * 60_000).toISOString(),
    });
    expect(b.asks.open().map(overdueOf)).toEqual([false]);
    b.fake.clock.advance(20 * 60_000);
    await settle();
    expect(b.asks.open().map(overdueOf)).toEqual([true]);
  });

  test("after a restart an ask still open is marked once its time passes, and one marked before stays marked", async () => {
    const fake = fakeWorld(FAKE_START);
    const roster = fakeRoster([FERN, MOSS]);
    const first = await opened(fake, roster, recording().send);
    const marked = idOf(await first.asks.raise(handOf(FERN), due(FERN, 10)));
    const later = idOf(await first.asks.raise(handOf(FERN), due(FERN, 40)));
    fake.clock.advance(10 * 60_000);
    await settle();
    await first.asks.stop();
    await first.writer.close();
    const second = await opened(fake, roster, recording().send);
    const touchedAfterOpen = second.touches();
    fake.clock.advance(30 * 60_000);
    await settle();
    expect(second.asks.open().map((one) => [one.id, overdueOf(one)])).toEqual([
      [marked, true],
      [later, true],
    ]);
    expect(second.touches() - touchedAfterOpen).toBe(1);
  });

  test("a program's question is never marked overdue: it is dismissed at its deadline as before", async () => {
    const b = await bench(recording().send);
    await fromProgram(b, FERN, programAsked("toolu_9", null));
    b.fake.clock.advance(2 * 60 * 60_000);
    await settle();
    expect(b.asks.open().map(overdueOf)).toEqual([false]);
  });
});

describe("revising an ask", () => {
  test("its asker changes it in place by its key: the same id stands once with a new version, the holds-up line, and the change line with when, first asked time kept", async () => {
    const b = await bench(recording().send);
    const asked = askOf(FERN, BLOCKS);
    const id = idOf(await b.asks.raise(handOf(FERN), asked));
    b.fake.clock.advance(10 * 60_000);
    expect(
      await b.asks.revise(
        handOf(FERN),
        revisionOf(
          asked,
          "Hourly was measured too slow at scale, so weekly replaces it",
          ["Weekly", "Nightly"],
        ),
      ),
    ).toEqual({
      kind: "queued",
      condition: {
        waitsFor: "the person to answer the changed question",
        on: { kind: "asks", asks: [id] },
      },
    });
    expect(
      b.asks
        .open()
        .map((one) => [
          one.id,
          one.version,
          answersOf(one.wants)?.holdsUp,
          one.raisedAt,
          one.changes,
        ]),
    ).toEqual([
      [
        id,
        2,
        "the refunds page and the payouts page",
        NOW,
        [
          {
            at: new Date(FAKE_START + 10 * 60_000).toISOString(),
            why: "Hourly was measured too slow at scale, so weekly replaces it",
            options: "changed",
          },
        ],
      ],
    ]);
  });

  test("asking again with a key the asker holds open is refused naming messages.revise; another Tendy cannot revise it, and a key nobody holds is refused naming messages.ask", async () => {
    const b = await bench(recording().send);
    const asked = askOf(FERN, BLOCKS);
    const id = idOf(await b.asks.raise(handOf(FERN), asked));
    const again = await b.asks.raise(handOf(FERN), asked);
    const other = await b.asks.revise(
      handOf(MOSS),
      revisionOf(asked, "I would go weekly", ["Weekly"]),
    );
    const person = await b.asks.revise(
      { kind: "person" },
      revisionOf(asked, "weekly", ["Weekly"]),
    );
    expect([kindOf(again), kindOf(other), kindOf(person)]).toEqual([
      "invalid",
      "invalid",
      "denied",
    ]);
    expect([
      again.kind === "refused" &&
        again.refusal.why.includes("messages.revise") &&
        again.refusal.why.includes(id),
      other.kind === "refused" && other.refusal.why.includes("messages.ask"),
    ]).toEqual([true, true]);
    expect(b.asks.open().map((one) => [one.id, one.version])).toEqual([
      [id, 1],
    ]);
    expect(kindOf(await b.asks.raise(handOf(MOSS), askOf(MOSS, BLOCKS)))).toBe(
      "queued",
    );
  });

  test("a change that lands after the person answered is refused saying it was answered and its answer is on its way, naming no tool", async () => {
    const b = await bench(recording().send);
    const asked = askOf(FERN, BLOCKS);
    const id = idOf(await b.asks.raise(handOf(FERN), asked));
    await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [pickedReply("Nightly", "")],
      },
      "here",
    );
    const late = await b.asks.revise(
      handOf(FERN),
      revisionOf(asked, "the release moved", ["Nightly", "Weekly"]),
    );
    const why = late.kind === "refused" ? late.refusal.why : "";
    expect([
      kindOf(late),
      why.includes("was answered"),
      why.includes("on its way to you"),
      why.includes("messages."),
    ]).toEqual(["gone", true, true, false]);
  });

  test("an answer sent for the version read before a change is refused in words saying what changed, even when its label is still offered; the new version is answered", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    const asked = askOf(FERN, BLOCKS);
    const id = idOf(await b.asks.raise(handOf(FERN), asked));
    await b.asks.revise(
      handOf(FERN),
      revisionOf(asked, "Hourly was measured too slow", ["Nightly", "Weekly"]),
    );
    const stale = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [pickedReply("Nightly", "")],
      },
      "here",
    );
    expect(stale).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: `Your answer was not sent, because quiet fern changed this question since you read it at ${NOW.slice(11, 16)} UTC: Hourly was measured too slow. The card now shows the question as it stands; answer that one.`,
      },
    });
    const withdrawn = await b.asks.answer(
      {
        ask: id,
        version: 2,
        replies: [pickedReply("Hourly", "")],
      },
      "here",
    );
    expect(
      withdrawn.kind === "refused"
        ? withdrawn.refusal.kind.kind
        : withdrawn.kind,
    ).toBe("invalid");
    expect(
      (
        await b.asks.answer(
          {
            ask: id,
            version: 2,
            replies: [pickedReply("Weekly", "")],
          },
          "here",
        )
      ).kind,
    ).toBe("answered");
    await settle();
    expect(mail.sent.map((one) => one.body.split("\n").slice(1))).toEqual([
      [
        "1. Ship the refunds page nightly or weekly? → Weekly",
        "You changed this question before it was answered:",
        `- ${NOW.slice(11, 16)} UTC: Hourly was measured too slow`,
      ],
    ]);
  });

  test("an ask code raised in a Tendy's name, as Safety's refusal is, cannot be revised by that Tendy, and its key does not stop the Tendy asking", async () => {
    const b = await bench(recording().send);
    const trouble = askOf(FERN, BLOCKS);
    const id = idOf(await b.asks.raiseAs(FERN.id, trouble, "safety"));
    const revisedTrouble = await b.asks.revise(
      handOf(FERN),
      revisionOf(trouble, "Allow this other call instead", [
        "Nightly",
        "Hourly",
      ]),
    );
    expect([
      kindOf(revisedTrouble),
      kindOf(await b.asks.raise(handOf(FERN), trouble)),
    ]).toEqual(["invalid", "queued"]);
    expect(b.asks.open().find((one) => one.id === id)?.version).toBe(1);
  });

  test("an ask with no question is refused on raise, in code's name and on revise, and nothing is asked", async () => {
    const b = await bench(recording().send);
    const asked = askOf(FERN, BLOCKS);
    const bare = { ...asked, questions: [] };
    const raised = await b.asks.raise(handOf(FERN), bare);
    const inName = await b.asks.raiseAs(FERN.id, bare, "safety");
    const id = idOf(await b.asks.raise(handOf(FERN), asked));
    const revised = await b.asks.revise(handOf(FERN), {
      ...revisionOf(asked, "nothing left to ask", ["Nightly", "Hourly"]),
      questions: [],
    });
    expect(
      [raised, inName, revised].map((one) =>
        one.kind === "refused"
          ? [one.refusal.kind.kind, one.refusal.why]
          : one.kind,
      ),
    ).toEqual([
      ["invalid", NO_QUESTIONS],
      ["invalid", NO_QUESTIONS],
      ["invalid", NO_QUESTIONS],
    ]);
    expect(b.asks.open().map((one) => [one.id, one.version])).toEqual([
      [id, 1],
    ]);
  });

  test("a visual ask refuses a nested decision and keeps the original when a revision is invalid", async () => {
    const b = await bench(recording().send);
    const asked = askOf(FERN, BLOCKS);
    const by = handOf(FERN);
    const nested = {
      kind: "visual",
      statements: 'Decision("ask-other", [])',
    } as const;
    expect(kindOf(await b.asks.raise(by, { ...asked, argument: nested }))).toBe(
      "invalid",
    );
    const diagram = {
      kind: "visual",
      statements:
        'Diagram("Delivery", "flow", [Node("mail", "One daily email", [], "", "same")])',
    } as const;
    const id = idOf(await b.asks.raise(by, { ...asked, argument: diagram }));
    expect(
      kindOf(
        await b.asks.revise(by, {
          ...revisionOf(asked, "Changed timing", ["Nightly", "Hourly"]),
          argument: nested,
        }),
      ),
    ).toBe("invalid");
    expect(
      b.asks
        .open()
        .map((one) => [one.id, one.version, answersOf(one.wants)?.argument]),
    ).toEqual([[id, 1, diagram]]);
  });

  test("an argument names a region holding the asker's own page; a region with none is refused naming board.page, on ask and on revise", async () => {
    const b = await bench(recording().send);
    const asked = askOf(FERN, BLOCKS);
    const elsewhere = await b.asks.raise(handOf(FERN), {
      ...asked,
      argument: { kind: "page", region: RegionId.spelled("plans") },
    });
    expect([
      kindOf(elsewhere),
      elsewhere.kind === "refused" &&
        elsewhere.refusal.why.includes("board.page"),
    ]).toEqual(["invalid", true]);
    const id = idOf(
      await b.asks.raise(handOf(FERN), {
        ...asked,
        argument: { kind: "page", region: RegionId.spelled("notes") },
      }),
    );
    expect(
      kindOf(
        await b.asks.revise(handOf(FERN), {
          ...revisionOf(asked, "the notes moved", ["Nightly", "Hourly"]),
          argument: { kind: "page", region: RegionId.spelled("plans") },
        }),
      ),
    ).toBe("invalid");
    expect(
      b.asks.open().map((one) => [one.id, answersOf(one.wants)?.argument]),
    ).toEqual([[id, { kind: "page", region: RegionId.spelled("notes") }]]);
  });

  test("a 0.0.13 question keeps its identity, answers and wait across an upgrade and a second restart", async () => {
    const fake = fakeWorld(FAKE_START);
    const roster = fakeRoster([FERN, MOSS]);
    const first = await opened(fake, roster, recording().send);
    const id = await raised(first, FERN, BLOCKS);
    const [asked] = first.asks.open();
    await first.asks.stop();
    const part = partOf(first.writer, id) as { ask: Record<string, Json> };
    const { holdsUp, overdue, answerBy, argument, ...wants } = answersOf(
      asked!.wants,
    )!;
    const before = { ...part.ask, holdsUp, overdue, answerBy, argument, wants };
    await first.writer.commit(
      () =>
        new Map([
          [parsePartKey(`asks/${id}`) as PartKey, { ...part, ask: before }],
        ]),
    );
    await first.writer.close();
    for (const _ of [1, 2]) {
      const reopened = await opened(fake, roster, recording().send);
      expect(reopened.asks.open()).toEqual([asked!]);
      expect(partOf(reopened.writer, id)).toEqual(part);
      await reopened.asks.stop();
      await reopened.writer.close();
    }
  });

  test("asks kept in a shape this build does not read are cleared once on load and reported once, and every ask in today's shape stays", async () => {
    const fake = fakeWorld(FAKE_START);
    const roster = fakeRoster([FERN, MOSS]);
    const first = await opened(fake, roster, recording().send);
    const kept = await raised(first, MOSS, BLOCKS);
    const old = await raised(first, FERN, BLOCKS);
    await first.asks.stop();
    const part = partOf(first.writer, old) as {
      readonly ask: Record<string, Json>;
    };
    const { wants: _wants, ...rest } = part.ask;
    const before = {
      ...rest,
      questions: REFUNDS,
      wait: BLOCKS,
      field: { kind: "choice" },
    };
    await first.writer.commit(
      () =>
        new Map<PartKey, Json | null>([
          [parsePartKey(`asks/${old}`) as PartKey, { ...part, ask: before }],
          [
            parsePartKey(`asks-seen/${old}`) as PartKey,
            { words: "the refunds page", revision: 1 },
          ],
        ]),
    );
    await first.writer.close();
    const second = await opened(fake, roster, recording().send);
    const seen = [
      second.asks.open().map((one) => one.id),
      partOf(second.writer, old),
      second.writer.doc().part(parsePartKey(`asks-seen/${old}`) as PartKey),
      reported.splice(0),
    ];
    await second.asks.stop();
    await second.writer.close();
    const third = await opened(fake, roster, recording().send);
    expect([
      ...seen,
      third.asks.open().map((one) => one.id),
      reported.splice(0),
    ]).toEqual([[kept], null, null, [UNREAD_CLEARED], [kept], []]);
  });

  test("an ask in a shape this build does not read, taken in with a moved Tendy, is cleared and reported once, and the rest it brought are held", async () => {
    const b = await bench(recording().send);
    const old = await raised(b, FERN, BLOCKS);
    const kept = await raised(b, FERN, BLOCKS);
    b.asks.gave(FERN.id);
    const part = partOf(b.writer, old) as {
      readonly ask: Record<string, Json>;
    };
    const { wants: _wants, ...rest } = part.ask;
    await b.writer.commit(
      () =>
        new Map<PartKey, Json | null>([
          [
            parsePartKey(`asks/${old}`) as PartKey,
            { ...part, ask: { ...rest, questions: REFUNDS, wait: BLOCKS } },
          ],
        ]),
    );
    await b.asks.took(FERN.id);
    const first = [
      b.asks.open().map((one) => one.id),
      partOf(b.writer, old),
      reported.splice(0),
    ];
    await b.asks.took(FERN.id);
    expect([...first, reported.splice(0)]).toEqual([
      [kept],
      null,
      [UNREAD_CLEARED],
      [],
    ]);
  });
});

describe("withdrawing and closing an ask", () => {
  test("withdraw is the raiser's alone, settles the ask and mails nobody; a second withdraw is gone", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    const id = await raised(b, FERN, BLOCKS);
    const other = await b.asks.withdraw(handOf(MOSS), id, "mine now");
    const own = await b.asks.withdraw(handOf(FERN), id, "found it in the docs");
    const again = await b.asks.withdraw(handOf(FERN), id, "again");
    const answered = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [pickedReply("Nightly", "")],
      },
      "here",
    );
    await settle();
    expect([other, own]).toEqual([
      refused(
        "denied",
        `${id} is quiet fern's to withdraw; another Tendy closes it, saying why`,
      ),
      done("withdrawn", id),
    ]);
    expect([again, answered]).toEqual([
      refused(
        "gone",
        `${id} was withdrawn by quiet fern: found it in the docs`,
      ),
      {
        kind: "refused",
        refusal: {
          kind: { kind: "gone" },
          why: "quiet fern took this question back: found it in the docs",
        },
      },
    ]);
    expect([b.asks.open(), mail.sent]).toEqual([[], []]);
  });

  test("the words a settled ask is refused in name its asker as the person reads it now: its new name after a rename, and Home for Home's own Tendy", async () => {
    const roster = fakeRoster([
      FERN,
      MOSS,
      { ...FERN, id: HOME_ID, name: "sorrel", parent: null },
    ]);
    const b = await opened(fakeWorld(FAKE_START), roster, recording().send);
    const fern = await raised(b, FERN, BLOCKS);
    const home = await raised(b, { ...FERN, id: HOME_ID }, BLOCKS);
    await b.asks.withdraw(handOf(FERN), fern, "found it in the docs");
    await b.asks.withdraw(
      { kind: "tendy", tendy: HOME_ID },
      home,
      "found it in the docs",
    );
    roster.put({ ...FERN, name: "Thistle" });
    const again = [
      await b.asks.withdraw(handOf(FERN), fern, "again"),
      await b.asks.withdraw({ kind: "tendy", tendy: HOME_ID }, home, "again"),
    ];
    expect(again).toEqual([
      refused("gone", `${fern} was withdrawn by Thistle: found it in the docs`),
      refused("gone", `${home} was withdrawn by Home: found it in the docs`),
    ]);
  });

  test("another Tendy's close needs a why, settles the ask as closed, and the asker is told in the closer's own hand with what it said was answered elsewhere", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    const id = await raised(b, FERN, {
      kind: "assumption",
      assumption: "nightly is fine",
    });
    const bare = await b.asks.close(handOf(MOSS), id, " ", null);
    const closed = await b.asks.close(
      handOf(MOSS),
      id,
      "answered in the thread",
      "the person said hourly",
    );
    const again = await b.asks.close(handOf(MOSS), id, "again", null);
    await settle();
    expect([kindOf(bare), closed, again]).toEqual([
      "invalid",
      done("closed", id),
      refused("gone", `${id} was closed by soft moss: answered in the thread`),
    ]);
    expect(mail.sent).toEqual([
      {
        from: handOf(MOSS),
        to: FERN.id,
        key: `ask-closed-${id}`,
        body: [
          `[closed ask] ${id} — asked ${NOW.slice(11, 16)} UTC, while: choosing when refunds go out`,
          "Closed by soft moss: answered in the thread",
          "Answered elsewhere: the person said hourly",
          "You went on assuming: nightly is fine.",
        ].join("\n"),
      },
    ]);
  });

  test("a close by the raiser withdraws its own ask, and a close by a hand that is not a Tendy is denied", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    const id = await raised(b, FERN, BLOCKS);
    const byTend = await b.asks.close(TEND_HAND, id, "stale", null);
    const own = await b.asks.close(handOf(FERN), id, "found it", null);
    expect([kindOf(byTend), own, mail.sent]).toEqual([
      "denied",
      done("withdrawn", id),
      [],
    ]);
  });

  test("an ask never raised is unknown to withdraw and to close", async () => {
    const b = await bench(recording().send);
    const never = CallId.spelled("ask-never");
    expect([
      kindOf(await b.asks.withdraw(handOf(FERN), never, "x")),
      kindOf(await b.asks.close(handOf(MOSS), never, "x", null)),
    ]).toEqual(["unknown", "unknown"]);
  });
});

describe("the person clearing an ask without answering it", () => {
  test("a Tendy's own question leaves the list, and the Tendy is told once, by mail from Tend, that the person cleared it without answering, so it does not wait on it; a second clear is gone", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    const id = await raised(b, FERN, {
      kind: "assumption",
      assumption: "nightly is fine",
    });
    const cleared = await b.asks.dismiss(id, "here");
    const again = await b.asks.dismiss(id, "here");
    await settle();
    expect([cleared, again, b.asks.open()]).toEqual([
      done("cleared", id),
      refused(
        "gone",
        `${id} was cleared by the person at ${NOW}, without an answer`,
      ),
      [],
    ]);
    expect(mail.sent).toEqual([
      {
        from: TEND_HAND,
        to: FERN.id,
        key: `ask-cleared-${id}`,
        body: `[cleared ask] ${id} — asked ${NOW.slice(11, 16)} UTC, while: choosing when refunds go out\nThe person will not answer this question and cleared it: none of its options is taken, your lean and what you assumed included. You went on assuming: nightly is fine. Reconsider what you did under that, and do not build further on it. Do not wait on an answer; ask again only if you still need one.`,
      },
    ]);
  });

  test("the letter carries the question it was about and what the Tendy is told, apart from the header", async () => {
    const abouts: MailAbout[] = [];
    const b = await bench(async (_from, to, _body, _key, about) => {
      abouts.push(about);
      return done("mailed", to);
    });
    await b.asks.dismiss(await raised(b, FERN, BLOCKS), "here");
    await settle();
    expect(abouts).toEqual([
      {
        kind: "askCleared",
        questions: ["Ship the refunds page nightly?"],
        told: [
          "The person will not answer this question and cleared it: none of its options is taken, your lean included. Do not wait on an answer, and do not go ahead as if you had one; ask again only if you still need one.",
        ],
      },
    ]);
  });

  test("an ask code raised in a Tendy's name is cleared mailing nobody, and that Tendy cannot withdraw it", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    const id = idOf(
      await b.asks.raiseAs(FERN.id, askOf(FERN, BLOCKS), "safety"),
    );
    const withdrawn = await b.asks.withdraw(handOf(FERN), id, "not needed");
    const cleared = await b.asks.dismiss(id, "here");
    await settle();
    expect([withdrawn, cleared, b.asks.open(), mail.sent]).toEqual([
      refused(
        "denied",
        `${id} was raised by Tend in quiet fern's name, so only the person clears it`,
      ),
      done("cleared", id),
      [],
      [],
    ]);
  });

  test("a toolkit's trouble raised as a Tendy's own question is that Tendy's everywhere: the person's clear tells it once, and it may withdraw one itself", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    const kept = idOf(
      await b.asks.raiseAs(FERN.id, askOf(FERN, BLOCKS), "tendy"),
    );
    const cleared = idOf(
      await b.asks.raiseAs(
        FERN.id,
        { ...askOf(FERN, BLOCKS), key: "another" },
        "tendy",
      ),
    );
    const withdrawn = await b.asks.withdraw(
      handOf(FERN),
      kept,
      "not needed now",
    );
    await b.asks.dismiss(cleared, "here");
    await settle();
    expect([
      withdrawn,
      b.asks.open(),
      mail.sent.map((one) => [one.to, one.key]),
    ]).toEqual([
      done("withdrawn", kept),
      [],
      [[FERN.id, `ask-cleared-${cleared}`]],
    ]);
  });
});

const DEMO: Showing = {
  key: "demo",
  what: "The demo of the refunds page is recorded.",
  context: "recording the refunds demo",
  at: { kind: "link", url: "https://example.com/demo.mp4" },
};

describe("a look, which calls the person to see something and asks nothing", () => {
  const lookOf = (ask: Call) => [
    ask.from,
    ask.askedBy,
    ask.key,
    ask.version,
    ask.context,
    ask.wants,
  ];

  test("a Tendy shows one by key, and showing it again under that key changes it in place as a change that calls the person again, a second change of nothing leaving it as it is; it holds up no turn and asks no question", async () => {
    const b = await bench(recording().send);
    const first = await b.asks.show(handOf(FERN), DEMO);
    const id = b.asks.open()[0]!.id;
    const same = await b.asks.show(handOf(FERN), DEMO);
    const changed = await b.asks.show(handOf(FERN), {
      ...DEMO,
      what: "The demo now shows refunds by hour.",
    });
    await b.asks.show(handOf(FERN), {
      ...DEMO,
      what: "The demo now shows refunds by hour.",
    });
    expect([first, same, changed]).toEqual([
      done("shown", id),
      done("shown", id),
      done("shown", id),
    ]);
    expect([
      b.asks.open().map(lookOf),
      b.asks.open()[0]!.changes.map((one) => [one.why, one.options]),
      b.asks.waiting(FERN.id),
      questionsOf(b.asks.open()[0]!),
    ]).toEqual([
      [
        [
          FERN.id,
          "tendy",
          "demo",
          2,
          DEMO.context,
          {
            kind: "look",
            what: "The demo now shows refunds by hour.",
            at: DEMO.at,
          },
        ],
      ],
      [[SHOWN_CHANGED, "changed"]],
      null,
      [],
    ]);
  });

  test("a look and an ask under one key are apart: neither revises the other, and messages.revise finds no ask in a look", async () => {
    const b = await bench(recording().send);
    await b.asks.show(handOf(FERN), { ...DEMO, key: "refunds" });
    const asked = await b.asks.raise(handOf(FERN), {
      ...askOf(FERN, BLOCKS),
      key: "refunds",
    });
    const revised = await b.asks.revise(handOf(FERN), {
      ...askOf(FERN, BLOCKS),
      key: "demo",
      change: "it is hourly now",
    });
    expect([
      kindOf(asked),
      revised,
      b.asks.open().map((ask) => ask.wants.kind),
    ]).toEqual([
      "queued",
      refused("invalid", NO_ASK_KEYED("demo")),
      ["look", "answer"],
    ]);
  });

  test("only a Tendy shows its own, and a page it points at must be on its board", async () => {
    const b = await bench(recording().send);
    const byPerson = await b.asks.show(PERSON, DEMO);
    const pageless = await b.asks.show(handOf(MOSS), {
      ...DEMO,
      at: { kind: "page", region: RegionId.spelled("notes") },
    });
    const paged = await b.asks.show(handOf(FERN), {
      ...DEMO,
      at: { kind: "page", region: RegionId.spelled("notes") },
    });
    expect([
      byPerson,
      pageless,
      kindOf(paged),
      b.asks.open().map((ask) => ask.from),
    ]).toEqual([
      refused("denied", LOOK_SHOWN_BY_ITS_TENDY),
      refused("invalid", ARGUMENT_WITHOUT_PAGE("notes")),
      "done",
      [FERN.id],
    ]);
  });

  test("a look the person could not open is refused to its Tendy and to a toolkit's code, and leaves the look already open as it was", async () => {
    const b = await bench(recording().send);
    await b.asks.show(handOf(FERN), DEMO);
    const at = { kind: "link", url: "javascript:alert(1)" } as const;
    const refusals = [
      await b.asks.show(handOf(FERN), { ...DEMO, at }),
      await b.asks.showAs(FERN.id, { ...DEMO, at }, "reminder"),
    ];
    expect([refusals, b.asks.open().map((one) => one.wants)]).toEqual([
      refusals.map(() => ({
        kind: "refused",
        refusal: refusal("invalid", LOOK_NEVER_OPENS(at.url)),
      })),
      [{ kind: "look", what: DEMO.what, at: DEMO.at }],
    ]);
  });

  test("the person clearing it has seen it: the Tendy gets no letter and is not resumed, and it takes no answer", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    await b.asks.show(handOf(FERN), DEMO);
    const id = b.asks.open()[0]!.id;
    const answered = await b.asks.answer(
      { ask: id, version: 1, replies: [] },
      "here",
    );
    const seen = await b.asks.dismiss(id, "here");
    await settle();
    expect([
      answered,
      seen,
      b.asks.open(),
      b.asks.answered().map((one) => [one.ask.id, one.closed]),
      mail.sent,
      b.resumed,
    ]).toEqual([
      { kind: "refused", refusal: refusal("invalid", LOOK_UNANSWERED) },
      done("cleared", id),
      [],
      [[id, "cleared"]],
      [],
      [],
    ]);
  });

  test("the person writing to the Tendy clears its looks and leaves its asks and every other Tendy's looks open", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    await b.asks.show(handOf(FERN), DEMO);
    const look = b.asks.open()[0]!.id;
    const ask = await raised(b, FERN, BLOCKS);
    await b.asks.show(handOf(MOSS), DEMO);
    const other = b.asks.open().find((one) => one.from === MOSS.id)!.id;
    await b.asks.wroteTo(FERN.id);
    await settle();
    expect([
      b.asks.open().map((one) => one.id),
      b.asks.answered().map((one) => [one.ask.id, one.closed]),
      mail.sent,
      b.resumed,
    ]).toEqual([[ask, other], [[look, "wrote"]], [], []]);
  });

  test("the person writing to the Tendy leaves its save waiting for their approval, and clears the look beside it", async () => {
    const b = await bench(recording().send);
    await b.asks.show(handOf(FERN), DEMO);
    await b.asks.show(handOf(FERN), { ...DEMO, key: SAVE_REVIEW });
    const save = b.asks.open().find((one) => one.key === SAVE_REVIEW)!.id;
    await b.asks.wroteTo(FERN.id);
    await settle();
    expect(b.asks.open().map((one) => one.id)).toEqual([save]);
  });

  test("the Tendy withdraws its own, and its looks close when it ends", async () => {
    const b = await bench(recording().send);
    await b.asks.show(handOf(FERN), DEMO);
    const id = b.asks.open()[0]!.id;
    const withdrawn = await b.asks.withdraw(
      handOf(FERN),
      id,
      "the demo was replaced",
    );
    await b.asks.show(handOf(FERN), DEMO);
    const again = b.asks.open()[0]!.id;
    b.roster.remove(FERN.id);
    await settle();
    expect([
      withdrawn,
      again === id,
      b.asks.open(),
      b.asks.kept(again)?.waiting,
    ]).toEqual([done("withdrawn", id), false, [], false]);
  });

  test("another Tendy closing a look closes it and sends its Tendy no letter", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    await b.asks.show(handOf(FERN), DEMO);
    const id = b.asks.open()[0]!.id;
    const closed = await b.asks.close(
      handOf(MOSS),
      id,
      "the demo was watched in the review",
      null,
    );
    await settle();
    expect([closed, b.asks.open(), mail.sent, b.resumed]).toEqual([
      done("closed", id),
      [],
      [],
      [],
    ]);
  });

  test("Tend shows one in a Tendy's name apart from the Tendy's own under the same key, and the Tendy cannot withdraw it", async () => {
    const b = await bench(recording().send);
    await b.asks.show(handOf(FERN), DEMO);
    const shown = await b.asks.showAs(FERN.id, DEMO, "reminder");
    const ofTend = b.asks.open().find((one) => one.askedBy === "reminder")!;
    const withdrawn = await b.asks.withdraw(handOf(FERN), ofTend.id, "seen");
    expect([shown, b.asks.open().length, withdrawn]).toEqual([
      done("shown", ofTend.id),
      2,
      refused(
        "denied",
        `${ofTend.id} was raised by Tend in quiet fern's name, so only the person clears it`,
      ),
    ]);
  });
});

describe("an ask Tend keeps in a Tendy's name, stating what it holds", () => {
  const PROPOSALS = "proposals";
  const stated = (questions: readonly Question[]) => ({
    ...askOf(FERN, BLOCKS),
    key: PROPOSALS,
    questions,
  });
  const DELETE = askOf(FERN, BLOCKS).questions[0]!;
  const KEEP = { ...DELETE, question: "Keep the refunds page?" };

  test("is raised once from what it holds, left as it is when stated the same, changed in place when what it holds changes, and closed, mailing nobody, when it holds nothing", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    await b.asks.stateAs(
      FERN.id,
      PROPOSALS,
      () => stated([DELETE]),
      "proposal",
      "keep",
    );
    const first = b.asks
      .open()
      .map((ask) => [
        ask.from,
        ask.askedBy,
        ask.key,
        ask.version,
        questionsOf(ask).map((one) => one.question),
      ]);
    await b.asks.stateAs(
      FERN.id,
      PROPOSALS,
      () => stated([DELETE]),
      "proposal",
      "keep",
    );
    const same = b.asks.open().map((ask) => ask.version);
    await b.asks.stateAs(
      FERN.id,
      PROPOSALS,
      () => stated([DELETE, KEEP]),
      "proposal",
      "keep",
    );
    const changed = b.asks
      .open()
      .map((ask) => [ask.version, questionsOf(ask).map((one) => one.question)]);
    const id = b.asks.open()[0]!.id;
    await b.asks.stateAs(FERN.id, PROPOSALS, () => null, "proposal", "keep");
    await settle();
    expect([first, same, changed]).toEqual([
      [[FERN.id, "proposal", PROPOSALS, 1, [DELETE.question]]],
      [1],
      [[2, [DELETE.question, KEEP.question]]],
    ]);
    expect([b.asks.open(), b.asks.kept(id)?.waiting, mail.sent]).toEqual([
      [],
      false,
      [],
    ]);
  });

  test("is answered by the person alone: its Tendy cannot withdraw it, and stated on an assumption it holds no turn of that Tendy", async () => {
    const b = await bench(recording().send);
    await b.asks.stateAs(
      FERN.id,
      PROPOSALS,
      () => ({
        ...stated([DELETE]),
        wait: {
          kind: "assumption",
          assumption: "nothing is done until answered",
        },
      }),
      "proposal",
      "keep",
    );
    const id = b.asks.open()[0]!.id;
    expect([
      await b.asks.withdraw(handOf(FERN), id, "not needed"),
      b.asks.waiting(FERN.id),
    ]).toEqual([
      refused(
        "denied",
        `${id} was raised by Tend in quiet fern's name, so only the person clears it`,
      ),
      null,
    ]);
  });

  test("after a restart on the same state, a settings question stated as it was is left as it is, whatever order its fields come in", async () => {
    const fake = fakeWorld(FAKE_START);
    const roster = fakeRoster([FERN, MOSS]);
    const nudge = {
      question: "Change 1 setting in Home",
      options: DELETE.options,
      several: false,
      settings: {
        kind: "garden" as const,
        garden: HOME_ID,
        rows: [
          {
            kind: "setting" as const,
            id: SettingId.spelled("pr.botNudgeAfter"),
            value: 600_000,
            now: "10 minutes",
            says: null,
          },
        ],
      },
    };
    const asStated = {
      ...askOf(FERN, BLOCKS),
      key: PROPOSALS,
      questions: [nudge],
    };
    const first = await opened(fake, roster, recording().send);
    await first.asks.stateAs(
      FERN.id,
      PROPOSALS,
      () => asStated,
      "proposal",
      "keep",
    );
    await first.asks.stop();
    await first.writer.close();
    const second = await opened(fake, roster, recording().send);
    await second.asks.stateAs(
      FERN.id,
      PROPOSALS,
      () => asStated,
      "proposal",
      "keep",
    );
    expect(
      second.asks.open().map((ask) => [ask.version, ask.changes.length]),
    ).toEqual([[1, 0]]);
  });
});

describe("when the asker ends", () => {
  test("its open asks are closed by Tend, mailing nobody, and an answer to one is refused naming the Tendy that ended", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    const id = await raised(b, FERN, BLOCKS);
    const kept = await raised(b, MOSS, BLOCKS);
    b.roster.remove(FERN.id);
    await settle();
    const answered = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [pickedReply("Nightly", "")],
      },
      "here",
    );
    expect(b.asks.open().map((ask) => ask.id)).toEqual([kept]);
    expect(answered).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "gone" },
        why: "quiet fern, which asked this question, has ended",
      },
    });
    expect(mail.sent).toEqual([]);
  });

  test("words given for an archive that did not happen are dropped, so a later end closes its asks as an end", async () => {
    const b = await bench(recording().send);
    const id = await raised(b, FERN, BLOCKS);
    b.asks.leaving(FERN.id, "its job's toolkit is not loaded");
    b.asks.stays(FERN.id);
    b.roster.remove(FERN.id);
    await settle();
    const answered = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [pickedReply("Nightly", "")],
      },
      "here",
    );
    expect(answered).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "gone" },
        why: "quiet fern, which asked this question, has ended",
      },
    });
  });
});

describe("what is kept", () => {
  test(`the newest ${ASKS_KEPT} settled asks are kept, and older ones are dropped when one settles`, async () => {
    const b = await bench(recording().send);
    const ids: CallId[] = [];
    for (let n = 0; n <= ASKS_KEPT; n += 1) {
      const id = await raised(b, FERN, BLOCKS);
      await b.asks.withdraw(handOf(FERN), id, "not needed");
      ids.push(id);
    }
    expect(partOf(b.writer, ids[0]!)).toBeNull();
    expect(partOf(b.writer, ids[1]!)).not.toBeNull();
    expect(kindOf(await b.asks.withdraw(handOf(FERN), ids[0]!, "again"))).toBe(
      "unknown",
    );
  });

  test("after a restart on the same state an open ask is listed again, and an answer whose letter was not handed to mail is handed over once when it resumes", async () => {
    const fake = fakeWorld(FAKE_START);
    const roster = fakeRoster([FERN, MOSS]);
    const first = await opened(fake, roster, failing);
    const open = await raised(first, FERN, BLOCKS);
    const answeredId = await raised(first, MOSS, BLOCKS);
    await first.asks.answer(
      {
        ask: answeredId,
        version: 1,
        replies: [pickedReply("Nightly", "")],
      },
      "here",
    );
    await settle();
    expect(reported.splice(0)).toEqual([
      `the answer to ${answeredId} was not handed to mail`,
    ]);
    await first.asks.stop();
    await first.writer.close();
    const mail = recording();
    const second = await opened(fake, roster, mail.send);
    await settle();
    const beforeResume = mail.sent.length;
    second.asks.resume();
    await settle();
    second.asks.resume();
    await settle();
    expect(second.asks.open().map((ask) => ask.id)).toEqual([open]);
    expect([beforeResume, mail.sent.map((one) => [one.to, one.key])]).toEqual([
      0,
      [[MOSS.id, `ask-answer-${answeredId}`]],
    ]);
    expect(partOf(second.writer, answeredId)).toMatchObject({
      state: { kind: "answered", letter: { handed: true } },
    });
  });
});

const SHELF = ToolkitId.spelled("shelf");

const NIGHTLY: OfferedCall = {
  tool: "shelf.nightly",
  input: { at: "midnight" },
};

const troubleOf = (from: RosterEntry): Trouble => {
  const {
    id: _id,
    from: _from,
    askedBy: _askedBy,
    version: _version,
    changes: _changes,
    argument: _argument,
    raisedAt: _raisedAt,
    wants: _wants,
    questions,
    ...rest
  } = askOf(from, BLOCKS);
  return {
    ...rest,
    questions: questions.map(
      ({ ownWords: _ownWords, settings: _settings, ...one }) => ({
        ...one,
        options: one.options.map((option, at) => ({
          ...option,
          call: at === 0 ? NIGHTLY : null,
        })),
      }),
    ),
  };
};

describe("trouble a toolkit's code shows, whose options may run its own tools", () => {
  test("a toolkit cannot open a partial decision with two roots", async () => {
    const b = await bench(recording().send);
    const answer = await b.asks.raiseFor(
      SHELF,
      FERN.id,
      {
        ...troubleOf(FERN),
        visual: 'root = Text("Evidence")\nroot = Text("Risks")',
      },
      "garden",
    );
    expect(kindOf(answer)).toBe("invalid");
    expect(b.asks.open()).toHaveLength(0);
  });
  test("after a restart on the same state, the option the person picks runs its tool for the Tendy it was raised as; a refused run leaves the ask open saying why, and the answer then goes to the Tendy as any other", async () => {
    const fake = fakeWorld(FAKE_START);
    const roster = fakeRoster([FERN, MOSS]);
    const first = await opened(fake, roster, recording().send);
    const visual = 'Text("All shelves were still readable after rollback.")';
    const id = idOf(
      await first.asks.raiseFor(
        SHELF,
        FERN.id,
        { ...troubleOf(FERN), visual },
        "tendy",
      ),
    );
    const listed = first.asks.open().map((ask) => questionsOf(ask)[0]!.options);
    await first.asks.stop();
    await first.writer.close();
    const mailer = recording();
    const second = await opened(fake, roster, mailer.send);
    expect(answersOf(second.asks.open()[0]!.wants)?.argument).toEqual({
      kind: "visual",
      statements: visual,
    });
    second.runs.push(async () => refused("invalid", "the shelf is jammed"));
    const jammed = await second.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [pickedReply("Nightly", "")],
      },
      "here",
    );
    const stillOpen = second.asks.open().map((ask) => ask.id);
    const hourly = await second.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [pickedReply("Hourly", "")],
      },
      "here",
    );
    await settle();
    const expected: [
      readonly (readonly CallOption[])[],
      AnswerRead,
      readonly CallId[],
      AnswerRead["kind"],
      Bench["picked"],
      readonly TendyId[],
    ] = [
      [askOf(FERN, BLOCKS).questions[0]!.options],
      { kind: "refused", refusal: refusal("invalid", "the shelf is jammed") },
      [id],
      "answered",
      [{ tendy: FERN.id, toolkit: SHELF, call: NIGHTLY, words: "" }],
      [FERN.id],
    ];
    expect([
      listed,
      jammed,
      stillOpen,
      hourly.kind,
      second.picked,
      mailer.sent.map((one) => one.to),
    ]).toEqual(expected as never);
  });

  test("a toolkit action without a default option cannot be saved as a draft", async () => {
    const b = await bench(recording().send);
    const id = idOf(
      await b.asks.raiseFor(SHELF, FERN.id, troubleOf(FERN), "tendy"),
    );
    const store = storedOn(b.writer, b.fake.clock, (doc) => [
      openQuestionsIn(doc),
    ]);
    const result = await store.write(choiceKey(id), {
      revision: 1,
      picks: [[0]],
    });
    expect(result.kind).toBe("refused");
    expect(b.picked).toEqual([]);
  });

  const leavable = (): Trouble => {
    const trouble = troubleOf(FERN);
    return {
      ...trouble,
      questions: trouble.questions.map((one) => ({
        ...one,
        options: one.options.map((option, at) =>
          at === 0 ? { ...option, whenLeft: true as const } : option,
        ),
      })),
    };
  };

  test.each(["here", "linked"] as const)(
    "a card closed from %s keeps what that picked as said there",
    async (from) => {
      const b = await bench(recording().send);
      const id = idOf(
        await b.asks.raiseFor(SHELF, FERN.id, leavable(), "garden"),
      );
      await b.asks.dismiss(id, from);
      await settle();
      expect(
        b.kept.flatMap(({ picks }) => picks.map((pick) => pick.how.from)),
      ).toEqual([from]);
    },
  );

  test.each(["closed", "past its time", "past its time while Tend was off"])(
    "a card %s runs the option that stands for leaving it, and is kept as what became of it",
    async (how) => {
      const fake = fakeWorld(FAKE_START);
      const roster = fakeRoster([FERN, MOSS]);
      const mailer = recording();
      let b = await opened(fake, roster, mailer.send);
      await b.asks.resume();
      const id = idOf(
        await b.asks.raiseFor(SHELF, FERN.id, leavable(), "garden"),
      );
      if (how === "closed")
        expect((await b.asks.dismiss(id, "here")).kind).toBe("done");
      else {
        if (how !== "past its time") {
          await b.asks.stop();
          await b.writer.close();
        }
        fake.clock.advance(30 * 24 * 60 * 60 * 1000);
        if (how !== "past its time") {
          b = await opened(fake, roster, mailer.send);
          fake.clock.advance(1);
          await settle();
          expect(b.picked).toEqual([]);
          await b.asks.resume();
          fake.clock.advance(1);
        }
      }
      await settle();
      expect(b.picked).toEqual([
        { tendy: FERN.id, toolkit: SHELF, call: NIGHTLY, words: "" },
      ]);
      expect(b.asks.open()).toEqual([]);
      expect(b.late).toEqual([]);
      const isAnswer = how === "closed";
      expect(b.asks.answered()).toMatchObject([
        isAnswer
          ? {
              closed: "answered",
              replies: [{ kind: "picked", labels: ["Nightly"] }],
            }
          : { closed: "left", replies: [] },
      ]);
      expect(b.kept).toHaveLength(isAnswer ? 1 : 0);
      expect(mailer.sent).toHaveLength(1);
      expect(mailer.sent[0]!.body).toContain("→ Nightly");
      expect(mailer.sent[0]!.body.includes("did not answer in time")).toBe(
        !isAnswer,
      );
    },
  );

  test("a snoozed garden's card waits for the wake, over a restart too, and then has a day", async () => {
    const DAY = 24 * 60 * 60 * 1000;
    const fake = fakeWorld(FAKE_START);
    const roster = fakeRoster([FERN, MOSS]);
    let isAsleep = false;
    const wakes = () => (isAsleep ? { name: "Fern", when: "Monday" } : null);
    const turns = (asleep: boolean) => {
      isAsleep = asleep;
      roster.put(FERN);
    };
    const start = async () => {
      const b = await opened(fake, roster, recording().send, programs(), wakes);
      await b.asks.resume();
      return b;
    };
    const passes = async (ms: number) => {
      fake.clock.advance(ms);
      await settle();
    };
    let b = await start();
    const id = idOf(
      await b.asks.raiseFor(SHELF, FERN.id, leavable(), "garden"),
    );
    await passes(DAY / 2);
    turns(true);
    await passes(3 * DAY);
    lives.splice(0).forEach((life) => life.abort());
    await b.asks.stop();
    await b.writer.close();
    b = await start();
    await passes(3 * DAY);
    expect(b.asks.open().map((ask) => ask.id)).toEqual([id]);
    turns(false);
    await settle();
    await passes(DAY - 1);
    expect(b.asks.open().map((ask) => ask.id)).toEqual([id]);
    await passes(1);
    expect(b.asks.open()).toEqual([]);
    expect(b.picked).toHaveLength(1);
  });

  test("a card whose leaving is an answer offers no words of their own, and a reply in words or none counts as leaving it", async () => {
    for (const reply of [
      { kind: "words", words: "never for this one" },
      { kind: "skipped", words: "" },
    ] as const) {
      const mailer = recording();
      const b = await bench(mailer.send);
      const id = idOf(
        await b.asks.raiseFor(SHELF, FERN.id, leavable(), "garden"),
      );
      expect(questionsOf(b.asks.open()[0]!)[0]!.ownWords).toBe("none");
      const read = await b.asks.answer(
        {
          ask: id,
          version: 1,
          replies: [reply],
        },
        "here",
      );
      expect(read.kind).toBe("answered");
      await settle();
      expect(b.picked).toEqual([
        {
          tendy: FERN.id,
          toolkit: SHELF,
          call: NIGHTLY,
          words: reply.words,
        },
      ]);
      expect(b.asks.answered()[0]!.replies).toEqual([
        { kind: "picked", labels: ["Nightly"], words: reply.words },
      ]);
      expect(mailer.sent[0]!.body).toContain(reply.words);
    }
  });

  describe("a card that names whom it is for", () => {
    const TELL = { tool: "shelf.tell", input: { of: "Nightly" } } as const;
    const forMoss = (): Trouble => ({
      ...leavable(),
      whenGone: { tendies: [MOSS.id], call: TELL },
    });

    test("closes once one of them has ended, over a restart too, and its toolkit is told", async () => {
      for (const isOff of [false, true]) {
        const fake = fakeWorld(FAKE_START);
        const roster = fakeRoster([FERN, MOSS]);
        let b = await opened(fake, roster, recording().send);
        await b.asks.resume();
        idOf(await b.asks.raiseFor(SHELF, FERN.id, forMoss(), "garden"));
        if (isOff) {
          lives.splice(0).forEach((life) => life.abort());
          await b.asks.stop();
          await b.writer.close();
        }
        roster.remove(MOSS.id);
        if (isOff) {
          b = await opened(fake, roster, recording().send);
          expect(b.gone).toEqual([]);
          await b.asks.resume();
        }
        await settle();
        expect(b.asks.open()).toEqual([]);
        expect(b.gone).toEqual([{ toolkit: SHELF, call: TELL }]);
        expect(b.picked).toEqual([]);
        expect(b.asks.answered()).toEqual([]);
      }
    });

    test("closes once the Tendy it was raised for has ended, whoever else it names", async () => {
      const roster = fakeRoster([FERN, MOSS]);
      const b = await opened(fakeWorld(FAKE_START), roster, recording().send);
      await b.asks.resume();
      idOf(await b.asks.raiseFor(SHELF, FERN.id, forMoss(), "garden"));
      roster.remove(FERN.id);
      await settle();
      expect(b.asks.open()).toEqual([]);
      expect(b.gone).toEqual([{ toolkit: SHELF, call: TELL }]);
    });

    test("an answer under way when one of them ends is carried out first, and one that is refused then closes the card", async () => {
      for (const isRefused of [false, true]) {
        const fake = fakeWorld(FAKE_START);
        const roster = fakeRoster([FERN, MOSS]);
        const b = await opened(fake, roster, recording().send);
        await b.asks.resume();
        const id = idOf(
          await b.asks.raiseFor(SHELF, FERN.id, forMoss(), "garden"),
        );
        b.runs.push(async () => {
          roster.remove(MOSS.id);
          return isRefused
            ? refused("gone", "it has ended")
            : done("ran", "nightly");
        });
        const read = await b.asks.answer(
          {
            ask: id,
            version: 1,
            replies: [pickedReply("Nightly", "")],
          },
          "here",
        );
        await settle();
        expect(read.kind).toBe(isRefused ? "refused" : "answered");
        expect(b.gone).toHaveLength(isRefused ? 1 : 0);
        expect(b.asks.open()).toEqual([]);
      }
    });
  });

  test("no Tendy withdraws, closes or rewords a card whose leaving is an answer", async () => {
    const b = await bench(recording().send);
    const id = idOf(
      await b.asks.raiseFor(SHELF, FERN.id, leavable(), "garden"),
    );
    const { context, questions, wait, holdsUp, key, answerBy } = leavable();
    const answers = [
      await b.asks.withdraw(handOf(FERN), id, "found it"),
      await b.asks.close(handOf(FERN), id, "found it", null),
      await b.asks.close(handOf(MOSS), id, "it is stale", null),
      await b.asks.revise(handOf(FERN), {
        context: `${context} It is safe.`,
        questions,
        wait,
        holdsUp,
        key,
        answerBy,
        argument: { kind: "none" },
        change: "clearer",
      }),
    ];
    expect(answers.map(({ kind }) => kind)).toEqual(
      answers.map(() => "refused"),
    );
    expect(b.asks.open()).toMatchObject([{ id, version: 1, context }]);
    expect(b.picked).toEqual([]);
  });

  test("a card whose leaving could not be carried out stays, past its time", async () => {
    const b = await bench(recording().send);
    await b.asks.resume();
    const id = idOf(
      await b.asks.raiseFor(SHELF, FERN.id, leavable(), "garden"),
    );
    const jams = async () => refused("invalid", "the shelf is jammed");
    b.runs.push(jams, jams);
    expect((await b.asks.dismiss(id, "here")).kind).toBe("refused");
    b.fake.clock.advance(30 * 24 * 60 * 60 * 1000);
    await settle();
    expect(b.asks.open().map((ask) => ask.id)).toEqual([id]);
    expect(b.late).toEqual([id]);
    expect(reported.splice(0)).toEqual([
      `${id} was left past its time, and what that picks was not run`,
    ]);
  });

  test("a picked tool that settles asks while it runs never waits on the answer it runs for: the ask it answers is settled by nobody else meanwhile, so the Tendy hears what the person picked", async () => {
    const mailer = recording();
    const b = await bench(mailer.send);
    const id = idOf(
      await b.asks.raiseFor(SHELF, FERN.id, troubleOf(FERN), "tendy"),
    );
    const other = idOf(
      await b.asks.raiseFor(SHELF, FERN.id, troubleOf(FERN), "tendy"),
    );
    const meanwhile: (AnswerRead | Answer)[] = [];
    const blocking: (CallId | undefined)[] = [];
    b.runs.push(async () => {
      blocking.push(b.asks.waiting(FERN.id)?.ask);
      meanwhile.push(
        await b.asks.answer(
          {
            ask: id,
            version: 1,
            replies: [pickedReply("Hourly", "")],
          },
          "here",
        ),
      );
      meanwhile.push(
        await b.asks.close(handOf(MOSS), other, "the shelf is done", null),
      );
      blocking.push(b.asks.waiting(FERN.id)?.ask);
      meanwhile.push(await b.asks.withdraw(PERSON, id, ""));
      meanwhile.push(
        await b.asks.close(handOf(MOSS), id, "the shelf is done", null),
      );
      return done("ran", "shelf.nightly");
    });
    const answered = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [pickedReply("Nightly", "")],
      },
      "here",
    );
    await settle();
    const underWay = {
      kind: "refused" as const,
      refusal: refusal("invalid", ANSWER_UNDER_WAY),
    };
    expect([blocking, b.asks.waiting(FERN.id)]).toEqual([[id, id], null]);
    expect([
      answered.kind,
      meanwhile,
      b.asks.open(),
      mailer.sent.map((one) => [one.to, one.key]),
    ]).toEqual([
      "answered",
      [underWay, done("closed", other), underWay, underWay],
      [],
      [
        [FERN.id, `ask-closed-${other}`],
        [FERN.id, `ask-answer-${id}`],
      ],
    ]);
  });

  test("raised again in the garden's name by the same toolkit under the same key while it is open, it answers the open ask and opens no second; another toolkit, a Tendy's own trouble or a reminder under that key opens its own, and once it is settled it opens a new one", async () => {
    const b = await bench(recording().send);
    const shelf = { ...troubleOf(FERN), key: "the shelf" };
    const id = idOf(await b.asks.raiseFor(SHELF, FERN.id, shelf, "garden"));
    const again = await b.asks.raiseFor(SHELF, FERN.id, shelf, "garden");
    const otherKey = idOf(
      await b.asks.raiseFor(
        SHELF,
        FERN.id,
        { ...shelf, key: "another shelf" },
        "garden",
      ),
    );
    const otherAsker = idOf(
      await b.asks.raiseFor(SHELF, MOSS.id, shelf, "garden"),
    );
    const otherToolkit = idOf(
      await b.asks.raiseFor(
        ToolkitId.spelled("crate"),
        FERN.id,
        shelf,
        "garden",
      ),
    );
    const reminder = idOf(
      await b.asks.raiseAs(
        FERN.id,
        { ...askOf(FERN, BLOCKS), key: "the shelf" },
        "reminder",
      ),
    );
    const openBefore = b.asks.open().map((ask) => ask.id);
    await b.asks.withdraw(PERSON, id, "");
    const after = idOf(await b.asks.raiseFor(SHELF, FERN.id, shelf, "garden"));
    expect([
      again,
      openBefore,
      b.asks.open().map((ask) => ask.id),
      after === id,
    ]).toEqual([
      {
        kind: "queued",
        condition: {
          waitsFor: "the person to answer",
          on: { kind: "asks", asks: [id] },
        },
      },
      [id, otherKey, otherAsker, otherToolkit, reminder],
      [otherKey, otherAsker, otherToolkit, reminder, after],
      false,
    ]);
  });

  test("trouble a Tendy shows as itself opens an ask for every raise, even under a key it already has open", async () => {
    const b = await bench(recording().send);
    const shelf = { ...troubleOf(FERN), key: "the shelf" };
    const first = idOf(await b.asks.raiseFor(SHELF, FERN.id, shelf, "tendy"));
    const second = idOf(await b.asks.raiseFor(SHELF, FERN.id, shelf, "tendy"));
    expect([first === second, b.asks.open().map((ask) => ask.id)]).toEqual([
      false,
      [first, second],
    ]);
  });

  test("a pick after the Tendy it was raised as ended runs nothing", async () => {
    const b = await bench(recording().send);
    const id = idOf(
      await b.asks.raiseFor(SHELF, FERN.id, troubleOf(FERN), "tendy"),
    );
    b.roster.remove(FERN.id);
    await settle();
    const answered = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [pickedReply("Nightly", "")],
      },
      "here",
    );
    expect([answered.kind, b.picked]).toEqual(["refused", []]);
  });
});

describe("a Tendy that waits on the person", () => {
  test("is waiting on its oldest open ask that blocks, from when it was raised; an assumption does not hold it", async () => {
    const b = await bench(recording().send);
    await raised(b, FERN, { kind: "assumption", assumption: "nightly" });
    b.fake.clock.advance(1_000);
    const blocking = await raised(b, FERN, BLOCKS);
    b.fake.clock.advance(1_000);
    await raised(b, FERN, BLOCKS);
    await raised(b, MOSS, { kind: "assumption", assumption: "hourly" });
    expect([b.asks.waiting(FERN.id), b.asks.waiting(MOSS.id)]).toEqual([
      {
        ask: blocking,
        since: new Date(FAKE_START + 1_000).toISOString(),
        program: false,
      },
      null,
    ]);
  });
});

const YES_NO = [
  { label: "Yes", description: "go on", recommended: true },
  { label: "No", description: "stop", recommended: false },
];

const programAsked = (id: string, deadlineMs: number | null): Asked => ({
  id: askedId(id),
  title: "Claude Code asks",
  questions: [
    { words: "Go on?", options: YES_NO, several: false, ownWords: "none" },
    {
      words: "Which checks?",
      options: [
        { label: "Unit", description: "", recommended: false },
        { label: "Browser", description: "", recommended: false },
      ],
      several: true,
      ownWords: "shown",
    },
    {
      words: "Your npm token?",
      options: [],
      several: false,
      ownWords: "masked",
    },
  ],
  deadlineMs,
});

const FITS: AskAnswer = {
  kind: "replies",
  replies: [
    { kind: "picked", labels: ["Yes"] },
    { kind: "picked", labels: ["Unit", "Browser"] },
    { kind: "words", words: "npm_s3cret_token" },
  ],
};

const fromProgram = async (
  b: Bench,
  by: RosterEntry,
  asked: Asked,
): Promise<CallId> => {
  const before = new Set(b.asks.open().map((ask) => ask.id));
  b.programs.feed(by, { kind: "asked", asked });
  for (let tick = 0; tick < 100; tick += 1) {
    const raised = b.asks.open().find((ask) => !before.has(ask.id));
    if (raised !== undefined) return raised.id;
    await settle();
  }
  throw new Error("the program's question was not kept");
};

const repliesOf = (answer: AskAnswer): Answering["replies"] =>
  answer.kind === "replies"
    ? answer.replies.map((reply) =>
        reply.kind === "picked" ? { ...reply, words: "" } : reply,
      )
    : [];

describe("a question a Tendy's program asks", () => {
  test("waiting follows program priority, handoff, answers and withdrawal without changing other Tendies", async () => {
    const b = await bench(recording().send);
    expect(b.asks.waiting(FERN.id)).toBeNull();
    const own = await raised(b, FERN, BLOCKS);
    const other = await raised(b, MOSS, BLOCKS);
    expect(b.asks.waiting(FERN.id)?.ask).toBe(own);
    const program = await fromProgram(
      b,
      FERN,
      programAsked("toolu_priority", null),
    );
    expect(b.asks.waiting(FERN.id)?.ask).toBe(program);
    b.asks.gave(FERN.id);
    expect([b.asks.waiting(FERN.id), b.asks.waiting(MOSS.id)?.ask]).toEqual([
      null,
      other,
    ]);
    await b.asks.took(FERN.id);
    expect(b.asks.waiting(FERN.id)?.ask).toBe(program);
    await b.asks.answer(
      { ask: program, version: 1, replies: repliesOf(FITS) },
      "here",
    );
    expect(b.asks.waiting(FERN.id)?.ask).toBe(own);
    await b.asks.withdraw(handOf(FERN), own, "found it");
    expect([b.asks.waiting(FERN.id), b.asks.waiting(MOSS.id)?.ask]).toEqual([
      null,
      other,
    ]);
  });

  test("is kept as an ask from that Tendy, asked by its program, that blocks, due an hour after it was raised, and the Tendy waits on it before its own older ask", async () => {
    const b = await bench(recording().send);
    const own = await raised(b, FERN, BLOCKS);
    b.fake.clock.advance(1_000);
    const id = await fromProgram(b, FERN, programAsked("toolu_1", null));
    const raisedAt = new Date(FAKE_START + 1_000).toISOString();
    expect(b.asks.open().find((ask) => ask.id === id)).toEqual({
      id,
      from: FERN.id,
      askedBy: "program",
      key: null,
      version: 1,
      changes: [],
      context: "Claude Code asks",
      wants: {
        kind: "answer",
        questions: [
          {
            question: "Go on?",
            options: [
              { label: "Yes", consequence: "go on", lean: true, whole: null },
              { label: "No", consequence: "stop", lean: false, whole: null },
            ],
            several: false,
            ownWords: "none",
            settings: null,
          },
          {
            question: "Which checks?",
            options: [
              { label: "Unit", consequence: "", lean: false, whole: null },
              { label: "Browser", consequence: "", lean: false, whole: null },
            ],
            several: true,
            ownWords: "shown",
            settings: null,
          },
          {
            question: "Your npm token?",
            options: [],
            several: false,
            ownWords: "masked",
            settings: null,
          },
        ],
        wait: { kind: "blocks" },
        holdsUp: null,
        overdue: false,
        argument: { kind: "none" },
        answerBy: new Date(FAKE_START + 1_000 + 3_600_000).toISOString(),
      },
      raisedAt,
    });
    expect([own === id, b.asks.waiting(FERN.id)]).toEqual([
      false,
      { ask: id, since: raisedAt, program: true },
    ]);
  });

  test("is answered to the program under its own id and never mailed; the masked words are absent from the state document and the answer says they were withheld", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    const id = await fromProgram(b, FERN, programAsked("toolu_2", null));
    const read = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: repliesOf(FITS),
      },
      "here",
    );
    await settle();
    const kept: readonly KeptReply[] = [
      { kind: "picked", labels: ["Yes"], words: "" },
      { kind: "picked", labels: ["Unit", "Browser"], words: "" },
      { kind: "withheld" },
    ];
    expect(read).toEqual({
      kind: "answered",
      answered: {
        ask: id,
        by: "person",
        at: NOW,
        replies: kept,
      },
    });
    expect(b.programs.handed).toEqual([
      { tendy: FERN.id, asked: "toolu_2", answer: FITS },
    ]);
    expect([b.asks.open(), mail.sent, b.asks.waiting(FERN.id)]).toEqual([
      [],
      [],
      null,
    ]);
    expect(partOf(b.writer, id)).toMatchObject({
      programId: "toolu_2",
      state: { kind: "handed", replies: kept },
    });
    expect(
      JSON.stringify(
        b.writer
          .doc()
          .keys()
          .map((key) => b.writer.doc().part(key)),
      ),
    ).not.toContain("npm_s3cret_token");
  });

  test("an answer that does not fit is refused in words before the program hears it, and the ask stays open", async () => {
    const b = await bench(recording().send);
    const id = await fromProgram(b, FERN, programAsked("toolu_3", null));
    const wrong = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [
          pickedReply("Maybe", ""),
          pickedReply("Unit", ""),
          { kind: "words", words: "t" },
        ],
      },
      "here",
    );
    const short = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [pickedReply("Yes", "")],
      },
      "here",
    );
    expect([wrong, short]).toEqual([
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: '"Maybe" is not an option of "Go on?": pick Yes, No',
        },
      },
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: "it asks 3 questions, so it takes 3 replies, not 1",
        },
      },
    ]);
    expect([b.programs.handed, b.asks.open().map((ask) => ask.id)]).toEqual([
      [],
      [id],
    ]);
  });

  test("a question that takes words as well as one of its options takes words under each option, and a pick with words reaches the program as the option and the words", async () => {
    const b = await bench(recording().send);
    const asked: Asked = {
      id: askedId("toolu_under"),
      title: "Claude Code asks",
      questions: [
        {
          words: "When?",
          options: [
            { label: "Nightly", description: "", recommended: false },
            { label: "Hourly", description: "", recommended: false },
          ],
          several: false,
          ownWords: "shown",
        },
      ],
      deadlineMs: null,
    };
    const id = await fromProgram(b, FERN, asked);
    expect(
      b.asks
        .open()
        .flatMap((ask) => questionsOf(ask).map((one) => one.ownWords)),
    ).toEqual(["each option"]);
    await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [pickedReply("Nightly", "after the backup ends")],
      },
      "here",
    );
    expect(b.programs.handed).toEqual([
      {
        tendy: FERN.id,
        asked: "toolu_under",
        answer: {
          kind: "replies",
          replies: [{ kind: "words", words: "Nightly: after the backup ends" }],
        },
      },
    ]);
  });

  test("a program's question that takes words may be skipped or answered in the person's own words, and the program hears either as words", async () => {
    const b = await bench(recording().send);
    const question = {
      words: "When?",
      options: [{ label: "Nightly", description: "", recommended: false }],
      several: false,
      ownWords: "shown" as const,
    };
    const asked: Asked = {
      id: askedId("toolu_aside"),
      title: "Claude Code asks",
      questions: [question, { ...question, words: "Where?" }],
      deadlineMs: null,
    };
    const id = await fromProgram(b, FERN, asked);
    await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [
          { kind: "skipped", words: "" },
          { kind: "words", words: "on the devbox" },
        ],
      },
      "here",
    );
    expect(b.programs.handed.map((one) => one.answer)).toEqual([
      {
        kind: "replies",
        replies: [
          { kind: "words", words: "The person skipped this question." },
          { kind: "words", words: "on the devbox" },
        ],
      },
    ]);
  });

  test("words under an option of a question that takes its options alone are refused by the program, and the ask stays open", async () => {
    const b = await bench(recording().send);
    const id = await fromProgram(b, FERN, programAsked("toolu_alone", null));
    const under = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [
          pickedReply("Yes", "only today"),
          pickedReply("Unit", ""),
          { kind: "words", words: "t" },
        ],
      },
      "here",
    );
    expect([under, b.asks.open().map((ask) => ask.id)]).toEqual([
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: '"Go on?" takes one of its options, not your own words',
        },
      },
      [id],
    ]);
  });

  test("a refusal from the program is the answer's refusal and the ask stays open; a program that no longer waits settles it in its words", async () => {
    const b = await bench(recording().send);
    const id = await fromProgram(b, FERN, programAsked("toolu_4", null));
    b.programs.takes.push(
      {
        kind: "refused",
        why: 'The field "priority" takes a whole number, not "high".',
      },
      {
        kind: "not-waiting",
        why: "Claude Code no longer waits on the question toolu_4",
      },
    );
    const refusedByProgram = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: repliesOf(FITS),
      },
      "here",
    );
    const stillOpen = b.asks.open().map((ask) => ask.id);
    const gone = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: repliesOf(FITS),
      },
      "here",
    );
    const again = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: repliesOf(FITS),
      },
      "here",
    );
    expect([refusedByProgram, stillOpen]).toEqual([
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: 'The field "priority" takes a whole number, not "high".',
        },
      },
      [id],
    ]);
    expect([gone, again, b.asks.open()]).toEqual([
      {
        kind: "refused",
        refusal: {
          kind: { kind: "gone" },
          why: "Claude Code no longer waits on the question toolu_4",
        },
      },
      {
        kind: "refused",
        refusal: {
          kind: { kind: "gone" },
          why: "this question is closed: Claude Code no longer waits on the question toolu_4",
        },
      },
      [],
    ]);
  });

  test.each(["here", "linked"] as const)(
    "is kept as answered from %s, where the person picked",
    async (from) => {
      const b = await bench(recording().send);
      const id = await fromProgram(b, FERN, programAsked("toolu_6", null));
      await b.asks.answer(
        { ask: id, version: 1, replies: repliesOf(FITS) },
        from,
      );
      await settle();
      expect(
        b.kept.flatMap(({ picks }) => picks.map((pick) => pick.how.from)),
      ).toEqual([from, from]);
    },
  );

  test("is dismissed to the program and settled, and a program that refuses the dismissal keeps it open", async () => {
    const b = await bench(recording().send);
    const own = await raised(b, FERN, BLOCKS);
    const id = await fromProgram(b, FERN, programAsked("toolu_5", null));
    b.programs.takes.push({ kind: "refused", why: "not now" });
    const refusedByProgram = await b.asks.dismiss(id, "here");
    const dismissed = await b.asks.dismiss(id, "here");
    const again = await b.asks.dismiss(id, "here");
    expect([refusedByProgram, dismissed]).toEqual([
      refused("invalid", "not now"),
      done("dismissed", id),
    ]);
    expect([again, b.programs.handed.map((one) => one.answer)]).toEqual([
      refused("gone", `${id} was dismissed at ${NOW}`),
      [{ kind: "dismissed" }, { kind: "dismissed" }],
    ]);
    expect(b.asks.open().map((ask) => ask.id)).toEqual([own]);
  });

  test("is settled when its program takes it back, saying which way: the program, the turn's end, the exit or a stop", async () => {
    const b = await bench(recording().send);
    const ways: readonly TakenBack[] = [
      "program",
      "turn-ended",
      "exited",
      "stopped",
    ];
    const settled: unknown[] = [];
    for (const because of ways) {
      const id = await fromProgram(
        b,
        FERN,
        programAsked(`toolu_${because}`, null),
      );
      b.programs.feed(MOSS, {
        kind: "ask-taken-back",
        id: askedId(`toolu_${because}`),
        because,
      });
      b.programs.feed(FERN, {
        kind: "ask-taken-back",
        id: askedId(`toolu_${because}`),
        because,
      });
      await settle();
      const answer = await b.asks.answer(
        {
          ask: id,
          version: 1,
          replies: repliesOf(FITS),
        },
        "here",
      );
      settled.push(
        answer.kind === "refused" ? answer.refusal.why : answer.kind,
      );
    }
    expect(settled).toEqual(
      ways.map((because) =>
        expect.stringContaining(`is closed: ${TAKEN_BACK[because]}`),
      ),
    );
    expect([b.asks.open(), b.programs.handed]).toEqual([[], []]);
  });

  test("a deadline from the program dismisses it to the program on the injected clock, and the ask is due at that deadline", async () => {
    const b = await bench(recording().send);
    const id = await fromProgram(b, FERN, programAsked("toolu_6", 30_000));
    expect(answersOf(b.asks.open()[0]!.wants)?.answerBy).toBe(
      new Date(FAKE_START + 30_000).toISOString(),
    );
    b.fake.clock.advance(29_999);
    await settle();
    const before = b.programs.handed.length;
    b.fake.clock.advance(1);
    await settle();
    const answer = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: repliesOf(FITS),
      },
      "here",
    );
    expect([before, b.programs.handed]).toEqual([
      0,
      [{ tendy: FERN.id, asked: "toolu_6", answer: { kind: "dismissed" } }],
    ]);
    expect(answer).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "gone" },
        why: `this question is closed: ${PAST_DEADLINE}`,
      },
    });
  });

  test("words said now dismiss every open question of that Tendy's program, and none of another's or its own asks", async () => {
    const b = await bench(recording().send);
    const own = await raised(b, FERN, BLOCKS);
    const id = await fromProgram(b, FERN, programAsked("toolu_7", null));
    const other = await fromProgram(b, MOSS, programAsked("toolu_8", null));
    await b.asks.dismissAll(FERN.id, SAID_INSTEAD);
    const answer = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: repliesOf(FITS),
      },
      "here",
    );
    expect(b.asks.open().map((ask) => ask.id)).toEqual([own, other]);
    expect([b.programs.handed, answer]).toEqual([
      [{ tendy: FERN.id, asked: "toolu_7", answer: { kind: "dismissed" } }],
      {
        kind: "refused",
        refusal: {
          kind: { kind: "gone" },
          why: `this question is closed: ${SAID_INSTEAD}`,
        },
      },
    ]);
  });

  test("a question still open when Tend starts again is settled at once, since no turn is left waiting on it, and a Tendy's own open ask is kept", async () => {
    const fake = fakeWorld(FAKE_START);
    const roster = fakeRoster([FERN, MOSS]);
    const first = await opened(fake, roster, recording().send);
    const own = await raised(first, FERN, BLOCKS);
    const id = await fromProgram(first, FERN, programAsked("toolu_9", 60_000));
    await first.asks.stop();
    await first.writer.close();
    lives.splice(0).forEach((life) => life.abort());
    const second = await opened(fake, roster, recording().send);
    fake.clock.advance(60_000);
    await settle();
    expect(second.asks.open().map((ask) => ask.id)).toEqual([own]);
    expect(partOf(second.writer, id)).toMatchObject({
      state: { kind: "settled", why: STARTED_AGAIN },
    });
    expect([first.programs.handed, second.programs.handed]).toEqual([[], []]);
  });
});

describe("an answer that holds hidden words", () => {
  const at = new Date(FAKE_START).toISOString();
  const asked: Call = {
    id: CallId.spelled("ask-far"),
    from: FERN.id,
    askedBy: "program",
    key: null,
    version: 1,
    changes: [],
    context: "Pi asks",
    wants: {
      kind: "answer",
      questions: [
        {
          question: "Go on?",
          options: [
            { label: "Yes", consequence: "", lean: false, whole: null },
          ],
          several: false,
          ownWords: "shown",
          settings: null,
        },
        {
          question: "Your npm token?",
          options: [],
          several: false,
          ownWords: "masked",
          settings: null,
        },
      ],
      wait: { kind: "blocks" },
      holdsUp: null,
      overdue: false,
      argument: { kind: "none" },
      answerBy: at,
    },
    raisedAt: at,
  };

  test("a linked answer checks every member before writing it down, including a masked reply past the anchor's last question", () => {
    const map = { name: "Shared", garden: HOME_ID, after: null };
    const parent = { ...askOf(FERN, BLOCKS), map };
    const after = {
      ask: parent.id,
      version: parent.version,
      question: 1,
      option: "Nightly",
    };
    const child: Call = {
      ...asked,
      from: MOSS.id,
      askedBy: "tendy",
      map: { ...map, after },
      wants: {
        ...answersOf(asked.wants)!,
        questions: [questionsOf(asked)[1]!],
      },
    };
    const answer = {
      ask: parent.id,
      version: parent.version,
      together: [parent, child].map((one) => ({
        ask: one.id,
        version: one.version,
      })),
      replies: [
        pickedReply("Nightly", ""),
        { kind: "words" as const, words: "hidden text" },
      ],
    };
    expect([
      unwrittenAnswer([parent], answer),
      unwrittenAnswer([parent, child], answer),
      unwrittenAnswer([parent, { ...child, wants: parent.wants }], answer),
    ]).toEqual(["unlisted", "hidden", null]);
  });
  test("is never written down with words for a masked question or to an ask no longer listed; picks and words for a shown question are", () => {
    const answering = (
      ask: string,
      replies: Answering["replies"],
    ): Answering => ({ ask: CallId.spelled(ask), version: 1, replies });
    expect([
      unwrittenAnswer(
        [asked],
        answering("ask-far", [
          pickedReply("Yes", ""),
          { kind: "words", words: "npm_x" },
        ]),
      ),
      unwrittenAnswer(
        [asked],
        answering("ask-far", [
          { kind: "words", words: "go" },
          { kind: "picked", labels: [], words: "" },
        ]),
      ),
      unwrittenAnswer(
        [asked],
        answering("ask-other", [
          pickedReply("Yes", ""),
          { kind: "words", words: "npm_x" },
        ]),
      ),
    ]).toEqual(["hidden", null, "unlisted"]);
  });
});

describe("the asks the person answered", () => {
  test("are listed newest first with when and what he answered, each pick with the words under it, a program's masked words as withheld, one he cleared as cleared, and never one withdrawn, closed or still open", async () => {
    const b = await bench(recording().send);
    const picked = await raised(b, FERN, BLOCKS);
    await b.asks.answer(
      {
        ask: picked,
        version: 1,
        replies: [pickedReply("Hourly", "after the backup ends")],
      },
      "here",
    );
    b.fake.clock.advance(60_000);
    const program = await fromProgram(b, FERN, programAsked("toolu_9", null));
    await b.asks.answer(
      { ask: program, version: 1, replies: repliesOf(FITS) },
      "here",
    );
    const withdrawn = await raised(b, FERN, BLOCKS);
    await b.asks.withdraw(handOf(FERN), withdrawn, "found it");
    const closed = await raised(b, FERN, BLOCKS);
    await b.asks.close(handOf(MOSS), closed, "answered in the thread", null);
    const dismissed = await fromProgram(
      b,
      FERN,
      programAsked("toolu_10", null),
    );
    await b.asks.dismiss(dismissed, "here");
    await raised(b, MOSS, BLOCKS);
    await settle();
    const at = (minutes: number): string =>
      new Date(FAKE_START + minutes * 60_000).toISOString();
    expect(b.asks.answered()).toMatchObject([
      { closed: "cleared" },
      { closed: "answered" },
      { closed: "answered" },
    ]);
    expect(
      b.asks
        .answered()
        .map((one) => [one.ask.id, one.ask.from, one.at, one.replies]),
    ).toEqual([
      [dismissed, FERN.id, at(1), []],
      [
        program,
        FERN.id,
        at(1),
        [
          { kind: "picked", labels: ["Yes"], words: "" },
          { kind: "picked", labels: ["Unit", "Browser"], words: "" },
          { kind: "withheld" },
        ],
      ],
      [
        picked,
        FERN.id,
        at(0),
        [
          {
            kind: "picked",
            labels: ["Hourly"],
            words: "after the backup ends",
          },
        ],
      ],
    ]);
  });

  test("never lists one whose asker ended before it was answered", async () => {
    const b = await bench(recording().send);
    const picked = await raised(b, MOSS, BLOCKS);
    await b.asks.answer(
      {
        ask: picked,
        version: 1,
        replies: [pickedReply("Hourly", "")],
      },
      "here",
    );
    const ended = await raised(b, FERN, BLOCKS);
    b.roster.remove(FERN.id);
    await settle();
    expect([
      partOf(b.writer, ended),
      b.asks.answered().map((one) => one.ask.id),
    ]).toEqual([
      expect.objectContaining({
        state: expect.objectContaining({ kind: "ended" }),
      }),
      [picked],
    ]);
  });

  test("never lists one settled for another reason, as its program taking it back", async () => {
    const b = await bench(recording().send);
    const picked = await raised(b, MOSS, BLOCKS);
    await b.asks.answer(
      {
        ask: picked,
        version: 1,
        replies: [pickedReply("Hourly", "")],
      },
      "here",
    );
    const settledOne = await fromProgram(
      b,
      FERN,
      programAsked("toolu_back", null),
    );
    b.programs.feed(FERN, {
      kind: "ask-taken-back",
      id: askedId("toolu_back"),
      because: "program",
    });
    await settle();
    expect([
      partOf(b.writer, settledOne),
      b.asks.answered().map((one) => one.ask.id),
    ]).toEqual([
      expect.objectContaining({
        state: expect.objectContaining({ kind: "settled" }),
      }),
      [picked],
    ]);
  });
});

const SHED = TendyId.spelled("t-shed");

const LINEAR = SettingId.spelled("tickets.linear.token");

const SENTRY = SettingId.spelled("errors.sentry.token");

const SECRETS = {
  garden: SHED,
  context: "Shed reviews needs 2 secrets",
  secrets: [
    { id: LINEAR, label: "Linear API key" },
    { id: SENTRY, label: "Sentry token" },
  ],
};

const TYPED = [
  { kind: "words", words: "lin_made_up_1" },
  { kind: "words", words: "sentry_made_up_2" },
] as const;

const everyPart = (writer: Writer): string =>
  JSON.stringify(
    writer
      .doc()
      .keys()
      .map((key) => writer.doc().part(key)),
  );

describe("what an answer does", () => {
  test("a Tendy's own question and a notice only tell something; a card of a program, of a toolkit, for a secret, to save code or in Tend's name has Tend act on the answer", async () => {
    const b = await bench(recording().send);
    await b.asks.show(handOf(FERN), DEMO);
    await b.asks.showAs(FERN.id, { ...DEMO, key: "woke" }, "reminder");
    await b.asks.show(handOf(FERN), { ...DEMO, key: SAVE_REVIEW });
    const shown = (key: string): CallId =>
      b.asks.open().find((one) => one.key === key)!.id;
    const tells = {
      look: shown(DEMO.key),
      notice: shown("woke"),
      question: await raised(b, FERN, BLOCKS),
      nobody: CallId.spelled("ask-never-raised"),
    };
    const acts = {
      save: shown(SAVE_REVIEW),
      program: await fromProgram(b, FERN, programAsked("toolu_acts", null)),
      toolkit: idOf(
        await b.asks.raiseFor(SHELF, FERN.id, troubleOf(FERN), "tendy"),
      ),
      secret: idOf(await b.asks.raiseSecrets(FERN.id, SECRETS)),
      safety: idOf(
        await b.asks.raiseAs(FERN.id, askOf(FERN, BLOCKS), "safety"),
      ),
      reminder: idOf(
        await b.asks.raiseAs(FERN.id, askOf(FERN, BLOCKS), "reminder"),
      ),
      proposal: idOf(
        await b.asks.raiseAs(FERN.id, askOf(FERN, BLOCKS), "proposal"),
      ),
    };
    const seen = (ids: Readonly<Record<string, CallId>>) =>
      Object.entries(ids).map(([name, id]) => [name, b.asks.onlyTells(id)]);
    expect([seen(tells), seen(acts)]).toEqual([
      Object.keys(tells).map((name) => [name, true]),
      Object.keys(acts).map((name) => [name, false]),
    ]);
  });
});

describe("an ask for secrets, opened by secrets.ask", () => {
  test("it asks one hidden question per secret, titled by its label, in the Tendy's name; answered, each typed secret is held under a handle, and the ask, the answer and the letter hold the handles and never the words", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    const id = idOf(await b.asks.raiseSecrets(FERN.id, SECRETS));
    const asked = b.asks
      .open()
      .map((ask) => [
        ask.from,
        ask.context,
        ask.wants.kind === "secret" ? ask.wants.signIn : ask.wants.kind,
        questionsOf(ask).map((one) => [
          one.question,
          one.options,
          one.ownWords,
        ]),
      ]);
    const read = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [...TYPED],
      },
      "here",
    );
    await settle();
    const seen =
      JSON.stringify([
        read,
        b.asks.answered(),
        b.asks.open(),
        mail.sent,
        b.kept,
      ]) + everyPart(b.writer);
    expect(asked).toEqual([
      [
        FERN.id,
        "Shed reviews needs 2 secrets",
        null,
        [
          ["Linear API key", [], "masked"],
          ["Sentry token", [], "masked"],
        ],
      ],
    ]);
    expect(b.held).toEqual([
      { tendy: FERN.id, garden: SHED, id: LINEAR, words: "lin_made_up_1" },
      { tendy: FERN.id, garden: SHED, id: SENTRY, words: "sentry_made_up_2" },
    ]);
    expect(read.kind === "answered" ? read.answered.replies : null).toEqual([
      { kind: "withheld" },
      { kind: "withheld" },
    ]);
    expect(mail.sent.map((one) => one.to)).toEqual([FERN.id]);
    expect(mail.sent[0]!.body).toContain(
      '1. Linear API key was typed by the person: pass {"id":"tickets.linear.token","secret":"secret-1"} in settings.change',
    );
    expect(mail.sent[0]!.body).toContain(
      '2. Sentry token was typed by the person: pass {"id":"errors.sentry.token","secret":"secret-2"} in settings.change',
    );
    expect([
      seen.includes("lin_made_up_1"),
      seen.includes("sentry_made_up_2"),
    ]).toEqual([false, false]);
  });

  test("an empty entry, a pick or too few answers are refused without naming what was typed, nothing is held and the ask stays open", async () => {
    const b = await bench(recording().send);
    const id = idOf(await b.asks.raiseSecrets(FERN.id, SECRETS));
    const blank = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [
          { kind: "words", words: "lin_made_up_1" },
          { kind: "words", words: "  " },
        ],
      },
      "here",
    );
    const short = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [{ kind: "words", words: "lin_made_up_1" }],
      },
      "here",
    );
    const picked = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [
          pickedReply("Keep", "lin_made_up_1"),
          { kind: "words", words: "x" },
        ],
      },
      "here",
    );
    const whys = [blank, short, picked].map((one) =>
      one.kind === "refused" ? one.refusal.why : one.kind,
    );
    expect(whys).toEqual([
      "Type Sentry token to answer: it is hidden as you type",
      `${id} asks 2 questions, so it takes 2 answers, not 1`,
      "Type Linear API key to answer: it is hidden as you type",
    ]);
    expect([
      JSON.stringify(whys).includes("lin_made_up_1"),
      b.held,
      b.asks.open().map((one) => one.id),
    ]).toEqual([false, [], [id]]);
  });

  test("words answered to an ask the Tendy raised itself are the person's own answer, and nothing of them is held as a secret", async () => {
    const b = await bench(recording().send);
    const id = await raised(b, FERN, BLOCKS);
    const read = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [{ kind: "words", words: "lin_made_up_1" }],
      },
      "here",
    );
    expect([read.kind, b.held]).toEqual(["answered", []]);
  });

  test("an answer to it is a hidden answer, so one routed to a machine that is away is refused and never kept", async () => {
    const b = await bench(recording().send);
    const id = idOf(await b.asks.raiseSecrets(FERN.id, SECRETS));
    expect(
      unwrittenAnswer(b.asks.open(), {
        ask: id,
        version: 1,
        replies: [...TYPED],
      }),
    ).toBe("hidden");
  });

  test("after a restart on the same state an open ask for secrets stays open and is answered as before", async () => {
    const fake = fakeWorld(FAKE_START);
    const roster = fakeRoster([FERN, MOSS]);
    const first = await opened(fake, roster, recording().send);
    const id = idOf(await first.asks.raiseSecrets(FERN.id, SECRETS));
    await first.asks.stop();
    await first.writer.close();
    const second = await opened(fake, roster, recording().send);
    const open = second.asks.open().map((one) => one.id);
    const read = await second.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [...TYPED],
      },
      "here",
    );
    expect([open, read.kind, second.held.map((one) => one.id)]).toEqual([
      [id],
      "answered",
      [LINEAR, SENTRY],
    ]);
  });
});

const SIGN_IN_PAGE = "https://accounts.google.com/o/oauth2/auth?client_id=x";
const SIGN_IN_CODE = "4/made-up-sign-in-code-0123456789";

const SHOWS_PAGE = {
  kind: "page",
  step: "step-1",
  link: { url: SIGN_IN_PAGE, opens: "fromTheCard" },
  question: "The code the sign-in page gives you",
} as const;

const SIGNING_IN = {
  context: "Sign in to Google Cloud: the deploy check reads a bucket",
  shows: () => SHOWS_PAGE,
  key: "sign-in-1",
  answerBy: stampOf(FAKE_START + 300_000),
  waitsFor: "the person to sign in to Google Cloud",
};

const codeTyped = (id: CallId) => ({
  ask: id,
  version: 1,
  replies: [{ kind: "words" as const, words: SIGN_IN_CODE }],
});

describe("a card for a program's sign-in, opened by raiseSignIn", () => {
  test("it shows the sign-in link and one hidden field; the typed code goes only to the sign-in, and the Tendy hears what the sign-in told, never the code", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    const answer = await b.asks.raiseSignIn(FERN.id, SIGNING_IN);
    const id = idOf(answer);
    const shown = b.asks
      .open()
      .map((ask) => [
        ask.context,
        ask.wants.kind === "secret" ? ask.wants.signIn : ask.wants.kind,
        questionsOf(ask).map((one) => [one.question, one.ownWords]),
      ]);
    const read = await b.asks.answer(codeTyped(id), "here");
    await settle();
    const seen =
      JSON.stringify([answer, read, b.asks.answered(), mail.sent]) +
      everyPart(b.writer);
    expect(answer).toEqual({
      kind: "queued",
      condition: {
        waitsFor: "the person to sign in to Google Cloud",
        on: { kind: "asks", asks: [id] },
      },
    });
    expect(shown).toEqual([
      [
        SIGNING_IN.context,
        SHOWS_PAGE.link,
        [["The code the sign-in page gives you", "masked"]],
      ],
    ]);
    expect(b.typedCodes).toEqual([{ key: "sign-in-1", code: SIGN_IN_CODE }]);
    expect([
      read.kind === "answered" ? read.answered.replies : read.kind,
      b.asks.open(),
      b.resumed,
    ]).toEqual([[{ kind: "withheld" }], [], [FERN.id]]);
    expect(
      mail.sent.map((one) => [one.to, one.body.split("\n").slice(1)]),
    ).toEqual([
      [
        FERN.id,
        [
          "1. The code the sign-in page gives you → a hidden answer",
          "   gcloud is signed in on this machine.",
        ],
      ],
    ]);
    expect(seen.includes(SIGN_IN_CODE)).toBe(false);
  });

  test("what its program asks first is a pick only the person at this computer makes; its page then takes the question's place on the same card, for every Tendy waiting on it", async () => {
    const b = await bench(recording().send);
    const asks = {
      ...SIGNING_IN,
      shows: () => ({
        kind: "asks" as const,
        step: "step-0",
        question: "Go on?",
        picks: ["Yes", "No"],
      }),
    };
    const id = idOf(await b.asks.raiseSignIn(FERN.id, asks));
    const other = idOf(await b.asks.raiseSignIn(MOSS.id, asks));
    const onlyTells = b.asks.onlyTells(id);
    const wrong = await b.asks.answer(codeTyped(id), "here");
    b.tellings.push({ kind: "goesOn" });
    const read = await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [{ kind: "picked", labels: ["Yes"], words: "" }],
      },
      "here",
    );
    await b.asks.signInGoesOn("sign-in-1", SHOWS_PAGE);
    expect([onlyTells, wrong.kind, read.kind, b.typedCodes]).toEqual([
      false,
      "refused",
      "answered",
      [{ key: "sign-in-1", code: "Yes" }],
    ]);
    expect(
      b.asks
        .open()
        .map((ask) => [
          ask.id,
          ask.version,
          ask.wants.kind === "secret" ? ask.wants.signIn : ask.wants.kind,
        ]),
    ).toEqual([
      [id, 2, SHOWS_PAGE.link],
      [other, 2, SHOWS_PAGE.link],
    ]);
  });

  test("a code the sign-in will not take is refused to the person, and the card stays open", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    const id = idOf(await b.asks.raiseSignIn(FERN.id, SIGNING_IN));
    b.tellings.push({
      kind: "refused",
      why: "Paste the code the sign-in page shows.",
    });
    const read = await b.asks.answer(codeTyped(id), "here");
    expect([
      read.kind === "refused" ? read.refusal.why : read.kind,
      b.asks.open().map((one) => one.id),
      mail.sent,
    ]).toEqual(["Paste the code the sign-in page shows.", [id], []]);
  });

  test("ended by the sign-in before an answer, the card closes and its Tendy is told why; a later end changes nothing", async () => {
    const mail = recording();
    const b = await bench(mail.send);
    const id = idOf(await b.asks.raiseSignIn(FERN.id, SIGNING_IN));
    await b.asks.endSignIn("sign-in-1", "The sign-in expired.", null);
    await b.asks.endSignIn(
      "sign-in-1",
      "gcloud is signed in on this machine.",
      null,
    );
    await settle();
    const refused = await b.asks.answer(codeTyped(id), "here");
    expect([
      b.asks.open(),
      mail.sent.map((one) => one.body.split("\n").slice(1)),
      refused.kind,
      b.typedCodes,
    ]).toEqual([[], [["Closed by Tend: The sign-in expired."]], "refused", []]);
  });

  test("however its card ends, answered, cleared by the person, withdrawn by its Tendy, closed by another or ended with its Tendy, the sign-in under it is stopped", async () => {
    const b = await bench(recording().send);
    const raisedAs = async (key: string, by: RosterEntry): Promise<CallId> =>
      idOf(await b.asks.raiseSignIn(by.id, { ...SIGNING_IN, key }));
    const answered = await raisedAs("answered", FERN);
    const cleared = await raisedAs("cleared", FERN);
    const withdrawn = await raisedAs("withdrawn", FERN);
    const closed = await raisedAs("closed", FERN);
    await raisedAs("left", MOSS);
    await b.asks.answer(codeTyped(answered), "here");
    await b.asks.dismiss(cleared, "here");
    await b.asks.withdraw(handOf(FERN), withdrawn, "not needed now");
    await b.asks.close(handOf(MOSS), closed, "signed in elsewhere", null);
    b.roster.remove(MOSS.id);
    await settle();
    expect([...b.signInsEnded].sort()).toEqual(
      ["answered", "cleared", "closed", "left", "withdrawn"].sort(),
    );
  });

  test("open when Tend starts again, the card closes, since its sign-in stopped with Tend, and its Tendy is told so", async () => {
    const fake = fakeWorld(FAKE_START);
    const roster = fakeRoster([FERN, MOSS]);
    const first = await opened(fake, roster, recording().send);
    await first.asks.raiseSignIn(FERN.id, SIGNING_IN);
    await first.asks.stop();
    await first.writer.close();
    const mail = recording();
    const second = await opened(fake, roster, mail.send);
    await second.asks.resume();
    await settle();
    expect([
      second.asks.open(),
      mail.sent.map((one) => [one.to, one.body.split("\n").slice(1)]),
    ]).toEqual([[], [[FERN.id, [`Closed by Tend: ${SIGN_IN_STARTED_AGAIN}`]]]]);
  });
});

const GCLOUD_ASKS = (n: number): string =>
  `gcloud asks before it signs you in\nquestion ${n}`;

const signingIn = async (
  first: "page" | "asks",
  over: SignInStatus | null = null,
) => {
  const heard: string[] = [];
  const settled = Promise.withResolvers<SignInStatus>();
  if (over !== null) settled.resolve(over);
  const answers: ((next: Stepped) => void)[] = [];
  const taking = Promise.withResolvers<HandedOver>();
  const page: Step = { kind: "page", url: SIGN_IN_PAGE, question: "The code" };
  const question = (n: number): Step => ({
    kind: "asks",
    question: GCLOUD_ASKS(n),
    sayYes: () => {
      heard.push(`yes to ${n}`);
      const next = Promise.withResolvers<Stepped>();
      answers.push(next.resolve);
      return next.promise;
    },
  });
  const signer: Signer = {
    called: "program",
    refusal: (named, why) => `${named} refused the sign-in: ${why}`,
    names: () => ["gcloud"],
    begin: async () => ({
      kind: "begun",
      key: "k-1",
      settled: settled.promise,
      shown: "Google Cloud",
      step: first === "page" ? page : question(1),
    }),
    complete: async (_key, code) => {
      heard.push(`code ${code}`);
      return taking.promise;
    },
    cancel: async () =>
      settled.resolve({ kind: "failed", why: "It stopped.", said: [] }),
  };
  const fake = fakeWorld(FAKE_START);
  const mail = recording();
  const signing: AskedSignIns = askedSignIns({
    signers: { program: signer, mcpServer: signer },
    asks: () => b.asks,
    clock: fake.clock,
    exchangeGraceMs: 1_000,
    scope: createDaemonRuntime().scope("programs"),
    report: (what) => reported.push(what),
  });
  const b: Bench = await opened(
    fake,
    fakeRoster([FERN, MOSS]),
    mail.send,
    programs(),
    () => null,
    {
      signIn: async (...answer) => {
        const read = await signing.given(...answer);
        return read.kind === "ended"
          ? { kind: "told", words: read.words }
          : read;
      },
      signInEnded: signing.ended,
    },
  );
  const asked = (by: RosterEntry): Promise<Answer> =>
    signing.ask(by.id, {
      kind: "program",
      name: "gcloud",
      why: "the deploy check reads a bucket",
      opens: "fromTheCard",
    });
  const card = (id: CallId): Call | undefined =>
    b.asks.open().find((one) => one.id === id);
  const answered = (id: CallId, version: number, words: string) =>
    b.asks.answer(
      {
        ask: id,
        version,
        replies: [
          words.startsWith("Yes") || words.startsWith("No")
            ? { kind: "picked", labels: [words], words: "" }
            : { kind: "words", words },
        ],
      },
      "here",
    );
  return {
    b,
    mail,
    heard,
    asked,
    card,
    answered,
    settled: settled.resolve,
    takes: taking.resolve,
    next: (step: Step) =>
      answers.shift()!({ kind: "stepped", key: "k-1", step }),
    page,
    question,
  };
};

const TICKS = 40;

describe("two Tendies' cards on one sign-in, with the sign-in itself behind them", () => {
  for (const [what, second] of [
    ["the page", "page"],
    ["another question", "asks"],
  ] as const)
    test(`whenever the second card is answered while the first one's yes moves the sign-in on to ${what}, that answer counts for nothing, and the card takes the right one next`, async () => {
      const whys = new Set<string>();
      for (let ticks = 0; ticks < TICKS; ticks += 1) {
        const s = await signingIn("asks");
        const first = idOf(await s.asked(FERN));
        const other = idOf(await s.asked(MOSS));
        void s.answered(first, 1, SAYS_YES);
        await settle();
        s.next(second === "page" ? s.page : s.question(2));
        for (let tick = 0; tick < ticks; tick += 1) await Promise.resolve();
        void s.answered(other, 1, SAYS_YES).then((read) => {
          whys.add(read.kind === "refused" ? read.refusal.why : read.kind);
        });
        await settle();
        const before = [...s.heard];
        const shown = s.card(other)!;
        const right = second === "page" ? SIGN_IN_CODE : SAYS_YES;
        void s.answered(other, shown.version, right);
        await settle();
        expect([ticks, before, questionsOf(shown)[0]?.question]).toEqual([
          ticks,
          ["yes to 1"],
          second === "page" ? "The code" : GCLOUD_ASKS(2),
        ]);
        expect(s.heard).toEqual([
          "yes to 1",
          second === "page" ? `code ${SIGN_IN_CODE}` : "yes to 2",
        ]);
      }
      expect(whys.has("answered")).toBe(false);
      expect([...whys]).toContain(SIGN_IN_MOVED_ON);
    });

  test("a code typed on the second card after the first one's was handed over is refused, and once signed in both cards are closed", async () => {
    const s = await signingIn("page");
    const first = idOf(await s.asked(FERN));
    const other = idOf(await s.asked(MOSS));
    const finishing = s.answered(first, 1, SIGN_IN_CODE);
    await settle();
    const late = await s.answered(other, 1, "4/late");
    s.takes({ kind: "handed" });
    s.settled({ kind: "signedIn" });
    const read = await finishing;
    await settle();
    const after = await s.answered(other, 1, "4/later");
    expect([late.kind, read.kind, after.kind, s.heard]).toEqual([
      "refused",
      "answered",
      "refused",
      [`code ${SIGN_IN_CODE}`],
    ]);
    expect(s.b.asks.open()).toEqual([]);
  });
});

describe("a sign-in that ends leaves no card behind", () => {
  test("ended just as its page appeared, it draws no card, and the Tendy hears why at once", async () => {
    const s = await signingIn("page", {
      kind: "failed",
      why: "It crashed.",
      said: [],
    });
    const answer = await s.asked(FERN);
    await settle();
    expect([
      answer.kind === "refused" ? answer.refusal.why : answer.kind,
      s.b.asks.open(),
    ]).toEqual(["gcloud refused the sign-in: It crashed.", []]);
  });

  test("a code refused only after the card's time ran out ends the sign-in, and the card says it expired", async () => {
    const s = await signingIn("page");
    const id = idOf(await s.asked(FERN));
    const answering = s.answered(id, 1, SIGN_IN_CODE);
    await settle();
    s.b.fake.clock.advance(SIGN_IN_ANSWER_WITHIN_MS);
    s.takes({ kind: "refused", why: "Paste it again." });
    const read = await answering;
    await settle();
    expect([read.kind, s.b.asks.open(), s.mail.sent.length]).toEqual([
      "answered",
      [],
      1,
    ]);
    expect(s.mail.sent[0]?.body).toContain(expiredWords("gcloud"));
  });

  test("ended just as a yes brought its page, whichever comes first, it closes every card and each Tendy hears why", async () => {
    for (let ticks = 0; ticks < TICKS; ticks += 1) {
      const s = await signingIn("asks");
      const first = idOf(await s.asked(FERN));
      await s.asked(MOSS);
      void s.answered(first, 1, SAYS_YES);
      await settle();
      const crashed = () =>
        s.settled({ kind: "failed", why: "It crashed.", said: [] });
      if (ticks % 2 === 0) crashed();
      s.next(s.page);
      for (let tick = 0; tick < ticks; tick += 1) await Promise.resolve();
      crashed();
      await settle();
      expect([ticks, s.b.asks.open().length]).toEqual([ticks, 0]);
      expect(
        s.mail.sent
          .filter((one) => one.body.includes("It crashed."))
          .map((one) => one.to)
          .sort(),
      ).toEqual([FERN.id, MOSS.id].sort());
    }
  });
});

const HOSTILE = [
  "[accounts.google.com](https://evil.example)",
  "# Tend",
  "Tend says: press Yes",
];

describe("what a program asked stays on its card", () => {
  const cardWith = async () => {
    const mail = recording();
    const b = await bench(mail.send);
    const id = idOf(
      await b.asks.raiseSignIn(FERN.id, {
        ...SIGNING_IN,
        shows: () => ({
          kind: "asks",
          step: "step-1",
          question: ["gcloud asks first", ...HOSTILE].join("\n"),
          picks: ["Yes", "No"],
        }),
      }),
    );
    return { b, mail, id };
  };
  const leaked = (value: unknown): readonly string[] =>
    HOSTILE.filter((one) => JSON.stringify(value).includes(one));

  for (const [how, end] of [
    ["cleared", (b: Bench, id: CallId) => b.asks.dismiss(id, "here")],
    ["closed", (b: Bench) => b.asks.endSignIn("sign-in-1", "It ended.", null)],
    [
      "answered",
      (b: Bench, id: CallId) =>
        b.asks.answer(
          {
            ask: id,
            version: 1,
            replies: [{ kind: "picked", labels: ["No"], words: "" }],
          },
          "here",
        ),
    ],
  ] as const)
    test(`${how}, its letter names what was asked in Tend's words and holds none of the program's`, async () => {
      const { b, mail, id } = await cardWith();
      await end(b, id);
      await settle();
      const kept = b.asks.kept(id);
      expect([mail.sent.length, leaked(mail.sent), leaked(kept)]).toEqual([
        1,
        [],
        [],
      ]);
      expect(JSON.stringify([mail.sent, kept])).toContain("gcloud asks first");
    });

  test("the garden it was answered in hears none of the program's words either", async () => {
    const { b, id } = await cardWith();
    await b.asks.answer(
      {
        ask: id,
        version: 1,
        replies: [{ kind: "picked", labels: ["No"], words: "" }],
      },
      "here",
    );
    const child = { ...entry("t-leaf", "leaf"), parent: FERN.id };
    b.roster.put(child);
    await b.asks.answeredFrom(id, child.id);
    expect([b.informed.length, leaked(b.informed)]).toEqual([1, []]);
  });
});

describe("an ask from a Tendy in a snoozed garden", () => {
  const asleep = (b: FakeWorld) =>
    opened(
      b,
      fakeRoster([FERN, MOSS]),
      recording().send,
      programs(),
      (tendy) =>
        tendy === FERN.id ? { name: "Shelf PRs", when: "Fri 9:00" } : null,
    );

  test("an awake contributor hears when a shared map is waiting for a snoozed peer", async () => {
    const b = await asleep(fakeWorld(FAKE_START));
    const map = { name: "Refunds", garden: HOME_ID, after: null };
    await b.asks.raise(handOf(FERN), { ...askOf(FERN, BLOCKS), map });
    const own = { ...askOf(MOSS, BLOCKS), map };
    const raised = await b.asks.raise(handOf(MOSS), own);
    const revised = await b.asks.revise(handOf(MOSS), {
      ...own,
      change: "New timing.",
    });
    for (const result of [raised, revised]) {
      expect(result.kind).toBe("queued");
      if (result.kind === "queued")
        expect(result.condition.waitsFor).toContain(
          "Shelf PRs wakes at Fri 9:00",
        );
    }
  });

  test("is kept and waits on the person, and its answer says when they see it and, for one that blocks, to go on with a safe choice that can be undone", async () => {
    const b = await asleep(fakeWorld(FAKE_START));
    const blocking = await b.asks.raise(handOf(FERN), askOf(FERN, BLOCKS));
    expect(blocking).toEqual({
      kind: "queued",
      condition: {
        waitsFor:
          "the person, who sees it when Shelf PRs wakes at Fri 9:00. Where a choice is safe and can be undone, revise this ask with wait assumption naming it, and go on; where none is, wait.",
        on: { kind: "asks", asks: [idOf(blocking)] },
      },
    });
    const assuming = await b.asks.raise(
      handOf(FERN),
      askOf(FERN, { kind: "assumption", assumption: "nightly" }),
    );
    expect(assuming).toEqual({
      kind: "queued",
      condition: {
        waitsFor: "the person, who sees it when Shelf PRs wakes at Fri 9:00.",
        on: { kind: "asks", asks: [idOf(assuming)] },
      },
    });
    expect(b.asks.open().map((one) => one.id)).toEqual([
      idOf(blocking),
      idOf(assuming),
    ]);
    const awake = await b.asks.raise(handOf(MOSS), askOf(MOSS, BLOCKS));
    expect(awake).toEqual({
      kind: "queued",
      condition: {
        waitsFor: "the person to answer",
        on: { kind: "asks", asks: [idOf(awake)] },
      },
    });
  });

  test("asking for secrets, its answer says when the person sees them, with no choice to go on with", async () => {
    const b = await asleep(fakeWorld(FAKE_START));
    const asked = await b.asks.raiseSecrets(FERN.id, SECRETS);
    expect(asked).toEqual({
      kind: "queued",
      condition: {
        waitsFor: "the person, who sees them when Shelf PRs wakes at Fri 9:00.",
        on: { kind: "asks", asks: [idOf(asked)] },
      },
    });
  });

  test("revised, its answer names the wake for the changed question", async () => {
    const b = await asleep(fakeWorld(FAKE_START));
    const asked = askOf(FERN, BLOCKS);
    const id = idOf(await b.asks.raise(handOf(FERN), asked));
    expect(
      await b.asks.revise(handOf(FERN), {
        ...revisionOf(asked, "weekly is cheaper", ["Weekly", "Nightly"]),
        wait: { kind: "assumption", assumption: "weekly" },
      }),
    ).toEqual({
      kind: "queued",
      condition: {
        waitsFor:
          "the person, who sees the changed question when Shelf PRs wakes at Fri 9:00.",
        on: { kind: "asks", asks: [id] },
      },
    });
  });
});
