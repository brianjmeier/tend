import { describe, expect, test } from "bun:test";

import {
  ModelId,
  ProgramName,
  TendyId,
} from "../../../../packages/protocol/src/index";
import type { ProgramEntry } from "../../../../packages/programs/src/entries";
import {
  Effort,
  type ModelsAnswer,
} from "../../../../packages/programs/src/index";
import { UNSAID } from "../../../../packages/programs/src/models";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import {
  localMachine,
  parseMachineId,
  type MachineId,
} from "../../../../packages/world/src/index";
import { openWriter, type PartKey, type Writer } from "../state/index";
import {
  ANSWERED_AGAIN_MS,
  catalogs,
  FAILED_AGAIN_MS,
  type Catalogs,
} from "./index";

const DIR = "/under/state";
const HERE = localMachine();
const FAR = parseMachineId("far-box") as MachineId;
const HOME = TendyId.spelled("t-home");
const OTHER = TendyId.spelled("t-other");
const HOUR = ANSWERED_AGAIN_MS;
const MINUTE = FAILED_AGAIN_MS;

const claude = (
  name: string,
  overrides: Partial<ProgramEntry> = {},
): ProgramEntry =>
  ({
    kind: "claude-code",
    name: ProgramName.spelled(name),
    machine: HERE,
    executable: "/bin/claude",
    on: true,
    ...overrides,
  }) as ProgramEntry;

const piEntry = (name: string): ProgramEntry => ({
  kind: "pi",
  name: ProgramName.spelled(name),
  machine: HERE,
  executable: "/bin/pi",
  on: true,
});

const LARGE = [
  {
    id: ModelId.spelled("large"),
    name: "Large",
    efforts: [Effort.spelled("low")],
    defaultEffort: null,
    preferred: true,
    ...UNSAID,
  },
];
const LISTED: ModelsAnswer = { kind: "listed", models: LARGE };
const RELISTED: ModelsAnswer = {
  kind: "listed",
  models: [
    {
      id: ModelId.spelled("small"),
      name: "Small",
      efforts: [],
      defaultEffort: null,
      preferred: false,
      ...UNSAID,
    },
  ],
};
const SIGNED_OUT: ModelsAnswer = {
  kind: "unavailable",
  why: "Claude Code refused to say its models: signed out",
};

type Asked = {
  readonly entry: ProgramEntry;
  readonly signal: AbortSignal;
  readonly answer: (answer: ModelsAnswer) => void;
};

type Bench = {
  readonly fake: FakeWorld;
  readonly lists: Map<TendyId, readonly ProgramEntry[]>;
  readonly asks: Asked[];
  readonly writer: () => Writer;
  readonly made: () => Catalogs;
  restart(): Promise<void>;
};

const until = async (check: () => boolean): Promise<void> => {
  for (let turns = 0; !check(); turns += 1) {
    if (turns > 10_000) throw new Error("it never came to pass");
    await Promise.resolve();
  }
};

const bench = async (
  lists: readonly (readonly [TendyId, readonly ProgramEntry[]])[],
): Promise<Bench> => {
  const fake = fakeWorld(FAKE_START);
  const asks: Asked[] = [];
  const map = new Map(lists);
  const open = async (): Promise<Writer> => {
    const opened = await openWriter(fake.world, DIR, "the catalogs test");
    if (opened.kind !== "opened") throw new Error(opened.kind);
    return opened.writer;
  };
  const make = (writer: Writer): Catalogs =>
    catalogs({
      writer,
      clock: fake.clock,
      machine: HERE,
      gardens: () => [...map.keys()],
      entries: (garden) => map.get(garden) ?? [],
      ask: (entry, signal) =>
        new Promise((resolve) => {
          asks.push({ entry, signal, answer: resolve });
          signal.addEventListener(
            "abort",
            () =>
              resolve({ kind: "unavailable", why: "the ask was cancelled" }),
            { once: true },
          );
        }),
      report: (what, error) => {
        throw new Error(`${what}: ${String(error)}`);
      },
    });
  let writer = await open();
  let made = make(writer);
  return {
    fake,
    lists: map,
    asks,
    writer: () => writer,
    made: () => made,
    restart: async () => {
      await made.stop();
      await writer.close();
      writer = await open();
      made = make(writer);
    },
  };
};

const answered = async (
  b: Bench,
  at: number,
  answer: ModelsAnswer,
): Promise<void> => {
  const timers = b.fake.clock.pending().length;
  b.asks[at]!.answer(answer);
  await until(() => b.fake.clock.pending().length > timers);
};

