// What the launcher accepts as "where Tend is": a typed address, a typed URL,
// or the text inside the desktop's pairing QR. Pure — the page and its test
// both import it.

const PAIRING_CODE = /^#pair=[A-Za-z2-9]{4}-?[A-Za-z2-9]{4}(?:&key=[a-z2-7]{32})?$/;

/** "192.168.0.217:7420", "http://host:7420/", "https://r.example/h/abc/#pair=…"
 *  → the base the launcher navigates to (origin + path, trailing slash), the
 *  address it remembers (host[:port] + path), and the fragment riding once. */
export const parseTendAddress = (typed) => {
  const trimmed = String(typed ?? "").trim();
  if (trimmed === "") return null;
  let url;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const port = url.port === "" ? (url.protocol === "https:" ? "" : ":7420") : `:${url.port}`;
  const path = url.pathname.endsWith("/") ? url.pathname : `${url.pathname}/`;
  const bareAddress = `${url.hostname}${port}${path === "/" ? "" : path}`;
  const address = url.protocol === "https:" ? `${url.protocol}//${bareAddress}` : bareAddress;
  return {
    address,
    base: `${url.protocol}//${url.hostname}${port}${path}`,
    fragment: url.hash,
  };
};

/** Older launchers remembered relay URLs without their https scheme. Restore
 *  those values using this deployment's relay origin, while leaving LAN
 *  addresses and already-complete URLs alone. */
export const parseRememberedTendAddress = (remembered, relayOrigin) => {
  const stored = String(remembered ?? "").trim();
  if (/^[a-z]+:\/\//i.test(stored)) return parseTendAddress(stored);

  try {
    const relay = new URL(relayOrigin);
    if (stored.toLowerCase().startsWith(`${relay.host.toLowerCase()}/h/`)) {
      return parseTendAddress(`${relay.protocol}//${stored}`);
    }
  } catch {
    // Let the normal parser judge the remembered value below.
  }

  return parseTendAddress(stored);
};

/** A native launch payload may select only a direct machine route on this
 * launcher's own relay deployment. */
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
  const match = url.pathname.match(/^\/i\/([a-z2-7]{26})\/m\/([a-z2-7]{26})\/?$/);
  if (match === null) return null;
  return parseTendAddress(`${relay.origin}/i/${match[1]}/m/${match[2]}/${url.hash}`);
};

/** The QR the desktop shows is a URL whose fragment carries the pairing code.
 *  Anything else is not a Tend QR. */
export const parseTendScan = (content) => {
  const target = parseTendAddress(content);
  if (target === null || !PAIRING_CODE.test(target.fragment)) return null;
  return target;
};

/** The pairing-code alphabet the desktop mints from (no 0/O, 1/I/L) —
 *  mirrored from the daemon's wire vocabulary; the launcher only formats
 *  and forwards, the daemon still judges. */
export const PAIRING_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** What a code field shows as its owner types: upper-cased, the alphabet
 *  only, a dash after four, eight letters at most. */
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

export const isCompletePairingCode = (typed) =>
  formatPairingCode(typed).replace("-", "").length === 8;

/** Where a found code lives: the relay's page for that home, the code
 *  riding the fragment once. */
export const homePageUrl = (relayOrigin, home, code) =>
  `${relayOrigin.replace(/\/$/, "")}/h/${home}/#pair=${formatPairingCode(code)}`;

/** The seal's fingerprint the QR carries beside the code (`&key=…`, 32
 *  base32 letters), or null — a QR from before the seal. */
export const sealFingerprintOf = (fragment) => {
  const match = /[#&]key=([a-z2-7]{32})(?:&|$)/.exec(String(fragment ?? ""));
  return match === null ? null : match[1];
};

/** The pipe door for a base the QR named: the relay's page
 *  `https://relay/h/<id>/` becomes `wss://relay/h/<id>/pipe`, the LAN's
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
