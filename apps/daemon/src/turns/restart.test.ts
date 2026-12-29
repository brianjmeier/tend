import { expect, test } from "bun:test";
import { NONE, type Running } from "../../../../packages/programs/src/index";
import { FOUR_IMAGES } from "../../../../packages/programs/src/attachments";
import { eventQueue } from "../../../../packages/programs/src/queue";
import {
  PERSON,
  ProgramName,
  SayId,
  TendyId,
} from "../../../../packages/protocol/src/index";
import type { Files } from "../../../../packages/world/src/index";
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake";
import { heldIn } from "./held";
import { conversations, routeNamesOf, type Delivery } from "./index";

const id = TendyId.spelled("t-queued");
const prompt: Delivery = {
  by: PERSON,
  kind: "words",
  id: SayId.spelled("say-replay"),
  words: "one 🌱",
  goes: "now",
  files: [],
  pointed: [],
  letter: null,
  pressed: null,
  from: "here",
  seen: null,
};

const blocked = () => {
  const hit = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const done = Promise.withResolvers<void>();
  return {
    done: done.promise,
    committed: done.resolve,
    entered: hit.promise,
    release: resume.resolve,
    wait: () => {
      hit.resolve();
      return resume.promise;
    },
  };
};

type Snapshot = Map<string, Uint8Array>;
const under = "/turns";
const owner = async (
  copy: Snapshot = new Map(),
  wrap: (files: Files) => Files = (f) => f,
  beforeOpen?: (talks: ReturnType<typeof conversations>) => Promise<void>,
  delivering?: () => Promise<void | { readonly kind: "gone" }>,
  can = NONE,
  paced = () => false,
) => {
  const fake = fakeWorld(FAKE_START);
  for (const [path, bytes] of copy) fake.files.place(path, bytes.slice());
  const world = { ...fake.world, files: wrap(fake.files) };
  const life = new AbortController();
  const reports: unknown[] = [];
  const unexpected = (): never => {
    throw new Error("unexpected service call");
  };
  let held = false;
  const talks = conversations(
    world,
    under,
    { prepare: unexpected, onTheirWay: () => [] },
    async () => null,
    {
      reminded: () => true,
      forking: () => held,
      signedOut: () => false,
      paced,
      waitsFor: (_, why) => why,
    },
    unexpected,
    life.signal,
    () => {},
    unexpected,
    unexpected,
    (_, error) => reports.push(error),
    () =>
      routeNamesOf(
        (x) => x,
        () => null,
      ),
    (_, work) => work(),
  );
  const events = eventQueue([]);
  const exited = Promise.withResolvers<void>();
  const entries: string[] = [];
  const running: Running = {
    recheckBackground: async () => {},
    deliver: async (delivery) => {
      entries.push(delivery.text);
      return (await delivering?.()) ?? { kind: "taken" };
    },
    stop: async () => ({ kind: "accepted" }),
    events: async function* () {
      for await (const event of events.events()) {
        yield event;
        if (event.kind === "exited") exited.resolve();
      }
    },
    answer: unexpected,
    compact: unexpected,
  };
  const snapshot = async () => {
    const saved: Snapshot = new Map();
    for (const path of await fake.files.list(under + "/" + id))
      saved.set(path, await fake.files.read(path));
    return saved;
  };
  // Use the same startup calls as turnsRead for a local, non-legacy owner.
  for (const unmarked of await talks.readEdges([id]))
    await talks.marked(unmarked, "ended");
  if (beforeOpen) await beforeOpen(talks);
  const discovered = copy.size
    ? await snapshot()
    : new Map<string, Uint8Array>();
  const edge = talks.edge(id)?.edge ?? null;
  const queued = await talks.wordsWaiting(id);
  const c = talks.open(id, running, can, FOUR_IMAGES, {
    program: ProgramName.spelled("fake"),
    credential: { kind: "own" },
    model: null,
    effort: null,
  });
  await talks.drain();
  const paused = () => !talks.programAdmission(id)();
  return {
    c,
    running,
    edge,
    queued,
    paused,
    discovered,
    snapshot,
    entries,
    events,
    reports,
    exit: () => {
      events.push({ kind: "exited", code: 1 });
      return exited.promise;
    },
    talks,
    queue: async () => {
      held = true;
      expect(await c.deliver(prompt)).toEqual({ kind: "held", why: "forking" });
      held = false;
    },
    rows: async () =>
      (await c.page(null)).rows.flatMap(({ row }) =>
        row.kind === "person" ? [row.id] : [],
      ),
    close: async () => {
      life.abort();
      events.end();
      await talks.drain();
    },
  };
};

const isFence = (bytes: Uint8Array) => {
  const read = heldIn(bytes);
  return read.kind === "read" && read.held.stopped && read.held.unseen !== null;
};

type First = "held" | "log";

// Only one writer advances at a time. These promises control visibility of
// the actual bytes written by conversations(), including the second file.
const opening = async (
  first: First,
  previous: "absent" | "ended" | Snapshot,
  stopDuring: boolean,
) => {
  const held = blocked();
  const log = blocked();
  let gate = false;
  const b = await owner(
    previous instanceof Map ? previous : undefined,
    (files) => ({
      ...files,
      writePrivate: async (path, bytes) => {
        const opening = gate && path.endsWith("/held.json") && !isFence(bytes);
        if (opening) await held.wait();
        await files.writePrivate(path, bytes);
        if (opening) held.committed();
      },
      appendPrivate: async (path, bytes) => {
        if (gate && path.endsWith("/rows.ndjson")) await log.wait();
        await files.appendPrivate(path, bytes);
        if (gate) log.committed();
      },
    }),
  );
  // Include a conversation that has never had any edge. A held delivery
  // can be acknowledged before the first line exists on disk.
  if (previous === "ended") await b.talks.marked(id, "ended");
  await b.queue();
  const before = await b.snapshot();
  gate = true;
  const pending = b.c.carry();
  await Promise.all([held.entered, log.entered]);
  const [early, late] = first === "held" ? [held, log] : [log, held];
  early.release();
  await early.done;
  const between = await b.snapshot();
  const stopped = stopDuring ? b.c.stop(PERSON) : null;
  late.release();
  await pending;
  await stopped;
  const after = await b.snapshot();
  expect(b.entries).toEqual([prompt.words]);
  expect(b.reports).toEqual([]);
  await b.close();
  return { before, between, after };
};

