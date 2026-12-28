import { expect, test } from "bun:test";
import { isRecord, type Json, type Tend } from "tend";
import { RegionId } from "../../../packages/protocol/src/index";
import {
  detailOf,
  listsOpen,
  ok,
  showsPull,
  status,
  TEND,
} from "../../../toolkits/github/fixtures";
import { notTheNewestWords } from "../../../toolkits/review/index";
import {
  askedAgain,
  headOf,
  idOf,
  KIM,
  leadOn,
  leave,
  lettersTo,
  LOOKED,
  opened,
  passing,
  pullAt,
  refusal,
  reviewerOn,
  REVIEWS,
  reviewsSent,
  shownAtWith,
  shownWith,
} from "../../../toolkits/reviewers/fixtures";
import reviewers, { LOOK_MS } from "../../../toolkits/reviewers/index";

// One pull, one signed-in account. GitHub reports no reviews by this
// account and no new requests, so each head remains at review round 0.
// A local reassignment number is independent of that remote round.
const view = {
  reviewDecision: "REVIEW_REQUIRED",
  reviewRequests: { nodes: [] },
};
const outcomes = ["accepted", "refused", "unknown", "posted", "retry"] as const;
type Outcome = (typeof outcomes)[number];
type Head = 1 | 2 | 3;
type Press = {
  label: string;
  tool: string;
  input: {
    head: string;
    attempt: string;
    decision: string;
    pullRequest: string;
  };
};
type Claim = { id: string; head: string; round: number };

async function subject() {
  const { g, reviewer, head, as, lookStarting, queue, detailed } =
    await reviewerOn();
  const key = idOf(head) + "/o/r#7";
  const claims: Claim[] = [];
  const reviewed = reviewers.tools.reviewed;
  let delayed: (() => Promise<void>) | undefined;
  // Observe the durable claim just before the nested call. The only
  // intervention here is scheduling the already returned reply.
  g.swap({
    kind: "toolkit",
    toolkit: {
      ...reviewers,
      tools: {
        ...reviewers.tools,
        reviewed: {
          ...reviewed,
          call: (tend: Tend, input: Parameters<typeof reviewed.call>[1]) =>
            reviewed.call(
              {
                ...tend,
                call: async (name, args) => {
                  if (name !== "pr.review") return tend.call(name, args);
                  const raw = await tend.store.get(key);
                  if (!isRecord(raw) || !isRecord(raw.posting))
                    throw Error("missing claim");
                  const { id, head, round } = raw.posting;
                  if (
                    typeof id !== "string" ||
                    typeof head !== "string" ||
                    typeof round !== "number"
                  )
                    throw Error("missing attempt identity");
                  claims.push({ id, head, round });
                  const reply = await tend.call(name, args);
                  const run = delayed;
                  delayed = undefined;
                  if (run) await run();
                  return reply;
                },
              },
              input,
            ),
        },
      },
    },
  });
  const move = async (version: Head, facts: Record<string, Json> = view) => {
    const now = shownWith(opened(7, version, KIM), facts);
    await lookStarting([now], [now]);
  };
  // A settled return may need no assignment read. Serve the same view
  // to every reader until the next observation, regardless of read count.
  const seeA = async (facts: Record<string, Json>) => {
    const now = {
      ...pullAt(g, 7, 1),
      author: KIM,
      updatedAt: new Date(g.world.clock.now()).toISOString(),
      ...facts,
    };
    listsOpen(g.world.http, [now]);
    showsPull(g.world.http, () => detailOf(now, { login: TEND }));
    await passing(g, LOOK_MS);
  };
  const submit = (
    version: Head,
    outcome: Outcome,
    facts: Record<string, Json> = view,
  ) => {
    shownAtWith(g, version, facts);
    shownAtWith(g, version, facts);
    const success = ok({
      id: 42 + claims.length,
      state: "APPROVED",
      commit_id: headOf(g, 7, version),
    });
    if (outcome === "posted") g.breakOnce({ keep: "reviewers" }, 1);
    g.world.http.respond(
      "POST",
      REVIEWS,
      outcome === "refused"
        ? status(422, [], "{}")
        : outcome === "unknown" || outcome === "retry"
          ? status(503, [], "{}")
          : success,
    );
    return leave(g, as, version, "approve", "Looks good.");
  };
  const press = (button: Press) =>
    g.pressOn(reviewer, {
      region: RegionId.spelled("held"),
      at: button.input.decision === "posted" ? 0 : 1,
      ...button,
    });
  const choices = async () => {
    await g.advance(LOOKED);
    await g.acted();
    const seen = g.reading(reviewer, "reviewers.held", {});
    if (seen?.kind !== "read") throw Error("No board");
    return (seen.value as unknown as { items: { press: Press }[] }).items.map(
      (x) => x.press,
    );
  };
  const attempt = async (version: Head, outcome: Outcome) => {
    const count = claims.length;
    const answer = await submit(version, outcome);
    expect(answer.kind).toBe(outcome === "accepted" ? "done" : "refused");
    if (outcome === "posted")
      expect(refusal(answer)).toContain("local decision");
    if (outcome === "refused") expect(refusal(answer)).toContain("HTTP 422");
    if (outcome === "unknown" || outcome === "retry")
      expect(refusal(answer)).toContain("HTTP 503");
    expect(reviewsSent(g)).toHaveLength(count + 1);
    const { id } = claims[count]!;
    expect(id).toBeTruthy();
    expect(claims[count]).toEqual({
      id,
      head: headOf(g, 7, version),
      round: 0,
    });
    if (outcome === "posted" || outcome === "retry") {
      const buttons = await choices();
      const chosen = buttons.find((b) => b.input.decision === outcome)!;
      expect(chosen.input.attempt).toBe(id);
      expect((await press(chosen)).kind).toBe("done");
      expect(reviewsSent(g)).toHaveLength(count + 1);
      return buttons;
    }
    return [];
  };
  const delay = async (run: () => Promise<void>) => {
    // Align the next poll just inside A's call deadline.
    await g.advance(LOOK_MS - 1);
    await g.acted();
    delayed = async () => {
      const next = shownWith(opened(7, 2, KIM), view);
      queue([next]);
      detailed(next);
      await g.advance(1);
      await g.acted();
      await run();
    };
  };
  return {
    g,
    head,
    reviewer,
    claims,
    move,
    seeA,
    submit,
    attempt,
    choices,
    press,
    delay,
    lookStarting,
  };
}

