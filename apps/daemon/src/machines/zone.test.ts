import { describe, expect, test } from "bun:test";
import {
  PERSON_ZONE,
  type Json,
} from "../../../../packages/protocol/src/index";
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake";
import type { MachineId } from "../../../../packages/world/src/index";
import type { Forwarded, LinkState } from "../link/index";
import { openWriter } from "../state/index";
import { storedOn } from "../stored/index";
import { zonesTold } from "./zone";

const DEVBOX = "devbox" as MachineId;
const CONNECTED: LinkState = {
  kind: "connected",
  since: new Date(FAKE_START).toISOString(),
};
const DOWN: LinkState = {
  kind: "down",
  since: new Date(FAKE_START).toISOString(),
  why: "dropped",
  cause: "test",
  retryAt: new Date(FAKE_START).toISOString(),
};

const flushed = async (): Promise<void> => {
  for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
};

type Asked = {
  readonly zone: Json;
  readonly answer: (forwarded: Forwarded) => void;
};

const zonesWith = async () => {
  const fake = fakeWorld(FAKE_START);
  const opened = await openWriter(fake.world, "/under/state", "the zone test");
  if (opened.kind !== "opened") throw new Error(opened.kind);
  const stored = storedOn(opened.writer, fake.clock, () => []);
  const asked: Asked[] = [];
  const reported: string[] = [];
  let state: LinkState = CONNECTED;
  const zones = zonesTold({
    stored,
    link: () => ({
      state: () => state,
      request: (_id, _by, _procedure, zone) =>
        new Promise<Forwarded>((answer) => void asked.push({ zone, answer })),
    }),
    reaches: () => [DEVBOX],
    ids: fake.world.ids,
    report: (what, error) =>
      void reported.push(
        `${what}: ${error instanceof Error ? error.message : String(error)}`,
      ),
  });
  const life = new AbortController();
  const following = zones.follow(life.signal);
  const stop = async (): Promise<void> => {
    life.abort();
    for (const one of asked) one.answer({ kind: "answered", value: null });
    await following;
    await opened.writer.close();
  };
  return {
    stored,
    zones,
    asked,
    reported,
    drop: () => void (state = DOWN),
    mend: () => void (state = CONNECTED),
    stop,
  };
};

describe("the person's zone told to a linked machine", () => {
  test("a write of the zone answers at once while the linked machine has not answered, and the zone written last is the one told next", async () => {
    const { stored, asked, stop } = await zonesWith();
    const first = await stored.write(PERSON_ZONE, "Asia/Tokyo");
    await flushed();
    const second = await stored.write(PERSON_ZONE, "Europe/Berlin");
    const third = await stored.write(PERSON_ZONE, "America/Chicago");
    await flushed();
    const waiting = asked.map((one) => one.zone);
    asked[0]!.answer({ kind: "answered", value: "Asia/Tokyo" });
    await flushed();
    const told = asked.map((one) => one.zone);
    await stop();
    expect([first.kind, second.kind, third.kind]).toEqual([
      "done",
      "done",
      "done",
    ]);
    expect([waiting, told]).toEqual([
      ["Asia/Tokyo"],
      ["Asia/Tokyo", "America/Chicago"],
    ]);
  });

  test("a telling cut off by a dropped link is not reported, since the next connect tells it again; one the machine refuses while connected is", async () => {
    const { stored, zones, asked, reported, drop, mend, stop } =
      await zonesWith();
    const fault = (reason: string): Forwarded => ({
      kind: "fault",
      fault: {
        machine: DEVBOX,
        procedure: "person.zoneTold",
        reason,
        waitMs: null,
      },
    });
    await stored.write(PERSON_ZONE, "Asia/Tokyo");
    await flushed();
    drop();
    asked[0]!.answer(fault("the link dropped"));
    await flushed();
    const afterDrop = [...reported];
    mend();
    const again = zones.connected();
    await flushed();
    asked[1]!.answer(fault("no such procedure"));
    await again;
    await stop();
    expect([afterDrop, asked.map((one) => one.zone)]).toEqual([
      [],
      ["Asia/Tokyo", "Asia/Tokyo"],
    ]);
    expect(reported).toEqual([
      "telling devbox the person's time zone: no such procedure",
    ]);
  });

  test("a linked machine takes a zone named in words and refuses one that names none", async () => {
    const { stored, zones, stop } = await zonesWith();
    const taken = await zones.take("Asia/Tokyo");
    const refused = await zones
      .take("Mars/Olympus")
      .catch((error: unknown) =>
        error instanceof Error ? error.message : String(error),
      );
    const kept = stored.read(PERSON_ZONE);
    await stop();
    expect(taken).toBe("Asia/Tokyo");
    expect(refused).toBe(
      `a time zone is named in words, such as Europe/Berlin, and "Mars/Olympus" names none`,
    );
    expect(kept).toEqual({ kind: "read", answer: { value: "Asia/Tokyo" } });
  });
});
