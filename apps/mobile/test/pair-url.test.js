import { describe, expect, test } from "bun:test";
import {
  formatPairingCode,
  isRouteId,
  parseIncomingMachineAddress,
  parseTendAddress,
  parseTendScan,
} from "../bootstrap/pair-url.js";

const route = "abcdefghijklmnopqrstuvwxyz";
const key = "abcdefghijklmnopqrstuvwxyz234567";
const relay = "https://relay.example";

describe("isRouteId", () => {
  test("a route is exactly 26 base32 letters", () => {
    expect(isRouteId(route)).toBe(true);
    expect(isRouteId(route.slice(1))).toBe(false);
    expect(isRouteId(`${route}a`)).toBe(false);
    expect(isRouteId(`h2-${"a".repeat(52)}`)).toBe(false);
    expect(isRouteId("ABCDEFGHIJKLMNOPQRSTUVWXYZ")).toBe(false);
    expect(isRouteId(undefined)).toBe(false);
  });
});

describe("parseTendAddress", () => {
  test("an https URL keeps its path — the relay's /r/<route>/ base", () => {
    expect(parseTendAddress(`${relay}/r/${route}`)).toEqual({
      address: `${relay}/r/${route}/`,
      base: `${relay}/r/${route}/`,
      fragment: "",
    });
  });
  test("an https relay survives the remembered-address round trip", () => {
    const firstOpen = parseTendAddress(`${relay}/r/${route}`);
    expect(parseTendAddress(firstOpen?.address)?.base).toBe(`${relay}/r/${route}/`);
  });
  test("a whole pairing URL carries its fragment once", () => {
    expect(parseTendAddress(`${relay}/r/${route}/#pair=7KQ4-M2XD`)?.fragment).toBe("#pair=7KQ4-M2XD");
  });
  test("refuses nonsense and other schemes", () => {
    expect(parseTendAddress("")).toBeNull();
    expect(parseTendAddress("ftp://x")).toBeNull();
    expect(parseTendAddress("not an address at all !!")).toBeNull();
  });
  test("a bare LAN address is not a door", () => {
    expect(parseTendAddress("192.168.0.217:7420")).toBeNull();
  });
  test("a plaintext URL is not a door", () => {
    expect(parseTendAddress("http://host/")).toBeNull();
  });
});

describe("parseTendScan", () => {
  test("a Tend QR carries a route, a pairing code and a pinned home fingerprint", () => {
    expect(parseTendScan(`${relay}/r/${route}/#pair=7KQ4-M2XD&key=${key}`)).toEqual({
      address: `${relay}/r/${route}/`,
      base: `${relay}/r/${route}/`,
      fragment: `#pair=7KQ4-M2XD&key=${key}`,
      route,
    });
  });
  test("a dashless or lowercase code still counts", () => {
    expect(parseTendScan(`${relay}/r/${route}/#pair=7kq4m2xd&key=${key}`)).not.toBeNull();
  });
  test("refuses a URL that is not exactly /r/<route>/ with a code and key", () => {
    expect(parseTendScan(`${relay}/h/abcdefghijklmnopqrstuvwxyz/#pair=7KQ4-M2XD&key=${key}`)).toBeNull();
    expect(parseTendScan(`${relay}/i/abcdefghijklmnopqrstuvwxyz/m/abcdefghijklmnopqrstuvwxyz/#pair=7KQ4-M2XD&key=${key}`)).toBeNull();
    expect(parseTendScan(`${relay}/r/${route.slice(1)}/#pair=7KQ4-M2XD&key=${key}`)).toBeNull();
    expect(parseTendScan(`${relay}/r/${route}/extra/#pair=7KQ4-M2XD&key=${key}`)).toBeNull();
  });
  test("a URL without a code, or any other text, is not a Tend QR", () => {
    expect(parseTendScan(`${relay}/r/${route}/`)).toBeNull();
    expect(parseTendScan(`${relay}/r/${route}/#pair=7KQ4-M2XD`)).toBeNull();
    expect(parseTendScan("https://example.com/#pair=nope")).toBeNull();
    expect(parseTendScan("WIFI:S:home;P:secret;;")).toBeNull();
  });
});

describe("parseIncomingMachineAddress", () => {
  test("accepts this relay's exact direct machine route", () => {
    expect(parseIncomingMachineAddress(`${relay}/r/${route}/#key=${key}`, relay)).toEqual({
      route,
      fingerprint: key,
      line: `wss://relay.example/r/${route}/pipe`,
    });
  });

  test("builds a ws: line when the relay origin is plaintext", () => {
    expect(parseIncomingMachineAddress(`http://relay.example/r/${route}/#key=${key}`, "http://relay.example")).toEqual({
      route,
      fingerprint: key,
      line: `ws://relay.example/r/${route}/pipe`,
    });
  });

  test("refuses other origins, legacy paths, malformed routes, queries, and fragments", () => {
    for (const address of [
      "https://example.com/r/abcdefghijklmnopqrstuvwxyz/",
      `${relay}/h/abcdefghijklmnopqrstuvwxyz/`,
      `${relay}/i/abcdefghijklmnopqrstuvwxyz/m/abcdefghijklmnopqrstuvwxyz/`,
      `${relay}/r/too-short/`,
      `${relay}/r/abcdefghijklmnopqrstuvwxyz/extra/`,
      `${relay}/r/abcdefghijklmnopqrstuvwxyz/?next=elsewhere`,
      `${relay}/r/abcdefghijklmnopqrstuvwxyz/#pair=ABCD-EFGH`,
    ]) {
      expect(parseIncomingMachineAddress(address, relay)).toBeNull();
    }
  });

  test("a machine handoff requires exactly one well-formed pin and no other fields", () => {
    const base = `${relay}/r/${route}/`;
    for (const fragment of ["", "#key=short", `#key=${key}&key=${key}`, `#key=${key}&other=1`, `#other=1&key=${key}`]) {
      expect(parseIncomingMachineAddress(base + fragment, relay)).toBeNull();
    }
  });

  test("unwraps the simulator's registered Tend launch URL", () => {
    const direct = `${relay}/r/${route}/`;
    expect(
      parseIncomingMachineAddress(`tend://open?url=${encodeURIComponent(`${direct}#key=${key}`)}`, relay)?.line,
    ).toBe(`wss://relay.example/r/${route}/pipe`);
  });
});

test("a scanned QR code normalizes to the daemon's alphabet", () => {
  expect(formatPairingCode("7kq4m2xd")).toBe("7KQ4-M2XD");
  expect(formatPairingCode(" 7kq4 - m2xd extra")).toBe("7KQ4-M2XD");
  expect(formatPairingCode("7kq")).toBe("7KQ");
  expect(formatPairingCode("il01")).toBe("");
});
