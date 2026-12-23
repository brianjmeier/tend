import { afterEach, describe, expect, test } from "bun:test";

import {
  TendyId,
  type LiveLine,
  type TranscriptPage,
} from "../../../../packages/protocol/src/index";
import { fakePipe } from "../../../../packages/pipe/src/fake";
import {
  FAKE_START,
  manualClock,
  seededRandom,
  seqIds,
} from "../../../../packages/world/src/fake";
import type { MachineId } from "../../../../packages/world/src/index";
import {
  LISTS_NOTHING,
  link,
  mintLinkCredential,
  serveLink,
  type Link,
  type LinkState,
} from "../link/index";
import { liveHub } from "../turns/live";
import { farLive, liveFollow } from "./live";
import { FAR_LIVE } from "./said-rows";

const devbox = "devbox" as MachineId;
const home = "local" as MachineId;
const FAR = TendyId.spelled("t-far");
const HERE = TendyId.spelled("t-here");
const PAGE: TranscriptPage = { rows: [], older: null, newer: null };
const reported: string[] = [];
const report = (what: string, error: unknown): void => {
  reported.push(`${what}: ${String(error)}`);
};

afterEach(() => {
  expect(reported).toEqual([]);
  reported.length = 0;
});

const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

const bench = () => {
  const clock = manualClock(FAKE_START);
  const credential = mintLinkCredential({ random: seededRandom(7n) });
  const pipe = fakePipe();
  const life = new AbortController();
  const farHub = liveHub(seqIds());
  const served = farLive((tendy) =>
    tendy === FAR
      ? (since, signal) => farHub.next(tendy, since, async () => PAGE, signal)
      : null,
  );
  const serving = new AbortController();
  void serveLink(
    pipe.serve(devbox),
    home,
    credential,
    {
      call: async (_id, by, procedure, input, signal) =>
        procedure === FAR_LIVE
          ? served(by, input, signal, home)
          : { kind: "failed", why: `${procedure} is not served` },
      frames: async function* () {},
      listedAt: () => LISTS_NOTHING,
    },
    { clock },
    report,
    AbortSignal.any([life.signal, serving.signal]),
  );
  const near = link(devbox, pipe, credential, { clock }, report, life.signal);
  const homeHub = liveHub(seqIds());
  const follow = liveFollow({
    local: (tendy) =>
      tendy === HERE
        ? (since, signal) =>
            homeHub.next(tendy, since, async () => PAGE, signal)
        : null,
    host: (tendy) =>
      tendy === FAR ? { kind: "away", machine: devbox } : { kind: "here" },
    link: (machine) => (machine === devbox ? near : null),
    copied: async () => null,
    ids: seqIds(),
  });
  return { farHub, homeHub, follow, life, serving };
};

const collected = (
  lines: AsyncIterable<LiveLine>,
): { readonly seen: LiveLine[]; readonly ended: Promise<void> } => {
  const seen: LiveLine[] = [];
  const ended = (async () => {
    for await (const line of lines) seen.push(line);
  })();
  return { seen, ended };
};

describe("a linked machine's Tendy's line, relayed by Home", () => {
  test("Home relays the far machine's line as it is: where things stand, then each change numbered", async () => {
    const b = bench();
    b.farHub.told(FAR, [
      { kind: "opened", open: { kind: "message", item: "m", words: "" } },
    ]);
    const stop = new AbortController();
    const asked = b.follow({ tendy: FAR, since: null }, stop.signal);
    if (asked.kind !== "follows") throw new Error(asked.why);
    const { seen } = collected(asked.lines);
    await settle();
    b.farHub.told(FAR, [
      { kind: "grew", item: "m", grown: { kind: "words", text: "jam" } },
    ]);
    await settle();
    b.farHub.told(FAR, [{ kind: "closed", item: "m" }]);
    await settle();
    stop.abort();
    b.life.abort();
    expect(seen).toEqual([
      {
        kind: "stand",
        epoch: "id-1",
        n: 1,
        page: PAGE,
        open: [{ kind: "message", item: "m", words: "" }],
        queued: [],
      },
      {
        kind: "change",
        n: 2,
        change: {
          kind: "grew",
          item: "m",
          grown: { kind: "words", text: "jam" },
        },
      },
      { kind: "change", n: 3, change: { kind: "closed", item: "m" } },
    ]);
  });

  test("a Tendy kept here is followed from this daemon's own line", async () => {
    const b = bench();
    const stop = new AbortController();
    const asked = b.follow({ tendy: HERE, since: null }, stop.signal);
    if (asked.kind !== "follows") throw new Error(asked.why);
    const { seen } = collected(asked.lines);
    await settle();
    stop.abort();
    b.life.abort();
    expect(seen.map((line) => line.kind)).toEqual(["stand"]);
  });

  test("when the link can no longer carry it the relayed line ends, so the page redials", async () => {
    const b = bench();
    const stop = new AbortController();
    const asked = b.follow({ tendy: FAR, since: null }, stop.signal);
    if (asked.kind !== "follows") throw new Error(asked.why);
    const { seen, ended } = collected(asked.lines);
    await settle();
    b.life.abort();
    await ended;
    expect(seen.map((line) => line.kind)).toEqual(["stand"]);
  });

  test("a Tendy on a machine Tend does not link is refused, saying where it runs", () => {
    const b = bench();
    const follow = liveFollow({
      local: () => null,
      host: () => ({ kind: "away", machine: "laptop" as MachineId }),
      link: () => null,
      copied: async () => null,
      ids: seqIds(),
    });
    expect(
      follow({ tendy: FAR, since: null }, new AbortController().signal),
    ).toEqual({
      kind: "refused",
      error: "machine",
      why: "Tend links no machine laptop, where t-far runs",
    });
    b.life.abort();
  });
});

