import { describe, expect, test } from "bun:test";
import { fragmentWithoutKey, parseTendScan, pipeUrlOf, sealFingerprintOf } from "../bootstrap/pair-url.js";

describe("the seal in the QR", () => {
  const key = "abcdefghijklmnopqrstuvwxyz234567";
  test("the fingerprint rides beside the code, whole or not at all", () => {
    expect(sealFingerprintOf(`#pair=7KQ4-M2XD&key=${key}`)).toBe(key);
    expect(sealFingerprintOf("#pair=7KQ4-M2XD")).toBeNull();
    expect(sealFingerprintOf(`#pair=7KQ4-M2XD&key=${key}0`)).toBeNull();
    expect(sealFingerprintOf(undefined)).toBeNull();
  });
  test("a base becomes its pipe door", () => {
    expect(pipeUrlOf("https://relay.example/r/abcdefghijklmnopqrstuvwxyz/")).toBe(
      "wss://relay.example/r/abcdefghijklmnopqrstuvwxyz/pipe",
    );
    expect(pipeUrlOf("http://192.168.0.217:7420/")).toBe("ws://192.168.0.217:7420/pipe");
  });
  test("the page gets the code, never the key", () => {
    expect(fragmentWithoutKey(`#pair=7KQ4-M2XD&key=${key}`)).toBe("#pair=7KQ4-M2XD");
    expect(fragmentWithoutKey(`#key=${key}`)).toBe("");
    expect(fragmentWithoutKey("")).toBe("");
  });
});


test("a scanned pairing QR keeps its seal fingerprint and refuses malformed keys", () => {
  const base = "https://relay.example/r/abcdefghijklmnopqrstuvwxyz/#pair=7KQ4-M2XD";
  const fragment = "#pair=7KQ4-M2XD&key=abcdefghijklmnopqrstuvwxyz234567";
  expect(parseTendScan(`${base}&key=abcdefghijklmnopqrstuvwxyz234567`)?.fragment).toBe(fragment);
  expect(parseTendScan(`${base}&key=not-a-key`)).toBeNull();
  expect(parseTendScan(`${base}&key=ABCDEFGHIJKLMNOPQRSTUVWXYZ234567`)).toBeNull();
  expect(parseTendScan(`${base}&key=abcdefghijklmnopqrstuvwxyz234567&key=abcdefghijklmnopqrstuvwxyz234567`)).toBeNull();
});
