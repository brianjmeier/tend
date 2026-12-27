import { expect, test } from "bun:test";
import {
  done,
  isRecord,
  refused,
  type Answer,
  type Json,
  type Store,
  type Tend,
} from "tend";
import memory from "../memory";
import { submittedReview, ok, startOf, TEND } from "../github/fixtures";
import pr from "../pr";
import reviewers, { CHECKED_MS, LOOK_MS } from "./index";
import {
  COMMENTS,
  FILES,
  KETTLE_FILES,
  KIM,
  LINK,
  REVIEWS,
  asksForChanges,
  filesAt,
  headOf,
  idOf,
  leave,
  opened,
  passing,
  reviewerOn,
  reviewsSent,
  shownAt,
  shownWith,
} from "./fixtures";
import { HELD_FOR_THE_PERSON, reviewedAbout } from "./words";

const summary = "Verified the kettle's temperature.";
type Input = Parameters<typeof memory.tools.keep.call>[1];

const cuts = {
  before: "the memory write is refused",
  after: "a held approval's memory commits but its answer is lost",
  invalid: "the memory tool returns done without a receipt",
  clearing: "the caller fails to save its acknowledgement",
};

async function setup(fault: keyof typeof cuts | "none") {
  const context = await reviewerOn();
  const { g, reviewer } = context;
  const calls: {
    reviewer: string;
    input: Input;
    answer: Answer;
    saved: Json | null;
  }[] = [];
  const key = JSON.stringify(["memory", 1, reviewer]);
  let store: Store;
  const reviewed = reviewers.tools.reviewed;
  g.swap({
    kind: "toolkit",
    toolkit: {
      ...reviewers,
      tools: {
        ...reviewers.tools,
        reviewed: {
          ...reviewed,
          call: async (
            tend: Tend,
            input: Parameters<typeof reviewed.call>[1],
          ) => {
            store = tend.store;
            return reviewed.call(tend, input);
          },
        },
      },
    },
  });
  const keep = memory.tools.keep;
  g.swap({
    kind: "toolkit",
    toolkit: {
      ...memory,
      tools: {
        ...memory.tools,
        keep: {
          ...keep,
          call: async (tend: Tend, input: Input) => {
            // Read the caller's state before memory even sees the write.
            const saved = await store.get(key);
            const answer = await keep.call(tend, input);
            calls.push({ reviewer: idOf(tend), input, answer, saved });
            if (calls.length === 1 && fault === "clearing")
              g.breakOnce({ keep: "reviewers" }, 0);
            if (calls.length === 1 && fault === "after")
              return refused("unreachable", "lost the reply");
            if (calls.length === 1 && fault === "invalid")
              return done("unexpected", true);
            return answer;
          },
        },
      },
    },
  });
  if (fault === "before") g.breakOnce({ keep: "memory" }, 0);
  const tick = async () => {
    await g.advance(CHECKED_MS);
    await g.acted();
  };
  const writes = () =>
    g.world.http
      .sent()
      .filter(
        (req) =>
          req.method === "POST" &&
          (req.url === REVIEWS || req.url === COMMENTS),
      );
  const diffs = () =>
    g.world.http
      .sent()
      .filter((req) => req.method === "GET" && req.url === FILES).length;
  return {
    ...context,
    calls,
    tick,
    writes,
    diffs,
    queueLook: context.queue,
    queue: () => store.get(key),
    pull: () => store.get(idOf(context.head) + "/o/r#7"),
    updatePull: (change: (stored: Json) => Json) =>
      store.update(idOf(context.head) + "/o/r#7", change),
  };
}

