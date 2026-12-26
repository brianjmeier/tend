import { expect, test } from "bun:test";
import { SayId, TEND_HAND } from "../../../../packages/protocol/src/index";
import { memFiles } from "../../../../packages/world/src/fake";
import { NOTHING_HELD, readHeld, writeHeld } from "./held";
import type { Delivery } from "./index";

const PATH = "/held.json";

const screen: Delivery = {
  reminder: null,
  by: TEND_HAND,
  words: "What the screen showed",
  kind: "mail",
  id: SayId.spelled("say-screen"),
  goes: "after",
  files: [],
  pointed: [],
  letter: null,
  pressed: null,
  from: "here",
  seen: { app: "Terminal", title: "bun test", text: "error" },
};

test("what the screen showed stays the screen's across a restart, and a delivery kept before the screen was seen reads as no screen", async () => {
  const files = memFiles();
  await writeHeld(files, PATH, { ...NOTHING_HELD, words: [screen] });
  const kept = await readHeld(files, PATH);
  const { seen: _seen, reminder: _reminder, ...before } = screen;
  await files.writePrivate(
    PATH,
    new TextEncoder().encode(
      JSON.stringify({ ...NOTHING_HELD, words: [before] }),
    ),
  );
  const older = await readHeld(files, PATH);
  expect([kept, older]).toEqual([
    { kind: "read", held: { ...NOTHING_HELD, words: [screen] } },
    {
      kind: "read",
      held: { ...NOTHING_HELD, words: [{ ...screen, seen: null }] },
    },
  ]);
});

test("a file kept before the mail of a running turn was written down reads as none", async () => {
  const files = memFiles();
  const { reading: _reading, ...before } = NOTHING_HELD;
  await files.writePrivate(
    PATH,
    new TextEncoder().encode(JSON.stringify(before)),
  );
  expect(await readHeld(files, PATH)).toEqual({
    kind: "read",
    held: NOTHING_HELD,
  });
});

test("a file kept before words no program had shown a sign of were written down reads as none", async () => {
  const files = memFiles();
  const { unseen: _unseen, ...before } = NOTHING_HELD;
  await files.writePrivate(
    PATH,
    new TextEncoder().encode(JSON.stringify(before)),
  );
  expect(await readHeld(files, PATH)).toEqual({
    kind: "read",
    held: NOTHING_HELD,
  });
});

test("with no turn running, the file holds only what the released Tend before this one reads, so going back to it loses no waiting words", async () => {
  const files = memFiles();
  await writeHeld(files, PATH, { ...NOTHING_HELD, words: [screen] });
  const written = JSON.parse(
    new TextDecoder().decode(await files.read(PATH)),
  ) as Record<string, unknown>;
  expect(Object.keys(written).sort()).toEqual([
    "fyis",
    "keep",
    "notice",
    "putBack",
    "stopped",
    "words",
  ]);
  expect(await readHeld(files, PATH)).toEqual({
    kind: "read",
    held: { ...NOTHING_HELD, words: [screen] },
  });
});