// A process can leave an OPENED row plus a prefix of the following row.
// These are synthetic prefixes of the actual append, not power-loss tests.
const partial = (before: Snapshot, after: Snapshot) => {
  const path = under + "/" + id + "/rows.ndjson";
  const bytes = after.get(path)!;
  const start = before.get(path)?.length ?? 0;
  const newline = bytes.indexOf(10, start);
  expect(newline).toBeGreaterThan(start);
  expect(bytes.length).toBeGreaterThan(newline + 2);
  return new Map(after).set(path, bytes.slice(0, newline + 2));
};

async function verify(
  snapshot: Snapshot,
  edge: "opened" | "ended" | "stopped" | null,
  recorded: boolean,
  retryFirst: boolean,
) {
  const b = await owner(snapshot);
  try {
    // The oracle comes from the cut, not from the owner's decision.
    expect(b.edge).toBe(edge);
    expect(b.queued).toBe(!recorded);
    // An existing open edge follows ordinary revival. An ended or absent
    // edge needs a separate recovery hint to dispatch the waiting words.
    if (edge === null || edge === "ended")
      expect(b.talks.recovered.get(id)).toBe(b.talks.edge(id));
    else expect(b.talks.recovered.has(id)).toBeFalse();
    expect(b.paused()).toBe(edge === "stopped");
    expect(await b.rows()).toEqual(recorded ? [prompt.id] : []);
    if (!retryFirst) await b.c.carry();
    expect((await b.c.deliver(prompt)).kind).toBe(
      !recorded && retryFirst ? "queued" : "started",
    );
    if (retryFirst) await b.c.carry();
    expect(b.paused()).toBe(edge === "stopped");
    if (edge === "stopped") await b.c.resume(PERSON);
    expect(b.entries).toEqual(recorded ? [] : [prompt.words]);
    expect(await b.rows()).toEqual([prompt.id]);
    expect(b.reports).toEqual([]);
  } finally {
    await b.close();
  }
}

for (const previous of ["absent", "ended"] as const) {
  for (const first of ["held", "log"] as const) {
    test(`restart around a queued opening, ${first} first, previous edge ${previous}`, async () => {
      const { before, between, after } = await opening(first, previous, false);
      const prior = previous === "ended" ? "ended" : null;
      for (const retryFirst of [false, true]) {
        await verify(before, prior, false, retryFirst);
        await uncertain(between, retryFirst);
        await uncertain(after, retryFirst);
        if (first === "held")
          await uncertain(partial(before, after), retryFirst);
      }
    });
  }
}

for (const first of ["held", "log"] as const) {
  test(`a Stop between the two opening writes stays paused after restart, ${first} first`, async () => {
    const { after } = await opening(first, "absent", true);
    for (const retryFirst of [false, true])
      await verify(after, "stopped", true, retryFirst);
  });
}

for (const mode of ["prompt", "steer"] as const) {
  test(`a bare exit after taking a personal ${mode} cannot cause a second delivery`, async () => {
    const first = await owner(undefined, undefined, undefined, undefined, {
      ...NONE,
      steer: true,
    });
    const opening = { ...prompt, words: "open", id: SayId.spelled("say-open") };
    const tail = {
      ...prompt,
      id: SayId.spelled("say-tail"),
      words: "later",
      goes: "after" as const,
    };
    if (mode === "steer") {
      await first.c.deliver(opening);
      first.events.push({ kind: "turn-started" });
      await new Promise((resolve) => setImmediate(resolve));
      await first.talks.drain();
    }
    expect((await first.c.deliver(prompt)).kind).toBe(
      mode === "prompt" ? "started" : "steered",
    );
    expect((await first.c.deliver(tail)).kind).toBe("queued");
    await first.exit();
    const saved = await first.snapshot();
    await first.close();
    // A replacement program can open in this daemon before startup repair.
    const disk = heldIn(saved.get(under + "/" + id + "/held.json")!);
    if (disk.kind !== "read") throw Error(disk.why);
    expect(disk.held.stopped).toBeTrue();
    expect(disk.held.words.map((word) => word.id)).toEqual([tail.id]);
    expect(disk.held.putBack).toBeNull();
    const next = await owner(saved);
    try {
      await next.c.carry();
      expect(next.entries).toEqual([]);
      expect(next.edge).toBe("stopped");
      expect(next.paused()).toBeTrue();
      expect(await next.rows()).toEqual(
        mode === "prompt" ? [prompt.id] : [opening.id, prompt.id],
      );
      expect(await next.c.deliver(prompt)).toMatchObject({
        kind: "refused",
        refusal: { kind: { kind: "unreachable" } },
      });
      await next.c.resume(PERSON);
      expect(next.entries).toEqual([tail.words]);
      expect(next.reports).toEqual([]);
    } finally {
      await next.close();
    }
  });
}

