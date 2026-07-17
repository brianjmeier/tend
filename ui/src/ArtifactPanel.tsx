import { X } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import {
  TendMutationError,
  type TendArtifactComponent,
  type TendArtifactDocument,
  type TendArtifactJsonValue,
  type TendArtifactInteraction,
  type TendArtifactSummary,
  type TendArtifactView,
} from "./client"

const maximumRenderedComponents = 512

const scalarText = (value: TendArtifactJsonValue | undefined): string | undefined =>
  typeof value === "string" ||
  typeof value === "number" ||
  typeof value === "boolean"
    ? String(value)
    : undefined

const stringProperty = (
  component: TendArtifactComponent,
  key: string,
): string | undefined => {
  const value = component.properties?.[key]
  return typeof value === "string" ? value : undefined
}

const numberProperty = (
  component: TendArtifactComponent,
  key: string,
): number | undefined => {
  const value = component.properties?.[key]
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined
}

const componentFallback = (kind?: string) => (
  <div className="artifact-component-fallback" role="note">
    {kind === undefined
      ? "This component could not be rendered."
      : `Unsupported component: ${kind}`}
  </div>
)

export function ArtifactRenderer({
  artifactId,
  artifactRevision,
  document,
  onInteract,
}: {
  readonly artifactId?: string
  readonly artifactRevision?: number
  readonly document: TendArtifactDocument
  readonly onInteract?: (interaction: TendArtifactInteraction) => Promise<void>
}) {
  const components = new Map(
    document.components.map((component) => [component.id, component]),
  )
  let renderedComponents = 0
  const [localData, setLocalData] = useState<
    Readonly<Record<string, TendArtifactJsonValue>>
  >(() => ({ ...document.data }))
  const [pendingComponentId, setPendingComponentId] = useState<string>()
  const [interactionResult, setInteractionResult] = useState<
    { readonly kind: "sent" | "error"; readonly text: string } | undefined
  >()

  const bindingFor = (component: TendArtifactComponent): string | undefined => {
    const binding = stringProperty(component, "binding")
    return binding !== undefined &&
      binding.length > 0 &&
      binding.length <= 128 &&
      binding.trim() === binding &&
      binding !== "__proto__"
      ? binding
      : undefined
  }

  const controlValue = (
    component: TendArtifactComponent,
    binding: string,
  ): TendArtifactJsonValue | undefined => {
    const current = localData[binding]
    if (component.type === "text-input") {
      return typeof current === "string" ? current : ""
    }
    if (component.type === "checkbox") return current === true
    const options = component.properties?.options
    return component.type === "select" &&
      Array.isArray(options) &&
      options.length > 0 &&
      options.every((option) => typeof option === "string")
      ? typeof current === "string" && options.includes(current)
        ? current
        : options[0]
      : undefined
  }

  const updateLocalData = (
    binding: string,
    value: TendArtifactJsonValue,
  ) => {
    setInteractionResult(undefined)
    setLocalData((current) => ({ ...current, [binding]: value }))
  }

  const interactionData = (): Readonly<Record<string, TendArtifactJsonValue>> => {
    const data: Record<string, TendArtifactJsonValue> = {}
    for (const component of document.components) {
      if (!["text-input", "select", "checkbox"].includes(component.type)) {
        continue
      }
      const binding = bindingFor(component)
      if (binding !== undefined) {
        const value = controlValue(component, binding)
        if (value !== undefined) data[binding] = value
      }
    }
    return data
  }

  const renderChildren = (
    component: TendArtifactComponent,
    path: ReadonlySet<string>,
  ) => {
    if (component.children === undefined) return null
    const children: React.ReactNode[] = []
    for (const [index, childId] of component.children.entries()) {
      if (renderedComponents >= maximumRenderedComponents) {
        children.push(
          <div className="artifact-component-child" key={`budget-${index}`}>
            {componentFallback()}
          </div>,
        )
        break
      }
      children.push(
        <div className="artifact-component-child" key={`${childId}-${index}`}>
          {renderComponent(childId, path)}
        </div>,
      )
    }
    return children
  }

  const renderComponent = (
    componentId: string,
    path: ReadonlySet<string>,
  ): React.ReactNode => {
    if (renderedComponents >= maximumRenderedComponents) {
      return componentFallback()
    }
    renderedComponents += 1
    if (path.has(componentId) || path.size >= 32) {
      return componentFallback()
    }
    const component = components.get(componentId)
    if (component === undefined) return componentFallback()
    const nextPath = new Set(path).add(componentId)
    const children = renderChildren(component, nextPath)

    if (component.type === "stack" || component.type === "row") {
      return (
        <div className={`artifact-${component.type}`} data-component-id={component.id}>
          {children}
        </div>
      )
    }

    if (component.type === "heading") {
      const text = stringProperty(component, "text")
      const level = numberProperty(component, "level") ?? 2
      if (text === undefined || !Number.isInteger(level) || level < 1 || level > 4) {
        return componentFallback()
      }
      const Heading = `h${level}` as "h1" | "h2" | "h3" | "h4"
      return <Heading className="artifact-heading">{text}</Heading>
    }

    if (component.type === "prose" || component.type === "markdown") {
      const text = stringProperty(component, "text")
      return text === undefined ? componentFallback() : (
        <div className="artifact-prose">
          {text.split(/\n{2,}/).map((paragraph, index) => (
            <p key={index}>{paragraph}</p>
          ))}
          {children}
        </div>
      )
    }

    if (component.type === "callout") {
      const title = stringProperty(component, "title")
      const text = stringProperty(component, "text")
      const tone = stringProperty(component, "tone") ?? "neutral"
      if (
        (title === undefined && text === undefined) ||
        !["neutral", "positive", "warning", "critical"].includes(tone)
      ) {
        return componentFallback()
      }
      return (
        <aside className={`artifact-callout artifact-callout--${tone}`}>
          {title === undefined ? null : <strong>{title}</strong>}
          {text === undefined ? null : <p>{text}</p>}
          {children}
        </aside>
      )
    }

    if (component.type === "code") {
      const code = stringProperty(component, "code")
      if (code === undefined) return componentFallback()
      const language = stringProperty(component, "language")
      return (
        <figure className="artifact-code">
          {language === undefined ? null : <figcaption>{language}</figcaption>}
          <pre><code>{code}</code></pre>
        </figure>
      )
    }

    if (component.type === "table") {
      const rawColumns = component.properties?.columns
      const rawRows = component.properties?.rows
      if (
        !Array.isArray(rawColumns) ||
        rawColumns.length === 0 ||
        !rawColumns.every((column) => typeof column === "string") ||
        !Array.isArray(rawRows) ||
        !rawRows.every(
          (row) =>
            Array.isArray(row) &&
            row.length === rawColumns.length &&
            row.every((cell) => scalarText(cell) !== undefined),
        )
      ) {
        return componentFallback()
      }
      return (
        <div className="artifact-table-wrap">
          <table className="artifact-table">
            <thead>
              <tr>{rawColumns.map((column) => <th key={column}>{column}</th>)}</tr>
            </thead>
            <tbody>
              {rawRows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell: TendArtifactJsonValue, cellIndex: number) => (
                    <td key={cellIndex}>{scalarText(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    }

    if (component.type === "list") {
      const items = component.properties?.items
      if (!Array.isArray(items) || !items.every((item) => scalarText(item) !== undefined)) {
        return componentFallback()
      }
      return (
        <ul className="artifact-list">
          {items.map((item, index) => <li key={index}>{scalarText(item)}</li>)}
        </ul>
      )
    }

    if (component.type === "metric") {
      const label = stringProperty(component, "label")
      const value = scalarText(component.properties?.value)
      return label === undefined || value === undefined
        ? componentFallback()
        : <div className="artifact-metric"><span>{label}</span><strong>{value}</strong></div>
    }

    if (component.type === "chart") {
      const items = component.properties?.items
      if (
        !Array.isArray(items) ||
        items.length === 0 ||
        !items.every(
          (item) =>
            typeof item === "object" &&
            item !== null &&
            !Array.isArray(item) &&
            typeof item.label === "string" &&
            typeof item.value === "number" &&
            Number.isFinite(item.value),
        )
      ) return componentFallback()
      const maximum = Math.max(...items.map((item) => Number(item.value)), 1)
      // No role="img": the row label/value text must stay readable by screen
      // readers; the bars themselves are decorative.
      return (
        <div className="artifact-chart">
          {items.map((item) => (
            <div className="artifact-chart__row" key={String(item.label)}>
              <span>{String(item.label)}</span>
              <i style={{ width: `${Math.max(2, Number(item.value) / maximum * 100)}%` }} />
              <strong>{String(item.value)}</strong>
            </div>
          ))}
        </div>
      )
    }

    if (component.type === "diagram") {
      const nodes = component.properties?.nodes
      if (!Array.isArray(nodes) || !nodes.every((node) => typeof node === "string")) {
        return componentFallback()
      }
      return (
        <div className="artifact-diagram" aria-label={stringProperty(component, "label") ?? "Artifact diagram"}>
          {nodes.map((node, index) => (
            <div className="artifact-diagram__step" key={index}>
              {index === 0 ? null : <span aria-hidden="true">→</span>}
              <strong>{node}</strong>
            </div>
          ))}
        </div>
      )
    }

    if (component.type === "image") {
      const source = stringProperty(component, "source")
      const alt = stringProperty(component, "alt")
      return source !== undefined &&
        alt !== undefined &&
        /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(source)
        ? <img className="artifact-image" src={source} alt={alt} />
        : componentFallback()
    }

    if (component.type === "divider") {
      return <hr className="artifact-divider" />
    }

    if (component.type === "text-input") {
      const label = stringProperty(component, "label")
      const binding = bindingFor(component)
      if (label === undefined || binding === undefined) return componentFallback()
      const value = controlValue(component, binding)
      return (
        <label className="artifact-field">
          <span>{label}</span>
          <input
            type="text"
            maxLength={512}
            disabled={pendingComponentId !== undefined}
            value={typeof value === "string" ? value : ""}
            onInput={(event) => updateLocalData(binding, event.currentTarget.value)}
          />
        </label>
      )
    }

    if (component.type === "select") {
      const label = stringProperty(component, "label")
      const binding = bindingFor(component)
      const options = component.properties?.options
      if (
        label === undefined ||
        binding === undefined ||
        !Array.isArray(options) ||
        options.length === 0 ||
        !options.every((option) => typeof option === "string")
      ) return componentFallback()
      const value = controlValue(component, binding) as string
      return (
        <label className="artifact-field">
          <span>{label}</span>
          <select
            disabled={pendingComponentId !== undefined}
            value={value}
            onChange={(event) => updateLocalData(binding, event.currentTarget.value)}
          >
            {options.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </label>
      )
    }

    if (component.type === "checkbox") {
      const label = stringProperty(component, "label")
      const binding = bindingFor(component)
      if (label === undefined || binding === undefined) return componentFallback()
      return (
        <label className="artifact-checkbox">
          <input
            type="checkbox"
            disabled={pendingComponentId !== undefined}
            checked={localData[binding] === true}
            onChange={(event) => updateLocalData(binding, event.currentTarget.checked)}
          />
          <span>{label}</span>
        </label>
      )
    }

    if (component.type === "button") {
      const label = stringProperty(component, "label")
      const actionId = stringProperty(component, "actionId")
      if (
        label === undefined ||
        actionId === undefined ||
        actionId.length > 64 ||
        !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(actionId)
      ) return componentFallback()
      const enabled = artifactId !== undefined &&
        artifactRevision !== undefined &&
        onInteract !== undefined
      return (
        <button
          className="artifact-action"
          type="button"
          disabled={!enabled || pendingComponentId !== undefined}
          onClick={() => {
            if (!enabled) return
            setPendingComponentId(component.id)
            setInteractionResult(undefined)
            void onInteract({
              artifactId,
              artifactRevision,
              componentId: component.id,
              actionId,
              data: interactionData(),
            }).then(
              () => setInteractionResult({ kind: "sent", text: "Sent." }),
              (error) => setInteractionResult({
                kind: "error",
                text: error instanceof TendMutationError
                  ? error.message
                  : "Tend could not send this action. Try again.",
              }),
            ).finally(() => setPendingComponentId(undefined))
          }}
        >
          {pendingComponentId === component.id ? "Sending…" : label}
        </button>
      )
    }

    return componentFallback(component.type)
  }

  return (
    <div className="artifact-document" data-artifact-version={document.version}>
      {renderComponent(document.rootComponentId, new Set())}
      {interactionResult === undefined ? null : (
        <p
          className={`artifact-interaction-result artifact-interaction-result--${interactionResult.kind}`}
          role={interactionResult.kind === "error" ? "alert" : "status"}
        >
          {interactionResult.text}
        </p>
      )}
    </div>
  )
}

export function ArtifactPanel({
  artifact,
  error,
  loading,
  onClose,
  onInteract,
  onSelect,
  selectedArtifactId,
  sessionId,
  sessionTitle,
  summaries,
}: {
  readonly artifact?: TendArtifactView
  readonly error?: string
  readonly loading: boolean
  readonly onClose: () => void
  readonly onInteract: (interaction: TendArtifactInteraction) => Promise<void>
  readonly onSelect: (artifactId: string) => void
  readonly selectedArtifactId?: string
  readonly sessionId: string
  readonly sessionTitle: string
  readonly summaries: readonly TendArtifactSummary[]
}) {
  const titleId = `artifact-panel-title-${sessionId.replace(/[^A-Za-z0-9_-]/g, "-")}`
  const panelRef = useRef<HTMLElement>(null)
  useEffect(() => {
    panelRef.current?.focus()
  }, [])
  return (
    <section
      ref={panelRef}
      tabIndex={-1}
      className="artifact-panel"
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
    >
      <header className="artifact-panel__header">
        <div>
          <span>Session artifacts</span>
          <h2 id={titleId}>Artifacts for {sessionTitle}</h2>
          {sessionTitle === sessionId ? null : <small>{sessionId}</small>}
        </div>
        <button
          className="quiet-icon-button"
          type="button"
          aria-label={`Close artifacts for ${sessionTitle}`}
          title="Close artifacts"
          onClick={onClose}
        >
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <div className="artifact-panel__layout">
        <nav className="artifact-chooser" aria-label={`Choose an artifact from ${sessionTitle}`}>
          {summaries.map((summary) => (
            <button
              key={summary.artifactId}
              className={summary.artifactId === selectedArtifactId ? "artifact-choice artifact-choice--selected" : "artifact-choice"}
              type="button"
              aria-label={`Open ${summary.title}`}
              aria-current={summary.artifactId === selectedArtifactId ? "page" : undefined}
              onClick={() => onSelect(summary.artifactId)}
            >
              <strong>{summary.title}</strong>
              <span>revision {summary.revision}{summary.lifecycle === "archived" ? " · archived" : ""}</span>
            </button>
          ))}
        </nav>
        <div className="artifact-panel__surface">
          {loading ? (
            <p className="artifact-panel__state" role="status">Opening artifact…</p>
          ) : error !== undefined ? (
            <p className="artifact-panel__state artifact-panel__state--error" role="alert">{error}</p>
          ) : artifact === undefined ? (
            <p className="artifact-panel__state">Choose an artifact to open.</p>
          ) : (
            <article aria-label={artifact.title}>
              <header className="artifact-surface__header">
                <h3>{artifact.title}</h3>
                <span>revision {artifact.revision}</span>
              </header>
              <ArtifactRenderer
                key={`${artifact.artifactId}:${artifact.revision}`}
                artifactId={artifact.artifactId}
                artifactRevision={artifact.revision}
                document={artifact.document}
                onInteract={onInteract}
              />
            </article>
          )}
        </div>
      </div>
    </section>
  )
}
