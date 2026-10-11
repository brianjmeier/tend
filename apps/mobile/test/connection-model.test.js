import { describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { createDestinationStore, pageDestination } from "../bootstrap/connection-model.js";
import { parseTendAddress } from "../bootstrap/pair-url.js";

const relay = "https://relay.example";
const home = "s4bxaw6gfqo3joeiuby64khe4b";
const machine = "o6v7jaozchxo4ft6w3hvjg4g43";
const peer = "p".repeat(26);
const homeLine = { kind: "sealed", lines: [`wss://relay.example/r/${home}/pipe`], fingerprint: "a".repeat(32), audience: "home" };
const machineLine = { kind: "sealed", lines: [`wss://relay.example/r/${machine}/pipe`], fingerprint: "b".repeat(32), audience: machine };
const peerLine = { kind: "sealed", lines: [`wss://relay.example/r/${peer}/pipe`], fingerprint: "d".repeat(32), audience: peer };

describe("connection destination and pairing authority", () => {
  test("only a route page is the pairing authority", () => {
    const authority = pageDestination(parseTendAddress(`${relay}/r/${home}/`));
    expect(authority).toEqual({ kind: "pairing-authority", base: `${relay}/r/${home}/`, address: `${relay}/r/${home}/`, route: home });
    expect(pageDestination(parseTendAddress(`${relay}/h/${home}/`))).toBeNull();
    expect(pageDestination(parseTendAddress(`${relay}/i/${home}/m/${machine}/`))).toBeNull();
  });

  test("the pairing fragment is transient and never part of a destination", () => {
    const authority = pageDestination(parseTendAddress(`${relay}/r/${home}/#pair=ABCD-EFGH&key=${"a".repeat(32)}`));
    expect(JSON.stringify(authority)).not.toContain("ABCD");
    expect(authority).not.toHaveProperty("fragment");
  });
});

describe("remembered destination", () => {
  test("a home and its exact machine destinations stand side by side", async () => {
    const window = new Window();
    try {
      const store = createDestinationStore(window.localStorage, relay);
      store.remember(homeLine);
      store.rememberMachines([machineLine, peerLine]);
      expect(store.read({ canSeal: true })).toEqual(homeLine);
      store.remember(peerLine);
      expect(store.read({ canSeal: true })).toEqual(peerLine);
      expect(store.home()).toEqual(homeLine);
      store.remember(homeLine);
      expect(store.read({ canSeal: true })).toEqual(homeLine);
      expect(store.machines()).toEqual([machineLine, peerLine]);
    } finally { await window.happyDOM.close(); }
  });

  test("a stored line without an audience is no destination", async () => {
    const window = new Window();
    try {
      window.localStorage.setItem("tend.line", JSON.stringify({ lines: homeLine.lines, fingerprint: homeLine.fingerprint }));
      const store = createDestinationStore(window.localStorage, relay);
      expect(store.read({ canSeal: true })).toBeNull();
      expect(store.home()).toBeNull();
    } finally { await window.happyDOM.close(); }
  });

  test("home catalog refresh replaces a rekeyed machine pin and drops departed machines", async () => {
    const window = new Window();
    try {
      const store = createDestinationStore(window.localStorage, relay);
      store.remember(homeLine);
      store.rememberMachines([machineLine, peerLine]);
      store.rememberMachines([{ ...machineLine, fingerprint: "e".repeat(32) }]);
      expect(store.machines()).toEqual([{ ...machineLine, fingerprint: "e".repeat(32) }]);
      expect(() => store.rememberMachines([{ ...machineLine, fingerprint: "not-a-pin" }])).toThrow();
      expect(() => store.rememberMachines([machineLine, machineLine])).toThrow();
      expect(() => store.rememberMachines([{ ...machineLine, lines: [`wss://relay.example/r/${home}/pipe`], audience: home }])).toThrow();
      expect(store.machines()).toEqual([{ ...machineLine, fingerprint: "e".repeat(32) }]);
    } finally { await window.happyDOM.close(); }
  });

  test("a pre-cutover sealed selection is no longer a home without another pairing", async () => {
    const window = new Window();
    try {
      window.localStorage.setItem("tend.line", JSON.stringify({ lines: homeLine.lines, fingerprint: homeLine.fingerprint }));
      const store = createDestinationStore(window.localStorage, relay);
      expect(store.home()).toBeNull();
    } finally { await window.happyDOM.close(); }
  });

  test("forget removes exactly the destination keys and leaves an unrelated key", async () => {
    const window = new Window();
    try {
      const store = createDestinationStore(window.localStorage, relay);
      store.remember(homeLine);
      store.rememberMachines([machineLine, peerLine]);
      window.localStorage.setItem("tend.address", "https://relay.example/r/x/");
      window.localStorage.setItem("tend.unrelated", "keep me");
      store.forget();
      expect(window.localStorage.getItem("tend.line")).toBeNull();
      expect(window.localStorage.getItem("tend.home-line")).toBeNull();
      expect(window.localStorage.getItem("tend.machine-lines")).toBeNull();
      expect(window.localStorage.getItem("tend.address")).toBeNull();
      expect(window.localStorage.getItem("tend.unrelated")).toBe("keep me");
    } finally { await window.happyDOM.close(); }
  });
});
