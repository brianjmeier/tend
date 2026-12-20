import { describe, expect, test } from "bun:test";

import { manualClock, FAKE_START } from "../../world/src/fake";
import {
  parseMachineId,
  succeeded,
  type Clock,
  type MachineId,
  type Output,
} from "../../world/src/index";
import {
  handClauses,
  handContract,
  type HandSubject,
  OWNER_ONLY,
  patterned,
  pipeClauses,
  pipeContract,
  SCRIPT,
  shellClauses,
  shellContract,
  WAIT_MS,
  type PipeSubject,
  type ShellSubject,
} from "./contract";
import { fakePipe, type FakePipe } from "./fake";
import { CLOUD_SIGN_IN } from "./ssh";
import type { Channel, FarEnd, Lane, Pipe } from "./index";

const devbox = parseMachineId("devbox") as MachineId;
const encoded = (words: string): Uint8Array => new TextEncoder().encode(words);
const decoded = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

const sh = (script: Uint8Array): Output =>
  decoded(script) === SCRIPT
    ? {
        exit: { kind: "code", code: 3 },
        stdout: encoded("tend-contract out\n"),
        stderr: encoded("tend-contract err\n"),
      }
    : {
        exit: { kind: "code", code: 127 },
        stdout: new Uint8Array(),
        stderr: encoded("sh: not the script the suite runs\n"),
      };

const shelled = (): FakePipe => {
  const pipe = fakePipe();
  pipe.shell(devbox, sh);
  return pipe;
};

const echoing = (): FakePipe => {
  const pipe = fakePipe();
  pipe.echo(devbox);
  return pipe;
};

const pipeSubject = (wrap: (pipe: FakePipe, clock: Clock) => Pipe) => {
  const clock = manualClock(FAKE_START);
  const subject: PipeSubject = {
    pipe: wrap(echoing(), clock),
    echo: devbox,
    clock,
    pass: async (ms) => {
      clock.advance(ms);
    },
  };
  return { clock, subject };
};

pipeContract("fake", async () => pipeSubject((pipe) => pipe).subject);
shellContract("fake", async () => ({
  pipe: shelled(),
  sh: devbox,
  clock: manualClock(FAKE_START),
}));

const cutbox = parseMachineId("cutbox") as MachineId;

const handing = () => {
  const pipe = shelled();
  pipe.shell(cutbox, sh);
  pipe.breakHands(cutbox);
  const landed = (): ReadonlyMap<string, Uint8Array> =>
    new Map([...pipe.landed(devbox), ...pipe.landed(cutbox)]);
  return {
    pipe,
    machine: devbox,
    cut: cutbox,
    folder: "/home/someone/tend-hand",
    clock: manualClock(FAKE_START),
    read: async (path: string) => {
      const bytes = landed().get(path);
      return bytes === undefined ? null : { bytes, mode: OWNER_ONLY };
    },
    list: async (folder: string) =>
      [...landed().keys()]
        .filter((path) => path.startsWith(`${folder}/`))
        .map((path) => path.slice(folder.length + 1).split("/")[0]!),
  };
};

handContract("fake", async () => handing());

const opened = async (pipe: Pipe, lane: Lane): Promise<Channel> => {
  const answer = await pipe.open(devbox, lane, null);
  if (answer.kind !== "opened")
    throw new Error(
      `the ${lane} channel did not open: ${JSON.stringify(answer)}`,
    );
  return answer.channel;
};

const settles = async <T>(
  promise: Promise<T>,
): Promise<
  { readonly settled: true; readonly value: T } | { readonly settled: false }
> => {
  let found:
    | { readonly settled: true; readonly value: T }
    | { readonly settled: false } = { settled: false };
  void promise.then((value) => {
    found = { settled: true, value };
  });
  for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
  return found;
};