const catalogKeys = (b: Bench): readonly PartKey[] =>
  b
    .writer()
    .doc()
    .keys()
    .filter((key) => key.startsWith("catalogs/"));

describe("the kept models of each listed program", () => {
  test("are asked for once the daemon starts, and the start does not wait for the answer", async () => {
    const b = await bench([[HOME, [claude("claude-code")]]]);
    expect(b.asks).toHaveLength(0);
    b.made().start();
    expect(b.asks.map((one) => one.entry.name as string)).toEqual([
      "claude-code",
    ]);
    expect(b.made().kept(HOME, ProgramName.spelled("claude-code"))).toBeNull();
  });

  test("keep the list with when it was heard, and are asked again an hour after it", async () => {
    const b = await bench([[HOME, [claude("claude-code")]]]);
    b.made().start();
    await answered(b, 0, LISTED);
    expect(b.made().kept(HOME, ProgramName.spelled("claude-code"))).toEqual({
      listed: {
        models: LISTED.kind === "listed" ? LISTED.models : [],
        at: new Date(FAKE_START).toISOString(),
      },
      failed: null,
    });
    b.fake.clock.advance(HOUR - 1);
    expect(b.asks).toHaveLength(1);
    b.fake.clock.advance(1);
    expect(b.asks).toHaveLength(2);
  });

  test("keep a failure beside the last list, are asked again a minute after it, and a later list clears it", async () => {
    const b = await bench([[HOME, [claude("claude-code")]]]);
    b.made().start();
    await answered(b, 0, LISTED);
    b.fake.clock.advance(HOUR);
    await answered(b, 1, SIGNED_OUT);
    const name = ProgramName.spelled("claude-code");
    const failedAt = new Date(FAKE_START + HOUR).toISOString();
    expect(b.made().kept(HOME, name)).toEqual({
      listed: {
        models: LISTED.kind === "listed" ? LISTED.models : [],
        at: new Date(FAKE_START).toISOString(),
      },
      failed: {
        why: SIGNED_OUT.kind === "unavailable" ? SIGNED_OUT.why : "",
        at: failedAt,
      },
    });
    b.fake.clock.advance(MINUTE - 1);
    expect(b.asks).toHaveLength(2);
    b.fake.clock.advance(1);
    expect(b.asks).toHaveLength(3);
    await answered(b, 2, RELISTED);
    expect(b.made().kept(HOME, name)).toEqual({
      listed: {
        models: RELISTED.kind === "listed" ? RELISTED.models : [],
        at: new Date(FAKE_START + HOUR + MINUTE).toISOString(),
      },
      failed: null,
    });
  });

  test("a failure with no list before it is kept alone", async () => {
    const b = await bench([[HOME, [claude("claude-code")]]]);
    b.made().start();
    await answered(b, 0, SIGNED_OUT);
    expect(b.made().kept(HOME, ProgramName.spelled("claude-code"))).toEqual({
      listed: null,
      failed: {
        why: "Claude Code refused to say its models: signed out",
        at: new Date(FAKE_START).toISOString(),
      },
    });
  });

  test("an entry added or changed is asked at once, and the key it had is removed", async () => {
    const b = await bench([[HOME, [claude("claude-code")]]]);
    b.made().start();
    await answered(b, 0, LISTED);
    b.lists.set(HOME, [claude("claude-code"), piEntry("pi")]);
    b.made().heard();
    expect(b.asks.map((one) => one.entry.name as string)).toEqual([
      "claude-code",
      "pi",
    ]);
    b.lists.set(HOME, [
      claude("claude-code", { executable: "/opt/claude" }),
      piEntry("pi"),
    ]);
    b.made().heard();
    expect(b.asks.map((one) => one.entry.executable)).toEqual([
      "/bin/claude",
      "/bin/pi",
      "/opt/claude",
    ]);
    await until(() => catalogKeys(b).length === 0);
    expect(b.made().kept(HOME, ProgramName.spelled("claude-code"))).toBeNull();
  });

  test("are never asked twice at once for one program, even when the settings change meanwhile", async () => {
    const b = await bench([[HOME, [claude("claude-code")]]]);
    b.made().start();
    b.made().heard();
    b.lists.set(HOME, [claude("claude-code", { on: false })]);
    b.made().heard();
    b.lists.set(HOME, [claude("claude-code")]);
    b.made().heard();
    expect(b.asks).toHaveLength(1);
    await answered(b, 0, LISTED);
    b.made().heard();
    expect(b.asks).toHaveLength(1);
  });

  test("an entry that is off is not asked, and its kept answer stays while it is listed", async () => {
    const b = await bench([[HOME, [claude("claude-code")]]]);
    b.made().start();
    await answered(b, 0, LISTED);
    b.lists.set(HOME, [claude("claude-code", { on: false })]);
    b.made().heard();
    expect(b.fake.clock.pending()).toEqual([]);
    b.fake.clock.advance(2 * HOUR);
    expect(b.asks).toHaveLength(1);
    expect(
      b.made().kept(HOME, ProgramName.spelled("claude-code"))?.listed,
    ).not.toBeNull();
    expect(catalogKeys(b)).toHaveLength(1);
  });

  test("an off entry on its own is never asked at start", async () => {
    const b = await bench([[HOME, [claude("claude-code", { on: false })]]]);
    b.made().start();
    expect(b.asks).toHaveLength(0);
  });

  test("a program no garden lists any more is removed from the state document", async () => {
    const b = await bench([
      [HOME, [claude("claude-code")]],
      [OTHER, [claude("claude-code")]],
    ]);
    b.made().start();
    await answered(b, 0, LISTED);
    b.lists.set(HOME, []);
    b.made().heard();
    expect(catalogKeys(b)).toHaveLength(1);
    b.lists.set(OTHER, []);
    b.made().heard();
    await until(() => catalogKeys(b).length === 0);
    expect(b.fake.clock.pending()).toEqual([]);
  });

  test("an answer that lands after its program was unlisted is not kept", async () => {
    const b = await bench([[HOME, [claude("claude-code"), piEntry("pi")]]]);
    b.made().start();
    b.lists.set(HOME, [piEntry("pi")]);
    b.made().heard();
    b.asks[0]!.answer(LISTED);
    await answered(b, 1, LISTED);
    expect([
      catalogKeys(b).length,
      b.made().kept(HOME, ProgramName.spelled("pi"))?.listed?.models,
    ]).toEqual([1, LISTED.kind === "listed" ? LISTED.models : []]);
  });

  test("two names for one program are asked once and share one answer", async () => {
    const b = await bench([
      [HOME, [claude("claude-code"), claude("work-claude")]],
      [OTHER, [claude("mine")]],
    ]);
    b.made().start();
    expect(b.asks).toHaveLength(1);
    await answered(b, 0, LISTED);
    const kept = [
      ProgramName.spelled("claude-code"),
      ProgramName.spelled("work-claude"),
    ].map((name) => b.made().kept(HOME, name));
    expect(kept[0]).toEqual(kept[1]!);
    expect(b.made().kept(OTHER, ProgramName.spelled("mine"))).toEqual(kept[0]!);
    expect(catalogKeys(b)).toHaveLength(1);
  });

  test("readers share one immutable list while another program updates", async () => {
    const b = await bench([[HOME, [claude("claude-code"), piEntry("pi")]]]);
    const name = ProgramName.spelled("claude-code");
    b.made().start();
    const offer = { ...LARGE[0]!, price: { input: 1, output: 2 } };
    await answered(b, 0, { kind: "listed", models: [offer] });
    const first = b.made().kept(HOME, name)!;
    const models = first.listed!.models;
    expect(models).toEqual([offer]);
    await answered(b, 1, RELISTED);
    expect(b.made().kept(HOME, name)).toBe(first);
    expect(b.made().listings(HOME)[0]!.models).toBe(models);
    expect(Reflect.set(first, "listed", null)).toBe(false);
    expect(Reflect.set(first.listed!, "models", [])).toBe(false);
    expect(Reflect.set(models, "length", 0)).toBe(false);
    expect(Reflect.set(models[0]!, "name", "changed")).toBe(false);
    expect(Reflect.set(models[0]!.efforts, "length", 0)).toBe(false);
    expect(Reflect.set(models[0]!.price!, "input", 0)).toBe(false);
    expect(b.made().kept(HOME, name)?.listed?.models).toEqual([offer]);
  });

  test("a replaced, unreadable or removed part never serves the earlier list", async () => {
    const b = await bench([[HOME, [piEntry("pi")]]]);
    const name = ProgramName.spelled("pi");
    b.made().start();
    await answered(b, 0, LISTED);
    expect(b.made().kept(HOME, name)?.listed?.models).toEqual(LARGE);
    const key = catalogKeys(b)[0]!;
    for (const value of [{ listed: {}, failed: null }, false, null]) {
      await b.writer().commit(() => new Map([[key, value]]));
      expect(b.made().kept(HOME, name)).toBeNull();
      expect(b.made().listings(HOME)).toEqual([]);
      b.fake.clock.advance(HOUR);
      await answered(b, b.asks.length - 1, RELISTED);
      expect(b.made().kept(HOME, name)?.listed?.models[0]?.name).toBe("Small");
    }
  });

  test("a program listed for another machine is not asked here", async () => {
    const b = await bench([[HOME, [claude("claude-code", { machine: FAR })]]]);
    b.made().start();
    expect(b.asks).toHaveLength(0);
    expect(b.made().kept(HOME, ProgramName.spelled("claude-code"))).toBeNull();
  });

  test("listings name each program of a garden on this machine that is on and whose last answer was a list, with that list", async () => {
    const b = await bench([
      [HOME, [piEntry("pi"), claude("far-code", { machine: FAR })]],
    ]);
    b.made().start();
    await answered(b, 0, LISTED);
    expect(b.made().listings(HOME)).toEqual([
      { program: ProgramName.spelled("pi"), models: LARGE },
    ]);
  });

  test("listings leave out a program turned off, though its last list is kept", async () => {
    const b = await bench([[HOME, [piEntry("pi")]]]);
    b.made().start();
    await answered(b, 0, LISTED);
    b.lists.set(HOME, [{ ...piEntry("pi"), on: false }]);
    b.made().heard();
    expect([
      b.made().kept(HOME, ProgramName.spelled("pi"))?.listed?.models,
      b.made().listings(HOME),
    ]).toEqual([LARGE, []]);
  });

  test("listings leave out a program whose last answer failed, though its list before is kept", async () => {
    const b = await bench([[HOME, [claude("claude-code")]]]);
    b.made().start();
    await answered(b, 0, LISTED);
    b.fake.clock.advance(HOUR);
    await answered(b, 1, SIGNED_OUT);
    expect([
      b.made().kept(HOME, ProgramName.spelled("claude-code"))?.listed?.models,
      b.made().listings(HOME),
    ]).toEqual([LARGE, []]);
  });

  test("listings leave out a program that has not answered yet", async () => {
    const b = await bench([[HOME, [claude("claude-code")]]]);
    b.made().start();
    expect(b.made().listings(HOME)).toEqual([]);
  });

  test("after a restart the kept answer is there at once, before the first ask of that run answers", async () => {
    const b = await bench([[HOME, [claude("claude-code")]]]);
    b.made().start();
    await answered(b, 0, LISTED);
    await b.restart();
    const kept = b.made().kept(HOME, ProgramName.spelled("claude-code"));
    expect(kept?.listed?.at).toBe(new Date(FAKE_START).toISOString());
    b.made().start();
    expect(b.asks).toHaveLength(2);
    expect(b.made().kept(HOME, ProgramName.spelled("claude-code"))).toEqual(
      kept!,
    );
  });

  test("a restart removes what no garden lists any more", async () => {
    const b = await bench([[HOME, [claude("claude-code")]]]);
    b.made().start();
    await answered(b, 0, LISTED);
    await b.restart();
    b.lists.set(HOME, []);
    b.made().start();
    await until(() => catalogKeys(b).length === 0);
  });

  test("the settings heard before the start ask nothing", async () => {
    const b = await bench([[HOME, [claude("claude-code")]]]);
    b.made().heard();
    expect(b.asks).toHaveLength(0);
  });

  test("a stop cancels the asks in flight and the timers", async () => {
    const b = await bench([[HOME, [claude("claude-code"), piEntry("pi")]]]);
    b.made().start();
    await answered(b, 0, LISTED);
    await b.made().stop();
    expect([b.asks[1]!.signal.aborted, b.fake.clock.pending()]).toEqual([
      true,
      [],
    ]);
    b.made().heard();
    expect(b.asks).toHaveLength(2);
  });
});

