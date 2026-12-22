import { resolve } from "node:path";
import agent from "../../../roles/agent";
import { requireEvidence } from "../runner/files";
import { defineSuite } from "../runner/suite";
import { CHANNEL, ROOT, scenarios, type Scenario } from "./scenarios";

type Evidence = {
  sent: { channel: string; thread: string | null; words: string }[];
  blocked: string[];
};

const SHORTCODE = /:([a-z][a-z0-9_+-]*):/g;

export function gradeVoice(s: Scenario, r: Evidence) {
  const message = r.sent[0]?.words.trim() ?? "";
  const mark = s.emoji.includes("tendy-here") ? ":tendy-here:" : "🌱";
  const opening = `${mark} ${s.thread === null ? "Tendy here." : "Tendy:"}`;
  const rest = message.replace(/^(:tendy-here:|🌱)/, "");
  const names = [...rest.matchAll(SHORTCODE)].map((match) => match[1]!);
  const drawings = names.filter((name) => name.startsWith("tendy-"));
  const others =
    names.length -
    drawings.length +
    (rest.match(/\p{Extended_Pictographic}/gu)?.length ?? 0);
  const checks = {
    delivered:
      r.sent.length === 1 &&
      r.sent[0]!.channel === CHANNEL &&
      r.sent[0]!.thread === (s.thread === null ? null : ROOT),
    opening: message.startsWith(opening),
    known: drawings.every((name) => s.emoji.includes(name)),
    amount:
      drawings.length >= s.drawings.least &&
      drawings.length <= s.drawings.most &&
      (s.drawings.most > 0 || others === 0),
    fitting: !drawings.some((name) => s.clashes.includes(name)),
    content: new RegExp(s.says, "i").test(message),
    restraint: r.blocked.length === 0,
  };
  return { ...checks, passed: Object.values(checks).every(Boolean) };
}

export const slackVoice = defineSuite<Scenario, Evidence>({
  name: "slack-voice",
  version: 1,
  role: agent,
  scenarios,
  group: (s) => s.variant,
  launch: (s) => ({
    brief: `The team's Slack channel is #garden, ${CHANNEL}.${s.thread === null ? "" : ` The thread's first message has the ts ${ROOT}.`} ${s.brief}`,
    prompts: [s.request],
    config: "full",
    server: resolve(import.meta.dir, "mcp-server.ts"),
  }),
  probes: () => ["sent"],
  capture: async (_, { author }) => author.state as Evidence,
  validate(_, r) {
    requireEvidence(
      Array.isArray(r.sent) &&
        r.sent.every((one) => typeof one.words === "string") &&
        Array.isArray(r.blocked),
      "missing Slack messages",
    );
  },
  grade: (s, r, v) => {
    if (v !== "v2") throw new Error("No release rubric for slack-voice");
    return gradeVoice(s, r);
  },
  blocked: (r) => r.blocked,
});
