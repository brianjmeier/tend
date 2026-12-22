import { describe, expect, test } from "bun:test";

import {
  endsIsolated,
  ISOLATED,
  isolationOf,
  withIsolation,
  withoutIsolation,
} from "./isolation";

describe("which isolation a Git takes", () => {
  test("a Git from 2.41 on takes --attr-source, an older one the info/attributes file, whatever its build calls itself", () => {
    const said = [
      "git version 2.39.5 (Apple Git-154)",
      "git version 2.34.1",
      "git version 2.39.5",
      "git version 2.40.4",
      "git version 2.40.1.windows.1",
      "git version 2.41.0",
      "git version 2.41.0.windows.1",
      "git version 2.54.0 (Apple Git-157)",
      "git version 2.43.0-1ubuntu7.3",
      "git version 3.0.0\n",
      "git version 2.9.5",
    ];
    expect(said.map(isolationOf)).toEqual([
      "info-attributes",
      "info-attributes",
      "info-attributes",
      "info-attributes",
      "info-attributes",
      "attr-source",
      "attr-source",
      "attr-source",
      "attr-source",
      "attr-source",
      "info-attributes",
    ]);
  });

  test("output that names no Git version takes neither", () => {
    expect(
      ["", "hub version 2.14.2", "git version two", "git version 2.410x"].map(
        isolationOf,
      ),
    ).toEqual([null, null, null, null]);
  });
});

describe("the info/attributes file", () => {
  test("keeps the person's lines and ends with the isolating line, once", () => {
    const theirs = "*.png binary\n* filter=lfs";
    const once = withIsolation(theirs);
    expect(once).toBe(`*.png binary\n* filter=lfs\n${ISOLATED}\n`);
    expect(withIsolation(`${ISOLATED}\n*.bin filter=evil\n`)).toBe(
      `*.bin filter=evil\n${ISOLATED}\n`,
    );
    expect(withIsolation("")).toBe(`${ISOLATED}\n`);
    expect(
      [once, theirs, `${ISOLATED}\n* filter=evil\n`].map(endsIsolated),
    ).toEqual([true, false, false]);
  });

  test("loses only Tend's own line once Git takes --attr-source", () => {
    expect(
      [
        `*.psd filter=lfs\n${ISOLATED}\n`,
        `${ISOLATED}\n`,
        "* !filter\n",
        `*.psd filter=lfs\n${ISOLATED} \n`,
      ].map(withoutIsolation),
    ).toEqual([
      "*.psd filter=lfs\n",
      "",
      "* !filter\n",
      `*.psd filter=lfs\n${ISOLATED} \n`,
    ]);
  });
});
