import { expect, test } from "bun:test";
import { isRecord, type Json, type Store, type Tend } from "tend";
import { RegionId } from "../../packages/protocol/src/index";
import { ok, submittedReview, status } from "../github/fixtures";
import { activeAttempts } from "./attempt";
import reviewers, { BEING_POSTED, LOOK_MS } from "./index";
import {
  COMMENTS,
  askedAgain,
  KIM,
  opened,
  shownWith,
  shownAtWith,
  lettersTo,
  roundLetter,
  drafting,
  filesAt,
  headOf,
  idOf,
  lastReader,
  leave,
  LINK,
  LOOKED,
  refusal,
  reviewerOn,
  REVIEWS,
  reviewsSent,
  shownAt,
  heldInput,
} from "./fixtures";

const sent = submittedReview("APPROVED", 40, LINK);
const lost = status(503, [], "{}");
const rejected = status(422, [], '{"message":"Validation Failed"}');
const reviewed = reviewers.tools.reviewed;
type Input = Parameters<typeof reviewed.call>[1];

async function gardenWith(intercept: (tend: Tend, input: Input) => Tend) {
  const garden = await reviewerOn();
  const { g, as, head } = garden;
  const key = idOf(head) + "/o/r#7";
  let store: Store;
  let restore: Json = null;
  const restored: Json[] = [];
  g.swap({
    kind: "toolkit",
    toolkit: {
      ...reviewers,
      tools: {
        ...reviewers.tools,
        reviewed: {
          ...reviewed,
          call: async (tend: Tend, input: Input) => {
            store = tend.store;
            if (restore !== null) {
              const write = await store.put(key, restore);
              if (write.kind === "written") restored.push(await store.get(key));
              restore = null;
            }
            return reviewed.call(intercept(tend, input), input);
          },
        },
      },
    },
  });
  function prepare(reply: typeof lost) {
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    filesAt(g);
    g.world.http.respond("POST", REVIEWS, reply);
  }
  return {
    ...garden,
    key,
    prepare,
    submit: () => leave(g, as, 1, "approve", "Reviewed."),
    pull: () => store.get(key),
    restored,
    reload: (pull: Json) => {
      g.restart();
      // Use a fresh live call. An earlier tool loses write access at return.
      restore = JSON.parse(JSON.stringify(pull));
    },
  };
}

async function claim(store: Store, key: string) {
  const pull = await store.get(key);
  if (!isRecord(pull) || !isRecord(pull.posting))
    throw Error("No claim before dispatch");
  return pull.posting;
}

test("the pending request is persisted before dispatch and survives a serialized reload", async () => {
  const snapshots: Json[] = [];
  const c = await gardenWith((tend) => ({
    ...tend,
    call: async (tool, args) => {
      if (tool === "pr.review") snapshots.push(await claim(tend.store, c.key));
      return tend.call(tool, args);
    },
  }));
  c.prepare(lost);
  expect((await c.submit()).kind).toBe("refused");
  const snapshot = JSON.parse(JSON.stringify(await c.pull()));
  expect(snapshot.posting).toEqual(snapshots[0]);
  expect(snapshot.posting).toMatchObject({
    head: headOf(c.g, 7, 1),
    round: 0,
    id: expect.any(String),
    started: c.g.world.clock.now(),
    verdict: "approve",
    by: "reviewer",
    reviewer: c.reviewer,
    memory: { words: "Reviewed.", paths: ["src/kettle.ts"] },
  });
  expect(snapshot.posting.id).toBeTruthy();
  c.reload(snapshot);
  shownAt(c.g, 1, "OPEN");
  expect(refusal(await c.submit())).toBe("invalid: " + BEING_POSTED);
  expect(c.restored).toEqual([snapshot]);
  expect(await c.pull()).toMatchObject({ posting: snapshot.posting });
  expect(reviewsSent(c.g)).toHaveLength(1);
});

test("an older posting claim still blocks this head after reload", async () => {
  const c = await gardenWith((tend) => tend);
  c.prepare(lost);
  await c.submit();
  const raw = await c.pull();
  if (!isRecord(raw)) throw Error("Missing review");
  const old = { head: headOf(c.g, 7, 1), round: 0 };
  const legacy = { ...raw, posting: old };
  Reflect.deleteProperty(legacy, "lastSubmission");
  Reflect.deleteProperty(legacy, "otherHeads");
  Reflect.deleteProperty(legacy, "earlierPosts");
  c.reload(legacy);
  shownAt(c.g, 1, "OPEN");
  expect(refusal(await c.submit())).toBe("invalid: " + BEING_POSTED);
  expect(reviewsSent(c.g)).toHaveLength(1);
  expect(c.restored).toEqual([legacy]);
  expect(await c.pull()).toMatchObject({ posting: old });
});

