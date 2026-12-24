import { useRef, useState } from "react";

import { isRecord, type Json } from "../../../../packages/protocol/src/index";
import { homeIsLinked } from "../../../../packages/view/src/machines";
import { thrownWords } from "../../../../packages/world/src/index";
import {
  decodeRules,
  olderRows,
} from "../../../../toolkits/safety-rules/rules";
import { useLive } from "../descriptions/live";
import { Icon } from "../kit/icons";
import { Press, pressClass } from "../kit/primitives";
import type { Notice } from "../kit/refusal";
import { Note } from "./note";

type Row = {
  readonly kind: string;
  readonly tier: string;
  readonly pattern: string;
};

type Picked =
  | { readonly kind: "none" }
  | {
      readonly kind: "read";
      readonly name: string;
      readonly value: Json;
      readonly rows: readonly Row[];
    }
  | { readonly kind: "refused"; readonly words: string };

const NONE: Picked = { kind: "none" };

const WIDE_SHOWN = 12;

const KIND_WORDS: Readonly<Record<string, string>> = {
  command: "Commands",
  tool: "Tend's tools",
  edit: "File edits",
  read: "File reads",
  mcp: "Tools of connected servers",
  web: "Web requests",
  other: "A program's own tools",
};

const listed = (keys: readonly string[]): string =>
  keys.length < 2
    ? (keys[0] ?? "nothing")
    : `${keys.slice(0, -1).join(", ")} and ${keys.at(-1)}`;

const heldWords = (value: Json): string => {
  if (Array.isArray(value)) return "a list";
  if (isRecord(value)) return listed(Object.keys(value));
  return "a single value";
};

const tiered = (rows: readonly Row[], tiers: readonly string[]): number =>
  rows.filter((row) => tiers.includes(row.tier)).length;

const NAMING_KINDS: readonly string[] = ["command", "other", "mcp", "tool"];

const allowsEvery = (row: Row): boolean => {
  const pattern = row.pattern.trim();
  return (
    row.tier === "allow" &&
    (pattern === "*" ||
      (NAMING_KINDS.includes(row.kind) && /^[^\s*]+ ?\*$/.test(pattern)))
  );
};

const beforeFold = (rows: readonly Row[]): readonly Row[] => {
  const bare = rows.filter((row) => row.pattern.trim() === "*");
  const firstOfKinds = [...new Set(rows.map((row) => row.kind))].map((kind) =>
    rows.find((row) => row.kind === kind)!,
  );
  const chosen = [...new Set([...bare, ...firstOfKinds, ...rows])].slice(
    0,
    Math.max(WIDE_SHOWN, bare.length),
  );
  return rows.filter((row) => chosen.includes(row));
};

const kindsOf = (
  rows: readonly Row[],
): readonly (readonly [string, readonly Row[]])[] =>
  [...new Set(rows.map((row) => row.kind))].map((kind) => [
    kind,
    rows.filter((row) => row.kind === kind),
  ]);

const readOf = (name: string, text: string): Picked => {
  const parsed = (():
    | { readonly kind: "json"; readonly value: Json }
    | { readonly kind: "broken"; readonly why: string } => {
    try {
      return { kind: "json", value: JSON.parse(text) as Json };
    } catch (error) {
      return { kind: "broken", why: thrownWords(error) };
    }
  })();
  if (parsed.kind === "broken")
    return {
      kind: "refused",
      words: `${name} is not JSON, so no rules were read: ${parsed.why}`,
    };
  const value = parsed.value;
  if (!isRecord(value) || (!("bash" in value) && !("tend" in value)))
    return {
      kind: "refused",
      words: `${name} holds ${heldWords(value)}, and rules are read from its bash and tend sections.`,
    };
  const rules = decodeRules(value);
  if (typeof rules === "string")
    return {
      kind: "refused",
      words: `${name} cannot be read as rules: ${rules}`,
    };
  const rows = olderRows(value) as readonly Row[];
  if (rows.length === 0)
    return {
      kind: "refused",
      words: `${name} holds no rules; importing it would remove every rule Home has.`,
    };
  return { kind: "read", name, value, rows };
};

const counted = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

