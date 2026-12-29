import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import {
  questionsOf,
  waitOf,
  A_FREE_TURN,
  json,
  PERSON_ZONE,
  RoleId,
  untilOf,
  wokeKey,
  type Call,
  type At,
  type Json,
  type TendyId,
  type TendyLine,
} from "../../../packages/protocol/src/index";
import { realWorld } from "../../../packages/world/src/real";
import { openWriter } from "./state/index";
import { WOKEN, wokenPart } from "./tendies/snoozes";
import { nowAt } from "../../../packages/world/src/index";
import { NONE } from "../../../packages/programs/src/index";
import { done } from "../../../packages/tend/src/answers";
import {
  backyardStaysWords,
  BACKYARD_ROLE_WORDS,
  intoBackyardWords,
  snoozedWithMovesWords,
} from "./tendies/index";
import { openAgainWords } from "./tendies/forks";
import {
  awakeWords,
  backInWords,
  grewEndedWords,
  wakesWithWords,
  insideWords,
  lateWords,
  nestedWords,
  newEndFyi,
  snoozedFyi,
  wokeFyi,
} from "./snoozes/index";
import {
  answerCard,
  cutOff,
  leapedUntil,
  shelfAsk,
  buildersAtHome,
  buildersOn,
  cleanupScratch,
  doneWith,
  firstData,
  realRolesCode,
  scratch,
  farBuilder,
  homeTendyIn,
  kindOfBody,
  launched,
  linesOf,
  linkedPair,
  proposalsOf,
  refusedWhy,
  rowsOf,
  rpc,
  rpcAnswer,
  sayOf,
  SHED,
  startBuilder,
  startUnder,
  tendyToken,
  until,
  type Builders,
  type Daemon,
  type Posted,
} from "./test-support/compose-harness";
import {
  homeOnly,
  movedTo,
  rootPair,
} from "./test-support/compose-peer-harness";
import { gardenTreeOf } from "../../../packages/view/src/fill";

afterEach(cleanupScratch);

const HOUR_MS = 3_600_000;
const FIVE_MINUTES_MS = 300_000;
const LATER_TODAY = { kind: "preset", preset: "laterToday" } as const;
const TOMORROW = { kind: "preset", preset: "tomorrowMorning" } as const;
const AWAKE = { kind: "awake" } as const;
const SIX_PM = "2026-01-05T18:00:00.000Z";

const inUtc = async (daemon: Daemon): Promise<void> => {
  await rpc(daemon, "stored.write", daemon.app, {
    key: PERSON_ZONE,
    value: "UTC",
  });
};

const zoneOn = async (daemon: Daemon): Promise<Json> =>
  (
    (await rpcAnswer(daemon, "stored.read", daemon.app, {
      key: PERSON_ZONE,
    })) as { readonly value: Json }
  ).value;

const snooze = async (
  daemon: Daemon,
  of: TendyId,
  until: Json,
  why = "",
): Promise<Json> =>
  (await rpc(daemon, "tendies.snooze", daemon.app, { of, until, why })).body;

const under = (
  lines: readonly TendyLine[],
  parent: TendyId,
): readonly TendyId[] =>
  lines.filter((one) => one.parent === parent).map((one) => one.id);

const parentIn = (
  lines: readonly TendyLine[],
  tendy: TendyId,
): TendyId | null => lines.find((one) => one.id === tendy)?.parent ?? null;

const backyardIn = (lines: readonly TendyLine[]): TendyId | null =>
  lines.find((one) => one.name === "Backyard")?.id ?? null;

type Garden = {
  readonly daemon: Builders;
  readonly m: TendyId;
  readonly b: TendyId;
  readonly g: TendyId;
  readonly c: TendyId;
};

const threeUnderM = async (code: string | null = null): Promise<Garden> => {
  const daemon =
    code === null
      ? await buildersAtHome()
      : await buildersOn(await scratch(), NONE, code);
  await inUtc(daemon);
  const m = await startUnder(daemon, "builder", daemon.home);
  const b = await startUnder(daemon, "builder", m);
  const g = await startUnder(daemon, "builder", m);
  const c = await startUnder(daemon, "builder", m);
  return { daemon, m, b, g, c };
};

const CONTINUED = "Continue the interrupted work.";

const M_RULES = [
  { kind: "tool", tier: "allow", pattern: "shelf.peek*" },
] as const;

const READS_TOOL = `import { defineToolkit, done } from "tend"

export default defineToolkit({
  id: "reads",
  name: "Reads",
  needs: "Needs nothing beside it.",
  jobs: [],
  results: [],
  settings: [],
  secrets: [],
  tools: { rules: { says: "The Safety rules the caller runs under.", input: {}, onlyReads: true, calledBy: "anyone", call: async (tend) => done("rules", tend.items("safety-rules.rules")) } },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  ended: async () => {},
})
`;

const readsCode = async (): Promise<string> => {
  const code = await realRolesCode();
  await mkdir(`${code}/toolkits/reads`);
  await writeFile(`${code}/toolkits/reads/index.ts`, READS_TOOL);
  const builder = await readFile(`${code}/roles/builder/index.ts`, "utf8");
  await writeFile(
    `${code}/roles/builder/index.ts`,
    builder.replace(`"ends.end",`, `"ends.end",\n    "reads.rules",`),
  );
  return code;
};

const tokenOf = async (daemon: Daemon, tendy: TendyId): Promise<string> => {
  daemon.program.play([{ kind: "say", text: "here" }]);
  await rpc(daemon, "tendies.say", daemon.app, {
    tendy,
    words: "be here",
    id: sayOf(`be here ${tendy}`),
    goes: "now",
    files: [],
    pointed: [],
  });
  await until(
    async () =>
      daemon.program.launches().findIndex((plan) => plan.cwd.endsWith(tendy)),
    (at) => at >= 0,
  );
  return tendyToken(
    daemon,
    daemon.program.launches().findIndex((plan) => plan.cwd.endsWith(tendy)),
  );
};

