export type System = "macos" | "other";

export type Ports = {
  readonly gateway: number;
  readonly onNetwork: boolean;
};

export type Version = {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
};

export const VERSION_PIN = "0.1.0";

const pinned = (text: string): Version => {
  const [major, minor, patch] = text.split(".").map(Number);
  return { major: major!, minor: minor!, patch: patch! };
};

export const PINNED: Version = pinned(VERSION_PIN);

export type Install = {
  readonly bundleId: string;
  readonly dataDir: string;
  readonly worktrees: string;
  readonly socket: string;
  readonly linkSocket: string;
  readonly ports: Ports;
  readonly version: Version;
};

export type Placed =
  | { readonly kind: "placed"; readonly install: Install }
  | { readonly kind: "refused"; readonly why: string };

export const SOCKET_BYTES = 104;

const BUNDLE = "dev.tend";
const SOCKET = "daemon.sock";
const LINK_SOCKET = "link.sock";
const CREDENTIALS = "credentials";
const SECRETS = "secrets";
const PHONE = "phone";
const CREDENTIAL = `${CREDENTIALS}/app`;
export const KEY_FOLDERS: readonly string[] = [CREDENTIALS, SECRETS, PHONE];

const PERSON_GATEWAY = 7520;
const CHECKOUT_GATEWAYS = { first: 20_000, count: 10_000 };

const WORD = (1n << 64n) - 1n;

const fnv1a = (text: string): bigint =>
  [...new TextEncoder().encode(text)].reduce(
    (hash, byte) => ((hash ^ BigInt(byte)) * 0x100000001b3n) & WORD,
    0xcbf29ce484222325n,
  );

const tooLong = (socket: string): boolean =>
  new TextEncoder().encode(socket).length >= SOCKET_BYTES;

const dataOf = (bundle: string, system: System): string =>
  system === "macos"
    ? `Library/Application Support/${bundle}`
    : `.local/share/${bundle}`;

const worktreesOf = (bundle: string, system: System): string =>
  system === "macos"
    ? `${dataOf(bundle, system)}/worktrees`
    : `tend-worktrees/${bundle}`;

const logsOf = (system: System): string =>
  system === "macos" ? `Library/Logs/${BUNDLE}` : `.local/state/${BUNDLE}`;

const named = (
  home: string,
  bundle: string,
  gateway: number,
  system: System,
): Placed => {
  const dataDir = `${home}/${dataOf(bundle, system)}`;
  const install: Install = {
    bundleId: bundle,
    dataDir,
    worktrees: `${home}/${worktreesOf(bundle, system)}`,
    socket: `${dataDir}/${SOCKET}`,
    linkSocket: `${dataDir}/${LINK_SOCKET}`,
    ports: { gateway, onNetwork: true },
    version: PINNED,
  };
  const long = [install.socket, install.linkSocket].find(tooLong);
  if (long === undefined) return { kind: "placed", install };
  const bytes = new TextEncoder().encode(long).length;
  return {
    kind: "refused",
    why: `the daemon's socket would be ${long}, ${bytes} bytes, and a socket's path holds fewer than ${SOCKET_BYTES}: this home folder is too long for Tend to keep its sockets in`,
  };
};

export const installForHome = (home: string, system: System): Placed =>
  named(home, BUNDLE, PERSON_GATEWAY, system);

export const installForCheckout = (
  home: string,
  checkout: string,
  system: System,
): Placed => {
  const hash = fnv1a(checkout);
  const gateway =
    CHECKOUT_GATEWAYS.first +
    (Number(hash & 0xffffn) % CHECKOUT_GATEWAYS.count);
  return named(
    home,
    `${BUNDLE}.dev-${hash.toString(16).padStart(16, "0")}`,
    gateway,
    system,
  );
};

