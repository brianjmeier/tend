import { describe, expect, test } from "bun:test";

import {
  answersOf,
  SIGN_IN_ASKS,
  projectQuestionKey,
  gardenProposal,
  questionsOf,
  withQuestions,
  CallId,
  PageId,
  RegionId,
  RoleId,
  SettingId,
  TendyId,
  type Call,
  type ProposedRow,
  type Question,
  type WaitingCall,
  isKept,
} from "../../protocol/src/index";
import {
  answeredBy,
  answeredAsks,
  askLineOf,
  askWhoOf,
  boxAnswerOf,
  chose,
  editsKept,
  heldTo,
  answerPlanOf,
  answeredWords,
  NOTHING_CHOSEN,
  replyWords,
  repliesOf,
  tendyAsks,
  tookAside,
  wroteOwn,
  wroteUnder,
  askViewOf,
  cardOfAsk,
  mapKeyOf,
} from "./asks";
import type { AskQuestionView } from "./index";
import { FIXTURE_NOW, fixture, sharedMapFixture, snoozedFixture } from "./fake";
import type { Data } from "./index";
import { KIT_VERSION } from "../../kit/src/version";

const data = fixture();
const OWN = data.asks.find((ask) => ask.id === "ask-cap")!;
const WREN = OWN.from;

const option = (label: string, lean: boolean) => ({
  label,
  consequence: "",
  lean,
  whole: null,
});

const question = (
  words: string,
  options: readonly string[],
  several: boolean,
  ownWords: Question["ownWords"],
): Question => ({
  question: words,
  options: options.map((label, at) => option(label, at === 0)),
  several,
  ownWords,
  settings: null,
});

const leavable = (ask: Call): Call => ({
  ...ask,
  wants: withQuestions(
    ask.wants,
    questionsOf(ask).map((one) => ({
      ...one,
      options: one.options.map((option, at) =>
        at === 0 ? { ...option, whenLeft: true as const } : option,
      ),
    })),
  ),
});

const programAsk = (
  id: string,
  title: string,
  questions: readonly Question[],
): Call => ({
  id: CallId.spelled(id),
  from: WREN,
  askedBy: "program",
  key: null,
  version: 1,
  changes: [],
  context: title,
  wants: {
    kind: "answer",
    questions,
    wait: { kind: "blocks" },
    holdsUp: null,
    overdue: false,
    argument: { kind: "none" },
    answerBy: new Date(FIXTURE_NOW + 3_480_000).toISOString(),
  },
  raisedAt: new Date(FIXTURE_NOW - 120_000).toISOString(),
});

const GROUP = programAsk("ask-group", "Claude Code asks", [
  question("Which checks?", ["Unit", "Browser", "Lint"], true, "shown"),
  question("Your npm token?", [], false, "masked"),
]);

const WORDS = programAsk("ask-words", "Pi asks", [
  question("Name the branch", [], false, "shown"),
]);

const NOTHING = programAsk(
  "ask-nothing",
  'OpenCode raised "session/elicitation", which Tend cannot show. Dismiss it here; OpenCode hears that you declined.',
  [],
);

const holding = (asks: readonly Call[]): Data => ({
  ...data,
  asks: [...data.asks.filter((ask) => ask.from !== WREN), ...asks],
});

const viewsOf = (shown: Data, tendy: TendyId) =>
  tendyAsks(shown, tendy, FIXTURE_NOW);