test("a refused attempt and a retry at the same head get different durable IDs", async () => {
  const ids: string[] = [];
  const live: boolean[] = [];
  const c = await gardenWith((tend) => ({
    ...tend,
    call: async (tool, args) => {
      if (tool === "pr.review") {
        const { id } = await claim(tend.store, c.key);
        if (typeof id !== "string") throw Error("Missing attempt ID");
        ids.push(id);
        live.push(activeAttempts.has(id));
      }
      return tend.call(tool, args);
    },
  }));
  const summary = (index: number, decision: string) => ({
    id: ids[index]!,
    head: headOf(c.g, 7, 1),
    round: 0,
    verdict: "approve",
    by: "reviewer",
    decision,
    at: c.g.world.clock.now(),
  });
  c.prepare(rejected);
  expect((await c.submit()).kind).toBe("refused");
  const first = await c.pull();
  if (!isRecord(first)) throw Error("Missing pull");
  expect(first.posting).toBeNull();
  expect(first.lastSubmission).toEqual(summary(0, "refused"));
  expect(activeAttempts.has(ids[0]!)).toBe(false);

  c.reload(first);
  c.prepare(sent);
  expect((await c.submit()).kind).toBe("done");
  expect(c.restored).toEqual([first]);
  const next = await c.pull();
  if (!isRecord(next)) throw Error("Missing pull");
  expect(next.posting).toBeNull();
  expect(next.lastSubmission).toEqual(summary(1, "accepted"));
  expect(ids).toHaveLength(2);
  expect(ids[0]).not.toBe(ids[1]);
  expect(live).toEqual([true, true]);
  expect(activeAttempts.has(ids[1]!)).toBe(false);
});

test("a thrown call leaves its claim durable and ends local ownership", async () => {
  const c = await gardenWith((tend) => ({
    ...tend,
    call: async (tool, args) => {
      const result = await tend.call(tool, args);
      if (tool === "pr.review") throw Error("Lost reply");
      return result;
    },
  }));
  c.prepare(sent);
  expect((await c.submit()).kind).toBe("refused");
  const pull = await c.pull();
  if (
    !isRecord(pull) ||
    !isRecord(pull.posting) ||
    typeof pull.posting.id !== "string"
  )
    throw Error("Missing claim");
  expect(activeAttempts.has(pull.posting.id)).toBe(false);
  expect(pull.lastSubmission).toBeNull();
  expect(reviewsSent(c.g)).toHaveLength(1);
  expect(await c.g.keys("memory")).toEqual([]);
});

for (const phase of ["success", "refusal", "preflight"]) {
  test(
    "a stale " +
      phase +
      " cannot act for a later attempt at the same head and round",
    async () => {
      const attempts: Awaited<ReturnType<typeof claim>>[] = [];
      const c = await gardenWith((tend, input) => {
        const key = c.key;
        const replace = async () => {
          const first = await claim(tend.store, key);
          attempts.push(first);
          // Model an intervening claim for B and a return to A. The real
          // Reviewer takes the new A claim and its HTTP answer is lost.
          const raw = await tend.store.get(key);
          if (!isRecord(raw)) throw Error("Missing assignment");
          await tend.store.put(key, {
            ...raw,
            posting: {
              ...first,
              id: tend.world.ids.mint(),
              head: headOf(c.g, 7, 2),
            },
          });
          c.prepare(lost);
          const next = await reviewed.call(tend, input);
          expect(next.kind).toBe("refused");
          attempts.push(await claim(tend.store, key));
        };
        if (phase === "preflight")
          return {
            ...tend,
            store: {
              ...tend.store,
              get: async (name) => {
                const saved = await tend.store.get(name);
                if (name === "comment " + key && attempts.length === 0) {
                  await replace();
                  // Supply a response so an unintended stale POST is visible.
                  shownAt(c.g, 1, "OPEN");
                  c.g.world.http.respond("POST", REVIEWS, sent);
                }
                return saved;
              },
            },
          };
        return {
          ...tend,
          call: async (tool, args) => {
            const result = await tend.call(tool, args);
            if (tool === "pr.review") await replace();
            return result;
          },
        };
      });
      if (phase === "preflight") {
        shownAt(c.g, 1, "OPEN");
        filesAt(c.g);
      } else c.prepare(phase === "success" ? sent : rejected);
      const result = await c.submit();
      expect(result.kind).toBe(phase === "success" ? "done" : "refused");
      expect(reviewsSent(c.g)).toHaveLength(phase === "preflight" ? 1 : 2);
      expect(await c.pull()).toMatchObject({
        posting: attempts[1],
        lastSubmission: null,
        posted: null,
      });
      expect(await c.g.keys("memory")).toEqual([]);
      expect(attempts).toHaveLength(2);
      expect(attempts[0]?.id).toBeTruthy();
      expect(attempts[1]?.id).toBeTruthy();
      expect(attempts[0]?.id).not.toEqual(attempts[1]?.id);
    },
  );
}

