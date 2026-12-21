import { describe, expect, test } from "bun:test";

import { defineRole, defineToolkit, type Tend } from "tend";
import { garden } from "tend/testing";
import { FAKE_START, manualClock } from "../../world/src/fake";
import {
  CUT_WORDS,
  elsewhereWords,
  FETCH_CUT_MS,
  fetchedIn,
  FETCHED_KEPT_MS,
  fetchesOf,
  NO_REPOSITORY_TO_FETCH,
  NOT_CLONED_WORDS,
  QUEUE_WAIT_MS,
  QUEUED_WORDS,
  UNREACHED_WORDS,
  type Fetching,
} from "./fetched";
import { TOOL_DEADLINE_MS } from "./tend";

const SHED = "https://github.com/o/shed.git";
const FETCH = ["fetch", "--quiet", "--", SHED];

const KEEPER = defineRole({
  id: "keeper",
  tools: [],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
});

const output = (code: number, stderr: string) => ({
  exit: { kind: "code", code } as const,
  stdout: new Uint8Array(),
  stderr: new TextEncoder().encode(stderr),
});

const planted = (repository: string | null) => {
  const g = garden({ toolkits: [], roles: [KEEPER] });
  if (repository !== null) {
    g.choose("repository", repository);
    g.clone(repository);
  }
  const fern: Tend = g.wear("keeper");
  const fetches = () =>
    g.world.processes
      .ran()
      .filter((one) => one.program === "git" && one.args[0] === "fetch").length;
  return { g, fern, fetches };
};

describe("a garden's repository fetched at a caller's ask, in the daemon's own queue", () => {
  test("a garden with no repository is refused, and nothing is run", async () => {
    const { fern, fetches } = planted(null);
    expect(await fern.fetched()).toEqual({
      kind: "refused",
      why: NO_REPOSITORY_TO_FETCH,
    });
    expect(fetches()).toBe(0);
  });

  test("a repository chosen but not cloned on this machine is not fetched, says so, and nothing is run", async () => {
    const g = garden({ toolkits: [], roles: [KEEPER] });
    g.choose("repository", SHED);
    expect(await g.wear("keeper").fetched()).toEqual({
      kind: "not fetched",
      why: NOT_CLONED_WORDS,
      last: null,
    });
    expect(
      g.world.processes.ran().filter((one) => one.args[0] === "fetch"),
    ).toEqual([]);
  });

  test("a fetch that works answers fetched with the clock's time; one that fails answers not fetched in Tend's words, never git's, with the last good time", async () => {
    const { g, fern } = planted(SHED);
    g.world.processes.scriptArgs("git", FETCH, {
      kind: "ends",
      output: output(0, ""),
    });
    expect(await fern.fetched()).toEqual({ kind: "fetched", at: FAKE_START });
    await g.advance(FETCHED_KEPT_MS);
    g.world.processes.scriptArgs("git", FETCH, {
      kind: "ends",
      output: output(
        128,
        "fatal: unable to access 'https://x-access-token:s3cret@github.com/o/shed.git/'",
      ),
    });
    expect(await fern.fetched()).toEqual({
      kind: "not fetched",
      why: UNREACHED_WORDS,
      last: FAKE_START,
    });
  });

  test("a first fetch that fails says there was no good one before", async () => {
    const { g, fern } = planted(SHED);
    g.world.processes.scriptArgs("git", FETCH, {
      kind: "ends",
      output: output(128, "fatal: unable to access"),
    });
    expect(await fern.fetched()).toEqual({
      kind: "not fetched",
      why: UNREACHED_WORDS,
      last: null,
    });
  });

  test("an ask within a minute of the last fetch is answered from what is kept, with no new fetch, and a later one fetches again", async () => {
    const { g, fern, fetches } = planted(SHED);
    g.world.processes.scriptArgs("git", FETCH, {
      kind: "ends",
      output: output(0, ""),
    });
    await fern.fetched();
    await g.advance(FETCHED_KEPT_MS - 1);
    expect(await fern.fetched()).toEqual({ kind: "fetched", at: FAKE_START });
    expect(fetches()).toBe(1);
    await g.advance(1);
    expect(await fern.fetched()).toEqual({
      kind: "fetched",
      at: FAKE_START + FETCHED_KEPT_MS,
    });
    expect(fetches()).toBe(2);
  });

  test("a failed fetch is not tried again within a minute either", async () => {
    const { g, fern, fetches } = planted(SHED);
    g.world.processes.scriptArgs("git", FETCH, {
      kind: "ends",
      output: output(128, "fatal: unable to access"),
    });
    await fern.fetched();
    await g.advance(FETCHED_KEPT_MS - 1);
    expect(await fern.fetched()).toEqual({
      kind: "not fetched",
      why: UNREACHED_WORDS,
      last: null,
    });
    expect(fetches()).toBe(1);
  });

  test("two asks at once share one fetch", async () => {
    const { g, fern, fetches } = planted(SHED);
    g.world.processes.scriptArgs("git", FETCH, { kind: "runs" });
    const first = fern.fetched();
    const second = g.wear("keeper").fetched();
    g.world.processes.scriptArgs("git", FETCH, {
      kind: "ends",
      output: output(0, ""),
    });
    expect(await Promise.all([first, second])).toEqual([
      { kind: "fetched", at: FAKE_START },
      { kind: "fetched", at: FAKE_START },
    ]);
    expect(fetches()).toBe(1);
  });

  test("a fetch that hangs is cut by the clock and reads as not fetched, keeping the last good time", async () => {
    const { g, fern } = planted(SHED);
    g.world.processes.scriptArgs("git", FETCH, {
      kind: "ends",
      output: output(0, ""),
    });
    await fern.fetched();
    await g.advance(FETCHED_KEPT_MS);
    g.world.processes.scriptArgs("git", FETCH, { kind: "runs" });
    const hanging = fern.fetched();
    await g.advance(FETCH_CUT_MS);
    expect(await hanging).toEqual({
      kind: "not fetched",
      why: CUT_WORDS,
      last: FAKE_START,
    });
  });
});

