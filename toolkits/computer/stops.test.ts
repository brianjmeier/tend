import { describe, expect, test } from "bun:test";
import { FAKE_START, fakeWorld } from "../../packages/world/src/fake";
import type { TendyId } from "tend";
import { stopsIn } from "./stops";

const FOLDER = { kind: "folder", path: "/kept/computer" } as const;
const FILE = `${FOLDER.path}/stops.json`;
const alone = (tendy: string, wroteAt: string) => [
  { tendy: tendy as TendyId, wroteAt },
];
const at = (ms: number) => new Date(ms).toISOString();

describe("whom the person stopped", () => {
  test.each(["{ torn", '["t-1"]'])(
    "a file that is there and does not read (%s) holds everyone until the person writes to them, over a restart too",
    async (torn) => {
      const { world, clock } = fakeWorld(FAKE_START);
      await world.files.createDirAll(FOLDER.path);
      await world.files.writeAtomic(FILE, new TextEncoder().encode(torn));
      const before = at(clock.now());
      const stops = stopsIn(world, FOLDER);
      for (const tendy of ["t-1", "t-2"])
        expect(await stops.holds(alone(tendy, before))).toBe("unread");
      clock.advance(1_000);
      const wrote = at(clock.now());
      expect(await stops.holds(alone("t-1", wrote))).toBeNull();
      clock.advance(1_000);
      const again = stopsIn(world, FOLDER);
      expect(await again.holds(alone("t-1", wrote))).toBeNull();
      expect(await again.holds(alone("t-2", before))).toBe("unread");
    },
  );

  test("no file yet holds nobody", async () => {
    const { world } = fakeWorld(FAKE_START);
    expect(await stopsIn(world, FOLDER).holds(alone("t-1", ""))).toBeNull();
  });
});
