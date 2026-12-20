import type {
  CallKind,
  Caller,
  CheckId,
  GatedCall,
  Json,
  RoleId,
  TendyId,
} from "tend";

import { decodeRules, type Rules } from "./rules";

export const HOME = "/Users/person";
export const AT = "2026-01-05T09:00:00.000Z";
export const CWD = "/work/tend";

export const callerIn = (
  garden: string,
  role: string,
  tendy: string,
): Caller => ({
  kind: "tendy",
  who: { kind: "tendy", tendy: tendy as TendyId },
  role: role as RoleId,
  garden: garden as TendyId,
});

const builder = callerIn("t-lead", "builder", "t-7");

const gated = (
  call: GatedCall["gated"],
  caller: Caller,
  at: string,
): GatedCall => ({
  check: "check-1" as CheckId,
  caller,
  gated: call,
  at,
  madeBy: { kind: "caller" },
});

export const command = (
  line: string,
  cwd: string = CWD,
  caller: Caller = builder,
  at: string = AT,
): GatedCall => gated({ kind: "command", line, cwd }, caller, at);

export const toolCall = (call: string, input: Json): GatedCall =>
  gated(
    { kind: "tool", call: call as never, input, onlyReads: false },
    builder,
    AT,
  );

export const programCall = (
  callKind: CallKind,
  subject: string | null,
  tool: string = "Write",
): GatedCall =>
  gated(
    { kind: "program", tool, input: {}, callKind, subject, cwd: CWD },
    builder,
    AT,
  );

export const rulesOf = (file: Json): Rules => {
  const rules = decodeRules(file);
  if (typeof rules === "string") throw new Error(rules);
  return rules;
};

export const commands = (
  allow: readonly string[],
  deny: readonly string[],
  check: readonly string[],
  denyAbsolute: readonly string[],
): Rules =>
  rulesOf({
    bash: {
      allow: [...allow],
      deny: [...deny],
      check: [...check],
      denyAbsolute: [...denyAbsolute],
    },
  });
