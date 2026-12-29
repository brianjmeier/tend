import { describe, expect, test } from "bun:test";
import { gardenHolds, type Tend, type TendyId } from "tend";
import type { Garden } from "tend/testing";

import { problemsIn } from "../../packages/kit/src/check";
import { seededRandom } from "../../packages/world/src/fake";
import {
  submittedReview,
  answer,
  detailOf,
  showsPull,
  head,
  ok,
  pull,
  TEND,
  type Pull,
} from "../github/fixtures";
import {
  allSent,
  doneOf,
  missingPull,
  ONE,
  plantAccepted,
  planted,
  REST,
  writesSent,
} from "./fixtures";
import type { PrRef } from "./reads";
import { EMPTY, keyOf, storedRecord } from "./record";
import { linkOf, sameRef, startTending } from "./tender";
import { WATCH_LOOK_MS } from "./watch";
import { pullWord } from "./word";

const holding = async (): Promise<Garden> => {
  const g = planted("t0ken");
  await plantAccepted(g, head(1, 1), "robin/pr-1");
  await g.wear("fixer").call("pr.take", { owner: "o", repo: "r", number: 1 });
  return g;
};

const looked = async (g: Garden, shown: Pull): Promise<void> => {
  showsPull(g.world.http, () => detailOf(shown, { login: TEND }));
  await g.advance(WATCH_LOOK_MS);
  await g.acted();
};

describe("a pull request's number says where it stands, wherever it is written", () => {
  test("#1 in a message, once the watch has read it, is a chip of the first thing it waits on, and its card draws in the kit", async () => {
    const g = await holding();
    await looked(g, pull(1, 1));
    const { found } = await g.liveWords(g.home, ["Moss says #1 is close."]);
    expect(found.map((one) => [one.said, one.chip])).toEqual([
      ["#1", { words: "ready to merge", tone: "ok" }],
    ]);
    expect(found[0]?.card).toContain(
      `o/r#1 · ${pull(1, 1).headRefName} at ${head(1, 1).slice(0, 7)} · read just now`,
    );
    expect(problemsIn(found[0]?.card ?? "")).toEqual([]);
    expect(found[0]?.card).toContain(
      'stages = Stack("row", [Badge("out of draft", "good"), Badge("checks pass", "good"), Badge("reviewed", "good"), Badge("queue: ready to merge", "good")])',
    );
  });

  test("the pull request's GitHub link is the same chip as its number", async () => {
    const g = await holding();
    await looked(g, pull(1, 1));
    const { found } = await g.liveWords(g.home, [
      "see https://github.com/o/r/pull/1",
    ]);
    expect(found.map((one) => [one.said, one.chip.words])).toEqual([
      ["https://github.com/o/r/pull/1", "ready to merge"],
    ]);
  });

  test("a held number before the first look can be opened without claiming a status, other numbers without a repository stay plain", async () => {
    const g = await holding();
    const unread = await g.liveWords(g.home, ["#1 before its first look"]);
    await looked(g, pull(1, 1));
    const { found } = await g.liveWords(g.home, ["#9 and abc#1 and issue/#1"]);
    expect([unread.found.map((one) => one.chip), found]).toEqual([
      [{ words: "", tone: "plain" }],
      [],
    ]);
    expect(problemsIn(unread.found[0]!.card)).toEqual([]);
    expect(unread.found[0]!.url).toBe("https://github.com/o/r/pull/1");
  });

  test("a pull request says where it stands only in the garden that holds it: a sibling's garden shows its number as written", async () => {
    const g = planted("t0ken");
    const fixer = g.wear("fixer");
    const sibling = g.wear("fixer");
    await fixer.call("pr.take", { owner: "o", repo: "r", number: 1 });
    await looked(g, pull(1, 1));
    if (
      fixer.caller.who.kind !== "tendy" ||
      sibling.caller.who.kind !== "tendy"
    )
      throw new Error("the Fixers are not Tendies");
    const own = await g.liveWords(fixer.caller.who.tendy, ["#1"]);
    const beside = await g.liveWords(sibling.caller.who.tendy, ["#1"]);
    expect([own.found.map((one) => one.said), beside]).toEqual([
      ["#1"],
      { found: [], plain: ["#1"] },
    ]);
  });
});

