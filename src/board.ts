import { maximumArtifactComponents } from "./artifact"
import type { ArtifactDocument, ArtifactJsonValue } from "./artifact"

// The daemon-side board compiler. It is the authority for the closed board
// vocabulary and the semantic-list → ArtifactDocument compilation; the pi
// profile duplicates only the canvas element grammar (examples/profiles, its
// own wire types), which board-parity.test.ts ratchets against this copy.
//
// The vocabulary is deliberately small: anything a perceiver reads is drawn on
// a `canvas`, and only the controls code consumes — the inputs, the button,
// and the two containers that hold them — stay typed. What a mark means is
// decided by whoever looks at it, never by a type (board-api.md, 2026-07-29),
// so the semantic components the board used to carry are gone.
//
// Layout is composition — nesting under row/stack is the only layout knob. No
// component, property, or enum names a workflow concept (anti-coupling rule,
// board-api.md §0); `type` is a closed enum here even though the daemon
// artifact store stays an open document store.
//
// The compiler validates a component's *properties*, not just its type: a board
// that would render as a dashed "could not be rendered" box is rejected here,
// where the author still has a chance to fix it, with a message that names the
// component, the problem, and the fix.

/**
 * What an author may write, which is the decoder's budget minus this
 * compiler's own structural overhead: the root `stack` it wraps every list in.
 * Derived rather than restated, because restating it is what let the compiler
 * advertise 512, accept 512, emit 513, and have the decoder refuse the result —
 * the author was told a number one larger than the one they got, and heard
 * about it as `context board is invalid` with no reason attached.
 */
export const maximumAuthoredBoardComponents = maximumArtifactComponents - 1
const MAX_REPORTED_PROBLEMS = 12

// The types that render their children. Everything else is a leaf: the renderer
// ignores children there, so accepting them would silently drop authored work.
const boardContainerTypes: ReadonlySet<string> = new Set<string>([
  "stack",
  "row",
])

const isString = (value: ArtifactJsonValue): boolean =>
  typeof value === "string"

const isStringList = (value: ArtifactJsonValue): boolean =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string")

const isRecord = (
  value: ArtifactJsonValue,
): value is { readonly [key: string]: ArtifactJsonValue } =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isActionIdentity = (value: ArtifactJsonValue): boolean =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 64 &&
  /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)

// Mirrors the renderer's `bindingFor`: a binding names a key in the surface's
// shared data, so it must be a plain, trimmed, non-poisoning string.
const isBinding = (value: ArtifactJsonValue): boolean =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 128 &&
  value.trim() === value &&
  value !== "__proto__"

// ————— canvas elements —————
// A canvas is the one surface where the *user* draws back, so its element
// grammar is shared with the daemon's marks rail: the same validator admits an
// agent-authored element at compile time and a user-drawn element at merge
// time. Geometry only — no element kind or property names what a mark means.

/** Elements one canvas may hold, agent- and user-authored together. */
export const maximumCanvasElements = 256
const maximumCanvasStrokePoints = 512
const maximumCanvasTextLength = 300
const canvasCoordinateLimit = 4000

const isCanvasCoordinate = (value: ArtifactJsonValue): boolean =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 0 &&
  value <= canvasCoordinateLimit

const isCanvasSpan = (value: ArtifactJsonValue): boolean =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 1 &&
  value <= canvasCoordinateLimit

const isCanvasColor = (value: ArtifactJsonValue): boolean =>
  typeof value === "string" &&
  /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(value)

const isCanvasAuthor = (value: ArtifactJsonValue): boolean =>
  value === "user" || value === "agent"

const isCanvasPoints = (value: ArtifactJsonValue): boolean =>
  Array.isArray(value) &&
  value.length >= 2 &&
  value.length <= maximumCanvasStrokePoints &&
  value.every(
    (point) =>
      Array.isArray(point) &&
      point.length === 2 &&
      isCanvasCoordinate(point[0]!) &&
      isCanvasCoordinate(point[1]!),
  )

const canvasElementKeys: Readonly<Record<string, ReadonlySet<string>>> = {
  stroke: new Set(["kind", "points", "width", "color", "author"]),
  // `mono` is the machine voice on the board — a pinned receipt prints, a
  // note is handwritten. A typeface is an attribute like `color`, not a
  // semantic type; the two-voices rule survives the vocabulary it outlived.
  text: new Set(["kind", "x", "y", "text", "size", "color", "author", "mono"]),
  rect: new Set(["kind", "x", "y", "w", "h", "color", "author"]),
  ellipse: new Set(["kind", "x", "y", "w", "h", "color", "author"]),
  arrow: new Set(["kind", "x1", "y1", "x2", "y2", "color", "author"]),
}

