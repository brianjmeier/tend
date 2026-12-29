import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { answered, fakeClient } from "../../../packages/client/src/fake";
import { manualClock } from "../../../packages/world/src/manual-clock";
import { FirstHome, useFirstHome } from "../src/first-home";
import { TimersContext } from "../src/kit/timers";

const clock = manualClock(0);
const programs = [
  { kind: "found", adapter: "pi", called: "Pi", path: "/example/bin/pi" },
  {
    kind: "found",
    adapter: "claude-code",
    called: "Claude Code",
    path: "/example/bin/claude",
  },
];
let installed = false;
const client = fakeClient({
  live: [],
  stream: [],
  reachable: true,
  script: {
    "machines.programs": () => {
      const available = installed ? programs : [];
      installed = true;
      return answered(available);
    },
  },
});

function Welcome() {
  const launch = useFirstHome(client);
  useEffect(() => clock.advance(7000), []);
  return (
    <TimersContext.Provider value={clock}>
      <FirstHome client={client} launch={launch} manual={() => {}} offered />
    </TimersContext.Provider>
  );
}

createRoot(document.getElementById("root")!).render(<Welcome />);
