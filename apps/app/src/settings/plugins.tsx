import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import type { Refused, Waits } from "../../../../packages/client/src/index";
import {
  decodeWith,
  PLUGIN_GLYPH,
  pluginSheet,
  sheetWords,
  wantedOf,
  type Answer,
  type Done,
  type PluginAsking,
  type PluginPressing,
  type PluginSheet,
} from "../../../../packages/protocol/src/index";
import type { YourPluginRow } from "../../../../packages/view/src/your-folder";
import { FIELD } from "../kit/field";
import { cx } from "../kit/icons";
import { Press } from "../kit/primitives";
import { closesOnEscape, NOTHING_MORE } from "../kit/use-overlay-focus";
import { noticeOf, outcomeOf } from "../outcome";
import { AskHome } from "./ask-home";
import { Opener, useFocusBack } from "./focus-back";
import { Note } from "./note";
import { MARK } from "./row";

export const PLUGIN_LABEL = "A plugin to install";

const PLUGIN_HINT = "Its git address, or the whole path of its folder";

const PLUGINS = "Plugins";

const UNANSWERED = "Tend did not answer about the plugin.";

export type PluginCalls = {
  readonly look: (asking: PluginAsking) => Promise<Answer | Refused | Waits>;
  readonly press: (
    pressing: PluginPressing,
  ) => Promise<Answer | Refused | Waits>;
};

type Heard =
  | { readonly kind: "done"; readonly done: Done }
  | { readonly kind: "said"; readonly why: string };

const heardOf = (called: Answer | Refused | Waits): Heard => {
  const outcome = outcomeOf(called);
  if (outcome.kind === "answer" && outcome.answer.kind === "done")
    return { kind: "done", done: outcome.answer.done };
  return { kind: "said", why: noticeOf(called) ?? UNANSWERED };
};

type Step =
  | { readonly kind: "idle" }
  | { readonly kind: "sheet"; readonly sheet: PluginSheet }
  | { readonly kind: "refused"; readonly why: string }
  | { readonly kind: "pressed"; readonly words: string };

const sheetIn = (heard: Heard): Step => {
  if (heard.kind === "said") return { kind: "refused", why: heard.why };
  const read = decodeWith(pluginSheet, heard.done["sheet"]);
  return read.kind === "decoded"
    ? { kind: "sheet", sheet: read.value }
    : { kind: "refused", why: UNANSWERED };
};

function Rows({
  rows,
  machine,
  open,
  onLook,
}: {
  readonly rows: readonly YourPluginRow[];
  readonly machine: string;
  readonly open: string | null;
  readonly onLook: (asking: PluginAsking) => void;
}) {
  if (rows.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      {rows.map((row) => (
        <div
          key={row.name}
          data-plugin={row.name}
          className="flex flex-wrap items-center gap-3 py-[2px] text-meta"
        >
          <div className="min-w-0 flex-[1_1_220px] [overflow-wrap:anywhere]">
            <span className="font-medium">{row.label}</span>
            <span className={cx("block text-muted", MARK)}>{row.names}</span>
            {row.state === "changed" && (
              <span className="text-muted">
                Ask Home to keep your edits. Remove deletes them.
              </span>
            )}
          </div>
          {open === row.name ? null : (
            <RowPresses row={row} machine={machine} onLook={onLook} />
          )}
        </div>
      ))}
    </div>
  );
}

function RowPresses({
  row,
  machine,
  onLook,
}: {
  readonly row: YourPluginRow;
  readonly machine: string;
  readonly onLook: (asking: PluginAsking) => void;
}) {
  const { name, state, source } = row;
  return (
    <div className="flex flex-wrap items-center gap-1">
      <AskHome
        machine={machine}
        handed={false}
        topic={{
          name,
          kind: state === "changed" ? "edited" : "installed",
          source,
          reason: "",
        }}
      />
      {state === "as-placed" && (
        <Opener name={`update:${name}`}>
          <Press
            kind="ghost"
            icon={PLUGIN_GLYPH.update}
            onClick={() => onLook({ kind: "update", name })}
          >
            Update
          </Press>
        </Opener>
      )}
      <Opener name={`remove:${name}`}>
        <Press
          kind="ghost"
          icon={PLUGIN_GLYPH.remove}
          onClick={() => onLook({ kind: "remove", name })}
        >
          Remove
        </Press>
      </Opener>
    </div>
  );
}

const openFor = (step: Step): string | null =>
  step.kind === "sheet" && step.sheet.kind !== "install"
    ? step.sheet.name
    : null;

const openerOf = (sheet: PluginSheet): string =>
  sheet.kind === "install" ? "install" : `${sheet.kind}:${sheet.name}`;