for (const fault of Object.keys(cuts) as (keyof typeof cuts)[])
  test(`the Reviewer retries only the saved memory when ${cuts[fault]}`, async () => {
    const { g, as, reviewer, calls, tick, writes, diffs, queue } =
      await setup(fault);
    const held = fault === "after";
    if (held) {
      const result = await as.call("review-approval.hold", {
        reasons: ["deploy step first"],
        weakSpots: ["1. Check the target."],
      });
      expect(result.kind).toBe("done");
      shownAt(g, 1, "OPEN");
    }
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    filesAt(g);
    g.world.http.respond(
      "POST",
      held ? COMMENTS : REVIEWS,
      held
        ? ok({ id: 40, html_url: LINK })
        : submittedReview("APPROVED", 40, LINK),
    );
    const posted = await leave(g, as, 1, "approve", summary);
    expect(posted.kind).toBe("done");
    expect(reviewsSent(g)).toHaveLength(held ? 0 : 1);
    expect(writes()).toHaveLength(1);
    expect(calls).toHaveLength(1);
    const first = calls[0]!;
    expect(first.answer.kind).toBe(fault === "before" ? "refused" : "done");
    const stream = first.input.operationId?.split("/")[1] ?? "";
    expect(stream).toBeTruthy();
    const original = {
      operationId: "seq/" + stream + "/1",
      about: reviewedAbout(LINK, held ? HELD_FOR_THE_PERSON : "approve"),
      words: summary,
      paths: ["src/kettle.ts"],
    };
    expect(first.input).toEqual(original);
    const pending = { stream, next: 2, pending: [original] };
    expect(first.saved).toEqual(pending);
    expect(await queue()).toEqual(pending);

    // The changed diff would return a different path on the second attempt.
    g.world.http.respond(
      "GET",
      FILES,
      ok([{ filename: "changed.ts", status: "modified" }]),
    );
    const reads = diffs();
    g.restart();
    await tick();
    expect(calls.map((c) => [c.reviewer, c.input])).toEqual([
      [reviewer, original],
      [reviewer, original],
    ]);
    expect(calls[1]!.saved).toEqual(pending);
    expect(calls[1]!.answer.kind).toBe("done");
    if (fault !== "before") expect(calls[1]!.answer).toEqual(first.answer);
    expect(await queue()).toEqual({ stream, next: 2, pending: [] });
    await tick();
    expect([calls.length, diffs(), writes().length]).toEqual([2, reads, 1]);
    const recalled = await as.call("memory.recall", {
      about: "",
      touching: [],
    });
    if (recalled.kind !== "done") throw Error("The memory could not be read");
    expect(recalled.done["inFull"]).toHaveLength(1);
    expect(recalled).toMatchObject({
      kind: "done",
      done: {
        inFull: [
          { about: original.about, words: summary, paths: original.paths },
        ],
      },
    });
  });

test("a held approval and later changes at the same commit are distinct operations on one Reviewer stream", async () => {
  const { g, as, calls, queue, reviewer, starts } = await setup("none");
  const result = await as.call("review-approval.hold", {
    reasons: ["deploy step first"],
    weakSpots: ["1. Check the target."],
  });
  expect(result.kind).toBe("done");
  for (let i = 0; i < 3; i++) shownAt(g, 1, "OPEN");
  filesAt(g);
  g.world.http.respond("POST", COMMENTS, ok({ id: 40, html_url: LINK }));
  expect((await leave(g, as, 1, "approve", summary)).kind).toBe("done");
  const changes = "Prepare a test.\nsrc/kettle.ts:1 cover high heat.";
  expect((await asksForChanges(g, as, changes)).kind).toBe("done");
  expect(starts()).toHaveLength(1);
  expect(calls).toHaveLength(2);
  const stream = calls[0]!.input.operationId?.split("/")[1] ?? "";
  expect(stream).toBeTruthy();
  expect(
    calls.map((c) => [
      c.input.operationId,
      c.reviewer,
      c.input.words,
      c.answer.kind,
    ]),
  ).toEqual([
    [`seq/${stream}/1`, reviewer, summary, "done"],
    [`seq/${stream}/2`, reviewer, changes, "done"],
  ]);
  expect(await queue()).toEqual({ stream, next: 3, pending: [] });
  expect(await g.keys("memory")).toContain(
    JSON.stringify(["stream", 1, reviewer, stream]),
  );
});

test("invalid diff paths cannot strand the Reviewer's memory stream", async () => {
  const { g, as, calls, tick, queue, writes } = await setup("none");
  shownAt(g, 1, "OPEN");
  shownAt(g, 1, "OPEN");
  g.world.http.respond(
    "GET",
    FILES,
    ok([
      { ...KETTLE_FILES[0], filename: "segment/".repeat(25) + "x.ts" },
      { ...KETTLE_FILES[0], filename: " /archive/file" },
      ...KETTLE_FILES,
    ]),
  );
  g.world.http.respond("POST", REVIEWS, submittedReview("APPROVED", 40, LINK));
  expect((await leave(g, as, 1, "approve", summary)).kind).toBe("done");
  const [first] = calls;
  expect(first?.answer.kind).toBe("done");
  expect(first?.input.paths).toEqual(["src/kettle.ts"]);
  const stream = first?.input.operationId?.split("/")[1] ?? "";
  expect(stream).toBeTruthy();
  expect(await queue()).toEqual({ stream, next: 2, pending: [] });
  g.restart();
  await tick();
  expect([calls.length, writes().length]).toEqual([1, 1]);
});