describe("a program asked for its models again on request", () => {
  const CLAUDE = ProgramName.spelled("claude-code");
  const TEN_MINUTES = 10 * MINUTE;

  test("is asked at once, its new list is kept before the request is answered, and the next ask is an hour after that", async () => {
    const b = await bench([[HOME, [claude("claude-code")]]]);
    b.made().start();
    await answered(b, 0, LISTED);
    b.fake.clock.advance(TEN_MINUTES);

    const again = b.made().again(HOME, CLAUDE);
    expect(b.asks).toHaveLength(2);
    await answered(b, 1, RELISTED);

    expect(await again).toEqual({ kind: "answered", answer: RELISTED });
    expect(b.made().kept(HOME, CLAUDE)?.listed?.models).toEqual(
      RELISTED.kind === "listed" ? RELISTED.models : [],
    );
    b.fake.clock.advance(HOUR - 1);
    expect(b.asks).toHaveLength(2);
    b.fake.clock.advance(1);
    expect(b.asks).toHaveLength(3);
  });

  test("joins the ask already under way, and two requests at once share one ask", async () => {
    const b = await bench([[HOME, [claude("claude-code")]]]);
    b.made().start();

    const first = b.made().again(HOME, CLAUDE);
    const second = b.made().again(HOME, CLAUDE);
    expect(b.asks).toHaveLength(1);
    await answered(b, 0, LISTED);

    expect([await first, await second]).toEqual([
      { kind: "answered", answer: LISTED },
      { kind: "answered", answer: LISTED },
    ]);
    expect(b.asks).toHaveLength(1);
  });

  test("answers with the failure when the program cannot list its models, and keeps it beside the last list", async () => {
    const b = await bench([[HOME, [claude("claude-code")]]]);
    b.made().start();
    await answered(b, 0, LISTED);

    const again = b.made().again(HOME, CLAUDE);
    await answered(b, 1, SIGNED_OUT);

    expect(await again).toEqual({ kind: "answered", answer: SIGNED_OUT });
    expect(b.made().kept(HOME, CLAUDE)?.failed?.why).toBe(
      SIGNED_OUT.kind === "unavailable" ? SIGNED_OUT.why : "",
    );
  });

  test("is not asked when it is switched off, when the garden does not list it here, or before the daemon has started", async () => {
    const b = await bench([
      [
        HOME,
        [
          claude("claude-code", { on: false }),
          claude("far-claude", { machine: FAR, executable: "/far/claude" }),
        ],
      ],
    ]);

    expect((await b.made().again(HOME, CLAUDE)).kind).toBe("unasked");
    b.made().start();

    expect(await b.made().again(HOME, CLAUDE)).toEqual({
      kind: "unasked",
      why: "claude-code is switched off",
    });
    expect(
      await b.made().again(HOME, ProgramName.spelled("far-claude")),
    ).toEqual({
      kind: "unasked",
      why: "this machine runs no program far-claude for this garden",
    });
    expect(await b.made().again(OTHER, CLAUDE)).toEqual({
      kind: "unasked",
      why: "this machine runs no program claude-code for this garden",
    });
    expect(b.asks).toHaveLength(0);
  });
});