test("the old put-back record after a bare exit keeps the person paused with notice and FYI intact", async () => {
  const prior = await owner();
  await prior.c.deliver(prompt);
  const copy = await prior.snapshot();
  await prior.close();
  const path = under + "/" + id + "/held.json";
  const read = heldIn(copy.get(path)!);
  if (read.kind !== "read") throw Error(read.why);
  const note = {
    ...prompt,
    by: { kind: "tendy" as const, tendy: TendyId.spelled("t-peer") },
    kind: "fyi" as const,
    id: SayId.spelled("say-notice"),
    words: "extra",
  };
  const notice = { words: "first", handOff: null };
  copy.set(
    path,
    new TextEncoder().encode(
      JSON.stringify({
        ...read.held,
        words: [prompt],
        unseen: {
          words: [],
          fyis: [note, { ...note, id: null, words: "first anonymous" }],
          notice: { words: null, handOff: null },
        },
        putBack: {
          words: prompt,
          notice,
          fyis: [note, { ...note, id: null, words: "last anonymous" }],
        },
      }),
    ),
  );
  const next = await owner(copy);
  try {
    await next.c.carry();
    expect(next.entries).toEqual([]);
    expect(next.paused()).toBeTrue();
    expect(await next.rows()).toEqual([prompt.id]);
    expect((await next.c.deliver(prompt)).kind).toBe("refused");
    await next.c.deliver({
      ...prompt,
      id: SayId.spelled("say-fresh"),
      words: "fresh",
    });
    expect(next.entries).toHaveLength(1);
    expect(next.entries[0]).toContain(
      "first\n\nextra\n\nfirst anonymous\n\nlast anonymous\n\nfresh",
    );
    expect(next.entries[0]).not.toContain(prompt.words);
  } finally {
    await next.close();
  }
});

test("exit before any receipt preserves both prompt and steers when the uncertainty note tears", async () => {
  const first = await owner(
    undefined,
    (files) => ({
      ...files,
      appendPrivate: async (path, bytes) => {
        if (new TextDecoder().decode(bytes).includes("deliveryUnconfirmed")) {
          await files.appendPrivate(
            path,
            bytes.slice(0, bytes.indexOf(10) + 5),
          );
          throw Error("cut warning");
        }
        await files.appendPrivate(path, bytes);
      },
    }),
    undefined,
    undefined,
    { ...NONE, steer: true },
  );
  await first.c.deliver(prompt);
  for (let i = 0; i < 256; i++) await first.c.note("waiting", null);
  const steer = { ...prompt, id: SayId.spelled("say-steer"), words: "steer" };
  await first.c.deliver(steer);
  await first.exit();
  const next = await owner(await first.snapshot());
  await first.close();
  try {
    expect(next.paused()).toBeTrue();
    expect(await next.c.personLines()).toHaveLength(2);
    for (const input of [prompt, steer]) {
      expect((await next.c.deliver(input)).kind).toBe("refused");
    }
    await next.c.resume(PERSON);
    expect(next.entries).toEqual([]);
  } finally {
    await next.close();
  }
});

test("a delayed held write cannot undo an acknowledged Stop after the opening append failed", async () => {
  const held = blocked();
  const failure = new Error("opening refused");
  let fail = false;
  const b = await owner(undefined, (files) => ({
    ...files,
    writePrivate: async (path, bytes) => {
      if (fail && path.endsWith("/held.json") && !isFence(bytes))
        await held.wait();
      await files.writePrivate(path, bytes);
    },
    appendPrivate: async (path, bytes) => {
      if (fail && path.endsWith("/rows.ndjson")) {
        fail = false;
        throw failure;
      }
      await files.appendPrivate(path, bytes);
    },
  }));
  await b.queue();
  fail = true;
  const pending = b.c.carry().catch((error) => error);
  await held.entered;
  const stop = b.c.stop(PERSON);
  // All other operations in this fixture use resolved promises. Exhaust
  // available jobs so a fail-fast join can actually let Stop overtake keep.
  await new Promise((resolve) => setImmediate(resolve));
  held.release();
  expect(await pending).toBe(failure);
  await stop;
  await b.talks.drain();
  const copy = await b.snapshot();
  await b.close();
  // Repair must not mask an earlier save overwriting the acknowledged pause.
  expect(heldIn(copy.get(under + "/" + id + "/held.json")!)).toMatchObject({
    kind: "read",
    held: { stopped: true, unseen: null },
  });
  const next = await owner(copy);
  try {
    expect(next.edge).toBe("stopped");
    expect(next.paused()).toBeTrue();
    await next.c.carry();
    await next.c.resume(PERSON);
    expect(next.entries).toEqual([]);
  } finally {
    await next.close();
  }
});

test("a fresh queued submission after a previous Stop stays uncertain after adapter handoff", async () => {
  const prior = await owner();
  const priorID = SayId.spelled("say-prior");
  await prior.c.deliver({ ...prompt, id: priorID, words: "previous" });
  await prior.c.stop(PERSON);
  const saved = await prior.snapshot();
  await prior.close();

  const { before, between } = await opening("held", saved, false);
  // The queue alone could also be stale after an interrupted Stop. The
  // startup hint needs evidence that a later opening was being committed.
  const waiting = await owner(before);
  expect(waiting.edge).toBe("stopped");
  expect(waiting.queued).toBeTrue();
  expect(waiting.talks.recovered.has(id)).toBeFalse();
  await waiting.close();

  // The adapter was entered, so neither the previous stopped edge nor a
  // later metadata write can safely authorize a second submission.
  const next = await owner(between);
  const notice = "New information";
  const fyi = "A note from a peer";
  const note: Delivery = {
    ...prompt,
    kind: "fyi",
    by: { kind: "tendy", tendy: TendyId.spelled("t-peer") },
    letter: { words: fyi, about: { kind: "fyi" } },
    words: fyi,
    id: SayId.spelled("say-fyi"),
  };
  try {
    expect(next.edge).toBe("stopped");
    expect(next.paused()).toBeTrue();
    expect(next.queued).toBeFalse();
    expect(next.talks.recovered.has(id)).toBeFalse();
    const resting = await owner(between, undefined, async (talks) => {
      expect(talks.of(id)).toBeNull();
      await talks.notify(id, notice);
      await talks.fyi(id, note);
    });
    await resting.close();
    const updated = async (...context: string[]) => {
      const current = await owner(between);
      try {
        if (context.includes(notice)) await current.c.notify(notice);
        if (context.includes(fyi)) await current.c.fyi(note);
        expect(current.entries).toEqual([]);
        return [await current.snapshot(), context] as const;
      } finally {
        await current.close();
      }
    };
    const both = await updated(notice, fyi);
    for (const [cut, context] of [
      [next.discovered, []],
      [await next.snapshot(), []],
      [resting.discovered, [notice, fyi]],
      await updated(notice),
      await updated(fyi),
      both,
    ] as const) {
      const saved = heldIn(cut.get(under + "/" + id + "/held.json")!);
      if (saved.kind !== "read") throw Error(saved.why);
      expect(saved.held).toMatchObject({
        stopped: true,
        words: [],
        unseen: null,
      });
      const again = await owner(cut);
      try {
        expect(again.talks.recovered.has(id)).toBeFalse();
        expect(again.paused()).toBeTrue();
        await again.c.carry();
        expect(again.entries).toEqual([]);
        expect((await again.c.deliver(prompt)).kind).toBe("refused");
        expect(await again.rows()).toEqual([priorID, prompt.id]);
        await again.c.deliver({
          ...prompt,
          id: SayId.spelled("say-new"),
          words: "fresh",
        });
        expect(again.entries).toEqual([[...context, "fresh"].join("\n\n")]);
      } finally {
        await again.close();
      }
    }
    expect((await next.c.stop(PERSON)).withdrawn).toEqual([]);
    expect((await next.c.withdraw(prompt.id!, "here")).kind).toBe("refused");
    await next.c.resume(PERSON);
    expect(next.entries).toEqual([]);
  } finally {
    await next.close();
  }
});

