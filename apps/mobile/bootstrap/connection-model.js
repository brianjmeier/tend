import { homePageUrl, parseRememberedTendAddress, parseTendAddress } from "./pair-url.js";

/**
 * A destination says whose page the launcher opens. It does not say whether
 * this device has a grant there. In particular, a machine route is not an
 * older spelling of its installation's pairing authority.
 *
 * @typedef {{base: string, address: string} & (
 *   {kind: "machine", installationId: string, machineId: string} |
 *   {kind: "pairing-authority", homeId: string} |
 *   {kind: "gateway"}
 * )} PageDestination
 * @typedef {{kind: "sealed", lines: string[], fingerprint: string}} SealedDestination
 * @typedef {PageDestination | SealedDestination} ConnectionDestination
 */

/** @returns {PageDestination} */
export const pageDestination = ({ base, address }) => {
  const path = new URL(base).pathname;
  const machine = path.match(/^\/i\/([a-z2-7]{26})\/m\/([a-z2-7]{26})\/$/);
  if (machine !== null) {
    return { kind: "machine", base, address, installationId: machine[1], machineId: machine[2] };
  }
  const home = path.match(/^\/h\/([^/]+)\/$/);
  if (home !== null) return { kind: "pairing-authority", base, address, homeId: home[1] };
  return { kind: "gateway", base, address };
};

/** A one-use invitation names the authority accepting the code. It neither
 * authorizes a machine nor rewrites any selected destination by itself. */
export const pairingInvitation = (relayOrigin, home, code) => {
  const target = parseTendAddress(homePageUrl(relayOrigin, home, code));
  return { authority: pageDestination(target), fragment: target.fragment };
};

// These are the existing on-device keys. One owner decodes and replaces them
// so there is only one selected destination, including across older installs.
const ADDRESS_KEY = "tend.address";
const SEALED_KEY = "tend.line";
const HOME_KEY = "tend.home-line";
const MACHINES_KEY = "tend.machine-lines";
const LAST_MACHINE_KEY = "tend.last-machine";

const sealed = (value) => value?.kind === "sealed" && Array.isArray(value.lines) && value.lines.length > 0 &&
  value.lines.every(line => typeof line === "string") && typeof value.fingerprint === "string";

const machineOf = (value, relayOrigin) => {
  if (!sealed(value) || value.lines.length !== 1 || !/^[a-z2-7]{32}$/.test(value.fingerprint)) return null;
  try {
    const url = new URL(value.lines[0]);
    const relay = new URL(relayOrigin);
    const match = /^\/i\/([a-z2-7]{26})\/m\/([a-z2-7]{26})\/pipe$/.exec(url.pathname);
    return url.protocol === relay.protocol.replace("http", "ws") && url.host === relay.host && !url.username && !url.password && !url.search && !url.hash && match !== null
      ? { installationId: match[1], machineId: match[2] } : null;
  } catch { return null; }
};

const homeInstallation = (value, relayOrigin) => {
  if (!sealed(value) || value.lines.length !== 1 || !/^[a-z2-7]{32}$/.test(value.fingerprint)) return null;
  try {
    const url = new URL(value.lines[0]);
    const relay = new URL(relayOrigin);
    return url.protocol === relay.protocol.replace("http", "ws") && url.host === relay.host && !url.username && !url.password && !url.search && !url.hash
      ? /^\/h\/([a-z2-7]{26})\/pipe$/.exec(url.pathname)?.[1] ?? null : null;
  }
  catch { return null; }
};

const stored = (storage, key) => { try { return JSON.parse(storage.getItem(key) ?? "null"); } catch { return null; } };
const rememberedHome = (storage, relayOrigin) => {
  const standing = stored(storage, HOME_KEY);
  if (homeInstallation(standing, relayOrigin) !== null) return standing;
  const selected = stored(storage, SEALED_KEY);
  const legacy = selected === null ? null : { kind: "sealed", lines: selected.lines, fingerprint: selected.fingerprint };
  return homeInstallation(legacy, relayOrigin) === null ? null : legacy;
};

