import {
  command,
  handedOn,
  outputWords,
  succeeded,
  type Env,
  type Output,
  type Processes,
} from "../../../../packages/world/src/index";
import { systemdUnitOf } from "../../../../packages/world/src/install";

export type Itself = {
  readonly platform: string;
  readonly pid: number;
  readonly uid: number;
  readonly env: Pick<Env, "var">;
  readonly processes: Pick<Processes, "run">;
};

type Supervisor = {
  readonly program: string;
  readonly shows: readonly string[];
  readonly names: string;
  readonly leaves: readonly string[];
};

const supervisorOf = ({
  platform,
  pid,
  uid,
  env,
}: Itself): Supervisor | null => {
  if (platform === "linux") {
    const unit = systemdUnitOf("").name;
    return {
      program: "systemctl",
      shows: ["--user", "show", "--property=MainPID", unit],
      names: `MainPID=${pid}`,
      leaves: ["--user", "--no-block", "stop", unit],
    };
  }
  const label = env.var("XPC_SERVICE_NAME");
  if (platform !== "darwin" || label === null) return null;
  const service = `gui/${uid}/${label}`;
  return {
    program: "/bin/launchctl",
    shows: ["print", service],
    names: `pid = ${pid}`,
    leaves: ["bootout", service],
  };
};

const says = (shown: Output, line: string): boolean =>
  succeeded(shown) &&
  new TextDecoder()
    .decode(shown.stdout)
    .split("\n")
    .some((one) => one.trim() === line);

// launchd and systemd start a daemon again whenever it ends, so one that must stay down asks to be let go.
// A child inherits the service's name, so only the pid tells whether this process is the one it runs.
export const leaveSupervisor = async (
  itself: Itself,
): Promise<string | null> => {
  const supervisor = supervisorOf(itself);
  if (supervisor === null) return null;
  const { program, shows, names, leaves } = supervisor;
  const env = handedOn(itself.env, [
    "PATH",
    "XDG_RUNTIME_DIR",
    "DBUS_SESSION_BUS_ADDRESS",
  ]);
  const ran = (args: readonly string[]): Promise<Output> =>
    itself.processes.run({ ...command(program, args, "/"), env }, null);
  if (!says(await ran(shows), names)) return null;
  const left = await ran(leaves);
  return succeeded(left) ? null : outputWords(left);
};