const inRepo = (): Garden => {
  const g = planted("t0ken");
  g.choose("repository", "git@github.com:o/r.git");
  return g;
};

test("the PR card offers the person a way back from leaving it alone, and the former Fixer cannot reclaim it first", async () => {
  const g = inRepo();
  const fixer = g.wear("fixer");
  await fixer.call("pr.take", ONE);
  expect(
    (await fixer.call("pr.leave", { ...ONE, why: "Pause this work" })).kind,
  ).toBe("done");
  expect((await fixer.call("pr.take", ONE)).kind).toBe("refused");
  const show = () =>
    answer(g.world.http, detailOf(pull(1, 1), { login: TEND }));
  show();
  const before = await g.wordDetail(g.home, "#1");
  expect(before?.actions[0]?.label).toBe("Pick it up again");
  show();
  expect((await g.pressWord(g.home, "#1", "Pick it up again", null)).kind).toBe(
    "done",
  );
  show();
  const after = await g.wordDetail(g.home, "#1");
  expect(after?.revision).not.toBe(before?.revision);
  expect(after?.actions.some((one) => one.call.tool === "pr.take")).toBe(false);
  expect((await fixer.call("pr.take", ONE)).kind).toBe("done");
});

const chipOf = async (g: Garden, said: string) =>
  (await g.liveWords(g.home, [said])).found[0]?.chip ?? null;