test("a lost held-write acknowledgement cannot make the next Stop skip saving its pause", async () => {
  const failure = new Error("held acknowledgement lost");
  let lose = false;
  const b = await owner(undefined, (files) => ({
    ...files,
    writePrivate: async (path, bytes) => {
      await files.writePrivate(path, bytes);
      if (lose && path.endsWith("/held.json") && !isFence(bytes)) {
        lose = false;
        throw failure;
      }
    },
  }));
  await b.c.stop(PERSON);
  lose = true;
  await expect(b.c.deliver(prompt)).rejects.toBe(failure);
  await b.c.stop(PERSON);
  const copy = await b.snapshot();
  await b.close();
  await verify(copy, "stopped", true, false);
});

test("a torn first opening is recoverable even when only one byte reached the transcript", async () => {
  const { after } = await opening("held", "absent", false);
  const path = under + "/" + id + "/rows.ndjson";
  const prefix = new Map(after).set(path, after.get(path)!.slice(0, 1));
  for (const retryFirst of [false, true]) await uncertain(prefix, retryFirst);
});

test("a recorded opening older than 256 recent rows cannot cause an automatic duplicate on restart", async () => {
  const b = await owner();
  await b.c.deliver(prompt);
  expect(await b.rows()).toEqual([prompt.id]);
  // The program has not signalled turn-started, so the owner still remembers
  // the prompt as unseen. These are ordinary notes on the same open turn.
  for (let count = 0; count < 256; count++) await b.c.note("waiting", null);
  const saved = await b.snapshot();
  await b.close();
  const next = await owner(saved);
  try {
    expect(next.edge).toBe("stopped");
    expect(next.queued).toBeFalse();
    await next.c.carry();
    expect((await next.c.deliver(prompt)).kind).toBe("refused");
    expect(await next.c.personLines()).toHaveLength(1);
    expect(next.entries).toEqual([]);
  } finally {
    await next.close();
  }
});

test("an interrupted Stop cannot revive a recorded prompt outside the recent row window", async () => {
  const held = blocked();
  let stopping = false;
  const b = await owner(undefined, (files) => ({
    ...files,
    writePrivate: async (path, bytes) => {
      if (stopping && path.endsWith("/held.json")) await held.wait();
      await files.writePrivate(path, bytes);
    },
  }));
  await b.c.deliver(prompt);
  for (let count = 0; count < 256; count++) await b.c.note("waiting", null);
  // The stopped edge has reached disk. The earlier held snapshot still
  // lists this same prompt as unseen, and Stop has not answered yet.
  stopping = true;
  const stop = b.c.stop(PERSON);
  await held.entered;
  const cut = await b.snapshot();
  held.release();
  await stop;
  await b.close();
  const next = await owner(cut);
  try {
    expect(next.edge).toBe("stopped");
    await next.c.carry();
    expect({
      queued: next.queued,
      recovery: next.talks.recovered.has(id),
      delivered: next.entries,
    }).toEqual({ queued: false, recovery: false, delivered: [] });
  } finally {
    await next.close();
  }
});

const warning =
  "Delivery unconfirmed. The program may have acted on this message before Tend restarted. Check the result before sending it again.";
const warningFor = (delivery: Delivery) => ({
  kind: "note" as const,
  words: warning,
  detail: { deliveryUnconfirmed: delivery.id },
});

const uncertain = async (snapshot: Snapshot, retryFirst = false) => {
  const b = await owner(snapshot);
  try {
    expect(b.edge).toBe("stopped");
    expect(b.paused()).toBeTrue();
    expect(b.queued).toBeFalse();
    expect(b.talks.recovered.has(id)).toBeFalse();
    const page = await b.c.page(null);
    expect(await b.rows()).toEqual([prompt.id]);
    expect(
      page.rows
        .map((x) => x.row)
        .filter((r) => r.kind === "note" && r.words === warning),
    ).toEqual([warningFor(prompt)]);
    if (!retryFirst) await b.c.carry();
    expect(await b.c.deliver(prompt)).toEqual({
      kind: "refused",
      refusal: { kind: { kind: "unreachable" }, why: warning },
    });
    if (retryFirst) await b.c.carry();
    expect(b.entries).toEqual([]);
    expect(b.paused()).toBeTrue();
    expect(
      await b.c.deliver({
        ...prompt,
        id: SayId.spelled("say-fresh"),
        words: "fresh",
      }),
    ).toEqual({ kind: "started" });
    expect(b.entries).toEqual(["fresh"]);
    expect(b.reports).toEqual([]);
    return b.discovered;
  } finally {
    await b.close();
  }
};

