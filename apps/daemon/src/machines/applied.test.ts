import { afterEach, describe, expect, test } from "bun:test";

import type { Json } from "../../../../packages/protocol/src/index";
import { memFiles } from "../../../../packages/world/src/fake";
import type { Files, MachineId } from "../../../../packages/world/src/index";
import type { Answer } from "../link/index";
import { appliedOn, cutOffWords, REMEMBERED, type Applied } from "./applied";

const devbox = "devbox" as MachineId;
const home = "local" as MachineId;
const UNDER = "/tend/applied";
const reported: string[] = [];
const report = (what: string, error: unknown): void => {
  reported.push(
    `${what}: ${error instanceof Error ? error.message : String(error)}`,
  );
};

afterEach(() => {
  expect(reported).toEqual([]);
  reported.length = 0;
});

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 30; tick += 1)
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
};

const CUT: Answer = { kind: "failed", why: cutOffWords(devbox) };

const replied = (value: Json): Answer => ({ kind: "answered", value });

type Counted = {
  readonly runs: string[];
  run(id: string, answer: Answer): () => Promise<Answer>;
};

const counted = (): Counted => {
  const runs: string[] = [];
  return {
    runs,
    run: (id, answer) => async () => {
      runs.push(id);
      return answer;
    },
  };
};

const openOn = (files: Files): Applied =>
  appliedOn({ files, under: UNDER, report, machine: devbox });

type Cutting = Files & { cutAfterBegan(): void };

const crashingAfterBegan = (files: Files): Cutting => {
  let cutting = false;
  return {
    ...files,
    writeAtomic: async (path, bytes) => {
      if (cutting && new TextDecoder().decode(bytes).includes(`"answered"`))
        throw new Error("the daemon died before it wrote the answer");
      return files.writeAtomic(path, bytes);
    },
    cutAfterBegan: () => {
      cutting = true;
    },
  };
};