const toldNext = async (
  daemon: Daemon,
  tendy: TendyId,
  words: string,
): Promise<string> => {
  daemon.program.play([{ kind: "say", text: "noted" }]);
  await rpc(daemon, "tendies.say", daemon.app, {
    tendy,
    words: "go on",
    id: sayOf(`go on ${words}`),
    goes: "now",
    files: [],
    pointed: [],
  });
  const rows = await until(
    () => rowsOf(daemon, tendy),
    (seen) =>
      seen.some((row) => row.kind === "mail" && row.words.includes(words)),
  );
  return rows
    .flatMap((row) => (row.kind === "mail" ? [row.words] : []))
    .join("\n");
};

const wokenBack = (
  daemon: Builders,
  g: TendyId,
  parent: TendyId,
): Promise<readonly TendyLine[]> =>
  until(
    async () => {
      daemon.clock.advance(0);
      return await linesOf(daemon);
    },
    (lines) => parentIn(lines, g) === parent,
  );

describe("a garden snoozes into this machine's Backyard and wakes back to its exact place", () => {
  test("G between B and C under M snoozes into the Backyard, which Tend makes under Home, and wakes at its time back between B and C, every Tendy in it told both times", async () => {
    const { daemon, m, b, g, c } = await threeUnderM();
    const snoozed = await snooze(
      daemon,
      g,
      LATER_TODAY,
      "waits on Friday's release",
    );
    const asleep = await linesOf(daemon);
    const yard = backyardIn(asleep)!;
    daemon.clock.advance(9 * HOUR_MS);
    const awake = await wokenBack(daemon, g, m);
    const name = awake.find((one) => one.id === g)!.name;
    const told = await toldNext(
      daemon,
      g,
      wokeFyi(name, awake.find((one) => one.id === m)!.name),
    );
    await daemon.stop();
    expect(snoozed).toEqual({ kind: "done", done: { snoozed: SIX_PM } });
    expect([
      parentIn(asleep, yard),
      parentIn(asleep, g),
      under(asleep, m),
    ]).toEqual([daemon.home, yard, [b, c]]);
    expect([under(awake, m), under(awake, yard)]).toEqual([[b, g, c], []]);
    expect([
      told.includes(snoozedFyi(name, "18:00")),
      told.includes(wokeFyi(name, awake.find((one) => one.id === m)!.name)),
      told.includes("its time was"),
    ]).toEqual([true, true, false]);
  });

  test("G's own Tendy runs under M's Safety rules and Automations before, during and after the snooze, though G stands under the Backyard meanwhile", async () => {
    const { daemon, m, g } = await threeUnderM(await readsCode());
    for (const [id, value] of [
      ["automations", "on"],
      ["safety-rules.rules", M_RULES],
    ] as const)
      expect(
        kindOfBody(
          (
            await rpc(daemon, "settings.write", daemon.app, {
              tendy: m,
              id,
              path: [],
              value,
            })
          ).body,
        ),
      ).toBe("done");
    const token = await tokenOf(daemon, g);
    const runsUnder = async () => [
      (await firstData(daemon)).data.tendies.find((one) => one.id === g)?.holds
        ?.looking,
      doneWith(
        await rpcAnswer(daemon, "tools.call", token, {
          call: "reads.rules",
          input: {},
        }),
        "rules",
        json,
      ),
    ];
    const before = await runsUnder();
    await snooze(daemon, g, LATER_TODAY);
    const during = await runsUnder();
    await snooze(daemon, g, AWAKE);
    const after = await runsUnder();
    await daemon.stop();
    expect(before).toEqual([
      { kind: "looks" },
      [{ value: M_RULES[0], from: { kind: "chosen", at: m } }],
    ]);
    expect([during, after]).toEqual([before, before]);
  });

  test("a new end moves no row, tells G its new time, and the old time no longer wakes it", async () => {
    const { daemon, g } = await threeUnderM();
    await snooze(daemon, g, LATER_TODAY);
    const first = await linesOf(daemon);
    const again = await snooze(daemon, g, TOMORROW);
    const second = await linesOf(daemon);
    const told = await toldNext(
      daemon,
      g,
      newEndFyi(first.find((one) => one.id === g)!.name, "Tue 9:00"),
    );
    daemon.clock.advance(10 * HOUR_MS);
    const still = await snooze(daemon, g, TOMORROW);
    const evening = await linesOf(daemon);
    await daemon.stop();
    expect(again).toEqual({
      kind: "done",
      done: { newEnd: "2026-01-06T09:00:00.000Z" },
    });
    expect(second.map((one) => [one.id, one.parent])).toEqual(
      first.map((one) => [one.id, one.parent]),
    );
    expect([
      told.includes("now snoozed until Tue 9:00"),
      still,
      parentIn(evening, g),
    ]).toEqual([
      true,
      { kind: "done", done: { newEnd: "2026-01-06T09:00:00.000Z" } },
      backyardIn(first),
    ]);
  });

  test("a garden whose time passed while Tend was down wakes as Tend starts and says so, and its cut turn is revived in its place under M's Automations", async () => {
    const { daemon, m, b, g, c } = await threeUnderM();
    expect(
      kindOfBody(
        (
          await rpc(daemon, "settings.write", daemon.app, {
            tendy: m,
            id: "automations",
            path: [],
            value: "on",
          })
        ).body,
      ),
    ).toBe("done");
    daemon.program.play([
      { kind: "say", text: "on it" },
      { kind: "agent", name: "helper" },
    ]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy: g,
      words: "build the shelf",
      id: sayOf("build the shelf"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      async () =>
        (
          (await rpc(daemon, "tendies.state", daemon.app, { tendy: g }))
            .body as { readonly kind: string }
        ).kind,
      (kind) => kind === "working",
    );
    await snooze(daemon, g, LATER_TODAY);
    await daemon.stop();
    daemon.clock.hold(10 * HOUR_MS);
    const again = await daemon.restart();
    const lines = await linesOf(again);
    const rows = await until(
      () => rowsOf(again, g),
      (seen) =>
        seen.some((row) => row.kind === "mail" && row.words === CONTINUED),
    );
    const mail = rows.flatMap((row) =>
      row.kind === "mail" ? [row.words] : [],
    );
    await again.stop();
    expect(under(lines, m)).toEqual([b, g, c]);
    expect([
      mail.some((words) => words.includes(lateWords("19:00", "18:00", true))),
      mail.filter((words) => words === CONTINUED).length,
    ]).toEqual([true, 1]);
  });

  test("a wall clock that jumps past the time wakes the garden within five minutes, with the late words", async () => {
    const { daemon, m, g } = await threeUnderM();
    await snooze(daemon, g, LATER_TODAY);
    daemon.clock.stepWall(10 * HOUR_MS);
    daemon.clock.advance(FIVE_MINUTES_MS);
    await wokenBack(daemon, g, m);
    const told = await toldNext(daemon, g, "its time was");
    await daemon.stop();
    expect(told).toContain(lateWords("19:05", "18:00", false));
  });

  test("with M ended while G sleeps, G wakes under M's parent, last among Home's gardens", async () => {
    const { daemon, m, b, g, c } = await threeUnderM();
    await snooze(daemon, g, LATER_TODAY);
    for (const one of [b, c, m])
      expect(
        kindOfBody(
          (
            await rpc(daemon, "tendies.end", daemon.app, {
              tendy: one,
              why: "done",
            })
          ).body,
        ),
      ).toBe("done");
    const woke = await snooze(daemon, g, AWAKE);
    const lines = await linesOf(daemon);
    await daemon.stop();
    expect(woke).toEqual({ kind: "done", done: { woken: daemon.home } });
    expect(under(lines, daemon.home).at(-1)).toBe(g);
  });

  test("F snoozed inside a snoozed T, then T ended: F wakes into T's own place, M, never the Backyard; and F's end earlier than T's is refused", async () => {
    const { daemon, m } = await threeUnderM();
    const t = await startUnder(daemon, "builder", m);
    const f = await startUnder(daemon, "builder", t);
    await snooze(daemon, t, LATER_TODAY);
    const wakeAlone = await snooze(daemon, f, AWAKE);
    const earlier = await snooze(daemon, f, {
      kind: "at",
      at: "2026-01-05T12:00:00+00:00",
    });
    const later = await snooze(daemon, f, TOMORROW);
    const asleep = await linesOf(daemon);
    const named = (id: TendyId): string =>
      asleep.find((one) => one.id === id)!.name;
    expect(
      kindOfBody(
        (
          await rpc(daemon, "tendies.end", daemon.app, {
            tendy: t,
            why: "done",
          })
        ).body,
      ),
    ).toBe("done");
    const woke = await snooze(daemon, f, AWAKE);
    const lines = await linesOf(daemon);
    await daemon.stop();
    expect(refusedWhy(wakeAlone)).toBe(
      wakesWithWords(named(f), named(t), "18:00"),
    );
    expect(refusedWhy(earlier)).toBe(nestedWords(named(f), named(t), "18:00"));
    expect(kindOfBody(later)).toBe("done");
    expect([woke, under(lines, m).at(-1)]).toEqual([
      { kind: "done", done: { woken: m } },
      f,
    ]);
  });

  test("G ended while it sleeps keeps where it grew, comes back awake to its old place when restored, and its time no longer wakes it", async () => {
    const { daemon, m, b, g, c } = await threeUnderM();
    await snooze(daemon, g, LATER_TODAY);
    expect(
      kindOfBody(
        (
          await rpc(daemon, "tendies.end", daemon.app, {
            tendy: g,
            why: "not now",
          })
        ).body,
      ),
    ).toBe("done");
    const archived = (
      await rpcAnswer(daemon, "tendies.archived", daemon.app, {})
    ).find((one) => one.id === g);
    expect(
      kindOfBody(
        (await rpc(daemon, "tendies.restore", daemon.app, { tendy: g })).body,
      ),
    ).toBe("done");
    const restored = await linesOf(daemon);
    daemon.clock.advance(10 * HOUR_MS);
    const awake = await snooze(daemon, g, AWAKE);
    const rows = JSON.stringify(await rowsOf(daemon, g));
    await daemon.stop();
    expect(archived?.parent).toBe(m);
    expect(under(restored, m)).toEqual([b, g, c]);
    expect([rows.includes("awake again"), refusedWhy(awake)]).toEqual([
      false,
      awakeWords(restored.find((one) => one.id === g)!.name),
    ]);
  });
});

describe("who sees a sleeping garden, and who acts on it", () => {
  test("the Backyard's Tendy lists G and mails it, and is refused renaming or ending it; M, the garden G grew in, still lists it and ends it", async () => {
    const { daemon, m, g } = await threeUnderM();
    await snooze(daemon, g, LATER_TODAY);
    const yard = backyardIn(await linesOf(daemon))!;
    const [byYard, byM] = [
      await tokenOf(daemon, yard),
      await tokenOf(daemon, m),
    ];
    const call = async (token: string, name: string, input: Json) =>
      rpcAnswer(daemon, "tools.call", token, { call: name, input });
    const lists = async (token: string) =>
      doneWith(
        await call(token, "garden.peers", {}),
        "peers",
        json,
      ) as readonly { readonly id: string }[];
    const kind = (answer: Awaited<ReturnType<typeof call>>): string =>
      answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind;
    const yardSees = [
      (await lists(byYard)).some((one) => one.id === g),
      kind(
        await call(byYard, "messages.mail", {
          to: g,
          body: "the frost lifts Friday",
        }),
      ),
    ];
    const yardActs = [
      kind(await call(byYard, "garden.rename", { of: g, name: "Fen" })),
      kind(await call(byYard, "garden.end", { of: g, why: "tidy" })),
    ];
    const mSees = (await lists(byM)).some((one) => one.id === g);
    const mEnds = kind(
      await call(byM, "garden.end", { of: g, why: "its work is done" }),
    );
    await daemon.stop();
    expect([yardSees, yardActs, mSees, mEnds]).toEqual([
      [true, "done"],
      ["denied", "denied"],
      true,
      "done",
    ]);
  });
});

describe("what a snooze refuses", () => {
  test("Home, the Backyard, and awake on an awake garden are refused, and the Backyard is never moved, ordered, ended or given a role by a tool", async () => {
    const { daemon, m, b, g } = await threeUnderM();
    const f = await startUnder(daemon, "builder", g);
    const home = await snooze(daemon, daemon.home, LATER_TODAY);
    const awake = await snooze(daemon, b, AWAKE);
    const names = new Map(
      (await linesOf(daemon)).map((one) => [one.id, one.name]),
    );
    await snooze(daemon, g, LATER_TODAY);
    const yard = backyardIn(await linesOf(daemon))!;
    const why = async (procedure: string, input: Json): Promise<string> =>
      refusedWhy((await rpc(daemon, procedure, daemon.app, input)).body);
    const refusals = [
      await why("tendies.snooze", { of: yard, until: LATER_TODAY, why: "" }),
      await why("tendies.move", { tendy: yard, parent: m, why: "tidy" }),
      await why("tendies.order", { tendy: yard, after: "first" }),
      await why("tendies.end", { tendy: yard, why: "tidy" }),
      await why("tendies.takeRole", { tendy: yard, role: "builder" }),
      await why("tendies.move", { tendy: b, parent: yard, why: "tidy" }),
      await why("tendies.move", { tendy: g, parent: daemon.home, why: "tidy" }),
      await why("tendies.move", { tendy: f, parent: m, why: "tidy" }),
    ];
    await daemon.stop();
    expect([refusedWhy(home), refusedWhy(awake)]).toEqual([
      "Home is never snoozed: it is the root garden",
      awakeWords(names.get(b)!),
    ]);
    expect(refusals.slice(0, 4)).toEqual([
      backyardStaysWords("snoozed"),
      backyardStaysWords("moved"),
      backyardStaysWords("ordered"),
      backyardStaysWords("ended"),
    ]);
    expect(refusals[4]).toContain(BACKYARD_ROLE_WORDS);
    expect(
      refusals.slice(5).every((one) => one.includes("garden.snooze")),
    ).toBe(true);
    expect(refusals[7]).toBe(
      snoozedWithMovesWords(names.get(f)!, names.get(g)!),
    );
  });
});

describe("a Tendy proposes, the person decides", () => {
  test("Home's Tendy asks to snooze Shed reviews: nothing moves until the person answers Snooze on its card, a preset is the same instant for the Tendy and the person, and a Tendy inside the snoozed garden is refused", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    await inUtc(daemon);
    const wakeAwake = await call("garden.snooze", {
      of: shed,
      until: AWAKE,
      why: "",
    });
    const proposed = await call("garden.snooze", {
      of: shed,
      until: TOMORROW,
      why: "the reviews wait on Friday's release",
    });
    const waiting = await linesOf(daemon);
    const card = await proposalsOf(daemon, daemon.home);
    const answered = await answerCard(daemon, daemon.home, ["Snooze"]);
    const asleep = await until(
      () => linesOf(daemon),
      (lines) => parentIn(lines, shed) === backyardIn(lines),
    );
    await launched(daemon, 2);
    const inside = await rpcAnswer(
      daemon,
      "tools.call",
      tendyToken(daemon, daemon.program.launches().length - 1),
      { call: "garden.snooze", input: { of: shed, until: AWAKE, why: "" } },
    );
    const person = await snooze(daemon, shed, TOMORROW);
    await daemon.stop();
    expect(wakeAwake).toEqual({
      kind: "refused",
      refusal: { kind: { kind: "invalid" }, why: awakeWords(SHED) },
    });
    expect(proposed).toEqual(
      done("proposed", { of: shed, until: "2026-01-06T09:00:00.000Z" }),
    );
    expect(parentIn(waiting, shed)).toBe(daemon.home);
    expect(
      questionsOf(card!).map((one) => [
        one.question,
        one.options.map((option) => option.label),
      ]),
    ).toEqual([
      [
        `Snooze ${SHED} until Tue 9:00?\nthe reviews wait on Friday's release`,
        ["Snooze", "Keep it awake"],
      ],
    ]);
    expect([answered.kind, backyardIn(asleep) === null]).toEqual([
      "done",
      false,
    ]);
    expect(inside).toEqual({
      kind: "refused",
      refusal: { kind: { kind: "invalid" }, why: insideWords(SHED) },
    });
    expect(person).toEqual({
      kind: "done",
      done: { newEnd: "2026-01-06T09:00:00.000Z" },
    });
  });
});

