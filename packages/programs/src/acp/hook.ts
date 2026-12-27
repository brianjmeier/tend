import {
  isRecord,
  type GateAnswer,
  type Json,
  type ProgramCall,
} from "../../../protocol/src/index";
import { parsed } from "../fields";
import type { Hook, HookCall, HookSaid, OwnCall } from "../index";

export const GATE_SAYS = "Tend's gate";

/** Tend's gate, asked inside the daemon as the run whose hook this is. Only an answer that allows a call lets it run. */
export type Judge = (
  hook: Hook,
  call: ProgramCall,
  signal: AbortSignal,
) => Promise<GateAnswer>;

export const DEEPEST_INPUT = 10_000;

export const LARGEST_CALL_BYTES = 128 * 1024 * 1024;

const deeperThan = (value: Json, limit: number): boolean => {
  let level: readonly Json[] = [value];
  for (let depth = 0; depth < limit; depth += 1) {
    level = level.flatMap((one) =>
      typeof one === "object" && one !== null ? Object.values(one) : [],
    );
    if (level.length === 0) return false;
  }
  return true;
};

/** The gate's own door takes no call larger than this, and one nested much deeper cannot be read whole. */
export const judgeable = (call: ProgramCall): boolean =>
  !deeperThan(call.input, DEEPEST_INPUT) &&
  Buffer.byteLength(JSON.stringify(call)) <= LARGEST_CALL_BYTES;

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