describe("a program's question, seen as an ask", () => {
  test("a group shows every question's words, its options lettered A B C, whether several may be picked, and how its own words are taken; it can be dismissed and does not send on a pick", () => {
    const [view] = viewsOf(holding([GROUP]), WREN);
    expect(view).toEqual({
      key: "ask-group",
      ask: CallId.spelled("ask-group"),
      who: expect.objectContaining({ id: WREN, name: "Linden" }),
      at: "2m",
      version: 1,
      holdsUp: null,
      changed: null,
      overdue: null,
      title: "Two questions",
      line: "Which checks? And one more question.",
      why: null,
      wordsDrawn: "linked",
      wants: { kind: "answer" },
      questions: [
        {
          key: "ask-group-0",
          words: "Which checks?",
          options: [
            { key: "A", label: "Unit", consequence: "", lean: true },
            { key: "B", label: "Browser", consequence: "", lean: false },
            { key: "C", label: "Lint", consequence: "", lean: false },
          ],
          several: true,
          ownWords: "shown",
          asides: "none",
          settings: null,
        },
        {
          key: "ask-group-1",
          words: "Your npm token?",
          options: [],
          several: false,
          ownWords: "masked",
          asides: "none",
          settings: null,
        },
      ],
      forAll: [],
      sendsOnPick: false,
      raisedBy: "itself",
      clear: {
        act: { kind: "dismiss", ask: CallId.spelled("ask-group") },
        word: "Clear",
        says: "Clear without answering: Linden is told you cleared it",
        asks: {
          title: "Clear Linden's question?",
          body: "It closes for good, and Linden is told you will not answer it.",
        },
      },
      clearAll: null,
      open: { kind: "ask", tendy: WREN, ask: CallId.spelled("ask-group") },
      argument: null,
      waitsFor: null,
      wentAheadOn: null,
    });
  });

  test("an ask with nothing to pick is headed by what the program told, and is only a dismissal", () => {
    const [view] = viewsOf(holding([NOTHING]), WREN);
    expect([
      view?.title,
      view?.why,
      view?.questions,
      view?.sendsOnPick,
      view?.clear.act,
    ]).toEqual([
      NOTHING.context,
      null,
      [],
      false,
      { kind: "dismiss", ask: NOTHING.id },
    ]);
  });

  test("a dismissal waiting for a link holds the card as an answer does", () => {
    const call: WaitingCall = {
      id: "call-d",
      procedure: "asks.dismiss",
      about: { kind: "kept", what: "ask", id: "ask-group" },
      machine: "devbox",
      at: new Date(FIXTURE_NOW).toISOString(),
      hand: { kind: "person" },
      from: { kind: "person" },
      refused: null,
    };
    expect(
      viewsOf({ ...holding([GROUP]), waiting: [call] }, WREN)[0]?.waitsFor,
    ).toBe("devbox");
  });
});

describe("answering every question on a card at once", () => {
  const OWN = data.asks.find((ask) => ask.id === "ask-cap")!;
  const question = (whole: boolean) => ({
    question: "Delete it for good?",
    options: ["Delete", "Keep"].map((label) => ({
      label,
      consequence: "",
      lean: false,
      whole: whole ? { label: `${label} all 2`, consequence: "All 2." } : null,
    })),
    several: false,
    ownWords: "each option" as const,
    settings: null,
  });
  const card = (askedBy: Call["askedBy"], wholes: readonly boolean[]) =>
    viewsOf(
      holding([
        {
          ...OWN,
          askedBy,
          wants: withQuestions(OWN.wants, wholes.map(question)),
        },
      ]),
      WREN,
    )[0]?.forAll;

  test("a card Tend raised offers each answer that every question has a form of for all; one question alone, one without that form and a Tendy's own card offer none", () => {
    expect([
      card("reminder", [true, true]),
      card("reminder", [true]),
      card("reminder", [true, false]),
      card("tendy", [true, true]),
    ]).toEqual([
      [
        { label: "Delete", word: "Delete all 2", says: "All 2." },
        { label: "Keep", word: "Keep all 2", says: "All 2." },
      ],
      [],
      [],
      [],
    ]);
  });
});

