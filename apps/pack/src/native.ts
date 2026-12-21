import { RELAY_MODE } from "./relay";

// Both services share one native executable but run in separate processes.
if (process.argv[2] === RELAY_MODE) {
  process.argv.splice(2, 1);
  await import("../../relay/src/main");
} else {
  await import("../../daemon/src/tend-daemon");
}
