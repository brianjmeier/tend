import { expect, test } from "bun:test"

const fixtures = ["workers", "pr-reviewers", "shells", "pr-babysitters"]
const fixtureUrl = (name: string) => new URL(`./${name}/test-dom.ts`, import.meta.url).href
const rendererUrl = new URL("../../packages/renderer/test-support/test-dom.ts", import.meta.url).href

const probe = (source: string) => {
  const result = Bun.spawnSync([process.execPath, "--eval", source], {
    stdout: "pipe", stderr: "pipe",
    timeout: 10_000, killSignal: "SIGKILL",
  })
  expect(new TextDecoder().decode(result.stderr)).toBe("")
  expect(result.exitCode).toBe(0)
}

test("copy-owned context fixtures preserve an existing DOM and its responsive screen controls", () => {
  probe(`
    import assert from 'node:assert/strict';
    const { setScreenWidth } = await import(${JSON.stringify(rendererUrl)});
    const names = ['window', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'Node', 'FormData'];
    const original = names.map(name => globalThis[name]);
    setScreenWidth(820);
    for (const url of ${JSON.stringify(fixtures.map(fixtureUrl))}) {
      await import(url);
      assert.ok(names.every((name, index) => globalThis[name] === original[index]), 'the fixture replaced an existing browser realm');
      assert.equal(window.matchMedia('(max-width: 900px)').matches, true);
      setScreenWidth(1440);
      assert.equal(window.matchMedia('(max-width: 900px)').matches, false);
      setScreenWidth(820);
    }
  `)
})

test("each copied context fixture can bootstrap its own standalone DOM", () => {
  for (const fixture of fixtures) probe(`
    import assert from 'node:assert/strict';
    await import(${JSON.stringify(fixtureUrl(fixture))});
    const input = document.createElement('input');
    assert.equal(document, window.document);
    assert.equal(navigator, window.navigator);
    assert.ok(input instanceof HTMLInputElement);
    assert.ok(input instanceof HTMLElement);
    assert.ok(input instanceof Node);
  `)
})
