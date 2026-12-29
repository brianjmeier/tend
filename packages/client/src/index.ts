import {
  type Shaped,
  filledSince,
  NO_NOTE_FACTS,
  noteFacts,
  ask,
  answeredAsk,
  decodeWith,
  gardenDescription,
  viewAsked,
  machineAppearance,
  PROCEDURES,
  at,
  gardenBoard,
  regionTrouble,
  reading,
  listedComponent,
  list,
  machineEntry,
  machineRoles,
  homeAway,
  moveWaiting,
  gardenListenerSwitch,
  gardenBackyard,
  gardenSnooze,
  gardenRepository,
  nullable,
  PageId,
  pageFormat,
  RegionId,
  RoleId,
  ToolkitId,
  roleInfo,
  standing,
  struct,
  text,
  TendyId,
  tendyHolds,
  thread,
  view,
  drawnFromBefore,
  maker,
  waitingCall,
  whole,
  workState,
  keptPlace,
  NOT_KEPT,
  liveLine,
  dataLine,
  terminalRead,
  appliedTo,
  type Lists,
  type Parts,
  type RefusalCause,
  type Fields,
  type AnswerOf,
  type LiveAsk,
  type LiveLine,
  type Decoder,
  type InputOf,
  type ProcedureName,
  type TerminalLease,
  type TerminalRead,
} from "../../protocol/src/index";
import type { Data, Drawn, DrawnPage, Tendy } from "../../view/src/index";

declare const REFUSED: unique symbol;

export type Refused = {
  readonly [REFUSED]: true;
  readonly kind: string;
  readonly why: string;
};

const marks = new WeakSet<object>();

export const refusal = (kind: string, why: string): Refused => {
  const made = { kind, why } as Refused;
  marks.add(made);
  return made;
};

export const isRefused = (value: unknown): value is Refused =>
  typeof value === "object" && value !== null && marks.has(value);

declare const WAITS: unique symbol;

export type Waits = {
  readonly [WAITS]: true;
  readonly id: string;
  readonly machine: string;
};

const waitMarks = new WeakSet<object>();

export const waits = (id: string, machine: string): Waits => {
  const made = { id, machine } as Waits;
  waitMarks.add(made);
  return made;
};

export const isWaits = (value: unknown): value is Waits =>
  typeof value === "object" && value !== null && waitMarks.has(value);

export type Called<N extends ProcedureName> = AnswerOf<N> | Refused | Waits;

export type Call = <N extends ProcedureName>(
  name: N,
  input: InputOf<N>,
) => Promise<Called<N>>;

export type Client = {
  /** How many requests and streams it holds open together; more wait for one to end. */
  readonly asksAtOnce: number;
  readonly call: Call;
  readonly data: (
    signal: AbortSignal,
    seen: (data: Data) => void,
  ) => Promise<void>;
  readonly live: (
    ask: LiveAsk,
    signal: AbortSignal,
    seen: (line: LiveLine) => void,
  ) => Promise<void>;
  readonly terminal: (
    ask: TerminalLease,
    signal: AbortSignal,
    seen: (read: TerminalRead) => void,
  ) => Promise<void>;
};

export type WireError = { readonly kind: string; readonly why: string };

export const wireError = struct<WireError>({ kind: text, why: text });

export type ErrorFrame = { readonly error: WireError };

export const errorFrame = struct<ErrorFrame>({ error: wireError });

export type WaitsFrame = {
  readonly waits: { readonly id: string; readonly machine: string };
};

export const waitsFrame = struct<WaitsFrame>({
  waits: struct({ id: text, machine: text }),
});

export const tendy = filledSince(
  { notes: NO_NOTE_FACTS, kept: NOT_KEPT },
  struct<Tendy>({
    id: TendyId,
    name: text,
    role: RoleId,
    parent: nullable(TendyId),
    machine: text,
    helping: nullable(ToolkitId),
    kept: keptPlace,
    state: workState,
    line: text,
    standing,
    startedAt: at,
    activeAt: at,
    board: gardenBoard,
    troubles: list(regionTrouble),
    components: list(listedComponent),
    holds: nullable(tendyHolds),
    readings: nullable(list(reading)),
    knownBy: list(text),
    notes: noteFacts,
  }),
);

export const drawn = drawnFromBefore(
  struct<Drawn>({
    by: TendyId,
    region: RegionId,
    view,
    made: maker,
    at: nullable(at),
  }),
);

export const drawnPage = struct<DrawnPage>({
  tendy: TendyId,
  page: PageId,
  format: pageFormat,
  revision: whole,
});

export const PARTS: Parts<Data> = {
  roles: roleInfo,
  tendies: tendy,
  asks: ask,
  answered: answeredAsk,
  drawn,
  pages: drawnPage,
  threads: thread,
  waiting: waitingCall,
  machines: machineEntry,
  listenerSwitches: gardenListenerSwitch,
  repositories: gardenRepository,
  descriptions: gardenDescription,
  views: viewAsked,
  appearances: machineAppearance,
  machineRoles,
  homesAway: homeAway,
  moves: moveWaiting,
  snoozes: gardenSnooze,
  backyards: gardenBackyard,
};