describe("clearing a question without answering it", () => {
  test("every ask offers Clear, and only asks Tend raised in a Tendy's name are cleared together, by their kind, on the oldest of each kind once there are two; a Tendy's own questions never are", () => {
    const dismissal = (ask: Call) => ({ kind: "dismiss", ask: ask.id });
    const raised = (id: string, askedBy: Call["askedBy"]): Call => ({
      ...OWN,
      id: CallId.spelled(id),
      key: id,
      askedBy,
    });
    const [jam, fig, owed, late] = [
      raised("ask-jam", "safety"),
      raised("ask-fig", "safety"),
      raised("ask-owed", "reminder"),
      raised("ask-late", "reminder"),
    ];
    const several = viewsOf(
      holding([OWN, jam!, GROUP, fig!, owed!, late!]),
      WREN,
    );
    expect<unknown>(
      several.map((one) => [one.clear.act, one.clearAll]),
    ).toEqual([
      [dismissal(OWN), null],
      [
        dismissal(jam!),
        {
          press: "Clear the 2 Safety asks",
          named: "Clear Linden's 2 Safety asks",
          title: "Clear these 2 Safety asks?",
          body: "They close without an answer, Linden is not told, and the calls Safety refused stay refused.",
          acts: [dismissal(jam!), dismissal(fig!)],
        },
      ],
      [dismissal(GROUP), null],
      [dismissal(fig!), null],
      [
        dismissal(owed!),
        {
          press: "Clear the 2 reminders",
          named: "Clear Linden's 2 reminders",
          title: "Clear these 2 reminders?",
          body: "They close without an answer, and Linden is not told.",
          acts: [dismissal(owed!), dismissal(late!)],
        },
      ],
      [dismissal(late!), null],
    ]);
    expect(
      viewsOf(holding([OWN, GROUP, WORDS, jam!]), WREN).map(
        (one) => one.clearAll,
      ),
    ).toEqual([null, null, null, null]);
  });

  test("Clear on a card whose leaving is an answer says which answer it gives, and asks first", () => {
    const { label } = questionsOf(OWN)[0]!.options[0]!;
    const [view] = viewsOf(holding([leavable(OWN)]), WREN);
    expect(view!.clear).toMatchObject({
      word: "Clear",
      says: `Clear: this answers ${label}, and Linden is told`,
      asks: {
        title: "Clear this card?",
        body: `That answers ${label}, and Linden is told.`,
      },
    });
  });

  test("a single Clear states its whole message; on a Tendy's own or its program's question it asks first, and on an ask Tend raised it clears at once", () => {
    const raised = (id: string, askedBy: Call["askedBy"]): Call => ({
      ...OWN,
      id: CallId.spelled(id),
      key: id,
      askedBy,
    });
    const views = viewsOf(
      holding([
        OWN,
        raised("ask-jam", "safety"),
        raised("ask-owed", "reminder"),
        GROUP,
      ]),
      WREN,
    );
    const OWN_CLEAR = {
      says: "Clear without answering: Linden is told you cleared it",
      asks: {
        title: "Clear Linden's question?",
        body: "It closes for good, and Linden is told you will not answer it.",
      },
    };
    expect(
      views.map((one) => [one.raisedBy, one.clear.says, one.clear.asks]),
    ).toEqual([
      ["itself", OWN_CLEAR.says, OWN_CLEAR.asks],
      [
        "tend",
        "Clear without answering: the call stays refused and Linden is not told",
        null,
      ],
      ["tend", "Clear without answering: Linden is not told", null],
      ["itself", OWN_CLEAR.says, OWN_CLEAR.asks],
    ]);
  });

  test("one the person cleared is listed with the answered ones, saying how it closed, and one he answered says what he answered", () => {
    const at = new Date(FIXTURE_NOW - 120_000).toISOString();
    const closing = (
      closed: "answered" | "cleared" | "wrote" | "ran" | "left",
      ask: Call,
    ) => ({
      ask,
      at,
      replies:
        closed === "answered"
          ? [{ kind: "picked" as const, labels: ["Per plan"], words: "" }]
          : [],
      closed,
    });
    const shown: Data = {
      ...data,
      answered: [
        closing("answered", OWN),
        closing("cleared", GROUP),
        closing("wrote", WORDS),
        closing("ran", NOTHING),
        closing("left", leavable(OWN)),
      ],
    };
    expect(answeredBy(shown, [WREN], FIXTURE_NOW)).toMatchObject([
      { said: "You answered: Per plan", at: "answered 2m ago" },
      { said: "Cleared by you", at: "2m ago" },
      { said: "Cleared when you wrote again", at: "2m ago" },
      { said: "Cleared: Safety let the same call through", at: "2m ago" },
      {
        said: `You did not answer in time, which counts as ${questionsOf(OWN)[0]!.options[0]!.label}`,
        at: "2m ago",
      },
    ]);
  });
});

test("a masked field can never put its text into a diagram", () => {
  const view = viewsOf(holding([GROUP]), WREN)[0]!;
  const mapped = {
    ...view,
    questions: view.questions.map((one) => ({ ...one, author: "Fern" })),
  };
  const plan = answerPlanOf(mapped, [
    NOTHING_CHOSEN,
    { ...NOTHING_CHOSEN, words: "secret example" },
  ]);
  expect(JSON.stringify(plan.branches)).not.toContain("secret example");
});

