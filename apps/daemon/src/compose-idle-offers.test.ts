import { afterEach, expect, test } from "bun:test";

import { isProjectQuestion } from "../../../packages/protocol/src/index";
import { offerWords } from "./idle-offers/index";
import {
  buildersAtHome,
  cleanupScratch,
  linesOf,
  nameOn,
  rowsOf,
  rpcAnswer,
  until,
  type Restarting,
} from "./test-support/compose-harness";

const MINUTE_MS = 60_000;

afterEach(cleanupScratch);

test("a Builder idle for an hour with nothing to wait for is offered to the Tendy it grows under, which reads it once, and a restart does not tell it again", async () => {
  const first = await buildersAtHome();
  await until(
    () => linesOf(first),
    (lines) =>
      lines.find((one) => one.id === first.builder)?.state.kind === "idle",
  );
  const words = offerWords(await nameOn(first, first.builder));
  const heard = async (daemon: Restarting): Promise<number> =>
    (await rowsOf(daemon, first.home)).filter((row) =>
      JSON.stringify(row).includes(words),
    ).length;
  const passes = async (daemon: Restarting, minutes: number) => {
    for (let left = minutes; left > 0; left -= 1) {
      daemon.clock.advance(MINUTE_MS);
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  };
  await passes(first, 30);
  const early = await heard(first);
  await passes(first, 32);
  const [question] = await until(
    async () =>
      (await rpcAnswer(first, "asks.list", first.app, {})).filter(
        isProjectQuestion,
      ),
    (asks) => asks.length === 1,
  );
  await rpcAnswer(first, "asks.answer", first.app, {
    ask: question!.id,
    version: question!.version,
    replies: [{ kind: "picked", labels: ["Leave them out"], words: "" }],
  });
  await until(
    () => heard(first),
    (count) => count > 0,
  );
  await first.stop();
  const again = await first.restart();
  await passes(again, 5);
  const after = await heard(again);
  await again.stop();
  expect([early, after]).toEqual([0, 1]);
});
