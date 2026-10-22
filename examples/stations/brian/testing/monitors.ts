import { createSessionMonitors } from "../lib/session-monitors";
import { createMonitorStore } from "../lib/worker-monitors";

/** Monitors for a lead under test that never arms one: nothing is read or written until it does. */
export const NO_MONITORS = createSessionMonitors({ store: createMonitorStore({ root: "/no-monitors" }), now: () => 0, newId: () => "monitor-1" });
