import { bindsSource, coreSourceOf, declaredComponentOf, filledInput, givenIn, givenTo, inReadingOrder, readingOf, rowPressesIn, shapeOfComponent, shownRegions, troublesOf, type Catalogue, type Params, type Reading, type Region, inputFieldsOf, pressDrawnRefusal, pressesOf, progressRefusal, undrawnRefusal, type Answer, type FieldTakes, type GardenBoard, type InputField, type Json, type Maker, type Press, type PressEnded, type RegionId, type TendyId, type ToolkitId, type View } from "../../protocol/src/index"
import { refused } from "./answers"
import { CallName, toolkitOf } from "./ids"
import { canonical, type Caller, type MadeBy } from "./ports"
import { InputShapeRefused, isRequiredNode, validateToolInput, type SchemaNode, type ToolInputSchema } from "./tool-schema"

export type Sent = { readonly region: RegionId; readonly at: number; readonly label: string; readonly tool: string; readonly input: Json }

export type PressHeld = { readonly kind: "held"; readonly press: Press; readonly input: Json; readonly drawnBy: Maker } | { readonly kind: "refused"; readonly answer: Answer }

export type InputOf = (tool: string) => ToolInputSchema | null

export type Placed = { readonly press: Press; readonly drawnBy: Maker }

export type Shown = readonly Placed[] | null

export type Drawing = { readonly view: View; readonly drawnBy: Maker } | null

export type Listing = { readonly board: GardenBoard; readonly catalogue: Catalogue; readonly readings: readonly Reading[] }

export const drawnPresses = (drawing: Drawing): Shown => (drawing === null ? null : pressesOf(drawing.view).map((press) => ({ press, drawnBy: drawing.drawnBy })))

const publisherOf = (source: string): Maker | null => {
  const named = CallName.parse(source)
  return named.kind === "id" ? { kind: "toolkit", toolkit: toolkitOf(named.id) } : null
}

const listedIn = (region: Region, given: Params, listing: Listing): readonly Placed[] => {
  if (!bindsSource(region) || shapeOfComponent(region.component) !== "list") return []
  const drawnBy = publisherOf(region.source.name)
  const presses = rowPressesIn(readingOf(listing.readings, { name: region.source.name, params: givenTo(region.source.params, given) }))
  return drawnBy === null || presses === null ? [] : presses.map((press) => ({ press, drawnBy }))
}

const shownWithin = (region: Region, given: Params, listing: Listing, through: readonly string[]): readonly Placed[] => {
  if (bindsSource(region)) return coreSourceOf(region.source.name) === null ? listedIn(region, given, listing) : []
  const component = declaredComponentOf(listing.catalogue, region.component)
  if (component === null || through.includes(region.component)) return []
  const passed = givenTo(givenIn(region), given)
  return inReadingOrder(component.regions).flatMap((inner) => shownWithin(inner, passed, listing, [...through, region.component]))
}

export const regionPresses = (listing: Listing, region: RegionId, drawing: Drawing): Shown => {
  const found = shownRegions(listing.board).find((one) => one.id === region)
  if (found === undefined || troublesOf(listing.board, listing.catalogue).some((one) => one.region === region)) return null
  if (bindsSource(found) && coreSourceOf(found.source.name) !== null) return drawnPresses(drawing)
  return shownWithin(found, {}, listing, [])
}

const AGAIN = "it was drawn again since, so press it again from the board"

const sameInput = (one: Json, other: Json): boolean => JSON.stringify(canonical(one)) === JSON.stringify(canonical(other))

const refusing = (why: string): PressHeld => ({ kind: "refused", answer: refused("invalid", why) })

type Filled = { readonly kind: "filled" } | { readonly kind: "refused"; readonly why: string }

const fitted = (schema: ToolInputSchema, input: Json): Filled => {
  try {
    validateToolInput(schema, input)
    return { kind: "filled" }
  } catch (error) {
    if (error instanceof InputShapeRefused) return { kind: "refused", why: error.message }
    throw error
  }
}

const NOT_DRAWN = "the input is not the one drawn"

const filledIn = (press: Press, schema: ToolInputSchema, sent: Json): Filled => {
  const fixed = inputFieldsOf(press.input) ?? {}
  const given = inputFieldsOf(sent)
  const sentOthers: Filled = { kind: "refused", why: `"${press.label}" calls ${press.tool} with the fields it was drawn with, and this press sent others: ${NOT_DRAWN}` }
  if (given === null) return sentOthers
  const unopened = Object.keys(given).find((field) => !Object.hasOwn(fixed, field) && !press.open.includes(field))
  if (unopened !== undefined) return { kind: "refused", why: `"${press.label}" sent "${unopened}", which was not left open: only ${press.open.map((field) => `"${field}"`).join(", ")} may be filled in` }
  if (!sameInput(filledInput(press, given), sent)) return sentOthers
  const fit = fitted(schema, sent)
  return fit.kind === "filled" ? fit : { kind: "refused", why: `what was filled in for "${press.label}" does not fit ${press.tool}: ${fit.why}` }
}

const inputHeld = (press: Press, schema: ToolInputSchema, sent: Json): Filled => {
  if (press.open.length > 0) return filledIn(press, schema, sent)
  if (sameInput(press.input, sent)) return { kind: "filled" }
  return { kind: "refused", why: `"${press.label}" calls ${press.tool} with the input it was drawn with, and this press sent another: ${NOT_DRAWN}` }
}

