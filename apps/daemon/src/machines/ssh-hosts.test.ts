import { describe, expect, test } from "bun:test";

import {
  fakeEnv,
  memFiles,
  type MemFiles,
} from "../../../../packages/world/src/fake";
import { FileError } from "../../../../packages/world/src/index";
import {
  CONFIG_MISSING,
  CONFIG_TOO_BIG,
  CONFIG_UNREADABLE,
  INCLUDED_MISSING,
  INCLUDED_TOO_BIG,
  INCLUDED_UNREADABLE,
  NO_HOME,
  PATTERN_FOLDER,
  SSH_CONFIG_BYTES,
  SSH_CONFIG_FILES,
  SSH_HOSTS,
  SSH_INCLUDE_DEPTH,
  sshHostsOf,
  TOO_DEEP,
  TOO_MANY_FILES,
  TOO_MANY_HOSTS,
} from "./ssh-hosts";

const HOME = "/home/fern";

const written = async (
  files: MemFiles,
  path: string,
  text: string,
): Promise<void> => {
  await files.createDirAll(path.slice(0, path.lastIndexOf("/")));
  await files.writeAtomic(path, new TextEncoder().encode(text));
};

const homed = (home: string | null) => {
  const env = fakeEnv();
  if (home !== null) env.set("HOME", home);
  return env;
};

const hostsIn = async (
  config: Readonly<Record<string, string>>,
  home: string | null = HOME,
  files: MemFiles = memFiles(),
) => {
  for (const [path, text] of Object.entries(config))
    await written(files, path, text);
  return sshHostsOf({ files, env: homed(home) });
};

const unreadableAt = (files: MemFiles, path: string): MemFiles => ({
  ...files,
  read: async (asked) =>
    asked === path
      ? Promise.reject(new FileError("other", asked, "permission denied"))
      : files.read(asked),
});

