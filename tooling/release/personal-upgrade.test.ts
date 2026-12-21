import { expect, test } from "bun:test";

import { movedSource } from "../../apps/daemon/src/porting/sdk-moves";

const run = (fault: string, previous = "0.0.21") =>
  Bun.spawnSync(
    [
      "python3",
      "-B",
      "-c",
      `
import pathlib, sys, tempfile, json
from personal_upgrade import edit_toolkit, require_edited_toolkit
with tempfile.TemporaryDirectory() as tmp:
    root = pathlib.Path(tmp)
    profile = root / "data"
    fault = sys.argv[1]
    previous = tuple(map(int, sys.argv[2].split(".")))
    saved = {}
    def ask(name, values):
        if name == "writeHere":
            assert not saved and values["id"] == "code.own"
            saved["path"] = pathlib.Path(values["value"])
            return {"kind": "done"}
        assert name == "yours" and values == {"machine": "local"}
        title = json.loads((saved["path"] / "label.ts").read_text().split(" = ")[1])
        return {"kind": "current", "folder": str(saved["path"]), "refused": [], "toolkits": [] if saved.get("missing") else [title]}
    def wait(test, what, child):
        if not test(): raise RuntimeError(what)
    edited = edit_toolkit(root, profile, ask, wait, None, previous)
    kit = next((saved["path"] / "toolkits").glob("*.ts"))
    if fault == "overwrite": kit.write_text("replaced")
    if fault in ("brought", "unbrought") and "jobs: [],\\n" in kit.read_text(): raise RuntimeError("the sample already has jobs")
    if fault == "brought": kit.write_text(kit.read_text().replace("defineToolkit({\\n", "defineToolkit({\\n  jobs: [],\\n").replace('why: "it names the wick" }', 'why: "it names the wick", runs: "later" }'))
    if fault == "missing": saved["missing"] = True
    require_edited_toolkit(edited, profile, ask, wait, None)
`,
      fault,
      previous,
    ],
    { cwd: import.meta.dir, stdout: "pipe", stderr: "pipe" },
  );

test("the desktop upgrade needs both the original personal source and a successful reload", () => {
  const kept = run("keep");
  expect(kept.stderr.toString()).toBe("");
  expect(kept.exitCode).toBe(0);
  for (const fault of ["overwrite", "missing"]) {
    const rejected = run(fault);
    expect(rejected.exitCode).not.toBe(0);
    expect(rejected.stderr.toString()).toContain("personal toolkit");
  }
});

test("a toolkit written for a build before jobs must come back from the upgrade with jobs added and nothing else changed", () => {
  const brought = run("brought", "0.0.20");
  expect(brought.stderr.toString()).toBe("");
  expect(brought.exitCode).toBe(0);
  const unbrought = run("unbrought", "0.0.20");
  expect(unbrought.exitCode).not.toBe(0);
  expect(unbrought.stderr.toString()).toContain(
    "changed personal toolkit file: lantern.ts",
  );
});

test("the toolkit expected back is exactly what the new build adds to the one written before jobs", () => {
  const forms = Bun.spawnSync(
    [
      "python3",
      "-B",
      "-c",
      "import json; from personal_upgrade import written_for; print(json.dumps([written_for((0, 0, 20)), written_for((0, 0, 21))]))",
    ],
    { cwd: import.meta.dir, stdout: "pipe", stderr: "pipe" },
  );
  const [before, after] = JSON.parse(forms.stdout.toString()) as [
    string,
    string,
  ];
  expect(movedSource(before).text).toBe(after);
  expect(movedSource(before).moves.map((move) => move.about)).toEqual([
    "jobs",
    "runs",
  ]);
});
