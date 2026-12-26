import { describe, expect, test } from "bun:test";
import {
  GATE_SAFETY,
  GATE_WORDS,
  PERSON,
  RegionId,
  SettingId,
  TEND_HAND,
  TendyId,
  type Answer,
  type Answering,
  type Call,
  type CallReply,
  type HowSaid,
  type Json,
  type Pressed,
  type Question,
  type SettingChange,
  type Telling,
  type TypedChange,
} from "../../../../packages/protocol/src/index";
import type { MachineId } from "../../../../packages/world/src/index";
import { CallId } from "../../../../packages/protocol/src/ids";
import type { Link } from "../link/index";
import { keepsWords } from "../gate/asked";
import { ASKED } from "../serve/index";
import type { SettingShown } from "../settings/index";
import {
  believed,
  doneHereWords,
  isFromHere,
  personHere,
  saidFrom,
  standsUnderNoneLinked,
  type Writing,
} from "./from-here";

const devbox = "devbox" as MachineId;
const attic = "attic" as MachineId;
const local = "local" as MachineId;
const SHED = TendyId.spelled("t-shed");
const ROOT = TendyId.spelled("t-root");
const ASK = CallId.spelled("ask-1");
const ON = SettingId.spelled("automations");
const REST = SettingId.spelled("models.release");

const app = (from?: MachineId) =>
  ({
    kind: "app",
    made: ASKED,
    claim: null,
    from: from === undefined ? "here" : { machine: from },
  }) as const;

const card = (
  askedBy: Call["askedBy"],
  labels: readonly string[],
  settings: Question["settings"],
): Call => ({
  id: ASK,
  from: SHED,
  askedBy,
  key: null,
  version: 2,
  changes: [],
  context: "",
  raisedAt: "2026-01-01T00:00:00.000Z",
  wants: {
    kind: "answer",
    questions: [
      {
        question: "Go on?",
        options: labels.map((label) => ({
          label,
          consequence: "",
          lean: false,
          whole: null,
        })),
        several: false,
        ownWords: "none",
        settings,
      },
    ],
    wait: { kind: "blocks" },
    holdsUp: null,
    overdue: false,
    argument: { kind: "none" },
    answerBy: "2026-01-02T00:00:00.000Z",
  },
});

const row = (id: SettingId, value: Json) =>
  ({ kind: "setting", id, value, now: "", says: null }) as const;

const SAFETY: Call = {
  ...card("safety", ["Allow once", "Always allow", "Refuse"], null),
  context: `Fern made a call, and Safety refused it.${keepsWords("ls -l\npwd")}`,
};

const PROPOSAL = card("proposal", ["Save", "Drop"], {
  kind: "garden",
  garden: ROOT,
  rows: [row(ON, "on"), row(REST, "never"), row(GATE_SAFETY, "yolo")],
});

const picked = (label: string, words = ""): CallReply => ({
  kind: "picked",
  labels: [label],
  words,
});

const answering = (reply: CallReply, version = 2): Answering => ({
  ask: ASK,
  version,
  replies: [reply],
});

const decision = (
  pattern: string,
  changed: Readonly<Record<string, Json>> = {},
  garden = ROOT,
): Writing => ({
  kind: "decision",
  garden,
  id: SettingId.spelled("safety-rules.decisions"),
  item: {
    says: "Always allow it",
    grants: { kind: "allow", on: "command", pattern },
    role: null,
    until: { kind: "never" },
    ...changed,
  },
});

const change = (
  changes: readonly (readonly [SettingId, Json])[],
  garden = ROOT,
): Writing => ({
  kind: "set",
  input: {
    garden,
    changes: changes.map(([id, value]): SettingChange => ({
      id,
      value,
      was: null,
    })),
  },
});

const opened = (typed: string): Writing => ({
  kind: "set",
  input: {
    garden: ROOT,
    changes: [
      { id: GATE_SAFETY, value: "yolo", was: null, typed } as TypedChange,
    ],
  },
});

const DECLARED = new Map(
  [
    [ON, "Automations", { why: "it runs by itself", runs: "later" }, "gardens"],
    [GATE_SAFETY, "Safety", { why: "it reviews", runs: "never" }, "safety"],
    [REST, "Stop a rested Tendy's program", null, "models"],
  ].map(([id, label, critical, job]) => [
    id,
    { label, critical, job: { id: job } } as unknown as SettingShown,
  ]),
);

