import { describe, expect, test } from "bun:test";

import {
  appCredential,
  daemonPlace,
  installedTendFolders,
  launchAgentOf,
  installForCheckout as placedForCheckout,
  installForHome as placedForHome,
  installUnder,
  KEY_FOLDERS,
  leaseCredential,
  phoneDir,
  programPlace,
  secretsDir,
  SOCKET_BYTES,
  stateDir,
  systemdUnitOf,
  type Install,
  type Placed,
  type System,
} from "./install";

const HOME = "/Users/someone";
const FORTY = `/Users/${"p".repeat(33)}`;

const placed = (answer: Placed): Install => {
  if (answer.kind === "refused") throw new Error(answer.why);
  return answer.install;
};
const installForHome = (home: string, system: System): Install =>
  placed(placedForHome(home, system));
const installForCheckout = (
  home: string,
  checkout: string,
  system: System,
): Install => placed(placedForCheckout(home, checkout, system));
const SYSTEMS: readonly System[] = ["macos", "other"];

const pathsOf = (install: Install): string[] => [
  install.dataDir,
  install.worktrees,
  install.socket,
  install.linkSocket,
  stateDir(install),
  appCredential(install),
];
const inside = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(`${folder}/`);
const overlaps = (a: Install, b: Install): boolean =>
  pathsOf(a).some((one) =>
    pathsOf(b).some((other) => inside(one, other) || inside(other, one)),
  );

