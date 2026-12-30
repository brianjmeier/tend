import { expect, test } from "bun:test";
import { isRecord, type Json, type Store, type Tend } from "tend";
import { RegionId } from "../../packages/protocol/src/index";
import { ok, status } from "../github/fixtures";
import { activeAttempts } from "./attempt";
import reviewers, { CHECKED_MS } from "./index";
import {
  COMMENTS,
  LOOKED,
  KIM,
  opened,
  plantedOn,
  deskRows,
  startIt,
  LINK,
  REVIEWS,
  headOf,
  idOf,
  leave,
  refusal,
  reviewerOn,
  reviewsSent,
  shownAt,
  heldInput,
  EXAMPLE_CHANGE,
  EXAMPLE_RISKS,
} from "./fixtures";

const region = RegionId.spelled("held");
type Decision = "posted" | "retry";
type Row = {
  press: {
    label: string;
    tool: string;
    input: {
      attempt: string;
      head: string;
      pullRequest: string;
      decision: Decision;
    };
  } | null;
  asks: { question: string; says: string } | null;
  word: string | null;
  address: string | null;
};

async function fixture(person = false, legacy = false) {
  const { g, as, reviewer, head, lookStarting } = await reviewerOn();
  const key = idOf(head) + "/o/r#7";
  const outbox = JSON.stringify(["memory", 1, reviewer]);
  let store!: Store;
  const tool = reviewers.tools.reviewed;
  const resolve = reviewers.tools.resolveSubmission;
  let beforeCommit: ((raw: Record<string, Json>) => Json) | null = null;
  g.swap({
    kind: "toolkit",
    toolkit: {
      ...reviewers,
      tools: {
        ...reviewers.tools,
        reviewed: {
          ...tool,
          call: async (tend: Tend, input: Parameters<typeof tool.call>[1]) => {
            store = tend.store;
            const result = await tool.call(tend, input);
            if (legacy) {
              const written = await tend.store.update(key, (raw) => {
                if (
                  !isRecord(raw) ||
                  !isRecord(raw.posting) ||
                  typeof raw.posting.head !== "string" ||
                  typeof raw.posting.round !== "number"
                )
                  throw Error("No pending review");
                return {
                  ...raw,
                  posting: { head: raw.posting.head, round: raw.posting.round },
                };
              });
              expect(written.kind).toBe("written");
            }
            return result;
          },
        },
        resolveSubmission: {
          ...resolve,
          call: async (
            tend: Tend,
            input: Parameters<typeof resolve.call>[1],
          ) => {
            if (!beforeCommit) return resolve.call(tend, input);
            return resolve.call(
              {
                ...tend,
                store: {
                  ...tend.store,
                  transact: async (commit) => {
                    const written = await tend.store.update(key, (raw) => {
                      if (!isRecord(raw) || !beforeCommit)
                        throw Error("Missing update");
                      return beforeCommit(raw);
                    });
                    expect(written.kind).toBe("written");
                    return tend.store.transact(commit);
                  },
                },
              },
              input,
            );
          },
        },
      },
    },
  });
  const rows = (): Row[] => {
    const read = g.reading(reviewer, "reviewers.held", {});
    return read?.kind === "read"
      ? (read.value as unknown as { items: Row[] }).items
      : [];
  };
  const refresh = async () => {
    await g.advance(LOOKED);
    await g.acted();
    return rows();
  };
  const press = (at: number, row: Row) => {
    if (!row.press) throw Error("Missing resolution action");
    return g.pressOn(reviewer, { region, at, ...row.press });
  };
  const failed = async () => {
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    g.world.http.respond("POST", REVIEWS, status(503, [], "{}"));
    const response = person
      ? await g.pressOn(reviewer, {
          region,
          at: 0,
          label: "Approve it",
          tool: "reviewers.approve",
          input: heldInput(g, reviewer),
        })
      : await leave(g, as, 1, "approve", "Original words.");
    expect(refusal(response)).toStartWith("unreachable:");
  };
  if (person) {
    await as.call("review-approval.hold", {
      reasons: ["critical code"],
      risks: EXAMPLE_RISKS,
      explain: EXAMPLE_CHANGE,
    });
    for (let i = 0; i < 3; i++) shownAt(g, 1, "OPEN");
    g.world.http.respond(
      "POST",
      COMMENTS,
      ok({ id: 22, html_url: LINK + "#22" }),
    );
    expect((await leave(g, as, 1, "approve", "Held approval.")).kind).toBe(
      "done",
    );
    await refresh();
  }
  await failed();
  const read = () => store.get(key);
  const change = (edit: (v: Record<string, Json>) => Json) => {
    beforeCommit = edit;
  };
  const queue = () => store.get(outbox);
  const tick = async () => {
    await g.advance(CHECKED_MS);
    await g.acted();
  };
  return {
    g,
    as,
    reviewer,
    read,
    change,
    lookStarting,
    queue,
    refresh,
    rows,
    press,
    failed,
    tick,
  };
}