export const installUnder = (dir: string): Install => ({
  bundleId: BUNDLE,
  dataDir: dir,
  worktrees: `${dir}/worktrees`,
  socket: `${dir}/${SOCKET}`,
  linkSocket: `${dir}/${LINK_SOCKET}`,
  ports: { gateway: 0, onNetwork: false },
  version: PINNED,
});

export const installedTendFolders = (home: string): readonly string[] => [
  `${home}/.config/tend`,
  `${home}/Library/Application Support/dev.michiadas.tend`,
  `${home}/.local/share/dev.michiadas.tend`,
  `${home}/.local/state/tend`,
];

export const stateDir = (install: Install): string =>
  `${install.dataDir}/state`;

export const appCredential = (install: Install): string =>
  `${install.dataDir}/${CREDENTIAL}`;

export const leaseCredential = (dataDir: string): string =>
  `${dataDir}/${CREDENTIALS}/leasehold`;

export const phoneDir = (dataDir: string): string => `${dataDir}/${PHONE}`;

/** The one profile the hidden browser that draws boards writes. */
export const browserDir = (dataDir: string): string => `${dataDir}/browser`;

const RUN_VALUES = /\/\.?run-[^/]+\.env(?:\.[^/]+)?$/;

export const secretsDir = (dataDir: string): string => `${dataDir}/${SECRETS}`;

export const runValues = (dataDir: string, run: string): string =>
  `${secretsDir(dataDir)}/${run}.env`;

export const isRunValues = (path: string): boolean => RUN_VALUES.test(path);

export type DaemonPlace = {
  readonly data: string;
  readonly socket: string;
  readonly credential: string;
  readonly worktrees: string;
  readonly log: string;
};

export const daemonPlace = (system: System): DaemonPlace => ({
  data: dataOf(BUNDLE, system),
  socket: SOCKET,
  credential: CREDENTIAL,
  worktrees: worktreesOf(BUNDLE, system),
  log: `${logsOf(system)}/daemon.log`,
});

/** Starts a program, and all it starts, at the priority launchd gives a Standard job. */
export const UTILITY = ["/usr/sbin/taskpolicy", "-c", "utility"] as const;

/** Succeeds where a program can be started that way. */
export const UTILITY_TRIAL = [...UTILITY, "/usr/bin/true"] as const;

export type LaunchAgent = {
  readonly label: string;
  readonly plist: string;
  readonly logs: string;
  readonly log: string;
};

export const launchAgentOf = (home: string): LaunchAgent => {
  const label = `${BUNDLE}.daemon`;
  const logs = `${home}/${logsOf("macos")}`;
  return {
    label,
    plist: `${home}/Library/LaunchAgents/${label}.plist`,
    logs,
    log: `${logs}/daemon.log`,
  };
};

export type SystemdUnit = {
  readonly name: string;
  readonly unit: string;
  readonly logs: string;
  readonly log: string;
  readonly appDir: string;
  readonly bin: string;
  readonly desktop: string;
};

export const systemdUnitOf = (home: string): SystemdUnit => {
  const name = `${BUNDLE}.daemon.service`;
  const logs = `${home}/${logsOf("other")}`;
  return {
    name,
    unit: `${home}/.config/systemd/user/${name}`,
    logs,
    log: `${logs}/daemon.log`,
    appDir: `${home}/.local/lib/${BUNDLE}/app`,
    bin: `${home}/.local/bin/tend`,
    desktop: `${home}/.local/share/applications/${BUNDLE}.desktop`,
  };
};

export type ProgramPlace = {
  readonly root: string;
  readonly folder: string;
  readonly program: string;
  readonly code: string;
  readonly log: string;
};

export const programPlace = (home: string, build: string): ProgramPlace => {
  const root = `${home}/.local/lib/${BUNDLE}`;
  const folder = `${root}/${build}`;
  return {
    root,
    folder,
    program: `${folder}/tend-daemon`,
    code: `${folder}/code`,
    log: `${root}/daemon.log`,
  };
};
