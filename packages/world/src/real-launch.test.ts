import { afterAll, describe, expect, test } from "bun:test";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  thrownWords,
  type Command,
  type Output,
  type Processes,
} from "./index";
import { FAKE_START, fakeWorld, manualClock } from "./fake";
import { processesForAgents, realProcesses, realWorld } from "./real";
import { askingMacOS, asTend, behindTend, killUntilGone } from "./real-launch";
import { bunWhich } from "./real-which";

const world = realWorld();
const PRIORITY = "ps -o pri= -p $$; :";
const ROOT = await realpath(await mkdtemp(join(tmpdir(), "tend-behind-")));

afterAll(async () => {
  await rm(ROOT, { recursive: true, force: true });
});

const named = (
  program: string,
  args: readonly string[],
  env: Command["env"],
): Command => ({ program, args, cwd: ROOT, env, stdin: new Uint8Array() });

const says = (output: Output): string =>
  new TextDecoder().decode(output.stdout).trim();

const holding = () =>
  behindTend(world, askingMacOS, (_what, error) => {
    throw error;
  });

test("a copy macOS lost the first kills of is killed again until it is gone", () => {
  let lost = 2;
  let alive = true;
  killUntilGone(
    () => {
      if (lost === 0) alive = false;
      else lost -= 1;
    },
    () => !alive,
  );
  expect(alive).toBe(false);
});

