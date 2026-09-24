import { describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { createDestinationStore, pageDestination, pairingInvitation } from "../bootstrap/connection-model.js";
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
    const invitation = pairingInvitation(relay, home, "ABCD-EFGH");
    expect(invitation.authority).toEqual({ kind: "pairing-authority", base: `${relay}/h/${home}/`, address: `${relay}/h/${home}/`, homeId: home });
    expect(invitation.fragment).toBe("#pair=ABCD-EFGH");
    expect(destination.base).toBe(direct);
  });

  test("a direct gateway does not invent an installation or machine identity", () => {
    expect(pageDestination(parseTendAddress("192.168.0.217:7420"))).toEqual({
      kind: "gateway", base: "http://192.168.0.217:7420/", address: "192.168.0.217:7420",
    });
  });

  test("the pairing fragment is transient and never part of a destination", () => {
    const invitation = pairingInvitation(relay, home, "ABCD-EFGH");
    expect(JSON.stringify(invitation.authority)).not.toContain("ABCD");
    expect(pageDestination(parseTendAddress(`${direct}#pair=ABCD-EFGH`))).not.toHaveProperty("fragment");
  });
});

describe("remembered destination", () => {
  test("a home and its machines stand side by side, with the last used machine first for failover", async () => {
    const window = new Window();
    try {
      const store = createDestinationStore(window.localStorage, relay);
      store.remember(homeLine);
      store.rememberMachines([machineLine, peerLine]);
      expect(store.read()).toEqual(homeLine);
      expect(store.fallbackFromHome()).toEqual(machineLine);
      store.remember(peerLine);
      expect(store.read()).toEqual(peerLine);
      expect(store.home()).toEqual(homeLine);
      expect(store.fallbackFromHome()).toEqual(peerLine);
      store.remember(homeLine);
      expect(store.read()).toEqual(homeLine);
      expect(store.machines()).toEqual([machineLine, peerLine]);
      expect(store.fallbackFromHome()).toEqual(peerLine);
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
      expect(store.fallbackFromHome()).toEqual({ ...machineLine, fingerprint: "e".repeat(32) });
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
      expect(store.fallbackFromHome()).toEqual(machineLine);
      expect(store.read()).toEqual(homeLine);
    } finally { await window.happyDOM.close(); }
  });
  test("opening a legacy machine address preserves that exact destination across launches", async () => {
    const window = new Window();
    try {
      window.localStorage.setItem("tend.address", direct);
      const first = createDestinationStore(window.localStorage, relay).read();
      expect(first.kind).toBe("machine");
      createDestinationStore(window.localStorage, relay).remember(first);
      expect(createDestinationStore(window.localStorage, relay).read()).toEqual(first);
      expect(window.localStorage.getItem("tend.address")).toBe(direct);
    } finally { await window.happyDOM.close(); }
  });

  test("selecting a machine replaces a sealed destination instead of leaving it to win next launch", async () => {
    const window = new Window();
    try {
      const store = createDestinationStore(window.localStorage, relay);
      store.remember({ kind: "sealed", lines: ["wss://old.example/pipe"], fingerprint: "old" });
      expect(store.read().kind).toBe("sealed");
      const destination = pageDestination(parseTendAddress(direct));
      store.remember(destination);
      expect(store.read()).toEqual(destination);
      expect(window.localStorage.getItem("tend.line")).toBeNull();
      store.remember({ kind: "sealed", lines: ["wss://new.example/pipe"], fingerprint: "new" });
      expect(window.localStorage.getItem("tend.address")).toBeNull();
    } finally { await window.happyDOM.close(); }
  });

  test("a corrupt sealed record cannot hide a valid machine destination", async () => {
    const window = new Window();
    try {
      window.localStorage.setItem("tend.line", "not json");
      window.localStorage.setItem("tend.address", direct);
      expect(createDestinationStore(window.localStorage, relay).read().kind).toBe("machine");
    } finally { await window.happyDOM.close(); }
  });
});