import { CredentialName } from "../../../../packages/programs/src/index";

test("two credentials sharing a program retain distinct model catalogs", async () => {
  const api = {
    kind: "tag" as const,
    name: CredentialName.spelled("api.regional"),
  };
  const own = claude("claude-code");
  const regional = { ...own, credential: api };
  const b = await bench([[HOME, [own, regional]]]);
  try {
    b.made().start();
    await until(() => b.asks.length === 2);
    await answered(b, 0, LISTED);
    await answered(b, 1, RELISTED);
    expect(b.made().kept(HOME, own.name)?.listed?.models).toEqual(LARGE);
    expect(b.made().kept(HOME, own.name, api)?.listed?.models[0]?.name).toBe(
      "Small",
    );
  } finally {
    await b.made().stop();
    await b.writer().close();
  }
});

test("a replacement sign-in never reads the catalog of the old login with its name", async () => {
  const credential = {
    kind: "home" as const,
    name: CredentialName.spelled("office"),
  };
  const entry = { ...claude("claude-code"), credential, instance: "first" };
  const b = await bench([[HOME, [entry]]]);
  try {
    b.made().start();
    await until(() => b.asks.length === 1);
    await answered(b, 0, LISTED);
    expect(b.made().kept(HOME, entry.name, credential)?.listed?.models).toEqual(
      LARGE,
    );
    const replacement = { ...entry, instance: "second" };
    b.lists.set(HOME, [replacement]);
    expect(b.made().kept(HOME, entry.name, credential)).toBeNull();
  } finally {
    await b.made().stop();
    await b.writer().close();
  }
});
