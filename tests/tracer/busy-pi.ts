#!/usr/bin/env bun
import { existsSync, writeFileSync } from "node:fs";

import { lines } from "../../packages/programs/src/lines";

type Fields = { readonly [key: string]: unknown };

const LISTING = "--no-session";
const MODELS = [
  {
    provider: "stand-in",
    id: "plain",
    name: "Stand-in Plain",
    reasoning: false,
  },
];
const GATE = process.env.BUSY_PI_GATE ?? "";
const POLL_MS = 20;

const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const say = (frame: Fields): void => {
  process.stdout.write(`${JSON.stringify(frame)}\n`);
};

const commandsOf = async function* (): AsyncGenerator<Fields> {
  for await (const line of lines(Bun.stdin.stream())) {
    const frame: unknown = line.trim() === "" ? {} : JSON.parse(line);
    yield isFields(frame) ? frame : {};
  }
};

const listing = async (): Promise<void> => {
  for await (const command of commandsOf()) {
    if (command.type === "get_state")
      say({
        id: command.id,
        type: "response",
        command: "get_state",
        success: true,
        data: { model: MODELS[0], thinkingLevel: "off" },
      });
    if (command.type === "get_available_models")
      say({
        id: command.id,
        type: "response",
        command: "get_available_models",
        success: true,
        data: { models: MODELS },
      });
  }
};

let stamps = 1_793_355_000_000;

const written = (responseId: string, text: string): void => {
  stamps += 1;
  say({
    type: "message_start",
    message: {
      role: "assistant",
      content: [],
      stopReason: "pending",
      timestamp: stamps,
    },
  });
  say({
    type: "message_update",
    assistantMessageEvent: { type: "text_start", contentIndex: 0 },
  });
  say({
    type: "message_update",
    assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: text },
  });
  say({
    type: "message_update",
    assistantMessageEvent: { type: "text_end", contentIndex: 0 },
  });
  say({
    type: "message_end",
    message: {
      role: "assistant",
      content: [{ type: "text", text }],
      responseId,
      usage: { input: 0, output: 0 },
      stopReason: "stop",
      timestamp: stamps,
    },
  });
};

const opened = async (name: string): Promise<void> => {
  while (!existsSync(`${GATE}/${name}`)) await Bun.sleep(POLL_MS);
};

const userSaid = (text: string): void => {
  const message = {
    role: "user",
    content: [{ type: "text", text }],
    timestamp: 0,
  };
  say({ type: "message_start", message });
  say({ type: "message_end", message });
};

const PROCESSING =
  "Agent is already processing. Specify streamingBehavior ('steer' or 'followUp') to queue the message.";

const running = async (): Promise<void> => {
  let answers = 0;
  let live = false;
  for await (const command of commandsOf()) {
    const steered =
      command.type === "prompt" &&
      live &&
      typeof command.streamingBehavior === "string";
    if (command.type === "prompt" && live && !steered)
      say({
        id: command.id,
        type: "response",
        command: "prompt",
        success: false,
        error: PROCESSING,
      });
    if (steered) {
      say({
        id: command.id,
        type: "response",
        command: "prompt",
        success: true,
        data: { disposition: "queued" },
      });
      userSaid(typeof command.message === "string" ? command.message : "");
      answers += 1;
      written(
        `busy-pi-${answers}`,
        `heard: ${typeof command.message === "string" ? command.message : ""}`,
      );
    }
    if (command.type === "prompt" && !live && !steered) {
      live = true;
      say({
        id: command.id,
        type: "response",
        command: "prompt",
        success: true,
        data: { disposition: "started" },
      });
      say({ type: "agent_start" });
      userSaid(typeof command.message === "string" ? command.message : "");
      say({ type: "compaction_start", reason: "threshold" });
      writeFileSync(`${GATE}/compacting`, "");
      void opened("open")
        .then(() => {
          say({
            type: "compaction_end",
            reason: "threshold",
            result: { summary: "kept" },
          });
          writeFileSync(`${GATE}/compacted`, "");
          return opened("finish");
        })
        .then(() => {
          say({ type: "agent_end", messages: [] });
          live = false;
          say({ type: "agent_settled", aborted: false });
        });
    }
    if (command.type === "abort")
      say({
        id: command.id,
        type: "response",
        command: command.type,
        success: true,
      });
  }
};

await (process.argv.includes(LISTING) ? listing() : running());
