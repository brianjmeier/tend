import { FAKE_PROGRAM } from "../../../../../packages/world/src/fake";
import type { Processes } from "../../../../../packages/world/src/index";
import { RELAY_HERE_PORT, relayRunner, type RelayRunner } from "../relay-here";

export const relayHereIn = (processes: Pick<Processes, "pipe">): RelayRunner =>
  relayRunner({
    processes,
    program: FAKE_PROGRAM,
    code: "/opt/tend/code",
    port: RELAY_HERE_PORT,
    changed: () => {},
    report: () => {},
  });