describe("a Tendy in a snoozed garden asks the person", () => {
  test("its ask is kept, and its answer says the person sees it when Shed reviews wakes, and to go on with a safe choice that can be undone", async () => {
    const { daemon, shed } = await homeTendyIn();
    await inUtc(daemon);
    await snooze(daemon, shed, TOMORROW);
    const token = await tokenOf(daemon, shed);
    const asked = await rpcAnswer(daemon, "tools.call", token, {
      call: "messages.ask",
      input: shelfAsk(),
    });
    const seen = (await firstData(daemon)).data;
    const asks = seen.asks.filter(
      (one) => one.from === shed && one.askedBy === "tendy",
    );
    await daemon.stop();
    expect(seen.snoozes).toEqual([
      { garden: shed, until: "2026-01-06T09:00:00.000Z" },
    ]);
    expect(seen.backyards.map((one) => one.garden)).toEqual(
      seen.tendies
        .filter((one) => one.name === "Backyard")
        .map((one) => one.id),
    );
    expect(asked.kind === "queued" ? asked.condition.waitsFor : asked).toBe(
      `the person, who sees it when ${SHED} wakes at Tue 9:00. Where a choice is safe and can be undone, revise this ask with wait assumption naming it, and go on; where none is, wait.`,
    );
    expect(asks.length).toBe(1);
  });
});

