import {
  SETTINGS_TOPICS,
  questionsOf,
  isRecord,
  readsAsPattern,
  type Answer,
  type Call,
  type CallId,
  type CheckId,
  PERSON,
  TEND_HAND,
  type Hand,
  type Json,
  type Refusal,
  type SettingId,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { refusal } from "../../../../packages/tend/src/answers";
import type { CodeRaising } from "../../../../packages/tend/src/trouble";
import {
  toolkitOf,
  toolOf,
  type CallName,
} from "../../../../packages/tend/src/ids";
import {
  type Gated,
  type GatedCall,
  type KeptIn,
  type RosterEntry,
} from "../../../../packages/tend/src/ports";
import { stampOf, type World } from "../../../../packages/world/src/index";
import type { Registry } from "../registry/index";
import type { ClearedByCode } from "../asks/index";
import type { Report } from "../scope/task";
import {
  keyOf as callKey,
  type Asking,
  type Heard,
  type Refusing,
} from "./index";

export const ALLOW_ONCE = "Allow once";

export const ALWAYS_ALLOW = "Always allow";

export const REFUSE = "Refuse";

export const ALLOW_VALUE = "Allow this value";

const ANSWERS = [ALLOW_ONCE, ALWAYS_ALLOW, REFUSE];
const ONCE_ONLY = [ALLOW_ONCE, REFUSE];

const RESTARTED =
  "Tend restarted since this call was refused, so it cannot be allowed from here: Refuse this ask, and the Tendy's next try will ask again.";

const ANSWER_WITHIN_MS = 24 * 60 * 60 * 1000;

type Raised = {
  readonly ask: CallId;
  readonly check: CheckId;
  readonly tendy: TendyId;
  readonly key: string;
  readonly call: GatedCall;
};

export type ToolWords =
  | {
      readonly kind: "told";
      readonly toolkit: string;
      readonly says: string;
      readonly fields: readonly string[];
    }
  | { readonly kind: "untold" };

export const toolWordsIn = (
  code: Pick<Registry, "tool" | "toolkit">,
  call: CallName,
): ToolWords => {
  const tool = code.tool(call);
  const toolkit = code.toolkit(toolkitOf(call));
  return tool === null || toolkit === null
    ? { kind: "untold" }
    : {
        kind: "told",
        toolkit: toolkit.name,
        says: tool.says,
        fields: Object.keys(tool.input),
      };
};

/** Where Always allow keeps its decision: in Home's settings, or on the computer the person sits at while Home runs on another machine. */
export type KeptOn = "home" | "thisComputer";

const KEPT_WORDS: Readonly<Record<KeptOn, string>> = {
  home: `Safety allows this exact call from now on, as your decision in Settings › ${SETTINGS_TOPICS.safety}, where you can remove it; it may run once now.`,
  thisComputer: `Safety allows this exact call from now on in the gardens on this computer, as your decision in Settings › ${SETTINGS_TOPICS.safety} › On this computer, where you can remove it; it may run once now.`,
};

export type RefusalAsksOptions = {
  readonly world: Pick<World, "clock">;
  readonly told: (call: CallName) => ToolWords;
  readonly entry: (tendy: TendyId) => RosterEntry | null;
  readonly raise: (tendy: TendyId, trouble: CodeRaising) => Promise<Answer>;
  readonly open: () => readonly Call[];
  readonly allowOnce: (check: CheckId, by: Hand) => Answer;
  readonly dismiss: (check: CheckId, by: Hand) => Answer;
  readonly answerKept: (value: string, allows: boolean, by: Hand) => Answer;
  readonly clear: (ask: CallId, how: ClearedByCode) => Promise<void>;
  /** The decision Always allow keeps of a call, or why it keeps none. */
  readonly decided: (call: GatedCall) => Promise<Answer>;
  readonly keep: (decision: Json) => Promise<Answer>;
  readonly keptOn: () => KeptOn;
  readonly chose: (garden: TendyId, setting: SettingId) => Json | undefined;
  readonly report: Report;
};

export type RefusalAsks = {
  refused(refused: Refusing): Asking;
  heard(heard: Heard): void;
  answering(ask: Call, values: readonly string[]): Promise<Refusal | null>;
  cleared(ask: Call): void;
  // Closes each ask about a kept command whose setting holds another value by now. One still needed is asked about again.
  moved(): void;
};

const UNSEEN =
  /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u061C\u200B-\u200F\u202A-\u202E\u2028\u2029\u2060-\u2064\u2066-\u2069\uFEFF\u{E0000}-\u{E007F}]/gu;

