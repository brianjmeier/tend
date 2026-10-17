export const isRouteId = value => typeof value === "string" && /^[a-z2-7]{26}$/.test(value);

const PAIRING_CODE = /^#pair=([A-Za-z2-9]{4}-?[A-Za-z2-9]{4})&key=[a-z2-7]{32}$/;
export const pairingCodeFromFragment = (fragment) => {
  const match = PAIRING_CODE.exec(String(fragment ?? ""));
  return match === null ? null : formatPairingCode(match[1]);
};

/** An https URL keeps its host, port and path (trailing slash), and the
 *  fragment riding once. Only an https: URL is a door. */
export const parseTendAddress = (typed) => {
  const trimmed = String(typed ?? "").trim();
  if (trimmed === "") return null;
  let url;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const port = url.port === "" ? "" : `:${url.port}`;
  const path = url.pathname.endsWith("/") ? url.pathname : `${url.pathname}/`;
  const bareAddress = `${url.hostname}${port}${path === "/" ? "" : path}`;
  return {
    address: `https://${bareAddress}`,
    base: `https://${url.hostname}${port}${path}`,
    fragment: url.hash,
  };
};

const ROUTE_BASE_PATH = /^\/r\/([a-z2-7]{26})\/$/;
const ROUTE_PIPE_PATH = /^\/r\/([a-z2-7]{26})\/pipe$/;

export const routeOfBase = (base) => {
  const match = ROUTE_BASE_PATH.exec(new URL(base).pathname);
  return match === null ? null : match[1];
};

export const routeOfPipeLine = (line) => {
  try {
    const match = ROUTE_PIPE_PATH.exec(new URL(line).pathname);
    return match === null ? null : match[1];
  } catch {
    return null;
  }
};

export const pipeSchemeOf = (protocol) => protocol === "http:" ? "ws:" : "wss:";

export const pipeLineOf = (relayOrigin, route) => {
  const relay = new URL(relayOrigin);
  return `${pipeSchemeOf(relay.protocol)}//${relay.host}/r/${route}/pipe`;
};

export const isRelayLine = (line, relayOrigin) => {
  const url = new URL(line);
  const relay = new URL(relayOrigin);
  return url.protocol === pipeSchemeOf(relay.protocol) && url.host === relay.host;
};

/** A native launch payload may select only a direct machine route on this
 *  launcher's own relay deployment. The link names the route and the seal's
 *  fingerprint; the launcher builds the pipe line itself. */
export const parseIncomingMachineAddress = (incoming, relayOrigin) => {
  let url;
  let relay;
  try {
    url = new URL(String(incoming ?? "").trim());
    relay = new URL(relayOrigin);
    if (url.protocol === "tend:") {
      const wrapped = url.searchParams.getAll("url");
      if (
        url.hostname !== "open" ||
        (url.pathname !== "" && url.pathname !== "/") ||
        url.username !== "" ||
        url.password !== "" ||
        url.port !== "" ||
        url.hash !== "" ||
        wrapped.length !== 1 ||
        [...url.searchParams.keys()].some((key) => key !== "url")
      ) return null;
      url = new URL(wrapped[0]);
    }
  } catch {
    return null;
  }
  if (
    url.origin !== relay.origin ||
    url.username !== "" ||
    url.password !== "" ||
    url.search !== "" ||
    !/^#key=[a-z2-7]{32}$/.test(url.hash)
  ) return null;
  const match = url.pathname.match(/^\/r\/([a-z2-7]{26})\/?$/);
  if (match === null || !isRouteId(match[1])) return null;
  return {
    route: match[1],
    fingerprint: sealFingerprintOf(url.hash),
    line: pipeLineOf(relayOrigin, match[1]),
  };
};

/** The QR the desktop shows is a route URL whose fragment carries the pairing
 *  code and the seal's fingerprint. Anything else is not a Tend QR. */
export const parseTendScan = (content) => {
  const target = parseTendAddress(content);
  if (target === null || !PAIRING_CODE.test(target.fragment)) return null;
  const route = routeOfBase(target.base);
  if (route === null) return null;
  return { base: target.base, address: target.address, fragment: target.fragment, route };
};

/** The pairing-code alphabet the desktop mints from (no 0/O, 1/I/L) —
 *  mirrored from the daemon's wire vocabulary for scanned QR decoding. */
export const PAIRING_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** Normalize the code carried by a scanned QR. */
export const formatPairingCode = (typed) => {
  const letters = String(typed ?? "")
    .toUpperCase()
    .split("")
    .filter((letter) => PAIRING_ALPHABET.includes(letter))
    .slice(0, 8);
  return letters.length > 4
    ? `${letters.slice(0, 4).join("")}-${letters.slice(4).join("")}`
    : letters.join("");
};

/** The seal's fingerprint the QR carries beside the code (`&key=…`, 32
 *  base32 letters), or null — a QR from before the seal. */
export const sealFingerprintOf = (fragment) => {
  const match = /[#&]key=([a-z2-7]{32})(?:&|$)/.exec(String(fragment ?? ""));
  return match === null ? null : match[1];
};

/** The pipe door for a base the QR named: the relay's page
 *  `https://relay/r/<route>/` becomes `wss://relay/r/<route>/pipe`, the LAN's
 *  `http://host:7420/` becomes `ws://host:7420/pipe`. */
export const pipeUrlOf = (base) =>
  `${String(base).replace(/^http/, "ws").replace(/\/$/, "")}/pipe`;

/** The fragment with the pairing code kept and the key dropped — what the
 *  daemon's page reads; the key is the shell's to keep. */
export const fragmentWithoutKey = (fragment) => {
  const kept = String(fragment ?? "")
    .replace(/^#/, "")
    .split("&")
    .filter((part) => part.length > 0 && !part.startsWith("key="));
  return kept.length === 0 ? "" : `#${kept.join("&")}`;
};