test("an interrupted adapter handoff pauses without reissuing the uncertain message", async () => {
  const adapter = blocked();
  const b = await owner(undefined, undefined, undefined, adapter.wait);
  await b.queue();
  const before = await b.snapshot();
  const send = b.c.carry();
  await adapter.entered;
  const during = await b.snapshot();
  adapter.release();
  await send;
  await b.close();
  await verify(before, null, false, false);
  const saved = await uncertain(during);
  await uncertain(saved);
});

test("failure to persist the handoff prevents adapter entry and retains the queued prompt", async () => {
  const failure = new Error("no disk");
  let fail = false;
  const b = await owner(undefined, (files) => ({
    ...files,
    writePrivate: async (path, bytes) => {
      if (fail && path.endsWith("/held.json")) throw failure;
      return files.writePrivate(path, bytes);
    },
  }));
  await b.queue();
  fail = true;
  await expect(b.c.carry()).rejects.toBe(failure);
  expect(b.entries).toEqual([]);
  fail = false;
  await b.c.carry();
  expect(b.entries).toEqual([prompt.words]);
  await b.close();
});

test("a second crash at selected prefixes of the recovery note preserves one warning and one person row", async () => {
  const { between } = await opening("held", "absent", false);
  let paused: Uint8Array | undefined;
  const b = await owner(between, (files) => ({
    ...files,
    writePrivate: async (path, bytes) => {
      if (path.endsWith("/held.json") && isFence(bytes)) paused = bytes.slice();
      await files.writePrivate(path, bytes);
    },
  }));
  await b.close();
  expect(paused).toBeDefined();
  const folder = under + "/" + id + "/";
  const rows = folder + "rows.ndjson";
  const text = b.discovered.get(rows)!;
  const first = text.indexOf(10) + 1;
  const through = text.indexOf(10, first) + 1;
  expect(through).toBeGreaterThan(first);
  for (const n of [
    0,
    1,
    first - 1,
    first,
    first + 1,
    through - 2,
    through - 1,
    through,
    through + 1,
    text.length - 1,
    text.length,
  ]) {
    const second = new Map(between)
      .set(folder + "held.json", paused!)
      .set(rows, text.slice(0, n));
    await uncertain(second);
  }
});

test("the original intent is visible without persisting a new screen capture before dispatch", async () => {
  const adapter = blocked();
  const b = await owner(undefined, undefined, undefined, adapter.wait);
  const delivery = {
    ...prompt,
    words: prompt.words + " private contents",
    seen: {
      app: "Terminal",
      title: "private contents",
      text: "private contents",
    },
    letter: { words: prompt.words, about: { kind: "nothing" as const } },
  };
  const sent = b.c.deliver(delivery);
  await adapter.entered;
  const cut = await b.snapshot();
  adapter.release();
  await sent;
  await b.close();
  const held = new TextDecoder().decode(
    cut.get(under + "/" + id + "/held.json"),
  );
  expect(held).not.toContain("private contents");
  expect(held).toContain(prompt.words);
  await uncertain(cut);
});

test("a Stop during the durable handoff retains the original queue for withdrawal", async () => {
  const fence = blocked();
  const b = await owner(undefined, (files) => ({
    ...files,
    writePrivate: async (path, bytes) => {
      if (path.endsWith("/held.json") && isFence(bytes)) await fence.wait();
      await files.writePrivate(path, bytes);
    },
  }));
  await b.queue();
  const pending = b.c.carry();
  expect(
    await Promise.race([
      fence.entered.then(() => true),
      pending.then(() => false),
    ]),
  ).toBeTrue();
  const stopping = b.c.stop(PERSON);
  fence.release();
  await pending;
  expect((await stopping).withdrawn).toEqual([
    { words: prompt.words, files: [] },
  ]);
  expect(b.entries).toEqual([]);
  const cut = await b.snapshot();
  await b.close();
  const next = await owner(cut);
  expect(next.paused()).toBeTrue();
  expect(await next.rows()).toEqual([]);
  expect(next.queued).toBeFalse();
  await next.close();
});

test("a note from another source with a matching detail cannot suppress a later submission", async () => {
  const b = await owner();
  await b.c.note("ordinary note", { deliveryUnconfirmed: prompt.id });
  expect(await b.c.deliver(prompt)).toEqual({ kind: "started" });
  expect(b.entries).toEqual([prompt.words]);
  await b.close();
});

test("an uncertain head keeps the unstarted tail available for Stop across repeated discovery", async () => {
  const adapter = blocked();
  const b = await owner(undefined, undefined, undefined, adapter.wait);
  await b.queue();
  const tail = { ...prompt, id: SayId.spelled("say-tail"), words: "tail" };
  const send = b.c.deliver(tail);
  await adapter.entered;
  const cut = await b.snapshot();
  adapter.release();
  await send;
  await b.close();
  const first = await owner(cut);
  expect(first.paused()).toBeTrue();
  expect(first.queued).toBeFalse();
  await first.c.carry();
  expect(first.entries).toEqual([]);
  expect((await first.c.deliver(tail)).kind).toBe("queued");
  const again = await owner(await first.snapshot());
  await first.close();
  expect((await again.c.stop(PERSON)).withdrawn).toEqual([
    { words: "tail", files: [] },
  ]);
  expect((await again.c.stop(PERSON)).withdrawn).toEqual([]);
  expect(await again.rows()).toEqual([prompt.id]);
  await again.close();
});

