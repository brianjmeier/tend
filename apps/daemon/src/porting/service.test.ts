import { describe, expect, test } from "bun:test";

import {
  BuildId,
  TendyId,
  type Answer,
  type TendyStart,
} from "../../../../packages/protocol/src/index";
import { refused } from "../../../../packages/tend/src/answers";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import {
  awaitingResults,
  callWords,
  porting,
  PORT_WITHIN_MS,
  stagedDaemon,
} from "./service";

const UNDER = "/home/someone/tend";
const BUILD = BuildId.spelled("0.0.14+0123456789ab");
const AGENT = TendyId.spelled("t-porter");

const NOT_HERE: Answer = refused("invalid", "not in this test");

const serviceIn = (folder: string | null, started: TendyStart[] = []) => {
  const fake = fakeWorld(FAKE_START);
  const service = porting({
    world: fake.world,
    under: UNDER,
    sdk: "/Applications/Tend.app/Contents/Resources/code",
    reach: () => [],
    folder: () => folder,
    home: () => TendyId.spelled("t-home"),
    start: async (start): Promise<Answer> => {
      started.push(start);
      return NOT_HERE;
    },
    resultOf: () => NOT_HERE,
    asks: () => null,
    say: async () => NOT_HERE,
  });
  return { fake, service };
};

describe("the porting service", () => {
  test("a machine with no toolkit folder has nothing to port, and no agent starts", async () => {
    const started: TendyStart[] = [];
    const { service } = serviceIn(null, started);
    const answer = await service.port(BUILD);
    expect(answer.kind === "done" && "fits" in answer.done).toBe(true);
    expect(started).toEqual([]);
  });

  test("a build that is not staged is refused, so the shell keeps its refusal", async () => {
    const { service } = serviceIn("/home/someone/gardens");
    const answer = await service.port(BUILD);
    expect(
      answer.kind === "refused" &&
        answer.refusal.why.includes(`build ${BUILD} is not staged`),
    ).toBe(true);
  });

  test("the staged daemon is found in a Mac bundle or a Linux folder", async () => {
    const { fake } = serviceIn(null);
    expect(await stagedDaemon(fake.files, UNDER, BUILD)).toBeNull();
    const linux = `${UNDER}/installs/staged/${BUILD}/Tend/bin/tend-daemon`;
    await fake.files.createDirAll(`${UNDER}/installs/staged/${BUILD}/Tend/bin`);
    await fake.files.writePrivate(linux, new Uint8Array([1]));
    expect(await stagedDaemon(fake.files, UNDER, BUILD)).toBe(linux);
    const runtime = `${UNDER}/installs/staged/${BUILD}/Tend/bin/tend-runtime`;
    await fake.files.writePrivate(runtime, new Uint8Array([2]));
    expect(await stagedDaemon(fake.files, UNDER, BUILD)).toBe(runtime);
  });

  test("the agent's result ends the wait, and an agent that leaves none fails it at the deadline", async () => {
    const { fake } = serviceIn(null);
    const results = awaitingResults(fake.clock);
    const resulted = results.wait(AGENT, false);
    results.resulted(AGENT);
    expect(await resulted).toEqual({ kind: "ended" });
    expect(await results.wait(AGENT, true)).toEqual({ kind: "ended" });
    const silent = results.wait(AGENT, false);
    fake.clock.advance(PORT_WITHIN_MS);
    expect(await silent).toEqual({
      kind: "failed",
      why: `it left no result within ${PORT_WITHIN_MS / 60_000} minutes`,
    });
  });

  test("the call names what is left and the edits kept for review", () => {
    const words = callWords({
      folder: "/home/someone/gardens",
      build: BUILD,
      left: { kind: "agent", why: "it left no result within 20 minutes" },
      changed: ["roles/upkeep.ts"],
    });
    expect(words).toContain("it left no result within 20 minutes");
    expect(words).toContain(
      "roles/upkeep.ts stay in the folder, not committed",
    );
  });
});