test("an awake question on a shared map cannot reveal or answer another Tendy's snoozed branch", () => {
  const data = snoozedFixture();
  const map = {
    name: "Rollout",
    garden: TendyId.spelled("t-moss"),
    after: null,
  };
  const asks = data.asks
    .filter((one) => one.id === "ask-cap" || one.id === "ask-pace")
    .map((one) => ({ ...one, map }));
  expect(viewsOf({ ...data, asks }, WREN)).toEqual([]);
  expect(
    viewsOf({ ...data, asks, snoozes: [] }, WREN)[0]?.shared?.together,
  ).toHaveLength(2);
});

describe("what the person chose becomes one reply per question", () => {
  test("only the active authors are told about an answer or a retraction, even when opened from a different branch", () => {
    const map = {
      name: "Rate limits",
      garden: TendyId.spelled("t-moss"),
      after: null,
    };
    const parent = { ...OWN, map };
    const peer = {
      ...OWN,
      id: CallId.spelled("ask-extra"),
      from: TendyId.spelled("t-quiet-heron"),
      map: {
        ...map,
        after: {
          ask: OWN.id,
          version: OWN.version,
          question: 1,
          option: "Per plan",
        },
      },
    };
    const other = {
      ...parent,
      id: CallId.spelled("ask-private"),
      map: undefined,
      subject: map.name,
    };
    const shown = holding([peer, other, parent]);
    const view = viewsOf(shown, peer.from)[0]!;
    expect(view.questions).toHaveLength(2);
    const answer = {
      kind: "answer" as const,
      ask: peer.id,
      version: peer.version,
      together: view.shared!.together,
    };
    const pick = (label: string) => ({
      kind: "picked" as const,
      labels: [label],
      words: "",
    });
    expect(
      answeredAsks(shown, {
        ...answer,
        replies: [pick("Per endpoint"), { kind: "skipped", words: "" }],
      }),
    ).toEqual([parent]);
    expect(
      answeredAsks(shown, {
        ...answer,
        replies: [pick("Per plan"), pick("Per endpoint")],
      }),
    ).toEqual([parent, peer]);
  });

  test("only applicable questions count, including when a draft still has answers on a previous branch", () => {
    const ask = {
      ...OWN,
      wants: withQuestions(OWN.wants, [
        question("Share?", ["Yes", "No"], false, "each option"),
        {
          ...question("With whom?", ["Team", "All"], false, "each option"),
          when: { question: 1, option: "Yes" },
        },
        {
          ...question("Where?", ["Inbox"], false, "each option"),
          when: { question: 2, option: "Team" },
        },
      ]),
    };
    const seen = viewsOf(holding([ask]), WREN)[0]!;
    const yes = wroteUnder(NOTHING_CHOSEN, "Yes", "Tomorrow");
    const team = wroteUnder(NOTHING_CHOSEN, "Team", "Leads first");
    expect(answerPlanOf(seen, []).left).toBe(1);
    expect(answerPlanOf(seen, [yes]).left).toBe(1);
    expect(repliesOf(seen, [yes, team])).toBeNull();
    const own = wroteOwn(NOTHING_CHOSEN, "Wait");
    const drafts = [own, team, wroteUnder(NOTHING_CHOSEN, "Inbox", "Old note")];
    expect(answerPlanOf(seen, drafts).left).toBe(0);
    const replies = repliesOf(seen, drafts)!;
    expect(replies).toEqual([
      { kind: "words", words: "Wait" },
      { kind: "skipped", words: "" },
      { kind: "skipped", words: "" },
    ]);
    expect(answeredWords(seen, replies)).toBe("Wait");
    const [history] = answeredBy(
      {
        ...data,
        answered: [{ ask, closed: "answered", at: ask.raisedAt, replies }],
      },
      [WREN],
      FIXTURE_NOW,
    );
    expect(history!.said).toBe("You answered: Wait");
    expect(history!.questions.map((one) => one.words)).toEqual(["Share?"]);
  });

  const [view] = viewsOf(holding([GROUP]), WREN);
  const [checks, token] = view!.questions;

  test("several picks toggle and stay together, one pick replaces the last, and nothing is sent until every question has a reply", () => {
    const picked = chose(
      checks!,
      chose(checks!, chose(checks!, NOTHING_CHOSEN, "Unit"), "Lint"),
      "Unit",
    );
    expect(picked).toEqual({ ...NOTHING_CHOSEN, picked: ["Lint"] });
    expect(repliesOf(view!, [picked, NOTHING_CHOSEN])).toBeNull();
    expect(
      repliesOf(view!, [
        chose(checks!, picked, "Browser"),
        { ...NOTHING_CHOSEN, words: "s3cret" },
      ]),
    ).toEqual([
      { kind: "picked", labels: ["Lint", "Browser"], words: "" },
      { kind: "words", words: "s3cret" },
    ]);
    const single = { ...checks!, several: false };
    expect(
      chose(single, chose(single, NOTHING_CHOSEN, "Unit"), "Lint"),
    ).toEqual({ ...NOTHING_CHOSEN, picked: ["Lint"] });
  });

  test("a question with notes under its options sends every checked choice", () => {
    const [maps] = viewsOf(
      holding([
        programAsk("ask-maps", "Maps", [
          question(
            "Which maps?",
            ["Trail", "Plants", "Rain"],
            true,
            "each option",
          ),
        ]),
      ]),
      WREN,
    );
    const options = maps!.questions[0]!;
    const trail = chose(options, NOTHING_CHOSEN, "Trail");
    const both = chose(
      options,
      wroteUnder(trail, "Trail", "west gate"),
      "Rain",
    );
    expect(repliesOf(maps!, [both])).toEqual([
      { kind: "picked", labels: ["Trail", "Rain"], words: "west gate" },
    ]);
  });

  test("own words win over a pick where the question takes them, and blank words are no reply", () => {
    expect(
      repliesOf(view!, [
        { ...NOTHING_CHOSEN, picked: ["Unit"], words: "only the API ones" },
        { ...NOTHING_CHOSEN, words: "  " },
      ]),
    ).toBeNull();
    expect(
      repliesOf(view!, [
        { ...NOTHING_CHOSEN, picked: ["Unit"], words: "only the API ones" },
        { ...NOTHING_CHOSEN, words: "t" },
      ])?.[0],
    ).toEqual({ kind: "words", words: "only the API ones" });
    expect(token?.ownWords).toBe("masked");
  });

  test("leaving a question out or the person's own answer takes the place of a pick, and an own answer left blank is no reply", () => {
    const offered = { ...checks!, several: false, asides: "offered" as const };
    const token = { ...NOTHING_CHOSEN, words: "t" };
    const out = tookAside(chose(offered, NOTHING_CHOSEN, "Unit"), "out");
    expect(out.picked).toEqual([]);
    expect(repliesOf(view!, [out, token])?.[0]).toEqual({
      kind: "skipped",
      words: "",
    });
    expect(
      repliesOf(view!, [tookAside(NOTHING_CHOSEN, "own"), token]),
    ).toBeNull();
    expect(
      repliesOf(view!, [
        wroteOwn(NOTHING_CHOSEN, "only the API ones"),
        token,
      ])?.[0],
    ).toEqual({ kind: "words", words: "only the API ones" });
    expect(chose(offered, out, "Lint")).toEqual({
      ...NOTHING_CHOSEN,
      picked: ["Lint"],
    });
  });

  test("a question left out reads so, with the words an older page sent along", () => {
    expect([
      replyWords({ kind: "skipped", words: "" }),
      replyWords({ kind: "skipped", words: "see my comment" }),
    ]).toEqual(["Left out", "Left out, “see my comment”"]);
  });

  test("an ask with nothing to pick has no reply to send", () => {
    expect(repliesOf(viewsOf(holding([NOTHING]), WREN)[0]!, [])).toBeNull();
  });
});

