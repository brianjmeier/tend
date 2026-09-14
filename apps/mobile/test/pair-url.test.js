import { describe, expect, test } from "bun:test";
import {
  formatPairingCode,
  homePageUrl,
  isCompletePairingCode,
  parseIncomingMachineAddress,
  parseTendAddress,
  parseRememberedTendAddress,
  parseTendScan,
} from "../bootstrap/pair-url.js";

describe("parseTendAddress", () => {
  test("a bare host gets the phone gateway's port", () => {
    expect(parseTendAddress("192.168.0.217")).toEqual({
      address: "192.168.0.217:7420",
      base: "http://192.168.0.217:7420/",
      fragment: "",
    });
  });
  test("a typed host:port is kept", () => {
    expect(parseTendAddress(" 10.0.2.2:7421 ")?.base).toBe("http://10.0.2.2:7421/");
  });
  test("an https URL keeps its path — the relay's /h/<host>/ base", () => {
    expect(parseTendAddress("https://tend-relay.fly.dev/h/abc123")).toEqual({
      address: "https://tend-relay.fly.dev/h/abc123/",
      base: "https://tend-relay.fly.dev/h/abc123/",
      fragment: "",
    });
  });
  test("an https relay survives the remembered-address round trip", () => {
    const firstOpen = parseTendAddress("https://tend-relay.fly.dev/h/abc123");
    expect(parseTendAddress(firstOpen?.address)?.base).toBe(
      "https://tend-relay.fly.dev/h/abc123/",
    );
  });
  test("a whole pairing URL carries its fragment once", () => {
    expect(parseTendAddress("http://192.168.0.217:7420/#pair=7KQ4-M2XD")?.fragment).toBe("#pair=7KQ4-M2XD");
  });
  test("refuses nonsense and other schemes", () => {
    expect(parseTendAddress("")).toBeNull();
    expect(parseTendAddress("ftp://x")).toBeNull();
    expect(parseTendAddress("not an address at all !!")).toBeNull();
  });
});

describe("parseTendScan", () => {
  test("a Tend QR is a URL with a pairing code in its fragment", () => {
    expect(parseTendScan("https://tend-relay.fly.dev/h/abc123/#pair=7KQ4-M2XD")).toEqual({
      address: "https://tend-relay.fly.dev/h/abc123/",
      base: "https://tend-relay.fly.dev/h/abc123/",
      fragment: "#pair=7KQ4-M2XD",
    });
  });
  test("a dashless or lowercase code still counts", () => {
    expect(parseTendScan("http://192.168.0.217:7420/#pair=7kq4m2xd")).not.toBeNull();
  });
  test("a URL without a code, or any other text, is not a Tend QR", () => {
    expect(parseTendScan("http://192.168.0.217:7420/")).toBeNull();
    expect(parseTendScan("https://example.com/#pair=nope")).toBeNull();
    expect(parseTendScan("WIFI:S:home;P:secret;;")).toBeNull();
  });
});

describe("parseRememberedTendAddress", () => {
  test("migrates a legacy scheme-less relay address", () => {
    expect(
      parseRememberedTendAddress(
        "tend-relay.tend-relay.workers.dev/h/abc123/",
        "https://tend-relay.tend-relay.workers.dev",
      )?.base,
    ).toBe("https://tend-relay.tend-relay.workers.dev/h/abc123/");
  });

  test("keeps a legacy LAN address on the phone gateway", () => {
    expect(
      parseRememberedTendAddress(
        "192.168.0.217:7420",
        "https://tend-relay.tend-relay.workers.dev",
      )?.base,
    ).toBe("http://192.168.0.217:7420/");
  });
});

