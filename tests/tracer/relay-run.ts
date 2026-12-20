import { relayRunner } from "../../apps/daemon/src/phone/relay-here";
import type { RelayHere } from "../../packages/protocol/src/relay-here";
import { realWorld } from "../../packages/world/src/real";

const SAYS_MS = 20_000;

const LOOK_MS = 25;

export type RelayRun = {
  readonly shown: RelayHere;
  readonly health: string;
  readonly stopped: RelayHere;
  readonly after: string;
  readonly reported: readonly string[];
};

export const freePort = (): number => {
  const held = Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: { data: () => {} },
  });
  const port = held.port;
  held.stop(true);
  return port;
};

const answerOf = (port: number): Promise<string> =>
  fetch(`http://127.0.0.1:${port}/health`).then(
    async (answer) => JSON.stringify(await answer.json()),
    () => "no answer",
  );

const settledFrom = async (read: () => RelayHere): Promise<RelayHere> => {
  for (
    let waited = 0;
    waited < SAYS_MS && read().kind === "starting";
    waited += LOOK_MS
  )
    await Bun.sleep(LOOK_MS);
  return read();
};

export const relayRun = async (
  program: string,
  code: string,
  port: number,
): Promise<RelayRun> => {
  const reported: string[] = [];
  const runner = relayRunner({
    processes: realWorld().processes,
    program,
    code,
    port,
    changed: () => {},
    report: (what, error) => void reported.push(`${what}: ${String(error)}`),
  });
  try {
    await runner.turn(true, "");
    const shown = await settledFrom(() => runner.shown());
    const health = await answerOf(port);
    await runner.turn(false, "");
    return {
      shown,
      health,
      stopped: runner.shown(),
      after: await answerOf(port),
      reported,
    };
  } finally {
    await runner.stop();
  }
};
