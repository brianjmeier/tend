import { describe, expect, test } from "bun:test";
import type { Tend } from "tend";

import { kindOf, ok, why } from "../github/fixtures";
import { call, doneOf, ONE, planted, REST } from "./fixtures";

const MINUTE = 60_000;

const claimFor = (tend: Tend, minutes: number) =>
  call(tend, "pr.claim", { ...ONE, minutes });

const idOf = (tend: Tend): string =>
  tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : "not a Tendy";

const nameOf = (tend: Tend): string =>
  tend.roster().entries.find((entry) => entry.id === idOf(tend))?.name ?? "";

const stamp = (at: number): string => new Date(at).toISOString();

describe("claims", () => {
  test("a Tendy's claim answers that it holds the pull request until a time; another's answers who holds it and until when", async () => {
    const g = planted(null);
    const fixer = g.wear("fixer");
    const reviewer = g.wear("reviewer");
    const until = stamp(g.clock.now() + 30 * MINUTE);

    expect(doneOf(await claimFor(fixer, 30))).toEqual({ yours: true, until });
    expect(doneOf(await claimFor(reviewer, 10))).toEqual({
      yours: false,
      by: { tendy: idOf(fixer), name: nameOf(fixer) },
      until,
    });
  });

  test("a claim reaches no one outside Tend: it sends nothing to GitHub and needs no token", async () => {
    const g = planted(null);
    await claimFor(g.wear("fixer"), 5);
    expect(g.world.http.sent()).toEqual([]);
  });

  test("a claim ends at its time", async () => {
    const g = planted(null);
    const fixer = g.wear("fixer");
    const reviewer = g.wear("reviewer");
    await claimFor(fixer, 30);
    g.clock.advance(30 * MINUTE);
    expect(doneOf(await claimFor(reviewer, 5)).yours).toBe(true);
  });

  test("a claim ends when its holder releases it; a release by anyone else gives up nothing", async () => {
    const g = planted(null);
    const fixer = g.wear("fixer");
    const reviewer = g.wear("reviewer");
    await claimFor(fixer, 30);
    expect(doneOf(await call(reviewer, "pr.release", ONE))).toEqual({
      released: false,
      why: "you hold no claim on o/r#1",
    });
    expect(doneOf(await claimFor(reviewer, 5)).yours).toBe(false);
    expect(doneOf(await call(fixer, "pr.release", ONE))).toEqual({
      released: true,
    });
    expect(doneOf(await claimFor(reviewer, 5)).yours).toBe(true);
  });

  test("a claim ends when its holder is no longer on the roster", async () => {
    const g = planted(null);
    const fixer = g.wear("fixer");
    const reviewer = g.wear("reviewer");
    await claimFor(fixer, 30);
    g.roster.remove(
      fixer.caller.who.kind === "tendy" ? fixer.caller.who.tendy : g.home,
    );
    expect(doneOf(await claimFor(reviewer, 5)).yours).toBe(true);
  });

  test("a claim ends when its holder ends, through the toolkit's ended hook", async () => {
    const g = planted(null);
    const fixer = g.wear("fixer");
    const reviewer = g.wear("reviewer");
    await claimFor(fixer, 30);
    await g.leave(
      fixer.caller.who.kind === "tendy" ? fixer.caller.who.tendy : g.home,
      { kind: "tendy", tendy: g.home },
    );
    expect(doneOf(await claimFor(reviewer, 5)).yours).toBe(true);
  });

  test("a holder's second claim renews it from now", async () => {
    const g = planted(null);
    const fixer = g.wear("fixer");
    await claimFor(fixer, 30);
    g.clock.advance(20 * MINUTE);
    expect(doneOf(await claimFor(fixer, 30))).toEqual({
      yours: true,
      until: stamp(g.clock.now() + 30 * MINUTE),
    });
  });

  test("only a Tendy claims: the person is refused invalid with the reason", async () => {
    const g = planted(null);
    const answered = await claimFor(g.press(g.home), 5);
    expect([kindOf(answered), why(answered)]).toEqual([
      "invalid",
      "only a Tendy claims a pull request, and the person called pr.claim",
    ]);
  });

  test("minutes outside 1 to a day are refused", async () => {
    const g = planted(null);
    expect(why(await claimFor(g.wear("fixer"), 0))).toBe(
      "minutes is a whole number from 1 to 1440; 0 is not",
    );
  });

  test("no write is refused for lack of a claim, nor because another Tendy holds one", async () => {
    const g = planted("t0ken");
    await claimFor(g.wear("fixer"), 30);
    g.world.http.respond(
      "PATCH",
      `${REST}/pulls/1`,
      ok({ html_url: "https://github.com/o/r/pull/1" }),
    );
    expect(
      (
        await call(g.wear("reviewer"), "pr.edit", {
          ...ONE,
          change: { kind: "title", title: "Sing" },
        })
      ).kind,
    ).toBe("done");
  });
});
