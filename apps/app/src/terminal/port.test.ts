import { describe, expect, test } from "bun:test";

import {
  answered,
  failed,
  fakeClient,
} from "../../../../packages/client/src/fake";
import { TendyId } from "../../../../packages/protocol/src/index";
import { terminalPort } from "./port";

const FERN = TendyId.spelled("t-fern");

const LINK_DOWN = "The link to devbox is down, so the call did not reach it.";

describe("a Tendy's terminal, through the daemon's procedures", () => {
  test("bytes go out and come back as base64, every call names the Tendy and the lease, and a refusal comes back as its words", async () => {
    const client = fakeClient({
      reachable: true,
      script: {
        "terminals.open": () => answered({ machine: "devbox" }),
        "terminals.read": () =>
          answered({ kind: "output", chunks: ["cmVhZHkNCg==", "8J+Mvw=="] }),
        "terminals.write": () => answered({ written: "lease-1" }),
        "terminals.resize": () => failed(503, "unreachable", LINK_DOWN),
        "terminals.close": () => answered({ closed: "lease-1" }),
      },
      stream: [],
      live: [],
    });
    const port = terminalPort(client, FERN);

    expect(await port.open("lease-1", { rows: 24, cols: 80 })).toEqual({
      kind: "opened",
    });
    const read = await port.read("lease-1");
    expect(
      read.kind === "output"
        ? read.chunks.map((chunk) => new TextDecoder().decode(chunk))
        : read,
    ).toEqual(["ready\r\n", "🌿"]);
    expect(
      await port.write("lease-1", new TextEncoder().encode("ls\n")),
    ).toBeNull();
    expect(await port.resize("lease-1", { rows: 40, cols: 120 })).toBe(
      LINK_DOWN,
    );
    await port.close("lease-1");

    expect(client.calls).toEqual([
      {
        name: "terminals.open",
        input: { tendy: FERN, lease: "lease-1", rows: 24, cols: 80 },
      },
      { name: "terminals.read", input: { tendy: FERN, lease: "lease-1" } },
      {
        name: "terminals.write",
        input: { tendy: FERN, lease: "lease-1", bytes: "bHMK" },
      },
      {
        name: "terminals.resize",
        input: { tendy: FERN, lease: "lease-1", rows: 40, cols: 120 },
      },
      { name: "terminals.close", input: { tendy: FERN, lease: "lease-1" } },
    ]);
  });

  test("a read the daemon answers closed or failed is passed on as it is, and an unreachable daemon fails it in words", async () => {
    const answers = [
      answered({ kind: "closed" }),
      answered({ kind: "failed", why: "The terminal viewer stopped reading." }),
    ];
    const client = fakeClient({
      reachable: true,
      script: { "terminals.read": () => answers.shift()! },
      stream: [],
      live: [],
    });
    const port = terminalPort(client, FERN);
    const reads = [await port.read("lease-1"), await port.read("lease-1")];
    client.reaches(false);
    reads.push(await port.read("lease-1"));
    expect(reads).toEqual([
      { kind: "closed" },
      { kind: "failed", why: "The terminal viewer stopped reading." },
      { kind: "failed", why: "nothing answers at the daemon's address" },
    ]);
  });

  test("streaming delivers decoded chunks and ends on closed", async () => {
    const answers = [
      answered({ kind: "output", chunks: ["cmVhZHk="] }),
      answered({ kind: "closed" }),
    ];
    const client = fakeClient({
      reachable: true,
      script: { "terminals.read": () => answers.shift()! },
      stream: [],
      live: [],
    });
    const port = terminalPort(client, FERN);
    const seen: string[] = [];
    await port.stream("lease-1", new AbortController().signal, (reading) => {
      seen.push(
        reading.kind === "output"
          ? reading.chunks
              .map((chunk) => new TextDecoder().decode(chunk))
              .join("")
          : reading.kind,
      );
    });
    expect(seen).toEqual(["ready", "closed"]);
  });
});