/**
 * One drawing element, exactly as the renderer draws it and the marks rail
 * merges it: a closed key set per kind, integer geometry within the canvas
 * coordinate space, bounded text, and optional color/author. Shared between
 * the compile-time `elements` rule and the daemon's user-marks merge so the
 * two rails cannot drift.
 */
export const isCanvasElement = (candidate: unknown): boolean => {
  const value = candidate as ArtifactJsonValue
  if (!isRecord(value) || typeof value.kind !== "string") return false
  const allowed = canvasElementKeys[value.kind]
  if (allowed === undefined) return false
  if (!Object.keys(value).every((key) => allowed.has(key))) return false
  if (value.color !== undefined && !isCanvasColor(value.color)) return false
  if (value.author !== undefined && !isCanvasAuthor(value.author)) return false
  switch (value.kind) {
    case "stroke":
      return (
        isCanvasPoints(value.points ?? null) &&
        (value.width === undefined ||
          (typeof value.width === "number" &&
            Number.isInteger(value.width) &&
            value.width >= 1 &&
            value.width <= 24))
      )
    case "text":
      return (
        isCanvasCoordinate(value.x ?? null) &&
        isCanvasCoordinate(value.y ?? null) &&
        typeof value.text === "string" &&
        value.text.length > 0 &&
        value.text.length <= maximumCanvasTextLength &&
        !/[\u0000-\u001f\u007f]/.test(value.text) &&
        (value.mono === undefined || typeof value.mono === "boolean") &&
        (value.size === undefined ||
          (typeof value.size === "number" &&
            Number.isInteger(value.size) &&
            value.size >= 10 &&
            value.size <= 72))
      )
    case "rect":
    case "ellipse":
      return (
        isCanvasCoordinate(value.x ?? null) &&
        isCanvasCoordinate(value.y ?? null) &&
        isCanvasSpan(value.w ?? null) &&
        isCanvasSpan(value.h ?? null)
      )
    default:
      return (
        isCanvasCoordinate(value.x1 ?? null) &&
        isCanvasCoordinate(value.y1 ?? null) &&
        isCanvasCoordinate(value.x2 ?? null) &&
        isCanvasCoordinate(value.y2 ?? null)
      )
  }
}

export const isCanvasElementList = (value: ArtifactJsonValue): boolean =>
  Array.isArray(value) &&
  value.length <= maximumCanvasElements &&
  value.every((element) => isCanvasElement(element))

const isCanvasExtent = (value: ArtifactJsonValue): boolean =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 100 &&
  value <= canvasCoordinateLimit

interface PropertyRule {
  readonly required: boolean
  readonly describe: string
  readonly ok: (value: ArtifactJsonValue) => boolean
}

const rule = (
  required: boolean,
  describe: string,
  ok: (value: ArtifactJsonValue) => boolean,
): PropertyRule => ({ required, describe, ok })

const text = (required: boolean): PropertyRule =>
  rule(required, "a string", isString)

interface ComponentRule {
  readonly properties: Readonly<Record<string, PropertyRule>>
  // Near-miss property names an author is likely to reach for, mapped to what
  // the renderer actually reads. This is how `prompt` → `question` and
  // `bind` → `binding` become a correctable error instead of a blank box.
  readonly aliases?: Readonly<Record<string, string>>
  readonly also?: (
    properties: Readonly<Record<string, ArtifactJsonValue>>,
  ) => string | undefined
}

const bindingRules = {
  label: text(true),
  binding: rule(true, "a plain data key", isBinding),
}

const bindingAliases = {
  bind: "binding",
  key: "binding",
  field: "binding",
  name: "binding",
  id: "binding",
  title: "label",
  text: "label",
}