// State is the history of dispatches for each head and round. A definitive
// refusal or an explicit retry reopens exactly that attempt. Merely seeing
// another head or resolving a different attempt grants no permission.
function violation(history: readonly (Claim & { outcome: Outcome })[]) {
  const used = new Set<string>();
  const blocked = new Map<string, string>();
  for (const { id, head, round, outcome } of history) {
    const key = head + "/" + round;
    if (used.has(id)) return "reused attempt " + id;
    used.add(id);
    if (blocked.has(key)) return key + " repeated after " + blocked.get(key);
    if (outcome !== "refused" && outcome !== "retry") blocked.set(key, id);
  }
  return null;
}

test("control catches loss of an earlier confirmation and reuse of an attempt ID", () => {
  const a = { id: "first", head: "A", round: 0, outcome: "posted" } as const;
  const b = { ...a, id: "second", head: "B" };
  expect(violation([a, b, { ...a, id: "third" }])).toBe(
    "A/0 repeated after first",
  );
  expect(violation([{ ...a, outcome: "retry" }, a])).toBe(
    "reused attempt first",
  );
});

for (const a of outcomes)
  for (const b of outcomes)
    test("A " + a + " → B " + b + " → A at the original round", async () => {
      const f = await subject();
      await f.attempt(1, a);
      await f.move(2);
      await f.attempt(2, b);
      await f.seeA(view);
      const reply = await f.submit(1, "accepted");
      const expected = a === "refused" || a === "retry";
      const sent = reviewsSent(f.g);
      expect(sent.map(([, head]) => head)).toEqual(f.claims.map((c) => c.head));
      expect(
        violation(
          f.claims.map((c, i) => ({
            ...c,
            outcome: [a, b, "accepted" as const][i]!,
          })),
        ),
      ).toBeNull();
      expect(sent).toHaveLength(expected ? 3 : 2);
      if (expected) expect(reply.kind).toBe("done");
      else if (a === "unknown") expect(refusal(reply)).toContain("unconfirmed");
      else {
        // A was settled, so the stale observation never reassigned B.
        const newest = headOf(f.g, 7, 2);
        expect(f.head.readingOf(f.reviewer)).toMatchObject({
          kind: "commit",
          commit: newest,
        });
        expect(refusal(reply)).toBe(
          "invalid: " + notTheNewestWords(headOf(f.g, 7, 1), newest),
        );
      }
    });

test("A → B → C → A at the original round sends nothing again", async () => {
  const f = await subject();
  await f.attempt(1, "accepted");
  await f.move(2);
  await f.attempt(2, "accepted");
  await f.move(3);
  await f.attempt(3, "accepted");
  await f.seeA(view);
  const reply = await f.submit(1, "accepted");
  expect(reviewsSent(f.g).map(([, head]) => head)).toEqual(
    ([1, 2, 3] as const).map((version) => headOf(f.g, 7, version)),
  );
  expect(refusal(reply)).toBe(
    "invalid: " + notTheNewestWords(headOf(f.g, 7, 1), headOf(f.g, 7, 3)),
  );
});

test("a confirmed review permits a genuine later round at the same head", async () => {
  const f = await subject();
  await f.attempt(1, "posted");
  const next = askedAgain(f.g, 1);
  await f.move(1, next);
  expect((await f.submit(1, "accepted", next)).kind).toBe("done");
  expect(f.claims.map((x) => x.round)).toEqual([0, 1]);
  expect(reviewsSent(f.g)).toHaveLength(2);
});

