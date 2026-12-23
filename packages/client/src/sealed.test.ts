import { expect, test } from "bun:test";

import { wireHealthPath, WIRE_MARK } from "../../protocol/src/wire";
import { FAKE_START, fakeWorld } from "../../world/src/fake";
import { sceneDaemon } from "../test-support/relay-scene";
import { openLine, type Opening } from "./sealed";

const STAYS = new AbortController().signal;

const opened = async (
  theirs: string,
  ours: string,
): Promise<{
  readonly opening: Opening;
  readonly asked: readonly string[];
}> => {
  const fake = fakeWorld(FAKE_START);
  const daemon = await sceneDaemon(
    fake,
    { reachable: true, script: {}, stream: [], live: [] },
    [],
  );
  daemon.wire(theirs);
  const opening = await openLine(
    { lines: fake.lines, crypto: fake.world.crypto, clock: fake.clock },
    daemon.sealed,
    daemon.sealed.key,
    { kind: "prove" },
    { wire: ours, version: "0.1.2" },
    () => {},
    STAYS,
  );
  if (opening.kind === "open") opening.line.close();
  return { opening, asked: daemon.asked.map((one) => one.path) };
};

test("a daemon whose plain health names the phone's wire is proved to after that one ask", async () => {
  const { opening, asked } = await opened(WIRE_MARK, WIRE_MARK);
  expect([opening.kind, asked]).toEqual(["open", ["/v1/health"]]);
});

test("a daemon from before phones asked for their wire refuses the asked health as a path it does not serve, and its plain health says which side is behind", async () => {
  const { opening, asked } = await opened("36q4hnmhriyto", WIRE_MARK);
  expect([opening, asked]).toEqual([
    {
      kind: "down",
      down: {
        kind: "outdated",
        met: {
          kind: "differs",
          behind: "daemon",
          ours: "0.1.2",
          theirs: "0.1.1+scene",
        },
      },
    },
    ["/v1/health", wireHealthPath(WIRE_MARK)],
  ]);
});