test("an uncertain personal delivery retains accompanying mail, notices and FYIs", async () => {
  const { between } = await opening("held", "absent", false);
  const path = under + "/" + id + "/held.json";
  const current = heldIn(between.get(path)!);
  if (current.kind !== "read" || !current.held.unseen)
    throw Error("expected held-first");
  const from = { kind: "tendy" as const, tendy: TendyId.spelled("t-peer") };
  const mail = {
    ...prompt,
    kind: "mail" as const,
    id: SayId.spelled("say-peer"),
    by: from,
    words: "peer mail",
  };
  const fyi = {
    ...mail,
    kind: "fyi" as const,
    id: SayId.spelled("say-fyi"),
    words: "FYI",
  };
  const mixed = {
    ...current.held,
    unseen: {
      ...current.held.unseen,
      words: [mail, prompt],
      fyis: [fyi],
      notice: { handOff: null, words: "notice" },
    },
  };
  const b = await owner(
    new Map(between).set(path, new TextEncoder().encode(JSON.stringify(mixed))),
  );
  expect(b.paused()).toBeTrue();
  const saved = heldIn(b.discovered.get(path)!);
  expect(saved.kind === "read" ? saved.held.unseen : null).toMatchObject({
    words: [{ id: mail.id }],
    fyis: [{ id: fyi.id }],
    notice: { words: "notice" },
  });
  await b.c.deliver({
    ...prompt,
    id: SayId.spelled("say-fresh"),
    words: "fresh",
  });
  expect(b.entries).toHaveLength(1);
  expect(b.entries[0]).toContain("notice\n\nFYI\n\npeer mail\n\nfresh");
  expect(b.entries[0]).not.toContain(prompt.words);
  await b.close();
});

test("an adapter that acts and then rejects cannot replay the request in the live owner or on restart", async () => {
  let throws = true;
  const b = await owner(undefined, undefined, undefined, async () => {
    if (throws) throw Error("lost adapter receipt");
  });
  await b.queue();
  await b.c.carry().catch(() => {});
  throws = false;
  await b.c.carry();
  expect(b.entries).toEqual([prompt.words]);
  expect(b.paused()).toBeTrue();
  expect(await b.c.deliver(prompt)).toMatchObject({
    kind: "refused",
    refusal: { kind: { kind: "unreachable" } },
  });
  const copy = await b.snapshot();
  await b.close();
  const next = await owner(copy);
  await next.c.carry();
  expect(next.entries).toEqual([]);
  expect(await next.rows()).toEqual([prompt.id]);
  expect(await next.c.deliver(prompt)).toMatchObject({
    kind: "refused",
    refusal: { kind: { kind: "unreachable" } },
  });
  await next.close();
});

test("gone after adapter entry cannot replay an effect on the next boot", async () => {
  const b = await owner(undefined, undefined, undefined, async () => ({
    kind: "gone" as const,
  }));
  await b.queue();
  await b.c.carry();
  expect(b.entries).toEqual([prompt.words]);
  const cut = await b.snapshot();
  await b.close();
  const next = await owner(cut);
  try {
    await next.c.carry();
    expect(next.entries).toEqual([]);
    expect(next.paused()).toBeTrue();
    expect(await next.rows()).toEqual([prompt.id]);
    expect(await next.c.deliver(prompt)).toMatchObject({
      kind: "refused",
      refusal: { kind: { kind: "unreachable" } },
    });
  } finally {
    await next.close();
  }
});

test("a known exit before entry refuses without recording a possible delivery", async () => {
  const b = await owner();
  await b.exit();
  await b.talks.drain();
  expect(await b.c.deliver(prompt)).toMatchObject({
    kind: "refused",
    refusal: { kind: { kind: "gone" } },
  });
  expect(b.entries).toEqual([]);
  expect(await b.rows()).toEqual([]);
  await b.close();
});

test("shutdown while waiting for an adapter receipt leaves the on-disk handoff intact", async () => {
  const adapter = blocked();
  const b = await owner(undefined, undefined, undefined, adapter.wait);
  await b.queue();
  const pending = b.c.carry();
  await adapter.entered;
  const atEntry = await b.snapshot();
  await b.close();
  await pending;
  const cut = await b.snapshot();
  adapter.release();
  expect(cut).toEqual(atEntry);
  await uncertain(cut);
});

test("a lost FYI save acknowledgement cannot leave the removed FYI on disk", async () => {
  let fail = false;
  const b = await owner(undefined, (files) => ({
    ...files,
    writePrivate: async (path, bytes) => {
      await files.writePrivate(path, bytes);
      if (fail && path.endsWith("/held.json")) {
        fail = false;
        throw Error("FYI receipt lost");
      }
    },
  }));
  await b.c.stop(PERSON);
  const fyi = { ...prompt, kind: "fyi" as const, id: SayId.spelled("say-fyi") };
  fail = true;
  await expect(b.c.fyi(fyi)).rejects.toThrow("FYI receipt lost");
  expect((await b.c.unfyi(fyi.id, PERSON)).kind).toBe("taken");
  const after = await b.snapshot();
  await b.close();
  const saved = heldIn(after.get(under + "/" + id + "/held.json")!);
  expect(saved).toMatchObject({
    kind: "read",
    held: { stopped: true, fyis: [] },
  });
});

test("steering during an unseen first prompt cannot fold that prompt into a later send", async () => {
  const first = await owner(undefined, undefined, undefined, undefined, {
    ...NONE,
    steer: true,
  });
  const second = { ...prompt, id: SayId.spelled("say-steer"), words: "second" };
  expect((await first.c.deliver(prompt)).kind).toBe("started");
  expect((await first.c.deliver(second)).kind).toBe("steered");
  const cut = await first.snapshot();
  await first.close();
  const next = await owner(cut);
  try {
    expect(next.paused()).toBeTrue();
    expect(await next.rows()).toEqual([prompt.id, second.id]);
    await next.c.deliver({
      ...prompt,
      id: SayId.spelled("say-fresh"),
      words: "fresh",
    });
    expect(next.entries).toEqual(["fresh"]);
    expect((await next.c.deliver(prompt)).kind).toBe("refused");
    expect((await next.c.deliver(second)).kind).toBe("refused");
  } finally {
    await next.close();
  }
});