describe("a Tendy nested in a snoozed garden asks the person", () => {
  test("its answer names the snoozed garden it wakes with and that garden's wake time", async () => {
    const { daemon, shed } = await homeTendyIn();
    await inUtc(daemon);
    const nested = await startUnder(daemon, "builder", shed);
    await snooze(daemon, shed, TOMORROW);
    const asked = await rpcAnswer(
      daemon,
      "tools.call",
      await tokenOf(daemon, nested),
      { call: "messages.ask", input: shelfAsk() },
    );
    await daemon.stop();
    expect(asked.kind === "queued" ? asked.condition.waitsFor : asked).toBe(
      `the person, who sees it when ${SHED} wakes at Tue 9:00. Where a choice is safe and can be undone, revise this ask with wait assumption naming it, and go on; where none is, wait.`,
    );
  });
});

describe("a proposal answered late, and the Backyard's role", () => {
  test("with no zone told by the page, a preset is read in the zone of the machine's own clock", async () => {
    const daemon = await buildersAtHome();
    daemon.clock.zoneTo("Asia/Tokyo");
    const m = await startUnder(daemon, "builder", daemon.home);
    const snoozed = await snooze(daemon, m, TOMORROW);
    await daemon.stop();
    expect(snoozed).toEqual({
      kind: "done",
      done: { snoozed: "2026-01-06T00:00:00.000Z" },
    });
  });

  test("a proposal whose time passes unanswered leaves the card at its time, snoozes nothing, and its Tendy hears that it lapsed", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    await inUtc(daemon);
    expect(
      kindOfBody(
        await call("garden.snooze", { of: shed, until: LATER_TODAY, why: "" }),
      ),
    ).toBe("done");
    const shown = await proposalsOf(daemon, daemon.home);
    daemon.clock.advance(10 * HOUR_MS);
    const gone = await until(
      () => proposalsOf(daemon, daemon.home),
      (ask) => ask === null,
    );
    const told = await toldNext(daemon, daemon.home, "lapsed");
    const lines = await linesOf(daemon);
    await daemon.stop();
    expect([questionsOf(shown!).length, gone]).toEqual([1, null]);
    expect([parentIn(lines, shed), backyardIn(lines)]).toEqual([
      daemon.home,
      null,
    ]);
    expect(told).toContain(
      `Your proposal to snooze ${SHED} until 18:00 lapsed: its time passed before the person said yes, so nothing was snoozed. Propose it again if it should still sleep.`,
    );
  });

  test("a Snooze answered in the moment between its time passing and the card leaving is refused, snoozes nothing, and its Tendy hears that it lapsed", async () => {
    const { daemon, call, shed } = await homeTendyIn();
    await inUtc(daemon);
    expect(
      kindOfBody(
        await call("garden.snooze", { of: shed, until: LATER_TODAY, why: "" }),
      ),
    ).toBe("done");
    daemon.clock.hold(10 * HOUR_MS);
    const answered = await answerCard(daemon, daemon.home, ["Snooze"]);
    const told = await toldNext(daemon, daemon.home, "lapsed");
    const lines = await linesOf(daemon);
    await daemon.stop();
    expect([parentIn(lines, shed), backyardIn(lines)]).toEqual([
      daemon.home,
      null,
    ]);
    expect(refusedWhy(answered)).toBe(
      "18:00 has passed: a snooze ends after now",
    );
    expect(told).toContain(
      `Your proposal to snooze ${SHED} until 18:00 lapsed`,
    );
  });

  test("a new Backyard role from the Home setting reaches the Backyard as a role change: its Tendy is told the plain words of a role change with its next words, never the setting", async () => {
    const { daemon, g } = await threeUnderM();
    await snooze(daemon, g, LATER_TODAY);
    const yard = backyardIn(await linesOf(daemon))!;
    daemon.program.play([{ kind: "say", text: "keeping them" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy: yard,
      words: "hello",
      id: sayOf("hello yard"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(daemon, yard),
      (rows) => rows.some((row) => row.kind === "agent"),
    );
    expect(
      kindOfBody(
        (
          await rpc(daemon, "settings.write", daemon.app, {
            tendy: daemon.home,
            id: "snooze.role",
            path: [],
            value: "builder",
          })
        ).body,
      ),
    ).toBe("done");
    await until(
      () => linesOf(daemon),
      (lines) => lines.find((one) => one.id === yard)?.role === "builder",
    );
    daemon.program.play([{ kind: "say", text: "still keeping them" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy: yard,
      words: "keep on",
      id: sayOf("keep on"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(daemon, yard),
      (rows) => rows.filter((row) => row.kind === "agent").length === 2,
    );
    const told = daemon.program.deliveries().map((one) => one.text);
    await daemon.stop();
    expect(
      told.filter(
        (text) => text.includes("role changed") || text.includes("setting"),
      ),
    ).toEqual([
      `Your role changed from gardener to builder. Your tools and skills are now the builder's. ${openAgainWords(RoleId.spelled("builder"))}\n\nkeep on`,
    ]);
  });
});

type OneAtOnce = {
  readonly daemon: Builders;
  readonly mail: (to: TendyId, body: string) => Promise<Json>;
  readonly b: TendyId;
  readonly g: TendyId;
};

const twoSleepersOneAtOnce = async (snoozedUntil: Json): Promise<OneAtOnce> => {
  const daemon = await buildersAtHome();
  await inUtc(daemon);
  expect(
    kindOfBody(
      (
        await rpc(daemon, "settings.write", daemon.app, {
          tendy: daemon.home,
          id: "snooze.atOnce",
          path: [],
          value: "1",
        })
      ).body,
    ),
  ).toBe("done");
  const byHome = await tokenOf(daemon, daemon.home);
  const m = await startUnder(daemon, "builder", daemon.home);
  await snooze(daemon, m, snoozedUntil);
  const b = await startUnder(daemon, "builder", m);
  const g = await startUnder(daemon, "builder", m);
  return {
    daemon,
    mail: (to, body) =>
      rpcAnswer(daemon, "tools.call", byHome, {
        call: "messages.mail",
        input: { to, body },
      }),
    b,
    g,
  };
};

const stateReaches = (
  daemon: Daemon,
  tendy: TendyId,
  kind: string,
): Promise<Json> =>
  until(
    async () =>
      (await rpc(daemon, "tendies.state", daemon.app, { tendy })).body,
    (state) => (state as { readonly kind: string }).kind === kind,
  );

describe("a snoozed garden waits for a free turn", () => {
  test("with Home's snoozed turns at once set to 1, mail to a second sleeper waits for a free turn and starts when the first turn ends", async () => {
    const { daemon, mail, b, g } = await twoSleepersOneAtOnce(LATER_TODAY);
    daemon.program.play([
      { kind: "pause" },
      { kind: "say", text: "the shelf is tidy" },
    ]);
    await mail(b, "tidy the shelf");
    await stateReaches(daemon, b, "working");
    daemon.program.play([{ kind: "say", text: "the jars are sorted" }]);
    await mail(g, "sort the jars");
    const waiting = await stateReaches(daemon, g, "waits");
    daemon.program.carryOn();
    const rows = await until(
      () => rowsOf(daemon, g),
      (seen) =>
        seen.some(
          (row) => row.kind === "agent" && row.words === "the jars are sorted",
        ),
    );
    await daemon.stop();
    expect([waiting, rows.some((row) => row.kind === "agent")]).toEqual([
      { kind: "waits", forStep: A_FREE_TURN },
      true,
    ]);
  });
});

describe("a snoozed garden's held turns as Tend starts again", () => {
  test("mail held for a free turn when Tend stopped starts as it starts again, with nothing else running", async () => {
    const { daemon, mail, b, g } = await twoSleepersOneAtOnce(TOMORROW);
    daemon.program.play([{ kind: "pause" }]);
    await mail(b, "tidy the shelf");
    await stateReaches(daemon, b, "working");
    await mail(g, "sort the jars");
    await stateReaches(daemon, g, "waits");
    await daemon.stop();
    const again = await daemon.restart();
    const started = await until(
      async () =>
        again.program
          .deliveries()
          .filter((one) => one.text.endsWith("sort the jars")).length,
      (count) => count > 0,
    );
    // Delivery to the program can precede the transcript write.
    const rows = await until(
      () => rowsOf(again, g),
      (lines) =>
        lines.some(
          (row) => row.kind === "mail" && row.words === "sort the jars",
        ),
    );
    await again.stop();
    expect([
      started,
      rows.filter((row) => row.kind === "mail" && row.words === "sort the jars")
        .length,
    ]).toEqual([1, 1]);
  });
});

describe("a garden on another machine", () => {
  test("the zone the page tells the machine you sit at reaches the devbox, so a devbox garden's tomorrow morning is the person's", async () => {
    const pair = await linkedPair("yolo");
    const { far } = await farBuilder(pair, "yolo");
    await rpc(pair.home, "stored.write", pair.home.app, {
      key: PERSON_ZONE,
      value: "Asia/Tokyo",
    });
    const told = await until(
      () => zoneOn(pair.far()),
      (zone) => zone === "Asia/Tokyo",
    );
    const expected = untilOf(
      "tomorrowMorning",
      nowAt(pair.clock),
      "Asia/Tokyo",
    );
    const snoozed = await snooze(pair.home, far, TOMORROW);
    await pair.stop();
    expect([told, snoozed]).toEqual([
      "Asia/Tokyo",
      { kind: "done", done: { snoozed: expected } },
    ]);
  });

  test("a zone told while the link is down reaches the devbox when the link comes back", async () => {
    const pair = await linkedPair("yolo");
    await farBuilder(pair, "yolo");
    await rpc(pair.home, "stored.write", pair.home.app, {
      key: PERSON_ZONE,
      value: "Asia/Tokyo",
    });
    await until(
      () => zoneOn(pair.far()),
      (zone) => zone === "Asia/Tokyo",
    );
    await cutOff(pair);
    await rpc(pair.home, "stored.write", pair.home.app, {
      key: PERSON_ZONE,
      value: "Europe/Berlin",
    });
    const whileDown = await zoneOn(pair.far());
    pair.mend();
    const back = await leapedUntil(
      pair.clock,
      () => zoneOn(pair.far()),
      (zone) => zone === "Europe/Berlin",
    );
    const sitting = await zoneOn(pair.home);
    await pair.stop();
    expect([whileDown, back, sitting]).toEqual([
      "Asia/Tokyo",
      "Europe/Berlin",
      "Europe/Berlin",
    ]);
  });

  test("when only the Backyard is left on the Mac, the shelf drops it until local work returns", async () => {
    const pair = await rootPair();
    const mac = pair.home;
    const shelf = async () =>
      gardenTreeOf(
        (await firstData(mac)).data,
        pair.clock.now(),
      )!.backyards.map((row) => row.id);
    try {
      await inUtc(mac);
      const here = await startBuilder(mac);
      await snooze(mac, here, LATER_TODAY);
      const yard = backyardIn(await linesOf(mac))!;
      await snooze(mac, here, AWAKE);
      await rpc(mac, "tendies.end", mac.app, { tendy: here, why: "finished" });
      expect(await shelf()).toEqual([yard]);

      await movedTo(mac, "devbox");
      await homeOnly(pair, mac, "devbox");
      expect(await shelf()).toEqual([]);
      expect(backyardIn(await linesOf(mac))).toBe(yard);
      const { home, far } = await farBuilder(pair, "yolo");
      await snooze(mac, far, LATER_TODAY);
      const asleep = await until(
        () => linesOf(mac),
        (lines) => parentIn(lines, far) !== home,
      );
      expect(await shelf()).toEqual([parentIn(asleep, far)!]);

      const next = await startUnder(mac, "builder", home);
      await snooze(mac, next, LATER_TODAY);
      expect(parentIn(await linesOf(mac), next)).toBe(yard);
      expect(await shelf()).toContain(yard);
    } finally {
      await pair.stop();
    }
  });

  test("a devbox garden under the Mac's Home snoozes into the devbox's Backyard and wakes back under Home", async () => {
    const pair = await linkedPair("yolo");
    const { home, far } = await farBuilder(pair, "yolo");
    await inUtc(pair.home);
    const snoozed = await snooze(pair.home, far, LATER_TODAY);
    const asleep = await until(
      () => linesOf(pair.home),
      (lines) => parentIn(lines, far) !== home,
    );
    const yard = parentIn(asleep, far)!;
    const underYard = refusedWhy(
      (
        await rpc(pair.home, "tendies.start", pair.home.app, {
          name: null,
          role: "builder",
          parent: yard,
          brief: "",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        })
      ).body,
    );
    const woke = await snooze(pair.home, far, AWAKE);
    const awake = await until(
      () => linesOf(pair.home),
      (lines) => parentIn(lines, far) === home,
    );
    await pair.stop();
    expect(underYard).toBe(
      `${intoBackyardWords("Backyard")}: start it in a garden`,
    );
    expect(kindOfBody(snoozed)).toBe("done");
    expect(
      asleep.find((one) => one.id === parentIn(asleep, far)),
    ).toMatchObject({ name: "Backyard", machine: "devbox", parent: home });
    expect([woke, parentIn(awake, far)]).toEqual([
      { kind: "done", done: { woken: home } },
      home,
    ]);
  });
});

const askOf = (key: string, wait: Json): Json => ({
  argument: { kind: "none" },
  key,
  holdsUp: "the shelf going out",
  answerWithinMinutes: 60,
  context: "shipping the shelf",
  questions: [
    {
      question: `${key}?`,
      options: [
        { label: "Yes", consequence: "it goes", lean: true, whole: null },
      ],
    },
  ],
  wait,
});

const ALONE = { kind: "assumption", assumption: "it ships tonight" } as const;

const BLOCKS = { kind: "blocks" } as const;

const noticesOf = async (
  daemon: Daemon,
  garden: TendyId,
): Promise<readonly Call[]> =>
  (await firstData(daemon)).data.asks.filter(
    (one) => one.from === garden && one.key?.startsWith("snooze-") === true,
  );

const noticed = (
  daemon: Daemon,
  garden: TendyId,
  count: number,
): Promise<readonly Call[]> =>
  until(
    () => noticesOf(daemon, garden),
    (seen) => seen.length >= count,
  );

const whatOf = (call: Call | undefined): string | null =>
  call?.wants.kind === "look" ? call.wants.what : null;

const keptWoken = async (
  daemon: Posted,
  g: TendyId,
  m: TendyId,
  id: string,
): Promise<void> => {
  const opened = await openWriter(
    realWorld(),
    `${daemon.under}/state`,
    "the compose test",
  );
  if (opened.kind !== "opened") throw new Error("the state did not open");
  const at = new Date(daemon.clock.now()).toISOString() as At;
  await opened.writer.commit(
    () =>
      new Map([
        [
          WOKEN,
          wokenPart([
            {
              grown: g,
              id,
              until: at,
              woke: at,
              why: "asked",
              alone: 1,
              waiting: 0,
              parent: m,
              after: null,
              grewIn: m,
            },
          ]),
        ],
      ]),
  );
  await opened.writer.close();
};

describe("the wake notice", () => {
  test("two decisions made alone and one question waiting inside G give one look on G when it wakes, shown in Tend's name, that says where it went back to and asks nothing", async () => {
    const { daemon, m, b, g } = await threeUnderM();
    const t = await startUnder(daemon, "builder", g);
    const [byG, byT] = [await tokenOf(daemon, g), await tokenOf(daemon, t)];
    await rpcAnswer(daemon, "tools.call", byT, {
      call: "messages.ask",
      input: askOf("before", ALONE),
    });
    daemon.clock.advance(60_000);
    await snooze(daemon, g, TOMORROW);
    for (const [token, key, wait] of [
      [byG, "lamp", ALONE],
      [byT, "jars", ALONE],
      [byT, "lid", BLOCKS],
    ] as const)
      await rpcAnswer(daemon, "tools.call", token, {
        call: "messages.ask",
        input: askOf(key, wait),
      });
    await snooze(daemon, g, AWAKE);
    const notices = await noticed(daemon, g, 1);
    const lines = await linesOf(daemon);
    const named = (id: TendyId): string =>
      lines.find((one) => one.id === id)!.name;
    await daemon.stop();
    expect(
      notices.map((one) => [
        one.key?.endsWith("-woke"),
        whatOf(one),
        questionsOf(one),
      ]),
    ).toEqual([
      [
        true,
        "Back from the Backyard: 2 decisions made alone, 1 question waiting.",
        [],
      ],
    ]);
    expect([
      notices[0]?.context,
      waitOf(notices[0]!),
      notices[0]?.askedBy,
    ]).toEqual([
      backInWords(named(m), named(b)),
      { kind: "nothing" },
      "reminder",
    ]);
  });

  test("a question that blocked before the snooze and that G went ahead on while it slept counts as a decision made alone", async () => {
    const { daemon, g } = await threeUnderM();
    const byG = await tokenOf(daemon, g);
    await rpcAnswer(daemon, "tools.call", byG, {
      call: "messages.ask",
      input: askOf("lamp", BLOCKS),
    });
    daemon.clock.advance(60_000);
    await snooze(daemon, g, TOMORROW);
    await rpc(daemon, "tools.call", byG, {
      call: "messages.revise",
      input: {
        ...(askOf("lamp", ALONE) as Record<string, Json>),
        change: "it ships tonight unless told otherwise",
      },
    });
    await snooze(daemon, g, AWAKE);
    const [notice] = await noticed(daemon, g, 1);
    await daemon.stop();
    expect(whatOf(notice)).toBe(
      "Back from the Backyard: 1 decision made alone, no questions waiting.",
    );
  });

  test("F, snoozed inside G, that wakes back inside G while G still sleeps raises no notice of its own, and G's wake raises one that counts F's question", async () => {
    const { daemon, g } = await threeUnderM();
    const f = await startUnder(daemon, "builder", g);
    const byF = await tokenOf(daemon, f);
    await snooze(daemon, f, LATER_TODAY);
    await snooze(daemon, g, TOMORROW);
    await rpcAnswer(daemon, "tools.call", byF, {
      call: "messages.ask",
      input: askOf("lid", BLOCKS),
    });
    daemon.clock.advance(9 * HOUR_MS);
    await wokenBack(daemon, f, g);
    const whileAsleep = await noticesOf(daemon, f);
    await snooze(daemon, g, AWAKE);
    const [notice] = await noticed(daemon, g, 1);
    const fromF = await noticesOf(daemon, f);
    await daemon.stop();
    expect([whileAsleep, fromF]).toEqual([[], []]);
    expect(whatOf(notice)).toBe(
      "Back from the Backyard: no decisions made alone, 1 question waiting.",
    );
  });

  test("one blocking call with three questions inside G counts as three questions waiting when G wakes", async () => {
    const { daemon, g } = await threeUnderM();
    const byG = await tokenOf(daemon, g);
    await snooze(daemon, g, TOMORROW);
    const three = askOf("lid", BLOCKS) as {
      readonly questions: readonly Json[];
    };
    await rpcAnswer(daemon, "tools.call", byG, {
      call: "messages.ask",
      input: {
        ...three,
        questions: [
          ...three.questions,
          {
            question: "jar?",
            options: [
              { label: "Yes", consequence: "it goes", lean: true, whole: null },
            ],
          },
          {
            question: "lamp?",
            options: [
              { label: "Yes", consequence: "it goes", lean: true, whole: null },
            ],
          },
        ],
      },
    });
    await snooze(daemon, g, AWAKE);
    const [notice] = await noticed(daemon, g, 1);
    await daemon.stop();
    expect(whatOf(notice)).toBe(
      "Back from the Backyard: no decisions made alone, 3 questions waiting.",
    );
  });

  test("with the garden G grew in ended, the notice says so and where it went instead", async () => {
    const { daemon, m, b, g, c } = await threeUnderM();
    const d = await startUnder(daemon, "builder", daemon.home);
    await snooze(daemon, g, LATER_TODAY);
    const named = new Map(
      (await linesOf(daemon)).map((one) => [one.id, one.name]),
    );
    for (const one of [b, c, m])
      expect(
        kindOfBody(
          (
            await rpc(daemon, "tendies.end", daemon.app, {
              tendy: one,
              why: "done",
            })
          ).body,
        ),
      ).toBe("done");
    daemon.clock.advance(9 * HOUR_MS);
    const [notice] = await noticed(daemon, g, 1);
    await daemon.stop();
    expect(whatOf(notice)).toBe(
      "Back from the Backyard: no decisions made alone, no questions waiting.",
    );
    expect(notice?.context).toBe(
      grewEndedWords(named.get(m)!, "Home", named.get(d)!),
    );
  });

  test("a wake that came late while Tend was down says so on its notice", async () => {
    const { daemon, g } = await threeUnderM();
    await snooze(daemon, g, LATER_TODAY);
    await daemon.stop();
    daemon.clock.hold(10 * HOUR_MS);
    const again = await daemon.restart();
    const [notice] = await noticed(again, g, 1);
    await again.stop();
    expect(notice?.context).toEndWith(lateWords("19:00", "18:00", true));
  });

  test("a crash after the wake's commit raises its notice as Tend starts, and a crash after the notice raises no second one", async () => {
    const { daemon, m, g } = await threeUnderM();
    await snooze(daemon, g, LATER_TODAY);
    await snooze(daemon, g, AWAKE);
    const first = await noticed(daemon, g, 1);
    await daemon.stop();
    await keptWoken(daemon, g, m, "s-cut");
    const again = await daemon.restart();
    const raised = await noticed(again, g, 2);
    await again.stop();
    await keptWoken(again, g, m, "s-cut");
    const third = await again.restart();
    const kept = await noticesOf(third, g);
    await third.stop();
    expect(first.map((one) => one.key)).toHaveLength(1);
    expect(raised.map((one) => one.key)).toEqual([
      first[0]!.key,
      wokeKey("s-cut"),
    ]);
    expect(kept.map((one) => one.key)).toEqual([
      first[0]!.key,
      wokeKey("s-cut"),
    ]);
  });
});
