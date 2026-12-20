import { writeFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { z } from "zod/v4";

import { defineRole, type Hand, type TendyId } from "tend";
import { gardenDescribedBy } from "tend/testing";
import { KIT_DESCRIBER } from "../../../packages/kit/src/index";
import board from "../../../toolkits/board/index";
import databases from "../../../toolkits/databases/index";
import {
  KIT_TOPICS,
  kitReferenceFor,
  VISUAL_KIT_SKILL,
  type KitTopic,
} from "../../../toolkits/board/visual-kit";
import type { NoteAttempt } from "./grade";

const logPath = process.env.EVAL_LOG_PATH ?? "";
const mode = (process.env.EVAL_CONFIG ?? "full") as
  "full" | "tools-only" | "baseline";

const role = defineRole({
  id: "evaler",
  tools: ["board.note", "board.erase", "board.kit"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
});

const g = gardenDescribedBy(
  { toolkits: [board, databases], roles: [role] },
  KIT_DESCRIBER,
);
const worn = g.wear("evaler");
const tendyId = (worn.caller.who as Extract<Hand, { readonly kind: "tendy" }>)
  .tendy as TendyId;

const state: {
  openedSkill: boolean;
  calledKit: boolean;
  attempts: NoteAttempt[];
  finalBoardText: string;
} = {
  openedSkill: false,
  calledKit: false,
  attempts: [],
  finalBoardText: "",
};

const flush = (): void => {
  if (logPath === "") return;
  const desc = g.described(tendyId);
  state.finalBoardText = desc.kind === "described" ? desc.text : "";
  writeFileSync(logPath, JSON.stringify(state, null, 2));
};

const server = new McpServer({ name: "tend-eval", version: "1.0.0" });

server.registerTool(
  "board_note",
  {
    description: board.tools.note.says,
    inputSchema: z.object({
      name: z.string(),
      title: z.string(),
      statements: z.string(),
    }),
  },
  async ({ name, title, statements }) => {
    const answer = await worn.call("board.note", { name, title, statements });
    const accepted = answer.kind === "done";
    const reasons = answer.kind === "refused" ? [answer.refusal.why] : [];
    state.attempts.push({ name, title, statements, accepted, reasons });
    flush();
    return {
      content: [
        {
          type: "text" as const,
          text: accepted
            ? JSON.stringify(answer.done)
            : `Refused: ${reasons.join("; ")}`,
        },
      ],
      isError: !accepted,
    };
  },
);

if (mode !== "baseline") {
  server.registerTool(
    "board_kit",
    {
      description: board.tools.kit.says,
      inputSchema: z.object({ topic: z.enum(KIT_TOPICS) }),
    },
    async ({ topic }) => {
      state.calledKit = true;
      flush();
      return {
        content: [
          { type: "text" as const, text: kitReferenceFor(topic as KitTopic) },
        ],
      };
    },
  );
}

if (mode === "full") {
  server.registerTool(
    "open_visual_kit_skill",
    {
      description: VISUAL_KIT_SKILL.description,
      inputSchema: z.object({}),
    },
    async () => {
      state.openedSkill = true;
      flush();
      return {
        content: [{ type: "text" as const, text: VISUAL_KIT_SKILL.body }],
      };
    },
  );
}

flush();
const transport = new StdioServerTransport();
await server.connect(transport);