const listed = <D extends Lists>(parts: Parts<D>): Fields<D> =>
  Object.fromEntries(
    Object.entries(parts).map(([part, item]) => [
      part,
      list(item as Decoder<unknown>),
    ]),
  ) as unknown as Fields<D>;

export const data = struct<Data>(listed(PARTS));

export const WAITS_STATUS = 202;

export const answerOf = <N extends ProcedureName>(
  name: N,
  status: number,
  body: unknown,
): Called<N> => {
  if (status === WAITS_STATUS) {
    const frame = decodeWith(waitsFrame, body);
    if (frame.kind === "decoded")
      return waits(frame.value.waits.id, frame.value.waits.machine);
    return refusal(
      "undecodable",
      `${name} answered ${WAITS_STATUS} without a waits frame`,
    );
  }
  if (status !== 200) {
    const frame = decodeWith(errorFrame, body);
    if (frame.kind === "decoded")
      return refusal(frame.value.error.kind, frame.value.error.why);
    return refusal(
      "undecodable",
      `${name} answered ${status} without an error frame`,
    );
  }
  const decoded = decodeWith(
    PROCEDURES[name].answer as Shaped<AnswerOf<N>>,
    body,
  );
  if (decoded.kind === "refused")
    return refusal(
      "undecodable",
      `${name} answered what does not decode: ${decoded.why}`,
    );
  return decoded.value;
};

export type Line =
  | { readonly kind: "data"; readonly data: Data }
  | { readonly kind: "broken"; readonly why: string; readonly error: Error };

export class OlderPage extends Error {}

const broken = (cause: RefusalCause, why: string): Line => ({
  kind: "broken",
  why,
  error: cause === "unknown-part" ? new OlderPage(why) : new Error(why),
});

export const dataReader = (): ((line: string) => Line) => {
  let held: Data | null = null;
  return (line) => {
    const parsed = parsedJson(line);
    if (parsed.kind === "broken") return broken("malformed", parsed.why);
    const decoded = decodeWith(dataLine, parsed.value);
    if (decoded.kind === "refused")
      return broken(
        "malformed",
        `a line of the data stream does not decode: ${decoded.why}`,
      );
    const applied = appliedTo(held, decoded.value, PARTS);
    if (applied.kind === "refused")
      return broken(
        applied.cause,
        `a line of the data stream does not apply: ${applied.why}`,
      );
    held = applied.document;
    return { kind: "data", data: applied.document };
  };
};

export type Followed =
  | { readonly kind: "line"; readonly line: LiveLine }
  | { readonly kind: "broken"; readonly why: string };

export const followedOf = (line: string): Followed => {
  const parsed = parsedJson(line);
  if (parsed.kind === "broken") return parsed;
  const decoded = decodeWith(liveLine, parsed.value);
  if (decoded.kind === "refused")
    return {
      kind: "broken",
      why: `a line of changes does not decode: ${decoded.why}`,
    };
  return { kind: "line", line: decoded.value };
};

export type Read =
  | { readonly kind: "read" }
  | { readonly kind: "broken"; readonly error: Error };

export const readingData = (
  seen: (data: Data) => void,
): ((text: string) => Read) => {
  const read = dataReader();
  return (text) => {
    const line = read(text);
    if (line.kind === "broken") return line;
    seen(line.data);
    return { kind: "read" };
  };
};

export const readingLive =
  (seen: (line: LiveLine) => void): ((text: string) => Read) =>
  (text) => {
    const line = followedOf(text);
    if (line.kind === "broken")
      return { kind: "broken", error: new Error(line.why) };
    seen(line.line);
    return { kind: "read" };
  };

export const readingTerminal =
  (seen: (read: TerminalRead) => void): ((text: string) => Read) =>
  (text) => {
    const parsed = parsedJson(text);
    if (parsed.kind === "broken")
      return { kind: "broken", error: new Error(parsed.why) };
    const decoded = decodeWith(terminalRead, parsed.value);
    if (decoded.kind === "refused")
      return {
        kind: "broken",
        error: new Error(
          `a terminal stream line does not decode: ${decoded.why}`,
        ),
      };
    seen(decoded.value);
    return { kind: "read" };
  };

export const refusedWords = (
  what: string,
  status: number,
  body: string,
): string => {
  const parsed = parsedJson(body);
  const frame =
    parsed.kind === "parsed" ? decodeWith(errorFrame, parsed.value) : null;
  if (frame?.kind === "decoded")
    return `${what} was refused: ${frame.value.error.why}`;
  return `${what} answered ${status}`;
};

type Parsed =
  | { readonly kind: "parsed"; readonly value: unknown }
  | { readonly kind: "broken"; readonly why: string };

export const parsedJson = (body: string): Parsed => {
  try {
    return { kind: "parsed", value: JSON.parse(body) };
  } catch {
    return { kind: "broken", why: "what came back is not JSON" };
  }
};