describe("a pull request keeps its status in words after leaving the active pipeline", () => {
  test("the watch sees a draft, a merge and a closure without the chips making any requests", async () => {
    const g = await holding();
    await looked(g, { ...pull(1, 1), isDraft: true });
    expect(await chipOf(g, "#1")).toEqual({
      words: "mark ready for review",
      tone: "plain",
    });
    await looked(g, { ...pull(1, 1), state: "MERGED" });
    const sent = allSent(g);
    expect(await chipOf(g, "#1")).toEqual({ words: "merged", tone: "ok" });
    expect(await chipOf(g, "https://github.com/o/r/pull/1")).toEqual({
      words: "merged",
      tone: "ok",
    });
    expect(allSent(g)).toEqual(sent);
    const closed = await holding();
    await looked(closed, { ...pull(1, 1), state: "CLOSED" });
    expect(await chipOf(closed, "#1")).toEqual({
      words: "closed",
      tone: "plain",
    });
  });

  test("the person's merge and close update words immediately", async () => {
    const g = await holding();
    await looked(g, pull(1, 1));
    answer(g.world.http, detailOf(pull(1, 1), { login: TEND }));
    g.world.http.respond(
      "PUT",
      REST + "/pulls/1/merge",
      ok({ merged: true, sha: head(1, 1) }),
    );
    expect(
      (
        await g.press(g.home).call("pr.merge", {
          ...ONE,
          head: head(1, 1),
          how: "squash",
        })
      ).kind,
    ).toBe("done");
    expect(await chipOf(g, "#1")).toEqual({ words: "merged", tone: "ok" });
    const closed = await holding();
    closed.world.http.respond(
      "PATCH",
      REST + "/pulls/1",
      ok({ html_url: "https://github.com/o/r/pull/1" }),
    );
    expect(
      (
        await closed
          .press(closed.home)
          .call("pr.close", { ...ONE, comment: null })
      ).kind,
    ).toBe("done");
    expect(await chipOf(closed, "#1")).toEqual({
      words: "closed",
      tone: "plain",
    });
  });

  test("a configured repository lets an older number be looked up on open, never on draw", async () => {
    const g = inRepo();
    const seen = await g.liveWords(g.home, [
      "#7, o/r#7, https://github.com/o/r/pull/7?tab=files and https://github.com/o/r/pull/7#review",
    ]);
    expect(seen.found.map((word) => word.said)).toEqual([
      "#7",
      "o/r#7",
      "https://github.com/o/r/pull/7",
    ]);
    expect(
      seen.found.every(
        (word) =>
          word.chip.words === "" &&
          !word.card.toLowerCase().includes("pull request"),
      ),
    ).toBe(true);
    expect(allSent(g)).toEqual([]);
    answer(
      g.world.http,
      detailOf({ ...pull(7, 1), state: "MERGED" }, { login: TEND }),
    );
    const detail = await g.wordDetail(g.home, "#7");
    expect(detail).toMatchObject({
      reference: "o/r#7",
      title: "PR 7",
      provider: "GitHub",
      url: "https://github.com/o/r/pull/7",
      status: { words: "merged", tone: "ok" },
      actions: [],
    });
    expect(problemsIn(detail!.card)).toEqual([]);
    expect(await chipOf(g, "#7")).toEqual(detail!.status);
    expect(allSent(g)).toHaveLength(1);
    g.choose("repository", "https://github.com/o/another");
    expect(await chipOf(g, "#7")).toEqual({ words: "", tone: "plain" });
    expect(await chipOf(g, "https://github.com/o/r/pull/7")).toBeNull();
    g.choose("repository", "https://git.example.com/o/r.git");
    expect(await chipOf(g, "#7")).toBeNull();
  });

  test("a garden that chooses a checkout reads its local origin once for the batch and keeps credentials out of the card", async () => {
    const g = planted("t0ken");
    g.choose("repository", "/work/shelf");
    const origin = (url: string): void =>
      g.world.processes.scriptArgs(
        "git",
        ["-C", "/work/shelf", "remote", "get-url", "origin"],
        {
          kind: "ends",
          output: {
            exit: { kind: "code", code: 0 },
            stdout: new TextEncoder().encode(url + "\n"),
            stderr: new Uint8Array(),
          },
        },
      );
    origin("https://sample@github.com/o/r.git");
    const seen = await g.liveWords(g.home, ["#7 #8 #9"]);
    expect(seen.found.map((word) => word.said)).toEqual(["#7", "#8", "#9"]);
    expect(
      g.world.processes.ran().filter((cmd) => cmd.program === "git"),
    ).toHaveLength(1);
    expect(JSON.stringify(seen)).not.toContain("sample");
    expect(allSent(g)).toEqual([]);
    origin("git@github.com:o/another");
    expect(await chipOf(g, "o/r#7")).toBeNull();
  });

  test("an explicit lookup for the wrong repository or number supplies no actions or saved status", async () => {
    const g = inRepo();
    answer(
      g.world.http,
      detailOf(
        { ...pull(1, 1), url: "https://example.invalid/o/r/pull/1" },
        { login: TEND },
      ),
    );
    await expect(g.wordDetail(g.home, "#1")).rejects.toThrow(
      "different pull request",
    );
    expect(await chipOf(g, "#1")).toEqual({ words: "", tone: "plain" });
    answer(g.world.http, detailOf(pull(2, 1), { login: TEND }));
    await expect(g.wordDetail(g.home, "#1")).rejects.toThrow(
      "different pull request",
    );
    expect(writesSent(g)).toEqual([]);
  });

  test("a merged pull request stays known in its garden after its tender ends", async () => {
    const g = planted("t0ken");
    const fixer = g.wear("fixer");
    const sibling = g.wear("fixer");
    if (fixer.caller.kind !== "tendy" || sibling.caller.kind !== "tendy")
      throw new Error("expected Tendies");
    await fixer.call("pr.take", ONE);
    await looked(g, { ...pull(1, 1), state: "MERGED" });
    await g.leave(fixer.caller.who.tendy, { kind: "person" });
    expect(await chipOf(g, "#1")).toEqual({ words: "merged", tone: "ok" });
    expect((await g.liveWords(sibling.caller.who.tendy, ["#1"])).found).toEqual(
      [],
    );
  });

  test("a previously missed merge confirmed by pr.view replaces an old draft chip without another GitHub read", async () => {
    const g = await holding();
    await looked(g, { ...pull(1, 1), isDraft: true });
    showsPull(g.world.http, () =>
      detailOf({ ...pull(1, 1), state: "MERGED" }, { login: TEND }),
    );
    expect(
      (await g.press(g.home).call("pr.view", { ...ONE, reading: "whole" }))
        .kind,
    ).toBe("done");
    const sent = allSent(g);
    expect(await chipOf(g, "#1")).toEqual({ words: "merged", tone: "ok" });
    expect(allSent(g)).toEqual(sent);
  });

  test("an unavailable GitHub sign-in leaves a neutral reference and reports a safe failure", async () => {
    const g = planted(null);
    g.choose("repository", "https://sample@github.com/o/r.git");
    await expect(g.wordDetail(g.home, "#15")).rejects.toThrow(
      "GitHub could not read this pull request. Check your access and try again.",
    );
    expect(await chipOf(g, "#15")).toEqual({ words: "", tone: "plain" });
    expect(allSent(g)).toEqual([]);
  });

  test("an issue, invalid numbers and out-of-scope references never become PRs or supply actions", async () => {
    const g = inRepo();
    expect(
      (
        await g.liveWords(g.home, [
          "#0 #01 #2147483648 #12x abc#12 issue/#7 other/repo#7 https://github.com/o/other/pull/7",
        ])
      ).found,
    ).toEqual([]);
    expect(
      await g.wordDetail(g.home, "https://github.com/another/r/pull/1"),
    ).toBeNull();
    expect(allSent(g)).toEqual([]);
    answer(g.world.http, missingPull);
    expect(await g.wordDetail(g.home, "#1")).toBeNull();
    expect(await chipOf(g, "#1")).toBeNull();
    expect(allSent(g)).toHaveLength(1);
  });

  test("the same number in two held repositories cannot point at the wrong one", async () => {
    const g = await holding();
    await g.wear("fixer").call("pr.take", { ...ONE, repo: "other" });
    expect(await chipOf(g, "#1")).toBeNull();
    expect(await g.wordDetail(g.home, "#1")).toBeNull();
    expect(await chipOf(g, "o/r#1")).toEqual({ words: "", tone: "plain" });
    expect(allSent(g)).toEqual([]);
  });
});

