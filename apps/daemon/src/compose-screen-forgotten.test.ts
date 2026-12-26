import { afterEach, expect, test } from "bun:test";
import { mkdir } from "node:fs/promises";
import type { Json } from "../../../packages/protocol/src/index";
import { realWorld } from "../../../packages/world/src/real";
import { HOME_SAW } from "./overlay/forgotten";
import { openWriter } from "./state/index";
import {
  buildersAtHome,
  cleanupScratch,
  type Restarting,
} from "./test-support/compose-harness";
import { NOTHING_HELD, readHeld, writeHeld } from "./turns/held";
import type { Delivery } from "./turns/index";

afterEach(cleanupScratch);

const SPOKEN: Delivery = {
  by: { kind: "person" },
  words: "why? beside Build failed",
  kind: "words",
  id: null,
  goes: "now",
  files: [],
  pointed: [],
  letter: { words: "why?", about: { kind: "nothing" } },
  pressed: null,
  from: "here",
  seen: { app: "Terminal", title: "Build failed", text: "error" },
};

/** What waits for Home after a start, when what it might see before Tend stopped was this. */
const waitsAfterStart = async (
  saw: (kept: Json | null) => Json | null,
): Promise<readonly (readonly [string, boolean])[]> => {
  const first = await buildersAtHome();
  await first.stop();
  await (await first.restart()).stop();
  const { files } = realWorld();
  const folder = `${first.under}/conversations/${first.home}`;
  await mkdir(folder, { recursive: true });
  await writeHeld(files, `${folder}/held.json`, {
    ...NOTHING_HELD,
    stopped: true,
    words: [SPOKEN],
  });
  const opened = await openWriter(
    realWorld(),
    `${first.under}/state`,
    "what Home might see",
  );
  if (opened.kind !== "opened") throw new Error(opened.kind);
  try {
    await opened.writer.commit(
      (doc) => new Map([[HOME_SAW, saw(doc.part(HOME_SAW))]]),
    );
  } finally {
    await opened.writer.close();
  }
  const daemon: Restarting = await first.restart();
  try {
    expect(daemon.reports).toEqual([]);
    const read = await readHeld(files, `${folder}/held.json`);
    if (read.kind === "unreadable") throw new Error(read.why);
    return read.held.words.map((one) => [one.words, one.seen !== null]);
  } finally {
    await daemon.stop();
  }
};

test("words that waited over a restart keep what was on the screen while Home may see as much as before", async () => {
  expect(await waitsAfterStart((kept) => kept)).toEqual([
    ["why? beside Build failed", true],
  ]);
});

test("they lose it when an app was taken back and Tend ended before it could say so, and on the first start that asks which apps Home may see", async () => {
  const more: Json = {
    allowed: [{ bundle: "com.apple.Terminal", team: "apple" }],
    exclude: [],
  };
  for (const saw of [() => more, () => null])
    expect(await waitsAfterStart(saw)).toEqual([["why?", false]]);
});
