import { afterEach, expect, test } from "bun:test";

import { TendyId } from "../../../../packages/protocol/src/index";
import { realWorld } from "../../../../packages/world/src/real";
import { pulse } from "../serve/pulse";
import { openWriter } from "../state/index";
import { cleanupScratch, scratch } from "../test-support/compose-harness";
import { olderGitWords, tellOlderGit } from "./index";

afterEach(cleanupScratch);

const HOME = TendyId.spelled("t-home");

test("Home hears once per machine, after Tend first isolates a clone through older Git, and a notice that did not arrive is told again", async () => {
  const opened = await openWriter(
    realWorld(),
    `${await scratch()}/state`,
    "peer",
  );
  if (opened.kind !== "opened") throw new Error(opened.kind);
  const { writer } = opened;
  const changes = pulse();
  const stop = new AbortController();
  const isolated = Promise.withResolvers<string>();
  let connected = false;
  const sent: string[] = [];
  const told = () =>
    tellOlderGit(
      {
        writer,
        home: () => (connected ? HOME : null),
        tell: async (to, words) => {
          expect(to).toBe(HOME);
          sent.push(words);
          if (sent.length === 1) throw new Error("disconnected");
        },
        changes,
        signal: stop.signal,
      },
      "devbox",
      () => isolated.promise,
    );
  try {
    const pending = told();
    connected = true;
    changes.touch();
    expect(sent).toEqual([]);
    isolated.resolve("git version 2.39.5 (Apple Git-154)");
    await expect(pending).rejects.toThrow("disconnected");
    await told();
    await told();
    expect(sent).toEqual([
      olderGitWords("devbox", "git version 2.39.5 (Apple Git-154)"),
      olderGitWords("devbox", "git version 2.39.5 (Apple Git-154)"),
    ]);
    expect(sent[0]).toContain("Git LFS");
    expect(sent[0]).toContain("2.41 or newer");
  } finally {
    stop.abort();
    await writer.close();
  }
});

test("a machine whose Git never needs the older isolation tells nothing", async () => {
  const opened = await openWriter(
    realWorld(),
    `${await scratch()}/state`,
    "peer",
  );
  if (opened.kind !== "opened") throw new Error(opened.kind);
  const stop = new AbortController();
  const sent: string[] = [];
  try {
    const pending = tellOlderGit(
      {
        writer: opened.writer,
        home: () => HOME,
        tell: async (_, words) => {
          sent.push(words);
        },
        changes: pulse(),
        signal: stop.signal,
      },
      "devbox",
      async () => null,
    );
    await pending;
    expect(sent).toEqual([]);
  } finally {
    stop.abort();
    await opened.writer.close();
  }
});
