import { describe, expect, test } from "bun:test";

import {
  answersOf,
  answering as answerInput,
  arguedPage,
  ask,
  askerOf,
  askPage,
  lookRefusal,
  opensOutside,
  question,
  questionsOf,
  questionsRefusal,
  NO_OPTIONS,
  NO_QUESTIONS,
  signInHost,
} from "./ask";
import { decodeWith } from "./decode";
import { TendyId } from "./ids";

const anAsk = (options: readonly unknown[]): unknown => ({
  id: "ask-7",
  from: "t-quiet-heron",
  askedBy: "tendy",
  key: "ticket-source",
  version: 1,
  changes: [],
  context: "Two ticket sources.",
  raisedAt: "2026-10-28T10:02:00Z",
  wants: answering(
    [
      {
        question: "Which wins?",
        options,
        several: false,
        ownWords: "none",
        settings: null,
      },
    ],
    WAITING,
  ),
});

const WAITING = {
  holdsUp: "the import of tickets",
  answerBy: "2026-10-28T12:00:00Z",
  overdue: false,
  argument: { kind: "none" },
};

const answering = (
  questions: readonly unknown[],
  waiting: Record<string, unknown>,
): unknown => ({
  kind: "answer",
  questions,
  wait: { kind: "blocks" },
  ...waiting,
});

const LOOK = { kind: "look", what: "the demo", at: { kind: "none" } };

const option = (label: string, lean: boolean): unknown => ({
  label,
  consequence: `${label} wins`,
  lean,
  whole: null,
});

const heldBy = (settings: unknown): unknown => {
  const { wants, ...rest } = anAsk([]) as { readonly wants: object };
  return {
    ...rest,
    askedBy: "proposal",
    wants: {
      ...wants,
      questions: [
        {
          question: "Change 1 setting in Home",
          options: [option("Save", false), option("Drop", false)],
          several: false,
          ownWords: "each option",
          settings,
        },
      ],
    },
  };
};

const settingsIn = (settings: unknown): unknown => {
  const read = decodeWith(ask, heldBy(settings));
  return read.kind === "decoded"
    ? questionsOf(read.value)[0]?.settings
    : read.why;
};

const GATE_ROW = {
  kind: "setting",
  id: "gate.safety",
  value: "yolo",
  now: "Reviews each call",
};

const TYPED_ROW = { kind: "secret", id: "a.key", label: "A key", why: null };

describe("the settings a question holds", () => {
  test("a row says what its setting is called, what the value reads as and why it is critical, and a machine's own settings say the same with no value of their own", () => {
    const critical = { why: "it is the fence", runs: "never" };
    const garden = {
      kind: "garden",
      garden: "home",
      rows: [
        {
          ...GATE_ROW,
          says: {
            label: "Safety",
            to: "Lets every call through",
            effect: null,
            critical,
          },
        },
        TYPED_ROW,
      ],
    };
    const machine = {
      kind: "machine",
      machine: "local",
      rows: [{ id: "code.own", label: "Your folder", to: "/own", critical }],
    };
    expect([garden, machine].map(settingsIn) as unknown[]).toEqual([
      garden,
      machine,
    ]);
  });

  test("a set kept or sent from before a row said what its setting is reads as one that says nothing, so nothing takes it for a setting that is not critical", () => {
    expect(settingsIn({ garden: "home", rows: [GATE_ROW, TYPED_ROW] })).toEqual(
      {
        kind: "garden",
        garden: TendyId.spelled("home"),
        rows: [{ ...GATE_ROW, says: null }, TYPED_ROW],
      } as never,
    );
  });
});

