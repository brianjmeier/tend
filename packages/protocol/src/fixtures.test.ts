import { describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

import { answer, hand, refusalRecord } from "./answer";
import { answered, ask } from "./ask";
import { letter, thread } from "./comments";
import { decodeWith, isRecord, list, type Decoder, type Json } from "./decode";
import { boardFilter, filter } from "./filters";
import { archivedLine, roleInfo, skill, tendyLine } from "./tendies";
import { daemonReport, health } from "./health";
import { landing, usageLimitNote } from "./landing";
import { liveLine } from "./live";
import { lineAsk, lineTold } from "./phone";
import {
  machineLink,
  machineReports,
  memoryFloor,
  storageLine,
} from "./machines";
import { PROCEDURES, type ProcedureName } from "./procedures";
import { listedSetting, settingChoice } from "./settings";
import { listed, reading } from "./readings";
import { holdLine, linkState, workState } from "./state";
import {
  cursor,
  personLine,
  transcriptPage,
  transcriptRow,
} from "./transcript";
import { fill, view } from "./view";
import { workflowShape } from "./workflows";

const fixture = async (name: string): Promise<unknown> =>
  JSON.parse(
    await Bun.file(new URL(`../fixtures/${name}.json`, import.meta.url)).text(),
  );

const SHAPES: readonly (readonly [string, Decoder<never>])[] = [
  ["answer", answer],
  ["hand", hand],
  ["refusal-record", refusalRecord],
  ["ask", ask],
  ["answered", answered],
  ["work-state", workState],
  ["link-state", linkState],
  ["hold-line", holdLine],
  ["landing", landing],
  ["usage-limit-note", usageLimitNote],
  ["listed-setting", listedSetting],
  ["setting-choice", settingChoice],
  ["thread", thread],
  ["letter", letter],
  ["view", view],
  ["fill", fill],
  ["role-info", roleInfo],
  ["skill", skill],
  ["tendy-line", tendyLine],
  ["archived-line", archivedLine],
  ["machine-link", machineLink],
  ["health", health],
  ["daemon-report", daemonReport],
  ["storage-line", storageLine],
  ["machine-reports", machineReports],
  ["memory-floor", memoryFloor],
  ["filter", filter],
  ["board-filter", boardFilter],
  ["workflow-shape", workflowShape],
  ["transcript-row", transcriptRow],
  ["cursor", cursor],
  ["transcript-page", transcriptPage],
  ["person-line", personLine],
  ["live-line", liveLine],
  ["line-ask", lineAsk],
  ["line-told", lineTold],
  ["listed", listed],
  ["reading", reading],
] as never;

const sentAgain = <T>(decoder: Decoder<T>, value: unknown): unknown => {
  const decoded = decodeWith(decoder, value);
  if (decoded.kind === "refused") throw new Error(decoded.why);
  return JSON.parse(JSON.stringify(decoded.value));
};

describe("every shape decodes its hand-written fixture, and the decoded value serialises back to the same JSON", () => {
  for (const [name, decoder] of SHAPES) {
    test(name, async () => {
      const values = await fixture(name);
      expect(sentAgain(list(decoder), values)).toEqual(values as never);
    });
  }
});

describe("the procedures the Tendy model adds", () => {
  const names = Object.keys(PROCEDURES) as ProcedureName[];

  test("each has a fixture input and a fixture answer, and nothing else does", async () => {
    const inputs = (await fixture("procedure-inputs")) as Record<
      string,
      unknown
    >;
    const answers = (await fixture("procedure-answers")) as Record<
      string,
      unknown
    >;
    expect(Object.keys(inputs).sort()).toEqual([...names].sort());
    expect(Object.keys(answers).sort()).toEqual([...names].sort());
  });

  test("each input and answer decodes, and the decoded value serialises back to the same JSON", async () => {
    const inputs = (await fixture("procedure-inputs")) as Record<
      string,
      unknown
    >;
    const answers = (await fixture("procedure-answers")) as Record<
      string,
      unknown
    >;
    names.forEach((name) => {
      const procedure: {
        readonly input: Decoder<unknown>;
        readonly answer: Decoder<unknown>;
      } = PROCEDURES[name];
      expect([name, sentAgain(procedure.input, inputs[name])]).toEqual([
        name,
        inputs[name],
      ]);
      expect([name, sentAgain(procedure.answer, answers[name])]).toEqual([
        name,
        answers[name],
      ]);
    });
  });

  test("each input refuses a field it does not name", async () => {
    const inputs = (await fixture("procedure-inputs")) as Record<
      string,
      unknown
    >;
    const kept = names.filter((name) => {
      const input = inputs[name];
      const procedure: { readonly input: Decoder<unknown> } = PROCEDURES[name];
      return (
        isRecord(input) &&
        decodeWith(procedure.input, { ...input, stranger: 1 }).kind ===
          "decoded"
      );
    });
    expect(kept).toEqual([]);
  });

  test("the names a role's procedures go by say role", () => {
    expect(names.filter((name) => name.startsWith("roles."))).toEqual([
      "roles.list",
      "roles.words",
    ]);
  });
});

describe("a Tendy's line and its result", () => {
  test("the fixture holds a line with no result and one with a result's id, outcome and when", async () => {
    const lines = (await fixture("tendy-line")) as readonly {
      readonly result: unknown;
    }[];
    expect(lines.map((line) => line.result)).toEqual([
      null,
      { id: "r-1", outcome: "approved", at: "2026-10-28T10:02:00Z" },
      null,
      null,
    ]);
  });

  test("a result on a line carries its id, outcome and when, never its words, and one without its id is refused", () => {
    const line = (result: Json) => ({
      id: "t-a",
      name: "a",
      role: "builder",
      parent: null,
      machine: "mac",
      helping: null,
      kept: { kind: "none" },
      state: { kind: "idle" },
      turns: 0,
      result,
    });
    const withWords = line({
      id: "r-1",
      outcome: "done",
      words: "all of it",
      at: "2026-10-28T10:02:00Z",
    });
    const withoutId = line({ outcome: "done", at: "2026-10-28T10:02:00Z" });
    expect([
      decodeWith(tendyLine, withWords).kind,
      decodeWith(tendyLine, withoutId).kind,
      decodeWith(
        tendyLine,
        line({ id: "r-1", outcome: "done", at: "2026-10-28T10:02:00Z" }),
      ).kind,
    ]).toEqual(["refused", "refused", "decoded"]);
  });

  test("a line carries the turns its Tendy has ended, a whole number, and a line without it is refused", async () => {
    const lines = (await fixture("tendy-line")) as readonly Record<
      string,
      unknown
    >[];
    const { turns: _turns, ...without } = lines[1]!;
    expect([
      lines.map((line) => line.turns),
      decodeWith(tendyLine, without).kind,
      decodeWith(tendyLine, { ...lines[1]!, turns: 1.5 }).kind,
    ]).toEqual([[0, 3, 0, 0], "refused", "refused"]);
  });

  test("a line says whether it is a garden Tend keeps, and which, and a line without it is refused", async () => {
    const lines = (await fixture("tendy-line")) as readonly Record<
      string,
      unknown
    >[];
    const { kept: _kept, ...without } = lines[0]!;
    expect([
      lines.map((line) => line.kept),
      decodeWith(tendyLine, without).kind,
      decodeWith(tendyLine, { ...lines[3]!, kept: { kind: "job" } }).kind,
    ]).toEqual([
      [
        { kind: "none" },
        { kind: "none" },
        { kind: "settings" },
        { kind: "job", job: "safety" },
      ],
      "refused",
      "refused",
    ]);
  });

  test("no work state is done: the decoder refuses it and no fixture holds one", async () => {
    const names = [
      ...new Bun.Glob("*.json").scanSync(
        fileURLToPath(new URL("../fixtures", import.meta.url)),
      ),
    ];
    const texts = await Promise.all(
      names.map((name) =>
        Bun.file(new URL(`../fixtures/${name}`, import.meta.url)).text(),
      ),
    );
    expect([
      decodeWith(workState, { kind: "done", handedTo: null }).kind,
      texts.filter((text) => text.includes("handedTo")).length,
    ]).toEqual(["refused", 0]);
  });
});
