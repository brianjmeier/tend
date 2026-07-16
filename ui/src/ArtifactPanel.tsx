import { X } from "lucide-react"

import type {
  TendArtifactComponent,
  TendArtifactDocument,
  TendArtifactJsonValue,
  TendArtifactSummary,
  TendArtifactView,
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
  document,
}: {
  readonly document: TendArtifactDocument
}) {
  const components = new Map(
    document.components.map((component) => [component.id, component]),
  )
  let renderedComponents = 0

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
      return (
        <div className="artifact-chart" role="img" aria-label={stringProperty(component, "label") ?? "Artifact chart"}>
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

    return componentFallback(component.type)
  }

  return (
    <div className="artifact-document" data-artifact-version={document.version}>
      {renderComponent(document.rootComponentId, new Set())}
    </div>
  )
}

export function ArtifactPanel({
  artifact,
  error,
  loading,
  onClose,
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
  readonly onSelect: (artifactId: string) => void
  readonly selectedArtifactId?: string
  readonly sessionId: string
  readonly sessionTitle: string
  readonly summaries: readonly TendArtifactSummary[]
}) {
  const titleId = `artifact-panel-title-${sessionId.replace(/[^A-Za-z0-9_-]/g, "-")}`
  return (
    <section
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
              <ArtifactRenderer document={artifact.document} />
            </article>
          )}
        </div>
      </div>
    </section>
  )
}