test("the person's decision records the exact attempt and queues its original memory without another submission", async () => {
  const f = await fixture();
  const [yes, no] = await f.refresh();
  expect([yes?.press?.label, no?.press?.label]).toEqual([
    "Mark as posted",
    "Allow retry",
  ]);
  expect(yes?.address).toBe(LINK);
  expect(yes?.asks?.says).toContain("GitHub");
  expect(no?.asks?.says).toContain("duplicate");
  const id = yes!.press!.input.attempt;
  expect(id).toBeTruthy();
  expect(no!.press!.input.attempt).toBe(id);
  expect((await f.press(0, yes!)).kind).toBe("done");
  expect(await f.read()).toMatchObject({
    posting: null,
    posted: { verdict: "approve", by: "reviewer" },
    lastSubmission: { id, decision: "posted" },
  });
  expect(await f.queue()).toMatchObject({
    next: 2,
    pending: [{ words: "Original words." }],
  });
  expect((await f.press(1, no!)).kind).toBe("refused");
  await f.tick();
  await f.tick();
  expect(await f.queue()).toMatchObject({ next: 2, pending: [] });
  expect(await f.g.keys("memory")).toContain("garden " + f.reviewer);
  expect((await f.refresh())[0]?.word).toContain("You confirmed");
  expect(reviewsSent(f.g)).toHaveLength(1);
});

test("allowing retry posts nothing, leaves no memory and binds a later submission to a fresh ID", async () => {
  const f = await fixture();
  const [yes, no] = await f.refresh();
  const first = no!.press!.input.attempt;
  expect((await f.press(1, no!)).kind).toBe("done");
  expect(await f.read()).toMatchObject({
    posting: null,
    posted: null,
    lastSubmission: { id: first, decision: "retry" },
  });
  expect(await f.queue()).toBeNull();
  expect(reviewsSent(f.g)).toHaveLength(1);
  await f.failed();
  const pending = await f.read();
  expect((await f.press(0, yes!)).kind).toBe("refused");
  expect(await f.read()).toEqual(pending);
  const [next] = await f.refresh();
  expect(next?.press?.input.attempt).toBeTruthy();
  expect(next?.press?.input.attempt).not.toBe(first);
  expect(reviewsSent(f.g)).toHaveLength(2);
});

test("a failed resolution transaction leaves both the attempt and outbox unchanged", async () => {
  const f = await fixture();
  const [yes] = await f.refresh();
  const first = await f.read();
  f.g.breakOnce({ keep: "reviewers" }, 0);
  expect((await f.press(0, yes!)).kind).toBe("refused");
  expect(await f.read()).toEqual(first);
  expect(await f.queue()).toBeNull();
  expect((await f.press(0, yes!)).kind).toBe("done");
  expect(await f.queue()).toMatchObject({ next: 2 });
});

test("a person resolving their own held approval cannot issue a second memory", async () => {
  const f = await fixture(true);
  const [yes] = await f.refresh();
  const canvas = () =>
    f.g
      .record()
      .draws.filter((d) => d.on === f.reviewer && d.region === "canvas")
      .at(-1)?.view;
  expect(canvas()).toMatchObject({ kind: "card" });
  const prior = await f.queue();
  expect(prior).toMatchObject({ next: 2, pending: [] });
  expect((await f.press(0, yes!)).kind).toBe("done");
  await f.tick();
  expect(await f.read()).toMatchObject({
    posting: null,
    hold: null,
    posted: { by: "person" },
  });
  expect(await f.queue()).toEqual(prior);
  expect(canvas()).toEqual({ kind: "stack", items: [] });
  expect(reviewsSent(f.g)).toHaveLength(1);
});

