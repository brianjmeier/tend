/**
 * A station's own settings, as the sheet every station draws them (S3):
 * one field per declared key — text an input, a list one entry per line, a
 * machine a choice of local and the machines this Tend knows, a secret
 * disabled until CFG-05, a switch the kit's `Switch` — the settings file as
 * a fact line for hands and agents, Save, and the agent one press away when
 * a refusal stands. Presentational: the caller owns the verbs (`onSave`,
 * `onFix`).
 *
 * `StationRefusal` is the same sentence a station's row, page or frame
 * raises, with the hands that can answer it: an agent, or the Machines
 * section where another machine holds the station.
 */

import { Fragment, useState, type ReactNode } from "react"

import type { SettingField } from "../../tend/src/settings"
import { Banner } from "./overlays"
import { Intake, IntakeChoice, IntakeField, IntakeInput, IntakeText } from "./intake"
import { Press } from "./primitives"
import { Switch } from "./view"

const settingList = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : []

type FieldValue = string | boolean

type FieldProps<K extends SettingField["kind"]> = {
  readonly field: Extract<SettingField, { kind: K }>
  readonly value: FieldValue
  readonly update: (value: FieldValue) => void
  readonly choices: readonly { readonly label: string; readonly value: string }[]
}

/** A kind drafts the value the sheet opens on, reads the value Save answers, and draws its control. */
type FieldBehaviour<K extends SettingField["kind"]> = {
  readonly draft: (field: Extract<SettingField, { kind: K }>, value: unknown) => FieldValue
  readonly read: (field: Extract<SettingField, { kind: K }>, value: FieldValue) => unknown
  readonly draw: (props: FieldProps<K>) => ReactNode
}

const FIELD_OF: Readonly<{ [K in SettingField["kind"]]: FieldBehaviour<K> }> = {
  text: {
    draft: (field, value) => {
      if (typeof value === "string") return value
      return field.default === undefined ? "" : field.default
    },
    read: (_field, value) => value,
    draw: ({ field, value, update }) => (
      <IntakeField label={field.title}>
        <IntakeInput value={String(value)} onInput={update} />
      </IntakeField>
    ),
  },
  list: {
    draft: (field, value) => {
      if (Array.isArray(value)) return settingList(value).join("\n")
      return field.default === undefined ? "" : [...field.default].join("\n")
    },
    read: (_field, value) => String(value).split("\n").map((line) => line.trim()).filter((line) => line.length > 0),
    draw: ({ field, value, update }) => (
      <IntakeField label={field.title}>
        <IntakeText rows={4} value={String(value)} onInput={update} />
      </IntakeField>
    ),
  },
  machine: {
    draft: (_field, value) => {
      if (typeof value === "string") return value
      return "local"
    },
    read: (_field, value) => value,
    draw: ({ field, value, update, choices }) => (
      <IntakeField label={field.title}>
        <IntakeChoice value={String(value)} options={choices} onChoose={update} />
      </IntakeField>
    ),
  },
  secret: {
    draft: () => "",
    read: () => undefined,
    draw: ({ field }) => (
      <IntakeField label={field.title}>
        <IntakeInput value="" disabled placeholder="Secrets arrive with CFG-05" onInput={() => {}} />
      </IntakeField>
    ),
  },
  switch: {
    draft: (field, value) => {
      if (typeof value === "boolean") return value
      return field.default === undefined ? false : field.default
    },
    read: (_field, value) => value === true,
    draw: ({ field, value, update }) => <Switch label={field.title} on={value === true} onFlip={update} />,
  },
}

const draftOf = (field: SettingField, value: unknown): FieldValue =>
  (FIELD_OF[field.kind].draft as (field: SettingField, value: unknown) => FieldValue)(field, value)

const readOf = (field: SettingField, value: FieldValue): unknown =>
  (FIELD_OF[field.kind].read as (field: SettingField, value: FieldValue) => unknown)(field, value)

const settingsDraft = (
  schema: Readonly<Record<string, SettingField>>,
  values: Readonly<Record<string, unknown>>,
): Readonly<Record<string, FieldValue>> =>
  Object.fromEntries(Object.entries(schema).map(([key, field]) => [key, draftOf(field, values[key])]))

/** The answers the daemon validates: a list is its non-empty trimmed lines; a text and a machine are as typed; a switch is true or false; a secret is never invented here. */
const configuredValues = (
  schema: Readonly<Record<string, SettingField>>,
  draft: Readonly<Record<string, FieldValue>>,
): Readonly<Record<string, unknown>> => {
  const values: Record<string, unknown> = {}
  for (const [key, field] of Object.entries(schema)) {
    const value = readOf(field, draft[key])
    if (value !== undefined) values[key] = value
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
  const [draft, setDraft] = useState<Readonly<Record<string, FieldValue>>>(() => settingsDraft(schema, values))
  const choices = [
    { label: "local", value: "local" },
    ...machines.filter((machine) => machine !== "local").map((machine) => ({ label: machine, value: machine })),
  ]
  const update = (key: string, value: FieldValue) => setDraft((held) => ({ ...held, [key]: value }))
  const drawField = (field: SettingField, props: FieldProps<SettingField["kind"]>): ReactNode =>
    (FIELD_OF[field.kind].draw as (props: FieldProps<SettingField["kind"]>) => ReactNode)(props)
  return (
    <Intake
      title={`Configure ${title}`}
      submitLabel="Save"
      hint="save"
      submitIcon="check"
      busy={saving}
      {...(refusal === undefined ? {} : { refusal })}
      onSubmit={() => onSave(configuredValues(schema, draft))}
      {...(onCancel === undefined ? {} : { onCancel })}
      {...(onFix === undefined ? {} : { foot: <Press kind="quiet" size="sm" icon="sparkles" onClick={onFix}>Fix with an agent</Press> })}
    >
      <p className="m-0 font-mono text-fact text-muted">{file}</p>
      {Object.entries(schema).map(([key, field]) => (
        <Fragment key={key}>
          {drawField(field, { field, value: draft[key], update: (value) => update(key, value), choices })}
        </Fragment>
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