test("the Lookout sees our post before the Reviewer's successful reply arrives", async () => {
  const { g, as, calls, tick, writes, queue, reviewer, queueLook, pull } =
    await setup("none");
  await passing(g, LOOK_MS - 1000);
  const posted = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const review = pr.tools.review;
  g.swap({
    kind: "toolkit",
    toolkit: {
      ...pr,
      tools: {
        ...pr.tools,
        review: {
          ...review,
          call: async (
            tend: Tend,
            input: Parameters<typeof review.call>[1],
          ) => {
            const result = await review.call(tend, input);
            posted.resolve();
            await release.promise;
            return result;
          },
        },
      },
    },
  });
  shownAt(g, 1, "OPEN");
  shownAt(g, 1, "OPEN");
  filesAt(g);
  g.world.http.respond("POST", REVIEWS, submittedReview("APPROVED", 40, LINK));
  const pending = leave(g, as, 1, "approve", summary);
  try {
    await posted.promise;
    expect(reviewsSent(g)).toHaveLength(1);
    queueLook([
      shownWith(opened(7, 1, KIM), {
        reviews: startOf([
          {
            id: "R-ours",
            author: { __typename: "User", login: TEND },
            authorAssociation: "MEMBER",
            state: "APPROVED",
            body: summary,
            commit: { oid: headOf(g, 7, 1) },
          },
        ]),
      }),
    ]);
    await passing(g, 1000);
    expect(await pull()).toMatchObject({
      posting: { head: headOf(g, 7, 1), round: 0 },
      posted: null,
    });
  } finally {
    release.resolve();
  }
  expect(await pending).toEqual(done("posted", "approve"));
  expect(await pull()).toMatchObject({
    posting: null,
    posted: { by: "reviewer", head: headOf(g, 7, 1), verdict: "approve" },
  });
  const stream = calls[0]?.input.operationId?.split("/")[1] ?? "";
  expect(stream).toBeTruthy();
  expect(await queue()).toEqual({ stream, next: 2, pending: [] });
  g.restart();
  await tick();
  expect([calls.length, writes().length]).toEqual([1, 1]);
  const recalled = await as.call("memory.recall", { about: "", touching: [] });
  if (recalled.kind !== "done") throw Error("Could not read the memory");
  const [one] = recalled.done["inFull"] as readonly { id: string }[];
  expect(recalled.done["inFull"]).toHaveLength(1);
  expect(calls[0]).toMatchObject({
    reviewer,
    input: {
      operationId: `seq/${stream}/1`,
      words: summary,
      paths: ["src/kettle.ts"],
    },
    answer: { kind: "done", done: { kept: one!.id, fell: 0 } },
  });
});

test("a changed assignment during the memory diff prevents a stale post and memory", async () => {
  const { g, as, pull, updatePull, queue, calls, writes } = await setup("none");
  const diff = pr.tools.diff;
  const head = headOf(g, 7, 2);
  g.swap({
    kind: "toolkit",
    toolkit: {
      ...pr,
      tools: {
        ...pr.tools,
        diff: {
          ...diff,
          call: async (tend: Tend, input: Parameters<typeof diff.call>[1]) => {
            const answer = await diff.call(tend, input);
            // Model the Lookout committing a new assignment during this read.
            await updatePull((now) => {
              if (!isRecord(now) || !isRecord(now.review))
                throw Error("Missing assignment");
              return { ...now, review: { ...now.review, head, assigned: 2 } };
            });
            return answer;
          },
        },
      },
    },
  });
  shownAt(g, 1, "OPEN");
  shownAt(g, 1, "OPEN");
  filesAt(g);
  g.world.http.respond("POST", REVIEWS, submittedReview("APPROVED", 40, LINK));
  const answer = await leave(g, as, 1, "approve", summary);
  expect(await pull()).toMatchObject({ review: { head, assigned: 2 } });
  expect([answer.kind, writes().length, calls.length, await queue()]).toEqual([
    "refused",
    0,
    0,
    null,
  ]);
  expect(await pull()).toMatchObject({ posting: null, posted: null });
});
