import { describe, expect, test } from "bun:test";

import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
  type PipedProgram,
} from "../../world/src/fake";
import {
  KILLED,
  type Exit,
  type MachineId,
  type Output,
} from "../../world/src/index";
import type { Channel, Lane, LinkFault } from "./index";
import {
  CLOUD_SIGN_IN,
  CONNECT_MS,
  READY,
  faultOf,
  hostRefusal,
  sshPipe,
} from "./ssh";
import { HAND_SILENT_MS } from "./index";

const encoded = (words: string): Uint8Array => new TextEncoder().encode(words);
const decoded = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

const devbox = "devbox" as MachineId;
const HOST = "tend-devbox";
const OPTIONS = [
  "-T",
  "-o",
  "BatchMode=yes",
  "-o",
  "ControlMaster=no",
  "-o",
  "ControlPath=none",
  "-o",
  "ServerAliveInterval=5",
  "-o",
  "ServerAliveCountMax=4",
  "-o",
  "ConnectTimeout=30",
];
const SIGNED_OUT =
  "ERROR: (gcloud.compute.start-iap-tunnel) There was a problem refreshing your current auth tokens: Reauthentication failed.\n";

type Bench = {
  readonly fake: FakeWorld;
  readonly pipe: ReturnType<typeof sshPipe>;
};

const bench = (
  hosts: Readonly<Record<string, string>>,
  remote: readonly string[],
): Bench => {
  const fake = fakeWorld(FAKE_START);
  fake.env.set("HOME", "/home/someone");
  fake.env.set("PATH", "/usr/bin:/bin");
  const pipe = sshPipe(fake.world, {
    ssh: "/usr/bin/ssh",
    host: (machine: MachineId) => hosts[machine] ?? null,
    remote,
  });
  return { fake, pipe };
};

const reaching = (): Bench => {
  const made = bench({ devbox: HOST }, [
    "tend-far",
    "lane",
    "--socket",
    "/run/tend/far.sock",
  ]);
  made.fake.processes.script("/usr/bin/ssh", { kind: "runs" });
  return made;
};

const settles = async <T>(
  promise: Promise<T>,
): Promise<{ readonly settled: boolean }> => {
  let settled = false;
  void promise.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  return { settled };
};

const ends = async (
  program: PipedProgram,
  { fake }: Bench,
  said: string,
  exit: Exit,
): Promise<void> => {
  await program.errors.write(encoded(said));
  await program.says.close();
  fake.processes.end(program.group, exit);
};

const openedOn = async (
  made: Bench,
  lane: Lane,
  signal: AbortSignal | null,
): Promise<{ readonly channel: Channel; readonly program: PipedProgram }> => {
  const opening = made.pipe.open(devbox, lane, signal);
  const program = await made.fake.processes.piped();
  await program.says.write(encoded(READY));
  const opened = await opening;
  if (opened.kind !== "opened")
    throw new Error(`the lane did not open: ${JSON.stringify(opened)}`);
  return { channel: opened.channel, program };
};

const nextText = async (channel: Channel): Promise<string | null> => {
  const reader = channel.incoming.getReader();
  const read = await reader.read();
  reader.releaseLock();
  return read.done ? null : decoded(read.value);
};

const output = (exit: Exit, stdout: string, stderr: string): Output => ({
  exit,
  stdout: encoded(stdout),
  stderr: encoded(stderr),
});

