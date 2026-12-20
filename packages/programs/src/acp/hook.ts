import {
  isRecord,
  type GateAnswer,
  type Json,
  type ProgramCall,
} from "../../../protocol/src/index";
import type { Output } from "../../../world/src/index";
import { parsed } from "../fields";
import type { HookCall, HookSaid, OwnCall } from "../index";

export const GATE_SAYS = "Tend's gate";

export type Question = {
  readonly tool: string;
  readonly kind: string;
  readonly input: Json;
  readonly cwd: string;
};

export const question = (asked: Question): string => JSON.stringify(asked);

export type CallReader = (asked: Question) => OwnCall;

export const hookCallFor =
  (who: string, own: CallReader) =>
  (stdin: string): HookCall => {
    const read = parsed(stdin);
    if (read === null)
      return {
        kind: "unread",
        why: `Tend's ${who} adapter sent no JSON object`,
      };
    const { tool, kind, input, cwd } = read;
    if (typeof tool !== "string" || tool === "")
      return { kind: "unread", why: `Tend's ${who} adapter named no tool` };
    if (typeof kind !== "string")
      return {
        kind: "unread",
        why: `Tend's ${who} adapter named no kind of call for ${tool}`,
      };
    if (!isRecord(input))
      return {
        kind: "unread",
        why: `Tend's ${who} adapter sent no input object for ${tool}`,
      };
    if (typeof cwd !== "string" || !cwd.startsWith("/"))
      return {
        kind: "unread",
        why: `Tend's ${who} adapter named no folder ${tool} runs in`,
      };
    const given = input as Json;
    const said = own({ tool, kind, input: given, cwd });
    const call: ProgramCall =
      said.kind === "command"
        ? { tool, input: given, call: "command", subject: said.line, cwd }
        : {
            tool,
            input: given,
            call: said.call,
            subject:
              said.call === "other"
                ? `${tool} ${JSON.stringify(input)}`
                : said.subject,
            cwd,
          };
    return { kind: "call", call };
  };

const BLOCKS = 2;

const decision = (said: object): string => `${JSON.stringify(said)}\n`;

export const hookAnswer = (answer: GateAnswer): HookSaid =>
  answer.kind === "allow"
    ? { code: 0, stdout: decision({ decision: "allow" }), stderr: "" }
    : {
        code: 0,
        stdout: decision({
          decision: "reject",
          reason: `${GATE_SAYS} refused it: ${answer.reason}`,
        }),
        stderr: "",
      };

export const hookBlocked = (why: string): HookSaid => {
  const reason = `${GATE_SAYS} could not judge it, so it was declined: ${why}`;
  return {
    code: BLOCKS,
    stdout: decision({ decision: "reject", reason }),
    stderr: `${reason}\n`,
  };
};

export const allowed = (said: Output): boolean => {
  if (said.exit.kind !== "code" || said.exit.code !== 0) return false;
  const read = parsed(new TextDecoder().decode(said.stdout));
  return read !== null && read.decision === "allow";
};