describe.if(process.platform === "darwin")(
  "what Tend starts for agents",
  () => {
    test("runs at no more than a Standard job's priority, and so does what it starts", async () => {
      const processes = processesForAgents(await holding());
      const shown = await processes.run(
        named(
          "/bin/sh",
          ["-c", "ps -o pri= -p $$; /bin/sh -c 'ps -o pri= -p $$; :'; :"],
          [],
        ),
        null,
      );
      const priorities = says(shown).split("\n").map(Number);
      expect(priorities).toHaveLength(2);
      expect(Math.max(...priorities)).toBeLessThanOrEqual(20);
    });

    test("is held the same through every way a toolkit's world starts a program", async () => {
      const held = processesForAgents(await holding());
      const out = join(ROOT, "priorities");
      const says = (how: string): Command =>
        named("/bin/sh", ["-c", `ps -o pri= -p $$ > ${out}.${how}`], []);
      await held.run(says("run"), null);
      const group = await held.group(says("group"));
      if (group.kind === "started") await group.group.wait();
      const piped = await held.pipe(says("pipe"));
      if (piped.kind === "started") await piped.piped.group.wait();
      const over = Promise.withResolvers<void>();
      await held.terminal(
        says("terminal"),
        { rows: 24, cols: 80 },
        { data: () => {}, end: over.resolve },
      );
      await over.promise;
      for (const how of ["run", "group", "pipe", "terminal"]) {
        const priority = Number(await readFile(`${out}.${how}`, "utf8"));
        expect(priority).toBeGreaterThan(0);
        expect(priority).toBeLessThanOrEqual(20);
      }
    });

    test("starts as Tend itself does, and says why, where taskpolicy is missing or refuses", async () => {
      for (const [exit, stderr, why] of [
        [{ kind: "code", code: 64 }, "illegal option", "illegal option"],
        [{ kind: "not-started", why: "it is gone" }, "", "it is gone"],
      ] as const) {
        const told: string[] = [];
        const fake = fakeWorld(FAKE_START);
        const run = async () => ({
          exit,
          stdout: new Uint8Array(),
          stderr: new TextEncoder().encode(stderr),
        });
        const launch = await behindTend(
          { clock: fake.clock, processes: { ...fake.world.processes, run } },
          askingMacOS,
          (_what, error) => told.push(thrownWords(error)),
        );
        expect(launch(named("/bin/echo", ["still"], []))).toEqual([
          "/bin/echo",
          "still",
        ]);
        expect(told).toEqual([why]);
      }
    });

    test("is held back all the same where taskpolicy does not answer in time", async () => {
      const clock = manualClock(FAKE_START);
      const ended: unknown[] = [];
      const told: string[] = [];
      const holding = behindTend(
        {
          clock,
          processes: {
            ...world.processes,
            run: (_, signal) =>
              new Promise((_, reject) =>
                signal!.addEventListener("abort", () => {
                  ended.push("ended");
                  reject(signal!.reason);
                }),
              ),
          },
        },
        askingMacOS,
        (_what, error) => told.push(thrownWords(error)),
      );
      clock.advance(5_000);
      const launch = await holding;
      expect(launch(named("/bin/echo", [], [])).slice(0, 3)).toEqual([
        "/usr/sbin/taskpolicy",
        "-c",
        "utility",
      ]);
      expect([ended, told]).toEqual([["ended"], []]);
    });

    test("starts, held back, and says why once, where macOS cannot be asked about it first", async () => {
      const fails = (): never => {
        throw new Error("no such symbol");
      };
      for (const asks of [
        fails,
        () => fails,
        () => (path: string) => (path === "/bin/sh" ? fails() : 0),
      ]) {
        const told: string[] = [];
        const launch = await behindTend(world, asks, (what, error) =>
          told.push(`${what}: ${thrownWords(error)}`),
        );
        const processes = processesForAgents(launch);
        const shown = [
          await processes.run(named("/bin/sh", ["-c", PRIORITY], []), null),
          await processes.run(named("/bin/sh", ["-c", PRIORITY], []), null),
        ].map((one) => Number(says(one)));
        expect(Math.max(...shown)).toBeLessThanOrEqual(20);
        expect(Math.min(...shown)).toBeGreaterThan(0);
        expect(told).toEqual([
          "asking macOS whether a program can start, before it is started for an agent: no such symbol",
        ]);
      }
    });

    test("starts, held back, where macOS refuses a program known to be sound", async () => {
      const told: string[] = [];
      const launch = await behindTend(
        world,
        () => () => 45,
        (_what, error) => told.push(thrownWords(error)),
      );
      const shown = await processesForAgents(launch).run(
        named("/bin/sh", ["-c", PRIORITY], []),
        null,
      );
      expect(Number(says(shown))).toBeLessThanOrEqual(20);
      expect(told).toEqual(["it refused /usr/bin/true: 45"]);
    });

    test("answers for a script whose interpreter went away as Tend itself would", async () => {
      const [script, interpreter] = [join(ROOT, "same"), join(ROOT, "goes")];
      await symlink("/bin/sh", interpreter);
      await writeFile(script, `#!${interpreter}\nexit 3\n`);
      await chmod(script, 0o755);
      const cmd = named(script, [], []);
      const plain = realProcesses(0, bunWhich, asTend);
      const held = processesForAgents(await holding());
      expect((await held.run(cmd, null)).exit).toEqual({
        kind: "code",
        code: 3,
      });
      await rm(interpreter);
      const refused = (await held.run(cmd, null)).exit;
      expect(refused.kind).toBe("not-started");
      expect(refused).toEqual((await plain.run(cmd, null)).exit);
    });

    test("answers for a program that was sound until now as Tend itself would", async () => {
      const path = join(ROOT, "until-now");
      const cmd = named(path, ["0"], []);
      const held = processesForAgents(await holding());
      await writeFile(path, await readFile("/usr/bin/true"));
      await chmod(path, 0o755);
      const plain = realProcesses(0, bunWhich, asTend);
      const sound = (await held.run(cmd, null)).exit;
      expect(sound).toEqual((await plain.run(cmd, null)).exit);
      await writeFile(path, "");
      const refused = (await held.run(cmd, null)).exit;
      expect(refused.kind).toBe("not-started");
      expect(refused).toEqual((await plain.run(cmd, null)).exit);
    });

    test("answers for a program that cannot start as Tend itself would, whatever is wrong with it", async () => {
      const files: readonly (readonly [string, Uint8Array | string, number])[] =
        [
          ["no-interpreter", "#!/nowhere/interpreter\n", 0o755],
          ["interpreter-beside-it", "#!interpreter\n", 0o755],
          ["interpreter-is-a-folder", "#!/tmp\n", 0o755],
          ["empty", "", 0o755],
          ["no-first-line", "echo ran\n", 0o755],
          ["cut", (await readFile("/bin/sleep")).subarray(0, 2_000), 0o755],
          ["not-a-program", "#!/bin/sh\n", 0o644],
          ["runs-unread", await readFile("/usr/bin/true"), 0o111],
          ["sound", "#!/bin/sh\nexit 3\n", 0o755],
        ];
      await writeFile(join(ROOT, "interpreter"), "#!/bin/sh\nexit 4\n");
      await chmod(join(ROOT, "interpreter"), 0o755);
      const plain = realProcesses(0, bunWhich, asTend);
      const held = processesForAgents(await holding());
      const answers = async (processes: Processes, cmd: Command) => {
        const piped = await processes.pipe(cmd);
        return [
          (await processes.run(cmd, null)).exit,
          piped.kind === "started" ? await piped.piped.group.wait() : piped,
        ];
      };
      const ran: string[] = [];
      for (const [name, body, mode] of files) {
        await writeFile(join(ROOT, name), body);
        await chmod(join(ROOT, name), mode);
        for (const program of [join(ROOT, name), `./${name}`, name]) {
          const cmd = named(program, ["one"], [["PATH", ROOT]]);
          const own = await answers(plain, cmd);
          expect([program, await answers(held, cmd)]).toEqual([program, own]);
          if ("code" in own[0]!) ran.push(name);
        }
      }
      expect(new Set(ran)).toEqual(new Set(["runs-unread", "sound"]));
    });

    test("keeps its process id, group and start time, its exit code and everything it was given", async () => {
      const program = join(ROOT, "program");
      await writeFile(
        program,
        `#!/bin/sh\necho "$0|$#|$1|$2|$ONLY|$PWD"\nread -r line\necho "$line"\nps -o pid=,pgid= -p $$\nexit 7\n`,
      );
      await chmod(program, 0o755);
      const processes = processesForAgents(await holding());
      const started = await processes.pipe(
        named(program, ["-c", "two words"], [["ONLY", "this"]]),
      );
      if (started.kind !== "started") throw new Error(started.kind);
      const { group, input, output } = started.piped;
      const startOf = async (): Promise<string> =>
        says(
          await world.processes.run(
            named(
              "/bin/ps",
              ["-o", "lstart=", "-p", String(group.id.pgid)],
              [],
            ),
            null,
          ),
        );
      const atOnce = await startOf();
      const reader = output.getReader();
      const first = await reader.read();
      expect(new TextDecoder().decode(first.value)).toBe(
        `${program}|2|-c|two words|this|${ROOT}\n`,
      );
      expect(await startOf()).toBe(atOnce);
      await input.write(new TextEncoder().encode("heard\n"));
      let rest = "";
      for (
        let next = await reader.read();
        !next.done;
        next = await reader.read()
      )
        rest += new TextDecoder().decode(next.value);
      const pid = String(group.id.pgid);
      expect(rest.trim().split(/\s+/)).toEqual(["heard", pid, pid]);
      expect(await group.wait()).toEqual({ kind: "code", code: 7 });
    });

    test("is the one its PATH leads to now, not the one it led to before, as Tend itself would start it", async () => {
      const [first, second] = [join(ROOT, "first"), join(ROOT, "second")];
      await Promise.all([first, second].map((at) => mkdir(at)));
      const place = async (folder: string, body: string) => {
        await writeFile(join(folder, "tool"), body);
        await chmod(join(folder, "tool"), 0o755);
      };
      const held = processesForAgents(await holding());
      const plain = realProcesses(0, bunWhich, asTend);
      const cmd = named("tool", [], [["PATH", `${first}:${second}:/bin`]]);
      const exits = async () => [
        (await held.run(cmd, null)).exit,
        (await plain.run(cmd, null)).exit,
      ];
      await place(second, "#!/bin/sh\nexit 2\n");
      expect(await exits()).toEqual(Array(2).fill({ kind: "code", code: 2 }));
      await place(second, "#!/nowhere/interpreter\n");
      await place(first, "#!/bin/sh\nexit 1\n");
      expect(await exits()).toEqual(Array(2).fill({ kind: "code", code: 1 }));
      await place(second, "#!/bin/sh\nexit 2\n");
      await place(first, "#!/nowhere/interpreter\n");
      const [ours, own] = await exits();
      expect(ours!.kind).toBe("not-started");
      expect(ours).toEqual(own);
    });

    test("with a = in its path and a loader's variable is refused, and its first argument never runs in its place", async () => {
      const program = join(ROOT, "a=b");
      const wrong = join(ROOT, "wrong");
      const ran = join(ROOT, "wrong-ran");
      await writeFile(program, "#!/bin/sh\necho right\n");
      await writeFile(wrong, `#!/bin/sh\n: > "${ran}"\n`);
      await Promise.all([program, wrong].map((at) => chmod(at, 0o755)));
      const processes = processesForAgents(await holding());
      const refused = await processes.run(
        named(program, [wrong], [["DYLD_TEND", "1"]]),
        null,
      );
      expect(refused.exit).toEqual({
        kind: "not-started",
        why: `${program}: Error: with a = in its path it cannot be given DYLD_TEND`,
      });
      expect(await Bun.file(ran).exists()).toBe(false);
      expect(says(await processes.run(named(program, [], []), null))).toBe(
        "right",
      );
    });

    test("ends with its group, and one that is not there is refused as not found", async () => {
      const processes = processesForAgents(await holding());
      const started = await processes.pipe(
        named("/bin/sh", ["-c", "sleep 30 & echo started; wait"], []),
      );
      if (started.kind !== "started") throw new Error(started.kind);
      const { group, output } = started.piped;
      const reader = output.getReader();
      expect((await reader.read()).done).toBe(false);
      expect(await group.kill()).toMatchObject({ kind: "signal", signal: 9 });
      // What it started holds the output open for as long as it lives.
      expect((await reader.read()).done).toBe(true);
      expect(
        await processes.pipe(named(join(ROOT, "nowhere"), [], [])),
      ).toEqual({ kind: "not-found", program: join(ROOT, "nowhere") });
      expect((await processes.pipe(named("tend-nowhere", [], []))).kind).toBe(
        "not-found",
      );
    });

    test("is found by its name with and without a PATH of its own, and keeps the loader's variables", async () => {
      const launch = await holding();
      const starts = ["/usr/sbin/taskpolicy", "-c", "utility"];
      expect(launch(named("ls", ["-a"], [["PATH", "/bin"]]))).toEqual([
        ...starts,
        "ls",
        "-a",
      ]);
      expect(launch(named("ls", [], []))).toEqual([...starts, "/bin/ls"]);
      const own = join(ROOT, "tend-named");
      await writeFile(own, "#!/bin/sh\necho found\n");
      await chmod(own, 0o755);
      const byName = named("tend-named", [], [["PATH", `${ROOT}:/bin`]]);
      expect(says(await processesForAgents(launch).run(byName, null))).toBe(
        "found",
      );
      const reader = join(ROOT, "reader.ts");
      await writeFile(
        reader,
        "console.log(process.env.DYLD_TEND, process.env.OTHER)",
      );
      const shown = await processesForAgents(launch).run(
        named(
          process.execPath,
          [reader],
          [
            ["DYLD_TEND", "a b"],
            ["OTHER", "kept"],
          ],
        ),
        null,
      );
      expect(says(shown)).toBe("a b kept");
    });
  },
);