describe("an ask", () => {
  test("a shared ask and its version list cross the wire, and the ordinary answer shape stays unchanged", () => {
    const peer = { ask: "ask-earlier", version: 3 };
    const map = {
      name: "Import",
      garden: "t-fern",
      after: { ...peer, question: 2, option: "Keep" },
    };
    const shared = {
      ...(anAsk([option("Linear", true)]) as object),
      map,
      subject: "Comments",
    };
    expect<unknown>(decodeWith(ask, shared)).toEqual({
      kind: "decoded",
      value: shared,
    });
    const reply = {
      ask: "ask-7",
      version: 1,
      replies: [{ kind: "skipped", words: "" }],
    };
    for (const value of [
      reply,
      { ...reply, together: [peer, { ask: "ask-7", version: 1 }] },
    ])
      expect<unknown>(decodeWith(answerInput, value)).toEqual({
        kind: "decoded",
        value,
      });
    expect(
      decodeWith(answerInput, { ...reply, together: [{ ask: "ask-earlier" }] })
        .kind,
    ).toBe("refused");
  });

  test("follow-ups round trip with their condition and cannot refer back to themselves on the wire", () => {
    const parent = {
      question: "Which wins?",
      options: [option("Linear", true)],
      several: false,
      ownWords: "each option",
      settings: null,
    };
    const linked = (number: number) => ({
      ...(anAsk([]) as object),
      subject: "Ticket import",
      wants: answering(
        [
          parent,
          {
            ...parent,
            question: "Import comments?",
            when: { question: number, option: "Linear" },
          },
        ],
        WAITING,
      ),
    });
    expect<unknown>(decodeWith(ask, linked(1))).toEqual({
      kind: "decoded",
      value: linked(1),
    });
    expect(decodeWith(ask, linked(2)).kind).toBe("refused");
  });

  test("carries when it wants an answer by, and the asker's lean on at most one option", () => {
    const decoded = decodeWith(
      ask,
      anAsk([option("Linear", true), option("GitHub", false)]),
    );
    expect(
      decoded.kind === "decoded" && answersOf(decoded.value.wants)?.answerBy,
    ).toBe("2026-10-28T12:00:00Z");
    expect(
      decodeWith(ask, anAsk([option("Linear", true), option("GitHub", true)])),
    ).toEqual({
      kind: "refused",
      why: 'value.wants.questions[0]: 2 options lean in "Which wins?"; at most one may',
    });
  });

  test("is refused without its answer-by time or with a field it does not name", () => {
    const { answerBy: _, ...without } = WAITING;
    expect(
      decodeWith(ask, {
        ...(anAsk([]) as object),
        wants: answering([], without),
      }).kind,
    ).toBe("refused");
    expect(
      decodeWith(ask, { ...(anAsk([]) as object), priority: "high" }).kind,
    ).toBe("refused");
    expect(
      decodeWith(ask, {
        ...(anAsk([]) as object),
        wants: { kind: "answer", questions: [], wait: "blocks" },
      }).kind,
    ).toBe("refused");
    expect(
      decodeWith(ask, {
        ...(anAsk([]) as object),
        wants: { kind: "trouble", trouble: { kind: "unrevived", why: "kept" } },
      }).kind,
    ).toBe("refused");
  });

  test("says who asked it, a Tendy or its program, and how each question is answered: one pick or several, and words shown, masked or none", () => {
    const decoded = decodeWith(ask, {
      ...(anAsk([option("Unit", false)]) as object),
      askedBy: "program",
      wants: answering(
        [
          {
            question: "Which?",
            options: [option("Unit", false)],
            several: true,
            ownWords: "masked",
            settings: null,
          },
        ],
        WAITING,
      ),
    });
    expect(
      decoded.kind === "decoded" && [
        decoded.value.askedBy,
        questionsOf(decoded.value)[0]?.several,
        questionsOf(decoded.value)[0]?.ownWords,
      ],
    ).toEqual(["program", true, "masked"]);
    expect(
      decodeWith(ask, { ...(anAsk([]) as object), askedBy: "person" }).kind,
    ).toBe("refused");
    expect(
      decodeWith(ask, {
        ...(anAsk([]) as object),
        wants: answering(
          [
            {
              question: "Which?",
              options: [],
              several: false,
              ownWords: "hidden",
            },
          ],
          WAITING,
        ),
      }).kind,
    ).toBe("refused");
    const { askedBy: _, ...unsaid } = anAsk([]) as Record<string, unknown>;
    expect(decodeWith(ask, unsaid).kind).toBe("refused");
  });

  test("carries its key, what waiting on it holds up, its version and each change with when and whether its options changed", () => {
    const change = {
      at: "2026-10-28T10:30:00Z",
      why: "GitHub was measured too slow",
      options: "changed",
    };
    const decoded = decodeWith(ask, {
      ...(anAsk([option("Linear", true)]) as object),
      version: 2,
      changes: [change],
    });
    expect(decoded).toEqual({
      kind: "decoded",
      value: expect.objectContaining({
        key: "ticket-source",
        version: 2,
        changes: [change],
        wants: expect.objectContaining({ holdsUp: "the import of tickets" }),
      }),
    });
    expect(
      decodeWith(ask, {
        ...(anAsk([]) as object),
        changes: [{ ...change, options: "some" }],
      }).kind,
    ).toBe("refused");
  });

  test("is refused on the wire without its argument, and names a page of its asker's board or none", () => {
    const { argument: _, ...without } = WAITING;
    const paged = decodeWith(ask, {
      ...(anAsk([]) as object),
      wants: answering([], {
        ...WAITING,
        argument: { kind: "page", region: "canvas" },
      }),
    });
    expect(
      decodeWith(ask, {
        ...(anAsk([]) as object),
        wants: answering([], without),
      }).kind,
    ).toBe("refused");
    expect(paged).toEqual({
      kind: "decoded",
      value: expect.objectContaining({
        wants: expect.objectContaining({
          argument: { kind: "page", region: "canvas" },
        }),
      }),
    });
  });

  test("an ask without its key, version or changes, or wanting an answer without its holds-up line or overdue mark, is refused, as no older shape is read", () => {
    const whole = anAsk([option("Linear", true)]) as Record<string, unknown>;
    const without = ["key", "version", "changes"].map(
      (field) =>
        decodeWith(
          ask,
          Object.fromEntries(
            Object.entries(whole).filter(([name]) => name !== field),
          ),
        ).kind,
    );
    const waitingWithout = ["holdsUp", "overdue"].map(
      (field) =>
        decodeWith(ask, {
          ...whole,
          wants: answering(
            [],
            Object.fromEntries(
              Object.entries(WAITING).filter(([name]) => name !== field),
            ),
          ),
        }).kind,
    );
    expect([
      decodeWith(ask, whole).kind,
      ...without,
      ...waitingWithout,
    ]).toEqual([
      "decoded",
      "refused",
      "refused",
      "refused",
      "refused",
      "refused",
    ]);
  });

  test("a look waits on no reply, so it carries no holds-up line, answer-by time, overdue mark or argument, and one that does is refused", () => {
    const whole = anAsk([]) as Record<string, unknown>;
    const look = decodeWith(ask, { ...whole, wants: LOOK });
    expect(
      look.kind === "decoded" && [
        answersOf(look.value.wants),
        arguedPage(look.value),
      ],
    ).toEqual([null, null]);
    const filled = Object.entries(WAITING).map(
      ([name, value]) =>
        decodeWith(ask, { ...whole, wants: { ...LOOK, [name]: value } }).kind,
    );
    expect(filled).toEqual(["refused", "refused", "refused", "refused"]);
  });

  test("is asked by a Tendy; the person and Tend ask nothing", () => {
    const tendy = TendyId.spelled("t-quiet-heron");
    expect(askerOf({ kind: "tendy", tendy })).toBe(tendy);
    expect([askerOf({ kind: "person" }), askerOf({ kind: "tend" })]).toEqual([
      null,
      null,
    ]);
  });

  test("a call for a secret or a sign-in names the page it opens; one for an answer or a look opens none", () => {
    const waits = {
      questions: [],
      wait: { kind: "blocks" },
      holdsUp: null,
      answerBy: "2026-10-28T12:00:00Z",
      overdue: false,
      argument: { kind: "none" },
    } as const;
    expect(askPage({ kind: "answer", ...waits })).toBeNull();
    expect(
      askPage({ kind: "look", what: "the demo", at: { kind: "none" } }),
    ).toBeNull();
    expect(askPage({ kind: "secret", signIn: null, ...waits })).toBeNull();
    expect(
      askPage({
        kind: "secret",
        signIn: { url: "https://accounts.example.com/o", opens: "fromTheCard" },
        ...waits,
      }),
    ).toBe("https://accounts.example.com/o");
    expect(
      askPage({
        kind: "signIn",
        url: "https://github.com/login/device",
        ...waits,
      }),
    ).toBe("https://github.com/login/device");
  });

  test("a sign-in page shows its host only for a plain https address", () => {
    expect(signInHost("https://github.com/login/device")).toBe("github.com");
    expect([
      signInHost("http://github.com"),
      signInHost("https://user:pw@github.com"),
      signInHost("not a url"),
    ]).toEqual([null, null, null]);
  });

  test("an ask in the shape from before a call said what it wants, with its field, questions and wait beside each other, is refused", () => {
    const { wants: _wants, ...rest } = anAsk([
      option("Linear", true),
    ]) as Record<string, unknown>;
    const questions = [
      {
        question: "Which wins?",
        options: [option("Linear", true)],
        several: false,
        ownWords: "none",
        settings: null,
      },
    ];
    expect(
      decodeWith(ask, {
        ...rest,
        questions,
        wait: { kind: "blocks" },
        field: { kind: "choice" },
      }).kind,
    ).toBe("refused");
  });

  test("an ask with no question, or a question with no option, is refused, as the person answers by picking", () => {
    const one = {
      question: "Which wins?",
      options: [
        {
          label: "Linear",
          consequence: "Linear wins",
          lean: true,
          whole: null,
        },
      ],
      several: false,
    };
    expect([
      questionsRefusal([]),
      questionsRefusal([{ ...one, options: [] }]),
      questionsRefusal([one]),
    ]).toEqual([NO_QUESTIONS, NO_OPTIONS, null]);
  });
});

