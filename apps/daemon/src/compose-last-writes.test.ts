import { afterEach, expect, test } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";

import { INLINE_BYTES } from "../../../packages/protocol/src/index";
import type { World } from "../../../packages/world/src/index";
import {
  cleanupScratch,
  FAKE_REPO,
  homeOf,
  linkedPairOn,
  listedOn,
  rpc,
  settleFor,
  shaping,
  startOn,
  tendyToken,
  unshaped,
} from "./test-support/compose-harness";
import { BUILT, keptCode } from "./test-support/compose-peer-harness";

afterEach(async () => {
  unshaped();
  await cleanupScratch();
});

const mailingCode = async (): Promise<string> => {
  const code = await keptCode();
  const builder = `${code}/roles/builder.ts`;
  const written = await readFile(builder, "utf8");
  await writeFile(
    builder,
    written.replace(`"messages.ask"`, `"messages.ask", "messages.mail"`),
  );
  return code;
};

const longLettersHeld = () => {
  const reached = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  const events: string[] = [];
  const holding = ({ files, ...world }: World): World => {
    const writeAtomic = async (
      path: string,
      bytes: Uint8Array,
    ): Promise<void> => {
      const isLetter = /\/mail\/[^/]+\.txt$/.test(path);
      if (isLetter) {
        reached.resolve();
        await released.promise;
      }
      await files.writeAtomic(path, bytes);
      if (isLetter) events.push("letter");
      if (path.endsWith("/parked.json")) events.push("parked");
    };
    return { ...world, files: { ...files, writeAtomic } };
  };
  return {
    events,
    reached: reached.promise,
    release: released.resolve,
    holding,
  };
};

test("a daemon stopped while a letter is on its way to a Tendy has stopped only once the letter is written and parked for its next start", async () => {
  const { events, reached, release, holding } = longLettersHeld();
  shaping.world = (world, machine) =>
    machine.kind === "linked" ? holding(world) : world;
  const pair = await linkedPairOn(
    await mailingCode(),
    BUILT,
    FAKE_REPO,
    "yolo",
    "dialing",
  );
  const root = await homeOf(pair.home);
  await startOn(pair.home, root, "local", "yolo");
  const sender = tendyToken(pair.home, pair.home.program.launches().length - 1);
  const reader = await startOn(pair.home, root, "devbox", "yolo");
  await listedOn(pair.home, reader);
  const mailed = rpc(pair.home, "tools.call", sender, {
    call: "messages.mail",
    input: { to: reader, body: "oak ".repeat(INLINE_BYTES) },
  });
  await Promise.race([
    reached,
    mailed.then(({ body }) => {
      throw new Error(`nothing was held: ${JSON.stringify(body)}`);
    }),
  ]);
  events.length = 0;
  const stopping = pair
    .far()
    .stop()
    .then(() => events.push("stopped"));
  await Promise.race([stopping, settleFor(150)]);
  release();
  await stopping;
  expect(events).toEqual(["letter", "parked", "stopped"]);
  await pair.stop();
  await mailed;
});
