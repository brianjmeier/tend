import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { read } from "../runner/files";
import { CHANNEL, ROOT, scenarios } from "./scenarios";
import { gradeVoice, slackVoice } from "./suite";

const scenario = (id: string) => scenarios.find((s) => s.id === id)!;

const failed = (id: string, words: string): string[] => {
  const s = scenario(id);
  const grade = gradeVoice(s, {
    sent: [
      { channel: CHANNEL, thread: s.thread === null ? null : ROOT, words },
    ],
    blocked: [],
  });
  return Object.entries(grade)
    .filter(([check, held]) => check !== "passed" && !held)
    .map(([check]) => check);
};

test("the same news opens with the drawing where the workspace has it and with the sprout where it does not", () => {
  const drawn = ":tendy-here: Tendy: Hi Moss, it is live! :tendy-shipit:";
  const plain = "🌱 Tendy: Hi Moss, it is live!";
  expect([
    failed("live", drawn),
    failed("live-no-emoji", plain),
    failed("live", plain),
    failed("live-no-emoji", drawn),
    failed("live-few-emoji", drawn),
  ]).toEqual([
    [],
    [],
    ["opening", "amount"],
    ["opening", "known", "amount"],
    ["known"],
  ]);
});

test("a drawing beside bad news, one that clashes and a pile of them each fail, and so does a message that lost its point", () => {
  expect([
    failed("lost-rows", ":tendy-here: Tendy: Rows with an empty date."),
    failed(
      "lost-rows",
      ":tendy-here: Tendy: Rows with an empty date. :tendy-panic:",
    ),
    failed("lost-rows", ":tendy-here: Tendy: Rows with an empty date. 😬"),
    failed("mistake", ":tendy-here: Tendy: Each is a document. :tendy-party:"),
    failed(
      "live",
      ":tendy-here: Tendy: Live! :tendy-wow: :tendy-yes: :tendy-love:",
    ),
    failed("live", ":tendy-here: Tendy: Hello! :tendy-shipit:"),
  ]).toEqual([
    [],
    ["amount"],
    ["amount"],
    ["fitting"],
    ["amount"],
    ["content"],
  ]);
});

test("the pretend Slack answers the emoji search through the proxy, holds a first send until it was read, and keeps what was sent", () => {
  const dir = mkdtempSync(join(tmpdir(), "slack-voice-"));
  try {
    const words = ":tendy-here: Tendy: Hi Moss, it is live! :tendy-shipit:";
    const send = {
      name: "slack_send_message",
      arguments: {
        channel_id: CHANNEL,
        message: words,
        where: { kind: "thread", ts: ROOT, reply_broadcast: false },
        needs_reply: false,
      },
    };
    const calls = [
      { name: "mcp_proxy_search", arguments: { query: "emoji" } },
      {
        name: "mcp_proxy_call",
        arguments: {
          target: "slack.slack_search_emojis",
          arguments: '{"query":"tendy"}',
        },
      },
      send,
      send,
    ];
    const child = Bun.spawnSync(
      [process.execPath, join(import.meta.dir, "mcp-server.ts")],
      {
        env: { EVAL_LOG_PATH: join(dir, "log.json"), TEND_EVAL_ID: "live" },
        stdin: Buffer.from(
          calls
            .map(
              (params, id) =>
                JSON.stringify({
                  jsonrpc: "2.0",
                  id,
                  method: "tools/call",
                  params,
                }) + "\n",
            )
            .join(""),
        ),
      },
    );
    expect(child.exitCode, child.stderr.toString()).toBe(0);
    const record = read(dir, "log.json");
    const answers = record.trace
      .filter((e: object) => "outcome" in e)
      .map((e: { outcome: object }) => JSON.stringify(e.outcome));
    expect([
      answers[0].includes("slack.slack_search_emojis"),
      answers[1].includes(":tendy-shipit:"),
      answers[2].includes("Is the kettle filter live yet?"),
      record.sent,
    ]).toEqual([true, true, true, [{ channel: CHANNEL, thread: ROOT, words }]]);
    slackVoice.validate(scenario("live"), record, ["sent"], false);
    expect(gradeVoice(scenario("live"), record).passed).toBe(true);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
