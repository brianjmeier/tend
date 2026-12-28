import { within, type World } from "../../../../world/src/index";
import type { Place } from "./place";
import { isThere, under } from "./reading";

const BELOW = [
  ":(glob)*/**/.claude/skills/*/SKILL.md",
  ":(glob)*/**/CLAUDE.md",
  ":(glob)*/**/CLAUDE.local.md",
  ":(glob)*/**/.claude/rules/**/*.md",
  ":(glob).claude/hooks/**",
];

const LIST_AT_MOST = 4 * 1024 * 1024;

export type Held = {
  /** The words and skills in the folders below, or null where git cannot say. */
  readonly below: readonly string[] | null;
  /** The files among the project's own hooks, as far as git can say. */
  readonly hooks: readonly string[];
};

const NOTHING: Held = { below: null, hooks: [] };

/** How long git may take. Whoever needs it goes on without what it holds. */
export const GIT_WITHIN_MS = 5_000;

const listed = async (
  { env, files, processes }: Pick<World, "env" | "files" | "processes">,
  { cwd, root }: Place,
  signal: AbortSignal,
): Promise<Held> => {
  if (!(await isThere(files, under(root, ".git")))) return NOTHING;
  const { exit, stdout } = await processes.run(
    {
      program: "git",
      args: [
        ...["-c", "core.fsmonitor=false", "-c", "core.untrackedCache=false"],
        ...["ls-files", "-z", "--cached", "--", ...BELOW],
      ],
      cwd,
      env: [
        ["PATH", env.var("PATH") ?? "/usr/bin:/bin"],
        ["LC_ALL", "C"],
        ["GIT_CONFIG_NOSYSTEM", "1"],
        ["GIT_CONFIG_GLOBAL", "/dev/null"],
        ["GIT_OPTIONAL_LOCKS", "0"],
      ],
      stdin: new Uint8Array(),
    },
    signal,
  );
  if (exit.kind !== "code" || exit.code !== 0 || stdout.length >= LIST_AT_MOST)
    return NOTHING;
  const all = new TextDecoder().decode(stdout).split("\0").filter(Boolean);
  const isHook = (path: string): boolean => path.startsWith(".claude/hooks/");
  return {
    below: all.filter((path) => !isHook(path)),
    hooks: all.filter(isHook),
  };
};

/** What git holds, by its own list, without a look into the folders. It never fails, and never takes longer than it may. */
export const heldByGit = (
  world: Pick<World, "clock" | "env" | "files" | "processes">,
  place: Place,
  stop: AbortSignal,
): Promise<Held> =>
  within(
    world.clock,
    GIT_WITHIN_MS,
    listed(world, place, stop).catch(() => NOTHING),
    () => NOTHING,
  );
