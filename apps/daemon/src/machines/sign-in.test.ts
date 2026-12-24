import { describe, expect, test } from "bun:test";

import { fakePipe } from "../../../../packages/pipe/src/fake";
import type { SignInCure } from "../../../../packages/pipe/src/index";
import {
  FAKE_START,
  fakeWorld,
  type PipedProgram,
} from "../../../../packages/world/src/fake";
import type { At } from "../../../../packages/protocol/src/decode";
import {
  parseMachineId,
  type MachineId,
} from "../../../../packages/world/src/index";
import {
  link,
  mintLinkCredential,
  type Link,
  type LinkState,
} from "../link/index";
import { SIGN_IN_DEADLINE_MS, signIns } from "../models/sign-in";
import { createDaemonRuntime } from "../scope/daemon-runtime";
import { machineSignIns } from "./sign-in";

const box = parseMachineId("box") as MachineId;
const other = parseMachineId("other") as MachineId;
const MERGED = 'exec "$0" "$@" 2>&1';
const PAGE = "https://sign-in.example.test/authorize?client=sky";
const SKY: SignInCure = {
  shown: "Sky",
  executable: "sky",
  signIn: { login: ["login", "--no-browser"], device: false, logsOff: [] },
  pages: ["sign-in.example.test"],
};

const printed = (program: PipedProgram, text: string): Promise<void> =>
  program.says.write(new TextEncoder().encode(text));

const firstSent = async (program: PipedProgram): Promise<string> => {
  const read = await program.sent.getReader().read();
  return read.done ? "" : new TextDecoder().decode(read.value);
};

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 300; tick += 1) await Promise.resolve();
};

const bench = async () => {
  const fake = fakeWorld(FAKE_START);
  fake.env.set("PATH", "/usr/bin:/bin");
  const pipe = fakePipe();
  pipe.refuse(box, { kind: "signed-out", cure: SKY });
  const life = new AbortController();
  const reported: string[] = [];
  const links = new Map<MachineId, Link>([
    [
      box,
      link(
        box,
        pipe,
        mintLinkCredential(fake.world),
        fake.world,
        (what) => void reported.push(what),
        life.signal,
      ),
    ],
  ]);
  await settle();
  let keys = 0;
  const signing = signIns({
    processes: fake.processes,
    clock: fake.clock,
    scope: createDaemonRuntime().scope("programs"),
    report: (what) => void reported.push(what),
    key: () => `k-${(keys += 1)}`,
    home: null,
  });
  const machines = machineSignIns({
    signing,
    link: (machine) => links.get(machine) ?? null,
    reaches: () => [...links.keys()],
    env: () => [["PATH", "/usr/bin:/bin"]],
  });
  return {
    fake,
    pipe,
    signing,
    machines,
    reported,
    near: links.get(box) as Link,
    stop: () => life.abort(),
  };
};

