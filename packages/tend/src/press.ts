import {
  bindsSource,
  isToolkitCard,
  filledInput,
  FILLED_BY_TENDY,
  pressesIn,
  type BoardShown,
  inputFieldsOf,
  pressDrawnRefusal,
  pressesOf,
  progressRefusal,
  sameJson,
  undrawnRefusal,
  type Answer,
  type FieldTakes,
  type GardenBoard,
  type InputField,
  type Json,
  type Maker,
  type PageBody,
  type PageGiven,
  type Press,
  type PressEnded,
  type Region,
  type RegionId,
  type TendyId,
  type ToolkitId,
  type View,
} from "../../protocol/src/index";
import { refused } from "./answers";
import { CallName, toolkitOf } from "./ids";
import { type Caller, type MadeBy } from "./ports";
import {
  isRequiredNode,
  readToolInput,
  type SchemaNode,
  type ToolInputSchema,
} from "./tool-schema";

export type Sent = {
  readonly region: RegionId;
  readonly at: number;
  readonly label: string;
  readonly tool: string;
  readonly input: Json;
};

export type PressHeld =
  | {
      readonly kind: "held";
      readonly press: Press;
      readonly input: Json;
      readonly drawnBy: Maker;
    }
  | { readonly kind: "refused"; readonly answer: Answer };

export type InputOf = (tool: string) => ToolInputSchema | null;

export type Placed = { readonly press: Press; readonly drawnBy: Maker };

export type Shown =
  | { readonly kind: "placed"; readonly placed: readonly Placed[] }
  | { readonly kind: "nothing" }
  | { readonly kind: "unkept" };

export type Drawing = {
  readonly presses: readonly Press[];
  readonly drawnBy: Maker;
} | null;

const NOTHING: Shown = { kind: "nothing" };

export const drawnPresses = (drawing: Drawing): Shown =>
  drawing === null
    ? NOTHING
    : {
        kind: "placed",
        placed: drawing.presses.map((press) => ({
          press,
          drawnBy: drawing.drawnBy,
        })),
      };

const publisherOf = (source: string): Maker => {
  const named = CallName.parse(source);
  return named.kind === "id"
    ? { kind: "toolkit", toolkit: toolkitOf(named.id) }
    : { kind: "unknown" };
};

export const regionPresses = (
  shown: BoardShown,
  region: RegionId,
  drawing: Drawing,
): Shown => {
  if (drawing !== null && isToolkitCard(region, drawing.drawnBy))
    return drawnPresses(drawing);
  const presses = pressesIn(shown, region);
  if (presses.kind === "none") return NOTHING;
  if (presses.kind === "unkept") return presses;
  if (presses.kind === "drawn") return drawnPresses(drawing);
  return {
    kind: "placed",
    placed: presses.presses.map((one) => ({
      press: one.press,
      drawnBy: publisherOf(one.source),
    })),
  };
};

const AGAIN = "it was drawn again since, so press it again from the board";

const refusing = (why: string): PressHeld => ({
  kind: "refused",
  answer: refused("invalid", why),
});

type Filled =
  | { readonly kind: "filled" }
  | { readonly kind: "refused"; readonly why: string };

const NOT_DRAWN = "the input is not the one drawn";

const filledIn = (
  press: Press,
  schema: ToolInputSchema,
  sent: Json,
): Filled => {
  const fixed = inputFieldsOf(press.input) ?? {};
  const given = inputFieldsOf(sent);
  const sentOthers: Filled = {
    kind: "refused",
    why: `"${press.label}" calls ${press.tool} with the fields it was drawn with, and this press sent others: ${NOT_DRAWN}`,
  };
  if (given === null) return sentOthers;
  const unopened = Object.keys(given).find(
    (field) => !Object.hasOwn(fixed, field) && !press.open.includes(field),
  );
  if (unopened !== undefined)
    return {
      kind: "refused",
      why: `"${press.label}" sent "${unopened}", which was not left open: only ${press.open.map((field) => `"${field}"`).join(", ")} may be filled in`,
    };
  if (!sameJson(filledInput(press, given), sent)) return sentOthers;
  const fit = readToolInput(schema, sent);
  return fit.kind === "fits"
    ? { kind: "filled" }
    : {
        kind: "refused",
        why: `what was filled in for "${press.label}" does not fit ${press.tool}: ${fit.why}`,
      };
};

