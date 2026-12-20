import { describe, expect, test } from "bun:test";

import {
  RoleId,
  TendyId,
  type From,
  type GardenRepository,
} from "../../protocol/src/index";
import { fixture } from "./fake";
import type { Data } from "./index";
import {
  repositoryLineOf,
  repositoryName,
  repositoryNeeded,
  spawnRepositoryOf,
} from "./repository";

const JUNIPER = TendyId.spelled("t-juniper");
const MOSS = TendyId.spelled("t-moss");
const REED = TendyId.spelled("t-reed");
const GONE = TendyId.spelled("t-gone");
const EMBER = TendyId.spelled("t-ember");
const BUILDER = RoleId.spelled("builder");
const PLAN = RoleId.spelled("plan");

const NONE: From = { kind: "default" };
const at = (garden: TendyId): From => ({ kind: "chosen", at: garden });

const kept = (
  garden: TendyId,
  repository: string,
  from: From,
  above: From,
): GardenRepository => ({ garden, repository, from, above });

const withRepositories = (
  ...repositories: readonly GardenRepository[]
): Data => ({ ...fixture(), repositories });

describe("the repository line on a garden's board", () => {
  const TEND = "/Users/you/code/tend";
  const SHELF = "git@github.com:you/shelf.git";

  test("chosen here it holds the repository as the garden's own and the one it would take without it: the repository above, or at Home, which has nothing above it, none", () => {
    const data = withRepositories(
      kept(JUNIPER, TEND, at(JUNIPER), NONE),
      kept(MOSS, SHELF, at(MOSS), at(JUNIPER)),
    );
    expect([
      repositoryLineOf(data, JUNIPER),
      repositoryLineOf(data, MOSS),
    ]).toEqual([
      {
        garden: JUNIPER,
        value: TEND,
        from: null,
        own: TEND,
        above: "",
        title: "The repository Home's Tendies work in",
        where: "the machine you sit at",
      },
      {
        garden: MOSS,
        value: SHELF,
        from: null,
        own: SHELF,
        above: TEND,
        title: "The repository Moss's Tendies work in",
        where: "the machine you sit at",
      },
    ]);
  });

  test("from a garden above it names that garden, Home by its name, holds none of its own, and would take that garden's", () => {
    const data = withRepositories(
      kept(JUNIPER, TEND, at(JUNIPER), NONE),
      kept(MOSS, SHELF, at(MOSS), at(JUNIPER)),
      kept(REED, SHELF, at(MOSS), at(MOSS)),
      kept(EMBER, TEND, at(JUNIPER), at(JUNIPER)),
    );
    expect([
      repositoryLineOf(data, EMBER),
      repositoryLineOf(data, REED),
    ]).toMatchObject([
      { from: "from Home", own: null, above: TEND },
      { from: "from Moss", own: null, above: SHELF },
    ]);
  });

  test("with none chosen anywhere it holds no repository; a garden it holds nothing for has no line", () => {
    const data = withRepositories(kept(MOSS, "", NONE, NONE));
    expect([
      repositoryLineOf(data, MOSS),
      repositoryLineOf(data, GONE),
    ]).toEqual([
      {
        garden: MOSS,
        value: "",
        from: null,
        own: null,
        above: "",
        title: "The repository Moss's Tendies work in",
        where: "the machine you sit at",
      },
      null,
    ]);
  });

  test("for a garden hosted on another machine it reads the same, and while the garden above is not heard from the one it would take is not known", () => {
    const inherited = withRepositories(
      kept(JUNIPER, TEND, at(JUNIPER), NONE),
      kept(EMBER, TEND, at(JUNIPER), at(JUNIPER)),
    );
    const own = withRepositories(
      kept(EMBER, SHELF, at(EMBER), { kind: "unheard", at: JUNIPER }),
    );
    expect(fixture().tendies.find((one) => one.id === EMBER)?.machine).toBe(
      "devbox",
    );
    expect([
      repositoryLineOf(inherited, EMBER),
      repositoryLineOf(own, EMBER),
    ]).toEqual([
      {
        garden: EMBER,
        value: TEND,
        from: "from Home",
        own: null,
        above: TEND,
        title: "The repository Poppy's Tendies work in",
        where: "devbox",
      },
      {
        garden: EMBER,
        value: SHELF,
        from: null,
        own: SHELF,
        above: null,
        title: "The repository Poppy's Tendies work in",
        where: "devbox",
      },
    ]);
  });
});