describe("the person's changes to a settings question outlast a restate while their row still stands", () => {
  const MOSS = TendyId.spelled("t-moss");
  const SOUND = SettingId.spelled("agents.sound");
  const IDLE = SettingId.spelled("agents.idle");
  const shown = (
    key: string,
    words: string,
    rows: readonly ProposedRow[] | null,
  ): AskQuestionView => ({
    key,
    words,
    options: [],
    several: false,
    ownWords: "none",
    asides: "none",
    settings: rows === null ? null : { kind: "garden", garden: MOSS, rows },
  });
  const SET = shown("set", "Change 2 settings in Moss", [
    { kind: "setting", id: SOUND, value: true, now: "Off", says: null },
    { kind: "setting", id: IDLE, value: 10_800_000, now: "2 h", says: null },
  ]);
  const DELETION = shown("delete", "Delete Fern?", null);
  const CHANGED = {
    ...NOTHING_CHOSEN,
    edits: [
      { id: SOUND, value: false },
      { id: IDLE, value: 5_400_000 },
    ],
  };

  test("a question added after the settings question keeps the changes", () => {
    expect(editsKept([CHANGED], [SET], SET)).toEqual(CHANGED.edits);
  });

  test("a question added before the settings question moves it down and keeps the changes all the same", () => {
    expect(editsKept([CHANGED, NOTHING_CHOSEN], [SET, DELETION], SET)).toEqual(
      CHANGED.edits,
    );
    expect(editsKept([NOTHING_CHOSEN, CHANGED], [DELETION, SET], SET)).toEqual(
      CHANGED.edits,
    );
  });

  test("a newer set that proposes another value for a row drops the person's change to that row, and keeps the rest", () => {
    const newer = shown("set", "Change 2 settings in Moss", [
      { kind: "setting", id: SOUND, value: true, now: "Off", says: null },
      { kind: "setting", id: IDLE, value: 3_600_000, now: "2 h", says: null },
    ]);
    expect(editsKept([CHANGED], [SET], newer)).toEqual([
      { id: SOUND, value: false },
    ]);
  });

  test("a row the newer set leaves out, or a set for another garden, keeps no change", () => {
    const fewer = shown("set", "Change 1 setting in Moss", [
      { kind: "setting", id: SOUND, value: true, now: "Off", says: null },
    ]);
    const elsewhere: AskQuestionView = {
      ...SET,
      settings: {
        ...gardenProposal(SET.settings)!,
        garden: TendyId.spelled("t-fern"),
      },
    };
    expect([
      editsKept([CHANGED], [SET], fewer),
      editsKept([CHANGED], [SET], elsewhere),
      editsKept([CHANGED], [SET], DELETION),
    ]).toEqual([[{ id: SOUND, value: false }], [], []]);
  });

  test("a row pressed back to its proposal with its fields in another order is no change", () => {
    const LADDER = SettingId.spelled("agents.ladder");
    const row: ProposedRow = {
      kind: "setting",
      id: LADDER,
      value: [{ program: "pi", model: "deepseek" }],
      now: "Claude Code",
      says: null,
    };
    const moved = heldTo(NOTHING_CHOSEN, row, [
      { program: "pi", model: "kimi" },
    ]);
    expect(
      heldTo(moved, row, [{ model: "deepseek", program: "pi" }]).edits,
    ).toEqual([]);
  });
});

