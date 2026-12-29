import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

import {
  command,
  outputWords,
  sleep,
  succeeded,
  within,
  type Command,
  type World,
} from "./index";
import { asTend, besideTend, forAgents, type AgentLaunch } from "./real-launch";

export type ShareFiles = {
  readonly procSelf: string;
  has(path: string): boolean;
  read(path: string): string;
  write(path: string, words: string): void;
  create(folder: string): void;
};

export const realShareFiles: ShareFiles = {
  procSelf: "/proc/self",
  has: existsSync,
  read: (path) => readFileSync(path, "utf8"),
  write: (path, words) => writeFileSync(path, words),
  create: (folder) => {
    mkdirSync(folder);
  },
};

export type OwnProcess = {
  readonly platform: string;
  readonly pid: number;
  readonly uid: number;
  readonly user: () => string;
};

const GROUPS = "/sys/fs/cgroup";
const LINGERS = "/var/lib/systemd/linger";
const ENDS_GROUPS = [
  "/run/systemd/oom/io.system.ManagedOOM",
  "/run/systemd/oom/io.systemd.ManagedOOM",
];

const TEND_WEIGHT = "1000";

const NO_LIMIT = "18446744073709551615";

const MOVED_WITHIN_MS = 5_000;
const LOOKED_AT_MS = 20;

const groupOf = (files: ShareFiles): string =>
  /^0::(\/\S*)$/m.exec(files.read(`${files.procSelf}/cgroup`))?.[1] ?? "";

const sharesProcessor = (files: ShareFiles, uid: number): boolean => {
  const divides = `${GROUPS}/user.slice/user-${uid}.slice/user@${uid}.service/cgroup.controllers`;
  return (
    files.has(divides) && files.read(divides).trim().split(" ").includes("cpu")
  );
};

const scopeCall = (pid: number, scope: string): readonly string[] => [
  "--user",
  "call",
  "org.freedesktop.systemd1",
  "/org/freedesktop/systemd1",
  "org.freedesktop.systemd1.Manager",
  "StartTransientUnit",
  "ssa(sv)a(sa(sv))",
  scope,
  "fail",
  "6",
  ...["Description", "s", "Tend and its agents"],
  ...["PIDs", "au", "1", String(pid)],
  ...["Delegate", "b", "true"],
  ...["Slice", "s", "tend.slice"],
  ...["CollectMode", "s", "inactive-or-failed"],
  ...["TasksMax", "t", NO_LIMIT],
  "0",
];

const ENDED_BEFORE_SYSTEMD = "200";

const JOINS = `{ echo $$ > "$1"; echo ${ENDED_BEFORE_SYSTEMD} > "$2/oom_score_adj"; } 2>/dev/null; shift 2; exec "$@"`;

const LOOKS = "ps";

export const joining = (procs: string, procSelf: string): AgentLaunch =>
  forAgents((cmd: Command) =>
    cmd.program === LOOKS
      ? asTend(cmd)
      : ["/bin/sh", "-c", JOINS, "sh", procs, procSelf, ...asTend(cmd)],
  );

export const apartFromAgents = async (
  { processes, clock, env }: Pick<World, "processes" | "clock" | "env">,
  files: ShareFiles,
  self: OwnProcess,
  report: (what: string, error: unknown) => void,
): Promise<AgentLaunch> => {
  if (self.platform !== "linux") return besideTend;
  try {
    if (
      !sharesProcessor(files, self.uid) ||
      ENDS_GROUPS.some(files.has) ||
      !files.has(`${LINGERS}/${self.user()}`)
    )
      return besideTend;
    const scope = `tend-${self.pid}.scope`;
    const over = new AbortController();
    const asked = await within(
      clock,
      MOVED_WITHIN_MS,
      processes.run(
        {
          ...command("busctl", scopeCall(self.pid, scope), "/"),
          env: Object.entries({
            XDG_RUNTIME_DIR: `/run/user/${self.uid}`,
            ...env.vars(),
          }),
        },
        over.signal,
      ),
      () => {
        over.abort();
        throw new Error("systemd did not answer in time");
      },
    );
    if (!succeeded(asked)) throw new Error(outputWords(asked));
    const until = clock.monotonic() + MOVED_WITHIN_MS;
    let group = groupOf(files);
    while (!group.endsWith(`/${scope}`)) {
      if (clock.monotonic() >= until)
        throw new Error("systemd took the request and did not move Tend");
      await sleep(clock, LOOKED_AT_MS, null);
      group = groupOf(files);
    }
    const held = `${GROUPS}${group}`;
    const [own, agents] = [`${held}/tend`, `${held}/agents`];
    files.create(own);
    files.create(agents);
    files.write(`${own}/cgroup.procs`, String(self.pid));
    files.write(`${held}/cgroup.subtree_control`, "+cpu");
    files.write(`${own}/cpu.weight`, TEND_WEIGHT);
    return joining(`${agents}/cgroup.procs`, files.procSelf);
  } catch (error) {
    report("Tend shares one part of the processor with its agents", error);
    return besideTend;
  }
};
