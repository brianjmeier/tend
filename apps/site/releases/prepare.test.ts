import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { releases } from "./notes";
import { releaseURL } from "./pages";
import { closingFrame, clock } from "./prepare";

test("the closing frame uses this release’s permanent address and Tend’s sprout", async () => {
  const frame = await closingFrame("1.12.4");
  expect(frame).toContain("tend.brianmeier.dev/releases/1.12.4");
  expect(frame).toContain('aria-label="Tend"');
  expect(frame).toContain('viewBox="416 46 780 855"');
  expect(frame).not.toContain("/releases/0.1.0");
});

test("caption times retain hours and round to milliseconds", () => {
  expect(clock(89.6)).toBe("00:01:29.600");
  expect(clock(3599.9998)).toBe("01:00:00.000");
});

test("each tour has media, ordered chapters and captions ending at its own address", async () => {
  for (const release of releases) {
    if (!release.tour) continue;
    const source = new URL("./media/" + release.version, import.meta.url).href;
    for (const ext of ["mp4", "jpg", "vtt"])
      expect(Bun.file(new URL(source + "." + ext)).size).toBeGreaterThan(0);
    const subtitles = await readFile(new URL(source + ".vtt"), "utf8");
    expect(subtitles).toStartWith("WEBVTT");
    expect(subtitles.trimEnd()).toEndWith(
      releaseURL(release.version).replace("https://", ""),
    );
    const chapters = release.sections.flatMap(({ changes }) =>
      changes.flatMap((change) => ("at" in change ? [change.at] : [])),
    );
    for (let i = 0; i < chapters.length; i++)
      expect(chapters[i]!).toBeGreaterThan(chapters[i - 1] ?? -1);
  }
});

test("Tendy stays with the address and tells viewers how to find the full notes", async () => {
  const html = await closingFrame("0.1.0");
  expect(html).toContain('alt="Tendy"');
  expect(html).toContain("release notes");
});