describe("a pull request's number is found among many", () => {
  const idOf = (tend: Tend): TendyId => {
    if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy");
    return tend.caller.who.tendy;
  };

  test("only the records of that number are read, however many pull requests are tended", async () => {
    const g = planted(null);
    const fixer = g.wear("fixer");
    const tended = async (from: number, to: number) => {
      for (let number = from; number <= to; number += 1)
        await startTending(
          fixer,
          { ...ONE, number },
          g.home,
          idOf(fixer),
          "topic",
        );
    };
    const reads = async (said: string): Promise<readonly string[]> => {
      const read: string[] = [];
      const store: Tend["store"] = {
        ...fixer.store,
        get: (key) => {
          read.push(key);
          return fixer.store.get(key);
        },
      };
      expect(await pullWord({ ...fixer, store }, said)).not.toBeNull();
      return read.filter((key) => key.startsWith("pr:"));
    };
    await tended(1, 3);
    expect(await reads("#2")).toEqual([keyOf({ ...ONE, number: 2 })]);
    await tended(4, 40);
    expect(await reads("#2")).toEqual([keyOf({ ...ONE, number: 2 })]);
    expect(await reads("o/r#2")).toEqual([keyOf({ ...ONE, number: 2 })]);
  });

  test("over drawn gardens, a number is a chip exactly where one pull request of that number is held, and nowhere else", async () => {
    const random = seededRandom(20261227n);
    const below = (n: number): number => {
      const bytes = new Uint8Array(4);
      random.fill(bytes);
      return new DataView(bytes.buffer).getUint32(0, true) % n;
    };
    const wrong: unknown[] = [];
    const seen = { chips: 0, plain: 0, shared: 0 };
    for (let drawn = 0; drawn < 12; drawn += 1) {
      const g = planted(null);
      const fixers = Array.from({ length: 4 }, () => g.wear("fixer"));
      const held = new Map<string, { pull: PrRef; tendy: TendyId | null }>();
      for (let at = 0; at < 14; at += 1) {
        const pull = {
          owner: ["o", "Acme"][below(2)]!,
          repo: ["r", "r2"][below(2)]!,
          number: [1, 2, 11, 12, 21, 112][below(6)]!,
        };
        const tendy = below(6) === 0 ? null : idOf(fixers[below(4)]!);
        const tending = {
          pull,
          garden: g.home,
          tendy,
          was: null,
          watching: true,
          left: null,
          fixers: null,
          branch: null,
          fork: false,
        };
        doneOf(
          await g.press(g.home).call("pr.plant", {
            key: keyOf(pull),
            value: JSON.stringify(storedRecord({ ...EMPTY, tending })),
          }),
        );
        held.set(keyOf(pull), { pull, tendy });
      }
      g.roster.remove(idOf(fixers[3]!));
      const roster = fixers[0]!.roster();
      for (const garden of [g.home, ...fixers.slice(0, 3).map(idOf)])
        for (const number of [1, 2, 11, 12, 21, 112, 3])
          for (const repo of ["", "o/r", "acme/R2"]) {
            const [owner, name] = repo.split("/");
            const here = [...held.values()].filter(
              ({ pull, tendy }) =>
                pull.number === number &&
                (!owner ||
                  !name ||
                  sameRef(pull, { owner, repo: name, number })) &&
                (tendy === garden ||
                  (tendy !== null && gardenHolds(roster, garden, tendy))),
            );
            if (here.length > 1) seen.shared += 1;
            const expected = here.length === 1 ? [linkOf(here[0]!.pull)] : [];
            seen[expected.length === 1 ? "chips" : "plain"] += 1;
            const { found } = await g.liveWords(garden, [`${repo}#${number}`]);
            const links = found.map((one) => one.url);
            if (JSON.stringify(links) !== JSON.stringify(expected))
              wrong.push([drawn, garden, repo, number, links, expected]);
          }
    }
    expect(wrong.slice(0, 3)).toEqual([]);
    expect(Math.min(seen.chips, seen.plain, seen.shared)).toBeGreaterThan(20);
  });
});

