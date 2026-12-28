import { expect, test } from "bun:test";
import * as receipts from "../../../toolkits/reviewers/receipts";

type Rule = Pick<typeof receipts, "receiptAt" | "recordPost" | "settled">;
type Tally = Readonly<Record<string, receipts.Receipt | null>>;
type State = { readonly saved: receipts.Settlements; readonly tally: Tally };

const COMMITS = ["A", "B", "C", "D"];
const ROUNDS = [0, 1];

// Every order in which reviews of these commits can be settled, against a
// tally that only remembers the latest round of each commit.
const search = (rule: Rule) => {
  const settle = (
    { saved, tally }: State,
    head: string,
    round: number,
    person: boolean,
  ): State => {
    const receipt: receipts.Receipt = {
      posted: {
        head,
        round,
        verdict: round === 0 ? "approve" : "changes",
        by: head === "B" ? "person" : "reviewer",
        handedTo: head === "C" ? "t-local" : null,
      },
      confirmedAttempt: person ? head + round : null,
    };
    return {
      saved: rule.settled(saved, head, round)
        ? saved
        : rule.recordPost(saved, receipt.posted, receipt.confirmedAttempt),
      tally:
        (tally[head]?.posted.round ?? -1) >= round
          ? tally
          : { ...tally, [head]: receipt },
    };
  };
  const holds = ({ saved, tally }: State) =>
    saved.earlierPosts.length < COMMITS.length &&
    COMMITS.every(
      (head) =>
        Bun.deepEquals(rule.receiptAt(saved, head) ?? null, tally[head]) &&
        [...ROUNDS, ROUNDS.length].every(
          (round) =>
            rule.settled(saved, head, round) ===
            round <= (tally[head]?.posted.round ?? -1),
        ),
    );

  const start: State = {
    saved: { posted: null, earlierPosts: [], confirmedAttempt: null },
    tally: Object.fromEntries(COMMITS.map((head) => [head, null])),
  };
  const seen = new Set([JSON.stringify(start)]);
  const queue = [{ state: start, steps: [] as readonly string[] }];
  for (const { state, steps } of queue)
    for (const head of COMMITS)
      for (const round of ROUNDS)
        for (const person of [false, true]) {
          const next = settle(state, head, round, person);
          const taken = [...steps, head + round];
          if (!holds(next)) return { states: seen.size, broken: taken };
          const key = JSON.stringify(next);
          if (seen.has(key)) continue;
          seen.add(key);
          queue.push({ state: next, steps: taken });
        }
  return { states: seen.size, broken: null };
};

test("a settled round stays closed and the next stays open, in every order across four commits", () => {
  // Zero to four commits in the order last settled, each at one of two
  // rounds and settled by a reply or a person.
  const states = 1 + 4 * 4 + 12 * 4 ** 2 + 24 * 4 ** 3 + 24 * 4 ** 4;
  expect(search(receipts)).toEqual({ states, broken: null });
});

for (const { kept, broken } of [
  { kept: 0, broken: ["A0", "B0"] },
  { kept: 1, broken: ["A0", "B0", "C0"] },
  { kept: 2, broken: ["A0", "B0", "C0", "D0"] },
])
  test(`control finds the shortest way to lose a commit when only ${kept} earlier are kept`, () => {
    const forgetful: Rule = {
      ...receipts,
      recordPost: (...post) => {
        const next = receipts.recordPost(...post);
        const from = Math.max(0, next.earlierPosts.length - kept);
        return { ...next, earlierPosts: next.earlierPosts.slice(from) };
      },
    };
    expect(search(forgetful).broken).toEqual(broken);
  });
