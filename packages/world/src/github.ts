import { succeeded, type World } from "./index";

export type Origins = {
  readonly web: string;
  readonly ssh: string;
  readonly cli: string;
};

export const GITHUB: Origins = {
  web: "https://github.com",
  ssh: "github.com",
  cli: "gh",
};

export type GithubRepository = {
  readonly owner: string;
  readonly name: string;
  readonly by: "web" | "ssh";
  readonly address: string;
};

const literal = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

const NAMED = "([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+?)(?:\\.git)?/?$";

const USER = "[^@/:\\s]+@";

const schemeOf = (web: string): readonly [string, string] => {
  const at = web.indexOf("://") + "://".length;
  return [web.slice(0, at), web.slice(at)];
};

const formsOf = (
  origins: Origins,
): readonly (readonly [RegExp, GithubRepository["by"]])[] => {
  const [scheme, host] = schemeOf(origins.web);
  return [
    [
      new RegExp(
        `^${literal(scheme)}(?:${USER})?${literal(host)}/${NAMED}`,
        "i",
      ),
      "web",
    ],
    [new RegExp(`^git@${literal(origins.ssh)}:${NAMED}`, "i"), "ssh"],
    [new RegExp(`^ssh://git@${literal(origins.ssh)}/${NAMED}`, "i"), "ssh"],
  ];
};

const keptAddress = (
  origins: Origins,
  address: string,
  by: GithubRepository["by"],
): string => {
  const [scheme] = schemeOf(origins.web);
  return by === "web"
    ? address.replace(new RegExp(`^(${literal(scheme)})${USER}`, "i"), "$1")
    : address;
};

export const githubRepositoryOf = (
  origins: Origins,
  address: string,
): GithubRepository | null => {
  const asked = address.trim();
  for (const [form, by] of formsOf(origins)) {
    const found = form.exec(asked);
    if (found !== null)
      return {
        owner: found[1]!,
        name: found[2]!,
        by,
        address: keptAddress(origins, asked, by),
      };
  }
  return null;
};

const PROJECT = new RegExp(
  `^(?:(?:https?|ssh|git)://(?:[^/@\\s]+@)?(?:www\\.)?${literal(GITHUB.ssh)}/|(?:${USER})?${literal(GITHUB.ssh)}:)${NAMED}`,
  "i",
);

export const githubProjectOf = (
  address: string,
): Pick<GithubRepository, "owner" | "name"> | null => {
  const found = PROJECT.exec(address.trim());
  return found ? { owner: found[1]!, name: found[2]! } : null;
};

export const githubProjectAt = async (
  world: World,
  address: string,
  signal: AbortSignal,
): Promise<ReturnType<typeof githubProjectOf> | "delayed"> => {
  if (!address.startsWith("/")) return githubProjectOf(address);
  const folder = address.replace(/\/+$/, "") || "/";
  const env = ["PATH", "HOME"].flatMap((name) => {
    const value = world.env.var(name);
    return value === null ? [] : [[name, value] as const];
  });
  const limit = new AbortController();
  const timer = world.clock.setTimeout(() => limit.abort(), 10_000);
  try {
    const output = await world.processes.run(
      {
        program: "git",
        args: ["-C", folder, "remote", "get-url", "origin"],
        cwd: folder,
        env: [
          ...env,
          [
            "GIT_CEILING_DIRECTORIES",
            folder.slice(0, folder.lastIndexOf("/")) || "/",
          ],
        ],
        stdin: new Uint8Array(),
      },
      AbortSignal.any([signal, limit.signal]),
    );
    if (limit.signal.aborted) return "delayed";
    return succeeded(output)
      ? githubProjectOf(new TextDecoder().decode(output.stdout))
      : null;
  } catch (error) {
    if (limit.signal.aborted) return "delayed";
    throw error;
  } finally {
    world.clock.clearTimeout(timer);
  }
};
