
const PAIRING_CODE = /^#pair=[A-Za-z2-9]{4}-?[A-Za-z2-9]{4}(?:&key=[a-z2-7]{32})?$/;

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

export const parseRememberedTendAddress = (remembered, relayOrigin) => {
  const stored = String(remembered ?? "").trim();
  if (/^[a-z]+:\/\//i.test(stored)) return parseTendAddress(stored);

  try {
    const relay = new URL(relayOrigin);
    if (stored.toLowerCase().startsWith(`${relay.host.toLowerCase()}/h/`)) {
      return parseTendAddress(`${relay.protocol}//${stored}`);
    }
  } catch {
  }

  return parseTendAddress(stored);
};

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

export const parseTendScan = (content) => {
  const target = parseTendAddress(content);
  if (target === null || !PAIRING_CODE.test(target.fragment)) return null;
  return target;
};

export const PAIRING_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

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

export const homePageUrl = (relayOrigin, home, code) =>
  `${relayOrigin.replace(/\/$/, "")}/h/${home}/#pair=${formatPairingCode(code)}`;

export const sealFingerprintOf = (fragment) => {
  const match = /[#&]key=([a-z2-7]{32})(?:&|$)/.exec(String(fragment ?? ""));
  return match === null ? null : match[1];
};

export const pipeUrlOf = (base) =>
  `${String(base).replace(/^http/, "ws").replace(/\/$/, "")}/pipe`;

export const fragmentWithoutKey = (fragment) => {
  const kept = String(fragment ?? "")
    .replace(/^#/, "")
    .split("&")
    .filter((part) => part.length > 0 && !part.startsWith("key="));
  return kept.length === 0 ? "" : `#${kept.join("&")}`;
};