describe("the repository the Spawn dialog asks for", () => {
  const TEND = "/Users/you/code/tend";
  const MONOREPO = "/home/you/monorepo";

  test("a role that works in a folder asks for none", () => {
    const data = withRepositories(kept(MOSS, "", NONE, NONE));
    expect(
      spawnRepositoryOf(data, MOSS, { machine: "local", role: PLAN }),
    ).toEqual({ kind: "folder" });
  });

  test("a role that works in a worktree, where the garden resolves to a repository on the machine chosen, says which repository the worktree is of", () => {
    const data = withRepositories(kept(MOSS, TEND, at(JUNIPER), at(JUNIPER)));
    expect(
      spawnRepositoryOf(data, MOSS, { machine: "local", role: BUILDER }),
    ).toEqual({ kind: "worktree", words: `Works in a worktree of ${TEND}` });
  });

  test("where the garden resolves to none it asks for a folder, and Spawn waits until one is given", () => {
    const data = withRepositories(kept(MOSS, "", NONE, NONE));
    const asked = spawnRepositoryOf(data, MOSS, {
      machine: "local",
      role: BUILDER,
    });
    expect([
      asked,
      spawnRepositoryOf(data, JUNIPER, { machine: "local", role: BUILDER }),
    ]).toEqual([
      {
        kind: "asks",
        words:
          "Moss has no repository yet: choose the folder this Tendy works in.",
      },
      {
        kind: "asks",
        words:
          "Home has no repository yet: choose the folder this Tendy works in.",
      },
    ]);
    expect([
      repositoryNeeded(asked, false),
      repositoryNeeded(asked, true),
      repositoryNeeded({ kind: "folder" }, false),
    ]).toEqual([true, false, false]);
  });

  test("a folder chosen on another machine is never offered: a garden's own or one from above it asks for a folder on the machine chosen, naming where the repository is", () => {
    const own = withRepositories(kept(EMBER, MONOREPO, at(EMBER), at(JUNIPER)));
    const inherited = withRepositories(
      kept(EMBER, TEND, at(JUNIPER), at(JUNIPER)),
    );
    expect([
      spawnRepositoryOf(own, EMBER, { machine: "local", role: BUILDER }),
      spawnRepositoryOf(own, EMBER, { machine: "devbox", role: BUILDER }),
      spawnRepositoryOf(inherited, EMBER, { machine: "devbox", role: BUILDER }),
    ]).toEqual([
      {
        kind: "asks",
        words: `Poppy's repository ${MONOREPO} is on devbox: choose a folder on this machine.`,
      },
      { kind: "worktree", words: `Works in a worktree of ${MONOREPO}` },
      {
        kind: "asks",
        words: `Poppy's repository ${TEND} is on this machine: choose a folder on devbox.`,
      },
    ]);
  });

  test("a file address or a path not from the root is a folder of the machine it was chosen on, so it is not offered on another", () => {
    const words = (repository: string) =>
      spawnRepositoryOf(
        withRepositories(kept(EMBER, repository, at(EMBER), NONE)),
        EMBER,
        { machine: "local", role: BUILDER },
      );
    expect(["file:///home/you/monorepo", "~/monorepo"].map(words)).toEqual([
      {
        kind: "asks",
        words:
          "Poppy's repository file:///home/you/monorepo is on devbox: choose a folder on this machine.",
      },
      {
        kind: "asks",
        words:
          "Poppy's repository ~/monorepo is on devbox: choose a folder on this machine.",
      },
    ]);
  });

  test("an address git fetches from is offered on every machine", () => {
    const offered = (repository: string) =>
      spawnRepositoryOf(
        withRepositories(kept(EMBER, repository, at(EMBER), NONE)),
        EMBER,
        { machine: "local", role: BUILDER },
      );
    const addresses = [
      "git@github.com:you/shelf.git",
      "https://github.com/you/shelf.git",
      "ssh://git.example/shelf.git",
    ];
    expect(addresses.map(offered)).toEqual(
      addresses.map((one) => ({
        kind: "worktree",
        words: `Works in a worktree of ${one}`,
      })),
    );
  });
});

describe("a repository's name", () => {
  test("is its last folder, or the repository an address names, without .git or a closing slash", () => {
    expect(
      [
        "/Users/you/code/tend",
        "/Users/you/code/tend/",
        "/srv/git/shelf.git",
        "git@github.com:you/shelf.git",
        "https://github.com/you/shelf.git",
        "file:///srv/remote.git",
        "git@host:shelf",
      ].map(repositoryName),
    ).toEqual(["tend", "tend", "shelf", "shelf", "shelf", "remote", "shelf"]);
  });
});
