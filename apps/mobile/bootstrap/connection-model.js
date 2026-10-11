import { isRouteId } from "./pair-url.js";

/**
 * A destination says whose page the launcher opens and which proof audience it
 * serves. A home destination carries the audience "home"; a machine carries
 * its own route id.
 *
 * @typedef {{base: string, address: string, route: string, kind: "pairing-authority"}} PageDestination
 * @typedef {{kind: "sealed", lines: string[], fingerprint: string, audience: "home" | string}} SealedDestination
 * @typedef {PageDestination | SealedDestination} ConnectionDestination
 */

/** @returns {PageDestination | null} */
export const pageDestination = ({ base, address }) => {
  const match = /^\/r\/([a-z2-7]{26})\/$/.exec(new URL(base).pathname);
  if (match === null || !isRouteId(match[1])) return null;
  return { kind: "pairing-authority", base, address, route: match[1] };
};

// These are the existing on-device keys. One owner decodes and replaces them
// so there is only one selected destination, including across older installs.
const ADDRESS_KEY = "tend.address";
const SEALED_KEY = "tend.line";
const HOME_KEY = "tend.home-line";
const MACHINES_KEY = "tend.machine-lines";

const sealed = (value) => value?.kind === "sealed" && Array.isArray(value.lines) && value.lines.length > 0 &&
  value.lines.every(line => typeof line === "string") && typeof value.fingerprint === "string";

const storedLine = (value) => Array.isArray(value?.lines) && value.lines.length > 0 &&
  value.lines.every(line => typeof line === "string") && typeof value.fingerprint === "string";

const ROUTE_PIPE = /^\/r\/([a-z2-7]{26})\/pipe$/;
const FINGERPRINT = /^[a-z2-7]{32}$/;

const routeOfLine = (line) => {
  const match = ROUTE_PIPE.exec(new URL(line).pathname);
  return match === null ? null : match[1];
};

const machineOf = (value, relayOrigin) => {
  if (!sealed(value) || value.lines.length !== 1 || !FINGERPRINT.test(value.fingerprint)) return null;
  try {
    const url = new URL(value.lines[0]);
    const relay = new URL(relayOrigin);
    const route = routeOfLine(value.lines[0]);
    return url.protocol === relay.protocol.replace("http", "ws") && url.host === relay.host && !url.username && !url.password && !url.search && !url.hash && isRouteId(route) && value.audience === route
      ? { route } : null;
  } catch { return null; }
};

const homeRouteOf = (value, relayOrigin) => {
  if (!sealed(value) || value.audience !== "home" || !FINGERPRINT.test(value.fingerprint)) return null;
  try {
    const relay = new URL(relayOrigin);
    let route = null;
    for (const line of value.lines) {
      const url = new URL(line);
      if (url.username || url.password || url.search || url.hash) return null;
      if (url.pathname !== "/pipe") {
        const found = routeOfLine(line);
        if (!isRouteId(found) || url.protocol !== relay.protocol.replace("http", "ws") || url.host !== relay.host) return null;
        if (route !== null && route !== found) return null;
        route = found;
      }
    }
    return route;
  } catch { return null; }
};

const stored = (storage, key) => { try { return JSON.parse(storage.getItem(key) ?? "null"); } catch { return null; } };
const rememberedHome = (storage, relayOrigin) => {
  const standing = stored(storage, HOME_KEY);
  if (homeRouteOf(standing, relayOrigin) !== null) return standing;
  const selected = stored(storage, SEALED_KEY);
  const legacy = selected === null ? null : { kind: "sealed", lines: selected.lines, fingerprint: selected.fingerprint };
  return homeRouteOf(legacy, relayOrigin) === null ? null : legacy;
};

const catalogOf = (storage, relayOrigin) => {
  const value = stored(storage, MACHINES_KEY);
  if (!Array.isArray(value) || value.length > 32 || value.some(line => machineOf(line, relayOrigin) === null)) return [];
  const routes = value.map(line => machineOf(line, relayOrigin).route);
  return new Set(routes).size === routes.length ? value : [];
};

export const createDestinationStore = (storage, relayOrigin) => ({
  home: () => rememberedHome(storage, relayOrigin),
  machines: () => catalogOf(storage, relayOrigin),
  rememberMachines: (lines) => {
    const home = rememberedHome(storage, relayOrigin);
    const homeRoute = homeRouteOf(home, relayOrigin);
    if (homeRoute === null || !Array.isArray(lines) || lines.length > 32 ||
        lines.some(line => machineOf(line, relayOrigin) === null) ||
        new Set(lines.map(line => machineOf(line, relayOrigin).route)).size !== lines.length ||
        lines.some(line => machineOf(line, relayOrigin).route === homeRoute)) {
      throw new Error("The machine destinations were refused.");
    }
    storage.setItem(MACHINES_KEY, JSON.stringify(lines));
    if (storage.getItem(HOME_KEY) === null) storage.setItem(HOME_KEY, JSON.stringify(home));
  },
  /** @returns {SealedDestination | null} */
  read: ({ canSeal }) => {
    if (!canSeal) return null;
    const line = stored(storage, SEALED_KEY);
    if (!storedLine(line) || typeof line.audience !== "string" || !FINGERPRINT.test(line.fingerprint)) return null;
    const destination = { kind: "sealed", lines: line.lines, fingerprint: line.fingerprint, audience: line.audience };
    if (line.audience === "home" && homeRouteOf(destination, relayOrigin) === null) return null;
    if (line.audience !== "home" && machineOf(destination, relayOrigin) === null) return null;
    return destination;
  },
  /** @param {SealedDestination} destination */
  remember: (destination) => {
    storage.setItem(SEALED_KEY, JSON.stringify({ lines: destination.lines, fingerprint: destination.fingerprint, audience: destination.audience }));
    storage.removeItem(ADDRESS_KEY);
    if (homeRouteOf(destination, relayOrigin) !== null) storage.setItem(HOME_KEY, JSON.stringify(destination));
  },
  forget: () => {
    storage.removeItem(SEALED_KEY);
    storage.removeItem(HOME_KEY);
    storage.removeItem(MACHINES_KEY);
    storage.removeItem(ADDRESS_KEY);
  },
});