const personWith = (afar: readonly Call[]) =>
  personHere({
    asks: { onlyTells: (ask) => ask !== ASK },
    afar: () => afar,
    settings: {
      declared: (id) => DECLARED.get(id) ?? null,
      written: (_id, value) => value,
    },
    root: () => ROOT,
  });

/** Which writes are taken while one answer is on its way to devbox, in turn. */
const during = async (
  shown: Call,
  given: Answering,
  writes: readonly (readonly [MachineId, Writing])[],
  sent: {
    readonly hand: typeof PERSON | typeof TEND_HAND;
    readonly procedure: string;
  } = { hand: PERSON, procedure: "asks.answer" },
): Promise<{
  readonly relayed: readonly boolean[];
  readonly after: readonly boolean[];
}> => {
  const relayed: boolean[] = [];
  const person = personWith([shown]);
  const finishes = () =>
    writes.map(
      ([from, write]) => person.writeRefusal(app(from), write) === null,
    );
  const link = {
    request: async () => {
      relayed.push(...finishes());
      return { kind: "answered", value: null };
    },
  } as unknown as Link;
  await person
    .relaying(devbox, link)!
    .request("c-1", sent.hand, sent.procedure, given as unknown as Json, null);
  return { relayed, after: finishes() };
};

test("the person's hand counts from this machine's own window and phone, and from the machine they sit at, never from a linked one", () => {
  expect([app(), app(local), app(devbox)].map(isFromHere)).toEqual([
    true,
    true,
    false,
  ]);
});

test("what is done only here says where, and names the phone where one may call it", () => {
  expect([
    doneHereWords("tendies.restore"),
    doneHereWords("gardens.press"),
  ]).toEqual([
    "this is done in Tend on the computer you sit at, so nothing was done",
    "this is done in Tend on the computer you sit at, or on a phone paired with it, so nothing was done",
  ]);
});

const whyOf = (answer: Answer | null): string | null =>
  answer?.kind === "refused" ? answer.refusal.why : null;

test("a garden stands under none on a linked machine where each one up to Home runs here or where the person sits, and not where one is not known", () => {
  const above = {
    [SHED]: [ROOT],
    "t-in-devbox": [TendyId.spelled("t-devbox"), ROOT],
    "t-in-seat": [TendyId.spelled("t-seat"), ROOT],
    [ROOT]: [],
  } as Readonly<Record<string, readonly TendyId[]>>;
  const under = (id: string) =>
    standsUnderNoneLinked(TendyId.spelled(id), {
      gardenOf: (one) =>
        above[one] === undefined
          ? { kind: "off" }
          : { kind: "on", garden: above[one][0] ?? one },
      above: (one) => above[one] ?? [],
      hosts: (one) => !["t-devbox", "t-seat"].includes(one),
      satAt: (one) => one === "t-seat",
    });
  expect([ROOT, SHED, "t-in-seat", "t-in-devbox", "t-lost"].map(under)).toEqual(
    [true, true, true, false, false],
  );
});

describe("what the person said", () => {
  const at = "2026-01-01T00:00:00.000Z";
  const pressed: Pressed = {
    region: RegionId.spelled("canvas"),
    at,
    label: "Go",
    tool: "shelf.put",
    input: {},
    drawnBy: { kind: "tendy", tendy: SHED },
  };
  const said = (how: HowSaid) => ({ line: "go on", answered: null, at, how });
  const telling = (...hows: readonly HowSaid[]): Telling => ({
    kind: "told",
    told: { brief: "Stack the shelf.", said: hows.map(said), pressed: [] },
  });

  test("is kept as said here from this machine's window, its phone and the machine they sit at, and as said on a linked machine from any other", () => {
    expect([app(), app(local), app(devbox)].map(saidFrom)).toEqual([
      "here",
      "here",
      "linked",
    ]);
  });

  test("on a machine linked to this one, as that machine tells it, was said there; the machine they sit at is taken at its word", () => {
    const told = telling(
      { kind: "typed", from: "here" },
      { kind: "typed", from: "unknown" },
      { kind: "pressed", pressed },
    );
    expect([believed(local, told), believed(devbox, told)]).toEqual([
      told,
      telling(
        { kind: "typed", from: "linked" },
        { kind: "typed", from: "linked" },
        { kind: "pressed", pressed },
      ),
    ]);
  });
});