const inputHeld = (
  press: Press,
  schema: ToolInputSchema,
  sent: Json,
): Filled => {
  if (press.open.length > 0) return filledIn(press, schema, sent);
  if (sameJson(press.input, sent)) return { kind: "filled" };
  return {
    kind: "refused",
    why: `"${press.label}" calls ${press.tool} with the input it was drawn with, and this press sent another: ${NOT_DRAWN}`,
  };
};

export const heldPress = (
  name: string,
  shown: Shown,
  sent: Sent,
  inputOf: InputOf,
): PressHeld => {
  if (shown.kind === "nothing")
    return refusing(
      `${name}'s board shows nothing drawn in ${sent.region} now, so it holds no press to make`,
    );
  if (shown.kind === "unkept")
    return refusing(
      `${sent.region} on ${name}'s board is a change to the layout that waits on the person, so its rows hold no press until the layout is locked`,
    );
  const held = shown.placed;
  if (held.length === 0)
    return refusing(
      `${sent.region} on ${name}'s board holds no press now: what it showed changed or could not be read again, so look at the board and press from it`,
    );
  const placed = held[sent.at];
  if (placed === undefined)
    return refusing(
      `${sent.region} on ${name}'s board holds ${held.length === 1 ? "1 press" : `${held.length} presses`} now, and none at ${sent.at}: ${AGAIN}`,
    );
  const press = placed.press;
  if (press.label !== sent.label)
    return refusing(
      `${sent.region} on ${name}'s board shows "${press.label}" at ${sent.at} now, not "${sent.label}": ${AGAIN}`,
    );
  if (press.tool !== sent.tool)
    return refusing(
      `"${press.label}" in ${sent.region} on ${name}'s board calls ${press.tool} now, not ${sent.tool}: ${AGAIN}`,
    );
  const schema = inputOf(press.tool);
  if (schema === null)
    return {
      kind: "refused",
      answer: refused(
        { kind: "unknown", closest: [] },
        notLoadedWords(press.label, press.tool),
      ),
    };
  const drawnWrong = pressDrawnRefusal(press, Object.keys(schema));
  if (drawnWrong !== null)
    return refusing(
      `${drawnWrong}, so it cannot be pressed: ask its drawer to draw it again`,
    );
  const input = inputHeld(press, schema, sent.input);
  if (input.kind === "refused") return refusing(input.why);
  return { kind: "held", press, input: sent.input, drawnBy: placed.drawnBy };
};

export const DRAWN_BY_ITS_TENDY =
  "a board is filled by its Tendy, in its own hand, drawn on by a toolkit's own code for its garden, and on a press, by the toolkit whose tool the press ran: the person and a supervisor fill none, and only a Tendy puts up a page";

export type Drawer = { readonly board: TendyId; readonly made: Maker };

const ranBy = (tool: string): ToolkitId | null => {
  const call = CallName.parse(tool);
  return call.kind === "id" ? toolkitOf(call.id) : null;
};

export const inItsOwnNameRefusal = (caller: Caller): string | null =>
  caller.kind === "tendy" ? null : DRAWN_BY_ITS_TENDY;

export const drawerOf = (
  caller: Caller,
  madeBy: MadeBy,
  toolkit: ToolkitId | null,
): Drawer | null => {
  if (caller.kind === "tendy")
    return {
      board: caller.who.tendy,
      made:
        toolkit === null
          ? { kind: "tendy", tendy: caller.who.tendy }
          : { kind: "toolkit", toolkit },
    };
  if (toolkit === null) return null;
  const pressed =
    caller.kind === "person" &&
    madeBy.kind === "pressed" &&
    ranBy(madeBy.pressed.tool) === toolkit;
  return caller.kind === "toolkit" || pressed
    ? { board: caller.garden, made: { kind: "toolkit", toolkit } }
    : null;
};

const filledByTendy = (region: Region): boolean =>
  bindsSource(region) && FILLED_BY_TENDY.includes(region.source.name);

const proposedFillable = (board: GardenBoard, region: RegionId): boolean =>
  board.proposals.some(
    (one) =>
      one.edit.kind === "add" &&
      one.edit.region.id === region &&
      filledByTendy(one.edit.region),
  );

const proposedByItself = (
  board: GardenBoard,
  tendy: TendyId,
): readonly RegionId[] =>
  board.proposals.flatMap((one) =>
    one.edit.kind === "add" &&
    one.by.kind === "tendy" &&
    one.by.tendy === tendy &&
    filledByTendy(one.edit.region)
      ? [one.edit.region.id as RegionId]
      : [],
  );

