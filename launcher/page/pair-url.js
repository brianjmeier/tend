// What the launcher accepts as "where Tend is": a typed address, a typed URL,
// or the text inside the desktop's pairing QR. Pure — the page and its test
// both import it.

const PAIRING_CODE = /^#pair=[A-Z2-9]{4}-?[A-Z2-9]{4}$/i;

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
  const address = `${url.hostname}${port}${path === "/" ? "" : path}`;
  return {
    address,
    base: `${url.protocol}//${url.hostname}${port}${path}`,
    fragment: url.hash,
  };
};

/** The QR the desktop shows is a URL whose fragment carries the pairing code.
 *  Anything else is not a Tend QR. */
export const parseTendScan = (content) => {
  const target = parseTendAddress(content);
  if (target === null || !PAIRING_CODE.test(target.fragment)) return null;
  return target;
};

/** The reachability probe exists for the LAN's bare http addresses, where a
 *  wrong port deserves a sentence before a blank error page. An https target
 *  (the relay) is navigated directly: TLS answers, and holding the launcher
 *  hostage to a probe that can wedge inside the shell's webview is worse than
 *  the browser's own error page. */
export const needsProbe = (target) => target.base.startsWith("http:");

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