describe("a request in the person's hand from a linked machine", () => {
  const value = (id: SettingId, garden = ROOT): Writing => ({
    kind: "value",
    garden,
    id,
  });

  test("hears where a critical setting is changed, and one that nothing declares, alone or in a set", () => {
    const person = personWith([]);
    const whys = [
      value(ON),
      value(GATE_SAFETY),
      value(GATE_SAFETY, SHED),
      value(SettingId.spelled("shelf.unheard")),
      change([
        [REST, "60"],
        [ON, "on"],
      ]),
      decision("ls"),
    ].map((one) => whyOf(person.writeRefusal(app(devbox), one)));
    expect(whys).toEqual([
      "Automations is changed in Tend on the computer you sit at, so nothing was changed",
      "Safety is changed in Tend on the computer you sit at, or on a phone paired with it, so nothing was changed",
      "Safety is changed in Tend on the computer you sit at, so nothing was changed",
      "shelf.unheard is changed in Tend on the computer you sit at, so nothing was changed",
      "Automations is changed in Tend on the computer you sit at, so nothing was changed",
      "safety-rules.decisions is changed in Tend on the computer you sit at, so nothing was changed",
    ]);
  });

  test("changes a setting that is not critical; from here every setting is changed", () => {
    const person = personWith([]);
    expect([
      person.writeRefusal(app(devbox), value(REST)),
      person.writeRefusal(app(devbox), change([[REST, "60"]])),
      ...[app(), app(local)].flatMap((as) => [
        person.writeRefusal(as, value(ON)),
        person.writeRefusal(as, change([[GATE_SAFETY, "yolo"]])),
        person.writeRefusal(as, decision("ls *")),
      ]),
    ]).toEqual(Array.from({ length: 8 }, () => null));
  });

  test("in Tend's own hand, hears where a listener is locked", () => {
    const tend = {
      kind: "runtime",
      hand: { kind: "tend" },
      made: ASKED,
      claim: null,
    } as const;
    const person = personWith([]);
    expect([
      whyOf(
        person.writeRefusal({ ...tend, from: { machine: devbox } }, value(ON)),
      ),
      person.writeRefusal({ ...tend, from: "here" }, value(ON)),
    ]).toEqual([
      "Automations is changed in Tend on the computer you sit at, so nothing was changed",
      null,
    ]);
  });

  test("answers a card that only tells its Tendy something, and no other", () => {
    const person = personWith([]);
    const other = CallId.spelled("ask-2");
    expect([
      person.answerRefusal(app(devbox), ASK)?.why,
      person.answerRefusal(app(devbox), other),
      person.answerRefusal(app(), ASK),
      person.answerRefusal(app(local), ASK),
    ]).toEqual([
      "This is answered in Tend on the computer you sit at, or on a phone paired with it, so nothing was done",
      null,
      null,
      null,
    ]);
  });

  test("hears where a move that changes a critical setting is asked for", () => {
    const person = personWith([]);
    const moved = (critical: boolean) => [
      { id: "x", label: "Safety", critical, was: "On", becomes: "Off" },
    ];
    expect([
      whyOf(person.moveRefusal(app(devbox), moved(true))),
      person.moveRefusal(app(devbox), moved(false)),
      person.moveRefusal(app(local), moved(true)),
    ]).toEqual([
      "A garden would run under another Safety, so this is done in Tend on the computer you sit at, and nothing was changed",
      null,
      null,
    ]);
  });
});