export const fillable = (
  board: GardenBoard,
  tendy: TendyId,
  made: Maker,
): readonly RegionId[] => {
  const kept = board.template.regions
    .filter(filledByTendy)
    .map((one) => one.id as RegionId);
  const card =
    made.kind === "toolkit" ? [made.toolkit as string as RegionId] : [];
  return [
    ...kept,
    ...proposedByItself(board, tendy).filter((one) => !kept.includes(one)),
    ...card,
  ];
};

export const regionRefusal = (
  name: string,
  board: GardenBoard,
  tendy: TendyId,
  region: RegionId,
  made: Maker,
): string | null => {
  const open = fillable(board, tendy, made);
  if (open.includes(region)) return null;
  if (proposedFillable(board, region))
    return `"${region}" is a change to ${name}'s board that waits on the person, so it cannot be filled yet: it can once the person presses Keep on it, or "Lock layout" on the board`;
  if (open.length === 0)
    return `${name}'s board has no region for ${name} to fill, so "${region}" cannot be filled: a list, a table or a note for the work at hand is shown with board.note; a place for pages that should last beyond this piece of work is proposed with board.add (component canvas, source garden.canvas)`;
  return `${name}'s board has no region "${region}" left to ${name} to fill: ${name} can fill ${open.join(", ")}`;
};

const faultsOf = (found: readonly (string | null)[]): string | null => {
  const wrong = found.filter((words) => words !== null);
  return wrong.length === 0 ? null : `${wrong.join("; ")}: nothing was drawn`;
};

export const drawnRefusal = (view: View, inputOf: InputOf): string | null =>
  faultsOf([
    undrawnRefusal(view),
    progressRefusal(view),
    ...pressesOf(view).map((press) =>
      pressDrawnRefusal(press, takenNames(inputOf(press.tool))),
    ),
  ]);

const takenNames = (
  schema: ToolInputSchema | null,
): readonly string[] | null => (schema === null ? null : Object.keys(schema));

const twiceLabelled = (presses: readonly Press[]): string | null => {
  const labels = presses.map((press) => press.label);
  const twice = labels.find((label, at) => labels.indexOf(label) !== at);
  return twice === undefined
    ? null
    : `the page declares the press "${twice}" twice, and its script asks for a press by its label: give each press a label of its own`;
};

export const pageRefusal = (
  body: PageGiven,
  inputOf: InputOf,
): string | null => {
  if (body.kind !== "scripted") return null;
  return faultsOf([
    twiceLabelled(body.presses),
    ...body.presses.map((press) =>
      pressDrawnRefusal(press, takenNames(inputOf(press.tool))),
    ),
  ]);
};

export const tellWaitsWords = (name: string, region: RegionId): string =>
  `${name} has not yet taken a turn with the last words the page in ${region} sent it, so these were not sent: a page sends its Tendy one letter at a time, and the next once a turn of ${name}'s has taken the last one and ended`;

export const pagePresses = (body: PageBody | PageGiven): readonly Press[] =>
  body.kind === "scripted" ? body.presses : [];

export const notLoadedWords = (label: string, tool: string): string =>
  `"${label}" calls ${tool}, and no tool ${tool} is loaded here, so the press runs nothing`;

export const pressElsewhereWords = (to: string): string =>
  `${to} is not hosted on the machine that hosts this board, and a press hands words only to a Tendy hosted beside its board: nothing was said`;

export const pressEndedOf = (answer: Answer): PressEnded => {
  if (answer.kind === "refused")
    return { kind: "refused", words: answer.refusal.why };
  if (answer.kind === "queued")
    return { kind: "waits", waitsFor: answer.condition.waitsFor };
  return { kind: "ran" };
};

const shapeOf = (node: SchemaNode): Exclude<SchemaNode, string> =>
  typeof node === "string" ? { type: node } : node;

const SCALAR_TAKES: Readonly<
  Record<"string" | "number" | "boolean", FieldTakes>
> = {
  string: { kind: "text" },
  number: { kind: "number" },
  boolean: { kind: "toggle" },
};

const takesOf = (node: SchemaNode): FieldTakes => {
  const shape = shapeOf(node);
  if (
    shape.type === "array" ||
    shape.type === "object" ||
    shape.type === "schema"
  )
    return { kind: "json" };
  if (shape.enum !== undefined) return { kind: "choice", of: [...shape.enum] };
  return SCALAR_TAKES[shape.type];
};

export const fieldsTaken = (schema: ToolInputSchema): readonly InputField[] =>
  Object.entries(schema).map(([name, node]) => ({
    name,
    required: isRequiredNode(node),
    says: shapeOf(node).description ?? null,
    takes: takesOf(node),
  }));