describe("a kept call is run at most once, and a run cut before its answer was written is refused in words, never run again", () => {
  test("the sentence names the machine and says what the person can do", () => {
    expect(cutOffWords(devbox)).toBe(
      "it was cut off while it ran on devbox, so it may or may not have been applied, and Tend did not run it again: look on devbox before sending it again",
    );
  });

  test("a call answered is answered the same on the next ask and after a restart, without running again", async () => {
    const files = memFiles();
    const { runs, run } = counted();
    const first = await openOn(files).once(
      home,
      "c-1",
      run("c-1", replied("first")),
    );
    const again = await openOn(files).once(
      home,
      "c-1",
      run("c-1", replied("second")),
    );
    expect([first, again, runs]).toEqual([
      replied("first"),
      replied("first"),
      ["c-1"],
    ]);
  });

  test("a crash between the run and the write of its answer leaves the call begun, and after the restart it is refused with the sentence and not run", async () => {
    const files = memFiles();
    const cutting = crashingAfterBegan(files);
    const { runs, run } = counted();
    cutting.cutAfterBegan();
    await openOn(cutting).once(home, "c-1", run("c-1", replied("applied")));
    expect(reported.splice(0)).toEqual([
      "c-1 from local was applied, and this daemon could not keep that it was, so a restart would apply it again: the daemon died before it wrote the answer",
    ]);
    const restarted = await openOn(files).once(
      home,
      "c-1",
      run("c-1", replied("applied again")),
    );
    expect([restarted, runs]).toEqual([CUT, ["c-1"]]);
  });

  test("a run cut by its daemon stopping, which threw, is refused with the sentence when asked again, in this daemon and after the restart", async () => {
    const files = memFiles();
    const applied = openOn(files);
    const runs: string[] = [];
    const thrown = applied.once(home, "c-1", async () => {
      runs.push("c-1");
      throw new Error("the daemon is stopping");
    });
    await expect(thrown).rejects.toThrow("the daemon is stopping");
    const again = await applied.once(home, "c-1", async () => {
      runs.push("again");
      return replied("again");
    });
    const restarted = await openOn(files).once(home, "c-1", async () => {
      runs.push("restarted");
      return replied("restarted");
    });
    expect([again, restarted, runs]).toEqual([CUT, CUT, ["c-1"]]);
  });

  test("a run still going is joined by every later ask, and when it answers late each is given that answer and nothing ran twice", async () => {
    const applied = openOn(memFiles());
    const never = Promise.withResolvers<Answer>();
    const runs: string[] = [];
    const hanging = (): Promise<Answer> => {
      runs.push("c-1");
      return never.promise;
    };
    void applied.once(home, "c-1", hanging);
    await settle();
    const joined: Answer[] = [];
    void applied.once(home, "c-1", hanging).then((answer) => {
      joined.push(answer);
    });
    await settle();
    void applied.once(home, "c-1", hanging).then((answer) => {
      joined.push(answer);
    });
    await settle();
    expect([joined, runs]).toEqual([[], ["c-1"]]);
    never.resolve(replied("late"));
    await settle();
    expect([joined, runs]).toEqual([
      [replied("late"), replied("late")],
      ["c-1"],
    ]);
    expect(await applied.once(home, "c-1", hanging)).toEqual(replied("late"));
  });

  test("a call refused before it ran, for what it was sent, is not remembered, and the next ask runs it", async () => {
    const applied = openOn(memFiles());
    const { runs, run } = counted();
    const unread: Answer = {
      kind: "failed",
      why: "tendies.say was sent something it does not read",
    };
    const first = await applied.once(home, "c-1", run("c-1", unread));
    const next = await applied.once(home, "c-1", run("c-1", replied("ran")));
    expect([first, next, runs]).toEqual([
      unread,
      replied("ran"),
      ["c-1", "c-1"],
    ]);
  });

  test("a call whose start cannot be written is not run, and says why", async () => {
    const files = memFiles();
    const { runs, run } = counted();
    const unwritable: Files = {
      ...files,
      writeAtomic: async () => {
        throw new Error("the disk is full");
      },
    };
    const first = await openOn(unwritable).once(
      home,
      "c-1",
      run("c-1", replied("ran")),
    );
    expect(reported.splice(0)).toEqual([
      "c-1 from local was not run, since this daemon could not write down that it began it: the disk is full",
    ]);
    expect([first, runs]).toEqual([
      {
        kind: "failed",
        why: "devbox did not run it: it could not write down that it began it, so it could not be sure to run it only once; send it again",
      },
      [],
    ]);
  });

  test(`the ${REMEMBERED} remembered per sending machine count a begun call too, the oldest dropped first, and each sending machine keeps its own`, async () => {
    const files = memFiles();
    const cutting = crashingAfterBegan(files);
    const applied = openOn(cutting);
    const { runs, run } = counted();
    await applied.once(
      "laptop" as MachineId,
      "c-0",
      run("laptop c-0", replied("laptop")),
    );
    for (let n = 0; n < REMEMBERED; n += 1)
      await applied.once(home, `c-${n}`, run(`c-${n}`, replied(`c-${n}`)));
    cutting.cutAfterBegan();
    await applied.once(home, "c-last", run("c-last", replied("c-last")));
    reported.length = 0;
    const restarted = openOn(files);
    const begun = await restarted.once(
      home,
      "c-last",
      run("c-last again", replied("again")),
    );
    const kept = await restarted.once(
      home,
      "c-1",
      run("c-1 again", replied("again")),
    );
    const forgotten = await restarted.once(
      home,
      "c-0",
      run("c-0 again", replied("again")),
    );
    const other = await restarted.once(
      "laptop" as MachineId,
      "c-0",
      run("laptop again", replied("again")),
    );
    expect([begun, kept, forgotten, other]).toEqual([
      CUT,
      replied("c-1"),
      replied("again"),
      replied("laptop"),
    ]);
    expect(runs.filter((one) => one.includes("again"))).toEqual(["c-0 again"]);
    expect((await files.list(`${UNDER}/local`)).length).toBe(REMEMBERED);
  });

  test("a remembered file that does not read is reported and not remembered", async () => {
    const files = memFiles();
    await files.writeAtomic(
      `${UNDER}/local/0.json`,
      new TextEncoder().encode(JSON.stringify({ kind: "begun", id: "c-1" })),
    );
    const { runs, run } = counted();
    const answer = await openOn(files).once(
      home,
      "c-1",
      run("c-1", replied("ran")),
    );
    expect([answer, runs]).toEqual([replied("ran"), ["c-1"]]);
    expect(reported.splice(0).map((line) => line.split(":")[0])).toEqual([
      `what was applied, kept at ${UNDER}/local/0.json, does not read, so it is not remembered`,
    ]);
  });
});
