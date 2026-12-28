import type { LaunchAgent } from "../../../packages/world/src/install";

/** launchd's words for the priority of an app, and of any other job. */
type Priority = "Interactive" | "Standard";

const escaped = (text: string): string =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");

export const agentDocument = (
  agent: LaunchAgent,
  bundleId: string,
  args: readonly string[],
  priority: Priority,
): string => {
  const values = args
    .map((value) => `    <string>${escaped(value)}</string>`)
    .join("\n");
  const log = escaped(agent.log);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${escaped(agent.label)}</string>
  <key>AssociatedBundleIdentifiers</key>
  <string>${escaped(bundleId)}</string>
  <key>ProgramArguments</key>
  <array>
${values}
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ProcessType</key>
  <string>${priority}</string>
  <key>StandardOutPath</key>
  <string>${log}</string>
  <key>StandardErrorPath</key>
  <string>${log}</string>
</dict>
</plist>
`;
};

const RAISED = /(<key>ProcessType<\/key>\s*<string>)Interactive(?=<\/string>)/;

/** The launch agent as it is, and at a Standard job's priority where it had an app's. */
export const lowered = (agent: string): string =>
  agent.replace(RAISED, "$1Standard");
