import answer from "../fixtures/answer.json";
import answered from "../fixtures/answered.json";
import archivedLine from "../fixtures/archived-line.json";
import ask from "../fixtures/ask.json";
import boardFilter from "../fixtures/board-filter.json";
import cursor from "../fixtures/cursor.json";
import data from "../fixtures/data.json";
import daemonReport from "../fixtures/daemon-report.json";
import fill from "../fixtures/fill.json";
import filter from "../fixtures/filter.json";
import hand from "../fixtures/hand.json";
import health from "../fixtures/health.json";
import holdLine from "../fixtures/hold-line.json";
import landing from "../fixtures/landing.json";
import letter from "../fixtures/letter.json";
import lineAsk from "../fixtures/line-ask.json";
import lineTold from "../fixtures/line-told.json";
import linkState from "../fixtures/link-state.json";
import listedSetting from "../fixtures/listed-setting.json";
import listed from "../fixtures/listed.json";
import liveLine from "../fixtures/live-line.json";
import machineLink from "../fixtures/machine-link.json";
import machineReports from "../fixtures/machine-reports.json";
import memoryFloor from "../fixtures/memory-floor.json";
import personLine from "../fixtures/person-line.json";
import reading from "../fixtures/reading.json";
import procedureAnswers from "../fixtures/procedure-answers.json";
import procedureCodecs from "../fixtures/procedure-codecs.json";
import procedureInputs from "../fixtures/procedure-inputs.json";
import refusalRecord from "../fixtures/refusal-record.json";
import roleInfo from "../fixtures/role-info.json";
import settingChoice from "../fixtures/setting-choice.json";
import skill from "../fixtures/skill.json";
import storageLine from "../fixtures/storage-line.json";
import tendyLine from "../fixtures/tendy-line.json";
import thread from "../fixtures/thread.json";
import transcriptPage from "../fixtures/transcript-page.json";
import transcriptRow from "../fixtures/transcript-row.json";
import usageLimitNote from "../fixtures/usage-limit-note.json";
import view from "../fixtures/view.json";
import workState from "../fixtures/work-state.json";
import workflowShape from "../fixtures/workflow-shape.json";
import sealCases from "./seal-framing-cases.json";
import { NAMED, type Shaped, type CodecShape } from "./decode";
import { MARK_LETTERS, markOf } from "./marked";
import { HEALTH_PATH, newerVersion, type BuildId } from "./health";
import { versionOfBuild } from "./candidate";
import {
  askMessage,
  confirmMessage,
  LINE_ID_LIMIT,
  LINE_PATH_BOUND,
  LINE_PIECE_BYTES,
  LINE_REQUEST_BYTES_BOUND,
  NOT_THE_CODE,
  PAIRING_LABELS,
  pairMessage,
  PHONE_CALLS,
  PHONE_NOT_PAIRED,
  PHONE_REVOKED,
  PHONE_STREAMS,
  PHONE_UNPAIRED,
  proveMessage,
} from "./phone";
import { SEAL_FRAME_BOUND, SEAL_VERSION } from "./seal";

export type WireCall = { readonly input: unknown; readonly answer: unknown };

export type WireCodecs = {
  readonly named: Readonly<Record<string, unknown>>;
  readonly procedures: Readonly<Record<string, WireCall>>;
};

type Lifted = {
  readonly named: Map<string, CodecShape>;
  readonly asked: Set<string>;
};

const namedIn = (shape: {
  readonly [key: string]: CodecShape;
}): string | null => (typeof shape[NAMED] === "string" ? shape[NAMED] : null);

const lifted = (shape: CodecShape, into: Lifted): CodecShape => {
  if (Array.isArray(shape)) return shape.map((one) => lifted(one, into));
  if (typeof shape !== "object" || shape === null) return shape;
  const fields = shape as { readonly [key: string]: CodecShape };
  const name = namedIn(fields);
  if (name === null)
    return Object.fromEntries(
      Object.entries(fields).map(([key, one]) => [key, lifted(one, into)]),
    );
  if (!Object.hasOwn(fields, "is")) {
    into.asked.add(name);
    return fields;
  }
  const is = lifted(fields.is!, into);
  const held = into.named.get(name);
  if (held !== undefined && JSON.stringify(held) !== JSON.stringify(is))
    throw new Error(`two shapes go by the name ${name}: name each one apart`);
  into.named.set(name, is);
  return { [NAMED]: name };
};

const sortedRecord = <T>(
  entries: readonly (readonly [string, T])[],
): Readonly<Record<string, T>> =>
  Object.fromEntries(
    [...entries].sort(([one], [other]) =>
      one < other ? -1 : one > other ? 1 : 0,
    ),
  );