const boardComponentRules: Readonly<Record<string, ComponentRule>> = {
  // ————— the drawn surface —————
  // The shared drawing surface: agent and user mark the same space with the
  // same element grammar, and what a mark means is decided by whoever looks at
  // it, never by the vocabulary. `actionId` is the hand-back rail — with it,
  // the user's marks merge into this document as `author: "user"` elements and
  // the action fires; without it the canvas is a still drawing.
  canvas: {
    properties: {
      elements: rule(
        true,
        `at most ${maximumCanvasElements} elements of {kind: stroke|text|rect|ellipse|arrow, integer geometry, color?, author?: user|agent}`,
        isCanvasElementList,
      ),
      actionId: rule(
        false,
        "an action id the author handles ([A-Za-z0-9][A-Za-z0-9._-]*)",
        isActionIdentity,
      ),
      label: text(false),
      width: rule(false, "an integer from 100 through 4000", isCanvasExtent),
      height: rule(false, "an integer from 100 through 4000", isCanvasExtent),
    },
    aliases: {
      marks: "elements",
      strokes: "elements",
      drawing: "elements",
      shapes: "elements",
      action: "actionId",
      title: "label",
    },
  },
  // ————— layout composition —————
  stack: { properties: {} },
  row: { properties: {} },
  // ————— the typed controls —————
  // What a perceiver reads is drawn; what code reads back stays typed. These
  // are the only components that survive the drawing, because a bound answer
  // and a named action are data an author's handler consumes, not marks.
  "text-input": { properties: bindingRules, aliases: bindingAliases },
  // A `select` starts unselected wherever it is mounted — a board, a context's
  // region strip, the intake at a door. An answer nobody gave is not an answer,
  // so an author who wants one already in the box names it with `value`.
  select: {
    properties: {
      ...bindingRules,
      // An option with no name would wear the same empty value as the
      // unselected state the renderer shows, so choosing "no answer yet" would
      // submit the author's option and nothing downstream could tell them
      // apart. An empty label names nothing anyway.
      options: rule(true, "a non-empty list of non-empty strings", (value) =>
        Array.isArray(value) &&
        value.length > 0 &&
        isStringList(value) &&
        value.every((option) => option !== ""),
      ),
      value: rule(false, "a string", isString),
    },
    aliases: {
      ...bindingAliases,
      choices: "options",
      values: "options",
      default: "value",
      selected: "value",
      preselect: "value",
    },
    also: (properties) => {
      const preselected = properties.value
      const options = properties.options
      return typeof preselected === "string" &&
        Array.isArray(options) &&
        !options.includes(preselected)
        ? "`value` preselects an option, so it must be one of `options`"
        : undefined
    },
  },
  checkbox: { properties: bindingRules, aliases: bindingAliases },
  button: {
    properties: {
      label: text(true),
      actionId: rule(
        true,
        "an action id the author handles ([A-Za-z0-9][A-Za-z0-9._-]*)",
        isActionIdentity,
      ),
    },
    aliases: {
      action: "actionId",
      id: "actionId",
      onClick: "actionId",
      command: "actionId",
      text: "label",
      title: "label",
    },
  },
}

/**
 * The fixed vocabulary a board author may use: the drawn surface, layout
 * composition, and the typed controls. No workflow-named component may ever
 * join it, and nothing that only says something to a perceiver may rejoin it —
 * that is what the canvas is for.
 */
export const boardComponentTypes: ReadonlySet<string> = new Set<string>(
  Object.keys(boardComponentRules),
)

// `weight` is a row-child knob, so any component may carry it (board-api.md §1:
// author-driven structured knobs are fine, renderer templates are not).
const universalProperties: Readonly<Record<string, PropertyRule>> = {
  weight: rule(
    false,
    "a positive number (a row child's proportional width)",
    (value) => typeof value === "number" && Number.isFinite(value) && value > 0,
  ),
}

const editDistance = (a: string, b: string): number => {
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let row = 1; row <= a.length; row += 1) {
    let diagonal = previous[0]!
    previous[0] = row
    for (let column = 1; column <= b.length; column += 1) {
      const candidate = Math.min(
        previous[column]! + 1,
        previous[column - 1]! + 1,
        diagonal + (a[row - 1] === b[column - 1] ? 0 : 1),
      )
      diagonal = previous[column]!
      previous[column] = candidate
    }
  }
  return previous[b.length]!
}

// What the author probably meant by an unknown property: an explicit near-miss
// alias first, then a spelling neighbour.
const suggestProperty = (
  componentRule: ComponentRule,
  key: string,
): string | undefined => {
  const known = Object.keys(componentRule.properties)
  const alias = componentRule.aliases?.[key]
  if (alias !== undefined && known.includes(alias)) return alias
  const lowered = key.toLowerCase()
  return known.find(
    (candidate) =>
      candidate.toLowerCase() === lowered ||
      (key.length >= 4 && editDistance(candidate.toLowerCase(), lowered) <= 2),
  )
}

