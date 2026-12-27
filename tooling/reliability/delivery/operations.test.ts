import { expect, test } from "bun:test";
import { catalog, policy } from "./operations";

test("unknown writes need destination evidence, even if they only change an external system", () => {
  expect(policy("sample.write", false)).toBe("inspect");
  expect(policy("sample.read", true)).toBe("read");
  expect(policy("pr.review", false)).toBe("inspect");
  expect(policy("reviewers.resolveSubmission", false)).toBe("person");
});

test("the shipped inventory separates conditional receipts from unconfirmed effects", async () => {
  const { groups } = await catalog();
  expect(groups.read).toContain("memory.recall");
  expect(groups.inspect).toEqual(
    expect.arrayContaining([
      "review.post",
      "pr.review",
      "computer.act",
      "slack.send_message",
      "board.describe",
    ]),
  );
  expect(groups.receipt).toEqual(["memory.keep"]);
  expect(groups.once).toEqual(["garden.start", "garden.startOnce"]);
  expect(groups.person).toEqual(["reviewers.resolveSubmission"]);
  const all = Object.values(groups).flat();
  expect(new Set(all).size).toBe(all.length);
});
