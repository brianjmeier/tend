import type { ArtifactDocument, ArtifactJsonValue } from "./artifact"

// The daemon-side board compiler. It is the authority for the closed board
// vocabulary and the semantic-list → ArtifactDocument compilation; the pi
// profile keeps its own structurally-identical copy (it builds separately, in
// examples/profiles, against its own wire types) — this copy governs contexts.
//
// Layout is composition — nesting under row/stack/group is the only layout
// knob. No component, property, or enum names a workflow concept (anti-coupling
// rule, board-api.md §0); `type` is a closed enum here even though the daemon
// artifact store stays an open document store.

const MAX_BOARD_COMPONENTS = 512

// The fixed vocabulary a board author may use: the hand-voice types, layout
// composition, and the existing print components. No workflow-named component
// may ever join it.
export const boardComponentTypes: ReadonlySet<string> = new Set<string>([
  // hand-voice board vocabulary
  "note",
  "plan",
  "pin",
  "sketch",
  "ask",
  "session-ref",
  "context-ref",
  "group",
  // layout composition
  "stack",
  "row",
  // existing print components
  "heading",
  "prose",
  "markdown",
  "callout",
  "code",
  "table",
  "list",
  "metric",
  "chart",
  "diagram",
  "image",
  "divider",
  "text-input",
  "select",
  "checkbox",
  "button",
])

export interface BoardInputComponent {
  readonly type: string
  readonly properties?: Readonly<Record<string, ArtifactJsonValue>>
  readonly children?: readonly BoardInputComponent[]
}

/**
 * Compile a semantic component list into an ArtifactDocument: a root `stack`
 * wraps the top-level list and every component gets a stable id from its
 * position path (`c0`, `c0-1`, …), so the same list always compiles
 * identically. Throws on an unknown component type or an over-large tree; the
 * caller validates the result through the artifact document schema.
 *
 * `maximumComponents` bounds the authored components (the root stack is not
 * counted). Boards get the full budget; the presentation strip on a context
 * region passes a much smaller one — same vocabulary, same compiler, different
 * size, because a glance strip is not a board.
 */
export const compileBoardDocument = (
  components: readonly BoardInputComponent[],
  maximumComponents: number = MAX_BOARD_COMPONENTS,
): ArtifactDocument => {
  const compiled: ArtifactDocument["components"][number][] = []
  const walk = (node: BoardInputComponent, id: string): void => {
    if (typeof node !== "object" || node === null || Array.isArray(node)) {
      throw new Error("Invalid Tend board component.")
    }
    if (!boardComponentTypes.has(node.type)) {
      throw new Error(
        `Unsupported Tend board component type: ${String(node.type)}`,
      )
    }
    if (compiled.length >= maximumComponents) {
      throw new Error(
        `A Tend component list carries at most ${maximumComponents} components.`,
      )
    }
    const childIds: string[] = []
    const children = node.children
    if (children !== undefined) {
      if (!Array.isArray(children)) {
        throw new Error("Invalid Tend board children.")
      }
      children.forEach((child, index) => {
        const childId = `${id}-${index}`
        childIds.push(childId)
        walk(child, childId)
      })
    }
    compiled.push({
      id,
      type: node.type,
      ...(node.properties !== undefined &&
      Object.keys(node.properties).length > 0
        ? { properties: node.properties }
        : {}),
      ...(childIds.length > 0 ? { children: childIds } : {}),
    })
  }
  const rootChildIds: string[] = []
  components.forEach((node, index) => {
    const id = `c${index}`
    rootChildIds.push(id)
    walk(node, id)
  })
  return {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "stack", children: rootChildIds },
      ...compiled,
    ],
    data: {},
  }
}

/**
 * A board calls for attention when its compiled document holds an `ask`
 * component. Computed daemon-side, where the document lives.
 */
export const boardDocumentHasAsk = (document: ArtifactDocument): boolean =>
  document.components.some((component) => component.type === "ask")