const sheetKey = (sheet: PluginSheet): string => `${sheet.kind}:${sheet.name}`;

function Sheet({
  sheet,
  onPress,
  onAway,
}: {
  readonly sheet: PluginSheet;
  readonly onPress: () => void;
  readonly onAway: () => void;
}) {
  const words = sheetWords(sheet);
  const presses = useRef<HTMLDivElement>(null);
  useEffect(() => {
    presses.current?.querySelector<HTMLElement>("button:last-child")?.focus();
  }, []);
  return (
    <section
      aria-label={words.title}
      className="flex flex-col gap-2 rounded-press border border-line bg-card p-3 text-ui"
      onKeyDown={closesOnEscape(onAway, NOTHING_MORE)}
    >
      <span className="font-medium">{words.title}</span>
      {words.said.map((line) => (
        <p key={line} className="m-0 break-words">
          {line}
        </p>
      ))}
      <p className="m-0">{words.listed}</p>
      <ul className="m-0 pl-5 font-mono text-fact">
        {words.files.map((file) => (
          <li key={file} className="break-words">
            {file}
          </li>
        ))}
      </ul>
      <div ref={presses} className="flex flex-wrap items-center gap-2">
        <Press kind="primary" icon={PLUGIN_GLYPH[sheet.kind]} onClick={onPress}>
          {words.press}
        </Press>
        <Press kind="ghost" icon="x" onClick={onAway}>
          Not now
        </Press>
      </div>
    </section>
  );
}

export function Plugins({
  calls,
  rows,
  machine,
}: {
  readonly calls: PluginCalls;
  readonly rows: readonly YourPluginRow[];
  readonly machine: string;
}) {
  const [draft, setDraft] = useState("");
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const changed =
    step.kind === "sheet" &&
    step.sheet.kind === "update" &&
    !rows.some(
      (row) => row.name === step.sheet.name && row.state === "as-placed",
    );
  useEffect(() => {
    if (changed)
      setStep({
        kind: "refused",
        why: "This copy changed since you looked. Your files were left alone.",
      });
  }, [changed]);
  const { root, backTo } = useFocusBack();
  const field = useId();
  const lookAt = async (asking: PluginAsking): Promise<void> =>
    setStep(sheetIn(heardOf(await calls.look(asking))));
  const look = async (): Promise<void> => {
    const plugin = draft.trim();
    if (plugin === "") return;
    await lookAt({ kind: "install", wanted: wantedOf(plugin) });
  };
  const press = async (sheet: PluginSheet): Promise<void> => {
    const heard = heardOf(await calls.press(sheet.press));
    backTo(
      heard.kind === "done" && sheet.kind === "remove"
        ? "install"
        : openerOf(sheet),
    );
    setStep(
      heard.kind === "done"
        ? { kind: "pressed", words: sheetWords(sheet).pressed }
        : { kind: "refused", why: heard.why },
    );
  };
  const away = (sheet: PluginSheet): void => {
    backTo(openerOf(sheet));
    setStep({ kind: "idle" });
  };
  const onKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void look();
  };
  return (
    <div
      ref={root}
      role="group"
      aria-label={PLUGINS}
      className="row-inset flex flex-col gap-2 py-2"
    >
      <p className="m-0 pb-1 text-meta font-medium text-muted">{PLUGINS}</p>
      <Rows
        rows={rows}
        machine={machine}
        open={openFor(step)}
        onLook={(asking) => void lookAt(asking)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={field} className="text-meta text-muted">
          {PLUGIN_LABEL}
        </label>
        <input
          id={field}
          type="text"
          placeholder={PLUGIN_HINT}
          value={draft}
          className={cx(
            FIELD,
            "min-w-0 max-w-full flex-[1_1_220px] font-mono text-fact placeholder:font-sans placeholder:text-ui placeholder:text-faint",
          )}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={onKey}
        />
        <Opener name="install">
          <Press kind="quiet" icon="search" onClick={() => void look()}>
            Look at it
          </Press>
        </Opener>
      </div>
      {step.kind === "sheet" && !changed ? (
        <Sheet
          key={sheetKey(step.sheet)}
          sheet={step.sheet}
          onPress={() => void press(step.sheet)}
          onAway={() => away(step.sheet)}
        />
      ) : null}
      {step.kind === "refused" ? (
        <Note notice={{ words: step.why, tone: "error" }} />
      ) : null}
      {step.kind === "pressed" ? (
        <p role="status" className="m-0 break-words pb-1 text-meta text-muted">
          {step.words}
        </p>
      ) : null}
    </div>
  );
}
