import { describe, expect, test } from "bun:test";

import {
  PROBE_TIMEOUT_MS,
  REOPEN_LADDER_MS,
  probeTendPage,
  reopenDelay,
  lookupPairingHome,
} from "../bootstrap/reconnect.js";

describe("pairing code lookup", () => {
  test("a fetch that ignores abort cannot strand Connecting", async () => {
    let signal;
    await expect(lookupPairingHome("https://relay.example", "ABCD-EFGH", {
      fetch: (_url, init) => { signal = init.signal; return new Promise(() => {}); },
      timeoutMs: 1,
    })).rejects.toThrow("The pairing lookup timed out.");
    expect(signal.aborted).toBe(true);
  });

  test("the deadline includes the response body", async () => {
    await expect(lookupPairingHome("https://relay.example", "ABCD-EFGH", {
      fetch: async () => new Response(new ReadableStream({ start() {} })),
      timeoutMs: 1,
    })).rejects.toThrow("The pairing lookup timed out.");
  });

  test("returns the home and preserves refusal status without waiting for a body", async () => {
    const result = await lookupPairingHome("https://relay.example", "ABCD-EFGH", {
      fetch: async (url, init) => {
        expect(url).toBe("https://relay.example/pair-lookup");
        expect(JSON.parse(init.body)).toEqual({ code: "ABCD-EFGH" });
        return Response.json({ home: "one" });
      },
    });
    expect(result).toEqual({ status: 200, home: "one" });
    expect(await lookupPairingHome("https://relay.example", "ABCD-EFGH", {
      fetch: async () => new Response(new ReadableStream({ start() {} }), { status: 429 }),
    })).toEqual({ status: 429 });
  });
});

describe("the remembered Tend reconnect ladder", () => {
  test("climbs quickly, then keeps using its last rung", () => {
    expect(REOPEN_LADDER_MS.map((_, rung) => reopenDelay(rung))).toEqual([
      1000,
      2000,
      4000,
      8000,
      16000,
    ]);
    expect(reopenDelay(REOPEN_LADDER_MS.length)).toBe(16000);
    expect(reopenDelay(REOPEN_LADDER_MS.length + 10)).toBe(16000);
  });
});

describe("the launcher's page probe", () => {
  test("an https navigation has a hard deadline even when WebKit ignores abort", async () => {
    let signal;
    const result = await probeTendPage("https://relay.example/i/install/m/machine/", {
      fetch: (_input, init) => {
        signal = init.signal;
        return new Promise(() => {});
      },
      timeoutMs: 1,
    });

    expect(result).toBe(false);
    expect(signal?.aborted).toBe(true);
    expect(PROBE_TIMEOUT_MS).toBe(3000);
  });

  test("probes the page itself and treats any answered navigation as reachable", async () => {
    let seen;
    const result = await probeTendPage("https://relay.example/i/install/m/machine/", {
      fetch: async (input, init) => {
        seen = { input, init };
        return new Response(null, { status: 503 });
      },
      timeoutMs: 100,
    });

    expect(result).toBe(true);
    expect(seen?.input).toBe("https://relay.example/i/install/m/machine/");
    expect(seen?.init).toMatchObject({
      mode: "no-cors",
      cache: "no-store",
      headers: { accept: "text/html" },
    });
  });
});