const ended = async (
  reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<boolean> => {
  const read = await settles(reader.read());
  return read.settled && read.value.done;
};

const nextText = async (
  reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<string | null> => {
  const read = await reader.read();
  return read.done ? null : decoded(read.value);
};

const served = async (
  pipe: FakePipe,
  lane: Lane,
): Promise<{ readonly near: Channel; readonly far: Channel }> => {
  const ends = pipe.serve(devbox).getReader();
  const near = await opened(pipe, lane);
  const far = await ends.read();
  if (far.done) throw new Error("nothing was served");
  expect(far.value.lane).toBe(lane);
  return { near, far: far.value.channel };
};

const failure = async (check: Promise<void>): Promise<string> => {
  try {
    await check;
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("the contract passed a pipe that breaks it");
};

const CONTROL =
  Object.values(pipeClauses)[0] ??
  ((): never => {
    throw new Error("no clauses");
  })();
const SHELL =
  Object.values(shellClauses)[0] ??
  ((): never => {
    throw new Error("no clauses");
  })();

const shellBrokenBy = (pipe: Pipe): Promise<string> => {
  const subject: ShellSubject = {
    pipe,
    sh: devbox,
    clock: manualClock(FAKE_START),
  };
  return failure(SHELL(subject));
};

const PATIENCE_MS = 5_000;

const impatient = (pipe: FakePipe, clock: Clock): Pipe => ({
  open: async (machine, lane, signal) => {
    const answer = await pipe.open(machine, lane, signal);
    if (answer.kind !== "opened") return answer;
    const inner = answer.channel.incoming.getReader();
    let deadline = clock.now() + PATIENCE_MS;
    const incoming = new ReadableStream<Uint8Array>(
      {
        pull: async (controller) => {
          if (clock.now() >= deadline) {
            controller.close();
            return;
          }
          const read = await inner.read();
          if (read.done) {
            controller.close();
            return;
          }
          deadline = clock.now() + PATIENCE_MS;
          controller.enqueue(read.value);
        },
      },
      { highWaterMark: 0 },
    );
    return {
      kind: "opened",
      channel: { incoming, outgoing: answer.channel.outgoing },
    };
  },
  run: (machine, script, signal) => pipe.run(machine, script, signal),
  hand: (machine, bytes, path, signal) =>
    pipe.hand(machine, bytes, path, signal),
});

const lingering = (pipe: FakePipe): Pipe => ({
  open: async (machine, lane, signal) => {
    const answer = await pipe.open(machine, lane, signal);
    if (answer.kind !== "opened") return answer;
    const inner = answer.channel.incoming.getReader();
    const incoming = new ReadableStream<Uint8Array>(
      {
        pull: async (controller) => {
          const read = await inner.read();
          if (read.done) return new Promise<void>(() => {});
          controller.enqueue(read.value);
        },
      },
      { highWaterMark: 0 },
    );
    return {
      kind: "opened",
      channel: { incoming, outgoing: answer.channel.outgoing },
    };
  },
  run: (machine, script, signal) => pipe.run(machine, script, signal),
  hand: (machine, bytes, path, signal) =>
    pipe.hand(machine, bytes, path, signal),
});

const faulting = (pipe: FakePipe): Pipe => ({
  open: (machine, lane, signal) => pipe.open(machine, lane, signal),
  run: async (machine, script, signal) => {
    const ran = await pipe.run(machine, script, signal);
    if (ran.kind === "ran" && !succeeded(ran.output))
      return { kind: "unreachable" };
    return ran;
  },
  hand: (machine, bytes, path, signal) =>
    pipe.hand(machine, bytes, path, signal),
});

const merging = (pipe: FakePipe): Pipe => ({
  open: (machine, lane, signal) => pipe.open(machine, lane, signal),
  run: async (machine, script, signal) => {
    const ran = await pipe.run(machine, script, signal);
    if (ran.kind !== "ran") return ran;
    const both = new Uint8Array([...ran.output.stdout, ...ran.output.stderr]);
    return {
      kind: "ran",
      output: { exit: ran.output.exit, stdout: both, stderr: new Uint8Array() },
    };
  },
  hand: (machine, bytes, path, signal) =>
    pipe.hand(machine, bytes, path, signal),
});

describe("the pipe contract fails a pipe that", () => {
  test("answers a script that fails as a fault", async () => {
    expect(await shellBrokenBy(faulting(shelled()))).toContain(
      `failed as {"kind":"unreachable"}`,
    );
  });

  test("hands back both streams of a script as one", async () => {
    expect(await shellBrokenBy(merging(shelled()))).toContain(
      "did not come back as its shell ran it",
    );
  });

  test("retires a channel for going quiet", async () => {
    const { subject } = pipeSubject(impatient);
    expect(await failure(CONTROL(subject))).toContain(
      "the control channel ended",
    );
  });

  test("goes on hearing after the other end lets go", async () => {
    const { clock, subject } = pipeSubject(lingering);
    let finished = false;
    const failed = failure(CONTROL(subject)).finally(() => {
      finished = true;
    });
    for (let tick = 0; tick < 1_000 && !finished; tick += 1) {
      await Promise.resolve();
      clock.advance(WAIT_MS);
    }
    expect(await failed).toContain("the control channel did not end");
  });
});

describe("the fake pipe", () => {
  test("runs nothing on a machine with no shell, refuses a signed-out one, and answers with no far end serving it", async () => {
    const pipe = fakePipe();
    const script = encoded("true\n");
    const run = () => pipe.run(devbox, script, null);

    expect(await run()).toEqual({ kind: "unreachable" });
    pipe.shell(devbox, sh);
    pipe.refuse(devbox, { kind: "signed-out", cure: CLOUD_SIGN_IN });
    expect(await run()).toEqual({ kind: "signed-out", cure: CLOUD_SIGN_IN });
    pipe.admit(devbox);
    expect(await run()).toEqual({ kind: "ran", output: sh(script) });
  });

  test("a far end that lets go ends the near end's incoming once it has what was sent", async () => {
    const { near, far } = await served(fakePipe(), "control");
    const reader = near.incoming.getReader();

    await far.outgoing.send(encoded("answer"));
    await far.outgoing.close();

    expect(await nextText(reader)).toBe("answer");
    expect(await ended(reader)).toBe(true);
  });

  test("an end that stops sending ends what the other end hears, and still hears the other end", async () => {
    const { near, far } = await served(fakePipe(), "streams");

    await near.outgoing.close();
    await far.outgoing.send(encoded("frame"));

    expect(await ended(far.incoming.getReader())).toBe(true);
    expect(await nextText(near.incoming.getReader())).toBe("frame");
  });

  test("an end that lets go on a stalled machine ends the other only after what was held", async () => {
    const pipe = fakePipe();
    const { near, far } = await served(pipe, "control");
    const reader = near.incoming.getReader();
    pipe.stall(devbox);

    await far.outgoing.send(encoded("held"));
    await far.outgoing.close();
    const whileStalled = reader.read();
    expect((await settles(whileStalled)).settled).toBe(false);
    pipe.flow(devbox);

    const first = await whileStalled;
    expect(first.done ? null : decoded(first.value)).toBe("held");
    expect(await ended(reader)).toBe(true);
  });

  test("a stalled channel is slow, not dead, and delivers what it held once it flows", async () => {
    const pipe = fakePipe();
    const { near, far } = await served(pipe, "control");
    const farReader = far.incoming.getReader();
    pipe.stall(devbox);

    expect(await near.outgoing.send(encoded("request"))).toEqual({
      kind: "sent",
    });
    const waiting = farReader.read();
    expect((await settles(waiting)).settled).toBe(false);
    pipe.flow(devbox);

    const request = await waiting;
    expect(request.done ? null : decoded(request.value)).toBe("request");
    await far.outgoing.send(encoded("answer"));
    expect(await nextText(near.incoming.getReader())).toBe("answer");
  });

  test("a cut drops every channel to the machine, and a redial gets a fresh one", async () => {
    const pipe = fakePipe();
    const ends = pipe.serve(devbox).getReader();
    const control = await opened(pipe, "control");
    const bulk = await opened(pipe, "bulk");

    pipe.cut(devbox);

    expect(await nextText(control.incoming.getReader())).toBeNull();
    expect(await bulk.outgoing.send(encoded("upload"))).toEqual({
      kind: "unreachable",
    });
    const redialled = await opened(pipe, "control");
    const handed: FarEnd[] = [];
    for (let taken = 0; taken < 3; taken += 1) {
      const end = await ends.read();
      if (!end.done) handed.push(end.value);
    }
    const fresh = handed[2];
    if (fresh === undefined) throw new Error("the redial was not served");
    await redialled.outgoing.send(encoded("hello again"));
    expect(await nextText(fresh.channel.incoming.getReader())).toBe(
      "hello again",
    );
  });

  test("an open to a machine no one serves is unreachable, and a refused one says why", async () => {
    const pipe = fakePipe();

    expect(await pipe.open(devbox, "control", null)).toEqual({
      kind: "unreachable",
    });
    pipe.serve(devbox);
    pipe.refuse(devbox, { kind: "signed-out", cure: CLOUD_SIGN_IN });
    expect(await pipe.open(devbox, "control", null)).toEqual({
      kind: "signed-out",
      cure: CLOUD_SIGN_IN,
    });
    pipe.admit(devbox);
    expect((await pipe.open(devbox, "control", null)).kind).toBe("opened");
  });

  test("a machine that stopped serving is unreachable, and no lane opens", async () => {
    const pipe = fakePipe();
    await pipe.serve(devbox).cancel();

    expect(await pipe.open(devbox, "streams", null)).toEqual({
      kind: "unreachable",
    });
    expect(pipe.opened(devbox)).toEqual([]);
  });

  test("keeps every lane opened, in order", async () => {
    const pipe = echoing();

    for (const lane of ["bulk", "control", "bulk"] as const)
      await opened(pipe, lane);

    expect(pipe.opened(devbox)).toEqual(["bulk", "control", "bulk"]);
  });

  test("a send after its end let go is unreachable, and letting go twice is letting go once", async () => {
    const { near, far } = await served(fakePipe(), "control");

    await near.outgoing.close();
    await near.outgoing.close();

    expect(await near.outgoing.send(encoded("late"))).toEqual({
      kind: "unreachable",
    });
    expect(await ended(far.incoming.getReader())).toBe(true);
  });

  test("rejects an open or a run whose caller already gave up, with its reason", async () => {
    const pipe = shelled();
    pipe.echo(devbox);
    const gone = new AbortController();
    gone.abort("no longer wanted");

    await expect(pipe.open(devbox, "control", gone.signal)).rejects.toBe(
      "no longer wanted",
    );
    await expect(pipe.run(devbox, encoded("true\n"), gone.signal)).rejects.toBe(
      "no longer wanted",
    );
  });
});

const clause = (named: string): ((subject: HandSubject) => Promise<void>) => {
  const found = Object.entries(handClauses).find(([title]) =>
    title.startsWith(named),
  );
  if (found === undefined)
    throw new Error(`no hand-over clause starts ${named}`);
  return found[1];
};

describe("the hand-over contract fails a pipe that", () => {
  test("keeps the part of a cut hand-over", async () => {
    const subject = handing();
    const keeping: Pipe = {
      ...subject.pipe,
      hand: async (machine, bytes, path, signal) => {
        if (machine !== cutbox)
          return subject.pipe.hand(machine, bytes, path, signal);
        await subject.pipe.hand(devbox, bytes.slice(0, 10), path, signal);
        return { kind: "unreachable" };
      },
    };
    expect(
      await failure(clause("a hand-over cut")({ ...subject, pipe: keeping })),
    ).toContain("a cut hand-over left a file at");
  });

  test("lands a file others may read", async () => {
    const subject = handing();
    const shared = {
      ...subject,
      read: async (path: string) => {
        const landed = await subject.read(path);
        return landed === null ? null : { ...landed, mode: 0o644 };
      },
    };
    expect(
      await failure(clause("a file handed lands whole")(shared)),
    ).toContain("where only its owner may use it");
  });

  test("lands only part of the file", async () => {
    const subject = handing();
    const short: Pipe = {
      ...subject.pipe,
      hand: (machine, bytes, path, signal) =>
        subject.pipe.hand(machine, bytes.slice(1), path, signal),
    };
    expect(
      await failure(
        clause("a file handed lands whole")({ ...subject, pipe: short }),
      ),
    ).toContain("that are not the 300000 handed");
  });
});

describe("the fake pipe's hand-over", () => {
  test("hands nothing to a machine with no shell or one that refuses, and rejects a hand-over whose caller gave up", async () => {
    const pipe = fakePipe();
    const unshelled = await pipe.hand(devbox, patterned(4, 1), "/x/one", null);
    pipe.shell(devbox, sh);
    pipe.refuse(devbox, { kind: "signed-out", cure: CLOUD_SIGN_IN });
    const signedOut = await pipe.hand(devbox, patterned(4, 1), "/x/one", null);
    const stop = new AbortController();
    stop.abort("no longer wanted");
    expect([unshelled, signedOut]).toEqual([
      { kind: "unreachable" },
      { kind: "signed-out", cure: CLOUD_SIGN_IN },
    ]);
    await expect(
      pipe.hand(devbox, patterned(4, 1), "/x/one", stop.signal),
    ).rejects.toBe("no longer wanted");
    expect(pipe.landed(devbox).size).toBe(0);
  });
});
