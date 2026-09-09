import { afterEach,expect,test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync,readdirSync,readFileSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import expected from "./artboards.sha256.json";
// Captured from the original generators; only the two kit sheets' source-file
// label changes from lib.py to tokens.ts. All other artboard bytes are unchanged.
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true }); });
test("Bun generators retain every reviewed artboard byte and assemble both canvases", async () => {
    const output = mkdtempSync(join(tmpdir(), "tend-artboards-"));
    roots.push(output);
    const child = Bun.spawn([process.execPath, join(import.meta.dir, "generate.ts"), "--out", output], { stdout: "pipe", stderr: "pipe" });
    const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text(), new Response(child.stdout).text()]);
    expect(code, stderr).toBe(0);
    const files = readdirSync(output).filter(name => name.endsWith(".dc.html")).sort();
    expect(files).toEqual(Object.keys(expected).sort());
    for (const file of files) {
        expect(createHash("sha256").update(readFileSync(join(output, file))).digest("hex"), file).toBe(expected[file as keyof typeof expected]);
    }
    for (const [file, boards, notes] of [
        ["canvas.json", 76, 59],
        ["canvas-explore.json", 60, 65]
    ] as const) {
        const canvas = JSON.parse(readFileSync(join(output, file), "utf8"));
        expect(canvas.artboards).toHaveLength(boards);
        expect(canvas.annotations).toHaveLength(notes);
        for (const board of canvas.artboards)
            expect(files).toContain(board.file);
    }
});