/**
 * A board the author can still fix: every problem found in one pass, each
 * naming the component, what is wrong, and what to write instead.
 */
export class BoardValidationError extends Error {
  readonly problems: readonly string[]
  constructor(problems: readonly string[]) {
    const shown = problems.slice(0, MAX_REPORTED_PROBLEMS)
    const remaining = problems.length - shown.length
    super(
      [
        "Tend board rejected — nothing was written. Fix these and call again:",
        ...shown.map((problem) => `- ${problem}`),
        ...(remaining > 0 ? [`- (and ${remaining} more)`] : []),
      ].join("\n"),
    )
    this.name = "BoardValidationError"
    this.problems = problems
  }
}

const knownPropertyList = (componentRule: ComponentRule): string => {
  const names = Object.keys(componentRule.properties)
  return names.length === 0
    ? "no properties"
    : names.map((name) => `\`${name}\``).join(", ")
}

const validateComponentProperties = (
  type: string,
  properties: Readonly<Record<string, ArtifactJsonValue>>,
  where: string,
  problems: string[],
): void => {
  const componentRule = boardComponentRules[type]!
  const allowed = { ...universalProperties, ...componentRule.properties }
  // Unknown keys first: a near-miss of a *missing required* property is
  // reported as that missing property, so the author gets one fix, not two.
  const suggestions = new Map<string, string>()
  const unknownKeys: string[] = []
  for (const key of Object.keys(properties)) {
    if (key in allowed) continue
    unknownKeys.push(key)
    const suggestion = suggestProperty(componentRule, key)
    if (suggestion !== undefined && !suggestions.has(suggestion)) {
      suggestions.set(suggestion, key)
    }
  }
  const folded = new Set<string>()
  for (const [name, propertyRule] of Object.entries(allowed)) {
    const value = properties[name]
    if (value === undefined) {
      if (!propertyRule.required) continue
      const nearMiss = suggestions.get(name)
      if (nearMiss === undefined) {
        problems.push(
          `${where}: missing required property \`${name}\` (${propertyRule.describe}).`,
        )
      } else {
        folded.add(nearMiss)
        problems.push(
          `${where}: missing required property \`${name}\` (did you mean \`${name}\`? got \`${nearMiss}\`).`,
        )
      }
      continue
    }
    if (!propertyRule.ok(value)) {
      problems.push(
        `${where}: property \`${name}\` must be ${propertyRule.describe}.`,
      )
    }
  }
  for (const key of unknownKeys) {
    if (folded.has(key)) continue
    const suggestion = suggestProperty(componentRule, key)
    problems.push(
      suggestion === undefined
        ? `${where}: unknown property \`${key}\` — \`${type}\` takes ${knownPropertyList(componentRule)}.`
        : `${where}: unknown property \`${key}\` (did you mean \`${suggestion}\`?).`,
    )
  }
  const also = componentRule.also?.(properties)
  if (also !== undefined) problems.push(`${where}: ${also}.`)
}

export interface BoardInputComponent {
  readonly type: string
  readonly properties?: Readonly<Record<string, ArtifactJsonValue>>
  readonly children?: readonly BoardInputComponent[]
}

/**
 * Compile a semantic component list into an ArtifactDocument: a root `stack`
 * wraps the top-level list and every component gets a stable id from its
 * position path (`c0`, `c0-1`, …), so the same list always compiles
 * identically. Throws a `BoardValidationError` naming every unknown type,
 * missing/unknown/ill-typed property, and misplaced child, or an `Error` on an
 * over-large tree; the caller validates the result through the artifact
 * document schema.
 *
 * `maximumComponents` bounds the authored components (the root stack is not
 * counted, which is why the default is one under what the decoder accepts —
 * the decoder does count it). Boards get the full budget; the presentation
 * strip on a context region passes a much smaller one — same vocabulary, same
 * compiler, different size, because a glance strip is not a board.
 */