export const codecsOf = (
  procedures: Readonly<
    Record<
      string,
      { readonly input: Shaped<unknown>; readonly answer: Shaped<unknown> }
    >
  >,
): WireCodecs => {
  const into: Lifted = { named: new Map(), asked: new Set() };
  const each = Object.entries(procedures).map(
    ([name, procedure]) =>
      [
        name,
        {
          input: lifted(procedure.input.shape, into),
          answer: lifted(procedure.answer.shape, into),
        },
      ] as const,
  );
  const unnamed = [...into.asked]
    .filter((name) => !into.named.has(name))
    .sort();
  if (unnamed.length > 0)
    throw new Error(
      `a lazy codec reads the shape named ${unnamed.join(", ")}, which no procedure's codec names: name it with shapeNamed where it is defined`,
    );
  return {
    named: sortedRecord([...into.named]),
    procedures: sortedRecord(each),
  };
};

export type WireParts = {
  readonly codecs: WireCodecs;
  readonly calls: Readonly<Record<string, WireCall>>;
  readonly streams: readonly (readonly [string, string])[];
  readonly shapes: Readonly<Record<string, unknown>>;
  readonly line: {
    readonly seal: unknown;
    readonly signed: readonly string[];
    readonly derived: readonly string[];
    readonly said: readonly string[];
    readonly bounds: readonly number[];
  };
};

export const WIRE_SHAPES: Readonly<Record<string, unknown>> = {
  answer,
  answered,
  "archived-line": archivedLine,
  ask,
  "board-filter": boardFilter,
  cursor,
  data,
  "daemon-report": daemonReport,
  fill,
  filter,
  hand,
  health,
  "hold-line": holdLine,
  landing,
  letter,
  "line-ask": lineAsk,
  "line-told": lineTold,
  "link-state": linkState,
  "listed-setting": listedSetting,
  listed,
  "live-line": liveLine,
  "machine-link": machineLink,
  "machine-reports": machineReports,
  "memory-floor": memoryFloor,
  "person-line": personLine,
  reading,
  "refusal-record": refusalRecord,
  "role-info": roleInfo,
  "setting-choice": settingChoice,
  skill,
  "storage-line": storageLine,
  "tendy-line": tendyLine,
  thread,
  "transcript-page": transcriptPage,
  "transcript-row": transcriptRow,
  "usage-limit-note": usageLimitNote,
  view,
  "work-state": workState,
  "workflow-shape": workflowShape,
};

const decoded = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

const inputs = procedureInputs as Readonly<Record<string, unknown>>;
const answers = procedureAnswers as Readonly<Record<string, unknown>>;

export const THIS_WIRE: WireParts = {
  codecs: procedureCodecs,
  calls: Object.fromEntries(
    [...PHONE_CALLS].map((name) => [
      name,
      { input: inputs[name], answer: answers[name] },
    ]),
  ),
  streams: PHONE_STREAMS,
  shapes: WIRE_SHAPES,
  line: {
    seal: sealCases,
    signed: [
      decoded(pairMessage("fingerprint", "session", "code", "challenge")),
      decoded(proveMessage("fingerprint", "session", "challenge")),
      decoded(askMessage("fingerprint", "session", "challenge", "commitment")),
      decoded(confirmMessage("fingerprint", "session", "challenge", "confirm")),
    ],
    derived: PAIRING_LABELS,
    said: [PHONE_UNPAIRED, PHONE_REVOKED, PHONE_NOT_PAIRED, NOT_THE_CODE],
    bounds: [
      SEAL_VERSION,
      SEAL_FRAME_BOUND,
      LINE_PIECE_BYTES,
      LINE_REQUEST_BYTES_BOUND,
      LINE_ID_LIMIT,
      LINE_PATH_BOUND,
    ],
  },
};

export const wireMarkOf = (parts: WireParts): string => markOf(parts);

export const WIRE_MARK = wireMarkOf(THIS_WIRE);

const WIRE_ASKED = `${HEALTH_PATH}?wire=`;

const A_MARK = new RegExp(`^[a-z2-7]{${MARK_LETTERS}}$`);

export const wireHealthPath = (mark: string): string => `${WIRE_ASKED}${mark}`;

export const isWireHealthPath = (path: string): boolean =>
  path.startsWith(WIRE_ASKED) && A_MARK.test(path.slice(WIRE_ASKED.length));

export type WireOurs = { readonly wire: string; readonly version: string };

export type WireTheirs = {
  readonly wire: string | null;
  readonly build: BuildId;
};

export type WireBehind = "phone" | "daemon" | "unknown";

export type WireMet =
  | { readonly kind: "met" }
  | {
      readonly kind: "differs";
      readonly behind: WireBehind;
      readonly ours: string;
      readonly theirs: string;
    };

const behindOf = (
  ours: string,
  theirs: string,
  marked: boolean,
): WireBehind => {
  if (!marked || newerVersion(ours, theirs)) return "daemon";
  if (newerVersion(theirs, ours)) return "phone";
  return "unknown";
};

export const wireMet = (ours: WireOurs, theirs: WireTheirs): WireMet => {
  if (theirs.wire === ours.wire) return { kind: "met" };
  const version = versionOfBuild(theirs.build);
  return {
    kind: "differs",
    behind: behindOf(ours.version, version, theirs.wire !== null),
    ours: ours.version,
    theirs: theirs.build,
  };
};
