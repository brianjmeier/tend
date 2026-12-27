import {
  command,
  groupIdText,
  outputWords,
  parseGroupId,
  succeeded,
  type GroupId,
  type Processes,
  type World,
} from "../../../../packages/world/src/index";
import type { DaemonScope } from "../scope/daemon-runtime";
import { ownTask, type Report } from "../scope/task";

const ROW = /^\s*(\d+)\s+(\d+)\s+(\S.*?)\s*$/;

// Linux works a start out from the boot time, which moves by a second as the clock is corrected.
const START_JITTER_MS = 2_000;

type Kept = { readonly id: GroupId; readonly path: string };

const leaderStarts = async (
  { processes, env }: Pick<World, "processes" | "env">,
  ids: readonly GroupId[],
  signal: AbortSignal | null,
): Promise<ReadonlyMap<number, number>> => {
  const listed = await processes.run(
    {
      ...command(
        "ps",
        ["-o", "pid=,pgid=,lstart=", "-p", ids.map((id) => id.pgid).join(",")],
        "/",
      ),
      env: Object.entries({ ...env.vars(), LC_ALL: "C", TZ: "UTC" }),
    },
    signal,
  );
  // Asked only for processes that have ended, ps fails and says nothing.
  if (
    listed.exit.kind === "not-started" ||
    (!succeeded(listed) && listed.stderr.length > 0)
  )
    throw new Error(outputWords(listed));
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
  world: Pick<World, "processes" | "files" | "env">,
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
    const starts = await leaderStarts(
      world,
      left.map((one) => one.id),
      signal,
    );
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
    const started = (await leaderStarts(world, [id], null)).get(id.pgid);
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