const holdsWords = (name: string, rows: readonly Row[]): string =>
  `${name} holds ${counted(tiered(rows, ["allow"]), "rule that allows", "rules that allow")}, ${counted(tiered(rows, ["deny", "denyAbsolute"]), "that refuses", "that refuse")} and ${counted(tiered(rows, ["check"]), "that asks the reviewer", "that ask the reviewer")}.`;

const writeWords = (own: number, rows: number): string =>
  own === 0
    ? `Import these ${counted(rows, "rule", "rules")}`
    : `Replace Home's ${counted(own, "rule", "rules")} with these ${rows}`;

const ALLOW_NONE_HERE =
  "Home runs on a linked machine, so imported rules can refuse calls on your computer but allow none there. Add what may run there to On this computer, under Safety on your computer.";

function WideAllows({ rows }: { readonly rows: readonly Row[] }) {
  const [open, setOpen] = useState(false);
  if (rows.length === 0) return null;
  const folded = beforeFold(rows);
  const shown = open ? rows : folded;
  return (
    <div className="flex flex-col gap-1">
      <p className="m-0 text-meta text-muted">
        These allow every call of what they name:
      </p>
      <div data-wide-allows className="flex flex-col gap-1">
        {kindsOf(shown).map(([kind, kindRows]) => (
          <div key={kind} data-wide-kind className="flex flex-col gap-0.5">
            <p className="m-0 text-meta text-muted">
              {KIND_WORDS[kind] ?? kind}
            </p>
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
              {kindRows.map((row, at) => (
                <li
                  key={at}
                  className="whitespace-pre-wrap break-words font-mono text-meta"
                >
                  {row.pattern}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {rows.length > shown.length ? (
        <div>
          <Press kind="ghost" icon="chevron_d" onClick={() => setOpen(true)}>
            {`Show ${rows.length - shown.length} more`}
          </Press>
        </div>
      ) : null}
      {open && rows.length > folded.length ? (
        <div>
          <Press kind="ghost" icon="chevron_u" onClick={() => setOpen(false)}>
            Show fewer
          </Press>
        </div>
      ) : null}
    </div>
  );
}

export function ImportRules({
  own,
  onImport,
}: {
  readonly own: number;
  readonly onImport: (value: Json) => Promise<Notice | null>;
}) {
  const [picked, setPicked] = useState<Picked>(NONE);
  const [refusal, setRefusal] = useState<Notice | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const { data } = useLive();
  const read = async (file: File | undefined): Promise<void> => {
    if (file === undefined) return;
    setRefusal(null);
    setPicked(readOf(file.name, await file.text()));
  };
  const write = async (value: Json): Promise<void> => {
    setRefusal(null);
    const told = await onImport(value);
    if (told === null) return setPicked(NONE);
    setRefusal(told);
  };
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          void read(file);
        }}
      />
      <button
        type="button"
        className={pressClass("quiet")}
        aria-label="Import rules from a file"
        onClick={() => input.current?.click()}
      >
        <Icon name="file" size={14} />
        Import
      </button>
      {picked.kind === "refused" ? (
        <p
          role="alert"
          className="m-0 min-w-0 basis-full text-meta text-red wrap-anywhere"
        >
          {picked.words}
        </p>
      ) : null}
      {picked.kind === "read" ? (
        <div className="flex min-w-0 basis-full flex-col gap-2 wrap-anywhere">
          <p className="m-0 text-meta text-muted">
            {holdsWords(picked.name, picked.rows)}
          </p>
          <WideAllows
            key={picked.name}
            rows={picked.rows.filter(allowsEvery)}
          />
          {homeIsLinked(data) ? (
            <p className="m-0 text-meta text-muted">{ALLOW_NONE_HERE}</p>
          ) : null}
          <Note notice={refusal} />
          <div className="flex flex-wrap gap-2">
            <Press
              kind="quiet"
              icon="check"
              onClick={() => void write(picked.value)}
            >
              {writeWords(own, picked.rows.length)}
            </Press>
            <Press kind="ghost" icon="x" onClick={() => setPicked(NONE)}>
              Keep the rules as they are
            </Press>
          </div>
        </div>
      ) : null}
    </>
  );
}