test("a Tendy, a caller-drawn button and an old assignment cannot resolve a pending review", async () => {
  const f = await fixture();
  const [yes] = await f.refresh();
  const press = yes!.press!;
  expect((await f.as.call(press.tool, press.input)).kind).toBe("refused");
  await f.as.draw(
    "canvas",
    { kind: "press", ...press, open: [], glyph: null },
    "caller",
  );
  expect(
    refusal(
      await f.g.pressOn(f.reviewer, {
        region: RegionId.spelled("canvas"),
        at: 0,
        ...press,
      }),
    ),
  ).toStartWith("denied:");
  f.change((raw) => ({
    ...raw,
    review: {
      ...(raw.review as Record<string, Json>),
      head: headOf(f.g, 7, 2),
    },
  }));
  expect((await f.press(0, yes!)).kind).toBe("refused");
  expect(await f.read()).toMatchObject({ review: { head: headOf(f.g, 7, 2) } });
  expect(await f.queue()).toBeNull();
  expect(reviewsSent(f.g)).toHaveLength(1);
});

test("concurrent conflicting choices admit one local decision", async () => {
  const f = await fixture();
  const [yes, no] = await f.refresh();
  const outcomes = await Promise.all([f.press(0, yes!), f.press(1, no!)]);
  expect(outcomes.map((x) => x.kind).sort()).toEqual(["done", "refused"]);
  expect(await f.read()).toMatchObject({ posting: null });
  if (outcomes[0]!.kind === "done")
    expect(await f.queue()).toMatchObject({ next: 2 });
  else expect(await f.queue()).toBeNull();
  expect(reviewsSent(f.g)).toHaveLength(1);
});

test("a legacy claim is given a stable retry choice without inventing its verdict or a memory", async () => {
  const f = await fixture(false, true);
  expect(await f.read()).toMatchObject({
    posting: { head: headOf(f.g, 7, 1), round: 0 },
  });
  await f.tick();
  expect(await f.read()).toMatchObject({ posting: { id: expect.any(String) } });
  await f.refresh();
  const [retry, ...other] = await f.refresh();
  expect(other).toHaveLength(0);
  expect(retry?.press?.label).toBe("Allow retry");
  expect(retry!.press!.input.attempt).toBeTruthy();
  expect(await f.read()).toMatchObject({
    posting: { id: retry!.press!.input.attempt, verdict: null, memory: null },
  });
  expect((await f.press(0, retry!)).kind).toBe("done");
  expect(await f.queue()).toBeNull();
  expect(reviewsSent(f.g)).toHaveLength(1);
});

test("a replaced attempt at commit cannot take a stale human decision", async () => {
  const f = await fixture();
  const [yes] = await f.refresh();
  const replacement = f.as.world.ids.mint();
  f.change((raw) => {
    if (!isRecord(raw.posting)) throw Error("No pending attempt");
    return { ...raw, posting: { ...raw.posting, id: replacement } };
  });
  expect((await f.press(0, yes!)).kind).toBe("refused");
  expect(await f.read()).toMatchObject({
    posting: { id: replacement },
    posted: null,
  });
  expect(await f.queue()).toBeNull();
});

test("a stale board cannot intervene during the waiting period or an active call", async () => {
  const f = await fixture();
  const [yes] = await f.refresh();
  const id = yes!.press!.input.attempt;
  activeAttempts.add(id);
  try {
    expect((await f.press(0, yes!)).kind).toBe("refused");
  } finally {
    activeAttempts.delete(id);
  }
  f.change((raw) => {
    if (!isRecord(raw.posting)) throw Error("No pending attempt");
    return {
      ...raw,
      posting: { ...raw.posting, started: f.g.world.clock.now() },
    };
  });
  expect((await f.press(0, yes!)).kind).toBe("refused");
  expect(await f.read()).toMatchObject({ posting: { id }, posted: null });
  expect(await f.queue()).toBeNull();
});

