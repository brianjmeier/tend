import { cp } from "node:fs/promises";
import { fakeProcesses } from "../../../../packages/world/src/fake";
import type { World } from "../../../../packages/world/src/index";
import { calmMac, playMac } from "../../../../toolkits/computer/fixtures";
import { ACCEPTANCE, ROOT, scratch } from "./compose-harness";

const FOLDER = "/Applications/Tend.app/Contents/MacOS";

/** A folder of roles and toolkits that has computer use as it ships. */
export const codeWithComputer = async (): Promise<string> => {
  const code = await scratch();
  await cp(ACCEPTANCE, code, { recursive: true });
  await cp(`${ROOT}/toolkits/computer`, `${code}/toolkits/computer`, {
    recursive: true,
    filter: (path) => !/(\.test|fixtures)\.ts$/.test(path),
  });
  return code;
};

/** Clocks that never say the same time twice, over a restart too, since a person takes longer than that between two things. */
const everLater = () => {
  let last = 0;
  return (clock: World["clock"]): World["clock"] => ({
    ...clock,
    now: () => {
      last = Math.max(last + 1, clock.now());
      return last;
    },
  });
};

/** A played Mac app: a daemon in that world starts its bar and its driver from it, and everything else for real. */
export const playedMacApp = () => {
  const onMac = fakeProcesses();
  const later = everLater();
  const mac = playMac(
    onMac,
    FOLDER,
    { screen: true, accessibility: true },
    calmMac,
  );
  const inApp = (world: World, started: () => void = () => {}): World => {
    const processesOf = (program: string): World["processes"] => {
      if (!program.startsWith(FOLDER)) return world.processes;
      started();
      return onMac;
    };
    return {
      ...world,
      clock: later(world.clock),
      program: `${FOLDER}/tend-daemon`,
      processes: {
        ...world.processes,
        run: (cmd, signal) => processesOf(cmd.program).run(cmd, signal),
        pipe: (cmd) => processesOf(cmd.program).pipe(cmd),
      },
    };
  };
  return { mac, inApp };
};
