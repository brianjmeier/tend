import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

import {
  signatureProblems,
  type Numbered,
  type Shapes,
  type ShapesNow,
} from "../../kit/src/signature";
import * as sdk from "./index";
import { GONE, SHAPES, SIGNED } from "./sdk.signature";
import { exportedShapes } from "../../kit/src/shapes";

const ROOT = resolve(import.meta.dir, "../../..");

const fixture = (name: string) =>
  `${ROOT}/packages/tend/fixtures/shapes/${name}.ts`;

const [sdkNow, recordedNow, addedNow, changedNow, removedNow] = exportedShapes(
  ROOT,
  [
    `${ROOT}/packages/tend/src/index.ts`,
    ...["recorded", "added", "changed", "removed"].map(fixture),
  ],
) as readonly [ShapesNow, ShapesNow, ShapesNow, ShapesNow, ShapesNow];

const inRecordedOrder = (now: readonly string[]): readonly string[] => [
  ...SIGNED.map(([name]) => name).filter((name) => now.includes(name)),
  ...now.filter((name) => !SIGNED.some(([signed]) => signed === name)),
];

const SDK_NUMBERED: Numbered = {
  number: "SDK_INTERFACE",
  file: "packages/tend/src/version.ts",
  item: "export",
  grow: "A toolkit written for an older version of the SDK still imports what it imported: put it back, and add a new export last.",
  record: () => "packages/tend/src/sdk.signature.ts",
};

const problems = (now: readonly string[], version: number) =>
  signatureProblems(
    [
      {
        name: "The SDK",
        folder: "tend",
        signed: SIGNED,
        gone: GONE,
        now: inRecordedOrder(now),
        shapes: SHAPES,
        shapesNow: sdkNow,
      },
    ],
    version,
    SDK_NUMBERED,
  );

const typeProblems = (shapes: Shapes, shapesNow: ShapesNow, version: number) =>
  signatureProblems(
    [
      {
        name: "The SDK",
        folder: "tend",
        signed: [],
        gone: [],
        now: [],
        shapes,
        shapesNow,
      },
    ],
    version,
    SDK_NUMBERED,
  );

const shapeIn = (shapes: ShapesNow, type: string) =>
  shapes.find(([name]) => name === type)?.[1] ?? "none";

const recordedAt1: Shapes = recordedNow.map(([type, shape]) => [
  type,
  1,
  shape,
]);

describe("the SDK's exports, held against the record beside its interface number", () => {
  test("what a toolkit can import from the SDK is what the record holds, and SDK_INTERFACE is the latest version recorded", () => {
    expect(problems(Object.keys(sdk), sdk.SDK_INTERFACE)).toEqual([]);
  });

  test("an export added without raising the number fails, saying to record it and raise SDK_INTERFACE", () => {
    const next = sdk.SDK_INTERFACE + 1;
    expect(
      problems([...Object.keys(sdk), "brewTea"], sdk.SDK_INTERFACE),
    ).toEqual([
      `The SDK grew "brewTea". Add ["brewTea", ${next}] at the end of packages/tend/src/sdk.signature.ts and raise SDK_INTERFACE in packages/tend/src/version.ts to ${next}.`,
    ]);
  });

  test("an export taken away fails, saying to put it back", () => {
    expect(
      problems(
        Object.keys(sdk).filter((name) => name !== "defineToolkit"),
        sdk.SDK_INTERFACE,
      ),
    ).toEqual([
      'The SDK: "defineToolkit" was removed. A toolkit written for an older version of the SDK still imports what it imported: put it back, and add a new export last.',
    ]);
  });

  test("an export recorded as gone that is still exported fails, saying it is still there", () => {
    expect(
      problems([...Object.keys(sdk), "voiceOf"], sdk.SDK_INTERFACE),
    ).toEqual([
      'The SDK: "voiceOf" is recorded as gone at 23, but it is still there: take it away, or take it out of the gone record',
    ]);
  });

  test("an export recorded as gone at a version above SDK_INTERFACE fails, saying to raise it", () => {
    expect(problems(Object.keys(sdk), 22)).toContain(
      'The SDK: "fill" is recorded as gone at 23, so raise SDK_INTERFACE in packages/tend/src/version.ts to 23.',
    );
  });
});

describe("the SDK's exported types, held against the shapes recorded beside its interface number", () => {
  test("types whose shapes are unchanged pass at the same version", () => {
    expect(typeProblems(recordedAt1, recordedNow, 1)).toEqual([]);
  });

  test("a type added without raising the number fails, saying to record its shape and raise SDK_INTERFACE", () => {
    expect(typeProblems(recordedAt1, addedNow, 1)).toEqual([
      `The SDK: type "Teapot" arrived. Record ["Teapot", 2, "${shapeIn(addedNow, "Teapot")}"] in packages/tend/src/sdk.signature.ts and raise SDK_INTERFACE in packages/tend/src/version.ts to 2.`,
    ]);
  });

  test("a type whose shape changed underneath, through a type it uses that is not exported, fails, naming the exported type", () => {
    expect(typeProblems(recordedAt1, changedNow, 1)).toEqual([
      `The SDK: type "MadeBy" changed. Record ["MadeBy", 2, "${shapeIn(changedNow, "MadeBy")}"] in packages/tend/src/sdk.signature.ts and raise SDK_INTERFACE in packages/tend/src/version.ts to 2.`,
    ]);
  });

  test("a type removed fails, saying to record it as gone and raise SDK_INTERFACE", () => {
    expect(typeProblems(recordedAt1, removedNow, 1)).toEqual([
      'The SDK: type "Kettle" was removed. Record ["Kettle", 2, "gone"] in packages/tend/src/sdk.signature.ts and raise SDK_INTERFACE in packages/tend/src/version.ts to 2.',
    ]);
  });

  test("a change recorded at the next version passes once SDK_INTERFACE rises to it, and fails until it does", () => {
    const recorded: Shapes = [
      ...recordedAt1.filter(([type]) => type !== "MadeBy"),
      ["MadeBy", 2, shapeIn(changedNow, "MadeBy")],
    ];
    expect(typeProblems(recorded, changedNow, 1)).toEqual([
      'The SDK: type "MadeBy" is recorded at 2, so raise SDK_INTERFACE in packages/tend/src/version.ts to 2.',
    ]);
    expect(typeProblems(recorded, changedNow, 2)).toEqual([]);
  });

  test("a removal recorded as gone passes once SDK_INTERFACE rises to it", () => {
    expect(
      typeProblems(
        [
          ...recordedAt1.filter(([type]) => type !== "Kettle"),
          ["Kettle", 2, "gone"],
        ],
        removedNow,
        2,
      ),
    ).toEqual([]);
  });
});