describe("the box answers a program's question", () => {
  test("while exactly one program ask is open with one question that takes shown words, naming that question; never for masked words, a group, two asks, or a Tendy's own ask", () => {
    expect(boxAnswerOf(holding([WORDS]), WREN)).toEqual({
      ask: WORDS.id,
      version: 1,
      placeholder: "Enter answers “Name the branch”…",
    });
    const masked = programAsk("ask-masked", "Pi asks", [
      question("Your token?", [], false, "masked"),
    ]);
    expect([
      boxAnswerOf(holding([masked]), WREN),
      boxAnswerOf(holding([GROUP]), WREN),
      boxAnswerOf(holding([WORDS, NOTHING]), WREN),
      boxAnswerOf(data, WREN),
    ]).toEqual([null, null, null, null]);
  });
});

describe("an ask's one line, what is being asked", () => {
  test("is the one question's first line, the first question's with how many more in words, or the context's first line when there is no question", () => {
    const tendys = {
      ...WORDS,
      askedBy: "tendy",
      wants: withQuestions(WORDS.wants, [
        question("Which branch?\nThe release one.", [], false, "shown"),
      ]),
    } as const;
    const three = programAsk("ask-three", "Pi asks", [
      question("Go on?", [], false, "shown"),
      question("Which branch?", [], false, "shown"),
      question("Why?", [], false, "shown"),
    ]);
    expect([
      askLineOf(tendys),
      askLineOf(WORDS),
      askLineOf(GROUP),
      askLineOf(three),
      askLineOf({ ...tendys, wants: withQuestions(tendys.wants, []) }),
      askLineOf(programAsk("ask-two", "Allow the edit?\nsrc/a.ts", [])),
    ]).toEqual([
      "Which branch?",
      "Name the branch",
      "Which checks? And one more question.",
      "Go on? And two more questions.",
      "Pi asks",
      "Allow the edit?",
    ]);
  });

  test("is what a waiting ask's view names it by in one line, and its title is its one question's first line or how many questions it holds", () => {
    const [group] = viewsOf(holding([GROUP]), WREN);
    const [one] = viewsOf(
      holding([
        {
          ...WORDS,
          wants: withQuestions(WORDS.wants, [
            question(
              "Delete Clover for good?\nIts branch was merged.",
              ["Delete", "Keep"],
              false,
              "each option",
            ),
          ]),
        },
      ]),
      WREN,
    );
    expect([group?.title, group?.line, one?.title]).toEqual([
      "Two questions",
      "Which checks? And one more question.",
      "Delete Clover for good?",
    ]);
  });

  test("an ask for secrets is titled by the garden that needs them, the first line of its context, with no why beside it", () => {
    const questions = [
      question("Linear API key", [], false, "masked"),
      question("GitHub token", [], false, "masked"),
    ];
    const answers = answersOf(WORDS.wants);
    if (answers === null) throw new Error("the words ask waits on an answer");
    const typing = { ...answers, kind: "answer" as const, questions };
    const secrets: Call = {
      ...WORDS,
      context: "Shed needs two secrets",
      wants: { ...typing, kind: "secret", signIn: null },
    };
    const [shown] = viewsOf(holding([secrets]), WREN);
    const [typed] = viewsOf(holding([{ ...secrets, wants: typing }]), WREN);
    expect([shown?.title, shown?.why, typed?.title]).toEqual([
      "Shed needs two secrets",
      null,
      "Two questions",
    ]);
  });

  test("an ask answered by signing in draws its asker's words plain; any other draws them linked", () => {
    const answers = answersOf(WORDS.wants);
    if (answers === null) throw new Error("the words ask waits on an answer");
    const page = "https://accounts.example.test/o";
    const asked = (wants: Call["wants"]): string | undefined =>
      viewsOf(holding([{ ...WORDS, wants }]), WREN)[0]?.wordsDrawn;
    expect([
      asked({
        ...answers,
        kind: "secret",
        signIn: { url: page, opens: "fromTheCard" },
      }),
      asked({ ...answers, kind: "secret", signIn: null }),
      asked({ ...answers, kind: "answer" }),
      viewsOf(holding([{ ...WORDS, key: SIGN_IN_ASKS }]), WREN)[0]?.wordsDrawn,
    ]).toEqual(["plain", "linked", "linked", "plain"]);
  });
});