describe("parseIncomingMachineAddress", () => {
  test("accepts this relay's exact direct machine route", () => {
    expect(
      parseIncomingMachineAddress(
        "https://tend-relay.tend-relay.workers.dev/i/s4bxaw6gfqo3joeiuby64khe4b/m/o6v7jaozchxo4ft6w3hvjg4g43/#key=abcdefghijklmnopqrstuvwxyz234567",
        "https://tend-relay.tend-relay.workers.dev",
      ),
    ).toEqual({
      address:
        "https://tend-relay.tend-relay.workers.dev/i/s4bxaw6gfqo3joeiuby64khe4b/m/o6v7jaozchxo4ft6w3hvjg4g43/",
      base:
        "https://tend-relay.tend-relay.workers.dev/i/s4bxaw6gfqo3joeiuby64khe4b/m/o6v7jaozchxo4ft6w3hvjg4g43/",
      fragment: "#key=abcdefghijklmnopqrstuvwxyz234567",
    });
  });

  test("refuses other origins, legacy homes, malformed route ids, queries, and fragments", () => {
    const relay = "https://tend-relay.tend-relay.workers.dev";
    for (const address of [
      "https://example.com/i/s4bxaw6gfqo3joeiuby64khe4b/m/o6v7jaozchxo4ft6w3hvjg4g43/",
      `${relay}/h/s4bxaw6gfqo3joeiuby64khe4b/`,
      `${relay}/i/too-short/m/o6v7jaozchxo4ft6w3hvjg4g43/`,
      `${relay}/i/s4bxaw6gfqo3joeiuby64khe4b/m/too-short/`,
      `${relay}/i/s4bxaw6gfqo3joeiuby64khe4b/m/o6v7jaozchxo4ft6w3hvjg4g43/?next=elsewhere`,
      `${relay}/i/s4bxaw6gfqo3joeiuby64khe4b/m/o6v7jaozchxo4ft6w3hvjg4g43/#pair=ABCD-EFGH`,
    ]) {
      expect(parseIncomingMachineAddress(address, relay)).toBeNull();
    }
  });

  test("a machine handoff requires exactly one well-formed pin and no other fields", () => {
    const relay = "https://tend-relay.tend-relay.workers.dev";
    const base = `${relay}/i/s4bxaw6gfqo3joeiuby64khe4b/m/o6v7jaozchxo4ft6w3hvjg4g43/`;
    for (const fragment of ["", "#key=short", "#key=abcdefghijklmnopqrstuvwxyz234567&key=abcdefghijklmnopqrstuvwxyz234567", "#key=abcdefghijklmnopqrstuvwxyz234567&other=1", "#other=1&key=abcdefghijklmnopqrstuvwxyz234567"]) {
      expect(parseIncomingMachineAddress(base + fragment, relay)).toBeNull();
    }
  });

  test("unwraps the simulator's registered Tend launch URL", () => {
    const direct =
      "https://tend-relay.tend-relay.workers.dev/i/s4bxaw6gfqo3joeiuby64khe4b/m/o6v7jaozchxo4ft6w3hvjg4g43/";
    expect(
      parseIncomingMachineAddress(
        `tend://open?url=${encodeURIComponent(`${direct}#key=abcdefghijklmnopqrstuvwxyz234567`)}`,
        "https://tend-relay.tend-relay.workers.dev",
      )?.base,
    ).toBe(direct);
  });
});

test("a typed code formats itself: alphabet only, a dash after four", () => {
  expect(formatPairingCode("7kq4m2xd")).toBe("7KQ4-M2XD");
  expect(formatPairingCode(" 7kq4 - m2xd extra")).toBe("7KQ4-M2XD");
  expect(formatPairingCode("7kq")).toBe("7KQ");
  expect(formatPairingCode("il01")).toBe("");
  expect(isCompletePairingCode("7kq4-m2xd")).toBe(true);
  expect(isCompletePairingCode("7kq4")).toBe(false);
});

test("a found code's page is the relay's, the code riding the fragment once", () => {
  expect(homePageUrl("https://relay.example/", "abcdefghijklmnopqrstuvwxyz", "aaaa2222")).toBe(
    "https://relay.example/h/abcdefghijklmnopqrstuvwxyz/#pair=AAAA-2222",
  );
});