describe("an install", () => {
  for (const system of SYSTEMS) {
    test(`two installs derived from two checkout paths share no directory, socket or port with each other or with the person's (${system})`, () => {
      const person = installForHome(HOME, system);
      const one = installForCheckout(HOME, "/Users/someone/dev/tend", system);
      const two = installForCheckout(
        HOME,
        "/Users/someone/.t3/worktrees/tend/other",
        system,
      );
      for (const [a, b] of [
        [one, two],
        [one, person],
        [two, person],
      ] as const) {
        expect(overlaps(a, b)).toBe(false);
        expect(a.ports.gateway).not.toBe(b.ports.gateway);
        expect(a.bundleId).not.toBe(b.bundleId);
      }
    });

    test(`no derived install names a path under ~/.config/tend, the person's daily app (${system})`, () => {
      const installs = [
        installForHome(HOME, system),
        installForCheckout(HOME, "/Users/someone/dev/tend", system),
        installForCheckout(HOME, `${HOME}/.config/tend`, system),
        installUnder(`${HOME}/scratch`),
      ];
      const paths = installs.flatMap(pathsOf);
      expect(
        paths.filter((path) => inside(path, `${HOME}/.config/tend`)),
      ).toEqual([]);
    });

    test(`nothing an install derives for a home folder names the installed Tend, dev.michiadas.tend, or sits in one of its folders (${system})`, () => {
      const installs = [
        installForHome(HOME, system),
        installForCheckout(HOME, "/Users/someone/dev/tend", system),
      ];
      const words = installs.flatMap((install) => [
        install.bundleId,
        ...pathsOf(install),
      ]);
      expect(words.filter((word) => word.includes("michiadas"))).toEqual([]);
      expect(
        words.filter((word) =>
          installedTendFolders(HOME).some((folder) => inside(word, folder)),
        ),
      ).toEqual([]);
    });

    test(`the person's install is dev.tend, with the socket daemon.sock and the link socket link.sock in its data folder (${system})`, () => {
      const install = installForHome(HOME, system);
      expect([install.bundleId, install.socket, install.linkSocket]).toEqual([
        "dev.tend",
        `${install.dataDir}/daemon.sock`,
        `${install.dataDir}/link.sock`,
      ]);
    });

    test(`the worktree root has no dot-folder below the home folder (${system})`, () => {
      for (const install of [
        installForHome(HOME, system),
        installForCheckout(HOME, "/Users/someone/dev/tend", system),
      ]) {
        expect(
          install.worktrees
            .slice(HOME.length + 1)
            .split("/")
            .filter((part) => part.startsWith(".")),
        ).toEqual([]);
      }
    });
  }

  test("the installed Tend's folders are the same four on every system", () => {
    expect(installedTendFolders(HOME)).toEqual([
      `${HOME}/.config/tend`,
      `${HOME}/Library/Application Support/dev.michiadas.tend`,
      `${HOME}/.local/share/dev.michiadas.tend`,
      `${HOME}/.local/state/tend`,
    ]);
  });

  test("a checkout derives the same install every time", () => {
    expect(
      installForCheckout(HOME, "/Users/someone/dev/tend", "macos"),
    ).toEqual(installForCheckout(HOME, "/Users/someone/dev/tend", "macos"));
  });

  test("a development build's gateway sits away from both installed apps', in 20000-29999", () => {
    const gateway = installForCheckout(HOME, "/Users/someone/dev/tend", "macos")
      .ports.gateway;
    expect(gateway >= 20_000 && gateway < 30_000).toBe(true);
  });

  test("worktrees sit inside the data folder on macOS, and in ~/tend-worktrees/<bundle> elsewhere with data under ~/.local/share", () => {
    const mac = installForHome(HOME, "macos");
    const other = installForHome(HOME, "other");
    expect(mac.worktrees).toBe(`${mac.dataDir}/worktrees`);
    expect([other.dataDir, other.worktrees]).toEqual([
      `${HOME}/.local/share/dev.tend`,
      `${HOME}/tend-worktrees/dev.tend`,
    ]);
  });

  test("an install under a folder keeps every path inside it, with a port the system chooses that never faces the network", () => {
    const under = installUnder("/tmp/run-1");
    expect(pathsOf(under).every((path) => inside(path, "/tmp/run-1"))).toBe(
      true,
    );
    expect(under.ports).toEqual({ gateway: 0, onNetwork: false });
  });

  test("the daemon's folder is dev.tend under Application Support on a Mac and under ~/.local/share elsewhere, with both sockets and the app's credential inside it", () => {
    const mac = installForHome(HOME, "macos");
    const other = installForHome(HOME, "other");
    expect([mac.dataDir, mac.socket, mac.linkSocket]).toEqual([
      `${HOME}/Library/Application Support/dev.tend`,
      `${HOME}/Library/Application Support/dev.tend/daemon.sock`,
      `${HOME}/Library/Application Support/dev.tend/link.sock`,
    ]);
    expect([other.dataDir, other.socket, other.linkSocket]).toEqual([
      `${HOME}/.local/share/dev.tend`,
      `${HOME}/.local/share/dev.tend/daemon.sock`,
      `${HOME}/.local/share/dev.tend/link.sock`,
    ]);
    expect([appCredential(mac), appCredential(other)]).toEqual([
      `${mac.dataDir}/credentials/app`,
      `${other.dataDir}/credentials/app`,
    ]);
  });

  test("a home of forty characters keeps both sockets inside the 104 bytes a socket's path may hold, on both systems", () => {
    expect(FORTY.length).toBe(40);
    for (const system of SYSTEMS) {
      const install = installForHome(FORTY, system);
      expect(
        [install.socket, install.linkSocket].every(
          (socket) => new TextEncoder().encode(socket).length < SOCKET_BYTES,
        ),
      ).toBe(true);
    }
  });

  test("a home that makes a socket's path longer than 104 bytes is refused in words naming the socket and its length", () => {
    const long = `/Users/${"x".repeat(60)}`;
    const socket = `${long}/Library/Application Support/dev.tend/daemon.sock`;
    expect(placedForHome(long, "macos")).toEqual({
      kind: "refused",
      why: `the daemon's socket would be ${socket}, ${socket.length} bytes, and a socket's path holds fewer than 104: this home folder is too long for Tend to keep its sockets in`,
    });
  });

  test("the state folder is inside the data folder, and the app's credential in a folder beside the socket", () => {
    const install = installForHome(HOME, "macos");
    expect(stateDir(install)).toBe(`${install.dataDir}/state`);
    expect(appCredential(install)).toBe(`${install.dataDir}/credentials/app`);
  });
});

