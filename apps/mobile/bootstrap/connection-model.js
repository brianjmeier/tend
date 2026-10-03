import { homePageUrl, parseRememberedTendAddress, parseTendAddress } from "./pair-url.js";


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

export const pairingInvitation = (relayOrigin, home, code) => {
  const target = parseTendAddress(homePageUrl(relayOrigin, home, code));
  return { authority: pageDestination(target), fragment: target.fragment };
};

const ADDRESS_KEY = "tend.address";
const SEALED_KEY = "tend.line";

export const createDestinationStore = (storage, relayOrigin) => ({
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
      } catch {  }
    }
    const target = parseRememberedTendAddress(storage.getItem(ADDRESS_KEY), relayOrigin);
    return target === null ? null : pageDestination(target);
  },
  remember: (destination) => {
    if (destination.kind === "sealed") {
      storage.setItem(SEALED_KEY, JSON.stringify({ lines: destination.lines, fingerprint: destination.fingerprint }));
      storage.removeItem(ADDRESS_KEY);
    } else {
      storage.setItem(ADDRESS_KEY, destination.address);
      storage.removeItem(SEALED_KEY);
    }
  },
});
