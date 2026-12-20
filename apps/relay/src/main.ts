import {
  ENDS_WITH_PARENT,
  RELAY_SAYS,
  relayListeningLine,
} from "../../../packages/protocol/src/relay-here";
import {
  systemRandom,
  systemVerifying,
} from "../../../packages/world/src/crypto";
import { thrownWords } from "../../../packages/world/src/index";
import { realClock } from "../../../packages/world/src/real-clock";
import { relayArgsOf, startRelay } from "./program";

const USAGE = `usage: bun apps/relay/src/main.ts --port <port> [--host <address>] [--public-url <url>] [${ENDS_WITH_PARENT}]`;

const PARENT_EVERY_MS = 1_000;

const args = relayArgsOf(process.argv.slice(2));
if (args.kind === "refused") {
  process.stderr.write(`${RELAY_SAYS}${args.why}\n${USAGE}\n`);
  process.exit(2);
}

const started = (): ReturnType<typeof startRelay> => {
  try {
    return startRelay({
      hostname: args.hostname,
      port: args.port,
      publicUrl: args.publicUrl,
      clock: realClock,
      random: systemRandom,
      crypto: systemVerifying,
      report: (line) => {
        process.stderr.write(`${RELAY_SAYS}${line}\n`);
      },
    });
  } catch (error) {
    process.stderr.write(
      `${RELAY_SAYS}could not listen on ${args.hostname}:${args.port}: ${thrownWords(error)}\n`,
    );
    process.exit(1);
  }
};
const relay = started();

const stop = (): void => {
  void relay.stop().finally(() => process.exit(0));
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);

if (args.endsWithParent) {
  const parent = process.ppid;
  const watching = setInterval(() => {
    if (process.ppid === parent) return;
    clearInterval(watching);
    stop();
  }, PARENT_EVERY_MS);
}

process.stdout.write(`${relayListeningLine(relay.url)}\n`);