describe("an answer the person gave here, on its way to the machine that asked", () => {
  test("Always allow on a card that does not show the call it lets through keeps nothing, and says which machine needs the update", async () => {
    const before = { ...SAFETY, context: "Fern made a call, refused." };
    const whys: (string | null)[] = [];
    const person = personWith([before]);
    const link = {
      request: async () => {
        whys.push(whyOf(person.writeRefusal(app(devbox), decision("ls"))));
        whys.push(whyOf(person.writeRefusal(app(attic), decision("ls"))));
        return { kind: "answered", value: null };
      },
    } as unknown as Link;
    const relaying = person.relaying(devbox, link)!;
    for (const label of ["Always allow", "Allow once"])
      await relaying.request(
        "c-1",
        PERSON,
        "asks.answer",
        answering(picked(label)) as unknown as Json,
        null,
      );
    const elsewhere =
      "safety-rules.decisions is changed in Tend on the computer you sit at, so nothing was changed";
    expect(whys).toEqual([
      "Always allow was not kept: devbox needs the update first. Allow once lets this call run.",
      elsewhere,
      elsewhere,
      elsewhere,
    ]);
  });

  test("Always allow lets that machine add one decision, about the very call the card shows, and only until the answer is through", async () => {
    const taken = decision("ls -l\npwd");
    const writes: readonly (readonly [MachineId, Writing])[] = [
      [attic, taken],
      [devbox, decision("ls -l\npwd", {}, SHED)],
      [devbox, decision("ls -l")],
      [devbox, decision("pwd")],
      [devbox, decision("ls -l\n│ pwd")],
      [devbox, decision("ls -l\npwd\u200b")],
      [devbox, change([[ON, "on"]])],
      [devbox, decision("ls *")],
      [devbox, decision("cat {cwd}/notes")],
      [devbox, decision("~/bin/sync")],
      [
        devbox,
        decision("ls -l\npwd", {
          grants: { kind: "refuse", on: "command", pattern: "ls -l\npwd" },
        }),
      ],
      [devbox, decision("ls -l\npwd", { grants: { kind: "readOnlyGit" } })],
      [devbox, taken],
      [devbox, decision("pwd")],
    ];
    expect(
      await during(SAFETY, answering(picked("Always allow")), writes),
    ).toEqual({
      relayed: writes.map(
        ([from, write]) => from === devbox && write === taken,
      ),
      after: writes.map(() => false),
    });
  });

  test("Save lets that machine write what the card showed, once, for that garden alone", async () => {
    expect(
      (
        await during(PROPOSAL, answering(picked("Save")), [
          [devbox, change([[ON, "on"]], SHED)],
          [devbox, change([[ON, "off"]])],
          [
            devbox,
            change([
              [ON, "on"],
              [SettingId.spelled("models.banned"), []],
            ]),
          ],
          [devbox, decision("ls")],
          [
            devbox,
            change([
              [ON, "on"],
              [REST, "never"],
            ]),
          ],
          [
            devbox,
            change([
              [ON, "on"],
              [REST, "never"],
            ]),
          ],
        ])
      ).relayed,
    ).toEqual([false, false, false, false, true, false]);
  });

  test("what the person changed on the card is what may be written, not what was proposed", async () => {
    const edited = answering({
      kind: "edited",
      labels: ["Save"],
      words: "",
      edits: [{ id: ON, value: "off" }],
    });
    expect(
      (
        await during(PROPOSAL, edited, [
          [devbox, change([[ON, "on"]])],
          [devbox, change([[ON, "off"]])],
        ])
      ).relayed,
    ).toEqual([false, true]);
  });

  test("words that open the gate count only when the person typed them", async () => {
    const said = async (words: string) =>
      (
        await during(PROPOSAL, answering(picked("Save", words)), [
          [devbox, opened(GATE_WORDS)],
        ])
      ).relayed;
    expect([await said(""), await said(GATE_WORDS)]).toEqual([[false], [true]]);
  });

  test("only the person's answer to the card as it stands lets that machine write", async () => {
    const writes = [
      [devbox, decision("ls")],
      [devbox, change([[ON, "on"]])],
    ] as const;
    const none = { relayed: [false, false], after: [false, false] };
    expect([
      await during(SAFETY, answering(picked("Allow once")), writes),
      await during(SAFETY, answering(picked("Always allow"), 1), writes),
      await during(PROPOSAL, answering(picked("Drop")), writes),
      await during(
        PROPOSAL,
        answering({ kind: "skipped", words: "Save" }),
        writes,
      ),
      await during(
        card("tendy", ["Always allow"], null),
        answering(picked("Always allow")),
        writes,
      ),
      await during(SAFETY, answering(picked("Always allow")), writes, {
        hand: PERSON,
        procedure: "asks.dismiss",
      }),
      await during(SAFETY, answering(picked("Always allow")), writes, {
        hand: TEND_HAND,
        procedure: "asks.answer",
      }),
    ]).toEqual([none, none, none, none, none, none, none]);
  });
});