describe("Home's line while the machine it runs on is cut off", () => {
  const cutLink = () => {
    let now: LinkState = {
      kind: "down",
      since: FAKE_START as never,
      why: "no route",
      cause: "no route",
      retryAt: FAKE_START as never,
    };
    const heard: ((state: LinkState) => void)[] = [];
    const asked: string[] = [];
    const cut: Link = {
      state: () => now,
      watch: (hear, signal) => {
        heard.push(hear);
        signal.addEventListener("abort", () =>
          heard.splice(heard.indexOf(hear), 1),
        );
      },
      away: () => {},
      redial: () => {},
      request: async (_id, _by, procedure) => {
        asked.push(procedure);
        return {
          kind: "fault",
          fault: { reason: { kind: "unreachable" } } as never,
        };
      },
      frames: async function* () {},
    };
    const connect = (): void => {
      now = { kind: "connected", since: FAKE_START as never };
      for (const hear of [...heard]) hear(now);
    };
    return { cut, connect, asked, heard };
  };
  const COPY_PAGE: TranscriptPage = { rows: [], older: null, newer: null };

  test("with a copy kept here, the line stands on the copy without asking the machine, and ends once the link is connected again so the page dials the machine itself", async () => {
    const { cut, connect, asked, heard } = cutLink();
    const follow = liveFollow({
      local: () => null,
      host: () => ({ kind: "away", machine: devbox }),
      link: () => cut,
      copied: async (tendy) =>
        tendy === FAR ? { epoch: "copy-r1", page: COPY_PAGE } : null,
      ids: seqIds(),
    });
    const asking = follow(
      { tendy: FAR, since: null },
      new AbortController().signal,
    );
    if (asking.kind !== "follows") throw new Error(asking.why);
    const { seen, ended } = collected(asking.lines);
    await settle();
    const open = heard.length;
    connect();
    await ended;
    expect([seen, open, asked]).toEqual([
      [
        {
          kind: "stand",
          epoch: "copy-r1",
          n: 0,
          page: COPY_PAGE,
          open: [],
          queued: [],
        },
      ],
      1,
      [],
    ]);
  });

  test("while the link is only dialing, the line asks the machine and never stands on the copy", async () => {
    const { cut, asked } = cutLink();
    const dialing: Link = {
      ...cut,
      state: () => ({ kind: "dialing", since: FAKE_START as never }),
    };
    const follow = liveFollow({
      local: () => null,
      host: () => ({ kind: "away", machine: devbox }),
      link: () => dialing,
      copied: async () => ({ epoch: "copy-r1", page: COPY_PAGE }),
      ids: seqIds(),
    });
    const asking = follow(
      { tendy: FAR, since: null },
      new AbortController().signal,
    );
    if (asking.kind !== "follows") throw new Error(asking.why);
    const { seen, ended } = collected(asking.lines);
    await ended;
    expect([seen, asked]).toEqual([[], [FAR_LIVE]]);
  });

  test("leaving the page while it stands on the copy ends the line and stops watching the link", async () => {
    const { cut, heard } = cutLink();
    const follow = liveFollow({
      local: () => null,
      host: () => ({ kind: "away", machine: devbox }),
      link: () => cut,
      copied: async () => ({ epoch: "copy-r1", page: COPY_PAGE }),
      ids: seqIds(),
    });
    const leaving = new AbortController();
    const asking = follow({ tendy: FAR, since: null }, leaving.signal);
    if (asking.kind !== "follows") throw new Error(asking.why);
    const { ended } = collected(asking.lines);
    await settle();
    const watching = heard.length;
    leaving.abort();
    await ended;
    expect([watching, heard.length]).toEqual([1, 0]);
  });

  test("a link that connects while the copy is being read ends the line at once", async () => {
    const { cut, connect } = cutLink();
    const follow = liveFollow({
      local: () => null,
      host: () => ({ kind: "away", machine: devbox }),
      link: () => cut,
      copied: async () => {
        connect();
        return { epoch: "copy-r1", page: COPY_PAGE };
      },
      ids: seqIds(),
    });
    const asking = follow(
      { tendy: FAR, since: null },
      new AbortController().signal,
    );
    if (asking.kind !== "follows") throw new Error(asking.why);
    const { seen, ended } = collected(asking.lines);
    await ended;
    expect(seen.map((line) => line.kind)).toEqual(["stand"]);
  });

  test("with no copy kept here, the line asks the machine and ends at once, as any cut-off line does", async () => {
    const { cut, asked } = cutLink();
    const follow = liveFollow({
      local: () => null,
      host: () => ({ kind: "away", machine: devbox }),
      link: () => cut,
      copied: async () => null,
      ids: seqIds(),
    });
    const asking = follow(
      { tendy: FAR, since: null },
      new AbortController().signal,
    );
    if (asking.kind !== "follows") throw new Error(asking.why);
    const { seen, ended } = collected(asking.lines);
    await ended;
    expect([seen, asked]).toEqual([[], [FAR_LIVE]]);
  });
});