for (const failure of ["once", "persistent", "partial"]) {
  test(`a ${failure} transcript failure after handoff prevents duplicate delivery across restart`, async () => {
    let failed = false;
    const b = await owner(undefined, (files) => ({
      ...files,
      appendPrivate: async (path, bytes) => {
        if (
          path.endsWith("rows.ndjson") &&
          (!failed || failure === "persistent")
        ) {
          failed = true;
          if (failure === "partial")
            await files.appendPrivate(path, bytes.slice(0, 7));
          throw Error("Could not confirm the opening");
        }
        return files.appendPrivate(path, bytes);
      },
    }));
    await expect(b.c.deliver(prompt)).rejects.toThrow();
    b.events.push({ kind: "turn-started" });
    await new Promise((resolve) => setImmediate(resolve));
    const retry = await b.c.deliver(prompt);
    b.events.push({ kind: "turn-ended" });
    await new Promise((resolve) => setImmediate(resolve));
    await b.talks.drain();
    const cut = await b.snapshot();
    await b.close();
    expect(b.entries).toEqual([prompt.words]);
    expect(retry).toMatchObject({
      kind: "refused",
      refusal: { kind: { kind: "unreachable" } },
    });
    const next = await owner(cut);
    try {
      expect(next.paused()).toBeTrue();
      await next.c.carry();
      expect(await next.rows()).toEqual([prompt.id]);
      expect(await next.c.deliver(prompt)).toMatchObject({
        kind: "refused",
        refusal: { kind: { kind: "unreachable" } },
      });
      expect(next.entries).toEqual([]);
    } finally {
      await next.close();
    }
  });
}

for (const at of [
  "steered-in",
  "overlap",
  "Stop",
  "closing",
  "queue",
  "partial",
  "persistent",
]) {
  test(`a failed mid-turn receipt at ${at} cannot lose or resend accepted words`, async () => {
    const second = {
      ...prompt,
      id: SayId.spelled("say-second"),
      words: "second",
    };
    const third = { ...prompt, id: SayId.spelled("say-third"), words: "third" };
    const tail = {
      ...prompt,
      id: SayId.spelled("say-tail"),
      words: "later",
      goes: "after" as const,
    };
    const accepted =
      at === "closing" || at === "partial" || at === "overlap"
        ? [second, third]
        : [second];
    let failed = false;
    const b = await owner(
      undefined,
      (files) => ({
        ...files,
        appendPrivate: async (path, bytes) => {
          if (
            path.endsWith("rows.ndjson") &&
            (failed
              ? at === "persistent"
              : new TextDecoder().decode(bytes).includes(second.id))
          ) {
            failed = true;
            if (at === "partial") {
              // A whole person row and a torn following row in the same batch.
              const newline = bytes.indexOf(10);
              await files.appendPrivate(path, bytes.slice(0, newline + 4));
            }
            throw Error("Mid-turn append failed");
          }
          await files.appendPrivate(path, bytes);
        },
      }),
      undefined,
      undefined,
      { ...NONE, steer: at !== "queue", queue: at === "queue" },
    );
    const flush = async () => {
      await new Promise((resolve) => setImmediate(resolve));
      await b.talks.drain();
    };
    await b.c.deliver(prompt);
    b.events.push({ kind: "turn-started" });
    await flush();
    for (const delivery of accepted) {
      const answer = await b.c.deliver(delivery);
      expect(answer.kind).toBe(at === "queue" ? "refused" : "steered");
    }
    if (accepted.length === 2)
      expect((await b.c.deliver(tail)).kind).toBe("queued");
    const stopping = at === "Stop" ? b.c.stop(PERSON) : null;
    if (stopping) await flush();
    if (
      at === "steered-in" ||
      at === "Stop" ||
      at === "persistent" ||
      at === "overlap"
    ) {
      b.events.push({ kind: "steered-in" });
      await flush();
    }
    b.events.push({ kind: "turn-ended" });
    await flush();
    if (stopping)
      expect((await stopping).withdrawn.map((w) => w.words)).not.toContain(
        second.words,
      );
    expect(failed).toBeTrue();
    for (const delivery of accepted) {
      expect(await b.c.deliver(delivery)).toMatchObject({
        kind: "refused",
        refusal: { kind: { kind: "unreachable" } },
      });
      expect(
        b.entries.filter((words) => words === delivery.words),
      ).toHaveLength(1);
    }
    await b.c.carry();
    const cut = await b.snapshot();
    await b.close();
    const next = await owner(cut);
    try {
      await next.c.carry();
      for (const delivery of accepted) {
        expect(await next.c.deliver(delivery)).toMatchObject({
          kind: "refused",
          refusal: { kind: { kind: "unreachable" } },
        });
      }
      expect(next.entries).toEqual([]);
      expect(next.paused()).toBeTrue();
      expect(
        (await next.c.page(null)).rows.flatMap(({ row }) =>
          row.kind === "turn" ? [row.edge] : [],
        ),
      ).toEqual(["opened", "stopped"]);
      expect(await next.rows()).toEqual([
        prompt.id,
        ...accepted.map((w) => w.id),
      ]);
      if (accepted.length === 2) {
        await next.c.resume(PERSON);
        expect(next.entries).toEqual([tail.words]);
      }
    } finally {
      await next.close();
    }
  });
}

test("an uncertain handoff revokes pending admissions and leaves concurrent work for a fresh decision", async () => {
  const gate = blocked();
  let failed = false;
  const b = await owner(undefined, undefined, undefined, async () => {
    if (failed) return;
    failed = true;
    await gate.wait();
    throw Error("Missing reply");
  });
  const permitted = b.talks.programAdmission(id);
  const before = b.talks.stops(id);
  expect(permitted()).toBeTrue();
  const sending = b.c.deliver(prompt);
  await gate.entered;
  const later = { ...prompt, id: SayId.spelled("say-later"), words: "later" };
  const waiting = b.c.deliver(later);
  gate.release();
  try {
    expect((await sending).kind).toBe("refused");
    expect((await waiting).kind).toBe("held");
    await b.c.resumeSent(before);
    expect(b.paused()).toBeTrue();
    expect(b.entries).toEqual([prompt.words]);
    await b.c.resume(PERSON);
    expect(b.entries).toEqual([prompt.words, later.words]);
    expect(b.paused()).toBeFalse();
    expect(permitted()).toBeFalse();
  } finally {
    await b.close();
  }
});

