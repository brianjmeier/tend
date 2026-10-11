import { describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { createDestinationStore, pageDestination } from "../bootstrap/connection-model.js";
import { parseTendAddress } from "../bootstrap/pair-url.js";

const relay = "https://relay.example";
const home = "s4bxaw6gfqo3joeiuby64khe4b";
const machine = "o6v7jaozchxo4ft6w3hvjg4g43";
const direct = `${relay}/i/${home}/m/${machine}/`;
const homeLine = { kind: "sealed", lines: [`wss://relay.example/h/${home}/pipe`], fingerprint: "a".repeat(32) };
const machineLine = { kind: "sealed", lines: [`wss://relay.example/i/${home}/m/${machine}/pipe`], fingerprint: "b".repeat(32) };
const peerId = "c".repeat(26);
const peerLine = { kind: "sealed", lines: [`wss://relay.example/i/${home}/m/${peerId}/pipe`], fingerprint: "d".repeat(32) };

describe("connection destination and pairing authority", () => {
  test("a machine destination identifies its installation without becoming the pairing authority", () => {
    const destination = pageDestination(parseTendAddress(direct));
    expect(destination).toEqual({ kind: "machine", base: direct, address: direct, installationId: home, machineId: machine });
    const authority = pageDestination(parseTendAddress(`${relay}/h/${home}/`));
    expect(authority).toEqual({ kind: "pairing-authority", base: `${relay}/h/${home}/`, address: `${relay}/h/${home}/`, homeId: home });
    expect(destination.base).toBe(direct);
  });

  test("the pairing fragment is transient and never part of a destination", () => {
    const authority = pageDestination(parseTendAddress(`${relay}/h/${home}/#pair=ABCD-EFGH&key=${"a".repeat(32)}`));
    expect(JSON.stringify(authority)).not.toContain("ABCD");
    expect(pageDestination(parseTendAddress(`${direct}#pair=ABCD-EFGH`))).not.toHaveProperty("fragment");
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
      expect(() => store.rememberMachines([{ ...machineLine, lines: [`wss://relay.example/i/${"d".repeat(26)}/m/${machine}/pipe`] }])).toThrow();
      expect(store.machines()).toEqual([{ ...machineLine, fingerprint: "e".repeat(32) }]);
    } finally { await window.happyDOM.close(); }
  });

  test("the existing sealed home selection becomes the home without another pairing", async () => {
    const window = new Window();
    try {
      window.localStorage.setItem("tend.line", JSON.stringify({ lines: homeLine.lines, fingerprint: homeLine.fingerprint }));
      const store = createDestinationStore(window.localStorage, relay);
      expect(store.home()).toEqual(homeLine);
      store.rememberMachines([machineLine]);
      expect(store.read({ canSeal: true })).toEqual(homeLine);
    } finally { await window.happyDOM.close(); }
  });
});