describe("the pull request card offers person actions for the current head", () => {
  test("the summary keeps the author, checks and thread count together and each wait has just one heading", async () => {
    const g = inRepo();
    const draft = {
      ...pull(1, 1),
      isDraft: true,
      commits: {
        nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }],
      },
    };
    answer(g.world.http, detailOf(draft, { login: TEND }));
    const detail = await g.wordDetail(g.home, "#1");
    if (!detail) throw new Error("expected the draft");
    expect(detail.subtitle).toContain("\n@robin · CI red · 1 open thread");
    expect(detail.status.words).toBe("needs a verification plan");
    expect(detail.card).toContain('Text("It is a draft.")');
    expect(detail.card.match(/Section\("draft"/g)).toHaveLength(1);
    expect(detail.card).toContain('Badge("CI red", "warn")');
    expect(problemsIn(detail.card)).toEqual([]);
  });

  test("the same head gives stable actions, CI gates leaving draft and a new head invalidates the card", async () => {
    const g = inRepo();
    const draft = { ...pull(1, 1), isDraft: true };
    answer(g.world.http, detailOf(draft, { login: TEND }));
    const first = await g.wordDetail(g.home, "#1");
    expect(first?.actions.map((action) => action.call.tool)).toEqual([
      "pr.review",
    ]);
    expect(problemsIn(first!.card)).toEqual([]);
    await g.advance(10_000);
    answer(g.world.http, detailOf(draft, { login: TEND }));
    const again = await g.wordDetail(g.home, "#1");
    expect([again?.revision, again?.actions]).toEqual([
      first?.revision,
      first?.actions,
    ]);
    answer(g.world.http, detailOf(draft, { login: "another" }));
    expect((await g.wordDetail(g.home, "#1"))?.revision).not.toBe(
      first?.revision,
    );
    answer(
      g.world.http,
      detailOf(
        {
          ...pull(1, 2),
          isDraft: true,
          commits: {
            nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }],
          },
        },
        { login: TEND },
      ),
    );
    const next = await g.wordDetail(g.home, "#1");
    expect(next?.revision).not.toBe(first?.revision);
    expect(next?.actions.map((action) => action.call.tool)).toEqual([
      "pr.review",
    ]);
    expect(writesSent(g)).toEqual([]);
  });

  test("a person can approve another author's head, and a queue is offered by its name rather than a direct merge", async () => {
    const g = inRepo();
    const queued = { ...pull(1, 1), isMergeQueueEnabled: true };
    for (let n = 0; n < 3; n += 1)
      answer(g.world.http, detailOf(queued, { login: TEND }));
    const detail = await g.wordDetail(g.home, "#1");
    expect(
      detail?.actions
        .filter((action) => action.call.tool === "pr.merge")
        .map((action) => action.label),
    ).toEqual(["Join merge queue"]);
    g.world.http.respond(
      "POST",
      REST + "/pulls/1/reviews",
      submittedReview("APPROVED", 40, "https://github.com/o/r/pull/1#review"),
    );
    expect((await g.pressWord(g.home, "#1", "Approve", null)).kind).toBe(
      "done",
    );
    expect(writesSent(g)[0]?.body).toMatchObject({
      event: "APPROVE",
      commit_id: head(1, 1),
    });
  });

  test("a review comment is written through pr.review and pinned to the head the person read", async () => {
    const g = inRepo();
    for (let n = 0; n < 3; n += 1)
      answer(g.world.http, detailOf(pull(1, 1), { login: TEND }));
    const detail = await g.wordDetail(g.home, "#1");
    expect(detail?.actions.map((action) => action.call.tool)).toEqual(
      expect.arrayContaining(["pr.draft", "pr.merge", "pr.review"]),
    );
    expect(
      detail?.actions.find((action) => action.label === "Comment")?.prompt,
    ).toBeTruthy();
    g.world.http.respond(
      "POST",
      REST + "/pulls/1/reviews",
      submittedReview("COMMENTED", 40, "https://github.com/o/r/pull/1#review"),
    );
    expect(
      (await g.pressWord(g.home, "#1", "Comment", "Keep the label.")).kind,
    ).toBe("done");
    expect(writesSent(g)).toEqual([
      {
        method: "POST",
        url: REST + "/pulls/1/reviews",
        body: expect.objectContaining({
          event: "COMMENT",
          commit_id: head(1, 1),
          body: expect.stringContaining("Keep the label."),
        }),
      },
    ]);
  });

  test("no self approval and no merge while blocked", async () => {
    const g = inRepo();
    answer(
      g.world.http,
      detailOf({ ...pull(1, 1), mergeable: "CONFLICTING" }, { login: "robin" }),
    );
    const detail = await g.wordDetail(g.home, "#1");
    expect(detail?.actions.map((action) => action.label)).toEqual([
      "Convert to draft",
      "Comment",
    ]);
  });

  test("a merge press goes through the existing head check and records no write on a moved head", async () => {
    const g = inRepo();
    for (const version of [1, 2])
      answer(g.world.http, detailOf(pull(1, version), { login: TEND }));
    const moved = await g.pressWord(g.home, "#1", "Squash and merge", null);
    expect(moved.kind).toBe("refused");
    expect(writesSent(g)).toEqual([]);
    for (const version of [2, 2])
      answer(g.world.http, detailOf(pull(1, version), { login: TEND }));
    g.world.http.respond(
      "PUT",
      REST + "/pulls/1/merge",
      ok({ merged: true, sha: head(1, 2) }),
    );
    expect(
      (await g.pressWord(g.home, "#1", "Squash and merge", null)).kind,
    ).toBe("done");
    expect(writesSent(g)).toEqual([
      {
        method: "PUT",
        url: REST + "/pulls/1/merge",
        body: { merge_method: "squash", sha: head(1, 2) },
      },
    ]);
    expect(await chipOf(g, "#1")).toEqual({ words: "merged", tone: "ok" });
  });
});