test("an address opens outside only as the window's own rule has it", () => {
  const opens = [
    "https://example.com/refunds",
    "http://127.0.0.1:5173/",
    "mailto:fern@example.com",
  ];
  const stays = [
    "javascript:alert(1)",
    "file:///etc/hosts",
    "data:text/html,x",
    "example.com",
    "https://",
    "https:///etc/hosts",
    "https://example.com/two words",
    " https://example.com",
    "mailto:",
    `https://example.com/${"a".repeat(8 * 1024)}`,
  ];
  expect([opens.map(opensOutside), stays.map(opensOutside)]).toEqual([
    opens.map(() => true),
    stays.map(() => false),
  ]);
});

test("a look nobody could open is refused in words that name the address, cut short, and what to give instead", () => {
  const why = lookRefusal({
    kind: "link",
    url: `data:text/html,${"x".repeat(500)}`,
  })!;
  expect([
    why.includes("data:text/html,"),
    why.length < 500,
    ["https://", "kind file", "board.page"].every((one) => why.includes(one)),
    lookRefusal({ kind: "link", url: "https://example.com" }),
    lookRefusal({ kind: "none" }),
  ]).toEqual([true, true, true, null, null]);
});

test("an option says that leaving the card picks it, or nothing of it, so an older Tend reads every other card", () => {
  const plain = { label: "Not now", consequence: "", lean: false, whole: null };
  const asked = (option: object) =>
    decodeWith(question, {
      question: "Let them?",
      options: [option],
      several: false,
      ownWords: "none",
      settings: null,
    });
  const options = [plain, { ...plain, whenLeft: true }];
  expect(options.map((one) => asked(one))).toMatchObject(
    options.map((one) => ({ kind: "decoded", value: { options: [one] } })),
  );
  expect(JSON.stringify(asked(plain))).not.toContain("whenLeft");
  expect(asked({ ...plain, whenLeft: false }).kind).toBe("refused");
});

test("a sign-in card kept before its link said how it opens reads as one opened from the card", () => {
  const kept = {
    ...(anAsk([]) as Record<string, unknown>),
    wants: {
      kind: "secret",
      signIn: "https://accounts.example.com/o",
      questions: [],
      wait: { kind: "blocks" },
      ...WAITING,
    },
  };
  const read = decodeWith(ask, kept);
  expect(
    read.kind === "decoded" && read.value.wants.kind === "secret"
      ? read.value.wants.signIn
      : read,
  ).toEqual({ url: "https://accounts.example.com/o", opens: "fromTheCard" });
});
