import { expect, test } from "bun:test";

import type {
  Command,
  Output,
  Processes,
} from "../../../../packages/world/src/index";
import { leaveSupervisor, type Itself } from "./index";

const PID = 72_566;

const ended = (code: number, stdout: string, stderr: string): Output => ({
  exit: { kind: "code", code },
  stdout: new TextEncoder().encode(stdout),
  stderr: new TextEncoder().encode(stderr),
});

const supervised = async (
  platform: string,
  vars: Readonly<Record<string, string>>,
  answers: (line: string) => Output,
): Promise<{
  readonly why: string | null;
  readonly ran: readonly Command[];
}> => {
  const ran: Command[] = [];
  const run: Processes["run"] = (cmd) => {
    ran.push(cmd);
    return Promise.resolve(answers([cmd.program, ...cmd.args].join(" ")));
  };
  const itself: Itself = {
    platform,
    pid: PID,
    uid: 501,
    env: { var: (name) => vars[name] ?? null },
    processes: { run },
  };
  return { why: await leaveSupervisor(itself), ran };
};

const lines = (ran: readonly Command[]): readonly string[] =>
  ran.map((cmd) => [cmd.program, ...cmd.args].join(" "));

const AGENT = { XPC_SERVICE_NAME: "dev.tend.daemon" };
const SESSION = { XDG_RUNTIME_DIR: "/run/user/501" };

test("on a Mac the daemon unloads the launch agent that runs it", async () => {
  const { why, ran } = await supervised("darwin", AGENT, () =>
    ended(
      0,
      `gui/501/dev.tend.daemon = {\n\tstate = running\n\tpid = ${PID}\n}`,
      "",
    ),
  );
  expect(why).toBeNull();
  expect(lines(ran)).toEqual([
    "/bin/launchctl print gui/501/dev.tend.daemon",
    "/bin/launchctl bootout gui/501/dev.tend.daemon",
  ]);
});

test("on Linux the daemon stops the service that runs it, over the session it was given", async () => {
  const { why, ran } = await supervised("linux", SESSION, () =>
    ended(0, `MainPID=${PID}\n`, ""),
  );
  expect(why).toBeNull();
  expect(lines(ran)).toEqual([
    "systemctl --user show --property=MainPID dev.tend.daemon.service",
    "systemctl --user --no-block stop dev.tend.daemon.service",
  ]);
  expect(ran[1]!.env).toContainEqual(["XDG_RUNTIME_DIR", "/run/user/501"]);
});

test("a daemon started by hand leaves alone the service another daemon runs in, whose name it can inherit", async () => {
  const other = `${PID}1`;
  for (const [platform, vars, stdout] of [
    ["darwin", AGENT, `\tpid = ${other}\n`],
    ["darwin", AGENT, "\tstate = not running\n"],
    ["linux", SESSION, `MainPID=${other}\n`],
    ["linux", SESSION, "MainPID=0\n"],
  ] as const) {
    const { why, ran } = await supervised(platform, vars, () =>
      ended(0, stdout, ""),
    );
    expect([why, ran.length]).toEqual([null, 1]);
  }
});

test("where nothing supervises it there is nothing to leave", async () => {
  expect((await supervised("darwin", {}, () => ended(0, "", ""))).ran).toEqual(
    [],
  );
  for (const platform of ["darwin", "linux"])
    expect(
      (await supervised(platform, AGENT, () => ended(1, "", "none"))).why,
    ).toBeNull();
});

test("a supervisor that does not let go is told in its own words", async () => {
  const { why } = await supervised("darwin", AGENT, (line) =>
    line.includes(" print ")
      ? ended(0, `\tpid = ${PID}\n`, "")
      : ended(5, "", "Input/output error"),
  );
  expect(why).toBe("Input/output error");
});
