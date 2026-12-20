import {
  command,
  succeeded,
  type World,
} from "../../../../packages/world/src/index";
import type { Fetch, Fetched } from "./index";

type Pairs = readonly (readonly [string, string])[];

const OWN: Pairs = [
  ["LC_ALL", "C"],
  ["GIT_TERMINAL_PROMPT", "0"],
  ["GIT_CONFIG_NOSYSTEM", "1"],
  ["GIT_CONFIG_GLOBAL", "/dev/null"],
];

export const GIT_TRANSPORTS = "https:ssh";

const NOT_ALLOWED = /transport '[^']*' not allowed/;

const lastLine = (bytes: Uint8Array): string =>
  new TextDecoder().decode(bytes).trim().split("\n").at(-1) ?? "";

export const gitFetch =
  (
    world: Pick<World, "processes" | "files" | "ids">,
    scratch: string,
    reach: () => Pairs,
    transports: string,
  ): Fetch =>
  async (address, revision, signal): Promise<Fetched> => {
    const folder = `${scratch}/${world.ids.mint()}`;
    const git = (args: readonly string[], cwd: string) =>
      world.processes.run(
        {
          ...command("git", args, cwd),
          env: [...reach(), ...OWN, ["GIT_ALLOW_PROTOCOL", transports]],
        },
        signal,
      );
    const gone = async (why: string): Promise<Fetched> => {
      await world.files.remove(folder);
      return { kind: "refused", why };
    };
    await world.files.createDirAll(scratch);
    const cloned = await git(
      ["clone", "--quiet", "--no-checkout", "--", address, folder],
      scratch,
    );
    if (!succeeded(cloned))
      return gone(
        NOT_ALLOWED.test(lastLine(cloned.stderr))
          ? `${address} is not an https or ssh address: Tend fetches a plugin's git address over https or ssh only`
          : `${address} could not be fetched: ${lastLine(cloned.stderr)}`,
      );
    const checked = await git(
      ["checkout", "--quiet", "--detach", revision ?? "HEAD"],
      folder,
    );
    if (!succeeded(checked))
      return gone(
        `${address} holds no commit ${revision ?? "HEAD"}: ${lastLine(checked.stderr)}`,
      );
    const named = await git(["rev-parse", "HEAD"], folder);
    if (!succeeded(named))
      return gone(
        `${address} could not name the commit it checked out: ${lastLine(named.stderr)}`,
      );
    return {
      kind: "fetched",
      folder,
      revision: new TextDecoder().decode(named.stdout).trim(),
      done: () => world.files.remove(folder),
    };
  };