test("a later refused attempt does not turn human confirmation into a direct receipt", async () => {
  const f = await fixture();
  const [yes] = await f.refresh();
  const id = yes!.press!.input.attempt;
  expect((await f.press(0, yes!)).kind).toBe("done");
  await f.tick();
  const next = opened(7, 2, KIM);
  await f.lookStarting([next], [next]);
  shownAt(f.g, 2, "OPEN");
  shownAt(f.g, 2, "OPEN");
  f.g.world.http.respond("POST", REVIEWS, status(422, [], "{}"));
  expect((await leave(f.g, f.as, 2, "approve", "Second.")).kind).toBe(
    "refused",
  );
  expect(reviewsSent(f.g)).toHaveLength(2);
  expect(await f.read()).toMatchObject({
    confirmedAttempt: id,
    posted: { head: headOf(f.g, 7, 1) },
    lastSubmission: { decision: "refused" },
  });
});

for (const next of ["unsent", "accepted", "unconfirmed"])
  test(
    "returning to a previous commit restores its original unresolved attempt after another head was " +
      next,
    async () => {
      const f = await fixture();
      const original = (await f.refresh())[0]!.press!;
      const move = async (version: number) => {
        const head = opened(7, version, KIM);
        await f.lookStarting([head], [head]);
      };
      await move(2);
      if (next !== "unsent") {
        shownAt(f.g, 2, "OPEN");
        shownAt(f.g, 2, "OPEN");
        f.g.world.http.respond(
          "POST",
          REVIEWS,
          next === "accepted"
            ? ok({ id: 42, state: "APPROVED", commit_id: headOf(f.g, 7, 2) })
            : status(503, [], "{}"),
        );
        const reply = await leave(f.g, f.as, 2, "approve", "Second.");
        expect(reply.kind).toBe(next === "accepted" ? "done" : "refused");
      }
      const second = (await f.refresh())[0]?.press;
      await move(1);
      const [yes, no] = await f.refresh();
      expect(yes?.press).toEqual(original);
      expect(no?.press?.label).toBe("Allow retry");
      shownAt(f.g, 1, "OPEN");
      const retried = await leave(f.g, f.as, 1, "approve", "Original words.");
      expect(refusal(retried)).toContain("unconfirmed");
      expect(
        reviewsSent(f.g).filter(([, head]) => head === headOf(f.g, 7, 1)),
      ).toHaveLength(1);
      expect((await f.press(0, yes!)).kind).toBe("done");
      expect(await f.queue()).toMatchObject({
        pending: [{ words: "Original words." }],
      });
      if (next === "unconfirmed") {
        await move(2);
        const [again, retry] = await f.refresh();
        expect(again?.press).toEqual(second!);
        expect((await f.press(1, retry!)).kind).toBe("done");
        expect(reviewsSent(f.g)).toHaveLength(2);
      }
    },
  );

test("at the pending limit, another submission is refused without losing the first choice", async () => {
  const f = await fixture();
  const [first] = await f.refresh();
  const move = async (version: number) => {
    const head = opened(7, version, KIM);
    await f.lookStarting([head], [head]);
  };
  for (let i = 2; i <= 17; i++) {
    await move(i);
    shownAt(f.g, i, "OPEN");
    if (i < 17) shownAt(f.g, i, "OPEN");
    f.g.world.http.respond("POST", REVIEWS, status(503, [], "{}"));
    const reply = await leave(f.g, f.as, i, "approve", "Reviewed.");
    expect(refusal(reply)).toContain(
      i === 17 ? "Too many unresolved submissions" : "unreachable:",
    );
  }
  expect(reviewsSent(f.g)).toHaveLength(16);
  f.g.restart();
  await move(1);
  expect((await f.refresh())[0]?.press).toEqual(first!.press);
});