test("acceptance of an older head cannot clear a newer assignment's approval hold", async () => {
  const c = await gardenWith((tend) => ({
    ...tend,
    call: async (tool, args) => {
      const result = await tend.call(tool, args);
      if (tool === "pr.review") {
        const head = headOf(c.g, 7, 2);
        await tend.store.update(c.key, (raw) => {
          if (!isRecord(raw) || !isRecord(raw.review))
            throw Error("Missing assignment");
          return {
            ...raw,
            review: { ...raw.review, head, assigned: 2 },
            hold: {
              head,
              reasons: ["critical code"],
              spots: [],
              words: "New approval.",
            },
          };
        });
      }
      return result;
    },
  }));
  c.prepare(sent);
  expect((await c.submit()).kind).toBe("done");
  const next = headOf(c.g, 7, 2);
  expect(await c.pull()).toMatchObject({
    posted: null,
    review: { head: next, assigned: 2 },
    hold: { head: next, words: "New approval." },
  });
  expect(reviewsSent(c.g)).toHaveLength(1);
  expect(await c.g.keys("memory")).toEqual([]);
});

async function approveDuring(
  when: "preflight" | "reply" | "replace" | "legacy draft",
) {
  const { g, reviewer, as, head } = await reviewerOn();
  const key = idOf(head) + "/o/r#7";
  await as.call("review-approval.hold", {
    reasons: ["critical code"],
    weakSpots: [],
  });
  for (let i = 0; i < 3; i++) shownAt(g, 1, "OPEN");
  g.world.http.respond("POST", COMMENTS, ok({ id: 40, html_url: LINK }));
  expect((await leave(g, as, 1, "approve", "Reviewed.")).kind).toBe("done");
  const approve = reviewers.tools.approve;
  let saved: Json = null;
  const attempts: Json[] = [];
  g.swap({
    kind: "toolkit",
    toolkit: {
      ...reviewers,
      tools: {
        ...reviewers.tools,
        approve: {
          ...approve,
          call: async (
            tend: Tend,
            input: Parameters<typeof approve.call>[1],
          ) => {
            const answer = await approve.call(
              {
                ...tend,
                store: {
                  ...tend.store,
                  get: async (name) => {
                    const value = await tend.store.get(name);
                    if (when === "preflight" && name === "comment " + key) {
                      attempts.push(await claim(tend.store, key));
                      await tend.store.update(key, (raw) => {
                        if (!isRecord(raw) || !isRecord(raw.review))
                          throw Error("Missing assignment");
                        return {
                          ...raw,
                          review: {
                            ...raw.review,
                            head: headOf(g, 7, 2),
                            assigned: 2,
                          },
                        };
                      });
                    }
                    return value;
                  },
                },
                call: async (tool, args) => {
                  const result = await tend.call(tool, args);
                  if (when === "legacy draft" && tool === "pr.view") {
                    // Before approval IDs, both records could survive a restart.
                    await tend.store.put("draft " + key, {
                      link: LINK,
                      reviewer,
                      head: headOf(g, 7, 1),
                      round: 0,
                      verdict: "changes",
                      summary: "Changes needed.",
                      findings: [
                        {
                          words: "Fix this.",
                          path: "src/kettle.ts",
                          line: 1,
                          lines: "boil()",
                          judged: null,
                        },
                      ],
                      checking: { kind: "held", why: "The reader ended." },
                    });
                  }
                  if (when === "replace" && tool === "pr.view") {
                    await tend.store.update(key, (raw) => {
                      if (!isRecord(raw) || !isRecord(raw.hold))
                        throw Error("Missing hold");
                      return {
                        ...raw,
                        hold: {
                          ...raw.hold,
                          id: "replacement",
                          words: "New approval.",
                        },
                      };
                    });
                  }
                  if (when === "reply" && tool === "pr.review") {
                    const first = await claim(tend.store, key);
                    attempts.push(first);
                    await tend.store.update(key, (raw) =>
                      isRecord(raw)
                        ? { ...raw, posting: { ...first, id: "replacement" } }
                        : raw,
                    );
                  }
                  return result;
                },
              },
              input,
            );
            saved = await tend.store.get(key);
            return answer;
          },
        },
      },
    },
  });
  shownAt(g, 1, "OPEN");
  shownAt(g, 1, "OPEN");
  g.world.http.respond("POST", REVIEWS, sent);
  await g.advance(LOOKED);
  const reply = await g.pressOn(reviewer, {
    region: RegionId.spelled("held"),
    at: 0,
    label: "Approve it",
    tool: "reviewers.approve",
    input: heldInput(g, reviewer),
  });
  expect(reply.kind).toBe("refused");
  if (when === "preflight" || when === "reply")
    expect(attempts[0]).toMatchObject({ by: "person", reviewer, memory: null });
  return { g, saved };
}