test("a stale return to A gives its Reviewer no new work", async () => {
  const f = await subject();
  await f.attempt(1, "posted");
  await f.move(2);
  await f.attempt(2, "accepted");
  const before = lettersTo(f.g, f.reviewer);
  await f.seeA(view);
  expect(lettersTo(f.g, f.reviewer)).toEqual(before);
  expect(
    f.g.roster.roster().entries.find((x) => x.id === f.reviewer)?.owing,
  ).toBe("nothing");
  expect(reviewsSent(f.g)).toHaveLength(2);
});

test("the author's request on returning to A survives until its review appears", async () => {
  const f = await subject();
  await f.attempt(1, "posted");
  await f.move(2);
  await f.attempt(2, "accepted");
  const next = askedAgain(f.g, 1);
  await f.seeA({ ...view, comments: next.comments! });
  const before = lettersTo(f.g, f.reviewer);
  await f.seeA(next);
  expect(lettersTo(f.g, f.reviewer)).toHaveLength(before.length + 1);
  expect((await f.submit(1, "accepted", next)).kind).toBe("done");
  expect(f.claims.map((x) => x.round)).toEqual([0, 0, 1]);
  expect(reviewsSent(f.g)).toHaveLength(3);
});

for (const reply of ["accepted", "refused", "unknown"] as const)
  test(
    "a delayed " + reply + " reply for A cannot clear B's pending claim",
    async () => {
      const f = await subject();
      await f.delay(async () => {
        await f.submit(2, "unknown");
      });
      const result = await f.submit(1, reply);
      expect(result.kind).toBe(reply === "accepted" ? "done" : "refused");
      expect(reviewsSent(f.g).map(([, head]) => head)).toEqual([
        headOf(f.g, 7, 1),
        headOf(f.g, 7, 2),
      ]);
      expect(f.claims[0]!.id).not.toBe(f.claims[1]!.id);
      expect((await f.choices()).map((x) => x.input.attempt)).toEqual([
        f.claims[1]!.id,
        f.claims[1]!.id,
      ]);
      expect(refusal(await f.submit(2, "accepted"))).toContain("unconfirmed");
      expect(reviewsSent(f.g)).toHaveLength(2);
    },
  );

test("an old board cannot release a retry with a fresh ID, even across closure", async () => {
  const f = await subject();
  await f.attempt(1, "unknown");
  const [yes, retry] = await f.choices();
  expect((await f.press(retry!)).kind).toBe("done");
  await f.attempt(1, "unknown");
  expect(f.claims[0]!.id).not.toBe(f.claims[1]!.id);
  for (const old of [yes!, retry!])
    expect((await f.press(old)).kind).toBe("refused");
  expect((await f.choices()).map((b) => b.input.attempt)).toEqual([
    f.claims[1]!.id,
    f.claims[1]!.id,
  ]);
  await f.lookStarting([], []);
  f.g.restart();
  const same = opened(7, 1, KIM);
  await f.lookStarting([same], [same]);
  expect(f.g.roster.roster().entries.some((x) => x.id === f.reviewer)).toBe(
    false,
  );
  expect(f.g.record().starts.filter((s) => s.role === "reviewer")).toHaveLength(
    1,
  );
  expect(reviewsSent(f.g)).toHaveLength(2);
});

for (const human of [1, 2] as const)
  test(
    "A → B → A restores attribution on both boards after a person confirmed " +
      (human === 1 ? "A" : "B"),
    async () => {
      const f = await subject();
      f.g.swap({ kind: "role", role: leadOn("reviewers.desk") });
      const stale = await f.attempt(1, human === 1 ? "posted" : "accepted");
      await f.move(2);
      stale.push(...(await f.attempt(2, human === 2 ? "posted" : "accepted")));
      const attribution = async (marked: boolean) => {
        await f.g.advance(LOOKED);
        await f.g.acted();
        expect(f.g.reading(f.reviewer, "reviewers.held", {})).toMatchObject({
          kind: "read",
          value: {
            items: [
              { group: marked ? "Marked as posted" : "Approved", press: null },
            ],
          },
        });
        expect(f.g.reading(idOf(f.head), "reviewers.pulls", {})).toMatchObject({
          kind: "read",
          value: {
            items: [
              {
                word: marked
                  ? "You marked this review as posted."
                  : "Approved by its Reviewer.",
              },
            ],
          },
        });
      };
      const next = askedAgain(f.g, 1);
      // A is visible again with no new request. The last assignment was B.
      await f.seeA({ ...view, reviews: next.reviews! });
      await attribution(human === 1);
      await f.seeA(view);
      await attribution(human === 1);
      await f.seeA(next);
      expect(refusal(await f.submit(1, "unknown", next))).toContain("HTTP 503");
      const [yes, retry] = await f.choices();
      expect(stale).toHaveLength(2);
      for (const button of stale)
        expect((await f.press(button)).kind).toBe("refused");
      expect(yes!.input.attempt).toBe(f.claims[2]!.id);
      expect((await f.press(human === 1 ? retry! : yes!)).kind).toBe("done");
      if (human === 1)
        expect((await f.submit(1, "accepted", next)).kind).toBe("done");
      await attribution(human === 2);
      expect(reviewsSent(f.g)).toHaveLength(human === 1 ? 4 : 3);
    },
  );
