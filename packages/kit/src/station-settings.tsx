/**
 * A station's own settings, as the sheet every station draws them (S3):
 * one field per declared key — text an input, a list one entry per line, a
 * machine a choice of local and the machines this Tend knows, a secret
 * disabled until CFG-05 — the settings file as a fact line for hands and
 * agents, Save, and the agent one press away when a refusal stands.
 * Presentational: the caller owns the verbs (`onSave`, `onFix`).
 *
 * `StationRefusal` is the same sentence a station's row, page or frame
 * raises, with the hands that can answer it: an agent, or the Machines
 * section where another machine holds the station.
 */

import { useState } from "react"

import type { SettingField } from "../../tend/src/settings"
import { Banner } from "./overlays"
import { Intake, IntakeChoice, IntakeField, IntakeInput, IntakeText } from "./intake"
import { Press } from "./primitives"

const settingList = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : []

/** What a control holds when the sheet opens: text as itself, a list as its
 *  lines, a machine as its host (local when the settings name none). A
 *  secret has no control a person may type into. */
const settingText = (field: SettingField, value: unknown): string => {
  if (field.kind === "list") {
    if (Array.isArray(value)) return settingList(value).join("\n")
    return field.default === undefined ? "" : [...field.default].join("\n")
  }
  if (field.kind === "machine") return typeof value === "string" ? value : "local"
  if (field.kind === "text") {
    if (typeof value === "string") return value
    return field.default === undefined ? "" : field.default
  }
  return ""
}

const settingsDraft = (
  schema: Readonly<Record<string, SettingField>>,
  values: Readonly<Record<string, unknown>>,
): Readonly<Record<string, string>> =>
  Object.fromEntries(Object.entries(schema).map(([key, field]) => [key, settingText(field, values[key])]))

/** The answers the daemon validates: a list is its non-empty trimmed lines;
 *  a text and a machine are as typed; a secret is never invented here. */
const configuredValues = (
  schema: Readonly<Record<string, SettingField>>,
  draft: Readonly<Record<string, string>>,
): Readonly<Record<string, unknown>> => {
  const values: Record<string, unknown> = {}
  for (const [key, field] of Object.entries(schema)) {
    const text = draft[key] === undefined ? "" : draft[key]
    if (field.kind === "list") values[key] = text.split("\n").map((line) => line.trim()).filter((line) => line.length > 0)
    else if (field.kind === "text" || field.kind === "machine") values[key] = text
  }
  return values
}

/** The Configure sheet (S3) as any station draws it: the kit's Intake, one
 *  field per declared setting, the file named for hand-editors, the
 *  daemon's refusal printed where it stands, and — when the caller gives a
 *  hand — the agent beside Save. */
export function StationSettings({
  title,
  schema,
  values,
  file,
  machines,
  refusal,
  saving,
  onSave,
  onCancel,
  onFix,
}: {
  /** The station's own title; the sheet heads it "Configure …". */
  readonly title: string
  readonly schema: Readonly<Record<string, SettingField>>
  readonly values: Readonly<Record<string, unknown>>
  readonly file: string
  /** The machines this Tend knows, as the machine field's choices. */
  readonly machines: readonly string[]
  readonly refusal?: string
  readonly saving?: boolean
  readonly onSave: (values: Readonly<Record<string, unknown>>) => void
  readonly onCancel?: () => void
  readonly onFix?: () => void
}) {
  const [draft, setDraft] = useState<Readonly<Record<string, string>>>(() => settingsDraft(schema, values))
  const choices = [
    { label: "local", value: "local" },
    ...machines.filter((machine) => machine !== "local").map((machine) => ({ label: machine, value: machine })),
  ]
  const update = (key: string, value: string) => setDraft((held) => ({ ...held, [key]: value }))
  return (
    <Intake
      title={`Configure ${title}`}
      submitLabel="Save"
      submitIcon="check"
      busy={saving}
      {...(refusal === undefined ? {} : { refusal })}
      onSubmit={() => onSave(configuredValues(schema, draft))}
      {...(onCancel === undefined ? {} : { onCancel })}
      {...(onFix === undefined ? {} : { foot: <Press kind="quiet" size="sm" icon="sparkles" onClick={onFix}>Fix with an agent</Press> })}
    >
      <p className="m-0 font-mono text-fact text-muted">{file}</p>
      {Object.entries(schema).map(([key, field]) => (
        <IntakeField key={key} label={field.title}>
          {field.kind === "text" ? (
            <IntakeInput value={draft[key]} onInput={(value) => update(key, value)} />
          ) : field.kind === "list" ? (
            <IntakeText rows={4} value={draft[key]} onInput={(value) => update(key, value)} />
          ) : field.kind === "machine" ? (
            <IntakeChoice value={draft[key]} options={choices} onChoose={(value) => update(key, value)} />
          ) : (
            <IntakeInput value="" disabled placeholder="Secrets arrive with CFG-05" onInput={() => {}} />
          )}
        </IntakeField>
      ))}
    </Intake>
  )
}

/** A station's refusal as a lost banner: the daemon's sentence, and the
 *  hands a caller has for it — the agent that can fix the station, the
 *  Machines section where another machine holds it, the verb that retries. */
export function StationRefusal({
  sentence,
  onFix,
  onMachines,
  onRetry,
}: {
  readonly sentence: string
  readonly onFix?: () => void
  readonly onMachines?: () => void
  readonly onRetry?: () => void
}) {
  return (
    <Banner tone="lost" {...(onRetry === undefined ? {} : { onRetry })}>
      <span className="inline-flex flex-wrap items-center gap-[10px]">
        {sentence}
        {onFix === undefined ? null : (
          <Press kind="quiet" size="sm" icon="sparkles" onClick={onFix}>
            Fix with an agent
          </Press>
        )}
        {onMachines === undefined ? null : (
          <Press kind="quiet" size="sm" icon="bolt" onClick={onMachines}>
            Open Machines
          </Press>
        )}
      </span>
    </Banner>
  )
}