describe("the keeper of fetches, on its own clock", () => {
  const queued = () => {
    const clock = manualClock(FAKE_START);
    const asked: {
      readonly start: () => void;
      readonly end: (fetching: Fetching) => void;
      readonly signal: AbortSignal;
    }[] = [];
    const fetches = fetchesOf(
      clock,
      (_remote: string, signal: AbortSignal, started: () => void) =>
        new Promise<Fetching>((resolve) => {
          asked.push({ start: started, end: resolve, signal });
        }),
    );
    return { clock, asked, fetches };
  };

  test("an ask still waiting behind other repository work answers in its own words, is stopped before it starts, and is not kept: the next ask tries again", async () => {
    const { clock, asked, fetches } = queued();
    const waiting = fetches.fetched(SHED);
    clock.advance(QUEUE_WAIT_MS);
    expect([await waiting, asked[0]!.signal.aborted]).toEqual([
      { kind: "not fetched", why: QUEUED_WORDS, last: null },
      true,
    ]);
    void fetches.fetched(SHED);
    expect(asked).toHaveLength(2);
  });

  test("the cut runs from when git starts, not from the ask", async () => {
    const { clock, asked, fetches } = queued();
    const asking = fetches.fetched(SHED);
    clock.advance(QUEUE_WAIT_MS - 1);
    asked[0]!.start();
    clock.advance(FETCH_CUT_MS - 1);
    asked[0]!.end({ kind: "fetched" });
    expect(await asking).toEqual({
      kind: "fetched",
      at: FAKE_START + QUEUE_WAIT_MS + FETCH_CUT_MS - 2,
    });
  });

  test("a clock stepped back makes what is kept stale, never fresh", async () => {
    const manual = manualClock(FAKE_START);
    const shift = { by: 0 };
    const clock = { ...manual, now: () => manual.now() + shift.by };
    const asked: (() => void)[] = [];
    const fetches = fetchesOf(
      clock,
      (_remote: string, _signal: AbortSignal, started: () => void) =>
        new Promise<Fetching>((resolve) => {
          asked.push(() => {
            started();
            resolve({ kind: "fetched" });
          });
        }),
    );
    const first = fetches.fetched(SHED);
    asked[0]!();
    await first;
    shift.by = -FETCHED_KEPT_MS;
    void fetches.fetched(SHED);
    expect(asked).toHaveLength(2);
  });

  test("a remote with no clone is answered in Tend's words, with no address", async () => {
    const { asked, fetches } = queued();
    const asking = fetches.fetched(SHED);
    asked[0]!.start();
    asked[0]!.end({ kind: "uncloned" });
    expect(await asking).toEqual({
      kind: "not fetched",
      why: NOT_CLONED_WORDS,
      last: null,
    });
  });
});

describe("which garden's repository is fetched, and where", () => {
  const fetches = {
    fetched: async () => ({ kind: "fetched", at: FAKE_START }) as const,
    noted: () => {},
  };

  test("no repository is refused; a garden on another machine is fetched there, named as Tend names that machine; one here is fetched", async () => {
    expect(
      await fetchedIn({ kind: "none" }, "orchard", "orchard", fetches),
    ).toEqual({ kind: "refused", why: NO_REPOSITORY_TO_FETCH });
    expect(
      await fetchedIn(
        { kind: "own", repository: SHED },
        "dev-moss",
        "orchard",
        fetches,
      ),
    ).toEqual({ kind: "elsewhere", why: elsewhereWords("dev-moss") });
    expect(elsewhereWords("dev-moss")).toBe(
      "this garden stands on dev-moss, so its repository is fetched there, not here",
    );
    expect(
      await fetchedIn(
        { kind: "above", repository: SHED },
        "orchard",
        "orchard",
        fetches,
      ),
    ).toEqual({ kind: "fetched", at: FAKE_START });
  });
});

describe("a call that has ended", () => {
  test("starts no fetch", async () => {
    const kept: Tend[] = [];
    const lingering = defineToolkit({
      id: "lingering",
      name: "Lingering",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        hold: {
          says: "Holds on past its call's end.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async (tend) => {
            kept.push(tend);
            return new Promise<never>(() => {});
          },
        },
      },
      listens: [],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
    });
    const g = garden({
      toolkits: [lingering],
      roles: [
        defineRole({
          id: "holder",
          tools: ["lingering.hold"],
          listens: [],
          skills: [],
          settings: [],
          secrets: [],
          board: "board.garden",
          helpers: [],
          carries: [],
          worksIn: { kind: "folder" },
          programTools: "all",
          palette: "role-1",
          offeredFirst: false,
        }),
      ],
    });
    g.choose("repository", SHED);
    g.clone(SHED);
    const asking = g.wear("holder").call("lingering.hold", {});
    await g.advance(TOOL_DEADLINE_MS);
    await asking;
    const late = await Promise.all(kept.map((tend) => tend.fetched()));
    expect([
      late,
      g.world.processes.ran().filter((one) => one.args[0] === "fetch").length,
    ]).toEqual([
      [{ kind: "refused", why: "the call this was handed to has ended" }],
      0,
    ]);
  });
});