for (const cut of [
  "refused exit fence",
  "refused exit warning",
  "torn exit warning",
]) {
  test(`a replacement after a ${cut} cannot reissue the prompt`, async () => {
    let exiting = false;
    let failed = false;
    const first = await owner(undefined, (files) => ({
      ...files,
      writePrivate: async (path, bytes) => {
        if (
          exiting &&
          !failed &&
          cut === "refused exit fence" &&
          path.endsWith("/held.json") &&
          isFence(bytes)
        ) {
          failed = true;
          throw Error("cut fence");
        }
        await files.writePrivate(path, bytes);
      },
      appendPrivate: async (path, bytes) => {
        if (
          !failed &&
          cut !== "refused exit fence" &&
          new TextDecoder().decode(bytes).includes("deliveryUnconfirmed")
        ) {
          failed = true;
          if (cut === "torn exit warning")
            await files.appendPrivate(path, bytes.slice(0, 4));
          throw Error("cut warning");
        }
        await files.appendPrivate(path, bytes);
      },
    }));
    expect((await first.c.deliver(prompt)).kind).toBe("started");
    exiting = true;
    await first.exit();
    expect(failed).toBeTrue();
    const events = eventQueue([]);
    const fresh = { ...prompt, id: SayId.spelled("say-fresh"), words: "fresh" };
    const replacement = first.talks.open(
      id,
      { ...first.running, events: events.events },
      NONE,
      FOUR_IMAGES,
      {
        program: ProgramName.spelled("fake"),
        credential: { kind: "own" },
        model: null,
        effort: null,
      },
    );
    try {
      if (cut === "torn exit warning") {
        await expect(replacement.deliver(fresh)).rejects.toThrow(
          "uncertain append",
        );
        expect(first.entries).toEqual([prompt.words]);
        const next = await owner(await first.snapshot());
        await next.c.carry();
        expect(next.paused()).toBeTrue();
        expect((await next.c.deliver(prompt)).kind).toBe("refused");
        expect(next.entries).toEqual([]);
        await next.close();
      } else {
        expect((await replacement.deliver(fresh)).kind).toBe("started");
        expect(first.entries).toEqual([prompt.words, fresh.words]);
        expect(await first.rows()).toEqual([prompt.id, fresh.id]);
        const rows = (await replacement.page(null)).rows.map((r) => r.row);
        expect(
          rows.filter(
            (r) =>
              r.kind === "note" && r.words.startsWith("Delivery unconfirmed."),
          ),
        ).toEqual([
          {
            kind: "note",
            words: expect.stringContaining("Check the result"),
            detail: { deliveryUnconfirmed: prompt.id },
          },
        ]);
        expect((await replacement.deliver(prompt)).kind).toBe("refused");
      }
    } finally {
      events.end();
      await first.close();
    }
  });
}

test.each([
  ["Start Over", "warning"],
  ["Start Over", "held"],
  ["Stop", "warning"],
  ["Resume", "held"],
] as const)(
  "%s after a failed %s write during Start Over cannot reissue a steer",
  async (next, cut) => {
    let failing = false;
    const first = await owner(
      undefined,
      (files) => ({
        ...files,
        appendPrivate: async (path, bytes) => {
          if (
            failing &&
            cut === "warning" &&
            new TextDecoder().decode(bytes).includes("deliveryUnconfirmed")
          )
            throw Error("lost warning");
          await files.appendPrivate(path, bytes);
        },
        writePrivate: async (path, bytes) => {
          if (failing && cut === "held" && path.endsWith("/held.json"))
            throw Error("lost held");
          await files.writePrivate(path, bytes);
        },
      }),
      undefined,
      undefined,
      { ...NONE, steer: true },
    );
    const steer = {
      ...prompt,
      id: SayId.spelled("say-steer"),
      words: "second",
    };
    const fresh = { ...prompt, id: SayId.spelled("say-fresh"), words: "fresh" };
    try {
      await first.c.deliver(prompt);
      first.events.push({ kind: "turn-started" });
      await first.talks.drain();
      expect((await first.c.deliver(steer)).kind).toBe("steered");
      failing = true;
      await expect(first.c.rest(PERSON)).rejects.toThrow(`lost ${cut}`);
      expect(first.talks.of(id)).toBeNull();
      failing = false;
      if (next === "Start Over") await first.talks.startedOver(id);
      if (next === "Stop")
        expect((await first.talks.stopPending(id)).withdrawn).toEqual([]);
      if (next === "Resume") await first.talks.resume(id, PERSON);

      const replacement = first.talks.open(
        id,
        first.running,
        NONE,
        FOUR_IMAGES,
        {
          program: ProgramName.spelled("fake"),
          credential: { kind: "own" },
          model: null,
          effort: null,
        },
      );
      await replacement.deliver(fresh);
      expect(first.entries).toEqual([prompt.words, steer.words, fresh.words]);
      expect(await first.rows()).toEqual([prompt.id, steer.id, fresh.id]);
      const warnings = (await replacement.page(null)).rows.flatMap(({ row }) =>
        row.kind === "note" && row.words.startsWith("Delivery unconfirmed.")
          ? [row.detail]
          : [],
      );
      expect(warnings).toEqual([{ deliveryUnconfirmed: steer.id }]);
    } finally {
      await first.close();
    }
  },
);

test("a restart revives automatic mail that waited for a free turn after an ended turn", async () => {
  const first = await owner(
    new Map(),
    undefined,
    undefined,
    undefined,
    NONE,
    () => true,
  );
  await first.talks.marked(id, "ended");
  const mail: Delivery = {
    ...prompt,
    kind: "mail",
    id: SayId.spelled("say-queued-mail"),
    by: { kind: "tendy", tendy: TendyId.spelled("t-peer") },
    words: "sort the books",
  };
  expect(await first.c.deliver(mail)).toEqual({ kind: "held", why: "paced" });
  const saved = await first.snapshot();
  await first.close();
  const next = await owner(saved);
  try {
    expect(next.queued).toBeTrue();
    expect(next.talks.recovered.has(id)).toBeTrue();
    await next.c.carry();
    expect(next.entries).toEqual([mail.words]);
  } finally {
    await next.close();
  }
});
