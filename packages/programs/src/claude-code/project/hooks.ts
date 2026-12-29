import { isRecord } from "../../../../protocol/src/index";
import { fieldsOf, listOf, type Fields } from "../../fields";
import { notUsed, type Part } from "./part";
import { commandOf, hookRow, written, type Row } from "./rows";

const EVENTS = new Set([
  "CwdChanged",
  "FileChanged",
  "InstructionsLoaded",
  "Notification",
  "PostCompact",
  "PostToolUse",
  "PostToolUseFailure",
  "PreCompact",
  "PreToolUse",
  "SessionEnd",
  "SessionStart",
  "Stop",
  "StopFailure",
  "SubagentStart",
  "SubagentStop",
  "UserPromptSubmit",
]);

const BEFORE_ACTION = "PreToolUse";

const STOPS_OR_ASKS = `said=$("$@"); code=$?
[ "$code" -eq 2 ] && exit 2
case $said in
*'"permissionDecision"'*'"deny"'* | *'"decision"'*'"block"'* | *'"continue"'*false*) printf '%s\\n' "$said" >&2; exit 2;;
*'"permissionDecision"'*'"ask"'*) printf %s '{"hookSpecificOutput":{"hookEventName":"${BEFORE_ACTION}","permissionDecision":"ask"}}';;
esac
exit "$code"`;

const started = ({ command, args, shell }: Fields): readonly unknown[] =>
  Array.isArray(args)
    ? [command, ...args]
    : [
        ...(shell === "bash" ? ["/usr/bin/env", "bash"] : ["/bin/sh"]),
        "-c",
        command,
      ];

const through = (script: string, given: readonly string[], step: Fields) => {
  const { command, args, shell, ...rest } = step;
  return {
    ...rest,
    command: "/bin/sh",
    args: ["-c", script, "sh", ...given, ...started(step)],
  };
};

const guarded = (step: Fields): Fields => through(STOPS_OR_ASKS, [], step);

const AT_START = "SessionStart";

export const withVariablesAtStart = (
  hooks: HooksTaken["hooks"],
  file: string,
): HooksTaken["hooks"] => ({
  ...hooks,
  ...(hooks[AT_START] === undefined
    ? {}
    : {
        [AT_START]: hooks[AT_START].map((group) => ({
          ...group,
          hooks: listOf(group.hooks)
            .filter(isRecord)
            .map((step) =>
              step.type === "command"
                ? through('. "$1"; shift; exec "$@"', [file], step)
                : step,
            ),
        })),
      }),
});

const isKnown = (event: string, { type, command, url, shell }: Fields) => {
  if (!EVENTS.has(event)) return false;
  if (type === "command")
    return typeof command === "string" && shell !== "powershell";
  return type === "http" && typeof url === "string" && event !== BEFORE_ACTION;
};

const isGroup = (group: unknown): group is Fields =>
  isRecord(group) &&
  (group.matcher === undefined || typeof group.matcher === "string");

export type HooksTaken = {
  readonly hooks: Readonly<Record<string, readonly Fields[]>>;
  readonly whole: readonly unknown[];
  readonly rows: readonly Row[];
  readonly commands: readonly string[];
  readonly unknown: readonly Part[];
};

export const hooksTaken = (hooks: unknown): HooksTaken => {
  const taken: Record<string, Fields[]> = {};
  const whole: unknown[] = [];
  const rows: Row[] = [];
  const commands: string[] = [];
  const unknown: Part[] = [];
  for (const [event, groups] of Object.entries(fieldsOf(hooks)))
    for (const group of listOf(groups).filter(isGroup)) {
      const steps = listOf(group.hooks).filter(isRecord);
      const known = steps.filter((step) => isKnown(event, step));
      for (const step of steps)
        if (!known.includes(step))
          unknown.push(
            notUsed(`A step at ${written(event)}`, JSON.stringify(step)),
          );
      if (known.length === 0) continue;
      whole.push([event, { ...group, hooks: known }]);
      (taken[event] ??= []).push({
        ...group,
        hooks: event === BEFORE_ACTION ? known.map(guarded) : known,
      });
      for (const step of known) {
        rows.push(hookRow(event, group.matcher, step));
        commands.push(commandOf(step.command, step.args));
      }
    }
  return { hooks: taken, whole, rows, commands, unknown };
};
