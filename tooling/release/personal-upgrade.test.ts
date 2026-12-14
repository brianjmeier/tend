import { expect, test } from "bun:test"

const run = (fault: string) => Bun.spawnSync(["python3", "-B", "-c", `
import pathlib, sys, tempfile, json
from personal_upgrade import edit_toolkit, require_edited_toolkit
with tempfile.TemporaryDirectory() as tmp:
    root = pathlib.Path(tmp)
    profile = root / "data"
    fault = sys.argv[1]
    saved = {}
    def rpc(data, method, path, body):
        assert method == "POST" and data == profile
        if path == "/v1/rpc/settings.writeHere":
            assert not saved and body["id"] == "code.own" and body["path"] == []
            saved["path"] = pathlib.Path(body["value"])
            return {"kind": "done"}
        assert path == "/v1/rpc/code.yours" and body == {"machine": "local"}
        title = json.loads((saved["path"] / "label.ts").read_text().split(" = ")[1])
        return {"kind": "current", "folder": str(saved["path"]), "refused": [], "toolkits": [] if saved.get("missing") else [title]}
    def wait(test, what, child):
        if not test(): raise RuntimeError(what)
    edited = edit_toolkit(root, profile, rpc, wait, None)
    kit = next((saved["path"] / "toolkits").glob("*.ts"))
    if fault == "overwrite": kit.write_text("replaced")
    if fault == "missing": saved["missing"] = True
    require_edited_toolkit(edited, profile, rpc, wait, None)
`, fault], { cwd: import.meta.dir, stdout: "pipe", stderr: "pipe" })

test("the desktop upgrade needs both the original personal source and a successful reload", () => {
  const kept = run("keep")
  expect(kept.stderr.toString()).toBe("")
  expect(kept.exitCode).toBe(0)
  for (const fault of ["overwrite", "missing"]) {
    const rejected = run(fault)
    expect(rejected.exitCode).not.toBe(0)
    expect(rejected.stderr.toString()).toContain("personal toolkit")
  }
})