const catalogOf = (storage, relayOrigin) => {
  const value = stored(storage, MACHINES_KEY);
  if (!Array.isArray(value) || value.length > 32 || value.some(line => machineOf(line, relayOrigin) === null)) return [];
  const ids = value.map(line => machineOf(line, relayOrigin).machineId);
  return new Set(ids).size === ids.length ? value : [];
};

export const createDestinationStore = (storage, relayOrigin) => ({
  home: () => rememberedHome(storage, relayOrigin),
  machines: () => catalogOf(storage, relayOrigin),
  fallbackFromHome: () => {
    const lines = catalogOf(storage, relayOrigin);
    const last = storage.getItem(LAST_MACHINE_KEY);
    return lines.find(line => machineOf(line, relayOrigin).machineId === last) ?? lines[0] ?? null;
  },
  rememberMachines: (lines) => {
    const home = rememberedHome(storage, relayOrigin);
    const installationId = homeInstallation(home, relayOrigin);
    if (installationId === null || !Array.isArray(lines) || lines.length > 32 ||
        lines.some(line => machineOf(line, relayOrigin)?.installationId !== installationId) ||
        new Set(lines.map(line => machineOf(line, relayOrigin).machineId)).size !== lines.length) {
      throw new Error("The machine destinations were refused.");
    }
    storage.setItem(MACHINES_KEY, JSON.stringify(lines));
    if (storage.getItem(HOME_KEY) === null) storage.setItem(HOME_KEY, JSON.stringify(home));
    if (!lines.some(line => machineOf(line, relayOrigin).machineId === storage.getItem(LAST_MACHINE_KEY))) storage.removeItem(LAST_MACHINE_KEY);
  },
  /** @returns {ConnectionDestination | null} */
  read: ({ canSeal = true } = {}) => {
    if (canSeal) {
      try {
        const line = JSON.parse(storage.getItem(SEALED_KEY) ?? "null");
        if (Array.isArray(line?.lines) && typeof line?.fingerprint === "string") {
          const machineLines = line.lines.filter(value => {
            try { return new URL(value).pathname.startsWith("/i/"); } catch { return false; }
          });
          if (machineLines.length > 0) {
            const relay = new URL(relayOrigin);
            if (!/^[a-z2-7]{32}$/.test(line.fingerprint) || line.lines.length !== 1) return null;
            const target = new URL(machineLines[0]);
            if (target.protocol !== relay.protocol.replace("http", "ws") || target.host !== relay.host || target.username || target.password || target.search || target.hash ||
                !/^\/i\/[a-z2-7]{26}\/m\/[a-z2-7]{26}\/pipe$/.test(target.pathname)) return null;
          }
          return { kind: "sealed", lines: line.lines, fingerprint: line.fingerprint };
        }
      } catch { /* A corrupt line does not hide a usable page destination. */ }
    }
    const target = parseRememberedTendAddress(storage.getItem(ADDRESS_KEY), relayOrigin);
    return target === null ? null : pageDestination(target);
  },
  /** @param {ConnectionDestination} destination */
  remember: (destination) => {
    if (destination.kind === "sealed") {
      storage.setItem(SEALED_KEY, JSON.stringify({ lines: destination.lines, fingerprint: destination.fingerprint }));
      storage.removeItem(ADDRESS_KEY);
      const machine = machineOf(destination, relayOrigin);
      if (machine !== null) storage.setItem(LAST_MACHINE_KEY, machine.machineId);
      else if (homeInstallation(destination, relayOrigin) !== null) storage.setItem(HOME_KEY, JSON.stringify(destination));
    } else {
      storage.setItem(ADDRESS_KEY, destination.address);
      storage.removeItem(SEALED_KEY);
      storage.removeItem(HOME_KEY);
      storage.removeItem(MACHINES_KEY);
      storage.removeItem(LAST_MACHINE_KEY);
    }
  },
});
