import type { Command, Output, World } from "tend";

type Ran = { readonly code: number; readonly says: string };

const output = ({ code, says }: Ran, stdout = ""): Output => ({
  exit: { kind: "code", code },
  stdout: new TextEncoder().encode(stdout),
  stderr: new TextEncoder().encode(says),
});

export type FakeSsh = {
  run(cmd: Command): Promise<Output | null>;
  readonly started: readonly string[];
  readonly stopped: readonly number[];
  isUp(port: number): boolean;
  readonly env: Command["env"];
  fails(says: string): void;
  readonly forwards: readonly string[];
  taken(address: string): void;
  killed(port: number, next?: number): void;
  refusesToStop(says: string): void;
  listens(port: number, pid: number, name: string): void;
  readonly ended: readonly number[];
};

export const fakeSsh = (
  files: Pick<World["files"], "kind" | "remove" | "writeAtomic">,
  firstPid = 1,
): FakeSsh => {
  const up = new Map<string, number>();
  const started: string[] = [];
  const stopped: number[] = [];
  let env: Command["env"] = [];
  let pid = firstPid;
  let failure: string | null = null;
  const forwards: string[] = [];
  const held = new Set<string>();
  let stuck: string | null = null;
  const others = new Map<number, { pid: number; name: string }>();
  const ended: number[] = [];
  const holderOf = (args: readonly string[]): Output => {
    const holder = others.get(Number(/:(\d+)$/.exec(args[1] ?? "")?.[1]));
    return holder === undefined
      ? output({ code: 1, says: "" })
      : output(
          { code: 0, says: "" },
          `p${holder.pid}\nc${holder.name}\nf6\nf7\n`,
        );
  };
  const end = (killed: number): Output => {
    const port = [...others].find(([, one]) => one.pid === killed)?.[0];
    if (port === undefined) return output({ code: 1, says: "No such process" });
    if (stuck !== null) return output({ code: 0, says: "" });
    others.delete(port);
    ended.push(killed);
    return output({ code: 0, says: "" });
  };
  let last = "";
  const valueOf = (args: readonly string[], flag: string): string =>
    args[args.indexOf(flag) + 1] ?? "";
  const start = async (cwd: string, args: readonly string[]): Promise<Ran> => {
    const user = args.includes("-l") ? `${valueOf(args, "-l")}@` : "";
    started.push(`${parseInt(valueOf(args, "-S"))} ${user}${args.at(-1)}`);
    if (failure !== null) {
      const says = failure;
      failure = null;
      return { code: 255, says };
    }
    const socket = `${cwd}/${valueOf(args, "-S")}`;
    if ((await files.kind(socket)).kind !== "missing")
      return { code: 0, says: "ControlSocket already exists" };
    await files.writeAtomic(socket, new Uint8Array());
    up.set(socket, pid);
    pid += 1;
    last = cwd;
    return { code: 0, says: "" };
  };
  const control = async (
    cwd: string,
    args: readonly string[],
  ): Promise<Ran> => {
    const socket = `${cwd}/${valueOf(args, "-S")}`;
    const running = up.get(socket);
    if (running === undefined)
      return { code: 255, says: "Control socket connect: Connection refused" };
    if (valueOf(args, "-O") === "check")
      return { code: 0, says: `Master running (pid=${running})\r\n` };
    if (valueOf(args, "-O") === "forward") {
      const forward = valueOf(args, "-L");
      if ([...held].some((address) => forward.startsWith(`${address}:`)))
        return { code: 255, says: "Port forwarding failed" };
      forwards.push(forward);
      return { code: 0, says: "" };
    }
    if (stuck !== null) return { code: 255, says: stuck };
    up.delete(socket);
    await files.remove(socket);
    stopped.push(Number(/(\d+)\.ssh$/.exec(socket)?.[1]));
    return { code: 0, says: "Exit request sent.\r\n" };
  };
  return {
    started,
    stopped,
    ended,
    listens: (port, holder, name) => {
      others.set(port, { pid: holder, name });
    },
    forwards,
    isUp: (port) => up.has(`${last}/${port}.ssh`),
    get env() {
      return env;
    },
    fails: (says) => {
      failure = says;
    },
    taken: (address) => {
      held.add(address);
    },
    refusesToStop: (says) => {
      stuck = says;
    },
    killed: (port, next) => {
      const socket = `${last}/${port}.ssh`;
      if (next === undefined) up.delete(socket);
      else up.set(socket, next);
    },
    run: async ({ program, args, cwd, env: given }) => {
      if (program === "lsof") return holderOf(args);
      if (program === "kill") return end(Number(args[0]));
      if (program === "ssh") return output(await control(cwd, args));
      if (program !== "/bin/sh" || !args[1]?.includes("ssh ")) return null;
      env = given;
      return output(await start(cwd, args.slice(4)));
    },
  };
};
