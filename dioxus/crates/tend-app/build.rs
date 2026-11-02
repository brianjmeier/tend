//! Compiles `tailwind.css` for every build, the plain `cargo build` included, which never runs dx's
//! Tailwind step. The fonts and the sprite go into the sheet as data, so they load wherever the
//! binary runs: the desktop's asset route only looks inside a bundle. `tailwindcss` comes from
//! `mise.toml`.

use std::path::Path;
use std::process::Command;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;

/// Each file the sheet names under `/assets/`, and what it is.
const CARRIED: [(&str, &str); 3] = [("fonts/caveat-latin.woff2", "font/woff2"), ("fonts/geist-latin.woff2", "font/woff2"), ("tendy.png", "image/png")];

fn main() -> Result<(), String> {
    for watched in ["tailwind.css", "src"] {
        println!("cargo:rerun-if-changed={watched}");
    }
    for (file, _) in CARRIED {
        println!("cargo:rerun-if-changed=assets/{file}");
    }
    let out = std::env::var("OUT_DIR").map_err(|error| format!("OUT_DIR: {error}"))?;
    let run = Command::new("tailwindcss")
        .args(["--input", "tailwind.css", "--minify"])
        .output()
        .map_err(|error| format!("tailwindcss: {error}; it is pinned in mise.toml, so build through `mise exec -- cargo …`"))?;
    if !run.status.success() {
        return Err(format!("tailwindcss failed: {}", String::from_utf8_lossy(&run.stderr)));
    }
    let mut sheet = String::from_utf8(run.stdout).map_err(|error| format!("the compiled sheet: {error}"))?;
    for (file, kind) in CARRIED {
        let bytes = std::fs::read(format!("assets/{file}")).map_err(|error| format!("{file}: {error}"))?;
        sheet = sheet.replace(&format!("/assets/{file}"), &format!("data:{kind};base64,{}", STANDARD.encode(bytes)));
    }
    let compiled = Path::new(&out).join("tailwind.css");
    std::fs::write(&compiled, sheet).map_err(|error| format!("{}: {error}", compiled.display()))
}
