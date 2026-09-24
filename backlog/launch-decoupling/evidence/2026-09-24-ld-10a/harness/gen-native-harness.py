# Builds a tauri-free copy of native/tend-shell's connection module under
# <worktree>/.cache/native-harness-ld10a so its unit and interop tests run
# where GTK development libraries are absent. Sources are symlinked; only
# mod.rs is transformed (tauri::Url -> url::Url, the #[tauri::command]
# entry points and tauri imports dropped).
import os, re, shutil, sys
wt = sys.argv[1]
src = os.path.join(wt, "native/tend-shell")
dst = os.path.join(wt, ".cache/native-harness-ld10a")
tmpl = "/home/user/wt-ld10a/.cache/native-harness"
shutil.rmtree(dst, ignore_errors=True)
os.makedirs(os.path.join(dst, "src/connection")); os.makedirs(os.path.join(dst, "tests"))
for f in ("Cargo.toml", "Cargo.lock", "clippy.toml"):
    shutil.copy(os.path.join(tmpl, f), os.path.join(dst, f))
open(os.path.join(dst, "src/lib.rs"), "w").write("//! Harness only: native/tend-shell's connection module without tauri.\npub mod connection;\nmod request_limits;\n")
os.symlink(os.path.join(src, "src/request_limits.rs"), os.path.join(dst, "src/request_limits.rs"))
for f in os.listdir(os.path.join(src, "src/connection")):
    if f != "mod.rs":
        os.symlink(os.path.join(src, "src/connection", f), os.path.join(dst, "src/connection", f))
for f in ("interop.rs", "fault_harness.rs", "home.ts", "mock_door"):
    if os.path.exists(os.path.join(src, "tests", f)):
        os.symlink(os.path.join(src, "tests", f), os.path.join(dst, "tests", f))
text = open(os.path.join(src, "src/connection/mod.rs")).read()
text = text.replace("tauri::Url", "url::Url")
text = re.sub(r"^#!\[allow\(clippy::let_underscore_must_use[^\n]*\n", "", text, flags=re.M)
text = re.sub(r"^use tauri::[^\n]*\n", "", text, flags=re.M)
out, skip = [], False
for line in text.split("\n"):
    if line.startswith("#[tauri::command]"):
        while out and out[-1].startswith("///"): out.pop()
        skip = True; continue
    if skip:
        if line == "}": skip = False
        continue
    out.append(line)
open(os.path.join(dst, "src/connection/mod.rs"), "w").write("\n".join(out))
print(dst)