describe("a question about a project's own settings", () => {
  const settings: Call = {
    ...WORDS,
    id: CallId.spelled("ask-project"),
    askedBy: "reminder",
    key: projectQuestionKey("github.com/acme/shop", "v1"),
  };
  const [one, other] = ["one", "other"].map((name) => ({
    ...settings,
    id: CallId.spelled(`ask-${name}`),
    key: name,
  }));

  test("draws its commands as they are, asks before it is cleared, and is not cleared along with others", () => {
    const views = viewsOf(holding([settings, one!, other!]), WREN);
    expect(
      views.map(({ wordsDrawn, clear, clearAll }) => [
        wordsDrawn,
        clear.asks?.title ?? null,
        clearAll?.acts.length ?? null,
      ]),
    ).toEqual([
      ["commands", "Go on without these settings?", null],
      ["linked", null, 2],
      ["linked", null, null],
    ]);
  });

  test("is only Tend's own: a Tendy's ask under such a key is any other", () => {
    const [view] = viewsOf(holding([{ ...settings, askedBy: "tendy" }]), WREN);
    expect([view?.wordsDrawn, view?.clear.word]).toEqual(["linked", "Clear"]);
  });
});

describe("an ask from a Tendy whose role is not listed, refused or gone", () => {
  test("its asker wears no role's colours and not Home's, and is named by its role in words that say it is not loaded", () => {
    const who = viewsOf(
      {
        ...data,
        tendies: data.tendies.map((one) =>
          one.id === WREN
            ? { ...one, role: RoleId.spelled("night-planner") }
            : one,
        ),
      },
      WREN,
    )[0]!.who;
    expect([who.palette as string, who.role]).toEqual([
      "unlisted",
      "Night planner, not loaded",
    ]);
  });
});