test("every place Tend keeps one of its own keys in lies in a key folder", () => {
  const install = installForHome(HOME, "macos");
  const places = [
    appCredential(install),
    leaseCredential(install.dataDir),
    secretsDir(install.dataDir),
    phoneDir(install.dataDir),
  ];
  expect(
    places.map(
      (place) => place.slice(install.dataDir.length + 1).split("/")[0],
    ),
  ).toEqual(["credentials", "credentials", "secrets", "phone"]);
  expect(KEY_FOLDERS).toEqual(["credentials", "secrets", "phone"]);
});

describe("where the window finds the daemon, and the launch agent that keeps it", () => {
  test("the place the window reads names the data folder from the home folder, and the socket and the credential inside it, and gives back the person's install", () => {
    const place = daemonPlace("macos");
    expect(place).toEqual({
      data: "Library/Application Support/dev.tend",
      socket: "daemon.sock",
      credential: "credentials/app",
      worktrees: "Library/Application Support/dev.tend/worktrees",
      log: "Library/Logs/dev.tend/daemon.log",
    });
    const mac = installForHome(HOME, "macos");
    expect([
      `${HOME}/${place.data}`,
      `${HOME}/${place.data}/${place.socket}`,
      `${HOME}/${place.data}/${place.credential}`,
    ]).toEqual([mac.dataDir, mac.socket, appCredential(mac)]);
    const under = installUnder("/tmp/u");
    expect([`/tmp/u/${place.socket}`, `/tmp/u/${place.credential}`]).toEqual([
      under.socket,
      appCredential(under),
    ]);
    expect(`${HOME}/${daemonPlace("other").data}`).toBe(
      installForHome(HOME, "other").dataDir,
    );
  });

  test("the launch agent is dev.tend.daemon in the person's LaunchAgents, logging to Logs/dev.tend, and never the installed Tend's label or folders", () => {
    const agent = launchAgentOf(HOME);
    expect(agent).toEqual({
      label: "dev.tend.daemon",
      plist: `${HOME}/Library/LaunchAgents/dev.tend.daemon.plist`,
      logs: `${HOME}/Library/Logs/dev.tend`,
      log: `${HOME}/Library/Logs/dev.tend/daemon.log`,
    });
    expect(agent.label).not.toBe("dev.michiadas.tend.daemon");
    expect(
      [agent.plist, agent.logs, agent.log].filter(
        (path) =>
          path.includes("michiadas") ||
          installedTendFolders(HOME).some((folder) => inside(path, folder)),
      ),
    ).toEqual([]);
  });

  test("the Linux systemd user unit lives in ~/.config/systemd/user with XDG app, bin, desktop and state paths", () => {
    const unit = systemdUnitOf("/home/someone");
    expect(unit).toEqual({
      name: "dev.tend.daemon.service",
      unit: "/home/someone/.config/systemd/user/dev.tend.daemon.service",
      logs: "/home/someone/.local/state/dev.tend",
      log: "/home/someone/.local/state/dev.tend/daemon.log",
      appDir: "/home/someone/.local/lib/dev.tend/app",
      bin: "/home/someone/.local/bin/tend",
      desktop: "/home/someone/.local/share/applications/dev.tend.desktop",
    });
    expect(
      [
        unit.unit,
        unit.logs,
        unit.log,
        unit.appDir,
        unit.bin,
        unit.desktop,
      ].filter((path) =>
        installedTendFolders("/home/someone").some((folder) =>
          inside(path, folder),
        ),
      ),
    ).toEqual([]);
  });
});

describe("where Tend's program is placed on a machine", () => {
  test("each build in its own folder under ~/.local/lib/dev.tend, outside the daemon's own folder, with its program, its code folder and the one log beside the builds", () => {
    expect(programPlace("/home/some one", "abc1234-dirty")).toEqual({
      root: "/home/some one/.local/lib/dev.tend",
      folder: "/home/some one/.local/lib/dev.tend/abc1234-dirty",
      program: "/home/some one/.local/lib/dev.tend/abc1234-dirty/tend-daemon",
      code: "/home/some one/.local/lib/dev.tend/abc1234-dirty/code",
      log: "/home/some one/.local/lib/dev.tend/daemon.log",
    });
    for (const system of ["macos", "other"] as const)
      expect(
        installForHome("/home/some one", system).dataDir.startsWith(
          programPlace("/home/some one", "abc1234").root,
        ),
      ).toBe(false);
  });
});
