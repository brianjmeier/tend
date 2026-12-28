import { afterEach, expect, test } from "bun:test";
import type { Json } from "../../../packages/protocol/src/index";
import { realWorld } from "../../../packages/world/src/real";
import { warnLegacyLeases } from "./leasehold/legacy";
import { partKey } from "./runtime/stores";
import { pulse } from "./serve/pulse";
import { openWriter } from "./state/index";
import {
  buildersAtHome,
  cleanupScratch,
  mailRows,
  rpcAnswer,
  sayOf,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const pools = ["browsers", "databases", "servers"];
const keys = pools.map((pool) => partKey(["tools", pool, "leases"]));

for (const live of [true, false]) {
  test(
    live
      ? "Home hears once about resources from an earlier Tend without disclosing or changing them"
      : "empty records, unstarted requests and failed allocations need no notice",
    async () => {
      const first = await buildersAtHome();
      await first.stop();
      const data: Json[] = live
        ? [
            {
              a: {
                state: { kind: "ready", connect: { url: "private-endpoint" } },
              },
            },
            {
              b: {
                state: { kind: "stopped" },
                built: { login: "private-login" },
              },
            },
            { c: { state: { kind: "asked", building: true } } },
          ]
        : [
            {},
            { d: { state: { kind: "failed", resume: false }, built: null } },
            { e: { state: { kind: "asked", building: false }, built: null } },
          ];
      const open = async () => {
        const opened = await openWriter(
          realWorld(),
          first.under + "/state",
          "previous Tend",
        );
        if (opened.kind !== "opened") throw Error(opened.kind);
        return opened.writer;
      };
      const writer = await open();
      try {
        await writer.commit(
          () => new Map(keys.map((key, i) => [key, data[i]!])),
        );
      } finally {
        await writer.close();
      }
      let daemon = await first.restart();
      try {
        for (const words of ["hello", "again"]) {
          await rpcAnswer(daemon, "tendies.say", daemon.app, {
            tendy: first.home,
            words,
            id: sayOf(words),
            goes: "now",
            files: [],
            pointed: [],
          });
          const notices = (await mailRows(daemon, first.home)).flatMap((row) =>
            row.kind === "mail" && row.words.includes("Leasehold")
              ? [row.words]
              : [],
          );
          expect(notices).toHaveLength(live ? 1 : 0);
          if (live) {
            for (const pool of pools) expect(notices[0]).toContain(pool);
            expect(notices[0]).not.toContain("private-");
          }
          if (words === "hello") daemon = await daemon.restart();
        }
      } finally {
        await daemon.stop();
      }
      const after = await open();
      try {
        expect(keys.map((key) => after.doc().part(key))).toEqual(data);
      } finally {
        await after.close();
      }
    },
  );
}

test("a peer waits for Home and retries an undelivered notice on restart", async () => {
  const first = await buildersAtHome();
  await first.stop();
  const opened = await openWriter(realWorld(), first.under + "/state", "peer");
  if (opened.kind !== "opened") throw new Error(opened.kind);
  const { writer } = opened;
  const changes = pulse();
  const stop = new AbortController();
  let connected = false;
  const sent: string[] = [];
  const notify = () =>
    warnLegacyLeases(
      {
        writer,
        home: () => (connected ? first.home : null),
        tell: async (_, words) => {
          sent.push(words);
          if (sent.length === 1) throw new Error("disconnected");
        },
        changes,
        signal: stop.signal,
      },
      "devbox",
    );
  try {
    await writer.commit(
      () =>
        new Map([
          [
            partKey(["tools", "databases", "leases"]),
            { old: { state: { kind: "failed" }, built: { login: "secret" } } },
          ],
        ]),
    );
    const pending = notify();
    expect(sent).toEqual([]);
    connected = true;
    changes.touch();
    await expect(pending).rejects.toThrow("disconnected");
    await notify();
    await notify();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toContain("devbox (databases)");
    expect(sent[1]).not.toContain("secret");
  } finally {
    stop.abort();
    await writer.close();
  }
});