describe("where an ask's argument is", () => {
  test("an ask whose argument is a page on its asker's board offers to show that card, naming the region's title and the page; one naming none, one whose page is gone and one whose region holds no page offer nothing", () => {
    const own: Call = {
      ...WORDS,
      askedBy: "tendy",
      key: "branch",
      wants: { ...answersOf(WORDS.wants)!, holdsUp: "the release" },
    };
    const canvas = RegionId.spelled("canvas");
    const paged: Call = {
      ...own,
      wants: {
        ...answersOf(own.wants)!,
        argument: { kind: "page", region: canvas },
      },
    };
    const notes = PageId.spelled("rounding-notes");
    const drawnOn = (view: Data["drawn"][number]["view"]): Data => ({
      ...holding([paged]),
      drawn: [
        ...data.drawn,
        {
          by: WREN,
          region: canvas,
          view,
          made: { kind: "tendy", tendy: WREN },
          at: null,
        },
      ],
    });
    const [shown] = viewsOf(
      drawnOn({ kind: "page", tendy: WREN, page: notes }),
      WREN,
    );
    const [gone] = viewsOf(holding([paged]), WREN);
    const [unpaged] = viewsOf(drawnOn({ kind: "stack", items: [] }), WREN);
    const [none] = viewsOf(holding([own]), WREN);
    expect([
      shown?.argument,
      gone?.argument,
      unpaged?.argument,
      none?.argument,
    ]).toEqual([
      {
        show: { kind: "show", tendy: WREN, region: canvas },
        title: null,
        page: { tendy: WREN, page: notes },
      },
      null,
      null,
      null,
    ]);
  });

  test("an ask whose asker's board draws no canvas, as Home's own board draws none, offers no page to show, though the page is on that board", () => {
    const canvas = RegionId.spelled("canvas");
    const paged = {
      ...WORDS,
      askedBy: "tendy",
      key: "branch",
      holdsUp: "the release",
      argument: { kind: "page", region: canvas },
    } as const;
    const listed =
      'root = Stack("stack", [asks, regions])\nasks = Asks("own")\nregions = Regions()';
    const held = holding([paged]);
    const shown: Data = {
      ...held,
      descriptions: [
        ...held.descriptions.filter((one) => one.tendy !== WREN),
        { tendy: WREN, text: listed, kit: KIT_VERSION },
      ],
      drawn: [
        ...data.drawn,
        {
          by: WREN,
          region: canvas,
          view: {
            kind: "page",
            tendy: WREN,
            page: PageId.spelled("rounding-notes"),
          },
          made: { kind: "tendy", tendy: WREN },
          at: null,
        },
      ],
    };
    expect(viewsOf(shown, WREN).map((one) => one.argument)).toEqual([null]);
  });
});

test("an ask card from a Safety reviewer names it for the Tendy it reviews, never by its plant name, and its name says its role once", () => {
  const data = fixture();
  const reviewer = data.tendies.find((one) => one.id === "t-still-sedge")!;
  expect([
    askWhoOf(data, reviewer).name,
    askWhoOf(data, reviewer).role,
    askWhoOf(data, reviewer).garden,
  ]).toEqual(["Safety reviewer for Fern", null, "Fern"]);
});

test("asks on one shared map have one card, and each its own while an author is snoozed or when the map cannot be joined", () => {
  const data = sharedMapFixture();
  const [first, second] = data.asks;
  const cards = (now: Data) => now.asks.map((ask) => cardOfAsk(now, ask));
  const drawn = (now: Data) =>
    now.asks.filter(isKept).map((ask) =>
      mapKeyOf(
        askViewOf(
          now,
          now.tendies.find((one) => one.id === ask.from)!,
          ask,
          FIXTURE_NOW,
        ),
      ),
    );
  const own = [first!.id, second!.id];
  const snoozes = [{ garden: second!.from, until: "2026-12-24T10:00:00Z" }];
  const lost = {
    ask: CallId.spelled("ask-lost"),
    version: 1,
    question: 1,
    option: "Per plan",
  };
  const broken = {
    ...data,
    asks: [first!, { ...second!, map: { ...second!.map!, after: lost } }],
  };
  expect(new Set(cards(data)).size).toBe(1);
  expect([cards({ ...data, snoozes }), cards(broken)]).toEqual([own, own]);
  for (const now of [data, { ...data, snoozes }, broken])
    expect(cards(now)).toEqual(drawn(now));
});
