import { useState } from "react";
import {
  decodeWith,
  list,
  MODEL_DEFAULTS,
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
import { isHere, shownItems } from "../../../settings/edits";
import type { GardenRowAt } from "../../../settings/row-at";
import type { MachinePicks } from "../../../settings/machine-picks";
import { Note } from "../../../settings/note";
import { FIELD } from "../../../kit/field";

export function ProviderSetting({
  listed,
  state,
  at,
  picks,
}: {
  readonly listed: ListedSetting;
  readonly state: DeclaredState;
  readonly at: GardenRowAt;
  readonly picks: MachinePicks;
}) {
  const presses = usePresses();
  const [machine, choose] = useState("");
  const { setting } = listed;
  const catalogs = [...picks.values()].flatMap((p) =>
    p.kind === "read" && p.options?.providers ? [p.options] : [],
  );
  const options = catalogs.find((c) => c.machine === machine) ?? catalogs[0];
  const items = shownItems(listed, state.edits.get(setting.id), at.here);
  const own = items.filter((i) => isHere(i.from, at.here)).map((i) => i.value);
  const held = at.drawn.kind === "held";
  const write = (value: readonly Json[]) => state.save(setting, value);
  const draw = (o: ModelOptions) => {
    if (setting.id === MODEL_DEFAULTS) {
      const read = decodeWith(list(modelDefault), own);
      if (read.kind === "refused") return <p role="alert">{read.why}</p>;
      const above = decodeWith(
        list(modelDefault),
        items.filter((i) => !isHere(i.from, at.here)).map((i) => i.value),
      );
      if (above.kind === "refused") return <p role="alert">{above.why}</p>;
      const parent = providerDefaults(above.value, null);
      return (
        <ModelDefaults
          options={
            o.providers
              ? {
                  ...o,
                  providers: {
                    ...o.providers,
                    defaults: parent.inherited,
                    source: parent.source,
                  },
                }
              : o
          }
          roles={at.marks === "home" ? at.facts.roles : []}
          name={at.name}
          held={held}
          own={read.value}
          write={write}
        />
      );
    }
    const read = readModelMatches(own);
    if (read.kind === "refused") return <p role="alert">{read.why}</p>;
    return (
      <ModelMatches
        options={o}
        held={held}
        own={read.value}
        write={write}
        ask={async (words) => {
          const response = await presses.ask({
            kind: "sayTo",
            tendy: at.here.at,
            words,
            id: SayId.spelled(presses.ids.mint()),
            goes: "now",
          });
          return response.kind === "refused"
            ? response.why
            : response.kind === "waits"
              ? "Waiting for " + response.waitsFor
              : null;
        }}
      />
    );
  };
  return (
    <div data-setting={setting.id} className="min-w-0 py-2 row-inset">
      {catalogs.length > 1 && (
        <select
          className={FIELD}
          aria-label="Provider machine"
          value={options?.machine}
          onChange={(e) => choose(e.target.value)}
        >
          {catalogs.map((c) => (
            <option key={c.machine} value={c.machine}>
              {at.facts.machines.find((m) => m.value === c.machine)?.label ??
                c.machine}
            </option>
          ))}
        </select>
      )}
      {options ? (
        <div key={options.machine}>{draw(options)}</div>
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