describe("the ssh hosts the machine you sit at knows, read from its ssh configuration", () => {
  test("each plain alias is offered once, in the order the file names it, several on one Host line, the keyword in any case and with =", async () => {
    const config = [
      "# my machines",
      "Host devbox",
      "  HostName 10.0.0.2",
      "  User fern",
      "host studio attic",
      "HOST=lab",
      "Host devbox",
      'Host "quoted-box" # the old one',
    ].join("\n");
    expect(await hostsIn({ [`${HOME}/.ssh/config`]: config })).toEqual({
      hosts: ["devbox", "studio", "attic", "lab", "quoted-box"],
      notes: [],
    });
  });

  test("patterns, negations, this machine's own name and what is not a machine's name or a host alias are left out, with no sentence", async () => {
    const config = [
      "Host *",
      "Host *.internal dev?",
      "Host !bastion devbox",
      "Host local",
      "Host fern@studio",
      "Host under_score",
      `Host ${"x".repeat(65)}`,
      "Host -oProxyCommand=x",
    ].join("\n");
    expect(await hostsIn({ [`${HOME}/.ssh/config`]: config })).toEqual({
      hosts: ["devbox"],
      notes: [],
    });
  });

  test("an Include names files relative to ~/.ssh, under ~ and absolute, several on one line, and a pattern in the last part of the name, each read in place", async () => {
    const hosts = await hostsIn({
      [`${HOME}/.ssh/config`]: [
        "Host first",
        "Include work.conf ~/more/extra.conf",
        "Include /etc/ssh/shared.conf",
        "Include config.d/*",
        "Host last",
      ].join("\n"),
      [`${HOME}/.ssh/work.conf`]: "Host work",
      [`${HOME}/more/extra.conf`]: "Host extra",
      "/etc/ssh/shared.conf": "Host shared",
      [`${HOME}/.ssh/config.d/b-lab`]: "Host lab-b",
      [`${HOME}/.ssh/config.d/a-lab`]: "Host lab-a",
    });
    expect(hosts).toEqual({
      hosts: ["first", "work", "extra", "shared", "lab-a", "lab-b", "last"],
      notes: [],
    });
  });

  test("a pattern that matches nothing is no file and no sentence; a pattern in a folder's name is not followed and says so", async () => {
    const hosts = await hostsIn({
      [`${HOME}/.ssh/config`]: [
        "Include nowhere/*",
        "Include */config",
        "Host devbox",
      ].join("\n"),
    });
    expect(hosts).toEqual({ hosts: ["devbox"], notes: [PATTERN_FOLDER] });
  });

  test("a missing ~/.ssh/config is no hosts and a sentence that says it is not there; a daemon with no HOME reads nothing", async () => {
    expect(await hostsIn({})).toEqual({ hosts: [], notes: [CONFIG_MISSING] });
    expect(
      await hostsIn({ [`${HOME}/.ssh/config`]: "Host devbox" }, null),
    ).toEqual({ hosts: [], notes: [NO_HOME] });
    expect(CONFIG_MISSING).toBe(
      "~/.ssh/config is not there, so no ssh hosts are offered.",
    );
  });

  test("an unreadable ~/.ssh/config is no hosts and a sentence that says it could not be read; an included file missing or unreadable is said apart from the hosts the rest names", async () => {
    const files = memFiles();
    await written(files, `${HOME}/.ssh/config`, "Host devbox");
    expect(
      await sshHostsOf({
        files: unreadableAt(files, `${HOME}/.ssh/config`),
        env: homed(HOME),
      }),
    ).toEqual({ hosts: [], notes: [CONFIG_UNREADABLE] });
    const other = memFiles();
    await written(
      other,
      `${HOME}/.ssh/config`,
      ["Include gone.conf locked.conf", "Host devbox"].join("\n"),
    );
    await written(other, `${HOME}/.ssh/locked.conf`, "Host secret-box");
    expect(
      await sshHostsOf({
        files: unreadableAt(other, `${HOME}/.ssh/locked.conf`),
        env: homed(HOME),
      }),
    ).toEqual({
      hosts: ["devbox"],
      notes: [INCLUDED_MISSING, INCLUDED_UNREADABLE],
    });
  });

  test(`a file larger than ${SSH_CONFIG_BYTES} bytes is not read, said apart for the config and for a file it includes`, async () => {
    const big = `Host devbox\n#${"x".repeat(SSH_CONFIG_BYTES)}`;
    expect(await hostsIn({ [`${HOME}/.ssh/config`]: big })).toEqual({
      hosts: [],
      notes: [CONFIG_TOO_BIG],
    });
    expect(
      await hostsIn({
        [`${HOME}/.ssh/config`]: "Include big.conf\nHost studio",
        [`${HOME}/.ssh/big.conf`]: big,
      }),
    ).toEqual({ hosts: ["studio"], notes: [INCLUDED_TOO_BIG] });
    expect(
      await hostsIn({
        [`${HOME}/.ssh/config`]: `Host devbox\n#${"x".repeat(SSH_CONFIG_BYTES - 13)}`,
      }),
    ).toEqual({ hosts: ["devbox"], notes: [] });
  });

  test(`includes are followed ${SSH_INCLUDE_DEPTH} files deep and no deeper, and a file that includes itself ends there`, async () => {
    const chain = Object.fromEntries(
      Array.from({ length: SSH_INCLUDE_DEPTH + 2 }, (_, at) => [
        at === 0 ? `${HOME}/.ssh/config` : `${HOME}/.ssh/c${at}`,
        `Host h${at}\nInclude c${at + 1}`,
      ]),
    );
    expect(await hostsIn(chain)).toEqual({
      hosts: Array.from({ length: SSH_INCLUDE_DEPTH + 1 }, (_, at) => `h${at}`),
      notes: [TOO_DEEP],
    });
    const itself = await hostsIn({
      [`${HOME}/.ssh/config`]: "Host devbox\nInclude config",
    });
    expect(itself).toEqual({ hosts: ["devbox"], notes: [TOO_DEEP] });
  });

  test(`at most ${SSH_CONFIG_FILES} files are read and at most ${SSH_HOSTS} hosts offered, each bound with its sentence`, async () => {
    const many = Object.fromEntries([
      [`${HOME}/.ssh/config`, "Include parts/*"],
      ...Array.from({ length: SSH_CONFIG_FILES + 3 }, (_, at) => [
        `${HOME}/.ssh/parts/p${String(at).padStart(2, "0")}`,
        `Host part${at}`,
      ]),
    ]);
    const read = await hostsIn(many);
    expect([read.hosts.length, read.hosts.at(-1), read.notes]).toEqual([
      SSH_CONFIG_FILES - 1,
      `part${SSH_CONFIG_FILES - 2}`,
      [TOO_MANY_FILES],
    ]);
    const crowded = await hostsIn({
      [`${HOME}/.ssh/config`]: `Host ${Array.from({ length: SSH_HOSTS + 5 }, (_, at) => `box${at}`).join(" ")}`,
    });
    expect([crowded.hosts.length, crowded.hosts.at(-1), crowded.notes]).toEqual(
      [SSH_HOSTS, `box${SSH_HOSTS - 1}`, [TOO_MANY_HOSTS]],
    );
  });

  test("nothing but the aliases leaves the read: no host name, user, key or path the file holds", async () => {
    const read = await hostsIn({
      [`${HOME}/.ssh/config`]: [
        "Host devbox",
        "  HostName 10.0.0.2",
        "  User fern",
        "  IdentityFile ~/.ssh/id_devbox",
        "Include gone.conf",
      ].join("\n"),
    });
    const said = JSON.stringify(read);
    expect(
      ["10.0.0.2", "fern", "id_devbox", "gone.conf"].filter((word) =>
        said.includes(word),
      ),
    ).toEqual([]);
  });
});
