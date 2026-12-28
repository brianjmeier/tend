import {
  command,
  groupIdText,
  outputWords,
  parseGroupId,
  succeeded,
  type GroupId,
  type Processes,
  within,
  type World,
} from "../../../../packages/world/src/index";
import type { DaemonScope } from "../scope/daemon-runtime";
import { ownTask, type Report } from "../scope/task";

const ROW = /^\s*(\d+)\s+(\d+)\s+(\S.*?)\s*$/;

// Linux works a start out from the boot time, which moves by a second as the clock is corrected.
const START_JITTER_MS = 2_000;

type Kept = { readonly id: GroupId; readonly path: string };

const LISTED_WITHIN_MS = 5_000;

type Machine = Pick<World, "processes" | "env" | "clock">;

const leaderStarts = async (
  { processes, env, clock }: Machine,
  which: "every process" | GroupId,
  signal: AbortSignal | null,
): Promise<ReadonlyMap<number, number>> => {
  const over = new AbortController();
  const listed = await within(
    clock,
    LISTED_WITHIN_MS,
    processes.run(
      {
        ...command(
          "ps",
          [
            ...(which === "every process"
              ? ["-A"]
              : ["-p", String(which.pgid)]),
            "-o",
            "pid=,pgid=,lstart=",
          ],
          "/",
        ),
        env: Object.entries({ ...env.vars(), LC_ALL: "C", TZ: "UTC" }),
      },
      signal === null ? over.signal : AbortSignal.any([signal, over.signal]),
    ),
    () => {
      const late = new Error(
        `ps did not list this machine's processes within ${LISTED_WITHIN_MS / 1_000} s`,
      );
      over.abort(late);
      throw late;
    },
  );
  // Asked about one process, ps says nothing and ends with 1 once it is gone.
  const gone =
    which !== "every process" &&
    listed.exit.kind === "code" &&
    listed.exit.code === 1 &&
    listed.stdout.length === 0 &&
    listed.stderr.length === 0;
  if (gone) return new Map();
  if (!succeeded(listed)) throw new Error(outputWords(listed));
  return new Map(
    new TextDecoder()
      .decode(listed.stdout)
      .split("\n")
      .flatMap((row) => {
        const [, pid, group, started] = ROW.exec(row) ?? [];
        return started !== undefined && pid === group
          ? [[Number(pid), Date.parse(`${started} UTC`)] as const]
          : [];
      }),
  );
};

// A daemon that is killed ends none of its programs, and one in the middle of a turn may go on without it. Each program started here is kept on disk until it ends, and the next daemon ends those before it starts any.
export const endingLeftRunning = (
  world: Machine & Pick<World, "files">,
  folder: string,
  scope: DaemonScope,
  report: Report,
): Processes => {
  const { processes, files } = world;
  const kept = async (): Promise<readonly Kept[]> => {
    if ((await files.kind(folder)).kind === "missing") return [];
    return (await files.list(folder)).flatMap((path) => {
      const id = parseGroupId(path.slice(path.lastIndexOf("/") + 1));
      return "kind" in id ? [] : [{ id, path }];
    });
  };

  const endOne = async (
    { id, path }: Kept,
    now: number | undefined,
  ): Promise<void> => {
    const was = Number(new TextDecoder().decode(await files.read(path)));
    const ours = now !== undefined && Math.abs(now - was) <= START_JITTER_MS;
    if (ours && !processes.kill(id))
      throw new Error("it was not ended, so the next start tries again");
    await files.remove(path);
  };

  const endLeft = async (signal: AbortSignal): Promise<void> => {
    const left = await kept();
    if (left.length === 0) return;
    const starts = await leaderStarts(world, "every process", signal);
    await Promise.all(
      left.map((one) =>
        endOne(one, starts.get(one.id.pgid)).catch((error: unknown) =>
          report(
            `ending process ${one.id.pgid}, which an earlier daemon left running`,
            error,
          ),
        ),
      ),
    );
  };

  const keep = async (id: GroupId): Promise<string | null> => {
    const started = (await leaderStarts(world, id, null)).get(id.pgid);
    if (started === undefined) return null;
    const path = `${folder}/${groupIdText(id)}`;
    await files.createDirAll(folder);
    await files.writeAtomic(path, new TextEncoder().encode(String(started)));
    return path;
  };

  const ended = Promise.withResolvers<void>();
  ownTask(
    scope,
    "ending the programs an earlier daemon left running",
    report,
    (signal) => endLeft(signal).finally(ended.resolve),
  );

  return {
    ...processes,
    pipe: async (cmd) => {
      await ended.promise;
      const started = await processes.pipe(cmd);
      if (started.kind !== "started") return started;
      const { group } = started.piped;
      const what = `keeping which process ${cmd.program} runs as`;
      const path = await keep(group.id).catch((error: unknown) => {
        report(what, error);
        return null;
      });
      if (path !== null)
        void group
          .wait()
          .then(() => files.remove(path))
          .catch((error: unknown) => report(what, error));
      return started;
    },
  };
};