describe("what an ssh that failed by itself said, as a fault", () => {
  test("gcloud's sign-in phrases read as signed out, and anything else as unreachable", () => {
    const said = [
      SIGNED_OUT,
      "ERROR: (gcloud.compute.ssh) There was a problem refreshing auth tokens for account someone@example.test: token expired\n",
      "ERROR: (gcloud.compute.start-iap-tunnel) There was a problem reauthenticating while refreshing your current auth tokens: denied\n",
      "debug1: reading\nERROR: (gcloud.compute.start-iap-tunnel) You do not currently have an active account selected.\n",
      "ERROR: (gcloud.compute.start-iap-tunnel) Please run:\n\n  $ gcloud auth login\n\nto complete reauthentication.\n",
      "ERROR: (gcloud.compute.start-iap-tunnel) Please run:\n\n  $ gcloud components update\n",
      "ERROR: (gcloud.compute.start-iap-tunnel) Error while connecting [4003: 'failed to connect to backend'].\n",
      "There was a problem refreshing your current auth tokens: not from gcloud\n",
      "ssh: connect to host devbox port 22: Operation timed out\n",
      "",
    ];
    expect(said.map((words) => faultOf(words).kind)).toEqual([
      "signed-out",
      "signed-out",
      "signed-out",
      "signed-out",
      "signed-out",
      "unreachable",
      "unreachable",
      "unreachable",
      "unreachable",
      "unreachable",
    ]);
  });

  test("the sign-in that ran out overnight, said without gcloud's error mark, reads as signed out", () => {
    const said =
      "There was a problem refreshing your current auth tokens: Reauthentication failed. cannot prompt during non-interactive execution\nConnection closed by UNKNOWN port 65535\n";
    expect(faultOf(said).kind).toBe("signed-out");
  });

  test("each sign-out names the sign-in that ends it, run without a browser so its page can open on any device", () => {
    const cure = {
      shown: "Google Cloud",
      executable: "gcloud",
      signIn: {
        login: ["auth", "login", "--no-launch-browser"],
        device: false,
        logsOff: [
          ["CLOUDSDK_CORE_DISABLE_FILE_LOGGING", "true"] as const,
          ["CLOUDSDK_CORE_VERBOSITY", "warning"] as const,
          ["CLOUDSDK_CORE_LOG_HTTP", "false"] as const,
        ],
      },
      pages: ["accounts.google.com"],
    };
    const said = [
      SIGNED_OUT,
      "ERROR: (gcloud.compute.start-iap-tunnel) You do not currently have an active account selected.\n",
      "There was a problem refreshing your current auth tokens: Reauthentication failed. cannot prompt during non-interactive execution\n",
    ];
    expect(said.map(faultOf)).toEqual(
      said.map(() => ({ kind: "signed-out", cure })),
    );
  });
});

