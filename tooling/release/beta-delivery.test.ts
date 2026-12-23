import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { readdirSync } from "node:fs";
import { buildFilters, Hopeless, waitForTestFlight } from "./testflight";

const workflows = resolve(import.meta.dir, "../../.github/workflows");

test("only a candidate cut and a release to everyone can distribute files or upload to TestFlight", async () => {
  const delivery = [];
  for (const file of readdirSync(workflows).filter((name) =>
    /\.ya?ml$/.test(name),
  )) {
    const text = await Bun.file(resolve(workflows, file)).text();
    if (/gh release (create|upload)|--upload-app/.test(text))
      delivery.push(file);
  }
  expect(delivery.sort()).toEqual(["cut-release.yml", "release.yml"]);
});

test("TestFlight must finish processing exactly one non-expired build", async () => {
  const valid = {
    attributes: { processingState: "VALID", expired: false, version: "1080" },
  };
  const states = [
    [],
    [{ attributes: { ...valid.attributes, processingState: "PROCESSING" } }],
    [valid],
  ];
  let read = 0;
  await expect(
    waitForTestFlight(
      "1080",
      async () => states[read++]!,
      async () => {},
    ),
  ).resolves.toBeUndefined();
  for (const response of [
    [valid, valid],
    ...[
      { processingState: "FAILED" },
      { processingState: "INVALID" },
      { expired: true },
      { version: "1079" },
    ].map((patch) => [{ attributes: { ...valid.attributes, ...patch } }]),
  ]) {
    await expect(
      waitForTestFlight(
        "1080",
        async () => response,
        async () => {},
      ),
    ).rejects.toThrow();
  }
  await expect(
    waitForTestFlight(
      "1080",
      async () => [],
      async () => {},
    ),
  ).rejects.toThrow("never showed");
});

test("a candidate goes out once its iPhone build is uploaded, without waiting for Apple", async () => {
  const source = await Bun.file(resolve(workflows, "cut-release.yml")).text();
  const before = source.indexOf("testflight.ts check");
  const upload = source.indexOf("altool --upload-app");
  expect(before).toBeGreaterThan(-1);
  expect(before).toBeLessThan(upload);
  expect(source).not.toContain("testflight.ts wait");
  expect(source).not.toMatch(/altool .*--wait/);
});

test("a question Apple does not answer is asked again, and only silence ends the wait", async () => {
  const valid = [
    { attributes: { processingState: "VALID", expired: false, version: "9" } },
  ];
  const wait = (failures: number) => {
    let asked = 0;
    return waitForTestFlight(
      "9",
      async () => {
        asked += 1;
        if (asked <= failures) throw new Error("HTTP 500");
        return valid;
      },
      async () => {},
    );
  };
  await expect(wait(4)).resolves.toBeUndefined();
  await expect(wait(5)).rejects.toThrow("HTTP 500");
});

test("a build that Apple refused or never showed can never be released, and a slow one can", async () => {
  const ends = (processingState: string | null) =>
    waitForTestFlight(
      "9",
      async () =>
        processingState === null
          ? []
          : [{ attributes: { processingState, expired: false, version: "9" } }],
      async () => {},
    ).catch((error: unknown) => error instanceof Hopeless);
  expect(await ends("INVALID")).toBe(true);
  expect(await ends(null)).toBe(true);
  expect(await ends("PROCESSING")).toBe(false);
});

test("the TestFlight query distinguishes a build number from the app's marketing version and platform", () => {
  expect(buildFilters("12345", "0.0.1", "2001")).toEqual({
    "filter[app]": "12345",
    "filter[version]": "2001",
    "filter[preReleaseVersion.version]": "0.0.1",
    "filter[preReleaseVersion.platform]": "IOS",
  });
  for (const id of ["", "app,another", "undefined"])
    expect(() => buildFilters(id, "0.0.1", "2001")).toThrow();
  expect(() => buildFilters("12345", "", "2001")).toThrow();
  expect(() => buildFilters("12345", "0.0.1", "2001,2002")).toThrow();
});