describe("a machine's sign-in", () => {
  test("runs the sign-in its fault names on this machine, offers its page and asks for the code, and once signed in the link redials at once", async () => {
    const { fake, pipe, machines, reported, near, stop } = await bench();
    fake.processes.scriptArgs(
      "/bin/sh",
      ["-c", MERGED, "sky", "login", "--no-browser"],
      { kind: "runs" },
    );
    const begun = machines.begin(box);
    const program = await fake.processes.piped();
    await printed(
      program,
      `Go to the following link in your browser:\n\n    ${PAGE}\n\nEnter the verification code:`,
    );
    const started = await begun;
    const finishing = machines.complete("k-1", "good-code");
    const sent = await firstSent(program);
    pipe.admit(box);
    const before = near.state().kind;
    fake.processes.end(program.group, { kind: "code", code: 0 });
    const finished = await finishing;
    await settle();
    expect([started, sent, finished]).toEqual([
      {
        kind: "answered",
        value: {
          key: "k-1",
          page: { kind: "anywhere", url: PAGE },
          code: { kind: "asked" },
        },
      },
      "good-code\n",
      { kind: "answered", value: { step: 2, status: { kind: "signedIn" } } },
    ]);
    expect(fake.processes.ran().at(-1)?.env).toEqual([
      ["PATH", "/usr/bin:/bin"],
    ]);
    expect([before, near.state().kind]).toEqual(["signed-out", "down"]);
    expect(reported).toEqual([]);
    stop();
  });

  test("a second press while that sign-in waits joins it: the same key and page, no second program, nothing stopped, and a place that opens later is told it", async () => {
    const { fake, machines, reported, stop } = await bench();
    const before = machines.underWay(box);
    fake.processes.scriptArgs(
      "/bin/sh",
      ["-c", MERGED, "sky", "login", "--no-browser"],
      { kind: "runs" },
    );
    const begun = machines.begin(box);
    const program = await fake.processes.piped();
    await printed(
      program,
      `Go to the following link in your browser:\n\n    ${PAGE}\n\nEnter the verification code:`,
    );
    const first = await begun;
    const second = await machines.begin(box);
    const status = machines.status("k-1");
    const shown = machines.underWay(box);
    fake.processes.end(program.group, { kind: "code", code: 1 });
    await settle();
    stop();
    const started = {
      key: "k-1",
      page: { kind: "anywhere", url: PAGE },
      code: { kind: "asked" },
    };
    expect([before, first, second, status, shown]).toEqual([
      null,
      { kind: "answered", value: started },
      { kind: "answered", value: started },
      { kind: "answered", value: { step: 0, status: { kind: "waiting" } } },
      { started, standing: { step: 0, status: { kind: "waiting" } } },
    ] as never);
    expect([fake.processes.ran().length, reported]).toEqual([1, []]);
  });

  test("a Tendy's sign-in of the same program, in a slot of its own, is neither shown nor joined: a press starts the machine's own, and the code and the redial go to it", async () => {
    const { fake, pipe, signing, machines, near, stop } = await bench();
    fake.processes.scriptArgs(
      "/bin/sh",
      ["-c", MERGED, "sky", "login", "--no-browser"],
      { kind: "runs" },
    );
    const told = `Go to the following link in your browser:\n\n    ${PAGE}\n\nEnter the verification code:`;
    const tendys = signing.begin({
      program: "sky",
      shown: "Sky",
      account: { kind: "own" },
      executable: "sky",
      signIn: SKY.signIn,
      env: [],
      slot: "tendy-fern sky",
      pages: { kind: "on", hosts: SKY.pages },
      signedIn: async () => {},
    });
    const theirs = await fake.processes.piped();
    await printed(theirs, told);
    await tendys;
    const shown = machines.underWay(box);
    const begun = machines.begin(box);
    const own = await fake.processes.piped();
    await printed(own, told);
    const started = await begun;
    const finishing = machines.complete("k-2", "good-code");
    const sent = await firstSent(own);
    pipe.admit(box);
    fake.processes.end(own.group, { kind: "code", code: 0 });
    await finishing;
    await settle();
    const live = fake.processes.live().length;
    stop();
    expect([
      shown,
      started.kind === "answered" ? started.value.key : started,
      sent,
      near.state().kind,
      live,
    ]).toEqual([null, "k-2", "good-code\n", "down", 1]);
  });

  test("the page offered is an https one on a host its cure allows: a notice's address and a plain http one printed first are passed over", async () => {
    const { fake, machines, stop } = await bench();
    fake.processes.scriptArgs(
      "/bin/sh",
      ["-c", MERGED, "sky", "login", "--no-browser"],
      { kind: "runs" },
    );
    const begun = machines.begin(box);
    const program = await fake.processes.piped();
    await printed(
      program,
      `A newer sky is out: https://sky.example.test/update\nOr read http://sign-in.example.test/authorize?client=sky\nGo to the following link in your browser:\n\n    ${PAGE}\n\nEnter the verification code:`,
    );
    const started = await begun;
    fake.processes.end(program.group, { kind: "code", code: 1 });
    await settle();
    stop();
    expect(started).toEqual({
      kind: "answered",
      value: {
        key: "k-1",
        page: { kind: "anywhere", url: PAGE },
        code: { kind: "asked" },
      },
    });
  });

  test("a sign-in that prints no page on a host its cure allows fails in words and offers none", async () => {
    const { fake, machines, stop } = await bench();
    fake.processes.scriptArgs(
      "/bin/sh",
      ["-c", MERGED, "sky", "login", "--no-browser"],
      { kind: "runs" },
    );
    const begun = machines.begin(box);
    const program = await fake.processes.piped();
    await printed(
      program,
      "Go to the following link in your browser:\n\n    https://elsewhere.example.test/authorize?client=sky\n\nEnter the verification code:\n",
    );
    await settle();
    fake.processes.end(program.group, { kind: "code", code: 1 });
    const started = await begun;
    stop();
    expect(started).toEqual({
      kind: "refused",
      why: "The sign-in stopped before it finished. It printed: Go to the following link in your browser: · https://elsewhere.example.test/authorize?client=sky · Enter the verification code:",
    });
  });

  test("a second press before the page is offered joins the press under way: one program, one key", async () => {
    const { fake, machines, stop } = await bench();
    fake.processes.scriptArgs(
      "/bin/sh",
      ["-c", MERGED, "sky", "login", "--no-browser"],
      { kind: "runs" },
    );
    const first = machines.begin(box);
    const program = await fake.processes.piped();
    const second = machines.begin(box);
    await printed(
      program,
      `Go to the following link in your browser:\n\n    ${PAGE}\n\nEnter the verification code:`,
    );
    const both = await Promise.all([first, second]);
    fake.processes.end(program.group, { kind: "code", code: 1 });
    await settle();
    stop();
    const started = {
      kind: "answered",
      value: {
        key: "k-1",
        page: { kind: "anywhere", url: PAGE },
        code: { kind: "asked" },
      },
    };
    expect([both, fake.processes.ran().length]).toEqual([
      [started, started],
      1,
    ] as never);
  });

  test("once signed in, every place reading the sign-in reads signed in, a press meanwhile answers that sign-in and starts none, and it stays under way as signed in until the redial answers", async () => {
    const fake = fakeWorld(FAKE_START);
    let state: LinkState = {
      kind: "signed-out",
      since: "2026-12-01T06:00:00.000Z" as At,
      why: "signed out",
      cause: "its sign-in has run out",
      cure: SKY,
    };
    let redials = 0;
    const near = { state: () => state, redial: () => void (redials += 1) };
    let keys = 0;
    const signing = signIns({
      processes: fake.processes,
      clock: fake.clock,
      scope: createDaemonRuntime().scope("programs"),
      report: () => undefined,
      key: () => `k-${(keys += 1)}`,
      home: null,
    });
    const machines = machineSignIns({
      signing,
      link: (machine) => (machine === box ? near : null),
      reaches: () => [box],
      env: () => [],
    });
    fake.processes.scriptArgs(
      "/bin/sh",
      ["-c", MERGED, "sky", "login", "--no-browser"],
      { kind: "runs" },
    );
    const begun = machines.begin(box);
    const program = await fake.processes.piped();
    await printed(
      program,
      `Go to the following link in your browser:\n\n    ${PAGE}\n\nEnter the verification code:`,
    );
    await begun;
    const finishing = machines.complete("k-1", "good-code");
    await firstSent(program);
    fake.processes.end(program.group, { kind: "code", code: 0 });
    await finishing;
    await settle();
    const read = [
      machines.status("k-1"),
      machines.status("k-1"),
      machines.underWay(box),
    ];
    const pressedMeanwhile = await machines.begin(box);
    state = { ...state, since: "2026-12-01T06:00:05.000Z" as At };
    const refusedAgain = machines.underWay(box);
    expect([pressedMeanwhile, fake.processes.ran().length]).toEqual([
      {
        kind: "answered",
        value: {
          key: "k-1",
          page: { kind: "anywhere", url: PAGE },
          code: { kind: "asked" },
        },
      },
      1,
    ]);
    expect([redials, ...read, refusedAgain]).toEqual([
      1,
      { kind: "answered", value: { step: 2, status: { kind: "signedIn" } } },
      { kind: "answered", value: { step: 2, status: { kind: "signedIn" } } },
      {
        started: {
          key: "k-1",
          page: { kind: "anywhere", url: PAGE },
          code: { kind: "asked" },
        },
        standing: { step: 2, status: { kind: "signedIn" } },
      },
      null,
    ]);
  });

  test("a refused code is said in one sentence that names no program, with what it printed as lines of their own", async () => {
    const { fake, machines, stop } = await bench();
    fake.processes.scriptArgs(
      "/bin/sh",
      ["-c", MERGED, "sky", "login", "--no-browser"],
      { kind: "runs" },
    );
    const begun = machines.begin(box);
    const program = await fake.processes.piped();
    await printed(
      program,
      `Go to the following link in your browser:\n\n    ${PAGE}\n\nEnter the verification code:`,
    );
    await begun;
    const finishing = machines.complete("k-1", "wrong-code");
    await firstSent(program);
    await printed(
      program,
      "Checking the code\nERROR: invalid_grant: Bad Request\n",
    );
    fake.processes.end(program.group, { kind: "code", code: 1 });
    const finished = await finishing;
    stop();
    expect(finished).toEqual({
      kind: "answered",
      value: {
        step: 2,
        status: {
          kind: "failed",
          why: "That code was not accepted.",
          said: ["Checking the code", "ERROR: invalid_grant: Bad Request"],
        },
      },
    });
  });

  test("a sign-in left past its deadline reads that it ran out of time and quotes nothing from the old page", async () => {
    const { fake, machines, stop } = await bench();
    fake.processes.scriptArgs(
      "/bin/sh",
      ["-c", MERGED, "sky", "login", "--no-browser"],
      { kind: "runs" },
    );
    const begun = machines.begin(box);
    const program = await fake.processes.piped();
    await printed(
      program,
      `Go to the following link in your browser:\n\n    ${PAGE}\n\nEnter the verification code:`,
    );
    await begun;
    fake.clock.advance(SIGN_IN_DEADLINE_MS);
    await settle();
    fake.processes.end(program.group, { kind: "signal", signal: 15 });
    await settle();
    const status = machines.status("k-1");
    stop();
    expect(status).toEqual({
      kind: "answered",
      value: {
        step: 1,
        status: {
          kind: "failed",
          why: "The sign-in ran out of time. Press Start over for a new page.",
          said: [],
        },
      },
    });
  });

  test("a machine this one has no link to, one not signed out, or a name that is no machine's, offers no sign-in, in words that never repeat the name sent", async () => {
    const { pipe, machines, near, stop } = await bench();
    const unknown = await machines.begin("../<b>not one</b>");
    const unknownOpen = machines.underWay("../<b>not one</b>");
    const unlinked = await machines.begin(other);
    pipe.admit(box);
    near.redial();
    await settle();
    const reached = await machines.begin(box);
    stop();
    expect([unknown, unknownOpen]).toEqual([
      { kind: "refused", why: "That is not a machine Tend knows." },
      null,
    ]);
    expect([unlinked, reached]).toEqual([
      { kind: "refused", why: "This machine has no link to other." },
      {
        kind: "refused",
        why: "box is not signed out, so there is nothing to sign in to.",
      },
    ]);
  });
});