test("replacing the approval during pr.view cannot claim the new hold", async () => {
  const { g, saved } = await approveDuring("replace");
  expect(reviewsSent(g)).toHaveLength(0);
  expect(saved).toMatchObject({
    hold: { id: "replacement", words: "New approval." },
    posting: null,
    lastSubmission: null,
  });
});

test("a held approval reply cannot settle a replacement claim with the same head and round", async () => {
  const { g, saved } = await approveDuring("reply");
  expect(reviewsSent(g)).toHaveLength(1);
  expect(saved).toMatchObject({ posting: { id: "replacement" }, posted: null });
});

test("a reassignment during the final checklist read prevents a stale person's approval", async () => {
  const { g, saved } = await approveDuring("preflight");
  expect(reviewsSent(g)).toHaveLength(0);
  expect(saved).toMatchObject({
    review: { head: headOf(g, 7, 2) },
    posting: null,
    posted: null,
  });
});

test("a reassignment during pr.diff cannot save a draft for the earlier assignment", async () => {
  const c = await gardenWith((tend) => ({
    ...tend,
    call: async (tool, args) => {
      const result = await tend.call(tool, args);
      if (tool === "pr.diff")
        await tend.store.update(c.key, (raw) => {
          if (!isRecord(raw) || !isRecord(raw.review))
            throw Error("Missing assignment");
          return { ...raw, review: { ...raw.review, assigned: 3 } };
        });
      return result;
    },
  }));
  shownAt(c.g, 1, "OPEN");
  filesAt(c.g);
  const reply = await leave(
    c.g,
    c.as,
    1,
    "changes",
    "First.\nsrc/kettle.ts:1 Too hot.",
  );
  expect(await c.pull()).toMatchObject({ review: { assigned: 3 } });
  expect(reply.kind).toBe("refused");
  expect(await c.g.keys("reviewers")).not.toContain("draft " + c.key);
});

test("a held draft press overtaken during pr.view cannot displace another head's pending attempt", async () => {
  const { g, reviewer, as, head } = await reviewerOn();
  await drafting(
    g,
    as,
    "changes",
    "Read this.\nsrc/kettle.ts:1 hot is never cooled.",
  );
  await g.leave(lastReader(g), { kind: "tendy", tendy: reviewer });
  shownAt(g, 1, "OPEN");
  g.world.http.respond("POST", COMMENTS, ok({ id: 40, html_url: LINK }));
  await g.advance(30_000);
  await g.acted();
  const key = idOf(head) + "/o/r#7";
  const pending = {
    id: as.world.ids.mint(),
    head: headOf(g, 7, 2),
    round: 0,
    started: g.world.clock.now(),
    reviewer,
    by: "reviewer",
    verdict: "approve",
    memory: { about: "Reviewed", words: "Next head.", paths: [] },
  };
  let saved: Json = null;
  const postHeld = reviewers.tools.postHeld;
  g.swap({
    kind: "toolkit",
    toolkit: {
      ...reviewers,
      tools: {
        ...reviewers.tools,
        postHeld: {
          ...postHeld,
          call: async (
            tend: Tend,
            input: Parameters<typeof postHeld.call>[1],
          ) => {
            const answer = await postHeld.call(
              {
                ...tend,
                call: async (tool, args) => {
                  const result = await tend.call(tool, args);
                  if (tool === "pr.view" && result.kind === "done") {
                    // Commit B's claim while the answer for A is in flight.
                    const change = await tend.store.update(key, (raw) => {
                      if (!isRecord(raw) || !isRecord(raw.review))
                        throw Error("No assignment");
                      return {
                        ...raw,
                        review: {
                          ...raw.review,
                          head: pending.head,
                          assigned: 2,
                        },
                        posting: pending,
                      };
                    });
                    expect(change.kind).toBe("written");
                  }
                  return result;
                },
              },
              input,
            );
            saved = await tend.store.get(key);
            return answer;
          },
        },
      },
    },
  });
  await g.advance(LOOKED);
  shownAt(g, 1, "OPEN");
  shownAt(g, 1, "OPEN");
  g.world.http.respond("POST", REVIEWS, sent);
  const pressed = await g.pressOn(reviewer, {
    region: RegionId.spelled("held"),
    at: 0,
    label: "Post it",
    tool: "reviewers.postHeld",
    input: heldInput(g, reviewer),
  });
  expect(pressed.kind).toBe("refused");
  expect(reviewsSent(g)).toHaveLength(0);
  expect(saved).toMatchObject({
    review: { head: pending.head },
    posting: pending,
    lastSubmission: null,
  });
});

