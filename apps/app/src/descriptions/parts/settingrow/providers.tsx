import { Select } from "../../../kit/select";
import { routeProvider } from "../../../kit/provider-picker";
import { ReviewerPick } from "../../../kit/reviewer-pick";
import { useState, type ReactNode } from "react";
import {
  decodeWith,
  list,
  providerChoice,
  MODEL_FAMILIES,
  ModelId,
  readModelFamilies,
  familyName,
  REVIEWER_CHOICE,
  type SettingId,
  MODEL_DEFAULTS,
  MODEL_MATCHES,
  modelDefault,
  providerDefaults,
  readModelMatches,
  SayId,
  type Json,
  type ListedSetting,
  type ModelOptions,
} from "../../../../../../packages/protocol/src/index";
import { usePresses } from "../../presses";
import {
  ModelDefaults,
  ModelMatches,
} from "../../../settings/provider-settings";
import type { DeclaredState } from "../../../settings/use-declared";
import { isHere, shown, shownItems } from "../../../settings/edits";
import type { GardenRowAt } from "../../../settings/row-at";
import type { MachinePicks } from "../../../settings/machine-picks";
import { ModelFamilies } from "../../../settings/model-families";
import { Note } from "../../../settings/note";
import { FIELD } from "../../../kit/field";

type Props = {
  readonly listed: ListedSetting;
  readonly state: DeclaredState;
  readonly at: GardenRowAt;
  readonly picks: MachinePicks;
};
type EditorProps = Props & {
  readonly options: ModelOptions;
  readonly own: readonly Json[];
  readonly above: readonly Json[];
  readonly machine: ReactNode;
  readonly elsewhere: readonly ModelOptions[];
};
type Editor = (p: EditorProps) => ReactNode;
const saveChoice = async (
  state: DeclaredState,
  setting: ListedSetting["setting"],
  value: Json,
) => {
  const result = await state.saveResult(setting, value);
  if (result.kind === "notice") {
    state.unsay(setting);
    return result.notice;
  }
  return result.kind === "saved"
    ? null
    : { tone: "info" as const, words: "Nothing was changed." };
};

const choiceWords = (value: Json, catalogs: readonly ModelOptions[]) => {
  if (value === null) return "No reviewer";
  const read = decodeWith(providerChoice, value);
  if (read.kind === "refused") return "Choice unavailable";
  if ("routes" in read.value)
    return read.value.routes
      .map((r) => {
        return [
          routeProvider(catalogs, r.provider),
          r.model === null
            ? "Program default"
            : r.family
              ? familyName(catalogs[0]?.providers.families ?? [], r.model)
              : r.model,
          r.effort,
          r.nearest ? "Nearest supported effort" : null,
        ]
          .filter(Boolean)
          .join(" · ");
      })
      .join(" → ");
  const { model, effort, lock } = read.value;
  const credential = lock?.account.credential;
  return [
    model ?? "Program default",
    effort,
    lock?.machine,
    lock?.account.program,
    credential && credential.kind !== "own" ? credential.name : null,
  ]
    .filter(Boolean)
    .join(" · ");
};
function Reviewer({ listed, state, at, picks, options }: EditorProps) {
  const { setting } = listed;
  const value = shown(listed, state.edits.get(setting.id), at.here).value;
  if (value === null)
    return <p className="text-ui text-ink">No reviewer selected</p>;
  const read = decodeWith(providerChoice, value);
  const pick = picks.get(options.machine);
  if (read.kind === "refused" || !pick)
    return <p role="alert">The reviewer choice could not be read.</p>;
  return (
    <ReviewerPick
      picks={pick}
      chosen={read.value}
      host={at.calls.picker}
      onChoose={(next) => saveChoice(state, setting, next)}
    />
  );
}
function Defaults({
  listed,
  state,
  at,
  options,
  own,
  above,
  machine,
  elsewhere,
}: EditorProps) {
  const here = decodeWith(list(modelDefault), own);
  if (here.kind === "refused") return <p role="alert">{here.why}</p>;
  const inherited = decodeWith(list(modelDefault), above);
  if (inherited.kind === "refused") return <p role="alert">{inherited.why}</p>;
  const parent = providerDefaults(inherited.value, null);
  return (
    <ModelDefaults
      options={{
        ...options,
        providers: {
          ...options.providers,
          defaults: parent.inherited,
          source: parent.source,
        },
      }}
      roles={at.marks === "home" ? at.facts.roles : []}
      name={at.marks === "home" ? "Every role" : at.name}
      home={at.marks === "home"}
      machine={machine}
      elsewhere={elsewhere}
      held={false}
      own={here.value}
      write={(rows) => saveChoice(state, listed.setting, rows)}
    />
  );
}
function Matches({ listed, state, at, options, own, machine }: EditorProps) {
  const presses = usePresses();
  const read = readModelMatches(own);
  if (read.kind === "refused") return <p role="alert">{read.why}</p>;
  const ask = async (words: string) => {
    const response = await presses.ask({
      kind: "sayTo",
      tendy: at.here.at,
      words,
      id: SayId.spelled(presses.ids.mint()),
      goes: "now",
    });
    if (response.kind === "refused") return response.why;
    if (response.kind === "waits") return "Waiting for " + response.waitsFor;
    return null;
  };
  return (
    <ModelMatches
      options={options}
      machine={machine}
      held={at.drawn.kind === "held"}
      own={read.value}
      write={(rows) => state.save(listed.setting, rows)}
      ask={ask}
    />
  );
}
function Families({
  options,
  elsewhere,
  listed,
  own,
  above,
  at,
  state,
}: EditorProps) {
  const presses = usePresses();
  const home = at.marks === "home";
  const read = readModelFamilies(home ? own : above);
  if (read.kind === "refused") return <p role="alert">{read.why}</p>;
  return (
    <ModelFamilies
      catalogs={[options, ...elsewhere]}
      rows={read.value}
      editable={home}
      mint={() => ModelId.spelled(presses.ids.mint())}
      write={(rows) => saveChoice(state, listed.setting, rows)}
    />
  );
}
const editors = new Map<SettingId, Editor>([
  [MODEL_FAMILIES, Families],
  [REVIEWER_CHOICE, Reviewer],
  [MODEL_DEFAULTS, Defaults],
  [MODEL_MATCHES, Matches],
]);
export const providerSetting = (listed: ListedSetting) =>
  editors.has(listed.setting.id);