export const compileBoardDocument = (
  components: readonly BoardInputComponent[],
  maximumComponents: number = maximumAuthoredBoardComponents,
): ArtifactDocument => {
  const compiled: ArtifactDocument["components"][number][] = []
  const problems: string[] = []
  const walk = (node: BoardInputComponent, id: string, path: string): void => {
    if (typeof node !== "object" || node === null || Array.isArray(node)) {
      problems.push(`${path}: not a component — write { type, properties?, children? }.`)
      return
    }
    if (compiled.length >= maximumComponents) {
      throw new Error(
        `A Tend component list carries at most ${maximumComponents} components.`,
      )
    }
    const where = `${String(node.type)} at ${path}`
    const known = boardComponentTypes.has(node.type)
    if (!known) {
      problems.push(
        `${path}: unknown component type \`${String(node.type)}\` — Tend board types are ${[...boardComponentTypes].join(", ")}.`,
      )
    } else {
      const properties = node.properties
      if (properties !== undefined && !isRecord(properties as ArtifactJsonValue)) {
        problems.push(`${where}: \`properties\` must be an object.`)
      } else {
        validateComponentProperties(
          node.type,
          properties ?? {},
          where,
          problems,
        )
      }
    }
    const childIds: string[] = []
    const children = node.children
    if (children !== undefined) {
      if (!Array.isArray(children)) {
        problems.push(`${where}: \`children\` must be a list of components.`)
      } else {
        if (children.length > 0 && known && !boardContainerTypes.has(node.type)) {
          problems.push(
            `${where}: \`${node.type}\` takes no children — only ${[...boardContainerTypes].join(", ")} nest children.`,
          )
        }
        children.forEach((child, index) => {
          const childId = `${id}-${index}`
          childIds.push(childId)
          walk(child, childId, `${path}.children[${index}]`)
        })
      }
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
    walk(node, id, `components[${index}]`)
  })
  if (problems.length > 0) throw new BoardValidationError(problems)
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

/** User marks one hand-back may carry; erasures are unbounded below the element cap. */
export const maximumCanvasMarksPerHandBack = 128

export type CanvasMarksMergeResult =
  | {
      readonly ok: true
      readonly document: ArtifactDocument
      readonly added: number
      readonly removed: number
    }
  | { readonly ok: false; readonly problem: string }

/**
 * The user's side of the canvas, as a pure document transform: their new
 * elements are stamped `author: "user"` regardless of what the client claimed,
 * their erasures are indexes into the element list *at the revision they were
 * looking at* (the caller gates on that revision, so a stale index can never
 * land on the wrong element), and the result stays inside the same element
 * grammar and budget the compiler enforces. Erasing an agent's element is
 * allowed on purpose — an erasure is something the user said, and the author
 * reads it from the merged document.
 */
export const mergeCanvasMarks = (input: {
  readonly document: ArtifactDocument
  readonly componentId: string
  readonly actionId: string
  readonly add: readonly unknown[]
  readonly removeIndexes: readonly number[]
}): CanvasMarksMergeResult => {
  const component = input.document.components.find(
    (candidate) => candidate.id === input.componentId,
  )
  if (component === undefined || component.type !== "canvas") {
    return { ok: false, problem: "the component is not a canvas" }
  }
  const properties = component.properties ?? {}
  if (properties.actionId !== input.actionId) {
    return { ok: false, problem: "the canvas does not declare this action" }
  }
  const elements = Array.isArray(properties.elements)
    ? properties.elements
    : []
  if (input.add.length > maximumCanvasMarksPerHandBack) {
    return {
      ok: false,
      problem: `one hand-back carries at most ${maximumCanvasMarksPerHandBack} new elements`,
    }
  }
  if (!input.add.every((element) => isCanvasElement(element))) {
    return { ok: false, problem: "a new element is not valid canvas grammar" }
  }
  const removeSet = new Set<number>()
  for (const index of input.removeIndexes) {
    if (
      typeof index !== "number" ||
      !Number.isInteger(index) ||
      index < 0 ||
      index >= elements.length
    ) {
      return { ok: false, problem: "an erased index is not on the canvas" }
    }
    removeSet.add(index)
  }
  const merged = [
    ...elements.filter((_, index) => !removeSet.has(index)),
    ...input.add.map((element) => ({
      ...(element as Readonly<Record<string, ArtifactJsonValue>>),
      author: "user" as const,
    })),
  ]
  if (merged.length > maximumCanvasElements) {
    return {
      ok: false,
      problem: `a canvas holds at most ${maximumCanvasElements} elements`,
    }
  }
  return {
    ok: true,
    added: input.add.length,
    removed: removeSet.size,
    document: {
      ...input.document,
      components: input.document.components.map((candidate) =>
        candidate.id === input.componentId
          ? {
              ...candidate,
              properties: { ...properties, elements: merged },
            }
          : candidate,
      ),
    },
  }
}