test("closing a pull and reopening the same commit keeps the unanswered post blocked after restart", async () => {
  const f = await fixture();
  const [yes] = await f.refresh();
  const head = opened(7, 1, KIM);
  await f.lookStarting([], []);
  expect(await f.read()).toMatchObject({
    review: null,
    posting: null,
    otherHeads: [{ id: yes!.press!.input.attempt, memory: null }],
  });
  expect(f.g.roster.roster().entries.some((one) => one.id === f.reviewer)).toBe(
    false,
  );
  f.g.restart();
  await f.lookStarting([head], [head]);
  expect(await f.read()).toMatchObject({
    review: null,
    otherHeads: [{ id: yes!.press!.input.attempt, memory: null }],
  });
  expect(
    f.g.record().starts.filter((one) => one.role === "reviewer"),
  ).toHaveLength(1);
  expect(reviewsSent(f.g)).toHaveLength(1);
  expect(await f.queue()).toBeNull();
});

test("manual review lets the original Reviewer resolve A after B without granting permission to post again", async () => {
  const f = plantedOn(false, "reviewers.desk");
  const { g, head } = f;
  const start = async (version: number) => {
    const next = opened(7, version, KIM);
    await f.look([next]);
    expect((await startIt(g, head)).kind).toBe("done");
    await f.lookStarting([next], [next]);
  };
  await start(1);
  const reviewer = f.starts()[0]!.tendy;
  const as = g.tendOf(reviewer);
  const submit = async (version: number) => {
    shownAt(g, version, "OPEN");
    shownAt(g, version, "OPEN");
    g.world.http.respond("POST", REVIEWS, status(503, [], "{}"));
    expect(
      refusal(await leave(g, as, version, "approve", "Original.")),
    ).toStartWith("unreachable:");
  };
  const choices = async (wait = true) => {
    if (wait) await g.advance(LOOKED);
    await g.again(reviewer, "reviewers.held", {});
    const shown = g.reading(reviewer, "reviewers.held", {});
    if (shown?.kind !== "read") throw Error("No Reviewer board");
    return (shown.value as unknown as { items: Row[] }).items.map(
      (one) => one.press,
    );
  };
  await submit(1);
  const [yes, retry] = await choices();
  if (!yes || !retry) throw Error("Missing resolution choices");
  await start(2);
  await submit(2);
  const second = await choices();
  expect(second[0]?.label).toBe("Mark as posted");
  await f.look([opened(7, 1, KIM)]);
  expect(await choices()).toEqual([yes, retry]);
  expect((await g.pressOn(reviewer, { region, at: 1, ...retry })).kind).toBe(
    "done",
  );
  expect((await g.pressOn(reviewer, { region, at: 0, ...yes })).kind).toBe(
    "refused",
  );
  await f.look([opened(7, 2, KIM)]);
  expect(await choices(false)).toEqual(second);
  expect(reviewsSent(g)).toHaveLength(2);
  expect(await g.keys("memory")).toEqual([]);
});

test("a replacement Reviewer cannot claim or resolve an unanswered submission", async () => {
  const f = plantedOn(true, "reviewers.desk");
  const { g, head } = f;
  const first = opened(7, 1, KIM);
  const next = opened(7, 2, KIM);
  await f.lookStarting([first], [first]);
  const original = f.starts()[0]!.tendy;
  shownAt(g, 1, "OPEN");
  shownAt(g, 1, "OPEN");
  g.world.http.respond("POST", REVIEWS, status(503, [], "{}"));
  expect(
    refusal(await leave(g, g.tendOf(original), 1, "approve", "Original.")),
  ).toStartWith("unreachable:");
  await f.look([]);
  await f.lookStarting([next], [next]);
  const replacement = f.starts().at(-1)!.tendy;
  expect(replacement).not.toBe(original);
  await f.look([first]);
  const [row] = await deskRows(g, head);
  expect(row?.word).toContain("original Reviewer is no longer available");
  expect(row?.press).toBeNull();
  expect(row?.opens).toBeNull();
  const shown = g.reading(replacement, "reviewers.held", {});
  if (shown?.kind !== "read") throw Error("No Reviewer board");
  expect(
    (shown.value as unknown as { items: Row[] }).items.map((one) => one.press),
  ).toEqual([null]);
  expect(reviewsSent(g)).toHaveLength(1);
  expect(await g.keys("memory")).not.toContain("garden " + replacement);
});