const QUOTES = /["“”„‟«»＂‘’‚‛]/g;

const SHOWN_AT_MOST = 80;

const MARK = "│ ";

const PLAIN_NAME = /^[A-Za-z0-9_-]{1,30}$/;

const seen = (text: string): string => text.replace(UNSEEN, "?");

const oneLine = (text: string): string => seen(text).replace(/\n/g, "?");

const lineOf = (text: string): string => text.split("\n")[0] ?? "";

type Quoted = { readonly whole: boolean; readonly shown: string };

const quotedOf = (text: string): Quoted => {
  const plain = seen(text).replace(QUOTES, "'");
  const first = [...lineOf(plain)].slice(0, SHOWN_AT_MOST).join("");
  return { whole: first === plain, shown: `“${first}”` };
};

const valueWords = (text: string): string => {
  const quoted = quotedOf(text);
  return quoted.whole ? quoted.shown : `starting ${quoted.shown}`;
};

const declared = (field: string, told: ToolWords): boolean =>
  told.kind === "told" ? told.fields.includes(field) : PLAIN_NAME.test(field);

const drawnAs = (
  [field, value]: readonly [string, Json],
  told: ToolWords,
): readonly string[] => {
  if (!declared(field, told)) return [];
  if (typeof value === "string") return [`${field} ${valueWords(value)}`];
  if (typeof value === "number" || typeof value === "boolean")
    return [`${field} “${String(value)}”`];
  return [];
};

const freeText = ([, value]: readonly [string, Json]): boolean =>
  typeof value === "string" && /\s/.test(value);

const inToolOrder = (
  fields: readonly (readonly [string, Json])[],
  told: ToolWords,
): readonly (readonly [string, Json])[] =>
  told.kind === "told"
    ? told.fields.flatMap((name) => fields.filter(([field]) => field === name))
    : fields;

const tellingOf = (input: Json, told: ToolWords): string => {
  const fields = isRecord(input) ? Object.entries(input) : [];
  const ordered = inToolOrder(fields, told);
  const drawn = [
    ...ordered.filter(freeText),
    ...ordered.filter((one) => !freeText(one)),
  ].flatMap((one) => drawnAs(one, told));
  const more = drawn.length < fields.length;
  if (drawn.length === 0) return more ? ", with its input below" : "";
  return `, with ${drawn.join(", ")}${more ? ", and more below" : ""}`;
};

const firstSentence = (says: string): string => {
  const end = says.indexOf(". ");
  return end < 0 ? says : says.slice(0, end + 1);
};

const toolNamed = (call: CallName): string =>
  `“${toolOf(call)
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()}”`;

const usedIn = (call: CallName, told: ToolWords): string =>
  told.kind === "told"
    ? `${toolNamed(call)} in ${oneLine(told.toolkit)}`
    : toolNamed(call);

const commandWords = (line: string): string => {
  const quoted = quotedOf(line);
  const lines = line.split("\n").length;
  if (lines > 1)
    return `running a command of ${lines} lines starting ${quoted.shown}`;
  return quoted.whole
    ? `running ${quoted.shown}`
    : `running a command starting ${quoted.shown}`;
};

const programWords = (tool: string, subject: string | null): string => {
  const used = `using ${quotedOf(oneLine(tool)).shown}`;
  return subject === null ? used : `${used} on ${valueWords(subject)}`;
};

const wantedOf = (gated: Gated, told: ToolWords): string => {
  if (gated.kind === "command") return commandWords(gated.line);
  if (gated.kind === "program") return programWords(gated.tool, gated.subject);
  return `using ${usedIn(gated.call, told)}${tellingOf(gated.input, told)}`;
};

const doesOf = (gated: Gated, told: ToolWords): string =>
  gated.kind === "tool" && told.kind === "told"
    ? `What ${usedIn(gated.call, told)} does, as Tend describes it to a Tendy: ${oneLine(firstSentence(told.says))}\n\n`
    : "";

const indented = (lines: readonly string[]): readonly string[] =>
  lines.map((line) => `  ${line}`);

const writtenOut = (value: Json): readonly string[] => {
  if (Array.isArray(value))
    return value.flatMap((item) =>
      item !== null && typeof item === "object"
        ? ["-", ...indented(writtenOut(item))]
        : [`- ${oneLine(String(item))}`],
    );
  if (isRecord(value))
    return Object.entries(value).flatMap(([field, item]) =>
      fieldOut(oneLine(field), item),
    );
  return seen(String(value)).split("\n");
};

const fieldOut = (field: string, value: Json): readonly string[] => {
  const lines = writtenOut(value);
  const nested = value !== null && typeof value === "object";
  return !nested && lines.length === 1
    ? [`${field}: ${lines[0]}`]
    : [`${field}:`, ...indented(lines)];
};

const madeOf = (gated: Gated, folder: string | null = null): string => {
  const lines = writtenOut(
    gated.kind === "command"
      ? { folder: folder ?? gated.cwd, command: gated.line }
      : gated.input,
  );
  return lines.length === 0
    ? "It gave no input."
    : lines.map((line) => `${MARK}${line}`).join("\n");
};

/** The call a decision lets through, in its own words, or null where it is not one plain call. */
export const callKeptBy = (decision: Json): string | null => {
  if (!isRecord(decision) || !isRecord(decision.grants)) return null;
  const { kind, pattern } = decision.grants;
  return kind === "allow" &&
    typeof pattern === "string" &&
    seen(pattern) === pattern &&
    !readsAsPattern(pattern)
    ? pattern
    : null;
};

const KEEPS = "\n\nThe call Always allow lets through from now on:\n";

/** Tend 0.0.25 ends its cards without that call. */
export const showsCallKept = (context: string): boolean =>
  context.includes(KEEPS);

/** How a card ends that can let one call through from now on: with that call, in the words the decision keeps. */
export const keepsWords = (call: string): string =>
  `${KEEPS}${call
    .split("\n")
    .map((line) => `${MARK}${line}`)
    .join("\n")}`;

const SAFETY_KEY = "refused-";

const keyOf = (gated: Gated): string =>
  `${SAFETY_KEY}${new Bun.CryptoHasher("sha256").update(callKey(gated)).digest("hex")}`;

const KEPT_KEY = "kept-";

// The key of an ask about a kept command says what the ask is about: the command, by its hash, and the setting, the garden and the value it was read from. An ask an earlier build raised names only the command, so it is never found to have moved.
type KeptAbout = {
  readonly value: string;
  readonly setting: SettingId;
  readonly garden: TendyId;
  readonly chose: string;
};

type Needed = Omit<KeptAbout, "chose"> & { readonly chose: string | null };

const keptAbout = (ask: Call): KeptAbout | null => {
  if (ask.askedBy !== "safety" || ask.key?.startsWith(KEPT_KEY) !== true)
    return null;
  const [value = "", setting = "", garden = "", chose = ""] = ask.key
    .slice(KEPT_KEY.length)
    .split(" ");
  return {
    value,
    setting: setting as SettingId,
    garden: garden as TendyId,
    chose,
  };
};

const keptValueOf = (ask: Call): string | null => keptAbout(ask)?.value ?? null;

const choseOf = (value: Json): string =>
  new Bun.CryptoHasher("sha256").update(JSON.stringify(value)).digest("hex");

// A setting's command that Safety did not let Tend run. Tend keeps no record of who chose a value, so the ask cannot name them.
export const keptTrouble = (
  name: string,
  kept: KeptIn,
  {
    gated,
    key,
    reason,
  }: Pick<Refusing, "key" | "reason"> & {
    readonly gated: Gated;
  },
  chose: Json,
  now: number,
): CodeRaising => {
  const label = oneLine(kept.label);
  const garden = oneLine(kept.gardenName);
  const after =
    kept.adds === null ? "" : `\n\nAfter it, Tend adds ${oneLine(kept.adds)}.`;
  return {
    key: `${KEPT_KEY}${key} ${kept.setting} ${kept.garden} ${choseOf(chose)}`,
    holdsUp: `${name}'s work that needs this command`,
    context: `${oneLine(name)} needs the command kept in ${label} (${kept.setting}), set in ${garden}, and Safety did not let Tend run it: ${oneLine(reason)}\n\nIt may have been set by you or by a Tendy: Tend keeps no record of who.\n\nThe command, as Tend would run it:\n${madeOf(gated, kept.folder)}${after}`,
    questions: [
      {
        question: `Safety stopped the command kept in ${label}, set in ${garden}. Let Tend run it?`,
        options: [
          {
            label: ALLOW_VALUE,
            consequence:
              "Tend runs this exact command whenever a Tendy or a toolkit needs it, until the setting's value changes.",
            lean: false,
            whole: null,
          },
          {
            label: REFUSE,
            consequence:
              "Tend does not run this command, and you are not asked about it again, until the setting's value changes.",
            lean: false,
            whole: null,
          },
        ],
        several: false,
      },
    ],
    wait: {
      kind: "assumption",
      assumption:
        "Safety stopped this command and it did not run, so go on without what needs it unless this answer allows it",
    },
    answerBy: stampOf(now + ANSWER_WITHIN_MS),
  };
};

export const refusedTrouble = (
  name: string,
  call: GatedCall,
  told: ToolWords,
  reason: string,
  now: number,
  remember: boolean,
  keeps: string | null,
  keptOn: KeptOn,
): CodeRaising => ({
  key: keyOf(call.gated),
  holdsUp: `${name}'s work that needs this call`,
  context: `${oneLine(name)} made a call, and Safety refused it: ${oneLine(reason)}\n\n${doesOf(call.gated, told)}The call, as it was made:\n${madeOf(call.gated)}${keeps === null ? "" : keepsWords(keeps)}`,
  questions: [
    {
      question: `Safety stopped ${oneLine(name)} from ${wantedOf(call.gated, told)}. Let it run?`,
      options: [
        {
          label: ALLOW_ONCE,
          consequence: `${name} may make this exact call once more, and is told so.`,
          lean: false,
          whole: null,
        },
        ...(remember
          ? [
              {
                label: ALWAYS_ALLOW,
                consequence: KEPT_WORDS[keptOn],
                lean: false,
                whole: null,
              },
            ]
          : []),
        {
          label: REFUSE,
          consequence: "The refusal stands.",
          lean: false,
          whole: null,
        },
      ],
      several: false,
    },
  ],
  wait: {
    kind: "assumption",
    assumption:
      "Safety stopped this call and it did not run, so make it again exactly as made only if this answer allows it",
  },
  answerBy: stampOf(now + ANSWER_WITHIN_MS),
});

const raisedAsk = (answer: Answer): CallId | null => {
  if (answer.kind !== "queued" || answer.condition.on.kind !== "asks")
    return null;
  return answer.condition.on.asks[0] ?? null;
};

const safetyRaised = (ask: Call): boolean =>
  questionsOf(ask).length === 1 &&
  [ANSWERS, ONCE_ONLY].some(
    (options) =>
      JSON.stringify(
        questionsOf(ask)[0]?.options.map((option) => option.label),
      ) === JSON.stringify(options),
  );

const refusalOf = (answer: Answer): Refusal | null =>
  answer.kind === "refused" ? answer.refusal : null;

export const refusalAsks = ({
  world,
  told,
  entry,
  raise,
  open,
  allowOnce,
  dismiss,
  answerKept,
  clear,
  decided,
  keep,
  keptOn,
  chose,
  report,
}: RefusalAsksOptions): RefusalAsks => {
  const raised = new Map<CallId, Raised>();
  const raising = new Set<string>();
  // What each setting held when a call last needed its value: the ask and the person's refusal are about that. Null while the setting could not be read.
  const needed = new Map<string, Needed>();

  const need = (value: string, setting: SettingId, garden: TendyId): void => {
    const now = chose(garden, setting);
    needed.set(value, {
      value,
      setting,
      garden,
      chose: now === undefined ? null : choseOf(now),
    });
  };

  const hasMoved = (about: Needed): boolean => {
    const now = chose(about.garden, about.setting);
    return (
      now !== undefined && about.chose !== null && choseOf(now) !== about.chose
    );
  };

  const waiting = (tendy: TendyId, key: string): boolean => {
    const opened = new Set(open().map((ask) => ask.id));
    return [...raised.values()].some(
      (one) => one.tendy === tendy && one.key === key && opened.has(one.ask),
    );
  };

  const raiseFor = async (refused: Refusing): Promise<void> => {
    const pending = `${refused.tendy} ${refused.key}`;
    const by = entry(refused.tendy);
    if (
      by === null ||
      by.helping !== null ||
      raising.has(pending) ||
      waiting(refused.tendy, refused.key)
    )
      return;
    raising.add(pending);
    try {
      const remember = refused.remember !== false;
      const decision = remember ? await decided(refused.call) : null;
      const answer = await raise(
        refused.tendy,
        refusedTrouble(
          by.name,
          refused.call,
          refused.call.gated.kind === "tool"
            ? told(refused.call.gated.call)
            : { kind: "untold" },
          refused.reason,
          world.clock.now(),
          remember,
          decision?.kind === "done"
            ? callKeptBy(decision.done.decision ?? null)
            : null,
          keptOn(),
        ),
      );
      const ask = raisedAsk(answer);
      if (
        ask === null &&
        answer.kind === "refused" &&
        answer.refusal.kind.kind === "gone"
      )
        return;
      if (ask === null)
        return report(
          `asking the person about ${refused.check}, which Safety refused`,
          new Error(JSON.stringify(answer)),
        );
      raised.set(ask, {
        ask,
        check: refused.check,
        tendy: refused.tendy,
        key: refused.key,
        call: refused.call,
      });
    } finally {
      raising.delete(pending);
    }
  };

  const raiseKept = async (refused: Refusing, kept: KeptIn): Promise<void> => {
    const by = entry(refused.tendy);
    if (
      by === null ||
      by.helping !== null ||
      raising.has(refused.key) ||
      open().some((ask) => keptValueOf(ask) === refused.key)
    )
      return;
    raising.add(refused.key);
    try {
      const { key, reason, call } = refused;
      const answer = await raise(
        refused.tendy,
        keptTrouble(
          by.name,
          kept,
          { gated: call.gated, key, reason },
          chose(kept.garden, kept.setting) ?? null,
          world.clock.now(),
        ),
      );
      if (raisedAsk(answer) !== null) return;
      if (answer.kind === "refused" && answer.refusal.kind.kind === "gone")
        return;
      report(
        `asking the person about the command kept in ${kept.setting}, which Safety refused`,
        new Error(JSON.stringify(answer)),
      );
    } finally {
      raising.delete(refused.key);
    }
  };

  const allowing = async (
    one: Raised,
    value: string,
  ): Promise<Refusal | null> => {
    if (value === ALLOW_ONCE) return refusalOf(allowOnce(one.check, PERSON));
    const decision = await decided(one.call);
    const kept =
      decision.kind === "done"
        ? await keep(decision.done.decision ?? null)
        : decision;
    return refusalOf(kept) ?? refusalOf(allowOnce(one.check, PERSON));
  };

  const clearing = (
    stands: (ask: Call, key: string) => boolean,
    how: ClearedByCode,
  ): void => {
    const stale = open().filter(
      (ask) =>
        ask.askedBy === "safety" && ask.key !== null && stands(ask, ask.key),
    );
    stale.forEach((ask) => {
      raised.delete(ask.id);
      void clear(ask.id, how).catch((error: unknown) =>
        report(`clearing ${ask.id}, which Safety raised`, error),
      );
    });
  };

  return {
    refused: (refused) => {
      const by = entry(refused.tendy);
      const { madeBy } = refused.call;
      const about = needed.get(refused.key);
      if (madeBy.kind === "kept" && about !== undefined && hasMoved(about))
        return "unasked";
      void (
        madeBy.kind === "kept" ? raiseKept(refused, madeBy) : raiseFor(refused)
      ).catch((error: unknown) =>
        report(
          `asking the person about ${refused.check}, which Safety refused`,
          error,
        ),
      );
      return by === null || by.helping !== null ? "unasked" : "asked";
    },
    heard: (heard) => {
      if (heard.kind === "needed")
        return need(heard.value, heard.setting, heard.garden);
      if (heard.kind === "allowed")
        return clearing(
          (ask) =>
            heard.values.includes(keptValueOf(ask) ?? "") &&
            (heard.tendy === null || heard.tendy === ask.from),
          "ran",
        );
      if (heard.kind === "ran")
        return clearing(
          (ask, key) => ask.from === heard.tendy && key === keyOf(heard.gated),
          "ran",
        );
      return clearing(
        (ask) => ask.from === heard.tendy && keptValueOf(ask) === null,
        "wrote",
      );
    },
    moved: () => {
      clearing((ask) => {
        const about = keptAbout(ask);
        return about !== null && hasMoved(about);
      }, "moved");
      for (const about of [...needed.values()]) {
        if (about.chose === null)
          need(about.value, about.setting, about.garden);
        else if (hasMoved(about)) answerKept(about.value, false, TEND_HAND);
      }
    },
    cleared: (ask) => {
      const one = raised.get(ask.id);
      if (one === undefined) return;
      raised.delete(ask.id);
      dismiss(one.check, PERSON);
    },
    answering: async (ask, values) => {
      const one = raised.get(ask.id);
      const value = values[0] ?? "";
      const kept = keptValueOf(ask);
      if (kept !== null) {
        if (value !== ALLOW_VALUE && value !== REFUSE)
          return refusal(
            "invalid",
            `${value} is neither ${ALLOW_VALUE} nor ${REFUSE}`,
          );
        const about = keptAbout(ask);
        if (about !== null) needed.set(kept, about);
        const answered = answerKept(kept, value === ALLOW_VALUE, PERSON);
        return value === REFUSE ? null : refusalOf(answered);
      }
      if (value === REFUSE) return null;
      if (one === undefined)
        return safetyRaised(ask) ? refusal("invalid", RESTARTED) : null;
      if (value !== ALLOW_ONCE && value !== ALWAYS_ALLOW)
        return refusal(
          "invalid",
          `${value} is none of ${ALLOW_ONCE}, ${ALWAYS_ALLOW} or ${REFUSE}`,
        );
      if (
        value === ALWAYS_ALLOW &&
        !questionsOf(ask)[0]?.options.some(
          (option) => option.label === ALWAYS_ALLOW,
        )
      )
        return refusal(
          "invalid",
          "This call cannot be saved as an ongoing permission.",
        );
      return allowing(one, value);
    },
  };
};

export const ALWAYS_TOOL = "safety-rules.alwaysAllow";

export const DECISIONS = "safety-rules.decisions";

export const HOME_UNREACHED =
  "Home's machine cannot be reached now, so Always allow was not kept. Allow once still lets this call run.";

export const HOME_STOPPED =
  "Home's machine stopped answering, so Always allow may not have been kept. Allow once still lets this call run.";

export const REFUSED = "safety-rules.refused";

export const decidedOf =
  (press: (garden: TendyId, call: string, input: Json) => Promise<Answer>) =>
  (call: GatedCall): Promise<Answer> =>
    press(call.caller.garden, ALWAYS_TOOL, { call: JSON.stringify(call) });
