import { describe, expect, test } from "bun:test";
import {
  formatPairingCode,
  homePageUrl,
  isCompletePairingCode,
  needsProbe,
  parseTendAddress,
  parseTendScan,
} from "../page/pair-url.js";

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
      address: "tend-relay.fly.dev/h/abc123/",
      base: "https://tend-relay.fly.dev/h/abc123/",
      fragment: "",
    });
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
      address: "tend-relay.fly.dev/h/abc123/",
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

describe("needsProbe", () => {
  test("a LAN http address is probed before leaving", () => {
    expect(needsProbe(parseTendAddress("192.168.0.217:7420"))).toBe(true);
  });
  test("an https target (the relay) is navigated directly", () => {
    expect(needsProbe(parseTendAddress("https://tend-relay.fly.dev/h/abc123/#pair=7KQ4-M2XD"))).toBe(false);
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
