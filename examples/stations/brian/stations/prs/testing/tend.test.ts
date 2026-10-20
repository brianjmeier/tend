import { expect, test } from "bun:test";

import { tendOf } from "./tend";
import { ME } from "./world";

const fixer = async () => {
  const tend = await tendOf({ prs: [{ number: 1, author: ME, ci: "failing" }] });
  await tend.press.fix(1);
  await tend.tick();
  return tend;
};

test("a question in words is refused until its ask is drawn, exactly as the station refuses it", async () => {
  const tend = await fixer();
  await expect(tend.reports.fix("sess-1", { pr: 1, verdict: "needs-brian", questions: ["Keep both columns?"] })).rejects.toThrow("draw the `held-ask` section");
  expect(tend.painted().find((seen) => seen.number === 1)).toMatchObject({ plate: "needsYou", headline: expect.stringContaining("report refused · asks in words without drawing the ask") });
});

test("a drawn ask files, and the row shows the question the person answers in words", async () => {
  const tend = await fixer();
  tend.drawAsk("sess-1");
  await tend.reports.fix("sess-1", { pr: 1, verdict: "needs-brian", questions: ["Keep both columns?"] });
  tend.worker("sess-1", "resting");
  await tend.tick();
  expect(tend.seen().find((seen) => seen.number === 1)).toMatchObject({ plate: "needsYou", headline: "asks you · Keep both columns?", press: "Answer" });
});

test("a wall of prose is refused by the bound even with its ask drawn, which no test could see before", async () => {
  const tend = await fixer();
  const wall = "Does the companion migration belong in this PR? ".repeat(40).trim();
  tend.drawAsk("sess-1");
  await expect(tend.reports.fix("sess-1", { pr: 1, verdict: "needs-brian", questions: [wall] })).rejects.toThrow("one glance at the decision, at most 140 characters");
  expect(tend.painted().find((seen) => seen.number === 1)).toMatchObject({ plate: "needsYou", headline: expect.stringContaining("report refused · asks a") });
});

test("a report from a session no pull request remembers is refused, as the worker's own call is, and nothing settles", async () => {
  const tend = await tendOf({ prs: [{ number: 1, author: ME, ci: "failing" }] });
  await expect(tend.reports.fix("sess-9", { pr: 1, verdict: "already-fixed" })).rejects.toThrow("No pull request remembers session sess-9");
  await tend.tick();
  expect(tend.seen().find((seen) => seen.number === 1)?.headline).not.toContain("report");
});

test("a report from a session no pull request remembers is refused to its worker without asking for an id, and the row keeps showing the pull request's own state", async () => {
  const tend = await fixer();
  const refused = tend.reports.fix("sess-404", { pr: 1, verdict: "already-fixed" });
  await expect(refused).rejects.toThrow("No pull request remembers session sess-404");
  await expect(refused).rejects.not.toThrow("assignment");
  expect(tend.painted().some((seen) => seen.headline.includes("report refused"))).toBe(false);
});
