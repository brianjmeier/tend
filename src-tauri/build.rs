use std::path::Path;
use std::process::Command;

/// Build the Tend Pi extension bundle before compiling the app, so the binary
/// can `include_str!` a self-contained `.mjs` and inject it into every Pi
/// session it launches (see `src/tend_extension.rs`). The bundle is produced by
/// `bun` from `agent/extensions/tend.ts` with the two heavy Pi/typebox deps left
/// external (Pi provides them at runtime), matching the proven manual command.
fn main() {
    build_tailwind_css();
    build_tend_extension_bundle();
    build_tend_cli_bundle();
    build_core_dispatch_bundle();
    tauri_build::build();
}

/// Compile the Tailwind v4 stylesheet (ticket 026): `styles/input.css` ->
/// `app/styles.css`. The served/shipped stylesheet is GENERATED — the hand-edited
/// source lives in `styles/` (theme + tokens + the migrating component layer), and
/// the utility scanner reads the markup in `app/`. Runs before the tauri build so
/// the embedded frontend ships fresh CSS. Rerun on any style source or any markup
/// the scanner consumes.
fn build_tailwind_css() {
    let manifest_dir = std::env::var("CARGO_MANIFEST_DIR")
        .expect("CARGO_MANIFEST_DIR is set by cargo during build");
    let repo_root = Path::new(&manifest_dir)
        .parent()
        .expect("src-tauri has a parent (the repo root)");
    let styles_dir = repo_root.join("styles");
    let app_dir = repo_root.join("app");

    rerun_if_changed_recursive(&styles_dir);
    println!(
        "cargo:rerun-if-changed={}",
        app_dir.join("index.html").display()
    );
    println!("cargo:rerun-if-changed={}", app_dir.join("main.js").display());

    let status = Command::new("bunx")
        .arg("@tailwindcss/cli")
        .arg("-i")
        .arg("styles/input.css")
        .arg("-o")
        .arg("app/styles.css")
        .current_dir(repo_root)
        .status();

    match status {
        Ok(status) if status.success() => {}
        Ok(status) => panic!("tailwindcss failed to compile app/styles.css: exit {status}"),
        Err(error) => panic!(
            "could not run `bunx @tailwindcss/cli` to compile app/styles.css: {error}.\n\
             Install bun (https://bun.sh) — it is required to build the app."
        ),
    }
}

/// Emit `cargo:rerun-if-changed` for every file under `dir` (recursively), so an
/// in-place edit to any bundled source re-runs the build and refreshes the bundle.
fn rerun_if_changed_recursive(dir: &Path) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            rerun_if_changed_recursive(&path);
        } else {
            println!("cargo:rerun-if-changed={}", path.display());
        }
    }
}

fn build_tend_extension_bundle() {
    let manifest_dir = std::env::var("CARGO_MANIFEST_DIR")
        .expect("CARGO_MANIFEST_DIR is set by cargo during build");
    let out_dir = std::env::var("OUT_DIR").expect("OUT_DIR is set by cargo during build");

    // `src-tauri/` -> repo root -> `agent/…`.
    let repo_root = Path::new(&manifest_dir)
        .parent()
        .expect("src-tauri has a parent (the repo root)");
    let extensions_dir = repo_root.join("agent").join("extensions");
    let contexts_dir = repo_root.join("agent").join("contexts");
    let entry = extensions_dir.join("tend.ts");
    let out_bundle = Path::new(&out_dir).join("tend.bundle.mjs");

    // Rebuild the bundle whenever the extension source or the context recipes
    // change. NB: `rerun-if-changed` on a DIRECTORY only tracks entries being
    // added/removed, not in-place edits to files inside it — so we must walk and
    // emit one line per file, or editing tend.ts in place would ship a stale bundle.
    rerun_if_changed_recursive(&extensions_dir);
    rerun_if_changed_recursive(&contexts_dir);
    // tend.ts now imports domain modules from the @tend/core package.
    rerun_if_changed_recursive(&repo_root.join("packages").join("core").join("src"));

    // Run bun from the extensions dir so tend.ts's relative imports resolve.
    let status = Command::new("bun")
        .arg("build")
        .arg("tend.ts")
        .arg("--target")
        .arg("node")
        .arg("--external")
        .arg("@mariozechner/pi-coding-agent")
        .arg("--external")
        .arg("@sinclair/typebox")
        .arg("--outfile")
        .arg(&out_bundle)
        .current_dir(&extensions_dir)
        .status();

    match status {
        Ok(status) if status.success() => {}
        Ok(status) => panic!(
            "bun failed to build the Tend extension bundle ({entry}): exit {status}",
            entry = entry.display()
        ),
        Err(error) => panic!(
            "could not run `bun` to build the Tend extension bundle ({entry}): {error}.\n\
             Install bun (https://bun.sh) — it is required to build the app.",
            entry = entry.display()
        ),
    }

    let written = std::fs::metadata(&out_bundle)
        .map(|meta| meta.len())
        .unwrap_or(0);
    assert!(
        written > 0,
        "bun produced an empty Tend extension bundle at {}",
        out_bundle.display()
    );
}