export const heldPress = (name: string, shown: Shown, sent: Sent, inputOf: InputOf): PressHeld => {
  if (shown === null) return refusing(`${name}'s board shows nothing drawn in ${sent.region} now, so it holds no press to make`)
  const placed = shown[sent.at]
  const held = shown
  if (placed === undefined) return refusing(`${sent.region} on ${name}'s board holds ${held.length === 1 ? "1 press" : `${held.length} presses`} now, and none at ${sent.at}: ${AGAIN}`)
  const press = placed.press
  if (press.label !== sent.label) return refusing(`${sent.region} on ${name}'s board shows "${press.label}" at ${sent.at} now, not "${sent.label}": ${AGAIN}`)
  if (press.tool !== sent.tool) return refusing(`"${press.label}" in ${sent.region} on ${name}'s board calls ${press.tool} now, not ${sent.tool}: ${AGAIN}`)
  const schema = inputOf(press.tool)
  if (schema === null) return { kind: "refused", answer: refused({ kind: "unknown", closest: [] }, notLoadedWords(press.label, press.tool)) }
  const drawnWrong = pressDrawnRefusal(press, Object.keys(schema))
  if (drawnWrong !== null) return refusing(`${drawnWrong}, so it cannot be pressed: ask its drawer to draw it again`)
  const input = inputHeld(press, schema, sent.input)
  if (input.kind === "refused") return refusing(input.why)
  return { kind: "held", press, input: sent.input, drawnBy: placed.drawnBy }
}

export const DRAWN_BY_ITS_TENDY = "a board is filled by its Tendy, in its own hand, drawn on by a toolkit's own code for its garden, and on a press, by the toolkit whose tool the press ran: the person and a supervisor fill none, and only a Tendy puts up a page"

export const DRAWN_IN_ITS_OWN_NAME = "a drawing names a Tendy as its maker only for that Tendy's own call or listener, never for the call of a Tendy it handed a part to: a handed part draws with tend.draw or tend.page, as its toolkit: nothing was drawn"

export type Drawer = { readonly board: TendyId; readonly made: Maker }

const ranBy = (tool: string): ToolkitId | null => {
  const call = CallName.parse(tool)
  return call.kind === "id" ? toolkitOf(call.id) : null
}

export const inItsOwnNameRefusal = (caller: Caller, madeBy: MadeBy): string | null => {
  if (caller.kind !== "tendy") return DRAWN_BY_ITS_TENDY
  return madeBy.kind === "handed" ? DRAWN_IN_ITS_OWN_NAME : null
}

export const drawerOf = (caller: Caller, madeBy: MadeBy, toolkit: ToolkitId | null): Drawer | null => {
  if (caller.kind === "tendy") return { board: caller.who.tendy, made: toolkit === null ? { kind: "tendy", tendy: caller.who.tendy } : { kind: "toolkit", toolkit } }
  if (toolkit === null) return null
  const pressed = caller.kind === "person" && madeBy.kind === "pressed" && ranBy(madeBy.pressed.tool) === toolkit
  return caller.kind === "toolkit" || pressed ? { board: caller.garden, made: { kind: "toolkit", toolkit } } : null
}

const FILLED_BY_TENDY = ["garden.canvas", "garden.drawing"]

export const fillable = (board: GardenBoard): readonly RegionId[] => board.template.regions.filter(bindsSource).filter((one) => FILLED_BY_TENDY.includes(one.source.name)).map((one) => one.id as RegionId)

export const regionRefusal = (name: string, board: GardenBoard, region: RegionId): string | null => {
  const open = fillable(board)
  if (open.includes(region)) return null
  if (open.length === 0) return `${name}'s board leaves no region to ${name} to fill, so "${region}" cannot be filled: a region bound to garden.canvas or garden.drawing is one a Tendy fills`
  return `${name}'s board has no region "${region}" left to ${name} to fill: ${name} can fill ${open.join(", ")}`
}

export const drawnRefusal = (view: View, inputOf: InputOf): string | null => {
  const wrong = [undrawnRefusal(view), progressRefusal(view), ...pressesOf(view).map((press) => pressDrawnRefusal(press, takenNames(inputOf(press.tool))))].find((words) => words !== null)
  return wrong === undefined ? null : `${wrong}: nothing was drawn`
}

const takenNames = (schema: ToolInputSchema | null): readonly string[] | null => (schema === null ? null : Object.keys(schema))

export const notLoadedWords = (label: string, tool: string): string => `"${label}" calls ${tool}, and no tool ${tool} is loaded here, so the press runs nothing`

export const pressElsewhereWords = (to: string): string => `${to} is not hosted on the machine that hosts this board, and a press hands words only to a Tendy hosted beside its board: nothing was said`

export const pressEndedOf = (answer: Answer): PressEnded => {
  if (answer.kind === "refused") return { kind: "refused", words: answer.refusal.why }
  if (answer.kind === "queued") return { kind: "waits", waitsFor: answer.condition.waitsFor }
  return { kind: "ran" }
}

const shapeOf = (node: SchemaNode): Exclude<SchemaNode, string> => (typeof node === "string" ? { type: node } : node)

const SCALAR_TAKES: Readonly<Record<"string" | "number" | "boolean", FieldTakes>> = { string: { kind: "text" }, number: { kind: "number" }, boolean: { kind: "toggle" } }

const takesOf = (node: SchemaNode): FieldTakes => {
  const shape = shapeOf(node)
  if (shape.type === "array" || shape.type === "object") return { kind: "json" }
  if (shape.enum !== undefined) return { kind: "choice", of: [...shape.enum] }
  return SCALAR_TAKES[shape.type]
}

export const fieldsTaken = (schema: ToolInputSchema): readonly InputField[] =>
  Object.entries(schema).map(([name, node]) => ({ name, required: isRequiredNode(node), says: shapeOf(node).description ?? null, takes: takesOf(node) }))