test("a delayed review cannot post under a later assignment at the same commit", async () => {
  const { g, as, reviewer, queue, detailed } = await reviewerOn();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  g.swap({
    kind: "toolkit",
    toolkit: {
      ...reviewers,
      tools: {
        ...reviewers.tools,
        reviewed: {
          ...reviewed,
          call: async (tend: Tend, input: Input) => {
            entered.resolve();
            await release.promise;
            return reviewed.call(tend, input);
          },
        },
      },
    },
  });
  // Enter the callback just before the next scheduled look.
  await g.advance(LOOK_MS - 30_000);
  await g.acted();
  const first = leave(g, as, 1, "approve", "Earlier review.");
  await entered.promise;
  const again = askedAgain(g, 1);
  const pull = shownWith(opened(7, 1, KIM), again);
  queue([pull]);
  detailed(pull);
  await g.advance(30_000);
  await g.acted();
  shownAtWith(g, 1, again);
  shownAtWith(g, 1, again);
  g.world.http.respond("POST", REVIEWS, sent);
  release.resolve();
  const result = await first;
  expect(lettersTo(g, reviewer)).toEqual([roundLetter(g, 2, 1)]);
  expect(reviewsSent(g)).toEqual([]);
  expect(result.kind).toBe("refused");
  expect((await leave(g, as, 1, "approve", "Current review.")).kind).toBe(
    "done",
  );
  expect(reviewsSent(g)).toEqual([
    ["APPROVE", headOf(g, 7, 1), "Current review."],
  ]);
});

for (const cut of [
  "before claim",
  "before dispatch",
  "replacing a hold",
  "author before claim",
  "author before dispatch",
] as const)
  test(`a new hold takes precedence over approval ${cut}`, async () => {
    let changed = false;
    const hold = async (why: string) => {
      const answer = await c.as.call("review-approval.hold", {
        reasons: ["critical code"],
        weakSpots: [why],
      });
      expect(answer.kind).toBe("done");
    };
    const replace = async () => {
      changed = true;
      if (cut.startsWith("author")) {
        const answer = await c.head.call("reviewers.addAuthor", {
          author: KIM.login,
        });
        expect(answer).toMatchObject({
          kind: "done",
          done: { added: KIM.login },
        });
      } else await hold("New risk.");
    };
    const c = await gardenWith((tend) => ({
      ...tend,
      call: async (name, args) => {
        const result = await tend.call(name, args);
        if (!changed && name === "pr.diff" && !cut.endsWith("before dispatch"))
          await replace();
        return result;
      },
      store: {
        ...tend.store,
        get: async (name) => {
          if (
            !changed &&
            name === "comment " + c.key &&
            cut.endsWith("before dispatch")
          )
            await replace();
          return tend.store.get(name);
        },
      },
    }));
    if (cut === "replacing a hold") await hold("Earlier risk.");
    c.prepare(sent);
    const answer = await c.submit();
    expect(changed).toBe(true);
    expect(reviewsSent(c.g)).toEqual([]);
    expect(await c.pull()).toMatchObject({
      posting: null,
      hold: cut.startsWith("author")
        ? null
        : { spots: ["New risk."], words: null },
    });
    expect(answer.kind).toBe("refused");
  });

test("a previously stored changes draft also blocks the older approval at claim", async () => {
  const { g, saved } = await approveDuring("legacy draft");
  expect(reviewsSent(g)).toEqual([]);
  expect(saved).toMatchObject({ posting: null, lastSubmission: null });
});
