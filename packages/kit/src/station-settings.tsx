/**
 * A station's own settings, as the surface every station draws them (S3):
 * one field per declared key — text an input, a list one entry per line, a
 * machine a choice of local and the machines this Tend knows, a switch the
 * kit's `Switch` — the settings file as a fact line for hands and agents,
 * Save, and the agent one press away when a refusal stands. The desktop
 * surface gives settings room; the phone keeps its full-screen intake.
 * Presentational: the caller owns the verbs (`onSave`, `onFix`).
 *
 * `StationRefusal` is the same sentence a station's row, page or frame
 * raises, with the hands that can answer it: an agent, or the Machines
 * section where another machine holds the station.
 */

import { Fragment, useId, useState, type KeyboardEvent, type ReactNode } from "react"

import type { SettingField } from "../../tend/src/settings"
import { Banner } from "./overlays"
import { Intake, IntakeChoice, IntakeField, IntakeInput, IntakeText } from "./intake"
import { Kbd, Press } from "./primitives"
import { Switch } from "./view"
import { useScreen } from "./screen"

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
  switch: {
    draft: (field, value) => {
      if (typeof value === "boolean") return value
      return field.default === undefined ? false : field.default
    },
    read: (_field, value) => value === true,
    draw: ({ field, value, update }) => (
      <div className="mx-4 flex min-h-11 items-center border-b border-line py-2 [&>label]:w-full [&>label]:justify-between">
        <Switch label={field.title} labelClassName="text-[15px] leading-[1.4] text-ink" on={value === true} onFlip={update} />
      </div>
    ),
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

/** The answers the daemon validates: a list is its non-empty trimmed lines; a text and a machine are as typed; a switch is true or false. */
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

/** The Configure surface (S3) as any station draws it: one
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
  const labelPrefix = useId()
  const phone = useScreen().kind === "phone"
  const choices = [
    { label: "local", value: "local" },
    ...machines.filter((machine) => machine !== "local").map((machine) => ({ label: machine, value: machine })),
  ]
  const update = (key: string, value: FieldValue) => setDraft((held) => ({ ...held, [key]: value }))
  const drawField = (field: SettingField, props: FieldProps<SettingField["kind"]>): ReactNode =>
    (FIELD_OF[field.kind].draw as (props: FieldProps<SettingField["kind"]>) => ReactNode)(props)
  const submit = () => {
    if (saving !== true) onSave(configuredValues(schema, draft))
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      submit()
    } else if (event.key === "Escape" && onCancel !== undefined) {
      event.preventDefault()
      event.stopPropagation()
      onCancel()
    }
  }

  if (phone) return (
    <Intake
      title={`Configure ${title}`}
      submitLabel="Save"
      hint="save"
      submitIcon="check"
      busy={saving}
      {...(refusal === undefined ? {} : { refusal })}
      onSubmit={submit}
      {...(onCancel === undefined ? {} : { onCancel })}
      {...(onFix === undefined ? {} : { foot: <Press kind="quiet" size="sm" icon="sparkles" onClick={onFix}>Fix with an agent</Press> })}
    >
      <p className="m-0 break-all px-4 pt-3 font-mono text-fact text-muted">{file}</p>
      {Object.entries(schema).map(([key, field]) => (
        <Fragment key={key}>
          {drawField(field, { field, value: draft[key], update: (value) => update(key, value), choices })}
        </Fragment>
      ))}
    </Intake>
  )

  return (
    <div
      role="dialog"
      aria-label={`Configure ${title}`}
      className="@container mx-auto w-full max-w-[820px] overflow-hidden rounded-[18px] border border-line-strong bg-surface shadow-card"
      onKeyDown={onKeyDown}
    >
      <div className="border-b border-line bg-paper-deep px-6 py-5">
        <p className="m-0 text-eyebrow font-semibold uppercase tracking-[0.08em] text-muted">Station settings</p>
        <h2 className="m-0 mt-1 text-[22px] font-semibold leading-[1.25] text-ink">Configure {title}</h2>
        <div className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-meta text-muted">
          <span className="font-medium">Settings file</span>
          <code className="min-w-0 break-all font-mono text-fact text-muted">{file}</code>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-x-5 gap-y-5 px-6 py-6 @min-[700px]:grid-cols-2">
        {Object.entries(schema).map(([key, field]) => {
          const value = draft[key]
          const updateField = (next: FieldValue) => update(key, next)
          if (field.kind === "switch") return (
            <div key={key} className="min-w-0 rounded-[12px] border border-line bg-paper px-4 py-3 @min-[700px]:col-span-2 [&>label]:w-full [&>label]:justify-between">
              <Switch label={field.title} labelClassName="text-[14px] font-medium leading-[1.4] text-ink" on={value === true} onFlip={updateField} />
            </div>
          )
          return (
            <div key={key} className={field.kind === "list" ? "min-w-0 @min-[700px]:col-span-2" : "min-w-0"}>
              <div id={`${labelPrefix}-${key}`} className="mb-2 text-[13px] font-medium leading-[1.4] text-ink">{field.title}</div>
              {field.kind === "machine" ? (
                <IntakeChoice value={String(value)} options={choices} onChoose={updateField} size="comfortable" describedBy={`${labelPrefix}-${key}`} />
              ) : field.kind === "list" ? (
                <textarea
                  aria-label={field.title}
                  rows={4}
                  value={String(value)}
                  onChange={(event) => updateField(event.target.value)}
                  className="min-h-[104px] w-full resize-y rounded-[10px] border border-line-strong bg-card px-3 py-[10px] font-sans text-[14px] leading-[1.5] text-ink outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-wash"
                />
              ) : (
                <input
                  aria-label={field.title}
                  value={String(value)}
                  onChange={(event) => updateField(event.target.value)}
                  className="h-10 w-full rounded-[10px] border border-line-strong bg-card px-3 font-sans text-[14px] text-ink outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-wash"
                />
              )}
            </div>
          )
        })}
        {refusal === undefined ? null : <p role="alert" className="m-0 text-meta text-red @min-[700px]:col-span-2">{refusal}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line bg-paper-deep px-6 py-4">
        <span className="flex min-w-0 flex-1 items-center gap-1 text-meta text-muted"><Kbd>⌘↵</Kbd> save</span>
        {onFix === undefined ? null : <Press kind="quiet" size="comfortable" icon="sparkles" onClick={onFix}>Fix with an agent</Press>}
        {onCancel === undefined ? null : <Press kind="ghost" size="comfortable" onClick={onCancel}>Cancel</Press>}
        <Press kind="primary" size="comfortable" icon="check" busy={saving === true} disabled={saving === true} onClick={submit}>
          {saving === true ? "Save…" : "Save"}
        </Press>
      </div>
    </div>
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