export const visibleSetting = (listed: ListedSetting) =>
  listed.setting.id !== REVIEWER_CHOICE || listed.setting.value !== null;
export function ProviderSetting(props: Props) {
  const { listed, state, at, picks } = props;
  const { setting } = listed;
  const [machine, choose] = useState("");
  const Editor = editors.get(setting.id);
  if (!Editor || (!visibleSetting(listed) && at.drawn.kind !== "held"))
    return null;
  const catalogs = [...picks.entries()].flatMap(([machine, p]) =>
    p.kind === "read" ? [{ ...p.options, machine }] : [],
  );
  const options = catalogs.find((c) => c.machine === machine) ?? catalogs[0];
  const items = shownItems(listed, state.edits.get(setting.id), at.here);
  const own = items.filter((i) => isHere(i.from, at.here)).map((i) => i.value);
  const above = items
    .filter((i) => !isHere(i.from, at.here))
    .map((i) => i.value);
  const chooser =
    catalogs.length > 1 ? (
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-ui">
        Models on
        <Select
          className={FIELD + " max-w-full"}
          label="Provider machine"
          value={options?.machine ?? null}
          options={catalogs.map((c) => ({
            value: c.machine,
            label:
              at.facts.machines.find((m) => m.value === c.machine)?.label ??
              c.machine,
          }))}
          onChoose={choose}
        />
      </div>
    ) : null;
  return (
    <div data-setting={setting.id} className="min-w-0 py-2 row-inset">
      {at.drawn.kind === "held" &&
        (setting.id === REVIEWER_CHOICE || !options) && (
          <div className="break-words text-meta text-muted">
            <div>Current · {choiceWords(setting.value, catalogs)}</div>
            <div>
              Proposed ·{" "}
              {choiceWords(
                shown(listed, state.edits.get(setting.id), at.here).value,
                catalogs,
              )}
            </div>
          </div>
        )}
      {options ? (
        <Editor
          {...props}
          machine={chooser}
          elsewhere={catalogs.filter((c) => c !== options)}
          own={own}
          above={above}
          options={options}
        />
      ) : (
        <p className="text-meta text-muted">
          {[...picks.values()].some((p) => p.kind === "reading")
            ? "Reading providers…"
            : "No provider catalog available on this machine."}
        </p>
      )}
      <Note notice={state.notes.get(setting.id) ?? null} />
    </div>
  );
}
