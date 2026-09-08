import { describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { createDestinationStore, pageDestination, pairingInvitation } from "../bootstrap/connection-model.js";
import { parseTendAddress } from "../bootstrap/pair-url.js";

const relay = "https://relay.example";
const home = "s4bxaw6gfqo3joeiuby64khe4b";
const machine = "o6v7jaozchxo4ft6w3hvjg4g43";
const direct = `${relay}/i/${home}/m/${machine}/`;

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