describe("a lane is its own ssh", () => {
  test("each open starts one ssh with its own connection's options, the host, and one quoted command that says ready and runs the far end with the lane's name, in the person's environment", async () => {
    const made = bench({ devbox: HOST }, ["tend-far", "it's here"]);
    made.fake.processes.script("/usr/bin/ssh", { kind: "runs" });
    await openedOn(made, "control", null);
    await openedOn(made, "bulk", null);

    const ran = made.fake.processes.ran();
    expect(ran.map((cmd) => cmd.args)).toEqual([
      [
        ...OPTIONS,
        "--",
        HOST,
        `'/bin/sh' '-c' 'printf '"'"'tend-ready\\n'"'"'; unset BUN_BE_BUN; exec "$@"' 'tend-lane' 'tend-far' 'it'"'"'s here' 'control'`,
      ],
      [
        ...OPTIONS,
        "--",
        HOST,
        `'/bin/sh' '-c' 'printf '"'"'tend-ready\\n'"'"'; unset BUN_BE_BUN; exec "$@"' 'tend-lane' 'tend-far' 'it'"'"'s here' 'bulk'`,
      ],
    ]);
    expect(ran[0]?.env).toEqual([
      ["HOME", "/home/someone"],
      ["PATH", "/usr/bin:/bin"],
    ]);
  });

  test("the far end runs without BUN_BE_BUN, though the far login sets it, so a compiled daemon there runs as itself and not as bun", async () => {
    const made = bench({ devbox: HOST }, [
      "/bin/sh",
      "-c",
      'printf "BUN_BE_BUN %s" "${BUN_BE_BUN-unset}"',
    ]);
    made.fake.processes.script("/usr/bin/ssh", { kind: "runs" });
    await openedOn(made, "control", null);
    const remote = made.fake.processes.ran()[0]!.args.at(-1)!;
    const far = Bun.spawn(["/bin/sh", "-c", remote], {
      env: { PATH: "/usr/bin:/bin", BUN_BE_BUN: "1" },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
    expect([await new Response(far.stdout).text(), await far.exited]).toEqual([
      "tend-ready\nBUN_BE_BUN unset",
      0,
    ]);
  });

  test("an open answers only after the ready line, which may come in pieces, and what follows it is the channel's first bytes", async () => {
    const made = reaching();
    const opening = made.pipe.open(devbox, "streams", null);
    const program = await made.fake.processes.piped();
    await program.says.write(encoded("tend-"));
    expect((await settles(opening)).settled).toBe(false);
    await program.says.write(encoded("ready\nfirst frame"));

    const opened = await opening;
    if (opened.kind !== "opened")
      throw new Error(`the lane did not open: ${JSON.stringify(opened)}`);
    expect(await nextText(opened.channel)).toBe("first frame");
  });

  test("bytes go to ssh's input and come back from its output, whole and in order", async () => {
    const { channel, program } = await openedOn(reaching(), "control", null);
    const sent = program.sent.getReader();

    expect(await channel.outgoing.send(encoded("request"))).toEqual({
      kind: "sent",
    });
    const heard = await sent.read();
    await program.says.write(encoded("answer"));

    expect(heard.done ? null : decoded(heard.value)).toBe("request");
    expect(await nextText(channel)).toBe("answer");
  });
});

describe("ready, or a fault, once", () => {
  test("a read error before the ready line ends the SSH child and clears its timer", async () => {
    const { fake } = reaching();
    const processes = fake.world.processes;
    const pipe = sshPipe(
      {
        ...fake.world,
        processes: {
          ...processes,
          pipe: async (command) => {
            const child = await processes.pipe(command);
            if (child.kind !== "started") return child;
            const output = new ReadableStream<Uint8Array>({
              start: (controller) => controller.error(new Error("read EIO")),
            });
            return { ...child, piped: { ...child.piped, output } };
          },
        },
      },
      { ssh: "/usr/bin/ssh", host: () => HOST, remote: ["tend-far"] },
    );
    expect(await pipe.open(devbox, "control", null)).toEqual({
      kind: "unreachable",
    });
    expect(fake.processes.live()).toEqual([]);
    expect(fake.clock.pending()).toEqual([]);
  });

  const failedOpen = async (said: string, exit: Exit): Promise<unknown> => {
    const made = reaching();
    const opening = made.pipe.open(devbox, "control", null);
    await ends(await made.fake.processes.piped(), made, said, exit);
    return opening;
  };

  test("an ssh that ends before the ready line is read into a fault from what it said, and no text of it travels further", async () => {
    expect(await failedOpen(SIGNED_OUT, { kind: "code", code: 255 })).toEqual({
      kind: "signed-out",
      cure: CLOUD_SIGN_IN,
    });
    expect(
      await failedOpen(
        "ssh: Could not resolve hostname tend-devbox: nodename nor servname provided\n",
        { kind: "code", code: 255 },
      ),
    ).toEqual({ kind: "unreachable" });
  });

  test("a far end that says something other than the ready line is refused, and its ssh is killed", async () => {
    const made = reaching();
    const opening = made.pipe.open(devbox, "control", null);
    const program = await made.fake.processes.piped();
    await program.says.write(encoded("Welcome to the machine\n"));

    const refused = await opening;
    expect(refused.kind).toBe("refused");
    expect(made.fake.processes.live()).toEqual([]);
  });

  test("no ready line within the connect time is unreachable, and the ssh is killed", async () => {
    const made = reaching();
    const opening = made.pipe.open(devbox, "control", null);
    await made.fake.processes.piped();
    await settles(opening);
    made.fake.clock.advance(CONNECT_MS - 1);
    expect((await settles(opening)).settled).toBe(false);
    made.fake.clock.advance(1);

    expect(await opening).toEqual({ kind: "unreachable" });
    expect(made.fake.processes.live()).toEqual([]);
    expect(made.fake.clock.pending()).toEqual([]);
  });

  test("an ssh that cannot start is refused, saying so", async () => {
    const made = bench({ devbox: HOST }, ["tend-far"]);
    const refused = await made.pipe.open(devbox, "control", null);
    expect(
      refused.kind === "refused" && refused.why.includes("ssh could not start"),
    ).toBe(true);
  });
});

describe("hosts are checked", () => {
  test("a machine with no host is refused, naming it", async () => {
    const made = bench({}, ["tend-far"]);
    const answers = [
      await made.pipe.open(devbox, "control", null),
      await made.pipe.run(devbox, encoded("true\n"), null),
    ];
    expect(
      answers.map(
        (answer) => answer.kind === "refused" && answer.why.includes("devbox"),
      ),
    ).toEqual([true, true]);
  });

  test("an alias that could be read as an option or holds anything but letters, digits and ._@+- is refused, and no ssh starts", async () => {
    const aliases = [
      "",
      "-oProxyCommand=touch",
      ".hidden",
      "two words",
      "semi;colon",
      "quote'd",
      "line\nbreak",
      `a${"b".repeat(255)}`,
    ];
    const kinds: string[] = [];
    for (const alias of aliases) {
      const made = bench({ devbox: alias }, ["tend-far"]);
      made.fake.processes.script("/usr/bin/ssh", { kind: "runs" });
      kinds.push(
        (await made.pipe.open(devbox, "control", null)).kind,
        (await made.pipe.run(devbox, encoded("true\n"), null)).kind,
      );
      expect(made.fake.processes.ran()).toEqual([]);
    }
    expect(new Set(kinds)).toEqual(new Set(["refused"]));
  });

  test("an alias of letters, digits and ._@+- up to 255 long is taken, and the host is asked again at every open", async () => {
    const hosts: Record<string, string> = { devbox: "someone@dev_box.1+x-y" };
    const fake = fakeWorld(FAKE_START);
    fake.processes.script("/usr/bin/ssh", {
      kind: "ends",
      output: output({ kind: "code", code: 0 }, "", ""),
    });
    const pipe = sshPipe(fake.world, {
      ssh: "/usr/bin/ssh",
      host: (machine: MachineId) => hosts[machine] ?? null,
      remote: ["tend-far"],
    });
    await pipe.run(devbox, encoded("true\n"), null);
    hosts.devbox = `a${"b".repeat(254)}`;
    await pipe.run(devbox, encoded("true\n"), null);
    expect(
      fake.processes.ran().map((cmd) => cmd.args[OPTIONS.length + 1]),
    ).toEqual(["someone@dev_box.1+x-y", `a${"b".repeat(254)}`]);
  });
});

describe("a script is one more ssh", () => {
  const ranWith = async (
    answer: Output | null,
  ): Promise<{
    readonly made: Bench;
    readonly ran: Awaited<ReturnType<Bench["pipe"]["run"]>>;
  }> => {
    const made = bench({ devbox: HOST }, ["tend-far"]);
    if (answer !== null)
      made.fake.processes.script("/usr/bin/ssh", {
        kind: "ends",
        output: answer,
      });
    return {
      made,
      ran: await made.pipe.run(devbox, encoded("echo hi\nexit 3\n"), null),
    };
  };

  test("the script goes to /bin/sh -s on ssh's input, and its own exit, failing or not, is answered with both streams whole", async () => {
    const answer = output({ kind: "code", code: 3 }, "hi\n", "warned\n");
    const { made, ran } = await ranWith(answer);
    const cmd = made.fake.processes.ran()[0];

    expect(ran).toEqual({ kind: "ran", output: answer });
    expect([cmd?.args, decoded(cmd?.stdin ?? new Uint8Array())]).toEqual([
      [...OPTIONS, "--", HOST, "/bin/sh -s"],
      "echo hi\nexit 3\n",
    ]);
  });

  test("ssh's own exit is a fault read from what it said, a signal is unreachable, and an ssh that cannot start is refused saying so", async () => {
    const lost = (said: string): Output =>
      output({ kind: "code", code: 255 }, "", said);
    const answers = [
      (await ranWith(lost(SIGNED_OUT))).ran,
      (
        await ranWith(
          lost(
            "ssh: connect to host tend-devbox port 22: Connection refused\n",
          ),
        )
      ).ran,
      (await ranWith(output({ kind: "signal", signal: KILLED }, "", ""))).ran,
    ];
    const notStarted = (await ranWith(null)).ran;

    expect(answers).toEqual([
      { kind: "signed-out", cure: CLOUD_SIGN_IN },
      { kind: "unreachable" },
      { kind: "unreachable" },
    ]);
    expect(
      notStarted.kind === "refused" &&
        notStarted.why.includes("ssh could not start"),
    ).toBe(true);
  });

  test("a run whose caller gives up rejects with the reason", async () => {
    const made = reaching();
    const stop = new AbortController();
    const running = made.pipe.run(devbox, encoded("sleep 30\n"), stop.signal);
    stop.abort("no longer wanted");
    await expect(running).rejects.toBe("no longer wanted");
  });
});

describe("letting go and stopping", () => {
  test("closing the outgoing side ends ssh's input, and the incoming still hears until the far end lets go", async () => {
    const made = reaching();
    const { channel, program } = await openedOn(made, "control", null);

    await channel.outgoing.close();
    expect(await new Response(program.sent).bytes()).toEqual(new Uint8Array());
    expect(await channel.outgoing.send(encoded("late"))).toEqual({
      kind: "unreachable",
    });
    await program.says.write(encoded("last answer"));
    await program.says.close();

    expect(decoded(await new Response(channel.incoming).bytes())).toBe(
      "last answer",
    );
  });

  test("an open whose caller gave up before it starts rejects with the reason, and no ssh starts", async () => {
    const made = reaching();
    const gone = new AbortController();
    gone.abort("gone already");

    await expect(made.pipe.open(devbox, "control", gone.signal)).rejects.toBe(
      "gone already",
    );
    expect(made.fake.processes.ran()).toEqual([]);
  });

  test("an abort during spawn stops the new SSH child before waiting for the ready line", async () => {
    const made = reaching();
    const stop = new AbortController();
    const opening = made.pipe.open(devbox, "control", stop.signal);
    stop.abort("stopped during spawn");

    expect((await settles(opening)).settled).toBe(true);
    await expect(opening).rejects.toBe("stopped during spawn");
    expect(made.fake.processes.ran()).toHaveLength(1);
    expect([made.fake.processes.live(), made.fake.clock.pending()]).toEqual([
      [],
      [],
    ]);
  });

  test("an open aborted while it waits for the ready line rejects with the reason and kills its ssh", async () => {
    const made = reaching();
    const stop = new AbortController();
    const opening = made.pipe.open(devbox, "control", stop.signal);
    await made.fake.processes.piped();
    stop.abort("no longer wanted");

    await expect(opening).rejects.toBe("no longer wanted");
    expect([made.fake.processes.live(), made.fake.clock.pending()]).toEqual([
      [],
      [],
    ]);
  });

  test("an aborted signal kills the ssh of a lane that opened", async () => {
    const made = reaching();
    const stop = new AbortController();
    const kept = await openedOn(made, "control", null);
    await openedOn(made, "bulk", stop.signal);
    stop.abort("done with bulk");

    expect(made.fake.processes.live()).toEqual([kept.program.group]);
  });

  test("a channel nobody reads any more leaves no ssh behind", async () => {
    const made = reaching();
    const { channel } = await openedOn(made, "streams", null);
    await channel.incoming.cancel();
    expect(made.fake.processes.live()).toEqual([]);
  });

  test("a send once its ssh has gone is unreachable", async () => {
    const made = reaching();
    const { channel, program } = await openedOn(made, "control", null);
    await program.sent.cancel();
    made.fake.processes.end(program.group, { kind: "code", code: 255 });
    const sent: LinkFault | { readonly kind: "sent" } =
      await channel.outgoing.send(encoded("after"));
    expect(sent).toEqual({ kind: "unreachable" });
  });
});

describe("a host is checked before any ssh is started, and by anyone who keeps one", () => {
  test("a host alias passes, and one ssh could read as an option or a command is refused in the pipe's own words", () => {
    expect([
      hostRefusal(devbox, "tend-devbox"),
      hostRefusal(devbox, "someone@10.0.0.2"),
      hostRefusal(devbox, "-oProxyCommand=touch"),
    ]).toEqual([
      null,
      null,
      "the ssh host of devbox is not a host alias: one of letters, digits and ._@+-, starting with a letter or digit, at most 255 long",
    ]);
  });
});

describe("a hand-over is one more ssh", () => {
  const PATH_THERE = "/home/some one/it's here/tend.tar.gz";
  const handedWith = async (
    answer: Output | null,
    path = PATH_THERE,
  ): Promise<{
    readonly made: Bench;
    readonly handed: Awaited<ReturnType<Bench["pipe"]["hand"]>>;
  }> => {
    const made = bench({ devbox: HOST }, ["tend-far"]);
    if (answer !== null)
      made.fake.processes.script("/usr/bin/ssh", {
        kind: "ends",
        output: answer,
      });
    return {
      made,
      handed: await made.pipe.hand(devbox, encoded("the archive"), path, null),
    };
  };

  test("compressed data and cached archives go directly to SSH without another gzip pass", async () => {
    const made = bench({ devbox: HOST }, ["tend-far"]);
    const raw = Bun.gzipSync("already an archive");
    for (const executable of ["/usr/bin/ssh", "/bin/sh"])
      made.fake.processes.script(executable, {
        kind: "ends",
        output: output({ kind: "code", code: 0 }, "", ""),
      });
    await made.pipe.hand(devbox, raw, PATH_THERE, null);
    await made.pipe.handFile!(
      devbox,
      { path: "/local/cache file", bytes: raw.length, resumeAt: 0 },
      PATH_THERE,
      () => {},
      null,
    );
    const [first, second] = made.fake.processes.ran();
    expect(first?.stdin).toEqual(raw);
    expect(second?.program).toBe("/bin/sh");
    expect(second?.args.slice(3, 5)).toEqual([
      "/local/cache file",
      "/usr/bin/ssh",
    ]);
    expect(second?.stdin).toEqual(new Uint8Array());
    expect(first?.args.at(-1)).toContain('cat > "$t"');
    expect(second?.args.at(-1)).toContain("cat >&3");
    expect(second?.args[1]).not.toContain("tail");
  });

  test("the bytes go gzipped on ssh's input to one quoted sh that writes them beside the path, owner-only, and moves them onto it once whole", async () => {
    const { made, handed } = await handedWith(
      output({ kind: "code", code: 0 }, "", ""),
    );
    const cmd = made.fake.processes.ran()[0];
    const remote = cmd?.args.at(-1) ?? "";
    expect(handed).toEqual({ kind: "handed" });
    expect(cmd?.args.slice(0, -1)).toEqual([...OPTIONS, "--", HOST]);
    expect(
      decoded(
        Bun.gunzipSync(
          (cmd?.stdin ?? new Uint8Array()) as Uint8Array<ArrayBuffer>,
        ),
      ),
    ).toBe("the archive");
    expect(remote.startsWith("'/bin/sh' '-c' '")).toBe(true);
    expect(
      remote.endsWith(
        ` 'tend-hand' '/home/some one/it'"'"'s here/tend.tar.gz'`,
      ),
    ).toBe(true);
    expect(
      ["umask 077", "gzip -dc >", "mv -f --"].filter(
        (part) => !remote.includes(part),
      ),
    ).toEqual([]);
  });

  test("a script that fails is refused in its words, ssh's own exit is read as a fault, and a signal is unreachable", async () => {
    const failed = (
      await handedWith(
        output(
          { kind: "code", code: 1 },
          "",
          "gzip: stdin: unexpected end of file\n",
        ),
      )
    ).handed;
    const lost = (
      await handedWith(output({ kind: "code", code: 255 }, "", SIGNED_OUT))
    ).handed;
    const killed = (
      await handedWith(output({ kind: "signal", signal: KILLED }, "", ""))
    ).handed;
    const notStarted = (await handedWith(null)).handed;
    expect([failed, lost, killed]).toEqual([
      {
        kind: "refused",
        why: `${PATH_THERE} was not handed to devbox: gzip: stdin: unexpected end of file`,
      },
      { kind: "signed-out", cure: CLOUD_SIGN_IN },
      { kind: "unreachable" },
    ]);
    expect(
      notStarted.kind === "refused" &&
        notStarted.why.includes("ssh could not start"),
    ).toBe(true);
  });

  test("a path that is not absolute is refused, and no ssh starts", async () => {
    const { made, handed } = await handedWith(
      output({ kind: "code", code: 0 }, "", ""),
      "tend.tar.gz",
    );
    expect([handed.kind, made.fake.processes.ran()]).toEqual(["refused", []]);
  });

  const slow = (made: Bench, arrived: number[]) => {
    made.fake.processes.script("/bin/sh", { kind: "runs" });
    return {
      archive: () =>
        made.pipe.handFile!(
          devbox,
          { path: "/cached/archive", bytes: 170515338, resumeAt: 0 },
          PATH_THERE,
          (bytes) => arrived.push(bytes),
          null,
        ),
      folder: () =>
        made.pipe.hand(
          devbox,
          new Uint8Array(3 * 1024 * 1024),
          PATH_THERE,
          null,
        ),
    };
  };

  test.each(["archive", "folder"] as const)(
    "however slow, the hand-over of the %s goes on while bytes arrive there",
    async (what) => {
      const made = reaching();
      const arrived: number[] = [];
      const handing = slow(made, arrived)[what]();
      const program = await made.fake.processes.piped();
      for (let minute = 1; minute <= 60; minute += 1) {
        made.fake.clock.advance(HAND_SILENT_MS - 1);
        await program.says.write(encoded(`  ${minute * 1_000}\n`));
        expect((await settles(handing)).settled).toBe(false);
      }
      made.fake.processes.end(program.group, { kind: "code", code: 0 });
      expect(await handing).toEqual({ kind: "handed" });
      if (what === "archive")
        expect([arrived.length, arrived.at(-1)]).toEqual([60, 60_000]);
      expect(made.fake.clock.pending()).toEqual([]);
    },
  );

  test.each(["archive", "folder"] as const)(
    "the hand-over of the %s ends once nothing more has arrived for a minute, though the far end still says how much is there",
    async (what) => {
      const made = reaching();
      const handing = slow(made, [])[what]();
      const program = await made.fake.processes.piped();
      await program.says.write(encoded("1000\n"));
      await settles(handing);
      made.fake.clock.advance(HAND_SILENT_MS - 1);
      await program.says.write(encoded("1000\n"));
      expect((await settles(handing)).settled).toBe(false);
      made.fake.clock.advance(1);
      expect(await handing).toEqual({ kind: "unreachable" });
      expect(made.fake.processes.live()).toEqual([]);
      expect(made.fake.clock.pending()).toEqual([]);
    },
  );

  test("invalid archive lengths or offsets start neither a timer nor SSH", async () => {
    const made = reaching();
    for (const [bytes, resumeAt] of [
      [1, -1],
      [1, 2],
      [1, 0.5],
      [1, Infinity],
      [NaN, 0],
      [0, 0],
      [Number.MAX_SAFE_INTEGER + 1, 0],
    ] as const) {
      const fault = await made.pipe.handFile!(
        devbox,
        { path: "/cached/archive", bytes, resumeAt },
        PATH_THERE,
        () => {},
        null,
      );
      expect(fault.kind).toBe("refused");
    }
    expect(made.fake.processes.ran()).toEqual([]);
    expect(made.fake.clock.pending()).toEqual([]);
  });

  test("cancelling a peer archive transfer keeps the caller’s reason and ends the subprocess", async () => {
    const made = reaching();
    made.fake.processes.script("/bin/sh", { kind: "runs" });
    const stop = new AbortController();
    const handing = made.pipe.handFile!(
      devbox,
      { path: "/cached/archive", bytes: 1000, resumeAt: 5 },
      PATH_THERE,
      () => {},
      stop.signal,
    );
    stop.abort("stopped by caller");
    await expect(handing).rejects.toBe("stopped by caller");
    expect(made.fake.processes.live()).toEqual([]);
    expect(made.fake.clock.pending()).toEqual([]);
  });

  test("a hand-over whose caller gives up rejects with the reason", async () => {
    const made = reaching();
    const stop = new AbortController();
    const handing = made.pipe.hand(
      devbox,
      encoded("x"),
      PATH_THERE,
      stop.signal,
    );
    stop.abort("no longer wanted");
    await expect(handing).rejects.toBe("no longer wanted");
  });
});
