import { expect, test } from "bun:test";

const run = (fault: string) =>
  Bun.spawnSync(
    [
      "python3",
      "-B",
      "-c",
      `
from pathlib import Path
import runpy, sys
service = runpy.run_path("desktop-upgrade.py")["user_service"]
fault = sys.argv[1]
root = Path("/tmp/dev.tend.daemon" if fault == "reserved" else "/tmp/tend-upgrade-abcdefgh")
unit = root.name + ".service"
binary = root / "Tend/bin/tend-daemon"
profile = {"HOME": str(root), "XDG_DATA_HOME": str(root / "share")}
calls = []
phase = "before"

def execute(args):
    calls.append(args)
    assert "dev.tend.daemon.service" not in args
    if args[0] == "systemd-run":
        assert args[1] == "--user" and "--collect" in args and "--unit=" + unit in args
        assert "--property=Restart=always" in args and "--property=RestartSec=2" in args
        assert "--working-directory=" + str(root) in args
        assert all("--setenv=" + key + "=" + value in args for key, value in profile.items())
        assert args[-1] == binary
        if fault == "collision":
            raise RuntimeError("unit already exists")
        return ""
    assert args[:2] == ["systemctl", "--user"] and args[-1] == unit
    if args[2] == "stop":
        return ""
    assert args[2] == "show"
    state = dict(MainPID=123, Restart="always", NRestarts=0, SubState="running", Transient="yes", WorkingDirectory=root)
    if phase == "exited":
        state.update(MainPID=0, SubState="auto-restart", ExecMainCode=1, ExecMainStatus=1 if fault == "crash" else 0)
    if phase == "after":
        state.update(MainPID=456, NRestarts=1)
        if fault == "repeated": state["NRestarts"] = 2
        if fault == "same pid": state["MainPID"] = 123
        if fault == "foreign": state["WorkingDirectory"] = "/tmp/someone-else"
    if fault == "no restart": state["Restart"] = "no"
    return "".join(f"{key}={value}\\n" for key, value in state.items())

def wait(check, what, child):
    global phase
    if fault != "missed exit":
        phase = "exited"
        assert not check()
    phase = "after"
    assert check()

def executable(path):
    assert path == f"/proc/{123 if phase == 'before' else 456}/exe"
    if phase == "after" and fault == "wrong binary":
        return "/tmp/different"
    return str(binary)

try:
    with service(root, [binary], profile, execute, executable, wait) as (old, restart):
        assert old.pid == 123 and old.poll() is None
        if fault == "aborted": raise RuntimeError("update aborted")
        new = restart(None)
        assert new.pid == 456 and new.poll() is None
finally:
    stopped = [command for command in calls if command[:3] == ["systemctl", "--user", "stop"]]
    assert len(stopped) == (0 if fault in ("collision", "foreign", "reserved") else 1)
    if fault == "reserved": assert not calls
`,
      fault,
    ],
    { cwd: import.meta.dir, stdout: "pipe", stderr: "pipe" },
  );

test("the remote Linux rehearsal follows exactly one clean automatic restart in its own transient user unit", () => {
  const result = run("success");
  expect(result.stderr.toString()).toBe("");
  expect(result.exitCode).toBe(0);
});

for (const [fault, reason] of [
  ["collision", "unit already exists"],
  ["foreign", "unrelated"],
  ["aborted", "update aborted"],
  ["crash", "cleanly"],
  ["repeated", "restart"],
  ["same pid", "restart"],
  ["wrong binary", "executable"],
  ["reserved", "disposable"],
  ["missed exit", "restart"],
  ["no restart", "restart"],
] as const) {
  test(
    "the Linux rehearsal refuses " + fault + " and cleans up only its own unit",
    () => {
      const result = run(fault);
      expect(result.exitCode).not.toBe(0);
      expect(result.stderr.toString()).toContain(reason);
      expect(result.stderr.toString()).not.toContain("AssertionError");
    },
  );
}

test("only the Linux remote requires the user manager and keeps the signed rehearsal on its bus", async () => {
  const remote = await Bun.file(import.meta.dir + "/remote-upgrade.sh").text();
  expect(remote).toContain('xvfb-run -a "${runner[@]}" --systemd');
  expect(remote).not.toContain("dbus-run-session");
  expect(remote).toContain("tooling/release/desktop-upgrade.py");
});