/// Bundle the tend CLI runtime into a single self-contained ESM file, so
/// `tend_provision` can push exactly two text files (`tend` + this bundle) to
/// a remote and every `@tend/core` import is inlined. Same pattern as the
/// extension bundle: source stays importable in-repo, the shipped artifact is
/// generated here and embedded with `include_str!` from OUT_DIR.
fn build_tend_cli_bundle() {
    let manifest_dir = std::env::var("CARGO_MANIFEST_DIR")
        .expect("CARGO_MANIFEST_DIR is set by cargo during build");
    let out_dir = std::env::var("OUT_DIR").expect("OUT_DIR is set by cargo during build");
    let repo_root = Path::new(&manifest_dir)
        .parent()
        .expect("src-tauri has a parent (the repo root)");
    let tools_dir = repo_root.join("tools");
    let out_bundle = Path::new(&out_dir).join("tend-runtime.bundle.mjs");

    println!("cargo:rerun-if-changed={}", tools_dir.join("tend").display());
    println!(
        "cargo:rerun-if-changed={}",
        tools_dir.join("tend-runtime.mjs").display()
    );
    // Core modules are already watched recursively by the extension bundle step.

    let status = Command::new("bun")
        .arg("build")
        .arg("tend-runtime.mjs")
        .arg("--target")
        .arg("node")
        .arg("--outfile")
        .arg(&out_bundle)
        .current_dir(&tools_dir)
        .status();

    match status {
        Ok(status) if status.success() => {}
        Ok(status) => panic!("bun failed to bundle the tend CLI runtime: exit {status}"),
        Err(error) => panic!("could not run bun to bundle the tend CLI runtime: {error}"),
    }
}

/// Bundle the @tend/core command dispatcher (`tend-command-cli.mjs`) into a
/// single self-contained ESM file. `tend_core_dispatch` embeds it and spawns
/// `node <bundle> <command>` as the generic pass-through that replaces native
/// Rust command implementations one at a time (core-package-plan M4).
fn build_core_dispatch_bundle() {
    let manifest_dir = std::env::var("CARGO_MANIFEST_DIR")
        .expect("CARGO_MANIFEST_DIR is set by cargo during build");
    let out_dir = std::env::var("OUT_DIR").expect("OUT_DIR is set by cargo during build");
    let repo_root = Path::new(&manifest_dir)
        .parent()
        .expect("src-tauri has a parent (the repo root)");
    let core_src = repo_root.join("packages").join("core").join("src");
    let out_bundle = Path::new(&out_dir).join("tend-command-cli.bundle.mjs");

    let status = Command::new("bun")
        .arg("build")
        .arg("tend-command-cli.mjs")
        .arg("--target")
        .arg("node")
        .arg("--outfile")
        .arg(&out_bundle)
        .current_dir(&core_src)
        .status();

    match status {
        Ok(status) if status.success() => {}
        Ok(status) => panic!("bun failed to bundle the core command dispatcher: exit {status}"),
        Err(error) => panic!("could not run bun to bundle the core command dispatcher: {error}"),
    }
}
